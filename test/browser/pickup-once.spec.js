'use strict';

// One kept game is played, and scored, once (public/paused.js, app.js, chess.js): when the page that kept it was
// closing, when the arcade's answer got lost, when a page is hidden while a pickup is on its way, and when a new game
// starts before the kept one is found.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const shot = async (page, name) => {
  if (!process.env.SEAT_SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(process.env.SEAT_SHOTS, `${test.info().project.name}-${name}.png`) });
};
const who = () => (test.info().project.name === 'phone' ? 'kim' : 'alex');
async function open(browser, to, as = who()) {
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: 'fake_as', value: as, url: `http://127.0.0.1:${PORT + 1}` }]);
  const page = await ctx.newPage();
  await quietFonts(page);
  await page.goto(`/auth/signin?return=${encodeURIComponent(to)}`);
  await page.waitForURL(u => new URL(u).pathname === to);
  await page.waitForFunction(() => typeof ArcadeProfile !== 'undefined' && !!ArcadeProfile.token());
  return { ctx, page, close: () => ctx.close() };
}
const onArcade = (page, game = 'wordless') => page.evaluate(async g => (await (await fetch(`/api/paused/${g}`, { headers: { 'X-Profile-Token': ArcadeProfile.token() } })).json()), game);
// Nothing left over from another test.
const clean = (page, game = 'wordless') => page.evaluate(async g => {
  const h = { 'X-Profile-Token': ArcadeProfile.token() };
  for (let i = 0; i < 6; i++) { const d = await (await fetch(`/api/paused/${g}`, { headers: h })).json(); if (!d.paused) break; await fetch(`/api/paused/${g}?stamp=${d.paused.stamp}`, { method: 'DELETE', headers: h }); }
  for (const k of Object.keys(localStorage)) if (k.startsWith(`paused.${g}.`)) localStorage.removeItem(k);
}, game);
const hide = (page, on) => page.evaluate(h => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, on);

const answer = page => page.evaluate(() => WordlessTest.answer()).catch(() => '');
async function start(page) {
  await page.locator('.difficulty-choice', { hasText: 'Normal' }).click();
  await expect(page.locator('.board-row')).toHaveCount(6);
}
async function wrongGuess(page) {
  const word = await answer(page), before = await page.locator('.tile.correct, .tile.present, .tile.absent').count();
  const letter = 'qxzjv'.split('').find(l => !word.includes(l));
  for (let i = 0; i < word.length; i++) await page.keyboard.press(letter);
  await page.keyboard.press('Enter');
  await expect(page.locator('.tile.correct, .tile.present, .tile.absent')).toHaveCount(before + word.length);
  await page.waitForTimeout(400);
}
const solve = async page => { for (const c of await answer(page)) await page.keyboard.press(c); await page.keyboard.press('Enter'); };
const scored = page => page.waitForResponse(r => /api\/leaderboard/.test(r.url()) && r.request().method() === 'POST');
const MOVED = 'This game was picked up somewhere else.';

test('a page that closed on a word doesn\'t get it back after it was finished somewhere else', async ({ browser }) => {
  test.slow();
  const home = await open(browser, '/');
  await clean(home.page);
  const one = await open(browser, '/wordless.html');
  await start(one.page);
  await wrongGuess(one.page);
  const word = await answer(one.page);
  await openPage(one.page, '/trophies.html');
  // What the page noted on its way out is what it could be sure of: that the arcade had it, it never heard.
  const forget = () => one.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('paused.wordless.')) { const r = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify({ ...r, sent: false })); } });
  await forget();
  const two = await open(browser, '/wordless.html');
  await expect.poll(() => answer(two.page)).toBe(word);
  // Put down and picked up a few times, so it's many copies later.
  for (let i = 0; i < 3; i++) { await hide(two.page, true); await two.page.waitForTimeout(150); await hide(two.page, false); await two.page.waitForTimeout(150); }
  const posted = scored(two.page);
  await solve(two.page);
  expect((await posted).status()).toBe(201);
  expect((await onArcade(two.page)).paused).toBe(null);
  await openPage(one.page, '/wordless.html');
  await one.page.waitForTimeout(700);
  expect(await answer(one.page)).toBe('');
  expect((await onArcade(two.page)).paused).toBe(null);
  for (const d of [home, one, two]) await d.close();
});

