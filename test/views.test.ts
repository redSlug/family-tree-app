import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { buildView, type ScopeDef } from '../worker/shared/views';

// Runs when the family data is present (DATA_DIR, or ./data).
const DATA = process.env.DATA_DIR ?? path.join(process.cwd(), 'data');
const ready = fs.existsSync(path.join(DATA, 'family.json'));

test('a scope never contains private notes or living names', { skip: !ready }, () => {
  const family = JSON.parse(fs.readFileSync(path.join(DATA, 'family.json'), 'utf8'));
  const scopes: ScopeDef[] = JSON.parse(fs.readFileSync(path.join(DATA, 'scopes.json'), 'utf8')).scopes;
  const history = JSON.parse(fs.readFileSync(path.join(DATA, 'history.json'), 'utf8'));
  // Places to visit too, when the data has them.
  const locFile = path.join(DATA, 'locations.json');
  const locations = fs.existsSync(locFile) ? JSON.parse(fs.readFileSync(locFile, 'utf8')) : undefined;
  const input = { family, scopes, history, files: new Set<string>(), locations };
  const livingNames = family.people.filter((p: { living?: boolean; generic?: boolean }) => p.living && !p.generic).map((p: { name: string }) => p.name);
  for (const layer of ['all', ...scopes.map((s) => s.id)]) {
    const json = JSON.stringify(buildView(input, layer)!.tree);
    assert.ok(!json.includes('privateNotes'), `${layer} has private notes`);
    for (const n of livingNames) assert.ok(!json.includes(n), `${layer} leaks a living name`);
  }
});

test('the whole tree opens at the data\'s own root, shows the generic boxes as they are, and keeps real living people hidden', { skip: !ready }, () => {
  const family = JSON.parse(fs.readFileSync(path.join(DATA, 'family.json'), 'utf8'));
  const scopes: ScopeDef[] = JSON.parse(fs.readFileSync(path.join(DATA, 'scopes.json'), 'utf8')).scopes;
  const history = JSON.parse(fs.readFileSync(path.join(DATA, 'history.json'), 'utf8'));
  const input = { family, scopes, history, files: new Set<string>() };
  const all = buildView(input, 'all')!.tree;
  assert.equal(all.defaultRoot, family.defaultRoot, 'opens where the data says');
  // Generic stand-in boxes (such as "Offspring") are shown exactly as written, never blanked out like a living person.
  for (const g of family.people.filter((p: { generic?: boolean }) => p.generic)) {
    const shown = all.people.find((p) => p.id === g.id);
    assert.ok(shown && shown.name === g.name && !shown.redacted, `generic box ${g.id} is shown as written`);
  }
  const livingLeft = family.people.filter((p: { living?: boolean; generic?: boolean }) => p.living && !p.generic).length;
  assert.equal(all.people.filter((p) => p.redacted).length, livingLeft, 'every real living person is still blanked out');
  // Every family side's own people are also in the whole tree.
  for (const s of scopes) {
    const side = buildView(input, s.id)!.tree;
    for (const p of side.people.filter((q) => !q.redacted)) assert.ok(all.people.some((q) => q.id === p.id), `${s.id}: ${p.id} is in the whole tree`);
  }
});

test('a place picture about no one goes to every family side; any other record about no one, or a private one, does not', () => {
  const person = (id: string, fatherId?: string) => ({ id, name: id, fatherId });
  const family = {
    title: 'T',
    defaultRoot: 'a',
    publicDefaultRoot: 'a',
    people: [person('a'), person('b')],
    unions: [],
    sources: [
      { id: 'world', title: 'A canal', type: 'place', image: 'x.jpg', people: [] },
      { id: 'world-private', title: 'Hidden', type: 'place', image: 'x.jpg', people: [], private: true },
      { id: 'loose-record', title: 'A record', type: 'census', image: 'x.jpg', people: [] },
      { id: 'b-place', title: 'B town', type: 'place', image: 'x.jpg', people: ['b'] },
    ],
    views: { sides: [{ label: 'A side', roots: ['a'] }, { label: 'B side', roots: ['b'] }] },
  };
  const scopes: ScopeDef[] = [{ id: 'side-a', label: 'A side', root: 'a', start: 'a', sideIndex: 0 }];
  const files = new Set(family.sources.map((s) => `media/${s.id}.webp`));
  const view = buildView({ family: family as never, scopes, history: { kinds: [], events: [], headlines: [] }, files }, 'side-a')!;
  assert.deepEqual(view.tree.sources.map((s) => s.id), ['world']);
  assert.ok(view.media.has('media/world.webp'));
  assert.ok(!view.media.has('media/b-place.webp'));
});
