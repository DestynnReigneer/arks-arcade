'use strict';

// Spin & Solve with each player on their own device: a guest creates a lobby,
// a second device finds it in List Hosted Games, opens its details and joins,
// taps Ready, and the host starts. Then the game: only whoever's turn it is has
// the buttons, the other device watches the same wheel and the same letters,
// a right answer shows on both, and the host takes both back to the lobby.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage, nextStep } = require('./helpers');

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

test('Spin & Solve: a lobby, a game on two devices, and back to the lobby', async ({ browser }) => {
  test.slow();
  const hostCtx = await browser.newContext();
  const joinCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const joiner = await joinCtx.newPage();

  const hostProblems = await asGuest(host, '/spinsolve.html');
  await expect(host.locator('#modeSeg .mode-label')).toHaveText('Multiplayer-Multiple devices');
  await host.locator('#modeSeg [data-mode="host"]').click();
  await expect(host.locator('#hostSetup')).toBeVisible();
  await expect(host.locator('#soloSetup')).toBeHidden();
  await host.locator('#hostName').fill('Sam');
  await nextStep(host);
  await host.locator('#timerSeg [data-secs="0"]').click();
  await expect(host.locator('#goBtn')).toHaveText('Create lobby');
  await host.locator('#goBtn').click();
  await expect(host.locator('#lobbyTitle')).toHaveText('Your Spin & Solve lobby');
  await expect(host.locator('#lobbyCount')).toHaveText('1 of 4 players');
  await expect(host.locator('#lobbySettings')).toHaveText('3 rounds · Kids · No turn timer');
  await expect(host.locator('#lobbyStart')).toBeDisabled();
  await expect(host.locator('#lobbyStart')).toHaveText('Waiting on players to join...');
  // Nothing on the screen is a code to type or an address to copy.
  await expect(host.locator('#lobby')).not.toContainText(/invite|link|type|copy/i);

  // The second device finds it in the list and opens its details.
  const joinProblems = await asGuest(joiner, '/spinsolve.html');
  await joiner.locator('#modeSeg [data-mode="find"]').click();
  await expect(joiner.locator('#find h2')).toHaveText('Available Spin & Solve lobbies');
  const row = joiner.locator('#lobbyRows .lb-row', { hasText: 'Sam\'s lobby' });
  await expect(row).toBeVisible();
  await expect(row).toContainText('1/4');
  await row.click();
  await expect(joiner.locator('#detailsTitle')).toHaveText('Sam\'s Spin & Solve lobby');
  await expect(joiner.locator('#dGame')).toHaveText('3 rounds · Kids · No turn timer');
  await expect(joiner.locator('#dStatus')).toHaveText('Waiting for players');
  await joiner.locator('#joinName').fill('Milo');
  await joiner.locator('#joinBtn').click();
  await expect(joiner.locator('#lobbyTitle')).toHaveText('Sam\'s Spin & Solve lobby');
  await expect(joiner.locator('#lobbyGuest')).toBeVisible();
  await expect(joiner.locator('#lobbyHost')).toBeHidden();

  await expect(host.locator('#lobbySeats')).toContainText('Milo');
  await expect(host.locator('#lobbyStart')).toHaveText('Waiting on players to be ready...');
  // Ready is on the screen without scrolling, at every size.
  await expect(joiner.locator('#readyBtn')).toBeInViewport({ ratio: 1 });
  await joiner.locator('#readyBtn').click();
  await expect(joiner.locator('#lobbyWait')).toHaveText('Waiting for Sam to start the game…');
  await expect(host.locator('#lobbyStart')).toHaveText('Players Ready, Start Game!');
  await host.locator('#lobbyStart').click();

  // The game is on both devices, and only the host (who goes first) has the buttons.
  for (const p of [host, joiner]) {
    await expect(p.locator('#game')).toBeVisible();
    await expect(p.locator('#turnLine')).toHaveText('Sam, spin the wheel!');
    await expect(p.locator('#playerList li')).toHaveCount(2);
    await expect(p.locator('#playerList li.now .pn')).toHaveText('Sam');
  }
  await expect(host.locator('#spinBtn')).toBeEnabled();
  await expect(host.locator('#solveBtn')).toBeEnabled();
  // The host can take the other player out from their tile; nobody else has that button.
  await expect(host.locator('#playerList .p-remove')).toHaveCount(1);
  await expect(joiner.locator('#playerList .p-remove')).toHaveCount(0);
  // Both devices have the same robot host for the round.
  expect(await host.locator('#hostArt').innerHTML()).toBe(await joiner.locator('#hostArt').innerHTML());
  await expect(joiner.locator('#spinBtn')).toBeDisabled();
  await expect(joiner.locator('#solveBtn')).toBeDisabled();

  // Sam spins: Milo's wheel turns too and stops on the same thing.
  const code = await host.evaluate(() => JSON.parse(sessionStorage.getItem('spin.room')).code);
  const answer = async () => (await (await host.request.get(`/api/spinsolve/test/room-answer/${code}`)).json()).answer;
  await host.locator('#spinBtn').click();
  await expect(host.locator('#landed')).toBeVisible({ timeout: 15000 });
  await expect(joiner.locator('#landed')).toBeVisible({ timeout: 15000 });
  const landed = (await host.locator('#landed').textContent()).trim();
  await expect(joiner.locator('#landed')).toHaveText(landed);
  const pages = { Sam: host, Milo: joiner };
  const turn = async () => (await host.locator('#playerList li.now .pn').textContent()).trim();
  if (/^\$/.test(landed)) {
    // Sam owes a letter: only Sam's device opens the letters, and Milo's says who's picking.
    await expect(host.locator('#letterView')).toBeVisible();
    await expect(joiner.locator('#letterView')).toBeHidden();
    await expect(joiner.locator('#turnLine')).toContainText('Sam is picking a letter.');
    const ans = await answer();
    const hit = [...'RSTLNDCMPBGHFWKVYJXQZ'].find(ch => ans.includes(ch));
    await host.locator('#letterGrid button', { hasText: new RegExp(`^${hit}$`) }).click();
    // The letter lights up on both boards.
    for (const p of [host, joiner]) await expect(p.locator('#usedLetters')).toContainText(hit, { timeout: 15000 });
    await expect(joiner.locator('#puzzleBoard')).toContainText(hit, { timeout: 15000 });
  } else {
    // Bankrupt or Lose a Turn: the turn went to Milo on both devices.
    for (const p of [host, joiner]) await expect(p.locator('#playerList li.now .pn')).toHaveText('Milo');
  }

  // Whoever's turn it is solves; the round's result shows on both devices.
  const solver = await turn();
  const other = solver === 'Sam' ? 'Milo' : 'Sam';
  await expect(pages[solver].locator('#solveBtn')).toBeEnabled({ timeout: 15000 });
  await expect(pages[other].locator('#solveBtn')).toBeDisabled();
  await pages[solver].locator('#solveBtn').click();
  // The other device says what the wait is for, and never shows the answer box.
  await expect(pages[other].locator('#turnLine')).toHaveText(`${solver} is solving the puzzle.`);
  await expect(pages[other].locator('#solveView')).toBeHidden();
  await pages[solver].locator('#solveInput').fill(await answer());
  await pages[solver].locator('#solveOk').click();
  for (const p of [host, joiner]) {
    await expect(p.locator('#roundView')).toBeVisible({ timeout: 20000 });
    await expect(p.locator('#roundTitle')).toHaveText(`${solver} solved it!`);
  }
  // Either device goes on to the next round, for both.
  await pages[other].locator('#nextRoundBtn').click();
  for (const p of [host, joiner]) {
    await expect(p.locator('#roundView')).toBeHidden();
    await expect(p.locator('#roundLabel')).toContainText('Round 2 of 3');
  }

  // Rounds 2 and 3 through the API's own moves would hide the screens, so they're played on the devices too.
  for (const round of [2, 3]) {
    const who = await turn();
    await expect(pages[who].locator('#solveBtn')).toBeEnabled({ timeout: 15000 });
    await pages[who].locator('#solveBtn').click();
    await pages[who].locator('#solveInput').fill(await answer());
    await pages[who].locator('#solveOk').click();
    await expect(host.locator('#roundView')).toBeVisible({ timeout: 20000 });
    await expect(joiner.locator('#roundView')).toBeVisible({ timeout: 20000 });
    await host.locator('#nextRoundBtn').click();
    if (round === 2) for (const p of [host, joiner]) await expect(p.locator('#roundLabel')).toContainText('Round 3 of 3');
  }

  // The end: both see who won, nobody is asked to save, and only the host can take them back to the lobby.
  for (const p of [host, joiner]) {
    await expect(p.locator('.ew-card')).toBeVisible({ timeout: 15000 });
    await expect(p.locator('.ew-card')).toContainText('wins!');
  }
  await expect(joiner.locator('.ew-card')).not.toContainText('Back to the lobby');
  await expect(joiner.locator('.ew-card')).toContainText('Waiting for Sam to head back to the lobby…');
  await expect(joiner.locator('.ew-card')).toContainText('Leave lobby');
  await expect(joiner.locator('.ew-card')).not.toContainText('Back to setup');
  await host.locator('.ew-card button', { hasText: 'Back to the lobby' }).click();
  for (const p of [host, joiner]) {
    await expect(p.locator('#lobby')).toBeVisible();
    await expect(p.locator('.ew-card')).toBeHidden();
    await expect(p.locator('#lobbyCount')).toHaveText('2 of 4 players');
  }

  // Milo leaves; the host's lobby has its seat back. The host leaving closes it.
  await joiner.locator('#lobbyLeave').click();
  await expect(joiner.locator('#setup')).toBeVisible();
  await expect(host.locator('#lobbyCount')).toHaveText('1 of 4 players');
  await host.locator('#lobbyLeave').click();
  await expect(host.locator('#setup')).toBeVisible();

  expect(hostProblems).toEqual([]);
  expect(joinProblems).toEqual([]);
  await hostCtx.close();
  await joinCtx.close();
});
