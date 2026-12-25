'use strict';

// Chess with each player on their own phone: a guest creates a lobby, a second
// phone finds it in List Hosted Games, opens its details and joins, they chat (the
// family filter stars out a swear), the joiner sees the host's setting but no host
// buttons and taps Ready, and only then can the host start.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

async function asGuest(page, path) {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, path);
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  return problems;
}

test('Chess: creating a lobby, finding it, Ready, the chat and starting', async ({ browser }) => {
  const hostCtx = await browser.newContext();
  const joinCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const joiner = await joinCtx.newPage();

  const hostProblems = await asGuest(host, '/chess.html');
  await expect(host.locator('#setup h2')).toHaveText('Choose game mode');
  await host.locator('#modeSeg [data-mode="host"]').click();
  await expect(host.locator('#create h2')).toHaveText('Your game\'s settings');
  // Nothing asks who can join: a lobby is open to anyone at the arcade, and nobody is picked.
  await expect(host.locator('#whoSeg')).toHaveCount(0);
  await expect(host.locator('#create')).not.toContainText('Who can join');
  await host.locator('#hostName').fill('Sam');
  await host.locator('#createBtn').click();
  await expect(host.locator('#lobbyTitle')).toHaveText('Your Chess lobby');
  // The color is asked once, in the lobby.
  await host.locator('#lobbyColorSeg [data-color="b"]').click();
  await expect(host.locator('#lobbyColorSeg [data-color="b"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(host.locator('#lobbyCount')).toHaveText('1 of 2 players');
  await expect(host.locator('#lobbySeats .lb-open')).toBeVisible();
  await expect(host.locator('#lobbyStart')).toBeDisabled();
  await expect(host.locator('#lobbyStart')).toHaveText('Waiting on players to join...');

  // The second phone finds it in the list and opens its details.
  const joinProblems = await asGuest(joiner, '/chess.html');
  await joiner.locator('#modeSeg [data-mode="find"]').click();
  const row = joiner.locator('#lobbyRows .lb-row', { hasText: 'Sam\'s lobby' });
  await expect(row).toBeVisible();
  await expect(row).toContainText('1/2');
  await row.click();
  await expect(joiner.locator('#detailsTitle')).toHaveText('Sam\'s Chess lobby');
  await expect(joiner.locator('#dYou')).toHaveText('White (Sam chose Black)');
  await expect(joiner.locator('#dStatus')).toHaveText('Waiting for players');
  await joiner.locator('#joinName').fill('Milo');
  await joiner.locator('#joinBtn').click();
  await expect(joiner.locator('#lobbyGuest')).toBeVisible();
  await expect(joiner.locator('#lobbyHost')).toBeHidden();
  await expect(joiner.locator('#lobbyTitle')).toHaveText('Sam\'s Chess lobby');
  await expect(joiner.locator('#lobbySettings')).toContainText('You play White.');

  // Milo is in but not ready, so the host still can't start.
  await expect(host.locator('#lobbySeats')).toContainText('Milo');
  await expect(host.locator('#lobbySeats')).toContainText('NOT READY');
  await expect(host.locator('#lobbyStart')).toBeDisabled();
  await expect(host.locator('#lobbyStart')).toHaveText('Waiting on players to be ready...');

  // The chat, both ways, with the family filter.
  await joiner.locator('#lobbyChat input').fill('well shit, good luck');
  await joiner.locator('#lobbyChat input').press('Enter');
  await expect(host.locator('#lobbyChat .lb-line').last()).toHaveText('Milo well s***, good luck');
  await host.locator('#lobbyChat .lb-quick button', { hasText: 'GG' }).click();
  await expect(joiner.locator('#lobbyChat .lb-line').last()).toHaveText('Sam GG');

  // Holding a message: the host gets Mute and Remove Player for whoever sent it, as on their
  // seat; everyone gets Copy message.
  await host.locator('#lobbyChat .lb-line', { hasText: 'Milo' }).last().click({ button: 'right' });
  const hostMenu = host.locator('.lp-card');
  await expect(hostMenu).toContainText('Milo: well s***, good luck');
  for (const name of ['Copy message', 'Mute', 'Remove Player']) await expect(hostMenu.getByRole('menuitem', { name: new RegExp(name) })).toBeVisible();
  await hostMenu.getByRole('button', { name: 'Cancel', exact: true }).click();
  await joiner.locator('#lobbyChat .lb-line', { hasText: 'GG' }).last().click({ button: 'right' });
  const joinMenu = joiner.locator('.lp-card');
  await expect(joinMenu.getByRole('menuitem', { name: /Copy message/ })).toBeVisible();
  await expect(joinMenu.getByRole('menuitem', { name: /Mute|Remove/ })).toHaveCount(0);
  await joinMenu.getByRole('button', { name: 'Cancel', exact: true }).click();
  // The host can hold Milo's seat for the same two.
  await host.locator('#lobbySeats .lb-seat', { hasText: 'Milo' }).click({ button: 'right' });
  await expect(hostMenu.getByRole('menuitem', { name: /Mute/ })).toBeVisible();
  await expect(hostMenu.getByRole('menuitem', { name: /Remove Player/ })).toBeVisible();
  await hostMenu.getByRole('button', { name: 'Cancel', exact: true }).click();

  // The emoji picker: every standard emoji in groups; tapping one types it.
  await joiner.locator('#lobbyChat .lb-emo-btn').click();
  await expect(joiner.locator('#lobbyChat .lb-emo-grid button').first()).toBeVisible();
  expect(await joiner.locator('#lobbyChat .lb-emo-tabs button').count()).toBeGreaterThanOrEqual(6);
  await joiner.locator('#lobbyChat .lb-emo-tabs button[data-id="food"]').click();
  // Big enough for a finger, 44 pixels each way.
  for (const what of ['tabs', 'grid']) {
    const box = await joiner.locator(`#lobbyChat .lb-emo-${what} button`).first().boundingBox();
    expect(Math.min(box.width, box.height), what).toBeGreaterThanOrEqual(43.9);
  }
  await joiner.locator('#lobbyChat .lb-emo-grid button', { hasText: '🍕' }).click();
  await joiner.locator('#lobbyChat input').press('Enter');
  await expect(host.locator('#lobbyChat .lb-line').last()).toHaveText('Milo 🍕');

  // Ready lights up the host's start button.
  await joiner.locator('#readyBtn').click();
  await expect(joiner.locator('#lobbyWait')).toHaveText('Waiting for Sam to start the game…');
  await expect(host.locator('#lobbyStart')).toBeEnabled();
  await expect(host.locator('#lobbyStart')).toHaveText('Players Ready, Start Game!');

  await host.locator('#lobbyStart').click();
  await expect(host.locator('#game')).toBeVisible();
  await expect(joiner.locator('#game')).toBeVisible();
  await expect(joiner.locator('#statusLine')).toHaveText('Your move');
  await expect(joiner.locator('#gameChat')).toContainText('The game started');

  expect(hostProblems, hostProblems.join('\n')).toEqual([]);
  expect(joinProblems, joinProblems.join('\n')).toEqual([]);
  await hostCtx.close();
  await joinCtx.close();
});

test('Chess: after the host closes the lobby, Start opens a game that can be played', async ({ browser }) => {
  const hostCtx = await browser.newContext();
  const joinCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const joiner = await joinCtx.newPage();
  await asGuest(host, '/chess.html');
  await host.locator('#modeSeg [data-mode="host"]').click();
  await host.locator('#hostName').fill('Robin');
  await host.locator('#createBtn').click();
  await expect(host.locator('#lobbyTitle')).toBeVisible();

  await asGuest(joiner, '/chess.html');
  await joiner.locator('#modeSeg [data-mode="find"]').click();
  await joiner.locator('#lobbyRows .lb-row', { hasText: 'Robin\'s lobby' }).click();
  await joiner.locator('#joinName').fill('Milo');
  await joiner.locator('#joinBtn').click();
  await expect(joiner.locator('#lobbyGuest')).toBeVisible();

  await host.locator('#lobbyLeave').click();
  await expect(joiner.locator('#setup')).toBeVisible();
  await joiner.locator('#goBtn').click();
  await expect(joiner.locator('#game')).toBeVisible();
  await expect(joiner.locator('#statusLine')).toHaveText('Your move');
  // The pawn in front of the king takes two steps.
  const squares = joiner.locator('#board .sq');
  const pawn = squares.nth(52), there = squares.nth(36);
  await expect(there.locator('.pc')).toHaveCount(0);
  await pawn.click();
  await there.click();
  await expect(pawn.locator('.pc')).toHaveCount(0);
  await expect(there.locator('.pc')).toHaveCount(1);
  await hostCtx.close();
  await joinCtx.close();
});
