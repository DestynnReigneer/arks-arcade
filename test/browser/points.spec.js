'use strict';

// The Points chart (public/points.js): Points in the top bar's menu opens a chart of how the game scores. It
// scrolls inside itself while the page behind stays put, the game waits while it's open, and Back closes only the
// chart: the game is still there, exactly where it was.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

// Who's playing? comes up first: play as a guest, and wait for the card to go.
async function asGuest(page) {
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.locator('.apf').getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf.open')).toHaveCount(0);
}
async function intoGame(page, path) {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/');
  await openPage(page, path);
  await asGuest(page);
  return problems;
}
async function openChart(page) {
  await page.locator('.ah-waffle').click();
  await page.locator('.ah-menu').getByRole('button', { name: /Points/ }).click();
  await expect(page.locator('.pc-layer')).toBeVisible();
  // A tap in the first moment after it opens is taken for the second tap of a double tap and closes nothing,
  // so wait the way a person would before tapping it.
  await page.waitForTimeout(450);
}
const chart = page => page.locator('.pc-layer');

test('Snake: the chart pauses the game, and Back closes only the chart', async ({ page }) => {
  // Wrap-around, so the snake heading straight up can't run into a wall while the test watches it (the countdown
  // after the chart adds a few seconds).
  await page.addInitScript(() => { try { localStorage.setItem('snake.mode', 'wrap'); } catch { /* none */ } });
  const problems = await intoGame(page, '/snake.html');
  // Start a run, pressed again if the guest card was still closing.
  await expect(async () => {
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => page.evaluate(() => window.SnakeTest.state()), { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });

  await openChart(page);
  await expect(page.locator('.pc-title')).toHaveText('Snake points');
  await expect(chart(page).locator('td').first()).toHaveText('🍎 Apple');
  // The numbers are the engine's.
  const apple = await page.evaluate(() => String(SnakeEngine.APPLE_POINTS * SnakeEngine.SPEEDS.fast.mult));
  await expect(chart(page).locator('tr', { hasText: 'Apple' }).locator('td').last()).toHaveText(apple);

  // The snake doesn't move while the chart is up.
  const head = () => page.evaluate(() => { const g = window.SnakeTest.game(); return `${g.snake[0].x},${g.snake[0].y},${g.ticks}`; });
  const before = await head();
  await page.waitForTimeout(700);
  expect(await head()).toBe(before);
  // Keys don't reach the game either. (The arrow that started the run can still be waiting in the queue, since
  // the snake hasn't moved since, so compare the queue before and after.)
  const queue = () => page.evaluate(() => JSON.stringify(window.SnakeTest.game().queue));
  const queued = await queue();
  await page.keyboard.press(queued.includes('left') ? 'ArrowRight' : 'ArrowLeft');
  expect(await queue()).toBe(queued);

  // The column of the speed being played lights up, and the other speeds dim.
  const speedName = await page.evaluate(() => SnakeEngine.SPEEDS[window.SnakeTest.game().speed].label);
  await expect(chart(page).locator('thead th.pc-on')).toHaveText(speedName);
  await expect(chart(page).locator('thead th.pc-on')).toHaveCount(1);

  // Back closes the chart, and the game is still there (not sent back to its start screen). It counts 3, 2, 1
  // before the snake moves again, the same as carrying on from Pause, so nobody loses a life to a surprise.
  await page.goBack();
  await expect(chart(page)).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/snake.html');
  expect(await page.evaluate(() => window.SnakeTest.state())).toBe('counting');
  await expect(page.locator('#stage .paused-count')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await head()).toBe(before);
  await expect.poll(() => page.evaluate(() => window.SnakeTest.state()), { timeout: 6000 }).toBe('playing');
  await expect(page.locator('#stage .paused-count')).toHaveCount(0);
  await expect.poll(head).not.toBe(before);

  // Back from the game works as it always has: the game is kept on its start screen.
  await page.goBack();
  await expect.poll(() => page.evaluate(() => window.SnakeTest.state())).toBe('held');
  expect(new URL(page.url()).pathname).toBe('/snake.html');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Words with Family on a small phone: the chart scrolls inside itself, and Back closes it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/');
  await openPage(page, '/crisscross.html');
  await asGuest(page);
  const pageY = await page.evaluate(() => window.scrollY);

  await openChart(page);
  await expect(page.locator('.pc-title')).toHaveText('Words with Family points');
  const body = page.locator('.pc-body');
  // The card fits the screen, and the table runs past it, so it scrolls.
  const box = await page.locator('.pc-card').boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(640);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  const sizes = await body.evaluate(b => ({ s: b.scrollHeight, c: b.clientHeight }));
  expect(sizes.s).toBeGreaterThan(sizes.c);
  await expect(body).toHaveClass(/pc-more-bottom/);
  // A swipe (the mouse wheel stands in for it) scrolls the chart, not the page.
  await body.hover();
  await page.mouse.wheel(0, 400);
  await expect.poll(() => body.evaluate(b => b.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(pageY);
  // The last row can be reached: nothing is hidden on a small screen.
  await body.evaluate(b => { b.scrollTop = b.scrollHeight; });
  await expect(page.locator('.pc-tip')).toBeInViewport();

  await page.goBack();
  await expect(chart(page)).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/crisscross.html');
  // Nothing extra was left in the history: one more Back leaves for the arcade.
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the chart closes with its ✕, Esc and a tap outside, and leaves no step behind', async ({ page }) => {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/');
  await openPage(page, '/crisscross.html');
  await asGuest(page);
  const length = await page.evaluate(() => history.length);

  await openChart(page);
  await expect(page.locator('.pc-title')).toHaveText('Words with Family points');
  await expect(chart(page).locator('tr', { hasText: 'Q - Z' }).locator('td').last()).toHaveText('10');
  await page.locator('.pc-x').click();
  await expect(chart(page)).toHaveCount(0);

  await openChart(page);
  await page.keyboard.press('Escape');
  await expect(chart(page)).toHaveCount(0);

  await openChart(page);
  await page.mouse.click(4, 4);
  await expect(chart(page)).toHaveCount(0);

  // Each close took its own history step back off, so Back still leaves for the arcade in one press.
  await expect.poll(() => page.evaluate(() => history.state && history.state.arcadePoints)).toBeFalsy();
  expect(await page.evaluate(() => history.length)).toBeGreaterThanOrEqual(length);
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Tower Defense on a small phone: Easy, Medium and Hard stand right above the waves too', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await quietFonts(page);
  await openPage(page, '/towers.html');
  await asGuest(page);
  await openChart(page);
  const group = chart(page).locator('tr.pc-group', { hasText: 'Waves and winning' });
  await expect(group.locator('td')).toHaveText(['Waves and winning', 'Easy', 'Medium', 'Hard']);
  // Each name sits over its own column of numbers.
  const mids = row => row.locator('td.pc-v').evaluateAll(l => l.map(td => Math.round(td.getBoundingClientRect().right)));
  expect(await mids(group)).toEqual(await mids(chart(page).locator('tr', { hasText: 'Win the map' })));
  await expect(chart(page).locator('tr.pc-note td')).toHaveText('Clearing wave 5 on Easy pays 100 × 5 = 500.');
});

test('a game with no points has no Points in its menu', async ({ page }) => {
  await quietFonts(page);
  await openPage(page, '/sudoku.html');
  await asGuest(page);
  await page.locator('.ah-waffle').click();
  await expect(page.locator('.ah-menu')).toBeVisible();
  await expect(page.locator('.ah-menu').getByRole('button', { name: /Points/ })).toHaveCount(0);
});

// The chart's history step and ArcadeBack's (topbar.js) never pop each other. The screen can change under the
// open chart (a slow reply, a game picked up); ArcadeBack waits until the chart has closed before it adds or
// takes away its own step.
test('Chess: the screen leaving setup under the chart, then ✕, keeps the game, and Back goes to setup', async ({ page }) => {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/');
  await openPage(page, '/chess.html');
  await asGuest(page);
  await expect(page.locator('#setup')).toBeVisible();
  await openChart(page);
  // The game starts under the chart, the way a slow reply or a resumed game would start it.
  await page.evaluate(() => document.getElementById('goBtn').click());
  await expect(page.locator('#game')).toBeVisible();
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => history.state)).toEqual({ arcadePoints: 1 });
  await page.locator('.pc-x').click();
  await expect(chart(page)).toHaveCount(0);
  await page.waitForTimeout(700);
  await expect(page.locator('#game')).toBeVisible();
  await expect.poll(() => page.evaluate(() => history.state && history.state.arcadeBack)).toBe(1);
  await page.goBack();
  await expect(page.locator('#setup')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/chess.html');
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Chess: the screen going back to setup under the chart, then ✕, and one Back leaves for the arcade', async ({ page }) => {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/');
  await openPage(page, '/chess.html');
  await asGuest(page);
  await page.locator('#goBtn').click();
  await expect(page.locator('#game')).toBeVisible();
  await expect.poll(() => page.evaluate(() => history.state && history.state.arcadeBack)).toBe(1);
  await openChart(page);
  await page.evaluate(() => document.getElementById('quitBtn').click());
  await expect(page.locator('#setup')).toBeVisible();
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => history.state)).toEqual({ arcadePoints: 1 });
  await page.locator('.pc-x').click();
  await expect(chart(page)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!(history.state && history.state.arcadeBack))).toBe(false);
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
  expect(problems, problems.join('\n')).toEqual([]);
});

