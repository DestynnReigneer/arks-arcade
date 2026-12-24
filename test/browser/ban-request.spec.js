'use strict';

// Asking for a ban: the second time an adult host removes the same player, the card
// offers it; the player is kept out of every lobby until the admin answers on the
// admin page; and the player is told the answer, and when the ban is over.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, openPage, nextStep } = require('./helpers');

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
  // The same card in the games that have no Remove Player of their own.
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
