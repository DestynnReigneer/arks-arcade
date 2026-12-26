'use strict';

// The easter eggs, on the home page (public/eggs.js, eggs-show.js) and on the end card (egg-crab.js). For each one: what
// sets it off and what doesn't, that it never gets in the way, that it's still for someone who turned Movement off or whose
// device asks for less motion, and that it works with a remote. The rules without a page are in test/eggs.test.js.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const FAKE = `http://localhost:${PORT + 1}`;   // the pretend ARKS ID (serve.js)
const fake = (p, body) => fetch(FAKE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const LOGO = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 95 100%22%3E%3Cpath d=%22M47 2 92 26v48L47 98 3 74V26z%22 fill=%22%23c050ff%22/%3E%3C/svg%3E';
const ALL = ['ship', 'light', 'tower', 'crab', 'wave'];
// What Math.random answers while a page opens: a bottle comes under 1/30, and otherwise a ship under 1/20.
const NOTHING = 0.99, BOTTLE = 0, SHIP = 0.04;

test.beforeEach(({}, info) => { info.setTimeout(60000); });

// Opens the home page with this luck. found: the eggs this device has already found as a guest.
async function home(page, { luck = NOTHING, found = [], logo = true, sprites = [], guest = true, as = null } = {}) {
  await quietFonts(page);
  await page.route('**/api/custom', r => r.fulfill({ json: { brand: logo ? { square: LOGO } : {}, sprites, coin: [], clips: [], images: [], surprise: 0 } }));
  await page.addInitScript(([luck, found]) => {
    const real = Math.random;
    window.__luck = luck;
    Math.random = () => (window.__luck === null ? real() : window.__luck);
    for (const n of found) localStorage.setItem(`setting.egg-${n}.guest`, JSON.stringify({ value: true, sent: false, at: 1 }));
  }, [luck, found]);
  if (as) {
    // (The browser says who it is itself, so no other test's sign-in can take its turn.)
    await page.context().addCookies([{ name: 'fake_as', value: as, url: `http://127.0.0.1:${PORT + 1}` }]);
    await page.goto('/auth/signin?return=/');
    await expect.poll(() => page.evaluate(() => ArcadeProfile.name().toLowerCase()).catch(() => '')).toBe(as);
  } else await openPage(page, '/');
  if (guest && !as) await asGuest(page);
  await expect(page.locator('.pal').first()).toBeAttached();
}
async function asGuest(page) {
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
}
const luckOff = page => page.evaluate(() => { window.__luck = null; });
const kept = (page, name) => page.evaluate(n => (JSON.parse(localStorage.getItem(`setting.egg-${n}.guest`) || 'null') || {}).value, name);
const pals = page => page.locator('.pal:visible');
const pressAll = page => page.evaluate(() => { for (const p of document.querySelectorAll('.pal')) if (p.getClientRects().length) p.click(); });
// How many of the page's things are being moved by a script right now.
const moving = (page, sel) => page.evaluate(s => [...document.querySelectorAll(s)].reduce((n, e) => n + e.getAnimations({ subtree: true }).filter(a => a.playState === 'running').length, 0), sel);
const bottom = page => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
async function holdLogo(page, ms) {
  await bottom(page);
  const logo = page.locator('#footLogo');
  await expect(logo).toHaveClass(/holdable/);
  await page.waitForTimeout(300);
  const b = await logo.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

test('an ordinary visit shows nothing and loads only the small part', async ({ page }) => {
  const problems = watchProblems(page), asked = [];
  page.on('request', r => { const m = /\/(egg[\w-]*\.(?:js|css)|blip\.js|my-settings\.js)/.exec(r.url()); if (m) asked.push(m[1]); });
  await home(page);
  await page.waitForTimeout(4000);
  expect([...new Set(asked)]).toEqual(['eggs.js']);   // (the page can be asked for more than once on its way through sign-in)
  await expect(page.locator('.egg-layer, .egg-sea, .egg-veil')).toHaveCount(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the ship waits for the question on the screen, stops beside INSERT COIN, and brings a joke', async ({ page }) => {
  const problems = watchProblems(page);
  await home(page, { luck: SHIP, guest: false });
  await expect(page.locator('.apf')).toBeVisible();
  await page.waitForTimeout(4500);
  await expect(page.locator('.egg-ship')).toHaveCount(0);
  await asGuest(page);
  const ship = page.locator('.egg-ship');
  // It can't be pressed while it sails by, and it sails over nothing's tap.
  await expect(ship).toBeDisabled({ timeout: 10000 });
  await expect(ship).toBeEnabled({ timeout: 10000 });
  const clear = await page.evaluate(() => {
    const box = e => e.getBoundingClientRect(), s = box(document.querySelector('.egg-ship'));
    const words = document.createRange();
    words.selectNodeContents(document.getElementById('insertCoin'));
    const over = [words, ...document.querySelectorAll('.pal, .lobby button, .lobby a')].map(box).filter(r => r.width && r.left < s.right && r.right > s.left && r.top < s.bottom - 2 && r.bottom > s.top + 2);
    return { over: over.length, inside: s.left >= 0 && s.right <= innerWidth, sideways: document.documentElement.scrollWidth <= innerWidth };
  });
  expect(clear).toEqual({ over: 0, inside: true, sideways: true });
  await luckOff(page);
  await ship.click();
  const card = page.getByRole('dialog');
  await expect(card.locator('.egg-ask')).toHaveText(/\?$/);
  await expect(card.locator('.egg-tell')).toBeVisible({ timeout: 6000 });
  expect(await kept(page, 'ship')).toBe(true);
  // Back closes the joke and nothing else.
  await page.goBack();
  await expect(card).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/');
  await expect(page.locator('.egg-layer')).toHaveCount(0, { timeout: 5000 });
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a ship nobody presses leaves after 10 seconds, and doesn\'t count as found', async ({ page }) => {
  await home(page, { luck: SHIP });
  await expect(page.locator('.egg-ship')).toBeEnabled({ timeout: 12000 });
  await page.waitForTimeout(8000);
  await expect(page.locator('.egg-ship')).toBeEnabled();
  await expect(page.locator('.egg-ship')).toHaveCount(0, { timeout: 8000 });
  expect(await kept(page, 'ship')).toBeUndefined();
});

test('a bottle brings a hint, and never one for an egg that was found', async ({ page }) => {
  const problems = watchProblems(page);
  await home(page, { luck: BOTTLE, found: ALL.filter(n => n !== 'crab') });
  const bottle = page.locator('.egg-bottle');
  await expect(bottle).toBeAttached({ timeout: 10000 });
  await bottom(page);
  // Beside the logo, clear of the bug in the corner.
  await expect.poll(() => bottle.evaluate(b => {
    const r = b.getBoundingClientRect(), hits = (x, y) => b.contains(document.elementFromPoint(x, y)), logo = document.getElementById('footLogo').getBoundingClientRect();
    return r.left > logo.right && r.right < innerWidth && hits((r.left + r.right) / 2, (r.top + r.bottom) / 2);
  }), { timeout: 8000 }).toBe(true);
  // With the keyboard: Enter opens it, and still held it doesn't close it again.
  await bottle.focus();
  await page.keyboard.down('Enter');
  await expect(page.locator('.egg-hint')).toHaveText('There’s a crab who loves triplets. Check your score.');
  await page.waitForTimeout(600);
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(page.locator('.egg-hint')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.egg-veil')).toHaveCount(0);
  await expect(bottle).toHaveCount(0, { timeout: 4000 });
  expect(problems, problems.join('\n')).toEqual([]);
});

test('no bottle comes to someone who has found everything the page has', async ({ page }) => {
  // Without a logo there's no wave, so there's no hint for one either.
  await home(page, { luck: BOTTLE, logo: false, found: ALL.filter(n => n !== 'wave') });
  await expect.poll(() => page.evaluate(() => !!window.EggShow), { timeout: 10000 }).toBe(true);
  await page.waitForTimeout(1500);
  await expect(page.locator('.egg-bottle')).toHaveCount(0);
});

test('what someone signed in has found is asked of the arcade, not of the device', async ({ page }) => {
  // The guest on this device found all of them. Alex has found four, on another device.
  await home(page, { luck: BOTTLE, found: ALL, as: 'alex' });
  await page.evaluate(async names => {
    for (const [n, value] of names) await fetch(`/api/my-settings/egg-${n}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() }, body: JSON.stringify({ value }) });
  }, ALL.map(n => [n, n !== 'light']));
  await openPage(page, '/');
  await expect(page.locator('.egg-bottle')).toBeAttached({ timeout: 10000 });
  await page.locator('.egg-bottle').evaluate(b => b.click());
  await expect(page.locator('.egg-hint')).toHaveText('When all four numbers match, the lighthouse wakes.');
  await page.evaluate(async names => {
    for (const n of names) await fetch(`/api/my-settings/egg-${n}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() }, body: '{"value":false}' });
  }, ALL);
});

test('the lighthouse is there from 22:22 until 22:23, and everything can still be pressed', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 5, 10, 22, 21, 30) });
  await home(page);
  await expect(page.locator('.egg-house')).toHaveCount(0);
  await page.clock.fastForward(32000);
  await expect(page.locator('.egg-house')).toBeVisible({ timeout: 10000 });
  expect(await kept(page, 'light')).toBe(true);
  const blocked = await page.evaluate(() => [...document.querySelectorAll('.lobby button, .games .game, #insertCoin, .pal')].filter(e => {
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (!r.width || y > innerHeight || y < 0) return false;
    const at = document.elementFromPoint(x, y);
    return !!(at && at.closest('.egg-layer'));
  }).length);
  expect(blocked).toBe(0);
  await page.clock.fastForward(65000);
  await expect(page.locator('.egg-layer')).toHaveCount(0, { timeout: 8000 });
});

