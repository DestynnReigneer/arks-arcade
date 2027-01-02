'use strict';

// The games played on the TV itself (public/tv-play.js), at 1920 by 1080 with
// the ARKS TV app's user agent: the cabinet game (Tumbler Rumble) and the classics (Snake, Dino Dash, Block Drop, Brick
// Breaker, Space Sharks, Tower Defense, Sudoku, Chess). Each one is opened, started and
// played a little with only the remote's arrows and OK (arrow keys and
// Enter), and a pretend game controller (navigator.getGamepads, the way the
// TV app's controller reaches the page) presses the buttons that aren't the
// remote's. Where a run ends quickly, the end window asks "Who played?" with
// the family's pictures and Guest, and the score goes on the board under the
// person picked with the arrows and OK.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const FAKE = `http://localhost:${PORT + 1}`;   // the pretend ARKS ID (serve.js)
const TV_UA = 'Mozilla/5.0 (Linux; Android 11; SHIELD Android TV Build/RQ1A.210105.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Safari/537.36 ARKS-TV/1.0.0';

test.use({ userAgent: TV_UA, viewport: { width: 1920, height: 1080 }, isMobile: false, hasTouch: false });
test.beforeEach(({}, info) => {
  info.skip(info.project.name !== 'laptop', 'TV tests run once, at TV size');
  info.setTimeout(120000);
});

const fake = (p, body) => fetch(FAKE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());

// One TV per worker, set up the way an admin does it: the TV shows a code
// and the pretend admin's phone approves it, for kids, so it reports the games
// that are played (an adults' TV has nothing to report). Every test then opens its
// game on that TV (its sign-in is kept and reused), so the tests don't each
// ask for a new code (the arcade allows 30 new codes in 10 minutes).
let signedInTv = null;
async function pairTv(page) {
  const code = page.locator('.tv-pair .tv-code');
  await expect(code).toBeVisible();
  const userCode = (await code.textContent()).replace(/\s/g, '');
  expect((await fake('/test/tv/approve', { userCode, as: 'shed' })).ok).toBe(true);
  await expect(page.locator('#tvBar')).toContainText('Shed TV', { timeout: 20000 });
  await expect(page.locator('.tv-pair')).toHaveCount(0);
}
// Kim signs in once on a phone of her own, so the arcade has her profile for "Who played?". This comes
// before the TV is set up: the pretend ARKS ID keeps one sign-in per browser, and a later one would replace the TV's.
test.beforeAll(async ({ browser }, info) => {
  if (info.project.name !== 'laptop') return;
  expect((await fake('/test/next-once', { as: 'kim' })).ok).toBe(true);
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}` });
  const page = await context.newPage();
  await quietFonts(page);
  await page.goto('/auth/signin?return=/');
  await page.waitForURL(u => new URL(u).pathname === '/');
  await context.close();
});
test.beforeAll(async ({ browser }, info) => {
  if (info.project.name !== 'laptop') return;
  const context = await browser.newContext({ userAgent: TV_UA, viewport: { width: 1920, height: 1080 }, baseURL: `http://localhost:${PORT}` });
  const page = await context.newPage();
  await quietFonts(page);
  await page.goto('/');
  await pairTv(page);
  signedInTv = await context.storageState();
  await context.close();
});
test.use({ storageState: async ({}, use) => use(signedInTv || undefined) });

// Opens a game on the TV. If How to play is showing, it's
// closed with the arrows and OK.
async function openTv(page, path) {
  await quietFonts(page);
  const problems = watchProblems(page);
  await page.goto(path);
  // switches.spec.js switches Dino Dash off for everyone for a few seconds,
  // to show its "Pardon our dust" sign. If this lands in those seconds, the
  // game is back on a moment later.
  await page.waitForLoadState('networkidle');
  for (let i = 0; i < 30 && await page.locator('.dust-page').isVisible(); i++) {
    await page.waitForTimeout(1000);
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
  await expect(page.locator('#tvBar')).toContainText('Shed TV', { timeout: 10000 });
  await expect(page.locator('html')).toHaveClass(/tv-play/);
  await page.waitForLoadState('networkidle');
  if (await page.locator('.tut-overlay:not([hidden])').isVisible().catch(() => false)) await press(page, '.tut-x');
  await expect(page.locator('.tut-overlay:not([hidden])')).toHaveCount(0);
  return problems;
}

// The game fills the right side of the screen, inside the safe area, and
// nothing is wider than the TV.
async function expectTvLayout(page, { minHeight = 700 } = {}) {
  const box = await page.locator('.tv-stage').boundingBox();
  expect(box.x).toBeGreaterThan(700);
  expect(box.x + box.width).toBeLessThanOrEqual(1920 - 48);
  expect(box.y).toBeGreaterThanOrEqual(150);
  expect(box.y + box.height).toBeLessThanOrEqual(1080 - 30);
  expect(box.height).toBeGreaterThan(minHeight);
  const sizes = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: window.innerWidth }));
  expect(sizes.page).toBeLessThanOrEqual(sizes.screen);
}

// Moves the highlight onto the element with the arrow keys alone, one press
// at a time toward it, the way someone with the remote would.
async function arrowTo(page, selector, max = 60) {
  for (let i = 0; i < max; i++) {
    const at = await page.evaluate(sel => {
      const t = document.querySelector(sel);
      if (!t) return { missing: true };
      const a = document.activeElement;
      if (a === t) return { done: true };
      const box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
      return { t: box(t), a: a && a !== document.body ? box(a) : null };
    }, selector);
    if (at.done) return;
    if (at.missing) throw new Error(`${selector} isn't on the page`);
    let key = 'ArrowDown';
    if (at.a) {
      const [tl, tt, tr, tb] = at.t, [al, aT, ar, ab] = at.a;
      if (tb <= aT + 1) key = 'ArrowUp';
      else if (tt >= ab - 1) key = 'ArrowDown';
      else if (tl >= ar - 1) key = 'ArrowRight';
      else if (tr <= al + 1) key = 'ArrowLeft';
      else key = (tt + tb) / 2 > (aT + ab) / 2 ? 'ArrowDown' : 'ArrowUp';
    }
    await page.keyboard.press(key);
  }
  throw new Error(`couldn't reach ${selector} with the arrows`);
}
const press = async (page, selector) => { await arrowTo(page, selector); await page.keyboard.press('Enter'); };

