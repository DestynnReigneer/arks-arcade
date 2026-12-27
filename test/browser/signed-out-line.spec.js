'use strict';

// A page left open after its sign-in ended says so, instead of showing the person's name while their scores go down as
// a guest's. Another tab signs out, or someone else signs in there, and this page notices when you come back to it.

const { test, expect } = require('@playwright/test');
const { quietFonts, signOutTo, staying } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const as = who => ({ name: 'fake_as', value: who, url: `http://127.0.0.1:${PORT + 1}` });
async function signIn(page, path) {
  await page.goto('/auth/signin?return=' + encodeURIComponent(path));
  await page.waitForURL(u => new URL(u).pathname === path);
  await staying(page);
}
const line = page => page.locator('.signin-line');
// What coming back to a page does, without the wait between two questions.
const comeBack = page => page.evaluate(() => { const real = Date.now; Date.now = () => real() + 6000; window.dispatchEvent(new Event('focus')); Date.now = real; });

test('a page left open says when its sign-in ended', async ({ context, page }) => {
  await context.addCookies([as('alex')]);
  await quietFonts(page);
  await signIn(page, '/sudoku.html');
  const name = await page.evaluate(() => ArcadeProfile.name());
  // Still signed in: nothing shows, and asking is all it does.
  const quick = page.waitForResponse(r => new URL(r.url()).pathname === '/api/arksid/still');
  await comeBack(page);
  expect(await (await quick).json()).toEqual({ on: true, same: true });
  await expect(line(page)).toHaveCount(0);

  const other = await context.newPage();
  await quietFonts(other);
  await other.goto('/sudoku.html');
  await staying(other);
  await signOutTo(other, '/sudoku.html');

  await page.bringToFront();
  await expect(line(page)).toHaveText(new RegExp(`You're signed out, so your scores won't count for ${name}\\.`));
  // It fits the screen, under the top bar.
  const box = await line(page).boundingBox(), bar = await page.locator('.ah-bar').first().boundingBox(), size = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/signed-out-${test.info().project.name}.png` });

  // Closed, it stays closed for the same news.
  await page.waitForTimeout(600);
  await line(page).getByRole('button', { name: 'Close' }).click();
  await comeBack(page);
  await page.waitForTimeout(500);
  await expect(line(page)).toHaveCount(0);

  // Someone else signs in there: that's news, and the button makes the page theirs.
  await context.addCookies([as('milo')]);
  await signIn(other, '/sudoku.html');
  const next = await other.evaluate(() => ArcadeProfile.name());
  await page.bringToFront();
  await comeBack(page);
  await expect(line(page)).toContainText(`${next} is signed in on this device now, so scores here won't count for ${name}.`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/someone-else-${test.info().project.name}.png` });
  await page.waitForTimeout(600);   // (taps in the first half second don't count)
  await line(page).getByRole('button', { name: `Play as ${next}` }).click();
  await page.waitForLoadState('load');
  await staying(page);
  expect(await page.evaluate(() => ArcadeProfile.name())).toBe(next);
  await expect(line(page)).toHaveCount(0);
});

