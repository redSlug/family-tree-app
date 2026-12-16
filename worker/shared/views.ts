/**
 * Works out what one signed-in person may see, straight from the full family data. Pure code: no files, no Cloudflare APIs.
 * Used by the private Worker on each request (so nothing has to be built or uploaded per audience) and by the build script.
 *
 * Layers: 'admin' = everything; 'all' = the whole tree for approved people (living redacted, private notes and sources removed);
 * any scope id from scopes.json = one family side (ancestors of its root, everyone descended from them, partners as name-only boxes).
 */
import type { FamilyData, Person, Source, TreeData, Union } from '../../src/types';
import { placesFor, type LocationsFile } from './places';

export interface ScopeDef {
  id: string;
  label: string;
  /** The page title for someone in this scope; the family's own title when left out */
  title?: string;
  /** The person whose ancestors (and those ancestors' descendants) make up this scope */
  root: string;
  /** Where the chart opens for someone in this scope */
  start: string;
  /** Which entry of views.sides this scope matches */
  sideIndex: number;
}

export interface HistoryFile {
  kinds: unknown[];
  events: Array<{ side?: string }>;
  headlines: Array<{ side?: string }>;
}

export function redactPerson(p: Person): Person {
  return { id: p.id, name: 'Living relative', living: true, redacted: true, fatherId: p.fatherId, motherId: p.motherId };
}

export function stripPrivate(p: Person): Person {
  const { privateNotes: _privateNotes, ...rest } = p;
  return rest;
}

/** What anyone but the admin may receive. Living people get anonymous ids, because an id like "jane-doe" would leak a name. */
export function shareView(family: FamilyData) {
  const isLiving = (p: Person) => p.living && !p.generic;
  const livingIds = new Set(family.people.filter(isLiving).map((p) => p.id));
  const alias = new Map<string, string>();
  [...livingIds].forEach((id, i) => alias.set(id, `living-${i + 1}`));
  const rid = (id?: string) => (id ? (alias.get(id) ?? id) : id);

  const people = family.people
    .map((p) => {
      const q = isLiving(p) ? redactPerson(p) : stripPrivate(p);
      return { ...q, id: rid(q.id)!, fatherId: rid(q.fatherId), motherId: rid(q.motherId) };
    })
    .map((p) => JSON.parse(JSON.stringify(p)) as Person);
  const unions = family.unions.map((u) => {
    const partners = u.partners.map((x) => rid(x)!) as [string, string];
    return u.partners.some((x) => livingIds.has(x)) ? ({ id: u.id, partners } as Union) : { ...u, partners };
  });
  const sources = family.sources
    .filter((s) => !s.private && !s.containsLiving)
    .map((s) => ({ ...s, people: s.people.filter((id) => !livingIds.has(id)) }));
  return { people, unions, sources, rid, livingIds };
}

/** Ancestors of the root, plus everyone descended from any of those ancestors. */
export function scopeMembers(family: FamilyData, root: string): Set<string> {
  const byId = new Map(family.people.map((p) => [p.id, p]));
  const kids = new Map<string, string[]>();
  for (const p of family.people) {
    for (const par of [p.fatherId, p.motherId]) if (par) kids.set(par, [...(kids.get(par) ?? []), p.id]);
  }
  const ancestors = new Set<string>();
  const up = (id?: string) => {
    if (!id || ancestors.has(id) || !byId.has(id)) return;
    ancestors.add(id);
    up(byId.get(id)!.fatherId);
    up(byId.get(id)!.motherId);
  };
  up(root);
  const all = new Set(ancestors);
  const down = (id: string) => {
    for (const c of kids.get(id) ?? []) {
      if (!all.has(c)) {
        all.add(c);
        down(c);
      }
    }
  };
  ancestors.forEach(down);
  return all;
}

export interface ViewInput {
  family: FamilyData;
  scopes: ScopeDef[];
  history: HistoryFile;
  /** Names of the processed picture files that exist, e.g. "media/ab.webp", "media/ab.thumb.webp", "media/portrait-jane.webp" */
  files: Set<string>;
  /** Each picture's main colour and shape (media-info.json), if the data was published with it */
  mediaInfo?: Record<string, { color?: string; ratio?: number }>;
  /** The data repo's commit, written next to the data by the deploy (data-version.json) */
  dataBuild?: string;
  /** The data repo's locations.json (places to visit), if there is one */
  locations?: LocationsFile;
}

export interface View {
  tree: TreeData & { scope: string; sideIndex?: number };
  history: HistoryFile;
  /** Every media file this view may fetch */
  media: Set<string>;
  /** People whose comments and uploaded photos this viewer may see: never a living person (outside the admin view), never a name-only partner from the other family side */
  members: Set<string>;
}

