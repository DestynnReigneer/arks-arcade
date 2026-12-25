'use strict';

// A paused game in the 3D cabinet games (cab-frame.js keeps it; pause-rest.spec.js and pause-games.spec.js have
// the other games). The rule is the same: Back, a reload or the page closing pauses the game and keeps it, it
// waits on the game's own stage behind Continue and New game, picking it up counts 3, 2, 1 in the small ring at
// the top of the game, and New game asks before it's erased.
//
// What's kept is the game between balls. A ball on its way when the game is kept counts as missed: a strike in
// Big Swing, a ball spent with nothing scored in the Launcher and the Train Station. If that was the last ball
// (or the third out), the game isn't held at all: it ends there and then, with the usual end window.
// The Racer and Bucket Drop can't be kept (leave-asks.spec.js has their Back).
//
// CabTest (cab-frame.js) steps each game by hand. Each game says:
//   play(page)    gets past the start's own count and plays until there is something worth keeping
//   facts(page)   what has to come back the same
//   fly(page)     sends the next ball on its way and stops while it's still undecided 
//   missed(facts) the facts once that ball has counted as missed
//   line(facts)   the line under the paused game and in the kept record
//   longest       sets up the longest thing the waiting game can say after a missed ball, and answers it (optional)
//   miss          what the waiting game says after a ball on its way counted as missed
//   lines(page)   the game's line for the numbers the maintainer approved it with, and its singulars
//   now(page)     where the ball is, in the game's own word (optional)
//   settle(page)  lets the ball on its way finish (optional)
//   last(page)    makes the next ball the game's last one (optional)
//   bad(frozen)   copies of a frozen game changed into something no real game could be
//   end(page)     ends the game, and answers what the end window should show: { score } or { text }
//   held(page)    anything more that has to be true of the game waiting on the stage (optional)
//   extra(page, frozen)   more checks of what the page takes and refuses (optional)

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const st = page => page.evaluate(() => CabTest.state());
const phase = async page => (await st(page)).phase;
const change = (frozen, fn) => { const c = JSON.parse(JSON.stringify(frozen)); fn(c.g, c); return c; };

