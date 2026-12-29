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

// Wordless: the board and the keyboard side by side, so all of it is on the screen at once, for the shortest words and the
// longest, with three hints showing (a long clue among them).
test('Wordless is on the TV\'s screen all at once, and the remote starts on the keyboard', async ({ browser }) => {
  test.setTimeout(300000);
  const words = ['cat', 'boat', 'plant', 'orange', 'kitchen', 'elephant', 'crocodile', 'strawberry'];
  for (const size of [BIG, SMALL[0]]) {
    const { context, page } = await tvAt(browser, size);
    let word = '';
    // (A word that's begun is kept, and would open again instead of the next one.)
    await page.addInitScript(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('paused')) localStorage.removeItem(k); });
    await page.route('**/api/paused/wordless*', r => r.fulfill({ json: { paused: null, gone: '', went: [], waiting: 0, kept: true, had: true } }));
    await page.route('**/api/themes*', r => r.fulfill({ json: [{ id: 'classic', label: 'Classic', emoji: '🔤', subject: 'Word', words: [word] }] }));
    await page.route('**/api/wordless/hints*', r => r.fulfill({ json: { category: 'Something you see every day', clue: 'You would look for one of these in the kitchen, in the garden or beside the sea, and it is hard to miss once you know what it looks like', endsLike: 'banana' } }));
    for (word of size === BIG ? words : ['cat', 'kitchen', 'strawberry']) {
      await openPage(page, '/wordless.html');
      const level = [4, 6, 8, 10].findIndex(n => word.length <= n) + 1;
      await expect(page.locator('#difficultyOverlay')).toBeVisible();
      await page.locator(`.difficulty-choice:nth-child(${level})`).click();
      await expect(page.locator('#key-q')).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(page.locator('#hintBtn')).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(page.locator('.key:focus')).toHaveCount(1);
      await page.locator('#key-q').focus();
      // One wrong guess, typed with OK on the key the highlight is on, and the three hints.
      const letter = 'qw'.split('').find(l => !word.includes(l));
      if (letter === 'w') await page.keyboard.press('ArrowRight');
      for (let i = 0; i < word.length; i++) await page.keyboard.press('Enter');
      await page.evaluate(() => document.getElementById('key-enter').click());
      await page.waitForTimeout(word.length * 250 + 400);
      for (let i = 0; i < 3; i++) await page.evaluate(() => document.getElementById('hintBtn').click());
      await expect(page.locator('#hintList li')).toHaveCount(3);
      await page.waitForTimeout(400);
      const got = await page.evaluate(() => {
        const box = e => { const r = e.getBoundingClientRect(); return { what: e.id || e.className, left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
        const all = [...document.querySelectorAll('#puzzleTitle, #hintBtn, #hintList li, .tile, .key, #tvHint')].map(box);
        const bar = box(document.querySelector('.ah')), foot = box(document.getElementById('tvBar'));
        const over = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        return {
          scrolled: scrollY, tiles: document.querySelectorAll('.tile').length, small: Math.min(...all.filter(b => /tile/.test(b.what)).map(b => b.right - b.left)),
          outside: all.filter(b => b.left < innerWidth * 0.05 - 1 || b.right > innerWidth * 0.95 + 1 || b.top < bar.bottom || b.bottom > innerHeight * 0.95).map(b => b.what),
          covered: all.filter(b => over(b, foot)).map(b => b.what),
          touching: all.filter((a, i) => all.some((b, k) => k > i && over(a, b))).map(b => b.what)
        };
      });
      expect(got, `${word} at ${size.viewport.width}`).toMatchObject({ scrolled: 0, tiles: word.length * 6, outside: [], covered: [], touching: [] });
      expect(got.small).toBeGreaterThan(60);
      if (process.env.SIZE_SHOTS) await page.screenshot({ path: `${process.env.SIZE_SHOTS}/wordless-${size.viewport.width}-${word.length}.png` });
      if (word.length === 3) {
        // Everything there is to press can be reached with the arrows, and it's all in sight on the way.
        const met = new Set();
        const go = async (key, times) => { for (let i = 0; i < times; i++) { await page.keyboard.press(key); met.add(await page.evaluate(() => document.activeElement.id || document.activeElement.className)); } };
        await go('ArrowDown', 2);
        await go('ArrowRight', 7);
        await go('ArrowUp', 3);
        await go('ArrowRight', 5);
        await go('ArrowLeft', 6);
        for (const id of ['key-enter', 'difficultyBtn', 'themeSelect', 'helpBtn', 'leaderboardBtn']) expect([...met], id).toContain(id);
        expect(await page.evaluate(() => scrollY)).toBe(0);
      }
    }
    await context.close();
  }
});

