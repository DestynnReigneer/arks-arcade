'use strict';

// An answer to a tap that comes after newer news never puts the page back in time (ArcadeLive.older in public/live.js,
// arcade/news-order.js). Each test holds one answer back, lets someone else change the game meanwhile, and lets the
// answer go. Know-It-All, Shuffle Scuffle and Rambler only show what their live updates say, which come in order.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage, nextStep } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);

async function guest(page, path) {
  await quietFonts(page);
  await page.addInitScript(() => localStorage.setItem('arcade.profile', JSON.stringify({ guest: true, name: 'Guest 7', avatar: 'shiba:2' })));
  await openPage(page, path);
  const tut = page.locator('.tut-x');
  if (await tut.isVisible().catch(() => false)) await tut.click();
}
// Someone else in the room, who only talks to the arcade.
async function other(browser, game, code, name = 'Milo') {
  const ctx = await browser.newContext({ baseURL: `http://localhost:${PORT}` });
  const post = async (path, data = {}) => { const r = await ctx.request.post(`/api/${game}/rooms/${code}/${path}`, { data: { ...post.who, ...data } }); expect(r.ok(), `${path}: ${r.status()}`).toBe(true); return r.json(); };
  const me = await post('join', { name });
  post.who = { playerId: me.playerId, token: me.token };
  return { post, ctx };
}
// Holds the next answer from one address. held: the arcade has done it. go(): the page gets the answer.
async function hold(page, address, method = 'POST') {
  let go, got;
  const open = new Promise(r => { go = r; }), held = new Promise(r => { got = r; });
  let used = false;
  await page.route(address, async r => {
    if (used || r.request().method() !== method) return r.fallback();
    used = true;
    const answer = await r.fetch();
    got();
    await open;
    await r.fulfill({ response: answer });
  });
  return { held, go: async () => { const back = page.waitForResponse(x => x.request().method() === method && (address instanceof RegExp ? address.test(x.url()) : true)); go(); await back; await page.waitForTimeout(400); } };
}
const roomOf = (page, key) => page.evaluate(k => JSON.parse(sessionStorage.getItem(k)).code, key);

test('Chess: someone who joins as the host picks a color stays in, and a move is never taken back off the board', async ({ page, browser }) => {
  await guest(page, '/chess.html');
  await page.locator('#modeSeg [data-mode="host"]').click();
  await page.getByRole('button', { name: 'Create lobby' }).click();
  await expect(page.locator('#lobby')).toBeVisible();
  const code = await roomOf(page, 'chess.room');
  const color = await hold(page, /\/settings$/);
  await page.locator('#lobbyColorSeg [data-color="w"]').click();
  await color.held;
  const milo = await other(browser, 'chess', code);
  await milo.post('ready', { ready: true });
  await expect(page.locator('#lobbyStart')).toHaveText('Players Ready, Start Game!');
  await color.go();
  await expect(page.locator('#lobbyStart')).toHaveText('Players Ready, Start Game!');
  await page.locator('#lobbyStart').click();
  await expect(page.locator('#game')).toBeVisible();

  const at = sq => page.locator(`.sq[aria-label="${sq}"] .pc`);
  const move = await hold(page, /\/move$/);
  await page.locator('.sq[aria-label="e2"]').click();
  await page.locator('.sq[aria-label="e4"]').click();
  await move.held;
  await milo.post('move', { from: 'e7', to: 'e5' });
  await expect(at('e5')).toHaveCount(1);
  await move.go();
  await expect(at('e5')).toHaveCount(1);
  await expect(at('e7')).toHaveCount(0);
  await expect(at('e4')).toHaveCount(1);

  // An answer that comes once the host has left the room doesn't bring it back.
  const late = await hold(page, /\/act$/);
  await page.evaluate(() => document.getElementById('drawBtn') && document.getElementById('drawBtn').click());
  await late.held;
  await page.locator('.ah-back').click();
  if (await page.locator('.ab-confirm').isVisible().catch(() => false)) await page.locator('.ab-confirm [data-leave]').click();
  await expect(page.locator('#setup')).toBeVisible();
  await late.go();
  await expect(page.locator('#setup')).toBeVisible();
  await expect(page.locator('#game')).toBeHidden();
  await milo.ctx.close();
});