/** The view for a layer, or undefined if the layer does not exist. */
export function buildView(input: ViewInput, layer: string): View | undefined {
  const { family, scopes, history, files, mediaInfo } = input;
  const sides = family.views?.sides ?? [];
  const meta = { title: family.title, generatedAt: new Date().toISOString(), dataBuild: input.dataBuild, places: family.places };

  // Pictures: a source has one if its web-sized file was made; a person has a portrait picture likewise.
  const withImage = (list: Source[]): Source[] =>
    list.filter((s) => files.has(`media/${s.id}.webp`)).map((s) => ({ ...s, src: `media/${s.id}.webp`, thumb: `media/${s.id}.thumb.webp`, ...mediaInfo?.[s.id] }));
  const withPortraits = (list: Person[]): Person[] =>
    list.map((p) => {
      if (!p.portrait || p.redacted) {
        const { portrait: _drop, ...rest } = p;
        return rest;
      }
      return files.has(`media/portrait-${p.id}.webp`) ? { ...p, portraitSrc: `media/portrait-${p.id}.webp` } : p;
    });
  const mediaOf = (people: Person[], sources: Source[]) => {
    const set = new Set<string>();
    people.forEach((p) => p.portraitSrc && set.add(p.portraitSrc));
    sources.forEach((s) => {
      if (s.src) set.add(s.src);
      if (s.thumb) set.add(s.thumb);
    });
    return set;
  };

  const full: FamilyData = { ...family, people: withPortraits(family.people) };

  // Places to visit: only visits by people in `members`, only records in `sources`. Adds the places' own pictures to `media`.
  const placesOf = (people: Person[], members: Set<string>, sources: Source[], media: Set<string>, admin: boolean) => {
    const { places, media: extra } = placesFor(input.locations, {
      people: new Map(people.filter((p) => members.has(p.id)).map((p) => [p.id, p])),
      sources: new Map(sources.map((s) => [s.id, s])),
      files,
      admin,
      hiddenNames: admin ? [] : family.people.filter((p) => !p.generic && !members.has(p.id)).map((p) => p.name),
    });
    extra.forEach((f) => media.add(f));
    return places;
  };

  if (layer === 'admin') {
    const sources = withImage(full.sources);
    const media = mediaOf(full.people, sources);
    const members = new Set(full.people.map((p) => p.id));
    const locations = placesOf(full.people, members, sources, media, true);
    return {
      tree: { ...meta, defaultRoot: family.defaultRoot, views: family.views, people: full.people, unions: full.unions, sources, locations, mode: 'public', scope: 'admin' },
      history,
      media,
      members,
    };
  }

  const share = shareView(full);
  const viewsFor = (keep: Set<string>) => ({
    ...family.views,
    sides: sides.map((s) => ({ ...s, roots: s.roots.map((r) => share.rid(r)!).filter((r) => keep.has(r)) })),
  });

  if (layer === 'all') {
    const ids = new Set(share.people.map((p) => p.id));
    const sources = withImage(share.sources);
    const media = mediaOf(share.people, sources);
    const members = new Set(share.people.filter((p) => !p.redacted && !p.generic).map((p) => p.id));
    const locations = placesOf(share.people, members, sources, media, false);
    return {
      // The whole tree opens at the tree's root when that is shown; otherwise at the public starting person.
      tree: { ...meta, defaultRoot: ids.has(family.defaultRoot) ? family.defaultRoot : share.rid(family.publicDefaultRoot)!, views: viewsFor(ids), people: share.people, unions: share.unions, sources, locations, mode: 'public', scope: 'all' },
      history,
      media,
      members,
    };
  }

  const def = scopes.find((s) => s.id === layer);
  if (!def) return undefined;
  const members = new Set([...scopeMembers(full, def.root)].map((id) => share.rid(id)!));
  // The partner from the other family is kept as a name-only box with no parents.
  const stubs = new Set<string>();
  for (const u of share.unions) {
    const [a, b] = u.partners;
    if (members.has(a) && !members.has(b)) stubs.add(b);
    if (members.has(b) && !members.has(a)) stubs.add(a);
  }
  const keep = new Set([...members, ...stubs]);
  const people = share.people
    .filter((p) => keep.has(p.id))
    .map((p) => {
      const q = { ...p };
      if (stubs.has(p.id)) {
        delete q.fatherId;
        delete q.motherId;
      }
      if (q.fatherId && !keep.has(q.fatherId)) delete q.fatherId;
      if (q.motherId && !keep.has(q.motherId)) delete q.motherId;
      return q;
    });
  const unions = share.unions.filter((u) => u.partners.every((x) => keep.has(x)));
  // A file may only go to a scope if everyone on it is in that scope. A picture of a place or its time that is about no one
  // (e.g. one shown with a world event) goes to every scope.
  const sources = withImage(
    share.sources.filter((s) => (s.people.length > 0 ? s.people.every((id) => keep.has(share.rid(id)!)) : s.type === 'place')),
  );
  const label = sides[def.sideIndex]?.label ?? def.label;
  const hist = (list: Array<{ side?: string }>) => list.filter((x) => !x.side || label.includes(x.side));
  const media = mediaOf(people, sources);
  const seen = new Set(people.filter((p) => members.has(p.id) && !p.redacted && !p.generic).map((p) => p.id));
  const locations = placesOf(people, seen, sources, media, false);
  return {
    tree: { ...meta, title: def.title ?? meta.title, defaultRoot: share.rid(def.start)!, views: viewsFor(keep), people, unions, sources, locations, mode: 'public', scope: def.id, sideIndex: def.sideIndex },
    history: { ...history, events: hist(history.events), headlines: hist(history.headlines) },
    media,
    members: seen,
  };
}
