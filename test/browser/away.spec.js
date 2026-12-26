'use strict';

// Back in the middle of a game on several devices (arcade/away.js): someone signed in leaves with no question, the
// others see Away beside their name, the game is in Continue, and opening it puts them back in it.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, openPage, nextStep } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const shot = async (page, name) => {
  if (!process.env.SEAT_SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(process.env.SEAT_SHOTS, `${test.info().project.name}-${name}.png`) });
};
async function signedIn(browser, as, to) {
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: 'fake_as', value: as, url: `http://127.0.0.1:${PORT + 1}` }]);
  const page = await ctx.newPage();
  await quietFonts(page);
  await page.goto(`/auth/signin?return=${encodeURIComponent(to)}`);
  await page.waitForURL(u => new URL(u).pathname === to.split('?')[0]);
  await page.waitForFunction(() => typeof ArcadeProfile !== 'undefined' && !!ArcadeProfile.token());
  return { ctx, page };
}
// Someone else in the game, who only answers the arcade (no page of their own).
// (A browser of its own: a request with someone's cookies is that person.)
async function guestIn(browser, game, code, ready) {
  const ctx = await browser.newContext({ baseURL: `http://localhost:${PORT}` });
  const post = (p, data) => ctx.request.post(`/api/${game}/rooms/${code}/${p}`, { data });
  const g = await (await post('join', { name: 'Milo' })).json();
  if (ready) await post(ready, { playerId: g.playerId, token: g.token, ready: true });
  return { ...g, act: action => post('act', { playerId: g.playerId, token: g.token, action }), close: async () => { await post('leave', { playerId: g.playerId, token: g.token }); await ctx.close(); } };
}
const mineIn = (page, game) => page.evaluate(async g => (((await (await fetch(`/api/${g}/lobbies`, { headers: { 'X-Profile-Token': ArcadeProfile.token() } })).json()).lobbies.filter(l => l.mine).pop()) || {}).code, game);

