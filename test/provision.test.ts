import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error plain JavaScript module
import { accessBody, applyMigrations, buildConfigs, checkNames, ensureAccess, ensureBucket, ensureD1, ensureGoogleIdp, parseJsonc } from '../scripts/provision.mjs';

const env = { PUBLIC_NAME: 'family-tree', PRIVATE_NAME: 'family-tree-members', SUBDOMAIN: 'example-subdomain' };

test('addresses come from the names and subdomain', () => {
  const u = checkNames(env);
  assert.equal(u.publicUrl, 'https://family-tree.example-subdomain.workers.dev');
  assert.equal(u.privateUrl, 'https://family-tree-members.example-subdomain.workers.dev');
});

test('bad names are refused', () => {
  assert.throws(() => checkNames({ ...env, PUBLIC_NAME: 'Family Tree' }));
  assert.throws(() => checkNames({ ...env, SUBDOMAIN: '' }));
  assert.throws(() => checkNames({ ...env, PRIVATE_NAME: 'family-tree' }), /different/);
});

test('jsonc comments are stripped but strings with // survive', () => {
  assert.deepEqual(parseJsonc('{ // c\n "a": "http://x", /* b */ "b": 1 }'), { a: 'http://x', b: 1 });
});

test('the public Worker gets no bucket and no database at all; the private one gets both buckets and both databases', () => {
  const { pub, priv } = buildConfigs({ name: 'x', vars: {} }, { name: 'y', vars: {} }, { env, dbId: 'db1', requestsDbId: 'rq1', urls: checkNames(env) });
  assert.equal(pub.r2_buckets, undefined);
  assert.equal(pub.d1_databases, undefined);
  assert.equal(pub.kv_namespaces, undefined);
  assert.deepEqual(priv.r2_buckets.map((b: { binding: string }) => b.binding), ['DATA', 'LOGS']);
  assert.deepEqual(priv.d1_databases.map((d: { binding: string }) => d.binding), ['DB', 'REQ_DB']);
});

test('a deploy config with the fake sign-in switch is refused', () => {
  assert.throws(() => buildConfigs({ name: 'x', vars: {} }, { name: 'y', vars: { DEV_LOGIN: '1' } }, { env, dbId: 'a', requestsDbId: 'b', urls: checkNames(env) }), /DEV_LOGIN/);
});

test('existing resources are reused, missing ones created', async () => {
  const calls: string[] = [];
  const call = async (method: string, path: string) => {
    calls.push(`${method} ${path}`);
    if (path === '/r2/buckets' && method === 'GET') return { result: { buckets: [{ name: 'have' }] } };
    if (path.startsWith('/d1/database?') && method === 'GET') return { result: path.includes('have') ? [{ name: 'have', uuid: 'u1' }] : [] };
    if (path === '/d1/database') return { result: { uuid: 'u2' } };
    return { result: {} };
  };
  assert.deepEqual(await ensureBucket(call, 'have'), { created: false });
  assert.deepEqual(await ensureBucket(call, 'new'), { created: true });
  assert.deepEqual(await ensureD1(call, 'have'), { id: 'u1', created: false });
  assert.deepEqual(await ensureD1(call, 'new'), { id: 'u2', created: true });
  assert.ok(calls.includes('POST /r2/buckets') && calls.includes('POST /d1/database'));
});

const accessCfg = {
  application: { name: 'App', session_duration: '24h' },
  policies: [
    { name: 'Admin', decision: 'allow', includes: ['admin-email'] },
    { name: 'Any Google account', decision: 'allow', includes: ['everyone'] },
  ],
};

test('the access policy lets the admin email and any Google account through; the Worker decides who sees data', () => {
  const body = accessBody(accessCfg, { hostname: 'h.example', adminEmail: 'admin@example.com' });
  assert.equal(body.domain, 'h.example');
  assert.deepEqual(body.policies.map((p: { include: unknown[] }) => p.include), [[{ email: { email: 'admin@example.com' } }], [{ everyone: {} }]]);
  assert.ok(body.policies.every((p: { decision: string }) => p.decision === 'allow'));
  assert.throws(() => accessBody({ ...accessCfg, policies: [{ name: 'x', decision: 'allow', includes: ['bogus'] }] }, { hostname: 'h', adminEmail: 'a' }), /Unknown/);
});

test('access is created when missing and updated when it exists', async () => {
  const calls: string[] = [];
  const make = (apps: unknown[]) => async (method: string, path: string) => {
    calls.push(`${method} ${path}`);
    if (path === '/access/apps' && method === 'GET') return { result: apps };
    return { result: { id: 'a1', aud: 'tag' } };
  };
  assert.equal((await ensureAccess(make([]), accessCfg, { hostname: 'h', adminEmail: 'a@b.c' })).created, true);
  const r = await ensureAccess(make([{ id: 'a9', domain: 'h' }]), accessCfg, { hostname: 'h', adminEmail: 'a@b.c' });
  assert.equal(r.created, false);
  assert.ok(calls.includes('PUT /access/apps/a9'));
  await assert.rejects(ensureAccess(make([]), accessCfg, { hostname: 'h', adminEmail: '' }), /ADMIN_EMAIL/);
});

test('with Google set up it becomes the only sign-in method; the Google method is created or updated', async () => {
  const body = accessBody(accessCfg, { hostname: 'h', adminEmail: 'a@b.c', idpId: 'idp1' });
  assert.deepEqual(body.allowed_idps, ['idp1']);
  assert.equal(accessBody(accessCfg, { hostname: 'h', adminEmail: 'a@b.c' }).allowed_idps, undefined);
  const calls: string[] = [];
  const make = (list: unknown[]) => async (m: string, p: string, b?: { config?: { client_id: string } }) => {
    calls.push(`${m} ${p} ${b?.config?.client_id ?? ''}`.trim());
    return m === 'GET' ? { result: list } : { result: { id: 'new' } };
  };
  assert.equal(await ensureGoogleIdp(make([]), { clientId: 'cid', clientSecret: 's' }), 'new');
  assert.equal(await ensureGoogleIdp(make([{ id: 'old', type: 'google' }]), { clientId: 'cid', clientSecret: 's' }), 'old');
  assert.ok(calls.includes('POST /access/identity_providers cid') && calls.includes('PUT /access/identity_providers/old cid'));
});

test('each migration runs once and is remembered', async () => {
  const ran: string[] = [];
  const applied = new Set<string>(['0001.sql']);
  const call = async (_m: string, _p: string, b?: { sql: string; params?: string[] }) => {
    if (b?.sql.startsWith('SELECT name')) return { result: [{ results: [...applied].map((name) => ({ name })) }] };
    if (b?.sql.startsWith('INSERT INTO _migrations')) applied.add(b.params![0]);
    else if (!b?.sql.includes('_migrations')) ran.push(b!.sql);
    return { result: [{}] };
  };
  const migs = [{ name: '0001.sql', sql: 'A' }, { name: '0002.sql', sql: 'B' }];
  assert.equal(await applyMigrations(call, 'db', migs), 1);
  assert.deepEqual(ran, ['B']);
  assert.equal(await applyMigrations(call, 'db', migs), 0, 'nothing runs the second time');
});
