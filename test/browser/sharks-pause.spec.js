'use strict';

// Space Sharks keeps the game you were in: Back, a reload or the page closing pauses it, it waits on the start
// screen with Continue and New game, and picking it up counts 3, 2, 1 first. What the arcade keeps for a profile
// is the server's job (test/continue.test.js); here the page is checked.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const state = page => page.evaluate(() => document.body.dataset.state);
const inner = page => page.evaluate(() => SharksTest.state());
const kept = page => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.sharks.')).length);

async function openAsGuest(page, path = '/sharks.html') {
  await quietFonts(page);
  await openPage(page, path);
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
}
async function start(page) {
  await expect(async () => {
    await page.keyboard.press(' ');
    await expect.poll(() => state(page), { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });
}
// Gets a score worth keeping, with a ship that can't be lost meanwhile. It doesn't wait for the ship's own shots to
// find a shark (on a slow machine that alone took most of a test's 30 seconds): once a shark that one hit takes out
// is on the screen, a shot is put right on it, and the game itself pays for it as usual.
async function score(page) {
  await page.evaluate(() => { SharksTest.game().player.inv = 9999; });
  await expect.poll(() => page.evaluate(() => {
    const g = SharksTest.game(), E = SharksTest.engine;
    const e = E.alive(g).find(x => x.state !== 'wait' && x.hp === 1 && !x.carry && x.y > 20 && x.y < 400 && x.x > 10 && x.x < E.W - 10);
    if (e && !g.score) g.pshots.push({ x: e.x, y: e.y, vx: 0, vy: 540, vol: g.nextVol++, ok: false });
    return g.score;
  }), { timeout: 10000 }).toBeGreaterThan(0);
}

test('How to play waits to be asked for: it does not open by itself on a first visit', async ({ page }) => {
  await openAsGuest(page);
  await expect(page.locator('.tut-x')).toBeHidden();
  await page.locator('#helpBtn').evaluate(b => b.click());
  await expect(page.locator('.tut-x')).toBeVisible();
});

test('Back pauses the game and keeps it, and Continue counts down before it moves again', async ({ page }) => {
  const problems = watchProblems(page);
  await openAsGuest(page);
  // Continue and New game are only there when a paused game is waiting.
  await expect(page.locator('#continueBtn')).toBeHidden();
  await expect(page.locator('#newBtn')).toBeHidden();
  await start(page);
  await page.keyboard.press('p');
  await expect(page.locator('#stageMsg')).toContainText('Paused');
  await expect(page.locator('#continueBtn')).toBeHidden();
  await expect(page.locator('#newBtn')).toBeHidden();
  await page.keyboard.press('p');
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  await score(page);
  await page.goBack();
  await expect.poll(() => state(page)).toBe('held');
  expect(new URL(page.url()).pathname).toBe('/sharks.html');
  const before = await page.evaluate(() => ({ score: SharksTest.game().score, time: SharksTest.game().time }));
  await expect(page.locator('#stageMsg')).toContainText(/Paused on stage 1 with [\d,]+ points?\./);
  await expect(page.locator('#continueBtn')).toBeVisible();
  await expect(page.locator('#newBtn')).toBeVisible();
  expect(await kept(page)).toBe(1);
  // Nothing moves while it waits.
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => SharksTest.game().time)).toBe(before.time);

  await page.locator('#continueBtn').click();
  expect(await inner(page)).toBe('counting');
  // The kept copy goes the moment the game is picked up, and the game stands still through the count.
  expect(await kept(page)).toBe(0);
  expect(await page.evaluate(() => SharksTest.game().time)).toBe(before.time);
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  await expect.poll(() => page.evaluate(() => SharksTest.game().time)).toBeGreaterThan(before.time);
  expect(await page.evaluate(() => SharksTest.game().score)).toBeGreaterThanOrEqual(before.score);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a reload comes back to the same game, and from its start screen Back leaves for the arcade', async ({ page }) => {
  await openAsGuest(page);
  await start(page);
  await score(page);
  const before = await page.evaluate(() => ({ score: SharksTest.game().score, stage: SharksTest.game().stage, sharks: SharksTest.engine.alive(SharksTest.game()).length }));
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => state(page)).toBe('held');
  const after = await page.evaluate(() => ({ score: SharksTest.game().score, stage: SharksTest.game().stage, sharks: SharksTest.engine.alive(SharksTest.game()).length }));
  expect(after.score).toBeGreaterThanOrEqual(before.score);
  expect(after.stage).toBe(before.stage);
  expect(after.sharks).toBeLessThanOrEqual(before.sharks);
  await expect(page.locator('#score')).toHaveText(after.score.toLocaleString('en-US'));
  // The pause button keeps a game too, and P picks it up through the same count.
  await page.locator('#continueBtn').click();
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  await page.keyboard.press('p');
  expect(await inner(page)).toBe('paused');
  expect(await kept(page)).toBe(1);
  await page.keyboard.press('p');
  expect(await inner(page)).toBe('counting');
  expect(await kept(page)).toBe(0);
  await page.keyboard.press('p');
  expect(await inner(page)).toBe('paused');
});

