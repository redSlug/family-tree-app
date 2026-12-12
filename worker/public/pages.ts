/**
 * Public landing page: low-tech plain paper (Design 4C, Mobile 2 layout) —
 * deliberately simple, no gradients, shadows, or marketing cruft, and no surnames or private data.
 */
import { LANDING_PHOTO } from './photo';

const esc = (s: string) => s.replace(/[&<>"']/g, '');

const FAVICON =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#faf9f5" stroke="#d8d2c5" stroke-width="2"/><circle cx="32" cy="23" r="13" fill="#2f8f6b"/><circle cx="21" cy="29" r="9.5" fill="#247556"/><circle cx="43" cy="29" r="9.5" fill="#3aa67d"/><path d="M32 26 V50 M32 38 L24 31 M32 36 L40 30 M32 49 Q25 53 19 54 M32 49 Q39 53 45 54" stroke="#6b4423" stroke-width="4" stroke-linecap="round" fill="none"/></svg>',
  );

const G =
  '<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">' +
  '<path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/>' +
  '<path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/>' +
  '<path fill="#FBBC05" d="M10.5 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z"/>' +
  '<path fill="#34A853" d="M24 48c6.3 0 11.6-2.1 15.5-5.7l-7.5-5.8c-2.1 1.4-4.8 2.3-8 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/>' +
  '</svg>';

const CSS = `
*{box-sizing:border-box}
html,body{min-height:100%;margin:0}
body{
  -webkit-font-smoothing:antialiased;
  background:#faf9f5;
  color:#222;
  font:16.5px/1.65 Georgia,'Times New Roman',serif;
  display:grid;
  place-items:center;
  padding:48px 24px 56px;
}
.card{
  width:min(600px,100%);
  display:grid;
  gap:16px;
}
.card p{margin:0}
.hi{font-size:21px;font-weight:700;color:#222;line-height:1.25}
.sig-row{
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:16px;
  padding:4px 0;
}
.sig-left{display:grid;gap:14px;align-content:center}
.sig{font-style:italic;font-size:18px}
.photo{
  width:136px;
  flex:none;
  padding:4px;
  background:#fff;
  border:1px solid #d4d1c7;
  border-radius:2px;
}
.photo img{
  display:block;
  width:100%;
  aspect-ratio:1/1;
  object-fit:cover;
}
.ps{
  margin-top:4px;
  padding-top:14px;
  border-top:1px solid #ddd9ce;
  font-size:15px;
  line-height:1.6;
  color:#444;
  display:grid;
  gap:9px;
}
.gbtn{
  display:inline-flex;
  align-items:center;
  gap:10px;
  text-decoration:none;
  background:#fff;
  color:#222;
  border:1.5px solid #333;
  border-radius:6px;
  padding:10px 18px;
  font:600 14.5px/1 ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
  white-space:nowrap;
  justify-self:start;
}
.gbtn:hover{background:#f0eee6}
.gbtn:focus-visible{outline:2px solid #222;outline-offset:3px}
.gbtn svg{width:18px;height:18px;flex:none}
@media(max-width:520px){
  body{padding:28px 18px 40px;align-items:start;font-size:16px}
  .photo{width:112px}
  .gbtn{padding:10px 14px;font-size:14px}
}
`;

/** Low-tech plain paper landing page (Design 4C, Mobile 2 layout). */
export const pageLanding = (m: string) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <link rel="icon" type="image/svg+xml" href="${FAVICON}">
  <title>Family Tree</title>
  <style>${CSS}</style>
</head>
<body>
  <main class="card">
    <p class="hi">Hi Family,</p>
    <p>I got curious about our family’s ancestry. I’m a tech geek so I decided to marry our family’s ancestry data with an interactive portal. This is the end result of that exploration. I hope you like it!</p>
    <div class="sig-row">
      <div class="sig-left">
        <p class="sig">Xoxox Brad</p>
        <a class="gbtn" href="${esc(m)}">${G}<span>Sign in with Google</span></a>
      </div>
      <div class="photo">
        <img src="${LANDING_PHOTO}" alt="Childhood photo of Brad" width="136" height="136">
      </div>
    </div>
    <div class="ps">
      <p><strong>PS —</strong> It’s possible to add comments and documents to the portal. If you have suggestions, please let me know.</p>
      <p>Because I built this to be super secure, you have to log in with a Google account: click <strong>Sign in with Google</strong> and I will approve access for you, or send me your Gmail and I’ll add you manually. If you don’t like Google, let me know and I can find a different way. Thanks for reading!</p>
    </div>
  </main>
</body>
</html>`;
