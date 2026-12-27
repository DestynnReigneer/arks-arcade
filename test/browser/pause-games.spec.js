'use strict';

// A paused game, in the games that keep one the same way Space Sharks does (public/paused.js): Back, a reload
// or the page closing pauses the game and keeps it, it waits on the start screen with Continue and New game,
// picking it up counts 3, 2, 1 first, and New game asks before it's erased. Space Sharks has its own, longer
// file (sharks-pause.spec.js); what the arcade keeps for a profile is the server's job (test/continue.test.js).

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const state = page => page.evaluate(() => document.body.dataset.state);

// hook: the page's test handle. start: gets a game going. score: plays until there are points worth keeping,
// without the game being able to end meanwhile. line: what the start screen says about the paused game.
const GAMES = [
  {
    name: 'Snake', path: '/snake.html', id: 'snake', hook: 'SnakeTest', startKey: 'ArrowUp', title: 'Snake',
    line: /Paused with [\d,]+ apples? and [\d,]+ points?\./,
    // (Wrap-around, so a wall can't end it, and an apple two squares ahead of the snake.)
    score: page => page.evaluate(() => {
      const g = SnakeTest.game(), h = g.snake[0], [dx, dy] = SnakeTest.engine.DIRS[g.queue[0] || g.dir];
      g.mode = 'wrap';
      g.food = { x: (h.x + dx * 2 + g.cols) % g.cols, y: (h.y + dy * 2 + g.rows) % g.rows };
    })
  },
  {
    name: 'Block Drop', path: '/blocks.html', id: 'blocks', hook: 'BlocksTest', startKey: 'ArrowUp', title: 'Block Drop',
    line: /Paused on level 1 with [\d,]+ points?\./,
    // (Holding down pays a point a row.)
    score: async page => { await page.keyboard.down('ArrowDown'); await page.waitForTimeout(250); await page.keyboard.up('ArrowDown'); }
  },
  {
    name: 'Brick Breaker', path: '/bricks.html', id: 'bricks', hook: 'BricksTest', startKey: ' ', title: 'Brick Breaker',
    line: /Paused on level 1 with [\d,]+ points?\./,
    // (The paddle follows the ball, and a ball that gets near the bottom is sent back up, so it can't be lost
    // meanwhile even when a slow machine holds the timer back: a lost ball goes back on the paddle, and
    // Continue has no count there. The paddle can be moved during the count.)
    skip: ['paddle'],
    score: page => page.evaluate(() => setInterval(() => {
      const g = BricksTest.game();
      if (!g.balls[0] || BricksTest.state() !== 'playing') return;
      g.paddle.x = g.balls[0].x;
      for (const ball of g.balls) if (!ball.stuck && ball.vy > 0 && ball.y > g.paddle.y - 60) ball.vy = -ball.vy;
    }, 8))
  }
];

