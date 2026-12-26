'use strict';

// The bell on the arcade's own pages (public/arcade-bell.js, arcade/bell.js): someone signed in with something new,
// a guest, notifications turned off on the device, a game on the screen, leaving a game to open one, and the TV.
// The list itself is checked in bell-kit.spec.js, and whose notifications anyone gets in test/bell.test.js.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage, settled } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const FAKE = `http://localhost:${PORT + 1}`;   // the pretend sign-in service (serve.js)
const fake = (p, body) => fetch(FAKE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const HOUR = 3600e3, DAY = 24 * HOUR;
const FULL = () => [
  { title: 'Words with Family', body: 'Tobias left the game. Your move, I guess!', url: '/crisscross.html?game=old', at: Date.now() - 9 * DAY, seen: true },
  { title: 'Just added', body: 'Space Sharks just landed in the Arcade. Come try it!', kind: 'news', url: '/sharks.html', at: Date.now() - 3 * DAY, seen: true },
  { title: 'Words with Family', body: 'Wren started a game with you. Wren is first, I\'ll let you know when it\'s your turn.', kind: 'started', url: '/crisscross.html?game=abc', at: Date.now() - 2 * DAY, seen: true },
  { title: 'Chess', body: 'Wren sent a chat message in Chess.', kind: 'chat', url: '/chess.html?room=ABCD', at: Date.now() - 3 * 60e3 },
  { title: 'Chess', body: 'Tobias moved. Your move!', url: '/chess.html?room=EFGH', at: Date.now() - 2 * 60e3 },
  { title: 'Words with Family', body: 'Juniper played QUARTZ for 34 points. You better come to win!', url: '/crisscross.html?game=abc', at: Date.now() - 60e3 }
];
// Pictures of the real pages, when asked for: BELL_SHOTS=folder.
const shot = async (page, name) => {
  if (!process.env.BELL_SHOTS) return;
  const size = page.viewportSize();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.BELL_SHOTS}/${name}-${size.width}x${size.height}.png` });
};

// Someone on a device of their own: Alex on the phone, Kim on the laptop, because the two can run at the same time and
// a list belongs to a person. Every test starts with only the notifications it gives them.
const who = () => (test.info().project.name === 'phone' ? 'alex' : 'kim');
async function signedIn(page, items = [], path = '/') {
  if (!process.env.BELL_SHOTS) await quietFonts(page);
  const problems = watchProblems(page);
  await fake('/test/bell', { clear: true, as: who(), items });
  expect((await fake('/test/next-once', { as: who() })).ok).toBe(true);
  await page.goto('/auth/signin?return=' + encodeURIComponent(path));
  await page.waitForURL(u => new URL(u).pathname === path.split('?')[0]);
  await page.waitForLoadState('networkidle');
  if (await page.locator('.tut-x').isVisible().catch(() => false)) await page.locator('.tut-x').click();
  return problems;
}
const parts = page => ({ waffle: page.locator('.ah-waffle'), dot: page.locator('.ah-dot'), menu: page.locator('.ah-menu'), tile: page.locator('.ah-menu [data-key="bell"]'), item: page.locator('.nc-item') });
async function openList(page) {
  await page.locator('.ah-waffle').click();
  await page.locator('.ah-menu [data-key="bell"]').click();
  await expect(page.locator('.nc-list, .nc-msg').first()).toBeVisible();
  await settled(page);
}

test('the dot on the home page and in a game, the list, and it\'s gone everywhere once they\'ve looked', async ({ page }) => {
  const problems = await signedIn(page, FULL());
  const { waffle, dot, menu, tile, item } = parts(page);
  await expect(dot).toBeVisible();
  await shot(page, 'home-dot');
  await openPage(page, '/bricks.html');
  await expect(dot).toBeVisible();
  await waffle.click();
  await expect(menu.locator('.grid button').first()).toHaveText('Notifications3 new');
  await shot(page, 'game-menu');
  await page.keyboard.press('Escape');
  await openPage(page, '/');
  await waffle.click();
  await expect(tile).toHaveText('Notifications3 new');
  await shot(page, 'home-menu');
  await tile.click();
  await expect(item).toHaveCount(6);
  await expect(page.locator('.nc-item.new')).toHaveCount(3);
  await expect(dot).toHaveCount(0);
  for (const size of [null, { width: 412, height: 640 }, { width: 844, height: 390 }]) {
    if (size && test.info().project.name !== 'phone') continue;
    if (size) await page.setViewportSize(size);
    await page.waitForTimeout(350);
    const box = await menu.boundingBox(), at = page.viewportSize();
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= at.width && box.y + box.height <= at.height, JSON.stringify([box, at])).toBe(true);
    await shot(page, 'home-list');
  }
  await openPage(page, '/bricks.html');
  await page.waitForTimeout(500);
  await expect(dot).toHaveCount(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a guest gets the sign-in in the bell, and comes back to the same page signed in', async ({ page }) => {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/snake.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.ah-dot')).toHaveCount(0);
  await openList(page);
  await expect(page.locator('.nc-msg')).toContainText('Sign in to see what you missed.');
  await shot(page, 'guest');
  await fake('/test/next-once', { as: who() });
  await page.locator('.ah-menu').getByRole('button', { name: 'Sign in with ARKS ID' }).click();
  await expect.poll(() => page.evaluate(() => typeof ArcadeProfile !== 'undefined' && (ArcadeProfile.get() || {}).name).catch(() => '')).toBe(who() === 'alex' ? 'Alex' : 'Kim');
  expect(new URL(page.url()).pathname).toBe('/snake.html');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('an arcade with no sign-in service, or an older one, has no bell', async ({ page }) => {
  await page.route('**/api/bell/count*', r => r.fulfill({ json: { on: false } }));
  const problems = await signedIn(page, FULL());
  await page.locator('.ah-waffle').click();
  await expect(page.locator('.ah-menu')).toBeVisible();
  await expect(page.locator('.ah-menu [data-key="bell"]')).toHaveCount(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test.describe('on an Android device', () => {
test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' });
test('notifications off on this device: the list still fills, and Turn on turns them on', async ({ page }) => {
  // Pretend the device's push service: subscribing works and hands back a subscription.
  await page.addInitScript(() => {
    const sub = { endpoint: 'https://push.example/test', options: {}, toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'x', auth: 'y' } }; }, unsubscribe: async () => true };
    let on = false;
    window.__on = () => on;
    Object.defineProperty(window, 'Notification', { value: { permission: 'default', requestPermission: async () => 'granted' }, configurable: true });
    window.PushManager = window.PushManager || function PushManager() {};
    navigator.serviceWorker.register = async () => ({ pushManager: { getSubscription: async () => (on ? sub : null),
      subscribe: async o => { sub.options = { applicationServerKey: o.applicationServerKey }; on = true; window.Notification.permission = 'granted'; return sub; } }, getNotifications: async () => [] });
  });
  await page.route('**/api/push/subscribe', r => r.fulfill({ json: { ok: true } }));
  await page.route('**/api/push/check', r => r.fulfill({ json: { on: true } }));
  const problems = await signedIn(page, FULL());
  await openList(page);
  const note = page.locator('.nc-note');
  await expect(note).toContainText('Notifications are off on this device.');
  await expect(page.locator('.nc-item')).toHaveCount(6);
  await shot(page, 'notifications-off');
  // Turned sideways, the note is one short line, so there's room for the notifications under it.
  const upright = page.viewportSize();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(400);
  await shot(page, 'notifications-off');
  const whole = await page.locator('.nc-list').evaluate(l => { const b = l.getBoundingClientRect(); return [...l.querySelectorAll('.nc-body')].filter(i => i.getBoundingClientRect().bottom <= b.bottom - 24).length; });   // (above the fade)
  expect(whole).toBeGreaterThanOrEqual(2);
  await page.setViewportSize(upright);
  await note.getByRole('button', { name: 'Turn on' }).click();
  // The first time on a device there's one more step to do in Chrome.
  await expect(page.locator('.apf-card h2')).toHaveText('One more step in Chrome');
  expect(await page.evaluate(() => window.__on())).toBe(true);
  // Then back to the list, with nothing left to turn on.
  await page.getByRole('button', { name: 'Got it' }).click();
  await expect(page.locator('.apf')).toBeHidden();
  await expect(page.locator('.nc-item')).toHaveCount(6);
  await expect(note).toHaveCount(0);
  expect(problems, problems.join('\n')).toEqual([]);
});
});

test('a move in the game on the screen never lights the dot, and opening it from another page clears it', async ({ page, browser }) => {
  test.setTimeout(60000);
  const problems = await signedIn(page);
  // Sam, somewhere else, hosts a game they join.
  const other = await browser.newContext({ baseURL: `http://localhost:${PORT}` });
  const sam = await other.newPage();
  await fake('/test/next-once', { as: 'sam' });
  await sam.goto('/auth/signin?return=/');
  await sam.waitForURL(u => new URL(u).pathname === '/');
  const does = (p, body) => sam.evaluate(async ([path, b]) => {
    const me = await (await fetch('/api/arksid/me')).json();
    const r = await fetch('/api/crisscross' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': me.token }, body: JSON.stringify(b || {}) });
    return { status: r.status, data: await r.json() };
  }, [p, body]);
  const made = await does('/games', { kind: 'online', seats: 2 });
  await openPage(page, '/crisscross.html');
  await page.locator('.cc-li-title', { hasText: 'Sam\'s lobby' }).first().click();
  await page.locator('#inviteJoin').click();
  await expect(page.locator('#game')).toBeVisible();
  const { dot, menu } = parts(page);
  await page.evaluate(() => { window.dots = 0; new MutationObserver(l => { for (const m of l) for (const n of m.addedNodes) if (n.className === 'ah-dot') window.dots++; }).observe(document.querySelector('.ah-waffle'), { childList: true }); });
  expect((await does(`/games/${made.data.id}/pass`)).status).toBe(200);
  // The service worker's word, and the count behind it (a kept one is a second old by then).
  await page.waitForTimeout(1200);
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { bell: true } })));
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.dots)).toBe(0);
  // Its own line in the list only closes the menu: this is the game it opens.
  await openList(page);
  await page.evaluate(() => { window.sameplace = true; });
  await page.locator('.nc-item', { hasText: 'Sam passed. Your move!' }).click();
  await expect(menu).toHaveCount(0);
  expect(await page.evaluate(() => window.sameplace)).toBe(true);
  // Away from the game, the next one does.
  await fake('/test/bell', { as: who(), items: [{ title: 'Words with Family', body: 'Sam played a word.', tag: `ww-${made.data.id}`, url: `/crisscross.html?game=${made.data.id}` }] });
  await page.waitForTimeout(1100);
  await openPage(page, '/');
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { bell: true } })));
  await expect(dot).toBeVisible();
  await page.goto(`/crisscross.html?game=${made.data.id}`);
  await expect(page.locator('#game')).toBeVisible();
  await expect(dot).toHaveCount(0);
  await openPage(page, '/');
  await expect(dot).toHaveCount(0);
  await other.close();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('opening one over a game that can\'t be kept asks first', async ({ page }) => {
  const problems = await signedIn(page, FULL(), '/chess.html');
  await page.locator('#goBtn').click();
  await expect(page.locator('#game')).toBeVisible();
  // One move, so there's something to lose.
  await page.waitForTimeout(300);
  const sq = async (x, y) => { const b = await page.locator('#board').boundingBox(); await page.mouse.click(b.x + b.width * (x + 0.5) / 8, b.y + b.height * (y + 0.5) / 8); };
  await expect(async () => { await sq(4, 6); await sq(4, 4); await expect(page.locator('#moveList')).toContainText('4', { timeout: 1500 }); }).toPass({ timeout: 15000 });
  const news = page.locator('.nc-item', { hasText: 'Space Sharks' });
  await openList(page);
  await news.click();
  const ask = page.locator('.ab-confirm');
  await expect(ask.locator('h2')).toHaveText('Leave this game? You\'ll lose your progress.');
  // The second tap of a double tap on the notification, landing on Leave or outside the card, answers nothing.
  const leave = await ask.getByRole('button', { name: 'Leave' }).boundingBox();
  await page.mouse.click(leave.x + leave.width / 2, leave.y + leave.height / 2);
  await page.mouse.click(5, 5);
  await expect(ask).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/chess.html');
  await page.waitForTimeout(550);
  await ask.getByRole('button', { name: 'Keep playing' }).click();
  await expect(page.locator('#game')).toBeVisible();
  await openList(page);
  await news.click();
  await expect(ask).toBeVisible();
  await page.waitForTimeout(550);
  await ask.getByRole('button', { name: 'Leave' }).click();
  await page.waitForURL('**/sharks.html');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a game that keeps itself waits behind the list, and is still there after opening one', async ({ page }) => {
  const problems = await signedIn(page, FULL(), '/snake.html');
  await snake.play(page);
  await openList(page);
  const head = () => page.evaluate(() => JSON.stringify(window.SnakeTest.game().snake || window.SnakeTest.game().body));
  const at = await head();
  await page.waitForTimeout(600);
  expect(await head()).toBe(at);
  await page.locator('.nc-item', { hasText: 'Space Sharks' }).click();
  await page.waitForURL('**/sharks.html');
  await expect(page.locator('.ab-confirm')).toHaveCount(0);
  await openPage(page, '/snake.html');
  await expect(page.locator('#continueBtn')).toBeVisible();
  expect(problems, problems.join('\n')).toEqual([]);
});

