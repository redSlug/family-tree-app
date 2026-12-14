/**
 * Comments and photos added by approved relatives, attached to a person in the tree.
 *
 * Who sees what: exactly the people in the viewer's view (`view.members`): one family side sees only its own people, and nobody but
 * the admin ever sees anything about a living person. A photo marked "shows someone alive today" is for the admin only.
 * Family sides never see each other's additions: every comment and photo is stamped with the layer of whoever added it (the preview layer when the admin posts while previewing).
 * A viewer sees additions stamped with their own layer, plus the admin's own; the admin sees all. Rows from before stamping existed are copied from the author's current layer, and stay admin-only if that is unknown.
 * Private: the admin can tick "keep private" for a person. Everything that person added, old and new, is then seen only by them and the admin.
 * Who may add: the admin always. When the site switch (CONTRIBUTIONS) is 'comments' or 'on', every approved relative may comment;
 * with 'on', photos also need the admin's "can add photos" tick for that person. Every change must come from this site itself (same origin), so another website cannot post as you.
 */
import type { Identity } from '../shared/data-routes';
import type { View } from '../shared/views';

export interface ContribEnv {
  DB?: D1Database;
  DATA: R2Bucket;
  /** 'off' (default), 'comments' (comments only) or 'on' (comments and photos) */
  CONTRIBUTIONS?: string;
}

export const LIMITS = { photoBytes: 10 * 1024 * 1024, thumbBytes: 512 * 1024, photosPerDay: 20, commentsPerDay: 50, commentChars: 2000, fieldChars: 200, descriptionChars: 2000 };
const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex, nofollow' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const notFound = () => json({ error: 'Not found' }, 404);

type Mode = 'off' | 'comments' | 'on';
export const modeOf = (env: ContribEnv): Mode => (env.CONTRIBUTIONS === 'on' || env.CONTRIBUTIONS === 'comments' ? env.CONTRIBUTIONS : 'off');

/** What this person may add, for /api/me and for every write. */
export async function abilities(env: ContribEnv, who: Identity): Promise<{ comment: boolean; photo: boolean }> {
  if (who.layer === 'admin') return { comment: true, photo: true };
  const mode = modeOf(env);
  if (mode === 'off' || !env.DB) return { comment: false, photo: false };
  // Any approved relative may comment; adding photos also needs the admin's "can add photos" tick.
  if (mode !== 'on') return { comment: true, photo: false };
  const row = await env.DB.prepare('SELECT can_contribute FROM users WHERE email = ?').bind(who.email).first<{ can_contribute: number }>();
  return { comment: true, photo: row?.can_contribute === 1 };
}

/** The name shown beside a comment or photo: the part of the email before the @. */
const shownName = (email: string) => email.split('@')[0];

/** Checks the first bytes of a file: only real JPEG, PNG or WebP pictures are kept, whatever the browser says. */
export function pictureType(b: Uint8Array): 'jpg' | 'png' | 'webp' | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  return null;
}
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const sameOrigin = (request: Request, url: URL) => request.headers.get('origin') === url.origin;

/** Whether an addition stamped with `audience` may be shown to this viewer. */
const audienceOk = (audience: string | null, who: Identity) => who.layer === 'admin' || audience === who.layer || audience === 'admin';

interface UploadRow { audience: string | null; id: string; person_id: string; author: string; title: string; date: string | null; place: string | null; description: string | null; living: number; ext: string; created_at: string }
const canSeeUpload = (u: UploadRow, view: View, who: Identity) => view.members.has(u.person_id) && audienceOk(u.audience, who) && (u.living === 0 || who.layer === 'admin');
const uploadOut = (u: UploadRow, who: Identity) => ({
  id: u.id, person: u.person_id, by: shownName(u.author), mine: u.author === who.email, title: u.title, date: u.date, place: u.place, description: u.description,
  living: u.living === 1, created: u.created_at, src: `photos/${u.id}.${u.ext}`, thumb: `photos/${u.id}.thumb.${u.ext}`,
});