test('pressing every friend quickly builds the tower, and slowly doesn\'t', async ({ page }) => {
  const problems = watchProblems(page);
  await page.clock.install();
  await home(page);
  const n = await pals(page).count();
  expect(n).toBe(4);
  for (let i = 0; i < n; i++) { await pals(page).nth(i).evaluate(p => p.click()); await page.clock.fastForward(3000); }
  await expect(page.locator('.egg-friend')).toHaveCount(0);
  expect(await kept(page, 'tower')).toBeUndefined();
  await page.clock.fastForward(12000);
  await page.clock.resume();
  await pressAll(page);
  await expect(page.locator('.egg-friend')).toHaveCount(4);
  await expect(page.locator('.egg-flag')).toBeAttached({ timeout: 8000 });
  // One on top of the other, on the screen, and nothing takes a tap.
  const stack = await page.evaluate(() => {
    const r = [...document.querySelectorAll('.egg-friend')].map(f => f.getBoundingClientRect());
    return { up: r.every((b, i) => !i || b.bottom < r[i - 1].bottom - 4), seen: r.every(b => b.left >= -2 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight),
      taps: getComputedStyle(document.querySelector('.egg-layer')).pointerEvents };
  });
  expect(stack).toEqual({ up: true, seen: true, taps: 'none' });
  await expect(page.locator('.egg-layer')).toHaveCount(0, { timeout: 10000 });
  expect(await pals(page).evaluateAll(list => list.every(p => !p.style.opacity))).toBe(true);
  expect(await kept(page, 'tower')).toBe(true);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the tower takes the owner\'s own pictures, and a trick that covers the page waits for it', async ({ page }) => {
  const sprites = ['help-one', 'help-two', 'help-three', 'help-four', 'help-five', 'help-six'].map(name => ({ name, url: LOGO }));
  await home(page, { sprites });
  // One friend on its own still does its trick.
  await pals(page).first().click();
  await expect(page.locator('#helpModal')).toBeVisible();
  await page.locator('#helpClose').click();
  await page.waitForTimeout(1200);
  await pressAll(page);
  await expect(page.locator('.egg-friend')).toHaveCount(6);
  await expect(page.locator('.egg-flag')).toBeAttached({ timeout: 9000 });
  await expect(page.locator('#helpModal')).toBeHidden();
  const seen = await page.evaluate(() => [...document.querySelectorAll('.egg-friend')].every(f => { const b = f.getBoundingClientRect(); return b.left >= -2 && b.top >= 0 && b.bottom <= innerHeight; }));
  expect(seen).toBe(true);
});

test('a wave rolls up when the logo is held, and nothing can be pressed by mistake', async ({ page }) => {
  const problems = watchProblems(page);
  await home(page);
  // A tap and a short hold do nothing, and holding never opens the browser's own menu.
  await holdLogo(page, 900);
  await page.waitForTimeout(400);
  await expect(page.locator('.egg-wave, .egg-shield')).toHaveCount(0);
  expect(await page.evaluate(() => !document.getElementById('footLogo').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))).toBe(true);
  const was = await page.evaluate(() => Math.round(scrollY));
  await holdLogo(page, 3200);
  await expect(page.locator('.egg-shield')).toBeAttached();
  await expect(page.locator('.egg-wave')).toBeAttached({ timeout: 4000 });
  await expect.poll(() => moving(page, '.games > .game'), { timeout: 4000 }).toBeGreaterThan(0);
  // A press on a game in the middle of it goes nowhere: not when it's quick, and not when the finger comes up later.
  const spot = await page.evaluate(() => {
    const g = [...document.querySelectorAll('.games > .game')].map(e => e.getBoundingClientRect()).find(r => r.top > 90 && r.bottom < innerHeight - 10);
    return { x: g.left + g.width / 2, y: g.top + g.height / 2 };
  });
  await page.mouse.click(spot.x, spot.y);
  await page.mouse.move(spot.x, spot.y);
  await page.mouse.down();
  await expect(page.locator('.egg-shield')).toHaveCount(0, { timeout: 12000 });
  // (Some browsers give the click to whatever is under the finger by then.)
  expect(await page.locator('.game.snake').evaluate(g => g.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })))).toBe(false);
  await page.mouse.up();
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname).toBe('/');
  // The page is back where it was, everything is still, and the next press works.
  expect(Math.abs(await page.evaluate(() => Math.round(scrollY)) - was)).toBeLessThan(4);
  expect(await moving(page, '.games > .game')).toBe(0);
  expect(await kept(page, 'wave')).toBe(true);
  await page.locator('.game.snake').click();
  await expect(page).toHaveURL(/snake\.html/);
  expect(problems, problems.join('\n')).toEqual([]);
});