// "Who played?" on the end window (end-window.js): the first person has the
// highlight, right moves along the row, and OK saves under the one picked.
async function pickWho(page, name, again = '▶ Play again') {
  const card = page.locator('.ew-card');
  await expect(card.getByText('Who played?')).toBeVisible({ timeout: 10000 });
  await expect(card.locator('.ew-person').first()).toBeFocused({ timeout: 5000 });
  // (OK only counts once the card has been up a moment.)
  await page.waitForTimeout(450);
  for (let n = 0; n < 20; n++) {
    const at = await page.evaluate(() => (document.activeElement && document.activeElement.textContent) || '');
    if (at.includes(name)) break;
    await page.keyboard.press('ArrowRight');
  }
  await expect(page.locator('.ew-person:focus')).toContainText(name);
  await page.keyboard.press('Enter');
  await expect(card.locator('.ew-saved')).toContainText(`Saved as ${name}`, { timeout: 10000 });
  // Saved: Play again has the highlight.
  await expect(card.getByRole('button', { name: again })).toBeFocused();
}

// A pretend game controller, the way the page sees one through the Gamepad
// API, and the keys that reach the page (to see what a button turned into).
async function plugInPad(page) {
  await page.evaluate(() => {
    const pad = {
      index: 0, id: 'Pretend controller', connected: true, mapping: 'standard', timestamp: 0,
      axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }))
    };
    window.testPad = pad;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] });
    window.testKeys = [];
    document.addEventListener('keydown', e => window.testKeys.push(e.key), true);
    document.addEventListener('keyup', e => window.testKeys.push(`up:${e.key}`), true);
  });
}
const padButton = (page, i, down) => page.evaluate(([i, down]) => {
  const b = window.testPad.buttons[i];
  b.pressed = down; b.touched = down; b.value = down ? 1 : 0;
}, [i, down]);
// The page reads the controller once a frame, so every change is held
// until it has drawn two frames: a press can't fall between them, however
// busy the machine is.
const frames = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
async function padPress(page, i, holdMs = 0) {
  await padButton(page, i, true);
  await frames(page);
  if (holdMs) await page.waitForTimeout(holdMs);
  await padButton(page, i, false);
  await frames(page);
}
async function stick(page, x, y) {
  await page.evaluate(([x, y]) => { window.testPad.axes[0] = x; window.testPad.axes[1] = y; }, [x, y]);
  await frames(page);
  await page.evaluate(() => { window.testPad.axes[0] = 0; window.testPad.axes[1] = 0; });
  await frames(page);
}
// Holds an arrow down until what it moves has moved. A game only moves when it draws a frame, and a frame counts for a
// twentieth of a second at most, so on a slow machine a fixed wait can end before anything happened.
const SLOW = { timeout: 30000 };
async function holdUntil(page, key, what, moved) {
  await page.keyboard.down(key);
  try { await expect.poll(what, SLOW)[moved[0]](moved[1]); } finally { await page.keyboard.up(key); }
}
const keysSeen = page => page.evaluate(() => window.testKeys.slice());
const activity = page => page.waitForRequest(r => r.url().endsWith('/api/tv/activity') && r.method() === 'POST', { timeout: 10000 });

test('Tumbler Rumble with the remote and a controller', async ({ page }) => {
  let reported = false;
  page.on('request', r => { if (r.url().endsWith('/api/tv/activity')) reported = true; });
  const problems = await openTv(page, '/tumbler.html');
  await expectTvLayout(page);
  await expect(page.locator('.tv-go')).toBeFocused();
  // Nothing counts as playing yet, so ARKS ID hasn't heard of a game.
  expect(reported).toBe(false);
  const played = activity(page);
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => !!window.TumblerTest)).toBe(true);
  await played;

  // OK pops the pin, pressed when the light is on it (timed inside the page,
  // through the page's own handlers, so the browser's round trips don't
  // matter).
  await page.evaluate(() => new Promise(resolve => {
    const go = () => {
      const ms = window.TumblerTest.msToNextPin();
      if (ms > 3) { setTimeout(go, Math.min(ms - 2, 40)); return; }
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      resolve();
    };
    go();
  }));
  await expect(page.locator('#hudPops')).toHaveText('1');

  // A controller's X pops too. Pressed right away the light isn't on the new
  // pin, so it's a miss and the run ends.
  await plugInPad(page);
  await padPress(page, 2);
  expect(await keysSeen(page)).toContain(' ');
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 10000 });
  await pickWho(page, 'Kim');
  // The high scores open inside the window, with Kim's run on today's board.
  await press(page, '.ew-card .ew-hs');
  await expect(page.locator('.ew-list li.me')).toContainText('Kim');
  await page.keyboard.press('Escape');
  // Back on the score, OK is Play again.
  await expect(page.locator('.ew-card .ew-play')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.TumblerTest.state().mode)).toBe('playing');
  expect(problems, problems.join('\n')).toEqual([]);
});

// A run can't be paused and kept for later, so the remote's Back asks first, on the TV's own card, with the
// highlight on Keep playing.
// Is the TV's highlight (a ring around what has the focus) drawn on this?
const highlighted = locator => locator.evaluate(el => { const c = getComputedStyle(el); return el === document.activeElement && c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2; });

test('Tumbler Rumble on the TV: Back in the middle of a run asks first', async ({ page }) => {
  const problems = await openTv(page, '/tumbler.html');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => !!window.TumblerTest)).toBe(true);
  const mode = () => page.evaluate(() => window.TumblerTest.state().mode);
  // (during the run's own 3, 2, 1, so no lock is due yet)
  await page.keyboard.press('Escape');
  const card = page.locator('.tv-confirm');
  await expect(card).toBeVisible();
  await expect(card.locator('h2')).toHaveText('Leave this game? You\'ll lose your progress.');
  await expect(card.locator('.tv-btn')).toHaveText(['Keep playing', 'Leave']);
  await expect(card.locator('.tv-btn').first()).toBeFocused();
  expect(await mode()).toBe('paused');
  // The highlight shows on the card, though the run under it still has the arrows.
  expect(await highlighted(card.locator('.tv-btn').first())).toBe(true);
  // A key that isn't the remote's (Space is this game's own key) is the card's while it's up: the run stays
  // paused under it.
  await page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true })));
  await page.keyboard.press('p');
  await page.waitForTimeout(300);
  await expect(card).toBeVisible();
  expect(await mode()).toBe('paused');
  if (process.env.LEAVE_SHOTS) await page.screenshot({ path: `${process.env.LEAVE_SHOTS}/leave-tumbler-tv.png` });
  // OK on Keep playing: the run counts down and carries on.
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  expect(await mode()).toBe('resuming');
  // Back again, then over to Leave: the run is given up and the start is back.
  await page.keyboard.press('Escape');
  await expect(card).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(card.locator('.tv-btn').nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.body.dataset.state)).toBe('ready');
  expect(new URL(page.url()).pathname).toBe('/tumbler.html');
  expect(problems, problems.join('\n')).toEqual([]);
});

