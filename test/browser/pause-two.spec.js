'use strict';

// Someone signed in with a game paused on each of two devices (public/paused.js, arcade/paused.js): the newest
// opens on both, and the other one opens after it. Neither is erased without asking.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const shot = async (page, name) => {
  if (process.env.SEAT_SHOTS) await page.screenshot({ path: path.join(process.env.SEAT_SHOTS, `${test.info().project.name}-${name}.png`) });
};

async function device(browser, as) {
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: 'fake_as', value: as, url: `http://127.0.0.1:${PORT + 1}` }]);
  const page = await ctx.newPage();
  await quietFonts(page);
  await page.goto('/auth/signin?return=/snake.html');
  await page.waitForURL(u => new URL(u).pathname === '/snake.html');
  await page.waitForFunction(() => typeof ArcadeProfile !== 'undefined' && !!ArcadeProfile.token());
  return { ctx, page };
}
// Plays until this many apples have been eaten, then pauses.
async function playAndPause(page, apples) {
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => page.evaluate(() => SnakeTest.state())).toBe('playing');
  await expect.poll(() => page.evaluate(n => {
    const g = SnakeTest.game(), h = g.snake[0], [dx, dy] = SnakeTest.engine.DIRS[g.queue[0] || g.dir];
    g.mode = 'wrap';
    if (g.apples < n) g.food = { x: (h.x + dx + g.cols) % g.cols, y: (h.y + dy + g.rows) % g.rows };
    return g.apples;
  }, apples), { intervals: [40] }).toBeGreaterThanOrEqual(apples);
  const kept = page.waitForResponse(r => /api\/paused\/snake/.test(r.url()) && r.request().method() === 'PUT');
  await page.keyboard.press('p');
  await kept;
  return page.evaluate(() => SnakeTest.game().apples);
}
const line = n => new RegExp(`Paused with ${n} apples? and`);

test('two devices each have a paused game: the newest opens, and the other one waits', async ({ browser }) => {
  test.slow();
  const as = test.info().project.name === 'phone' ? 'kim' : 'alex';
  const one = await device(browser, as), two = await device(browser, as);
  // Both are open before either is paused, so neither knows about the other's game.
  const first = await playAndPause(one.page, 2);
  const second = await playAndPause(two.page, 5);
  await openPage(one.page, '/snake.html');
  await expect(one.page.locator('body')).toContainText(line(second));
  await shot(one.page, 'two-paused');
  // Starting over erases the one on the screen, after asking, and only that one.
  await one.page.locator('#newBtn').click();
  await one.page.getByRole('button', { name: 'Start a new game anyway' }).click();
  await expect.poll(() => one.page.evaluate(async () => (await (await fetch('/api/paused/snake', { headers: { 'X-Profile-Token': ArcadeProfile.token() } })).json()).paused)).toMatchObject({ detail: expect.stringMatching(line(first)) });
  await openPage(one.page, '/snake.html');
  await expect(one.page.locator('body')).toContainText(line(first));
  // The other device still has the erased one in its own storage, and doesn't bring it back.
  await openPage(two.page, '/snake.html');
  await expect(two.page.locator('body')).toContainText(line(first));
  // Picked up there and paused again, it's still one game.
  await two.page.locator('#continueBtn').click();
  await expect.poll(() => two.page.evaluate(() => SnakeTest.state())).toBe('playing');
  await two.page.keyboard.press('p');
  await openPage(two.page, '/snake.html');
  await two.page.locator('#newBtn').click();
  await two.page.getByRole('button', { name: 'Start a new game anyway' }).click();
  await expect.poll(() => two.page.evaluate(async () => (await (await fetch('/api/paused/snake', { headers: { 'X-Profile-Token': ArcadeProfile.token() } })).json()).paused)).toBe(null);
  await Promise.all([one.ctx.close(), two.ctx.close()]);
});
