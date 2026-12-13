import type { Identity } from './data-routes';
import { validLayer } from './data-routes';
import { accessKeys, verifyAccessToken } from './access-jwt';

/** The layer of someone who signed in with Google but has not been approved. They see no data. */
export const PENDING = 'pending';

export interface IdentityEnv {
  /** Local development only. Never set in a deploy (the deploy workflow fails if it is). */
  DEV_LOGIN?: string;
  /** Local development only: the fake person every request is treated as when no header or cookie is sent, e.g. "me@example.test;side-b". */
  DEV_AS?: string;
  /** Set by the deploy: the Access team domain and this application's audience tag. */
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  /** Secret: the one email that gets the admin layer. */
  ADMIN_EMAIL?: string;
  /** The users table: approved emails and the layer each may see. */
  DB?: D1Database;
}

/**
 * Works out who is asking, or returns null (not signed in).
 *
 * In the cloud: the signed Access token must be valid, and the email in it must be the admin (admin layer),
 * or an approved person (the layer saved for them in the users table). Anyone else who signed in is 'pending': they see no data.
 * Returns null only when there is no valid sign-in at all. Locally: the fake sign-in switch only.
 */
export async function identify(request: Request, env: IdentityEnv): Promise<Identity | null> {
  if (env.DEV_LOGIN === '1') {
    // The header is for scripts; the cookie lets a browser tab use the fake sign-in locally.
    const cookie = /(?:^|; )dev_user=([^;]+)/.exec(request.headers.get('cookie') ?? '')?.[1];
    const [email, layer] = (request.headers.get('x-dev-user') ?? (cookie ? decodeURIComponent(cookie) : (env.DEV_AS ?? ''))).split(';');
    if (email && layer && validLayer(layer)) return { email, layer };
    return null;
  }
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  const kid = (() => {
    try {
      return (JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))) as { kid?: string }).kid;
    } catch {
      return undefined;
    }
  })();
  const email = await verifyAccessToken(token, await accessKeys(env.ACCESS_TEAM_DOMAIN, fetch, kid), { aud: env.ACCESS_AUD, teamDomain: env.ACCESS_TEAM_DOMAIN });
  if (!email) return null;
  if (env.ADMIN_EMAIL && email === env.ADMIN_EMAIL.trim().toLowerCase()) return { email, layer: 'admin' };
  // Anyone else must have been approved. Admin is never granted from the table.
  const row = await env.DB?.prepare('SELECT layer FROM users WHERE email = ?').bind(email).first<{ layer: string }>();
  if (row && validLayer(row.layer) && row.layer !== 'admin' && row.layer !== PENDING) {
    // Remember the last sign-in, at most once an hour.
    await env.DB?.prepare("UPDATE users SET last_login = datetime('now') WHERE email = ? AND (last_login IS NULL OR last_login < datetime('now', '-1 hour'))").bind(email).run();
    return { email, layer: row.layer };
  }
  return { email, layer: PENDING };
}