// A game that was moving stays still behind the list, behind the menu after it, and counts 3, 2, 1 once that's gone.
for (const [name, path, go, moving] of [
  ['Snake', '/snake.html', async p => { await p.keyboard.press('ArrowUp'); }, () => document.body.dataset.state === 'playing'],
  ['Brick Breaker', '/bricks.html', async p => { await p.keyboard.press('Space'); }, () => window.BricksTest.state() === 'playing'],
  ['Block Drop', '/blocks.html', async p => { await p.keyboard.press('Space'); }, () => window.BlocksTest.state() === 'playing'],
  ['Dino Dash', '/dino.html', async p => { await p.keyboard.press('Space'); }, () => window.DinoTest.state() === 'playing']
]) {
  test(`${name} waits until the whole menu is closed, not only the list`, async ({ page }) => {
    const problems = await signedIn(page, FULL(), path);
    // (A game an earlier test left paused is waiting: carry it on.)
    if (name === 'Snake') await snake.play(page);
    const kept = page.locator('#continueBtn');
    if (await kept.isVisible().catch(() => false)) await kept.click();
    await expect(async () => { if (!(await page.evaluate(moving))) await go(page); await expect.poll(() => page.evaluate(moving), { timeout: 1500 }).toBe(true); }).toPass({ timeout: 10000 });
    await openList(page);
    await page.locator('.ah-up').click();
    await expect(page.locator('.ah-menu [data-key="bell"]')).toBeVisible();
    for (let i = 0; i < 6; i++) { expect(await page.locator('.paused-count').count()).toBe(0); await page.waitForTimeout(150); }
    await page.keyboard.press('Escape');
    await expect(page.locator('.paused-count')).toBeVisible();
    expect(problems, problems.join('\n')).toEqual([]);
  });
}