test('New game asks before a paused game is erased, with three answers', async ({ page }) => {
  await openAsGuest(page);
  await start(page);
  await score(page);
  await page.goBack();
  await expect.poll(() => state(page)).toBe('held');
  const card = page.locator('.ab-confirm');

  await page.locator('#newBtn').click();
  await expect(card).toContainText('You have a paused game. Starting a new game will erase it.');
  await expect(card.locator('button')).toHaveText(['Continue paused game', 'Start a new game anyway', 'Cancel']);
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toBeHidden();
  expect(await state(page)).toBe('held');
  expect(await kept(page)).toBe(1);
  // The device's Back is Cancel too: the page stays, and nothing is erased.
  await page.locator('#newBtn').click();
  await expect(card).toHaveCount(1);
  await page.evaluate(() => history.back());
  await expect(card).toHaveCount(0);
  expect(await state(page)).toBe('held');
  expect(await kept(page)).toBe(1);

  await page.locator('#newBtn').click();
  await page.keyboard.press('Escape');
  expect(await state(page)).toBe('held');

  await page.locator('#newBtn').click();
  await card.getByRole('button', { name: 'Continue paused game' }).click();
  expect(await inner(page)).toBe('counting');
  await page.keyboard.press('p');
  await page.goBack();
  await expect.poll(() => state(page)).toBe('held');

  await page.locator('#newBtn').click();
  await card.getByRole('button', { name: 'Start a new game anyway' }).click();
  await expect.poll(() => state(page)).toBe('ready');
  expect(await page.evaluate(() => SharksTest.game().score)).toBe(0);
  expect(await kept(page)).toBe(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  expect(await state(page)).toBe('ready');
});

test('a game that ends leaves nothing paused, and a kept game that can\'t be read is dropped', async ({ page }) => {
  await openAsGuest(page);
  await start(page);
  await page.keyboard.press('p');
  expect(await kept(page)).toBe(1);
  await page.keyboard.press('p');
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  await page.evaluate(() => {
    const g = SharksTest.game(), E = SharksTest.engine;
    g.ships = 1; g.player.inv = 0; g.gains = []; g.blast = 0; g.shield = false;
    g.bullets.push({ x: g.player.x, y: E.SHIP_Y, vx: 0, vy: 1 });
  });
  await expect(page.locator('body')).toHaveAttribute('data-state', 'over', { timeout: 10000 });
  expect(await kept(page)).toBe(0);
  await page.evaluate(() => localStorage.setItem(`paused.sharks.${ArcadePaused.owner()}`, JSON.stringify({ state: { v: 1, score: 'lots' }, detail: 'x', at: Date.now(), stamp: 'aaaaaaaa', sent: false })));
  await page.reload();
  await page.waitForLoadState('networkidle');
  expect(await state(page)).toBe('ready');
  await expect.poll(() => kept(page)).toBe(0);
});

test('someone signed in keeps the paused game with their profile, and it is handed out once', async ({ page }) => {
  const calls = [];
  let stored = null, gone = '';
  await page.route(/\/api\/paused\/sharks(\?.*)?$/, route => {
    const req = route.request(), asked = new URL(req.url()).searchParams.get('stamp');
    calls.push(`${req.method()} ${req.headers()['x-profile-token'] || '-'}`);
    let body = { ok: true };
    if (req.method() === 'PUT') { stored = JSON.parse(req.postData()); body = { ok: true, kept: true }; }
    else if (req.method() === 'DELETE') {
      const had = !!stored && (!asked || stored.stamp === asked);
      if (had) { gone = stored.stamp; stored = null; }
      body = { ok: true, had };
    } else body = { paused: stored ? { state: stored.state, detail: stored.detail, stamp: stored.stamp, at: Date.now() } : null, gone };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await openAsGuest(page);
  // The page plays as someone signed in from here on (the arcade under test has no sign-in of its own).
  await page.evaluate(() => { ArcadeProfile.token = () => 'test.token'; ArcadeProfile.get = () => ({ id: 'p1', name: 'Ana', token: 'test.token' }); });
  await start(page);
  await score(page);
  await page.keyboard.press('p');
  await expect.poll(() => calls.filter(c => c === 'PUT test.token').length).toBe(1);
  expect(stored.detail).toMatch(/^Paused on stage 1 with [\d,]+ points?$/);
  expect(stored.state.v).toBe(5);
  expect(stored.stamp).toMatch(/^[a-f0-9]{24}$/);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('paused.sharks.pp1')).sent)).toBe(true);
  // It's kept under that person on the device, so a guest there isn't handed it.
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.sharks.')))).toEqual(['paused.sharks.pp1']);

  // Another device has nothing kept on it: the arcade hands the game over, and it's a game the page can play on.
  const handed = await page.evaluate(async () => {
    const mine = localStorage.getItem('paused.sharks.pp1');
    localStorage.removeItem('paused.sharks.pp1');
    const found = await ArcadePaused.find('sharks');
    localStorage.setItem('paused.sharks.pp1', mine);
    const g = found && SharksTest.engine.thaw(found.state);
    return g ? { score: g.score, stage: g.stage, stamp: found.stamp } : null;
  });
  expect(calls).toContain('GET test.token');
  expect(handed).toEqual({ score: stored.state.score, stage: 1, stamp: stored.stamp });

  // That other device picks it up first. This one is told so, and gets a fresh start screen.
  gone = stored.stamp; stored = null;
  await page.keyboard.press('p');
  await expect(page.locator('.toast, .ak-toast, [role="status"]').filter({ hasText: 'This game was picked up somewhere else.' }).first()).toBeVisible();
  await expect.poll(() => state(page)).toBe('ready');
  expect(await page.evaluate(() => SharksTest.game().score)).toBe(0);
  expect(await kept(page)).toBe(0);
  // A copy still on a device after its game went somewhere else isn't offered again.
  await page.evaluate(g => localStorage.setItem('paused.sharks.pp1', JSON.stringify({ state: { v: 1 }, detail: '', at: 1, stamp: g, sent: false })), gone);
  expect(await page.evaluate(() => ArcadePaused.find('sharks'))).toBe(null);
  expect(await kept(page)).toBe(0);
});

