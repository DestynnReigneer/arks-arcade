'use strict';

// The TV pages on TVs that say they're smaller than they are. Every TV page is drawn for a screen 1920 wide
// (tv.css), but many TVs tell a page they're 960 by 540 with two of the screen's pixels to each of the page's, and
// some are 1280 by 720. The TV app shows the pages zoomed out there, so they get 1920 to draw on. A browser can't be
// the app, so these tests ask for the same thing the standard way: a viewport 1920 wide, zoomed out to fit.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const FAKE = `http://localhost:${PORT + 1}`;   // the pretend ARKS ID (serve.js)
const TV_UA = 'Mozilla/5.0 (Linux; Android 11; SHIELD Android TV Build/RQ1A.210105.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Safari/537.36 ARKS-TV/1.0.0';
const BIG = { viewport: { width: 1920, height: 1080 } };
const SMALL = [
  { viewport: { width: 960, height: 540 }, deviceScaleFactor: 2, isMobile: true },
  { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, isMobile: true }
];

let signedInTv = null;
test.beforeEach(({}, info) => {
  info.skip(info.project.name !== 'laptop', 'TV tests run once, at TV sizes');
  info.setTimeout(150000);
});
test.beforeAll(async ({ browser }, info) => {
  if (info.project.name !== 'laptop') return;
  const context = await browser.newContext({ ...BIG, userAgent: TV_UA, baseURL: `http://localhost:${PORT}` });
  const page = await context.newPage();
  await quietFonts(page);
  await page.goto('/');
  const code = page.locator('.tv-pair .tv-code');
  await expect(code).toBeVisible();
  const userCode = (await code.textContent()).replace(/\s/g, '');
  await fetch(`${FAKE}/test/tv/approve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userCode, as: 'garage' }) });
  await expect(page.locator('#tvBar')).toContainText('Garage TV', { timeout: 20000 });
  await expect(page.locator('.tv-pair')).toHaveCount(0);
  signedInTv = await context.storageState();
  await context.close();
});

async function tvAt(browser, size) {
  const context = await browser.newContext({ ...size, userAgent: TV_UA, storageState: signedInTv, baseURL: `http://localhost:${PORT}` });
  const page = await context.newPage();
  await quietFonts(page);
  if (size.isMobile) {
    await page.route(url => /^\/$|\.html$/.test(new URL(url).pathname), async route => {
      const got = await route.fetch();
      await route.fulfill({ response: got, body: (await got.text()).replace(/<meta name="viewport"[^>]*>/, '<meta name="viewport" content="width=1920">') });
    });
  }
  return { context, page };
}

// Where the things on a page are, in the page's own pixels.
const places = page => page.evaluate(() => {
  const box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
  const seen = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().width > 1;
  const out = {}, met = {};
  document.querySelectorAll('.ah, #tvBar, .tv-stage, .tv-go, button, a[href], select').forEach(e => {
    if (!seen(e)) return;
    const what = `${e.tagName} ${e.id || e.className} ${(e.textContent || '').trim().slice(0, 20)}`;
    met[what] = (met[what] || 0) + 1;
    out[`${met[what]} ${what}`] = box(e);
  });
  return { width: innerWidth, height: innerHeight, wide: document.documentElement.scrollWidth, out };
});

for (const path of ['/', '/sharks.html', '/daredevil.html', '/trivia.html', '/sudoku.html', '/racer.html']) {
  test(`${path} looks the same on a TV that says it's smaller`, async ({ browser }) => {
    const big = await tvAt(browser, BIG);
    await openPage(big.page, path);
    await big.page.waitForTimeout(500);
    const want = await places(big.page);
    await big.context.close();
    for (const size of SMALL) {
      const { context, page } = await tvAt(browser, size);
      await openPage(page, path);
      await page.waitForTimeout(500);
      const got = await places(page);
      expect([got.width, got.height]).toEqual([1920, 1080]);
      expect(got.wide).toBeLessThanOrEqual(1920);
      // (Every row can round to a pixel more on the smaller page, so what's far down a long page may be a little lower.)
      const near = box => 3 + box[1] * 0.004;
      const off = Object.entries(want.out).filter(([k, b]) => !got.out[k] || got.out[k].some((n, i) => Math.abs(n - b[i]) > near(b)));
      expect(off.map(([k, b]) => `${k}: ${b} became ${got.out[k]}`)).toEqual([]);
      if (process.env.SIZE_SHOTS) await page.screenshot({ path: `${process.env.SIZE_SHOTS}/arcade${path.replace(/\W/g, '-')}${size.viewport.width}.png` });
      await context.close();
    }
  });
}

test('Space Sharks: nothing is on top of anything else, and it draws only as many pixels as the TV has', async ({ browser }) => {
  for (const size of [...SMALL, BIG]) {
    const { context, page } = await tvAt(browser, size);
    await openPage(page, '/sharks.html');
    const { out } = await places(page);
    const find = re => out[Object.keys(out).find(k => re.test(k))];
    const stage = find(/tv-stage/), bar = find(/tvBar/), top = find(/ ah/);
    const over = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    expect(top[0]).toBeGreaterThanOrEqual(0);
    expect(top[2]).toBeLessThanOrEqual(1920);
    for (const [k, b] of Object.entries(out)) {
      if (!/ (BUTTON|SELECT) /.test(k)) continue;
      expect(over(b, bar), `the TV's name is on ${k}`).toBe(false);
      if (!/ ah-|stage/.test(k) && b[0] < stage[0]) expect(over(b, stage), `the game is on ${k}`).toBe(false);
    }
    // One of the page's pixels is one of the TV's at the most, or the games would draw four times too many.
    expect(await page.evaluate(() => devicePixelRatio)).toBeLessThanOrEqual(1.01);
    expect(await page.evaluate(() => Math.max(...[...document.querySelectorAll('canvas')].map(c => c.width)))).toBeLessThanOrEqual(1920);
    await context.close();
  }
});

test('the remote and a finger land where they should on a TV that says it\'s 960 wide', async ({ browser }) => {
  const { context, page } = await tvAt(browser, { ...SMALL[0], hasTouch: true });
  await openPage(page, '/daredevil.html');
  await expect.poll(() => page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  const at = () => page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return r.top; });
  const first = await at();
  await page.keyboard.press('ArrowDown');
  expect(await at()).toBeGreaterThan(first);
  // A finger, on the glass over where the button is drawn.
  const button = page.locator('[data-mode="tvremote"]');
  await button.scrollIntoViewIfNeeded();
  const drawn = await button.boundingBox();
  await page.touchscreen.tap(drawn.x + drawn.width / 2, drawn.y + drawn.height / 2);
  await expect(page.locator('[data-mode="tvremote"]')).toHaveAttribute('aria-pressed', 'true');
  await context.close();
});

test('a small TV\'s own browser gets the whole width too', async ({ browser }) => {
  const context = await browser.newContext({ ...SMALL[0], userAgent: TV_UA.replace(/ ARKS-TV.*/, ''), baseURL: `http://localhost:${PORT}` });
  const page = await context.newPage();
  await quietFonts(page);
  await openPage(page, '/sharks.html?tv=1');
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1920);
  // A phone that isn't being used as a TV keeps its own width.
  await openPage(page, '/sharks.html?tv=0');
  expect(await page.evaluate(() => innerWidth)).toBe(960);
  await context.close();
});
