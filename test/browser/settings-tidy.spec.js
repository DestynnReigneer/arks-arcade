'use strict';

// Settings that used to differ between games: one Sound switch for the whole arcade, no Difficulty where it does
// nothing, one name for the family level, a button of its own for the countdown tune, and the Racer's touch
// steering only where there's a touch screen.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);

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

test('Rambler: the arcade\'s Sound switch works there too, and a lobby has no Difficulty', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('arcade.muted')) localStorage.setItem('arcade.muted', 'yes'); });
  const problems = await asGuest(page, '/rambler.html');
  expect(await page.evaluate(() => Sound.muted), 'muted in another game').toBe(true);
  await page.evaluate(() => document.getElementById('soundBtn').click());
  expect(await page.evaluate(() => localStorage.getItem('arcade.muted'))).toBe('no');

  const field = page.locator('#difficultyField');
  await expect(field).not.toHaveClass(/hidden/);
  await page.evaluate(() => document.querySelector('#modeList .no-tv[data-mode="room"]').click());
  await expect(field).toHaveClass(/hidden/);
  await page.evaluate(() => document.querySelector('#modeList [data-mode="solo"]').click());
  await expect(field).not.toHaveClass(/hidden/);
  await expect(page.locator('#profileSeg button')).toHaveText(['🧒 Family words', '🔞 Unfiltered']);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Uh-Oh: Part Deux calls its first deck Family', async ({ page }) => {
  const problems = await asGuest(page, '/partdeux.html');
  await expect(page.locator('#setup')).toContainText('Family');
  await expect(page.locator('#setup')).not.toContainText('Kids');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Know-It-All: the countdown tune has a button of its own, and the menu says On or Off', async ({ page }) => {
  const problems = await asGuest(page, '/trivia.html');
  await expect(page.locator('#tuneBtn')).toHaveText('⏳');
  await page.locator('.ah-waffle').click();
  const tune = page.locator('button[data-key="tuneBtn"]');
  await expect(tune).toContainText('On');
  await tune.click();
  await expect(tune).toContainText('Off');
  expect(await page.evaluate(() => localStorage.getItem('arcade.thinkTune'))).toBe('off');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('ARKS Racer: Steering only shows with a touch screen', async ({ page, isMobile }) => {
  const problems = await asGuest(page, '/racer.html');
  await expect(page.locator('.cab-setup')).toBeVisible();
  await expect(page.locator('.cab-setup .cab-seg > span', { hasText: 'Steering' })).toHaveCount(isMobile ? 1 : 0);
  await expect(page.locator('.cab-setup .cab-seg > span', { hasText: 'Gas' })).toHaveCount(1);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('ARKS Racer: a Slide choice saved before is not used without a touch screen', async ({ page, isMobile }) => {
  await page.addInitScript(() => localStorage.setItem('cab.racer.touch', 'slide'));
  await asGuest(page, '/racer.html');
  await expect(page.locator('.cab-setup')).toBeVisible();
  const picked = await page.evaluate(() => window.CabTest.game.opt.touch);
  expect(picked).toBe(isMobile ? 'slide' : 'tap');
});

test('Chess: the lobby shows the host\'s color whole on a phone turned sideways', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await asGuest(page, '/chess.html');
  await page.locator('#modeSeg [data-mode="host"]').click();
  await page.locator('#createBtn').click();
  await expect(page.locator('#lobbyColorSeg')).toBeVisible();
  await expect(page.locator('.qr-show')).toBeVisible();
  const box = await page.locator('#lobbyColorSeg').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(390);
});

test('Chess: someone signed in goes straight to the lobby, once', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}` });
  const page = await context.newPage();
  await quietFonts(page);
  await context.addCookies([{ name: 'fake_as', value: 'kim', url: `http://127.0.0.1:${PORT + 1}` }]);
  await page.goto('/auth/signin?return=/chess.html');
  await page.waitForURL(u => new URL(u).pathname === '/chess.html');
  await expect.poll(() => page.evaluate(() => ArcadeProfile.token() || '')).not.toBe('');
  let made = 0;
  page.on('request', q => { if (q.method() === 'POST' && new URL(q.url()).pathname === '/api/chess/rooms') made++; });
  // The answer takes a while, and nothing else on the setup screen starts meanwhile.
  await page.route('**/api/chess/rooms', async route => { await new Promise(r => setTimeout(r, 800)); await route.continue(); });
  await page.evaluate(() => { const b = document.querySelector('#modeSeg [data-mode="host"]'); b.click(); b.click(); });
  await expect.poll(() => made).toBe(1);
  await page.evaluate(() => { document.getElementById('goBtn').click(); document.querySelector('#modeSeg [data-mode="find"]').click(); });
  await expect(page.locator('#game')).toBeHidden();
  await expect(page.locator('#find')).toBeHidden();
  await expect(page.locator('#lobbyTitle')).toHaveText('Your Chess lobby');
  await expect(page.locator('#create')).toBeHidden();
  expect(made).toBe(1);
  await page.locator('#lobbyLeave').click();

  // A sign-in that has ended, with a slow answer about it: the page waits, then asks for a name like any guest's.
  await page.evaluate(() => localStorage.setItem('arksid.silentAt', String(Date.now())));   // (its hourly look at the sign-in service has been)
  await page.route('**/api/arksid/me', async route => {
    await new Promise(r => setTimeout(r, 1200));
    await route.fulfill({ json: { on: true, signedIn: false, deviceChecked: true, guestAllowed: true } });
  });
  await page.goto('/chess.html?go=create');
  await expect(page.locator('#create')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#hostNameRow')).toBeVisible();
  expect(made).toBe(1);
  await context.close();
});
