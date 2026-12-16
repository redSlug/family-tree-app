/**
 * Builds the files the hosted site serves, one set per kind of visitor, into out/:
 *
 *   tree.json            whole tree for approved people (living redacted, private items left out)
 *   tree-<scope>.json    one family side only (see scopes.json in the data folder)
 *   tree-admin.json      everything, for the admin only
 *   history[-<scope>].json  world-history events, side-tagged ones only for the matching scope
 *   media/*              every web-sized image and portrait (one folder)
 *   media-access.json    which layers may fetch each media file: { "media/x.webp": ["all", "scope-b", "admin"] }
 *
 * The Worker picks the file by the signed-in person's scope and checks media-access.json before serving a media file,
 * so people never receive anything outside their scope.
 *
 * Usage: DATA_DIR=../family-tree-data npm run layers
 */
import fs from 'node:fs';
import path from 'node:path';
import type { FamilyData, Person, Source, TreeData } from '../src/types';
import { DATA_DIR, locationSources, makeImages, makePortraits, readFamily, readLocations, shareView, validate } from './build-data';

interface ScopeDef {
  id: string;
  label: string;
  /** The person whose ancestors (and those ancestors' descendants) make up this scope */
  root: string;
  /** Where the chart opens for someone in this scope */
  start: string;
  /** Which entry of views.sides this scope matches: its side-tagged history and routes are shown */
  sideIndex: number;
}

const OUT = path.join(process.cwd(), 'out');
const MEDIA = path.join(OUT, 'media');

/** Ancestors of the root, plus everyone descended from any of those ancestors. */
function scopeMembers(family: FamilyData, root: string): Set<string> {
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

function write(name: string, data: unknown) {
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(data));
}

async function main() {
  const family = readFamily();
  validate(family);
  const scopes: ScopeDef[] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'scopes.json'), 'utf8')).scopes;
  const history = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'history.json'), 'utf8')) as {
    kinds: unknown[];
    events: Array<{ side?: string }>;
    headlines: Array<{ side?: string }>;
  };
  const sides = family.views?.sides ?? [];

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  // Images and portraits are made once, for every source and person, into one folder.
  // The places' own pictures (locations.json) go there too, as media/loc-*.webp; the Worker decides who may fetch them.
  const locs = locationSources(readLocations());
  const locIds = new Set(locs.map((s) => s.id));
  const withImages = new Map((await makeImages([...family.sources, ...locs], MEDIA)).filter((s) => !locIds.has(s.id)).map((s) => [s.id, s]));
  // Each picture's main colour and shape, for the private Worker to put on its sources (it builds them from the raw family.json).
  write('media-info.json', Object.fromEntries([...withImages].map(([id, s]) => [id, { color: s.color, ratio: s.ratio }])));
  const withPortraits = await makePortraits(family.people, family.sources, MEDIA);
  const full: FamilyData = { ...family, people: withPortraits };

  const access = new Map<string, Set<string>>();
  const allow = (layer: string, file?: string) => {
    if (!file) return;
    if (!access.has(file)) access.set(file, new Set());
    access.get(file)!.add(layer);
  };
  const imageSources = (list: Source[]) => list.filter((s) => withImages.has(s.id)).map((s) => ({ ...s, ...withImages.get(s.id)!, people: s.people }));
  const register = (layer: string, people: Person[], sources: Source[]) => {
    people.forEach((p) => allow(layer, p.portraitSrc));
    sources.forEach((s) => {
      allow(layer, s.src);
      allow(layer, s.thumb);
    });
  };
  const meta = { title: family.title, generatedAt: new Date().toISOString() };

  // Admin: everything.
  const adminSources = imageSources(full.sources);
  write('tree-admin.json', { ...meta, defaultRoot: family.defaultRoot, views: family.views, people: full.people, unions: full.unions, sources: adminSources, mode: 'public', scope: 'admin' } satisfies TreeData & { scope: string });
  register('admin', full.people, adminSources);
  write('history-admin.json', history);

  // Everyone approved: the shared view of the whole tree.
  const share = shareView(full);
  const viewsFor = (keep: Set<string>) => ({
    ...family.views,
    sides: sides.map((s) => ({ ...s, roots: s.roots.map((r) => share.rid(r)!).filter((r) => keep.has(r)) })),
  });
  const allIds = new Set(share.people.map((p) => p.id));
  const allSources = imageSources(share.sources);
  write('tree.json', { ...meta, defaultRoot: share.rid(family.publicDefaultRoot)!, views: viewsFor(allIds), people: share.people, unions: share.unions, sources: allSources, mode: 'public', scope: 'all' });
  register('all', share.people, allSources);
  write('history.json', history);
  console.log(`  tree.json         ${share.people.length} people, ${allSources.length} images`);

  // One file per scope.
  for (const def of scopes) {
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
    // A file may only go to a scope if everyone on it is in that scope.
    const sources = imageSources(share.sources.filter((s) => s.people.length > 0 && s.people.every((id) => keep.has(share.rid(id)!))));
    const label = sides[def.sideIndex]?.label ?? def.label;
    const hist = (list: Array<{ side?: string }>) => list.filter((x) => !x.side || label.includes(x.side));
    write(`tree-${def.id}.json`, {
      ...meta,
      defaultRoot: share.rid(def.start)!,
      views: viewsFor(keep),
      people,
      unions,
      sources,
      mode: 'public',
      scope: def.id,
      sideIndex: def.sideIndex,
    });
    write(`history-${def.id}.json`, { ...history, events: hist(history.events), headlines: hist(history.headlines) });
    register(def.id, people, sources);
    console.log(`  tree-${def.id}.json`.padEnd(20) + ` ${people.length} people (${stubs.size} partner boxes), ${sources.length} images`);
  }

  write('media-access.json', Object.fromEntries([...access].map(([f, l]) => [f, [...l].sort()])));
  console.log(`  media-access.json ${access.size} files`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
