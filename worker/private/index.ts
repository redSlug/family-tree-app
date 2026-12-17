import { mediaType } from '../shared/data-routes';
import { identify, PENDING, type IdentityEnv } from '../shared/identity';
import { handleAdmin, recordRequest, WAITING_PAGE } from './admin';
import { abilities, displayNameOf, handleContrib, withAddedPortraits, modeOf, type ContribEnv } from './contrib';
import { buildView, type HistoryFile, type ScopeDef, type View, type ViewInput } from '../shared/views';
import type { LocationsFile } from '../shared/places';
import type { FamilyData } from '../../src/types';

interface Env extends IdentityEnv, ContribEnv {
  DATA: R2Bucket;
  ASSETS: Fetcher;
}

const SECURITY = {
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'no-referrer',
  // Nothing here may be shown inside another site's frame (clickjacking).
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'",
};
const NO_STORE = { ...SECURITY, 'cache-control': 'no-store' };

interface Source {
  family: FamilyData;
  scopes: ScopeDef[];
  history: HistoryFile;
  files: Set<string>;
  mediaInfo?: ViewInput['mediaInfo'];
  dataBuild?: string;
  locations?: LocationsFile;
}

// The full data is read from the private bucket and the per-person views are worked out here, then kept for a minute.
let source: { at: number; value: Source } | undefined;
const views = new Map<string, { at: number; view: View | undefined }>();
const TTL = 60_000;

async function json<T>(env: Env, key: string): Promise<T> {
  const obj = await env.DATA.get(key);
  if (!obj) throw new Error(`missing ${key}`);
  return (await obj.json()) as T;
}

async function loadSource(env: Env): Promise<Source> {
  if (source && Date.now() - source.at < TTL) return source.value;
  const [family, scopes, history, files, mediaInfo] = await Promise.all([
    json<FamilyData>(env, 'family.json'),
    json<{ scopes: ScopeDef[] }>(env, 'scopes.json'),
    json<HistoryFile>(env, 'history.json'),
    json<string[]>(env, 'media-files.json'),
    json<ViewInput['mediaInfo']>(env, 'media-info.json').catch(() => undefined),
  ]);
  const version = await json<{ commit?: string }>(env, 'data-version.json').catch(() => ({ commit: undefined }));
  // Places to visit are optional: without locations.json the Places view is simply empty.
  const locations = await json<LocationsFile>(env, 'locations.json').catch(() => undefined);
  source = { at: Date.now(), value: { family, scopes: scopes.scopes, history, files: new Set(files), mediaInfo, dataBuild: version.commit, locations } };
  views.clear();
  return source.value;
}