test('when the arcade\'s answer to a keep gets lost, only one device plays the word', async ({ browser }) => {
  test.slow();
  const one = await open(browser, '/wordless.html');
  await clean(one.page);
  await openPage(one.page, '/wordless.html');
  await start(one.page);
  await one.page.route('**/api/paused/wordless', async r => { if (r.request().method() === 'PUT') { await r.fetch(); await r.abort(); } else await r.continue(); });
  await wrongGuess(one.page);
  const word = await answer(one.page);
  await hide(one.page, true);
  await one.page.waitForTimeout(500);
  const two = await open(browser, '/wordless.html');
  await expect.poll(() => answer(two.page)).toBe(word);
  await one.page.unroute('**/api/paused/wordless');
  await hide(one.page, false);
  await expect(one.page.locator('#difficultyNote')).toHaveText(MOVED);
  expect(await answer(one.page)).toBe('');
  expect(await answer(two.page)).toBe(word);
  await clean(two.page);
  for (const d of [one, two]) await d.close();
});

test('a page hidden again while it asks for its word back doesn\'t hand the arcade a second one', async ({ browser }) => {
  test.slow();
  const one = await open(browser, '/wordless.html');
  await clean(one.page);
  await openPage(one.page, '/wordless.html');
  await start(one.page);
  await wrongGuess(one.page);
  const word = await answer(one.page);
  await hide(one.page, true);
  await one.page.waitForTimeout(400);
  const two = await open(browser, '/wordless.html');
  await expect.poll(() => answer(two.page)).toBe(word);
  await two.page.waitForTimeout(300);
  await one.page.route('**/api/paused/wordless*', async r => { await new Promise(x => setTimeout(x, 800)); await r.continue(); });
  await hide(one.page, false);
  await hide(one.page, true);
  await expect(one.page.locator('#difficultyNote')).toHaveText(MOVED);
  const there = await onArcade(two.page);
  expect(there.waiting).toBe(0);
  // Played on where it was opened, it's still that device's.
  await wrongGuess(two.page);
  expect(await answer(two.page)).toBe(word);
  expect((await onArcade(two.page)).paused.detail).toBe('Paused after 2 guesses');
  await clean(two.page);
  for (const d of [one, two]) await d.close();
});

test('a word left open on one device is in Continue on another, and solving it on both scores once', async ({ browser }) => {
  test.slow();
  const one = await open(browser, '/wordless.html');
  await clean(one.page);
  await openPage(one.page, '/wordless.html');
  await start(one.page);
  await wrongGuess(one.page);
  await wrongGuess(one.page);
  const word = await answer(one.page);
  // Nothing is hidden or closed: the page is just left there.
  const two = await open(browser, '/');
  await expect(two.page.locator('#continue li', { hasText: 'Wordless' })).toContainText('Paused after 2 guesses');
  await two.page.locator('#continue li', { hasText: 'Wordless' }).locator('a').click();
  await expect.poll(() => answer(two.page)).toBe(word);
  // The next row is empty, as it was.
  expect(await two.page.locator('.board-row').nth(2).innerText()).toBe('');
  await two.page.waitForTimeout(300);
  let posts = 0;
  for (const p of [one.page, two.page]) p.on('request', r => { if (/api\/leaderboard/.test(r.url()) && r.method() === 'POST') posts++; });
  // The first device never heard. It solves the word anyway: that score isn't its own to save anymore.
  await solve(one.page);
  await expect(one.page.locator('.ew-card')).toContainText(MOVED, { timeout: 15000 });
  await shot(one.page, 'wordless-solved-elsewhere');
  expect(posts).toBe(0);
  const posted = scored(two.page);
  await solve(two.page);
  expect((await posted).status()).toBe(201);
  expect(posts).toBe(1);
  for (const d of [one, two]) await d.close();
});

