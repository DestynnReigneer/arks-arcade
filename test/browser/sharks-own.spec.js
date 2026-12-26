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
  g.phase = 'attack'; g.attackAt = g.time; g.diveT = 9999; g.bubbleT = 9999; g.whirlT = 9999;
  for (const e of g.enemies) e.state = 'slot';
}, stage);
// A hammerhead stops at x and starts to spin.
const spin = (page, x) => page.evaluate(at => {
  const g = SharksTest.game(), E = SharksTest.engine, e = g.enemies.find(k => k.kind === 'hammer');
  Object.assign(e, { state: 'whirl', x: at, y: E.WHIRL_Y, hp: 2 });
  g.pool = { id: e.id, x: at, y: E.WHIRL_Y + E.POOL_DROP, t: 0, fed: 0, warn: 0, spit: 0, next: 0, ring: 0 };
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
  // (A finger shoots as it steers, so the hammerhead is kept whole.)
  await expect.poll(() => page.evaluate(() => { const g = SharksTest.game(), e = g.pool && g.enemies.find(k => k.id === g.pool.id); if (e) e.hp = 2; return g.player.x; }), { timeout: 8000, intervals: [30] }).toBeGreaterThan(160);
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

// The game stands still, set up by `set`, and the picture is read for a dozen frames at each spot: is any of them that color?
const seenAt = (page, set, spots) => page.evaluate(async ([set, spots]) => {
  const g = SharksTest.game(), E = SharksTest.engine, step = E.step;
  E.step = q => { q.events = []; return q; };
  new Function('g', 'E', set)(g, E);
  const c = document.getElementById('canvas'), k = c.width / 360, got = spots.map(() => false), frame = () => new Promise(r => requestAnimationFrame(r));
  await frame();
  for (let i = 0; i < 12; i++) {
    await frame();
    spots.forEach(([x, y, color], n) => {
      const d = c.getContext('2d').getImageData(Math.round(x * k) - 1, Math.round(y * k) - 1, 3, 3).data, want = [1, 3, 5].map(j => parseInt(color.slice(j, j + 2), 16));
      for (let p = 0; p < d.length; p += 4) if (want.every((v, j) => Math.abs(d[p + j] - v) < 26)) got[n] = true;
    });
  }
  E.step = step;
  return got;
}, [set, spots]);

test('the ring around a spinning hammerhead is white while shots bounce off, and loses a part with each hit', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });      // (it holds still, with its eyes and tail off the spots read)
  const problems = watchProblems(page);
  await open(page);
  await start(page);
  await toStage(page, 4);
  await spin(page, 230);
  // The middle of each third of the ring.
  const thirds = color => [-30, 90, 210].map(a => [230 + 28 * Math.cos(a * Math.PI / 180), 214 + 28 * Math.sin(a * Math.PI / 180), color]);
  const ring = (t, more, hp, color) => seenAt(page, `g.player.inv = 9999; const e = g.enemies.find(k => k.state === 'whirl'); e.hp = ${hp}; e.ang = Math.PI * 2 / 3; for (const o of g.enemies) if (o !== e) o.state = 'dead'; g.pshots = []; Object.assign(g.pool, { t: ${t}, ring: ${more} })`, thirds(color));
  expect(await ring(0.8, 0, 3, '#ffffff')).toEqual([true, true, true]);
  expect(await ring(2, 0, 3, '#ff4f7a')).toEqual([true, true, true]);
  expect(await ring(2, 0, 3, '#ffffff')).toEqual([false, false, false]);
  expect(await ring(2, 0.4, 2, '#ffffff')).toEqual([true, true, false]);
  expect(await ring(2, 0, 2, '#ff4f7a')).toEqual([true, true, false]);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('"Look out!" goes the moment the whirlpool closes', async ({ page }) => {
  const problems = watchProblems(page);
  await open(page);
  await start(page);
  await toStage(page, 4);
  await page.evaluate(() => { SharksTest.game().player.inv = 0; });
  await spin(page, 230);
  const seen = await page.evaluate(() => new Promise(done => {
    const g = SharksTest.game(), E = SharksTest.engine, got = { left: 0, after: null }, until = performance.now() + 8000, word = () => SharksTest.floats().find(f => f.text === 'Look out!');
    Object.assign(g.pool, { t: 1.6, fed: 4 });
    const look = () => {
      if (g.pool) {
        g.player.x = g.pool.x;
        const e = g.enemies.find(k => k.id === g.pool.id);
        // (Said just now, and then its hammerhead is taken out.)
        if (word() && !got.left) { got.left = word().life; e.hp = 1; g.pool.ring = 0; g.pshots.push({ x: e.x, y: e.y, vx: 0, vy: 540, vol: g.nextVol++, ok: false }); }
      } else if (got.left) { got.after = SharksTest.floats().map(f => f.text); done(got); return; }
      if (performance.now() > until) done(got); else requestAnimationFrame(look);
    };
    look();
  }));
  expect(seen.left).toBeGreaterThan(0.5);
  expect(seen.after).not.toBe(null);
  expect(seen.after).not.toContain('Look out!');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the pilot fish never hides a shot or the ship', async ({ page }) => {
  const problems = watchProblems(page);
  await open(page);
  await start(page);
  await toStage(page, 4);
  for (const chew of [0, 9]) {
    const at = `g.player.x = 200; g.player.inv = 0; g.shield = false; g.enemies = []; g.pshots = []; g.capsules = [];`;
    // A tooth and a shot spat back, over the fish; and the ship's window, with the fish right on it.
    expect(await seenAt(page, `${at} g.pilot = { x: 80, y: 330, ang: 0, chew: ${chew}, rest: 5 }; g.bullets = [{ x: 82, y: 330, vx: 0, vy: 1 }]`, [[82, 328, '#ff8fb5']])).toEqual([true]);
    expect(await seenAt(page, `${at} g.pilot = { x: 80, y: 330, ang: 0, chew: ${chew}, rest: 5 }; g.bullets = [{ x: 79, y: 330, vx: 0, vy: 1, spat: true }]`, [[79, 330, '#fff36b']])).toEqual([true]);
    expect(await seenAt(page, `${at} g.bullets = []; g.pilot = { x: 200, y: E.SHIP_Y - 2, ang: 0, chew: ${chew}, rest: 5 }`, [[200, 491.5, '#2de2e6']])).toEqual([true]);
  }
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a mouse that slides off the game keeps the ship away from an open whirlpool', async ({ page }, info) => {
  test.skip(info.project.name !== 'laptop', 'A mouse.');
  const problems = watchProblems(page);
  await open(page);
  await start(page);
  await toStage(page, 4);
  const at = await page.evaluate(() => { const r = document.getElementById('canvas').getBoundingClientRect(), k = r.width / 360; const g = SharksTest.game(); g.player.x = 150; g.player.inv = 9999; return { x: r.left + 150 * k, y: r.top + r.height * 0.8, stage: document.getElementById('stage').getBoundingClientRect().top }; });
  await page.mouse.move(at.x, at.y);
  await expect.poll(() => page.evaluate(() => Math.round(SharksTest.game().player.x))).toBe(150);
  // Straight up, off the top of the game, before the whirlpool is there.
  await page.mouse.move(at.x, at.stage - 12);
  await spin(page, 230);
  await expect.poll(() => page.evaluate(() => { const g = SharksTest.game(); return !!g.pool && g.pool.t > 2.6; }), { timeout: 10000 }).toBe(true);
  const kept = await page.evaluate(() => SharksTest.game().player.x);
  expect(kept).toBeGreaterThan(152);      // (it lags toward the whirlpool, as it does with the mouse on the game)
  expect(kept).toBeLessThan(185);
  // An arrow takes over.
  await page.keyboard.down('ArrowLeft');
  await expect.poll(() => page.evaluate(() => SharksTest.game().player.x)).toBeLessThan(80);
  await page.keyboard.up('ArrowLeft');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the big words step aside for Paused, and come back', async ({ page }) => {
  const problems = watchProblems(page);
  await open(page);
  await start(page);
  await toStage(page, 5);
  await expect.poll(() => page.evaluate(() => SharksTest.bannerShown() && /The wreck/.test(SharksTest.banner().title))).toBe(true);
  await page.keyboard.press('p');
  await expect.poll(() => inner(page)).toBe('paused');
  // (Read off the picture too: no white letters where the words were.)
  const white = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => {
    const c = document.getElementById('canvas'), k = c.width / 360, d = c.getContext('2d').getImageData(Math.round(60 * k), Math.round(224 * k), Math.round(240 * k), Math.round(28 * k)).data;
    let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 225 && d[i + 1] > 225 && d[i + 2] > 225) n++;
    done(n / (d.length / 4));
  })));
  expect(await page.evaluate(() => [!!SharksTest.banner(), SharksTest.bannerShown()])).toEqual([true, false]);
  expect(await white()).toBeLessThan(0.005);
  await page.keyboard.press('p');
  await expect.poll(() => page.evaluate(() => SharksTest.bannerShown())).toBe(true);
  await expect.poll(white).toBeGreaterThan(0.02);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a chewing pilot fish shows it, big enough for a phone: a ring that runs down, and crumbs', async ({ page }, info) => {
  const problems = watchProblems(page);
  await open(page);
  await start(page);
  await toStage(page, 4);
  await page.evaluate(() => { const g = SharksTest.game(); g.player.inv = 9999; g.pilot = { x: 180, y: 470, ang: 0, chew: 14, rest: 5 }; });
  await expect.poll(() => page.evaluate(() => SharksTest.crumbs().length)).toBeGreaterThan(0);
  const look = chew => page.evaluate(chew => new Promise(done => {
    const g = SharksTest.game(), E = SharksTest.engine, step = E.step;
    E.step = q => { q.events = []; return q; };
    g.enemies = []; g.player.x = 330; g.pilot = { x: 120, y: 330, ang: 0, chew, rest: 5 };
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const c = document.getElementById('canvas'), k = c.width / 360, r = 15 * SharksTest.fishSize();
      const gold = (x, y) => { const d = c.getContext('2d').getImageData(Math.round(x * k) - 1, Math.round(y * k) - 1, 3, 3).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 160 && d[i + 2] < 110) n++; return n > 3; };
      const got = { right: gold(120 + r, 330), left: gold(120 - r, 330), size: SharksTest.fishSize() * c.getBoundingClientRect().width / 360 };
      E.step = step; done(got);
    }));
  }), chew);
  expect(await look(13.9)).toMatchObject({ right: true, left: true });
  expect(await look(6)).toMatchObject({ right: true, left: false });
  const free = await look(0);
  expect(free).toMatchObject({ right: false, left: false });
  // About 23 units long before it's made bigger: never under 30 pixels on the screen.
  expect(free.size * 23).toBeGreaterThan(30);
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
    for (const k of ['pool', 'pilot', 'bubble', 'bubbleT', 'whirlT', 'late', 'wreck', 'pearls']) delete f[k];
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
