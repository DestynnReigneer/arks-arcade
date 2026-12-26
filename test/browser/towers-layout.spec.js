'use strict';

// Tower Defense with no scrolling: on a computer the tower panel sits beside the
// map, and on a phone it stays under it, with the whole game on the screen. The
// map is wide on a computer and turned to stand tall on an upright phone.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

for (const [label, viewport, beside] of [['a laptop', { width: 1440, height: 900 }, true], ['a phone', { width: 390, height: 844 }, false]]) {
  test(`Tower Defense fits ${label} with the towers ${beside ? 'beside' : 'under'} the map`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    await quietFonts(page);
    const problems = watchProblems(page);
    await openPage(page, '/towers.html');
    const guest = page.getByRole('button', { name: /Play as a guest/ });
    if (await guest.isVisible().catch(() => false)) {
      await guest.click();
      await page.getByRole('button', { name: 'Play', exact: true }).click();
    }
    const close = page.locator('.tut-x');
    if (await close.isVisible().catch(() => false)) await close.click();
    await page.locator('#playBtn').click();
    await page.locator('#waveBtn').click();
    await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
    const stage = await page.locator('#stage').boundingBox();
    const info = await page.locator('#buildBar').boundingBox();
    if (beside) {
      expect(info.x).toBeGreaterThan(stage.x + stage.width);
      expect(stage.y + stage.height).toBeLessThanOrEqual(viewport.height);
      expect(stage.width).toBeGreaterThan(viewport.width * 0.55);
      expect(stage.width).toBeGreaterThan(stage.height);
      const overflow = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      expect(overflow).toBeLessThanOrEqual(1);
    } else {
      expect(info.y).toBeGreaterThan(stage.y + stage.height - 1);
      expect(info.x).toBeLessThan(stage.x + 60);
      expect(stage.height).toBeGreaterThan(stage.width);
    }
    expect(problems, problems.join('\n')).toEqual([]);
    await ctx.close();
  });
}

// ---- the setup with a saved Campaign ----------------------------------------------------------------
async function asGuest(page, name) {
  await quietFonts(page);
  await openPage(page, '/towers.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.locator('.apf input').fill(name);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(n => window.TowersTest && (ArcadeKit.boardWho() || {}).name === n, name);
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
}
// Someone else picks up the device.
const become = (page, name) => page.evaluate(n => ArcadeProfile.set({ guest: true, name: n, avatar: 'emoji:👾' }), name);
const step = page => page.evaluate(() => { const s = window.TowersTest.state(); return s.run ? s.run.step : null; });
// Wins the level that's on the screen and goes on to the next, which saves the Campaign.
async function winLevel(page, next) {
  await page.locator('#waveBtn').click();
  await page.evaluate(() => window.TowersTest.win());
  await page.locator('.ew-card').getByRole('button', { name: `Next level: ${next} of 6` }).click({ timeout: 10000 });
  await expect(page.locator('.ew-card')).toBeHidden();
  expect(await step(page)).toBe(next - 1);
}
const reopen = async page => { await page.reload(); await page.waitForFunction(() => window.TowersTest && ArcadeKit.boardWho()); };

test('two people on one device each keep their own Campaign, and neither one\'s Play erases the other\'s', async ({ page }) => {
  test.slow();
  const problems = watchProblems(page);
  await asGuest(page, 'Ann');
  await page.locator('#playBtn').click();
  await winLevel(page, 2);
  await reopen(page);
  await expect(page.locator('#continueBtn')).toContainText('Continue at level 2');

  // Bea has nothing saved, so Play is just Play.
  await become(page, 'Bea');
  await expect(page.locator('#continueBtn')).toBeHidden();
  await expect(page.locator('#playBtn')).toHaveText('▶ Play');
  await page.locator('#playBtn').click();
  await expect(page.locator('.ab-confirm')).toHaveCount(0);
  expect(await step(page)).toBe(0);
  await reopen(page);
  await become(page, 'Ann');
  await expect(page.locator('#continueBtn')).toContainText('Continue at level 2');

  // Bea gets further than Ann. Both are still there, and Start over only erases your own, after asking.
  await become(page, 'Bea');
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('paused.')) localStorage.removeItem(k); });
  await reopen(page);
  await page.locator('#playBtn').click();
  await winLevel(page, 2);
  await winLevel(page, 3);
  await reopen(page);
  await expect(page.locator('#continueBtn')).toContainText('Continue at level 3');
  await page.locator('#playBtn').click();
  await expect(page.locator('.ab-confirm')).toContainText('Start over? Your saved Campaign will be erased.');
  await page.locator('.ab-confirm').getByRole('button', { name: 'Keep it' }).click();

  // Ann plays on, and Bea takes over halfway: Bea's own save stays as it was.
  await become(page, 'Ann');
  await page.locator('#continueBtn').click();
  await become(page, 'Bea');
  await page.locator('#waveBtn').click();
  await page.evaluate(() => window.TowersTest.win());
  await page.locator('.ew-card').getByRole('button', { name: 'Next level: 3 of 6' }).click({ timeout: 10000 });
  await become(page, 'Ann');
  await winLevel(page, 4);
  await reopen(page);
  await expect(page.locator('#continueBtn')).toContainText('Continue at level 4');
  const scores = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith('towers.campaign:')).map(k => [k.split(':').pop(), JSON.parse(localStorage.getItem(k)).step])));
  expect(scores).toEqual({ ann: 3, bea: 2 });

  // A save from before each person had their own is still its owner's, and nobody else's.
  await page.evaluate(() => {
    const mine = Object.keys(localStorage).find(k => /^towers\.campaign:.*:ann$/.test(k));
    localStorage.setItem('towers.campaign', localStorage.getItem(mine));
    localStorage.removeItem(mine);
    localStorage.removeItem(Object.keys(localStorage).find(k => /^towers\.campaign:.*:bea$/.test(k)));
  });
  await reopen(page);
  await expect(page.locator('#continueBtn')).toContainText('Continue at level 4');
  await become(page, 'Bea');
  await expect(page.locator('#continueBtn')).toBeHidden();
  await page.locator('#playBtn').click();
  await reopen(page);
  await become(page, 'Ann');
  await expect(page.locator('#continueBtn')).toContainText('Continue at level 4');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a guest\'s saved Campaign waits 30 days on the device, like a paused game', async ({ browser }) => {
  test.skip(test.info().project.name !== 'phone', 'once is enough');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await asGuest(page, 'Ann');
  await page.locator('#playBtn').click();
  await winLevel(page, 2);
  const saves = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('towers.campaign')).sort());
  const [ann] = await saves();
  expect(await page.evaluate(k => Date.now() - JSON.parse(localStorage.getItem(k)).at < 60000, ann), 'when it was kept is written down').toBe(true);
  // Others who played here: two guests, one from before each person had their own, one whose save says no date, and someone with a profile.
  const aged = days => page.evaluate(([k, d]) => {
    const rec = JSON.parse(localStorage.getItem(k)), at = n => Date.now() - n * 864e5;
    localStorage.setItem(k, JSON.stringify({ ...rec, at: at(d) }));
    localStorage.setItem('towers.campaign2:g:x:cy', JSON.stringify({ ...rec, who: 'g:x:cy', at: at(31) }));
    localStorage.setItem('towers.campaign3:g:x:di', JSON.stringify({ ...rec, who: 'g:x:di', at: at(29) }));
    localStorage.setItem('towers.campaign2', JSON.stringify({ ...rec, who: 'g:x:ed', at: at(31) }));
    localStorage.setItem('towers.campaign:g:x:flo', JSON.stringify({ ...rec, who: 'g:x:flo', at: undefined }));
    localStorage.setItem('towers.campaign:p:12', JSON.stringify({ ...rec, who: 'p:12', at: at(300) }));
  }, [ann, days]);
  await aged(29);
  await reopen(page);
  await expect(page.locator('#continueBtn')).toContainText('Continue at level 2');
  const left = [ann, 'towers.campaign3:g:x:di', 'towers.campaign:g:x:flo', 'towers.campaign:p:12'].sort();
  expect(await saves()).toEqual(left);
  expect(await page.evaluate(() => Date.now() - JSON.parse(localStorage.getItem('towers.campaign:g:x:flo')).at < 60000), 'one with no date starts its 30 days').toBe(true);
  await aged(31);
  await reopen(page);
  await expect(page.locator('#playBtn')).toBeVisible();
  await expect(page.locator('#continueBtn')).toBeHidden();
  expect(await saves()).not.toContain(ann);
  await ctx.close();
});

