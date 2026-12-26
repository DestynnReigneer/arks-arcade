'use strict';

// Asking for a ban: the second time an adult host removes the same player, the card
// offers it; the player is kept out of every lobby until the admin answers on the
// admin page; and the player is told the answer, and when the ban is over.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, openPage, nextStep, settled, signOutTo, staying } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const shot = async (page, name) => {
  if (process.env.KICK_SHOTS) await page.screenshot({ path: path.join(process.env.KICK_SHOTS, `${test.info().project.name}-${name}.png`) });
};

test('an adult host asks for a ban the second time, the admin answers, and the player is told', async ({ browser }) => {
  test.slow();
  const phone = test.info().project.name === 'phone';
  // Each size has its own host and player, because both run against one arcade.
  const [as, host, sam] = phone ? ['kim', 'Kim', 'Sam'] : ['alex', 'Alex', 'Sid'];
  const ctxs = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext()]);
  const [hostPage, joiner, admin] = await Promise.all(ctxs.map(c => c.newPage()));
  const errors = [];
  for (const p of [hostPage, joiner, admin]) p.on('pageerror', e => errors.push(e.message));

  // The host signs in as an adult and makes a lobby.
  await quietFonts(hostPage);
  // This browser says who it is to the pretend sign-in service itself (a cookie only it holds), so it
  // can't take, or lose, another test's turn to sign in.
  await ctxs[0].addCookies([{ name: 'fake_as', value: as, url: `http://127.0.0.1:${PORT + 1}` }]);   // where the arcade sends the browser to sign in
  await hostPage.goto('/auth/signin?return=/partdeux.html');
  await hostPage.waitForURL(u => new URL(u).pathname === '/partdeux.html');
  const tut = hostPage.locator('.tut-x');
  if (await tut.isVisible().catch(() => false)) await tut.click();
  await hostPage.locator('#modeSeg [data-mode="host"]').click();
  await nextStep(hostPage);
  await hostPage.locator('#goBtn').click();
  await expect(hostPage.locator('#lobby')).toBeVisible();

  // A guest joins from the list.
  await quietFonts(joiner);
  await openPage(joiner, '/partdeux.html');
  await joiner.getByRole('button', { name: /Play as a guest/ }).click();
  await joiner.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(joiner.locator('.apf')).toBeHidden();
  // Straight to this lobby by its address, the way the home page's list opens one: another test (or an
  // earlier try of this one) can have a lobby under the same host's name.
  const code = await hostPage.evaluate(async () => {
    const d = await fetch('/api/partdeux/lobbies', { headers: { 'X-Profile-Token': ArcadeProfile.token() } }).then(r => r.json());
    return (d.lobbies.filter(l => l.mine).pop() || {}).code;
  });
  expect(code).toBeTruthy();
  const join = async () => {
    await openPage(joiner, `/partdeux.html?join=${code}`);
    await joiner.locator('.pl-details [data-name]').fill(sam);
    await joiner.locator('.pl-details [data-join]').click();
  };
  await join();
  await expect(joiner.locator('#lobby')).toBeVisible();

  // The first removal: no ban question.
  await hostPage.getByRole('button', { name: 'Remove Player' }).click();
  let card = hostPage.getByRole('dialog', { name: `Remove ${sam}?` });
  await expect(card).toBeVisible();
  await expect(card).not.toContainText('Ask the admin');
  await card.getByRole('radio', { name: 'Swearing' }).click();
  await card.getByLabel('Add a note for the admin').fill('swearing at everyone');
  await card.getByRole('button', { name: `Remove ${sam}` }).click();
  await expect(card).toBeHidden();
  const told = joiner.getByRole('dialog', { name: `${host} removed you from the lobby for swearing.` });
  await expect(told).toContainText('You can join again.');
  await told.getByRole('button', { name: 'OK' }).click();
  await join();
  await expect(joiner.locator('#lobby')).toBeVisible();

  // The second: the host is reminded, and can ask the admin for a ban.
  await hostPage.getByRole('button', { name: 'Remove Player' }).click();
  card = hostPage.getByRole('dialog', { name: `Remove ${sam} again?` });
  await expect(card).toBeVisible();
  await expect(card).toContainText(new RegExp(`You removed ${sam} (a moment|1 minute) ago for swearing\\.`));
  const pick = card.getByRole('radiogroup', { name: `Ask the admin to ban ${sam}?` });
  await expect(pick.getByRole('radio', { name: 'No' })).toHaveAttribute('aria-checked', 'true');
  await expect(card).toContainText(`${sam} can join again.`);
  await pick.getByRole('radio', { name: 'Yes' }).click();
  await expect(card).toContainText(`${sam} stays out of every lobby until the admin decides. The admin chooses how long the ban lasts.`);
  await expect(card.getByText(`${sam} can join again.`)).toBeHidden();
  await card.getByRole('radio', { name: 'Swearing' }).click();
  await card.getByLabel('Add a note for the admin').fill('still swearing at everyone');
  await shot(hostPage, 'host-again-card');
  await card.getByRole('button', { name: 'Remove and ask for a ban' }).click();
  const sent = hostPage.getByRole('dialog', { name: 'The admin will review the ban.' });
  await expect(sent).toContainText(`${sam} stays out of every lobby until then. You'll find the answer under Players you removed, in your menu.`);
  await shot(hostPage, 'host-asked');
  await sent.getByRole('button', { name: 'OK' }).click();

  // The player's card, and the lobby they can't get back into.
  const waiting = joiner.getByRole('dialog', { name: `${host} removed you from the lobby for swearing, and asked the admin to ban you.` });
  await expect(waiting).toContainText('You\'re banned from every lobby until the admin reviews the ban. You can still play on your own. I\'ll let you know what the admin decides.');
  await shot(joiner, 'player-waiting');
  await waiting.getByRole('button', { name: 'OK' }).click();
  // Trying to get back in gets a card with OK, never the page's own red line.
  await join();
  const refused = joiner.getByRole('dialog', { name: 'You\'re banned from every lobby until the admin reviews the ban.' });
  await expect(refused).toBeVisible();
  await shot(joiner, 'player-refused');
  await refused.getByRole('button', { name: 'OK' }).click();
  await expect(joiner.locator('.pl-details [data-msg]')).toHaveText('');
  await expect(joiner.locator('#lobby')).toBeHidden();
  // The same card in the word games.
  for (const page of ['/rambler.html', '/scuffle.html', '/crisscross.html']) {
    await openPage(joiner, page);
    await joiner.evaluate(() => { ArcadeRemoval.mayEnter(); });
    const there = joiner.getByRole('dialog', { name: 'You\'re banned from every lobby until the admin reviews the ban.' });
    await expect(there, page).toBeVisible();
    await there.getByRole('button', { name: 'OK' }).click();
  }
  // Shuffle Scuffle for real: Create a game lobby gets the card and makes no lobby.
  await openPage(joiner, '/scuffle.html');
  await joiner.locator('#modeSeg [data-mode="host"]').click();
  await joiner.locator('#goBtn').click();
  const scuffled = joiner.getByRole('dialog', { name: 'You\'re banned from every lobby until the admin reviews the ban.' });
  await expect(scuffled).toBeVisible();
  await scuffled.getByRole('button', { name: 'OK' }).click();
  await expect(joiner.locator('#lobby')).toBeHidden();

  // The host's own list says the admin hasn't answered.
  await hostPage.evaluate(() => { ArcadeProfile.open(); });
  await hostPage.getByRole('button', { name: /Players you removed/ }).click();
  const mine = hostPage.getByRole('dialog', { name: 'Players you removed' });
  await expect(mine).toContainText(`You removed ${sam} from the Uh-Oh: Part Deux lobby and asked for a ban.`);
  await expect(mine).toContainText('The admin hasn\'t answered yet.');
  await shot(hostPage, 'players-you-removed-waiting');
  await mine.getByRole('button', { name: 'Close' }).click();

  // The admin's page: the ban waiting, 5 minutes picked, then banned for 1 hour.
  expect((await admin.request.post('/api/admin/login', { data: { password: 'browser-test-admin' } })).ok()).toBe(true);
  await quietFonts(admin);
  await openPage(admin, '/admin.html');
  // (.last(): an earlier try of this test can have left one of its own.)
  const wait = admin.locator('.arm-wait', { hasText: `${host} asked to ban ${sam}` }).last();
  await expect(admin.getByRole('heading', { name: 'Bans waiting for your review' })).toBeVisible();
  await expect(wait).toContainText('From the Uh-Oh: Part Deux lobby,');
  await expect(wait).toContainText(`${host} removed ${sam} 2 times today, this time for swearing.`);
  await expect(wait).toContainText('Note: "still swearing at everyone"');
  const lengths = wait.getByRole('radiogroup', { name: 'How long?' });
  await expect(lengths.getByRole('radio')).toHaveText(['5 minutes', '1 hour', 'The rest of today', '1 week', 'Until I end it']);
  await expect(lengths.getByRole('radio', { name: '5 minutes' })).toHaveAttribute('aria-checked', 'true');
  await wait.scrollIntoViewIfNeeded();
  await shot(admin, 'admin-waiting');
  await lengths.getByRole('radio', { name: '1 hour' }).click();
  await wait.getByRole('button', { name: `Ban ${sam}` }).click();
  const active = admin.locator('.arm-table tr', { hasText: sam }).last();
  await expect(active).toContainText(`Swearing. ${host} asked for the ban on`);
  await expect(active).toContainText(/In (60|59) minutes/);
  await expect(admin.locator('.arm-log')).toContainText(`You banned ${sam} for 1 hour. ${host} asked for it.`);
  await expect(admin.locator('.arm-log')).toContainText(`${host} removed ${sam} from the Uh-Oh: Part Deux lobby and asked for a ban.`);
  await active.scrollIntoViewIfNeeded();
  await shot(admin, 'admin-active-and-log');
  // At a phone's width the table scrolls sideways inside its box, and the button stays on one line.
  const end = await active.getByRole('button', { name: 'End the ban now' }).boundingBox();
  expect(end.height).toBeLessThanOrEqual(48);
  expect(await admin.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  // Where the table is wider than its box, its right edge fades and an arrow says to swipe (and no scroll bar shows).
  if (phone) {
    await expect(admin.locator('.arm-swipe')).toHaveClass(/more/);
    await expect(admin.locator('.arm-swipe-hint')).toBeVisible();
    await admin.locator('.arm-tablewrap').evaluate(el => { el.scrollLeft = el.scrollWidth; });
    await expect(admin.locator('.arm-swipe')).not.toHaveClass(/more/);
    await admin.locator('.arm-tablewrap').evaluate(el => { el.scrollLeft = 0; });
  }

  // The player is told, and still can't join.
  await joiner.reload();
  const banned = joiner.getByRole('dialog', { name: 'The admin banned you from every lobby for 1 hour, for swearing.' });
  await expect(banned).toContainText('You can still play on your own.');
  await shot(joiner, 'player-banned');
  await banned.getByRole('button', { name: 'OK' }).click();
  await join();
  const still = joiner.getByRole('dialog', { name: /^You're banned from every lobby for (60|59|58) more minutes\.$/ });
  await expect(still).toBeVisible();
  await shot(joiner, 'player-refused-banned');
  await still.getByRole('button', { name: 'OK' }).click();

  // The admin ends it, and the player is told they can join again.
  await active.getByRole('button', { name: 'End the ban now' }).click();
  await expect(admin.locator('.arm-log')).toContainText(`You ended ${sam}'s ban early.`);
  await shot(admin, 'admin-ended-early');
  await hostPage.evaluate(() => { ArcadeRemoval.hosted(); });
  const after = hostPage.getByRole('dialog', { name: 'Players you removed' });
  await expect(after).toContainText(`The admin banned ${sam} for 1 hour.`);
  await expect(after).toContainText('The admin ended the ban early.');
  await shot(hostPage, 'players-you-removed-ended');
  await after.getByRole('button', { name: 'Close' }).click();
  await joiner.reload();
  const free = joiner.getByRole('dialog', { name: 'Your ban is over, you can join lobbies again.' });
  await expect(free).toBeVisible();
  await shot(joiner, 'player-free');
  await free.getByRole('button', { name: 'OK' }).click();
  await join();
  await expect(joiner.locator('#lobby')).toBeVisible();

  // The host asked about this player today already: the next removal says so where the question was.
  await hostPage.getByRole('button', { name: 'Remove Player' }).click();
  const third = hostPage.getByRole('dialog', { name: `Remove ${sam} again?` });
  await expect(third).toContainText(`You already asked the admin about ${sam} today.`);
  // It's in the part of the card that stays at the bottom, so it's in sight without scrolling.
  await expect(third.locator('.arm-foot')).toContainText(`You already asked the admin about ${sam} today.`);
  await expect(third.getByText(`You already asked the admin about ${sam} today.`)).toBeInViewport({ ratio: 1 });
  await expect(third.getByRole('radiogroup', { name: `Ask the admin to ban ${sam}?` })).toHaveCount(0);
  await shot(hostPage, 'host-already-asked');
  await third.getByRole('button', { name: 'Cancel' }).click();

  // The admin deletes the removal the ban came from: the host's list keeps the ban's answer.
  const log = await (await admin.request.get('/api/removals/admin/log')).json();
  const asked = log.removals.find(x => x.asked && x.player === sam && x.host === host);
  expect((await admin.request.post(`/api/removals/admin/${asked.id}/delete`, { data: {}, headers: { Origin: new URL(admin.url()).origin } })).ok()).toBe(true);
  await hostPage.evaluate(() => { ArcadeRemoval.hosted(); });
  const keptList = hostPage.getByRole('dialog', { name: 'Players you removed' });
  await expect(keptList).toContainText(`You removed ${sam} from the Uh-Oh: Part Deux lobby and asked for a ban.`);
  await expect(keptList).toContainText(`The admin banned ${sam} for 1 hour.`);
  await expect(keptList).toContainText('The admin ended the ban early.');
  await shot(hostPage, 'players-you-removed-after-delete');
  await keptList.getByRole('button', { name: 'Close' }).click();

  expect(errors, 'page errors').toEqual([]);
  await Promise.all(ctxs.map(c => c.close()));
});

const fake = (p, body) => fetch(`http://localhost:${PORT + 1}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
// Signed in on a browser of its own, as one of the pretend sign-in service's people.
async function signIn(ctx, page, as, where) {
  await quietFonts(page);
  await ctx.addCookies([{ name: 'fake_as', value: as, url: `http://127.0.0.1:${PORT + 1}` }]);
  await page.goto('/auth/signin?return=' + encodeURIComponent(where));
  await page.waitForURL(u => new URL(u).pathname === where);
  const tut = page.locator('.tut-x');
  if (await tut.isVisible().catch(() => false)) await tut.click();
}

test('from the host asking for a ban to the admin\'s notification, the admin page and the answer; and the player leaves the other lobby they were in', async ({ browser }) => {
  test.slow();
  const phone = test.info().project.name === 'phone';
  const [as, host, name] = phone ? ['kim', 'Kim', 'Zoe'] : ['alex', 'Alex', 'Zack'];
  const ctxs = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext()]);
  const [hostPage, player, adminPage] = await Promise.all(ctxs.map(c => c.newPage()));
  const errors = [];
  for (const p of [hostPage, player, adminPage]) p.on('pageerror', e => errors.push(e.message));

  // The admin has the arcade open at home, signed in, with nothing new.
  await fake('/test/bell', { clear: true, as: 'sam', items: [] });
  await signIn(ctxs[2], adminPage, 'sam', '/');
  await signIn(ctxs[0], hostPage, as, '/partdeux.html');

  // The player, a guest, waits in a Shuffle Scuffle lobby on this page, and joins the host's lobby in another tab.
  await quietFonts(player);
  await openPage(player, '/scuffle.html');
  await player.getByRole('button', { name: /Play as a guest/ }).click();
  await player.getByRole('button', { name: 'Play', exact: true }).click();
  // (The card closes once the choice is kept. A page opened before that opens with the question again.)
  await expect(player.locator('.apf')).toBeHidden();
  const post = async (page, path, body) => (await page.evaluate(async ([p, b]) => {
    const t = ArcadeProfile.token();
    const res = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { 'X-Profile-Token': t } : {}) }, body: JSON.stringify(b) });
    return res.json();
  }, [path, body]));
  const other = await post(adminPage, '/api/scuffle/rooms', { name: 'x', settings: {} });
  await openPage(player, `/scuffle.html?join=${other.code}`);
  await player.locator('#joinName').fill(name);
  await player.locator('#joinBtn').click();
  await expect(player.locator('#lobby')).toBeVisible();

  // The host makes a lobby, and removes them twice. The first is quick; the second is the card, with the ban.
  await hostPage.locator('#modeSeg [data-mode="host"]').click();
  await nextStep(hostPage);
  await hostPage.locator('#goBtn').click();
  await expect(hostPage.locator('#lobby')).toBeVisible();
  const code = await hostPage.evaluate(async () => {
    const d = await fetch('/api/partdeux/lobbies', { headers: { 'X-Profile-Token': ArcadeProfile.token() } }).then(r => r.json());
    return d.lobbies.filter(l => l.mine).pop().code;
  });
  for (const ban of [false, true]) {
    await post(player, `/api/partdeux/rooms/${code}/join`, { name });
    await hostPage.getByRole('button', { name: 'Remove Player' }).click();
    const card = hostPage.getByRole('dialog', { name: ban ? `Remove ${name} again?` : `Remove ${name}?` });
    await card.getByRole('radio', { name: 'Cheating' }).click();
    await card.getByLabel('Add a note for the admin').fill('looks things up');
    if (ban) await card.getByRole('radiogroup', { name: `Ask the admin to ban ${name}?` }).getByRole('radio', { name: 'Yes' }).click();
    else await expect(player.locator('#lobby')).toBeVisible();
    await card.getByRole('button', { name: ban ? 'Remove and ask for a ban' : `Remove ${name}` }).click();
    await expect(card).toBeHidden();
    // (Nothing about the first removal waits for them, so the page in the other lobby only has the ban to tell about.)
    if (!ban) await player.evaluate(async () => { const d = await (await fetch('/api/removals/news')).json(); for (const r of d.removals) await fetch(`/api/removals/${r.id}/seen`, { method: 'POST' }); });
  }

  // The player is out of the other lobby at once, and reads why.
  const why = player.getByRole('dialog', { name: `${host} removed you from the lobby for cheating, and asked the admin to ban you.` });
  await expect(why).toBeVisible();
  await expect(player.locator('#lobby')).toBeHidden();
  await expect(player.locator('#setup')).toBeVisible();
  await shot(player, 'other-lobby-banned');
  await why.getByRole('button', { name: 'OK' }).click();

  // The admin's notification: the line in the menu's list, and tapping it opens the ban. (The dot on the menu can take
  // up to a minute, because pages ask how many are new that often. bell.spec.js checks it.)
  await adminPage.locator('.ah-waffle').click();
  await adminPage.locator('.ah-menu [data-key="bell"]').click();
  const line = adminPage.locator('.nc-item', { hasText: `${host} asked to ban ${name} from the Uh-Oh: Part Deux lobby. ${name} stays out of every lobby until you decide.` });
  await expect(line).toHaveCount(1);
  await expect(line).toContainText('For the admins');
  await settled(adminPage);
  await shot(adminPage, 'admin-bell');
  await line.click();
  await adminPage.waitForURL(u => new URL(u).pathname === '/admin.html' && new URL(u).hash === '#bans');
  const wait = adminPage.locator('.arm-wait', { hasText: `${host} asked to ban ${name}` }).last();
  await expect(wait).toBeInViewport();
  await shot(adminPage, 'admin-from-bell');
  await wait.getByRole('button', { name: `Ban ${name}` }).click();
  await expect(adminPage.locator('.arm-log')).toContainText(`You banned ${name} for 5 minutes. ${host} asked for it.`);
  await player.reload();
  await expect(player.getByRole('dialog', { name: 'The admin banned you from every lobby for 5 minutes, for cheating.' })).toBeVisible();

  expect(errors, 'page errors').toEqual([]);
  await Promise.all(ctxs.map(c => c.close()));
});

