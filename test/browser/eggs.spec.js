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
  await expect(page.locator('.egg-hint')).toHaveText('When all four numbers on the clock match, the lighthouse wakes.');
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
  await expect.poll(() => kept(page, 'light')).toBe(true);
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

// ---- the wave, and everything else that can happen meanwhile ------------------------------------------------
// Holds the logo with the keyboard until a wave comes, or would have.
async function holdKey(page, ms = 3200) {
  await bottom(page);
  await expect(page.locator('#footLogo')).toHaveClass(/holdable/);
  await page.waitForTimeout(300);
  await page.locator('#footLogo').focus();
  await page.keyboard.down('Enter');
  await page.waitForTimeout(ms);
  await page.keyboard.up('Enter');
}
const waveOver = page => expect(page.locator('.egg-shield')).toHaveCount(0, { timeout: 12000 });
// What the page does with a click (detail 1) or a key on this, without letting it do anything: false when it's swallowed.
const lands = (page, sel, type = 'click', init = {}) => page.evaluate(([s, type, init]) => {
  let got = false;
  const e = document.querySelector(s), hear = ev => { got = true; ev.preventDefault(); ev.stopPropagation(); };
  e.addEventListener(type, hear, { once: true });
  e.dispatchEvent(type === 'click' ? new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1, ...init }) : new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }));
  e.removeEventListener(type, hear);
  return got;
}, [sel, type, init]);
const openHelp = page => page.evaluate(() => document.getElementById('helpModal').classList.remove('hidden'));

test('during the wave Enter and Space go nowhere, the top bar works, and the games are still for half a second before anything else does', async ({ page }) => {
  await home(page);
  await page.evaluate(() => {
    // When something last moved, and when the games could be pressed again.
    window.__still = { moved: 0, free: 0 };
    let y = -1, up = false;
    (function look() {
      const now = performance.now(), sheet = !!document.querySelector('.egg-shield');
      if (sheet && (scrollY !== y || [...document.querySelectorAll('.games > .game')].some(g => g.getAnimations().some(a => a.playState === 'running')))) window.__still.moved = now;
      if (up && !sheet && !window.__still.free) window.__still.free = now;
      up = sheet; y = scrollY;
      requestAnimationFrame(look);
    })();
  });
  await holdKey(page);
  await expect(page.locator('.egg-wave')).toBeAttached({ timeout: 4000 });
  for (const key of ['Enter', ' ']) expect(await lands(page, '.game.snake', 'keydown', { key }), `"${key}"`).toBe(false);
  expect(await lands(page, '.game.snake')).toBe(false);
  // The menu in the top bar opens, and what's in it can be pressed.
  await page.locator('.ah-waffle').click();
  await expect(page.locator('.ah-menu.open')).toBeVisible();
  await expect(page.locator('.egg-shield')).toBeAttached();
  expect(await lands(page, '.ah-menu.open button')).toBe(true);
  await page.keyboard.press('Escape');
  await waveOver(page);
  await page.waitForFunction(() => window.__still.free > 0);
  const { moved, free } = await page.evaluate(() => window.__still);
  expect(moved).toBeGreaterThan(0);
  expect(free - moved).toBeGreaterThan(430);
});

test('a press or a key from before the wave ended doesn\'t count, however late it comes up', async ({ page }) => {
  await home(page);
  await holdKey(page);
  await expect(page.locator('.egg-wave')).toBeAttached({ timeout: 4000 });
  await waveOver(page);
  // Nothing was pressed since the logo, so this one is a finger that was down before the wave. A held key repeats.
  expect(await lands(page, '.game.snake')).toBe(false);
  expect(await lands(page, '.game.snake', 'keydown', { key: 'Enter', repeat: true })).toBe(false);
  // New ones count.
  expect(await lands(page, '.game.snake', 'keydown', { key: 'Enter' })).toBe(true);
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true })));
  expect(await lands(page, '.game.snake')).toBe(true);
});

