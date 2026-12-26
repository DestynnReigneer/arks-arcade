'use strict';

// Someone signed in goes on with their Tower Defense Campaign on another device, from the level it reached
// (public/towers.js, paused.js). A guest's stays on their device.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const shot = async (page, name) => {
  if (process.env.SEAT_SHOTS) await page.screenshot({ path: path.join(process.env.SEAT_SHOTS, `${test.info().project.name}-${name}.png`) });
};
const opened = page => page.waitForFunction(() => typeof ArcadeProfile !== 'undefined' && !!ArcadeProfile.token() && document.body.dataset.screen === 'setup');
async function device(browser, as) {
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: 'fake_as', value: as, url: `http://127.0.0.1:${PORT + 1}` }]);
  const page = await ctx.newPage();
  await quietFonts(page);
  await page.goto('/auth/signin?return=/towers.html');
  await page.waitForURL(u => new URL(u).pathname === '/towers.html');
  await opened(page);
  return { ctx, page };
}
// A Campaign saved on this device only, the way every one was before.
const save = (page, step, score) => page.evaluate(([s, n]) => {
  const who = `p:${ArcadeProfile.get().id}`;
  localStorage.setItem(`towers.campaign:${who}`, JSON.stringify({ step: s, score: n, kills: 9, saved: null, who }));
}, [step, score]);
const onArcade = page => page.evaluate(async () => (await (await fetch('/api/paused/towers-campaign1', { headers: { 'X-Profile-Token': ArcadeProfile.token() } })).json()).paused);
const again = async page => { await page.goto('/towers.html'); await page.waitForURL(u => new URL(u).pathname === '/towers.html'); await opened(page); };
// Nothing left over from another test.
const clean = page => page.evaluate(async () => {
  const h = { 'X-Profile-Token': ArcadeProfile.token() }, at = '/api/paused/towers-campaign1';
  for (let i = 0; i < 6; i++) { const d = await (await fetch(at, { headers: h })).json(); if (!d.paused) break; await fetch(`${at}?stamp=${d.paused.stamp}`, { method: 'DELETE', headers: h }); }
});
const toCampaign = page => page.locator('[data-mode="campaign"], [data-camp="0"]').first().click();

test('a Campaign goes on from its level on another device, and nothing is erased without asking', async ({ browser }) => {
  test.slow();
  const as = test.info().project.name === 'phone' ? 'kim' : 'alex';
  const one = await device(browser, as);
  await clean(one.page);
  await save(one.page, 2, 5200);
  await again(one.page);
  await expect.poll(async () => ((await onArcade(one.page)) || { state: {} }).state.step).toBe(2);

  const two = await device(browser, as);
  await toCampaign(two.page);
  const go = two.page.locator('#continueBtn');
  await expect(go).toBeVisible();
  await expect(go).toContainText('5,200');
  await shot(two.page, 'campaign-follows');

  // A different one on a device that hadn't handed its own over: the profile's opens, and the other waits.
  const three = await device(browser, as);
  await save(three.page, 4, 9100);
  await again(three.page);
  await toCampaign(three.page);
  await expect(three.page.locator('#continueBtn')).toContainText('5,200');
  // Started over on the second device, after asking: that one is gone everywhere, and the one that waited is next.
  await two.page.locator('#playBtn').click();
  await two.page.locator('.ab-confirm').getByRole('button', { name: 'Start over' }).click();
  await expect.poll(async () => ((await onArcade(two.page)) || { state: {} }).state.step).toBe(4);
  await again(one.page);
  await toCampaign(one.page);
  await expect(one.page.locator('#continueBtn')).toContainText('9,100');
  // It isn't one of the games in the Continue row: it's on the game's own setup screen.
  expect(await one.page.evaluate(async () => (await (await fetch('/api/continue', { headers: { 'X-Profile-Token': ArcadeProfile.token() } })).json()).games.some(g => g.game.startsWith('towers')))).toBe(false);
  await one.page.locator('#playBtn').click();
  await one.page.locator('.ab-confirm').getByRole('button', { name: 'Start over' }).click();
  await expect.poll(() => onArcade(one.page)).toBe(null);
  await again(three.page);
  await toCampaign(three.page);
  await expect(three.page.locator('#continueBtn')).toBeHidden();
  for (const d of [one, two, three]) await d.ctx.close();
});