// A game that goes on while the arcade can't be reached: every copy is kept on the device, and the first one to arrive
// takes the place of the one the arcade had, however many there were in between.
test('Wordless played on for a long time without the arcade is still this device\'s, and is scored once', async ({ browser }) => {
  test.slow();
  const one = await open(browser, '/wordless.html');
  await clean(one.page);
  await openPage(one.page, '/wordless.html');
  await start(one.page);
  await wrongGuess(one.page);
  const word = await answer(one.page);
  await expect.poll(async () => ((await onArcade(one.page)).paused || {}).detail).toBe('Paused after 1 guess');
  let failed = 0;
  const down = async () => { await one.page.route('**/api/paused/wordless*', r => { if (r.request().method() === 'PUT') failed++; return r.abort(); }); };
  await down();
  // (Hidden and back is two copies.)
  for (let i = 0; i < 7; i++) { await hide(one.page, true); await hide(one.page, false); }
  await expect.poll(() => failed).toBeGreaterThanOrEqual(13);
  // A reload in the middle of it (a copy or two gets there as the page closes, and it never hears), and on for as long again.
  await one.page.reload();
  await expect.poll(() => answer(one.page)).toBe(word);
  for (let i = 0; i < 7; i++) { await hide(one.page, true); await hide(one.page, false); }
  await expect.poll(() => failed).toBeGreaterThanOrEqual(26);
  await one.page.unroute('**/api/paused/wordless*');
  await wrongGuess(one.page);
  await expect.poll(async () => ((await onArcade(one.page)).paused || {}).detail).toBe('Paused after 2 guesses');
  expect((await onArcade(one.page)).waiting).toBe(0);
  expect(await answer(one.page)).toBe(word);
  await expect(one.page.locator('#difficultyNote')).not.toHaveText(MOVED);
  // Its last copy doesn't get there either, and it's solved once the arcade is back: it's scored, and nothing is left.
  await down();
  await wrongGuess(one.page);
  await one.page.unroute('**/api/paused/wordless*');
  const posted = scored(one.page);
  await solve(one.page);
  expect((await posted).status()).toBe(201);
  expect((await onArcade(one.page)).paused).toBe(null);
  await one.close();
});

// The arcade is slow to answer that the word is over, and Wordless is opened in a second tab meanwhile.
test('a word solved while a second tab opens is scored, and the second tab doesn\'t offer it', async ({ browser }) => {
  test.slow();
  const one = await open(browser, '/wordless.html');
  await clean(one.page);
  await openPage(one.page, '/wordless.html');
  await start(one.page);
  await wrongGuess(one.page);
  await expect.poll(async () => ((await onArcade(one.page)).paused || {}).detail).toBe('Paused after 1 guess');
  const word = await answer(one.page);
  await one.page.route('**/api/paused/wordless*', async r => { if (r.request().method() === 'DELETE') await new Promise(x => setTimeout(x, 3000)); await r.continue(); });
  const ending = one.page.waitForRequest(r => /api\/paused\/wordless/.test(r.url()) && r.method() === 'DELETE');
  const posted = scored(one.page);
  await solve(one.page);
  await ending;
  const two = await one.ctx.newPage();
  await quietFonts(two);
  await openPage(two, '/wordless.html');
  await expect(two.locator('.difficulty-choice', { hasText: 'Normal' })).toBeVisible();
  expect(await answer(two)).not.toBe(word);
  expect((await posted).status()).toBe(201);
  await expect(one.page.locator('#difficultyNote')).not.toHaveText(MOVED);
  await expect.poll(async () => (await onArcade(two)).paused).toBe(null);
  await one.close();
});

