import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audioType, handleContrib, LIMITS, pictureType, withAddedPortraits, type ContribEnv } from '../worker/private/contrib';
import type { View } from '../worker/shared/views';

/** An in-memory stand-in for the D1 tables the comments and photos code uses. */
function fakeDb(seed: { users?: Array<{ email: string; can_contribute: number }>; comments?: any[]; uploads?: any[]; recordings?: any[]; commentsToday?: number; privateEmails?: string[] } = {}) {
  const users = seed.users ?? [];
  const comments: any[] = seed.comments ?? [];
  const privateEmails = seed.privateEmails ?? [];
  const uploads: any[] = seed.uploads ?? [];
  const recordings: any[] = seed.recordings ?? [];
  let nextId = comments.length + 1;
  const run = (sql: string, a: unknown[]) => {
    if (sql.startsWith('SELECT can_contribute FROM users')) return users.find((u) => u.email === a[0]) ?? null;
    if (sql.startsWith('SELECT email, display_name FROM users')) return users.filter((u: any) => u.display_name).map((u: any) => ({ email: u.email, display_name: u.display_name }));
    if (sql === 'SELECT email FROM users') return users.map((u) => ({ email: u.email }));
    if (sql.startsWith('INSERT INTO users')) { const u: any = users.find((x) => x.email === a[0]); if (u) u.display_name = a[2]; else users.push({ email: a[0] as string, can_contribute: a[3], display_name: a[2] } as any); return 1; }
    if (sql.startsWith('SELECT COUNT(*) AS n FROM comments')) return { n: seed.commentsToday ?? comments.filter((c) => c.author === a[0]).length };
    if (sql.startsWith('SELECT COUNT(*) AS n FROM uploads')) return { n: uploads.filter((u) => u.author === a[0]).length };
    if (sql.startsWith('SELECT email FROM users WHERE private_additions')) return privateEmails.map((email) => ({ email }));
    if (sql.startsWith('INSERT INTO comments')) return comments.push({ id: nextId++, person_id: a[0], author: a[1], body: a[2], audience: a[3], private: a[4], created_at: '2026-01-01 00:00:00', removed: 0 });
    if (sql.startsWith('SELECT id, person_id, author, body, audience, private, created_at FROM comments WHERE person_id')) return comments.filter((c) => c.person_id === a[0] && !c.removed);
    if (sql.startsWith('SELECT author, audience, private FROM comments')) return comments.find((c) => String(c.id) === String(a[0]) && !c.removed) ?? null;
    if (sql.startsWith('UPDATE comments SET body')) return comments.filter((c) => String(c.id) === String(a[2])).forEach((c) => ((c.body = a[0]), (c.private = a[1])));
    if (sql.startsWith('UPDATE uploads SET title')) return uploads.filter((u) => u.id === a[5]).forEach((u) => ((u.title = a[0]), (u.description = a[3]), (u.private = a[4])));
    if (sql.startsWith('UPDATE recordings SET title')) return recordings.filter((u) => u.id === a[2]).forEach((u) => ((u.title = a[0]), (u.private = a[1])));
    if (sql.startsWith('UPDATE comments SET removed')) return comments.filter((c) => String(c.id) === String(a[0])).forEach((c) => (c.removed = 1));
    if (sql.startsWith('SELECT author, audience, private FROM uploads')) return uploads.find((u) => u.id === a[0] && !u.removed) ?? null;
    if (sql.startsWith('UPDATE uploads SET removed')) return uploads.filter((u) => u.id === a[0]).forEach((u) => (u.removed = 1));
    if (sql.startsWith('SELECT * FROM uploads WHERE id')) return uploads.find((u) => u.id === a[0] && !u.removed) ?? null;
    if (sql.startsWith('SELECT * FROM uploads WHERE removed')) return uploads.filter((u) => !u.removed);
    if (sql.startsWith('SELECT * FROM uploads WHERE person_id')) return uploads.filter((u) => u.person_id === a[0] && !u.removed);
    if (sql.startsWith('INSERT INTO uploads')) return uploads.push({ id: a[0], person_id: a[1], author: a[2], title: a[3], date: a[4], place: a[5], description: a[6], living: a[7], ext: a[8], bytes: a[9], audience: a[10], private: a[11], created_at: '2026-01-01 00:00:00', removed: 0 });
    if (sql.startsWith('SELECT COUNT(*) AS n FROM recordings')) return { n: recordings.filter((u) => u.author === a[0]).length };
    if (sql.startsWith('SELECT * FROM recordings WHERE id')) return recordings.find((u) => u.id === a[0] && !u.removed) ?? null;
    if (sql.startsWith('SELECT * FROM recordings WHERE person_id')) return recordings.filter((u) => u.person_id === a[0] && !u.removed);
    if (sql.startsWith('SELECT author, audience, private FROM recordings')) return recordings.find((u) => u.id === a[0] && !u.removed) ?? null;
    if (sql.startsWith('UPDATE recordings SET removed')) return recordings.filter((u) => u.id === a[0]).forEach((u) => (u.removed = 1));
    if (sql.startsWith('INSERT INTO recordings')) return recordings.push({ id: a[0], person_id: a[1], author: a[2], title: a[3], description: a[4], living: a[5], ext: a[6], bytes: a[7], seconds: a[8], audience: a[9], private: a[10], created_at: '2026-01-01 00:00:00', removed: 0 });
    throw new Error(`unexpected SQL: ${sql}`);
  };
  const stmt = (sql: string, a: unknown[] = []) => ({
    bind: (...b: unknown[]) => stmt(sql, b),
    first: async () => run(sql, a),
    all: async () => ({ results: run(sql, a) }),
    run: async () => (run(sql, a), {}),
  });
  return { db: { prepare: (sql: string) => stmt(sql) } as unknown as D1Database, comments, uploads, recordings, users };
}
function fakeBucket() {
  const files = new Map<string, Uint8Array>();
  return { bucket: { put: async (k: string, v: Uint8Array) => void files.set(k, v), get: async (k: string) => (files.has(k) ? { body: files.get(k) } : null) } as unknown as R2Bucket, files };
}
/** A viewer on one family side: may see Ann and Bob, not Cara (other side) or anyone living. */
const sideView = { members: new Set(['ann-example', 'bob-example']) } as unknown as View;
const adminView = { members: new Set(['ann-example', 'bob-example', 'cara-sample', 'living-1']) } as unknown as View;
const admin = { email: 'boss@example.test', layer: 'admin' };
const kin = { email: 'kin@example.test', layer: 'side-a' };
const other = { email: 'other@example.test', layer: 'side-a' };
const ORIGIN = 'https://site.test';
const postJson = (path: string, body: unknown, origin = ORIGIN) => new Request(ORIGIN + path, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const get = (path: string) => new Request(ORIGIN + path);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
const photoForm = (person: string, extra: Record<string, string> = {}, file: Uint8Array = JPEG) => {
  const f = new FormData();
  f.set('person', person);
  f.set('title', 'Farm in 1910');
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  f.set('file', new File([file], 'a.jpg', { type: 'image/jpeg' }));
  f.set('thumb', new File([file], 'a.thumb.jpg', { type: 'image/jpeg' }));
  return new Request(ORIGIN + '/api/photos', { method: 'POST', headers: { origin: ORIGIN }, body: f });
};
const env = (mode: string | undefined, db: D1Database, bucket = fakeBucket().bucket): ContribEnv => ({ DB: db, DATA: bucket, CONTRIBUTIONS: mode });

test('with the switch off only the admin can add; with "comments" relatives can comment but nobody but the admin adds photos', async () => {
  const { db } = fakeDb({ users: [{ email: kin.email, can_contribute: 1 }] });
  assert.equal((await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'Hi' }), env(undefined, db), kin, sideView))!.status, 403);
  assert.equal((await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'Hi' }), env(undefined, db), admin, adminView))!.status, 200);
  assert.equal((await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'Hi' }), env('comments', db), kin, sideView))!.status, 200);
  assert.equal((await handleContrib(photoForm('ann-example'), env('comments', db), kin, sideView))!.status, 403);
});