test('two devices with the same Campaign: only one goes on with it, the one further along is kept, and Start over is once', async ({ browser }) => {
  test.slow();
  const as = test.info().project.name === 'phone' ? 'kim' : 'alex';
  const one = await device(browser, as);
  await clean(one.page);
  const runId = `runtest${as}`;
  const camp = n => ({ step: n, score: n * 1000, kills: 9, saved: null });
  // Kept on the arcade at level 3, the way a page does it.
  const put = (page, step, stamp, replaces) => page.evaluate(async ([s, st, r, rec, run]) => (await (await fetch('/api/paused/towers-campaign1', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() },
    body: JSON.stringify({ state: { ...rec, who: `p:${ArcadeProfile.get().id}`, id: run }, stamp: st, replaces: r, run, far: s }) })).json()).kept, [step, stamp, replaces, camp(step), runId]);
  const count = page => page.evaluate(async () => { const d = await (await fetch('/api/paused/towers-campaign1', { headers: { 'X-Profile-Token': ArcadeProfile.token() } })).json(); return (d.paused ? 1 : 0) + d.waiting; });
  expect(await put(one.page, 2, `camplevel3${as}`, [])).toBe(true);
  const two = await device(browser, as);
  for (const d of [one, two]) { await again(d.page); await toCampaign(d.page); await expect(d.page.locator('#continueBtn')).toContainText('level 3'); }
  // Both press Continue at level 3: the second one to do it has it, and the first hears so when it keeps it again.
  await one.page.locator('#continueBtn').click();
  await expect.poll(() => one.page.evaluate(() => TowersTest.state().screen)).toBe('play');
  await expect.poll(async () => (await onArcade(one.page)).stamp).not.toBe(`camplevel3${as}`);
  // An old setup screen: what it shows is from before the other device got to level 5.
  await one.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  const now = (await onArcade(one.page)).stamp;
  expect(await put(one.page, 4, `camplevel5${as}`, [now])).toBe(true);
  await two.page.locator('#continueBtn').click();
  await expect.poll(() => two.page.evaluate(() => { const s = TowersTest.state(); return `${s.screen} ${s.run && s.run.step}`; })).toBe('play 4');
  expect(await count(two.page)).toBe(1);
  expect((await onArcade(two.page)).state.step).toBe(4);
  // Back at the setup on both, and Start over once: nothing is left on either.
  await again(one.page);
  await toCampaign(one.page);
  await expect(one.page.locator('#continueBtn')).toContainText('level 5');
  await one.page.locator('#playBtn').click();
  await one.page.locator('.ab-confirm').getByRole('button', { name: 'Start over' }).click();
  await expect.poll(() => count(one.page)).toBe(0);
  await again(two.page);
  await toCampaign(two.page);
  await expect(two.page.locator('#continueBtn')).toBeHidden();
  expect(await put(two.page, 2, `campold33${as}`, [])).toBe(false);
  for (const d of [one, two]) await d.ctx.close();
});

