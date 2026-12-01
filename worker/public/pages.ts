/**
 * Public landing page designs. Every screen is drawn here with made-up, blurred placeholder names and dates:
 * the public page never contains a real name, surname or photo.
 */
const esc = (s: string) => s.replace(/[&<>"']/g, '');
interface Pal { card: string; line: string; text: string; accent: string; soft: string }
const PAL: Pal = { card: '#fffdf2', line: '#e3dbb5', text: '#003049', accent: '#d62828', soft: '#ede6c4' };
const BLUR = '<defs><filter id="bl" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="3.4"/></filter><filter id="bl2"><feGaussianBlur stdDeviation="5"/></filter></defs>';

/** A family tree of four generations. Names are blurred; dates stay sharp. */
const treeMock = (c: Pal = PAL) => {
  const box = (x: number, y: number, name: string, yrs: string, hi = false) =>
    `<g><rect x="${x}" y="${y}" width="124" height="46" rx="9" fill="${c.card}" stroke="${hi ? c.accent : c.line}" stroke-width="${hi ? 2.2 : 1.2}"/><circle cx="${x + 20}" cy="${y + 23}" r="12" fill="${c.soft}"/><text filter="url(#bl)" x="${x + 40}" y="${y + 20}" font-size="13" font-weight="700" fill="${c.text}">${name}</text><text x="${x + 40}" y="${y + 36}" font-size="10.5" fill="${c.text}" opacity=".6">${yrs}</text></g>`;
  const p = (d: string) => `<path d="${d}" fill="none" stroke="${c.line}" stroke-width="1.6"/>`;
  const gens: Array<[number, string, string][]> = [
    [[6, 'Walter Smith', '1851–1920'], [136, 'Ida Brown', '1855–1931'], [322, 'Henry Jones', '1849–1915'], [452, 'Clara White', '1858–1940']],
    [[68, 'Edwin Smith', '1880–1950'], [388, 'Mabel Jones', '1884–1966']],
    [[228, 'Robert Smith', '1910–1988']],
  ];
  return `<svg viewBox="0 0 590 300" role="img" aria-label="A family tree across several generations" font-family="system-ui,sans-serif">${BLUR}
${p('M68 70 V84 H198 V70')}${p('M384 70 V84 H514 V70')}${p('M133 84 V112')}${p('M449 84 V112')}
${p('M130 158 V176 H290 V158').replace('M130 158 V176 H290 V158', 'M130 158 V178 H290 V204')}${p('M450 158 V178 H290')}
${gens[0].map(([x, n, y]) => box(x, 24, n, y)).join('')}${gens[1].map(([x, n, y]) => box(x, 112, n, y)).join('')}${gens[2].map(([x, n, y]) => box(x, 204, n, y, true)).join('')}
<g opacity=".55"><rect x="6" y="258" width="64" height="26" rx="13" fill="${c.card}" stroke="${c.line}"/><text x="20" y="275" font-size="11" fill="${c.text}">+ ancestors</text></g></svg>`;
};

/** One chapter of a life story, with a photo, the text, and "in the world" beside it. */
const journeyMock = (c: Pal = PAL) => `<svg viewBox="0 0 590 330" role="img" aria-label="A life story told chapter by chapter" font-family="system-ui,sans-serif">${BLUR}
<rect x="6" y="6" width="380" height="318" rx="14" fill="${c.card}" stroke="${c.line}"/>
<text x="26" y="38" font-size="11" letter-spacing="2" fill="${c.accent}" font-weight="700">CHAPTER 3 OF 9 · 1912</text>
<text filter="url(#bl)" x="26" y="74" font-size="25" font-weight="700" fill="${c.text}" font-family="Georgia,serif">Crossing to a new country</text>
<g fill="${c.text}" opacity=".13"><rect x="26" y="94" width="334" height="8" rx="4"/><rect x="26" y="112" width="300" height="8" rx="4"/><rect x="26" y="130" width="318" height="8" rx="4"/></g>
<rect x="26" y="154" width="160" height="112" rx="8" fill="#d7c6a3"/><path d="M26 266 L26 226 L70 190 L102 214 L140 180 L186 222 V266Z" fill="#8c7653" opacity=".7"/><circle cx="150" cy="184" r="10" fill="#f4ecdc" opacity=".8"/>
<rect x="200" y="154" width="160" height="112" rx="8" fill="${c.soft}"/><g fill="${c.text}" opacity=".13"><rect x="214" y="172" width="120" height="7" rx="3"/><rect x="214" y="188" width="100" height="7" rx="3"/><rect x="214" y="204" width="110" height="7" rx="3"/></g>
<rect x="26" y="284" width="90" height="26" rx="13" fill="${c.text}"/><text x="44" y="301" font-size="12" fill="${c.card}" font-weight="600">← Back</text>
<rect x="258" y="284" width="102" height="26" rx="13" fill="${c.accent}"/><text x="272" y="301" font-size="12" fill="#fff" font-weight="600">Next chapter →</text>
<rect x="400" y="6" width="184" height="150" rx="14" fill="${c.card}" stroke="${c.line}"/><text x="418" y="34" font-size="10.5" letter-spacing="1.5" fill="${c.accent}" font-weight="700">IN THE WORLD, 1912</text>
<g fill="${c.text}" opacity=".16"><rect x="418" y="50" width="146" height="8" rx="4"/><rect x="418" y="68" width="116" height="8" rx="4"/><rect x="418" y="86" width="140" height="8" rx="4"/><rect x="418" y="104" width="98" height="8" rx="4"/><rect x="418" y="122" width="126" height="8" rx="4"/></g>
<rect x="400" y="168" width="184" height="156" rx="14" fill="${c.card}" stroke="${c.line}"/><text x="418" y="196" font-size="9.5" letter-spacing="1.2" fill="${c.accent}" font-weight="700">FOLLOW SOMEONE ELSE</text>
${['Mother', 'Spouse', 'Child'].map((r, i) => `<rect x="418" y="${208 + i * 36}" width="148" height="28" rx="14" fill="none" stroke="${c.line}"/><text x="430" y="${227 + i * 36}" font-size="11" fill="${c.text}">${r} · </text><text filter="url(#bl)" x="${[474, 480, 464][i]}" y="${227 + i * 36}" font-size="11" font-weight="700" fill="${c.text}">Name Name</text>`).join('')}</svg>`;

/** A map of where the family lived, with dated pins. */
const mapMock = (c: Pal = PAL) => `<svg viewBox="0 0 590 300" role="img" aria-label="A map of where relatives lived" font-family="system-ui,sans-serif">${BLUR}
<rect x="6" y="6" width="578" height="288" rx="14" fill="${c.card}" stroke="${c.line}"/>
<g fill="${c.soft}" stroke="${c.line}"><path d="M50 120 C90 60 190 50 250 84 C300 62 360 74 384 126 C424 146 404 212 344 222 C300 262 218 252 188 216 C112 222 30 182 50 120Z"/><path d="M430 84 C492 54 562 88 570 150 C580 214 520 262 470 242 C428 220 408 140 430 84Z"/></g>
<g stroke="${c.accent}" stroke-width="2.2" fill="none" stroke-dasharray="6 6"><path d="M124 150 C200 96 300 106 340 160"/><path d="M340 160 C400 204 460 192 504 150"/></g>
<g fill="${c.accent}"><circle cx="124" cy="150" r="8"/><circle cx="340" cy="160" r="8"/><circle cx="504" cy="150" r="8"/></g>
<g font-size="12" font-weight="700" fill="${c.text}"><rect x="96" y="164" width="58" height="22" rx="11" fill="${c.card}" stroke="${c.line}"/><text x="108" y="179">1881</text><rect x="312" y="174" width="58" height="22" rx="11" fill="${c.card}" stroke="${c.line}"/><text x="324" y="189">1910</text><rect x="476" y="164" width="58" height="22" rx="11" fill="${c.card}" stroke="${c.line}"/><text x="488" y="179">1950</text></g>
<text filter="url(#bl)" x="96" y="116" font-size="13" font-weight="700" fill="${c.text}">Place, Country</text><text filter="url(#bl)" x="316" y="128" font-size="13" font-weight="700" fill="${c.text}">Place, Country</text></svg>`;

/** A river of lives across time. */
const riverMock = (c: Pal = PAL) => `<svg viewBox="0 0 590 200" role="img" aria-label="Lives drawn across time" font-family="system-ui,sans-serif">${BLUR}
<rect x="6" y="6" width="578" height="188" rx="14" fill="${c.card}" stroke="${c.line}"/>
${[[30, 18, 250], [70, 52, 300], [140, 80, 330], [60, 108, 220], [210, 136, 380], [260, 164, 330]].map(([x, y, w], i) => `<rect x="${x + 10}" y="${y}" width="${w}" height="16" rx="8" fill="${i % 2 ? c.accent : c.text}" opacity="${i % 2 ? '.55' : '.22'}"/><text filter="url(#bl)" x="${x + 22}" y="${y + 12}" font-size="10.5" font-weight="700" fill="${c.text}">Name Surname</text>`).join('')}
<g fill="${c.text}" opacity=".5" font-size="10"><text x="20" y="190">1850</text><text x="190" y="190">1900</text><text x="360" y="190">1950</text><text x="530" y="190">2000</text></g></svg>`;

const GO = (m: string, t = 'Sign in with Google') => `<a class="go" href="${esc(m)}">${t}</a>`;
const BASE = `*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;-webkit-font-smoothing:antialiased;background:#f4ecdc;color:#2b2118;font:18px/1.6 Georgia,'Times New Roman',serif}a{color:inherit}svg{display:block;width:100%;height:auto}
.w{max-width:70rem;margin:0 auto;padding:0 1.4rem}.go{display:inline-block;text-decoration:none;background:#2b2118;color:#f4ecdc;padding:.85rem 1.6rem;border-radius:999px;font:700 .95rem system-ui,sans-serif;transition:.15s}.go:hover{background:#a8431f;transform:translateY(-1px)}
nav{display:flex;justify-content:space-between;align-items:center;padding:1.4rem 0;font:600 .78rem system-ui,sans-serif;letter-spacing:.22em;text-transform:uppercase}
h1{letter-spacing:-.025em;line-height:1.02;margin:0}h1 em{color:#a8431f}.kick{font:700 .75rem system-ui,sans-serif;letter-spacing:.2em;text-transform:uppercase;color:#a8431f;margin:0 0 .8rem}
.shot{background:#fffdf8;border:1px solid #d9cfbb;border-radius:16px;padding:.9rem;box-shadow:0 40px 70px -40px #5b3b1d80,0 2px 0 #fff inset}
.dots{display:flex;gap:6px;margin:0 0 .7rem}.dots i{width:9px;height:9px;border-radius:50%;background:#d9cfbb}
.grain{position:fixed;inset:0;pointer-events:none;opacity:.35;background-image:radial-gradient(#00000010 1px,transparent 1px);background-size:3px 3px}
.fine{font:.85rem system-ui,sans-serif;opacity:.6}`;
const doc = (css: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>Family Tree</title><style>${BASE}${css}</style></head><body><div class="grain"></div>${body}</body></html>`;
const win = (svg: string) => `<div class="shot"><div class="dots"><i></i><i></i><i></i></div>${svg}</div>`;

const G = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.3 0 11.6-2.1 15.5-5.7l-7.5-5.8c-2.1 1.4-4.8 2.3-8 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';
const gbtn = (href: string, label: string, cls = '') => `<a class="go g ${cls}" href="${esc(href)}">${G}<span>${label}</span></a>`;

/** "Sign up for early access" and "Sign in" both lead to the same Google sign-in; new people land on the waiting list. */
const access = (m: string): { nav: string; cta: string } => ({
  nav: `<a class="textlink" href="${esc(m)}">Member? Sign in</a>`,
  cta: `<span class="pill">Early access \u00b7 by invitation</span><div>${gbtn(m, 'Sign up for early access', 'gold big')}</div>
<div class="steps"><div><b>Sign in with Google</b>One tap, no new password.</div><div><b>We say yes</b>Each guest is approved by hand.</div><div><b>You're in</b>Then wander the tree.</div></div>
<p class="fine" style="margin-top:1.2rem">Already a member? <a href="${esc(m)}">Sign in</a></p>`,
});

/** The landing page: the story on the left and a slow slideshow of three screens on the right. Navy, red and gold. */
const landing = (m: string) => {
  const acc = access(m);
  const slides: Array<[string, string, string, string]> = [
    ['WANDER', 'The family tree', "Generations at a glance, one tap from anyone's story.", treeMock()],
    ['DISCOVER', 'Where they went', 'Pins, dates and the long road between them.', mapMock()],
    ['FOLLOW', 'A life in chapters', "Each person's story, with the history of their day beside it.", journeyMock()],
  ];
  const slide = ([n, h, p, svg]: (typeof slides)[number], i: number) =>
    `<figure class="slide${i === 0 ? ' on' : ''}" aria-hidden="${i === 0 ? 'false' : 'true'}"><p class="n">${n}</p><h3>${h}</h3><p class="cap">${p}</p>${win(svg)}</figure>`;
  const dots = slides.map(([, h], i) => `<button type="button" class="dot${i === 0 ? ' on' : ''}" aria-label="Show ${h}" data-i="${i}"></button>`).join('');
  return doc(`
body{background:#003049;color:#eae2b7}.grain{opacity:.2}body::before{content:'';display:block;height:6px;background:linear-gradient(90deg,#d62828 0 34%,#f77f00 34% 67%,#fcbf49 67%)}nav{color:#eae2b7}.go{background:#eae2b7;color:#003049}.go:hover{background:#fcbf49;color:#003049}
.cols{display:grid;grid-template-columns:.9fr 1.1fr;gap:4rem;align-items:center;padding:.5rem 0 2rem;min-height:calc(100vh - 9rem)}
h1{font-size:clamp(2.6rem,5vw,4.4rem)}h1 em{color:#fcbf49}.kick{color:#fcbf49}.lead{font-size:1.2rem;opacity:.8;margin:1.2rem 0 2rem;max-width:26rem}
.show{min-width:0}.slides{display:grid}
.slide{grid-area:1/1;margin:0;opacity:0;visibility:hidden;transform:translateX(24px);transition:opacity 1.2s ease,transform 1.2s ease,visibility 0s 1.2s}
.slide.on{opacity:1;visibility:visible;transform:none;transition:opacity 1.2s ease,transform 1.2s ease}
.slide .n{font:700 .8rem system-ui,sans-serif;letter-spacing:.2em;color:#fcbf49;margin:0 0 .6rem}.slide h3{font-size:1.6rem;margin:0 0 .3rem}.slide .cap{margin:0 0 .8rem;opacity:.75;max-width:30rem}
.shot{background:#fffdf8;border-color:#fffdf833;box-shadow:0 40px 80px -30px #000a}.fine{color:#eae2b7}
.ctl{display:flex;align-items:center;gap:.7rem;margin-top:.9rem}.dot{width:34px;height:6px;border:0;border-radius:3px;background:#eae2b740;cursor:pointer;padding:0;position:relative;overflow:hidden}
.dot.on{background:#eae2b740}.dot.on::after{content:'';position:absolute;inset:0;background:#fcbf49;transform-origin:left;animation:fill var(--t,7s) linear forwards}.paused .dot.on::after{animation-play-state:paused}
.arrow{width:2.2rem;height:2.2rem;border-radius:50%;border:1px solid #eae2b755;background:none;color:#eae2b7;cursor:pointer;font-size:1rem}.arrow:hover{background:#eae2b71f}
.dot:focus-visible,.arrow:focus-visible{outline:2px solid #fcbf49;outline-offset:3px}
nav .go{padding:.6rem 1.2rem}.go.g{display:inline-flex;align-items:center;gap:.6rem}.go.gold{background:#fcbf49;color:#003049}.go.gold:hover{background:#ffd479}.go.ghost{background:none;border:1px solid #eae2b7aa;color:#eae2b7}.go.ghost:hover{background:#eae2b71f}.go.big{padding:1rem 1.8rem;font-size:1.05rem}.go.g svg{background:#fff;border-radius:50%;padding:3px;width:24px;height:24px}
.pill{display:inline-block;font:700 .7rem system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;border:1px solid #fcbf49;color:#fcbf49;border-radius:99px;padding:.3rem .8rem;margin-bottom:1rem}
.steps{display:flex;gap:1rem;margin:1.6rem 0 0;max-width:31rem;font:.82rem/1.4 system-ui,sans-serif;flex-wrap:wrap}.steps div{flex:1;min-width:8rem;border-top:2px solid #fcbf49;padding-top:.6rem;opacity:.85}.steps b{display:block;font-weight:700;margin-bottom:.15rem}
.textlink{font:600 .78rem system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;text-decoration:none;border-bottom:1px solid #eae2b799;padding-bottom:2px}.fine a{color:#fcbf49}
@keyframes fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@media(prefers-reduced-motion:reduce){.slide,.slide.on{transition:none;transform:none}.dot.on::after{animation:none;transform:none}}
@media(max-width:820px){.cols{grid-template-columns:1fr;min-height:0}}`,
`<div class="w"><nav><span>Family Tree</span>${acc.nav}</nav>
<section class="cols"><div><p class="kick">Private family archive</p><h1>The story of us, <em>told properly</em>.</h1><p class="lead">A calm, beautiful place to wander our family's past. Trees, life stories and maps, kept for family only.</p>${acc.cta}<p class="fine" style="margin-top:1.4rem">Living relatives stay private.</p></div>
<div class="show" id="show"><div class="slides">${slides.map(slide).join('')}</div>
<div class="ctl"><button type="button" class="arrow" id="prev" aria-label="Previous">←</button>${dots}<button type="button" class="arrow" id="next" aria-label="Next">→</button></div></div></section></div>
<script>
(function(){
var root=document.getElementById('show'),sl=root.querySelectorAll('.slide'),dt=root.querySelectorAll('.dot'),i=0,timer,
reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches,MS=7000;
root.style.setProperty('--t',MS+'ms');
function go(n){i=(n+sl.length)%sl.length;sl.forEach(function(s,k){var on=k===i;s.classList.toggle('on',on);s.setAttribute('aria-hidden',on?'false':'true')});
dt.forEach(function(d,k){d.classList.remove('on')});void root.offsetWidth;dt[i].classList.add('on');arm()}
function arm(){clearTimeout(timer);if(!reduce&&!root.classList.contains('paused'))timer=setTimeout(function(){go(i+1)},MS)}
root.querySelector('#next').onclick=function(){go(i+1)};root.querySelector('#prev').onclick=function(){go(i-1)};
dt.forEach(function(d){d.onclick=function(){go(+d.dataset.i)}});
root.addEventListener('mouseenter',function(){root.classList.add('paused');clearTimeout(timer)});
root.addEventListener('mouseleave',function(){root.classList.remove('paused');go(i)});
root.addEventListener('focusin',function(){root.classList.add('paused');clearTimeout(timer)});
root.addEventListener('focusout',function(){root.classList.remove('paused');go(i)});
document.addEventListener('keydown',function(e){if(e.key==='ArrowRight')go(i+1);if(e.key==='ArrowLeft')go(i-1)});
if(reduce)dt[0].classList.remove('on');go(0);
})();
</script>`);
};
export const pageLanding = (m: string) => landing(m);
