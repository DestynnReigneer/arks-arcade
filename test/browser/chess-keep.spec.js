'use strict';

// Chess against the computer, or on one device: leaving keeps the game (public/chess.js, paused.js). It waits on the
// setup screen behind Continue paused game, on another device too for someone signed in, and only one page has it.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const shot = async (page, name) => {
  if (!process.env.SEAT_SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(process.env.SEAT_SHOTS, `${test.info().project.name}-${name}.png`) });
};
const moves = page => page.evaluate(() => ChessTest.moves());
const settled = page => expect.poll(() => page.evaluate(() => !ChessTest.thinking() && ChessTest.moves().length % 2 === 0)).toBe(true);
async function move(page, from, to) {
  await page.locator(`.sq[aria-label="${from}"]`).click();
  await page.locator(`.sq[aria-label="${to}"]`).click();
}
const pieces = page => page.locator('#board .sq').evaluateAll(els => els.map(e => `${e.getAttribute('aria-label')}${(e.querySelector('.pc') || {}).textContent || ''}`).join());
const kept = page => page.locator('#keptBtn');

test('leaving a game against the computer keeps it, and New asks before it goes', async ({ page }) => {
  test.slow();
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/chess.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  await expect(kept(page)).toBeHidden();
  await page.locator('#levelSeg [data-level="easy"]').click();
  await page.locator('#goBtn').click();
  await move(page, 'e2', 'e4');
  await expect.poll(async () => (await moves(page)).length).toBe(2);
  await settled(page);
  const was = await moves(page), looks = await pieces(page);

  // Back asks nothing, and the game waits.
  await page.locator('.ah-back').click();
  await expect(page.locator('#setup')).toBeVisible();
  await expect(page.locator('.ab-confirm')).toHaveCount(0);
  await expect(kept(page)).toBeVisible();
  await shot(page, 'chess-kept');
  await kept(page).click();
  await expect(page.locator('#game')).toBeVisible();
  expect(await moves(page)).toEqual(was);
  expect(await pieces(page)).toBe(looks);
  // Left while the computer is thinking: it makes its move once the game is back, and only one.
  await move(page, 'd2', 'd3');
  await page.reload();
  await kept(page).click();
  await expect.poll(async () => (await moves(page)).length).toBe(4);
  await page.waitForTimeout(1500);
  expect((await moves(page)).length).toBe(4);
  // Undo still works on a game that came back.
  if (await page.locator('#undoBtn').isVisible()) { await page.locator('#undoBtn').click(); expect(await moves(page)).toEqual(was); }

  await page.locator('.ah-back').click();
  await page.locator('#goBtn').click();
  const ask = page.locator('.ab-confirm');
  await expect(ask).toContainText('You have a paused game. Starting a new game will erase it.');
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(kept(page)).toBeVisible();
  // The device's Back is Cancel too: the page stays, and nothing is erased.
  await page.locator('#goBtn').click();
  await expect(ask).toHaveCount(1);
  await page.evaluate(() => history.back());
  await expect(ask).toHaveCount(0);
  await expect(kept(page)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/chess.html');
  await page.locator('#goBtn').click();
  await ask.getByRole('button', { name: 'Start a new game anyway' }).click();
  await expect(page.locator('#game')).toBeVisible();
  expect(await moves(page)).toEqual([]);
  // A game with no moves isn't kept.
  await page.locator('.ah-back').click();
  await expect(kept(page)).toBeHidden();
  expect(problems).toEqual([]);
});

test('a chess game changed by hand isn\'t opened', async ({ page }) => {
  await quietFonts(page);
  await openPage(page, '/chess.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
  const who = await page.evaluate(() => ArcadePaused.owner());
  const good = { v: 1, mode: 'ai', level: 'easy', me: 'w', suggestions: 0, moves: [{ from: 52, to: 36 }] };
  const tries = [[good, true], [{ ...good, moves: [{ from: 52, to: 4 }] }, false], [{ ...good, moves: [] }, false], [{ ...good, level: 'constructor' }, false], [{ ...good, suggestions: -5 }, false], [{ ...good, moves: 'e4' }, false]];
  for (const [state, opens] of tries) {
    await page.evaluate(([s, w]) => localStorage.setItem(`paused.chess-here.${w}`, JSON.stringify({ state: s, detail: '', at: Date.now(), stamp: 'aaaaaaaa1', sent: false })), [state, who]);
    await openPage(page, '/chess.html');
    if (opens) await expect(kept(page)).toBeVisible(); else await expect(kept(page)).toBeHidden();
  }
});

test('someone signed in carries on with their game on another device, and only there', async ({ browser }) => {
  test.slow();
  const as = test.info().project.name === 'phone' ? 'kim' : 'alex';
  const open = async to => {
    const ctx = await browser.newContext();
    await ctx.addCookies([{ name: 'fake_as', value: as, url: `http://127.0.0.1:${PORT + 1}` }]);
    const page = await ctx.newPage();
    await quietFonts(page);
    await page.goto(`/auth/signin?return=${encodeURIComponent(to)}`);
    await page.waitForURL(u => new URL(u).pathname === to);
    await page.waitForFunction(() => typeof ArcadeProfile !== 'undefined' && !!ArcadeProfile.token());
    return { ctx, page };
  };
  const hide = (page, on) => page.evaluate(h => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, on);
  const one = await open('/chess.html');
  // (Nothing left over from another test.)
  await one.page.evaluate(async () => {
    const h = { 'X-Profile-Token': ArcadeProfile.token() };
    for (let i = 0; i < 6; i++) { const d = await (await fetch('/api/paused/chess-here', { headers: h })).json(); if (!d.paused) break; await fetch(`/api/paused/chess-here?stamp=${d.paused.stamp}`, { method: 'DELETE', headers: h }); }
    for (const k of Object.keys(localStorage)) if (k.startsWith('paused.chess-here.')) localStorage.removeItem(k);
  });
  await openPage(one.page, '/chess.html');
  await one.page.locator('#levelSeg [data-level="easy"]').click();
  await one.page.locator('#goBtn').click();
  await move(one.page, 'e2', 'e4');
  await expect.poll(async () => (await moves(one.page)).length).toBe(2);
  await settled(one.page);
  const was = await moves(one.page);
  // The first device is put down with the game still on the screen.
  const sent = one.page.waitForResponse(r => /api\/paused\/chess-here/.test(r.url()) && r.request().method() === 'PUT');
  await hide(one.page, true);
  await sent;
  const two = await open('/');
  const row = two.page.locator('#continue li', { hasText: 'Paused after 2 moves' });
  await expect(row).toContainText('Chess');
  await row.locator('a').click();
  await two.page.waitForURL(u => new URL(u).pathname === '/chess.html');
  await kept(two.page).click();
  await expect.poll(() => moves(two.page)).toEqual(was);
  await hide(one.page, false);
  await expect(one.page.locator('#toast')).toHaveText('This game was picked up somewhere else.');
  await expect(one.page.locator('#setup')).toBeVisible();
  await expect(kept(one.page)).toBeHidden();
  await shot(one.page, 'chess-kept-moved');
  // Given up on the second device: nothing is left on either.
  await two.page.locator('#resignBtn').click();
  await two.page.getByRole('button', { name: 'Resign' }).last().click();
  await expect.poll(() => two.page.evaluate(async () => (await (await fetch('/api/paused/chess-here', { headers: { 'X-Profile-Token': ArcadeProfile.token() } })).json()).paused)).toBe(null);
  await Promise.all([one.ctx.close(), two.ctx.close()]);
});