// The clock of a game that asks waits while the question is up, and runs again after Keep playing.
const text = sel => p => p.locator(sel).textContent();
for (const [name, path, start, clock] of [
  ['Rambler', '/rambler.html', ['#modeList .mode.no-tv[data-mode="solo"]', '#startBtn'], text('#clock')],
  ['Shuffle Scuffle', '/scuffle.html', ['#modeSeg [data-mode="free"]', '#goBtn'], text('#clock')],
  ['Know-It-All', '/trivia.html', ['.steps-next', '#goBtn'], p => p.locator('#qTimerFill').evaluate(f => f.style.transform)]
]) {
  test(`${name}'s clock waits while "Leave this game?" is up`, async ({ page }) => {
    test.setTimeout(60000);
    await signedIn(page, FULL(), path);
    for (const sel of start) if (sel !== '.steps-next' || await page.locator(sel).isVisible().catch(() => false)) await page.locator(sel).click();
    const first = await clock(page);
    await expect.poll(() => clock(page), { timeout: 15000 }).not.toBe(first);
    await openList(page);
    await page.locator('.nc-item', { hasText: 'Space Sharks' }).click();
    const ask = page.locator('.ab-confirm');
    await expect(ask).toBeVisible();
    await page.waitForTimeout(600);
    const at = await clock(page);
    await page.waitForTimeout(2500);
    expect(await clock(page)).toBe(at);
    await ask.getByRole('button', { name: 'Keep playing' }).click();
    await expect.poll(() => clock(page), { timeout: 5000 }).not.toBe(at);
  });
}

