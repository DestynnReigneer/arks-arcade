'use strict';

// Pressing Start before the puzzle has arrived: the press is kept, and the
// puzzle starts by itself once it's here, unless the person has moved on by
// then. The levels answer is held back to make room for it.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems } = require('./helpers');

// The game's page as a guest who has been here before, with the levels held back until release().
async function early(page, game) {
  await quietFonts(page);
  await page.goto(`/${game}.html`);
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  let release, starts = 0;
  const held = new Promise(r => { release = r; });
  await page.route(`**/api/${game}/levels`, async route => { await held; await route.continue(); });
  page.on('request', r => { if (r.url().endsWith(`/api/${game}/start`)) starts++; });
  await page.reload();
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  return { starts: () => starts, release: async () => {
    const answered = page.waitForResponse(`**/api/${game}/levels`);
    release();
    await answered;
  } };
}

for (const game of ['clueless', 'sudoku']) {
  test(`${game}: Start pressed too early still starts the puzzle, once`, async ({ page }) => {
    const problems = watchProblems(page);
    const it = await early(page, game);
    await page.locator('#coverBtn').click();
    await expect(page.locator('#cover')).toBeVisible();
    await it.release();
    await expect(page.locator('#cover')).toBeHidden();
    await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
    expect(it.starts()).toBe(1);
    expect(problems, problems.join('\n')).toEqual([]);
  });

  const MOVED_ON = {
    'the page was left': page => page.evaluate(() => {
      const hide = on => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => on }); document.dispatchEvent(new Event('visibilitychange')); };
      hide(true); hide(false);
    }),
    'How to play is open': page => page.evaluate(() => document.getElementById('helpBtn').click()),
    'another level was chosen': page => page.locator('#levelSeg button[aria-pressed=false], #levelSeg button[aria-selected=false]').first().click()
  };
  for (const [what, moveOn] of Object.entries(MOVED_ON)) {
    test(`${game}: an early Start is dropped when ${what}`, async ({ page }) => {
      const it = await early(page, game);
      await page.locator('#coverBtn').click();
      await moveOn(page);
      await it.release();
      await page.waitForTimeout(700);
      expect(it.starts(), 'no clock started').toBe(0);
      await expect(page.locator('#cover')).not.toHaveClass(/hidden/);
    });
  }
}

test('clueless: a level chosen and started before the levels answered is kept', async ({ page }) => {
  const it = await early(page, 'clueless');
  let go;
  const wait = new Promise(r => { go = r; });
  await page.route('**/api/clueless/start', async route => { await wait; await route.continue(); });
  await page.locator('#levelSeg button', { hasText: 'Big' }).click();
  await page.locator('#coverBtn').click();
  await it.release();
  await page.waitForTimeout(300);
  go();
  await expect(page.locator('#cover')).toBeHidden();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  expect(it.starts()).toBe(1);
});
