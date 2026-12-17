// Screen check: opens every page of the built app at phone width (390px) and desktop width (1100px) and fails on layout bugs
// that typechecks cannot see: a page that scrolls sideways, a list shown twice, a phone control that is missing, or a script error.
// Run after building the app with the made-up sample family:
//   DATA_DIR=test/fixtures/sample-family npx tsx scripts/build-data.ts --mode=private && npx vite build && npm run screens
// Uses the Chrome already installed on the computer or CI runner (no browser download).
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const PORT = 4179;
const BASE = `http://localhost:${PORT}/`;
const failures = [];
// Never hang a CI run: give up after two minutes.
setTimeout(() => { console.error(`Screen check timed out. Failed so far (${failures.length}):\n  ${failures.join('\n  ')}`); process.exit(1); }, 120000).unref();
const fail = (where, msg) => failures.push(`${where}: ${msg}`);

// Started straight from node_modules (not through npx) in its own process group, so it can be stopped completely at the end.
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: ['ignore', 'pipe', 'inherit'], detached: true });
const stop = () => { try { process.kill(-server.pid, 'SIGTERM'); } catch { /* already gone */ } };
await new Promise((resolve, reject) => {
  const t = setTimeout(() => { stop(); reject(new Error('vite preview did not start')); }, 30000);
  server.stdout.on('data', (b) => { if (String(b).includes(String(PORT))) { clearTimeout(t); resolve(); } });
});

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const width of [390, 1100]) {
    const phone = width < 700;
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    // The error and where it happened (the first lines of its stack), so a crash on the CI machine can be found in the same build here.
    page.on('pageerror', (e) => fail(`${width}px`, `script error: ${e.message}\n    ${(e.stack ?? '').split('\n').slice(1, 9).join('\n    ')}`));
    await page.goto(BASE);
    await page.waitForSelector('.topbar');

    const visible = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; }, sel);
    // The menu has five sections; Family tree, Where & when and Explore show their views as tabs under the menu.
    const PATH = { Home: ['Home'], Tree: ['Family tree', 'Tree'], Fan: ['Family tree', 'Fan'], Stories: ['Stories'], Map: ['Where & when', 'Map'], Timeline: ['Where & when', 'Timeline'], 'Places to visit': ['Explore', 'Places to visit'], Work: ['Explore', 'Work'], Faith: ['Explore', 'Faith'] };
    const go = async (label) => {
      for (const [i, l] of PATH[label].entries()) {
        const ok = await page.evaluate(([l, sel]) => { const b = [...document.querySelectorAll(sel)].find((x) => x.firstChild?.textContent.trim() === l); b?.click(); return !!b; }, [l, i === 0 ? '.view-tabs button' : '.sub-tabs button']);
        if (!ok) fail(`${width}px`, `no "${l}" button`);
        // Wait until the button is the active one, not a fixed time: CI machines are slower than laptops.
        await page.waitForFunction(([l, sel]) => [...document.querySelectorAll(sel)].some((x) => x.firstChild?.textContent.trim() === l && x.classList.contains('active')), [l, i === 0 ? '.view-tabs button' : '.sub-tabs button'], { timeout: 10000 }).catch(() => fail(`${width}px`, `"${l}" did not open`));
        await page.waitForTimeout(i === 0 && PATH[label].length > 1 ? 100 : 800);
      }
    };
    const noSideScroll = async (where) => {
      const over = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.querySelector('.app')?.scrollWidth ?? 0) - window.innerWidth);
      if (over > 1) fail(where, `page is ${over}px wider than the screen`);
    };
    const expect = async (where, sel, want) => {
      if ((await visible(sel)) !== want) fail(where, `${sel} should be ${want ? 'visible' : 'hidden'}`);
    };

    // Everyone lands on Home.
    await expect(`${width}px landing`, '.ab', true);
    await expect(`${width}px menu`, '.burger', phone);

    // Search: the button opens it at every width, typing finds the sample family, and Close shuts it.
    await page.click('.search-btn');
    await page.fill('.ss-top input', 'example');
    if ((await page.locator('.ss-hit').count()) === 0) fail(`${width}px search`, 'no results for "example"');
    await page.click('.ss-top .chip');
    await expect(`${width}px search`, '.ss', false);

    for (const view of Object.keys(PATH)) {
      await go(view);
      await noSideScroll(`${width}px ${view}`);
    }

    // Map: "Who was where" appears exactly once (the right-hand panel on wide screens, an accordion on phones).
    await go('Map');
    await expect(`${width}px map`, '.mv-sidecell', !phone);
    await expect(`${width}px map`, '.mv-fam-peek', phone);
    await expect(`${width}px map`, '.mv-dock', phone);
    if (phone) {
      await page.click('.mv-fam-peek');
      await expect(`${width}px map (Who was where open)`, '.mv-wfam', true);
      await expect(`${width}px map (Who was where open)`, '.mv-sidecell', false);
    }

    // Timeline: the draggable bar between events and people on phones.
    await go('Timeline');
    await expect(`${width}px timeline`, '.rv-split', phone);

    // Journey: on phones the story and In the world are fixed pages; Back / Next do not move between chapters.
    await go('Stories');
    // The story list must scroll when it is longer than the screen (on phones the chapter page is fixed, the list is not).
    const listScrolls = await page.evaluate(() => {
      // Some box around the list has to scroll by touch (overflow hidden only scrolls from code, not a finger).
      for (let e = document.querySelector('.jr-all')?.parentElement; e; e = e.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(e).overflowY)) return true;
        if (getComputedStyle(e).overflowY === 'hidden') return false;
      }
      return true; // nothing clips it: the page itself scrolls
    });
    if (!listScrolls) fail(`${width}px stories`, 'the story list does not scroll');
    await page.evaluate(() => document.querySelector('.jr-story, .jr-hl')?.click());
    await page.waitForTimeout(500);
    await expect(`${width}px journey`, '.jr-pages', phone);
    if (phone) {
      const navTop = () => page.evaluate(() => Math.round(document.querySelector('.jr-nav').getBoundingClientRect().top));
      const before = await navTop();
      await page.evaluate(() => [...document.querySelectorAll('.jr-nav .btn')].find((b) => /Next/.test(b.textContent))?.click());
      await page.waitForTimeout(300);
      if ((await navTop()) !== before) fail(`${width}px journey`, 'Back / Next moved when going to the next chapter');
    }
    await noSideScroll(`${width}px journey chapter`);

    // Professions: on phones a Filters button and a peek bar, and no instructions line.
    await go('Work');
    await expect(`${width}px professions`, '.pf-filters-btn', phone);
    await expect(`${width}px professions`, '.pf-peek', phone);
    await expect(`${width}px professions`, '.pf-hint', !phone);
    // Pinch replaces the + and - buttons on phones; Reset stays everywhere.
    await expect(`${width}px professions`, '.pf-zoom [data-zoom="in"]', !phone);
    await expect(`${width}px professions`, '.pf-zoom [data-zoom="out"]', !phone);
    await expect(`${width}px professions`, '.pf-reset', true);

    // Places: a card per stop; on phones the list of regions sits above the cards instead of beside them; See proof opens and closes.
    await go('Places to visit');
    await page.waitForSelector('.pl-card', { timeout: 10000 }).catch(() => undefined);
    if ((await page.locator('.pl-card').count()) === 0) fail(`${width}px places`, 'no stops');
    const stacked = await page.evaluate(() => {
      const a = document.querySelector('.pl-side')?.getBoundingClientRect();
      const b = document.querySelector('.pl-grid')?.getBoundingClientRect();
      return !!a && !!b && a.bottom <= b.top;
    });
    if (stacked !== phone) fail(`${width}px places`, phone ? 'regions should be above the cards' : 'regions should be beside the cards');
    await page.locator('.pl-card button', { hasText: 'See proof' }).first().click();
    await expect(`${width}px places (proof open)`, '.pl-proof', true);
    await noSideScroll(`${width}px places (proof open)`);
    await page.click('.pl-proof .lb-head .btn');
    await expect(`${width}px places (proof closed)`, '.pl-proof', false);

    // Photos and comments: hidden when the server says nothing is turned on (here there is no /api/me at all) ...
    const openPerson = async () => {
      await page.click('.search-btn');
      await page.fill('.ss-top input', 'carl example');
      await page.locator('.ss-hit').first().click();
      await page.waitForTimeout(400);
    };
    await go('Map');
    await openPerson();
    await expect(`${width}px person (contributions off)`, '.ct', false);
    // ... and shown, with both boxes, when the admin has turned them on for this viewer.
    await page.route('**/api/me', (r) => r.fulfill({ json: { layer: 'all', contributions: 'on', can: { comment: true, photo: true } } }));
    await page.route('**/api/comments?*', (r) => r.fulfill({ json: { items: [{ id: 1, by: 'kin', mine: true, body: 'A sample memory.', created: '2026-01-01 00:00:00' }] } }));
    await page.route('**/api/photos?*', (r) => r.fulfill({ json: { items: [] } }));
    await page.route('**/api/recordings?*', (r) => r.fulfill({ json: { items: [] } }));
    await page.reload();
    await page.waitForSelector('.topbar');
    await go('Map');
    await openPerson();
    await expect(`${width}px person (contributions on)`, '.ct', true);
    await expect(`${width}px person (contributions on)`, '.ct-new textarea', true);
    await expect(`${width}px person (contributions on)`, '.jr-addmenu', true);
    await noSideScroll(`${width}px person with comments`);

    await page.close();
  }
} finally {
  await browser.close();
  stop();
}

if (failures.length) {
  console.error(`Screen check failed (${failures.length}):\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log('Screen check passed at 390px and 1100px.');
process.exit(0);
