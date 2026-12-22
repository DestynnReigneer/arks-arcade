'use strict';

// Space Sharks' two settings on the start screen: the safe time after a hit and the game speed. Each person's own,
// kept like Auto shoot (my-settings.js), and a change never touches a game already going or paused. Neither changes
// the points; the engine's tests (test/unit.test.js) check what the speeds and safe times do.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const inner = page => page.evaluate(() => SharksTest.state());
const pressed = page => page.evaluate(() => ['safeSeg', 'speedSeg'].map(id => { const b = document.querySelector(`#${id} [aria-pressed="true"]`); return b.getAttribute('aria-label') || b.textContent; }));
const settings = page => page.evaluate(() => ({ safe: SharksTest.game().safe, speed: SharksTest.game().speed }));
const pick = (page, label) => page.getByRole('button', { name: label, exact: true }).click();

async function openAsGuest(page) {
  await quietFonts(page);
  await openPage(page, '/sharks.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
}

test('the safe time and the speed are on the start screen, start at Easy and Normal, and are kept', async ({ page }) => {
  const problems = watchProblems(page);
  await openAsGuest(page);
  await expect(page.getByRole('group', { name: 'Safe time after a hit' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Game speed' })).toBeVisible();
  expect(await pressed(page)).toEqual(['Easy, 3 seconds', 'Normal']);
  expect(await settings(page)).toEqual({ safe: 3, speed: 1 });
  // Picking one doesn't start the game, and the game about to start takes it.
  await pick(page, 'Hard, 1 second');
  await pick(page, 'Fastest');
  expect(await inner(page)).toBe('ready');
  expect(await pressed(page)).toEqual(['Hard, 1 second', 'Fastest']);
  expect(await settings(page)).toEqual({ safe: 1, speed: 1.5 });
  // The keyboard: Space on a setting picks it and doesn't start the game.
  await page.getByRole('button', { name: 'Normal, 2 seconds', exact: true }).focus();
  await page.keyboard.press(' ');
  expect(await inner(page)).toBe('ready');
  expect(await pressed(page)).toEqual(['Normal, 2 seconds', 'Fastest']);
  // Off the screen while a game is going.
  await page.locator('#canvas').click({ position: { x: 100, y: 300 } });
  await expect.poll(() => inner(page)).toBe('playing');
  await expect(page.locator('#options')).toBeHidden();
  expect(await settings(page)).toEqual({ safe: 2, speed: 1.5 });
  // Paused and picked up again after a reload: the game keeps what it started with, whatever is picked meanwhile.
  await page.keyboard.press('p');
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => inner(page)).toBe('held');
  await expect(page.locator('#options')).toBeVisible();
  expect(await pressed(page)).toEqual(['Normal, 2 seconds', 'Fastest']);
  await pick(page, 'Normal');
  await pick(page, 'Easy, 3 seconds');
  await page.locator('#continueBtn').click();
  await expect.poll(() => inner(page)).toBe('counting');
  expect(await settings(page)).toEqual({ safe: 2, speed: 1.5 });
  // The next game takes the new ones.
  await page.evaluate(() => { const g = SharksTest.game(); g.ships = 1; g.gains = []; g.blast = 0; g.shield = false; });
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  await page.evaluate(() => { const g = SharksTest.game(), E = SharksTest.engine; g.player.twin = false; g.player.inv = 0; g.bullets.push({ x: g.player.x, y: E.SHIP_Y, vx: 0, vy: 1 }); });
  await expect(page.locator('body')).toHaveAttribute('data-state', 'over', { timeout: 10000 });
  expect(SharksTestChosen(await page.evaluate(() => SharksTest.chosen()))).toEqual({ safe: 3, speed: 1 });
  expect(problems, problems.join('\n')).toEqual([]);
});
const SharksTestChosen = c => ({ safe: c.safe, speed: c.speed });

test('each person finds their own settings on one device, after someone else signs out', async ({ browser }, info) => {
  test.skip(info.project.name !== 'laptop', 'One project runs it, since the pretend sign-in is shared.');
  test.setTimeout(90000);
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}` });
  const page = await context.newPage();
  await quietFonts(page);
  const signIn = async as => {
    await context.addCookies([{ name: 'fake_as', value: as, url: `http://127.0.0.1:${PORT + 1}` }]);
    await page.goto('/auth/signin?return=/sharks.html');
    await page.waitForURL(u => new URL(u).pathname === '/sharks.html');
    await expect.poll(() => page.evaluate(() => ArcadeProfile.name().toLowerCase())).toBe(as);
  };
  const signOut = async () => {
    await page.evaluate(() => { ArcadeProfile.open(); });
    await page.locator('.apf [data-out]').click();
    await page.waitForURL(u => new URL(u).pathname === '/');
    await page.goto('/sharks.html');
    await expect.poll(() => page.evaluate(() => ArcadeProfile.token() || '')).toBe('');
  };
  const saved = () => page.waitForResponse(r => r.url().includes('/api/my-settings/sharks-speed') && r.request().method() === 'PUT');
  await signIn('kim');
  let told = saved();
  await pick(page, 'Fast');
  await told;
  await pick(page, 'Hard, 1 second');
  await expect.poll(() => pressed(page)).toEqual(['Hard, 1 second', 'Fast']);
  await page.waitForTimeout(500);
  await signOut();
  await signIn('alex');
  await page.waitForTimeout(800);
  expect(await pressed(page)).toEqual(['Easy, 3 seconds', 'Normal']);
  expect(await settings(page)).toEqual({ safe: 3, speed: 1 });
  await signOut();
  // On a fresh device, Kim's come from the arcade.
  await page.evaluate(() => localStorage.clear());
  await signIn('kim');
  await expect.poll(() => pressed(page)).toEqual(['Hard, 1 second', 'Fast']);
  expect(await settings(page)).toEqual({ safe: 1, speed: 1.25 });
  // Back to the usual, for the other tests that sign Kim in.
  told = saved();
  await pick(page, 'Normal');
  await told;
  await pick(page, 'Easy, 3 seconds');
  await page.waitForTimeout(500);
  await context.close();
});