// Bucket Drop can't be paused and kept either: the remote's Back asks first once a ball has dropped, and its
// 30-second clock waits behind the question.
test('Bucket Drop on the TV: Back in the middle of a game asks first', async ({ page }) => {
  const problems = await openTv(page, '/bucketdrop.html');
  await expect(page.locator('.cab-stage canvas')).toHaveCount(1);
  await page.locator('.cab-go').click();
  await page.evaluate(() => {
    const g = CabTest.game;
    CabTest.manual(true); CabTest.tick(3.5);
    for (let i = 0; i < 3; i++) { g.press(); CabTest.step(0.5); }
    CabTest.step(1.5); CabTest.tick(0); CabTest.manual(false);
  });
  // (Escape is this game's pause, so the remote's Back comes as the Back key a TV sends)
  const remoteBack = () => page.evaluate(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', bubbles: true, cancelable: true })); });
  const facts = () => page.evaluate(() => { const g = CabTest.game; return { score: g.score, balls: g.left, clock: g.time, phase: CabTest.state().phase }; });
  await remoteBack();
  const card = page.locator('.tv-confirm');
  await expect(card).toBeVisible();
  await expect(card.locator('h2')).toHaveText('Leave this game? You\'ll lose your progress.');
  await expect(card.locator('.tv-btn')).toHaveText(['Keep playing', 'Leave']);
  await expect(card.locator('.tv-btn').first()).toBeFocused();
  const was = await facts();
  expect(was.phase).toBe('paused');
  expect(await highlighted(card.locator('.tv-btn').first())).toBe(true);
  // A key that isn't the remote's (P is this game's pause and resume) is the card's while it's up.
  await page.keyboard.press('p');
  await page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true })));
  await expect(card).toBeVisible();
  // (Escape is this game's pause and resume too: with the card up it does nothing)
  await page.keyboard.press('Escape');
  await expect(card).toBeVisible();
  expect((await facts()).phase).toBe('paused');
  await page.waitForTimeout(1000);
  expect(await facts()).toEqual(was);
  if (process.env.LEAVE_SHOTS) await page.screenshot({ path: `${process.env.LEAVE_SHOTS}/leave-bucketdrop-tv.png` });
  // OK on Keep playing: the ring counts and the game carries on with what it had.
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  expect(await page.evaluate(() => CabTest.state().counting)).toBe(true);
  await expect.poll(async () => (await facts()).clock, SLOW).toBeLessThan(was.clock);
  expect((await facts()).score).toBeGreaterThanOrEqual(was.score);
  // Back again, then over to Leave: the game is given up and its Start is back.
  await remoteBack();
  await expect(card).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(card.locator('.tv-btn').nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => CabTest.state().phase)).toBe('idle');
  expect(new URL(page.url()).pathname).toBe('/bucketdrop.html');
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.')).length)).toBe(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

