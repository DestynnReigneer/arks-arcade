'use strict';

// A game in a room, carried on with on another device (arcade/seats.js, live.js):
// someone signed in plays on one device, opens the arcade on another, and Continue
// puts them in their own seat there. The first device says so and can take it back.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage, nextStep } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
// SEAT_SHOTS=<folder> keeps pictures of the screens.
const shot = async (page, name) => {
  if (!process.env.SEAT_SHOTS) return;
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(process.env.SEAT_SHOTS, `${test.info().project.name}-${name}.png`) });
};

// A device signed in as someone (a cookie only this browser holds says who, so no other test's sign-in is taken).
async function signedIn(browser, as, page = '/') {
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: 'fake_as', value: as, url: `http://127.0.0.1:${PORT + 1}` }]);
  const p = await ctx.newPage();
  await quietFonts(p);
  await p.goto(`/auth/signin?return=${encodeURIComponent(page)}`);
  await p.waitForURL(u => new URL(u).pathname === page.split('?')[0]);
  await p.waitForFunction(() => typeof ArcadeProfile !== 'undefined' && !!ArcadeProfile.token());
  return { ctx, page: p, problems: watchProblems(p) };
}
async function guest(browser, page) {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await quietFonts(p);
  await openPage(p, page);
  await p.getByRole('button', { name: /Play as a guest/ }).click();
  await p.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(p.locator('.apf')).toBeHidden();
  return { ctx, page: p };
}
const mineIn = (page, game) => page.evaluate(async g => {
  const d = await fetch(`/api/${g}/lobbies`, { headers: { 'X-Profile-Token': ArcadeProfile.token() } }).then(r => r.json());
  return (d.lobbies.filter(l => l.mine).pop() || {}).code;
}, game);

const MOVED = 'This game was picked up somewhere else.';
const card = page => page.locator('.ab-confirm');