// The results of a game that ends under the chart wait until it closes (end-window.js), and the chart keeps its
// own keys and taps while results wait in the menu.
test('Brick Breaker: a game ending under the chart waits for it, and the chart keeps its keys and taps', async ({ page }) => {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/bricks.html');
  await asGuest(page);
  const card = page.locator('.ew-layer');

  // Ends under the chart, closed with ✕: then the results come up.
  await openChart(page);
  await page.evaluate(() => window.ShellTest.over({ score: 0 }));
  await page.waitForTimeout(400);
  await expect(card).toBeHidden();
  await page.locator('.pc-x').click();
  await expect(chart(page)).toHaveCount(0);
  await expect(card).toBeVisible();
  await page.locator('.ew-x').click();
  await expect(card).toBeHidden();

  // Ends under the chart again, closed with a tap outside it.
  await openChart(page);
  await page.evaluate(() => window.ShellTest.over({ score: 0 }));
  await page.waitForTimeout(400);
  await page.mouse.click(4, 4);
  await expect(chart(page)).toHaveCount(0);
  await expect(card).toBeVisible();
  await page.locator('.ew-x').click();
  await expect(card).toBeHidden();

  // With the results put away in the menu, Enter and Esc belong to the chart, not to the results.
  await openChart(page);
  await page.keyboard.press('Enter');
  await expect(chart(page)).toHaveCount(0);
  await expect(card).toBeHidden();
  await openChart(page);
  await page.keyboard.press('Escape');
  await expect(chart(page)).toHaveCount(0);
  await expect(card).toBeHidden();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Bucket Drop: the chart pauses the game, and Resume counts down', async ({ page }) => {
  test.setTimeout(90000);
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/bucketdrop.html');
  await asGuest(page);
  await page.locator('.cab-go').click();
  const phase = () => page.evaluate(() => CabTest.state().phase);
  await expect.poll(phase).toMatch(/^(count|play)$/);
  await openChart(page);
  await expect(page.locator('.pc-title')).toHaveText('Bucket Drop points');
  await expect.poll(phase).toBe('paused');
  await page.locator('.pc-x').click();
  await expect(chart(page)).toHaveCount(0);
  expect(await phase()).toBe('paused');
  await page.evaluate(() => document.querySelector('.cab-pause').click());
  await expect.poll(phase).toBe('count');
  expect(problems, problems.join('\n')).toEqual([]);
});