const GAMES = [
  {
    name: 'Big Swing', path: '/bigswing.html', id: 'bigswing', setup: false,
    // Three pitches, each one hit: a double, a single and a double, so there are runs and runners, then a strike.
    play: page => page.evaluate(() => {
      const g = CabTest.game;
      CabTest.manual(true); CabTest.tick(3.5);
      const pitch = () => { for (let k = 0; k < 900 && g.phase !== 'pitch'; k++) CabTest.step(1 / 30); };
      for (const kind of ['2B', '1B', '2B']) { pitch(); g.b.visible = false; g.hit(kind); }
      pitch(); g.b.visible = false; g.strike();
      CabTest.tick(0.1);
    }),
    facts: page => page.evaluate(() => { const g = CabTest.game; return { runs: g.runs, outs: g.outs, strikes: g.strikes, on: g.on.slice(), pitches: g.pitches }; }),
    fly: page => page.evaluate(() => { const g = CabTest.game; CabTest.manual(true); for (let k = 0; k < 900 && g.phase !== 'pitch'; k++) CabTest.step(1 / 30); CabTest.tick(0.1); return g.phase; }),
    flying: 'pitch',
    miss: 'Your last pitch counted as a strike.',
    longest: page => page.evaluate(() => { const g = CabTest.game; g.pitches += 2 - g.strikes; g.strikes = 2; return 'Your last pitch was strike three, so that\'s an out.'; }),
    missed: f => Object.assign({}, f, { strikes: f.strikes + 1, pitches: f.pitches + 1 }),
    line: f => `Paused with ${f.runs} ${f.runs === 1 ? 'run' : 'runs'} and ${f.outs} ${f.outs === 1 ? 'out' : 'outs'}`,
    lines: page => page.evaluate(() => { const g = CabTest.game; return [g.pausedLine({ runs: 4, outs: 2 }), g.pausedLine({ runs: 1, outs: 1 }), g.pausedLine({ runs: 0, outs: 0 })]; }),
    approved: ['Paused with 4 runs and 2 outs', 'Paused with 1 run and 1 out', 'Paused with 0 runs and 0 outs'],
    now: page => page.evaluate(() => CabTest.game.phase),
    settle: page => page.evaluate(() => { const g = CabTest.game; CabTest.manual(true); for (let k = 0; k < 900 && g.phase !== 'wait'; k++) CabTest.step(1 / 30); CabTest.tick(0); }),
    // Two outs and two strikes (and the eight pitches those took): a pitch missed now is the third out.
    last: page => page.evaluate(() => { const g = CabTest.game; g.outs = 2; g.strikes = 2; g.pitches += 8; return { score: g.runs, line: `Paused with ${g.runs} ${g.runs === 1 ? 'run' : 'runs'} and 3 outs` }; }),
    bad: f => [
      change(f, g => { g.runs = 200; }),                 // more runs than there were hits
      change(f, g => { g.on = [1, 1, 1]; g.pitches = 2; g.runs = 0; g.strikes = 0; }),   // three runners from two pitches
      change(f, g => { g.outs = 3; }),                   // three outs with a strike on top (three outs and no strikes is the game that ends when it's picked up)
      change(f, g => { g.outs = 4; g.strikes = 0; }),
      change(f, g => { g.strikes = 3; }),
      change(f, g => { g.on = [1, 2, 0]; }),
      change(f, g => { g.pitches = 0; g.runs = 0; g.on = [0, 0, 0]; g.strikes = 0; }),
      change(f, g => { g.runs = 1.5; }),
      change(f, g => { g.v = 2; })
    ],
    end: page => page.evaluate(() => { const g = CabTest.game; CabTest.manual(true); const runs = g.runs; for (let i = g.outs; i < 3; i++) g.out('OUT!'); CabTest.tick(0.2); return { score: runs }; })
  },
  {
    name: 'ARKS Launcher', path: '/launcher.html', id: 'launcher', setup: true,
    // A real ball, then a ball stopped at the Super Bonus by hand (so the next level, with its refill), then a real ball.
    play: page => page.evaluate(() => {
      const g = CabTest.game;
      CabTest.manual(true); CabTest.tick(3.5);
      const settle = () => { for (let k = 0; k < 3000 && g.st !== 'ready' && !g.over; k++) CabTest.step(1 / 30); };
      const ball = () => { g.press(); CabTest.step(0.4); g.release(); CabTest.step(0.1); settle(); };
      ball();
      g.press(); CabTest.step(0.4); g.release(); g.passed = g.JI; g.s = g.gateObjs[g.JI].s + 0.44; g.v = 0; g.settle(); settle();
      ball();
      CabTest.tick(0.1);
    }),
    facts: page => page.evaluate(() => { const g = CabTest.game; return { score: g.score, level: g.level, index: g.lvIndex, left: g.left, jackpot: g.jackpot, ups: g.ups, lapped: g.lapped, st: g.st }; }),
    fly: page => page.evaluate(() => { const g = CabTest.game; CabTest.manual(true); g.press(); CabTest.step(0.4); g.release(); CabTest.step(0.15); CabTest.tick(0); return g.st; }),
    flying: 'roll',
    miss: 'Your last ball counted as a miss.',
    // (a ball that wins nothing still adds the least a ball adds to the jackpot)
    missed: f => Object.assign({}, f, { left: f.left - 1, jackpot: f.jackpot + 25 }),
    line: f => `Paused on level ${f.level} with ${f.left} ${f.left === 1 ? 'ball' : 'balls'} left and ${f.score.toLocaleString('en-US')} ${f.score === 1 ? 'point' : 'points'}`,
    lines: page => page.evaluate(() => { const g = CabTest.game, was = g.opt; g.opt = { start: '0' }; const out = [g.pausedLine({ ups: 2, left: 5, score: 1400 }), g.pausedLine({ ups: 0, left: 1, score: 1 })]; g.opt = was; return out; }),
    approved: ['Paused on level 3 with 5 balls left and 1,400 points', 'Paused on level 1 with 1 ball left and 1 point'],
    now: page => page.evaluate(() => CabTest.game.st),
    settle: page => page.evaluate(() => { const g = CabTest.game; CabTest.manual(true); for (let k = 0; k < 3000 && g.st !== 'ready' && !g.over; k++) CabTest.step(1 / 30); CabTest.tick(0); }),
    // (the balls that are skipped here each add to the jackpot, as balls that won nothing would have)
    last: page => page.evaluate(() => { const g = CabTest.game; g.jackpot += 40 * (g.left - 1); g.left = 1; return { score: g.score, line: `Paused on level ${g.level} with 0 balls left and ${g.score.toLocaleString('en-US')} ${g.score === 1 ? 'point' : 'points'}` }; }),
    bad: f => [
      change(f, g => { g.score = 49999; }),              // more than the balls played so far could win
      change(f, g => { g.score = 199; }),                // less than one Super Bonus pays
      change(f, g => { g.left = 9; }),                   // more balls than a refill gives
      change(f, g => { g.jackpot = 199; }),
      change(f, g => { g.jackpot = 5000; }),             // a jackpot that grew more than the balls since could add
      change(f, g => { g.ups = 0; }),                    // the same score with no Super Bonus behind it
      change(f, g => { g.ups = 401; }),
      change(f, g => { g.left = 2.5; }),
      change(f, g => { g.zt = -1; }),
      change(f, g => { g.v = 3; }),
      change(f, (g, c) => { c.opt.start = '99'; })       // a level there isn't
    ],
    end: page => page.evaluate(() => {
      const g = CabTest.game; CabTest.manual(true);
      g.left = 1; g.press(); CabTest.step(0.2); g.release();
      for (let k = 0; k < 3000 && !g.over; k++) CabTest.step(1 / 30);
      CabTest.tick(0.2); return { score: g.score };
    }),
    // A game that came back on a later level than it started at, and a game whose last ball had already stopped.
    extra: async page => {
      const got = await page.evaluate(() => {
        const g = CabTest.game, opt = { start: '18' };
        const a = CabTest.load({ opt, g: { v: 1, ups: 3, left: 4, score: 700, jackpot: 200, zt: 0 } });
        const lapped = { level: g.level, index: g.lvIndex, lapped: g.lapped, left: g.left, start: g.opt.start };
        const b = CabTest.load({ opt, g: { v: 1, ups: 3, left: 5, score: 700, jackpot: 200, zt: 0 } });
        const c = CabTest.load({ opt: { start: '0' }, g: { v: 1, ups: 0, left: 0, score: 40, jackpot: 240, zt: 0 } });
        return { a, lapped, b, c, st: g.st, left: g.left };
      });
      // (started at level 19, three Super Bonuses: around past level 20 to level 2, with half refills)
      expect(got).toEqual({ a: true, lapped: { level: 22, index: 1, lapped: true, left: 4, start: '18' }, b: false, c: true, st: 'done', left: 0 });
    }
  },
  {
    name: 'ARKS Train Station', path: '/train.html', id: 'train', setup: true,
    // Three real balls, wherever they land, and then the first car lit by hand if none of them lit it.
    play: page => page.evaluate(() => {
      const g = CabTest.game;
      CabTest.manual(true); CabTest.tick(3.5);
      for (let i = 0; i < 3; i++) { g.press(); for (let k = 0; k < 900 && g.ballSt; k++) CabTest.step(1 / 30); CabTest.step(0.5); }
      const c = g.carObjs[0];
      if (!c.lit) { c.lit = true; g.score += c.v; }
      CabTest.tick(0.1);
    }),
    facts: page => page.evaluate(() => { const g = CabTest.game; return { score: g.score, level: g.level, index: g.lvIndex, left: g.left, lit: g.carObjs.map(c => (c.lit ? 1 : 0)), ups: g.ups }; }),
    fly: page => page.evaluate(() => { const g = CabTest.game; CabTest.manual(true); g.press(); CabTest.step(0.3); CabTest.tick(0); return g.ballSt ? g.ballSt.st : 'none'; }),
    flying: 'spiral',
    miss: 'Your last ball counted as a miss.',
    missed: f => Object.assign({}, f, { left: f.left - 1 }),
    line: f => `Paused on level ${f.level} with ${f.left} ${f.left === 1 ? 'ball' : 'balls'} left and ${f.score.toLocaleString('en-US')} ${f.score === 1 ? 'point' : 'points'}`,
    lines: page => page.evaluate(() => { const g = CabTest.game, was = g.opt; g.opt = { start: '0' }; const out = [g.pausedLine({ ups: 1, left: 9, score: 320 }), g.pausedLine({ ups: 0, left: 1, score: 1 })]; g.opt = was; return out; }),
    approved: ['Paused on level 2 with 9 balls left and 320 points', 'Paused on level 1 with 1 ball left and 1 point'],
    now: page => page.evaluate(() => (CabTest.game.ballSt ? CabTest.game.ballSt.st : 'none')),
    settle: page => page.evaluate(() => { const g = CabTest.game; CabTest.manual(true); for (let k = 0; k < 900 && g.ballSt; k++) CabTest.step(1 / 30); CabTest.step(0.5); CabTest.tick(0); }),
    last: page => page.evaluate(() => { const g = CabTest.game; g.left = 1; return { score: g.score, line: `Paused on level ${g.level} with 0 balls left and ${g.score.toLocaleString('en-US')} ${g.score === 1 ? 'point' : 'points'}` }; }),
    bad: f => [
      change(f, g => { g.score = 99999; }),              // more than every ball so far could pay
      change(f, g => { g.score = 0; }),                  // less than the lit cars paid
      change(f, g => { g.left = 16; }),
      change(f, g => { g.lit = [1, 1, 1, 1, 1, 1, 1, 1]; }),   // every car lit is the next level, never a game waiting
      change(f, g => { g.lit = [1, 1, 1, 1, 1, 0, 0, 0]; g.score = 9000; }),   // five cars from three balls
      change(f, g => { g.lit = g.lit.slice(1); }),
      change(f, g => { g.ups = 1; }),                    // a level cleared with nothing to show for it
      change(f, g => { g.ups = -1; }),
      change(f, g => { g.head = -1; }),
      change(f, g => { g.head = 1e9; }),
      change(f, g => { g.v = 0; }),
      change(f, (g, c) => { c.opt.look = 'pink'; })
    ],
    end: page => page.evaluate(() => {
      const g = CabTest.game; CabTest.manual(true);
      g.left = 0;
      for (let k = 0; k < 900 && !g.over; k++) CabTest.step(1 / 30);
      CabTest.tick(0.2); return { score: g.score };
    }),
    // The train is where it was, and a game that had moved up a level comes back on that level.
    extra: async (page, frozen) => {
      const got = await page.evaluate(d => {
        const g = CabTest.game, P = 4 * 4.6 + 2 * Math.PI * 3.3;
        const a = CabTest.load(d), head = ((g.head % P) + P) % P;
        const all = g.carObjs.reduce((n, c) => n + c.v, 0);
        const up = { v: 1, ups: 2, left: 15, score: 2 * (250 + all), lit: g.carObjs.map(() => 0), head: 1 };
        const b = CabTest.load({ opt: { look: 'normal', start: '9' }, g: up });
        const then = { level: g.level, index: g.lvIndex, left: g.left, ups: g.ups };
        const c = CabTest.load({ opt: { look: 'normal', start: '9' }, g: Object.assign({}, up, { score: up.score - 1 }) });
        return { a, near: Math.abs(head - d.g.head) < 1e-9, b, then, c };
      }, frozen);
      // (started at level 10, two All Aboards: around to level 2)
      expect(got).toEqual({ a: true, near: true, b: true, then: { level: 12, index: 1, left: 15, ups: 2 }, c: false });
    }
  }
];
// One game can be picked with PAUSED_ONLY (its id), for a quick run while working on it.
const only = process.env.PAUSED_ONLY;
const LIST = only ? GAMES.filter(G => G.id === only) : GAMES;

