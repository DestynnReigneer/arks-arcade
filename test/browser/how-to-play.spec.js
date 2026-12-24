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