test.describe('for someone whose device asks for less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('the wave changes the colors, and the games stay put', async ({ page }) => {
    await home(page);
    await bottom(page);
    await page.waitForTimeout(500);   // (the top bar shrinks, and the page with it)
    const was = await page.evaluate(() => scrollY);
    // Held with the keyboard.
    await page.locator('#footLogo').focus();
    await page.keyboard.down('Enter');
    await page.waitForTimeout(3200);
    await page.keyboard.up('Enter');
    await expect(page.locator('.egg-tint')).toBeAttached();
    await expect(page.locator('.egg-wave, .egg-shield')).toHaveCount(0);
    expect(await moving(page, '.games > .game')).toBe(0);
    expect(await page.evaluate(() => scrollY)).toBe(was);
    await expect(page.locator('.egg-tint')).toHaveCount(0, { timeout: 5000 });
  });

  test('the ship is just there, and its joke is told at once', async ({ page }) => {
    await home(page, { luck: SHIP });
    const ship = page.locator('.egg-ship');
    await expect(ship).toBeEnabled({ timeout: 12000 });
    expect(await moving(page, '.egg-layer')).toBe(0);
    await luckOff(page);
    await ship.click();
    await expect(page.locator('.egg-tell')).toBeVisible({ timeout: 1000 });
    expect(await moving(page, '.egg-veil')).toBe(0);
  });

  test('the lighthouse\'s light stays put', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 5, 10, 11, 11, 5) });
    await home(page);
    await expect(page.locator('.egg-house')).toBeVisible({ timeout: 10000 });
    expect(await moving(page, '.egg-layer')).toBe(0);
  });

  test('the bottle sits still', async ({ page }) => {
    await home(page, { luck: BOTTLE });
    await expect(page.locator('.egg-bottle')).toBeAttached({ timeout: 10000 });
    await bottom(page);
    await expect(page.locator('.egg-sea')).toHaveClass(/\bin\b/);
    expect(await moving(page, '.egg-sea')).toBe(0);
  });
});

