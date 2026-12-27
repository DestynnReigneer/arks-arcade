'use strict';

// The trophy page: the trophy on the home page opens it, every game has a
// card, a board opens to show its scores (adult boards too, with no PIN),
// the filters work, and daily games switch between Overall and Today.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage, chooser } = require('./helpers');

test.beforeEach(async ({ page }) => { await quietFonts(page); });

async function asGuest(page) {
  const pick = chooser(page);
  // Who's playing? can open a moment after the page does, so give it time to show.
  if (await pick.waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false)) {
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(pick).toBeHidden();
  }
}

test('the trophy on the home page opens the trophy page', async ({ page }) => {
  await openPage(page, '/');
  await asGuest(page);
  await page.locator('#trophyLink').click();
  await page.waitForURL(/trophies\.html/);
  await expect(page.locator('h1')).toContainText('TROPHY');
});

// Won in a game, it's on the home page's trophy the next time that opens, straight from the leaderboards.
test('a 1st place someone takes shows on the home page\'s trophy', async ({ browser }) => {
  const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: 'fake_as', value: test.info().project.name === 'phone' ? 'kim' : 'alex', url: `http://127.0.0.1:${PORT + 1}` }]);
  const page = await ctx.newPage();
  await quietFonts(page);
  await page.goto('/auth/signin?return=/');
  await page.waitForFunction(() => typeof ArcadeProfile !== 'undefined' && !!ArcadeProfile.token());
  const gold = () => page.evaluate(async () => (await (await fetch('/api/trophies?summary=1', { headers: { 'X-Profile-Token': ArcadeProfile.token() } })).json()).gold);
  const was = await gold(), shown = n => (n ? String(n) : '');
  await expect(page.locator('#trophyN')).toHaveText(shown(was));
  // The best a word can score, on a level nobody else in these tests plays; the second to do it needs one more board.
  const difficulty = test.info().project.name === 'phone' ? 'ludicrous' : 'hard';
  const status = await page.evaluate(async d => (await fetch('/api/leaderboard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profileToken: ArcadeProfile.token(), themeId: 'classic', won: true, guesses: 1, hintsUsed: 0, word: 'strawberry', elapsedMs: 1, difficulty: d }) })).status, difficulty);
  expect(status).toBe(201);
  expect(await gold()).toBe(was + 1);
  await openPage(page, '/');
  await expect(page.locator('#trophyN')).toHaveText(shown(was + 1));
  const link = page.locator('#trophyLink');
  await expect(link).toHaveAccessibleName(`Trophy Room. You're in 1st place on ${was + 1} leaderboard${was ? 's' : ''}.`);
  // The Trophy Room counts the same way: one leaderboard, two leaderboards.
  for (const n of [1, 2]) {
    await page.route('**/api/trophies', async r => { const got = await r.fetch(), d = await got.json(); await r.fulfill({ response: got, json: { ...d, shelf: { ...d.shelf, gold: n, top3: n, on: n } } }); });
    await openPage(page, '/trophies.html');
    const s = n === 1 ? '' : 's';
    await expect(page.locator('#shelf .tr-stat .t')).toHaveText([`leaderboard${s} you're in 1st place on`, `leaderboard${s} you're top 3 on`, `leaderboard${s} you're on`]);
    await page.unroute('**/api/trophies');
  }
  await ctx.close();
});

test('Tower Defense\'s card shows its campaigns, and its maps six at a time', async ({ page }) => {
  await openPage(page, '/trophies.html');
  await asGuest(page);
  const card = page.locator('.tr-game[data-game="towers"]');
  await expect(card).toBeVisible();
  // Three campaigns and one group of six maps, not all 21 leaderboards in one list.
  await expect(card.locator('.tr-board')).toHaveCount(9);
  for (const id of ['campaign', 'campaign2', 'campaign3', 'snail', 'lava']) await expect(card.locator(`.tr-board[data-board="${id}"]`)).toBeVisible();
  const groups = card.locator('.tr-groups button');
  await expect(groups).toHaveText(['Maps 1-6', 'Maps 7-12', 'Maps 13-18']);
  await expect(groups.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await groups.nth(2).click();
  await expect(card.locator('.tr-board')).toHaveCount(9);
  await expect(card.locator('.tr-board[data-board="campaign"]')).toBeVisible();
  await expect(card.locator('.tr-board[data-board="snail"]')).toHaveCount(0);
  await expect(card.locator('.tr-groups button').nth(2)).toHaveAttribute('aria-pressed', 'true');
  // Every map is in exactly one group.
  const seen = new Set();
  for (let i = 0; i < 3; i++) {
    await card.locator('.tr-groups button').nth(i).click();
    for (const id of await card.locator('.tr-board').evaluateAll(rows => rows.map(r => r.dataset.board))) seen.add(id);
  }
  expect(seen.size).toBe(21);
});

test('every game has a card, and boards open, adult ones included', async ({ page }) => {
  await openPage(page, '/trophies.html');
  await asGuest(page);
  const games = page.locator('.tr-game');
  await expect(games.first()).toBeVisible();
  for (const id of ['crisscross', 'sudoku', 'tumbler', 'racer', 'snake', 'trivia']) await expect(page.locator(`.tr-game[data-game="${id}"]`)).toHaveCount(1);
  // A guest sees the boards but no shelf.
  await expect(page.locator('#guestNote')).toBeVisible();
  await expect(page.locator('#shelf')).toBeHidden();

  // Opening a board shows its table and a Play button for that game.
  const snake = page.locator('.tr-game[data-game="snake"] .tr-board').first();
  await snake.locator('button').click();
  await expect(snake.locator('.tr-table')).toBeVisible();
  await expect(snake.getByRole('link', { name: /Play Snake/ })).toHaveAttribute('href', 'snake.html');

  // Know-It-All's adult board opens like any other, with no PIN.
  const adult = page.locator('.tr-game[data-game="trivia"] .tr-board[data-board="adult"]');
  await adult.locator('button').click();
  await expect(adult.locator('.tr-table')).toBeVisible();

  // Nothing runs off the side of a phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('the filters pick games, and daily games switch to Today', async ({ page }) => {
  await openPage(page, '/trophies.html');
  await asGuest(page);
  await expect(page.locator('.tr-game').first()).toBeVisible();
  await page.getByRole('button', { name: 'Cabinet Games' }).click();
  await expect(page.locator('.tr-game[data-game="snake"]')).toHaveCount(0);
  await expect(page.locator('.tr-game[data-game="racer"]')).toHaveCount(1);
  // Only daily games have the switch.
  await expect(page.locator('.tr-game[data-game="racer"] .tr-seg')).toHaveCount(0);
  const tumbler = page.locator('.tr-game[data-game="tumbler"]');
  await tumbler.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(tumbler.getByRole('button', { name: 'Today', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'All Games' }).click();
  await expect(page.locator('.tr-game[data-game="snake"]')).toHaveCount(1);
});

test('a leaderboard\'s eight-digit score stays on one line on the narrowest phone', async ({ page, request }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here, so one project runs it.');
  expect((await request.post('/api/scores/sharks', { data: { name: 'Rowan', initials: 'ROW', score: 99999999, board: 'classic' } })).status()).toBe(201);
  await page.setViewportSize({ width: 320, height: 568 });
  await openPage(page, '/trophies.html');
  await asGuest(page);
  const line = page.locator('.tr-game[data-game="sharks"] .tr-board .bn small');
  await expect(line).toContainText('99,999,999');
  // (The page draws its cards again when it hears who's playing, so this is asked until it holds still.)
  const lines = () => line.evaluate(el => {
    const node = el.firstChild, at = node.data.indexOf('99,999,999'), range = document.createRange();
    range.setStart(node, at); range.setEnd(node, at + 10);
    return range.getClientRects().length;
  });
  await expect.poll(lines).toBe(1);
});

test('what a card says about you is on its own line when it doesn\'t fit beside the game\'s name', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them.');
  await page.addInitScript(() => localStorage.setItem('arcade.profile', JSON.stringify({ guest: true, name: 'Guest 7', avatar: 'shiba:2' })));
  // (Signed in, every game says something. A guest's cards are asked to say the same.)
  await page.route('**/api/trophies', async r => { const got = await r.fetch(), d = await got.json(); await r.fulfill({ response: got, json: { ...d, you: { id: 'x', name: 'Milo' }, shelf: { gold: 0, top3: 0, on: 0 } } }); });
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await openPage(page, '/trophies.html');
    await expect(page.locator('.tr-game .mine').first()).toHaveText('not on the leaderboard yet');
    const bad = await page.evaluate(() => [...document.querySelectorAll('.tr-game > header')].filter(h => {
      const t = h.querySelector('h2'), m = h.querySelector('.mine').getBoundingClientRect(), r = document.createRange();
      r.selectNodeContents(t);
      return new Set([...r.getClientRects()].map(b => Math.round(b.top))).size > 1 || m.right > h.getBoundingClientRect().right || t.scrollWidth > t.clientWidth + 1;
    }).map(h => h.textContent));
    expect(bad, `${width} wide`).toEqual([]);
  }
});
