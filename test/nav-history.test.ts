import assert from 'node:assert/strict';
import { test } from 'node:test';
import { historyStep, type Screen } from '../src/navHistory';

const about: Screen = { view: 'about', journeyList: true, selectedId: null, rootId: 'a', search: false, lightbox: null };
const tree: Screen = { ...about, view: 'tree' };
const person: Screen = { ...tree, selectedId: 'b' };

test('changing view or opening a person adds a history entry', () => {
  assert.equal(historyStep(about, tree, undefined), 'push');
  assert.equal(historyStep(tree, person, about), 'push');
  assert.equal(historyStep(tree, about, about), 'push'); // tapping the About tab is a new visit
});

test('closing something with the app buttons steps back instead of adding an entry', () => {
  assert.equal(historyStep(person, tree, tree), 'back');
  assert.equal(historyStep({ ...tree, search: true }, tree, tree), 'back');
  assert.equal(historyStep({ ...tree, lightbox: 's' }, tree, tree), 'back');
});

test('moving between people, or from search to a result, replaces the entry', () => {
  assert.equal(historyStep(person, { ...tree, selectedId: 'c' }, tree), 'replace');
  assert.equal(historyStep({ ...tree, search: true }, person, tree), 'replace');
});

test('nothing changes, nothing is written', () => {
  assert.equal(historyStep(tree, { ...tree }, about), 'none');
});