// A word is over the moment its last guess is in, not once the letters have turned over: whatever happens in that second,
// it's scored once and doesn't open again.
const scores = (page, word) => page.evaluate(async w => (await (await fetch('/api/leaderboard?theme=all&difficulty=normal&limit=500')).json()).filter(r => r.word === w).length, word);
test('a tab opened while the winning letters turn doesn\'t take the word', async ({ browser }) => {
  test.slow();
  const one = await open(browser, '/wordless.html');
  await clean(one.page);
  await openPage(one.page, '/wordless.html');
  await start(one.page);
  await wrongGuess(one.page);
  await expect.poll(async () => ((await onArcade(one.page)).paused || {}).detail).toBe('Paused after 1 guess');
  const word = await answer(one.page);
  const two = await one.ctx.newPage();
  await quietFonts(two);
  await openPage(two, '/trophies.html');
  const posted = scored(one.page), over = one.page.waitForResponse(r => /api\/paused\/wordless/.test(r.url()) && r.request().method() === 'DELETE', { timeout: 900 });
  await solve(one.page);
  await over;   // (well before the letters are done)
  await expect(one.page.locator('.ew-card')).toBeHidden();
  await openPage(two, '/wordless.html');
  await expect(two.locator('.difficulty-choice', { hasText: 'Normal' })).toBeVisible();
  expect(await answer(two)).not.toBe(word);
  expect((await posted).status()).toBe(201);
  await expect(one.page.locator('.ew-card')).toContainText('Saved as');
  await one.close();
});
for (const [when, slow] of [['', false], [' before the arcade said the word was its own', true]]) {
  test(`a page that closes while the winning letters turn${when} still gets its score, once`, async ({ browser }) => {
    test.slow();
    const one = await open(browser, '/wordless.html');
    await clean(one.page);
    await openPage(one.page, '/wordless.html');
    await start(one.page);
    await wrongGuess(one.page);
    await expect.poll(async () => ((await onArcade(one.page)).paused || {}).detail).toBe('Paused after 1 guess');
    const word = await answer(one.page), before = await scores(one.page, word);
    // (Held up, the word that it's over never leaves the page.)
    if (slow) await one.page.route('**/api/paused/wordless*', async r => { if (r.request().method() === 'DELETE') await new Promise(x => setTimeout(x, 4000)); await r.continue().catch(() => {}); });
    // (What a page sends as it closes isn't told to the test, so the page writes it down.)
    await one.page.evaluate(() => { const real = window.fetch; window.fetch = (u, o = {}) => { if (/api\/leaderboard/.test(u) && o.method === 'POST') sessionStorage.setItem('sent', o.body); return real(u, o); }; });
    await solve(one.page);
    if (!slow) await one.page.waitForTimeout(400);
    await one.page.evaluate(() => { location.href = '/trophies.html'; });
    await one.page.waitForURL(/trophies/);
    expect(await one.page.evaluate(() => !!JSON.parse(sessionStorage.getItem('sent')).kept)).toBe(true);
    const two = await one.ctx.newPage();
    await quietFonts(two);
    await openPage(two, '/wordless.html');
    await expect.poll(() => scores(two, word)).toBe(before + 1);
    await expect.poll(async () => (await onArcade(two)).paused).toBe(null);
    expect(await answer(two)).not.toBe(word);
    await two.waitForTimeout(3000);
    expect(await scores(two, word)).toBe(before + 1);
    await one.close();
  });
}
test('hidden while the winning letters turn, and looked at again: one score, and the card says so', async ({ page }) => {
  await quietFonts(page);
  await openPage(page, '/wordless.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await start(page);
  await wrongGuess(page);
  let posts = 0;
  page.on('request', r => { if (/api\/leaderboard/.test(r.url()) && r.method() === 'POST') posts++; });
  await solve(page);
  await hide(page, true);
  await expect.poll(() => posts).toBe(1);
  await hide(page, false);
  await expect(page.locator('.ew-card')).toContainText('Saved as', { timeout: 15000 });
  expect(posts).toBe(1);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.wordless')))).toEqual([]);
});
test('a browser that refuses its locks still tells the arcade the word is over', async ({ browser }) => {
  test.slow();
  const one = await open(browser, '/wordless.html');
  await clean(one.page);
  await one.page.addInitScript(() => { navigator.locks.request = () => Promise.reject(new DOMException('no', 'SecurityError')); });
  await openPage(one.page, '/wordless.html');
  await start(one.page);
  await wrongGuess(one.page);
  await expect.poll(async () => ((await onArcade(one.page)).paused || {}).detail).toBe('Paused after 1 guess');
  const posted = scored(one.page);
  await solve(one.page);
  expect((await posted).status()).toBe(201);
  expect((await onArcade(one.page)).paused).toBe(null);
  await one.close();
});

// The end of a word can get lost too. The device says it again the next time it looks for a paused word.
for (const lost of ['only the end', 'the last guesses and the end']) {
  test(`a word that was solved while the arcade missed ${lost} doesn't open or score again`, async ({ browser }) => {
    test.slow();
    const one = await open(browser, '/wordless.html');
    await clean(one.page);
    await openPage(one.page, '/wordless.html');
    await start(one.page);
    await wrongGuess(one.page);
    await expect.poll(async () => ((await onArcade(one.page)).paused || {}).detail).toBe('Paused after 1 guess');
    const word = await answer(one.page);
    let missed = 0;
    await one.page.route('**/api/paused/wordless*', r => {
      const m = r.request().method();
      if (m === 'DELETE') missed++;
      return m === 'DELETE' || (m === 'PUT' && lost !== 'only the end') ? r.abort() : r.continue();
    });
    if (lost !== 'only the end') { await wrongGuess(one.page); await wrongGuess(one.page); }
    const posted = scored(one.page);
    await solve(one.page);
    expect((await posted).status()).toBe(201);
    expect(missed).toBeGreaterThan(0);
    expect((await onArcade(one.page)).paused).not.toBe(null);
    // The arcade still can't be told: the word isn't offered on this device.
    const before = missed;
    await openPage(one.page, '/wordless.html');
    await expect.poll(() => missed).toBeGreaterThan(before);
    await one.page.waitForTimeout(800);
    await expect(one.page.locator('.difficulty-choice', { hasText: 'Normal' })).toBeVisible();
    expect(await answer(one.page)).not.toBe(word);
    // And once it can be, the word is gone there too, for every device.
    await one.page.unroute('**/api/paused/wordless*');
    await openPage(one.page, '/wordless.html');
    await expect.poll(async () => (await onArcade(one.page)).paused).toBe(null);
    expect(await one.page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('pausedover.')))).toEqual([]);
    await one.close();
  });
}