// A reload with the chart open leaves the browser on the chart's history step with nothing open. The page steps
// off it as it loads, so the first Back still goes where it should.
test('a reload with the chart open: the first Back still leaves for the arcade', async ({ page }) => {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/');
  await openPage(page, '/crisscross.html');
  await asGuest(page);
  await openChart(page);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(chart(page)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!(history.state && history.state.arcadePoints))).toBe(false);
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
  expect(problems, problems.join('\n')).toEqual([]);
});

// ---- 2026-12-22: what waits while the chart is open ------------------------------------------------------------

test('Tower Defense: the difficulty being played lights up, and closing counts 3, 2, 1', async ({ page }) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => { try { localStorage.setItem('towers.mode', 'free'); localStorage.setItem('towers.map', 'snail'); localStorage.setItem('towers.level', 'hard'); } catch { /* none */ } });
  const problems = await intoGame(page, '/towers.html');
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.waitForFunction(() => window.TowersTest);

  // On the setup screen nothing is being played, so no column stands out.
  await openChart(page);
  await expect(chart(page).locator('.pc-on')).toHaveCount(0);
  await page.locator('.pc-x').click();
  await expect(chart(page)).toHaveCount(0);

  // A map on Hard, begun with a tower.
  await page.locator('#playBtn').click();
  await expect.poll(() => page.evaluate(() => window.TowersTest.state().screen)).toBe('play');
  await page.evaluate(() => { const sq = window.TowersTest.free(); window.TowersTest.setGold(9999); window.TowersTest.build('archer', sq.x, sq.y); });
  await openChart(page);
  await expect(chart(page).locator('thead th.pc-on')).toHaveText('Hard');
  await expect(chart(page).locator('tr.pc-group td.pc-on')).toHaveText('Hard');
  const win = chart(page).locator('tr', { hasText: 'Win the map' });
  await expect(win.locator('td.pc-on')).toHaveCount(1);
  const dim = await win.locator('td.pc-v').evaluateAll(l => l.map(td => Number(getComputedStyle(td).opacity)));
  expect(dim.filter(o => o < 0.5)).toHaveLength(2);
  expect(dim.filter(o => o === 1)).toHaveLength(1);
  // The Hard column is the last one, right where its name is.
  expect(await win.locator('td.pc-v').last().evaluate(td => td.classList.contains('pc-on'))).toBe(true);

  // Closed: the level counts down before the monsters move again.
  await page.locator('.pc-x').click();
  await expect(chart(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.TowersTest.state().counting)).toBe(true);
  await expect(page.locator('#stage .paused-count')).toBeVisible();
  await expect.poll(() => page.evaluate(() => { const s = window.TowersTest.state(); return !s.counting && !s.paused; }), { timeout: 6000 }).toBe(true);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Chess: the level of a game against the computer lights up', async ({ page }) => {
  const problems = await intoGame(page, '/chess.html');
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator('#levelSeg [data-level="medium"]').click();
  await page.locator('#goBtn').click();
  await expect(page.locator('#game')).toBeVisible();
  await openChart(page);
  await expect(chart(page).locator('thead th.pc-on')).toHaveText('Medium');
  expect(problems, problems.join('\n')).toEqual([]);
});

