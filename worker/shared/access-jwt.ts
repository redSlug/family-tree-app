/**
 * Checks the signed token Cloudflare Access adds to every request it lets through (header Cf-Access-Jwt-Assertion).
 * The Worker does this itself, so a mistake in the Access setup cannot by itself open the data.
 * Pure WebCrypto; the signing keys are passed in so this can be tested.
 */

export interface AccessKey {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}

const b64 = (s: string): Uint8Array => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const text = (s: string): unknown => JSON.parse(new TextDecoder().decode(b64(s)));

/** The email in a valid token, or null. Checks signature (RS256), expiry, audience and issuer. */
export async function verifyAccessToken(token: string, keys: AccessKey[], opts: { aud: string; teamDomain: string; now?: number }): Promise<string | null> {
  try {
    const [h, p, s] = token.split('.');
    if (!h || !p || !s) return null;
    const header = text(h) as { kid?: string; alg?: string };
    if (header.alg !== 'RS256') return null;
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64(s), new TextEncoder().encode(`${h}.${p}`));
    if (!ok) return null;
    const c = text(p) as { aud?: string | string[]; iss?: string; exp?: number; nbf?: number; email?: string };
    const now = Math.floor((opts.now ?? Date.now()) / 1000);
    if (!c.exp || c.exp <= now || (c.nbf && c.nbf > now + 60)) return null;
    const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
    if (!aud.includes(opts.aud)) return null;
    if (c.iss !== `https://${opts.teamDomain}`) return null;
    return c.email ? c.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

let cache: { at: number; keys: AccessKey[] } | undefined;

/**
 * Access's public signing keys, kept for an hour. If a token names a key we do not have (Cloudflare rotated its keys),
 * pass that id as `needKid` and the keys are fetched again, at most once a minute.
 */
export async function accessKeys(teamDomain: string, fetchFn: typeof fetch = fetch, needKid?: string): Promise<AccessKey[]> {
  const fresh = cache && Date.now() - cache.at < 3_600_000;
  const missing = needKid && cache && !cache.keys.some((k) => k.kid === needKid) && Date.now() - cache.at > 60_000;
  if (fresh && !missing) return cache!.keys;
  const res = await fetchFn(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`could not fetch Access keys (${res.status})`);
  const keys = ((await res.json()) as { keys: AccessKey[] }).keys;
  cache = { at: Date.now(), keys };
  return keys;
}