test('Tumbler Rumble waits behind the list and the question, and carries on after Keep playing', async ({ page }) => {
  await signedIn(page, FULL(), '/tumbler.html');
  const mode = () => page.evaluate(() => window.TumblerTest && window.TumblerTest.state().mode);
  await expect(async () => { await page.keyboard.press('Space'); await expect.poll(mode, { timeout: 1500 }).toBe('playing'); }).toPass({ timeout: 10000 });
  await page.evaluate(() => { document.querySelector('.ah-waffle').click(); document.querySelector('.ah-menu [data-key="bell"]').click(); });
  await expect.poll(mode).toBe('paused');
  await expect(page.locator('.nc-item').first()).toBeVisible();
  await settled(page);
  await page.locator('.nc-item', { hasText: 'Space Sharks' }).click();
  const ask = page.locator('.ab-confirm');
  await expect(ask).toBeVisible();
  await page.waitForTimeout(1000);
  expect(await mode()).toBe('paused');
  await ask.getByRole('button', { name: 'Keep playing' }).click();
  await expect.poll(mode).toBe('resuming');
});

// ---- the next page takes its time, or never comes ----
const snake = {
  state: page => page.evaluate(() => document.body.dataset.state),
  body: page => page.evaluate(() => JSON.stringify(window.SnakeTest.game().snake || window.SnakeTest.game().body)),
  // Moving. Always a new game (an earlier test may have left one paused), and in Wrap-around, where walls don't end
  // it: on a slow machine the snake would run into one before the list is open.
  async play(page) {
    if (await page.locator('#continueBtn').isVisible().catch(() => false)) {
      await page.evaluate(() => ArcadePaused.clear('snake'));
      await openPage(page, '/snake.html');
    }
    if (await snake.state(page) === 'ready') await page.getByRole('button', { name: /^Wrap/ }).click();
    await expect(async () => {
      if (await snake.state(page) !== 'playing') await page.keyboard.press('ArrowUp');
      await expect.poll(() => snake.state(page), { timeout: 1500 }).toBe('playing');
      await expect(page.locator('.paused-count')).toHaveCount(0, { timeout: 4000 });
    }).toPass({ timeout: 15000 });
  }
};
// The page writes down what the game looks like ten times a second, because the test can't look at a page that's on
// its way out. Kept in the tab's storage, so it can be read from the page that comes next.
const record = page => page.evaluate(() => {
  const list = [], from = performance.now();
  clearInterval(window.recorder);
  window.recorder = setInterval(() => {
    const snake = window.SnakeTest && window.SnakeTest.game(), clock = document.getElementById('clock');
    list.push([Math.round(performance.now() - from), snake ? JSON.stringify(snake.snake || snake.body) : clock.textContent, document.querySelectorAll('.paused-count').length]);
    sessionStorage.setItem('seen', JSON.stringify(list));
  }, 100);
});
// Between these two moments it was written down, nothing moved and nothing counted down.
async function stood(page, from, to) {
  const list = (await page.evaluate(() => JSON.parse(sessionStorage.getItem('seen')))).filter(([t]) => t >= from && t <= to);
  expect(list.length).toBeGreaterThan((to - from) / 100 / 3);
  expect(list.at(-1)[0]).toBeGreaterThan(to - 500);
  expect(list.filter(x => x[2]), 'a countdown').toEqual([]);
  expect(new Set(list.map(x => x[1])).size, 'how many ways it looked').toBe(1);
}
const toSharks = page => page.locator('.nc-item', { hasText: 'Space Sharks' });

