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
  for (const [p, line, name] of [[host, 'Your turn! Spin the wheel!', 'You'], [joiner, 'Sam, spin the wheel!', 'Sam']]) {
    await expect(p.locator('#game')).toBeVisible();
    await expect(p.locator('#turnLine')).toHaveText(line);
    await expect(p.locator('#playerList li')).toHaveCount(2);
    await expect(p.locator('#playerList li.now .pn')).toHaveText(name);
  }
  await expect(host.locator('#spinBtn')).toBeEnabled();
  await expect(host.locator('#solveBtn')).toBeEnabled();
  // The host can take the other player out from their tile; nobody else has that button.
  await expect(host.locator('#playerList .p-remove')).toHaveCount(1);
  await expect(host.getByRole('button', { name: 'Remove Milo' })).toBeVisible();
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
  const turn = async () => (await host.locator('#playerList li.now .pn').textContent()).trim().replace('You', 'Sam');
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
    await expect(host.locator('#playerList li.now .pn')).toHaveText('Milo');
    await expect(joiner.locator('#playerList li.now .pn')).toHaveText('You');
    await expect(joiner.locator('#turnLine')).toContainText('Your turn!');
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
async function startGame(host, joiner, name, secs = 0) {
  await host.locator('#modeSeg [data-mode="host"]').click();
  if (await host.locator('#hostName').isVisible()) await host.locator('#hostName').fill(name);
  await nextStep(host);
  await host.locator(`#timerSeg [data-secs="${secs}"]`).click();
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

test('Spin & Solve: Back leaves a game at once for someone signed in, and Continue brings a signed-in player back to their seat', async ({ browser }) => {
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
  const name = (await joiner.locator('#playerList li').nth(0).locator('.pn').textContent()).trim();

  // Back: no question, and the game goes on without them.
  await host.locator('.ah-back').click();
  await expect(host.locator('.ab-confirm')).toHaveCount(0);
  await expect(host.locator('#setup')).toBeVisible();
  await expect(host.locator('#toast')).toHaveText('Your game is saved. Find it in Continue on the arcade\'s home page.');
  await expect(joiner.locator('#turnLine')).toHaveText(`${name} left the game. Your turn!`);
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
  // Milo became the host when they left, and still is: the one coming back is told.
  await expect(host.locator('#toast')).toHaveText('Milo is the host now.');
  await expect(joiner.locator('#toast')).toHaveText(`${name} is back in the game.`);
  await expect(joiner.locator('#playerList li.out')).toHaveCount(0);

  // Milo is a guest, so leaving gives up the seat: Back asks, and nothing says it's saved.
  await joiner.locator('.ah-back').click();
  await joiner.locator('.ab-confirm').getByRole('button', { name: 'Leave' }).click();
  await expect(joiner.locator('#setup')).toBeVisible();
  await expect(joiner.locator('#toast')).not.toContainText('saved');
  await expect(host.locator('#turnLine')).toHaveText(`Milo left the game. Your turn!`);
  // The game's own button does the same: under the game on a laptop, in the top bar's menu on a phone.
  if (await host.locator('#quitBtn').isVisible()) await host.locator('#quitBtn').click();
  else {
    await host.locator('.ah-waffle').click();
    await host.locator('.ah-menu .grid button', { hasText: 'Leave game' }).click();
  }
  await expect(host.locator('#setup')).toBeVisible();
  // (The next test that signs in as Alex starts clean.)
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
  const code = await startGame(host, joiner, 'Sam');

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
  await hurry(joiner, code, 'close');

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

// Moves the room's own times up, so nobody waits them out.
const hurry = (page, code, what) => page.request.post(`/api/spinsolve/test/hurry/${code}`, { data: { what } });
async function pair(browser, { secs = 30 } = {}) {
  const ctxs = await Promise.all([browser.newContext(), browser.newContext()]);
  const [host, joiner] = await Promise.all(ctxs.map(c => c.newPage()));
  await asGuest(host, '/spinsolve.html');
  await asGuest(joiner, '/spinsolve.html');
  const code = await startGame(host, joiner, 'Sam', secs);
  return { host, joiner, code, ctxs, close: async () => { await hurry(joiner, code, 'close'); await Promise.all(ctxs.map(c => c.close())); } };
}

test('Spin & Solve: the host\'s tab closes on their turn, and the game goes on', async ({ browser }) => {
  test.slow();
  const g = await pair(browser);
  await g.host.close();
  await expect(g.joiner.locator('#playerList li').nth(0).locator('.p-away')).toHaveText('Away');
  // Their device has been gone for a minute: Milo hosts, and can take Sam out of the game to go on.
  await hurry(g.joiner, g.code, 'host');
  await expect(g.joiner.locator('#toast')).toHaveText('You\'re the host now.');
  await expect(g.joiner.locator('#turnLine')).toHaveText('Sam is away. Tap the ✕ on their tile to go on without them.');
  await shot(g.joiner, 'away');
  await g.joiner.getByRole('button', { name: 'Remove Sam' }).click();
  const card = g.joiner.getByRole('dialog', { name: 'Remove Sam?' });
  await expect(card).toBeVisible();
  // Back puts the card away and nothing else.
  await g.joiner.goBack();
  await expect(card).toBeHidden();
  await expect(g.joiner.locator('#game')).toBeVisible();
  await g.joiner.getByRole('button', { name: 'Remove Sam' }).click();
  await card.getByRole('radio', { name: 'Away or not playing' }).click();
  await card.getByLabel('Add a note for the admin').fill('gone');
  await card.getByRole('button', { name: 'Remove Sam' }).click();
  await expect(g.joiner.locator('#turnLine')).toHaveText('Sam was removed from the game. Your turn!');
  await expect(g.joiner.locator('#spinBtn')).toBeEnabled();
  await g.close();
});

test('Spin & Solve: a tab closed while solving passes the turn when the time is up, and a reload puts the box away for everyone', async ({ browser }) => {
  test.slow();
  const g = await pair(browser);
  await g.host.locator('#solveBtn').click();
  await expect(g.joiner.locator('#turnLine')).toHaveText('Sam is solving the puzzle.');
  await expect(g.joiner.locator('#ttText')).toContainText(/(2\d|30)s to solve · Sam/);
  // A reload: the box is gone on Sam's device, and Milo's says so.
  await g.host.reload();
  await expect(g.host.locator('#game')).toBeVisible();
  await expect(g.host.locator('#turnLine')).toHaveText('Your turn!');
  await expect(g.joiner.locator('#turnLine')).toHaveText('Sam, your turn!');
  await expect(g.joiner.locator('#turnTimer')).toBeHidden();
  expect(await g.host.locator('#hostArt').innerHTML()).toBe(await g.joiner.locator('#hostArt').innerHTML());
  // Milo reloads while Sam is solving: the same time is still running.
  await g.host.locator('#solveBtn').click();
  await expect(g.joiner.locator('#turnLine')).toHaveText('Sam is solving the puzzle.');
  await g.joiner.waitForTimeout(3000);
  await g.joiner.reload();
  await expect(g.joiner.locator('#turnLine')).toHaveText('Sam is solving the puzzle.');
  const left = async p => parseInt((await p.locator('#ttText').textContent()).replace(/\D*/, ''), 10);
  expect(await left(g.joiner)).toBeLessThanOrEqual(28);
  expect(Math.abs(await left(g.joiner) - await left(g.host))).toBeLessThanOrEqual(1);
  // Sam's tab closes: the arcade passes the turn.
  await g.host.close();
  await hurry(g.joiner, g.code, 'clock');
  await expect(g.joiner.locator('#turnLine')).toHaveText('⏰ Time\'s up! Your turn!');
  await expect(g.joiner.locator('#spinBtn')).toBeEnabled();
  await g.close();
});

test('Spin & Solve: a wrong answer is shown to the others, and the host leaving the results hands them on', async ({ browser }) => {
  test.slow();
  const g = await pair(browser, { secs: 0 });
  await g.host.locator('#solveBtn').click();
  await g.host.locator('#solveInput').fill('big red dog');
  await g.host.locator('#solveOk').click();
  await expect(g.joiner.locator('#turnLine')).toHaveText('Sam guessed "BIG RED DOG". Your turn!');
  await expect(g.host.locator('#turnLine')).toHaveText('Not quite! Milo, your turn!');
  await shot(g.joiner, 'wrong');
  for (let r = 1; r <= 3; r++) {
    await expect(g.host.locator('#roundLabel')).toContainText(`Round ${r} of 3`);
    const mine = await g.host.locator('#solveBtn').isEnabled() ? g.host : g.joiner;
    const { answer } = await (await g.host.request.get(`/api/spinsolve/test/room-answer/${g.code}`)).json();
    await mine.locator('#solveBtn').click();
    await mine.locator('#solveInput').fill(answer);
    await mine.locator('#solveOk').click();
    for (const p of [g.host, g.joiner]) await expect(p.locator('#roundView')).toBeVisible({ timeout: 20000 });
    await g.host.locator('#nextRoundBtn').click();
  }
  const card = g.joiner.locator('.ew-card');
  await expect(card).toContainText('Waiting for Sam to go back to the lobby…', { timeout: 15000 });
  // The round behind the results is the last one, not one more.
  for (const p of [g.host, g.joiner]) await expect(p.locator('#roundLabel')).toContainText('Round 3 of 3');
  // Put away, the results leave nothing lit behind them.
  await g.joiner.locator('.ew-x').click();
  for (const b of ['#spinBtn', '#vowelBtn', '#solveBtn']) await expect(g.joiner.locator(b)).toBeDisabled();
  await expect(g.joiner.locator('#turnLine')).toHaveText('');
  // Sam leaves: Milo is the host, and the results say so.
  await g.host.locator('.ew-card button', { hasText: 'Leave lobby' }).click();
  await expect(card).toContainText('Back to the lobby');
  await card.locator('button', { hasText: 'Back to the lobby' }).click();
  await expect(g.joiner.locator('#lobbyTitle')).toHaveText('Your Spin & Solve lobby');
  await g.close();
});

test('Spin & Solve: Back with How to play or the answer box open closes that, and the seat stays', async ({ browser }) => {
  test.slow();
  const g = await pair(browser);
  await g.joiner.evaluate(() => document.getElementById('helpBtn').click());
  await expect(g.joiner.locator('.tut-x')).toBeVisible();
  await g.joiner.goBack();
  await expect(g.joiner.locator('.tut-x')).toBeHidden();
  await expect(g.joiner.locator('#game')).toBeVisible();
  await g.host.locator('#solveBtn').click();
  await expect(g.joiner.locator('#turnLine')).toHaveText('Sam is solving the puzzle.');
  await g.host.goBack();
  await expect(g.host.locator('#solveView')).toBeHidden();
  await expect(g.host.locator('#game')).toBeVisible();
  await expect(g.joiner.locator('#turnLine')).toHaveText('Sam, your turn!');
  await expect(g.host.locator('#playerList li.out')).toHaveCount(0);
  await expect(g.joiner.locator('#playerList li.out')).toHaveCount(0);
  await g.close();
});

test('Spin & Solve: the host leaving on someone else\'s turn is one message, and a device that\'s gone says Away in the lobby', async ({ browser }) => {
  test.slow();
  const g = await pair(browser, { secs: 0 });
  // Sam's try is wrong, so it's Milo's turn. Then Sam leaves.
  await g.host.locator('#solveBtn').click();
  await g.host.locator('#solveInput').fill('zz');
  await g.host.locator('#solveOk').click();
  await expect(g.joiner.locator('#spinBtn')).toBeEnabled({ timeout: 15000 });
  await g.host.goBack();
  // (Sam is a guest, whose seat can't wait, so Back asks.)
  await g.host.locator('.ab-confirm').getByRole('button', { name: 'Leave' }).click();
  await expect(g.joiner.locator('#toast')).toHaveText('Sam left the game. You\'re the host now.');
  await expect(g.joiner.locator('#turnLine')).toHaveText('Sam guessed "ZZ". Your turn!');
  await expect(g.joiner.locator('#spinBtn')).toBeEnabled();
  await g.close();

  const ctxs = await Promise.all([browser.newContext(), browser.newContext()]);
  const [host, joiner] = await Promise.all(ctxs.map(c => c.newPage()));
  await asGuest(host, '/spinsolve.html');
  await asGuest(joiner, '/spinsolve.html');
  await host.locator('#modeSeg [data-mode="host"]').click();
  await host.locator('#hostName').fill('Sam');
  await nextStep(host);
  await host.locator('#goBtn').click();
  await expect(host.locator('#lobby')).toBeVisible();
  const code = await host.evaluate(() => JSON.parse(sessionStorage.getItem('spin.room')).code);
  await openPage(joiner, `/spinsolve.html?join=${code}`);
  await joiner.locator('#joinName').fill('Milo');
  await joiner.locator('#joinBtn').click();
  await expect(joiner.locator('#readyBtn')).toBeVisible();
  await host.close();
  const sam = joiner.locator('#lobbySeats .lb-seat', { hasText: 'Sam' });
  await expect(sam.locator('.lb-tag')).toHaveText('AWAY');
  await hurry(joiner, code, 'host');
  await expect(joiner.locator('#lobbyTitle')).toHaveText('Your Spin & Solve lobby');
  await expect(sam.locator('.lb-tag')).toHaveText('AWAY');
  await hurry(joiner, code, 'close');
  await Promise.all(ctxs.map(c => c.close()));
});
