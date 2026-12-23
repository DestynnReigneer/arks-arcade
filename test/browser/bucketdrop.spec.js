'use strict';

// Bucket Drop in a real browser: the 3D turntable draws, balls drop and some land in the cups, the time runs out, the
// arcade's jackpot grows by 250, and the points go on the board. CabTest (cab-frame.js) steps the game by hand.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

test('playing Bucket Drop and saving the points', async ({ page, isMobile }) => {
  test.setTimeout(120000);
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/bucketdrop.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();

  // Everyone plays it the same way, so there's no setup screen and nothing to choose: the game is right there.
  await expect(page.locator('.cab-stage canvas')).toBeVisible();
  await expect(page.locator('.cab-setup')).toBeHidden();
  await expect(page.locator('.cab-opts select, .cab-opts button')).toHaveCount(0);
  if (isMobile) {
    const pad = await page.locator('.cab-pad button').first().boundingBox();
    expect(pad.height).toBeGreaterThanOrEqual(100);
  }
  await page.locator('.cab-go').click();
  const before = (await (await page.request.get('/api/cab-jackpot/bucketdrop')).json()).amount;

  await page.evaluate(() => CabTest.manual(true));
  // Drop 20 balls a third of a second apart, then let the clock run out.
  const caught = await page.evaluate(() => {
    const g = CabTest.game;
    CabTest.step(3.5);
    for (let i = 0; i < 20; i++) { g.press(); CabTest.step(0.33); }
    CabTest.step(30); CabTest.tick(0.1);
    return g.caught;
  });
  expect(caught).toBeGreaterThan(0);
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 5000 });
  const points = Number((await page.locator('.ew-card .ew-score').textContent()).replace(/,/g, ''));
  expect(points).toBeGreaterThanOrEqual(caught * 10);
  // at least 250 more (the phone and laptop runs can play at the same time, each adding 250)
  await expect.poll(async () => (await (await page.request.get('/api/cab-jackpot/bucketdrop')).json()).amount).toBeGreaterThanOrEqual(before + 250);

  // Nobody types initials or presses Save: the guest's score goes on the board under the guest's name by itself.
  await expect(page.locator('input.ini')).toHaveCount(0);
  const guest = await page.evaluate(() => ArcadeProfile.name());
  await expect(page.locator('.ew-card .ew-saved')).toHaveText(new RegExp(`Saved as ${guest} · #\\d+`), { timeout: 10000 });
  await expect.poll(async () => {
    const list = await (await page.request.get('/api/scores/bucketdrop?board=big-fast')).json();
    return list.some(r => r.profileName === guest && r.score === points);
  }).toBe(true);
  expect(problems).toEqual([]);
});