test('Chess: a piece you picked up stays up through a chat message and a draw offer, and goes down when the board changes', async ({ page, browser }) => {
  await guest(page, '/chess.html');
  await page.locator('#modeSeg [data-mode="host"]').click();
  await page.getByRole('button', { name: 'Create lobby' }).click();
  await expect(page.locator('#lobby')).toBeVisible();
  const milo = await other(browser, 'chess', await roomOf(page, 'chess.room'));
  const colored = page.waitForResponse(/\/settings$/);
  await page.locator('#lobbyColorSeg [data-color="w"]').click();
  await colored;
  await milo.post('ready', { ready: true });
  await page.locator('#lobbyStart').click();
  await expect(page.locator('#game')).toBeVisible();
  const sq = s => page.locator(`.sq[aria-label="${s}"]`), up = page.locator('#board .sq.sel, #board .sq.picked');
  await sq('e2').click();
  await expect(up).toHaveCount(1);
  await milo.post('chat', { text: 'Take your time' });
  await expect(page.locator('#gameChat')).toContainText('Take your time');
  await expect(up).toHaveCount(1);
  await milo.post('act', { action: 'offer-draw' });
  await expect(page.locator('#drawOfferView')).toBeVisible();
  await page.locator('#drawDecline').click();
  await expect(page.locator('#drawOfferView')).toBeHidden();
  await page.waitForTimeout(300);
  await expect(up).toHaveCount(1);
  await sq('e4').click();
  await expect(sq('e4').locator('.pc')).toHaveCount(1);
  await expect(up).toHaveCount(0);
  await milo.post('move', { from: 'e7', to: 'e5' });
  await expect(sq('e5').locator('.pc')).toHaveCount(1);
  // Over: nothing is left picked up.
  await sq('d2').click();
  await expect(up).toHaveCount(1);
  await milo.post('act', { action: 'resign' });
  await expect(up).toHaveCount(0);
  await milo.ctx.close();
});

for (const G of [
  { game: 'daredevil', key: 'dd.room', name: 'Dare Devil', act: page => page.locator('#deckBtn').click({ force: true }), after: page => expect(page.locator('#dareCard')).toBeVisible() },
  { game: 'partdeux', key: 'pd.room', name: 'Uh-Oh: Part Deux', act: page => page.locator('#drawBtn').click(), after: async () => {} }
]) {
  test(`${G.name}: news that came before the answer to your move stays`, async ({ page, browser }) => {
    await guest(page, `/${G.game}.html`);
    await page.locator('#modeSeg [data-mode="host"]').click();
    await nextStep(page);
    await page.locator('#goBtn').click();
    await expect(page.locator('#lobby')).toBeVisible();
    const code = await roomOf(page, G.key);
    const milo = await other(browser, G.game, code);
    await milo.post('lobby-ready', { ready: true });
    await page.locator('#startBtn').click();
    await expect(page.locator('#game')).toBeVisible();
    await page.waitForTimeout(600);
    const answer = await hold(page, /\/act$/);
    await G.act(page);
    await answer.held;
    await milo.post('chat', { text: 'Good one' });
    const said = page.locator('body');
    await expect(said).toContainText('Good one');
    await answer.go();
    await expect(said).toContainText('Good one');
    await G.after(page);
    await milo.ctx.close();
  });
}

