'use strict';

// A paused game in the games that got one after Snake, Block Drop and Brick Breaker (pause-games.spec.js has
// those three, sharks-pause.spec.js has Space Sharks). The rule is the same in each: Back, a reload or the page
// closing pauses the game and keeps it, it waits on the start screen behind Continue and New game, picking it up
// counts 3, 2, 1 first and carries on exactly where it stopped, and New game asks before it's erased.
//
// Each game says how to get a game going and what "exactly where it stopped" is made of:
//   play(page)    plays until there is something worth keeping, and leaves the game unable to end meanwhile
//   facts(page)   the score and whatever else has to come back the same (a level, lives, a position, a timer)
//   inner(page)   the page's own word for where it is: ready | held | counting | playing | paused | over
//   live          what the page calls itself (body[data-state]) while a game is going
//   pause, go     the game's own pause and carrying on (P, unless the game says otherwise)
//   moved(page, before)   waits until the game has moved on after the count, and leaves it unable to end

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const state = page => page.evaluate(() => document.body.dataset.state);
const pressP = page => page.keyboard.press('p');

// Tumbler Rumble: taps the moment the light is on the lock, through the page's own handlers and timed inside the
// page, so the browser's round trips don't matter. It stops the run with the page's own pause right after the
// last tap, because a lock nobody taps ends the run a moment later.
const popLocks = (page, n, stop = true) => page.evaluate(([n, stop]) => new Promise(resolve => {
  let left = n;
  const go = () => {
    if (window.TumblerPaused.mode() !== 'playing') { requestAnimationFrame(go); return; }
    const ms = window.TumblerPaused.msToNextPin();
    if (ms > 3) { setTimeout(go, Math.min(ms - 2, 40)); return; }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    if (--left > 0) { setTimeout(go, 70); return; }
    if (stop) window.TumblerPaused.pause();
    resolve();
  };
  go();
}), [n, stop]);

const GAMES = [
  {
    name: 'Dino Dash', path: '/dino.html', id: 'dino', title: 'Dino Dash', live: 'running',
    stage: '.dino-stage', msg: '#stageMsg',
    inner: page => page.evaluate(() => DinoTest.state()),
    start: page => page.keyboard.press(' '),
    // (Nothing to trip on while it runs up some points; then a bird and a cactus put where they can be found again,
    // far enough off that neither arrives before Back does.)
    play: async page => {
      await page.evaluate(() => { window.clearing = setInterval(() => { DinoTest.game().obstacles.length = 0; DinoTest.game().nextGap = 5000; }, 4); });
      await expect.poll(() => page.evaluate(() => DinoTest.score()), { timeout: 30000 }).toBeGreaterThan(8);
      await page.evaluate(() => {
        clearInterval(window.clearing);
        const g = DinoTest.game();
        g.obstacles = [{ kind: 'cactus', scale: 3, x: 700, y: 150 - 54, w: 30, h: 54 }, { kind: 'bird', x: 780, y: 150 - 52, w: 36, h: 16 }];
        g.nextGap = 1900;
      });
    },
    facts: page => page.evaluate(() => {
      const g = DinoTest.game();
      return { score: DinoTest.score(), dist: g.dist, y: g.y, cactus: g.obstacles[0] && g.obstacles[0].x, bird: g.obstacles[1] && g.obstacles[1].x, nextGap: g.nextGap, time: g.time };
    }),
    // What can't be a run: a score nobody could reach, a cactus of no real size, a dino under the ground.
    bad: [{ v: 1, dist: 'lots' }, { v: 2 }, null, 'x'],
    tamper: f => [{ ...f, dist: 1e12 }, { ...f, y: 40 }, { ...f, obstacles: [{ kind: 'cactus', x: 100, scale: 40 }] }, { ...f, lastMilestone: 1e6 }],
    thaw: (page, d) => page.evaluate(x => DinoTest.thaw(x) !== null, d),
    freeze: page => page.evaluate(() => DinoTest.freeze())
  },
  {
    name: 'Tumbler Rumble', path: '/tumbler.html', id: 'tumbler', title: 'Tumbler Rumble', live: 'playing',
    stage: '#stage', msg: '#msg',
    inner: page => page.evaluate(() => ({ idle: 'ready', resuming: 'counting' })[TumblerPaused.mode()] || TumblerPaused.mode()),
    start: page => page.keyboard.press(' '),
    play: async page => {
      await expect.poll(() => page.evaluate(() => !!window.TumblerTest)).toBe(true);
      await popLocks(page, 3);
    },
    pause: page => page.evaluate(() => TumblerPaused.pause()),
    go: page => page.keyboard.press(' '),
    // (The light is turning again once the run's clock has moved; then the page's own pause, before the light
    // can slide past the lock.)
    moved: (page, before) => page.evaluate(t => new Promise(resolve => {
      const look = () => {
        if (TumblerPaused.mode() === 'playing' && TumblerPaused.facts().t > t + 30) { TumblerPaused.pause(); resolve(); return; }
        requestAnimationFrame(look);
      };
      look();
    }), before.t),
    facts: page => page.evaluate(() => TumblerPaused.facts()),
    bad: [{ v: 1, taps: 'lots' }, { v: 2 }, null, 'x'],
    // A run that isn't the arcade's, a clock long after the light slid past the lock, a tap during the 3, 2, 1.
    tamper: f => [{ ...f, seed: f.seed ^ 1 }, { ...f, t: f.t + 600000 }, { ...f, taps: [100] }, { ...f, runId: 'mine' }],
    thaw: (page, d) => page.evaluate(x => TumblerEngine.thaw(x) !== null, d),
    freeze: page => page.evaluate(() => TumblerPaused.freeze())
  }
];

