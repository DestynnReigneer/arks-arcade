'use strict';

// Spin & Solve with each player on their own device: a guest creates a lobby,
// a second device finds it in List Hosted Games, opens its details and joins,
// taps Ready, and the host starts. Then the game: only whoever's turn it is has
// the buttons, the other device watches the same wheel and the same letters,
// a right answer shows on both, and the host takes both back to the lobby.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage, nextStep } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
// SPIN_SHOTS=<folder> keeps pictures of the screens.
const shot = async (page, name) => {
  if (!process.env.SPIN_SHOTS) return;
  await page.waitForTimeout(500);   // cards fade in
  await page.screenshot({ path: path.join(process.env.SPIN_SHOTS, `${test.info().project.name}-${name}.png`) });
};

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
  await shot(host, 'setup');
  await nextStep(host);
  await host.locator('#timerSeg [data-secs="0"]').click();
  await expect(host.locator('#goBtn')).toHaveText('Create lobby');
  await host.locator('#goBtn').click();
  await expect(host.locator('#lobbyTitle')).toHaveText('Your Spin & Solve lobby');
  await expect(host.locator('#lobbyCount')).toHaveText('1 of 4 players');
  await expect(host.locator('#lobbySettings')).toHaveText('3 rounds · Family · No turn timer');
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
  await expect(joiner.locator('#dGame')).toHaveText('3 rounds · Family · No turn timer');
  await expect(joiner.locator('#dStatus')).toHaveText('Waiting for players');
  await joiner.locator('#joinName').fill('Milo');
  await shot(joiner, 'details');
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
  await shot(host, 'lobby-host');
  await shot(joiner, 'lobby-joiner');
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

  await shot(host, 'turn-mine');
  await shot(joiner, 'turn-theirs');
  // The button under the game says what it does here.
  await expect(joiner.locator('#quitBtn')).toHaveText('Leave game');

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
    await shot(host, 'letters');
    await shot(joiner, 'letters-theirs');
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
  await shot(host, 'results-host');
  await shot(joiner, 'results-joiner');
  await expect(joiner.locator('.ew-card')).not.toContainText('Back to the lobby');
  await expect(joiner.locator('.ew-card')).toContainText('Waiting for Sam to go back to the lobby…');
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

// Opens a lobby on one device and joins it from another, then starts the game.
async function startGame(host, joiner, name) {
  await host.locator('#modeSeg [data-mode="host"]').click();
  if (await host.locator('#hostName').isVisible()) await host.locator('#hostName').fill(name);
  await nextStep(host);
  await host.locator('#timerSeg [data-secs="0"]').click();
  await host.locator('#goBtn').click();
  await expect(host.locator('#lobby')).toBeVisible();
  const code = await host.evaluate(() => JSON.parse(sessionStorage.getItem('spin.room')).code);
  await openPage(joiner, `/spinsolve.html?join=${code}`);
  await joiner.locator('#joinName').fill('Milo');
  await joiner.locator('#joinBtn').click();
  await joiner.locator('#readyBtn').click();
  await host.locator('#lobbyStart').click();
  for (const p of [host, joiner]) await expect(p.locator('#game')).toBeVisible();
  return code;
}

test('Spin & Solve: Back leaves a game at once, and Continue brings a signed-in player back to their seat', async ({ browser }) => {
  test.slow();
  const ctxs = await Promise.all([browser.newContext(), browser.newContext()]);
  await ctxs[0].addCookies([{ name: 'fake_as', value: 'alex', url: `http://127.0.0.1:${PORT + 1}` }]);
  const [host, joiner] = await Promise.all(ctxs.map(c => c.newPage()));
  await quietFonts(host);
  const hostProblems = watchProblems(host);
  await host.goto('/auth/signin?return=/spinsolve.html');
  await host.waitForURL(u => new URL(u).pathname === '/spinsolve.html');
  await host.waitForLoadState('networkidle');
  const joinProblems = await asGuest(joiner, '/spinsolve.html');
  await startGame(host, joiner, 'Alex');
  const name = (await host.locator('#playerList li').nth(0).locator('.pn').textContent()).trim();

  // Back: no question, and the game goes on without them.
  await host.locator('.ah-back').click();
  await expect(host.locator('.ab-confirm')).toHaveCount(0);
  await expect(host.locator('#setup')).toBeVisible();
  await expect(host.locator('#toast')).toHaveText('Your game is saved. Find it in Continue on the arcade\'s home page.');
  await expect(joiner.locator('#turnLine')).toHaveText(`${name} left the game. Milo, your turn!`);
  await expect(joiner.locator('#playerList li.out .pn')).toHaveText(name);
  await expect(joiner.locator('#spinBtn')).toBeEnabled();
  await shot(joiner, 'left');

  // Continue on the home page, on the same device or another: the seat is still theirs.
  await openPage(host, '/');
  const row = host.locator('#continueList li', { hasText: 'Spin & Solve with Milo' });
  await expect(row.first()).toContainText('Round 1 of 3');
  await shot(host, 'continue');
  await row.first().getByRole('link', { name: 'Play' }).click();
  await expect(host.locator('#game')).toBeVisible({ timeout: 15000 });
  await expect(host.locator('#playerList li.now .pn')).toHaveText('Milo');
  await expect(host.locator('#spinBtn')).toBeDisabled();
  await expect(joiner.locator('#toast')).toHaveText(`${name} is back in the game.`);
  await expect(joiner.locator('#playerList li.out')).toHaveCount(0);

  // Milo is a guest, so leaving gives up the seat, and nothing says it's saved.
  await joiner.locator('.ah-back').click();
  await expect(joiner.locator('#setup')).toBeVisible();
  await expect(joiner.locator('#toast')).not.toContainText('saved');
  await expect(host.locator('#turnLine')).toHaveText(`Milo left the game. ${name}, your turn!`);
  // The game's own button does the same: under the game on a laptop, in the top bar's menu on a phone.
  if (await host.locator('#quitBtn').isVisible()) await host.locator('#quitBtn').click();
  else {
    await host.locator('.ah-waffle').click();
    await host.locator('.ah-menu .grid button', { hasText: 'Leave game' }).click();
  }
  await expect(host.locator('#setup')).toBeVisible();
  // Leaves nothing behind for the next test that signs in as Alex.
  await host.evaluate(async () => {
    const h = { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() };
    const { games } = await (await fetch('/api/continue', { headers: h })).json();
    for (const g of games.filter(x => x.game === 'spinsolve')) await fetch('/api/continue/leave', { method: 'POST', headers: h, body: JSON.stringify({ game: g.game, ref: g.ref }) });
  });

  expect(hostProblems).toEqual([]);
  expect(joinProblems).toEqual([]);
  await Promise.all(ctxs.map(c => c.close()));
});

