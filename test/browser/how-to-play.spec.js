'use strict';

// How to play opens when it's asked for, never by itself: a first visit to a game shows the game, and the
// rules are behind the ? in the top bar (a tablet or a computer) or How to play in the ☰ menu (a phone).

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const GAMES = ['/snake.html', '/sudoku.html', '/chess.html', '/trivia.html', '/rambler.html', '/tumbler.html', '/dino.html', '/blocks.html', '/crisscross.html'];

for (const path of GAMES) {
  test(`${path}: a first visit doesn't open How to play, and asking for it does`, async ({ page, isMobile }) => {
    await quietFonts(page);
    const problems = watchProblems(page);
    await openPage(page, path);
    const guest = page.getByRole('button', { name: /Play as a guest/ });
    if (await guest.waitFor({ timeout: 4000 }).then(() => true, () => false)) {
      await guest.click();
      await page.getByRole('button', { name: 'Play', exact: true }).click();
    }
    await page.waitForTimeout(1200);
    await expect(page.locator('.tut-x')).toBeHidden();

    if (isMobile) {
      await page.locator('.ah-waffle').click();
      await page.locator('.ah-menu button', { hasText: 'How to play' }).click();
    } else {
      await page.locator('.ah-ib.help').click();
    }
    await expect(page.locator('.tut-x')).toBeVisible();
    await page.locator('.tut-x').click();
    await expect(page.locator('.tut-x')).toBeHidden();
    // It stays put away after a reload too.
    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(800);
    await expect(page.locator('.tut-x')).toBeHidden();
    expect(problems, problems.join('\n')).toEqual([]);
  });
}

// Closing it over a game that was moving counts 3, 2, 1 first, so nobody loses a life to a surprise.
const MOVING = [['snake', 'SnakeTest', 'ArrowUp'], ['blocks', 'BlocksTest', 'Space'], ['dino', 'DinoTest', 'Space'], ['sharks', 'SharksTest', 'Space']];
for (const [game, hook, key] of MOVING) {
  test(`${game}: closing How to play counts 3, 2, 1 before the game moves`, async ({ page, isMobile }) => {
    await quietFonts(page);
    const problems = watchProblems(page);
    await openPage(page, `/${game}.html`);
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.apf')).toBeHidden();
    const state = () => page.evaluate(h => window[h].state(), hook);
    await expect(async () => {
      await page.keyboard.press(key);
      await expect.poll(state, { timeout: 1500 }).toBe('playing');
    }).toPass({ timeout: 10000 });
    const open = async () => {
      if (isMobile) {
        await page.locator('.ah-waffle').click();
        await page.locator('.ah-menu button', { hasText: 'How to play' }).click();
      } else {
        await page.locator('.ah-ib.help').click();
      }
      await expect(page.locator('.tut-x')).toBeVisible();
    };
    // Its ✕, then Escape during the count that follows: Escape only closes How to play.
    await open();
    await page.locator('.tut-x').click();
    await expect(page.locator('.tut-x')).toBeHidden();
    expect(await state()).toBe('counting');
    await open();
    await page.keyboard.press('Escape');
    await expect(page.locator('.tut-x')).toBeHidden();
    expect(await state()).toBe('counting');
    await expect.poll(state, { timeout: 6000 }).toBe('playing');
    expect(problems, problems.join('\n')).toEqual([]);
  });
}

test('dino: a duck let go of during the count is over', async ({ page }) => {
  test.skip(test.info().project.name !== 'laptop', 'a keyboard');
  await quietFonts(page);
  await openPage(page, '/dino.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  const state = () => page.evaluate(() => window.DinoTest.state());
  await expect(async () => {
    await page.keyboard.press('Space');
    await expect.poll(state, { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });
  await page.keyboard.down('ArrowDown');
  await page.locator('.ah-ib.help').click();
  await page.locator('.tut-x').click();
  await page.keyboard.up('ArrowDown');
  await expect.poll(state, { timeout: 6000 }).toBe('playing');
  expect(await page.evaluate(() => window.DinoTest.game().ducking)).toBe(false);
});

test('Space Sharks: a game someone paused stays paused after How to play', async ({ page }) => {
  test.skip(test.info().project.name !== 'laptop', 'a keyboard');
  await quietFonts(page);
  await openPage(page, '/sharks.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  const state = () => page.evaluate(() => window.SharksTest.state());
  await expect(async () => {
    await page.keyboard.press('Space');
    await expect.poll(state, { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });
  // The menu pauses it, and it's put away with nothing opened from it.
  await page.locator('.ah-waffle').click();
  await expect.poll(state).toBe('paused');
  await page.keyboard.press('Escape');
  await expect(page.locator('.ah-menu')).toHaveCount(0);
  expect(await state()).toBe('paused');
  await page.locator('.ah-ib.help').click();
  await page.locator('.tut-x').click();
  await page.waitForTimeout(300);
  expect(await state()).toBe('paused');
});
