/**
 * Pure helpers (no Cloudflare APIs) that decide which stored file a signed-in person may receive.
 * The build (scripts/build-layers.ts) writes one file per layer; the Worker only ever hands a person the files for their own layer.
 */

/** Who is asking: the layer is 'admin', 'all' (whole tree) or a scope id such as one family side. */
export interface Identity {
  email: string;
  layer: string;
}

const LAYER = /^[a-z0-9][a-z0-9-]{0,30}$/;

export function validLayer(layer: string): boolean {
  return LAYER.test(layer);
}

/** The tree file for a layer, or undefined for an invalid layer. */
export function treeKey(layer: string): string | undefined {
  if (!validLayer(layer)) return undefined;
  return layer === 'all' ? 'tree.json' : `tree-${layer}.json`;
}

/** The world-history file for a layer. */
export function historyKey(layer: string): string | undefined {
  if (!validLayer(layer)) return undefined;
  return layer === 'all' ? 'history.json' : `history-${layer}.json`;
}

/** media-access.json: for each media file, the layers allowed to fetch it. */
export type MediaAccess = Record<string, string[]>;

/** The R2 key for a /media/ request, if this layer may have it. Denied and missing look the same (undefined). */
export function mediaKey(pathname: string, layer: string, access: MediaAccess): string | undefined {
  if (!pathname.startsWith('/media/')) return undefined;
  const name = decodeURIComponent(pathname.slice('/media/'.length));
  if (!/^[A-Za-z0-9._-]+$/.test(name) || name.startsWith('.')) return undefined;
  const key = `media/${name}`;
  return access[key]?.includes(layer) ? key : undefined;
}

export type DataRoute = { kind: 'tree' | 'history'; key: string } | { kind: 'media'; key: string } | { kind: 'none' };

/** Maps a request path to the stored file this identity may receive. Everything else is { kind: 'none' }. */
export function routeData(pathname: string, who: Identity, access: MediaAccess): DataRoute {
  if (pathname === '/data/tree.json') {
    const key = treeKey(who.layer);
    return key ? { kind: 'tree', key } : { kind: 'none' };
  }
  if (pathname === '/data/history.json') {
    const key = historyKey(who.layer);
    return key ? { kind: 'history', key } : { kind: 'none' };
  }
  if (pathname.startsWith('/media/')) {
    const key = mediaKey(pathname, who.layer, access);
    return key ? { kind: 'media', key } : { kind: 'none' };
  }
  return { kind: 'none' };
}

/** Content type for a media file, from its extension. */
export function mediaType(key: string): string {
  if (key.endsWith('.webp')) return 'image/webp';
  if (key.endsWith('.png')) return 'image/png';
  if (key.endsWith('.jpg') || key.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}
