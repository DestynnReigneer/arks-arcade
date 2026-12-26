'use strict';

// What people see around being away from a game on several devices: a guest is asked before Back gives the seat up, Back
// closes a picker first, a skipped turn is said to whoever wakes up, and a game that waits for someone says what to do.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, openPage, nextStep } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const phone = () => test.info().project.name === 'phone';
const shot = async (page, name) => {
  if (!process.env.SEAT_SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(process.env.SEAT_SHOTS, `${test.info().project.name}-${name}.png`) });
};
const sizes = async (page, name) => {
  if (!process.env.SEAT_SHOTS) return;
  const was = page.viewportSize();
  for (const [n, width, height] of phone() ? [['320', 320, 640], ['390', 390, 844], ['sideways', 844, 390]] : [['laptop', 1280, 800]]) { await page.setViewportSize({ width, height }); await shot(page, `${name}-${n}`); }
  await page.setViewportSize(was);
};
async function guest(browser, to) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await quietFonts(page);
  await openPage(page, to);
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  const tut = page.locator('.tut-x');
  if (await tut.isVisible().catch(() => false)) await tut.click();
  return { ctx, page };
}
async function signedIn(browser, as, to) {
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: 'fake_as', value: as, url: `http://127.0.0.1:${PORT + 1}` }]);
  const page = await ctx.newPage();
  await quietFonts(page);
  // (The page's live updates, for the test to cut off the way a device that falls asleep does: without a word.)
  await page.addInitScript(() => { const Real = window.EventSource; window.EventSource = class extends Real { constructor(...a) { super(...a); (window.lives = window.lives || []).push(this); } }; });
  await page.goto(`/auth/signin?return=${encodeURIComponent(to)}`);
  await page.waitForURL(u => new URL(u).pathname === to.split('?')[0]);
  await page.waitForFunction(() => typeof ArcadeProfile !== 'undefined' && !!ArcadeProfile.token());
  return { ctx, page };
}
// Someone in the game with no page of their own. live(): their device is connected, until the browser closes or it's stopped.
async function player(browser, game, code, name, ready) {
  const ctx = await browser.newContext({ baseURL: `http://localhost:${PORT}` });
  const post = (p, data = {}) => ctx.request.post(`/api/${game}/rooms/${code}/${p}`, { data });
  const g = await (await post('join', { name })).json();
  const me = { playerId: g.playerId, token: g.token };
  if (ready) await post(ready, { ...me, ready: true });
  let live = null;
  return {
    ...me, act: (action, more = {}) => post('act', { ...me, action, ...more }),
    see: async () => (await ctx.request.get(`/api/${game}/rooms/${code}?playerId=${g.playerId}&token=${g.token}`)).json(),
    live: async () => { live = new AbortController(); const r = await fetch(`http://localhost:${PORT}/api/${game}/rooms/${code}/events?playerId=${g.playerId}&token=${g.token}`, { signal: live.signal }); (async () => { try { for await (const x of r.body) void x; } catch { /* stopped */ } })(); },
    sleep: () => live && live.abort(), close: async () => { if (live) live.abort(); await post('leave', me); await ctx.close(); }
  };
}
const host = async (p, sel = '[data-mode="host"]') => { await p.locator(sel).first().click(); await nextStep(p); };
const roomOf = (page, key) => page.evaluate(k => (JSON.parse(sessionStorage.getItem(k) || 'null') || {}).code, key);
const goHost = async p => { await host(p); await p.locator('#goBtn').click(); };
const GAMES = [
  { game: 'trivia', key: 'trivia.room', ready: 'lobby-ready', make: goHost, start: '#startBtn', going: '#play' },
  { game: 'partdeux', key: 'pd.room', ready: 'lobby-ready', make: goHost, start: '#startBtn', going: '#game' },
  { game: 'daredevil', key: 'dd.room', ready: 'lobby-ready', make: goHost, start: '#startBtn', going: '#game' },
  { game: 'rambler', key: null, make: async p => { await host(p, '.mode.no-tv[data-mode="room"]'); await p.locator('#startBtn').click(); }, start: '#lobbyStartBtn', going: '#board' },
  { game: 'scuffle', key: null, make: goHost, start: '#startBtn', going: '#play' },
  { game: 'chess', key: 'chess.room', ready: 'ready', make: async p => { await p.locator('#modeSeg [data-mode="host"]').click(); await p.locator('#createBtn').click(); }, start: '#lobbyStart', going: '#board' },
  { game: 'spinsolve', key: 'spin.room', ready: 'ready', make: goHost, start: '#lobbyStart', going: '#game' }
];
// A guest's own lobby: the one whose host has their name.
async function codeOf(page, G) {
  if (G.key) { await expect.poll(() => roomOf(page, G.key)).toBeTruthy(); return roomOf(page, G.key); }
  return page.evaluate(async g => (await (await fetch(`/api/${g}/lobbies`)).json()).lobbies.filter(l => l.host === ArcadeProfile.name() && l.status !== 'playing').pop().code, G.game);
}
for (const G of GAMES) {
  test(`${G.game}: a guest is asked before Back gives the seat up`, async ({ browser }) => {
    test.slow();
    const a = await guest(browser, `/${G.game}.html`);
    await G.make(a.page);
    await expect(a.page.locator('#lobby, #lobbyScreen')).toBeVisible();
    const code = await codeOf(a.page, G);
    const milo = await player(browser, G.game, code, 'Milo', G.ready);
    await a.page.locator(G.start).click();
    await expect(a.page.locator(G.going)).toBeVisible();
    await a.page.waitForTimeout(500);
    const card = a.page.locator('.ab-confirm');
    await a.page.goBack();
    await expect(card.locator('h2')).toHaveText('Leave this game? You\'ll lose your progress.');
    await expect(card.getByRole('button')).toHaveText(['Keep playing', 'Leave']);
    if (G.game === 'partdeux') await sizes(a.page, 'guest-back-asks');
    await card.getByRole('button', { name: 'Keep playing' }).click();
    await expect(a.page.locator(G.going)).toBeVisible();
    // The seat is still theirs, and the arrow in the top bar asks the same.
    await a.page.locator('.ah-back').click();
    await expect(card).toHaveCount(1);
    await card.getByRole('button', { name: 'Leave' }).click();
    await expect(a.page.locator('#setup, #setupScreen')).toBeVisible();
    await expect(a.page.locator('.toast, #toast').filter({ hasText: 'Your game is saved.' })).toHaveCount(0);
    await milo.close();
    await a.ctx.close();
  });
}

