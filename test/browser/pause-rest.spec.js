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
// (The last few milliseconds are waited out without letting go of the page, so a busy machine can't hand the
// timer back late; and a run that ended anyway says so here, where it happened.)
const popLocks = (page, n, stop = true) => page.evaluate(([n, stop]) => new Promise((resolve, reject) => {
  let left = n;
  const go = () => {
    const mode = window.TumblerPaused.mode();
    if (mode === 'over' || mode === 'finishing' || mode === 'idle') { reject(new Error(`the run ended with ${left} of ${n} locks still to pop (${mode})`)); return; }
    if (mode !== 'playing') { requestAnimationFrame(go); return; }
    let ms = window.TumblerPaused.msToNextPin();
    if (ms > 14) { setTimeout(go, Math.min(ms - 12, 40)); return; }
    while (ms > 1) ms = window.TumblerPaused.msToNextPin();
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
    line: f => `Paused with ${f.score.toLocaleString('en-US')} point${f.score === 1 ? '' : 's'}`,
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
    if (G.line) await expect(msg(page).locator('span')).toHaveText(G.line(before));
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

test('Tumbler Rumble: Back during the 3, 2, 1 keeps the run, the big button carries on, and a run the arcade no longer has, or has already ended, is let go', async ({ page }) => {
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
  const mine = await page.evaluate(() => { const k = Object.keys(localStorage).find(x => x.startsWith('paused.tumbler.')); return [k, localStorage.getItem(k)]; });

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

  // The real run again, but it has ended at the arcade meanwhile (finished from another device): the arcade
  // still has it and says it's over, and it's let go the same way.
  // (The arcade only takes a run as ended once its first lock has had time to slide by untapped.)
  await page.evaluate(([k, rec]) => localStorage.setItem(k, rec), mine);
  await expect.poll(() => page.evaluate(async f => {
    const res = await fetch(`/api/tumbler/run/${f.runId}/finish`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ taps: f.taps }) });
    return (await res.json()).finished === true;
  }, frozen), { timeout: 20000, intervals: [1000] }).toBe(true);
  expect(await kept()).toBe(1);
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

// ---- Tower Defense: a level stopped partway --------------------------------------------------------------
// Its start screen is a setup (Campaign or Free Play), so a paused level waits on its own map, behind Continue
// and New game, and New game goes to the setup. The setup has a Continue of its own for a saved Campaign, so the
// paused level's button is #pausedContinueBtn.
const TD = {
  st: page => page.evaluate(() => TowersTest.state()),
  kept: page => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.towers.')).length),
  // Everything that has to come back the same: the score, gold, lives and wave, every tower, where the first
  // monster on the road is and how much health it has, how many are still to come, the level's clock and the speed.
  facts: page => page.evaluate(() => {
    const g = TowersTest.game(), s = TowersTest.state(), e = g.enemies[0];
    return {
      score: g.score, gold: g.gold, lives: g.lives, wave: g.wave, phase: g.phase, time: g.time, speed: s.speed, map: g.map.id, level: g.level,
      towers: g.towers.map(t => [t.type, t.x, t.y, t.level, t.kills].join()), monsters: g.enemies.length, first: e ? [e.id, e.d, e.hp].join() : '',
      toCome: g.spawnQueue.length, run: s.run && s.run.step
    };
  }),
  async open(page, { mode = 'campaign', map = 'snail', level = 'easy' } = {}) {
    await quietFonts(page);
    await openPage(page, '/');
    await page.evaluate(([m, id, lv]) => { localStorage.setItem('towers.mode', m); localStorage.setItem('towers.map', id); localStorage.setItem('towers.level', lv); }, [mode, map, level]);
    await openPage(page, '/towers.html');
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
    await page.waitForFunction(() => window.TowersTest);
  },
  // Play, archers on the squares nearest the way in (with the gold the level starts with, nothing made up),
  // the first wave called, the speed turned up, and on until a monster has been defeated and more are on the road.
  async play(page) {
    await page.locator('#playBtn').click();
    await expect.poll(async () => (await TD.st(page)).screen).toBe('play');
    await page.evaluate(() => {
      const E = TowersEngine, g = TowersTest.game(), way = g.map.squares[0].slice(0, 12), spots = [];
      for (let y = 0; y < E.ROWS; y++) for (let x = 0; x < E.COLS; x++) if (E.canBuild(g, x, y)) spots.push({ x, y, near: Math.min(...way.map(([a, b]) => Math.abs(a - x) + Math.abs(b - y))) });
      spots.sort((p, q) => p.near - q.near);
      for (const sp of spots) { if (g.gold < E.TOWERS.archer.levels[0].cost) break; TowersTest.build('archer', sp.x, sp.y); }
    });
    await page.keyboard.press(' ');
    await page.keyboard.press('+');
    await page.keyboard.press('+');
    await expect.poll(async () => (await TD.st(page)).state).toBe('playing');
    await page.waitForFunction(() => { const g = TowersTest.game(); return g.score > 0 && g.enemies.length > 0; }, null, { timeout: 60000 });
  }
};

test('Tower Defense: Back pauses a Campaign level and keeps it, and Continue counts down and carries on where it was', async ({ page }) => {
  test.setTimeout(120000);
  const problems = watchProblems(page);
  await TD.open(page);
  await expect(page.locator('#pausedContinueBtn')).toBeHidden();
  await TD.play(page);
  await page.goBack();
  await expect.poll(() => state(page)).toBe('held');
  expect(new URL(page.url()).pathname).toBe('/towers.html');
  const before = await TD.facts(page);
  expect(before.score).toBeGreaterThan(0);
  expect(before.towers.length).toBeGreaterThan(1);
  expect(before.first).not.toBe('');
  expect(before.speed).toBe(3);
  // The level waits on its own map, not on the setup.
  expect((await TD.st(page)).screen).toBe('play');
  await expect(page.locator('#setup')).toBeHidden();
  await expect(page.locator('#stageMsg')).toContainText('Tower Defense');
  await expect(page.locator('#stageMsg span')).toHaveText(`Paused on level 1 with ${before.score.toLocaleString('en-US')} point${before.score === 1 ? '' : 's'}`);
  await expect(page.locator('#pausedContinueBtn')).toBeVisible();
  await expect(page.locator('#newBtn')).toBeVisible();
  await expect(page.locator('.tut-overlay:not([hidden])')).toHaveCount(0);
  expect(await TD.kept(page)).toBe(1);
  // Nothing moves while it waits, and the map takes no taps and no keys.
  await page.waitForTimeout(500);
  await page.keyboard.press('1');
  await page.locator('#waveBtn').dispatchEvent('pointerdown');
  expect(await TD.facts(page)).toEqual(before);
  expect((await TD.st(page)).held).toBe(true);

  // Continue: the kept copy goes, a 3, 2, 1 shows at the top of the map, and only then does anything move.
  await page.locator('#pausedContinueBtn').click();
  expect((await TD.st(page)).counting).toBe(true);
  expect(await TD.kept(page)).toBe(0);
  await expect(page.locator('#stage .paused-count')).toBeVisible();
  await expect(page.locator('#stageMsg')).toBeHidden();
  expect(await TD.facts(page)).toEqual(before);
  await expect.poll(async () => (await TD.st(page)).paused, { timeout: 20000 }).toBe(false);
  await expect(page.locator('.paused-count')).toHaveCount(0);
  await page.waitForFunction(t => TowersTest.game().time > t, before.time);
  const after = await TD.facts(page);
  expect(after.score).toBeGreaterThanOrEqual(before.score);
  expect(after.towers).toEqual(before.towers.map((t, i) => after.towers[i].replace(/,\d+$/, '') === t.replace(/,\d+$/, '') ? after.towers[i] : t));
  expect(after.speed).toBe(3);

  // The game's own pause keeps it too, and pausing during the count stops the count.
  await page.keyboard.press('p');
  expect((await TD.st(page)).paused).toBe(true);
  expect(await TD.kept(page)).toBe(1);
  await page.keyboard.press('p');
  expect((await TD.st(page)).counting).toBe(true);
  expect(await TD.kept(page)).toBe(0);
  await page.keyboard.press('p');
  expect((await TD.st(page)).counting).toBe(false);
  expect((await TD.st(page)).paused).toBe(true);
  await expect(page.locator('.paused-count')).toHaveCount(0);
  expect(await TD.kept(page)).toBe(1);

  // Back with a paused level waiting leaves for the arcade, and the level is still kept.
  await page.goBack();
  await expect.poll(() => state(page)).toBe('held');
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
  expect(await TD.kept(page)).toBe(1);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Tower Defense: a reload comes back to the same level, New game asks before it is erased, and it is only its owner\'s', async ({ page }) => {
  test.setTimeout(120000);
  await TD.open(page, { mode: 'free', map: 'fork', level: 'hard' });
  await TD.play(page);
  await page.keyboard.press('p');
  expect((await TD.st(page)).paused).toBe(true);
  const before = await TD.facts(page);
  expect(before.map).toBe('fork');
  expect(before.level).toBe('hard');
  const frozen = await page.evaluate(() => TowersTest.freeze());
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => state(page)).toBe('held');
  expect(await TD.facts(page)).toEqual(before);
  expect((await TD.st(page)).screen).toBe('play');
  // A Free Play level names its wave where a Campaign names its level.
  await expect(page.locator('#stageMsg b')).toHaveText('Tower Defense');
  await expect(page.locator('#stageMsg span')).toHaveText(`Paused on wave ${before.wave} of ${(await TD.st(page)).waves} with ${before.score.toLocaleString('en-US')} point${before.score === 1 ? '' : 's'}`);
  // The same line is the one kept for the Continue row.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem(`paused.towers.${ArcadePaused.owner()}`)).detail)).toBe(await page.locator('#stageMsg span').textContent());

  const card = page.locator('.ab-confirm');
  await page.locator('#newBtn').click();
  await expect(card).toContainText('You have a paused game. Starting a new game will erase it.');
  await expect(card.getByRole('button')).toHaveText(['Continue paused game', 'Start a new game anyway', 'Cancel']);
  await card.getByRole('button', { name: 'Cancel' }).click();
  expect(await state(page)).toBe('held');
  expect(await TD.kept(page)).toBe(1);
  await page.locator('#newBtn').click();
  await card.getByRole('button', { name: 'Continue paused game' }).click();
  expect((await TD.st(page)).counting).toBe(true);
  expect(await TD.kept(page)).toBe(0);
  await page.keyboard.press('p');
  expect(await TD.kept(page)).toBe(1);
  // A tower sold while the level is paused is part of the kept level.
  const sold = await page.evaluate(() => {
    const g = TowersTest.game(), t = g.towers[g.towers.length - 1];
    TowersTest.pick(t.x, t.y);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true }));
    return { left: g.towers.length, gold: g.gold };
  });
  expect(sold.left).toBe(before.towers.length - 1);
  expect((await TD.st(page)).paused).toBe(true);
  await page.goBack();
  await expect.poll(() => state(page)).toBe('held');
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => state(page)).toBe('held');
  expect((await TD.facts(page)).towers.length).toBe(sold.left);
  expect((await TD.facts(page)).gold).toBe(sold.gold);

  // Someone else on the same device isn't handed it: under another guest's name the page opens on the setup,
  // and under the first name the level is back.
  const me = await page.evaluate(() => ArcadePaused.owner());
  const mine = await page.evaluate(who => localStorage.getItem(`paused.towers.${who}`), me);
  await page.evaluate(([who, rec]) => { localStorage.removeItem(`paused.towers.${who}`); localStorage.setItem('paused.towers.g:somebody else', rec); }, [me, mine]);
  await page.reload();
  await page.waitForLoadState('networkidle');
  expect((await TD.st(page)).screen).toBe('setup');
  await expect(page.locator('#pausedContinueBtn')).toBeHidden();
  await page.evaluate(([who, rec]) => { localStorage.removeItem('paused.towers.g:somebody else'); localStorage.setItem(`paused.towers.${who}`, rec); }, [me, mine]);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => state(page)).toBe('held');

  // Start a new game anyway: the paused level is gone and the setup is back.
  await page.locator('#newBtn').click();
  await card.getByRole('button', { name: 'Start a new game anyway' }).click();
  await expect.poll(async () => (await TD.st(page)).screen).toBe('setup');
  await expect(page.locator('#setup')).toBeVisible();
  expect(await TD.kept(page)).toBe(0);

  // What was frozen reads back. What couldn't be a level doesn't: a score the waves so far can't give, gold
  // the level never handed out, a tower in the middle of the road, a Campaign made up around it, a speed
  // there is no button for.
  expect(await page.evaluate(d => TowersTest.thaw(d), frozen)).toBe(true);
  const road = await page.evaluate(() => TowersEngine.parseMap('fork').squares[0][4]);
  const junk = [null, 'x', { v: 2 }, { v: 1, speed: 1, level: 'lots' }, { ...frozen, speed: 9 },
    { ...frozen, level: { ...frozen.level, score: frozen.level.score + 100000 } },
    { ...frozen, level: { ...frozen.level, gold: 1000000 } },
    { ...frozen, level: { ...frozen.level, lives: 500 } },
    { ...frozen, level: { ...frozen.level, towers: [[1, 'archer', road[0], road[1], 0, 0, 0, 0, 0, 0]] } },
    { ...frozen, run: { camp: 0, step: 3, score: 900000, kills: 0, saved: null } },
    { ...frozen, run: { camp: 0, step: 0, score: 0, kills: 0, saved: null } },
    { ...frozen, run: { camp: 7, step: 0, score: 0, kills: 0, saved: null } }];
  for (const d of junk) expect(await page.evaluate(x => TowersTest.thaw(x), d), JSON.stringify(d).slice(0, 120)).toBe(false);
  // A kept level that can't be read is dropped, and the page opens on the setup.
  await page.evaluate(st => localStorage.setItem(`paused.towers.${ArcadePaused.owner()}`, JSON.stringify({ state: st, detail: 'x', at: Date.now(), stamp: 'aaaaaaaa', sent: false })), junk[5]);
  await page.reload();
  await page.waitForLoadState('networkidle');
  expect((await TD.st(page)).screen).toBe('setup');
  await expect.poll(() => TD.kept(page)).toBe(0);
});