for (const G of GAMES) {
  const pause = G.pause || pressP, go = G.go || pressP;
  const kept = page => page.evaluate(id => Object.keys(localStorage).filter(k => k.startsWith(`paused.${id}.`)).length, G.id);
  const msg = page => page.locator(G.msg);

  async function open(page) {
    await quietFonts(page);
    await openPage(page, '/');
    await openPage(page, G.path);
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
  }
  async function play(page) {
    await expect(async () => {
      await G.start(page);
      await expect.poll(() => state(page), { timeout: 1500 }).toBe(G.live);
    }).toPass({ timeout: 10000 });
    await G.play(page);
  }

  test(`${G.name}: Back pauses the game and keeps it, and Continue counts down and carries on where it was`, async ({ page }) => {
    test.setTimeout(90000);
    const problems = watchProblems(page);
    await open(page);
    await expect(page.locator('#continueBtn')).toBeHidden();
    await play(page);
    await page.goBack();
    await expect.poll(() => state(page)).toBe('held');
    expect(new URL(page.url()).pathname).toBe(G.path);
    const before = await G.facts(page);
    expect(before.score).toBeGreaterThan(0);
    await expect(msg(page)).toContainText(G.title);
    if (G.line) await expect(msg(page)).toContainText(G.line);
    await expect(page.locator('#continueBtn')).toBeVisible();
    await expect(page.locator('#newBtn')).toBeVisible();
    // How to play stays shut unless it's asked for.
    await expect(page.locator('.tut-overlay:not([hidden])')).toHaveCount(0);
    expect(await kept(page)).toBe(1);
    // Nothing moves while it waits.
    await page.waitForTimeout(500);
    expect(await G.facts(page)).toEqual(before);

    // Continue: the kept copy goes, a 3, 2, 1 shows at the top of the game, and only then does it move.
    await page.locator('#continueBtn').click();
    expect(await G.inner(page)).toBe('counting');
    expect(await kept(page)).toBe(0);
    await expect(page.locator(`${G.stage} .paused-count`)).toBeVisible();
    await expect(msg(page)).toBeHidden();
    expect(await G.facts(page)).toEqual(before);
    if (G.moved) {
      await G.moved(page, before);
      const after = await G.facts(page);
      expect(after.t).toBeGreaterThan(before.t);
      expect(after.score).toBe(before.score);
    } else {
      await expect.poll(() => G.inner(page), { timeout: 20000 }).toBe('playing');
      await expect.poll(async () => (await G.facts(page)).score, { timeout: 20000 }).toBeGreaterThanOrEqual(before.score);
    }
    await expect(page.locator('.paused-count')).toHaveCount(0);

    // The game's own pause keeps it too, and pausing during the count stops the count.
    await pause(page);
    expect(await G.inner(page)).toBe('paused');
    expect(await kept(page)).toBe(1);
    await go(page);
    expect(await G.inner(page)).toBe('counting');
    await pause(page);
    expect(await G.inner(page)).toBe('paused');
    await expect(page.locator('.paused-count')).toHaveCount(0);
    expect(await kept(page)).toBe(1);

    // From the start screen with a paused game, Back leaves for the arcade and the game is still kept.
    await page.goBack();
    await expect.poll(() => state(page)).toBe('held');
    await page.goBack();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/');
    expect(await kept(page)).toBe(1);
    expect(problems, problems.join('\n')).toEqual([]);
  });

  test(`${G.name}: a reload comes back to the same game, New game asks before it is erased, and it is only its owner's`, async ({ page }) => {
    test.setTimeout(90000);
    await open(page);
    await play(page);
    await pause(page);
    expect(await G.inner(page)).toBe('paused');
    const before = await G.facts(page);
    const frozen = await G.freeze(page);
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect.poll(() => state(page)).toBe('held');
    expect(await G.facts(page)).toEqual(before);

    const card = page.locator('.ab-confirm');
    await page.locator('#newBtn').click();
    await expect(card).toContainText('You have a paused game. Starting a new game will erase it.');
    await expect(card.getByRole('button')).toHaveText(['Continue paused game', 'Start a new game anyway', 'Cancel']);
    await card.getByRole('button', { name: 'Cancel' }).click();
    expect(await state(page)).toBe('held');
    expect(await kept(page)).toBe(1);
    // Continue paused game is the same as Continue.
    await page.locator('#newBtn').click();
    await card.getByRole('button', { name: 'Continue paused game' }).click();
    expect(await G.inner(page)).toBe('counting');
    expect(await kept(page)).toBe(0);
    await pause(page);
    expect(await kept(page)).toBe(1);
    await page.goBack();
    await expect.poll(() => state(page)).toBe('held');

    // Someone else on the same device isn't handed it: under another guest's name the start screen is a fresh
    // one, and under the first name the game is back.
    const me = await page.evaluate(() => ArcadePaused.owner());
    const mine = await page.evaluate(([id, who]) => localStorage.getItem(`paused.${id}.${who}`), [G.id, me]);
    await page.evaluate(([id, who, rec]) => { localStorage.removeItem(`paused.${id}.${who}`); localStorage.setItem(`paused.${id}.g:somebody else`, rec); }, [G.id, me, mine]);
    await page.reload();
    await page.waitForLoadState('networkidle');
    expect(await G.inner(page)).toBe('ready');
    await expect(page.locator('#continueBtn')).toBeHidden();
    await page.evaluate(([id, who, rec]) => { localStorage.removeItem(`paused.${id}.g:somebody else`); localStorage.setItem(`paused.${id}.${who}`, rec); }, [G.id, me, mine]);
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect.poll(() => state(page)).toBe('held');

    await page.locator('#newBtn').click();
    await card.getByRole('button', { name: 'Start a new game anyway' }).click();
    await expect.poll(() => G.inner(page)).toBe('ready');
    expect(await kept(page)).toBe(0);
    await expect(page.locator('#continueBtn')).toBeHidden();

    // What was frozen reads back, and what couldn't be a game doesn't.
    expect(await G.thaw(page, frozen)).toBe(true);
    for (const junk of [...G.bad, ...G.tamper(frozen)]) expect(await G.thaw(page, junk), JSON.stringify(junk).slice(0, 120)).toBe(false);
    // A kept game that can't be read is dropped, and the start screen is a fresh one.
    await page.evaluate(([id, state]) => localStorage.setItem(`paused.${id}.${ArcadePaused.owner()}`, JSON.stringify({ state, detail: 'x', at: Date.now(), stamp: 'aaaaaaaa', sent: false })), [G.id, G.tamper(frozen)[0]]);
    await page.reload();
    await page.waitForLoadState('networkidle');
    expect(await G.inner(page)).toBe('ready');
    await expect.poll(() => kept(page)).toBe(0);
  });
}