const host = async (p, sel = '[data-mode="host"]') => { await p.locator(sel).first().click(); await nextStep(p); };
const GAMES = [
  { game: 'trivia', title: 'Know-It-All', ready: 'lobby-ready', make: async p => { await host(p); await p.locator('#goBtn').click(); }, start: '#startBtn', going: '#play', names: '#scoreStrip' },
  { game: 'partdeux', title: 'Uh-Oh: Part Deux', ready: 'lobby-ready', make: async p => { await host(p); await p.locator('#goBtn').click(); }, start: '#startBtn', going: '#game', names: '#opponents' },
  { game: 'daredevil', title: 'Dare Devil', ready: 'lobby-ready', make: async p => { await host(p); await p.locator('#goBtn').click(); }, start: '#startBtn', going: '#game', names: '#scoreStrip' },
  { game: 'rambler', title: 'Rambler', make: async p => { await host(p, '.mode.no-tv[data-mode="room"]'); await p.locator('#startBtn').click(); }, start: '#lobbyStartBtn', going: '#board', names: '#playRosterList' },
  { game: 'scuffle', title: 'Shuffle Scuffle', make: async p => { await host(p); await p.locator('#goBtn').click(); }, start: '#startBtn', going: '#play', names: '#play .score-strip' }
];
for (const G of GAMES) {
  test(`${G.title}: Back keeps the seat, and Continue opens it again`, async ({ browser }) => {
    test.slow();
    const [me, other] = test.info().project.name === 'phone' ? ['kim', 'alex'] : ['alex', 'kim'];
    const a = await signedIn(browser, me, `/${G.game}.html`);
    const tut = a.page.locator('.tut-x');
    if (await tut.isVisible().catch(() => false)) await tut.click();
    await G.make(a.page);
    await expect(a.page.locator('#lobby, #lobbyScreen')).toBeVisible();
    const code = await mineIn(a.page, G.game);
    const b = await signedIn(browser, other, '/');
    // The other person's page has a seat of its own; a guest makes it three.
    const seat = await b.page.evaluate(async ([g, c]) => (await (await fetch(`/api/${g}/rooms/${c}/join`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() }, body: '{}' })).json()), [G.game, code]);
    if (G.ready) await b.page.request.post(`/api/${G.game}/rooms/${code}/${G.ready}`, { data: { playerId: seat.playerId, token: seat.token, ready: true } });
    const milo = await guestIn(browser, G.game, code, G.ready);
    await a.page.locator(G.start).click();
    await expect(a.page.locator(G.going)).toBeVisible();
    await openPage(b.page, `/${G.game}.html?join=${code}`);
    await expect(b.page.locator(G.going)).toBeVisible();

    await a.page.locator('.ah-back').click();
    await expect(a.page.locator('.ab-confirm')).toHaveCount(0);
    await expect(a.page.locator('#setup, #setupScreen')).toBeVisible();
    await expect(a.page.locator('.toast, #toast').filter({ hasText: 'Your game is saved. Find it in Continue on the arcade\'s home page.' })).toBeVisible();
    const name = me === 'kim' ? 'Kim' : 'Alex';
    await expect(b.page.locator(G.names)).toContainText(new RegExp(`${name}[^A-Z]*Away`));
    await expect(b.page.locator('.toast, #toast').filter({ hasText: 'You\'re the host now.' })).toBeVisible();
    await shot(b.page, `${G.game}-away`);
    if (process.env.SEAT_SHOTS) {
      const was = b.page.viewportSize();
      for (const [n, width, height] of [['320', 320, 640], ['sideways', 844, 390], ['tv', 1920, 1080]]) { await b.page.setViewportSize({ width, height }); await shot(b.page, `${G.game}-away-${n}`); }
      await b.page.setViewportSize(was);
    }
    expect(await b.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await openPage(a.page, '/');
    const row = a.page.locator('#continue li', { hasText: `${G.title} with` }).first();
    await expect(row).toBeVisible();
    // It's in Continue, so it isn't in Lobbies a second time.
    // (Other tests' games can be there.)
    await expect(a.page.locator(`#lobbyList a[href*="join=${code}"]`)).toHaveCount(0);
    await row.locator('a').click();
    await expect(a.page.locator(G.going)).toBeVisible();
    await expect(b.page.locator(G.names)).toContainText(name);
    await expect(b.page.locator(G.names).locator('li, .who').filter({ hasText: name }).locator('.away-tag')).toHaveCount(0);
    await expect(a.page.locator('.toast, #toast').filter({ hasText: 'is the host now.' })).toBeVisible();
    if (G.game === 'rambler') {
      // Done with the round, and then on another device: still done, and the bar is where the round is.
      await a.page.locator('#doneBtn').click();
      await a.page.waitForTimeout(2500);
      const c = await signedIn(browser, me, `/rambler.html?join=${code}`);
      await expect(c.page.locator('#board')).toBeVisible();
      await expect(c.page.locator('#doneBtn')).toBeDisabled();
      await expect(c.page.locator('#doneBtn')).toHaveText('Waiting for the others…');
      expect(await c.page.evaluate(() => parseFloat(document.getElementById('timerFill').style.width))).toBeLessThan(99);
      await c.ctx.close();
    }
    for (const p of [a.page, b.page]) await p.evaluate(async ([game, ref]) => { await fetch('/api/continue/leave', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() }, body: JSON.stringify({ game, ref }) }); }, [G.game, code]);
    for (const d of [a, b]) await d.ctx.close();
    await milo.close();
  });
}

