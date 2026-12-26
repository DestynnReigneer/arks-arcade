'use strict';

// Wordless keeps the word you're in the middle of (public/app.js, paused.js): leaving, a reload or closing the page
// stops it where it is, and it opens again by itself, on another device too for someone signed in. Only one page
// ever has it, so it's finished, and scored, once.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const shot = async (page, name) => {
  if (!process.env.SEAT_SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(process.env.SEAT_SHOTS, `${test.info().project.name}-${name}.png`) });
};
const answer = page => page.evaluate(() => WordlessTest.answer());
// The colors and letters on the board, and the hints that were used.
const board = page => page.evaluate(() => ({
  tiles: [...document.querySelectorAll('.board-row')].map(r => [...r.children].map(t => `${t.textContent}${['correct', 'present', 'absent'].find(c => t.classList.contains(c)) || ''}`).join(' ')),
  hints: [...document.querySelectorAll('#hintList li')].map(l => l.textContent), left: document.getElementById('hintCount').textContent,
  keys: [...document.querySelectorAll('.key')].map(k => `${k.id}${k.dataset.state || ''}`).join()
}));
async function start(page) {
  await page.locator('.difficulty-choice', { hasText: 'Normal' }).click();
  await expect(page.locator('.board-row')).toHaveCount(6);
}
// A guess that's never the word: every letter but the ones already shown is the same one.
async function wrongGuess(page) {
  const word = await answer(page), before = await page.locator('.tile.correct, .tile.present, .tile.absent').count();
  const letter = 'qxzjv'.split('').find(l => !word.includes(l));
  for (let i = 0; i < word.length; i++) await page.keyboard.press(letter);
  await page.keyboard.press('Enter');
  await expect(page.locator('.tile.correct, .tile.present, .tile.absent')).toHaveCount(before + word.length);
  await page.waitForTimeout(400);
}
async function solve(page) {
  const word = await answer(page);
  for (let i = 0; i < word.length; i++) await page.keyboard.press('Backspace');
  const shown = await page.evaluate(() => { const rows = [...document.querySelectorAll('.board-row')].find(r => !r.querySelector('.correct, .present, .absent')); return [...rows.children].map(t => t.textContent.toLowerCase()); });
  for (let i = 0; i < word.length; i++) if (!shown[i]) await page.keyboard.press(word[i]);
  await page.keyboard.press('Enter');
}

test('a word is still there after a reload, with its guesses, its hints and its time', async ({ page }) => {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/wordless.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  await start(page);
  await wrongGuess(page);
  for (let i = 0; i < 3; i++) await page.locator('#hintBtn').click();
  await wrongGuess(page);
  await page.keyboard.press('k');
  const was = await board(page), word = await answer(page);
  const played = await page.evaluate(() => WordlessTest.elapsed());
  await openPage(page, '/trophies.html');
  await page.waitForTimeout(2500);
  await openPage(page, '/wordless.html');
  await expect.poll(() => answer(page)).toBe(word);
  await expect(page.locator('#difficultyOverlay')).toBeHidden();
  expect(await board(page)).toEqual(was);
  await shot(page, 'wordless-back');
  // The time it was away doesn't count.
  expect(await page.evaluate(() => WordlessTest.elapsed())).toBeLessThan(played + 2400);
  await page.reload();
  await expect.poll(() => answer(page)).toBe(word);
  // It plays on from there, and once it's solved nothing is kept.
  await solve(page);
  await expect(page.locator('.ae-card, .end-card, [role="dialog"]').filter({ hasText: 'You got it!' }).first()).toBeVisible({ timeout: 10000 });
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.wordless.')))).toEqual([]);
  await page.reload();
  await expect(page.locator('#difficultyOverlay')).toBeVisible();
  // A word nobody has guessed at yet isn't kept.
  await start(page);
  await page.reload();
  await expect(page.locator('#difficultyOverlay')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await answer(page)).toBe('');
  expect(problems).toEqual([]);
});

