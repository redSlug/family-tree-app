import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { locImages, locMediaId } from '../worker/shared/places';
import { buildView, type ScopeDef } from '../worker/shared/views';

// The made-up sample family and its made-up places (never the real data).
const DIR = path.join(process.cwd(), 'test', 'fixtures', 'sample-family');
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
const family = read('family.json');
const history = read('history.json');
const locations = read('locations.json');
const scopes: ScopeDef[] = [{ id: 'sample-side', label: 'Sample', root: 'p-b', start: 'p-e', sideIndex: 0 }];
const photo = `media/${locMediaId('captures/sample/office-note.png')}`;
const files = new Set([`${photo}.webp`, `${photo}.thumb.webp`]);
const input = { family, scopes, history, files, locations };
const view = (layer: string) => buildView(input, layer)!;
const ids = (layer: string) => (view(layer).tree.locations ?? []).map((p) => p.id).sort();

test('the admin sees every place, including a living person\'s and screenshots not tied to a record', () => {
  const v = view('admin');
  assert.deepEqual(ids('admin'), ['des-moines', 'fictional-grove-cemetery', 'hamburg-de', 'oakland', 'oakland-12-example-st', 'oakland-5-placeholder-ln', 'sample-hill-cemetery']);
  const cemetery = v.tree.locations!.find((p) => p.id === 'sample-hill-cemetery')!;
  assert.equal(cemetery.photos.length, 1);
  assert.ok(v.media.has(`${photo}.webp`), 'the admin may fetch the photo');
});

test('the whole tree drops living people\'s visits, places left empty, unknown records, and text naming a hidden person', () => {
  const v = view('all');
  assert.deepEqual(ids('all'), ['des-moines', 'fictional-grove-cemetery', 'hamburg-de', 'oakland', 'oakland-12-example-st', 'sample-hill-cemetery']);
  const json = JSON.stringify(v.tree.locations);
  assert.ok(!json.includes('Adam Example'), 'no living name');
  assert.ok(!json.includes('no-such-record'), 'evidence pointing at a record the viewer lacks is dropped');
  const cemetery = v.tree.locations!.find((p) => p.id === 'sample-hill-cemetery')!;
  assert.equal(cemetery.photos.length, 0, 'screenshots not tied to a record are admin only');
  assert.ok(!v.media.has(`${photo}.webp`), 'and their files may not be fetched');
  assert.equal(v.tree.locations!.find((p) => p.id === 'des-moines')!.lookFor, undefined);
});

test('a family side sees only places where its own people were', () => {
  assert.deepEqual(ids('sample-side'), ['des-moines', 'fictional-grove-cemetery']);
  for (const p of view('sample-side').tree.locations!) for (const v of p.visits) assert.ok(['p-e', 'p-f'].includes(v.personId));
});

test('no locations.json means no places, not an error', () => {
  assert.deepEqual(buildView({ family, scopes, history, files }, 'all')!.tree.locations, []);
});

test('place pictures get short, stable, safe media names', () => {
  const list = locImages(locations);
  assert.equal(list.length, 1);
  assert.match(list[0].id, /^loc-[0-9a-f]{16}$/);
  assert.equal(locMediaId('captures/sample/office-note.png'), list[0].id);
});

test('theme tags pass through for the theme tours, and odd tags are dropped', () => {
  const p = view('admin').tree.locations!.find((x) => x.id === 'fictional-grove-cemetery')!;
  assert.deepEqual(p.themes, ['native-american']);
  assert.deepEqual(p.themeNotes, { 'native-american': 'A made-up note about the land this cemetery stands on.' });
  const other = view('admin').tree.locations!.find((x) => x.id === 'oakland')!;
  assert.equal(other.themes, undefined);
});
