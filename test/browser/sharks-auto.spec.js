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
  test.setTimeout(60000);
  await openAsGuest(page);
  await start(page);
  // What the page really hands the game, in play: first with the button held, then with the switch on and nothing held.
  // (No power-ups while it's timed: rapid fire is meant to be faster.)
  const handed = () => page.evaluate(() => new Promise(done => {
    const E = SharksTest.engine, was = E.step, times = [];
    let input, count = SharksTest.game().shots;
    E.step = (g, dt, i) => { g.capsules = []; g.gains = []; input = { hold: !!i.hold, fire: !!i.fire }; const r = was(g, dt, i); if (g.shots > count) { count = g.shots; times.push(g.time); } return r; };
    setTimeout(() => { E.step = was; done({ input, gaps: times.slice(1).map((t, i) => t - times[i]), gap: E.SHOT_GAP }); }, 2500);
  }));
  await page.keyboard.down(' ');
  await page.waitForTimeout(300);
  const held = await handed();
  await page.keyboard.up(' ');
  expect(await flip(page)).toBe('On');
  await page.keyboard.press('p');
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  const auto = await handed();
  expect(auto.input).toEqual(held.input);
  expect(auto.input).toEqual({ hold: true, fire: false });
  expect(auto.gaps.length).toBeGreaterThan(3);
  // (A shot is noticed at the end of its frame, so the whole stretch can read up to a frame short.)
  expect(auto.gaps.reduce((a, b) => a + b, 0)).toBeGreaterThan(auto.gaps.length * auto.gap - 0.06);
  // The same input for 10 seconds with nothing in the way: the same number of shots either way.
  const n = await page.evaluate(inputs => {
    const E = SharksTest.engine;
    return inputs.map(input => {
      const g = E.create({ seed: 4 });
      while (g.phase === 'intro') E.step(g, 0.05, {});
      g.player.inv = 9999;
      const from = g.nextVol;
      for (let i = 0; i < 200; i++) { g.enemies.forEach(e => { e.x = -300; }); E.step(g, 0.05, input); }
      return g.nextVol - from;
    }).concat(Math.ceil(10 / E.SHOT_GAP) + 1);
  }, [held.input, auto.input]);
  expect(n[0]).toBeGreaterThan(5);
  expect(n[1]).toBe(n[0]);
  expect(n[1]).toBeLessThanOrEqual(n[2]);
});

test('the switch keeps the keyboard on it, says whether it is on, and Off is gray', async ({ page }) => {
  await openAsGuest(page);
  await page.locator('.ah-waffle').click();
  const note = autoItem(page).locator('small');
  const look = () => autoItem(page).evaluate(b => ({ border: getComputedStyle(b).borderColor, note: getComputedStyle(b.querySelector('small')).color }));
  await autoItem(page).focus();
  await expect(autoItem(page)).toHaveAttribute('aria-pressed', 'false');
  await page.mouse.move(0, 0);
  const off = await look();
  await page.keyboard.press('Enter');
  await expect(note).toHaveText('On');
  await expect(autoItem(page)).toBeFocused();
  await expect(autoItem(page)).toHaveAttribute('aria-pressed', 'true');
  const on = await look();
  expect(on.border).not.toBe(off.border);
  expect(on.note).not.toBe(off.note);
  await page.keyboard.press('Enter');
  await expect(note).toHaveText('Off');
  await expect(autoItem(page)).toBeFocused();
  // The same for Sound, which every game has.
  const sound = page.locator('.ah-menu button', { hasText: 'Sound' });
  const reads = () => sound.locator('small').textContent();
  await sound.focus();
  for (let i = 0; i < 2; i++) {
    const was = await reads();
    await page.keyboard.press('Enter');
    await expect.poll(reads).not.toBe(was);
    await expect(sound).toBeFocused();
  }
});

test('the menu opened over a game says Keep going, and that carries the game on', async ({ page }) => {
  await openAsGuest(page);
  await start(page);
  await page.locator('.ah-waffle').click();
  const go = page.locator('.ah-menu button', { hasText: 'Keep going' });
  await expect(go).toBeVisible();
  expect(await inner(page)).toBe('paused');
  await expect(page.locator('.ah-menu button', { hasText: /Pause$/ })).toHaveCount(0);
  await go.click();
  await expect.poll(() => inner(page)).toBe('counting');
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
});

