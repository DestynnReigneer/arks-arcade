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
// Plays until there is a score worth keeping, with a ship that can't be lost meanwhile.
async function score(page) {
  await page.evaluate(() => { SharksTest.game().player.inv = 9999; });
  await page.keyboard.down(' ');
  await expect.poll(() => page.evaluate(() => SharksTest.game().score), { timeout: 30000 }).toBeGreaterThan(0);
  await page.keyboard.up(' ');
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
    g.ships = 1; g.player.twin = false; g.player.inv = 0;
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
  expect(stored.state.v).toBe(2);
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

test('a shark bomb: Enter or Space on the focused bomb button does nothing to it, B sets it off, and a pause forgets a press', async ({ page }) => {
  const problems = watchProblems(page);
  await openAsGuest(page);
  await start(page);
  await page.evaluate(() => { const g = SharksTest.game(); g.bombs = 2; g.player.inv = 9999; });
  // Sharks on the screen, so a bomb could go off right away.
  await expect.poll(() => page.evaluate(() => SharksTest.engine.alive(SharksTest.game()).some(e => e.state !== 'wait' && e.y > 0 && e.y < 500)), { timeout: 10000 }).toBe(true);
  await page.locator('#bombBtn').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press(' ');
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => { const g = SharksTest.game(); return [g.bombs, g.bombWait]; })).toEqual([2, false]);
  await page.locator('#bombBtn').blur();
  await page.keyboard.press('b');
  await expect.poll(() => page.evaluate(() => SharksTest.game().bombs)).toBe(1);
  // A press that hasn't reached the game yet is dropped by a pause, not saved for later. (Both in one go, so no
  // frame of the game runs between them.)
  await page.evaluate(() => {
    document.getElementById('bombBtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', bubbles: true, cancelable: true }));
  });
  await expect(page.locator('#stageMsg')).toContainText('Paused');
  await page.keyboard.press('p');
  await expect.poll(() => inner(page), { timeout: 6000 }).toBe('playing');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => SharksTest.game().bombs)).toBe(1);
  expect(problems, problems.join('\n')).toEqual([]);
});