/** Emails whose additions are private (ticked on the admin page). */
async function privateAuthors(db: D1Database): Promise<Set<string>> {
  const rows = await db.prepare('SELECT email FROM users WHERE private_additions = 1').all<{ email: string }>().catch(() => ({ results: [] as Array<{ email: string }> }));
  return new Set((rows.results ?? []).map((r) => r.email));
}
const notHidden = (author: string, hidden: Set<string>, who: Identity) => who.layer === 'admin' || author === who.email || !hidden.has(author);

/**
 * Someone with no portrait from the records gets the first photo added to them as one, if this viewer may see that photo.
 * The same rules as /photos/ apply, so it is worked out per request and never stored in the shared view.
 */
export async function withAddedPortraits(env: ContribEnv, who: Identity, view: View): Promise<View['tree']> {
  if (!env.DB) return view.tree;
  const rows = await env.DB.prepare('SELECT * FROM uploads WHERE removed = 0 ORDER BY created_at').all<UploadRow>();
  const hidden = await privateAuthors(env.DB);
  const first = new Map<string, string>();
  for (const u of rows.results ?? []) {
    if (!first.has(u.person_id) && canSeeUpload(u, view, who) && notHidden(u.author, hidden, who)) first.set(u.person_id, uploadOut(u, who).thumb);
  }
  return { ...view.tree, people: view.tree.people.map((p) => (!p.portraitSrc && first.has(p.id) ? { ...p, portraitSrc: first.get(p.id) } : p)) };
}

