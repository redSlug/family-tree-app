import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleAdmin } from '../worker/private/admin';

/** A tiny fake database that records every statement and its values. */
function fakeDb(rows: { users?: unknown[]; requests?: unknown[] } = {}) {
  const log: Array<{ sql: string; args: unknown[] }> = [];
  const stmt = (sql: string, args: unknown[] = []) => ({
    sql,
    args,
    bind: (...a: unknown[]) => stmt(sql, a),
    run: async () => (log.push({ sql, args }), {}),
    all: async () => ({ results: sql.includes('FROM users') ? (rows.users ?? []) : (rows.requests ?? []) }),
  });
  const db = { prepare: (sql: string) => stmt(sql), batch: async (list: Array<{ sql: string; args: unknown[] }>) => (list.forEach((s) => log.push({ sql: s.sql, args: s.args })), []) };
  return { db: db as unknown as D1Database, log };
}
const admin = { email: 'boss@example.test', layer: 'admin' };
const LAYERS = ['all', 'side-a', 'side-b'];
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://site.test${path}`, { method: 'POST', headers: { origin: 'https://site.test', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('only the admin layer can reach the admin page and API; everyone else gets a plain 404', async () => {
  const { db } = fakeDb();
  for (const layer of ['all', 'side-b', 'pending']) {
    for (const path of ['/admin', '/api/admin/state']) {
      const res = await handleAdmin(new Request(`https://site.test${path}`), { DB: db }, { email: 'x@y.z', layer }, LAYERS);
      assert.equal(res!.status, 404, `${layer} ${path}`);
    }
  }
  assert.equal(await handleAdmin(new Request('https://site.test/data/tree.json'), { DB: db }, admin, LAYERS), null, 'other paths are not handled here');
  assert.equal((await handleAdmin(new Request('https://site.test/admin'), { DB: db }, admin, LAYERS))!.status, 200);
});

test('approving saves the user with the chosen layer (as parameters) and clears their request', async () => {
  const { db, log } = fakeDb();
  const res = await handleAdmin(post('/api/admin/approve', { email: ' Kid@Example.Test ', layer: 'side-b' }), { DB: db }, admin, LAYERS);
  assert.equal(res!.status, 200);
  assert.deepEqual(log[0].args, ['kid@example.test', 'side-b']);
  assert.ok(!log[0].sql.includes('kid@'), 'values are never part of the SQL text');
  assert.ok(log[1].sql.startsWith('DELETE FROM access_requests'));
});

test('bad input is refused: layer admin or unknown, bad email, foreign origin, form posts', async () => {
  const { db, log } = fakeDb();
  const go = (req: Request) => handleAdmin(req, { DB: db }, admin, LAYERS).then((r) => r!.status);
  assert.equal(await go(post('/api/admin/approve', { email: 'a@b.co', layer: 'admin' })), 400, 'admin can never be granted');
  assert.equal(await go(post('/api/admin/approve', { email: 'a@b.co', layer: 'nope' })), 400);
  assert.equal(await go(post('/api/admin/approve', { email: "a@b.co'; DROP TABLE users;--", layer: 'all' })), 400);
  assert.equal(await go(post('/api/admin/approve', { email: 'a@b.co', layer: 'all' }, { origin: 'https://evil.test' })), 403, 'another site cannot do it');
  assert.equal(await go(post('/api/admin/approve', { email: 'a@b.co', layer: 'all' }, { 'content-type': 'application/x-www-form-urlencoded' })), 403);
  assert.equal(log.length, 0, 'nothing was written');
});

test('removing and dismissing delete the right rows; the state lists users and requests', async () => {
  const { db, log } = fakeDb({ users: [{ email: 'k@x.co', layer: 'side-b' }], requests: [{ email: 'w@x.co' }] });
  await handleAdmin(post('/api/admin/remove', { email: 'k@x.co' }), { DB: db }, admin, LAYERS);
  await handleAdmin(post('/api/admin/dismiss', { email: 'w@x.co' }), { DB: db }, admin, LAYERS);
  assert.ok(log[0].sql.startsWith('DELETE FROM users') && log[1].sql.startsWith('DELETE FROM access_requests'));
  const state = await (await handleAdmin(new Request('https://site.test/api/admin/state'), { DB: db }, admin, LAYERS))!.json() as { users: unknown[]; requests: unknown[]; layers: string[] };
  assert.equal(state.users.length, 1);
  assert.equal(state.requests.length, 1);
  assert.deepEqual(state.layers, LAYERS);
});

test('waiting requests are capped, and a known email is only refreshed', async () => {
  const { recordRequest, MAX_REQUESTS } = await import('../worker/private/admin');
  const batches: Array<Array<{ sql: string; args: unknown[] }>> = [];
  const db = {
    prepare: (sql: string) => ({ sql, args: [] as unknown[], bind(...a: unknown[]) { return { sql, args: a }; } }),
    batch: async (list: Array<{ sql: string; args: unknown[] }>) => (batches.push(list), []),
  } as unknown as D1Database;
  await recordRequest({ DB: db }, 'a@b.co');
  assert.equal(batches[0].length, 2);
  assert.ok(batches[0][0].sql.startsWith('UPDATE access_requests'));
  assert.ok(batches[0][1].sql.includes('INSERT OR IGNORE') && batches[0][1].sql.includes('COUNT(*) FROM access_requests) < ?'));
  assert.deepEqual(batches[0][1].args, ['a@b.co', MAX_REQUESTS]);
});
