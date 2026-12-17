/**
 * The admin page and its API, for the admin layer only. Lists who has access and who is waiting, and approves, changes or removes people.
 * Every change must come from this site itself (JSON body, same origin), so another website cannot make your browser approve anyone.
 */
import type { Identity } from '../shared/data-routes';

export interface AdminEnv {
  DB?: D1Database;
}

/** At most this many people can be waiting at once. */
export const MAX_REQUESTS = 200;
const EMAIL = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/;
const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex, nofollow' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });

/** Handles /admin and /api/admin/*. `layers` are the layers that can be given (whole tree and each family side). Returns null for other paths. */
export async function handleAdmin(request: Request, env: AdminEnv, who: Identity, layers: string[]): Promise<Response | null> {
  const url = new URL(request.url);
  const isPage = url.pathname === '/admin';
  if (!isPage && !url.pathname.startsWith('/api/admin/')) return null;
  if (who.layer !== 'admin') return new Response('Not found', { status: 404, headers: HEADERS });
  if (!env.DB) return json({ error: 'No database' }, 500);

  if (isPage) return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" } });

  if (url.pathname === '/api/admin/state' && request.method === 'GET') {
    const [users, requests, comments, uploads] = await Promise.all([
      env.DB.prepare('SELECT email, display_name, layer, added_at, last_login, can_contribute, private_additions FROM users ORDER BY added_at DESC').all(),
      env.DB.prepare('SELECT email, first_seen, last_seen FROM access_requests ORDER BY last_seen DESC').all(),
      env.DB.prepare('SELECT id, person_id, author, body, created_at FROM comments WHERE removed = 0 ORDER BY id DESC LIMIT 50').all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT id, person_id, author, title, private, ext, created_at FROM uploads WHERE removed = 0 ORDER BY created_at DESC LIMIT 50').all().catch(() => ({ results: [] })),
    ]);
    return json({ admin: who.email, layers, users: users.results, requests: requests.results, comments: comments.results, uploads: uploads.results });
  }

  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  // Changes only from this site's own page: same origin and a JSON body (a cross-site form cannot send either).
  if (request.headers.get('origin') !== url.origin || !(request.headers.get('content-type') ?? '').startsWith('application/json')) return json({ error: 'Not allowed' }, 403);
  const body = (await request.json().catch(() => null)) as { email?: string; layer?: string; on?: boolean; kind?: string; id?: string | number } | null;
  // Take down a comment or photo added by a relative (kept in the database, marked removed).
  if (url.pathname === '/api/admin/remove-item') {
    const table = body?.kind === 'comment' ? 'comments' : body?.kind === 'photo' ? 'uploads' : null;
    if (!table || body?.id == null) return json({ error: 'Nothing to remove.' }, 400);
    await env.DB.prepare(`UPDATE ${table} SET removed = 1 WHERE id = ?`).bind(String(body.id)).run();
    return json({ ok: true });
  }
  const email = (body?.email ?? '').trim().toLowerCase();
  if (!EMAIL.test(email)) return json({ error: 'That does not look like an email address.' }, 400);

  if (url.pathname === '/api/admin/approve') {
    if (!body?.layer || !layers.includes(body.layer)) return json({ error: 'Choose what they may see.' }, 400);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users (email, layer) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET layer = excluded.layer').bind(email, body.layer),
      env.DB.prepare('DELETE FROM access_requests WHERE email = ?').bind(email),
    ]);
    return json({ ok: true });
  }
  if (url.pathname === '/api/admin/contribute') {
    await env.DB.prepare('UPDATE users SET can_contribute = ? WHERE email = ?').bind(body?.on ? 1 : 0, email).run();
    return json({ ok: true });
  }
  if (url.pathname === '/api/admin/private') {
    await env.DB.prepare('UPDATE users SET private_additions = ? WHERE email = ?').bind(body?.on ? 1 : 0, email).run();
    return json({ ok: true });
  }
  if (url.pathname === '/api/admin/remove') {
    await env.DB.prepare('DELETE FROM users WHERE email = ?').bind(email).run();
    return json({ ok: true });
  }
  if (url.pathname === '/api/admin/dismiss') {
    await env.DB.prepare('DELETE FROM access_requests WHERE email = ?').bind(email).run();
    return json({ ok: true });
  }
  return json({ error: 'Not found' }, 404);
}