// Playing Wordless with the remote.
async function wordlessOnTv(browser, words) {
  const { context, page } = await tvAt(browser, BIG);
  await page.addInitScript(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('paused')) localStorage.removeItem(k); });
  await page.route('**/api/paused/wordless*', r => r.fulfill({ json: { paused: null, gone: '', went: [], waiting: 0, kept: true, had: true } }));
  const theme = (id, label, list) => ({ id, label, emoji: '🔤', subject: 'word', accent: '#7dd3fc', bg: '#0f1115', font: 'sans-serif', words: list });
  await page.route('**/api/themes*', r => r.fulfill({ json: [theme('classic', 'Classic', words), theme('space', 'Space', words)] }));
  await page.route('**/api/wordless/hints*', r => r.fulfill({ json: { category: 'Thing', clue: 'Something you see every day', endsLike: 'banana' } }));
  await openPage(page, '/wordless.html');
  await page.locator(`.difficulty-choice:nth-child(${[4, 6, 8, 10].findIndex(n => words[0].length <= n) + 1})`).click();
  await expect(page.locator('#key-q')).toBeFocused();
  const at = () => page.evaluate(() => document.activeElement.id);
  const type = word => page.evaluate(w => { for (const c of w) document.getElementById(`key-${c}`).click(); document.getElementById('key-enter').click(); }, word);
  return { context, page, at, type };
}
test('Wordless on a TV: Up from the top row is Hint and Down is the key it came from, and with no hints left it\'s How to play', async ({ browser }) => {
  const { context, page, at } = await wordlessOnTv(browser, ['plant']);
  const top = [...'qwertyuiop', 'back'];
  for (const hints of [true, false]) {
    if (!hints) { for (let i = 0; i < 3; i++) await page.evaluate(() => document.getElementById('hintBtn').click()); await expect(page.locator('#hintBtn')).toBeDisabled(); }
    for (const k of top) {
      await page.locator(`#key-${k}`).focus();
      await page.keyboard.press('ArrowUp');
      expect(await at(), `up from ${k}`).toBe(hints ? 'hintBtn' : 'helpBtn');
      await page.keyboard.press('ArrowDown');
      expect(await at(), `down again to ${k}`).toBe(`key-${k}`);
    }
  }
  // From Enter it's a key, then the row above, then the same.
  await page.locator('#key-enter').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
  expect(await at()).toBe('helpBtn');
  // The rest up there is still in reach.
  const met = new Set();
  for (let i = 0; i < 5; i++) { await page.keyboard.press('ArrowRight'); met.add(await at()); }
  for (const id of ['leaderboardBtn', 'themeSelect', 'adultBtn', 'difficultyBtn']) expect([...met]).toContain(id);
  await context.close();
});
test('Wordless on a TV: a slip on the theme asks before the word is lost, and the board stays where it is as hints come in', async ({ browser }) => {
  const { context, page, type } = await wordlessOnTv(browser, ['strawberry']);
  const where = () => page.evaluate(() => { const r = document.getElementById('board').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; });
  const was = await where();
  for (let i = 0; i < 3; i++) { await page.evaluate(() => document.getElementById('hintBtn').click()); expect(await where()).toEqual(was); }
  await type('qqqqqqqqqq');
  await page.waitForTimeout(3000);
  expect(await where()).toEqual(was);
  await page.locator('#themeSelect').focus();
  await page.keyboard.press('Enter');
  const card = page.locator('.tv-confirm');
  await expect(card.locator('h2')).toHaveText('Change the theme? You\'ll lose this word.');
  await expect(card.locator('.tv-btn')).toHaveText(['Keep playing', 'Change it']);
  await expect(card.locator('.tv-btn').first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  await expect(page.locator('#themeSelect')).toHaveValue('classic');
  await expect(page.locator('#row-0 .tile.absent, #row-0 .tile.correct, #row-0 .tile.present')).toHaveCount(10);
  // Back on the remote (the TV app goes a page back) is Keep playing too.
  await page.locator('#themeSelect').focus();
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(1);
  await page.evaluate(() => history.back());
  await expect(card).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/wordless.html');
  await expect(page.locator('#row-0 .tile.absent, #row-0 .tile.correct, #row-0 .tile.present')).toHaveCount(10);
  await context.close();
});
test('Wordless on a TV: a slip on the theme while the winning letters turn waits for the results', async ({ browser }) => {
  const { context, page, type } = await wordlessOnTv(browser, ['plant']);
  await type('plant');
  await page.evaluate(() => { const s = document.getElementById('themeSelect'); s.value = [...s.options].at(-1).value; s.dispatchEvent(new Event('change')); });
  await page.evaluate(() => document.getElementById('difficultyBtn').click());
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.ew-card')).toContainText('PLANT');
  await expect(page.locator('#difficultyOverlay')).toBeHidden();
  await context.close();
});
test('Wordless on a TV: with the results closed, New Game starts one and OK anywhere else brings them back', async ({ browser }) => {
  const { context, page, at, type } = await wordlessOnTv(browser, ['plant']);
  await type('plant');
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 10000 });
  const line = page.locator('.ew-tvhint');
  const close = async () => { await page.waitForTimeout(500); await page.keyboard.press('Escape'); await expect(page.locator('.ew-card')).toBeHidden(); };
  await close();
  await expect(line).toBeVisible();
  // The line, the TV's name and the board are apart, inside the part every TV shows.
  const boxes = await page.evaluate(() => ['.ew-tvhint', '#tvBar', '#board', '#keyboard'].map(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
  const over = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  expect(boxes.slice(1).filter(b => over(boxes[0], b))).toEqual([]);
  expect(boxes[0][2]).toBeLessThanOrEqual(1920 * 0.95 + 1);
  expect(boxes[0][3]).toBeLessThanOrEqual(1080 * 0.95 + 1);
  if (process.env.SIZE_SHOTS) await page.screenshot({ path: `${process.env.SIZE_SHOTS}/wordless-results-closed.png` });
  await page.locator('#key-t').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ew-card')).toBeVisible();
  await close();
  await page.locator('#key-t').focus();
  await page.keyboard.press('ArrowUp');
  expect(await at()).toBe('newGameBtn');
  await expect(line).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ew-card')).toBeHidden();
  await expect(page.locator('#newGameBtn')).toBeHidden();
  await expect(page.locator('.tile.correct')).toHaveCount(0);
  await context.close();
});

// "Press OK to see your results" is in the top bar, so it's never on a board, a button or the TV's name, in any game.
const PLAY = {
  bigswing: ['.cab-go'], blocks: [], bricks: [], bucketdrop: ['.cab-go'], chess: ['#goBtn'], clueless: ['#coverBtn'], corporun: ['[data-a="play"]'], crisscross: ['#newTvBtn', '#localGo'],
  daredevil: ['[data-mode="tvremote"]', '#goBtn'], dino: [], launcher: ['.cab-go'], partdeux: [], racer: ['.cab-go'], rambler: [], scuffle: [], sharks: [], snake: [],
  spinsolve: ['#goBtn'], sudoku: ['#coverBtn'], towers: ['#playBtn'], train: ['.cab-go'], trivia: ['[data-mode="tvremote"]', '#goBtn', '#startBtn'], tumbler: [], wordless: ['.difficulty-choice:nth-child(2)']
};
test('with the results closed, the line about them is clear of every game\'s board, its buttons and the TV\'s name', async ({ browser }) => {
  test.setTimeout(300000);
  const { context, page } = await tvAt(browser, BIG);
  const LOGO = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 678 445"><path d="M0 0h678v445H0z"/></svg>');
  await page.route('**/api/custom', r => r.fulfill({ json: { brand: { avatar: LOGO, wide: LOGO, square: LOGO }, sprites: [], coin: [], clips: [], images: [], surprise: 0 } }));
  for (const [game, steps] of Object.entries(PLAY)) {
    await page.goto(`/${game}.html`);
    await expect(page.locator('#tvBar'), game).toBeVisible();
    await expect(page.locator('.ah-brand .word.mist-stroke'), game).toBeVisible();
    for (const step of steps) {
      // (A word an earlier test left opens by itself, in place of How hard?)
      if (game === 'wordless' && await page.locator('.board-row').first().waitFor({ timeout: 3000 }).then(() => true, () => false)) break;
      await expect(page.locator(step).first(), `${game} ${step}`).toBeVisible();
      await page.locator(step).first().evaluate(b => b.click());
    }
    await page.waitForTimeout(500);
    await page.evaluate(() => { ArcadeEnd.show({ title: 'The end', score: 1, noSave: '', again() {}, setup() {} }); ArcadeEnd.close(); });
    for (const down of [0, 5000]) {
      await page.evaluate(y => scrollTo(0, y), down);
      await page.waitForTimeout(350);
      if (process.env.SIZE_SHOTS) await page.screenshot({ path: `${process.env.SIZE_SHOTS}/closed-${game}${down ? '-down' : ''}.png` });
      const got = await page.evaluate(() => {
        const line = document.querySelector('.ew-tvhint'), a = line.getBoundingClientRect();
        const over = e => { const b = e.getBoundingClientRect(); return b.width > 1 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; };
        const onTop = [[a.left + 4, a.top + 8], [a.right - 4, a.bottom - 8], [(a.left + a.right) / 2, (a.top + a.bottom) / 2]].every(([x, y]) => document.elementFromPoint(x, y) === line);
        return { shown: a.width > 100, onTop, safe: a.top >= 1080 * 0.045 && a.right <= 1920 * 0.95 && a.height < 60,
          over: [...document.querySelectorAll('#tvBar, .ah-brand, .ah-ib, .ah-back')].filter(over).map(e => e.id || e.className),
          under: [...document.querySelectorAll('.tv-stage, #board, .puzzle-board, .cc-cell, .tile')].filter(e => over(e) && scrollY === 0).map(e => e.id || e.className) };
      });
      expect(got, `${game}, ${down ? 'scrolled down' : 'at the top'}`).toEqual({ shown: true, onTop: true, safe: true, over: [], under: [] });
    }
  }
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
