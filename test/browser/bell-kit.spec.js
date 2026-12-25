'use strict';

// The bell's shared browser files (public/bell.js, bell.css, inside waffle.js's menu) against a pretend server, on a
// small page of their own with security rules stricter than the arcade's: no styles written into the page. What the
// arcade adds to them is in bell.spec.js.

const { test, expect } = require('@playwright/test');
const { watchProblems, settled } = require('./helpers');

const NOW = new Date(2026, 11, 20, 15, 0).getTime();   // a Sunday, 3 PM
const HOUR = 3600e3, DAY = 24 * HOUR;
const item = (id, x) => ({ id, app: 'arcade', appName: 'ARKS Arcade', kind: 'turn', title: 'Chess', body: 'Tobias moved. Your move!', at: NOW - HOUR, isNew: false, action: null, path: '/chess.html', href: null, ...x });
const ITEMS = [
  item(9, { title: 'Words with Family', body: 'Juniper played QUARTZ for 34 points. You better come to win!', isNew: true, path: '/crisscross.html?game=abc' }),
  item(8, { kind: 'chat', body: '<img src=x onerror="window.hacked=1">', isNew: true }),
  item(7, { kind: 'news', title: 'Just added', body: 'Space Sharks just landed in the Arcade. Come try it!', isNew: true, at: NOW - 3 * DAY, action: 'Play now' }),
  item(6, { at: NOW - 6 * HOUR }),
  item(5, { appName: 'Calendar', kind: 'party', title: 'Dinner', at: NOW - 2 * DAY, path: null, href: 'https://calendar.example/day' }),
  item(4, { title: 'Bad link', at: NOW - 9 * DAY, path: '//evil.example/x' }),
  item(3, { title: 'Worse link', at: NOW - 9 * DAY, path: null, href: 'javascript:window.hacked=1' })
];
const LOTS = [...ITEMS, ...Array.from({ length: 30 }, (_, i) => item(-i, { at: NOW - 10 * DAY }))];