test('an Enter right after a difficulty was chosen belongs to the word, not to that button', async ({ page }) => {
  await quietFonts(page);
  await openPage(page, '/wordless.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  await expect(page.locator('.difficulty-choice', { hasText: 'Normal' })).toBeVisible();
  // In one go, before the page is drawn again: what has the keyboard once the button was pressed.
  expect(await page.evaluate(() => {
    const b = [...document.querySelectorAll('.difficulty-choice')].find(x => /Normal/.test(x.textContent));
    b.focus();
    b.click();
    return document.activeElement.className || document.activeElement.tagName;
  })).toBe('BODY');
});

test('a kept word that was changed by hand isn\'t opened', async ({ page }) => {
  await quietFonts(page);
  await openPage(page, '/wordless.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await start(page);
  await wrongGuess(page);
  for (const change of [s => { s.answer = 'zzzzz'; }, s => { s.guesses = []; s.hints = []; }, s => { s.guesses.push('<b>'); }, s => { s.elapsedMs = -5000; }, s => { s.theme = 'nothing'; }, s => { s.hints = [{ kind: 'letter', at: 99 }]; }]) {
    await openPage(page, '/trophies.html');
    const had = await page.evaluate(fn => {
      const k = Object.keys(localStorage).find(x => x.startsWith('paused.wordless.')) || 'paused.wordless.kept', rec = JSON.parse(localStorage.getItem(k) || sessionStorage.getItem('copy'));
      sessionStorage.setItem('copy', JSON.stringify(rec)); sessionStorage.setItem('key', sessionStorage.getItem('key') || k);
      (0, eval)(`(${fn})`)(rec.state);
      localStorage.setItem(sessionStorage.getItem('key'), JSON.stringify(rec));
      return !!rec;
    }, change.toString());
    expect(had).toBe(true);
    await openPage(page, '/wordless.html');
    await page.waitForTimeout(400);
    expect(await answer(page), change.toString()).toBe('');
    await expect(page.locator('#difficultyOverlay')).toBeVisible();
  }
});

test('someone signed in carries on with their word on another device, and only there', async ({ browser }) => {
  test.slow();
  const as = test.info().project.name === 'phone' ? 'kim' : 'alex';
  const open = async to => {
    const ctx = await browser.newContext();
    await ctx.addCookies([{ name: 'fake_as', value: as, url: `http://127.0.0.1:${PORT + 1}` }]);
    const page = await ctx.newPage();
    await quietFonts(page);
    await page.goto(`/auth/signin?return=${encodeURIComponent(to)}`);
    await page.waitForURL(u => new URL(u).pathname === to);
    await page.waitForFunction(() => typeof ArcadeProfile !== 'undefined' && !!ArcadeProfile.token());
    return { ctx, page };
  };
  const hide = (page, on) => page.evaluate(h => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, on);
  const one = await open('/wordless.html');
  await start(one.page);
  await wrongGuess(one.page);
  await wrongGuess(one.page);
  const word = await answer(one.page), was = await board(one.page);
  // The first device is put down with the page still open.
  const sent = one.page.waitForResponse(r => /api\/paused\/wordless/.test(r.url()) && r.request().method() === 'PUT');
  await hide(one.page, true);
  await sent;

  const two = await open('/');
  const row = two.page.locator('#continue li', { hasText: 'Wordless' });
  await expect(row).toContainText('Paused after 2 guesses');
  await shot(two.page, 'wordless-continue');
  await row.locator('a').click();
  await expect.poll(() => answer(two.page).catch(() => '')).toBe(word);
  expect(await board(two.page)).toEqual(was);

  // Back at the first device: the word is gone from it, and it says why.
  await hide(one.page, false);
  await expect(one.page.locator('#difficultyNote')).toHaveText('This game was picked up somewhere else.');
  expect(await answer(one.page)).toBe('');
  await shot(one.page, 'wordless-moved');
  // Solved on the second device: one score, and nothing left to pick up anywhere.
  const saved = two.page.waitForResponse(r => /api\/leaderboard/.test(r.url()) && r.request().method() === 'POST');
  await solve(two.page);
  expect((await saved).status()).toBe(201);
  await openPage(one.page, '/wordless.html');
  await one.page.waitForTimeout(500);
  expect(await answer(one.page)).toBe('');
  expect(await one.page.evaluate(async () => (await (await fetch('/api/continue', { headers: { 'X-Profile-Token': ArcadeProfile.token() } })).json()).games.some(g => g.game === 'wordless'))).toBe(false);
  await Promise.all([one.ctx.close(), two.ctx.close()]);
});