test('the line waits while a game is going or a window is open', async ({ context, page }) => {
  await context.addCookies([as('alex')]);
  await quietFonts(page);
  await signIn(page, '/sudoku.html');
  const help = page.locator('.tut-x');
  if (await help.isVisible().catch(() => false)) await help.click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeBack.inside)).toBe(true);

  const other = await context.newPage();
  await quietFonts(other);
  await other.goto('/sudoku.html');
  await staying(other);
  await signOutTo(other, '/trophies.html');
  await page.bringToFront();
  await comeBack(page);
  // It's there and waiting: a running puzzle, then a window over the paused one.
  await expect(line(page)).toHaveCount(1);
  await page.waitForTimeout(600);
  await expect(line(page)).toBeHidden();
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'testWindow'; d.setAttribute('role', 'dialog'); d.textContent = 'x'; document.body.append(d); });
  await page.keyboard.press('p');
  await expect.poll(() => page.evaluate(() => ArcadeBack.inside)).toBe(false);
  await page.waitForTimeout(600);
  await expect(line(page)).toBeHidden();
  await page.evaluate(() => document.getElementById('testWindow').remove());
  await expect(line(page)).toBeVisible();

  // A phone turned sideways: it stays on the screen, and clear of the top bar if that shows.
  const size = page.viewportSize();
  await page.setViewportSize({ width: Math.max(size.width, size.height), height: Math.min(size.width, size.height) });
  await page.waitForTimeout(600);
  const box = await line(page).boundingBox(), now = page.viewportSize(), bar = await page.locator('.ah-bar').first().boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(now.width);
  expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/sideways-${test.info().project.name}.png` });
});

test('Wordless makes the line wait too, and the card at the end of a game says the same thing', async ({ context, page }) => {
  await context.addCookies([as('alex')]);
  await quietFonts(page);
  await signIn(page, '/wordless.html');
  const help = page.locator('.tut-x');
  if (await help.isVisible().catch(() => false)) await help.click();
  // Past the window that asks for a level (the line waits for that one as well).
  await page.evaluate(() => document.getElementById('difficultyOverlay').classList.add('hidden'));
  // A word in progress, as far as the page can tell: Wordless says so itself in leave-asks.spec.js.
  expect(await page.evaluate(() => ArcadeBack.wouldLose)).toBe(false);
  await page.evaluate(() => { window.testLosing = true; ArcadeBack.losing(() => window.testLosing); });

  const other = await context.newPage();
  await quietFonts(other);
  await other.goto('/sudoku.html');
  await staying(other);
  await signOutTo(other, '/trophies.html');
  await page.bringToFront();
  await comeBack(page);
  await expect(line(page)).toHaveCount(1);
  await page.waitForTimeout(600);
  await expect(line(page)).toBeHidden();

  // The game ends: the card says it, whole on the screen, a sideways phone included, and the line still waits.
  const says = /You're signed out, so your scores won't count for Alex\./;
  await page.evaluate(() => { window.testLosing = false; ArcadeEnd.show({ title: 'Game over', score: 1234, detail: '3 guesses · Normal', noSave: 'Solve the word to get on the board.', again: () => {}, setup: () => {} }); });
  await expect(page.locator('.ew-card .ew-signin')).toHaveText(says);
  await page.waitForTimeout(600);
  await expect(line(page)).toBeHidden();
  const size = page.viewportSize();
  for (const [w, h] of [[size.width, size.height], [844, 390]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(300);
    const card = await page.locator('.ew-card').boundingBox(), text = await page.locator('.ew-signin').boundingBox(), again = await page.locator('.ew-play').boundingBox();
    expect(text.y + text.height).toBeLessThanOrEqual(Math.min(h, card.y + card.height));
    expect(again.y + again.height).toBeLessThanOrEqual(h);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/end-${test.info().project.name}-${w}.png` });
  }
  await page.locator('.ew-x').click();
  await expect(line(page)).toBeVisible();
});

test('a page nobody was signed in on never asks', async ({ page }) => {
  await quietFonts(page);
  let asked = 0;
  page.on('request', r => { if (new URL(r.url()).pathname === '/api/arksid/still') asked++; });
  await page.goto('/sudoku.html');
  await staying(page);
  await comeBack(page);
  await page.waitForTimeout(300);
  expect(asked).toBe(0);
});

// (`staying` in helpers.js, which the tests here lean on: a page that has answered yes once can still be about to leave.)
test('waiting for a page to stay looks again at one that has started to leave', async ({ page }) => {
  await quietFonts(page);
  await page.goto('/sudoku.html');
  await staying(page);
  const leaving = on => page.evaluate(l => { ArcadeProfile.arksId().leaving = l; }, on);
  await leaving(true);
  const stays = staying(page).then(() => 'stays');
  expect(await Promise.race([stays, page.waitForTimeout(700).then(() => 'still waiting')])).toBe('still waiting');
  await leaving(false);
  expect(await stays).toBe('stays');
});
