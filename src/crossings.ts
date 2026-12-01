import type { Life } from './timeline';

/**
 * Atlantic crossings drawn on the Map map: a ship in the year a relative first appears in the United States after being born abroad,
 * and an aeroplane for Amelia Earhart's solo flight. The ship's port is not recorded in the tree, so every ship is drawn to New York harbour.
 */
export interface Crossing {
  id: string;
  year: number;
  /** Who is crossing, shown on the map and in the panel */
  who: string;
  /** Where from (a place name) */
  fromName: string;
  /** [lat, lon] */
  from: [number, number];
  to: [number, number];
  kind: 'ship' | 'plane';
  note?: string;
  personId?: string;
}

/** A middle-of-the-road point for a country, used when the person's birthplace is only known as a country. [lat, lon] */
const COUNTRY: Record<string, [number, number]> = {
  Germany: [51.0, 10.0],
  Ireland: [53.3, -7.8],
  Netherlands: [52.2, 5.3],
  England: [52.5, -1.5],
  Scotland: [56.5, -4.2],
  Luxembourg: [49.8, 6.1],
};
const NEW_YORK: [number, number] = [40.66, -74.0];

const inUs = (lat: number, lon: number) => lat > 24 && lat < 50 && lon > -125 && lon < -66;

/** One ship per foreign-born relative who later appears at a place in the United States, in the year they first do. */
export function shipArrivals(lives: Life[]): Crossing[] {
  const out: Crossing[] = [];
  for (const l of lives) {
    const country = l.person.birth?.country;
    if (!country || country === 'USA' || country === 'United States') continue;
    const first = l.events.find((e) => e.loc && inUs(e.loc.lat, e.loc.lon));
    if (!first) continue;
    const born = l.events.find((e) => e.kind === 'birth' && e.loc && !inUs(e.loc.lat, e.loc.lon));
    const from: [number, number] = born?.loc ? [born.loc.lat, born.loc.lon] : (COUNTRY[country] ?? [50, 5]);
    out.push({
      id: `ship-${l.person.id}`,
      year: first.year,
      who: l.person.name,
      fromName: born?.loc?.name ?? country,
      from,
      to: NEW_YORK,
      kind: 'ship',
      personId: l.person.id,
      note: `First appears in the United States in ${first.year}, at ${first.loc!.name}. The voyage may have been earlier; the port and the ship are not recorded, so the ship is drawn to New York.`,
    });
  }
  return out;
}

/** Amelia Earhart, 20–21 May 1932: the first woman to fly solo and non-stop across the Atlantic, Harbour Grace, Newfoundland to Culmore near Londonderry (Smithsonian, Pioneers of Flight). */
export const PLANES: Crossing[] = [
  {
    id: 'plane-earhart',
    year: 1932,
    who: 'Amelia Earhart',
    fromName: 'Harbour Grace, Newfoundland',
    from: [47.7, -53.2],
    to: [55.0, -7.3],
    kind: 'plane',
    note: 'On 20–21 May 1932 she flies solo and non-stop to Culmore, near Londonderry, Northern Ireland: the first woman to do it.',
  },
];
