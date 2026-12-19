'use strict';

// Uh-Oh: Part Deux on one device: a drawn card that fits can be played or kept. The page used to hear
// nothing about the drawn card in a one-device game, so Draw stayed up (a second press was turned down with
// "You already drew."), Keep it never showed, and every card that matched was lit though only the drawn one
// could be played.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

test('Uh-Oh: Part Deux on one device: a drawn card that fits can be kept, and Draw steps aside', async ({ page }) => {
  test.setTimeout(90000);
  const problems = watchProblems(page);
  await quietFonts(page);
  await openPage(page, '/partdeux.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const names = page.locator('#nameList input');
  if (await names.count() < 2) await page.locator('#addPlayerBtn').click();
  await names.nth(0).fill('Ana');
  await names.nth(1).fill('Ben');
  await page.locator('#goBtn').click();

  // Whoever's turn it is draws, every turn: a card that doesn't fit passes the turn, and one that does is the
  // moment being checked. (Nobody plays a card, so no penalty piles up, and the game can't end.)
  const hint = page.locator('#turnHint');
  let fits = false;
  for (let turn = 0; turn < 60 && !fits; turn++) {
    await expect(page.locator('#passReady').or(page.locator('#drawBtn:enabled')).first()).toBeVisible();
    if (await page.locator('#passReady').isVisible()) await page.locator('#passReady').click();
    await expect(page.locator('#drawBtn')).toBeEnabled();
    const [answer] = await Promise.all([
      page.waitForResponse(r => /\/api\/partdeux\/local\/[^/]+\/act$/.test(r.url())),
      page.locator('#drawBtn').click()
    ]);
    const game = (await answer.json()).game;
    fits = !!game.drew;
    if (!fits) await expect(page.locator('#passReady')).toBeVisible();
  }
  expect(fits, 'a drawn card fit within 60 turns').toBe(true);

  await expect(hint).toHaveText('You drew one that fits. Play it, or keep it.');
  await expect(page.locator('#keepBtn')).toBeVisible();
  await expect(page.locator('#drawBtn')).toBeHidden();
  // Only the drawn card is lit: it's the last one in the hand.
  await expect(page.locator('#hand .ok')).toHaveCount(1);
  expect(await page.locator('#hand > *').last().evaluate(el => el.classList.contains('ok'))).toBe(true);
  // Keep it ends the turn.
  await page.locator('#keepBtn').click();
  await expect(page.locator('#passReady')).toBeVisible();
  expect(problems, problems.join('\n')).toEqual([]);
});