test('Snake waits for a next page that takes 7 seconds, and Continue is there on coming back', async ({ page }) => {
  test.setTimeout(60000);
  await signedIn(page, FULL(), '/snake.html');
  await page.route('**/sharks.html', async route => { await new Promise(r => setTimeout(r, 7000)); await route.continue(); });
  await snake.play(page);
  await openList(page);
  await record(page);
  await toSharks(page).click({ noWaitAfter: true });
  await page.waitForURL('**/sharks.html', { timeout: 15000 });
  await stood(page, 0, 6500);
  await openPage(page, '/snake.html');
  await expect(page.locator('#continueBtn')).toBeVisible();
});

test('a next page that never comes gives the game back: at once after Stop, and with a press when nothing says so', async ({ page }) => {
  test.setTimeout(60000);
  await signedIn(page, FULL(), '/snake.html');
  let answer = 'never';
  await page.route('**/sharks.html', route => (answer === 'never' ? undefined : route.fulfill({ status: 204 })));
  await snake.play(page);
  await openList(page);
  const browserStop = await page.context().newCDPSession(page);
  await record(page);
  await toSharks(page).click({ noWaitAfter: true });
  await new Promise(r => setTimeout(r, 2000));
  await browserStop.send('Page.stopLoading');   // (the browser's Stop button)
  await stood(page, 0, 1800);
  await expect(page.locator('.paused-count')).toBeVisible();
  await expect(page.locator('.paused-count')).toHaveCount(0, { timeout: 6000 });
  // A server that answers with no page: the browser stays here and says nothing about it.
  answer = 'nothing';
  await snake.play(page);
  await openList(page);
  await toSharks(page).click({ noWaitAfter: true });
  await expect(page.locator('.ah-menu')).toHaveCount(0);
  await record(page);
  // Tapping while it could still be on its way isn't asking for the game.
  await page.waitForTimeout(1000);
  await page.mouse.click(20, 300);
  await page.waitForTimeout(9500);
  await stood(page, 0, 10000);
  await page.mouse.click(20, 300);
  await expect(page.locator('.paused-count')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/snake.html');
});

test('Tumbler Rumble: a controller\'s press is enough to get the game back too', async ({ page }) => {
  test.setTimeout(60000);
  await page.addInitScript(() => {
    window.testPad = { index: 0, id: 'Test pad', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [window.testPad, null, null, null] });
  });
  // (Held for two drawn frames each way, because the game looks at the controller once a frame.)
  const pressA = () => page.evaluate(async () => {
    for (const down of [true, false]) {
      window.testPad.buttons[0].pressed = down;
      for (let i = 0; i < 2; i++) await new Promise(r => requestAnimationFrame(r));
    }
  });
  await signedIn(page, FULL(), '/tumbler.html');
  await page.route('**/sharks.html', route => route.fulfill({ status: 204 }));
  const mode = () => page.evaluate(() => (window.TumblerTest ? window.TumblerTest.state().mode : 'idle'));
  await openList(page);
  await toSharks(page).click({ noWaitAfter: true });
  await expect(page.locator('.ah-menu')).toHaveCount(0);
  await pressA();
  await page.waitForTimeout(10500);
  expect(await mode()).toBe('idle');
  await pressA();
  await expect(async () => { await pressA(); await expect.poll(mode, { timeout: 1500 }).toBe('playing'); }).toPass({ timeout: 8000 });
});

