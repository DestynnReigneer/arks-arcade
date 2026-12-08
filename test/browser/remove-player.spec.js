'use strict';

// Remove Player, with a reason: the host's card (a reason and a note are needed),
// the card the removed player gets, their chat log, and the host's own list.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage, nextStep } = require('./helpers');

// KICK_SHOTS=<folder> keeps pictures of the cards.
const shot = async (page, name) => {
  if (process.env.KICK_SHOTS) await page.screenshot({ path: path.join(process.env.KICK_SHOTS, `${test.info().project.name}-${name}.png`) });
};

async function asGuest(page, where) {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, where);
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  return problems;
}

test('Uh-Oh: Part Deux: the host removes a player with a reason, and the player is told why', async ({ browser }) => {
  const ctxs = await Promise.all([browser.newContext(), browser.newContext()]);
  const [host, joiner] = await Promise.all(ctxs.map(c => c.newPage()));
  const who = test.info().project.name === 'phone' ? 'Dana' : 'Dana2';

  const hostProblems = await asGuest(host, '/partdeux.html');
  await host.locator('#modeSeg [data-mode="host"]').click();
  await host.locator('#hostName').fill(who);
  await nextStep(host);
  await host.locator('#goBtn').click();
  await expect(host.locator('#lobby')).toBeVisible();

  const joinProblems = await asGuest(joiner, '/partdeux.html');
  await joiner.locator('#modeSeg [data-mode="join"]').click();
  await joiner.locator('#joinSetup .lb-row', { hasText: `${who}'s lobby` }).click();
  await joiner.locator('.pl-details [data-name]').fill('Sam');
  await joiner.locator('.pl-details [data-join]').click();
  await expect(joiner.locator('#lobby')).toBeVisible();
  await joiner.locator('.lb-chat input, .lb-chat textarea').first().fill('this game stinks');
  await joiner.locator('.lb-chat input, .lb-chat textarea').first().press('Enter');
  await expect(host.locator('#lobby')).toContainText('this game stinks');

  // The host's card: nothing goes without a reason and a note.
  await host.getByRole('button', { name: 'Remove Player' }).click();
  const card = host.getByRole('dialog', { name: 'Remove Sam?' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Sam can join again.');
  await expect(card).toContainText('The admin gets the lobby\'s chat log with this. Sam can see the chat log and your screenshot, but not your note.');
  await card.getByRole('button', { name: 'Remove Sam' }).click();
  await expect(card).toContainText('Choose a reason first.');
  await card.getByRole('radio', { name: 'Other' }).click();
  await expect(card.getByLabel('What happened?')).toBeVisible();
  await card.getByRole('button', { name: 'Remove Sam' }).click();
  await expect(card).toContainText('Say what happened first.');
  await card.getByRole('radio', { name: 'Swearing' }).click();
  await expect(card.getByLabel('What happened?')).toBeHidden();
  await card.getByRole('button', { name: 'Remove Sam' }).click();
  await expect(card).toContainText('Add a note for the admin first.');
  await shot(host, 'host-card');
  // Keys typed in the card stay in the card, and Cancel removes nobody.
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toBeHidden();
  await expect(host.locator('#lobbyPlayers')).toContainText('Sam');

  await host.getByRole('button', { name: 'Remove Player' }).click();
  await card.getByRole('radio', { name: 'Swearing' }).click();
  await card.getByLabel('Add a note for the admin').fill('kept swearing at everyone');
  await card.getByRole('button', { name: 'Remove Sam' }).click();
  await expect(card).toBeHidden();
  await expect(host.locator('#lobbyPlayers')).not.toContainText('Sam');

  // The removed player's card, and the chat log behind it.
  const told = joiner.getByRole('dialog', { name: `${who} removed you from the lobby for swearing.` });
  await expect(told).toBeVisible();
  await expect(told).toContainText('You can join again.');
  await expect(told.getByRole('button', { name: 'See the screenshot' })).toHaveCount(0);
  await shot(joiner, 'removed-card');
  await told.getByRole('button', { name: 'See the chat log' }).click();
  const log = joiner.getByRole('dialog', { name: 'Chat log', exact: true });
  await expect(log).toContainText('The Uh-Oh: Part Deux lobby,');
  await expect(log).toContainText('Sam: this game stinks');
  await expect(log).toContainText(`${who} removed Sam for swearing.`);
  await expect(log).not.toContainText('kept swearing at everyone');
  await shot(joiner, 'chat-log');
  await log.getByRole('button', { name: 'Close' }).click();
  await told.getByRole('button', { name: 'OK' }).click();
  await expect(told).toBeHidden();
  await expect(joiner.locator('#setup')).toBeVisible();
  // Shown once: a reload doesn't bring it back.
  await joiner.reload();
  await expect(joiner.locator('.arm-card')).toHaveCount(0);

  // The host's own list.
  await host.evaluate(() => ArcadeRemoval.hosted());
  const mine = host.getByRole('dialog', { name: 'Players you removed' });
  await expect(mine).toContainText('You removed Sam from the Uh-Oh: Part Deux lobby.');
  await expect(mine).toContainText('For swearing.');
  await shot(host, 'players-you-removed');

  expect(hostProblems, 'host page problems').toEqual([]);
  expect(joinProblems, 'joiner page problems').toEqual([]);
  await Promise.all(ctxs.map(c => c.close()));
});