/** Records (or refreshes) a request from someone who signed in but is not approved. */
export async function recordRequest(env: AdminEnv, email: string): Promise<void> {
  // Anyone with a Google account can get here, so the list is capped: a known email is refreshed, a new one is added only while there is room.
  await env.DB?.batch([
    // At most one write per person every ten minutes, however many times the waiting page is loaded.
    env.DB.prepare("UPDATE access_requests SET last_seen = datetime('now') WHERE email = ? AND (last_seen IS NULL OR last_seen < datetime('now', '-10 minutes'))").bind(email),
    env.DB.prepare('INSERT OR IGNORE INTO access_requests (email) SELECT ? WHERE (SELECT COUNT(*) FROM access_requests) < ?').bind(email, MAX_REQUESTS),
  ]);
}

/** What an unapproved person sees. */
export const WAITING_PAGE = (email: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><link rel="icon" type="image/svg+xml" href="/favicon.svg"><title>You're on the list</title>
<style>body{font:18px/1.55 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;background:#f6f1da;color:#003049}h1{font-family:Georgia,serif}a{color:#d62828}@media(prefers-color-scheme:dark){body{background:#001e2e;color:#eae2b7}a{color:#fcbf49}}</style></head>
<body><h1>You're on the list</h1><p>Thanks for signing up for early access, <strong>${email.replace(/[&<>"']/g, '')}</strong>. Every guest is approved by hand.</p><p>Once you are approved, reload this page to come in.</p><p><a href="/cdn-cgi/access/logout">Log out</a> (to use a different Google account)</p></body></html>`;

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><link rel="icon" type="image/svg+xml" href="/favicon.svg"><title>Admin</title>
<style>
:root{color-scheme:light dark;--bg:#f6f1da;--fg:#003049;--mut:#4f6a7a;--line:#e3dbb5;--acc:#d62828;--err:#b00020;--card:#fffdf2}
@media(prefers-color-scheme:dark){:root{--bg:#001e2e;--fg:#eae2b7;--mut:#a9b8bd;--line:#1f4d66;--acc:#fcbf49;--err:#ff7a6e;--card:#003049}}
body{background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif;margin:0;border-top:6px solid var(--acc)}main{max-width:52rem;margin:0 auto;padding:2rem 1rem 4rem}
h1{font:700 1.6rem Georgia,serif;margin:0 0 .25rem}h2{font-size:1.05rem;margin:2rem 0 .5rem;color:var(--acc)}p.m{color:var(--mut);margin:.2rem 0}a,a:visited{color:var(--acc);font-weight:500;text-underline-offset:3px}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden}
th,td{text-align:left;padding:.55rem .7rem;border-bottom:1px solid var(--line);font-size:.92rem}th{color:var(--mut);font-weight:600}tr:last-child td{border-bottom:0}
select,input,button{font:inherit;padding:.3rem .5rem;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--fg)}
button{cursor:pointer}button.p{background:var(--fg);color:var(--bg);border-color:var(--fg)}.row{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.6rem}
.e{color:var(--err);margin:.5rem 0}.empty{color:var(--mut);padding:.8rem}
</style></head><body><main>
<h1>Admin</h1><p class="m" id="me"></p><p class="m"><a href="/admin/preview?layer=admin">Open the tree (admin)</a> · <a href="/cdn-cgi/access/logout">Log out</a></p><p class="m" id="pv"></p>
<h2>Waiting for approval</h2><div id="req"></div>
<h2>People with access</h2><div id="usr"></div>
<h2>Recent comments and photos</h2><p class="m">Any approved relative can comment; photos need the tick above. Remove takes it down for everyone.</p><div id="rec"></div>
<h2>Add someone by email</h2>
<div class="row"><input id="ne" type="email" placeholder="their Google email" size="30"><select id="nl"></select><button class="p" id="add">Approve</button></div>
<p class="e" id="err"></p>
<script>
const $=id=>document.getElementById(id);let L=[];
// The database stores UTC ("2026-11-29 22:00:00"). Show it in the time zone of whoever is looking.
const when=s=>{if(!s)return '';const d=new Date(String(s).replace(' ','T')+'Z');return isNaN(d)?s:d.toLocaleString(undefined,{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'})};
const label=l=>l==='all'?'Whole tree':l.charAt(0).toUpperCase()+l.slice(1)+' side';
function sel(v){const s=document.createElement('select');L.forEach(l=>{const o=document.createElement('option');o.value=l;o.textContent=label(l);if(l===v)o.selected=true;s.appendChild(o)});return s}
function btn(t,f,p){const b=document.createElement('button');b.textContent=t;if(p)b.className='p';b.onclick=f;return b}
function cell(tr,x){const td=document.createElement('td');if(x instanceof Node)td.appendChild(x);else td.textContent=x==null?'':x;tr.appendChild(td);return td}
function table(head,rows,empty){const d=document.createElement('div');if(!rows.length){d.className='empty';d.textContent=empty;return d}
const t=document.createElement('table');const h=document.createElement('tr');head.forEach(x=>{const th=document.createElement('th');th.textContent=x;h.appendChild(th)});t.appendChild(h);rows.forEach(r=>t.appendChild(r));d.appendChild(t);return d}
async function post(path,body){$('err').textContent='';const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok){$('err').textContent=j.error||'Something went wrong';return false}load();return true}
async function load(){const r=await fetch('/api/admin/state');if(!r.ok){$('err').textContent='Could not load';return}const s=await r.json();L=s.layers;$('me').textContent='Signed in as '+s.admin;
const nl=$('nl');nl.replaceChildren(...L.map(l=>{const o=document.createElement('option');o.value=l;o.textContent=label(l);return o}));
const pv=$('pv');pv.replaceChildren('View as: ');L.forEach((l,i)=>{if(i)pv.append(' · ');const a=document.createElement('a');a.href='/admin/preview?layer='+encodeURIComponent(l);a.textContent=label(l);pv.append(a)});
$('req').replaceChildren(table(['Email','First asked','Can see',''],s.requests.map(q=>{const tr=document.createElement('tr');cell(tr,q.email);cell(tr,when(q.first_seen));const sl=sel(L[0]);cell(tr,sl);const a=document.createElement('span');a.append(btn('Approve',()=>post('/api/admin/approve',{email:q.email,layer:sl.value}),1),' ',btn('Dismiss',()=>post('/api/admin/dismiss',{email:q.email})));cell(tr,a);return tr}),'No one is waiting.'));
$('usr').replaceChildren(table(['Email','Chosen name','Can see','Can add photos','Keep their comments, photos and recordings private','Added','Last sign-in',''],s.users.map(u=>{const tr=document.createElement('tr');cell(tr,u.email);cell(tr,u.display_name||'');const sl=sel(u.layer);sl.onchange=()=>post('/api/admin/approve',{email:u.email,layer:sl.value});cell(tr,sl);const cb=document.createElement('input');cb.type='checkbox';cb.checked=u.can_contribute===1;cb.onchange=()=>post('/api/admin/contribute',{email:u.email,on:cb.checked});cell(tr,cb);const pb=document.createElement('input');pb.type='checkbox';pb.checked=u.private_additions===1;pb.onchange=()=>post('/api/admin/private',{email:u.email,on:pb.checked});cell(tr,pb);cell(tr,when(u.added_at));cell(tr,u.last_login?when(u.last_login):'never');cell(tr,btn('Remove',()=>{if(confirm('Remove '+u.email+'?'))post('/api/admin/remove',{email:u.email})}));return tr}),'No one has been approved yet.'));
const items=[...(s.comments||[]).map(c=>({kind:'comment',id:c.id,at:c.created_at,who:c.author,person:c.person_id,what:c.body})),...(s.uploads||[]).map(u=>({kind:'photo',id:u.id,at:u.created_at,who:u.author,person:u.person_id,what:u.title+(u.private?' (private)':''),thumb:'/photos/'+u.id+'.thumb.'+u.ext}))].sort((a,b)=>String(b.at).localeCompare(String(a.at)));
$('rec').replaceChildren(table(['When','Who','About','What',''],items.map(i=>{const tr=document.createElement('tr');cell(tr,when(i.at));cell(tr,i.who);cell(tr,i.person);let w=document.createTextNode(i.what);if(i.thumb){const sp=document.createElement('span');const im=document.createElement('img');im.src=i.thumb;im.alt='';im.style.cssText='width:48px;height:48px;object-fit:cover;border-radius:6px;vertical-align:middle;margin-right:6px';sp.append(im,i.what);w=sp}cell(tr,w);cell(tr,btn('Remove',()=>{if(confirm('Remove this '+i.kind+' for everyone?'))post('/api/admin/remove-item',{kind:i.kind,id:i.id})}));return tr}),'Nothing has been added yet.'))}
$('add').onclick=async()=>{if(await post('/api/admin/approve',{email:$('ne').value,layer:$('nl').value}))$('ne').value=''};load();
</script></main></body></html>`;
