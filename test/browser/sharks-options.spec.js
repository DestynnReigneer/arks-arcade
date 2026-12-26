'use strict';

// Space Sharks' two settings in the top bar's menu, beside Auto shoot: the safe time after a hit and the game speed.
// Each press moves to the next choice and the menu stays open on it. Each person's own, kept like Auto shoot
// (my-settings.js). A change counts right away, once the 3, 2, 1 ends, and a paused game picked up again takes the
// person's current choice. Neither changes the points; the engine's tests (test/unit.test.js) check what the speeds
// and safe times do. (On a TV they're above Play instead: tv-games.spec.js.)

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage, signOutTo } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const inner = page => page.evaluate(() => SharksTest.state());
const settings = page => page.evaluate(() => ({ safe: SharksTest.game().safe, speed: SharksTest.game().speed }));
const item = (page, name) => page.locator('.ah-menu button', { hasText: name });
const reads = (page, name) => item(page, name).locator('small').textContent();
// What both read in the menu (opened and closed again here when it isn't open).
async function shown(page) {
  const open = await page.locator('.ah-menu.open').count();
  if (!open) await page.locator('.ah-waffle').click();
  const both = [await reads(page, 'Safe time after a hit'), await reads(page, 'Game speed')];
  if (!open) { await page.keyboard.press('Escape'); await expect(page.locator('.ah-menu')).toHaveCount(0); }
  return both;
}
// Presses one in the open menu until it reads `to`.
async function setTo(page, name, to) {
  for (let i = 0; i < 3 && (await reads(page, name)) !== to; i++) {
    const was = await reads(page, name);
    await item(page, name).click();
    await expect.poll(() => reads(page, name)).not.toBe(was);
  }
  expect(await reads(page, name)).toBe(to);
}

