'use strict';

// Space Sharks' "Extra ship!" floats up above the ship like the power-ups' words. It used to be a pop-up at the
// bottom of the page, which covered the ship on a phone, and a finger put down on it neither steered nor shot.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

for (const [width, height] of [[412, 640], [360, 640], [320, 568], [412, 860]]) {
  test(`the extra ship's message stays off the ship, and a finger put down there steers (${width}x${height})`, async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'A finger, at the sizes set here.');
    await page.setViewportSize({ width, height });
    await quietFonts(page);
    await openPage(page, '/sharks.html');
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(async () => {
      await page.keyboard.press(' ');
      await expect.poll(() => page.evaluate(() => SharksTest.state()), { timeout: 1500 }).toBe('playing');
    }).toPass({ timeout: 10000 });
    // A shark on the screen is shot with the score just under the next extra ship, off to one side so there's
    // somewhere to steer to.
    await page.evaluate(() => { const g = SharksTest.game(); g.player.inv = 9999; g.player.x = 250; });
    await expect.poll(() => page.evaluate(() => {
      const g = SharksTest.game(), E = SharksTest.engine;
      const e = E.alive(g).find(x => x.state !== 'wait' && x.hp === 1 && !x.carry && x.y > 20 && x.y < 400 && x.x > 10 && x.x < E.W - 10);
      if (e && g.ships === 3) { g.score = E.FIRST_EXTRA - 10; g.pshots.push({ x: e.x, y: e.y, vx: 0, vy: 540, vol: g.nextVol++, ok: false }); }
      return g.ships;
    }), { timeout: 10000 }).toBe(4);
    const at = await page.evaluate(() => {
      const f = SharksTest.floats().find(x => /Extra ship!/.test(x.text)), E = SharksTest.engine, g = SharksTest.game();
      const r = document.getElementById('canvas').getBoundingClientRect(), k = r.width / E.W;
      const tall = 11 * Math.min(1.8, Math.max(1, 0.85 / k));
      return f && { bottom: f.y + tall / 2, shipTop: E.SHIP_Y - 13, x: r.left + f.x * k, y: r.top + f.y * k, inside: f.x - f.w / 2 >= 0 && f.x + f.w / 2 <= E.W, shots: g.shots };
    });
    expect(at).toBeTruthy();
    expect(at.inside).toBe(true);
    expect(at.bottom).toBeLessThan(at.shipTop);
    await expect(page.locator('.toast:not(.hidden)')).toHaveCount(0);
    // A finger put down right on the words, then slid left.
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: at.y }] });
    await touch('touchStart', at.x);
    await touch('touchMove', at.x - 60);
    await expect.poll(() => page.evaluate(() => SharksTest.game().shots)).toBeGreaterThan(at.shots);
    await expect.poll(() => page.evaluate(() => SharksTest.game().player.x)).toBeLessThan(230);
    await touch('touchEnd');
    // Any other pop-up lets a tap through to what's under it.
    expect(await page.evaluate(() => {
      ArcadeKit.toast('This game was picked up somewhere else.', 3000);
      const r = document.getElementById('toast').getBoundingClientRect();
      const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return r.width > 0 && !under.closest('#toast');
    })).toBe(true);
  });
}
