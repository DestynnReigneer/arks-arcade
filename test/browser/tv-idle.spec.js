'use strict';

// What the arcade's pages tell the TV app before its screen saver comes on (public/tv-idle.js), asked the way the
// app asks: window.arksTvIdle() on the real page, at the size and with the user agent of the TV. The rules on
// their own are in test/tv-idle.test.js.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const FAKE = `http://localhost:${PORT + 1}`;   // the pretend ARKS ID (serve.js)
const TV_UA = 'Mozilla/5.0 (Linux; Android 11; SHIELD Android TV Build/RQ1A.210105.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Safari/537.36 ARKS-TV/1.0.0';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';

let signedInTv = null;
test.use({ userAgent: TV_UA, viewport: { width: 1920, height: 1080 }, isMobile: false, hasTouch: false, storageState: async ({}, use) => use(signedInTv || undefined) });
test.beforeEach(({}, info) => {
  info.skip(info.project.name !== 'laptop', 'TV tests run once, at TV size');
  info.setTimeout(120000);
});

const answer = page => page.evaluate(() => window.arksTvIdle());

// Setting the TV up once, for every test here. The code on the screen has to stay until somebody has scanned it.
test.beforeAll(async ({ browser }, info) => {
  if (info.project.name !== 'laptop') return;
  const context = await browser.newContext({ userAgent: TV_UA, viewport: { width: 1920, height: 1080 }, baseURL: `http://localhost:${PORT}`, storageState: undefined });
  const page = await context.newPage();
  await quietFonts(page);
  await page.goto('/');
  const code = page.locator('.tv-pair .tv-code');
  await expect(code).toBeVisible();
  expect(await answer(page)).toBe('busy');
  const userCode = (await code.textContent()).replace(/\s/g, '');
  const said = await fetch(`${FAKE}/test/tv/approve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userCode, as: 'attic' }) }).then(r => r.json());
  expect(said.ok).toBe(true);
  await expect(page.locator('#tvBar')).toContainText('Attic TV', { timeout: 20000 });
  await expect(page.locator('.tv-pair')).toHaveCount(0);
  await expect.poll(() => answer(page)).toBe('still:0');
  signedInTv = await context.storageState();
  await context.close();
});

async function open(page, path) {
  await quietFonts(page);
  await openPage(page, path);
}

test('every page a TV opens stands still until somebody plays', async ({ page }) => {
  test.setTimeout(400000);
  await quietFonts(page);
  const said = {};
  for (const path of ['/', '/trophies.html', '/daredevil.html', '/partdeux.html', '/scuffle.html', '/rambler.html', '/trivia.html', '/wordless.html',
    '/sudoku.html', '/clueless.html', '/crisscross.html', '/spinsolve.html', '/sharks.html', '/snake.html', '/dino.html', '/blocks.html', '/bricks.html', '/towers.html',
    '/chess.html', '/tumbler.html', '/racer.html', '/bucketdrop.html', '/bigswing.html', '/launcher.html', '/train.html']) {
    await openPage(page, path);
    said[path] = await answer(page);
  }
  expect(Object.entries(said).filter(([, a]) => a !== 'still:0')).toEqual([]);
});

test('Snake: busy while it moves, still while it\'s paused and at the end', async ({ page }) => {
  await open(page, '/snake.html');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => SnakeTest.state())).toBe('playing');
  expect(await answer(page)).toBe('busy');
  await page.keyboard.press('p');
  await expect.poll(() => page.evaluate(() => SnakeTest.state())).toBe('paused');
  expect(await answer(page)).toBe('still:0');
  // Picked up again: the 3, 2, 1 counts as playing.
  await page.keyboard.press('p');
  await expect.poll(() => page.evaluate(() => SnakeTest.state())).toMatch(/counting|playing/);
  expect(await answer(page)).toBe('busy');
  // Into the wall: the card at the end.
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 40000 });
  expect(await answer(page)).toBe('still:0');
});

test('Dino Dash: a paused run stands still', async ({ page }) => {
  await open(page, '/dino.html');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => DinoTest.state())).toBe('playing');
  expect(await answer(page)).toBe('busy');
  await page.evaluate(() => document.getElementById('pauseBtn').click());
  await expect.poll(() => page.evaluate(() => DinoTest.state())).toBe('paused');
  expect(await answer(page)).toBe('still:0');
});

test('How to play over a game stands still, and Sudoku and Clueless are busy until they\'re paused', async ({ page }) => {
  await open(page, '/snake.html');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => SnakeTest.state())).toBe('playing');
  await page.evaluate(() => document.getElementById('helpBtn').click());
  await expect(page.locator('.tut-overlay:not([hidden])')).toBeVisible();
  expect(await answer(page)).toBe('still:0');
  for (const path of ['/sudoku.html', '/clueless.html']) {
    await openPage(page, path);
    expect(await answer(page), `${path} before Start`).toBe('still:0');
    await page.evaluate(() => document.getElementById('coverBtn').click());
    await expect.poll(() => answer(page), { message: `${path} being played`, timeout: 15000 }).toBe('busy');
    await page.evaluate(() => ArcadeBack.back());
    await expect.poll(() => answer(page), { message: `${path} paused` }).toBe('still:0');
  }
});

test('Wordless: still until the first letter', async ({ page }) => {
  await open(page, '/wordless.html');
  expect(await answer(page)).toBe('still:0');
  await page.locator('.difficulty-choice').first().click();
  await expect(page.locator('#difficultyOverlay')).toBeHidden();
  expect(await answer(page)).toBe('still:0');
  await page.keyboard.press('a');
  expect(await answer(page)).toBe('busy');
});

test('Words with Family: setting up a game stands still, and the game is busy', async ({ page }) => {
  await open(page, '/crisscross.html');
  await page.evaluate(() => document.getElementById('newBotBtn').click());
  await expect(page.locator('#newLocal')).toBeVisible();
  expect(await answer(page)).toBe('still:0');
  await page.evaluate(() => document.getElementById('localGo').click());
  await expect(page.locator('#game')).toBeVisible();
  expect(await answer(page)).toBe('busy');
});

// The TV opens a lobby, a phone joins it, and the game starts.
test('Shuffle Scuffle: a lobby says so, and changes when someone joins', async ({ page, browser }) => {
  await open(page, '/scuffle.html');
  await page.evaluate(() => document.getElementById('goBtn').click());
  await expect(page.locator('#joinQr')).toHaveAttribute('data-code', /^[A-Z2-9]{4}$/);
  const empty = await answer(page);
  expect(empty).toMatch(/^lobby:\d{1,4}$/);
  // Nothing on it changes by itself, or the 30 minutes would never be up.
  await page.waitForTimeout(7000);
  expect(await answer(page)).toBe(empty);

  const code = await page.locator('#joinQr').getAttribute('data-code');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: PHONE_UA, storageState: undefined });
  const phone = await ctx.newPage();
  await open(phone, `/scuffle.html?join=${code}`);
  await phone.getByRole('button', { name: /Play as a guest/ }).click();
  await phone.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(phone.locator('.apf')).toBeHidden();
  const close = phone.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await phone.locator('#joinName').fill('Pat');
  await phone.locator('#joinBtn').click();
  await expect(page.locator('#lobbyPlayers')).toContainText('Pat');
  const joined = await answer(page);
  expect(joined).toMatch(/^lobby:\d{1,4}$/);
  expect(joined).not.toBe(empty);
  await expect(page.locator('#startBtn')).toBeEnabled();
  await page.locator('#startBtn').click();
  await expect(page.locator('#play')).toBeVisible();
  expect(await answer(page)).toBe('busy');
  // Between two rounds everyone looks at how it went. That's still the game.
  await page.locator('#doneBtn').click();
  await expect(page.locator('#reveal')).toBeVisible();
  expect(await answer(page)).toBe('busy');
  await ctx.close();
});

test('Dare Devil with the remote: the card at the end stands still', async ({ page }) => {
  await open(page, '/daredevil.html');
  await page.evaluate(() => { document.querySelector('[data-mode="tvremote"]').click(); document.querySelector('#lengthSeg [data-v="quick"]').click(); document.getElementById('goBtn').click(); });
  await expect(page.locator('#game')).toBeVisible();
  expect(await answer(page)).toBe('busy');
  await page.evaluate(async () => {
    const wait = ms => new Promise(next => setTimeout(next, ms));
    for (let i = 0; i < 600 && !ArcadeEnd.has; i++) {
      const b = ['doneBtn', 'deckBtn'].map(id => document.getElementById(id)).find(x => x && !x.disabled && x.getClientRects().length);
      if (b) b.click();
      await wait(60);
    }
  });
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 15000 });
  expect(await answer(page)).toBe('still:0');
});

test('a clip that turns up changes the number, and one that plays is busy until it ends', async ({ page }) => {
  // One second of silence.
  const silence = Buffer.alloc(8044, 128);
  silence.write('RIFF', 0); silence.writeUInt32LE(8036, 4); silence.write('WAVEfmt ', 8); silence.writeUInt32LE(16, 16);
  silence.writeUInt16LE(1, 20); silence.writeUInt16LE(1, 22); silence.writeUInt32LE(8000, 24); silence.writeUInt32LE(8000, 28);
  silence.writeUInt16LE(1, 32); silence.writeUInt16LE(8, 34); silence.write('data', 36); silence.writeUInt32LE(8000, 40);
  await page.route('**/quiet.wav', r => r.fulfill({ contentType: 'audio/wav', body: silence }));
  await page.route('**/api/custom', r => r.fulfill({ json: { brand: {}, sprites: [], coin: [], clips: [{ name: 'quiet', type: 'audio', url: '/quiet.wav' }], images: [], surprise: 0 } }));
  await open(page, '/');
  expect(await answer(page)).toBe('still:0');
  await page.evaluate(() => ArcadeMedia.play('quiet'));
  expect(await answer(page)).toBe('still:1');
  await page.getByRole('button', { name: 'Tap to open' }).click();
  await expect.poll(() => answer(page), { intervals: [20] }).toBe('busy');
  await expect.poll(() => answer(page)).toBe('still:1');
});