test('no wave comes over an open card, whether it was open when the logo was pressed or came up while it was held', async ({ page }) => {
  await home(page);
  // Pressed with a card open.
  await bottom(page);
  await openHelp(page);
  await page.locator('#footLogo').evaluate(l => l.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  await page.waitForTimeout(300);
  await expect(page.locator('#footLogo')).not.toHaveClass(/winding/);
  await page.locator('#helpClose').click();
  // A card that opens while it's held.
  await page.locator('#footLogo').focus();
  await page.keyboard.down('Enter');
  await page.waitForTimeout(3100);
  await expect(page.locator('#footLogo')).toHaveClass(/wound/);
  await openHelp(page);
  await page.keyboard.up('Enter');
  await page.waitForTimeout(700);
  await expect(page.locator('.egg-wave, .egg-shield')).toHaveCount(0);
  expect(await kept(page, 'wave')).toBeUndefined();
});

test('a wave that took long to load is left out, with a card open or not', async ({ page }) => {
  let hold = 3700;
  await page.route('**/eggs-show.js', async r => { await new Promise(done => setTimeout(done, hold)); await r.continue(); });
  await home(page);
  await holdKey(page);
  await openHelp(page);
  await expect.poll(() => page.evaluate(() => !!window.EggShow), { timeout: 10000 }).toBe(true);
  await page.waitForTimeout(500);
  await expect(page.locator('.egg-wave, .egg-shield')).toHaveCount(0);
  hold = 5500;
  await openPage(page, '/');
  await expect(page.locator('.pal').first()).toBeAttached();
  await holdKey(page);
  await expect.poll(() => page.evaluate(() => !!window.EggShow), { timeout: 10000 }).toBe(true);
  await page.waitForTimeout(500);
  await expect(page.locator('.egg-wave, .egg-shield')).toHaveCount(0);
  expect(await kept(page, 'wave')).toBeUndefined();
});

test('a question that comes up during the wave can be answered', async ({ page }) => {
  await home(page);
  await holdKey(page);
  await expect(page.locator('.egg-wave')).toBeAttached({ timeout: 4000 });
  await openHelp(page);
  await page.locator('#helpClose').click();
  await expect(page.locator('#helpModal')).toBeHidden();
  await expect(page.locator('.egg-shield')).toBeAttached();
  await waveOver(page);
});

test('someone who scrolls with a key or the scroll bar during the wave stays where they went', async ({ page, isMobile }) => {
  test.skip(isMobile, 'it takes a keyboard, or a scroll bar');
  await home(page);
  for (const move of [() => page.keyboard.press('Home'), () => page.evaluate(() => window.scrollTo(0, 0))]) {   // (a scroll bar sends nothing but the scrolling)
    await holdKey(page);
    await expect(page.locator('.egg-wave')).toBeAttached({ timeout: 4000 });
    await page.waitForTimeout(300);
    await move();
    await waveOver(page);
    expect(await page.evaluate(() => Math.round(scrollY))).toBeLessThan(10);
  }
});

// ---- a friend's trick that waits a second -------------------------------------------------------------------
test('a friend\'s trick that waits is left out when something was opened or pressed since', async ({ page }) => {
  await home(page, { sprites: [{ name: 'respawn-one', url: LOGO }, { name: 'help-two', url: LOGO }] });
  await page.evaluate(() => { window.__same = true; });
  // Someone starts writing before the page would load again.
  await pals(page).first().click();
  await page.evaluate(() => ArcadeFeedback.open());
  await page.locator('.fb-veil textarea').first().fill('The dinosaur is great');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__same)).toBe(true);
  await expect(page.locator('.fb-veil textarea').first()).toHaveValue('The dinosaur is great');
  await page.evaluate(() => document.querySelectorAll('.fb-veil').forEach(v => v.remove()));
  // Anything else that's pressed: a key, or somewhere on the page.
  for (const press of [() => page.keyboard.press('ArrowDown'), () => page.locator('#insertCoin').click()]) {
    await pals(page).nth(1).click();
    await press();
    await page.waitForTimeout(1500);
    await expect(page.locator('#helpModal')).toBeHidden();
  }
  // And left alone, it does its trick.
  await pals(page).nth(1).click();
  await expect(page.locator('#helpModal')).toBeVisible();
});