test('with the switch on any approved relative can comment, but photos need the admin\'s tick', async () => {
  const { db } = fakeDb({ users: [{ email: other.email, can_contribute: 0 }] });
  assert.equal((await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'Hi' }), env('on', db), other, sideView))!.status, 200);
  assert.equal((await handleContrib(photoForm('ann-example'), env('on', db), other, sideView))!.status, 403);
});

test('a family side never sees, or adds to, people outside its view (the other side, living people)', async () => {
  const { db } = fakeDb({ users: [{ email: kin.email, can_contribute: 1 }], comments: [{ id: 1, person_id: 'cara-sample', author: admin.email, body: 'Other side', created_at: 'x', removed: 0 }] });
  const res = await handleContrib(get('/api/comments?person=cara-sample'), env('on', db), kin, sideView);
  assert.deepEqual(await res!.json(), { items: [] });
  assert.equal((await handleContrib(postJson('/api/comments', { person: 'cara-sample', body: 'Hi' }), env('on', db), kin, sideView))!.status, 404);
  assert.equal((await handleContrib(postJson('/api/comments', { person: 'living-1', body: 'Hi' }), env('on', db), kin, sideView))!.status, 404);
  assert.equal((await handleContrib(photoForm('cara-sample'), env('on', db), kin, sideView))!.status, 404);
});

