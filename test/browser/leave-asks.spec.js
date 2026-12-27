'use strict';

// The games that can't be paused and kept for later ask before Back gives up a game in progress
// (ArcadeBack's `asks`, public/topbar.js). The game waits while the question is up; Keep playing carries on
// with the game's usual count and the score as it was, Leave gives the game up with nothing kept, and Back
// with no game in progress just leaves. tv-games.spec.js has the same on a TV, with the TV's own card.
//
// Each game says:
//   begin(page)   starts a game and gets something on the score, leaving the question up (Back pressed in the
//                 page, at a moment the game can't end by itself)
//   facts(page)   the score and whatever else has to stay as it was, and whether the game is waiting
//   counting(page)   true while the game counts down before carrying on
//   resumed(page) waits in the page until the game is moving again, presses Back there and then, and answers the score
//   idle(page)    true on the game's start, with no game in progress
//   early(page)   a moment after Start when there's still nothing to lose, where Back mustn't ask (optional)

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
    resumed: page => page.evaluate(() => new Promise(resolve => {
      const go = () => {
        const s = window.TumblerTest.state();
        if (s.mode !== 'playing') { setTimeout(go, 10); return; }
        document.querySelector('.ah-back').click();
        resolve(s.pops);
      };
      go();
    })),
    counting: page => page.evaluate(() => window.TumblerTest.state().mode === 'resuming'),
    idle: page => page.evaluate(() => document.body.dataset.state === 'ready'),
    score: 1
  },
  {
    name: 'Bucket Drop', path: '/bucketdrop.html',
    // Start, three balls dropped, and the 30-second clock running by itself when Back is pressed.
    begin: async page => {
      await expect(page.locator('.cab-stage canvas')).toHaveCount(1);
      await page.locator('.cab-go').click();
      await page.evaluate(() => {
        const g = CabTest.game;
        CabTest.manual(true); CabTest.tick(3.5);
        for (let i = 0; i < 3; i++) { g.press(); CabTest.step(0.5); }
        CabTest.step(1.5); CabTest.tick(0); CabTest.manual(false);
        document.querySelector('.ah-back').click();
      });
    },
    facts: page => page.evaluate(() => { const g = CabTest.game; return { score: g.score, caught: g.caught, balls: g.left, clock: g.time, waiting: CabTest.state().phase === 'paused', over: !!g.over }; }),
    counting: page => page.evaluate(() => CabTest.state().counting === true),
    resumed: page => page.evaluate(() => new Promise(resolve => {
      const g = CabTest.game, clock = g.time;
      const go = () => {
        // (the clock has moved on, so the game really is going again)
        if (CabTest.state().phase !== 'play' || !(g.time < clock)) { setTimeout(go, 10); return; }
        document.querySelector('.ah-back').click();
        resolve(g.score);
      };
      go();
    })),
    idle: page => page.evaluate(() => CabTest.state().phase === 'idle'),
    // Start pressed and no ball dropped yet: Back is the game's Start again, without a question.
    early: async page => {
      await page.locator('.cab-go').click();
      await page.evaluate(() => { CabTest.manual(true); CabTest.tick(3.5); CabTest.manual(false); });
      expect(await page.evaluate(() => CabTest.state().phase)).toBe('play');
      await page.goBack();
      await expect.poll(() => page.evaluate(() => CabTest.state().phase)).toBe('idle');
      await expect(page.locator('.ab-confirm')).toHaveCount(0);
    }
  },
  {
    name: 'ARKS Racer', path: '/racer.html',
    // Start, the count, and a second of the race with its clock running by itself when Back is pressed.
    begin: async page => {
      await expect(page.locator('.cab-stage canvas')).toHaveCount(1);
      await page.locator('.cab-go').click();
      await page.evaluate(() => {
        CabTest.manual(true); CabTest.tick(3.5); CabTest.step(1); CabTest.tick(0); CabTest.manual(false);
        document.querySelector('.ah-back').click();
      });
    },
    facts: page => page.evaluate(() => { const g = CabTest.game; return { score: g.lap, raced: g.total, clock: g.time, waiting: CabTest.state().phase === 'paused', over: !!g.over }; }),
    counting: page => page.evaluate(() => CabTest.state().counting === true),
    resumed: page => page.evaluate(() => new Promise(resolve => {
      const g = CabTest.game, raced = g.total;
      const go = () => {
        if (CabTest.state().phase !== 'play' || !(g.total > raced)) { setTimeout(go, 10); return; }
        document.querySelector('.ah-back').click();
        resolve(g.lap);
      };
      go();
    })),
    idle: page => page.evaluate(() => CabTest.state().phase === 'idle' && CabTest.state().setup === true),
    // Start pressed and the 3, 2, 1 still counting: the race hasn't begun, so Back is the setup again, without a question.
    early: async page => {
      await page.locator('.cab-go').click();
      await page.evaluate(() => { CabTest.manual(true); CabTest.tick(1); });
      expect(await page.evaluate(() => CabTest.state().phase)).toBe('count');
      await page.goBack();
      await expect.poll(() => page.evaluate(() => CabTest.state().phase)).toBe('idle');
      await expect(page.locator('.ab-confirm')).toHaveCount(0);
      await page.evaluate(() => CabTest.manual(false));
    }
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
    // The game waits while the question is up (Tumbler Rumble's dial, Bucket Drop's 30-second clock, the Racer's race).
    const was = await G.facts(page);
    expect(was.waiting).toBe(true);
    expect(was.over).toBe(false);
    if (G.score != null) expect(was.score).toBe(G.score);
    await page.waitForTimeout(1200);
    expect(await G.facts(page)).toEqual(was);
    // Every key is the card's while it's up. P and a letter do nothing: the game stays where it is under the card.
    // Tab and the arrows move between the two answers.
    await page.keyboard.press('p');
    await page.keyboard.press('x');
    await page.waitForTimeout(300);
    await expect(card).toBeVisible();
    expect(await G.facts(page)).toEqual(was);
    expect(await G.counting(page)).toBe(false);
    await page.keyboard.press('Tab');
    await expect(card.getByRole('button', { name: 'Leave' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(card.getByRole('button', { name: 'Keep playing' })).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(card.getByRole('button', { name: 'Keep playing' })).toBeFocused();

    // Keep playing: the usual count, and the game is where it was.
    // Space presses Keep playing, the button with the focus: the card goes and there is one countdown.
    await page.keyboard.press(' ');
    await expect(card).toHaveCount(0);
    expect(await G.counting(page)).toBe(true);
    expect(await G.facts(page)).toEqual(Object.assign({}, was, { waiting: false }));
    expect(new URL(page.url()).pathname).toBe(G.path);
    // After the count the game is going again with the score it had. Back there asks again.
    expect(await G.resumed(page)).toBe(was.score);
    await expect(card).toBeVisible();
    expect((await G.facts(page)).waiting).toBe(true);
    // (a second Back while the question is up is the same as Keep playing; this is the device's own Back)
    await page.goBack();
    await expect(card).toHaveCount(0);
    expect(await G.counting(page)).toBe(true);
    // Back during the count asks too, and Leave gives the game up. Nothing is kept for later.
    await page.goBack();
    await expect(card).toBeVisible();
    expect(await G.counting(page)).toBe(false);
    await card.getByRole('button', { name: 'Leave' }).click();
    await expect(card).toHaveCount(0);
    await expect.poll(() => G.idle(page)).toBe(true);
    expect(new URL(page.url()).pathname).toBe(G.path);
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.')).length)).toBe(0);
    await expect(page.locator('#continueBtn')).toHaveCount(0);

    // With no game in progress Back doesn't ask: it leaves for the arcade.
    if (G.early) await G.early(page);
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

// A question a game asks by itself (Resign, Start over): Back is its safe answer in the game and on its menu.
test('Back with a game\'s own question up is the safe answer, in a game and on a menu', async ({ page, isMobile }) => {
  test.setTimeout(120000);
  await quietFonts(page);
  await page.addInitScript(() => localStorage.setItem('arcade.profile', JSON.stringify({ guest: true, name: 'Guest 7', avatar: 'shiba:2' })));
  await page.goto('/trophies.html');
  await openPage(page, '/chess.html');
  if (await page.locator('.tut-x').isVisible().catch(() => false)) await page.locator('.tut-x').click();
  const card = page.locator('.ab-confirm');
  // On the setup page nothing of the game's own is in the browser's history.
  const asked = () => page.evaluate(() => { window.said = null; ArcadeBack.ask('Start over?', { yes: 'Start over', no: 'Keep it' }).then(ok => { window.said = ok; }); });
  await asked();
  await expect(card).toHaveCount(1);
  await page.evaluate(() => history.back());
  await expect(card).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.said)).toBe(false);
  // Two at once: Back answers the one on top, then the other.
  await asked();
  await asked();
  await expect(card).toHaveCount(2);
  await page.evaluate(() => history.back());
  await expect(card).toHaveCount(1);
  await page.waitForTimeout(250);
  await page.evaluate(() => history.back());
  await expect(card).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/chess.html');
  await asked();
  await card.getByRole('button', { name: 'Start over' }).click();
  await expect.poll(() => page.evaluate(() => window.said)).toBe(true);
  // In a game: the game stays, and the Back after that is the setup page.
  await page.locator('#goBtn').click();
  await expect(page.locator('#resignBtn')).toBeVisible();
  await page.waitForTimeout(500);
  for (let i = 0; i < 2; i++) {
    await page.locator('#resignBtn').click();
    await expect(card).toHaveCount(1);
    await page.evaluate(() => history.back());
    await expect(card).toHaveCount(0);
    await page.waitForTimeout(500);
    await expect(page.locator('#resignBtn')).toBeVisible();
    await expect(page.locator('#goBtn')).toBeHidden();
  }
  // The game goes to its setup page by itself with a question up (the host ended it): Back is still the answer.
  await asked();
  await page.evaluate(() => document.getElementById('quitBtn').click());
  await expect(card).toHaveCount(1);
  await expect(page.locator('#goBtn')).toBeVisible();
  await page.waitForTimeout(700);
  await page.evaluate(() => history.back());
  await expect(card).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/chess.html');
  await page.waitForTimeout(500);
  await page.locator('#goBtn').click();
  await expect(page.locator('#resignBtn')).toBeVisible();
  await page.waitForTimeout(500);
  await page.evaluate(() => history.back());
  await expect(page.locator('#goBtn')).toBeVisible();
  await page.waitForTimeout(500);
  await page.evaluate(() => history.back());
  await page.waitForURL('**/trophies.html');
});

test('Back the moment a game ends under a question still only answers the question', async ({ page }) => {
  await quietFonts(page);
  await page.addInitScript(() => localStorage.setItem('arcade.profile', JSON.stringify({ guest: true, name: 'Guest 7', avatar: 'shiba:2' })));
  await page.goto('/trophies.html');
  await openPage(page, '/chess.html');
  if (await page.locator('.tut-x').isVisible().catch(() => false)) await page.locator('.tut-x').click();
  for (let i = 0; i < 3; i++) {
    await page.locator('#goBtn').click();
    await expect(page.locator('#resignBtn')).toBeVisible();
    await page.waitForTimeout(500);
    // The question is up, the game goes back to its setup page by itself, and Back comes right after its step is off.
    await page.evaluate(() => {
      window.said = null;
      ArcadeBack.ask('Start over?', { yes: 'Start over', no: 'Keep it' }).then(ok => { window.said = ok; });
      addEventListener('popstate', () => setTimeout(() => history.back(), 0), { once: true });
      document.getElementById('quitBtn').click();
    });
    await expect.poll(() => page.evaluate(() => window.said)).toBe(false);
    await expect(page.locator('.ab-confirm')).toHaveCount(0);
    await expect(page.locator('#goBtn')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/chess.html');
    await page.waitForTimeout(500);
  }
});