// ---- the lighthouse, and where it may come --------------------------------------------------------------------
const LIT = new Date(2026, 5, 10, 22, 22, 2);
test('the lighthouse waits for a question, and only counts once someone sees it', async ({ page }) => {
  await page.clock.install({ time: LIT });
  await home(page, { guest: false });
  await expect(page.locator('.apf')).toBeVisible();
  await page.waitForTimeout(2500);
  await expect(page.locator('.egg-house')).toHaveCount(0);
  expect(await kept(page, 'light')).toBeUndefined();
  await asGuest(page);
  await expect(page.locator('.egg-house')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.egg-night')).toHaveClass(/seen/);
  await expect.poll(() => kept(page, 'light')).toBe(true);
  // Further down it can't be seen, so the page isn't darker there.
  await page.evaluate(() => window.scrollTo(0, 900));
  await expect.poll(() => page.locator('.egg-dark').evaluate(d => getComputedStyle(d).opacity)).toBe('0');
});

test('someone further down the page at 22:22 gets no darker page, and hasn\'t found it', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 5, 10, 22, 21, 30) });
  await home(page);
  await page.evaluate(() => window.scrollTo(0, 1200));
  await page.waitForTimeout(400);
  await page.clock.fastForward(32000);
  await page.waitForTimeout(2500);
  await expect(page.locator('.egg-dark')).toHaveCount(0);
  expect(await kept(page, 'light')).toBeUndefined();
  // They come up in time, and there it is.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator('.egg-house')).toBeVisible({ timeout: 10000 });
  await expect.poll(() => kept(page, 'light')).toBe(true);
});

test('the lighthouse isn\'t found while a first visit is still on its way to sign in', async ({ page }) => {
  await page.clock.install({ time: LIT });
  // The way there takes its time, with the page still on the screen. What a guest finds stays on the device, so it
  // would still be there after the way back.
  await quietFonts(page);
  let trips = 0;
  await page.route('**/auth/signin**', async r => { trips++; await new Promise(done => setTimeout(done, 3000)); await r.continue(); });
  await openPage(page, '/');
  await expect(page.locator('.apf')).toBeVisible({ timeout: 10000 });
  expect(trips).toBeGreaterThan(0);
  expect(await kept(page, 'light')).toBeUndefined();
});

// ---- turning a phone, and a page full of the owner's pictures ----------------------------------------------------
// What the egg stands on: words, or a friend.
const LONG = 'Thank you Mario! But our princess is in another castle.';
const slogan = (page, text) => page.evaluate(t => {
  const q = document.getElementById('quote'), set = () => { if (q.textContent !== t) q.textContent = t; };
  set();
  new MutationObserver(set).observe(q, { childList: true });   // (it changes by itself)
}, text);
const covers = (page, sel) => page.evaluate(sel => {
  const words = id => { const r = document.createRange(); r.selectNodeContents(document.getElementById(id)); return r; };
  const s = document.querySelector(sel).getBoundingClientRect(), hits = r => r.width && r.left < s.right - 1 && r.right > s.left + 1 && r.top < s.bottom - 1 && r.bottom > s.top + 1;
  return [['slogan', words('quote')], ['coin', words('insertCoin')], ...[...document.querySelectorAll('.pal')].map((p, i) => [`friend ${i}`, p])].filter(([, e]) => hits(e.getBoundingClientRect())).map(([n]) => n)
    .concat(s.left < 0 || s.right > innerWidth ? 'edge' : []);
}, sel);
const six = Array.from({ length: 6 }, (_, i) => ({ name: `pic-${i}`, url: LOGO }));