test('for someone who turned Movement off, the tower just stands there', async ({ page }) => {
  await home(page, { as: 'milo' });
  await expect(page.locator('html')).toHaveClass(/avatars-still/);
  await pressAll(page);
  await expect(page.locator('.egg-flag')).toBeAttached({ timeout: 2500 });
  expect(await moving(page, '.egg-layer')).toBe(0);
  await expect(page.locator('.egg-layer')).toHaveCount(0, { timeout: 8000 });
});

// ---- the crab ----------------------------------------------------------------------------------------------
async function snake(page) {
  await quietFonts(page);
  await openPage(page, '/snake.html');
  await asGuest(page);
}
const ends = (page, score) => page.evaluate(s => {
  window.__again = 0;
  // (The game behind doesn't get to end on its own and put its own results up.)
  const show = window.__show = window.__show || ArcadeEnd.show;
  ArcadeEnd.show = () => {};
  show({ title: 'Game over', score: s, detail: '94 apples', saved: { name: 'Kim', rank: 3, where: 'for today' }, scores: { load: async () => [] }, again() { window.__again++; }, setup() {} });
}, score);

test('a crab snips three of the same number on the end card, and is never there during a game', async ({ page }) => {
  const problems = watchProblems(page), asked = [];
  page.on('request', r => { if (/egg/.test(r.url())) asked.push(r.url()); });
  await snake(page);
  // A game going, and a score without three in a row: nothing of it is even loaded.
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(400);
  await ends(page, 12320);
  await page.waitForTimeout(1200);
  expect(asked).toEqual([]);
  await expect(page.locator('.egg-crab')).toHaveCount(0);
  await ends(page, 12220);
  const crab = page.locator('.egg-crab');
  await expect(crab).toBeAttached({ timeout: 6000 });
  await expect(page.locator('.ew-play')).toBeFocused();
  await expect(page.locator('.egg-line')).toHaveCount(3, { timeout: 10000 });
  // The score reads the same, the crab is clear of it, and it takes no tap.
  await expect(page.locator('.ew-score')).toHaveText('12,220');
  const clear = await page.evaluate(() => {
    const c = document.querySelector('.egg-crab'), a = c.getBoundingClientRect(), s = document.querySelector('.ew-score').getBoundingClientRect();
    return { over: a.bottom > s.top + 2, taps: getComputedStyle(c).pointerEvents, under: [...document.querySelectorAll('.egg-line')].every(l => l.getBoundingClientRect().bottom <= s.bottom + 1) };
  });
  expect(clear).toEqual({ over: false, taps: 'none', under: true });
  expect(await kept(page, 'crab')).toBe(true);
  // Play again: gone at once, and it doesn't come over the game.
  await page.getByRole('button', { name: '▶ Play again' }).click();
  expect(await page.evaluate(() => window.__again)).toBe(1);
  await expect(crab).toHaveCount(0);
  await page.waitForTimeout(1500);
  await expect(crab).toHaveCount(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Play again before the crab gets there keeps it away', async ({ page }) => {
  await snake(page);
  await ends(page, 5000);
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: '▶ Play again' }).click();
  await page.waitForTimeout(3500);
  await expect(page.locator('.egg-crab')).toHaveCount(0);
  expect(await kept(page, 'crab')).toBeUndefined();
});