test('a private photo is for its author and the admin only, in the list and as a file', async () => {
  const { db, uploads } = fakeDb({ users: [{ email: kin.email, can_contribute: 1 }] });
  const { bucket } = fakeBucket();
  assert.equal((await handleContrib(photoForm('ann-example', { private: '1' }), env('on', db, bucket), kin, sideView))!.status, 200);
  const id = uploads[0].id;
  assert.equal((await (await handleContrib(get('/api/photos?person=ann-example'), env('on', db, bucket), kin, sideView))!.json()).items.length, 1);
  assert.deepEqual((await (await handleContrib(get('/api/photos?person=ann-example'), env('on', db, bucket), other, sideView))!.json()).items, []);
  assert.equal((await handleContrib(get(`/photos/${id}.jpg`), env('on', db, bucket), other, sideView))!.status, 404);
  assert.equal((await (await handleContrib(get('/api/photos?person=ann-example'), env('on', db, bucket), admin, adminView))!.json()).items.length, 1);
  assert.equal((await handleContrib(get(`/photos/${id}.jpg`), env('on', db, bucket), admin, adminView))!.status, 200);
});

test('an ordinary photo is visible to the same side and served only to viewers who may see its person', async () => {
  const { db, uploads } = fakeDb({ users: [{ email: kin.email, can_contribute: 1 }] });
  const { bucket } = fakeBucket();
  await handleContrib(photoForm('bob-example'), env('on', db, bucket), kin, sideView);
  const id = uploads[0].id;
  assert.equal((await handleContrib(get(`/photos/${id}.thumb.jpg`), env('on', db, bucket), other, sideView))!.status, 200);
  const otherSide = { members: new Set(['cara-sample']) } as unknown as View;
  assert.equal((await handleContrib(get(`/photos/${id}.jpg`), env('on', db, bucket), other, otherSide))!.status, 404);
});

test('changes from another website are refused, and only real pictures are kept', async () => {
  const { db } = fakeDb({ users: [{ email: kin.email, can_contribute: 1 }] });
  assert.equal((await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'Hi' }, 'https://evil.test'), env('on', db), kin, sideView))!.status, 403);
  const notPicture = new TextEncoder().encode('<script>alert(1)</script>');
  assert.equal((await handleContrib(photoForm('ann-example', {}, notPicture), env('on', db), kin, sideView))!.status, 415);
  assert.equal(pictureType(JPEG), 'jpg');
  assert.equal(pictureType(notPicture), null);
});

test('only the author or the admin can remove something', async () => {
  const { db, comments } = fakeDb({ users: [{ email: kin.email, can_contribute: 1 }, { email: other.email, can_contribute: 1 }] });
  await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'Mine' }), env('on', db), kin, sideView);
  const del = (who: typeof kin, view: View) => handleContrib(new Request(`${ORIGIN}/api/comments?id=1`, { method: 'DELETE', headers: { origin: ORIGIN } }), env('on', db), who, view);
  assert.equal((await del(other, sideView))!.status, 403);
  assert.equal((await del(kin, sideView))!.status, 200);
  assert.equal(comments[0].removed, 1);
});

test('limits: comment length and comments per day (the admin is not limited)', async () => {
  const long = 'x'.repeat(LIMITS.commentChars + 1);
  const { db } = fakeDb({ users: [{ email: kin.email, can_contribute: 1 }] });
  assert.equal((await handleContrib(postJson('/api/comments', { person: 'ann-example', body: long }), env('on', db), kin, sideView))!.status, 400);
  const busy = fakeDb({ users: [{ email: kin.email, can_contribute: 1 }], commentsToday: LIMITS.commentsPerDay });
  assert.equal((await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'Hi' }), env('on', busy.db), kin, sideView))!.status, 429);
  assert.equal((await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'Hi' }), env('on', busy.db), admin, adminView))!.status, 200);
});