test('Tower Defense: a level with nothing built yet goes back to the setup, and a paused Campaign level carries its score on to the leaderboard', async ({ page }) => {
  test.setTimeout(120000);
  const problems = watchProblems(page);
  await TD.open(page);
  // Nothing built and no wave: Back is the setup, and nothing is kept.
  await page.locator('#playBtn').click();
  await expect.poll(async () => (await TD.st(page)).screen).toBe('play');
  await page.goBack();
  await expect.poll(async () => (await TD.st(page)).screen).toBe('setup');
  expect(await TD.kept(page)).toBe(0);

  // A level stopped partway, picked up after a reload, and won: the score it ends with is the one that's saved.
  await TD.play(page);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => state(page)).toBe('held');
  const before = await TD.facts(page);
  await page.locator('#pausedContinueBtn').click();
  await expect.poll(async () => (await TD.st(page)).paused, { timeout: 20000 }).toBe(false);
  await page.evaluate(() => TowersTest.win());
  const card = page.locator('.ew-card');
  await expect(card).toBeVisible({ timeout: 20000 });
  const score = await page.evaluate(() => TowersTest.game().score);
  expect(score).toBeGreaterThan(before.score);
  await expect(card.locator('.ew-score')).toHaveText(score.toLocaleString('en-US'));
  const guest = await page.evaluate(() => ArcadeProfile.name());
  await expect(card.locator('.ew-saved')).toContainText(`Saved as ${guest}`);
  // Nothing is kept once the level is over.
  expect(await TD.kept(page)).toBe(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

for (const [label, viewport] of SIZES) {
  test(`Tower Defense on a phone ${label}: the paused entry and the countdown are whole on the screen`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'one project is enough: the sizes are set here');
    test.setTimeout(120000);
    const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true, baseURL: info.project.use.baseURL });
    const page = await ctx.newPage();
    await TD.open(page);
    await TD.play(page);
    await page.goBack();
    await expect.poll(() => state(page)).toBe('held');
    const inside = async sel => {
      const el = page.locator(sel).first();
      await expect(el).toBeVisible();
      const [box, stage] = [await el.boundingBox(), await page.locator('#stage').boundingBox()];
      expect(box.x, sel).toBeGreaterThanOrEqual(stage.x - 0.5);
      expect(box.y, sel).toBeGreaterThanOrEqual(stage.y - 0.5);
      expect(box.x + box.width, sel).toBeLessThanOrEqual(stage.x + stage.width + 0.5);
      expect(box.y + box.height, sel).toBeLessThanOrEqual(stage.y + stage.height + 0.5);
      expect(box.x + box.width, sel).toBeLessThanOrEqual(viewport.width);
      expect(box.y + box.height, sel).toBeLessThanOrEqual(viewport.height);
    };
    await inside('#pausedContinueBtn');
    await inside('#newBtn');
    // The page itself doesn't scroll to reach them.
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const shot = async name => { if (process.env.PAUSED_SHOTS) await page.screenshot({ path: `${process.env.PAUSED_SHOTS}/towers-${label}-${name}.png` }); };
    await shot('entry');
    await page.locator('#pausedContinueBtn').click();
    await inside('.paused-count');
    await shot('count');
    await ctx.close();
  });
}