test.describe('the crab, for someone whose device asks for less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('sits on the card, with a line under each number', async ({ page }) => {
    await snake(page);
    await ends(page, 5000);
    await expect(page.locator('.egg-crab')).toBeVisible({ timeout: 6000 });
    await expect(page.locator('.egg-line')).toHaveCount(3);
    expect(await moving(page, '.egg-crab')).toBe(0);
    await page.waitForTimeout(1500);
    await expect(page.locator('.egg-line')).toHaveCount(3);
    await page.locator('.ew-x').click();
    await expect(page.locator('.egg-crab, .egg-line')).toHaveCount(0);
  });
});

// ---- a TV, with only the remote ------------------------------------------------------------------------------
test.describe('on a TV', () => {
  const TV_UA = 'Mozilla/5.0 (Linux; Android 11; SHIELD Android TV Build/RQ1A.210105.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Safari/537.36 ARKS-TV/1.0.0';
  test.use({ userAgent: TV_UA, viewport: { width: 1920, height: 1080 }, isMobile: false, hasTouch: false });
  test.beforeEach(({}, info) => {
    info.skip(info.project.name !== 'laptop', 'TV tests run once, at TV size');
    info.setTimeout(120000);
  });
  async function tv(page, opts) {
    await quietFonts(page);
    await page.addInitScript(luck => { const real = Math.random; window.__luck = luck; Math.random = () => (window.__luck === null ? real() : window.__luck); }, opts.luck);
    await page.route('**/api/custom', r => r.fulfill({ json: { brand: { square: LOGO }, sprites: [], coin: [], clips: [], images: [], surprise: 0 } }));
    await page.goto('/');
    const code = page.locator('.tv-pair .tv-code');
    await expect(code).toBeVisible();
    expect((await fake('/test/tv/approve', { userCode: (await code.textContent()).replace(/\s/g, '') })).ok).toBe(true);
    await expect(page.locator('#tvBar')).toContainText('Living room TV', { timeout: 20000 });
    await expect(page.locator('a.game.trivia')).toBeFocused({ timeout: 8000 });
  }
  const on = (page, sel) => page.evaluate(s => !!document.activeElement.closest(s), sel);
  async function go(page, key, sel, max = 20) {
    for (let i = 0; i < max && !await on(page, sel); i++) await page.keyboard.press(key);
    expect(await on(page, sel), `${sel} is reached with ${key}`).toBe(true);
  }

  test('the friends and the logo stand under the games, and OK builds the tower and holds the wave', async ({ page }) => {
    await tv(page, { luck: NOTHING });
    await go(page, 'ArrowDown', '#chin');
    await go(page, 'ArrowLeft', '.pal[data-friend="0"]');
    for (let i = 0; i < 4; i++) { await page.keyboard.press('Enter'); if (i < 3) await page.keyboard.press('ArrowRight'); }
    await expect(page.locator('.egg-flag')).toBeAttached({ timeout: 8000 });
    // The highlight stays where it was, and nobody stands on a game.
    expect(await on(page, '.pal[data-friend="3"]')).toBe(true);
    const tower = await page.evaluate(() => {
      const left = Math.min(...[...document.querySelectorAll('.game')].map(g => g.getBoundingClientRect().left));
      return [...document.querySelectorAll('.egg-friend')].every(f => { const b = f.getBoundingClientRect(); return b.left >= 60 && b.right <= left + 4 && b.top >= 0 && b.bottom <= innerHeight; });
    });
    expect(tower).toBe(true);
    await expect(page.locator('.egg-layer')).toHaveCount(0, { timeout: 10000 });
    await go(page, 'ArrowRight', '#footLogo');
    await page.keyboard.down('Enter');
    await page.waitForTimeout(3200);
    await page.keyboard.up('Enter');
    await expect(page.locator('.egg-wave')).toBeAttached({ timeout: 4000 });
    await expect(page.locator('.egg-shield')).toHaveCount(0, { timeout: 12000 });
    expect(await on(page, '#footLogo')).toBe(true);
    expect(new URL(page.url()).pathname).toBe('/');
  });

  test('the ship waits beside the title, and the highlight goes back after its joke', async ({ page }) => {
    await tv(page, { luck: SHIP });
    await expect(page.locator('.egg-ship')).toBeEnabled({ timeout: 15000 });
    await expect(page.locator('a.game.trivia')).toBeFocused();   // it doesn't take the highlight
    await go(page, 'ArrowUp', '.egg-ship', 1);
    await page.waitForTimeout(500);
    await page.evaluate(() => { window.__luck = null; });
    await page.keyboard.press('Enter');
    await expect(page.locator('.egg-tell')).toBeVisible({ timeout: 6000 });
    await expect(page.locator('.egg-x')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.egg-veil')).toHaveCount(0);
    await expect(page.locator('a.game.trivia')).toBeFocused();
  });

  test('the bottle floats beside the logo, and OK opens it', async ({ page }) => {
    await tv(page, { luck: BOTTLE });
    await expect(page.locator('.egg-bottle')).toBeAttached({ timeout: 15000 });
    await go(page, 'ArrowDown', '#chin');
    await page.waitForTimeout(3000);
    await go(page, 'ArrowRight', '.egg-bottle');
    const inside = await page.locator('.egg-bottle').evaluate(b => { const r = b.getBoundingClientRect(); return r.right < innerWidth * 0.95 && r.bottom <= document.getElementById('tvBar').getBoundingClientRect().top; });
    expect(inside).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.locator('.egg-hint')).toBeVisible();
    await page.waitForTimeout(500);
    await page.keyboard.press('Enter');
    await expect(page.locator('.egg-veil')).toHaveCount(0);
  });
});