test('Chess played on for a long time without the arcade is still this device\'s', async ({ browser }) => {
  test.slow();
  const one = await open(browser, '/chess.html');
  await clean(one.page, 'chess-here');
  await openPage(one.page, '/chess.html');
  await one.page.locator('#modeSeg [data-mode="local"]').click();
  await one.page.locator('#goBtn').click();
  const move = async (from, to) => {
    await one.page.locator(`.sq[aria-label="${from}"]`).click();
    await one.page.locator(`.sq[aria-label="${to}"]`).click();
    await expect.poll(() => one.page.evaluate(() => ChessTest.thinking())).toBe(false);
  };
  await move('e2', 'e4');
  await expect.poll(async () => ((await onArcade(one.page, 'chess-here')).paused || { state: { moves: [] } }).state.moves.length).toBe(1);
  let failed = 0;
  await one.page.route('**/api/paused/chess-here*', r => { if (r.request().method() === 'PUT') failed++; return r.abort(); });
  for (const m of ['a7a6', 'a2a3', 'b7b6', 'b2b3', 'c7c6', 'c2c3', 'd7d6', 'd2d3', 'g7g6', 'g2g3', 'h7h6', 'h2h3', 'a6a5', 'a3a4']) await move(m.slice(0, 2), m.slice(2));
  expect(failed).toBeGreaterThanOrEqual(13);
  await one.page.unroute('**/api/paused/chess-here*');
  // The first one to get there names the copy the arcade has, fourteen copies ago.
  const had = (await onArcade(one.page, 'chess-here')).paused.stamp;
  const next = one.page.waitForRequest(q => /api\/paused\/chess-here/.test(q.url()) && q.method() === 'PUT');
  await move('f7', 'f6');
  expect((await next).postDataJSON().replaces).toContain(had);
  await expect(one.page.locator('#board')).toBeVisible();
  await expect.poll(async () => { const d = await onArcade(one.page, 'chess-here'); return `${d.paused && d.paused.state.moves.length} ${d.waiting}`; }).toBe('16 0');
  await expect(one.page.locator('.toast, #toast').filter({ hasText: MOVED })).toHaveCount(0);
  await clean(one.page, 'chess-here');
  await one.close();
});