test('after Leave, and after Sign in, the game waits for the next page too', async ({ page, browser }) => {
  test.setTimeout(60000);
  // (Rambler on your own is a new round every time.)
  await signedIn(page, FULL(), '/rambler.html');
  await page.route('**/sharks.html', async route => { await new Promise(r => setTimeout(r, 4000)); await route.continue(); });
  for (const sel of ['#modeList .mode.no-tv[data-mode="solo"]', '#startBtn']) await page.locator(sel).click();
  const clock = () => page.locator('#clock').textContent();
  const first = await clock();
  await expect.poll(clock, { timeout: 15000 }).not.toBe(first);
  await openList(page);
  await toSharks(page).click();
  const ask = page.locator('.ab-confirm');
  await expect(ask).toBeVisible();
  await page.waitForTimeout(600);
  await record(page);
  await ask.getByRole('button', { name: 'Leave' }).click({ noWaitAfter: true });
  await page.waitForURL('**/sharks.html', { timeout: 15000 });
  await stood(page, 0, 3500);

  // A guest's only way out of the menu is Sign in.
  const ctx = await browser.newContext({ baseURL: `http://localhost:${PORT}` });
  const guest = await ctx.newPage();
  await quietFonts(guest);
  await openPage(guest, '/snake.html');
  await guest.getByRole('button', { name: /Play as a guest/ }).click();
  await guest.getByRole('button', { name: 'Play', exact: true }).click();
  await guest.route('**/auth/signin*', async route => { await new Promise(r => setTimeout(r, 4000)); await route.fulfill({ contentType: 'text/html', body: '<title>Sign in</title>' }); });
  await snake.play(guest);
  await openList(guest);
  await record(guest);
  await guest.locator('.ah-menu').getByRole('button', { name: 'Sign in with ARKS ID' }).click({ noWaitAfter: true });
  await guest.waitForURL('**/auth/signin*', { timeout: 15000 });
  await stood(guest, 0, 3500);
  await ctx.close();
});