async function viewFor(env: Env, layer: string): Promise<View | undefined> {
  const hit = views.get(layer);
  if (hit && Date.now() - hit.at < TTL) return hit.view;
  const view = buildView(await loadSource(env), layer);
  views.set(layer, { at: Date.now(), view });
  return view;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const who = await identify(request, env);
    if (!who) return new Response('Sign-in required', { status: 401, headers: NO_STORE });

    // Signed in with Google but not approved: note the request and show the waiting page. No data, no app.
    if (who.layer === PENDING) {
      // Only a page load counts as asking (not every script, image or data request behind it).
      if (request.method === 'GET' && !/\.[a-z0-9]+$/i.test(url.pathname) && !/^\/(api|data|media)\//.test(url.pathname)) await recordRequest(env, who.email).catch(() => undefined);
      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/data/') || url.pathname.startsWith('/media/')) return new Response('Not approved', { status: 403, headers: NO_STORE });
      return new Response(WAITING_PAGE(who.email), { status: 403, headers: { ...NO_STORE, 'content-type': 'text/html; charset=utf-8' } });
    }

    if (url.pathname === '/admin/preview') {
      if (who.layer !== 'admin') return new Response('Not found', { status: 404, headers: NO_STORE });
      const target = url.searchParams.get('layer') ?? 'admin';
      const layers = ['all', ...(await loadSource(env).then((s) => s.scopes.map((x) => x.id)).catch(() => []))];
      const clear = target === 'admin' || !layers.includes(target);
      const cookie = clear
        ? 'admin_preview=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure'
        : `admin_preview=${encodeURIComponent(target)}; Path=/; HttpOnly; SameSite=Lax; Secure`;
      return new Response(null, { status: 302, headers: { ...NO_STORE, location: '/', 'set-cookie': cookie } });
    }

    if (url.pathname === '/admin' || url.pathname.startsWith('/api/admin/')) {
      const layers = ['all', ...(await loadSource(env).then((s) => s.scopes.map((x) => x.id)).catch(() => []))];
      return (await handleAdmin(request, env, who, layers)) ?? new Response('Not found', { status: 404, headers: NO_STORE });
    }

    // Admin-only preview cookie: lets the admin inspect the exact server-scoped view for any side or "all".
    let preview: string | undefined;
    if (who.layer === 'admin') {
      const m = (request.headers.get('cookie') ?? '').match(/(?:^|;\s*)admin_preview=([^;]+)/);
      const raw = m ? decodeURIComponent(m[1]) : undefined;
      if (raw && raw !== 'admin') {
        const layers = ['all', ...(await loadSource(env).then((s) => s.scopes.map((x) => x.id)).catch(() => []))];
        if (layers.includes(raw)) preview = raw;
      }
    }
    const effective = preview ? { email: who.email, layer: preview } : who;

    if (url.pathname === '/api/me') return Response.json({ email: who.email, name: await displayNameOf(env, who.email), layer: effective.layer, isAdmin: who.layer === 'admin', preview, contact: env.ADMIN_EMAIL, contributions: modeOf(env), can: await abilities(env, effective).catch(() => ({ comment: false, photo: false })) }, { headers: NO_STORE });

    // Comments and photos added by relatives, cut to the viewer's view exactly like the tree is.
    if (url.pathname === '/api/comments' || url.pathname === '/api/photos' || url.pathname === '/api/recordings' || url.pathname === '/api/name' || url.pathname.startsWith('/photos/') || url.pathname.startsWith('/recordings/')) {
      const view = await viewFor(env, effective.layer).catch(() => undefined);
      return (await handleContrib(request, env, effective, view)) ?? new Response('Not found', { status: 404, headers: NO_STORE });
    }

    if (url.pathname === '/data/tree.json' || url.pathname === '/data/history.json') {
      const view = await viewFor(env, effective.layer).catch(() => undefined);
      if (!view) return new Response('Not found', { status: 404, headers: NO_STORE });
      // A database problem only costs the added portraits, never the tree.
      const body = url.pathname === '/data/tree.json' ? await withAddedPortraits(env, effective, view).catch(() => view.tree) : view.history;
      return Response.json(body, { headers: { ...SECURITY, 'cache-control': 'private, no-cache' } });
    }

    if (url.pathname.startsWith('/media/')) {
      const name = decodeURIComponent(url.pathname.slice('/media/'.length));
      const key = `media/${name}`;
      const view = /^[A-Za-z0-9._-]+$/.test(name) && !name.startsWith('.') ? await viewFor(env, effective.layer).catch(() => undefined) : undefined;
      // Denied, missing and malformed all look the same.
      if (!view || !view.media.has(key)) return new Response('Not found', { status: 404, headers: NO_STORE });
      const obj = await env.DATA.get(key);
      if (!obj) return new Response('Not found', { status: 404, headers: NO_STORE });
      return new Response(obj.body, { headers: { ...SECURITY, 'content-type': mediaType(key), 'cache-control': 'private, max-age=300', etag: obj.httpEtag } });
    }

    if (url.pathname.startsWith('/data/')) return new Response('Not found', { status: 404, headers: NO_STORE });

    // Everything else is the app itself (only reachable once signed in).
    const asset = await env.ASSETS.fetch(request);
    const headers = new Headers(asset.headers);
    for (const [k, v] of Object.entries(SECURITY)) if (k !== 'content-security-policy') headers.set(k, v);
    // Only this site's own scripts may run; pictures may also be in-memory previews (blob:) or data: icons. No framing, no plugins.
    headers.set('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
  },
} satisfies ExportedHandler<Env>;