// make: the first player's device creates the lobby. join and ready: the guest. going: what's on
// screen once it's being played. same: something of theirs that has to be the same on both devices.
const GAMES = [
  {
    game: 'partdeux', title: 'Uh-Oh: Part Deux', key: 'pd',
    make: async p => { await p.locator('#modeSeg [data-mode="host"]').click(); await nextStep(p); await p.locator('#goBtn').click(); },
    join: async p => { await p.locator('.pl-details [data-name]').fill('Milo'); await p.locator('.pl-details [data-join]').click(); await p.getByRole('button', { name: 'Ready!' }).click(); },
    start: '#startBtn', going: '#hand', same: p => p.locator('#hand > *').evaluateAll(els => els.map(e => e.textContent.trim()).sort().join('|'))
  },
  {
    game: 'trivia', title: 'Know-It-All',
    make: async p => { await p.locator('#modeSeg [data-mode="host"]').click(); await nextStep(p); await p.locator('#goBtn').click(); },
    join: async p => { await p.locator('#joinName').fill('Milo'); await p.locator('#joinBtn').click(); await p.locator('#lobbyReadyBtn').click(); },
    start: '#startBtn', going: '#qText', same: p => p.locator('#scoreStrip').evaluate(e => String(e.children.length))
  },
  {
    game: 'chess', title: 'Chess', link: 'room',
    make: async p => { await p.locator('#modeSeg [data-mode="host"]').click(); },
    join: async p => { await p.locator('#joinName').fill('Milo'); await p.locator('#joinBtn').click(); await p.locator('#readyBtn').click(); },
    start: '#lobbyStart', going: '#board', same: p => p.locator('#bottomName').innerText()
  },
  {
    game: 'rambler', title: 'Rambler',
    make: async p => { await p.locator('.mode.no-tv[data-mode="room"]').click(); await nextStep(p); await p.locator('#startBtn').click(); },
    join: async p => { await p.locator('#hostedName').fill('Milo'); await p.locator('#hostedJoinBtn').click(); },
    start: '#lobbyStartBtn', going: '#board',
    // A word on the board, found on the first device: it's in the list on the others.
    play: async p => {
      const word = await p.evaluate(async () => {
        const s = S.room.settings.size, at = [];
        for (let a = 0; a < s * s; a++) for (let b = 0; b < s * s; b++) for (let c = 0; c < s * s; c++) {
          const near = (x, y) => x !== y && Math.abs(x % s - y % s) <= 1 && Math.abs(Math.floor(x / s) - Math.floor(y / s)) <= 1;
          if (near(a, b) && near(b, c) && a !== c) at.push([a, b, c].map(i => S.board[i]).join('').toUpperCase());
        }
        for (const w of new Set(at)) {
          const v = await (await fetch('/api/rambler/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ boardId: S.boardId, word: w }) })).json();
          if (v.valid) return w;
        }
        return null;
      });
      expect(word).toBeTruthy();
      await p.locator('#typeRow input').fill(word);
      await p.locator('#typeRow input').press('Enter');
      await expect(p.locator('#foundCount')).toHaveText('1 word');
      await p.waitForTimeout(600);
      // A reload in the middle of the round keeps the seat, and the word.
      await p.reload();
      await expect(p.locator('#board')).toBeVisible();
      await expect(p.locator('#foundCount')).toHaveText('1 word');
    },
    same: p => p.locator('#foundChips').innerText()
  },
  {
    game: 'scuffle', title: 'Shuffle Scuffle',
    make: async p => { await p.locator('[data-mode="host"]').click(); await nextStep(p); await p.locator('#goBtn').click(); },
    join: async p => { await p.locator('#joinName').fill('Milo'); await p.locator('#joinBtn').click(); },
    start: '#startBtn', going: '#play', same: p => p.locator('#tiles').evaluate(e => [...e.children].map(x => x.textContent.trim()).sort().join(''))
  },
  {
    game: 'spinsolve', title: 'Spin & Solve', key: 'spin', link: 'room',
    make: async p => { await p.locator('#modeSeg [data-mode="host"]').click(); await nextStep(p); await p.locator('#goBtn').click(); },
    join: async p => { await p.locator('#joinName').fill('Milo'); await p.locator('#joinBtn').click(); await p.locator('#readyBtn').click(); },
    start: '#lobbyStart', going: '#game', same: p => p.locator('#game').evaluate(e => String(e.querySelectorAll('.tile, .cell').length))
  }
];

for (const G of GAMES) {
  test(`${G.title}: the seat follows the person to another device, and the first one says so`, async ({ browser }) => {
    test.slow();
    const as = test.info().project.name === 'phone' ? 'kim' : 'alex';
    const first = await signedIn(browser, as, `/${G.game}.html`);
    const tut = first.page.locator('.tut-x');
    if (await tut.isVisible().catch(() => false)) await tut.click();
    await G.make(first.page);
    await expect(first.page.locator('#lobby, #lobbyScreen')).toBeVisible();
    const code = await mineIn(first.page, G.game);
    expect(code).toBeTruthy();
    const other = await guest(browser, `/${G.game}.html?join=${code}`);
    await G.join(other.page);
    await first.page.locator(G.start).click();
    await expect(first.page.locator(G.going)).toBeVisible();
    await first.page.waitForTimeout(700);
    if (G.play) await G.play(first.page);
    const mine = await G.same(first.page);

    // The home page on another device lists it, and opening it is their own seat.
    const second = await signedIn(browser, as, '/');
    const row = second.page.locator('#continue li', { hasText: `${G.title} with Milo` }).first();
    await expect(row).toBeVisible();
    await shot(second.page, `${G.game}-continue`);
    await row.locator('a').first().click();
    await second.page.waitForURL(u => new URL(u).pathname === `/${G.game}.html`);
    await expect(second.page.locator(G.going)).toBeVisible();
    await expect.poll(() => G.same(second.page)).toBe(mine);

    // The first device is out of it, and says why.
    await expect(card(first.page)).toContainText(MOVED);
    await expect(first.page.locator(G.going)).toBeHidden();
    await shot(first.page, `${G.game}-moved`);
    await first.page.waitForTimeout(600);   // (taps don't count in the card's first half second)
    await card(first.page).getByRole('button', { name: 'Play here' }).click();
    await expect(first.page.locator(G.going)).toBeVisible();
    await expect.poll(() => G.same(first.page)).toBe(mine);
    await expect(card(second.page)).toContainText(MOVED);
    // OK leaves it where it is, and a reload doesn't take it back.
    await card(second.page).getByRole('button', { name: 'OK' }).click();
    await second.page.reload();
    await expect(second.page.locator('#setup, #setupScreen')).toBeVisible();
    await second.page.waitForTimeout(800);
    await expect(card(second.page)).toBeHidden();
    await expect(first.page.locator(G.going)).toBeVisible();
    await expect(card(first.page)).toBeHidden();

    // A device that was off when it happened hears it when it comes back (its page still has the old seat).
    const old = await first.page.evaluate(k => sessionStorage.getItem(k), `${G.key || G.game}.room`);
    const third = await signedIn(browser, as, `/${G.game}.html?${G.link || 'join'}=${code}`);
    await expect(third.page.locator(G.going)).toBeVisible();
    await expect(card(first.page)).toContainText(MOVED);
    await first.page.evaluate(([k, v]) => sessionStorage.setItem(k, v), [`${G.key || G.game}.room`, old]);
    // (The page takes a moment to come, so what the old one was still doing to the browser's history lands in the middle of
    // the reload. It used to add the card's step then, and the page that came stepped off one too many: out of the arcade.)
    const slow = async r => { const got = await r.fetch(); await new Promise(d => setTimeout(d, 250)); await r.fulfill({ response: got }); };
    await first.page.route(`**/${G.game}.html*`, slow);
    await first.page.reload();
    await first.page.unroute(`**/${G.game}.html*`, slow);
    await expect(card(first.page)).toContainText(MOVED);
    await expect(first.page.locator('.toast', { hasText: 'That game has ended.' })).toHaveCount(0);
    // Taken back once more, and the device that lost it is reloaded with the card still up: the address it was opened with
    // no longer names the room, so it doesn't take the seat again.
    await first.page.waitForTimeout(600);
    await card(first.page).getByRole('button', { name: 'Play here' }).click();
    await expect(first.page.locator(G.going)).toBeVisible();
    await expect(card(third.page)).toContainText(MOVED);
    await third.page.waitForTimeout(600);
    await third.page.reload();
    await expect(third.page.locator('#setup, #setupScreen')).toBeVisible();
    await third.page.waitForTimeout(800);
    expect(new URL(third.page.url()).search).toBe('');
    await expect(card(third.page)).toBeHidden();
    await expect(first.page.locator(G.going)).toBeVisible();
    await expect(card(first.page)).toBeHidden();
    // The other player never left, and only ever saw one of them.
    await expect(other.page.locator(G.going)).toBeVisible();
    expect(first.problems.filter(p => !/answer 403|status of 403/.test(p))).toEqual([]);
    // (The next test that signs in as them starts clean.)
    await third.page.evaluate(async ([game, ref]) => {
      const h = { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() };
      await fetch('/api/continue/leave', { method: 'POST', headers: h, body: JSON.stringify({ game, ref }) });
    }, [G.game, code]);
    for (const d of [first, second, third, other]) await d.ctx.close();
  });
}
