'use strict';

// Settings that used to differ between games: one Sound switch for the whole arcade, no Difficulty where it does
// nothing, one name for the family level, a button of its own for the countdown tune, and the Racer's touch
// steering only where there's a touch screen.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

async function asGuest(page, path) {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, path);
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  return problems;
}

test('Rambler: the arcade\'s Sound switch works there too, and a lobby has no Difficulty', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('arcade.muted')) localStorage.setItem('arcade.muted', 'yes'); });
  const problems = await asGuest(page, '/rambler.html');
  expect(await page.evaluate(() => Sound.muted), 'muted in another game').toBe(true);
  await page.evaluate(() => document.getElementById('soundBtn').click());
  expect(await page.evaluate(() => localStorage.getItem('arcade.muted'))).toBe('no');

  const field = page.locator('#difficultyField');
  await expect(field).not.toHaveClass(/hidden/);
  await page.evaluate(() => document.querySelector('#modeList .no-tv[data-mode="room"]').click());
  await expect(field).toHaveClass(/hidden/);
  await page.evaluate(() => document.querySelector('#modeList [data-mode="solo"]').click());
  await expect(field).not.toHaveClass(/hidden/);
  await expect(page.locator('#profileSeg button')).toHaveText(['🧒 Family words', '🔞 Unfiltered']);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Uh-Oh: Part Deux calls its first deck Family', async ({ page }) => {
  const problems = await asGuest(page, '/partdeux.html');
  await expect(page.locator('#setup')).toContainText('Family');
  await expect(page.locator('#setup')).not.toContainText('Kids');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Know-It-All: the countdown tune has a button of its own', async ({ page }) => {
  const problems = await asGuest(page, '/trivia.html');
  await expect(page.locator('#tuneBtn')).toHaveText('⏳');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('ARKS Racer: Steering only shows with a touch screen', async ({ page, isMobile }) => {
  const problems = await asGuest(page, '/racer.html');
  await expect(page.locator('.cab-setup')).toBeVisible();
  await expect(page.locator('.cab-setup .cab-seg > span', { hasText: 'Steering' })).toHaveCount(isMobile ? 1 : 0);
  await expect(page.locator('.cab-setup .cab-seg > span', { hasText: 'Gas' })).toHaveCount(1);
  expect(problems, problems.join('\n')).toEqual([]);
});