test('a banned person who signs out can\'t come back as a guest, and is told what a guest there can do', async ({ browser }) => {
  test.skip(test.info().project.name !== 'phone', 'the sizes are set here, so one project is enough');
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await signIn(ctx, page, 'alex', '/scuffle.html');
  // A host asks for the ban from another device.
  const kimCtx = await browser.newContext(), kim = await kimCtx.newPage();
  await signIn(kimCtx, kim, 'kim', '/scuffle.html');
  const api = (p, path, body) => p.evaluate(async ([u, b]) => (await fetch(u, { method: b ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() || '' }, body: b ? JSON.stringify(b) : undefined })).json(), [path, body]);
  const room = await api(kim, '/api/trivia/rooms', { settings: {} });
  let done;
  for (const ban of [false, true]) {
    const s = await api(page, `/api/trivia/rooms/${room.code}/join`, {});
    done = await api(kim, '/api/removals', { game: 'trivia', code: room.code, playerId: room.playerId, token: room.token, seat: s.playerId, reason: 'rude', note: 'a test', ban });
  }
  expect(done.asked).toBe(true);

  await signOutTo(page, '/scuffle.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  await page.locator('#modeSeg [data-mode="host"]').click();
  await nextStep(page);
  await page.locator('#goBtn').click();
  const card = page.getByRole('dialog', { name: /^Guests can't join or create lobbies on this device for (60|59) more minutes\. Sign in to use one now, or play on your own\.$/ });
  await expect(card).toBeVisible();
  for (const [w, h] of [[320, 568], [568, 320], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(200);
    await expect(card.getByRole('button', { name: 'OK' })).toBeInViewport({ ratio: 1 });
    await expect(card.getByRole('button', { name: 'Sign in with ARKS ID' })).toBeInViewport({ ratio: 1 });
    await shot(page, `guest-wait-${w}x${h}`);
  }
  await card.getByRole('button', { name: 'OK' }).click();
  await expect(page.locator('#lobby')).toBeHidden();
  // The way in is on the card, on every page with a lobby, and it comes back to that page.
  const asked = [];
  await page.route('**/auth/signin**', route => { asked.push(new URL(route.request().url()).searchParams.get('return')); return route.fulfill({ status: 204 }); });
  const pages = ['rambler', 'chess', 'trivia', 'partdeux', 'daredevil', 'spinsolve', 'crisscross', 'scuffle'].map(g => `/${g}.html?join=ABCD`);
  for (const where of pages) {
    await page.goto(where);
    await staying(page);
    await page.evaluate(() => { ArcadeRemoval.mayEnter(); });
    await card.getByRole('button', { name: 'Sign in with ARKS ID' }).click();
    await expect.poll(() => asked.length).toBe(pages.indexOf(where) + 1);
  }
  // (Spin & Solve takes a lobby's code off its own address once it has read it.)
  expect(asked).toEqual(pages.map(p => (p.startsWith('/spinsolve') ? '/spinsolve.html' : p)));
  await page.unroute('**/auth/signin**');
  // The person who signs in there next isn't kept out. (The ban is ended after, so the other tests' Alex can join lobbies.)
  await ctx.addCookies([{ name: 'fake_as', value: 'kim', url: `http://127.0.0.1:${PORT + 1}` }]);
  await page.goto('/scuffle.html');
  await staying(page);
  await page.evaluate(() => { ArcadeRemoval.mayEnter(); });
  await card.getByRole('button', { name: 'Sign in with ARKS ID' }).click();
  await expect.poll(() => page.evaluate(() => (ArcadeProfile.get() || {}).name).catch(() => '')).toBe('Kim');
  expect(new URL(page.url()).pathname).toBe('/scuffle.html');
  expect((await api(page, '/api/removals/banned')).banned).toBe(false);
  const admin = await browser.newContext();
  await admin.request.post('/api/admin/login', { data: { password: 'browser-test-admin' } });
  const w = (await (await admin.request.get('/api/removals/admin/bans')).json()).waiting.find(x => x.id === done.id);
  await admin.request.post(`/api/removals/admin/bans/${w.ban}/decide`, { data: { ban: false }, headers: { Origin: `http://localhost:${PORT}` } });
  // Alex reads what's waiting for them, so the other tests' pages don't open with it.
  await signIn(ctx, page, 'alex', '/scuffle.html');
  const news = await api(page, '/api/removals/news');
  for (const r of news.removals) await api(page, `/api/removals/${r.id}/seen`, {});
  for (const a of news.answers) await api(page, `/api/removals/bans/${a.id}/told`, {});
  for (const c of [ctx, kimCtx, admin]) await c.close();
});