test('pausing again before the arcade has answered a pickup still keeps the game', async ({ page }) => {
  let stored = null, gone = '', slow = false;
  await page.route(/\/api\/paused\/sharks(\?.*)?$/, async route => {
    const req = route.request(), asked = new URL(req.url()).searchParams.get('stamp');
    let body = { ok: true };
    if (req.method() === 'PUT') { stored = JSON.parse(req.postData()); body = { ok: true, kept: true }; }
    else if (req.method() === 'DELETE') {
      if (slow) await new Promise(r => setTimeout(r, 2500));
      const had = !!stored && (!asked || stored.stamp === asked);
      if (had) { gone = stored.stamp; stored = null; }
      body = { ok: true, had };
    } else body = { paused: stored ? { state: stored.state, detail: stored.detail, stamp: stored.stamp, at: Date.now() } : null, gone };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
  });
  await openAsGuest(page);
  await page.evaluate(() => { ArcadeProfile.token = () => 'test.token'; ArcadeProfile.get = () => ({ id: 'p1', name: 'Ana', token: 'test.token' }); });
  await start(page);
  await score(page);
  await page.keyboard.press('p');
  await expect.poll(() => !!stored).toBe(true);
  const first = stored.stamp;
  // Continue, and pause again while the arcade is still answering.
  slow = true;
  await page.keyboard.press('p');
  expect(await inner(page)).toBe('counting');
  await page.keyboard.press('p');
  expect(await inner(page)).toBe('paused');
  // It's on the device straight away, and with the arcade once the pickup is answered.
  expect(await kept(page)).toBe(1);
  await expect.poll(() => stored && stored.stamp !== first, { timeout: 8000 }).toBe(true);
  expect(gone).toBe(first);
  expect(await inner(page)).toBe('paused');
});