test.describe('turning a phone', () => {
  test.beforeEach(({ isMobile }) => { test.skip(!isMobile, 'a laptop isn\'t turned'); });
  const SIDE = { width: 844, height: 390 }, UP = { width: 390, height: 844 };
  const fits = page => expect.poll(() => page.evaluate(() => [innerWidth, Math.round(visualViewport.scale * 100), document.documentElement.scrollWidth]), { timeout: 4000 }).toEqual([390, 100, 390]);

  test('the ship finds a new place, both ways', async ({ page }) => {
    await page.setViewportSize(SIDE);
    await home(page, { luck: SHIP });
    await expect(page.locator('.egg-ship')).toBeEnabled({ timeout: 15000 });
    await page.setViewportSize(UP);
    await fits(page);
    await expect.poll(() => covers(page, '.egg-ship')).toEqual([]);
    await page.setViewportSize(SIDE);
    await page.waitForTimeout(400);
    expect(await covers(page, '.egg-ship')).toEqual([]);
  });

  test('so does the lighthouse', async ({ page }) => {
    await page.clock.install({ time: LIT });
    await page.setViewportSize(SIDE);
    await home(page);
    await expect(page.locator('.egg-house')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(1500);
    await page.setViewportSize(UP);
    await fits(page);
    await expect.poll(() => covers(page, '.egg-house')).toEqual([]);
  });

  test('the tower comes down at once, and the friends are back', async ({ page }) => {
    await page.setViewportSize(SIDE);
    await home(page);
    await pressAll(page);
    await expect(page.locator('.egg-friend')).toHaveCount(4);
    await page.waitForTimeout(800);
    await page.setViewportSize(UP);
    await fits(page);
    await expect(page.locator('.egg-layer')).toHaveCount(0, { timeout: 1000 });
    expect(await pals(page).evaluateAll(list => list.every(p => !p.style.opacity))).toBe(true);
  });

  test('a bottle and its hint stay on the page', async ({ page }) => {
    await page.setViewportSize(SIDE);
    await home(page, { luck: BOTTLE });
    await expect(page.locator('.egg-bottle')).toBeAttached({ timeout: 10000 });
    await page.setViewportSize(UP);
    await fits(page);
    // Nor is it past the edge of the smallest screens.
    await page.setViewportSize({ width: 320, height: 568 });
    await expect.poll(() => page.evaluate(() => [innerWidth, document.documentElement.scrollWidth])).toEqual([320, 320]);
  });

  for (const width of [320, 390]) {
    test(`six pictures at ${width}: the ship and the lighthouse stand clear of the friends and the words`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await home(page, { luck: SHIP, sprites: six });
      await slogan(page, LONG);
      const ship = page.locator('.egg-ship');
      await expect(ship).toBeEnabled({ timeout: 15000 });
      expect(await covers(page, '.egg-ship')).toEqual([]);
      const anchor = await page.evaluate(() => {
        const a = document.querySelector('.egg-anchor').getBoundingClientRect();
        return a.height > 1 && [...document.querySelectorAll('.pal')].some(p => { const r = p.getBoundingClientRect(); return r.width && r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top; });
      });
      expect(anchor, 'the anchor touches a friend').toBe(false);
      await expect(ship).toHaveCount(0, { timeout: 15000 });
      // The lighthouse, in the same place on the same page.
      await page.evaluate(() => { window.__out = false; ArcadeEggs.stage().then(s => s.light(() => window.__out)); });
      await expect(page.locator('.egg-house')).toBeVisible();
      expect(await covers(page, '.egg-house')).toEqual([]);
    });
  }

  for (const width of [320, 412]) {
    test(`at ${width} the tower is as big as there's room for, and the slogan makes way`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await home(page);
      await slogan(page, LONG);
      await pressAll(page);
      await expect(page.locator('.egg-flag')).toBeAttached({ timeout: 9000 });
      const t = await page.evaluate(() => ({ wide: Math.min(...[...document.querySelectorAll('.egg-friend')].map(f => f.getBoundingClientRect().width)), slogan: getComputedStyle(document.getElementById('quote')).opacity,
        bottom: document.querySelector('.egg-friend').getBoundingClientRect().bottom < document.querySelector('.lobby:not(.hidden)').getBoundingClientRect().top + 1 }));
      expect(t.wide).toBeGreaterThan(26);
      expect(t.slogan).toBe('0');
      expect(t.bottom, 'it stands above the Lobbies card').toBe(true);
      await expect(page.locator('.egg-layer')).toHaveCount(0, { timeout: 10000 });
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.getElementById('quote')).opacity)).toBe('1');
    });
  }
});

test('six pictures on a laptop: all of the tower can be seen, however low the last friend stands', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the friends are only on the walls of a wide page');
  await home(page, { sprites: six });
  await bottom(page);
  await page.waitForTimeout(400);
  await page.evaluate(() => { const all = [...document.querySelectorAll('.wall .pal')]; for (const p of all) p.click(); });
  await expect(page.locator('.egg-flag')).toBeAttached({ timeout: 12000 });
  const seen = await page.evaluate(() => {
    const l = document.querySelector('.egg-layer').getBoundingClientRect();
    return [...document.querySelectorAll('.egg-friend, .egg-flag')].every(f => { const r = f.getBoundingClientRect(); return r.top >= l.top && r.bottom <= l.bottom && r.top >= 0 && r.bottom <= innerHeight; });
  });
  expect(seen).toBe(true);
});

