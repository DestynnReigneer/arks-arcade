'use strict';

// The games that can't be paused and kept for later ask before Back gives up a game in progress
// (ArcadeBack's `asks`, public/topbar.js). The game waits while the question is up; Keep playing carries on
// with the game's usual count and the score as it was, Leave gives the game up with nothing kept, and Back
// with no game in progress just leaves. tv-games.spec.js has the same on a TV, with the TV's own card.
//
// Each game says:
//   begin(page)   starts a game and gets something on the score, leaving the question up (Back pressed in the
//                 page, at a moment the game can't end by itself)
//   facts(page)   the score, and whether the game is waiting
//   going(page)   true once the game is moving again
//   idle(page)    true on the game's start, with no game in progress

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const QUESTION = 'Leave this game? You\'ll lose your progress.';

const GAMES = [
  {
    name: 'Tumbler Rumble', path: '/tumbler.html',
    // One lock popped, and Back pressed the moment it pops (the next lock would end the run if nobody tapped it).
    begin: async (page, isMobile) => {
      await expect(async () => {
        if (isMobile) await page.locator('#popBtn').tap();
        else await page.keyboard.press('Space');
        await expect.poll(() => page.evaluate(() => !!window.TumblerTest), { timeout: 1500 }).toBe(true);
      }).toPass({ timeout: 10000 });
      await page.evaluate(() => new Promise(resolve => {
        const go = () => {
          const ms = window.TumblerTest.msToNextPin();
          if (ms > 3) { setTimeout(go, Math.min(ms - 2, 40)); return; }
          window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
          document.querySelector('.ah-back').click();
          resolve();
        };
        go();
      }));
    },
    facts: page => page.evaluate(() => { const s = window.TumblerTest.state(); return { score: s.pops, waiting: s.mode === 'paused', over: s.over }; }),
    going: page => page.evaluate(() => window.TumblerTest.state().mode === 'playing'),
    counting: page => page.evaluate(() => window.TumblerTest.state().mode === 'resuming'),
    idle: page => page.evaluate(() => document.body.dataset.state === 'ready'),
    score: 1
  }
];

for (const G of GAMES) {
  test(`${G.name}: Back in the middle of a game asks first, Keep playing carries on, and Leave gives the game up`, async ({ page, isMobile }) => {
    test.setTimeout(90000);
    await quietFonts(page);
    const problems = watchProblems(page);
    await openPage(page, '/');
    await openPage(page, G.path);
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);

    await G.begin(page, isMobile);
    const card = page.locator('.ab-confirm');
    await expect(card).toBeVisible();
    await expect(card.locator('h2')).toHaveText(QUESTION);
    await expect(card.getByRole('button')).toHaveText(['Keep playing', 'Leave']);
    await expect(card.getByRole('button', { name: 'Keep playing' })).toBeFocused();
    // The game waits while the question is up.
    expect(await G.facts(page)).toEqual({ score: G.score, waiting: true, over: false });
    await page.waitForTimeout(1200);
    expect(await G.facts(page)).toEqual({ score: G.score, waiting: true, over: false });

    // Keep playing: the usual count, and the game is where it was.
    await card.getByRole('button', { name: 'Keep playing' }).click();
    await expect(card).toHaveCount(0);
    expect(await G.counting(page)).toBe(true);
    expect((await G.facts(page)).score).toBe(G.score);
    expect(new URL(page.url()).pathname).toBe(G.path);

    // Back again, with the device's own Back this time, during the count: it asks again, and Leave gives the
    // game up. Nothing is kept for later.
    await page.goBack();
    await expect(card).toBeVisible();
    expect((await G.facts(page)).waiting).toBe(true);
    // (a second Back while the question is up is the same as Keep playing)
    await page.goBack();
    await expect(card).toHaveCount(0);
    expect(await G.counting(page)).toBe(true);
    await page.goBack();
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'Leave' }).click();
    await expect(card).toHaveCount(0);
    await expect.poll(() => G.idle(page)).toBe(true);
    expect(new URL(page.url()).pathname).toBe(G.path);
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.')).length)).toBe(0);
    await expect(page.locator('#continueBtn')).toHaveCount(0);

    // With no game in progress Back doesn't ask: it leaves for the arcade.
    await page.goBack();
    await page.waitForURL(u => new URL(u).pathname === '/');
    await expect(card).toHaveCount(0);
    expect(problems).toEqual([]);
  });
}

// The question on a phone, upright and turned sideways: both answers are whole on the screen.
const SIZES = [['upright', { width: 390, height: 844 }], ['sideways', { width: 844, height: 390 }]];
for (const G of GAMES) {
  for (const [label, viewport] of SIZES) {
    test(`${G.name} on a phone ${label}: the question and both answers are whole on the screen`, async ({ browser }, info) => {
      test.skip(info.project.name !== 'phone', 'one project is enough: the sizes are set here');
      test.setTimeout(90000);
      const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true, baseURL: info.project.use.baseURL });
      const page = await ctx.newPage();
      await quietFonts(page);
      await openPage(page, '/');
      await openPage(page, G.path);
      await page.getByRole('button', { name: /Play as a guest/ }).click();
      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
      await G.begin(page, true);
      const card = page.locator('.ab-confirm');
      await expect(card.locator('h2')).toHaveText(QUESTION);
      for (const name of ['Keep playing', 'Leave']) {
        const box = await card.getByRole('button', { name }).boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      }
      if (process.env.LEAVE_SHOTS) await page.screenshot({ path: `${process.env.LEAVE_SHOTS}/leave-${G.path.slice(1, -5)}-${label}.png` });
      await ctx.close();
    });
  }
}
