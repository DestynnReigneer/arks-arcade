'use strict';

// The Points chart (public/points.js): Points in the top bar's menu opens a chart of how the game scores. It
// scrolls inside itself while the page behind stays put, the game waits while it's open, and Back closes only the
// chart: the game is still there, exactly where it was.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

// Who's playing? comes up first: play as a guest, and wait for the card to go.
async function asGuest(page) {
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.locator('.apf').getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf.open')).toHaveCount(0);
}
async function intoGame(page, path) {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/');
  await openPage(page, path);
  await asGuest(page);
  return problems;
}
async function openChart(page) {
  await page.locator('.ah-waffle').click();
  await page.locator('.ah-menu').getByRole('button', { name: /Points/ }).click();
  await expect(page.locator('.pc-layer')).toBeVisible();
}
const chart = page => page.locator('.pc-layer');

test('Snake: the chart pauses the game, and Back closes only the chart', async ({ page }) => {
  const problems = await intoGame(page, '/snake.html');
  // Start a run, pressed again if the guest card was still closing.
  await expect(async () => {
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => page.evaluate(() => window.SnakeTest.state()), { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });

  await openChart(page);
  await expect(page.locator('.pc-title')).toHaveText('Snake points');
  await expect(chart(page).locator('td').first()).toHaveText('🍎 Apple');
  // The numbers are the engine's.
  const apple = await page.evaluate(() => String(SnakeEngine.APPLE_POINTS * SnakeEngine.SPEEDS.fast.mult));
  await expect(chart(page).locator('tr', { hasText: 'Apple' }).locator('td').last()).toHaveText(apple);

  // The snake doesn't move while the chart is up.
  const head = () => page.evaluate(() => { const g = window.SnakeTest.game(); return `${g.snake[0].x},${g.snake[0].y},${g.ticks}`; });
  const before = await head();
  await page.waitForTimeout(700);
  expect(await head()).toBe(before);
  // Keys don't reach the game either. (The arrow that started the run can still be waiting in the queue, since
  // the snake hasn't moved since, so compare the queue before and after.)
  const queue = () => page.evaluate(() => JSON.stringify(window.SnakeTest.game().queue));
  const queued = await queue();
  await page.keyboard.press(queued.includes('left') ? 'ArrowRight' : 'ArrowLeft');
  expect(await queue()).toBe(queued);

  // Back closes the chart, and the game is still being played (not sent back to its start screen).
  await page.goBack();
  await expect(chart(page)).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/snake.html');
  expect(await page.evaluate(() => window.SnakeTest.state())).toBe('playing');
  await expect.poll(head).not.toBe(before);

  // Back from the game works as it always has: the game is kept on its start screen.
  await page.goBack();
  await expect.poll(() => page.evaluate(() => window.SnakeTest.state())).toBe('held');
  expect(new URL(page.url()).pathname).toBe('/snake.html');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Words with Family on a small phone: the chart scrolls inside itself, and Back closes it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/');
  await openPage(page, '/crisscross.html');
  await asGuest(page);
  const pageY = await page.evaluate(() => window.scrollY);

  await openChart(page);
  await expect(page.locator('.pc-title')).toHaveText('Words with Family points');
  const body = page.locator('.pc-body');
  // The card fits the screen, and the table runs past it, so it scrolls.
  const box = await page.locator('.pc-card').boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(640);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  const sizes = await body.evaluate(b => ({ s: b.scrollHeight, c: b.clientHeight }));
  expect(sizes.s).toBeGreaterThan(sizes.c);
  await expect(body).toHaveClass(/pc-more-bottom/);
  // A swipe (the mouse wheel stands in for it) scrolls the chart, not the page.
  await body.hover();
  await page.mouse.wheel(0, 400);
  await expect.poll(() => body.evaluate(b => b.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(pageY);
  // The last row can be reached: nothing is hidden on a small screen.
  await body.evaluate(b => { b.scrollTop = b.scrollHeight; });
  await expect(page.locator('.pc-tip')).toBeInViewport();

  await page.goBack();
  await expect(chart(page)).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/crisscross.html');
  // Nothing extra was left in the history: one more Back leaves for the arcade.
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the chart closes with its ✕, Esc and a tap outside, and leaves no step behind', async ({ page }) => {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/');
  await openPage(page, '/crisscross.html');
  await asGuest(page);
  const length = await page.evaluate(() => history.length);

  await openChart(page);
  await expect(page.locator('.pc-title')).toHaveText('Words with Family points');
  await expect(chart(page).locator('tr', { hasText: 'Q Z' }).locator('td').last()).toHaveText('10');
  await page.locator('.pc-x').click();
  await expect(chart(page)).toHaveCount(0);

  await openChart(page);
  await page.keyboard.press('Escape');
  await expect(chart(page)).toHaveCount(0);

  await openChart(page);
  await page.mouse.click(4, 4);
  await expect(chart(page)).toHaveCount(0);

  // Each close took its own history step back off, so Back still leaves for the arcade in one press.
  await expect.poll(() => page.evaluate(() => history.state && history.state.arcadePoints)).toBeFalsy();
  expect(await page.evaluate(() => history.length)).toBeGreaterThanOrEqual(length);
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a game with no points has no Points in its menu', async ({ page }) => {
  await quietFonts(page);
  await openPage(page, '/sudoku.html');
  await asGuest(page);
  await page.locator('.ah-waffle').click();
  await expect(page.locator('.ah-menu')).toBeVisible();
  await expect(page.locator('.ah-menu').getByRole('button', { name: /Points/ })).toHaveCount(0);
});