// The Racer can't be paused and kept either: once the race's clock is running, the remote's Back asks first.
test('ARKS Racer on the TV: Back in the middle of a race asks first', async ({ page }) => {
  const problems = await openTv(page, '/racer.html');
  await expect(page.locator('.cab-stage canvas')).toHaveCount(1);
  await page.locator('.cab-go').click();
  await page.evaluate(() => { CabTest.manual(true); CabTest.tick(3.5); CabTest.step(1); CabTest.tick(0); CabTest.manual(false); });
  const remoteBack = () => page.evaluate(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', bubbles: true, cancelable: true })); });
  const facts = () => page.evaluate(() => { const g = CabTest.game; return { lap: g.lap, raced: g.total, clock: g.time, phase: CabTest.state().phase }; });
  await remoteBack();
  const card = page.locator('.tv-confirm');
  await expect(card).toBeVisible();
  await expect(card.locator('h2')).toHaveText('Leave this game? You\'ll lose your progress.');
  await expect(card.locator('.tv-btn')).toHaveText(['Keep playing', 'Leave']);
  await expect(card.locator('.tv-btn').first()).toBeFocused();
  expect(await highlighted(card.locator('.tv-btn').first())).toBe(true);
  const was = await facts();
  expect(was.phase).toBe('paused');
  await page.keyboard.press('p');
  await page.waitForTimeout(700);
  await expect(card).toBeVisible();
  expect(await facts()).toEqual(was);
  if (process.env.LEAVE_SHOTS) await page.screenshot({ path: `${process.env.LEAVE_SHOTS}/leave-racer-tv.png` });
  // OK on Keep playing: the ring counts and the race carries on from where it was.
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  expect(await page.evaluate(() => CabTest.state().counting)).toBe(true);
  await expect.poll(async () => (await facts()).raced, SLOW).toBeGreaterThan(was.raced);
  // Back again, then over to Leave: the race is given up and the setup is back.
  await remoteBack();
  await expect(card).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(card.locator('.tv-btn').nth(1)).toBeFocused();
  expect(await highlighted(card.locator('.tv-btn').nth(1))).toBe(true);
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => CabTest.state().phase)).toBe('idle');
  expect(await page.evaluate(() => CabTest.state().setup)).toBe(true);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.')).length)).toBe(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Snake with the remote and a controller', async ({ page }) => {
  const problems = await openTv(page, '/snake.html');
  await expectTvLayout(page);
  // The mode and speed are picked with the arrows, then Play.
  await press(page, '#speedSeg button:nth-child(1)');
  await expect(page.locator('#speedSeg button:nth-child(1)')).toHaveAttribute('aria-pressed', 'true');
  await press(page, '.tv-go');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  await expect(page.locator('.tv-go')).toBeHidden();

  // The controller: Start pauses, and OK on the remote carries on.
  await plugInPad(page);
  await padPress(page, 9);
  await expect(page.locator('#stageMsg')).toContainText('Paused');
  await page.keyboard.press('Enter');
  await expect(page.locator('#stageMsg')).toBeHidden();
  // The left stick steers: up, into the top wall.
  await stick(page, 0, -1);
  expect(await keysSeen(page)).toEqual(expect.arrayContaining(['p', 'ArrowUp', 'up:ArrowUp']));
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 20000 });
  // No apples means no score to save, so nobody is asked who played and Play again has the highlight.
  await expect(page.locator('.ew-card').getByText('Who played?')).toHaveCount(0);
  await expect(page.locator('.ew-card .ew-play')).toBeFocused();
  // (OK only counts once the card has been up a moment, so the press that ended the game can't start the next.)
  await page.waitForTimeout(450);
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  // The arrows steer while it's being played.
  await page.keyboard.press('ArrowDown');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Dino Dash with the remote and a controller', async ({ page }) => {
  const problems = await openTv(page, '/dino.html');
  await expectTvLayout(page, { minHeight: 200 });
  await expect(page.locator('.tv-go')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'running');
  await plugInPad(page);
  // X jumps (held for a big jump), and OK jumps too.
  await padPress(page, 2, 200);
  await page.keyboard.press('Enter');
  expect(await keysSeen(page)).toEqual(expect.arrayContaining([' ', 'up: ']));
  // Sooner or later a cactus wins.
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 30000 });
  await pickWho(page, 'Guest');
  // Closed, the bottom of the screen says how to get it back, and OK does.
  await page.keyboard.press('Escape');
  await expect(page.locator('.ew-layer')).toBeHidden();
  await expect(page.locator('.ew-tvhint')).toHaveText('Press OK to see your results');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ew-card')).toBeVisible();
  await expect(page.locator('.ew-card .ew-saved')).toContainText('Saved as Guest');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Block Drop with the remote and a controller', async ({ page }) => {
  const problems = await openTv(page, '/blocks.html');
  await expectTvLayout(page);
  // On a busy machine the highlight can land a moment late; give it longer.
  await expect(page.locator('.tv-go')).toBeFocused({ timeout: 15000 });
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await plugInPad(page);
  await padPress(page, 2);           // X turns
  await padPress(page, 3);           // Y holds the piece
  await stick(page, 1, 0);           // the stick moves it right
  expect(await keysSeen(page)).toEqual(expect.arrayContaining(['x', 'c', 'ArrowRight']));
  // OK drops each piece the rest of the way, until the well is full.
  for (let i = 0; i < 80 && !(await page.locator('.ew-card').isVisible()); i++) {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(60);
  }
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 10000 });
  await pickWho(page, 'Kim');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Brick Breaker with the remote and a controller', async ({ page }) => {
  const problems = await openTv(page, '/bricks.html');
  await expectTvLayout(page);
  await expect(page.locator('.tv-go')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#stageMsg')).toContainText('Press OK to launch');
  // OK launches the ball, and the arrows move the paddle.
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  const paddleX = () => page.evaluate(() => BricksTest.game().paddle.x);
  await holdUntil(page, 'ArrowLeft', paddleX, ['toBeLessThan', await paddleX()]);
  // The controller's Start pauses, and OK carries on.
  await plugInPad(page);
  await padPress(page, 9);
  await expect(page.locator('#stageMsg')).toContainText('Paused');
  await page.keyboard.press('Enter');
  await expect(page.locator('#stageMsg')).toBeHidden();
  await stick(page, 1, 0);
  expect(await keysSeen(page)).toEqual(expect.arrayContaining(['p', 'ArrowRight', 'up:ArrowRight']));
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Corpo Run with the remote and a controller', async ({ page }) => {
  const problems = await openTv(page, '/corporun.html');
  await expectTvLayout(page);
  const shot = n => (process.env.CORPO_SHOTS ? page.screenshot({ path: `${process.env.CORPO_SHOTS}/tv-${n}.png` }) : null);
  // Play has the highlight, the arrows go through the buttons, and OK on Play starts the game.
  const go = page.locator('#crUi [data-a="play"]');
  await expect(go).toBeFocused();
  await shot('1title');
  await arrowTo(page, '#crUi [data-a="levels"]');
  await page.keyboard.press('Enter');
  await expect(page.locator('#crUi .lv').first()).toBeVisible();
  await shot('7levels');
  await arrowTo(page, '#crUi [data-a="title"]');
  await page.keyboard.press('Enter');
  await arrowTo(page, '#crUi [data-a="play"]');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => CorpoTest.state())).toBe('playing');
  await page.evaluate(() => { CorpoTest.ship().safe = 9999; });
  await expect.poll(() => page.evaluate(() => CorpoTest.time()), SLOW).toBeGreaterThan(1.2);
  const shipX = () => page.evaluate(() => CorpoTest.ship().x);
  await holdUntil(page, 'ArrowLeft', shipX, ['toBeLessThan', await shipX()]);
  // OK is the EMP. A full Rail Lance goes off by itself once there's something to hit.
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => Math.floor(CorpoTest.ship().emp))).toBe(1);
  await page.evaluate(() => { CorpoTest.toBoss(); CorpoTest.boss().t = CorpoTest.boss().enter; CorpoTest.ship().lance = 2; });
  await expect.poll(() => page.evaluate(() => CorpoTest.ship().lance), SLOW).toBeLessThan(2);
  await shot('4boss');
  // Start pauses, and Resume counts 3, 2, 1.
  await plugInPad(page);
  await padPress(page, 9);
  await expect(page.locator('#crUi [data-a="resume"]')).toBeFocused();
  await shot('3pause');
  await page.keyboard.press('Enter');
  await expect(page.locator('.paused-count')).toBeVisible();
  await expect.poll(() => page.evaluate(() => CorpoTest.state()), SLOW).toBe('playing');
  // A crash: who played, then the score is theirs.
  await page.evaluate(() => { CorpoTest.run().score = 12345; CorpoTest.crash(); });
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 15000 });
  await pickWho(page, 'Kim', '▶ Try level 1 again');
  await shot('6over');
  const rows = await (await page.request.get('/api/scores/corporun')).json();
  expect(rows.some(r => r.score === 12345 && r.profileName === 'Kim'), JSON.stringify(rows)).toBe(true);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Space Sharks with the remote and a controller', async ({ page }) => {
  const problems = await openTv(page, '/sharks.html');
  await expectTvLayout(page);
  await expect(page.locator('.tv-go')).toBeFocused();
  // The safe time and the game speed are above Play here (the TV's top bar menu holds no game settings), picked with
  // the arrows and OK, and kept for the next time.
  await press(page, '#safeSeg button:nth-child(3)');
  await press(page, '#speedSeg button:nth-child(2)');
  await expect(page.locator('#safeSeg button:nth-child(3)')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#speedSeg button:nth-child(2)')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => SharksTest.state())).toBe('ready');
  // Up to the settings and back down to Play leaves the page where it was: everything is on the screen already, and
  // scrolling would put the top bar over the title and the scores for the whole game.
  await arrowTo(page, '.tv-go');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#speedSeg button:nth-child(2)')).toHaveAttribute('aria-pressed', 'true');
  // OK on Play starts it, with what was picked, the arrows move the ship, and it shoots by itself.
  await press(page, '.tv-go');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  expect(await page.evaluate(() => ({ safe: SharksTest.game().safe, speed: SharksTest.game().speed }))).toEqual({ safe: 1, speed: 1.25 });
  await expect(page.locator('#options')).toBeHidden();
  // (Back to the usual, for whoever uses this TV next in the tests.)
  await page.evaluate(() => { ArcadeSettings.set('sharks-safe-time', 3); ArcadeSettings.set('sharks-speed', 'normal'); });
  const shipX = () => page.evaluate(() => SharksTest.game().player.x);
  await holdUntil(page, 'ArrowLeft', shipX, ['toBeLessThan', await shipX()]);
  await expect.poll(() => page.evaluate(() => SharksTest.game().shots), SLOW).toBeGreaterThan(0);
  // (So the Auto shoot switch isn't on a TV, and the two settings aren't in its header either.)
  for (const id of ['#autoBtn', '#safeBtn', '#speedBtn']) await expect(page.locator(id)).toBeHidden();
  // OK while playing changes nothing (the ship already shoots by itself, and there's no bomb anymore).
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => SharksTest.state())).toBe('playing');
  // In the wreck the arrows steer and nothing shoots, though the ship shoots by itself everywhere else.
  await page.evaluate(() => { const g = SharksTest.game(); SharksTest.engine.loadStage(g, 5); g.phaseT = 0.05; });
  await expect.poll(() => page.evaluate(() => SharksTest.game().phase), SLOW).toBe('bonus');
  const inWreck = await page.evaluate(() => ({ x: SharksTest.game().player.x, shots: SharksTest.game().shots }));
  await holdUntil(page, 'ArrowRight', shipX, ['toBeGreaterThan', inWreck.x + 40]);
  expect(await page.evaluate(() => SharksTest.game().shots)).toBe(inWreck.shots);
  // The controller's Start pauses, and OK carries on.
  await plugInPad(page);
  await padPress(page, 9);
  await expect(page.locator('#stageMsg')).toContainText('Paused');
  await page.keyboard.press('Enter');
  await expect(page.locator('#stageMsg')).toBeHidden();
  // Back keeps the game waiting on the start screen, with the settings (it takes them when it's picked up again),
  // and walking up and down there still leaves the page unscrolled.
  await page.goBack();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'held');
  await expect(page.locator('#options')).toBeVisible();
  for (const key of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown']) await page.keyboard.press(key);
  await arrowTo(page, '.tv-go');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Tower Defense with the remote and a controller', async ({ page }) => {
  const problems = await openTv(page, '/towers.html');
  // The setup comes first, with the highlight on Play.
  await expect(page.locator('#playBtn')).toBeFocused({ timeout: 10000 });
  // With a saved Campaign the highlight starts on Continue, the bright button, on a later visit too.
  await page.evaluate(() => {
    const w = ArcadeKit.boardWho();
    const who = !w ? '' : w.profileToken ? 'p:' + (ArcadeProfile.get() || {}).id : 'g:' + (w.guestId || '') + ':' + String(w.name || '').toLowerCase();
    localStorage.setItem('towers.campaign', JSON.stringify({ step: 2, score: 1200, kills: 10, who }));
  });
  await page.reload();
  await expect(page.locator('#continueBtn')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#continueBtn')).toBeFocused({ timeout: 10000 });
  await page.evaluate(() => localStorage.removeItem('towers.campaign'));
  await page.reload();
  await expect(page.locator('#playBtn')).toBeFocused({ timeout: 10000 });
  await page.keyboard.press('Enter');
  await expectTvLayout(page);
  // The map has the highlight; the arrows move around it and OK picks a
  // square. Look for grass to build on.
  await expect(page.locator('#stage')).toBeFocused();
  const moves = ['ArrowUp', 'ArrowUp', 'ArrowLeft', 'ArrowLeft', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowUp', 'ArrowUp', 'ArrowUp'];
  for (const key of moves) {
    await page.keyboard.press('Enter');
    if (await page.locator('#buildRow button:focus').count()) break;
    await page.keyboard.press(key);
  }
  // The highlight went to the towers in the build bar; OK builds the first one.
  await expect(page.locator('#buildRow button').first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#gold')).not.toHaveText('190');
  // Back on the map afterwards.
  await expect(page.locator('#stage')).toBeFocused();
  // The highlight on the last tower of the second row: the gold, lives, wave and score stay under the top bar,
  // and the towers and the tips under them are still on the screen.
  await page.evaluate(() => { const g = TowersTest.game(); const f = TowersTest.free(); TowersTest.pick(f.x, f.y); void g; });
  await expect(page.locator('#buildRow button.can').first()).toBeVisible();
  await page.locator('#buildRow button', { hasText: 'Laser' }).evaluate(el => { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center', inline: 'nearest' }); });
  await page.waitForTimeout(300);
  const where = await page.evaluate(() => {
    const r = s => document.querySelector(s).getBoundingClientRect();
    return { bar: r('.ah-bar').bottom, hud: r('#hud').top, laser: r('#buildRow button:last-child').bottom, h: innerHeight };
  });
  expect(where.hud).toBeGreaterThanOrEqual(where.bar);
  expect(where.laser).toBeLessThanOrEqual(where.h);
  await page.evaluate(() => { const p = TowersTest.state().picked; if (p) TowersTest.pick(p.x, p.y); });
  await page.locator('#stage').focus();
  // A controller's X calls the first wave now.
  await plugInPad(page);
  const played = activity(page);
  await padPress(page, 2);
  await expect(page.locator('#wave')).toHaveText(/^1\//);
  await played;
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Sudoku with the remote and a controller', async ({ page }) => {
  const problems = await openTv(page, '/sudoku.html');
  await expectTvLayout(page);
  await expect(page.locator('#coverBtn')).toBeFocused({ timeout: 10000 });
  await page.keyboard.press('Enter');
  await expect(page.locator('#cover')).toBeHidden();
  // The arrows move around the board; find a square to fill.
  for (let i = 0; i < 81; i++) {
    await page.keyboard.press('ArrowRight');
    const sel = page.locator('.sd-cell.sel');
    if (await sel.count() && !(await sel.getAttribute('class')).includes('given') && !(await sel.textContent()).trim()) break;
  }
  const cell = page.locator('.sd-cell.sel');
  await expect(cell).toHaveText('');
  // OK opens the numbers; OK on 5 puts it in.
  await page.keyboard.press('Enter');
  await expect(page.locator('.sd-picker')).toBeVisible();
  await expect(page.locator('.sd-picker-nums button').nth(4)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.sd-picker')).toBeHidden();
  await expect(cell).toHaveText('5');
  // A controller: X erases, Y turns notes on, Start pauses.
  await plugInPad(page);
  await padPress(page, 2);
  await expect(cell).toHaveText('');
  await padPress(page, 3);
  await expect(page.locator('#notesBtn')).toHaveAttribute('aria-pressed', 'true');
  await padPress(page, 9);
  await expect(page.locator('#cover')).toBeVisible();
  await expect(page.locator('#coverBtn')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#cover')).toBeHidden();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Chess against the computer with the remote', async ({ page }) => {
  const problems = await openTv(page, '/chess.html');
  // The two-phone games stay on phones.
  await expect(page.locator('[data-mode="host"]')).toBeHidden();
  await expect(page.locator('[data-mode="find"]')).toBeHidden();
  await press(page, '#goBtn');
  await expect(page.locator('#game')).toBeVisible();
  await expectTvLayout(page);
  // The highlight starts on the king's pawn: OK picks it, up twice, OK moves it.
  await expect(page.locator('[data-sq="52"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('[data-sq="36"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-sq="36"] .pc.w')).toBeVisible();
  // The computer answers, and the highlight stays on the board.
  await expect(page.locator('#lastMove')).toContainText('Computer', { timeout: 20000 });
  await expect(page.locator('#board .sq:focus')).toHaveCount(1);
  expect(problems, problems.join('\n')).toEqual([]);
});

// The remote's Back: the TV app turns it into the browser's Back, so it
// follows the same one-screen-back rule as a phone (ArcadeBack in topbar.js).
// A game being played asks first on the TV's own card, which the remote can
// answer; from the game's menu, Back leaves for the arcade.
test('Back on the remote goes one screen back in Snake', async ({ page }) => {
  await quietFonts(page);
  // With walls the snake runs into one a second and a half after Play. On a slow machine Back then came after the game
  // was over, which is the start screen with nothing kept. Without walls it goes around until Back is pressed.
  await page.addInitScript(() => localStorage.setItem('snake.mode', 'wrap'));
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const problems = await openTv(page, '/snake.html');
  await press(page, '.tv-go');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  await page.goBack();
  // Back goes straight to the game's menu: no card asks whether to leave, and the game is paused and kept there.
  await expect(page.locator('.tv-confirm')).toHaveCount(0);
  await expect(page.locator('body')).toHaveAttribute('data-state', 'held');
  await expect(page.locator('.tv-go')).toBeVisible();
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Back on the remote closes the question about a paused game, and the game is still there', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snake.mode', 'wrap'));
  // (This game is kept on this page's device only, so what another test left with the arcade for this TV can't mix in.)
  await page.route('**/api/paused/snake*', r => r.fulfill({ json: { paused: null, gone: '', went: [], waiting: 0, kept: true, had: true } }));
  const problems = await openTv(page, '/snake.html');
  await press(page, '.tv-go');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  await page.goBack();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'held');
  // (The game and which copy it is. Whether the arcade has its own copy yet changes by itself.)
  const kept = () => page.evaluate(() => { const { state, detail, stamp } = JSON.parse(localStorage.getItem(`paused.snake.${ArcadePaused.owner()}`)) || {}; return { state, detail, stamp }; });
  const was = await kept();
  expect(was.state).toBeTruthy();
  const card = page.locator('.tv-confirm');
  await press(page, '#newBtn');
  await expect(card).toContainText('You have a paused game. Starting a new game will erase it.');
  await expect(card.getByRole('button', { name: 'Cancel' })).toBeFocused();
  // (The TV app's Back goes a page back.)
  await page.evaluate(() => history.back());
  await expect(card).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/snake.html');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'held');
  expect(await kept()).toEqual(was);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Chess\'s Start button is clear of the TV\'s bar along the bottom once the highlight reaches it', async ({ page }) => {
  const problems = await openTv(page, '/chess.html');
  await arrowTo(page, '#goBtn');
  await page.waitForTimeout(400);
  const at = await page.evaluate(() => { const box = id => { const r = document.getElementById(id).getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }; return { start: box('goBtn'), bar: box('tvBar'), h: innerHeight }; });
  expect(at.start.bottom).toBeLessThanOrEqual(at.h);
  expect(at.start.bottom <= at.bar.top || at.start.right <= at.bar.left || at.start.left >= at.bar.right, JSON.stringify(at)).toBe(true);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a Back or Escape key on the TV goes back to Chess\'s setup', async ({ page }) => {
  const problems = await openTv(page, '/chess.html');
  await press(page, '#goBtn');
  await expect(page.locator('#game')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#setup')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/chess.html');
  expect(problems, problems.join('\n')).toEqual([]);
});

// The Points chart (points.js) with the remote: the menu's Points opens it, the arrows scroll it, and OK (on its ✕)
// or Back closes it, taking its history step with it.
async function openChartTv(page) {
  await press(page, '.ah-waffle');
  const item = page.locator('.ah-menu button', { hasText: 'Points' });
  await expect(item).toBeVisible();
  await item.evaluate(b => { b.id = 'pointsItem'; });
  await press(page, '#pointsItem');
  await expect(page.locator('.pc-layer')).toBeVisible();
  await expect(page.locator('.pc-x')).toBeFocused();
}

// After the chart closes, the remote's highlight is on a button or link the page shows, never lost on the page itself.
const highlightOnPage = page => page.evaluate(() => {
    const a = document.activeElement;
    return !!a && a !== document.body && a.matches('button, a, [tabindex]') && !a.closest('.pc-layer') && a.getClientRects().length > 0;
  });
test('the Points chart with the remote: arrows scroll it, OK and Back close it', async ({ page }) => {
  // A 720p TV, so Tower Defense's chart runs past the screen and scrolls.
  await page.setViewportSize({ width: 1280, height: 720 });
  const problems = await openTv(page, '/towers.html');
  const steps = await page.evaluate(() => history.length);
  await openChartTv(page);
  const body = page.locator('.pc-body');
  const sizes = await body.evaluate(b => ({ s: b.scrollHeight, c: b.clientHeight }));
  expect(sizes.s).toBeGreaterThan(sizes.c);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => body.evaluate(b => b.scrollTop)).toBeGreaterThan(0);
  // The highlight stays on ✕ while the arrows scroll.
  await expect(page.locator('.pc-x')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.pc-layer')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!(history.state && history.state.arcadePoints))).toBe(false);
  // The remote's highlight lands on something on the page it can press (the TV puts it on the game's own button).
  await expect.poll(() => highlightOnPage(page)).toBe(true);

  await openChartTv(page);
  await page.goBack();
  await expect(page.locator('.pc-layer')).toHaveCount(0);
  await expect.poll(() => highlightOnPage(page)).toBe(true);
  expect(new URL(page.url()).pathname).toBe('/towers.html');
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(steps + 1);
  expect(await page.evaluate(() => !!(history.state && history.state.arcadePoints))).toBe(false);
  expect(problems, problems.join('\n')).toEqual([]);
});

// The TV's bar of remote buttons along the bottom would cover the chart's last line (Words with Family's runs to
// the bottom of the screen), so it waits while the chart is open, and comes back when it closes.
test('the Points chart fits the TV: the remote bar waits, and nothing covers the last line', async ({ page }) => {
  // Words with Family isn't played on the TV itself (no tv-play), so it opens without openTv's check for that.
  await quietFonts(page);
  const problems = watchProblems(page);
  await page.goto('/crisscross.html');
  await page.waitForLoadState('networkidle');
  const bar = page.locator('#tvBar');
  await expect(bar).toContainText('Shed TV', { timeout: 10000 });
  if (await page.locator('.tut-overlay:not([hidden])').isVisible().catch(() => false)) await press(page, '.tut-x');
  const hadBar = await bar.isVisible();
  expect(hadBar).toBe(true);
  await openChartTv(page);
  await expect(page.locator('.pc-title')).toHaveText('Words with Family points');
  await expect(bar).toBeHidden();
  await page.keyboard.press('End');
  await page.waitForTimeout(300);
  // The tip, the chart's last line, is what the page shows at its middle: nothing lies over it.
  const onTop = await page.locator('.pc-tip').evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.bottom - 4);
    return { inside: r.bottom <= innerHeight + 1, mine: !!hit && (hit === el || el.contains(hit)) };
  });
  expect(onTop).toEqual({ inside: true, mine: true });
  await page.keyboard.press('Enter');
  await expect(page.locator('.pc-layer')).toHaveCount(0);
  if (hadBar) await expect(bar).toBeVisible();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Space Sharks on the TV: its Points chart fits, and a game under it counts 3, 2, 1 after OK', async ({ page }) => {
  const problems = await openTv(page, '/sharks.html');
  await openChartTv(page);
  await expect(page.locator('.pc-title')).toHaveText('Space Sharks points');
  await expect(page.locator('#tvBar')).toBeHidden();
  await page.keyboard.press('End');
  await page.waitForTimeout(300);
  const onTop = await page.locator('.pc-tip').evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.bottom - 4);
    return { inside: r.bottom <= innerHeight + 1, mine: !!hit && (hit === el || el.contains(hit)) };
  });
  expect(onTop).toEqual({ inside: true, mine: true });
  await page.keyboard.press('Enter');
  await expect(page.locator('.pc-layer')).toHaveCount(0);
  await expect.poll(() => highlightOnPage(page)).toBe(true);

  // Play, then the chart comes up over the game (the way the menu's item opens it): nothing moves, and OK closes it
  // to the 3, 2, 1.
  await press(page, '.tv-go');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  await page.evaluate(() => { SharksTest.game().player.inv = 9999; window.ArcadePoints.open(); });
  await expect(page.locator('.pc-x')).toBeFocused();
  const shots = () => page.evaluate(() => SharksTest.game().shots);
  const before = await shots();
  await page.waitForTimeout(700);
  expect(await shots()).toBe(before);
  await page.keyboard.press('Enter');
  await expect(page.locator('.pc-layer')).toHaveCount(0);
  expect(await page.evaluate(() => SharksTest.state())).toBe('counting');
  await expect.poll(() => page.evaluate(() => SharksTest.state()), SLOW).toBe('playing');
  expect(problems, problems.join('\n')).toEqual([]);
});

// The safe area: the outer 5% of the picture, which some TVs cut off.
const inSafeArea = async (page, sel) => {
  const box = await page.locator(sel).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(96);
  expect(box.x + box.width).toBeLessThanOrEqual(1920 - 96);
  expect(box.y).toBeGreaterThanOrEqual(54);
  expect(box.y + box.height).toBeLessThanOrEqual(1080 - 54);
  return box;
};
test('the end window on the TV stays inside the safe area, however much it says, and the arrows slide a long list of scores', async ({ page }) => {
  const problems = await openTv(page, '/sharks.html');
  await page.evaluate(() => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ id: i, name: 'Bartholomew the Great', avatar: null, detail: '', score: '99,999,999' }));
    ArcadeEnd.show({
      title: 'The sharks got your last ship!', score: 99999999, save: async () => ({ rank: 1, where: 'on the board' }),
      detail: 'Cleared 1,234 stages, took out 56,789 sharks and collected 4,321 pearls. 100% of your shots hit.',
      again: () => {}, setup: () => {}, extra: { label: 'Next level: Medium', run: () => {} },
      scores: { tabs: [{ id: 'classic', label: 'Classic' }], tab: 'classic', load: async () => rows }
    });
  });
  await expect(page.locator('.ew-person').first()).toBeVisible();
  // (Once it has finished sliding in.)
  await page.locator('.ew-card').evaluate(c => Promise.all(c.getAnimations().map(a => a.finished)));
  const box = await inSafeArea(page, '.ew-card');
  // In the middle, and with nothing to scroll to.
  expect(Math.abs(box.y + box.height / 2 - 540)).toBeLessThan(3);
  expect(await page.locator('.ew-card').evaluate(c => c.scrollHeight - c.clientHeight)).toBeLessThanOrEqual(1);
  await inSafeArea(page, '.ew-hs');
  // ✕ stays in its corner when the highlight comes to it, and nothing on the card moves.
  const places = () => page.evaluate(() => ['.ew-x', '.ew-score', '.ew-hs'].map(q => { const b = document.querySelector(q).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top)]; }));
  const before = await places();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.ew-x')).toBeFocused();
  expect(await places()).toEqual(before);
  await page.keyboard.press('ArrowDown');
  // A big family: "Who played?" takes three rows.
  await page.evaluate(() => { const row = document.querySelector('.ew-who'), one = row.lastElementChild; while (row.children.length < 14) row.append(one.cloneNode(true)); });
  await inSafeArea(page, '.ew-card');
  await inSafeArea(page, '.ew-hs');
  // The list of scores is longer than the card: Play again stays in sight, and down slides the list to its end.
  await page.locator('.ew-hs').evaluate(b => b.click());
  await expect(page.locator('.ew-list li')).toHaveCount(20);
  await inSafeArea(page, '.ew-card');
  await inSafeArea(page, '.ew-play');
  const lastSeen = () => page.evaluate(() => { const l = document.querySelector('.ew-list').getBoundingClientRect(), li = document.querySelector('.ew-list li:last-child').getBoundingClientRect(); return li.bottom <= l.bottom + 2; });
  expect(await lastSeen()).toBe(false);
  for (let i = 0; i < 8 && !(await lastSeen()); i++) await page.keyboard.press('ArrowDown');
  expect(await lastSeen()).toBe(true);
  await expect(page.locator('.ew-play')).toBeFocused();
  for (let i = 0; i < 9 && await page.locator('.ew-play').evaluate(b => b === document.activeElement); i++) await page.keyboard.press('ArrowUp');
  await expect(page.locator('.ew-play')).not.toBeFocused();
  expect(problems, problems.join('\n')).toEqual([]);
});

