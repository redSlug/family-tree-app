import { useEffect, useMemo, useState } from 'react';
import { placeLabel } from '../../geo';
import { locationAt, sideColor, type Life, type Side } from '../../timeline';
import type { MapRoute } from '../../routes';
import { MILES_NEAR, MS_PER_YEAR, mx, my, PAD } from './geometry';

/**
 * A removal-route animation: every ancestor alive in the route's years as a dot at the place the records give for them, gliding if
 * their place changes between the two years and trembling in place if not. Only record-based places: no approximated marchers.
 */
export function TrekLayer({ lives, sides, route, scale, still, onYear, onPick, onNearby, onDone }: { lives: Life[]; sides: Side[]; route: MapRoute; scale: number; still: boolean; onYear: (y: number) => void; onPick: (id: string) => void; onDone: () => void; onNearby: (list: Array<{ name: string; place: string; miles: number; coarse: boolean }>) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const r0 = route.start; // the route's own years
  const r1 = route.end;
  const y0 = r0 - PAD; // the animation's years
  const y1 = r1 + PAD;
  const TREK_MS = (y1 - y0 + 1) * MS_PER_YEAR;
  const [now, setNow] = useState(still ? TREK_MS : 0);
  useEffect(() => {
    if (still) {
      onYear(y1);
      onDone();
      return;
    }
    const start = performance.now();
    let raf = 0;
    let last = y0;
    onYear(y0);
    const tick = (t: number) => {
      const el = Math.min(t - start, TREK_MS);
      setNow(el);
      const y = y0 + Math.min(y1 - y0, Math.floor(el / MS_PER_YEAR));
      if (y !== last) {
        last = y;
        onYear(y);
      }
      if (el < TREK_MS) raf = requestAnimationFrame(tick);
      else onDone(); // after the last year the dots stop and sit still
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Position in time: f is the year (with a fraction) the animation has reached.
  const f = y0 + now / MS_PER_YEAR;

  const people = useMemo(() => {
    const out: Array<{ id: string; name: string; color: string; pts: Array<[number, number]>; moves: boolean; near: boolean; place: string; coarse: boolean; ax: number; ay: number; bx: number; by: number }> = [];
    for (const l of lives) {
      // where the records put them in each year of the animation (before their first record, at their first)
      const at = Array.from({ length: y1 - y0 + 1 }, (_, k) => locationAt(l, y0 + k));
      const firstKnown = at.find((x) => x);
      if (!firstKnown) continue;
      let prev = firstKnown;
      const filled = at.map((x) => (prev = x ?? prev));
      const pts = filled.map((x) => [mx(x.loc.lon), my(x.loc.lat)] as [number, number]);
      const a = filled[r0 - y0];
      const b = filled[r1 - y0];
      // "near" = a dated record within five years of the route's years puts them here; otherwise it is the nearest record, before or after
      const near = [a, b].some((x) => Math.abs(x.event.year - (r0 + r1 + 1) / 2) <= 5);
      out.push({
        id: l.person.id,
        name: l.person.name,
        color: sideColor(l.person.id, sides),
        pts,
        moves: filled.some((x) => x.loc.id !== filled[0].loc.id),
        near,
        place: placeLabel(a.loc),
        coarse: /^(state|country)-/.test(a.loc.id) || /^(state|country)-/.test(b.loc.id),
        ax: mx(a.loc.lon),
        ay: my(a.loc.lat),
        bx: mx(b.loc.lon),
        by: my(b.loc.lat),
      });
    }
    return out;
  }, [lives, sides, y0, y1, r0, r1]);

  // Who is placed near the route? Straight-line miles from each dot (at both ends of its stay) to the nearest bit of the route.
  useEffect(() => {
    const route2 = route.points;
    const miles = (lat: number, lon: number) => {
      const kx = Math.cos((lat * Math.PI) / 180) * 69.17;
      let best = Infinity;
      for (let i = 1; i < route2.length; i++) {
        const [la, lo] = route2[i - 1];
        const [lb, lob] = route2[i];
        const px = (lon - lo) * kx;
        const py = (lat - la) * 69;
        const vx = (lob - lo) * kx;
        const vy = (lb - la) * 69;
        const len2 = vx * vx + vy * vy || 1;
        const t = Math.max(0, Math.min(1, (px * vx + py * vy) / len2));
        best = Math.min(best, Math.hypot(px - vx * t, py - vy * t));
      }
      return best;
    };
    // A person known only to their state or country is drawn at its middle, so no distance is claimed for them.
    const list = people
      .map((q) => ({
        name: q.name,
        place: q.place,
        coarse: q.coarse,
        miles: Math.round(Math.min(miles(90 - q.ay / 2, q.ax / 2 - 180), miles(90 - q.by / 2, q.bx / 2 - 180))),
      }))
      .filter((q) => q.miles <= MILES_NEAR)
      .sort((a, b) => a.miles - b.miles);
    onNearby(list);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, route]);

  const idx = Math.max(0, Math.min(Math.floor(f - y0), y1 - y0));
  const frac = f - y0 - idx;
  const ease = frac * frac * (3 - 2 * frac);
  // Names are placed one at a time and pushed down (then up) until they clear every name already placed and the route's own labels.
  const taken: Array<[number, number, number, number]> = [];
  const lh = 9 / scale;
  const lw = (n: string, size: number) => (n.length * size * 0.56) / scale;
  const lastPt = route.points[route.points.length - 1];
  const rw = lw(route.name, 10) * 1.1;
  const rx = route.destination ? mx(lastPt[1]) - rw / 2 : mx(lastPt[1]) + 3 / scale;
  const ry = my(lastPt[0]) + (route.destination ? 44 : -12) / scale;
  taken.push([rx, ry - lh, rx + rw, ry + 2 / scale]);
  if (route.destination) {
    const dx = mx(route.destination.lon);
    const dy = my(route.destination.lat);
    const w = lw(route.destination.name, 9) / 2;
    taken.push([dx - w, dy + 28 / scale - lh, dx + w, dy + 28 / scale + 2 / scale], [dx - 8 / scale, dy - 8 / scale, dx + 8 / scale, dy + 8 / scale]);
  }
  const place = (cx: number, base: number, name: string, size: number) => {
    const w = lw(name, size) / 2;
    for (let k = 0; k < 14; k++) {
      const y = base + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * lh;
      const box: [number, number, number, number] = [cx - w, y - lh, cx + w, y + 2 / scale];
      if (!taken.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) {
        taken.push(box);
        return y;
      }
    }
    return base;
  };
  return (
    <g className="mv-trek-layer">
      {people.map((q) => {
        const from = q.pts[idx];
        const to = q.pts[Math.min(idx + 1, q.pts.length - 1)];
        const x = from[0] + (to[0] - from[0]) * (idx >= y1 - y0 ? 0 : ease);
        const y = from[1] + (to[1] - from[1]) * (idx >= y1 - y0 ? 0 : ease);
        const cx = x;
        const cy = y;
        const on = picked === q.id;
        // only the people who are moving right now: their dot is between two different places
        const moving = idx < y1 - y0 && Math.hypot(to[0] - from[0], to[1] - from[1]) > 0.05;
        return (
          <g
            key={q.id}
            className="mv-trek-hit"
            onClick={() => {
              setPicked(q.id);
              onPick(q.id);
            }}
          >
            <circle cx={cx} cy={cy} r={8 / scale} className="mv-trek-target" />
            <circle cx={cx} cy={cy} r={(on ? 4.6 : 3.2) / scale} className={`mv-trek-person${q.near ? '' : ' est'}${on ? ' on' : ''}`} style={q.near ? { fill: q.color } : { stroke: q.color }}>
              <title>{`${q.name} \u2013 ${q.place}${q.near ? '' : ' (estimated from their nearest record)'}`}</title>
            </circle>
            {(on || moving) && (
              <text x={cx} y={place(cx, cy + 11 / scale, q.name, on ? 9 : 7.5)} fontSize={(on ? 9 : 7.5) / scale} textAnchor="middle" className="mv-trek-name">
                {q.name}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}