test('with a saved Campaign, all six levels and both buttons are in sight on the smallest phones', async ({ browser }) => {
  test.skip(test.info().project.name !== 'phone', 'the sizes are set here, so one project is enough');
  const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await asGuest(page, 'Ann');
  // The longest names and a long score, in every campaign.
  await page.evaluate(() => {
    const w = ArcadeKit.boardWho(), who = `g:${w.guestId}:${w.name.toLowerCase()}`;
    for (const n of ['', 2, 3]) localStorage.setItem(`towers.campaign${n}:${who}`, JSON.stringify({ step: 5, score: 1234567, kills: 9, saved: null, who }));
  });
  await reopen(page);
  for (const [width, height] of [[320, 568], [568, 320], [360, 640], [740, 334], [390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    for (const camp of [0, 1, 2]) {
      await page.locator(`#modeSeg [data-camp="${camp}"]`).click();
      await expect(page.locator('#continueBtn')).toContainText('Continue at level 6');
      await page.evaluate(() => scrollTo(0, 0));
      const seen = await page.evaluate(() => {
        const buttons = ['continueBtn', 'playBtn'].map(id => document.getElementById(id).getBoundingClientRect());
        const top = Math.min(...buttons.map(b => b.top));
        return { rows: [...document.querySelectorAll('.td-levels li')].filter(l => l.getBoundingClientRect().bottom <= top + 0.5).length, bottom: Math.max(...buttons.map(b => b.bottom)) - innerHeight, small: Math.min(...buttons.map(b => b.height)) };
      });
      expect(seen.rows, `${width}x${height}, Campaign ${camp + 1}: the levels above the buttons`).toBe(6);
      expect(seen.bottom, `${width}x${height}, Campaign ${camp + 1}: the buttons are on the screen`).toBeLessThanOrEqual(0.5);
      expect(seen.small).toBeGreaterThanOrEqual(36);
    }
    if (process.env.TOWERS_SHOTS) await page.screenshot({ path: `${process.env.TOWERS_SHOTS}/setup-${width}x${height}.png` });
  }
  await ctx.close();
});