async function openAsGuest(page) {
  await quietFonts(page);
  await openPage(page, '/sharks.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
}
async function start(page) {
  await expect(async () => {
    await page.keyboard.press(' ');
    await expect.poll(() => inner(page), { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });
}

test('the start screen is as it was: the settings are in the menu, not on it', async ({ page }) => {
  await openAsGuest(page);
  await expect(page.locator('#options')).toBeHidden();
  await expect(page.getByRole('group', { name: 'Safe time after a hit' })).toBeHidden();
  await start(page);
});

test('in the menu, each press moves to the next choice, the menu stays open, and the keyboard stays on it', async ({ page }) => {
  const problems = watchProblems(page);
  await openAsGuest(page);
  expect(await shown(page)).toEqual(['Easy (3 seconds)', 'Normal']);
  expect(await settings(page)).toEqual({ safe: 3, speed: 1 });
  await page.locator('.ah-waffle').click();
  const safe = item(page, 'Safe time after a hit');
  // A screen reader hears the setting and its choice.
  await expect(safe).toHaveAccessibleName(/Safe time after a hit\s*Easy \(3 seconds\)/);
  await safe.focus();
  const seen = [];
  for (let i = 0; i < 3; i++) {
    const was = await reads(page, 'Safe time after a hit');
    await page.keyboard.press('Enter');
    await expect.poll(() => reads(page, 'Safe time after a hit')).not.toBe(was);
    await expect(item(page, 'Safe time after a hit')).toBeFocused();
    seen.push(await reads(page, 'Safe time after a hit'));
  }
  expect(seen).toEqual(['Normal (2 seconds)', 'Hard (1 second)', 'Easy (3 seconds)']);
  const speeds = [];
  for (let i = 0; i < 3; i++) {
    const was = await reads(page, 'Game speed');
    await item(page, 'Game speed').click();
    await expect.poll(() => reads(page, 'Game speed')).not.toBe(was);
    speeds.push(await reads(page, 'Game speed'));
  }
  expect(speeds).toEqual(['Fast', 'Fastest', 'Normal']);
  await expect(page.locator('.ah-menu.open')).toHaveCount(1);
  // The game on the start screen takes a change at once.
  await setTo(page, 'Game speed', 'Fastest');
  expect(await settings(page)).toEqual({ safe: 3, speed: 1.5 });
  await page.keyboard.press('Escape');
  // A reload keeps them.
  await page.reload();
  await page.waitForLoadState('networkidle');
  expect(await shown(page)).toEqual(['Easy (3 seconds)', 'Fastest']);
  expect(await settings(page)).toEqual({ safe: 3, speed: 1.5 });
  await page.evaluate(() => ArcadeSettings.set('sharks-speed', 'normal'));
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a change in the middle of a game counts once the 3, 2, 1 ends, and a running safe time keeps its length', async ({ page }) => {
  const problems = watchProblems(page);
  await openAsGuest(page);
  await start(page);
  // A safe time is running when the menu opens.
  await page.evaluate(() => { const g = SharksTest.game(); g.player.inv = 2.5; g.player.invFor = 3; });
  await page.locator('.ah-waffle').click();
  await expect.poll(() => inner(page)).toBe('paused');
  await setTo(page, 'Safe time after a hit', 'Hard (1 second)');
  await setTo(page, 'Game speed', 'Fast');
  // Not yet: the game is paused behind the menu.
  expect(await settings(page)).toEqual({ safe: 3, speed: 1 });
  await item(page, 'Keep going').click();
  await expect.poll(() => inner(page)).toBe('counting');
  expect(await settings(page)).toEqual({ safe: 3, speed: 1 });
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  expect(await settings(page)).toEqual({ safe: 1, speed: 1.25 });
  expect(await page.evaluate(() => SharksTest.game().player.invFor)).toBe(3);
  // A paused game picked up again after a reload takes what's chosen now.
  await page.keyboard.press('p');
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => inner(page)).toBe('held');
  await page.evaluate(() => { ArcadeSettings.set('sharks-speed', 'fastest'); ArcadeSettings.set('sharks-safe-time', 2); });
  await page.locator('#continueBtn').click();
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  expect(await settings(page)).toEqual({ safe: 2, speed: 1.5 });
  // A hit now gives the new safe time.
  await page.evaluate(() => { const g = SharksTest.game(), E = SharksTest.engine; g.shield = false; g.player.inv = 0; g.gains = ['rapid']; g.bullets.push({ x: g.player.x, y: E.SHIP_Y, vx: 0, vy: 1 }); });
  await expect.poll(() => page.evaluate(() => SharksTest.game().player.invFor)).toBe(2);
  await page.evaluate(() => { ArcadeSettings.set('sharks-speed', 'normal'); ArcadeSettings.set('sharks-safe-time', 3); });
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a new speed counts after the Points chart opened from the same menu is closed again', async ({ page }) => {
  const problems = watchProblems(page);
  await openAsGuest(page);
  await start(page);
  await page.locator('.ah-waffle').click();
  await expect.poll(() => inner(page)).toBe('paused');
  await setTo(page, 'Game speed', 'Fast');
  await item(page, 'Points').click();
  await expect(page.locator('.pc-card')).toBeVisible();
  // The game waits under the chart, still at its old speed.
  expect(await inner(page)).toBe('paused');
  expect((await settings(page)).speed).toBe(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.pc-card')).toHaveCount(0);
  await expect.poll(() => inner(page)).toBe('counting');
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  expect((await settings(page)).speed).toBe(1.25);
  await page.evaluate(() => ArcadeSettings.set('sharks-speed', 'normal'));
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the menu shows both choices whole on a 320-wide screen', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here, so one project runs it.');
  const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await openAsGuest(page);
  await page.locator('.ah-waffle').click();
  await setTo(page, 'Safe time after a hit', 'Normal (2 seconds)');
  await setTo(page, 'Game speed', 'Fastest');
  for (const name of ['Safe time after a hit', 'Game speed']) {
    const note = item(page, name).locator('small');
    const fits = await note.evaluate(s => { const r = s.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && s.scrollWidth <= s.clientWidth + 1; });
    expect(fits, `${name}'s choice is whole on the screen`).toBe(true);
  }
  await page.evaluate(() => { ArcadeSettings.set('sharks-speed', 'normal'); ArcadeSettings.set('sharks-safe-time', 3); });
  await ctx.close();
});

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
    await signOutTo(page, '/sharks.html');
    await expect.poll(() => page.evaluate(() => ArcadeProfile.token() || '')).toBe('');
  };
  const saved = () => page.waitForResponse(r => r.url().includes('/api/my-settings/sharks-speed') && r.request().method() === 'PUT');
  await signIn('sam');
  // (From the usual settings, so a second try after a failed one starts the same.)
  await page.evaluate(() => { ArcadeSettings.set('sharks-speed', 'normal'); ArcadeSettings.set('sharks-safe-time', 3); });
  await page.waitForTimeout(500);
  await page.reload();
  await expect.poll(() => shown(page)).toEqual(['Easy (3 seconds)', 'Normal']);
  await page.locator('.ah-waffle').click();
  let told = saved();
  await setTo(page, 'Game speed', 'Fast');
  await told;
  await setTo(page, 'Safe time after a hit', 'Hard (1 second)');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await signOut();
  await signIn('alex');
  await page.waitForTimeout(800);
  expect(await shown(page)).toEqual(['Easy (3 seconds)', 'Normal']);
  expect(await settings(page)).toEqual({ safe: 3, speed: 1 });
  await signOut();
  // On a fresh device, Sam's come from the arcade.
  await page.evaluate(() => localStorage.clear());
  await signIn('sam');
  await expect.poll(() => shown(page)).toEqual(['Hard (1 second)', 'Fast']);
  expect(await settings(page)).toEqual({ safe: 1, speed: 1.25 });
  // Back to the usual. (Not Kim: sharks-auto.spec.js changes Kim's settings, maybe at the same moment.)
  await page.locator('.ah-waffle').click();
  told = saved();
  await setTo(page, 'Game speed', 'Normal');
  await told;
  await setTo(page, 'Safe time after a hit', 'Easy (3 seconds)');
  await page.waitForTimeout(500);
  await context.close();
});
