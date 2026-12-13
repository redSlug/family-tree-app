/**
 * Real map outlines (Natural Earth, via the world-atlas and us-atlas packages) turned into SVG path strings
 * in the map's own units (2 per degree, see MapView). Loaded on demand so other views don't carry it.
 */
import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import landTopo from 'world-atlas/land-50m.json';
import countriesTopo from 'world-atlas/countries-50m.json';
import statesTopo from 'us-atlas/states-10m.json';

const mx = (lon: number) => (lon + 180) * 2;
const my = (lat: number) => (90 - lat) * 2;
const r2 = (n: number) => Math.round(n * 100) / 100;

type Line = number[][];
const lineToPath = (line: Line, close: boolean) =>
  line.map(([lon, lat], i) => `${i ? 'L' : 'M'}${r2(mx(lon))},${r2(my(lat))}`).join('') + (close ? 'Z' : '');

function landPath(): string {
  const topo = landTopo as unknown as Topology;
  const f = feature(topo, topo.objects.land as GeometryCollection);
  const parts: string[] = [];
  const collect = (g: { type: string; coordinates: unknown }) => {
    if (g.type === 'Polygon') for (const ring of g.coordinates as Line[]) parts.push(lineToPath(ring, true));
    else if (g.type === 'MultiPolygon') for (const poly of g.coordinates as Line[][]) for (const ring of poly) parts.push(lineToPath(ring, true));
  };
  if ('features' in f) for (const x of f.features) collect(x.geometry as never);
  else collect((f as { geometry: never }).geometry);
  return parts.join('');
}

function borderPath(topo: Topology, object: GeometryCollection): string {
  const m = mesh(topo, object, (a, b) => a !== b);
  return m.coordinates.map((line) => lineToPath(line, false)).join('');
}

export const LAND_PATH = landPath();
/** Country borders (where two countries meet). */
export const COUNTRY_BORDERS = (() => {
  const t = countriesTopo as unknown as Topology;
  return borderPath(t, t.objects.countries as GeometryCollection);
})();
/** Borders between US states. */
export const STATE_BORDERS = (() => {
  const t = statesTopo as unknown as Topology;
  return borderPath(t, t.objects.states as GeometryCollection);
})();