// server: what the pretend server says. Its answers can be changed while the page is open.
async function open(page, server = {}, { attach = '{}', path = '/stand-in', head = '' } = {}) {
  const s = { signedIn: true, new: 3, items: ITEMS, asked: [], ...server };
  const problems = watchProblems(page);
  await page.clock.install({ time: NOW });
  await page.route('**/api/bell**', async route => {
    const r = route.request(), u = new URL(r.url());
    s.asked.push(`${r.method()} ${u.pathname}${u.search}${r.postData() || ''}`);
    if (s.wait) await s.wait;
    if (s.hold && r.method() === 'POST') await s.hold;
    if (s.status) return route.fulfill({ status: s.status, json: { error: 'x' } });
    if (s.off) return route.fulfill({ json: { on: false, signedIn: false, new: 0 } });
    if (r.method() === 'POST') s.new = s.left || 0;
    const body = { on: true, signedIn: s.signedIn, new: s.signedIn ? s.new : 0 };
    return route.fulfill({ json: /\/(count|seen)$/.test(u.pathname) ? body : { ...body, upTo: s.items.length ? 9 : 0, items: s.signedIn ? s.items : [] } });
  });
  await page.route(`**${path}*`, route => route.fulfill({
    contentType: 'text/html',
    headers: { 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'" },
    body: `<!doctype html><html lang="en"${head}><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Stand-in</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/stand-in.css"><link rel="stylesheet" href="/waffle.css">
      <div class="top"><button class="ah-waffle" type="button" title="Menu" aria-label="Menu"><span class="mist-waffle">▦</span></button></div><p>The page under it.</p>
      <script src="/waffle.js"></script><script src="/bell.js"></script><script src="/stand-in.js"></script>`
  }));
  await page.route('**/stand-in.css', route => route.fulfill({ contentType: 'text/css', body: 'body{margin:0;background:#170a2e;color:#fff;font-family:sans-serif}.top{display:flex;justify-content:flex-end;padding:14px}html.tv body{zoom:1.5}' }));
  await page.route('**/stand-in.js', route => route.fulfill({ contentType: 'text/javascript', body: `
    window.did = [];
    window.waffle = ArksWaffle.create({ button: document.querySelector('.ah-waffle'), items: () => [ArksWaffle.fullScreen()] });
    window.bell = ArksBell.attach(waffle, ${attach});` }));
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  return { s, problems };
}
const parts = page => ({ waffle: page.locator('.ah-waffle'), dot: page.locator('.ah-dot'), menu: page.locator('.ah-menu'), tile: page.locator('.ah-menu [data-key="bell"]') });
const step = page => page.evaluate(() => (history.state && history.state.arksMenu) || 0);
const shots = async (page, name) => { if (process.env.BELL_SHOTS) { await page.waitForTimeout(350); await page.screenshot({ path: `${process.env.BELL_SHOTS}/bell-${name}-${test.info().project.name}.png` }); } };

test('the dot, "3 new", and the list: opening the bell is what clears it', async ({ page }) => {
  const { s, problems } = await open(page);
  const { waffle, dot, menu, tile } = parts(page);
  await expect(dot).toBeVisible();
  await expect(waffle).toHaveAttribute('aria-label', 'Menu, 3 new notifications');
  // Opening the menu for something else leaves the dot alone.
  await waffle.click();
  await expect(menu.locator('.grid button').first()).toHaveText('Notifications3 new');
  await expect(tile).toHaveClass(/ah-hot/);
  await shots(page, 'menu');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(dot).toBeVisible();
  expect(s.asked.filter(a => a.startsWith('POST'))).toEqual([]);

  await waffle.click();
  await tile.click();
  await expect(page.locator('.nc-group')).toHaveText(['New', 'Today', 'Earlier']);
  await expect(page.locator('.nc-when')).toHaveText(['2:00 PM', '2:00 PM', 'Thu', '9:00 AM', 'Fri', 'Dec 11', 'Dec 11']);
  await expect(page.locator('.nc-go')).toHaveText(['Open game ›', 'Open chat ›', 'Play now ›', 'Open game ›', 'Open ›']);
  await expect(page.locator('.nc-app').first()).toHaveText('Arcade');
  await expect(page.locator('.nc-item.new')).toHaveCount(3);
  // Text is text, and an address that isn't one goes nowhere.
  await expect(page.locator('.nc-body').nth(1)).toHaveText('<img src=x onerror="window.hacked=1">');
  await expect(page.locator('div.nc-item')).toHaveCount(2);
  await expect(dot).toHaveCount(0);
  await expect(waffle).toHaveAttribute('aria-label', 'Menu');
  expect(s.asked.filter(a => a.startsWith('POST'))).toEqual(['POST /api/bell/seen{"upTo":9}']);
  await shots(page, 'list');

  // Menu goes back to the buttons, where the bell holds still.
  await settled(page);
  await page.locator('.ah-up').click();
  await expect(tile).toHaveText('Notifications');
  await expect(tile).toBeFocused();
  await expect(tile).not.toHaveClass(/ah-hot/);
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Back goes from the list to the menu to the page', async ({ page }) => {
  const { problems } = await open(page);
  const { waffle, menu, tile } = parts(page);
  await waffle.click();
  await tile.click();
  await expect(page.locator('.nc-item').first()).toBeVisible();
  expect(await step(page)).toBe(2);
  await page.goBack();
  await expect(tile).toBeVisible();
  await expect(page.locator('.nc-item')).toHaveCount(0);
  await page.goBack();
  await expect(menu).toHaveCount(0);
  expect(await step(page)).toBe(0);
  // A tap outside the list closes all of it, with both its steps, and so does a reload.
  await waffle.click();
  await tile.click();
  await settled(page);
  await page.mouse.click(4, 4);
  await expect(menu).toHaveCount(0);
  await expect.poll(() => step(page)).toBe(0);
  await waffle.click();
  await tile.click();
  await expect.poll(() => step(page)).toBe(2);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => step(page)).toBe(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a menu on its way out takes no more presses, and Tab stays inside the list', async ({ page }) => {
  const { problems } = await open(page);
  const { waffle, menu, tile } = parts(page);
  await waffle.click();
  await expect(tile).toBeVisible();
  const steps = await page.evaluate(() => history.length);
  // Closed, and its bell pressed again before it has faded (a double tap, or Enter on it).
  await page.evaluate(() => { waffle.close(); const b = document.querySelector('.ah-menu [data-key="bell"]'); b.click(); b.click(); });
  expect(await menu.first().evaluate(m => getComputedStyle(m).pointerEvents)).toBe('none');
  await expect(menu).toHaveCount(0);
  await expect.poll(() => step(page)).toBe(0);
  expect(await page.evaluate(() => history.length)).toBe(steps);
  await waffle.click();
  await tile.click();
  await expect(page.locator('.nc-item').first()).toBeVisible();
  // (and the list's own Menu button, the same way)
  await page.evaluate(() => { const up = document.querySelector('.ah-up'); waffle.close(); up.click(); });
  await expect(menu).toHaveCount(0);
  await expect.poll(() => step(page)).toBe(0);
  await waffle.click();
  await tile.click();
  await expect(page.locator('a.nc-item')).toHaveCount(5);
  const links = 5;
  await page.locator('.ah-up').focus();
  for (let i = 0; i < links; i++) await page.keyboard.press('Tab');
  await expect(page.locator('a.nc-item').last()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('.ah-up')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('a.nc-item').last()).toBeFocused();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('what comes in for the thing on the screen never lights the dot', async ({ page }) => {
  const { s } = await open(page, { new: 0 }, { attach: '{ looking: () => window.tags || [], covering: on => did.push(on) }' });
  const { waffle, dot, tile } = parts(page);
  await page.evaluate(() => {
    window.tags = ['chess-AB'];
    new MutationObserver(l => { for (const m of l) for (const n of m.addedNodes) if (n.className === 'ah-dot') did.push('dot'); }).observe(document.querySelector('.ah-waffle'), { childList: true });
  });
  s.new = 1;
  await page.clock.runFor(60000);
  await expect.poll(() => s.asked.at(-1)).toBe('POST /api/bell/seen{"tag":"chess-AB"}');
  await expect(dot).toHaveCount(0);
  // One from somewhere else as well: that one does, and it isn't asked about again and again.
  s.new = 2; s.left = 1;
  await page.clock.runFor(60000);
  await expect(dot).toBeVisible();
  const n = s.asked.length;
  await page.clock.runFor(60000);
  await expect.poll(() => s.asked.length).toBe(n + 1);
  expect(await page.evaluate(() => window.did)).toEqual(['dot']);
  // The list says when it covers the page and when it's gone.
  await waffle.click();
  await tile.click();
  await expect(page.locator('.nc-item').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  // (The one from somewhere else came in while they were reading, so it's still new.)
  expect((await page.evaluate(() => window.did)).slice(1)).toEqual([true, 'dot', false]);
  // Going back to the menu isn't the end of it: whatever waits behind the list waits until the whole menu is gone.
  await page.evaluate(() => { window.did = []; });
  await waffle.click();
  await tile.click();
  await page.keyboard.press('Escape');
  await expect(tile).toBeVisible();
  expect((await page.evaluate(() => window.did)).filter(x => x !== 'dot')).toEqual([true]);
  await page.keyboard.press('Escape');
  expect((await page.evaluate(() => window.did)).filter(x => x !== 'dot')).toEqual([true, false]);
});

test('tapping one opens its page, and Back from there lands on this one', async ({ page }) => {
  await open(page);
  await page.route('**/crisscross.html*', route => route.fulfill({ contentType: 'text/html', body: '<title>The game</title>' }));
  const { waffle, menu, tile } = parts(page);
  await waffle.click();
  await tile.click();
  await settled(page);
  await page.locator('.nc-item').first().click();
  await page.waitForURL('**/crisscross.html?game=abc');
  await page.goBack();
  await page.waitForURL('**/stand-in');
  await expect.poll(() => step(page)).toBe(0);
  await expect(menu).toHaveCount(0);
});

test('an app can ask first: its own way of opening one gets the address', async ({ page }) => {
  await open(page, {}, { attach: '{ go: (url, it) => did.push([url, it.id]) }' });
  const { waffle, menu, tile } = parts(page);
  await waffle.click();
  await tile.click();
  await settled(page);
  await page.locator('.nc-item', { hasText: 'Dinner' }).click();
  await expect.poll(() => page.evaluate(() => window.did)).toEqual([['https://calendar.example/day', 5]]);
  await expect(menu).toHaveCount(0);
  expect(await step(page)).toBe(0);
});

test('a long list fades with a line saying there\'s more, and fits the screen', async ({ page }) => {
  await open(page, { items: LOTS });
  const { waffle, menu, tile } = parts(page);
  await waffle.click();
  await tile.click();
  const hint = page.locator('.nc-hint');
  await expect(hint).toBeVisible();
  await page.waitForTimeout(350);
  const box = await menu.boundingBox(), size = page.viewportSize();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
  await shots(page, 'long');
  await page.locator('.nc-list').evaluate(l => { l.scrollTop = l.scrollHeight; });
  await expect(hint).toBeHidden();
  if (test.info().project.name === 'phone') {
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(async () => { const b = await menu.boundingBox(); return b.y >= 0 && b.y + b.height <= 390 && b.x >= 0 && b.x + b.width <= 844; }).toBe(true);
    await page.locator('.nc-list').evaluate(l => { l.scrollTop = 0; });
    await expect(hint).toBeVisible();
    await shots(page, 'sideways');
  }
});

test('a guest is offered the sign-in, never a dot', async ({ page }) => {
  const { problems, s } = await open(page, { signedIn: false }, { attach: '{ signIn: { label: "Sign in with ARKS ID", run: () => did.push("in") } }' });
  const { waffle, dot, menu, tile } = parts(page);
  await expect(dot).toHaveCount(0);
  await waffle.click();
  await expect(tile).toHaveText('Notifications');
  await tile.click();
  await expect(menu).toContainText('Sign in to see what you missed.');
  await shots(page, 'guest');
  await settled(page);
  await menu.getByRole('button', { name: 'Sign in with ARKS ID' }).click();
  await expect.poll(() => page.evaluate(() => window.did)).toEqual(['in']);
  expect(s.asked.every(a => a.includes('/count'))).toBe(true);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('no bell when the server says there isn\'t one', async ({ page }) => {
  const { problems } = await open(page, { off: true });
  const { waffle, dot, menu, tile } = parts(page);
  await waffle.click();
  await expect(menu.locator('.grid button')).toHaveCount(1);
  await expect(tile).toHaveCount(0);
  await expect(dot).toHaveCount(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('someone with no notifications yet, and one that doesn\'t load', async ({ page }) => {
  const { s } = await open(page, { items: [], new: 0 });
  const { waffle, menu, tile } = parts(page);
  await waffle.click();
  await tile.click();
  await expect(menu).toContainText('You don\'t have any notifications right now. I\'ll let you know here when it\'s your turn or someone sends a chat message.');
  expect(s.asked.filter(a => a.startsWith('POST'))).toEqual([]);
  await settled(page);
  await page.locator('.ah-up').click();
  s.status = 502;
  await settled(page);
  await tile.click();
  await expect(menu).toContainText('Your notifications didn\'t load.');
  await shots(page, 'error');
  Object.assign(s, { status: 0, items: ITEMS });
  await settled(page);
  await menu.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.nc-item')).toHaveCount(ITEMS.length);
});

test('notifications are off on this device: the list still fills, and Turn on turns them on', async ({ page }) => {
  await open(page, {}, { attach: `{ notify: { state: async () => 'off', turnOn: async () => { did.push(1); if (did.length === 1) throw new Error('Notifications weren\\'t allowed. Try again and choose Allow.'); } } }` });
  const { waffle, tile } = parts(page);
  await waffle.click();
  await tile.click();
  const note = page.locator('.nc-note');
  await expect(note).toContainText('Notifications are off on this device.');
  await expect(page.locator('.nc-item')).toHaveCount(ITEMS.length);
  await shots(page, 'off');
  await settled(page);
  await note.getByRole('button', { name: 'Turn on' }).click();
  await expect(note).toContainText('Try again and choose Allow.');
  await note.getByRole('button', { name: 'Turn on' }).click();
  await expect(note).toHaveCount(0);
});

test('blocked by the browser: the note says how, with no button that can\'t work', async ({ page }) => {
  await open(page, {}, { attach: `{ notify: { state: async () => 'blocked', turnOn: async () => {}, help: 'Allow them in Chrome.' } }` });
  const { waffle, tile } = parts(page);
  await waffle.click();
  await tile.click();
  await expect(page.locator('.nc-note')).toContainText('Allow them in Chrome.');
  await expect(page.locator('.nc-note button')).toHaveCount(0);
});

test('the dot stays fresh: once a minute, on coming back, and when a notification comes in', async ({ page }) => {
  const { s } = await open(page, { new: 0 });
  const { dot } = parts(page);
  const asked = () => s.asked.length;
  expect(asked()).toBe(1);
  await expect(dot).toHaveCount(0);
  s.new = 1;
  await page.clock.runFor(60000);
  await expect(dot).toBeVisible();
  expect(asked()).toBe(2);
  // A tab nobody is looking at doesn't ask, and asks as soon as someone is.
  const look = hidden => page.evaluate(h => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
  await look(true);
  await page.clock.runFor(180000);
  expect(asked()).toBe(2);
  s.new = 0;
  await look(false);
  await expect(dot).toHaveCount(0);
  expect(asked()).toBe(3);
  // The service worker's word: a second later, past the kept answer.
  s.new = 2;
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { bell: true } })));
  await page.clock.runFor(1000);
  await expect(dot).toBeVisible();
  expect(s.asked.at(-1)).toBe('GET /api/bell/count?fresh=1');
  // The server is down: the dot stays as it was.
  s.status = 503;
  await page.clock.runFor(60000);
  await expect(dot).toBeVisible();
});

test('something that comes in while they\'re reading stays new, and a slow count can\'t bring the dot back', async ({ page }) => {
  const { s } = await open(page, { left: 1 });
  const { waffle, dot, menu, tile } = parts(page);
  await waffle.click();
  await tile.click();
  await expect(page.locator('.nc-item').first()).toBeVisible();
  await expect(waffle).toHaveAttribute('aria-label', 'Menu, 1 new notification');
  await page.keyboard.press('Escape');
  await expect(tile).toHaveText('Notifications1 new');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  // A count that's on its way while the list opens and clears the dot.
  s.left = 0;
  let land;
  s.wait = new Promise(r => { land = r; });
  await page.evaluate(() => { bell.check(); });
  await expect.poll(() => s.asked.filter(a => a.includes('/count')).length).toBe(2);
  s.wait = null;
  await waffle.click();
  await tile.click();
  await expect(dot).toHaveCount(0);
  s.new = 3;
  land();
  await page.waitForTimeout(200);
  await expect(dot).toHaveCount(0);
});

test('Tab stays inside the menu', async ({ page }) => {
  await open(page);
  const { waffle, menu } = parts(page);
  await waffle.click();
  const keys = [];
  for (let i = 0; i < 5; i++) { await page.keyboard.press(i < 3 ? 'Tab' : 'Shift+Tab'); keys.push(await page.evaluate(() => (document.activeElement.closest('.ah-menu') ? document.activeElement.dataset.key : 'outside'))); }
  expect(keys).toEqual(['full', 'bell', 'full', 'bell', 'full']);
  await expect(menu).toBeVisible();
});

test('the second tap of a double tap does nothing to the list, and a key right after does', async ({ page }) => {
  // (It lands on a notification on a phone and on the list's Menu button on a laptop.)
  await open(page, { items: LOTS });
  const { waffle, menu, tile } = parts(page);
  for (const [gap, under] of [[80, 'a.nc-item'], [350, 'a.nc-item'], [350, '.ah-up']]) {
    await waffle.click();
    await page.waitForTimeout(350);
    const middle = b => [b.x + b.width / 2, b.y + b.height / 2];
    await page.mouse.click(...middle(await tile.boundingBox()));
    await page.waitForTimeout(gap);
    await page.mouse.click(...middle(await page.locator(under).first().boundingBox()));
    await page.waitForTimeout(700);
    expect(new URL(page.url()).pathname).toBe('/stand-in');
    await expect(page.locator('.nc-item').first()).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(menu).toHaveCount(0);
  }
  // The other way around, back to the buttons.
  await waffle.click();
  await tile.click();
  await settled(page);
  const up = await page.locator('.ah-up').boundingBox();
  await page.mouse.click(up.x + 10, up.y + 10);
  await page.waitForTimeout(100);
  await page.mouse.click(up.x + 10, up.y + 10);
  await page.waitForTimeout(400);
  await expect(tile).toBeVisible();
  // A keyboard or a remote doesn't wait.
  await tile.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ah-up')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tile).toBeFocused();
});

test('a count asked for while the server hears they\'ve looked never brings the dot back', async ({ page }) => {
  const { s } = await open(page);
  const { waffle, dot, tile } = parts(page);
  let land;
  s.hold = new Promise(r => { land = r; });
  await waffle.click();
  await tile.click();
  await expect(page.locator('.nc-item').first()).toBeVisible();
  await expect(dot).toHaveCount(0);
  // The minute's check comes due before the server has answered: it still has 3 as new. (Two lights, if it's wrong.)
  await page.evaluate(() => { window.lit = 0; new MutationObserver(l => { for (const m of l) for (const n of m.addedNodes) if (n.className === 'ah-dot') window.lit++; }).observe(document.querySelector('.ah-waffle'), { childList: true }); bell.check(); });
  await page.waitForTimeout(400);
  await expect(dot).toHaveCount(0);
  s.left = 1;   // (something came in while they were reading)
  land(); s.hold = null;
  await expect(waffle).toHaveAttribute('aria-label', 'Menu, 1 new notification');
  expect(await page.evaluate(() => window.lit)).toBe(1);
});

test('a page says who it was opened as when it marks something seen', async ({ page }) => {
  const { s } = await open(page, {}, { attach: '{ openedAs: () => "p1", looking: () => ["chess-AB"] }' });
  await expect.poll(() => s.asked.filter(a => a.startsWith('POST'))).toEqual(['POST /api/bell/seen{"tag":"chess-AB","as":"p1"}']);
});

test('what waits behind the list is let go when the page stays: a place on the same page, nothing to open, or an error', async ({ page }) => {
  // How many are holding it at the end, for each way of opening one.
  const holding = () => page.evaluate(() => window.did.reduce((n, on) => n + (on === true ? 1 : on === false ? -1 : 0), 0));
  const items = [item(9, { path: '/stand-in#there' })];
  for (const go of ['null', '() => {}', '() => { throw new Error("no") }', 'async () => { await 0; throw new Error("no"); }']) {
    await page.unrouteAll();
    await open(page, { items }, { attach: `{ covering: on => did.push(on), go: ${go} }` });
    const { waffle, menu, tile } = parts(page);
    await waffle.click();
    await tile.click();
    await settled(page);
    expect(await holding()).toBe(1);
    await page.locator('.nc-item').click();
    await expect(menu).toHaveCount(0);
    await expect.poll(holding, { message: go }).toBe(0);
    expect(new URL(page.url()).hash).toBe(go === 'null' ? '#there' : '');
  }
  // And it stays held when the page is really leaving.
  await page.unrouteAll();
  await open(page, { items }, { attach: '{ covering: on => did.push(on), go: () => true }' });
  const { waffle, menu, tile } = parts(page);
  await waffle.click();
  await tile.click();
  await settled(page);
  await page.locator('.nc-item').click();
  await expect(menu).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(await holding()).toBe(1);
});

test('on a TV: news only, big, with the highlight on the newest', async ({ page }, info) => {
  test.skip(info.project.name !== 'laptop', 'once, at TV size');
  await page.setViewportSize({ width: 1920, height: 1080 });
  const news = [ITEMS[2], item(2, { kind: 'news', title: 'Just added', body: 'Snake just landed in the Arcade. Come try it!', at: NOW - 12 * DAY })];
  const { s, problems } = await open(page, { new: 1, items: news }, { attach: '{ tv: true, notify: { state: async () => "off" } }', head: ' class="tv"' });
  const { waffle, menu, tile } = parts(page);
  await waffle.focus();
  await page.keyboard.press('Enter');
  await expect(tile).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.nc-item').first()).toBeFocused();
  await expect(menu).toContainText('Press OK to open one.');
  await expect(page.locator('.nc-note')).toHaveCount(0);
  const box = await menu.boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(1920);
  expect(box.y + box.height).toBeLessThanOrEqual(1080);
  expect(s.asked).toEqual(['GET /api/bell/count?kind=news', 'GET /api/bell?kind=news', 'POST /api/bell/seen{"upTo":9,"kind":"news"}']);
  await shots(page, 'tv');
  await page.goBack();
  await expect(tile).toBeFocused();
  await page.goBack();
  await expect(menu).toHaveCount(0);
  await expect(waffle).toBeFocused();
  // Nobody signed in on it: nothing to sign in with a remote, so no bell.
  s.signedIn = false;
  await page.clock.runFor(60000);
  await waffle.click();
  await expect(tile).toHaveCount(0);
  expect(problems, problems.join('\n')).toEqual([]);
});
