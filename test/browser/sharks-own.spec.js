'use strict';

// Space Sharks' whirlpool, pilot fish and wreck on the page: what a person sees and does. The rules themselves are
// checked in the engine's own tests (test/unit.test.js, "space sharks").

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const inner = page => page.evaluate(() => SharksTest.state());
const words = page => page.evaluate(() => SharksTest.floats().map(f => f.text));
const banner = page => page.evaluate(() => { const b = SharksTest.banner(); return b ? `${b.title} | ${b.text}` : ''; });

async function open(page) {
  await quietFonts(page);
  await openPage(page, '/sharks.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
}
async function start(page) {
  await expect(async () => {
    await page.keyboard.press(' ');
    await expect.poll(() => inner(page), { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });
}
// Straight to a stage, and (for a fighting one) everyone in their places with nobody diving.
const toStage = (page, stage) => page.evaluate(n => {
  const g = SharksTest.game(), E = SharksTest.engine;
  // (The wreck is come to the way a player does, from the stage before it, so its words come up.)
  if (E.isBonus(n)) { E.loadStage(g, n - 1); g.phase = 'cleared'; g.phaseT = 0.01; return; }
  E.loadStage(g, n);
  g.phase = 'attack'; g.attackAt = g.time; g.diveT = 9999; g.bubbleT = 9999;
  for (const e of g.enemies) e.state = 'slot';
}, stage);
// A hammerhead stops at x and starts to spin.
const spin = (page, x) => page.evaluate(at => {
  const g = SharksTest.game(), E = SharksTest.engine, e = g.enemies.find(k => k.kind === 'hammer');
  Object.assign(e, { state: 'whirl', x: at, y: E.WHIRL_Y, hp: 2 });
  g.pool = { id: e.id, x: at, y: E.WHIRL_Y + E.POOL_DROP, t: 0, fed: 0, warn: 0, spit: 0, next: 0 };
}, x);

test('the whirlpool drags the ship off a finger or the mouse held still, and warns before it spits', async ({ page }, info) => {
  const problems = watchProblems(page);
  await open(page);
  await start(page);
  await toStage(page, 4);
  const at = await page.evaluate(() => { const r = document.getElementById('canvas').getBoundingClientRect(), k = r.width / 360; const g = SharksTest.game(); g.player.x = 150; g.player.inv = 0; return { x: r.left + 150 * k, y: r.top + r.height * 0.8 }; });
  if (info.project.name === 'phone') {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
  } else await page.mouse.move(at.x, at.y);
  await spin(page, 230);
  await expect.poll(() => page.evaluate(() => SharksTest.game().player.x), { timeout: 8000 }).toBeGreaterThan(160);
  // Put right underneath, with shots in it: the words come first, and then the shots.
  const seen = await page.evaluate(() => new Promise(done => {
    const g = SharksTest.game(), got = { said: false, shotsWhenSaid: -1, spat: 0 };
    const until = performance.now() + 6000;
    if (!g.pool) { done(got); return; }
    g.pool.fed = 4; g.enemies.find(e => e.id === g.pool.id).hp = 2;
    const look = () => {
      if (g.pool) { g.player.x = g.pool.x; g.enemies.find(e => e.id === g.pool.id).hp = 2; }
      if (!got.said && SharksTest.floats().some(f => f.text === 'Look out!')) { got.said = true; got.shotsWhenSaid = g.bullets.filter(b => b.spat).length; }
      got.spat = Math.max(got.spat, g.bullets.filter(b => b.spat).length);
      if (got.spat || performance.now() > until) done(got); else requestAnimationFrame(look);
    };
    look();
  }));
  expect(seen).toMatchObject({ said: true, shotsWhenSaid: 0 });
  expect(seen.spat).toBeGreaterThan(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('popping the bubble lets out the pilot fish, and a paused game keeps it', async ({ page }) => {
  const problems = watchProblems(page);
  await open(page);
  await start(page);
  await toStage(page, 4);
  await page.evaluate(() => {
    const g = SharksTest.game();
    g.player.inv = 9999;
    g.bubble = { x: 100, y: 250, dir: 1 };
    g.pshots.push({ x: 100, y: 260, vx: 0, vy: 540, vol: g.nextVol++, ok: false });
  });
  await expect.poll(() => words(page)).toContain('Pilot fish!');
  await expect.poll(() => page.evaluate(() => { const g = SharksTest.game(); return !!g.pilot && Math.hypot(g.pilot.x - g.player.x, g.pilot.y - SharksTest.engine.SHIP_Y) < 50; })).toBe(true);
  await page.keyboard.press('p');
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => inner(page)).toBe('held');
  expect(await page.evaluate(() => !!SharksTest.game().pilot)).toBe(true);
  await page.locator('#continueBtn').click();
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  // It swims off when the ship is lost.
  await page.evaluate(() => { const g = SharksTest.game(); Object.assign(g, { gains: [], blast: 0, shield: false }); g.player.inv = 0; g.pilot.chew = 5; g.bullets.push({ x: g.player.x, y: SharksTest.engine.SHIP_Y, vx: 0, vy: 1 }); });
  await expect.poll(() => page.evaluate(() => SharksTest.leaving().length)).toBe(1);
  expect(await page.evaluate(() => SharksTest.game().pilot)).toBe(null);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the wreck: the ship steers and never shoots, a bumped wall says so, and the pearls are paid and told', async ({ page }) => {
  const problems = watchProblems(page);
  await open(page);
  await start(page);
  await toStage(page, 5);
  await expect.poll(() => banner(page)).toBe('Stage 5: The wreck | Nothing can hurt you, collect all 36 pearls!');
  const shots = await page.evaluate(() => SharksTest.game().shots);
  await expect.poll(() => page.evaluate(() => SharksTest.game().phase), { timeout: 8000 }).toBe('bonus');
  await page.keyboard.down(' ');
  await page.keyboard.down('ArrowRight');
  await expect.poll(() => page.evaluate(() => SharksTest.game().player.x)).toBeGreaterThan(300);
  await page.keyboard.up('ArrowRight');
  expect(await page.evaluate(() => SharksTest.game().shots)).toBe(shots);
  await page.keyboard.up(' ');
  // Into a wall with five pearls.
  await page.evaluate(() => {
    const g = SharksTest.game(), E = SharksTest.engine;
    g.wreck.got = g.wreck.got.map((_, i) => i < 5); g.bonusHits = 5; g.wreck.d = E.WRECK_AHEAD + 90 - 40;
    g.player.x = E.wreckWalls(g)[0].x + 70;
  });
  await expect.poll(() => words(page)).toContain('−3 pearls');
  // The end of it, with 2 pearls kept.
  await page.evaluate(() => { const g = SharksTest.game(), E = SharksTest.engine; g.wreck.d = E.WRECK_AHEAD + E.WRECK_LEN + 55; g.bonusHits = 2; });
  await expect.poll(() => banner(page)).toBe('You got 2 of 36 pearls | +200 bonus');
  await expect(page.locator('#score')).toHaveText('200');
  // The end window counts them.
  await toStage(page, 6);
  await page.evaluate(() => { const g = SharksTest.game(); g.ships = 1; Object.assign(g, { gains: [], shield: false }); g.player.inv = 0; g.bullets.push({ x: g.player.x, y: SharksTest.engine.SHIP_Y, vx: 0, vy: 1 }); });
  await expect(page.locator('body')).toHaveAttribute('data-state', 'over', { timeout: 10000 });
  await expect(page.getByText(/Cleared 5 stages, took out \d+ sharks? and collected 2 pearls\. \d+% of your shots hit\./)).toBeVisible();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a game paused before the wreck and the whirlpool were here opens: a second ship is a spare one, a bonus stage starts over', async ({ page }) => {
  await open(page);
  // The way a game was saved then.
  const put = (stage, phase, player) => page.evaluate(([stage, phase, player]) => {
    const E = SharksTest.engine, g = E.create({ seed: 3, stage: stage === 5 ? 4 : stage });
    for (let i = 0; i < 40; i++) E.step(g, 0.05, {});
    const f = JSON.parse(JSON.stringify(E.freeze(g)));
    for (const k of ['pool', 'pilot', 'bubble', 'bubbleT', 'wreck', 'pearls']) delete f[k];
    Object.assign(f, { v: 4, stage, phase, score: 3210, captive: null, haul: null, rescue: null, gains: ['rapid'], bonus: stage === 5 });
    Object.assign(f.player, player);
    localStorage.setItem(`paused.sharks.${ArcadePaused.owner()}`, JSON.stringify({ state: f, detail: 'x', at: Date.now(), stamp: 'cccccccccccc', sent: false }));
  }, [stage, phase, player]);
  await put(4, 'enter', { twin: true });
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => inner(page)).toBe('held');
  await expect(page.locator('#ships')).toHaveText('🚀×4');
  await expect(page.locator('#score')).toHaveText('3,210');
  expect(await page.evaluate(() => SharksTest.game().gains.join())).toBe('rapid');
  await put(5, 'bonus', { twin: false });
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => inner(page)).toBe('held');
  await expect(page.locator('#stageMsg')).toContainText('Paused on stage 5 with 3,210 points.');
  await page.locator('#continueBtn').click();
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  // It says where you are, since the stage is only just starting.
  expect(await banner(page)).toContain('Stage 5: The wreck');
});

test('on a device that asks for less motion, nothing new shakes the screen or rushes by', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const problems = watchProblems(page);
  await open(page);
  await start(page);
  // Two pictures a moment apart, with the game itself standing still: the whirlpool turns gently and its lane is steady,
  // so little changes between them.
  await toStage(page, 4);
  await spin(page, 230);
  const moved = await page.evaluate(async () => {
    const g = SharksTest.game(), E = SharksTest.engine, step = E.step;
    Object.assign(g.pool, { t: 2, fed: 3, warn: 0.5 });
    for (const e of g.enemies) if (e.id !== g.pool.id) e.state = 'dead';
    g.pshots = []; g.player.x = 230;
    E.step = q => { q.events = []; return q; };
    SharksTest.banner() && (SharksTest.banner().t = 0.001);
    const c = document.getElementById('canvas'), wait = ms => new Promise(r => setTimeout(r, ms)), frame = () => new Promise(r => requestAnimationFrame(r));
    const strip = () => { const k = c.width / 360; return c.getContext('2d').getImageData(Math.round(206 * k), Math.round(400 * k), Math.round(48 * k), Math.round(40 * k)).data; };
    await wait(300); await frame();
    const a = strip().slice(); let most = 0;
    for (let i = 0; i < 12; i++) { await frame(); const b = strip(); let d = 0; for (let j = 0; j < a.length; j += 4) d += Math.abs(a[j] - b[j]); most = Math.max(most, d / (a.length / 4)); }
    E.step = step;
    return most;
  });
  expect(moved).toBeLessThan(1);
  expect(problems, problems.join('\n')).toEqual([]);
});
