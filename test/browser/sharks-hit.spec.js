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
  // The ship stays on the screen while it's safe, faded every other moment, and its ring runs down with the time.
  const looks = await page.evaluate(() => new Promise(done => {
    const seen = [];
    const t0 = performance.now();
    const take = () => { seen.push(SharksTest.safeLook()); if (performance.now() - t0 < 600) requestAnimationFrame(take); else done(seen); };
    take();
  }));
  expect(looks.every(l => l && (l.alpha === 1 || l.alpha === 0.35))).toBe(true);
  expect(looks.some(l => l.alpha === 0.35) && looks.some(l => l.alpha === 1)).toBe(true);
  expect(looks[0].left).toBeGreaterThan(0.85);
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
  // A new ship coming out gets the same look and ring.
  await expect.poll(() => page.evaluate(() => SharksTest.game().player.alive), { timeout: 10000 }).toBe(true);
  const fresh = await page.evaluate(() => SharksTest.safeLook());
  expect(fresh && fresh.left).toBeGreaterThan(0.5);
});

test('on a device that asks for less motion, the safe ship is faded and still, with its ring', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await quietFonts(page);
  await openPage(page, '/sharks.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(async () => {
    await page.keyboard.press(' ');
    await expect.poll(() => page.evaluate(() => SharksTest.state()), { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });
  await page.evaluate(() => {
    const g = SharksTest.game(), E = SharksTest.engine;
    g.gains = ['rapid']; g.shield = false; g.player.inv = 0;
    g.bullets.push({ x: g.player.x, y: E.SHIP_Y, vx: 0, vy: 1 });
  });
  await expect.poll(() => page.evaluate(() => SharksTest.game().gains.length)).toBe(0);
  const first = await page.evaluate(() => SharksTest.safeLook());
  const looks = await page.evaluate(() => new Promise(done => {
    const seen = [], t0 = performance.now();
    const take = () => { seen.push(SharksTest.safeLook()); if (performance.now() - t0 < 1000) requestAnimationFrame(take); else done(seen); };
    take();
  }));
  expect(looks.every(l => l && l.alpha === 0.35)).toBe(true);
  expect(looks[looks.length - 1].left).toBeLessThan(first.left - 0.2);
  // When it ends, the ship is drawn whole again.
  await expect.poll(() => page.evaluate(() => SharksTest.safeLook()), { timeout: 5000 }).toBeNull();
});