test('a paused game belongs to whoever paused it: another guest on the device is not handed it', async ({ page }) => {
  await openAsGuest(page);
  const first = await page.evaluate(() => ArcadePaused.owner());
  await start(page);
  await score(page);
  await page.goBack();
  await expect.poll(() => state(page)).toBe('held');
  // Someone else is picked while it waits: the start screen is theirs, with nothing paused on it.
  await page.evaluate(() => { const p = ArcadeProfile.get(); ArcadeProfile.set({ ...p, name: 'Kim' }); });
  await expect.poll(() => state(page)).toBe('ready');
  await expect(page.locator('#continueBtn')).toBeHidden();
  expect(await page.evaluate(() => SharksTest.game().score)).toBe(0);
  expect(await page.evaluate(() => ArcadePaused.owner())).not.toBe(first);
  await page.reload();
  await page.waitForLoadState('networkidle');
  expect(await state(page)).toBe('ready');
  // The first guest's game is still theirs when they're back.
  expect(await page.evaluate(k => !!localStorage.getItem(`paused.sharks.${k}`), first)).toBe(true);
  // It waits 30 days. One day short of that it's still there; past it, the next look clears it away.
  const age = days => page.evaluate(([k, d]) => {
    const rec = JSON.parse(localStorage.getItem(`paused.sharks.${k}`));
    localStorage.setItem(`paused.sharks.${k}`, JSON.stringify({ ...rec, at: Date.now() - d * 864e5 }));
  }, [first, days]);
  await age(29);
  await page.reload();
  await page.waitForLoadState('networkidle');
  expect(await page.evaluate(k => !!localStorage.getItem(`paused.sharks.${k}`), first)).toBe(true);
  await age(31);
  // Only guests' old copies are cleared: a profile's copy stays however old it is, and another game's old guest copy goes too.
  await page.evaluate(() => {
    const old = days => JSON.stringify({ state: { v: 1 }, detail: 'x', at: Date.now() - days * 864e5, stamp: 'bbbbbbbb', sent: true });
    localStorage.setItem('paused.sharks.p999999', old(400));
    localStorage.setItem('paused.bricks.g:someone', old(31));
  });
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => page.evaluate(k => !!localStorage.getItem(`paused.sharks.${k}`), first)).toBe(false);
  expect(await page.evaluate(() => [!!localStorage.getItem('paused.sharks.p999999'), !!localStorage.getItem('paused.bricks.g:someone')])).toEqual([true, false]);
});

test('a second tab is told the game was picked up, and the keys continue from the start screen', async ({ page, context }, info) => {
  await openAsGuest(page);
  await start(page);
  await score(page);
  await page.goBack();
  await expect.poll(() => state(page)).toBe('held');
  const other = await context.newPage();
  await quietFonts(other);
  await openPage(other, '/sharks.html');
  await expect.poll(() => state(other)).toBe('held');
  // With a keyboard, Space carries on without reaching for the mouse.
  if (info.project.name === 'laptop') await page.keyboard.press(' ');
  else await page.locator('#continueBtn').click();
  expect(await inner(page)).toBe('counting');
  await other.locator('#continueBtn').click();
  await expect.poll(() => state(other)).toBe('ready');
  expect(await other.evaluate(() => SharksTest.game().score)).toBe(0);
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  await other.close();
});

