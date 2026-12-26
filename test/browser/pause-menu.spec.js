'use strict';

// A paused game waiting on the start screen: the top bar's menu says Keep going there (it used to say Pause), and
// pressing it carries the game on. And in Block Drop the 3, 2, 1 stays beside the well, off the piece that starts at
// the top of it.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

const state = page => page.evaluate(() => document.body.dataset.state);
async function open(page, path) {
  await quietFonts(page);
  await openPage(page, '/');
  await openPage(page, path);
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
}
// key: starts a game. going: what the page calls a game that's being played. says: the menu's words for carrying on.
const GAMES = [
  { name: 'Block Drop', path: '/blocks.html', key: 'ArrowUp', going: 'playing', says: 'Keep going' },
  { name: 'Snake', path: '/snake.html', key: 'ArrowUp', going: 'playing', says: 'Keep going' },
  { name: 'Brick Breaker', path: '/bricks.html', key: ' ', going: 'playing', says: 'Keep going' },
  { name: 'Space Sharks', path: '/sharks.html', key: ' ', going: 'playing', says: 'Keep going' },
  { name: 'Dino Dash', path: '/dino.html', key: ' ', going: 'running', says: 'Keep running' }
];
async function play(page, G) {
  await expect(async () => {
    await page.keyboard.press(G.key);
    await expect.poll(() => state(page), { timeout: 1500 }).toBe(G.going);
  }).toPass({ timeout: 10000 });
}

for (const G of GAMES) {
  test(`${G.name}: with a paused game waiting, the menu says ${G.says}, and that carries it on`, async ({ page }) => {
    await open(page, G.path);
    await play(page, G);
    await page.waitForTimeout(300);
    await page.goBack();
    await expect.poll(() => state(page)).toBe('held');
    await page.locator('.ah-waffle').click();
    const go = page.locator('.ah-menu button', { hasText: G.says });
    await expect(go).toBeVisible();
    await expect(page.locator('.ah-menu button', { hasText: /Pause/ })).toHaveCount(0);
    if (process.env.PAUSED_SHOTS) await page.screenshot({ path: `${process.env.PAUSED_SHOTS}/menu-${G.path.slice(1, -5)}-${test.info().project.name}.png` });
    await go.click();
    await expect.poll(() => state(page), { timeout: 20000 }).not.toBe('held');
    // Moving again, the menu's item is Pause.
    await expect(page.locator('#pauseBtn')).toHaveText('⏸');
  });
}

test('Block Drop: the 3, 2, 1 is beside the well, never over the piece at the top of it', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone', 'the sizes are set here, so one project is enough');
  test.setTimeout(90000);
  await open(page, '/blocks.html');
  await play(page, GAMES[0]);
  for (const [width, height] of [[844, 390], [740, 334], [568, 320], [390, 844], [320, 568], [768, 1024], [1366, 768]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);
    if (await page.evaluate(() => BlocksTest.state()) !== 'paused') await page.keyboard.press('p');
    await expect.poll(() => page.evaluate(() => BlocksTest.state())).toBe('paused');
    // A new piece, right where it starts.
    await page.evaluate(() => { const g = BlocksTest.game(); g.piece = { ...g.piece, x: 3, y: BlocksTest.engine.HIDDEN }; });
    await page.keyboard.press('p');
    const at = await page.evaluate(() => {
      const ring = document.querySelector('.paused-count'), cv = document.getElementById('canvas').getBoundingClientRect();
      ring.style.animation = 'none';
      const r = ring.getBoundingClientRect(), c = cv.width / 18.6;   // (blocks.js: 4.3 squares of hold, then the well)
      return { state: BlocksTest.state(), left: r.left - cv.left, right: r.right - cv.left, top: r.top - cv.top, bottom: r.bottom - cv.bottom, well: c * 4.3, hold: c * 4.4 };
    });
    expect(at.state).toBe('counting');
    expect(at.right, `${width}x${height}: left of the well`).toBeLessThanOrEqual(at.well + 0.5);
    expect(at.left, `${width}x${height}: on the game`).toBeGreaterThanOrEqual(-0.5);
    expect(at.top, `${width}x${height}: under the held piece`).toBeGreaterThanOrEqual(at.hold - 0.5);
    expect(at.bottom, `${width}x${height}`).toBeLessThanOrEqual(0);
    if (process.env.PAUSED_SHOTS) await page.screenshot({ path: `${process.env.PAUSED_SHOTS}/ring-${width}x${height}.png` });
    await page.keyboard.press('p');
  }
});