test('a level that\'s being played for nothing says so after the next wave', async ({ browser }) => {
  test.slow();
  const as = test.info().project.name === 'phone' ? 'kim' : 'alex';
  const one = await device(browser, as), two = await device(browser, as);
  await clean(one.page);
  await save(one.page, 2, 5200);
  await again(one.page);
  await expect.poll(async () => ((await onArcade(one.page)) || { state: {} }).state.step).toBe(2);
  await toCampaign(one.page);
  await one.page.locator('#continueBtn').click();
  await expect.poll(() => one.page.evaluate(() => TowersTest.state().screen)).toBe('play');
  // One wave comes and goes with nobody in it.
  const wave = async page => { const was = await page.evaluate(() => TowersTest.state().wave); await page.evaluate(() => { const g = TowersTest.game(); g.phase = 'build'; g.enemies = []; g.spawnQueue = []; TowersEngine.startWave(g); g.spawnQueue = []; g.enemies = []; }); await expect.poll(() => page.evaluate(() => TowersTest.game() && TowersTest.game().phase !== 'wave' && TowersTest.game().wave)).toBe(was + 1); };
  const asked = () => one.page.waitForResponse(r => /api\/paused\/towers-campaign1$/.test(r.url()) && r.request().method() === 'GET');
  let answer = asked();
  await wave(one.page);
  await answer;
  await one.page.waitForTimeout(300);
  expect(await one.page.evaluate(() => TowersTest.state().screen)).toBe('play');   // (still its own)
  await again(two.page);
  await toCampaign(two.page);
  await two.page.locator('#continueBtn').click();
  await expect.poll(() => two.page.evaluate(() => TowersTest.state().screen)).toBe('play');
  await two.page.waitForTimeout(400);
  await wave(one.page);
  await expect(one.page.locator('#toast')).toHaveText('This game was picked up somewhere else.');
  await expect(one.page.locator('#setup')).toBeVisible();
  await shot(one.page, 'campaign-moved-after-wave');
  // Long enough to read.
  await one.page.waitForTimeout(4500);
  await expect(one.page.locator('#toast')).toBeVisible();
  await expect(one.page.locator('#toast')).toHaveText('This game was picked up somewhere else.');
  // The one that has it plays on, and hears nothing.
  await wave(two.page);
  await two.page.waitForTimeout(500);
  expect(await two.page.evaluate(() => TowersTest.state().screen)).toBe('play');
  await clean(two.page);
  for (const d of [one, two]) await d.ctx.close();
});

test('a Campaign that goes on somewhere else tells the page that was playing it', async ({ browser }) => {
  test.slow();
  const as = test.info().project.name === 'phone' ? 'kim' : 'alex';
  const one = await device(browser, as), two = await device(browser, as);
  await clean(one.page);
  await save(one.page, 2, 5200);
  await again(one.page);
  await expect.poll(async () => ((await onArcade(one.page)) || { state: {} }).state.step).toBe(2);
  await again(two.page);
  for (const d of [one, two]) { await toCampaign(d.page); await expect(d.page.locator('#continueBtn')).toContainText('5,200'); }
  // The first one's Continue is on its way when the second one's gets there: held up, it comes second.
  await one.page.route('**/api/paused/towers-campaign1', async r => { if (r.request().method() === 'PUT') await new Promise(x => setTimeout(x, 2500)); await r.continue(); });
  await one.page.locator('#continueBtn').click();
  await expect.poll(() => one.page.evaluate(() => TowersTest.state().screen)).toBe('play');
  await two.page.locator('#continueBtn').click();
  await expect.poll(() => two.page.evaluate(() => TowersTest.state().screen)).toBe('play');
  await expect(one.page.locator('#toast')).toHaveText('This game was picked up somewhere else.', { timeout: 8000 });
  await expect(one.page.locator('#setup')).toBeVisible();
  await shot(one.page, 'campaign-moved');
  expect(await two.page.evaluate(() => TowersTest.state().screen)).toBe('play');
  await one.page.unroute('**/api/paused/towers-campaign1');
  await again(two.page);
  await toCampaign(two.page);
  await two.page.locator('#playBtn').click();
  await two.page.locator('.ab-confirm').getByRole('button', { name: 'Start over' }).click();
  await expect.poll(() => onArcade(two.page)).toBe(null);
  for (const d of [one, two]) await d.ctx.close();
});