// A page's jackpot can be out of date: someone else finished a game after this page last asked. A win still saves,
// because the score is 750 plus what the server says was won, never the number the page was showing.
test('a win saves even when someone else grew the jackpot after this page looked', async ({ browser, isMobile }) => {
  // One run is enough, and a second win at the same time from the phone run would start the jackpot over under it.
  test.skip(isMobile, 'the laptop run covers it');
  test.setTimeout(120000);
  const open = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await quietFonts(page);
    await openPage(page, '/bucketdrop.html');
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const close = page.locator('.tut-x');
    if (await close.isVisible().catch(() => false)) await close.click();
    await expect(page.locator('.cab-stage canvas')).toBeVisible();
    return { ctx, page };
  };
  const a = await open(), b = await open();
  const problems = watchProblems(a.page);

  // The winner's page starts its game and reads the jackpot.
  await a.page.locator('.cab-go').click();
  await a.page.evaluate(() => CabTest.manual(true));
  await a.page.evaluate(() => CabTest.step(3.5));
  await expect.poll(async () => (await (await a.page.request.get('/api/cab-jackpot/bucketdrop')).json()).amount).toBeGreaterThan(0);
  await a.page.waitForTimeout(300);
  const shown = await a.page.evaluate(() => CabTest.game.jackpot);

  // Then the other page plays a whole game (one ball, and the clock runs out), which adds 250 on the server.
  await b.page.locator('.cab-go').click();
  await b.page.evaluate(() => { CabTest.manual(true); const g = CabTest.game; CabTest.step(3.5); g.press(); CabTest.step(31); CabTest.tick(0.1); });
  await expect(b.page.locator('.ew-card')).toBeVisible({ timeout: 5000 });
  await expect.poll(async () => (await (await a.page.request.get('/api/cab-jackpot/bucketdrop')).json()).amount).toBeGreaterThanOrEqual(shown + 250);
  expect(await a.page.evaluate(() => CabTest.game.jackpot)).toBe(shown);   // the winner's page hasn't heard

  // The winner catches all 50 (set by hand: 750 points for the balls), and the game ends once the server answers.
  await a.page.evaluate(() => {
    const g = CabTest.game;
    g.started = true; g.caught = 50; g.left = 0; g.score = 750; g.balls = [];
    CabTest.step(0.1); CabTest.tick(0.05);
  });
  await expect.poll(() => a.page.evaluate(() => CabTest.game.over)).toBe(true);
  for (let i = 0; i < 5; i++) await a.page.evaluate(() => CabTest.tick(0.05));
  const g = await a.page.evaluate(() => ({ score: CabTest.game.score, won: CabTest.game.won }));
  expect(g.won).toBeGreaterThanOrEqual(shown + 250);
  expect(g.score).toBe(750 + g.won);
  await expect(a.page.locator('.ew-card')).toBeVisible({ timeout: 5000 });
  await expect(a.page.locator('.ew-card .ew-score')).toHaveText(g.score.toLocaleString('en-US'));
  const guest = await a.page.evaluate(() => ArcadeProfile.name());
  await expect(a.page.locator('.ew-card .ew-saved')).toHaveText(new RegExp(`Saved as ${guest} · #\\d+`), { timeout: 10000 });
  await expect.poll(async () => {
    const list = await (await a.page.request.get('/api/scores/bucketdrop?board=big-fast')).json();
    return list.some(r => r.profileName === guest && r.score === g.score);
  }).toBe(true);
  expect(problems).toEqual([]);
  await a.page.goto('about:blank'); await b.page.goto('about:blank');
  await a.ctx.close(); await b.ctx.close();
});

// On a 360-wide phone a six-digit jackpot stays on the same line as the other numbers.
test('a six-digit jackpot fits on one line on a small phone', async ({ browser, isMobile }) => {
  test.skip(!isMobile, 'a phone size');
  test.setTimeout(60000);
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await quietFonts(page);
  await page.route('**/api/cab-jackpot/bucketdrop', r => r.fulfill({ json: { amount: 250000 } }));
  await openPage(page, '/bucketdrop.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await expect(page.locator('.cab-hud')).toContainText('250000');
  const tops = await page.locator('.cab-hud > div').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().top)));
  expect(tops.length).toBe(5);
  expect(new Set(tops).size).toBe(1);
  await page.goto('about:blank');
  await ctx.close();
});

// The server's answer to a win never comes: after 10 seconds the game ends anyway, with the amount it was showing.
test('a win still ends when the server never answers', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the laptop run covers it');
  test.setTimeout(60000);
  await quietFonts(page);
  const problems = watchProblems(page);
  await page.route('**/api/cab-jackpot/bucketdrop/played', () => { /* never answered */ });
  await openPage(page, '/bucketdrop.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator('.cab-go').click();
  await page.evaluate(() => { CabTest.manual(true); CabTest.step(3.5); });
  await page.waitForTimeout(500);
  const shown = await page.evaluate(() => CabTest.game.jackpot);
  await page.evaluate(() => {
    const g = CabTest.game;
    g.started = true; g.caught = 50; g.left = 0; g.score = 750; g.balls = [];
    CabTest.step(0.1); CabTest.tick(0.05);
  });
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => CabTest.game.over)).toBe(false);   // still waiting for the answer
  await expect.poll(() => page.evaluate(() => CabTest.game.over), { timeout: 12000 }).toBe(true);
  for (let i = 0; i < 5; i++) await page.evaluate(() => CabTest.tick(0.05));
  expect(await page.evaluate(() => CabTest.game.score)).toBe(750 + shown);
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 5000 });
  // (The board can't take that score, since the server never recorded the win: that answer is expected here.)
  expect(problems.filter(p => !/played|answer 400: POST .*\/api\/scores\/bucketdrop|Failed to load resource: the server responded with a status of 400/.test(p))).toEqual([]);
});