test('Brick Breaker: a pause before the first launch keeps nothing, and Back still leaves for the arcade', async ({ page }) => {
  await quietFonts(page);
  await openPage(page, '/');
  await openPage(page, '/bricks.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
  await expect(async () => {
    await page.keyboard.press('p');
    await expect.poll(() => page.evaluate(() => BricksTest.state()), { timeout: 1500 }).toBe('paused');
  }).toPass({ timeout: 10000 });
  await page.keyboard.press('p');
  expect(await page.evaluate(() => BricksTest.state())).toBe('ready');
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.bricks.')).length)).toBe(0);
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
});

for (const G of GAMES) {
  const inner = page => page.evaluate(h => window[h].state(), G.hook);
  const points = page => page.evaluate(h => window[h].game().score, G.hook);
  const kept = page => page.evaluate(id => Object.keys(localStorage).filter(k => k.startsWith(`paused.${id}.`)).length, G.id);

  async function open(page) {
    await quietFonts(page);
    await openPage(page, '/');
    await openPage(page, G.path);
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
  }
  async function play(page) {
    await expect(async () => {
      await page.keyboard.press(G.startKey);
      await expect.poll(() => state(page), { timeout: 1500 }).toBe('playing');
    }).toPass({ timeout: 10000 });
    await G.score(page);
    await expect.poll(() => points(page), { timeout: 30000 }).toBeGreaterThan(0);
  }

  test(`${G.name}: Back pauses the game and keeps it, and Continue counts down before it moves again`, async ({ page }) => {
    const problems = watchProblems(page);
    await open(page);
    await expect(page.locator('#continueBtn')).toBeHidden();
    await play(page);
    await page.goBack();
    await expect.poll(() => state(page)).toBe('held');
    expect(new URL(page.url()).pathname).toBe(G.path);
    const before = await points(page);
    await expect(page.locator('#stageMsg')).toContainText(G.title);
    await expect(page.locator('#stageMsg')).toContainText(G.line);
    await expect(page.locator('#continueBtn')).toBeVisible();
    await expect(page.locator('#newBtn')).toBeVisible();
    expect(await kept(page)).toBe(1);
    // Nothing moves while it waits.
    const still = () => page.evaluate(([h, skip]) => { const f = window[h].engine.freeze(window[h].game()); for (const k of skip) delete f[k]; return JSON.stringify(f); }, [G.hook, G.skip || []]);
    const frozen = await still();
    await page.waitForTimeout(500);
    expect(await still()).toBe(frozen);

    // Continue: the kept copy goes, a 3, 2, 1 shows at the top of the game, and then it moves.
    await page.locator('#continueBtn').click();
    expect(await inner(page)).toBe('counting');
    expect(await kept(page)).toBe(0);
    await expect(page.locator('.paused-count')).toBeVisible();
    expect(await still()).toBe(frozen);
    await expect.poll(() => inner(page), { timeout: 20000 }).toBe('playing');
    await expect(page.locator('.paused-count')).toHaveCount(0);
    expect(await points(page)).toBeGreaterThanOrEqual(before);

    // The game's own pause keeps it too, and pausing during the count stops the count.
    await page.keyboard.press('p');
    expect(await inner(page)).toBe('paused');
    expect(await kept(page)).toBe(1);
    await page.keyboard.press('p');
    expect(await inner(page)).toBe('counting');
    await page.keyboard.press('p');
    expect(await inner(page)).toBe('paused');
    await expect(page.locator('.paused-count')).toHaveCount(0);
    expect(await kept(page)).toBe(1);

    // From the start screen with a paused game, Back leaves for the arcade and the game is still kept.
    await page.goBack();
    await expect.poll(() => state(page)).toBe('held');
    await page.goBack();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/');
    expect(await kept(page)).toBe(1);
    expect(problems, problems.join('\n')).toEqual([]);
  });

  test(`${G.name}: a reload comes back to the same game, and New game asks before it is erased`, async ({ page }) => {
    await open(page);
    await play(page);
    const before = await points(page);
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect.poll(() => state(page)).toBe('held');
    expect(await points(page)).toBeGreaterThanOrEqual(before);
    await expect(page.locator('#score')).toHaveText((await points(page)).toLocaleString('en-US'));

    const card = page.locator('.ab-confirm');
    await page.locator('#newBtn').click();
    await expect(card).toContainText('You have a paused game. Starting a new game will erase it.');
    await card.getByRole('button', { name: 'Cancel' }).click();
    expect(await state(page)).toBe('held');
    expect(await kept(page)).toBe(1);
    // The device's Back is Cancel too: the page stays, and nothing is erased.
    await page.locator('#newBtn').click();
    await expect(card).toHaveCount(1);
    await page.evaluate(() => history.back());
    await expect(card).toHaveCount(0);
    expect(await state(page)).toBe('held');
    expect(await kept(page)).toBe(1);
    // While the card is up the keyboard is the card's: P does nothing, and Enter on Cancel only closes it.
    await page.locator('#newBtn').click();
    await page.keyboard.press('p');
    await card.getByRole('button', { name: 'Cancel' }).focus();
    await page.keyboard.press('Enter');
    await expect(card).toBeHidden();
    expect(await inner(page)).toBe('held');
    expect(await kept(page)).toBe(1);
    // P continues from the start screen with the focus where it starts, on Continue.
    await page.locator('#continueBtn').focus();
    await page.keyboard.press('p');
    expect(await inner(page)).toBe('counting');
    await page.keyboard.press('p');
    await page.goBack();
    await expect.poll(() => state(page)).toBe('held');
    await page.locator('#newBtn').click();
    await card.getByRole('button', { name: 'Start a new game anyway' }).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => state(page)).toBe('ready');
    expect(await points(page)).toBe(0);
    expect(await kept(page)).toBe(0);
    await expect(page.locator('#continueBtn')).toBeHidden();

    // A kept game that can't be read is dropped, and the start screen is a fresh one.
    await page.evaluate(id => localStorage.setItem(`paused.${id}.${ArcadePaused.owner()}`, JSON.stringify({ state: { v: 1, score: 'lots' }, detail: 'x', at: Date.now(), stamp: 'aaaaaaaa', sent: false })), G.id);
    await page.reload();
    await page.waitForLoadState('networkidle');
    expect(await state(page)).toBe('ready');
    await expect.poll(() => kept(page)).toBe(0);
  });
}