test('a device whose storage fails once does not leave the switch stuck', async ({ page }) => {
  await openAsGuest(page);
  await page.evaluate(() => {
    const was = Storage.prototype.setItem;
    let failed = false;
    Storage.prototype.setItem = function (k, v) {
      if (!failed && k.startsWith('setting.sharks-auto-shoot')) { failed = true; throw new Error('full'); }
      return was.call(this, k, v);
    };
  });
  expect(await flip(page)).toBe('On');
  expect(await page.evaluate(() => ArcadeSettings.get('sharks-auto-shoot'))).toBe(true);
  expect(await flip(page)).toBe('Off');
  expect(await page.evaluate(() => ArcadeSettings.get('sharks-auto-shoot'))).toBe(false);
  await page.reload();
  await expect(page.locator('#autoBtn')).toHaveAttribute('data-note', 'Off');
});

test('on one device, each person finds their own choice after someone else signs out', async ({ browser }, info) => {
  test.skip(info.project.name !== 'laptop', 'One project runs it, since the pretend sign-in is shared.');
  test.setTimeout(90000);
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}` });
  const page = await context.newPage();
  await quietFonts(page);
  const signIn = async as => {
    // (The browser says who it is itself, so no other test's sign-in can take its turn.)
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
  const note = () => page.locator('#autoBtn').getAttribute('data-note');
  const told = () => page.waitForResponse(r => r.url().includes('/api/my-settings/') && r.request().method() === 'PUT');
  await signIn('kim');
  if (await note() === 'On') { const p = told(); await flip(page); await p; }
  const saved = told();
  expect(await flip(page)).toBe('On');
  await saved;
  await signOut();
  expect(await note()).toBe('Off');
  const asked = page.waitForResponse(r => r.url().includes('/api/my-settings/'));
  await signIn('alex');
  await asked;
  await page.waitForTimeout(500);
  expect(await note()).toBe('Off');
  await signOut();
  expect(await note()).toBe('Off');
  await signIn('kim');
  await expect.poll(note).toBe('On');
  // Back to off, for the other tests that sign Kim in.
  const last = told();
  expect(await flip(page)).toBe('Off');
  await last;
  await context.close();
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
  other.page.on('request', r => { if (r.url().includes('/api/my-settings/sharks-auto-shoot')) asked++; });
  await other.page.reload();
  await other.page.waitForTimeout(2500);
  // (Auto shoot is asked for when the page opens and once more when the sign-in answers, and then it's left alone.)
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
  // A waiting choice the arcade refuses (one that isn't among the setting's choices) is dropped, and the device takes
  // what the arcade has in its place after one load, instead of keeping it and sending it again forever.
  await one.page.evaluate(() => ArcadeSettings.set('sharks-safe-time', 2));
  await expect.poll(() => one.page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('setting.sharks-safe-time.p:')))).sent)).toBe(true);
  await one.page.evaluate(() => {
    const k = Object.keys(localStorage).find(k => k.startsWith('setting.sharks-safe-time.p:'));
    localStorage.setItem(k, JSON.stringify({ value: 7, sent: false, at: Date.now() }));
  });
  const refused = one.page.waitForResponse(r => r.url().includes('/api/my-settings/sharks-safe-time') && r.request().method() === 'PUT');
  await one.page.reload();
  expect((await refused).status()).toBe(400);
  await expect.poll(() => one.page.evaluate(() => ArcadeSettings.value('sharks-safe-time', 3))).toBe(2);
  expect(await one.page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('setting.sharks-safe-time.p:')))))).toEqual({ value: 2, sent: true });
  const reset = one.page.waitForResponse(r => r.url().includes('/api/my-settings/sharks-safe-time') && r.request().method() === 'PUT');
  await one.page.evaluate(() => ArcadeSettings.set('sharks-safe-time', 3));
  await reset;
  for (const d of [one, two, other]) await d.context.close();
});
