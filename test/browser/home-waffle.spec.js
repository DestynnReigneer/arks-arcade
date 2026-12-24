'use strict';

// The waffle on the home page: the same button and menu as on the game pages. On a phone the ? is in the menu.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const step = page => page.evaluate(() => (history.state && history.state.arksMenu) || 0);
async function home(page) {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  return problems;
}

test('the home page has the waffle between ? and Admin, the size it is in a game', async ({ page }) => {
  const problems = await home(page);
  const at = sel => page.locator(sel).boundingBox();
  const phone = test.info().project.name === 'phone';
  const waffle = await at('.ah-waffle'), lock = await at('.ah-lock');
  expect(waffle.x + waffle.width).toBeLessThan(lock.x);
  expect(Math.abs((waffle.y + waffle.height / 2) - (lock.y + lock.height / 2))).toBeLessThan(1);
  if (phone) await expect(page.locator('#helpOpen')).toBeHidden();
  else expect((await at('#helpOpen')).x).toBeLessThan(waffle.x);
  await openPage(page, '/snake.html');
  const game = await at('.ah-waffle');
  expect([game.width, game.height]).toEqual([waffle.width, waffle.height]);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('its menu opens Help on a phone and full screen everywhere, and goes away', async ({ page }) => {
  const problems = await home(page);
  const menu = page.locator('.ah-menu'), waffle = page.locator('.ah-waffle');
  await waffle.click();
  await expect(waffle).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.locator('button', { hasText: 'Full screen' })).toBeVisible();
  const help = menu.locator('button', { hasText: 'Help' });
  if (test.info().project.name === 'phone') {
    await help.click();
    await expect(page.locator('#helpModal')).toBeVisible();
    await expect(menu).toHaveCount(0);
    await page.locator('#helpClose').click();
  } else {
    await expect(help).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(waffle).toBeFocused();
  }
  await waffle.click();
  await expect(menu).toBeVisible();
  await page.mouse.click(5, 300);
  await expect(menu).toHaveCount(0);
  await expect.poll(() => step(page)).toBe(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('where the browser has no full screen, the menu still has Help', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }));
  await home(page);
  await page.locator('.ah-waffle').click();
  await expect(page.locator('.ah-menu .grid button')).toHaveText([/Notifications/, /Help/]);
});

test('Back closes the menu and stays on the page, and leaves nothing behind', async ({ page }) => {
  await quietFonts(page);
  await openPage(page, '/trophies.html');
  const problems = await home(page);
  const menu = page.locator('.ah-menu'), waffle = page.locator('.ah-waffle');
  await waffle.click();
  await expect(menu).toBeVisible();
  await page.goBack();
  await expect(menu).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/');
  // Forward has nothing to open again, and doesn't leave a step for Back to stumble on.
  await page.goForward();
  await expect.poll(() => step(page)).toBe(0);
  await expect(menu).toHaveCount(0);
  // Opened and closed a few times in a hurry, then a reload with it open: one Back still leaves the page.
  for (let i = 0; i < 6; i++) await waffle.evaluate(b => b.click());
  await expect(menu).toHaveCount(0);
  await expect.poll(() => step(page)).toBe(0);
  await waffle.click();
  await expect(menu).toBeVisible();
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => step(page)).toBe(0);
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/trophies.html');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Back in a game closes the menu first, and the game is still there', async ({ page }) => {
  await quietFonts(page);
  await openPage(page, '/');
  const problems = watchProblems(page);
  await openPage(page, '/chess.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const path = () => new URL(page.url()).pathname;
  const menu = page.locator('.ah-menu');
  // On the game's own menu.
  await page.locator('.ah-waffle').click();
  await expect(menu).toBeVisible();
  await page.goBack();
  await expect(menu).toHaveCount(0);
  await expect(page.locator('#setup')).toBeVisible();
  // In a game.
  await page.locator('#goBtn').click();
  await expect(page.locator('#game')).toBeVisible();
  await page.waitForTimeout(500);
  await page.locator('.ah-waffle').click();
  await expect(menu).toBeVisible();
  await page.waitForTimeout(500);
  await page.goBack();
  await expect(menu).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(page.locator('#game')).toBeVisible();
  // What the menu opens (the Points chart) has its own step, and Back closes that and nothing else.
  await page.locator('.ah-waffle').click();
  await menu.locator('button', { hasText: 'Points' }).click();
  await expect(page.locator('.pc-layer')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.pc-layer')).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(page.locator('#game')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#setup')).toBeVisible();
  await page.goBack();
  await expect.poll(path).toBe('/');
  expect(problems, problems.join('\n')).toEqual([]);
});

// The menu's own step has to be off, and the page has to have heard that Back, before the item runs.
test('pausing Sudoku from the menu puts it on its paused screen, with one Back to the arcade', async ({ page }) => {
  await quietFonts(page);
  await openPage(page, '/');
  const problems = watchProblems(page);
  await openPage(page, '/sudoku.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.locator('#coverBtn').click();
  const back = page.locator('.ah-back');
  await expect(back).toHaveAttribute('title', 'Back to this game\'s menu');
  await expect.poll(() => page.evaluate(() => history.state)).toEqual({ arcadeBack: 1 });
  await page.locator('.ah-waffle').click();
  await page.locator('.ah-menu button', { hasText: 'Pause' }).click();
  await expect(page.locator('.ah-menu')).toHaveCount(0);
  await expect(back).toHaveAttribute('title', 'Back to the arcade');
  await expect(page.locator('#coverBtn')).toBeVisible();
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
  expect(problems, problems.join('\n')).toEqual([]);
});

test.describe('on a TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 }, isMobile: false, hasTouch: false });
  test.beforeEach(({}, info) => info.skip(info.project.name !== 'laptop', 'once, at TV size'));

  for (const path of ['/', '/bricks.html']) {
    test(`the remote opens the menu on ${path}, it's all on the screen, and the arrows stay in it`, async ({ page }) => {
      await quietFonts(page);
      await page.goto(`${path}?tv=1`);
      await page.waitForLoadState('networkidle');
      await page.addStyleTag({ content: '.tv-overlay { display: none !important }' });   // (Set up this TV, not what this is about)
      const waffle = page.locator('.ah-waffle'), menu = page.locator('.ah-menu');
      for (let i = 0; i < 12 && !(await waffle.evaluate(b => b === document.activeElement)); i++) {
        await page.keyboard.press(await page.evaluate(() => (document.activeElement.closest('.ah') ? 'ArrowRight' : 'ArrowUp')));
        await page.waitForTimeout(60);
      }
      await expect(waffle).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(menu).toHaveClass(/open/);
      await page.waitForTimeout(400);
      const box = await menu.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(1920);
      expect(box.y + box.height).toBeLessThanOrEqual(1080);
      for (const k of ['ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowRight', 'ArrowRight']) {
        await page.keyboard.press(k);
        expect(await page.evaluate(() => !!document.activeElement.closest('.ah-menu')), k).toBe(true);
      }
      await page.goBack();
      await expect(menu).toHaveCount(0);
      await expect(waffle).toBeFocused();
      expect(new URL(page.url()).pathname).toBe(path);
    });
  }
});
