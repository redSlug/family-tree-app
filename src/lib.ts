import { setHistory, type HistoryFile } from './history';
import { setPlaces } from './geo';
import { useCallback, useEffect, useState } from 'react';
import type { Person, Source, TreeData, Union } from './types';

export function yearOf(date?: string): string | undefined {
  return date?.match(/\d{4}/)?.[0];
}

/** "1885–1946", "~1887–?" etc. */
export function lifespan(p: Person): string {
  if (p.redacted) return '';
  const b = yearOf(p.birth?.date);
  const d = yearOf(p.death?.date);
  const approx = (dt?: string) => (dt && /abt|about|before|after|~/i.test(dt) ? '~' : '');
  if (p.living) return b ? `b. ${b}` : 'Living';
  if (!b && !d) return '';
  return `${b ? approx(p.birth?.date) + b : '?'}–${d ? approx(p.death?.date) + d : '?'}`;
}

export interface Index {
  byId: Map<string, Person>;
  childrenOf: Map<string, Person[]>;
  unionsOf: Map<string, Union[]>;
  sourcesOf: Map<string, Source[]>;
  sourceById: Map<string, Source>;
}

export function buildIndex(data: TreeData): Index {
  const byId = new Map(data.people.map((p) => [p.id, p]));
  const childrenOf = new Map<string, Person[]>();
  for (const p of data.people) {
    for (const parent of [p.fatherId, p.motherId]) {
      if (!parent) continue;
      const list = childrenOf.get(parent) ?? [];
      list.push(p);
      childrenOf.set(parent, list);
    }
  }
  const unionsOf = new Map<string, Union[]>();
  for (const u of data.unions) {
    for (const id of u.partners) {
      const list = unionsOf.get(id) ?? [];
      list.push(u);
      unionsOf.set(id, list);
    }
  }
  const sourceById = new Map(data.sources.map((s) => [s.id, s]));
  const sourcesOf = new Map<string, Source[]>();
  const add = (personId: string, s?: Source) => {
    if (!s) return;
    const list = sourcesOf.get(personId) ?? [];
    if (!list.includes(s)) list.push(s);
    sourcesOf.set(personId, list);
  };
  for (const s of data.sources) s.people.forEach((id) => add(id, s));
  for (const p of data.people) {
    [p.birth?.sources, p.death?.sources, ...(p.facts ?? []).map((f) => f.sources)].forEach((ids) =>
      ids?.forEach((id) => add(p.id, sourceById.get(id))),
    );
  }
  return { byId, childrenOf, unionsOf, sourcesOf, sourceById };
}

export function matches(p: Person, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle || p.redacted) return false;
  return [p.name, ...(p.aka ?? [])].some((n) => n.toLowerCase().includes(needle));
}

export function useTree() {
  const [data, setData] = useState<TreeData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [res, hres] = await Promise.all([
        fetch(`${import.meta.env.BASE_URL}data/tree.json?ts=${Date.now()}`),
        fetch(`${import.meta.env.BASE_URL}data/history.json?ts=${Date.now()}`),
      ]);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (!hres.ok) throw new Error(`history HTTP ${hres.status}`);
      setHistory((await hres.json()) as HistoryFile);
      const tree = (await res.json()) as TreeData;
      setPlaces(tree.places);
      setData(tree);
      setError(null);
    } catch (e) {
      setError(`Couldn't load the family data (${String(e)}). Run "npm run data" first.`);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, reload: load };
}

/** Full name → two-letter abbreviation (the app stores and shows the abbreviation). */
export const US_STATES: Record<string, string> = {
  Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO',
  Connecticut: 'CT', Delaware: 'DE', 'District of Columbia': 'DC', Florida: 'FL', Georgia: 'GA',
  Hawaii: 'HI', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA', Kansas: 'KS', Kentucky: 'KY',
  Louisiana: 'LA', Maine: 'ME', Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN',
  Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH',
  'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND',
  Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR', Pennsylvania: 'PA', 'Rhode Island': 'RI',
  'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT', Vermont: 'VT',
  Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY',
};

/** Short "where born" label for cards: "CA, USA", "Ireland", or "" */
export function birthShort(p: Person): string {
  const c = p.birth?.country;
  if (!c) return '';
  const st = p.birth?.state;
  return st ? `${st}, ${c}` : c;
}

/** A link from the data, only if it is an ordinary web address (never javascript: or data: links). */
export const webUrl = (u?: string): string | undefined => (u && /^https?:\/\//i.test(u.trim()) ? u.trim() : undefined);

export const asset =(path: string) => `${import.meta.env.BASE_URL}${path}`;