test('Wordless says when another word waits behind the one that opens', async ({ browser }) => {
  test.slow();
  const one = await open(browser, '/wordless.html');
  const problems = [];
  one.page.on('pageerror', e => problems.push(e.message));
  one.page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); });
  await clean(one.page);
  await one.page.evaluate(async () => {
    const t = (await (await fetch('/api/themes')).json()).find(x => !x.adult && x.words.some(w => w.length === 5)), words = t.words.filter(w => w.length === 5);
    for (const [i, word] of words.slice(0, 2).entries()) {
      await fetch('/api/paused/wordless', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() },
        body: JSON.stringify({ state: { v: 1, theme: t.id, adult: false, difficulty: 'normal', answer: word, guesses: ['zzzzz'], typed: [], hints: [], puzzle: {}, elapsedMs: 5000 }, detail: 'Paused after 1 guess', stamp: `twowords${i}`, replaces: [], run: `runtwo${i}`, far: 0 }) });
    }
  });
  await openPage(one.page, '/wordless.html');
  await expect(one.page.locator('#message')).toHaveText('Your other paused game opens after this one.');
  const line = await one.page.locator('#message').boundingBox();
  expect(line.x).toBeGreaterThanOrEqual(8);
  if (process.env.SEAT_SHOTS) {
    const was = one.page.viewportSize();
    for (const [n, width, height] of [['320', 320, 568], ['sideways', 844, 390], ['wide', 1280, 800]]) { await one.page.setViewportSize({ width, height }); await one.page.screenshot({ path: path.join(process.env.SEAT_SHOTS, `${test.info().project.name}-wordless-another-waits-${n}.png`) }); }
    await one.page.setViewportSize(was);
  }
  await expect(one.page.locator('#message')).toHaveText('', { timeout: 8000 });
  expect(problems).toEqual([]);
  await clean(one.page);
  await one.close();
});

test('a new word started before the kept one is found doesn\'t erase it', async ({ browser }) => {
  test.slow();
  const one = await open(browser, '/wordless.html');
  await clean(one.page);
  await openPage(one.page, '/wordless.html');
  await start(one.page);
  await wrongGuess(one.page);
  const first = await answer(one.page);
  await openPage(one.page, '/trophies.html');
  const two = await open(browser, '/');
  await two.page.route('**/api/paused/wordless', async r => { if (r.request().method() === 'GET') await new Promise(x => setTimeout(x, 2500)); await r.continue(); });
  await two.page.goto('/wordless.html');
  await start(two.page);
  await two.page.waitForTimeout(3200);
  await wrongGuess(two.page);
  await two.page.unroute('**/api/paused/wordless');
  await two.page.waitForTimeout(300);
  const now = await onArcade(two.page);
  expect(now.waiting).toBe(1);
  expect(now.paused.state.answer).toBe(await answer(two.page));
  // Solved, and the one that waited opens next.
  await solve(two.page);
  await expect(two.page.locator('.ew-card')).toBeVisible({ timeout: 15000 });
  await expect.poll(async () => ((await onArcade(two.page)).paused || { state: {} }).state.answer).toBe(first);
  await clean(two.page);
  for (const d of [one, two]) await d.close();
});

test('the same in a game that waits behind Continue: the paused one stays, and the page says there\'s another', async ({ browser }) => {
  test.slow();
  const one = await open(browser, '/snake.html');
  await clean(one.page, 'snake');
  const play = async page => {
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => page.evaluate(() => SnakeTest.state())).toBe('playing');
    await page.waitForTimeout(400);
    const kept = page.waitForResponse(r => /api\/paused\/snake/.test(r.url()) && r.request().method() === 'PUT');
    await page.keyboard.press('p');
    await kept;
  };
  await openPage(one.page, '/snake.html');
  await play(one.page);
  const first = (await onArcade(one.page, 'snake')).paused.stamp;
  const two = await open(browser, '/');
  await two.page.route('**/api/paused/snake', async r => { if (r.request().method() === 'GET') await new Promise(x => setTimeout(x, 2000)); await r.continue(); });
  await two.page.goto('/snake.html');
  await two.page.waitForFunction(() => typeof SnakeTest !== 'undefined');
  await play(two.page);
  await two.page.unroute('**/api/paused/snake');
  const now = await onArcade(two.page, 'snake');
  expect(now.waiting).toBe(1);
  expect(now.paused.stamp).not.toBe(first);
  await openPage(two.page, '/snake.html');
  await expect(two.page.locator('.held-more')).toHaveText('Your other paused game opens after this one.');
  await shot(two.page, 'snake-two-paused');
  await clean(two.page, 'snake');
  await openPage(two.page, '/snake.html');
  await expect(two.page.locator('.held-more')).toBeHidden();
  for (const d of [one, two]) await d.close();
});

