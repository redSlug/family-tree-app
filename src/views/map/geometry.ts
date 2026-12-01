import type { Life, LifeEvent } from '../../timeline';

/** Shared sizes, starting views and helpers for the Map map. */
export const W = 720;
export const ASPECT = 270 / 720; // the map's frame is always this shape, so zooming never changes its size on the page
/** Starting points for the map: [lon, lat, width in map units] of the centre. The map itself zooms freely. */
export const PRESETS: Record<string, [number, number, number]> = {
  World: [10, 0, 720],
  'United States': [-97, 38, 120],
  Heartland: [-89, 36, 60],
  'US and Europe': [-50, 44, 310],
};
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const mapBox = (name: string): Box => {
  const [lon, lat, w] = PRESETS[name] ?? PRESETS.World;
  const h = w * ASPECT;
  if (name === 'World') return { x: 0, y: 28, w: 720, h: 270 }; // 76\u00b0N to 59\u00b0S: no Antarctica, less empty Arctic
  return { x: (lon + 180) * 2 - w / 2, y: (90 - lat) * 2 - h / 2, w, h };
};
export const clampBox = (b: Box): Box => {
  const w = Math.min(Math.max(b.w, 6), W);
  const h = w * ASPECT;
  return { w, h, x: Math.min(Math.max(b.x, 0), W - w), y: Math.min(Math.max(b.y, 0), 360 - h) };
};
export const Y_END = 2025;
export const mx = (lon: number) => (lon + 180) * 2;
export const my = (lat: number) => (90 - lat) * 2;

export interface Here {
  life: Life;
  event: LifeEvent;
}

export const MS_PER_YEAR = 2500;
/** A removal animation also shows this many years before and after the route's own years, so you see where people were coming from and went on to. */
export const PAD = 5;
export const MILES_NEAR = 100;

/** "Anna Meyer, Karl Meyer" becomes "Anna & Karl Meyer" when everyone shares a last name. */
export function boatNames(names: string[]): string {
  if (names.length < 2) return names[0] ?? '';
  const parts = (n: string) => n.trim().split(/\s+/);
  const last = (n: string) => parts(n)[parts(n).length - 1];
  if (names.every((n) => parts(n).length > 1 && last(n) === last(names[0]))) {
    const firsts = names.map((n) => parts(n).slice(0, -1).join(' '));
    const head = firsts.length > 2 ? `${firsts.slice(0, -1).join(', ')} & ${firsts[firsts.length - 1]}` : firsts.join(' & ');
    return `${head} ${last(names[0])}`;
  }
  return names.join(', ');
}