test('the ship can be moved during the count, and nothing else moves', async ({ page }) => {
  await openAsGuest(page);
  await start(page);
  await page.keyboard.press('p');
  const before = await page.evaluate(() => ({ x: SharksTest.game().player.x, time: SharksTest.game().time }));
  await page.keyboard.press('p');
  await page.keyboard.down('ArrowLeft');
  await expect.poll(() => page.evaluate(() => SharksTest.game().player.x)).toBeLessThan(before.x - 20);
  expect(await inner(page)).toBe('counting');
  expect(await page.evaluate(() => SharksTest.game().time)).toBe(before.time);
  await page.keyboard.up('ArrowLeft');
});

test.describe('a phone turned sideways', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the game pauses and asks for the phone to be upright, then counts down when it is', async ({ page }) => {
    await openAsGuest(page);
    await expect(page.locator('#turnMsg')).toBeHidden();
    await page.locator('#stage').tap();
    await expect.poll(() => state(page)).toBe('playing');
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(() => inner(page)).toBe('paused');
    await expect(page.locator('#turnMsg')).toBeVisible();
    await expect(page.locator('#turnMsg')).toHaveText('Turn your device upright to play.');
    // The top bar still works there.
    await expect(page.locator('.ah-back')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('#turnMsg')).toBeHidden();
    await expect.poll(() => inner(page)).toBe('counting');
    await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
    // An upright phone in split screen is wider than tall, and still upright.
    await page.setViewportSize({ width: 412, height: 340 });
    await page.waitForTimeout(300);
    await expect(page.locator('#turnMsg')).toBeHidden();
    expect(await inner(page)).toBe('playing');
  });
});

test('there is no bomb button, and blast shots and the specials go off on the page and come back after a reload', async ({ page }) => {
  const problems = watchProblems(page);
  await openAsGuest(page);
  await expect(page.locator('#bombBtn')).toHaveCount(0);
  await expect(page.locator('.keys-hint')).not.toContainText('bomb');
  await start(page);
  await page.evaluate(() => { SharksTest.game().player.inv = 9999; });
  // Sharks on the screen, then blast shots on, a comet in the line, a frozen shark and an ink cloud.
  await expect.poll(() => page.evaluate(() => SharksTest.engine.alive(SharksTest.game()).filter(e => e.state !== 'wait' && e.y > 20 && e.y < 400).length), { timeout: 10000 }).toBeGreaterThan(3);
  await page.evaluate(() => {
    const g = SharksTest.game(), E = SharksTest.engine;
    const seen = E.alive(g).filter(e => e.state !== 'wait' && e.y > 20 && e.y < 400);
    g.blast = E.BLAST_TIME;
    seen[1].carry = 'comet'; seen[2].frozen = E.FREEZE_TIME;
    g.inks.push({ x: seen[3].x, y: seen[3].y, t: E.INK_TIME });
  });
  await page.waitForTimeout(150);
  // B does nothing anymore.
  await page.keyboard.press('b');
  expect(await inner(page)).toBe('playing');
  // A shark is given a battery and shot in the same moment, and the lightning starts jumping. (Watched frame by
  // frame in the page, since a whole chain is over in about half a second; a shot that misses a moving shark is
  // sent again.)
  const zapped = await page.evaluate(() => new Promise(done => {
    const g = SharksTest.game(), E = SharksTest.engine;
    const e = E.alive(g).find(x => x.state !== 'wait' && !x.carry && !x.frozen && x.y > 20 && x.y < 400 && x.x > 10 && x.x < E.W - 10);
    if (!e) { done(false); return; }
    Object.assign(e, { carry: 'battery', hp: 1 });
    const fire = () => g.pshots.push({ x: e.x, y: e.y, vx: 0, vy: 540, vol: g.nextVol++, ok: false });
    fire();
    const until = performance.now() + 5000;
    let frames = 0;
    const look = () => {
      if (g.zaps.length > 0) done(true);
      else if (performance.now() > until || e.state === 'dead') done(g.zaps.length > 0);
      else { if (++frames % 10 === 0) fire(); requestAnimationFrame(look); }
    };
    requestAnimationFrame(look);
  }));
  expect(zapped).toBe(true);
  // And a puffer's spikes in flight.
  await page.evaluate(() => { const g = SharksTest.game(), E = SharksTest.engine; for (let i = 0; i < 8; i++) g.spikes.push({ x: 180, y: 300, vx: Math.cos(i * Math.PI / 4) * E.SPIKE_SPEED, vy: Math.sin(i * Math.PI / 4) * E.SPIKE_SPEED }); });
  await page.keyboard.press('p');
  expect(await inner(page)).toBe('paused');
  const kept1 = await page.evaluate(() => JSON.parse(localStorage.getItem(`paused.sharks.${ArcadePaused.owner()}`)).state);
  expect(kept1.v).toBe(5);
  expect(kept1.blast).toBeGreaterThan(0);
  expect(kept1.inks.length).toBe(1);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => state(page)).toBe('held');
  // (The lightning or a burst may have taken the comet's shark out before the pause: the kept copy says what's left.)
  const sum = s => ({ blast: s.blast, inks: s.inks.length, spikes: s.spikes.length, zaps: s.zaps.length, carry: s.enemies.filter(e => e.carry).map(e => e.carry).join(), frozen: s.enemies.filter(e => e.frozen > 0).length });
  expect(await page.evaluate(() => { const g = SharksTest.game(); return { blast: g.blast, inks: g.inks.length, spikes: g.spikes.length, zaps: g.zaps.length, carry: g.enemies.filter(e => e.carry).map(e => e.carry).join(), frozen: g.enemies.filter(e => e.frozen > 0).length }; })).toEqual(sum(kept1));
  await page.locator('#continueBtn').click();
  // (The 3, 2, 1 counts in frames, at most 0.05 seconds each, so on a slow machine drawing few frames it takes much
  // longer than 2.4 seconds: the same 20 seconds the other tests here give it.)
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  await page.waitForTimeout(500);
  expect(problems, problems.join('\n')).toEqual([]);
});