test('when the page never hears who is signed in, looking still counts', async ({ page }) => {
  await signedIn(page, FULL());
  await page.route('**/api/arksid/me*', route => route.fulfill({ status: 500, json: { error: 'x' } }), { times: 1 });
  const said = [];
  page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/api/bell/seen')) said.push(r.postDataJSON()); });
  await openPage(page, '/bricks.html');
  await expect(page.locator('.ah-dot')).toBeVisible();
  await openList(page);
  await expect(page.locator('.nc-item.new')).toHaveCount(3);
  await expect.poll(() => said.length).toBe(1);
  expect(Object.keys(said[0])).toEqual(['upTo']);
  // The next question about the dot, past the count that's kept for a moment.
  await page.waitForTimeout(1100);
  const asked = page.waitForResponse(r => r.url().includes('/api/bell/count'));
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { bell: true } })));
  expect((await (await asked).json()).new).toBe(0);
  await expect(page.locator('.ah-dot')).toHaveCount(0);
});

test('the pink dot and the turquoise one for the last game\'s results don\'t touch', async ({ page }) => {
  await signedIn(page, FULL(), '/snake.html');
  await expect(page.locator('.ah-dot')).toBeVisible();
  const [pink, green] = await page.locator('.ah-waffle').evaluate(w => {
    w.classList.add('ew-dot');
    const b = w.getBoundingClientRect(), d = w.querySelector('.ah-dot').getBoundingClientRect(), g = getComputedStyle(w, '::after');
    const top = b.top + parseFloat(g.top), left = b.left + parseFloat(g.left), px = parseFloat(g.width);
    return [{ bottom: d.bottom }, { top, ring: 2, color: g.backgroundColor, inside: left >= b.left && left + px <= b.right && top + px <= b.bottom }];
  });
  expect(green.inside).toBe(true);
  expect(green.color).toBe('rgb(0, 255, 194)');
  expect(green.top - green.ring).toBeGreaterThan(pink.bottom);
  await shot(page, 'two-dots');
});

test.describe('on a TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 }, isMobile: false, hasTouch: false });
  test('only news for everyone, with the remote', async ({ page }, info) => {
    test.skip(info.project.name !== 'laptop', 'once, at TV size');
    const problems = await signedIn(page, FULL().map(i => (i.kind === 'news' ? { ...i, seen: false } : i)));
    await openPage(page, '/?tv=1');
    const { waffle, dot, menu, tile, item } = parts(page);
    await expect(dot).toBeVisible();
    await waffle.focus();
    await page.keyboard.press('Enter');
    await expect(tile).toHaveText('Notifications1 new');
    await shot(page, 'tv-menu');
    await page.keyboard.press('Enter');
    await expect(item).toHaveCount(1);
    await expect(item).toBeFocused();
    await expect(item).toContainText('Space Sharks just landed in the Arcade.');
    await shot(page, 'tv-list');
    for (const k of ['ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowLeft', 'ArrowRight']) {
      await page.keyboard.press(k);
      expect(await page.evaluate(() => !!document.activeElement.closest('.ah-menu')), k).toBe(true);
    }
    await page.goBack();
    await expect(tile).toBeFocused();
    await page.goBack();
    await expect(menu).toHaveCount(0);
    expect(problems, problems.join('\n')).toEqual([]);
  });
});