test('one family side never sees what the other side added; the admin sees both, and admin notes reach everyone', async () => {
  const { db, comments } = fakeDb({ users: [] });
  const bSide = { email: 'b@example.test', layer: 'side-b' };
  const bucket = fakeBucket().bucket;
  assert.equal((await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'From A' }), env('on', db), kin, sideView))!.status, 200);
  assert.equal((await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'From B' }), env('on', db), bSide, sideView))!.status, 200);
  assert.equal((await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'From admin' }), env('on', db), admin, adminView))!.status, 200);
  assert.deepEqual(comments.map((c) => c.audience), ['side-a', 'side-b', 'admin']);
  const bodies = async (who: typeof kin) => (await (await handleContrib(get('/api/comments?person=ann-example'), env('on', db), who, sideView))!.json()).items.map((c: any) => c.body);
  assert.deepEqual(await bodies(kin), ['From A', 'From admin']);
  assert.deepEqual(await bodies(bSide), ['From B', 'From admin']);
  assert.deepEqual(await bodies(admin), ['From A', 'From B', 'From admin']);
  // the other side cannot remove it either
  assert.equal((await handleContrib(new Request(ORIGIN + '/api/comments?id=2', { method: 'DELETE', headers: { origin: ORIGIN } }), env('on', db), kin, sideView))!.status, 404);

  // photos: same rule, in the list and as a file
  const { db: db2, uploads } = fakeDb({ users: [{ email: kin.email, can_contribute: 1 }] });
  const b2 = fakeBucket().bucket;
  assert.equal((await handleContrib(photoForm('ann-example'), env('on', db2, b2), kin, sideView))!.status, 200);
  const id = uploads[0].id;
  assert.equal(uploads[0].audience, 'side-a');
  assert.equal((await handleContrib(get(`/photos/${id}.jpg`), env('on', db2, b2), kin, sideView))!.status, 200);
  assert.equal((await handleContrib(get(`/photos/${id}.jpg`), env('on', db2, b2), bSide, sideView))!.status, 404);
  assert.deepEqual((await (await handleContrib(get('/api/photos?person=ann-example'), env('on', db2, b2), bSide, sideView))!.json()).items, []);
  void bucket;
});

test('old additions with no stamp are hidden from relatives', async () => {
  const { db } = fakeDb({ comments: [{ id: 1, person_id: 'ann-example', author: 'x', body: 'Old', audience: null, created_at: 'x', removed: 0 }] });
  assert.deepEqual((await (await handleContrib(get('/api/comments?person=ann-example'), env('on', db), kin, sideView))!.json()).items, []);
});

test('someone ticked private: only they and the admin see their comments and photos; everyone else on the side still sees the rest', async () => {
  const { db } = fakeDb({
    users: [{ email: kin.email, can_contribute: 1 }, { email: other.email, can_contribute: 1 }],
    privateEmails: [kin.email],
  });
  const b = fakeBucket().bucket;
  await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'Quiet' }), env('on', db, b), kin, sideView);
  await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'Open' }), env('on', db, b), other, sideView);
  await handleContrib(photoForm('ann-example'), env('on', db, b), kin, sideView);
  const bodies = async (who: typeof kin) => (await (await handleContrib(get('/api/comments?person=ann-example'), env('on', db, b), who, sideView))!.json()).items.map((c: any) => c.body);
  assert.deepEqual(await bodies(other), ['Open']);
  assert.deepEqual(await bodies(kin), ['Quiet', 'Open']);
  assert.deepEqual(await bodies(admin), ['Quiet', 'Open']);
  const photos = async (who: typeof kin) => (await (await handleContrib(get('/api/photos?person=ann-example'), env('on', db, b), who, sideView))!.json()).items;
  assert.equal((await photos(other)).length, 0);
  assert.equal((await photos(kin)).length, 1);
  const id = (await photos(kin))[0].id;
  assert.equal((await handleContrib(get(`/photos/${id}.jpg`), env('on', db, b), other, sideView))!.status, 404);
  assert.equal((await handleContrib(get(`/photos/${id}.jpg`), env('on', db, b), kin, sideView))!.status, 200);
});