test('Spin & Solve: a late answer to Start or to a try at the answer doesn\'t bring back someone who left', async ({ page, browser }) => {
  test.setTimeout(60000);
  await guest(page, '/spinsolve.html');
  await page.locator('#modeSeg [data-mode="host"]').click();
  await nextStep(page);
  await page.locator('#timerSeg [data-secs="0"]').click();
  await page.locator('#goBtn').click();
  await expect(page.locator('#lobbyCount')).toHaveText('1 of 4 players');
  const code = await roomOf(page, 'spin.room');
  const milo = await other(browser, 'spinsolve', code), kim = await other(browser, 'spinsolve', code, 'Kim'), ana = await other(browser, 'spinsolve', code, 'Ana');
  await milo.post('ready', { ready: true });
  await kim.post('ready', { ready: true });
  await ana.post('ready', { ready: true });
  await expect(page.locator('#lobbyStart')).toBeEnabled();
  const start = await hold(page, /\/start$/);
  await page.locator('#lobbyStart').click();
  await start.held;
  await expect(page.locator('#game')).toBeVisible();
  await kim.post('leave');
  // (Someone who left has no ✕ for the host to take them out with.)
  await expect(page.locator('#playerList li.out')).toHaveCount(1);
  await expect(page.locator('#playerList .p-remove')).toHaveCount(2);
  await start.go();
  await expect(page.locator('#playerList li.out')).toHaveCount(1);
  await expect(page.locator('#playerList .p-remove')).toHaveCount(2);

  const solve = await hold(page, /\/act$/);
  await page.locator('#solveBtn').click();
  await page.locator('#solveInput').fill('not even close');
  await page.locator('#solveInput').press('Enter');
  await solve.held;
  await ana.post('leave');
  await expect(page.locator('#playerList li.out')).toHaveCount(2);
  await solve.go();
  await page.waitForTimeout(600);
  await expect(page.locator('#playerList li.out')).toHaveCount(2);
  await expect(page.locator('#playerList .p-remove')).toHaveCount(1);
  await expect(page.locator('#game')).toBeVisible();
  for (const x of [milo, kim, ana]) await x.ctx.close();
});

test('Words with Family: a look at the game that comes back after your move doesn\'t undo it', async ({ browser }) => {
  test.skip(test.info().project.name !== 'phone', 'two signed-in people: once is enough');
  test.setTimeout(90000);
  const signedIn = async as => {
    const ctx = await browser.newContext();
    await ctx.addCookies([{ name: 'fake_as', value: as, url: `http://127.0.0.1:${PORT + 1}` }]);
    const page = await ctx.newPage();
    await quietFonts(page);
    await page.goto('/auth/signin?return=/crisscross.html');
    await page.waitForFunction(() => typeof ArcadeProfile !== 'undefined' && !!ArcadeProfile.token());
    return { ctx, page };
  };
  const call = (page, path, body) => page.evaluate(async ([p, b]) => {
    const r = await fetch(`/api/crisscross${p}`, { method: b ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() }, ...(b ? { body: JSON.stringify(b) } : {}) });
    return r.json();
  }, [path, body]);
  const a = await signedIn('alex'), b = await signedIn('sam');
  const made = (await call(a.page, '/games', { kind: 'online', seats: 2, dictionary: 'kids' })).game;
  await call(b.page, `/lobby/${made.joinCode}/join`, {});
  const first = (await call(a.page, `/games/${made.id}`)).yourTurn ? a : b, second = first === a ? b : a;
  // The page asks how the game stands every eight seconds. The look that first sees the other one's move is held, the
  // next look shows it, and then it's this player's own move.
  await second.page.goto(`/crisscross.html?game=${made.id}`);
  const status = second.page.locator('#status');
  await expect(status).toContainText('Waiting for');
  const look = await hold(second.page, new RegExp(`/games/${made.id}$`), 'GET');
  await call(first.page, `/games/${made.id}/pass`, {});
  await look.held;
  await expect(status).toContainText('Your turn!', { timeout: 20000 });
  await second.page.locator('#passBtn').click();
  const yes = second.page.locator('.ab-confirm [data-leave]');
  if (await yes.waitFor({ timeout: 1500 }).then(() => true, () => false)) await yes.click();
  await expect(status).toContainText('Waiting for');
  await look.go();
  await expect(status).toContainText('Waiting for');
  await call(first.page, `/games/${made.id}/resign`, {});
  for (const d of [a, b]) await d.ctx.close();
});

test('two pictures are only compared when both are numbered and from the same run of the arcade', async ({ page }) => {
  await guest(page, '/chess.html');
  const older = (a, b) => page.evaluate(([x, y]) => ArcadeLive.older(x, y), [a, b]);
  const at = (run, n) => ({ made: { run, n } });
  expect(await older(at('a', 9), at('a', 8))).toBe(true);
  expect(await older(at('a', 9), at('a', 9))).toBe(false);
  expect(await older(at('a', 9), at('a', 10))).toBe(false);
  expect(await older(at('a', 9), at('b', 1)), 'after a restart').toBe(false);
  expect(await older(at('a', 9), {}), 'an arcade that doesn\'t number them').toBe(false);
  expect(await older({}, at('a', 1))).toBe(false);
  expect(await older(null, at('a', 1)), 'nothing shown yet').toBe(false);
});
