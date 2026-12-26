'use strict';

// ARKS Train Station in a real browser: the 3D station draws with the arcade's car names, balls drop into the train,
// the game ends when the 15 balls are gone, and the points go on the board. CabTest (cab-frame.js) steps the game by hand.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const shot = async (page, name) => { if (process.env.LOBBY_SHOTS) await page.screenshot({ path: path.join(process.env.LOBBY_SHOTS, `${name}.png`) }); };

test('playing ARKS Train Station and saving the points', async ({ page, isMobile }) => {
  test.setTimeout(120000);
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/train.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();

  // The settings are on a setup screen before the game, never beside it while it's played.
  await expect(page.locator('.cab-setup')).toBeVisible();
  await expect(page.locator('.cab-stage')).toBeHidden();
  await page.locator('.cab-go').click();
  await expect(page.locator('.cab-setup')).toBeHidden();
  await expect(page.locator('.cab-stage canvas')).toBeVisible();
  if (isMobile) {
    const pad = await page.locator('.cab-pad button').first().boundingBox();
    expect(pad.height).toBeGreaterThanOrEqual(100);
  }

  await page.evaluate(() => CabTest.manual(true));
  // The cars carry the arcade's names (from /api/train-cars), not just the ones in the code.
  const names = (await (await page.request.get('/api/train-cars')).json()).cars.map(c => c.name).join();
  expect(await page.evaluate(() => CabTest.game.carObjs.map(c => c.name).join())).toBe(names);
  // Each car's 8-Bit character stands in its circle. Lit ones hop, and hold still for someone who keeps avatars still.
  expect(await page.evaluate(() => CabTest.game.board.filter(b => b.bit && b.bit.material.map).length)).toBe(8);
  // A character is as big as its circle allows: it reaches the edge of the dark part, and never past it.
  const reach = await page.evaluate(() => CabTest.game.board.map(b => {
    const c = b.bit.material.map.image, n = c.width, a = c.getContext('2d').getImageData(0, 0, n, n).data;
    let far = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (a[(y * n + x) * 4 + 3] > 40) far = Math.max(far, Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2));
    // As parts of the tile it stands on: how wide the circle is, and how far the character reaches into it.
    return [b.bit.geometry.parameters.width / b.tile.geometry.parameters.width, far / (n / 2)];
  }));
  for (const [circle, far] of reach) {
    expect(circle).toBeGreaterThan(0.75);
    expect(far).toBeGreaterThan(0.9);
    expect(far).toBeLessThanOrEqual(1);
  }
  await shot(page, `train-board-${isMobile ? 390 : 1280}`);
  const hops = still => page.evaluate(on => {
    document.documentElement.classList.toggle('avatars-still', on);
    const g = CabTest.game, seen = new Set();
    g.carObjs[0].lit = true;
    for (let i = 0; i < 20; i++) { CabTest.step(0.1); seen.add(g.board[0].bit.position.y.toFixed(3)); }
    g.carObjs[0].lit = false;
    document.documentElement.classList.remove('avatars-still');
    return seen.size;
  }, still);
  expect(await hops(false)).toBe(2);
  expect(await hops(true)).toBe(1);
  // Drop all 15 balls a second and a half apart, until the game ends (All Aboard would add 15 more, so stop after 60).
  const played = await page.evaluate(() => {
    const g = CabTest.game; let n = 0;
    CabTest.step(4);
    while (!g.over && n < 60) {
      if (!g.ballSt && g.left > 0) { g.press(); n++; }
      CabTest.step(1.5);
    }
    CabTest.step(5); CabTest.tick(0.1);
    return { n, score: g.score, over: g.over };
  });
  expect(played.over).toBe(true);
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 5000 });
  const points = Number((await page.locator('.ew-card .ew-score').textContent()).replace(/,/g, ''));
  expect(points).toBe(played.score);

  // Nobody types initials or presses Save: the guest's score goes on the board under the guest's name by itself.
  await expect(page.locator('input.ini')).toHaveCount(0);
  const guest = await page.evaluate(() => ArcadeProfile.name());
  await expect(page.locator('.ew-card .ew-saved')).toHaveText(new RegExp(`Saved as ${guest} · #\\d+`), { timeout: 10000 });
  await expect.poll(async () => {
    const list = await (await page.request.get('/api/scores/train?board=points')).json();
    return list.some(r => r.profileName === guest && r.score === points);
  }).toBe(true);
  expect(problems).toEqual([]);
});

// On a phone turned sideways the buttons, the score and the big button share a narrow column beside the game. Every
// cabinet game has the same column, and the Train Station has the most to put in it.
for (const [game, where] of [['ARKS Train Station', '/train.html'], ['ARKS Launcher', '/launcher.html'], ['Big Swing', '/bigswing.html'], ['Bucket Drop', '/bucketdrop.html'], ['ARKS Racer', '/racer.html']]) {
  test(`${game} on a sideways phone: Restart, Pause and every number have a place of their own`, async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'the sizes are set here, so one project is enough');
    test.setTimeout(120000);
    await quietFonts(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await openPage(page, where);
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.apf')).toBeHidden();
    await page.locator('.cab-go:visible').first().click();
    await expect(page.locator('.cab-stage canvas')).toBeVisible();
    await expect(page.locator('.cab-pause')).toBeVisible({ timeout: 15000 });
    await page.evaluate(() => { CabTest.manual(true); CabTest.step(4); CabTest.tick(0.1); });
    for (const [w, h] of [[844, 390], [740, 360], [667, 375], [932, 430]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(300);
      const wrong = await page.evaluate(() => {
        // The biggest numbers a long game shows.
        for (const b of document.querySelectorAll('.cab-hud b')) if (/^[\d,]+$/.test(b.textContent) && b.textContent.length < 3) b.textContent = b.closest('div').textContent.toLowerCase().includes('score') || b.closest('div').textContent.toLowerCase().includes('points') ? '1,240' : '15';
        const list = [['title', document.querySelector('header.top h1')], ['Restart', document.querySelector('.cab-bar .cab-go')], ['Pause', document.querySelector('.cab-pause')],
          ...[...document.querySelectorAll('.cab-hud > *')].map(n => [n.textContent.trim(), n]), ['the big button', document.querySelector('.cab-pad button')]]
          .filter(([, n]) => n && n.offsetParent).map(([name, n]) => ({ name, r: n.getBoundingClientRect() }));
        const out = [];
        // (A button squeezed narrower than its word prints it over whatever is beside it.)
        for (const b of document.querySelectorAll('.cab-bar button, .cab-pad button')) if (b.offsetParent && b.scrollWidth > b.clientWidth + 1) out.push(`${b.textContent} doesn't fit its button`);
        for (const { name, r } of list) if (r.left < 0 || r.right > innerWidth + 0.5 || r.top < 0 || r.bottom > innerHeight + 0.5) out.push(`${name} is off the screen`);
        list.forEach((a, i) => list.slice(i + 1).forEach(b => {
          if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 1) out.push(`${a.name} is on ${b.name}`);
        }));
        return out;
      });
      await shot(page, `${where.slice(1, -5)}-sideways-${w}`);
      expect.soft(wrong, `${w}x${h}`).toEqual([]);
    }
  });
}