for (const G of LIST) {
  const kept = page => page.evaluate(id => Object.keys(localStorage).filter(k => k.startsWith(`paused.${id}.`)).length, G.id);

  async function open(page) {
    await quietFonts(page);
    await openPage(page, '/');
    await openPage(page, G.path);
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
    await expect(page.locator('.cab-stage canvas')).toHaveCount(1);
  }
  async function play(page) {
    await page.locator('.cab-go').click();
    await G.play(page);
    expect(await phase(page)).toBe('play');
  }
  // Continue (or the game's own Resume) counts in the ring, with nothing in the middle of the game, and then plays.
  async function counted(page) {
    const s = await st(page);
    expect(s.phase).toBe('count');
    expect(s.counting).toBe(true);
    await expect(page.locator('.cab-stage .paused-count')).toBeVisible();
    await expect(page.locator('.cab-big')).toHaveText('');
    await expect.poll(() => phase(page), { timeout: 6000 }).toBe('play');
    await expect(page.locator('.cab-stage .paused-count')).toHaveCount(0);
  }

  test(`${G.name}: Back pauses the game and keeps it, Continue counts down and carries on, and a ball on its way counts as missed`, async ({ page }) => {
    test.setTimeout(120000);
    const problems = watchProblems(page);
    await open(page);

    // Before anything has happened there's nothing to keep: Back is the start, as it always was.
    await page.locator('.cab-go').click();
    await page.evaluate(() => { CabTest.manual(true); CabTest.tick(3.5); });
    await page.goBack();
    await expect.poll(async () => (await st(page)).phase).toBe('idle');
    expect((await st(page)).setup).toBe(G.setup);
    expect(await kept(page)).toBe(0);
    await expect(page.locator('#continueBtn')).toBeHidden();

    await play(page);
    const before = await G.facts(page);
    await page.goBack();
    await expect.poll(() => phase(page)).toBe('held');
    expect(await kept(page)).toBe(1);
    expect(await G.facts(page)).toEqual(before);
    if (G.held) expect(await G.held(page)).toBe(true);
    await expect(page.locator('#continueBtn')).toBeVisible();
    await expect(page.locator('#continueBtn')).toBeFocused();
    await expect(page.locator('#newBtn')).toBeVisible();
    await expect(page.locator('.cab-go')).toBeHidden();
    await expect(page.locator('.cab-pause')).toBeHidden();
    // (a banner or a message from the game that was going isn't left over the one that's waiting, and none comes
    // up later: half a second on, with the game stepped along and a banner asked for, there's still none)
    await expect(page.locator('.cab-toast')).toBeHidden();
    await expect(page.locator('.cab-call')).toBeHidden();
    await page.evaluate(() => { CabTest.tick(0.5); CAB.call('LEVEL 9', 'good', 'left over', 2); });
    await page.waitForTimeout(500);
    await expect(page.locator('.cab-call')).toBeHidden();
    expect(await phase(page)).toBe('held');
    // The paused line, in the shape the maintainer approved, on the stage and in the kept record.
    expect(await G.lines(page)).toEqual(G.approved);
    await expect(page.locator('.cab-msg')).toHaveText(`${G.line(before)}.`);
    const record = () => page.evaluate(id => JSON.parse(localStorage.getItem(`paused.${id}.${ArcadePaused.owner()}`)), G.id);
    expect((await record()).detail).toBe(G.line(before));

    // Continue: the kept copy goes at once, the ring counts, and the game is where it was.
    await page.locator('#continueBtn').click();
    expect(await kept(page)).toBe(0);
    await counted(page);
    expect(await G.facts(page)).toEqual(before);
    await expect(page.locator('.cab-go')).toHaveText('Restart');
    await expect(page.locator('.cab-pause')).toHaveText('Pause');

    // A ball on its way when Back is pressed counts as missed in the game that's kept.
    expect(await G.fly(page)).toBe(G.flying);
    const after = G.missed(before);
    await page.goBack();
    await expect.poll(() => phase(page)).toBe('held');
    expect(await G.facts(page)).toEqual(after);
    if (G.held) expect(await G.held(page)).toBe(true);
    // (and the waiting game says so; the Continue row keeps its short line)
    await expect(page.locator('.cab-msg')).toHaveText(`${G.line(after)}. ${G.miss}`);
    expect((await record()).detail).toBe(G.line(after));
    // Space continues too.
    await page.locator('#continueBtn').evaluate(el => el.blur());
    await page.keyboard.press(' ');
    await counted(page);
    expect(await G.facts(page)).toEqual(after);

    // The game's own Pause in the middle of a ball freezes it there, and Resume carries on with that ball.
    expect(await G.fly(page)).toBe(G.flying);
    await page.keyboard.press('p');
    expect(await phase(page)).toBe('paused');
    await page.locator('.cab-pause').click();
    await counted(page);
    if (G.now) {
      expect(await G.now(page)).toBe(G.flying);
      await page.evaluate(() => CabTest.step(0.2));
      expect(await G.now(page)).toBe(G.flying);
    }

    // The game's own pause keeps it as well, P during the count pauses again, and Resume counts in the ring.
    await page.keyboard.press('p');
    expect(await phase(page)).toBe('paused');
    expect(await kept(page)).toBe(1);
    await page.keyboard.press('p');
    expect((await st(page)).counting).toBe(true);
    expect(await kept(page)).toBe(0);
    await page.keyboard.press('p');
    expect(await phase(page)).toBe('paused');
    expect(await kept(page)).toBe(1);
    await expect(page.locator('.cab-stage .paused-count')).toHaveCount(0);
    await page.locator('.cab-pause').click();
    await counted(page);

    // The last ball (or the pitch that's the third out) on its way when Back is pressed: that game is over, so it
    // isn't held. It ends there and then with the usual end window and its score, and nothing is kept.
    await G.settle(page);
    const shows = await G.last(page);
    expect(await G.fly(page)).toBe(G.flying);
    await page.evaluate(() => CabTest.manual(false));
    await page.goBack();
    await expect(page.locator('.ew-card')).toBeVisible({ timeout: 12000 });
    expect(Number((await page.locator('.ew-card .ew-score').textContent()).replace(/\D/g, ''))).toBe(shows.score);
    expect(await phase(page)).toBe('over');
    await expect(page.locator('#continueBtn')).toBeHidden();
    await expect(page.locator('.cab-held')).toBeHidden();
    expect(await kept(page)).toBe(0);
    expect(problems).toEqual([]);
  });

  test(`${G.name}: a reload comes back to the same game, New game asks before it is erased, and it is only its owner's`, async ({ page }) => {
    // Big Swing's takes over a minute on a fast computer (real pitches, several reloads), so a slow one needs room.
    test.setTimeout(300000);
    await open(page);
    await play(page);
    await page.keyboard.press('p');
    expect(await phase(page)).toBe('paused');
    const before = await G.facts(page);
    const frozen = await page.evaluate(() => CabTest.freeze());
    expect(frozen).toBeTruthy();
    const back = async () => { await page.reload(); await page.waitForLoadState('networkidle'); await expect(page.locator('.cab-stage canvas')).toHaveCount(1); };
    await back();
    await expect.poll(() => phase(page)).toBe('held');
    expect((await st(page)).setup).toBe(false);
    expect(await G.facts(page)).toEqual(before);

    const card = page.locator('.ab-confirm');
    await page.locator('#newBtn').click();
    await expect(card).toContainText('You have a paused game. Starting a new game will erase it.');
    await expect(card.getByRole('button')).toHaveText(['Continue paused game', 'Start a new game anyway', 'Cancel']);
    await card.getByRole('button', { name: 'Cancel' }).click();
    expect(await phase(page)).toBe('held');
    expect(await kept(page)).toBe(1);
    // Continue paused game is the same as Continue.
    await page.locator('#newBtn').click();
    await page.evaluate(() => CabTest.manual(true));
    await card.getByRole('button', { name: 'Continue paused game' }).click();
    expect((await st(page)).counting).toBe(true);
    expect(await kept(page)).toBe(0);
    await page.keyboard.press('p');
    expect(await kept(page)).toBe(1);
    await page.goBack();
    await expect.poll(() => phase(page)).toBe('held');

    // Someone else on the same device isn't handed it.
    const me = await page.evaluate(() => ArcadePaused.owner());
    const mine = await page.evaluate(([id, who]) => localStorage.getItem(`paused.${id}.${who}`), [G.id, me]);
    await page.evaluate(([id, who, rec]) => { localStorage.removeItem(`paused.${id}.${who}`); localStorage.setItem(`paused.${id}.g:somebody else`, rec); }, [G.id, me, mine]);
    await back();
    expect(await phase(page)).toBe('idle');
    await expect(page.locator('#continueBtn')).toBeHidden();
    await page.evaluate(([id, who, rec]) => { localStorage.removeItem(`paused.${id}.g:somebody else`); localStorage.setItem(`paused.${id}.${who}`, rec); }, [G.id, me, mine]);
    await back();
    await expect.poll(() => phase(page)).toBe('held');

    // Start a new game anyway: the paused game is gone and the game's start (or its setup) is back.
    await page.locator('#newBtn').click();
    await card.getByRole('button', { name: 'Start a new game anyway' }).click();
    await expect.poll(() => phase(page)).toBe('idle');
    expect((await st(page)).setup).toBe(G.setup);
    expect(await kept(page)).toBe(0);
    await expect(page.locator('#continueBtn')).toBeHidden();
    await expect(page.locator('.cab-go')).toBeVisible();
    await expect(page.locator('.cab-go')).toHaveText('Start');

    // What was frozen reads back, and what couldn't be a game doesn't.
    expect(await page.evaluate(d => CabTest.load(d), frozen)).toBe(true);
    expect(await G.facts(page)).toEqual(before);
    const junk = [null, 7, 'x', [], {}, { opt: {} }, { opt: frozen.opt }, { opt: frozen.opt, g: null }, { opt: frozen.opt, g: {} }, { g: frozen.g }, ...G.bad(frozen)];
    for (const j of junk) expect(await page.evaluate(d => CabTest.load(d), j), JSON.stringify(j).slice(0, 160)).toBe(false);
    if (G.extra) await G.extra(page, frozen);
    // A kept game that can't be read is dropped, and the start is a fresh one.
    await page.evaluate(([id, state]) => localStorage.setItem(`paused.${id}.${ArcadePaused.owner()}`, JSON.stringify({ state, detail: 'x', at: Date.now(), stamp: 'aaaaaaaa', sent: false })), [G.id, G.bad(frozen)[0]]);
    await back();
    expect(await phase(page)).toBe('idle');
    await expect.poll(() => kept(page)).toBe(0);
  });

  test(`${G.name}: a game kept with its last ball on its way ends when the page comes back, and Restart gives up only its own person's kept game`, async ({ page }) => {
    test.setTimeout(120000);
    const problems = watchProblems(page);
    await open(page);
    await play(page);
    // The game's own Pause with the last ball on its way keeps a game that's over. Pause and Resume still carry on
    // with the ball, but once the page is loaded again the game ends at once: the end window, its score, nothing kept.
    const shows = await G.last(page);
    expect(await G.fly(page)).toBe(G.flying);
    await page.keyboard.press('p');
    expect(await phase(page)).toBe('paused');
    expect(await kept(page)).toBe(1);
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.ew-card')).toBeVisible({ timeout: 15000 });
    expect(Number((await page.locator('.ew-card .ew-score').textContent()).replace(/\D/g, ''))).toBe(shows.score);
    expect(await phase(page)).toBe('over');
    await expect(page.locator('#continueBtn')).toBeHidden();
    await expect(page.locator('.cab-held')).toBeHidden();
    expect(await kept(page)).toBe(0);

    // Two people on one device. The first one's game is paused, then someone else is picked and presses Restart:
    // the kept game that goes is the first one's, and a game the second one had kept is still theirs.
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.cab-stage canvas')).toHaveCount(1);
    await play(page);
    await page.keyboard.press('p');
    expect(await phase(page)).toBe('paused');
    const first = await page.evaluate(() => ArcadePaused.owner());
    const rec = await page.evaluate(([id, who]) => localStorage.getItem(`paused.${id}.${who}`), [G.id, first]);
    expect(rec).toBeTruthy();
    await page.evaluate(() => { const p = ArcadeProfile.get(); ArcadeProfile.set({ ...p, name: 'Sam' }); });
    const second = await page.evaluate(() => ArcadePaused.owner());
    expect(second).not.toBe(first);
    await page.evaluate(([id, who, r]) => localStorage.setItem(`paused.${id}.${who}`, r), [G.id, second, rec]);
    expect(await phase(page)).toBe('paused');
    await page.locator('.cab-go').click();
    expect(await page.evaluate(([id, who]) => localStorage.getItem(`paused.${id}.${who}`), [G.id, first])).toBeNull();
    expect(await page.evaluate(([id, who]) => localStorage.getItem(`paused.${id}.${who}`), [G.id, second])).toBe(rec);
    expect(problems).toEqual([]);
  });

  test(`${G.name}: a kept game that had ended, opened in two tabs at once, ends and saves its score in one of them`, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'laptop', 'one project is enough');
    test.setTimeout(120000);
    await open(page);
    await play(page);
    const shows = await G.last(page);
    expect(await G.fly(page)).toBe(G.flying);
    await page.keyboard.press('p');
    expect(await kept(page)).toBe(1);
    // Every score sent from here on, from any tab.
    const sent = [];
    context.on('request', r => { if (r.method() === 'POST' && /\/api\/scores\//.test(r.url())) sent.push(r.url()); });
    const tabs = [await context.newPage(), await context.newPage()];
    for (const t of tabs) await quietFonts(t);
    await Promise.all(tabs.map(t => t.goto(G.path)));
    await Promise.all(tabs.map(t => t.waitForLoadState('networkidle')));
    // One of the two has the end window with the score; the other is a fresh start with nothing waiting.
    const ended = async t => (await t.evaluate(() => (window.CabTest ? CabTest.state().phase : ''))) === 'over';
    await expect.poll(async () => (await Promise.all(tabs.map(ended))).filter(Boolean).length, { timeout: 20000 }).toBe(1);
    const [done, other] = (await ended(tabs[0])) ? tabs : [tabs[1], tabs[0]];
    await expect(done.locator('.ew-card')).toBeVisible({ timeout: 12000 });
    expect(Number((await done.locator('.ew-card .ew-score').textContent()).replace(/\D/g, ''))).toBe(shows.score);
    await other.waitForTimeout(3000);
    expect(await other.evaluate(() => CabTest.state().phase)).toBe('idle');
    await expect(other.locator('.ew-card')).toBeHidden();
    await expect(other.locator('#continueBtn')).toBeHidden();
    expect(await kept(page)).toBe(0);
    // The first tab, still paused in the middle of that ball, can't carry it on either: the game was handed out.
    await page.keyboard.press('p');
    await expect.poll(() => phase(page)).toBe('idle');
    await page.waitForTimeout(1000);
    expect(sent.length, sent.join('\n')).toBeLessThanOrEqual(1);
    if (shows.score > 0) expect(sent.length).toBe(1);
  });
}

// The paused entry and the count on a phone, upright and turned sideways.
const SIZES = [['upright', { width: 390, height: 844 }], ['sideways', { width: 844, height: 390 }], ['small and sideways', { width: 740, height: 360 }]];
for (const G of LIST) {
  for (const [label, viewport] of SIZES) {
    test(`${G.name} on a phone ${label}: the paused entry and the countdown are whole on the screen`, async ({ browser }, info) => {
      test.skip(info.project.name !== 'phone', 'one project is enough: the sizes are set here');
      test.setTimeout(120000);
      const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true, baseURL: info.project.use.baseURL });
      const page = await ctx.newPage();
      await quietFonts(page);
      await openPage(page, '/');
      await openPage(page, G.path);
      await page.getByRole('button', { name: /Play as a guest/ }).click();
      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
      await page.locator('.cab-go').click();
      await G.play(page);
      // (with a ball on its way, so the line is the longest it gets)
      const says = G.longest ? await G.longest(page) : G.miss;
      expect(await G.fly(page)).toBe(G.flying);
      await page.goBack();
      await expect.poll(() => phase(page)).toBe('held');
      const inside = async sel => {
        const el = page.locator(sel).first();
        await expect(el).toBeVisible();
        const [box, stage] = [await el.boundingBox(), await page.locator('.cab-stage').boundingBox()];
        expect(box.x, sel).toBeGreaterThanOrEqual(stage.x - 0.5);
        expect(box.y, sel).toBeGreaterThanOrEqual(stage.y - 0.5);
        expect(box.x + box.width, sel).toBeLessThanOrEqual(stage.x + stage.width + 0.5);
        expect(box.y + box.height, sel).toBeLessThanOrEqual(stage.y + stage.height + 0.5);
        expect(box.x + box.width, sel).toBeLessThanOrEqual(viewport.width);
        expect(box.y + box.height, sel).toBeLessThanOrEqual(viewport.height);
      };
      await inside('#continueBtn');
      await inside('#newBtn');
      // The paused line is whole inside the game, and nothing of the game's own stands over it (the Launcher's
      // Power meter is put away while the game waits).
      await inside('.cab-msg');
      await expect(page.locator('.cab-msg')).toContainText(says);
      await expect(page.locator('.cab-smeter')).toBeHidden();
      const [line, btns] = [await page.locator('.cab-msg').boundingBox(), await page.locator('.held-btns').boundingBox()];
      expect(line.y + line.height).toBeLessThanOrEqual(btns.y + 0.5);
      // (the picture is drawn once more first, so the screenshot shows the game that's waiting)
      await page.evaluate(() => CabTest.tick(0.05));
      const shot = async name => { if (process.env.PAUSED_SHOTS) await page.screenshot({ path: `${process.env.PAUSED_SHOTS}/${G.id}-${label.replace(/ /g, '-')}-${name}.png` }); };
      await shot('entry');
      await page.locator('#continueBtn').click();
      await inside('.paused-count');
      if (G.id === 'launcher') await expect(page.locator('.cab-smeter')).toBeVisible();
      await shot('count');
      await ctx.close();
    });
  }
}

// Bucket Drop can't be paused and kept (leave-asks.spec.js has its Back), but it runs in the same frame: its own
// pause carries on with the ring.
test('Bucket Drop: its own pause counts in the ring, and nothing is kept', async ({ page }) => {
  test.setTimeout(90000);
  await quietFonts(page);
  await openPage(page, '/');
  await openPage(page, '/bucketdrop.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
  await page.locator('.cab-go').click();
  await page.evaluate(() => { const g = CabTest.game; CabTest.manual(true); CabTest.tick(3.5); g.press(); CabTest.step(2); CabTest.tick(0); });
  expect(await phase(page)).toBe('play');
  await page.keyboard.press('p');
  expect(await phase(page)).toBe('paused');
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.')).length)).toBe(0);
  await page.keyboard.press('p');
  expect((await st(page)).counting).toBe(true);
  await expect(page.locator('.cab-stage .paused-count')).toBeVisible();
  await expect(page.locator('.cab-big')).toHaveText('');
  await expect.poll(() => phase(page), { timeout: 6000 }).toBe('play');
  await expect(page.locator('#continueBtn')).toHaveCount(0);
});
