'use strict';

// Pressing Start before the puzzle has arrived: the press is kept, and the
// puzzle starts by itself once it's here, unless the person has moved on by
// then. The levels answer is held back to make room for it.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems } = require('./helpers');

// The game's page as a guest who has been here before, with the levels held back until release().
async function early(page, game) {
  await quietFonts(page);
  await page.goto(`/${game}.html`);
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  let release, starts = 0;
  const held = new Promise(r => { release = r; });
  await page.route(`**/api/${game}/levels`, async route => { await held; await route.continue(); });
  page.on('request', r => { if (r.url().endsWith(`/api/${game}/start`)) starts++; });
  await page.reload();
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  return { starts: () => starts, release: async () => {
    const answered = page.waitForResponse(`**/api/${game}/levels`);
    release();
    await answered;
  } };
}

for (const game of ['clueless', 'sudoku']) {
  test(`${game}: Start pressed too early still starts the puzzle, once`, async ({ page }) => {
    const problems = watchProblems(page);
    const it = await early(page, game);
    await page.locator('#coverBtn').click();
    await expect(page.locator('#cover')).toBeVisible();
    await it.release();
    await expect(page.locator('#cover')).toBeHidden();
    await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
    expect(it.starts()).toBe(1);
    expect(problems, problems.join('\n')).toEqual([]);
  });

  const MOVED_ON = {
    'the page was left': page => page.evaluate(() => {
      const hide = on => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => on }); document.dispatchEvent(new Event('visibilitychange')); };
      hide(true); hide(false);
    }),
    'How to play is open': page => page.evaluate(() => document.getElementById('helpBtn').click()),
    'a controller chose another level': page => page.evaluate(() => document.querySelector('#levelSeg button[aria-pressed=false]').click()),
    'another level was chosen': page => page.locator('#levelSeg button[aria-pressed=false]').first().click()
  };
  for (const [what, moveOn] of Object.entries(MOVED_ON)) {
    test(`${game}: an early Start is dropped when ${what}`, async ({ page }) => {
      const it = await early(page, game);
      await page.locator('#coverBtn').click();
      await moveOn(page);
      await it.release();
      await page.waitForTimeout(700);
      expect(it.starts(), 'no clock started').toBe(0);
      await expect(page.locator('#cover')).not.toHaveClass(/hidden/);
    });
  }
}

// The level the page opens on, and another one to choose.
const LEVELS = { clueless: ['Mini', 'Big'], sudoku: ['Easy', 'Medium'] };
for (const [game, [first, other]] of Object.entries(LEVELS)) {
  const pick = (page, name) => page.locator('#levelSeg button', { hasText: name }).click();
  const saved = page => page.evaluate(g => Object.entries(localStorage).filter(([k]) => k.startsWith(`${g}.current.`)).map(([k, v]) => `${k}=${v}`).sort(), game);

  test(`${game}: a level chosen and started early starts, once`, async ({ page }) => {
    const it = await early(page, game);
    await pick(page, other);
    await page.locator('#coverBtn').click();
    expect(it.starts()).toBe(0);
    await it.release();
    await expect(page.locator('#cover')).toBeHidden();
    await expect(page.locator('#levelSeg button', { hasText: other })).toHaveAttribute('aria-pressed', 'true');
    expect(it.starts()).toBe(1);
  });

  test(`${game}: a guest's puzzle under way isn't replaced by an early Start`, async ({ page }) => {
    await quietFonts(page);
    await page.goto(`/${game}.html`);
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.waitForLoadState('networkidle');
    await pick(page, other);
    await page.locator('#coverBtn').click();
    await expect(page.locator('#cover')).toBeHidden();
    const before = await saved(page);
    expect(before).toHaveLength(1);
    await pick(page, first);
    await expect(page.locator('#cover')).toBeVisible();

    let release, starts = 0;
    const held = new Promise(r => { release = r; });
    await page.route(`**/api/${game}/levels`, async route => { await held; await route.continue(); });
    page.on('request', r => { if (r.url().endsWith(`/api/${game}/start`)) starts++; });
    await page.reload();
    await pick(page, other);
    await page.locator('#coverBtn').click();
    release();
    await expect(page.locator('#cover')).toBeHidden();
    await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
    expect(await saved(page)).toEqual(before);
    expect(starts, 'the same puzzle, not a new one').toBe(0);
  });
}

