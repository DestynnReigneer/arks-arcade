'use strict';

// The Continue row on the home page: it stays out of the way until someone
// has a game in progress, then lists them with a Play button each. What goes
// in the list is the server's job (test/continue.test.js), so here the list
// is handed to the page and only the page is checked.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage, chooser } = require('./helpers');

const GAMES = [
  { game: 'crisscross', title: 'Words with Family with Ben', detail: 'Your move', href: 'crisscross.html?game=abc', yourTurn: true, updatedAt: 2 },
  { game: 'sudoku', title: 'Sudoku, today\'s Easy Challenge', detail: '4:12 played so far', href: 'sudoku.html?level=easy', yourTurn: false, updatedAt: 1 }
];

test.beforeEach(async ({ page }) => { await quietFonts(page); });

test('the Continue row is hidden when there is nothing to continue', async ({ page }) => {
  await openPage(page, '/');
  await expect(page.locator('#continue')).toBeHidden();
});

test('the Continue row lists your games and opens the one you tap', async ({ page }) => {
  let asked = null;
  await page.route('**/api/continue', route => {
    asked = route.request().headers()['x-profile-token'] || null;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ games: GAMES }) });
  });
  await openPage(page, '/');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  // Wait until the guest is saved, so the next step doesn't get written over.
  await expect(chooser(page)).toBeHidden();
  // The page asks with the token of whoever is playing, and only then.
  await page.evaluate(() => {
    let p = {};
    try { p = JSON.parse(localStorage.getItem('arcade.profile') || '{}') || {}; } catch { /* start clean */ }
    localStorage.setItem('arcade.profile', JSON.stringify({ ...p, id: p.id || 'p1', name: p.name || 'Ana', token: 'test.token' }));
  });
  await openPage(page, '/');
  const row = page.locator('#continue');
  await expect(row).toBeVisible();
  expect(asked).toBe('test.token');
  const items = row.locator('li');
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText('Words with Family with Ben');
  await expect(items.nth(0)).toContainText('Your move');
  await expect(items.nth(1)).toContainText('4:12 played so far');
  // Nothing runs off the side of a phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await items.nth(1).getByRole('link', { name: 'Play' }).click();
  await page.waitForURL(/sudoku\.html\?level=easy/);
});

test('two games with the same person can be told apart', async ({ page }) => {
  const at = (h, m, s) => { const d = new Date(); d.setHours(h, m, s, 0); return d.getTime(); };
  const row = (ref, title, more) => ({ game: 'daredevil', ref, title, detail: 'Milo\'s move', href: `daredevil.html?join=${ref}`, yourTurn: false, leave: 'ends', others: ['Milo'], ...more });
  const games = [row('AAAA', 'Dare Devil with Milo', { twin: true, updatedAt: at(0, 7, 5) }), row('BBBB', 'Dare Devil with Milo', { twin: true, updatedAt: at(0, 7, 41) }),
    row('CCCC', 'Dare Devil with Milo', { twin: true, updatedAt: at(0, 2, 0) }), row('DDDD', 'Dare Devil with Wren', { updatedAt: at(0, 7, 5) })];
  await page.route('**/api/continue', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ games }) }));
  await openPage(page, '/');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(chooser(page)).toBeHidden();
  await page.evaluate(() => localStorage.setItem('arcade.profile', JSON.stringify({ ...JSON.parse(localStorage.getItem('arcade.profile') || '{}'), id: 'p1', name: 'Ana', token: 'test.token' })));
  await openPage(page, '/');
  await expect(page.locator('#continue .l-sub')).toHaveText(['Milo\'s move, last played 00:07:05', 'Milo\'s move, last played 00:07:41', 'Milo\'s move, last played 00:02', 'Milo\'s move']);
  if (process.env.SEAT_SHOTS) for (const [n, width, height] of [['320', 320, 640], ['wide', 844, 390]]) { await page.setViewportSize({ width, height }); await page.locator('#continue').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SEAT_SHOTS}/${test.info().project.name}-continue-twins-${n}.png` }); }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// Press and hold a row (a right-click on a computer) for Resume and leaving. The
// server's side of leaving is in test/continue.test.js; here the page asks first,
// sends the right game, and paints the list it gets back.
test('holding a Continue row asks before leaving the game, then takes it off', async ({ page }) => {
  let games = GAMES.map((g, k) => ({ ...g, ref: k ? 'easy' : 'abc', leave: k ? 'give-up' : 'ends', ...(k ? {} : { others: ['Ben'] }) }));
  let sent = null;
  await page.route('**/api/continue', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ games }) }));
  await page.route('**/api/continue/leave', route => {
    sent = route.request().postDataJSON();
    games = games.filter(g => g.ref !== sent.ref);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, games }) });
  });
  await openPage(page, '/');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(chooser(page)).toBeHidden();
  await page.evaluate(() => {
    let p = {};
    try { p = JSON.parse(localStorage.getItem('arcade.profile') || '{}') || {}; } catch { /* start clean */ }
    localStorage.setItem('arcade.profile', JSON.stringify({ ...p, id: p.id || 'p1', name: p.name || 'Ana', token: 'test.token' }));
  });
  await openPage(page, '/');
  const items = page.locator('#continue li');
  await expect(items).toHaveCount(2);

  // A game of two: the question names the other player.
  await items.nth(0).click({ button: 'right' });
  const card = page.locator('.lp-card');
  await expect(card).toBeVisible();
  await expect(card.getByRole('menuitem', { name: /Resume/ })).toBeVisible();
  await card.getByRole('menuitem', { name: /Leave this game/ }).click();
  await expect(card).toContainText('Leave your game with Ben? The game ends, and Ben wins.');
  // Cancel changes nothing.
  await card.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(card).toBeHidden();
  expect(sent).toBeNull();

  // Giving up today's Sudoku.
  await items.nth(1).click({ button: 'right' });
  await card.getByRole('menuitem', { name: /Give up today's puzzle/ }).click();
  await expect(card).toContainText("Give up today's Easy Challenge? It comes off your list, and today's time won't go on the leaderboard.");
  await card.getByRole('button', { name: 'Give up', exact: true }).click();
  await expect(items).toHaveCount(1);
  expect(sent).toEqual({ game: 'sudoku', ref: 'easy' });
  await expect(items.nth(0)).toContainText('Words with Family with Ben');
});

// The menu and its question stay where they can be seen: above Chrome's tab row on a
// phone (it covers the bottom of the page without making the window shorter), and
// inside a phone turned sideways once the longer question replaces the list.
for (const size of [
  { name: 'phone with the tab row', width: 412, height: 860, covered: 136 },
  { name: 'phone sideways', width: 844, height: 390 },
  { name: 'small phone sideways', width: 740, height: 360 }
]) {
  test(`the hold menu stays on screen: ${size.name}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    if (size.covered) {
      await page.addInitScript(cov => {
        const vv = new EventTarget();
        for (const [k, get] of Object.entries({ height: () => innerHeight - cov, width: () => innerWidth, scale: () => 1, offsetTop: () => 0, offsetLeft: () => 0, pageTop: () => scrollY, pageLeft: () => scrollX })) {
          Object.defineProperty(vv, k, { get });
        }
        Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
      }, size.covered);
    }
    await quietFonts(page);
    const games = GAMES.map((g, k) => ({ ...g, ref: k ? 'easy' : 'abc', leave: k ? 'give-up' : 'ends', ...(k ? {} : { others: ['Ben'] }) }));
    await page.route('**/api/continue', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ games }) }));
    await openPage(page, '/');
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(chooser(page)).toBeHidden();
    await page.evaluate(() => {
      let p = {};
      try { p = JSON.parse(localStorage.getItem('arcade.profile') || '{}') || {}; } catch { /* start clean */ }
      localStorage.setItem('arcade.profile', JSON.stringify({ ...p, id: p.id || 'p1', name: p.name || 'Ana', token: 'test.token' }));
    });
    await openPage(page, '/');
    const row = page.locator('#continue li').nth(1);
    await row.scrollIntoViewIfNeeded();
    await row.locator('.l-main').click({ button: 'right' });
    const card = page.locator('.lp-card');
    await expect(card).toBeVisible();
    const inside = async () => {
      await page.waitForTimeout(250);
      return page.evaluate(cov => {
        const r = document.querySelector('.lp-card').getBoundingClientRect();
        return r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight - cov;
      }, size.covered || 0);
    };
    expect(await inside()).toBe(true);
    await card.getByRole('menuitem', { name: /Give up today's puzzle/ }).click();
    await expect(card.getByRole('button', { name: 'Give up', exact: true })).toBeVisible();
    expect(await inside()).toBe(true);
    await context.close();
  });
}