test('an added photo stands in as a portrait only where there is none, and only for those who may see the photo', async () => {
  const { db, uploads } = fakeDb({ users: [{ email: kin.email, can_contribute: 1 }] });
  const e = env('on', db);
  await handleContrib(photoForm('ann-example'), e, kin, sideView);
  await handleContrib(photoForm('bob-example'), e, kin, sideView);
  const view = { ...sideView, tree: { people: [{ id: 'ann-example' }, { id: 'bob-example', portraitSrc: 'media/portrait-bob-example.webp' }] } } as unknown as View;
  const portraits = async (who: typeof kin) => (await withAddedPortraits(e, who, view)).people.map((p) => p.portraitSrc);
  assert.deepEqual(await portraits(kin), [`photos/${uploads[0].id}.thumb.jpg`, 'media/portrait-bob-example.webp']);
  assert.deepEqual(await portraits({ email: 'b@example.test', layer: 'side-b' }), [undefined, 'media/portrait-bob-example.webp']);
  uploads[0].private = 1;
  assert.deepEqual(await portraits(other), [undefined, 'media/portrait-bob-example.webp']);
  assert.equal((view.tree.people[0] as { portraitSrc?: string }).portraitSrc, undefined);
});

const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5, 6, 7, 8]);
const soundForm = (person: string, file: Uint8Array = WEBM) => {
  const f = new FormData();
  f.set('person', person);
  f.set('title', 'Grandpa tells the farm story');
  f.set('seconds', '42');
  f.set('file', new File([file], 'recording', { type: 'audio/webm' }));
  return new Request(ORIGIN + '/api/recordings', { method: 'POST', headers: { origin: ORIGIN }, body: f });
};

test('sound files are recognised by their first bytes, not by what the browser says', () => {
  assert.equal(audioType(WEBM), 'webm');
  assert.equal(audioType(new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20])), 'm4a');
  assert.equal(audioType(JPEG), null);
  assert.equal(audioType(new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0, 0, 0])), null);
});

test('recordings follow the photo rules: same permission, same visibility, same removal', async () => {
  const { db, recordings } = fakeDb({ users: [{ email: kin.email, can_contribute: 1 }, { email: other.email, can_contribute: 0 }] });
  const { bucket } = fakeBucket();
  assert.equal((await handleContrib(soundForm('ann-example'), env('on', db, bucket), other, sideView))!.status, 403);
  assert.equal((await handleContrib(soundForm('cara-sample'), env('on', db, bucket), kin, sideView))!.status, 404);
  assert.equal((await handleContrib(soundForm('ann-example', JPEG), env('on', db, bucket), kin, sideView))!.status, 415);
  assert.equal((await handleContrib(soundForm('ann-example', new Uint8Array(LIMITS.audioBytes + 1)), env('on', db, bucket), kin, sideView))!.status, 413);
  assert.equal((await handleContrib(soundForm('ann-example'), env('on', db, bucket), kin, sideView))!.status, 200);
  assert.equal(recordings[0].audience, 'side-a');
  const id = recordings[0].id;
  const items = async (who: typeof kin, view = sideView) => (await (await handleContrib(get('/api/recordings?person=ann-example'), env('on', db, bucket), who, view))!.json()).items;
  assert.equal((await items(kin)).length, 1);
  assert.equal((await handleContrib(get(`/recordings/${id}.webm`), env('on', db, bucket), kin, sideView))!.status, 200);
  assert.equal((await handleContrib(get(`/recordings/${id}.webm`), env('on', db, bucket), { email: 'b@example.test', layer: 'side-b' }, sideView))!.status, 404);
  assert.equal((await handleContrib(new Request(ORIGIN + `/api/recordings?id=${id}`, { method: 'DELETE', headers: { origin: ORIGIN } }), env('on', db, bucket), other, sideView))!.status, 403);
  assert.equal((await handleContrib(new Request(ORIGIN + `/api/recordings?id=${id}`, { method: 'DELETE', headers: { origin: ORIGIN } }), env('on', db, bucket), kin, sideView))!.status, 200);
  assert.equal((await items(kin)).length, 0);
});

