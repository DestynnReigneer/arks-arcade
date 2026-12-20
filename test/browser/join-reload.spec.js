'use strict';

// A device that joined a game through its link (page.html?join=CODE, what the TV's QR code opens) and
// reloads the page partway through goes straight back to its seat. The join card used to come back over
// the game, because the page read the link before it looked for the seat it had saved.
//
// The lobby here is hosted by a screen, the way a TV hosts one: the test makes it and starts it with the
// same requests the TV's page sends, so no TV has to be set up.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const GAMES = [
  { title: 'Uh-Oh: Part Deux', page: '/partdeux.html', api: '/api/partdeux', card: '.pl-details', name: '.pl-details [data-name]', join: '.pl-details [data-join]', game: '#game', second: true },
  { title: 'Dare Devil', page: '/daredevil.html', api: '/api/daredevil', card: '.pl-details', name: '.pl-details [data-name]', join: '.pl-details [data-join]', game: '#game', second: true },
  { title: 'Shuffle Scuffle', page: '/scuffle.html', api: '/api/scuffle', card: '#detailsView', name: '#joinName', join: '#joinBtn', game: '#play' },
  { title: 'Know-It-All', page: '/trivia.html', api: '/api/trivia', card: '#detailsView', name: '#joinName', join: '#joinBtn', game: '#play' }
];

// Reloads, and waits until the page has had its chance to ask for the list of lobbies (which is what
// the join card is drawn from) and to draw what came back.
async function reload(page) {
  const asked = page.waitForResponse(r => /\/lobbies(\?|$)/.test(r.url()), { timeout: 4000 }).catch(() => null);
  await page.reload();
  const answer = await asked;
  if (answer) await answer.finished().catch(() => null);
  await page.evaluate(() => new Promise(done => setTimeout(done, 100)));
}

for (const g of GAMES) {
  test(`${g.title}: a device that joined by link and reloads goes back to its game, with no join card`, async ({ page, request }) => {
    test.setTimeout(60000);
    await quietFonts(page);
    const problems = watchProblems(page);
    const post = async (path, data) => {
      const r = await request.post(g.api + path, { data });
      return { status: r.status(), body: await r.json().catch(() => ({})) };
    };

    // The screen's lobby.
    const made = await post('/rooms', { name: 'TV', screen: true });
    expect(made.status).toBe(201);
    const { code, playerId, token } = made.body;
    const host = { playerId, token };

    // The device opens the link, picks guest play and joins from the card.
    await openPage(page, `${g.page}?join=${code}`);
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.apf')).toBeHidden();
    const close = page.locator('.tut-x');
    if (await close.isVisible().catch(() => false)) await close.click();
    await expect(page.locator(g.card)).toBeVisible();
    await page.locator(g.name).fill('Pat');
    await page.locator(g.join).click();
    await expect(page.locator('#lobby')).toBeVisible();
    await expect(page.locator(g.card)).toBeHidden();

    // Reloading in the lobby: still in the lobby, and no card asking to join it again.
    await reload(page);
    await expect(page.locator('#lobby')).toBeVisible();
    await expect(page.locator(g.card)).toBeHidden();

    // The card games need two players: the second one joins from somewhere else.
    let sam = null;
    if (g.second) {
      const j = await post(`/rooms/${code}/join`, { name: 'Sam' });
      expect(j.status).toBe(201);
      sam = { playerId: j.body.playerId, token: j.body.token };
    }
    expect((await post(`/rooms/${code}/start`, host)).status).toBe(200);
    await expect(page.locator(g.game)).toBeVisible();

    // Reloading in the middle of the game.
    await reload(page);
    await expect(page.locator(g.game)).toBeVisible();
    await expect(page.locator(g.card)).toBeHidden();
    await expect(page.locator('#setup')).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`join=${code}`));

    // And the game can be played from there.
    if (g.title === 'Uh-Oh: Part Deux') {
      await expect(page.locator('#hand .card')).toHaveCount(7);
      if (!/YOUR TURN/.test(await page.locator('#turnLine').textContent())) {
        // Sam draws, and keeps the card if it could have been played.
        expect((await post(`/rooms/${code}/act`, { ...sam, action: 'draw' })).status).toBe(200);
        await post(`/rooms/${code}/act`, { ...sam, action: 'pass' });
      }
      await expect(page.locator('#turnLine')).toContainText('YOUR TURN');
      await page.locator('#drawBtn').click();
      await expect(page.locator('#hand .card')).toHaveCount(8);
    } else if (g.title === 'Dare Devil') {
      await expect(page.locator('#turnLine')).not.toBeEmpty();
      if (await page.locator('#deckBtn').isEnabled()) {
        // The deck bobs up and down to say "draw me", so it never holds still for a click.
        await page.locator('#deckBtn').click({ force: true });
        await expect(page.locator('#dareCard')).toBeVisible();
      } else {
        expect((await post(`/rooms/${code}/act`, { ...sam, action: 'draw' })).status).toBe(200);
        await expect(page.locator('#dareCard')).toBeVisible();
      }
    } else if (g.title === 'Shuffle Scuffle') {
      await expect(page.locator('#tiles .sc-tile').first()).toBeVisible();
      await page.locator('#tiles .sc-tile:not(.used)').first().click();
      await expect(page.locator('#tiles .sc-tile.used')).toHaveCount(1);
    } else {
      await expect(page.locator('#qText')).not.toBeEmpty();
      await expect(page.locator('#answers button').first()).toBeVisible();
    }

    // Ending the game here keeps the next test's list of lobbies short.
    await post(`/rooms/${code}/leave`, host);
    // The pass above is turned down when the drawn card ended the turn by itself; that's Sam's, not this page's.
    expect(problems, problems.join('\n')).toEqual([]);
  });
}