// Many Android TVs give the page only 960 by 540, and a 720p one 1280 by 720: the card says more than fits, and slides.
for (const [width, height] of [[960, 540], [1280, 720]]) {
  test(`the end window on a ${width} by ${height} TV: the highlight is always on a button that can be seen`, async ({ page }) => {
    const problems = await openTv(page, '/sharks.html');
    await page.setViewportSize({ width, height });
    await page.evaluate(() => {
      const rows = Array.from({ length: 20 }, (_, i) => ({ id: i, name: 'Bartholomew the Great', avatar: null, detail: '', score: '99,999,999' }));
      ArcadeEnd.show({
        title: 'The sharks got your last ship!', score: 99999999, save: async () => ({ rank: 1, where: 'on the board' }),
        detail: 'Cleared 1,234 stages, took out 56,789 sharks and collected 4,321 pearls. 100% of your shots hit.',
        again: () => {}, setup: () => {}, extra: { label: 'Next level: Medium', run: () => {} },
        scores: { tabs: Array.from({ length: 9 }, (_, i) => ({ id: 't' + i, label: `Level ${i + 1}` })), tab: 't0', load: async () => rows }
      });
    });
    await expect(page.locator('.ew-person').first()).toBeVisible();
    await page.locator('.ew-card').evaluate(c => Promise.all(c.getAnimations().map(a => a.finished)));
    // The whole of what has the highlight (or `sel`) is inside the card and on the screen, with nothing over it.
    const seen = sel => page.evaluate(sel => {
      const a = sel ? document.querySelector(sel) : document.activeElement, r = a.getBoundingClientRect(), c = document.querySelector('.ew-card').getBoundingClientRect();
      const over = [[r.left + 6, r.top + r.height / 2], [r.right - 6, r.top + r.height / 2], [r.left + r.width / 2, r.bottom - 4], [r.left + 20, r.bottom - 8]].map(p => document.elementFromPoint(...p)).filter(e => !e || !(e === a || a.contains(e)));
      return a.closest('.ew-card') && r.top >= c.top && r.bottom <= c.bottom && r.top >= 0 && r.bottom <= innerHeight && !over.length ? '' : `${a.className} ${a.textContent}: ${Math.round(r.top)} to ${Math.round(r.bottom)} in ${Math.round(c.top)} to ${Math.round(c.bottom)}, covered by ${over.map(e => e && (e.className || e.tagName))}`;
    }, sel);
    const walk = async (keys, reach) => {
      const met = [], bad = [];
      for (const k of keys) { await page.keyboard.press(k); met.push(await page.evaluate(() => document.activeElement.textContent)); const b = await seen(); if (b) bad.push(b); }
      expect(bad).toEqual([]);
      for (const want of reach) expect(met.some(t => t.includes(want)), `${want} in ${met.join(' | ')}`).toBe(true);
    };
    expect(await seen()).toBe('');
    // (Tab goes from ✕ through everyone in "Who played?", however many the tests before this one signed in. Guest is last.)
    const people = await page.locator('.ew-person').count();
    await walk(['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', ...Array(people + 1).fill('Tab')], ['Play again', 'Next level', 'High scores', 'Back to setup', 'Guest', '✕']);
    // Back at the top, the card's first words are on it too.
    await walk(Array(5).fill('ArrowUp'), ['✕']);
    expect(await page.evaluate(() => document.querySelector('.ew-title').getBoundingClientRect().top - document.querySelector('.ew-card').getBoundingClientRect().top)).toBeGreaterThan(0);
    await page.locator('.ew-hs').evaluate(b => b.click());
    await expect(page.locator('.ew-list li')).toHaveCount(20);
    await expect(page.locator('.ew-play')).toBeFocused();
    expect(await seen()).toBe('');
    // Up through all of it, and down again: the list slides only once the highlight is beside it, and it can be seen then.
    await walk(Array(6).fill('ArrowUp'), ['Level 8', 'Level 2', 'Back to my score']);
    const slid = () => page.evaluate(() => Math.round(document.querySelector('.ew-list').scrollTop));
    expect(await slid()).toBe(0);
    for (let i = 0; i < 8 && !(await slid()); i++) { await page.keyboard.press('ArrowDown'); expect(await seen()).toBe(''); }
    expect(await slid()).toBeGreaterThan(0);
    expect(await seen('.ew-list')).toBe('');
    for (let i = 0; i < 12 && !(await page.locator('.ew-play').evaluate(b => b === document.activeElement)); i++) await page.keyboard.press('ArrowDown');
    await expect(page.locator('.ew-play')).toBeFocused();
    expect(await seen()).toBe('');
    expect(problems, problems.join('\n')).toEqual([]);
  });
}