// Eleven games: five of them and a button for the rest, so the games themselves aren't pushed off the screen.
test('a long Continue row shows the first five, and the names line up', async ({ page }) => {
  const kinds = ['crisscross', 'chess', 'chess-here', 'trivia', 'rambler', 'scuffle', 'spinsolve', 'snake', 'sharks', 'partdeux', 'towers'];
  const games = kinds.map((game, k) => ({ game, ref: `r${k}`, title: k === 3 ? 'Know-It-All with Bartholomew, Rosalind, Milo and Guest 4417' : `Game ${k}`, detail: 'Your move', href: `${game}.html`, leave: k === 2 ? 'end' : 'continues', others: k === 1 ? [] : ['Ben'], yourTurn: false, updatedAt: k }));
  await page.route('**/api/continue', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ games }) }));
  await openPage(page, '/');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(chooser(page)).toBeHidden();
  await page.evaluate(() => localStorage.setItem('arcade.profile', JSON.stringify({ ...JSON.parse(localStorage.getItem('arcade.profile') || '{}'), id: 'p1', name: 'Ana', token: 'test.token' })));
  await openPage(page, '/');
  const rows = page.locator('#continueList li');
  await expect(rows).toHaveCount(5);
  const all = page.getByRole('button', { name: 'Show all 11 games' });
  await expect(all).toBeVisible();
  const lined = async () => new Set(await page.locator('#continueList .l-title').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().left)))).size;
  expect(await lined()).toBe(1);
  if (process.env.SEAT_SHOTS) await page.screenshot({ path: `${process.env.SEAT_SHOTS}/${test.info().project.name}-continue-long.png` });
  await all.click();
  await expect(rows).toHaveCount(11);
  await expect(all).toBeHidden();
  expect(await lined()).toBe(1);
  if (test.info().project.name === 'phone') await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (process.env.SEAT_SHOTS) await page.screenshot({ path: `${process.env.SEAT_SHOTS}/${test.info().project.name}-continue-all.png` });
  // What leaving says fits the game: no score in a paused game of Chess, and nobody else to play on without you.
  const card = page.locator('.lp-card');
  const ask = async (n, item) => { await rows.nth(n).click({ button: 'right' }); await card.getByRole('menuitem', { name: item }).click(); };
  await ask(1, /Leave this game/);
  await expect(card).toContainText('Leave this game, Ana?');
  await expect(card).not.toContainText('Everyone else keeps playing without you.');
  await card.getByRole('button', { name: 'Cancel', exact: true }).click();
  await ask(2, /End this game/);
  await expect(card).toContainText('End this game?');
  await expect(card).not.toContainText('score');
});
