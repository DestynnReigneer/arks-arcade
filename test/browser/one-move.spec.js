'use strict';

// The card games send one move at a time. A second tap before the arcade has answered the first
// used to go out as a second move, which the arcade turned down with a message ("Draw a card first.").
// That's also what made the end-of-game tests for these two games fail now and then.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage, nextStep } = require('./helpers');

test('Dare Devil: two taps on the deck at once draw one card, and nothing is turned down', async ({ page }) => {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/daredevil.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  const names = page.locator('#nameList input');
  if (await names.count() < 2) await page.locator('#addPlayerBtn').click();
  await names.nth(0).fill('Ana');
  await names.nth(1).fill('Ben');
  await nextStep(page);
  await page.locator('#goBtn').click();
  await expect(page.locator('#deckBtn')).toBeVisible();
  const acts = [];
  page.on('request', r => { if (r.method() === 'POST' && /\/local\/[^/]+\/act$/.test(r.url())) acts.push(r.url()); });
  // Three taps in the same instant, the way a double tap or an impatient finger lands.
  await page.evaluate(() => { const b = document.getElementById('deckBtn'); b.click(); b.click(); b.click(); });
  await expect(page.locator('#doneBtn')).toBeVisible();
  expect(acts.length).toBe(1);
  expect(problems, problems.join('\n')).toEqual([]);
});