// The clock on the page, read while the chart is open: it mustn't move.
async function clockStands(page, read, wait = 2500) {
  await openChart(page);
  const before = await read();
  await page.waitForTimeout(wait);
  expect(await read()).toBe(before);
  await page.locator('.pc-x').click();
  await expect(chart(page)).toHaveCount(0);
  return before;
}

test('Rambler on your own: the clock waits while the chart is open', async ({ page }) => {
  test.setTimeout(60000);
  const problems = await intoGame(page, '/rambler.html');
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator('#modeList .mode[data-mode="solo"]').click();
  await page.locator('#startBtn').click();
  await expect(page.locator('#clock')).toBeVisible();
  await page.waitForTimeout(1200);
  const clock = () => page.locator('#clock').textContent();
  const secs = t => { const [m, s] = t.split(':').map(Number); return m * 60 + s; };
  const held = await clockStands(page, clock);
  // It carries on from where it was, not from where it would have been.
  await expect.poll(async () => secs(await clock()), { timeout: 4000 }).toBeLessThan(secs(held));
  expect(secs(await clock())).toBeGreaterThanOrEqual(secs(held) - 2);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Shuffle Scuffle on your own: the round\'s clock waits, on the page and on the server', async ({ page }) => {
  test.setTimeout(60000);
  const problems = await intoGame(page, '/scuffle.html');
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.getByRole('button', { name: /Free play/ }).click();
  const started = page.waitForResponse(r => /\/api\/scuffle\/solo$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
  await page.locator('#goBtn').click();
  const id = (await (await started).json()).gameId;
  await expect(page.locator('#play')).toBeVisible();
  await page.waitForTimeout(1200);
  const ends = async () => (await (await page.request.get(`/api/scuffle/solo/${id}`)).json()).round.endsAt;
  const was = await ends();
  const clock = () => page.locator('#clock').textContent();
  const secs = t => { const [m, s] = t.split(':').map(Number); return m * 60 + s; };
  const held = await clockStands(page, clock);
  // The server added the time the chart was open to the round.
  await expect.poll(ends).toBeGreaterThanOrEqual(was + 2000);
  expect(secs(await clock())).toBeGreaterThanOrEqual(secs(held) - 2);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Know-It-All on your own: the question\'s clock waits while the chart is open', async ({ page }) => {
  test.setTimeout(60000);
  const problems = await intoGame(page, '/trivia.html');
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  const next = page.locator('.steps-next');
  if (await next.isVisible().catch(() => false)) await next.click();
  await page.locator('#goBtn').click();
  await expect(page.locator('#answers button:not([disabled])').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(800);
  const fill = () => page.locator('#qTimerFill').evaluate(el => el.style.transform);
  const held = await clockStands(page, fill);
  const scale = t => Number(/scaleX\(([\d.]+)\)/.exec(t)[1]);
  await expect.poll(async () => scale(await fill()), { timeout: 4000 }).toBeLessThan(scale(held));
  expect(scale(await fill())).toBeGreaterThan(scale(held) - 0.2);
  // The question didn't run out of time under the chart.
  await expect(page.locator('#qStatus')).not.toContainText('Out of time');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Wordless: the speed bonus\'s clock waits while the chart is open', async ({ page }) => {
  const problems = await intoGame(page, '/wordless.html');
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  const pick = page.locator('#difficultyChoices button').first();
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('[id^="tile-0-"]').first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.WordlessTest.elapsed())).toBeGreaterThan(0);
  await openChart(page);
  const before = await page.evaluate(() => window.WordlessTest.elapsed());
  await page.waitForTimeout(2500);
  // (It's checked five times a second, so it can creep by a fraction of a second.)
  expect(await page.evaluate(() => window.WordlessTest.elapsed())).toBeLessThan(before + 600);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('turning the phone with the chart open works out the "more below" fade again', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const problems = await intoGame(page, '/crisscross.html');
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await openChart(page);
  const body = page.locator('.pc-body');
  await expect(body).toHaveClass(/pc-more-bottom/);
  // Upright: a card tall enough to show everything has nothing below.
  await page.setViewportSize({ width: 390, height: 1400 });
  await expect(body).not.toHaveClass(/pc-more-bottom/);
  // Sideways again: the fade comes back.
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(body).toHaveClass(/pc-more-bottom/);
  // And the ResizeObserver alone does it, without a resize event: the card is squeezed by hand.
  await page.setViewportSize({ width: 390, height: 1400 });
  await expect(body).not.toHaveClass(/pc-more-bottom/);
  await page.evaluate(() => { document.querySelector('.pc-card').style.maxHeight = '260px'; });
  await expect(body).toHaveClass(/pc-more-bottom/);
  expect(problems, problems.join('\n')).toEqual([]);
});

// ---- a wait the server never hears the end of -------------------------------------------------------------------

// The page's release of the server's wait is lost: the page's own clock, which waited exactly as long as the chart
// was open, still runs out, and the round ends.
test('Shuffle Scuffle on your own: a lost release still lets the round end', async ({ page }) => {
  test.setTimeout(60000);
  await page.clock.install();
  const problems = await intoGame(page, '/scuffle.html');
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.getByRole('button', { name: /Free play/ }).click();
  await page.locator('#goBtn').click();
  await expect(page.locator('#play')).toBeVisible();
  await page.route('**/api/scuffle/solo/*/hold', route => (/"on":false/.test(route.request().postData() || '') ? route.abort() : route.continue()));
  await openChart(page);
  await page.waitForTimeout(800);
  await page.locator('.pc-x').click();
  await expect(chart(page)).toHaveCount(0);
  // Past the end of the round on this page's clock.
  await page.clock.fastForward(95000);
  await expect(page.locator('#reveal')).toBeVisible({ timeout: 15000 });
  expect(problems.filter(p => !/\/hold|ERR_FAILED/.test(p)), problems.join('\n')).toEqual([]);
});

// A reload with the chart open leaves the server's clock waiting. Going back into the daily ends the wait.
test('Shuffle Scuffle daily: a reload with the chart open, then back in, and the round\'s clock runs again', async ({ browser }, info) => {
  test.skip(info.project.name !== 'laptop', 'one signed-in person is enough');
  test.setTimeout(60000);
  const FAKE = `http://localhost:${Number(process.env.BROWSER_TEST_PORT || 3101) + 1}`;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await quietFonts(page);
  const problems = watchProblems(page);
  const signed = await fetch(FAKE + '/test/next-once', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ as: 'milo' }) }).then(r => r.json());
  expect(signed.ok).toBe(true);
  await page.goto('/auth/signin?return=/scuffle.html');
  await page.waitForURL(u => new URL(u).pathname === '/scuffle.html');
  await page.waitForLoadState('networkidle');
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator('#modeSeg [data-mode="daily"]').click();
  const started = page.waitForResponse(r => /\/api\/scuffle\/solo$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
  await page.locator('#goBtn').click();
  const id = (await (await started).json()).gameId;
  await expect(page.locator('#play')).toBeVisible();
  const view = async () => (await (await page.request.get(`/api/scuffle/solo/${id}`)).json());
  await openChart(page);
  await expect.poll(async () => (await view()).round.held).toBe(true);

  await page.reload();
  await page.waitForLoadState('networkidle');
  expect((await view()).round.held).toBe(true);   // nobody told the server
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator('#modeSeg [data-mode="daily"]').click();
  await page.locator('#goBtn').click();
  await expect(page.locator('#play')).toBeVisible();
  const back = await view();
  expect(back.round.held).toBe(false);
  expect(back.phase).toBe('playing');
  // The clock on the page moves again.
  const clock = () => page.locator('#clock').textContent();
  const was = await clock();
  await expect.poll(clock, { timeout: 4000 }).not.toBe(was);
  expect(problems, problems.join('\n')).toEqual([]);
  await ctx.close();
});

// A Marathon run whose release is lost: the run still ends when this page's clock runs out.
test('Rambler Marathon: a lost release still lets the run end', async ({ page }) => {
  test.setTimeout(60000);
  await page.clock.install();
  const problems = await intoGame(page, '/rambler.html');
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator('#modeList .mode[data-mode="marathon"]').click();
  await page.locator('#startBtn').click();
  await expect(page.locator('#marathonScreen')).toBeVisible();
  await page.route('**/api/rambler/marathon/*/hold', route => (/"on":false/.test(route.request().postData() || '') ? route.abort() : route.continue()));
  await openChart(page);
  await page.waitForTimeout(800);
  await page.locator('.pc-x').click();
  await expect(chart(page)).toHaveCount(0);
  await page.clock.fastForward(10 * 60 * 1000);
  await expect(page.locator('#maraResultsScreen')).toBeVisible({ timeout: 15000 });
  expect(problems.filter(p => !/\/hold|ERR_FAILED/.test(p)), problems.join('\n')).toEqual([]);
});

// ---- while a clock waits, what's being solved is hidden --------------------------------------------------------

const VEILED = {
  wordless: {
    path: '/wordless.html', hidden: ['#board', '#keyboard'],
    start: async page => {
      const pick = page.locator('#difficultyChoices button').first();
      if (await pick.isVisible().catch(() => false)) await pick.click();
      await expect(page.locator('[id^="tile-0-"]').first()).toBeVisible();
    }
  },
  trivia: {
    path: '/trivia.html', hidden: ['#qText', '#answers'],
    start: async page => {
      const next = page.locator('.steps-next');
      if (await next.isVisible().catch(() => false)) await next.click();
      await page.locator('#goBtn').click();
      await expect(page.locator('#answers button:not([disabled])').first()).toBeVisible({ timeout: 15000 });
    }
  },
  rambler: {
    path: '/rambler.html', hidden: ['#board', '#traceBar', '#typeRow', '#foundChips'],
    start: async page => {
      await page.locator('#modeList .mode[data-mode="solo"]').click();
      await page.locator('#startBtn').click();
      await expect(page.locator('#board')).toBeVisible();
    }
  },
  marathon: {
    path: '/rambler.html', hidden: ['#maraBoard', '#maraTrace', '#maraInput', '#maraChips'],
    start: async page => {
      await page.locator('#modeList .mode[data-mode="marathon"]').click();
      await page.locator('#startBtn').click();
      await expect(page.locator('#maraBoard')).toBeVisible();
    }
  },
  scuffle: {
    path: '/scuffle.html', hidden: ['#guess', '#tiles', '#found'],
    start: async page => {
      await page.getByRole('button', { name: /Free play/ }).click();
      await page.locator('#goBtn').click();
      await expect(page.locator('#tiles .sc-tile').first()).toBeVisible();
    }
  }
};
for (const [name, g] of Object.entries(VEILED)) {
  test(`${name}: what's being solved is hidden while its clock waits, under the chart and How to play`, async ({ page }) => {
    test.setTimeout(60000);
    const problems = await intoGame(page, g.path);
    const close = page.locator('.tut-x');
    if (await close.isVisible().catch(() => false)) await close.click();
    await g.start(page);
    const state = () => page.evaluate(sels => sels.map(s => {
      const el = document.querySelector(s);
      return { s, hidden: getComputedStyle(el).visibility === 'hidden', inert: el.inert };
    }), g.hidden);
    const all = on => g.hidden.map(s => ({ s, hidden: on, inert: on }));
    expect(await state()).toEqual(all(false));

    await openChart(page);
    expect(await state()).toEqual(all(true));
    // A screen reader doesn't get it either (inert takes it out of the page's accessibility tree).
    for (const s of g.hidden) await expect(page.locator(s)).toBeHidden();
    await page.locator('.pc-x').click();
    await expect(chart(page)).toHaveCount(0);
    expect(await state()).toEqual(all(false));
    // Closed with a tap or a click: the focus doesn't go back to the menu button (the game's next Enter would open
    // the menu). The keyboard's way is checked below, in Wordless.
    await expect(page.locator('.ah-waffle')).not.toBeFocused();

    // How to play: the same, and the focus goes back where it was.
    await page.evaluate(() => document.getElementById('helpBtn').click());
    await expect(page.locator('.tut-overlay:not([hidden])')).toBeVisible();
    expect(await state()).toEqual(all(true));
    await page.locator('.tut-overlay:not([hidden]) .tut-x').click();
    expect(await state()).toEqual(all(false));
    expect(await page.evaluate(() => document.activeElement && document.activeElement.closest('[inert], .tut-overlay') === null)).toBe(true);
    expect(problems, problems.join('\n')).toEqual([]);
  });
}

// ---- the focus after closing: back for the keyboard and a remote, not after a tap or a click ---------------------

async function wordlessGame(page) {
  const problems = await intoGame(page, '/wordless.html');
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  const pick = page.locator('#difficultyChoices button').first();
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('[id^="tile-0-"]').first()).toBeVisible();
  return problems;
}
// Types a guess the length of the word and sends it with Enter; it's checked when its last tile turns over.
async function guessWithEnter(page) {
  const tiles = await page.locator('[id^="tile-0-"]').count();
  const last = page.locator(`#tile-0-${tiles - 1}`);
  await expect(async () => {
    await page.keyboard.type('z'.repeat(tiles));
    await expect(last).toHaveClass(/\bfilled\b/, { timeout: 500 });
  }).toPass({ timeout: 10000 });
  await page.keyboard.press('Enter');
  await expect(last).toHaveClass(/\b(absent|present|correct)\b/, { timeout: 10000 });
}

test('Wordless: after ? is clicked and closed, Enter sends the guess and How to play stays closed', async ({ page }, info) => {
  test.skip(info.project.name !== 'laptop', 'the ? button is in the menu on a phone');
  const problems = await wordlessGame(page);
  await page.locator('#helpBtn').click();
  await expect(page.locator('.tut-overlay:not([hidden])')).toBeVisible();
  await page.locator('.tut-overlay:not([hidden]) .tut-x').click();
  await expect(page.locator('.tut-overlay:not([hidden])')).toHaveCount(0);
  await expect(page.locator('#helpBtn')).not.toBeFocused();
  await guessWithEnter(page);
  await expect(page.locator('.tut-overlay:not([hidden])')).toHaveCount(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Wordless: after the chart is tapped open and closed, Enter sends the guess and the menu stays shut', async ({ page }) => {
  const problems = await wordlessGame(page);
  await openChart(page);
  await page.locator('.pc-x').click();
  await expect(chart(page)).toHaveCount(0);
  await expect(page.locator('.ah-waffle')).not.toBeFocused();
  await guessWithEnter(page);
  await expect(page.locator('.ah-menu button', { hasText: 'Points' })).toBeHidden();
  await expect(chart(page)).toHaveCount(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Wordless with the keyboard: How to play and the chart give the focus back where it was', async ({ page }, info) => {
  test.skip(info.project.name !== 'laptop', 'a keyboard');
  const problems = await wordlessGame(page);
  // How to play from ? reached with the keyboard: Esc closes it, and ? has the focus again.
  await page.keyboard.press('Shift');
  await page.locator('#helpBtn').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.tut-overlay:not([hidden])')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.tut-overlay:not([hidden])')).toHaveCount(0);
  await expect(page.locator('#helpBtn')).toBeFocused();
  // The chart from the menu with the keyboard: Esc closes it, and the menu button has the focus.
  await page.locator('.ah-waffle').focus();
  await page.keyboard.press('Enter');
  const item = page.locator('.ah-menu button', { hasText: 'Points' });
  await expect(item).toBeVisible();
  await item.focus();
  await page.keyboard.press('Enter');
  await expect(chart(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(chart(page)).toHaveCount(0);
  await expect(page.locator('.ah-waffle')).toBeFocused();
  expect(problems, problems.join('\n')).toEqual([]);
});