test('a long list of scores on the TV fades at its bottom while there is more, in every game, and a short one never does', async ({ page }) => {
  const fades = () => page.evaluate(() => { const l = document.querySelector('.ew-list'); return getComputedStyle(l).maskImage !== 'none' || (getComputedStyle(l).webkitMaskImage || 'none') !== 'none'; });
  for (const path of ['/sharks.html', '/snake.html']) {
    const problems = await openTv(page, path);
    const show = n => page.evaluate(n => ArcadeEnd.show({ title: 'Done', score: 5, noSave: 'x', again: () => {}, scores: { load: async () => Array.from({ length: n }, (_, i) => ({ id: i, name: 'Rowan', avatar: null, detail: '', score: '9' })) } }), n);
    await show(20);
    await page.locator('.ew-hs').evaluate(b => b.click());
    await expect(page.locator('.ew-list li')).toHaveCount(20);
    expect(await fades()).toBe(true);
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowDown');
    await expect.poll(fades).toBe(false);
    await page.keyboard.press('ArrowUp');
    await expect.poll(fades).toBe(true);
    await show(3);
    await page.locator('.ew-hs').evaluate(b => b.click());
    await expect(page.locator('.ew-list li')).toHaveCount(3);
    expect(await fades()).toBe(false);
    expect(problems, problems.join('\n')).toEqual([]);
  }
});

test('Brick Breaker on the TV: results wait under the Points chart, and OK closes the chart, not the results', async ({ page }) => {
  const problems = await openTv(page, '/bricks.html');
  const card = page.locator('.ew-layer');
  await openChartTv(page);
  await page.evaluate(() => window.ShellTest.over({ score: 0 }));
  await page.waitForTimeout(400);
  await expect(card).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(page.locator('.pc-layer')).toHaveCount(0);
  await expect(card).toBeVisible();
  // Put the results away: they wait, and the line along the bottom says OK brings them back.
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  // While results wait, OK anywhere brings them back on a TV (the line along the bottom says so), so the chart is
  // opened here the way the menu's item opens it. With it open, OK closes the chart and leaves the results waiting.
  await page.evaluate(() => window.ArcadePoints.open());
  await expect(page.locator('.pc-x')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.pc-layer')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(card).toBeHidden();
  expect(problems, problems.join('\n')).toEqual([]);
});
