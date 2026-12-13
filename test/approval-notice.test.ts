import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error plain JavaScript module
import { pendingCount, plan, run } from '../scripts/approval-notice.mjs';

test('the issue is created, updated, closed or left alone, and a repeated count stays quiet', () => {
  assert.equal(plan({ count: 0, open: undefined }).action, 'none');
  assert.equal(plan({ count: 2, open: undefined }).action, 'create');
  assert.equal(plan({ count: 2, open: { number: 1, count: 2 } }).action, 'none', 'same count: no daily nagging');
  assert.equal(plan({ count: 3, open: { number: 1, count: 2 } }).action, 'update');
  assert.equal(plan({ count: 0, open: { number: 1, count: 2 } }).action, 'close');
});

const cf = (n: number) => async (_m: string, p: string) => (p.startsWith('/d1/database?') ? { result: [{ name: 'family-tree-db', uuid: 'u1' }] } : { result: [{ results: [{ n }] }] });

test('the count comes from the database', async () => {
  assert.equal(await pendingCount(cf(4)), 4);
});

test('the issue holds only a count: never an email address, and never the site\'s address (the repo may be public)', async () => {
  const sent: Array<{ method: string; path: string; body?: { title?: string; body?: string } }> = [];
  const gh = async (method: string, path: string, body?: { title?: string; body?: string }) => {
    sent.push({ method, path, body });
    return method === 'GET' ? [] : {};
  };
  const r = await run({ call: cf(2), gh, adminUrl: 'https://site.test/admin', owner: 'someone' });
  assert.deepEqual(r, { count: 2, action: 'create' });
  const create = sent.find((s) => s.method === 'POST')!;
  assert.equal(create.body!.title, 'Approvals waiting: 2');
  assert.ok(!create.body!.body!.includes('site.test'), 'no site address');
  assert.ok(!/@[a-z0-9.-]+\.[a-z]{2,}/i.test(create.body!.body!), 'no email addresses');
});

test('an existing issue is closed when no one is waiting, and updated when the number grows', async () => {
  const calls: string[] = [];
  const open = [{ number: 7, title: 'Approvals waiting: 1' }];
  const gh = async (m: string, p: string) => (calls.push(`${m} ${p}`), m === 'GET' ? open : {});
  assert.equal((await run({ call: cf(0), gh, adminUrl: 'u', owner: 'o' })).action, 'close');
  assert.ok(calls.includes('PATCH /issues/7'));
  calls.length = 0;
  assert.equal((await run({ call: cf(3), gh, adminUrl: 'u', owner: 'o' })).action, 'update');
  assert.ok(calls.includes('POST /issues/7/comments'));
});