// A card game with a host who's signed in, and Milo.
async function cards(browser, game, { others = ['Milo'] } = {}) {
  const G = GAMES.find(g => g.game === game);
  const a = await signedIn(browser, phone() ? 'kim' : 'alex', `/${game}.html`);
  const tut = a.page.locator('.tut-x');
  if (await tut.isVisible().catch(() => false)) await tut.click();
  await G.make(a.page);
  await expect(a.page.locator('#lobby')).toBeVisible();
  const code = await codeOf(a.page, G), people = [];
  for (const n of others) people.push(await player(browser, game, code, n, G.ready));
  for (const p of people) await p.live();
  await a.page.locator(G.start).click();
  await expect(a.page.locator(G.going)).toBeVisible();
  const end = async () => {
    await a.page.evaluate(async ([g, ref]) => { await fetch('/api/continue/leave', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() }, body: JSON.stringify({ game: g, ref }) }); }, [game, code]);
    for (const p of people) await p.close();
    await a.ctx.close();
  };
  return { ...a, code, people, end };
}
// Everyone who isn't connected has been gone for a long time now.
const hurry = (game, code) => fetch(`http://localhost:${PORT}/api/test/away/${game}/${code}`, { method: 'POST' });

test('Uh-Oh: Back closes the color picker, the Gift picker and a card\'s sheet, and the game stays', async ({ browser }) => {
  test.slow();
  const t = await cards(browser, 'partdeux'), p = t.page;
  // The hand is dealt at random, so the page is handed a wild, a gift and a card that doesn't fit.
  const snap = await p.evaluate(async () => { const r = JSON.parse(sessionStorage.getItem('pd.room')); return (await fetch(`/api/partdeux/rooms/${r.code}?playerId=${r.playerId}&token=${r.token}`)).json(); });
  const card = (id, kind, color) => ({ id, kind, color, value: null, rule: 'Play on anything and pick the next color.', emoji: '★', name: kind, quip: '' });
  snap.game.hand = [card('w1', 'wild', null), card('g1', 'gift', 'red'), { id: 'n1', kind: 'num', color: 'blue', value: 3, rule: '', emoji: '', name: '3', quip: '' }];
  snap.game.playable = ['w1', 'g1'];
  snap.game.turn = snap.you;
  await p.route(`**/api/partdeux/rooms/${t.code}/events*`, r => r.fulfill({ status: 200, contentType: 'text/event-stream', body: `retry: 60000\n\nevent: state\ndata: ${JSON.stringify(snap)}\n\n` }));
  await openPage(p, '/partdeux.html');
  await expect(p.locator('#hand .card')).toHaveCount(3);
  for (const [n, id] of [[0, '#colorPick'], [1, '#giftPick'], [2, '#cardSheet']]) {
    await p.locator('#hand .card').nth(n).click({ force: true });
    await expect(p.locator(id)).toBeVisible();
    if (n < 2) await shot(p, `uhoh-${id.slice(1)}`);
    await p.waitForTimeout(100);
    await p.goBack();
    await expect(p.locator(id)).toBeHidden();
    await expect(p.locator('#game')).toBeVisible();
  }
  // The picker that was put away can be opened again, and with nothing open Back leaves.
  await p.locator('#hand .card').nth(0).click({ force: true });
  await expect(p.locator('#colorPick')).toBeVisible();
  await p.goBack();
  await p.waitForTimeout(100);
  await p.goBack();
  await expect(p.locator('#setup')).toBeVisible();
  await t.end();
});

