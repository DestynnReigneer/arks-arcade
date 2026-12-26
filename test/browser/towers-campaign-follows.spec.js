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
const toCampaign = page => page.locator('[data-mode="campaign"], [data-camp="0"]').first().click();

test('a Campaign goes on from its level on another device, and nothing is erased without asking', async ({ browser }) => {
  test.slow();
  const as = test.info().project.name === 'phone' ? 'kim' : 'alex';
  const one = await device(browser, as);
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
  await two.page.getByRole('button', { name: 'Start over' }).last().click();
  await expect.poll(async () => ((await onArcade(two.page)) || { state: {} }).state.step).toBe(4);
  await again(one.page);
  await toCampaign(one.page);
  await expect(one.page.locator('#continueBtn')).toContainText('9,100');
  // It isn't one of the games in the Continue row: it's on the game's own setup screen.
  expect(await one.page.evaluate(async () => (await (await fetch('/api/continue', { headers: { 'X-Profile-Token': ArcadeProfile.token() } })).json()).games.some(g => g.game.startsWith('towers')))).toBe(false);
  await one.page.locator('#playBtn').click();
  await one.page.getByRole('button', { name: 'Start over' }).last().click();
  await expect.poll(() => onArcade(one.page)).toBe(null);
  await again(three.page);
  await toCampaign(three.page);
  await expect(three.page.locator('#continueBtn')).toBeHidden();
  for (const d of [one, two, three]) await d.ctx.close();
});
