'use strict';

// Pressing Start before the puzzle has arrived: the press is kept, and the
// puzzle starts by itself once it's here. The levels answer is held back to
// make room for it.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems } = require('./helpers');

for (const game of ['clueless', 'sudoku']) {
  test(`${game}: Start pressed too early still starts the puzzle`, async ({ page }) => {
    await quietFonts(page);
    const problems = watchProblems(page);
    // A guest who has already been here, so no card is in the way.
    await page.goto(`/${game}.html`);
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();

    let release;
    const held = new Promise(r => { release = r; });
    await page.route(`**/api/${game}/levels`, async route => { await held; await route.continue(); });
    await page.reload();
    const close = page.locator('.tut-x');
    if (await close.isVisible().catch(() => false)) await close.click();
    await page.locator('#coverBtn').click();
    await expect(page.locator('#cover')).toBeVisible();

    release();
    await expect(page.locator('#cover')).toBeHidden();
    await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
    expect(problems, problems.join('\n')).toEqual([]);
  });
}
