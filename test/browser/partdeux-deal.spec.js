'use strict';

// Uh-Oh: Part Deux on a device that holds two players, in a room: the device misses the end of one game
// (its live updates were away) and next hears from the room in the middle of the following game. It has to
// start that game in nobody's hands, behind the hand-over card. The room counts its games (`deal` in every
// snapshot), which is how the page can tell; before that it still showed the hand of whoever was looking
// when the updates stopped.
//
// The lobby is hosted by a screen, the way a TV hosts one, through the same requests the TV's page sends.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

test('Uh-Oh: Part Deux: a device that missed a game\'s end starts the next game behind the hand-over card', async ({ page, request, baseURL }) => {
  test.skip(test.info().project.name !== 'phone', 'once is enough');
  test.setTimeout(120000);
  await quietFonts(page);
  const post = async (path, data) => {
    const r = await request.post('/api/partdeux' + path, { data });
    return { status: r.status(), body: await r.json().catch(() => ({})) };
  };
  const made = await post('/rooms', { name: 'TV', screen: true });
  expect(made.status).toBe(201);
  const code = made.body.code;
  const host = { playerId: made.body.playerId, token: made.body.token };

  // Pat joins from the link and adds Sam on the same device.
  await openPage(page, `/partdeux.html?join=${code}`);
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator('.pl-details [data-name]').fill('Pat');
  await page.locator('.pl-details [data-join]').click();
  await expect(page.locator('#seatBox')).toBeVisible();
  await page.locator('#seatName').fill('Sam');
  await page.locator('#seatAdd').click();
  await expect(page.locator('#lobbyPlayers')).toContainText('Sam');

  // The first game: Pat, in the first seat, has the first turn and takes the device.
  expect((await post(`/rooms/${code}/start`, host)).status).toBe(200);
  await expect(page.locator('#passCover')).toBeVisible();
  await expect(page.locator('#passTitle')).toContainText('Pat');
  await page.locator('#passReady').click();
  await expect(page.locator('#hand .card')).toHaveCount(7);
  const seat = await page.evaluate(() => JSON.parse(sessionStorage.getItem('pd.room')));
  const device = { playerId: seat.playerId, token: seat.token };

  // The device's live updates go away: new tries are answered the way a proxy answers for an arcade that's
  // restarting, and the stream it has is closed by opening more for the same seat than a seat may keep.
  let away = true;
  let tries = 0;
  await page.route(/\/api\/partdeux\/rooms\/[A-Z0-9]{4}\/events\?/, route => {
    if (!away) return route.continue();
    tries++;
    return route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>502 Bad Gateway</h1>' });
  });
  const stop = new AbortController();
  const streams = [];
  for (let i = 0; i < 4; i++) {
    streams.push(await fetch(`${baseURL}/api/partdeux/rooms/${code}/events?playerId=${device.playerId}&token=${device.token}`, { signal: stop.signal }));
  }
  await expect.poll(() => tries, { timeout: 15000 }).toBeGreaterThanOrEqual(1);
  stop.abort();
  for (const s of streams) await s.body.cancel().catch(() => null);

  // Meanwhile the game is played to its end for the device's two players, and the screen deals the next one.
  const look = async () => (await (await request.get(`/api/partdeux/rooms/${code}?playerId=${device.playerId}&token=${device.token}`)).json());
  const act = body => post(`/rooms/${code}/act`, { ...device, ...body });
  let snap = await look();
  expect(snap.deal).toBe(1);
  for (let i = 0; i < 4000 && snap.game.phase !== 'over'; i++) {
    const g = snap.game;
    const as = snap.as;
    const other = g.players.find(p => p.id !== as).id;
    // A lit card: a wild gets a color, and a Gift gives another card away (it can't be played as the last card).
    const lit = g.hand.filter(c => g.playable.includes(c.id) && !(c.kind === 'gift' && g.hand.length === 1));
    let done = false;
    if (lit.length) {
      const c = lit[0];
      if (g.hand.length === 2) await act({ as, action: 'uhoh' });
      const give = g.hand.find(x => x.id !== c.id);
      done = (await act({ as, action: 'play', cardId: c.id, color: 'red', giftCardId: give && give.id, target: other })).status === 200;
    }
    if (!done && (await act({ as, action: 'draw' })).status !== 200) await act({ as, action: 'pass' });
    snap = await look();
  }
  expect(snap.game.phase, 'the first game ended').toBe('over');
  expect((await post(`/rooms/${code}/start`, host)).status).toBe(200);
  snap = await look();
  expect(snap.deal).toBe(2);
  expect(snap.game.players.find(p => p.id === snap.game.turn).name).toBe('Pat');

  // The device heard none of that: it still shows the first game.
  await expect(page.locator('#turnLine')).not.toContainText('wins!');

  // The updates come back in the middle of the second game, on Pat's turn, and Pat was the last one looking.
  away = false;
  await expect(page.locator('#passCover')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#passTitle')).toContainText('Pat');
  await expect(page.locator('#hand > *')).toHaveCount(0);
  await page.locator('#passReady').click();
  await expect(page.locator('#hand .card')).toHaveCount(7);

  await post(`/rooms/${code}/leave`, host);
});