test('cards that were open over a game go when it moves to another device, and Play here works from the keyboard', async ({ browser }) => {
  test.slow();
  const me = test.info().project.name === 'phone' ? 'kim' : 'alex';
  const a = await signedIn(browser, me, '/chess.html');
  await a.page.locator('#modeSeg [data-mode="host"]').click();
  await expect(a.page.locator('#lobby')).toBeVisible();
  const code = await mineIn(a.page, 'chess');
  await a.page.locator('#lobbyColorSeg [data-color="w"]').click();
  const g = await guestIn(browser, 'chess', code, 'ready');
  await a.page.locator('#lobbyStart').click();
  await expect(a.page.locator('#board')).toBeVisible();
  const b = await signedIn(browser, me, '/');
  const take = () => b.page.evaluate(async c => (await fetch(`/api/chess/rooms/${c}/seat`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() }, body: '{}' })).status, code);
  const cards = a.page.locator('.ab-confirm');
  const moved = cards.filter({ hasText: 'This game was picked up somewhere else.' });
  for (const [what, open] of [
    ['Resign', async () => { await a.page.locator('#resignBtn').click(); await expect(cards).toHaveCount(1); }],
    ['a draw offer', async () => { await g.act('offer-draw'); await expect(a.page.locator('#drawOfferView')).toBeVisible(); }],
    ['the pawn picker', async () => { await a.page.evaluate(() => { document.getElementById('promoView').classList.remove('hidden'); }); }]
  ]) {
    await open();
    expect(await take(), what).toBe(200);
    await expect(moved).toBeVisible();
    await expect(cards, what).toHaveCount(1);
    await expect(a.page.locator('#drawOfferView')).toBeHidden();
    await expect(a.page.locator('#promoView')).toBeHidden();
    await shot(a.page, `chess-moved-over-${what.replace(/\W+/g, '-')}`);
    if (what === 'a draw offer') await g.act('decline-draw');
    // Tab goes to Play here, and Enter presses it.
    await a.page.keyboard.press('Tab');
    await expect(moved.getByRole('button', { name: 'Play here' })).toBeFocused();
    await a.page.keyboard.press('Enter');
    await expect(a.page.locator('#board')).toBeVisible();
    await expect(cards).toHaveCount(0);
  }
  // Two cards at once: the keys are for the one on top.
  await a.page.evaluate(() => { window.answers = []; ArcadeBack.ask('One').then(x => answers.push(['One', x])); ArcadeBack.ask('Two', { yes: 'Yes', no: 'No' }).then(x => answers.push(['Two', x])); });
  await a.page.keyboard.press('Tab');
  await a.page.keyboard.press('Enter');
  await expect.poll(() => a.page.evaluate(() => JSON.stringify(answers))).toBe('[["Two",true]]');
  await a.page.keyboard.press('Escape');
  await expect(cards).toHaveCount(0);
  // The game is gone by the time they press Play here: it says so.
  expect(await take()).toBe(200);
  await expect(moved).toBeVisible();
  await b.page.evaluate(async ref => { await fetch('/api/continue/leave', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() }, body: JSON.stringify({ game: 'chess', ref }) }); }, code);
  await a.page.route('**/api/chess/rooms/*/seat', r => r.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"This game isn\'t available."}' }));
  await a.page.waitForTimeout(600);
  await moved.getByRole('button', { name: 'Play here' }).click();
  await expect(a.page.locator('.toast, #toast').filter({ hasText: 'This game isn\'t available.' })).toBeVisible();
  for (const d of [a, b]) await d.ctx.close();
});

test('the QR code goes too', async ({ browser }) => {
  const me = test.info().project.name === 'phone' ? 'kim' : 'alex';
  const a = await signedIn(browser, me, '/trivia.html');
  await host(a.page);
  await a.page.locator('#goBtn').click();
  await expect(a.page.locator('#lobby')).toBeVisible();
  const code = await mineIn(a.page, 'trivia');
  await a.page.getByRole('button', { name: 'Show QR code' }).click();
  await expect(a.page.locator('.qr-big')).toBeVisible();
  const b = await signedIn(browser, me, `/trivia.html?join=${code}`);
  await expect(b.page.locator('#lobby')).toBeVisible();
  await expect(a.page.locator('.ab-confirm')).toContainText('This game was picked up somewhere else.');
  await expect(a.page.locator('.qr-big')).toHaveCount(0);
  await a.page.waitForTimeout(600);
  await a.page.locator('.ab-confirm').getByRole('button', { name: 'OK' }).click();
  await b.page.locator('#lobbyLeave').click();
  for (const d of [a, b]) await d.ctx.close();
});