test('a kept adult word isn\'t erased when the adult themes don\'t load', async ({ browser }) => {
  test.slow();
  const one = await open(browser, '/wordless.html');
  await clean(one.page);
  const theme = await one.page.evaluate(async () => {
    const pass = await AdultPass.get();
    const themes = await (await fetch('/api/themes?adult=1', { headers: { 'X-Adult-Pin': pass } })).json();
    const t = themes.find(x => x.adult);
    const word = t.words.find(w => w.length === 5) || t.words[0];
    await fetch('/api/paused/wordless', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() },
      body: JSON.stringify({ state: { v: 1, theme: t.id, adult: true, difficulty: 'normal', answer: word, guesses: ['z'.repeat(word.length)], typed: [], hints: [], puzzle: {}, elapsedMs: 5000 }, detail: 'Paused after 1 guess', stamp: 'adultword1', replaces: [] }) });
    return { id: t.id, word };
  });
  await one.page.route('**/api/themes?adult=1*', r => r.abort());
  await openPage(one.page, '/wordless.html');
  await one.page.waitForTimeout(800);
  expect(await answer(one.page)).toBe('');
  expect((await onArcade(one.page)).paused.stamp).toBe('adultword1');
  await one.page.unroute('**/api/themes?adult=1*');
  // Adult themes just turned on, and still on their way when the word is found.
  await one.page.route('**/api/paused/wordless', async r => { if (r.request().method() === 'GET') await new Promise(x => setTimeout(x, 1500)); await r.continue(); });
  await one.page.route('**/api/themes?adult=1*', async r => { await new Promise(x => setTimeout(x, 4000)); await r.abort(); });
  await one.page.goto('/wordless.html');
  await one.page.waitForFunction(() => typeof WordlessTest !== 'undefined' && document.querySelectorAll('#themeSelect option').length > 0);
  await one.page.locator('#adultBtn').evaluate(b => b.click());
  await one.page.waitForTimeout(3000);
  await one.page.unroute('**/api/paused/wordless');
  expect((await onArcade(one.page)).paused).toMatchObject({ stamp: 'adultword1' });
  await one.page.unroute('**/api/themes?adult=1*');
  await openPage(one.page, '/wordless.html');
  await expect.poll(() => answer(one.page)).toBe(theme.word);
  await clean(one.page);
  await one.close();
});

test('a paused game of Chess says which it is, opens from Continue instead of the room, and is on the screen after Back', async ({ browser }) => {
  test.slow();
  const one = await open(browser, '/chess.html');
  await clean(one.page, 'chess-here');
  await openPage(one.page, '/chess.html');
  if (test.info().project.name === 'phone') await one.page.setViewportSize({ width: 320, height: 568 });
  await one.page.locator('#levelSeg [data-level="easy"]').click();
  await one.page.locator('#goBtn').scrollIntoViewIfNeeded();
  await one.page.locator('#goBtn').click();
  await one.page.locator('.sq[aria-label="e2"]').click();
  await one.page.locator('.sq[aria-label="e4"]').click();
  await expect.poll(() => one.page.evaluate(() => !ChessTest.thinking() && ChessTest.moves().length)).toBe(2);
  // Kept after the move, with the page still open.
  await expect.poll(async () => ((await onArcade(one.page, 'chess-here')).paused || {}).detail).toBe('Paused after 2 moves against the computer');
  await one.page.locator('.ah-back').click();
  const kept = one.page.locator('#keptBtn');
  await expect(kept).toBeInViewport({ ratio: 1 });
  await expect(kept).toContainText('Against the computer');
  await shot(one.page, 'chess-kept-says-which');
  // A lobby in this tab, left by the arcade's own name, and then the paused game's row.
  await one.page.locator('#modeSeg [data-mode="host"]').click();
  await expect(one.page.locator('#lobby')).toBeVisible();
  await openPage(one.page, '/');
  const row = one.page.locator('#continue li', { hasText: 'Paused after 2 moves against the computer' });
  await row.locator('a').click();
  await one.page.waitForURL(/chess\.html/);
  await expect(kept).toBeVisible();
  await expect(one.page.locator('#lobby')).toBeHidden();
  // Without the paused game in the address, the tab still goes back to its room.
  await openPage(one.page, '/chess.html');
  await expect(one.page.locator('#lobby')).toBeVisible();
  await one.page.locator('#lobbyLeave').click();
  await kept.click();
  await expect.poll(() => one.page.evaluate(() => ChessTest.moves().length)).toBe(2);
  await clean(one.page, 'chess-here');
  await one.close();
});