// Watches the blast shots' timer for a while, frame by frame: how often it was dimmed, its colors, and every word
// the game drew meanwhile.
const watchTimer = (page, ms) => page.evaluate(ms => new Promise(done => {
  const seen = { dim: 0, lit: 0, gone: 0, ending: 0, colors: [], words: [] };
  const P = CanvasRenderingContext2D.prototype, was = P.fillText;
  P.fillText = function (t, ...rest) { if (!seen.words.includes(t)) seen.words.push(t); return was.call(this, t, ...rest); };
  const until = performance.now() + ms;
  const look = () => {
    const t = SharksTest.blastTimer();
    if (!t) seen.gone++;
    else { if (t.dim) seen.dim++; else seen.lit++; if (t.ending) seen.ending++; if (!seen.colors.includes(t.color)) seen.colors.push(t.color); }
    if (performance.now() < until) requestAnimationFrame(look); else { P.fillText = was; done(seen); }
  };
  requestAnimationFrame(look);
}), ms);

test("blast shots' timer has its name, blinks for the last 5 seconds and then goes away without a word", async ({ page }) => {
  const problems = watchProblems(page);
  await openAsGuest(page);
  await start(page);
  await page.evaluate(() => { SharksTest.game().player.inv = 9999; });
  await expect.poll(() => page.evaluate(() => SharksTest.game().phase), { timeout: 10000 }).not.toBe('intro');
  const blast = secs => page.evaluate(s => { SharksTest.game().blast = s; }, secs);
  await blast(9);
  const early = await watchTimer(page, 600);
  expect(early).toMatchObject({ dim: 0, gone: 0, ending: 0, colors: ['#ff4d2e'] });
  expect(early.words).toContain('Blast shots');
  await blast(4.9);
  const late = await watchTimer(page, 1800);
  expect(late.dim).toBeGreaterThan(0);
  expect(late.lit).toBeGreaterThan(0);
  // It holds still while the game is paused.
  await page.keyboard.press('p');
  expect((await watchTimer(page, 900)).dim).toBe(0);
  // A device that asks for less motion gets one steady color change instead.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('p');
  await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
  await blast(4.9);
  expect(await watchTimer(page, 1200)).toMatchObject({ dim: 0, gone: 0, colors: ['#ffffff'] });
  await blast(0.2);
  const end = await watchTimer(page, 1500);
  expect(end.gone).toBeGreaterThan(0);
  expect(end.words.join(' ')).not.toMatch(/ran out|run out/);
  expect(problems, problems.join('\n')).toEqual([]);
});
