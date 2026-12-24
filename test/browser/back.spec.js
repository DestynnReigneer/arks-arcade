'use strict';

// Back, one screen at a time (ArcadeBack in public/topbar.js). Inside a game,
// the phone's or browser's Back and the top bar's back arrow go from a game
// being played to that game's menu (asking first if a game would end), and
// from the menu to the arcade.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage, nextStep } = require('./helpers');

// From the arcade's home page into a game, the way a person gets there, so
// the browser's history has the home page behind the game.
async function intoGame(page, path) {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/');
  await openPage(page, path);
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  return problems;
}
const state = page => page.evaluate(() => document.body.dataset.state);
// Starts a run with an arrow key, pressed again if the guest card was still closing when the first one landed.
async function startSnake(page) {
  await expect(async () => {
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => state(page), { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });
}
const atHome = page => expect.poll(() => new URL(page.url()).pathname).toBe('/');

test('Back in Snake: the game is paused and kept on its start screen, then the arcade', async ({ page }) => {
  const problems = await intoGame(page, '/snake.html');
  await expect.poll(() => state(page)).toBe('ready');
  await expect(page.locator('.ah-back')).toHaveAttribute('title', 'Back to the arcade');
  // Start a run (a swipe on a phone, an arrow key on a laptop: either works).
  await startSnake(page);
  await expect(page.locator('.ah-back')).toHaveAttribute('title', 'Back to this game\'s menu');

  // The top bar's arrow goes straight back to the game's start screen: nothing asks whether you're sure,
  // because the game is paused and kept there, behind Continue and New game.
  await page.locator('.ah-back').click();
  await expect(page.locator('.ab-confirm')).toHaveCount(0);
  await expect.poll(() => state(page)).toBe('held');
  expect(new URL(page.url()).pathname).toBe('/snake.html');
  await expect(page.locator('#continueBtn')).toBeVisible();
  await expect(page.locator('.ah-back')).toHaveAttribute('title', 'Back to the arcade');

  // From the start screen, Back goes to the arcade, in one press.
  await page.goBack();
  await atHome(page);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Back in Chess: a game with no moves goes straight back to setup', async ({ page }) => {
  const problems = await intoGame(page, '/chess.html');
  await page.locator('#goBtn').click();
  await expect(page.locator('#game')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#setup')).toBeVisible();
  await expect(page.locator('.ab-confirm')).toHaveCount(0);
  // The game's own "Back to setup" button leaves the history as it found it,
  // so one Back from setup still reaches the arcade.
  await page.locator('#goBtn').click();
  await expect(page.locator('#game')).toBeVisible();
  await page.locator('#quitBtn').click();
  await expect(page.locator('#setup')).toBeVisible();
  await page.goBack();
  await atHome(page);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Back in Criss Cross steps back through its screens', async ({ page }) => {
  const problems = await intoGame(page, '/crisscross.html');
  await page.locator('#newBotBtn').click();
  await expect(page.locator('#newLocal')).toBeVisible();
  await page.locator('.ah-back').click();
  await expect(page.locator('#home')).toBeVisible();
  await page.locator('.ah-back').click();
  await atHome(page);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Back in Trivia: a game in progress goes back to setup without asking', async ({ page }) => {
  const problems = await intoGame(page, '/trivia.html');
  await nextStep(page);
  await page.locator('#goBtn').click();
  await expect(page.locator('#play')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.ab-confirm')).toHaveCount(0);
  await expect(page.locator('#setup')).toBeVisible();
  // On a phone the setup is two steps, and Back goes from the second to the first.
  if (await page.locator('#setup.on-step-2').count()) {
    await page.goBack();
    await expect(page.locator('#modeSeg')).toBeVisible();
  }
  await page.goBack();
  await atHome(page);
  expect(problems, problems.join('\n')).toEqual([]);
});

// Back while a letter is being picked puts the picker away, and Back again leaves the game.
test('Back in Spin & Solve: the letter picker first, then the game', async ({ page }) => {
  test.setTimeout(90000);
  const problems = await intoGame(page, '/spinsolve.html');
  await nextStep(page);
  await page.locator('#goBtn').click();
  await expect(page.locator('#game')).toBeVisible();
  // Spin until a letter's worth something (a Bankrupt or Lose a Turn spins again).
  for (let i = 0; i < 8 && !(await page.locator('#letterView').isVisible()); i++) {
    await expect(page.locator('#spinBtn')).toBeEnabled({ timeout: 15000 });
    await page.locator('#spinBtn').click();
    await expect(page.locator('#letterView, #spinBtn:enabled').first()).toBeVisible({ timeout: 15000 });
  }
  await expect(page.locator('#letterView')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#letterView')).toBeHidden();
  await expect(page.locator('#game')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.ab-confirm')).toHaveCount(0);
  await expect(page.locator('#setup')).toBeVisible();
  await expect(page.locator('#letterView')).toBeHidden();
  await expect(page.locator('#solveView')).toBeHidden();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a reload in the middle of a game still leaves the menu in one Back', async ({ page }) => {
  await intoGame(page, '/snake.html');
  await startSnake(page);
  await page.reload();
  await page.waitForLoadState('networkidle');
  // (The game that was going waits on the start screen.)
  await expect.poll(() => state(page)).toBe('held');
  await page.waitForTimeout(300);
  await page.goBack();
  await atHome(page);
});

// How to play closes with Back, like the Points chart: on a game's menu and in the middle of a game.
test('Back closes How to play in Snake and Chess, and the game stays where it is', async ({ page }) => {
  const problems = await intoGame(page, '/snake.html');
  const help = page.locator('.tut-x');
  const openHelp = async () => { await page.evaluate(() => document.getElementById('helpBtn').click()); await expect(help).toBeVisible(); };
  await openHelp();
  await page.goBack();
  await expect(help).toBeHidden();
  expect(new URL(page.url()).pathname).toBe('/snake.html');
  await startSnake(page);
  await openHelp();
  await page.goBack();
  await expect(help).toBeHidden();
  expect(new URL(page.url()).pathname).toBe('/snake.html');
  expect(await state(page)).not.toBe('ready');
  // Closed with its ✕, it leaves nothing behind: two Backs still reach the arcade from a game.
  await openHelp();
  await help.click();
  await expect(help).toBeHidden();
  await page.waitForTimeout(500);
  await page.goBack();
  await expect.poll(() => state(page)).toBe('held');
  await page.waitForTimeout(500);
  await page.goBack();
  await atHome(page);

  await openPage(page, '/chess.html');
  await page.locator('#goBtn').click();
  await expect(page.locator('#game')).toBeVisible();
  await openHelp();
  await page.goBack();
  await expect(help).toBeHidden();
  await expect(page.locator('#game')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#setup')).toBeVisible();
  await page.goBack();
  await atHome(page);
  expect(problems, problems.join('\n')).toEqual([]);
});