test('Chess and Words with Family: Back closes the picker, and the game stays', async ({ browser }) => {
  test.slow();
  const c = await guest(browser, '/chess.html');
  await c.page.locator('#modeSeg [data-mode="local"]').click();
  await c.page.locator('#goBtn').click();
  await expect(c.page.locator('#board')).toBeVisible();
  // White's a-pawn gets to the row before the last one.
  for (const m of ['a2a4', 'h7h6', 'a4a5', 'h6h5', 'a5a6', 'h5h4', 'a6b7', 'h4h3']) {
    await c.page.locator(`.sq[aria-label="${m.slice(0, 2)}"]`).click();
    await c.page.locator(`.sq[aria-label="${m.slice(2)}"]`).click();
    await expect.poll(() => c.page.evaluate(() => ChessTest.thinking())).toBe(false);
  }
  await c.page.locator('.sq[aria-label="b7"]').click();
  await c.page.locator('.sq[aria-label="a8"]').click();
  await expect(c.page.locator('#promoView')).toBeVisible();
  await c.page.goBack();
  await expect(c.page.locator('#promoView')).toBeHidden();
  await expect(c.page.locator('#board')).toBeVisible();
  expect(await c.page.evaluate(() => ChessTest.moves().length)).toBe(8);
  await c.page.goBack();
  await expect(c.page.locator('#setup')).toBeVisible();
  await c.ctx.close();

  const w = await guest(browser, '/crisscross.html');
  await w.page.locator('#newBotBtn').click();
  await w.page.locator('#localGo').click();
  await expect(w.page.locator('#rack')).toBeVisible();
  const go = w.page.locator('#handoffGo');
  if (await go.isVisible().catch(() => false)) await go.click();
  await w.page.evaluate(() => document.getElementById('swapBtn').click());
  await expect(w.page.locator('#swapActions')).toBeVisible();
  await w.page.goBack();
  await expect(w.page.locator('#swapActions')).toBeHidden();
  await expect(w.page.locator('#rack')).toBeVisible();
  await w.page.evaluate(() => { document.getElementById('blankCancel').onclick = () => document.getElementById('blankView').classList.add('hidden'); document.getElementById('blankView').classList.remove('hidden'); });
  await w.page.goBack();
  await expect(w.page.locator('#blankView')).toBeHidden();
  await expect(w.page.locator('#rack')).toBeVisible();
  await w.ctx.close();
});

