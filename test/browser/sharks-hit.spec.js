'use strict';

// Space Sharks: a hit takes the newest power-up instead of the ship, says so above the ship, and the ship blinks,
// safe, for 3 seconds. (Every mix of power-ups is checked in the engine's own tests, test/unit.test.js.)

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

test('a hit with power-ups takes the newest one, not the ship, and says which', async ({ page }) => {
  await quietFonts(page);
  await openPage(page, '/sharks.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(async () => {
    await page.keyboard.press(' ');
    await expect.poll(() => page.evaluate(() => SharksTest.state()), { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });
  const hit = () => page.evaluate(() => {
    const g = SharksTest.game(), E = SharksTest.engine;
    g.player.inv = 0;
    g.bullets.push({ x: g.player.x, y: E.SHIP_Y, vx: 0, vy: 1 });
  });
  await page.evaluate(() => { const g = SharksTest.game(); g.gains = ['spread', 'rapid']; g.shield = false; g.blast = 0; });
  await hit();
  await expect.poll(() => page.evaluate(() => SharksTest.game().gains.join())).toBe('spread');
  const after = await page.evaluate(() => {
    const g = SharksTest.game();
    return { ships: g.ships, alive: g.player.alive, inv: g.player.inv, words: SharksTest.floats().map(f => f.text) };
  });
  expect(after).toMatchObject({ ships: 3, alive: true });
  expect(after.inv).toBeGreaterThan(2.5);
  expect(after.words).toContain('Rapid fire lost');
  // Still safe a second later; a hit then changes nothing.
  await page.waitForTimeout(1000);
  await page.evaluate(() => { const g = SharksTest.game(), E = SharksTest.engine; g.bullets.push({ x: g.player.x, y: E.SHIP_Y, vx: 0, vy: 1 }); });
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => SharksTest.game().gains.join())).toBe('spread');
  await hit();
  await expect.poll(() => page.evaluate(() => SharksTest.floats().map(f => f.text))).toContain('Spread shot lost');
  // With nothing left, the ship goes.
  await hit();
  await expect.poll(() => page.evaluate(() => SharksTest.game().ships)).toBe(2);
});