test('a double tap that closes a joke doesn\'t open the game behind it', async ({ page }) => {
  // (Lobbies other tests left open would push the games down.)
  await page.route('**/api/lobby', r => r.fulfill({ json: { rooms: [] } }));
  await home(page, { luck: SHIP });
  const ship = page.locator('.egg-ship');
  await expect(ship).toBeEnabled({ timeout: 15000 });
  // A game is in the lower part of the screen, under the card.
  const spot = await page.evaluate(() => {
    const r = [...document.querySelectorAll('.games > .game')].map(g => g.getBoundingClientRect()).filter(r => r.bottom < innerHeight - 20).at(-1);
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await luckOff(page);
  await ship.click();
  await expect(page.locator('.egg-tell')).toBeVisible({ timeout: 6000 });
  await page.mouse.click(spot.x, spot.y);
  await page.waitForTimeout(130);
  await page.mouse.click(spot.x, spot.y);
  await page.waitForTimeout(700);
  await expect(page.locator('.egg-veil')).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/');
  // The next press is a real one.
  await page.mouse.click(spot.x, spot.y);
  await expect.poll(() => new URL(page.url()).pathname).not.toBe('/');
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
  await expect.poll(() => kept(page, 'crab')).toBe(true);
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
    // The highlight stays where it was, and nobody stands on a game. (They wobble a few pixels, and so do the games.)
    expect(await on(page, '.pal[data-friend="3"]')).toBe(true);
    const tower = await page.evaluate(() => {
      const left = Math.min(...[...document.querySelectorAll('.game')].map(g => g.getBoundingClientRect().left));
      return [...document.querySelectorAll('.egg-friend')].every(f => { const b = f.getBoundingClientRect(); return b.left >= 60 && b.right <= left + 10 && b.top >= 0 && b.bottom <= innerHeight; });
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

  test('arrows during the wave: what has the highlight afterwards is on the screen', async ({ page }) => {
    await tv(page, { luck: NOTHING });
    await go(page, 'ArrowDown', '#chin');
    await go(page, 'ArrowRight', '#footLogo');
    await page.keyboard.down('Enter');
    await page.waitForTimeout(3200);
    await page.keyboard.up('Enter');
    await expect(page.locator('.egg-wave')).toBeAttached({ timeout: 4000 });
    for (let i = 0; i < 6; i++) { await page.keyboard.press('ArrowUp'); await page.waitForTimeout(80); }
    await expect(page.locator('.egg-shield')).toHaveCount(0, { timeout: 12000 });
    expect(await on(page, '.game')).toBe(true);
    expect(await page.evaluate(() => tvSeen(document.activeElement))).toBe(true);
  });

  test('Down from every game in the last row reaches the friends and the logo', async ({ page }) => {
    await tv(page, { luck: NOTHING });
    await expect(page.locator('#chin .pal')).toHaveCount(4);
    const last = await page.evaluate(() => {
      const all = [...document.querySelectorAll('.games > .game')], low = Math.max(...all.map(g => g.getBoundingClientRect().top));
      return all.map((g, i) => [g, i]).filter(([g]) => g.getBoundingClientRect().top > low - 5).map(([, i]) => i);
    });
    // (A game alone in the last row is as wide as the row, so Down from every game above it lands on it.)
    if (last.length === 1) {
      const above = await page.evaluate(() => { const all = [...document.querySelectorAll('.games > .game')], tops = [...new Set(all.map(g => Math.round(g.getBoundingClientRect().top)))].sort((a, b) => a - b); return all.map((g, i) => [g, i]).filter(([g]) => Math.round(g.getBoundingClientRect().top) === tops[tops.length - 2]).map(([, i]) => i); });
      expect(above.length).toBeGreaterThan(1);
      for (const i of above) {
        await page.locator('.games > .game').nth(i).focus();
        await page.keyboard.press('ArrowDown');
        expect(await page.locator('.games > .game').nth(last[0]).evaluate(g => g === document.activeElement), `down from game ${i}`).toBe(true);
      }
    }
    for (const i of last) {
      await page.locator('.games > .game').nth(i).focus();
      await page.keyboard.press('ArrowDown');
      expect(await on(page, '#chin'), `down from game ${i}`).toBe(true);
      await go(page, 'ArrowLeft', '.pal[data-friend="0"]');
    }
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
    // (Inside the edge some TVs cut off, with nothing on top of it: tvSeen in tv.js. How far down the page stops depends on
    // how many games there are.)
    const inside = await page.locator('.egg-bottle').evaluate(b => { const r = b.getBoundingClientRect(); return r.right < innerWidth * 0.95 && r.bottom < innerHeight * 0.95 && tvSeen(b); });
    expect(inside).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.locator('.egg-hint')).toBeVisible();
    await page.waitForTimeout(500);
    await page.keyboard.press('Enter');
    await expect(page.locator('.egg-veil')).toHaveCount(0);
  });
});
