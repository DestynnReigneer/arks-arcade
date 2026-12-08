'use strict';

// Space Sharks keeps the game you were in: Back, a reload or the page closing pauses it, it waits on the start
// screen with Continue and New game, and picking it up counts 3, 2, 1 first. What the arcade keeps for a profile
// is the server's job (test/continue.test.js); here the page is checked.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const state = page => page.evaluate(() => document.body.dataset.state);
const inner = page => page.evaluate(() => SharksTest.state());
const kept = page => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.sharks.')).length);

async function openAsGuest(page, path = '/sharks.html') {
  await quietFonts(page);
  await openPage(page, path);
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
}
async function start(page) {
  await expect(async () => {
    await page.keyboard.press(' ');
    await expect.poll(() => state(page), { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });
}
// Plays until there is a score worth keeping, with a ship that can't be lost meanwhile.
async function score(page) {
  await page.evaluate(() => { SharksTest.game().player.inv = 9999; });
  await page.keyboard.down(' ');
  await expect.poll(() => page.evaluate(() => SharksTest.game().score), { timeout: 30000 }).toBeGreaterThan(0);
  await page.keyboard.up(' ');
}

test('How to play waits to be asked for: it does not open by itself on a first visit', async ({ page }) => {
  await openAsGuest(page);
  await expect(page.locator('.tut-x')).toBeHidden();
  await page.locator('#helpBtn').evaluate(b => b.click());
  await expect(page.locator('.tut-x')).toBeVisible();
});

test('Back pauses the game and keeps it, and Continue counts down before it moves again', async ({ page }) => {
  const problems = watchProblems(page);
  await openAsGuest(page);
  await start(page);
  await score(page);
  await page.goBack();
  await expect.poll(() => state(page)).toBe('held');
  expect(new URL(page.url()).pathname).toBe('/sharks.html');
  const before = await page.evaluate(() => ({ score: SharksTest.game().score, time: SharksTest.game().time }));
  await expect(page.locator('#stageMsg')).toContainText(/Paused on stage 1 with [\d,]+ points?\./);
  await expect(page.locator('#continueBtn')).toBeVisible();
  await expect(page.locator('#newBtn')).toBeVisible();
  expect(await kept(page)).toBe(1);
  // Nothing moves while it waits.
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => SharksTest.game().time)).toBe(before.time);

  await page.locator('#continueBtn').click();
  expect(await inner(page)).toBe('counting');
  // The kept copy goes the moment the game is picked up, and the game stands still through the count.
  expect(await kept(page)).toBe(0);
  expect(await page.evaluate(() => SharksTest.game().time)).toBe(before.time);
  await expect.poll(() => inner(page), { timeout: 6000 }).toBe('playing');
  await expect.poll(() => page.evaluate(() => SharksTest.game().time)).toBeGreaterThan(before.time);
  expect(await page.evaluate(() => SharksTest.game().score)).toBeGreaterThanOrEqual(before.score);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a reload comes back to the same game, and from its start screen Back leaves for the arcade', async ({ page }) => {
  await openAsGuest(page);
  await start(page);
  await score(page);
  const before = await page.evaluate(() => ({ score: SharksTest.game().score, stage: SharksTest.game().stage, sharks: SharksTest.engine.alive(SharksTest.game()).length }));
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => state(page)).toBe('held');
  const after = await page.evaluate(() => ({ score: SharksTest.game().score, stage: SharksTest.game().stage, sharks: SharksTest.engine.alive(SharksTest.game()).length }));
  expect(after.score).toBeGreaterThanOrEqual(before.score);
  expect(after.stage).toBe(before.stage);
  expect(after.sharks).toBeLessThanOrEqual(before.sharks);
  await expect(page.locator('#score')).toHaveText(after.score.toLocaleString('en-US'));
  // The pause button keeps a game too, and P picks it up through the same count.
  await page.locator('#continueBtn').click();
  await expect.poll(() => inner(page), { timeout: 6000 }).toBe('playing');
  await page.keyboard.press('p');
  expect(await inner(page)).toBe('paused');
  expect(await kept(page)).toBe(1);
  await page.keyboard.press('p');
  expect(await inner(page)).toBe('counting');
  expect(await kept(page)).toBe(0);
  await page.keyboard.press('p');
  expect(await inner(page)).toBe('paused');
});