/** Handles /api/comments, /api/photos and /photos/*. Returns null for any other path. */
export async function handleContrib(request: Request, env: ContribEnv, who: Identity, view: View | undefined): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path !== '/api/comments' && path !== '/api/photos' && !path.startsWith('/photos/')) return null;
  if (!env.DB || !view) return notFound();
  const db = env.DB;

  // ---- photo files: only when the viewer may see that upload ----
  if (path.startsWith('/photos/')) {
    const m = /^\/photos\/([a-f0-9-]{36})(\.thumb)?\.(jpg|png|webp)$/.exec(path);
    if (!m) return notFound();
    const row = await db.prepare('SELECT * FROM uploads WHERE id = ? AND removed = 0').bind(m[1]).first<UploadRow>();
    if (!row || row.ext !== m[3] || !canSeeUpload(row, view, who) || !notHidden(row.author, await privateAuthors(db), who)) return notFound();
    const obj = await env.DATA.get(`uploads/${m[1]}${m[2] ?? ''}.${m[3]}`);
    if (!obj) return notFound();
    return new Response(obj.body, { headers: { 'content-type': TYPES[m[3] as keyof typeof TYPES], 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' } });
  }

  // ---- reading: a person's comments or photos ----
  if (request.method === 'GET') {
    const person = url.searchParams.get('person') ?? '';
    if (!view.members.has(person)) return json({ items: [] });
    const hidden = await privateAuthors(db);
    if (path === '/api/comments') {
      const rows = await db.prepare('SELECT id, person_id, author, body, audience, created_at FROM comments WHERE person_id = ? AND removed = 0 ORDER BY id').bind(person).all<{ id: number; author: string; body: string; audience: string | null; created_at: string }>();
      return json({ items: (rows.results ?? []).filter((c) => audienceOk(c.audience, who) && notHidden(c.author, hidden, who)).map((c) => ({ id: c.id, by: shownName(c.author), mine: c.author === who.email, body: c.body, created: c.created_at })) });
    }
    const rows = await db.prepare('SELECT * FROM uploads WHERE person_id = ? AND removed = 0 ORDER BY created_at').bind(person).all<UploadRow>();
    return json({ items: (rows.results ?? []).filter((u) => canSeeUpload(u, view, who) && notHidden(u.author, hidden, who)).map((u) => uploadOut(u, who)) });
  }

  if (!sameOrigin(request, url)) return json({ error: 'Not allowed' }, 403);
  const can = await abilities(env, who);

  // ---- removing: the author or the admin (nothing is erased; it is marked removed) ----
  if (request.method === 'DELETE') {
    const id = url.searchParams.get('id') ?? '';
    const table = path === '/api/comments' ? 'comments' : 'uploads';
    const row = await db.prepare(`SELECT author, audience FROM ${table} WHERE id = ? AND removed = 0`).bind(id).first<{ author: string; audience: string | null }>();
    if (!row || !audienceOk(row.audience, who)) return notFound();
    if (row.author !== who.email && who.layer !== 'admin') return json({ error: 'Only the person who added it, or the admin, can remove it.' }, 403);
    await db.prepare(`UPDATE ${table} SET removed = 1 WHERE id = ?`).bind(id).run();
    return json({ ok: true });
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  // ---- adding a comment ----
  if (path === '/api/comments') {
    if (!can.comment) return json({ error: 'Comments are not turned on for you.' }, 403);
    if (!(request.headers.get('content-type') ?? '').startsWith('application/json')) return json({ error: 'Not allowed' }, 403);
    const body = (await request.json().catch(() => null)) as { person?: string; body?: string } | null;
    const person = body?.person ?? '';
    const text = clean(body?.body, LIMITS.commentChars + 1);
    if (!view.members.has(person)) return notFound();
    if (!text) return json({ error: 'Write something first.' }, 400);
    if (text.length > LIMITS.commentChars) return json({ error: `Keep it under ${LIMITS.commentChars} characters.` }, 400);
    if (who.layer !== 'admin') {
      const n = await db.prepare("SELECT COUNT(*) AS n FROM comments WHERE author = ? AND created_at > datetime('now', '-1 day')").bind(who.email).first<{ n: number }>();
      if ((n?.n ?? 0) >= LIMITS.commentsPerDay) return json({ error: 'That is the most comments for one day. Try again tomorrow.' }, 429);
    }
    await db.prepare('INSERT INTO comments (person_id, author, body, audience) VALUES (?, ?, ?, ?)').bind(person, who.email, text, who.layer).run();
    return json({ ok: true });
  }

  // ---- adding a photo (the phone has already made the web-sized copy and the thumbnail) ----
  if (!can.photo) return json({ error: 'Adding photos is not turned on for you.' }, 403);
  const form = await request.formData().catch(() => null);
  if (!form) return json({ error: 'Not allowed' }, 400);
  const person = clean(form.get('person'), 200);
  if (!view.members.has(person)) return notFound();
  const file = form.get('file');
  const thumb = form.get('thumb');
  if (!(file instanceof File) || !(thumb instanceof File)) return json({ error: 'Choose a photo.' }, 400);
  if (file.size > LIMITS.photoBytes || thumb.size > LIMITS.thumbBytes) return json({ error: 'That photo is too large (10 MB at most).' }, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const small = new Uint8Array(await thumb.arrayBuffer());
  const ext = pictureType(bytes);
  if (!ext || pictureType(small) !== ext) return json({ error: 'Only JPEG, PNG or WebP photos can be added.' }, 415);
  if (who.layer !== 'admin') {
    const n = await db.prepare("SELECT COUNT(*) AS n FROM uploads WHERE author = ? AND created_at > datetime('now', '-1 day')").bind(who.email).first<{ n: number }>();
    if ((n?.n ?? 0) >= LIMITS.photosPerDay) return json({ error: 'That is the most photos for one day. Try again tomorrow.' }, 429);
  }
  const id = crypto.randomUUID();
  await env.DATA.put(`uploads/${id}.${ext}`, bytes, { httpMetadata: { contentType: TYPES[ext] } });
  await env.DATA.put(`uploads/${id}.thumb.${ext}`, small, { httpMetadata: { contentType: TYPES[ext] } });
  await db
    .prepare('INSERT INTO uploads (id, person_id, author, title, date, place, description, living, ext, bytes, audience) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, person, who.email, clean(form.get('title'), LIMITS.fieldChars) || 'Photo', clean(form.get('date'), LIMITS.fieldChars) || null, clean(form.get('place'), LIMITS.fieldChars) || null, clean(form.get('description'), LIMITS.descriptionChars) || null, form.get('living') === '1' ? 1 : 0, ext, bytes.length, who.layer)
    .run();
  return json({ ok: true, id });
}
