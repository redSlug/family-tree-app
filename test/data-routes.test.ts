import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mediaKey, routeData, treeKey, validLayer } from '../worker/shared/data-routes';

const access = {
  'media/a.webp': ['admin', 'all', 'scope-a'],
  'media/secret.webp': ['admin'],
  'media/b.webp': ['admin', 'all', 'scope-b'],
};

test('each layer gets its own tree file', () => {
  assert.equal(treeKey('all'), 'tree.json');
  assert.equal(treeKey('admin'), 'tree-admin.json');
  assert.equal(treeKey('scope-a'), 'tree-scope-a.json');
});

test('layers that could climb out of the folder are rejected', () => {
  for (const bad of ['', '../x', 'a/b', 'A', 'x.json', 'a b']) assert.equal(validLayer(bad), false, bad);
  assert.equal(treeKey('../admin'), undefined);
});

test('media is only served to layers on its access list', () => {
  assert.equal(mediaKey('/media/a.webp', 'scope-a', access), 'media/a.webp');
  assert.equal(mediaKey('/media/a.webp', 'scope-b', access), undefined);
  assert.equal(mediaKey('/media/secret.webp', 'all', access), undefined);
  assert.equal(mediaKey('/media/secret.webp', 'admin', access), 'media/secret.webp');
});

test('unknown, odd or traversal media paths are refused', () => {
  for (const p of ['/media/nope.webp', '/media/../tree-admin.json', '/media/%2e%2e/x', '/media/.hidden', '/media/a/b.webp', '/data/tree.json']) {
    assert.equal(mediaKey(p, 'admin', access), undefined, p);
  }
});

test('routing sends data requests to the right file and everything else nowhere', () => {
  const who = { email: 'x@example.com', layer: 'scope-a' };
  assert.deepEqual(routeData('/data/tree.json', who, access), { kind: 'tree', key: 'tree-scope-a.json' });
  assert.deepEqual(routeData('/data/history.json', who, access), { kind: 'history', key: 'history-scope-a.json' });
  assert.deepEqual(routeData('/media/a.webp', who, access), { kind: 'media', key: 'media/a.webp' });
  assert.deepEqual(routeData('/media/b.webp', who, access), { kind: 'none' });
  assert.deepEqual(routeData('/data/tree-admin.json', who, access), { kind: 'none' });
});