test('New game asks before a paused game is erased, with three answers', async ({ page }) => {
  await openAsGuest(page);
  await start(page);
  await score(page);
  await page.goBack();
  await expect.poll(() => state(page)).toBe('held');
  const card = page.locator('.ab-confirm');

  await page.locator('#newBtn').click();
  await expect(card).toContainText('You have a paused game. Starting a new game erases it.');
  await expect(card.locator('button')).toHaveText(['Continue paused game', 'Start a new game anyway', 'Cancel']);
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toBeHidden();
  expect(await state(page)).toBe('held');
  expect(await kept(page)).toBe(1);

  await page.locator('#newBtn').click();
  await page.keyboard.press('Escape');
  expect(await state(page)).toBe('held');

  await page.locator('#newBtn').click();
  await card.getByRole('button', { name: 'Continue paused game' }).click();
  expect(await inner(page)).toBe('counting');
  await page.keyboard.press('p');
  await page.goBack();
  await expect.poll(() => state(page)).toBe('held');

  await page.locator('#newBtn').click();
  await card.getByRole('button', { name: 'Start a new game anyway' }).click();
  await expect.poll(() => state(page)).toBe('ready');
  expect(await page.evaluate(() => SharksTest.game().score)).toBe(0);
  expect(await kept(page)).toBe(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  expect(await state(page)).toBe('ready');
});

test('a game that ends leaves nothing paused, and a kept game that can\'t be read is dropped', async ({ page }) => {
  await openAsGuest(page);
  await start(page);
  await page.keyboard.press('p');
  expect(await kept(page)).toBe(1);
  await page.keyboard.press('p');
  await expect.poll(() => inner(page), { timeout: 6000 }).toBe('playing');
  await page.evaluate(() => {
    const g = SharksTest.game(), E = SharksTest.engine;
    g.ships = 1; g.player.twin = false; g.player.inv = 0;
    g.bullets.push({ x: g.player.x, y: E.SHIP_Y, vx: 0, vy: 1 });
  });
  await expect(page.locator('body')).toHaveAttribute('data-state', 'over', { timeout: 10000 });
  expect(await kept(page)).toBe(0);
  await page.evaluate(() => localStorage.setItem('paused.sharks.guest', JSON.stringify({ state: { v: 1, score: 'lots' }, detail: 'x', at: 1, sent: false })));
  await page.reload();
  await page.waitForLoadState('networkidle');
  expect(await state(page)).toBe('ready');
  await expect.poll(() => kept(page)).toBe(0);
});

test('someone signed in keeps the paused game with their profile, and picks it up from there', async ({ page }) => {
  const calls = [];
  let stored = null;
  await page.route('**/api/paused/sharks', route => {
    const req = route.request();
    calls.push(`${req.method()} ${req.headers()['x-profile-token'] || '-'}`);
    if (req.method() === 'PUT') stored = JSON.parse(req.postData());
    if (req.method() === 'DELETE') stored = null;
    const body = req.method() === 'GET' ? { paused: stored ? { state: stored.state, detail: stored.detail, at: 1 } : null } : { ok: true };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await openAsGuest(page);
  // The page plays as someone signed in from here on (the arcade under test has no sign-in of its own).
  await page.evaluate(() => { ArcadeProfile.token = () => 'test.token'; ArcadeProfile.get = () => ({ id: 'p1', name: 'Ana', token: 'test.token' }); });
  await start(page);
  await score(page);
  await page.keyboard.press('p');
  await expect.poll(() => calls.filter(c => c === 'PUT test.token').length).toBe(1);
  expect(stored.detail).toMatch(/^Paused on stage 1 with [\d,]+ points?$/);
  expect(stored.state.v).toBe(1);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('paused.sharks.pp1')).sent)).toBe(true);
  // It's kept under that person on the device, so a guest there isn't handed it.
  expect(await page.evaluate(() => localStorage.getItem('paused.sharks.guest'))).toBe(null);

  // Another device has nothing kept on it: the arcade hands the game over, and it's a game the page can play on.
  const handed = await page.evaluate(async () => {
    const mine = localStorage.getItem('paused.sharks.pp1');
    localStorage.removeItem('paused.sharks.pp1');
    const found = await ArcadePaused.find('sharks');
    localStorage.setItem('paused.sharks.pp1', mine);
    const g = found && SharksTest.engine.thaw(found.state);
    return g ? { score: g.score, stage: g.stage } : null;
  });
  expect(calls).toContain('GET test.token');
  expect(handed).toEqual({ score: stored.state.score, stage: 1 });

  await page.keyboard.press('p');
  await expect.poll(() => calls.filter(c => c === 'DELETE test.token').length).toBe(1);
  expect(stored).toBe(null);
  // Picked up somewhere else meanwhile: the copy left on this device is dropped, not offered again.
  await page.evaluate(() => localStorage.setItem('paused.sharks.pp1', JSON.stringify({ state: { v: 1 }, detail: '', at: 1, sent: true })));
  expect(await page.evaluate(() => ArcadePaused.find('sharks'))).toBe(null);
  expect(await page.evaluate(() => localStorage.getItem('paused.sharks.pp1'))).toBe(null);
});

test.describe('a phone turned sideways', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the game pauses and asks for the phone to be upright, then counts down when it is', async ({ page }) => {
    await openAsGuest(page);
    await expect(page.locator('#turnMsg')).toBeHidden();
    await page.locator('#stage').tap();
    await expect.poll(() => state(page)).toBe('playing');
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(() => inner(page)).toBe('paused');
    await expect(page.locator('#turnMsg')).toBeVisible();
    await expect(page.locator('#turnMsg')).toHaveText('Turn your device upright to play.');
    // The top bar still works there.
    await expect(page.locator('.ah-back')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('#turnMsg')).toBeHidden();
    await expect.poll(() => inner(page)).toBe('counting');
    await expect.poll(() => inner(page), { timeout: 6000 }).toBe('playing');
  });
});
