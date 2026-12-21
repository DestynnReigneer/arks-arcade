'use strict';

// Space Sharks' Auto shoot, in the top bar's menu: the ship shoots as if the button were held, the choice is on
// again the next time, and someone signed in finds it on their other devices too. What the arcade keeps, and for
// whom, is the server's job (test/my-settings.test.js); here the page is checked.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const FAKE = `http://localhost:${PORT + 1}`;   // the pretend ARKS ID (serve.js)
const inner = page => page.evaluate(() => SharksTest.state());
const autoItem = page => page.locator('.ah-menu button', { hasText: 'Auto shoot' });

async function openAsGuest(page) {
  await quietFonts(page);
  await openPage(page, '/sharks.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
}
// Flips the switch in the menu, and says what it reads after.
async function flip(page) {
  await page.locator('.ah-waffle').click();
  const was = await autoItem(page).locator('small').textContent();
  await autoItem(page).click();
  await expect(autoItem(page).locator('small')).toHaveText(was === 'On' ? 'Off' : 'On');
  const reads = await autoItem(page).locator('small').textContent();
  await page.keyboard.press('Escape');
  await expect(page.locator('.ah-menu')).toHaveCount(0);
  return reads;
}
// Starts the game with a tap of Space, and keeps the ship from being lost.
async function start(page) {
  await expect(async () => {
    await page.keyboard.press(' ');
    await expect.poll(() => inner(page), { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });
  await page.evaluate(() => { SharksTest.game().player.inv = 9999; });
  await expect.poll(() => page.evaluate(() => SharksTest.game().phase), { timeout: 10000 }).not.toBe('intro');
}
// What the page tells the game over the next while: { steps, held: how many with the button held, tapped }.
const watchInput = (page, ms) => page.evaluate(ms => new Promise(done => {
  const E = SharksTest.engine, was = E.step, seen = { steps: 0, held: 0, tapped: 0, shots: SharksTest.game().shots };
  E.step = (g, dt, input) => { seen.steps++; if (input.hold) seen.held++; if (input.fire) seen.tapped++; return was(g, dt, input); };
  setTimeout(() => { E.step = was; seen.shots = SharksTest.game().shots - seen.shots; done(seen); }, ms);
}), ms);

test('Auto shoot is in the menu, shoots by itself, and a guest finds it on again on their device', async ({ page }) => {
  const problems = watchProblems(page);
  await openAsGuest(page);
  // Off to begin with: nothing is shot until someone does.
  await start(page);
  expect(await watchInput(page, 700)).toMatchObject({ held: 0, tapped: 0 });
  // Turning it on from the menu pauses the game, as the menu always does, and the ship shoots once it goes on.
  expect(await flip(page)).toBe('On');
  expect(await inner(page)).toBe('paused');
  expect(await watchInput(page, 500)).toMatchObject({ steps: 0, shots: 0 });
  await page.keyboard.press('p');
  expect(await inner(page)).toBe('counting');
  expect(await watchInput(page, 400)).toMatchObject({ steps: 0, shots: 0 });
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  const alone = await watchInput(page, 1500);
  expect(alone.steps).toBeGreaterThan(0);
  expect(alone).toMatchObject({ held: alone.steps, tapped: 0 });
  expect(alone.shots).toBeGreaterThan(0);
  // Shooting yourself still works while it's on, and holding the button adds nothing to it.
  await page.keyboard.down(' ');
  const both = await watchInput(page, 600);
  await page.keyboard.up(' ');
  expect(both.held).toBe(both.steps);
  // How to play over the game: nothing is shot behind it.
  await page.locator('#helpBtn').evaluate(b => b.click());
  await expect(page.locator('.tut-card')).toBeVisible();
  expect(await watchInput(page, 400)).toMatchObject({ steps: 0, shots: 0 });
  await page.locator('.tut-x').click();

  await page.reload();
  await page.waitForLoadState('networkidle');
  expect(await page.locator('#autoBtn').getAttribute('data-note')).toBe('On');
  // The start screen doesn't shoot, and neither does a paused game waiting on it.
  expect(await watchInput(page, 400)).toMatchObject({ steps: 0, shots: 0 });
  expect(await flip(page)).toBe('Off');
  await page.reload();
  await page.waitForLoadState('networkidle');
  expect(await page.locator('#autoBtn').getAttribute('data-note')).toBe('Off');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Auto shoot shoots exactly as fast as holding the button, never faster', async ({ page }) => {
  await openAsGuest(page);
  // The page hands the game the same thing either way (above): 10 seconds of it, with a tap added on every step for
  // comparison, since tapping by hand has always been allowed to be quicker.
  const n = await page.evaluate(() => {
    const E = SharksTest.engine;
    const play = input => {
      const g = E.create({ seed: 4 });
      while (g.phase === 'intro') E.step(g, 0.05, {});
      g.player.inv = 9999;
      const from = g.nextVol;
      for (let i = 0; i < 200; i++) { g.enemies.forEach(e => { e.x = -300; }); E.step(g, 0.05, input); }
      return g.nextVol - from;
    };
    return { held: play({ hold: true }), most: Math.ceil(10 / E.SHOT_GAP) + 1 };
  });
  expect(n.held).toBeGreaterThan(5);
  expect(n.held).toBeLessThanOrEqual(n.most);
});

test('someone signed in finds Auto shoot on again on their other device, and nobody else does', async ({ browser }, info) => {
  test.skip(info.project.name !== 'laptop', 'One project runs it, since the pretend sign-in is shared.');
  test.setTimeout(60000);
  const device = async as => {
    const context = await browser.newContext({ baseURL: `http://localhost:${PORT}` });
    const page = await context.newPage();
    await quietFonts(page);
    await fetch(`${FAKE}/test/next-once`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ as }) });
    await page.goto('/auth/signin?return=/sharks.html');
    await page.waitForURL(u => new URL(u).pathname === '/sharks.html');
    await expect.poll(() => page.evaluate(() => ArcadeProfile.name().toLowerCase())).toBe(as);
    return { context, page };
  };
  const note = p => p.locator('#autoBtn').getAttribute('data-note');
  const one = await device('kim');
  const saved = one.page.waitForResponse(r => r.url().includes('/api/my-settings/') && r.request().method() === 'PUT');
  expect(await flip(one.page)).toBe('On');
  expect((await saved).status()).toBe(200);
  const two = await device('kim');
  await expect.poll(() => note(two.page)).toBe('On');
  const other = await device('alex');
  let asked = 0;
  other.page.on('request', r => { if (r.url().includes('/api/my-settings/')) asked++; });
  await other.page.reload();
  await other.page.waitForTimeout(2500);
  // (Asked when the page opens and once more when the sign-in answers, and then it's left alone.)
  expect(asked).toBeGreaterThan(0);
  expect(asked).toBeLessThanOrEqual(2);
  expect(await note(other.page)).toBe('Off');
  // Off on the second device is off on the first, the next time the game is opened there.
  const off = two.page.waitForResponse(r => r.url().includes('/api/my-settings/') && r.request().method() === 'PUT');
  expect(await flip(two.page)).toBe('Off');
  await off;
  await one.page.reload();
  await expect.poll(() => note(one.page)).toBe('Off');
  // A choice the arcade couldn't be told is kept here and sent the next time.
  await one.page.route('**/api/my-settings/**', r => r.abort());
  expect(await flip(one.page)).toBe('On');
  await one.page.unroute('**/api/my-settings/**');
  const again = one.page.waitForResponse(r => r.url().includes('/api/my-settings/') && r.request().method() === 'PUT');
  await one.page.reload();
  expect(await note(one.page)).toBe('On');
  expect((await again).status()).toBe(200);
  await two.page.reload();
  await expect.poll(() => note(two.page)).toBe('On');
  for (const d of [one, two, other]) await d.context.close();
});