test('private comments and recordings are for their author and the admin; only the author can edit', async () => {
  const { db, comments, recordings } = fakeDb({ users: [{ email: kin.email, can_contribute: 1 }] });
  const { bucket } = fakeBucket();
  const e = env('on', db, bucket);
  await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'Secret', private: true }), e, kin, sideView);
  await handleContrib(soundForm('ann-example', WEBM), e, kin, sideView);
  const items = async (path: string, who: typeof kin, view: View) => (await (await handleContrib(get(`${path}?person=ann-example`), e, who, view))!.json()).items;
  assert.equal((await items('/api/comments', kin, sideView))[0].private, true);
  assert.deepEqual(await items('/api/comments', other, sideView), []);
  assert.equal((await items('/api/comments', admin, adminView)).length, 1);
  const patch = (path: string, body: unknown, who: typeof kin, view: View) =>
    handleContrib(new Request(ORIGIN + path, { method: 'PATCH', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) }), e, who, view)!;
  // others, and the admin, cannot edit it; the author can, and can make it public again
  assert.equal((await patch(`/api/comments?id=${comments[0].id}`, { body: 'Changed' }, admin, adminView))!.status, 403);
  assert.equal((await patch(`/api/comments?id=${comments[0].id}`, { body: 'Changed' }, other, sideView))!.status, 404);
  assert.equal((await patch(`/api/comments?id=${comments[0].id}`, { body: 'Changed', private: false }, kin, sideView))!.status, 200);
  assert.equal((await items('/api/comments', other, sideView))[0].body, 'Changed');
  // a recording made private later disappears for others, file included
  assert.equal((await patch(`/api/recordings?id=${recordings[0].id}`, { title: 'New title', private: true }, kin, sideView))!.status, 200);
  assert.deepEqual(await items('/api/recordings', other, sideView), []);
  assert.equal((await handleContrib(get(`/recordings/${recordings[0].id}.webm`), e, other, sideView))!.status, 404);
  assert.equal((await handleContrib(get(`/recordings/${recordings[0].id}.webm`), e, kin, sideView))!.status, 200);
});

test('a chosen name is shown with comments, old ones too; with no name the email name shows', async () => {
  const { db } = fakeDb({ users: [{ email: kin.email, can_contribute: 0 }] });
  const get = async () => ((await (await handleContrib(new Request(ORIGIN + '/api/comments?person=ann-example'), env('on', db), kin, sideView))!.json()) as { items: Array<{ by: string }> }).items[0].by;
  await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'Hi' }), env('on', db), kin, sideView);
  assert.equal(await get(), 'kin');
  assert.equal((await handleContrib(postJson('/api/name', { name: '  Cousin K  ' }), env('on', db), kin, sideView))!.status, 200);
  assert.equal(await get(), 'Cousin K');
  assert.equal((await handleContrib(postJson('/api/name', { name: 'x'.repeat(41) }), env('on', db), kin, sideView))!.status, 400);
  await handleContrib(postJson('/api/name', { name: '' }), env('on', db), kin, sideView);
  assert.equal(await get(), 'kin');
});

test('two people cannot show the same name', async () => {
  const { db } = fakeDb({ users: [{ email: kin.email, can_contribute: 0 }, { email: other.email, can_contribute: 0 }] });
  const set = (who: typeof kin, name: string) => handleContrib(postJson('/api/name', { name }), env('on', db), who, sideView).then((r) => r!.status);
  assert.equal(await set(other, 'kin'), 409); // kin's email name, still shown for kin
  assert.equal(await set(kin, 'Cousin K'), 200);
  assert.equal(await set(other, 'cousin k'), 409);
  assert.equal(await set(kin, 'kin'), 200); // your own is fine
  assert.equal(await set(other, 'Cousin K'), 200); // freed when kin changed
});

test('the admin picking a name gets a row with photos ticked; items keep the email as author through renames', async () => {
  const { db, comments, users } = fakeDb();
  await handleContrib(postJson('/api/name', { name: 'Boss' }), env('on', db), admin, adminView);
  assert.equal((users as any[]).find((u) => u.email === admin.email).can_contribute, 1);
  await handleContrib(postJson('/api/comments', { person: 'ann-example', body: 'Hi' }), env('on', db), admin, adminView);
  await handleContrib(postJson('/api/name', { name: 'Someone New' }), env('on', db), admin, adminView);
  assert.equal(comments[0].author, admin.email);
});