test('Spin & Solve: the host removes a player from a game, with a reason', async ({ browser }) => {
  test.slow();
  const ctxs = await Promise.all([browser.newContext(), browser.newContext()]);
  const [host, joiner] = await Promise.all(ctxs.map(c => c.newPage()));
  const hostProblems = await asGuest(host, '/spinsolve.html');
  const joinProblems = await asGuest(joiner, '/spinsolve.html');
  await startGame(host, joiner, 'Sam');

  await host.locator('#playerList .p-remove').click();
  const card = host.getByRole('dialog', { name: 'Remove Milo?' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Milo can join the next game.');
  await shot(host, 'remove-card');
  await card.getByRole('radio', { name: 'Away or not playing' }).click();
  await card.getByLabel('Add a note for the admin').fill('walked away');
  await card.getByRole('button', { name: 'Remove Milo' }).click();
  await expect(card).toBeHidden();
  await expect(host.locator('#toast')).toHaveText('Milo was removed from the game.');
  await expect(host.locator('#playerList li.out .pn')).toHaveText('Milo');
  await expect(host.locator('#playerList .p-remove')).toHaveCount(0);

  const told = joiner.getByRole('dialog', { name: 'Sam removed you from the game because you were away or not playing.' });
  await expect(told).toBeVisible();
  await expect(told).toContainText('You can join the next game.');
  await shot(joiner, 'removed-card');
  await told.getByRole('button', { name: 'OK' }).click();
  await expect(joiner.locator('#setup')).toBeVisible();

  expect(hostProblems).toEqual([]);
  expect(joinProblems).toEqual([]);
  await Promise.all(ctxs.map(c => c.close()));
});

// The end names everyone with the most money. Whoever starts a round solves it right away, for $1,000.
for (const [names, rounds, title] of [[['Sam', 'Milo', 'Kim'], 3, 'Sam, Milo and Kim tied!'], [['Sam', 'Milo', 'Kim'], 5, 'Sam and Milo tied!']]) {
  test(`Spin & Solve: ${title}`, async ({ page }) => {
    test.slow();
    const problems = await asGuest(page, '/spinsolve.html');
    await page.locator('#modeSeg [data-mode="local"]').click();
    await page.locator('#addPlayerBtn').click();
    for (const [i, n] of names.entries()) await page.locator('#nameList input').nth(i).fill(n);
    await nextStep(page);
    await page.locator(`#roundSeg [data-rounds="${rounds}"]`).click();
    await page.locator('#goBtn').click();
    for (let r = 1; r <= rounds; r++) {
      await expect(page.locator('#roundLabel')).toContainText(`Round ${r} of ${rounds}`);
      const id = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('spin.run.')))).id);
      const { answer } = await (await page.request.get(`/api/spinsolve/test/answer/${id}`)).json();
      await page.locator('#solveBtn').click();
      await page.locator('#solveInput').fill(answer);
      await page.locator('#solveOk').click();
      await page.locator('#nextRoundBtn').click({ timeout: 20000 });
    }
    await expect(page.locator('.ew-card')).toContainText(title, { timeout: 15000 });
    await shot(page, `tie-${rounds}`);
    expect(problems).toEqual([]);
  });
}
