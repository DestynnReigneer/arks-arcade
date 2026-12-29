'use strict';

// Corpo Run (public/corporun.js): a level from the start to the boss and on to the next one, a crash and another try,
// the special weapons, the touch controls, and the paused game. window.CorpoTest only exists in these tests.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

// (The city is drawn without a graphics card on most test machines, which is slow.)
test.beforeEach(() => test.slow());

const at = page => page.evaluate(() => CorpoTest.state());
const click = (page, a) => page.locator(`#crUi [data-a="${a}"]`).click();
const board = async page => (await page.request.get('/api/scores/corporun')).json();

async function open(page) {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/corporun.html');
  const guest = page.getByRole('button', { name: /Play as a guest/ });
  await guest.click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => ArcadeProfile.name())).toMatch(/^Guest \d+$/);
  return { problems, name: await page.evaluate(() => ArcadeProfile.name()) };
}
// Into level 1, with nothing able to hurt the ship.
async function play(page) {
  await click(page, 'play');
  await expect.poll(() => at(page)).toBe('playing');
  await page.evaluate(() => { CorpoTest.ship().safe = 9999; });
  await expect.poll(() => page.evaluate(() => CorpoTest.time())).toBeGreaterThan(1);
}
// The boss comes in with almost nothing left, and flying under it does the rest.
async function beatBoss(page) {
  await page.evaluate(() => { CorpoTest.toBoss(1); window.chase = setInterval(() => { const b = CorpoTest.boss(); if (b) CorpoTest.ship().x = b.x; }, 10); });
  await expect(page.locator('#crUi [data-a="next"]')).toBeVisible({ timeout: 20000 });
  await page.evaluate(() => clearInterval(window.chase));
}

test('a level, its boss, the next level, a crash and another try are one run and one row', async ({ page }) => {
  const { problems, name } = await open(page);
  await play(page);
  await beatBoss(page);
  await expect(page.locator('#crUi h2')).toHaveText('LEVEL 1 CLEAR');
  await expect(page.locator('#crUi')).toContainText('You took no hits, so you earned an extra ₵ 25,000.');
  // The run is on the leaderboard already, so leaving now loses nothing.
  await expect.poll(async () => (await board(page)).filter(r => r.initials === name || r.profileName === name).length).toBe(1);
  expect(await page.evaluate(() => CorpoTest.openLevel())).toBe(2);
  const safe = await page.evaluate(() => CorpoTest.run().save);
  await click(page, 'next');
  await expect.poll(() => page.evaluate(() => CorpoTest.level())).toBe(2);
  await page.evaluate(() => { CorpoTest.run().score += 5000; CorpoTest.crash(); });
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.ew-card')).toContainText('Wok-Burner Heavy');
  await expect(page.locator('.ew-card')).toContainText('on the leaderboard');
  // Another try starts with the creds the level started with, and raises the same row.
  await page.getByRole('button', { name: 'Try level 2 again' }).click();
  await expect.poll(() => at(page)).toBe('playing');
  expect(await page.evaluate(() => CorpoTest.run().score)).toBe(safe);
  await page.evaluate(() => { CorpoTest.run().score += 9000; CorpoTest.crash(); });
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 15000 });
  await expect.poll(async () => (await board(page)).filter(r => r.initials === name || r.profileName === name).map(r => r.score)).toEqual([safe + 9000]);
  // A try that ends lower leaves the row alone and says so.
  await page.getByRole('button', { name: 'Try level 2 again' }).click();
  await expect.poll(() => at(page)).toBe('playing');
  await page.evaluate(() => CorpoTest.crash());
  await expect(page.locator('.ew-card')).toContainText('Your best score this run', { timeout: 15000 });
  expect((await board(page)).filter(r => r.initials === name || r.profileName === name).map(r => r.score)).toEqual([safe + 9000]);
  // Its ✕ goes to the title too, and the results stay in the menu.
  await page.locator('.ew-card').getByRole('button', { name: /Close/ }).first().click();
  // The title: level 2 is open, level 3 isn't.
  await expect(page.locator('#crUi [data-a="play"]')).toHaveText('PLAY LEVEL 2');
  await click(page, 'levels');
  await expect(page.locator('#crUi .lv:not(:disabled)')).toHaveCount(2);
  await page.goBack();
  await expect(page.locator('#crUi [data-a="play"]')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/corporun.html');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Back keeps the game, Continue counts down, and a reload picks up the same level and boss', async ({ page }) => {
  const { problems } = await open(page);
  await play(page);
  await page.evaluate(() => { CorpoTest.toBoss(200); CorpoTest.run().score = 4321; CorpoTest.ship().hull = 2; });
  await page.goBack();
  expect(await at(page)).toBe('held');
  await expect(page.locator('#crUi')).toContainText(/Paused on level 1 with ₵ [\d,]+\./);
  // The level waits for as long as it takes.
  const waits = await page.evaluate(() => CorpoTest.time());
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => CorpoTest.time())).toBe(waits);
  await click(page, 'continue');
  await expect(page.locator('.paused-count')).toBeVisible();
  const still = await page.evaluate(() => [CorpoTest.time(), CorpoTest.boss().hp]);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => [CorpoTest.time(), CorpoTest.boss().hp])).toEqual(still);
  await expect.poll(() => at(page), { timeout: 6000 }).toBe('playing');
  // Closed in the middle: the next visit has it, boss and all.
  await page.evaluate(() => { CorpoTest.boss().hp = 150; CorpoTest.ship().x = 40; });
  await page.keyboard.press('p');
  await expect(page.locator('#crUi [data-a="resume"]')).toBeVisible();
  const had = await page.evaluate(() => CorpoTest.freeze());
  await openPage(page, '/corporun.html');
  await expect(page.locator('#continueBtn')).toBeVisible();
  const has = await page.evaluate(() => CorpoTest.freeze());
  expect({ level: has.level, boss: has.boss, hull: has.ship.hull, score: has.run.score }).toEqual({ level: had.level, boss: had.boss, hull: 2, score: had.run.score });
  // New game asks first. Cancel leaves it, and Erase starts fresh.
  await page.locator('#newBtn').click();
  await page.goBack();
  expect(await at(page)).toBe('held');
  await click(page, 'continue');
  await expect.poll(() => at(page), { timeout: 6000 }).toBe('playing');
  // Picked up means gone: a second visit doesn't have it again.
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.corporun.')).length)).toBe(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Back on the card after a boss keeps the next level', async ({ page }) => {
  await open(page);
  await play(page);
  await beatBoss(page);
  const safe = await page.evaluate(() => CorpoTest.run().score);
  await page.goBack();
  await expect(page.locator('#crUi')).toContainText('Paused on level 2 with');
  await click(page, 'continue');
  await expect.poll(() => at(page), { timeout: 6000 }).toBe('playing');
  expect(await page.evaluate(() => [CorpoTest.level(), CorpoTest.run().bosses])).toEqual([2, 1]);
  expect(await page.evaluate(() => CorpoTest.run().save)).toBe(safe);
});