test('Tumbler Rumble: Back during the 3, 2, 1 keeps the run, the big button carries on, and a run the arcade no longer has is let go', async ({ page }) => {
  test.setTimeout(60000);
  await quietFonts(page);
  await openPage(page, '/');
  await openPage(page, '/tumbler.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
  const kept = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.tumbler.')).length);
  await expect(async () => {
    await page.keyboard.press(' ');
    await expect.poll(() => state(page), { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });
  // Nothing can end a run during its first three seconds, so Back lands on a run that's really going.
  await page.goBack();
  await expect.poll(() => state(page)).toBe('held');
  expect(new URL(page.url()).pathname).toBe('/tumbler.html');
  expect(await kept()).toBe(1);
  const before = await page.evaluate(() => TumblerPaused.facts());
  expect(before.t).toBeLessThan(3000);
  await expect(page.locator('#popBtn')).toHaveText('GO ON');
  await page.locator('#popBtn').dispatchEvent('pointerdown', { bubbles: true, button: 0 });
  expect(await page.evaluate(() => TumblerPaused.mode())).toBe('resuming');
  await expect(page.locator('#stage .paused-count')).toBeVisible();
  // The button counts along with the ring, and can't be pressed meanwhile.
  await expect(page.locator('#popBtn')).toHaveText(/^[123]$/);
  await expect(page.locator('#popBtn')).toBeDisabled();
  expect((await page.evaluate(() => TumblerPaused.facts())).t).toBe(before.t);
  await page.evaluate(() => TumblerPaused.pause());
  const frozen = await page.evaluate(() => TumblerPaused.freeze());

  // The same run under an id the arcade never handed out: it shows for a moment, the arcade says it has no such
  // run, and the start is a fresh one with nothing kept.
  await page.evaluate(f => {
    const k = Object.keys(localStorage).find(x => x.startsWith('paused.tumbler.'));
    const rec = JSON.parse(localStorage.getItem(k));
    rec.state = { ...f, runId: 'ab'.repeat(16) };
    localStorage.setItem(k, JSON.stringify(rec));
  }, frozen);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => page.evaluate(() => TumblerPaused.mode())).toBe('idle');
  await expect.poll(kept).toBe(0);
  await expect(page.locator('#continueBtn')).toBeHidden();
});

test('Tumbler Rumble: a run picked up after a reload is still the arcade\'s run, and its score is saved', async ({ page }) => {
  test.setTimeout(60000);
  const problems = watchProblems(page);
  await quietFonts(page);
  await openPage(page, '/');
  await openPage(page, '/tumbler.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
  await expect(async () => {
    await page.keyboard.press(' ');
    await expect.poll(() => state(page), { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });
  await popLocks(page, 3);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => state(page)).toBe('held');
  await expect(page.locator('#hudPops')).toHaveText('3');
  // Continue, one more lock after the count, and then nobody taps: the light slides past and the run ends.
  await page.locator('#continueBtn').click();
  await popLocks(page, 1, false);
  const card = page.locator('.ew-card');
  await expect(card).toBeVisible({ timeout: 15000 });
  // The arcade played the taps back itself, the ones from before the reload included.
  await expect(card.locator('.ew-score')).toHaveText('4');
  await expect(card.locator('.ew-detail')).toContainText('popped 4 locks in a row');
  const guest = await page.evaluate(() => ArcadeProfile.name());
  await expect(card.locator('.ew-saved')).toContainText(`Saved as ${guest} · #`);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.tumbler.')).length)).toBe(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

// The paused entry and the 3, 2, 1 ring have to be whole on a phone, upright and turned sideways. Each size also
// leaves a picture behind when PAUSED_SHOTS names a folder, for a person to look at.
const SIZES = [['upright', { width: 390, height: 844 }], ['sideways', { width: 844, height: 390 }]];
for (const G of GAMES) {
  for (const [label, viewport] of SIZES) {
    test(`${G.name} on a phone ${label}: the paused entry and the countdown are whole on the screen`, async ({ browser }, info) => {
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
      await expect(async () => {
        await G.start(page);
        await expect.poll(() => state(page), { timeout: 1500 }).toBe(G.live);
      }).toPass({ timeout: 10000 });
      await G.play(page);
      await page.goBack();
      await expect.poll(() => state(page)).toBe('held');
      const inside = async sel => {
        const el = page.locator(sel).first();
        await expect(el).toBeVisible();
        const [box, stage] = [await el.boundingBox(), await page.locator(G.stage).boundingBox()];
        expect(box.x, sel).toBeGreaterThanOrEqual(stage.x - 0.5);
        expect(box.y, sel).toBeGreaterThanOrEqual(stage.y - 0.5);
        expect(box.x + box.width, sel).toBeLessThanOrEqual(stage.x + stage.width + 0.5);
        expect(box.y + box.height, sel).toBeLessThanOrEqual(stage.y + stage.height + 0.5);
        expect(box.x + box.width, sel).toBeLessThanOrEqual(viewport.width);
        // (A game whose own stage is taller than a sideways phone has its middle in view instead.)
        if (stage.y + stage.height <= viewport.height) expect(box.y + box.height, sel).toBeLessThanOrEqual(viewport.height);
      };
      await page.locator('#continueBtn').evaluate(el => el.scrollIntoView({ block: 'center' }));
      await inside('#continueBtn');
      await inside('#newBtn');
      const shot = async name => { if (process.env.PAUSED_SHOTS) await page.screenshot({ path: `${process.env.PAUSED_SHOTS}/${G.id}-${label}-${name}.png` }); };
      await shot('entry');
      await page.locator('#continueBtn').click();
      await inside('.paused-count');
      await shot('count');
      await ctx.close();
    });
  }
}