// A bad connection never costs a guest the puzzle they're on. One is started and left at the level chosen, then the
// page opens again with something failing.
for (const [game, [, other]] of Object.entries(LEVELS)) {
  const saved = page => page.evaluate(g => Object.entries(localStorage).filter(([k]) => k.startsWith(`${g}.current.`)).map(([k, v]) => `${k}=${v}`).sort(), game);
  async function underWay(page) {
    await quietFonts(page);
    await page.goto(`/${game}.html`);
    await page.getByRole('button', { name: /Play as a guest/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.waitForLoadState('networkidle');
    await page.locator('#levelSeg button', { hasText: other }).click();
    await page.locator('#coverBtn').click();
    await expect(page.locator('#cover')).toBeHidden();
    const before = await saved(page);
    expect(before).toHaveLength(1);
    let starts = 0;
    page.on('request', r => { if (r.url().endsWith(`/api/${game}/start`)) starts++; });
    return { before, starts: () => starts };
  }
  // Fails the first `times` requests that match, then lets the rest through.
  async function failing(page, url, times, answer = r => r.abort()) {
    let n = 0;
    await page.route(url, route => (route.request().method() === 'GET' && n++ < times ? answer(route) : route.continue()));
    return () => n;
  }

  test(`${game}: one lost answer about the levels is asked for again`, async ({ page }) => {
    const it = await underWay(page);
    const asked = await failing(page, `**/api/${game}/levels`, 1);
    await page.reload();
    await expect(page.locator('#coverBtn')).toHaveText('Keep going');
    expect(asked()).toBe(2);
    expect(await saved(page)).toEqual(it.before);
  });

  // Each of these happens twice, so the first Start says so and the second one finds the puzzle.
  const run = `**/api/${game}/run/*`;
  const BAD = {
    'the levels never came': [`**/api/${game}/levels`, 3, r => r.abort()],
    'the levels were cut off part way': [`**/api/${game}/levels`, 3, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"day":"20' })],
    'the puzzle itself didn\'t load': [run, 2, r => r.abort()],
    'the puzzle was cut off part way': [run, 2, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"runId":"' })],
    'the arcade was restarting': [run, 2, r => r.fulfill({ status: 502, body: 'Bad gateway' })]
  };
  for (const [what, [url, times, answer]] of Object.entries(BAD)) {
    test(`${game}: when ${what}, Start brings back the puzzle under way`, async ({ page }) => {
      const it = await underWay(page);
      const asked = await failing(page, url, times, answer);
      await page.reload();
      const start = page.locator('#coverBtn');
      await expect(start).toHaveText('Start');
      await expect.poll(asked).toBeGreaterThan(0);
      await page.waitForLoadState('networkidle');
      await start.click();
      if (url === run) {
        await expect(page.getByText('Your puzzle didn\'t load. Check your connection, then try again.')).toBeVisible();
        await expect(start).toHaveText('Start');
        await start.click();
      }
      await expect(page.locator('#cover')).toBeHidden();
      await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
      expect(await saved(page)).toEqual(it.before);
      expect(it.starts(), 'the same puzzle, not a new one').toBe(0);
    });
  }

  test(`${game}: a puzzle the arcade trips over every time doesn't keep anyone from a new one`, async ({ page }) => {
    const it = await underWay(page);
    await failing(page, run, 99, r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Something broke."}' }));
    await page.reload();
    const start = page.locator('#coverBtn');
    await expect(start).toHaveText('Start');
    await page.waitForLoadState('networkidle');
    await start.click();
    await expect(page.getByText('Your puzzle didn\'t load. Check your connection, then try again.')).toBeVisible();
    expect(it.starts()).toBe(0);
    await start.click();
    await expect(page.locator('#cover')).toBeHidden();
    expect(it.starts()).toBe(1);
  });

  test(`${game}: with no connection at all, Start says so and can be pressed again`, async ({ page }) => {
    const it = await underWay(page);
    await failing(page, `**/api/${game}/levels`, 99, r => r.abort());
    await page.reload();
    const start = page.locator('#coverBtn');
    await expect(start).toHaveText('Start');
    await page.waitForLoadState('networkidle');
    await start.click();
    await expect(page.getByText('Your puzzle didn\'t load. Check your connection, then try again.')).toBeVisible();
    await expect(start).toHaveText('Start');
    expect(await saved(page)).toEqual(it.before);
    expect(it.starts()).toBe(0);
  });
}