// The few seconds between a boss's end and the card, where nobody has chosen anything yet. (Time is moved by hand.)
const boom = page => page.evaluate(() => {
  CorpoTest.ship().safe = 9999; CorpoTest.toBoss(1);
  for (let n = 0; CorpoTest.mode() === 'play' && n < 4000; n++) { const b = CorpoTest.boss(); if (b) CorpoTest.ship().x = b.x; CorpoTest.run1(1 / 60); }
  return CorpoTest.mode();
});
const rowsOf = async (page, name) => (await board(page)).filter(r => r.initials === name || r.profileName === name).map(r => r.score);

test('right after a boss, Pause brings up the card, so the level can\'t be started over with its creds', async ({ page }) => {
  await open(page);
  await play(page);
  expect(await boom(page)).toBe('clear');
  await page.keyboard.press('p');
  await expect(page.locator('#crUi h2')).toHaveText('LEVEL 1 CLEAR');
  await expect(page.locator('#crUi [data-a="restart"]')).toHaveCount(0);
});

test('right after a boss, Back keeps the next level, and the run stays one row even when the save is slow', async ({ page }) => {
  const { name } = await open(page);
  await page.route('**/api/scores/corporun', async r => { if (r.request().method() === 'POST') await new Promise(go => setTimeout(go, 1500)); await r.continue(); });
  await play(page);
  await boom(page);
  await page.goBack();
  await expect(page.locator('#crUi')).toContainText('Paused on level 2 with');
  // The kept copy learns which row is its own once the save has landed, so a reload goes on raising it.
  await expect.poll(() => page.evaluate(() => !!CorpoTest.freeze().run.saved), { timeout: 15000 }).toBe(true);
  await openPage(page, '/corporun.html');
  await click(page, 'continue');
  await expect.poll(() => at(page), { timeout: 8000 }).toBe('playing');
  await boom(page);
  await page.keyboard.press('p');
  const total = await page.evaluate(() => CorpoTest.run().save);
  await expect.poll(() => rowsOf(page, name), { timeout: 20000 }).toEqual([total]);
});

test('right after the last boss, a page that closes has the win saved, and one that stays shows the ending', async ({ page }) => {
  const { name } = await open(page);
  await page.evaluate(() => CorpoTest.newGame(20));
  await expect.poll(() => at(page)).toBe('playing');
  await boom(page);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect(page.locator('.ew-card')).toContainText('You beat the Director\'s Sovereign', { timeout: 15000 });
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('paused.corporun.')).length)).toBe(0);
  const total = await page.evaluate(() => CorpoTest.run().score);
  await expect.poll(() => rowsOf(page, name), { timeout: 15000 }).toEqual([total]);
});