for (const [game, tap] of [['partdeux', '#drawBtn'], ['daredevil', '#deckBtn']]) {
  test(`${game}: whoever wakes up hears that their turn was skipped, and a tap on the old screen says nothing else`, async ({ browser }) => {
    test.slow();
    const t = await cards(browser, game, { others: ['Milo', 'Wren'] }), p = t.page;
    await expect(p.locator(tap)).toBeEnabled();
    // The device falls asleep on their turn: nothing arrives on the page, and the arcade hears nothing from it.
    await p.evaluate(() => { lives.forEach(es => es.close()); window.said = []; new MutationObserver(() => { const x = document.getElementById('toast'); if (x && !x.classList.contains('hidden') && said[said.length - 1] !== x.textContent) said.push(x.textContent); }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); });
    await expect.poll(async () => (await t.people[0].see()).players.find(x => x.host).online, { timeout: 15000 }).toBe(false);
    await hurry(game, t.code);
    const log = (await t.people[0].see()).game.log;
    expect(log.some(l => /^\w+ is away, so their turn was skipped$/.test(l))).toBe(true);
    await expect(p.locator(tap)).toBeEnabled();   // (still their turn, on the screen)
    // With no connection a tap says so in the arcade's words.
    await p.context().setOffline(true);
    await p.locator(tap).click({ force: true });
    await expect(p.locator('#toast')).toHaveText('That didn\'t work. Try again in a moment.');
    // Awake again, and a tap before anything new has arrived.
    await p.context().setOffline(false);
    await p.locator(tap).click({ force: true });
    await expect(p.locator('#toast')).toHaveText('You were away, so your turn was skipped.');
    await expect(p.locator(tap)).toBeDisabled();
    await sizes(p, `${game}-skipped`);
    await p.evaluate(() => lives[lives.length - 1].onerror());
    await expect.poll(async () => (await t.people[0].see()).players.find(x => x.host).online, { timeout: 15000 }).toBe(true);
    await p.waitForTimeout(600);
    const said = await p.evaluate(() => window.said);
    expect(said.filter(x => x === 'It\'s not your turn.')).toEqual([]);
    expect(said.filter(x => x === 'You were away, so your turn was skipped.').length).toBe(1);
    await t.end();
  });

  test(`${game}: with two players and the other one away, the screen says what they can do`, async ({ browser }) => {
    test.slow();
    const t = await cards(browser, game), p = t.page, [milo] = t.people;
    // Until it's Milo's turn.
    for (let i = 0; i < 12 && (await milo.see()).game.turn !== milo.playerId; i++) {
      for (const b of game === 'partdeux' ? ['#drawBtn', '#keepBtn'] : ['#deckBtn', '#doneBtn']) if (await p.locator(b).isVisible() && await p.locator(b).isEnabled()) { await p.locator(b).click({ force: true }); await p.waitForTimeout(250); }
    }
    const line = p.locator(game === 'partdeux' ? '#turnHint' : '#turnLine small');
    await expect(p.locator('#game')).not.toContainText('Milo is away');
    milo.sleep();
    await expect(line).toHaveText('Milo is away. You can wait for them, or leave and come back to this game from Continue.');
    await sizes(p, `${game}-waits`);
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await milo.live();
    await expect(p.locator('#game')).not.toContainText('Milo is away');
    await t.end();
  });
}

test('Rambler sideways with two others: Everyone else stays clear of the words found', async ({ browser }) => {
  test.skip(!phone(), 'a sideways phone');
  test.slow();
  const G = GAMES.find(g => g.game === 'rambler');
  const a = await guest(browser, '/rambler.html');
  await G.make(a.page);
  await expect(a.page.locator('#lobbyScreen')).toBeVisible();
  const code = await codeOf(a.page, G);
  const people = [await player(browser, 'rambler', code, 'Milo'), await player(browser, 'rambler', code, 'Wren')];
  await a.page.locator('#lobbyStartBtn').click();
  await expect(a.page.locator('#board')).toBeVisible();
  await expect(a.page.locator('#playRosterList .who')).toHaveCount(2);
  // (Some words found, too.)
  await a.page.evaluate(() => { document.getElementById('foundChips').innerHTML = '<span class="chip">STONE</span>'.repeat(3); });
  for (const [width, height] of [[844, 390], [667, 375], [740, 360]]) {
    await a.page.setViewportSize({ width, height });
    await a.page.waitForTimeout(300);
    const box = s => a.page.locator(s).evaluate(e => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, right: r.right }; });
    const found = await box('#playScreen > .found:not(#playRoster)'), count = await box('#foundCount'), roster = await box('#playRoster');
    await shot(a.page, `rambler-sideways-${width}`);
    expect(count.bottom, `${width}x${height}`).toBeLessThanOrEqual(roster.top + 0.5);
    expect(found.bottom).toBeLessThanOrEqual(roster.top + 0.5);
    expect(roster.bottom).toBeLessThanOrEqual(height + 0.5);
    for (const name of ['Milo', 'Wren']) await expect(a.page.locator('#playRosterList .who', { hasText: name })).toBeInViewport({ ratio: 1 });
  }
  for (const x of people) await x.close();
  await a.ctx.close();
});
