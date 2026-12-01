import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyAccessToken, type AccessKey } from '../worker/shared/access-jwt';
import { identify } from '../worker/shared/identity';

const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TEAM = 'team.cloudflareaccess.com';
const AUD = 'aud123';
const NOW = 1_800_000_000;

async function setup() {
  const pair = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey;
  const keys: AccessKey[] = [{ kid: 'k1', kty: 'RSA', n: jwk.n!, e: jwk.e!, alg: 'RS256' }];
  const sign = async (claims: object, kid = 'k1', key = pair.privateKey) => {
    const head = enc({ alg: 'RS256', kid });
    const body = enc(claims);
    const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${body}`))).toString('base64url');
    return `${head}.${body}.${sig}`;
  };
  return { keys, sign };
}
const good = { aud: [AUD], iss: `https://${TEAM}`, exp: NOW + 600, email: 'Admin@Example.Test' };
const opts = { aud: AUD, teamDomain: TEAM, now: NOW * 1000 };

test('a valid token gives the lower-cased email', async () => {
  const { keys, sign } = await setup();
  assert.equal(await verifyAccessToken(await sign(good), keys, opts), 'admin@example.test');
});

test('forged, expired, wrong-audience, wrong-issuer and malformed tokens are all refused', async () => {
  const { keys, sign } = await setup();
  const other = await setup();
  assert.equal(await verifyAccessToken(await other.sign(good), keys, opts), null, 'signed with another key');
  assert.equal(await verifyAccessToken(await sign({ ...good, exp: NOW - 1 }), keys, opts), null, 'expired');
  assert.equal(await verifyAccessToken(await sign({ ...good, aud: ['other'] }), keys, opts), null, 'wrong audience');
  assert.equal(await verifyAccessToken(await sign({ ...good, iss: 'https://evil.example' }), keys, opts), null, 'wrong issuer');
  assert.equal(await verifyAccessToken(await sign(good, 'unknown-kid'), keys, opts), null, 'unknown key id');
  assert.equal(await verifyAccessToken('not.a.token', keys, opts), null);
  assert.equal(await verifyAccessToken('', keys, opts), null);
  const t = await sign(good);
  const [h, , s] = t.split('.');
  assert.equal(await verifyAccessToken(`${h}.${enc({ ...good, email: 'x@y.z' })}.${s}`, keys, opts), null, 'payload swapped');
});

test('without a token, or without Access settings, nobody is signed in; the dev switch is off in the cloud', async () => {
  const req = (h: Record<string, string> = {}) => new Request('https://x.test/', { headers: h });
  assert.equal(await identify(req(), { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ADMIN_EMAIL: 'a@b.c' }), null);
  assert.equal(await identify(req({ 'cf-access-jwt-assertion': 'x.y.z' }), {}), null);
  assert.equal(await identify(req({ 'x-dev-user': 'a@b.c;admin' }), { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ADMIN_EMAIL: 'a@b.c' }), null, 'dev header ignored when DEV_LOGIN is not set');
});

test('an approved person gets the layer saved for them; an unknown person and an "admin" row get nothing', async () => {
  const { keys, sign } = await setup();
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ keys }), { status: 200 })) as typeof fetch;
  try {
    const db = (rows: Record<string, string>) => ({ prepare: () => ({ bind: (e: string) => ({ first: async () => (rows[e] ? { layer: rows[e] } : null), run: async () => ({}) }) }) }) as unknown as D1Database;
    const env = (rows: Record<string, string>, extra = {}) => ({ ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ADMIN_EMAIL: 'boss@example.test', DB: db(rows), ...extra });
    const req = async (email: string) => new Request('https://x.test/', { headers: { 'cf-access-jwt-assertion': await sign({ ...good, exp: Math.floor(Date.now() / 1000) + 600, email }) } });
    assert.deepEqual(await identify(await req('kid@example.test'), env({ 'kid@example.test': 'side-b' })), { email: 'kid@example.test', layer: 'side-b' });
    assert.deepEqual(await identify(await req('stranger@example.test'), env({ 'kid@example.test': 'side-b' })), { email: 'stranger@example.test', layer: 'pending' }, 'signed in but not approved: pending, no data');
    assert.deepEqual(await identify(await req('kid@example.test'), env({ 'kid@example.test': 'admin' })), { email: 'kid@example.test', layer: 'pending' }, 'the table can never grant admin');
    assert.deepEqual(await identify(await req('boss@example.test'), env({})), { email: 'boss@example.test', layer: 'admin' });
  } finally {
    globalThis.fetch = realFetch;
  }
});