for (const [width, height, hasTouch] of [[1280, 800, false], [1024, 768, false], [1366, 768, false], [320, 568, true], [390, 844, true], [844, 390, true]]) {
  test(`${width}x${height}: nothing covers the ship, and the row above the game holds a score in the millions`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'laptop', 'The sizes are set here.');
    const context = await browser.newContext({ viewport: { width, height }, hasTouch, isMobile: hasTouch });
    const page = await context.newPage();
    await open(page);
    await play(page);
    await page.evaluate(() => { CorpoTest.run().score = 3987654; });
    await page.waitForTimeout(400);
    const bad = await page.evaluate(() => {
      const box = s => document.querySelector(s).getBoundingClientRect(), out = [], stage = box('#crStage'), keys = box('#crKeys');
      const wide = Math.min(1080, Math.max(440, stage.width / (stage.height / 900))) * stage.height / 900, right = stage.left + (stage.width + wide) / 2;
      if (keys.width && keys.left < right - 1 && keys.top < stage.bottom - 1) out.push('the weapons cover the field');
      const shield = box('#crShield');
      for (const pip of document.querySelectorAll('#crPips b')) if (pip.getBoundingClientRect().right > shield.right - 2) out.push('a hull mark is cut off');
      if (box('#crPause').right > innerWidth) out.push('Pause is off the screen');
      return out;
    });
    expect(bad, `${width}x${height}`).toEqual([]);
    await context.close();
  });
}

test('leaving for another page in the middle of a crash still saves the score', async ({ page }) => {
  const { name } = await open(page);
  await play(page);
  await page.evaluate(() => { CorpoTest.run().score = 7777; CorpoTest.crash(); });
  await openPage(page, '/');
  await expect.poll(() => rowsOf(page, name), { timeout: 15000 }).toEqual([7777]);
});

test('what can\'t be a game is refused', async ({ page }) => {
  await open(page);
  await play(page);
  const bad = await page.evaluate(() => {
    const f = CorpoTest.freeze(), c = () => JSON.parse(JSON.stringify(f));
    const with_ = fn => { const x = c(); fn(x); return x; };
    return [null, 'x', { v: 2 }, with_(x => { x.level = 21; }), with_(x => { x.boss = 1e9; }), with_(x => { x.ship.hull = 9; }), with_(x => { x.ship.sh = 'full'; }), with_(x => { x.run.score = 1e12; }), with_(x => { x.run.mult = 50; }), with_(x => { x.run.save = x.run.score + 1; })].map(x => CorpoTest.load(x));
  });
  expect(bad).toEqual(bad.map(() => false));
});

test('the menu, How to play and the Points chart stop the game', async ({ page }) => {
  const { problems } = await open(page);
  await play(page);
  await page.locator('.ah-waffle').click();
  await expect.poll(() => at(page)).toBe('paused');
  const t = await page.evaluate(() => CorpoTest.time());
  await page.locator('.ah-menu').getByText('Points', { exact: true }).click();
  await expect(page.locator('.pc-title')).toHaveText('Corpo Run creds');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => CorpoTest.time())).toBe(t);
  await page.locator('.pc-layer').getByRole('button').first().click();
  await expect(page.locator('.pc-layer')).toHaveCount(0);
  await click(page, 'resume');
  await expect.poll(() => at(page), { timeout: 6000 }).toBe('playing');
  // How to play over a game that's moving: 3, 2, 1 when it closes.
  await page.evaluate(() => document.getElementById('helpBtn').click());
  await expect(page.locator('.tut-title')).toHaveText('Fly');
  await page.locator('.tut-x').click();
  await expect(page.locator('.paused-count')).toBeVisible();
  await expect.poll(() => at(page), { timeout: 6000 }).toBe('playing');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the controls: keys on a computer, the joystick and the buttons on a phone', async ({ page }, info) => {
  await open(page);
  await play(page);
  const x = () => page.evaluate(() => CorpoTest.ship().x), start = await x();
  if (info.project.name === 'phone') {
    await expect(page.locator('#crDeck')).toBeVisible();
    const j = await page.locator('#crJoy').boundingBox();
    const touch = (type, dx) => page.locator('#crJoy').dispatchEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: j.x + j.width / 2 + dx, clientY: j.y + j.height / 2 });
    await touch('pointerdown', 0); await touch('pointermove', 60);
    await expect.poll(x).toBeGreaterThan(start + 60);
    // A second finger on the EMP while the first one steers.
    await page.locator('#crArms .emp').dispatchEvent('pointerdown', { pointerId: 8, pointerType: 'touch' });
    expect(await page.evaluate(() => CorpoTest.stick.x)).toBeGreaterThan(0.9);
    await touch('pointerup', 60);
  } else {
    await expect(page.locator('#crKeys')).toBeVisible();
    await page.keyboard.down('d');
    await expect.poll(x).toBeGreaterThan(start + 60);
    await page.keyboard.press(' ');
    await page.keyboard.up('d');
  }
  expect(await page.evaluate(() => Math.floor(CorpoTest.ship().emp))).toBe(1);
});
