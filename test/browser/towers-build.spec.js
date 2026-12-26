'use strict';

// Tower Defense's setup and build bar: Campaign or Free Play (a map and how hard)
// before a game, every tower always on show, lit up when you can pay for it, and
// building square first or tower first. A Campaign carries its score from one
// level to the next and saves itself on the Campaign board. TowersTest
// (towers.js, only in a browser driven by Playwright) sets the gold, wins the
// last wave and finds a free square.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

// Opens the page and gets past who's playing and How to play. With a mode, it
// picks it (and for Free Play the map and how hard) and presses Play.
async function open(page, { mode = 'free', map = 'snail', level = 'medium', play = true } = {}) {
  await page.addInitScript(([m, id, lv]) => {
    try { localStorage.setItem('towers.mode', m); localStorage.setItem('towers.map', id); localStorage.setItem('towers.level', lv); } catch { /* none */ }
  }, [mode, map, level]);
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, '/towers.html');
  const guest = page.getByRole('button', { name: /Play as a guest/ });
  if (await guest.isVisible().catch(() => false)) {
    await guest.click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
  }
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.waitForFunction(() => window.TowersTest);
  if (play) await page.locator('#playBtn').click();
  return problems;
}
const state = page => page.evaluate(() => window.TowersTest.state());
const bar = page => page.locator('#buildRow button');
const tower = (page, name) => page.locator('#buildRow button', { hasText: name });

// Clicks the middle of a square on the map, wherever it is on the screen.
async function clickSquare(page, sq, options) {
  const box = await page.locator('#canvas').boundingBox();
  await page.mouse.click(box.x + sq.fx * box.width, box.y + sq.fy * box.height, options);
}
const freeSquare = page => page.evaluate(() => window.TowersTest.free());

test('the build bar shows every tower with its name and price, before and during play', async ({ page }) => {
  const problems = await open(page);
  const names = ['Archer', 'Cannon', 'Frost', 'Tesla', 'Sniper', 'Poison', 'Flame', 'Rocket', 'Gold Mine', 'Rally Flag', 'Net', 'Laser'];
  const costs = await page.evaluate(() => Object.values(TowersEngine.TOWERS).map(t => String(t.levels[0].cost)));
  expect(costs.slice(0, 4)).toEqual(['50', '80', '65', '120']);
  await expect(bar(page)).toHaveCount(12);
  for (let i = 0; i < 12; i++) {
    await expect(bar(page).nth(i)).toContainText(names[i]);
    await expect(bar(page).nth(i)).toContainText(costs[i]);
  }
  // An upright phone gets the short line, so it fits on one line.
  const phone = page.viewportSize().width < 600;
  await expect(page.locator('#buildHow')).toHaveText(phone ? 'Pick a square then a tower, or a tower then a square.'
    : 'Pick an empty square and then a tower, or pick a tower and then a square.');
  const how = await page.locator('#buildHow').evaluate(e => ({ lines: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)), cut: e.scrollWidth > e.clientWidth }));
  if (phone) expect(how).toEqual({ lines: 1, cut: false });
  await page.locator('#waveBtn').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  const view = page.viewportSize();
  for (let i = 0; i < 12; i++) {
    await expect(bar(page).nth(i)).toBeVisible();
    const b = await bar(page).nth(i).boundingBox();
    expect(b.y + b.height).toBeLessThanOrEqual(view.height);
    expect(b.x + b.width).toBeLessThanOrEqual(view.width);
    // The whole name and the whole price are inside the button.
    const inside = await bar(page).nth(i).evaluate(el => {
      const r = el.getBoundingClientRect();
      return [...el.querySelectorAll('.nm, .cost')].every(n => { const q = n.getBoundingClientRect(); return q.left >= r.left && q.right <= r.right && q.top >= r.top && q.bottom <= r.bottom; });
    });
    expect(inside, names[i]).toBe(true);
  }
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a picked tower\'s card says what the upgrade gives, and the keys pick all twelve', async ({ page }) => {
  const problems = await open(page);
  await page.evaluate(() => { TowersTest.setGold(5000); });
  const stats = page.locator('#info .tower-stats');
  const pick = async type => {
    const sq = await freeSquare(page);
    await page.evaluate(([t, x, y]) => { TowersTest.build(t, x, y); TowersTest.pick(x, y); }, [type, sq.x, sq.y]);
    return sq;
  };
  const archer = await pick('archer');
  await expect(stats).toContainText('Damage 9 · Reach 2.6 · 1.6 shots/sec');
  await expect(stats.locator('.tower-next')).toHaveText('Next level: Damage 15, Reach 2.9, 1.8 shots/sec');
  await expect(page.locator('#info .kills')).toHaveText('Monsters defeated: 0');
  // Upgrading moves the card on a level; at the top there's nothing more to say.
  await page.locator('#info .tower-actions button').first().click();
  await expect(stats).toContainText('Damage 15 · Reach 2.9 · 1.8 shots/sec');
  await expect(stats.locator('.tower-next')).toHaveText('Next level: Damage 26, Reach 3.2, 2.1 shots/sec');
  await page.locator('#info .tower-actions button').first().click();
  await expect(page.locator('#info .tower-actions button').first()).toHaveText('Fully upgraded');
  await expect(stats.locator('.tower-next')).toHaveCount(0);
  await page.evaluate(([x, y]) => TowersTest.pick(x, y), [archer.x, archer.y]);
  // A tower whose rate doesn't change leaves it out of the line; one that doesn't shoot says what it does instead.
  await pick('frost');
  await expect(stats).toContainText('1 shot/sec · Slows 40%');
  await expect(stats.locator('.tower-next')).toHaveText('Next level: Damage 5, Reach 2.4, Slows 50%');
  await pick('goldmine');
  const pays = await page.evaluate(() => TowersEngine.TOWERS.goldmine.levels.map(l => l.pays));
  await expect(stats).toContainText(`Pays ${pays[0]} gold after every wave`);
  await expect(stats.locator('.tower-next')).toHaveText(`Next level: Pays ${pays[1]} gold after every wave`);
  await expect(page.locator('#info .kills')).toHaveCount(0);
  const mine = (await state(page)).picked;
  await page.evaluate(([x, y]) => TowersTest.pick(x, y), [mine.x, mine.y]);
  // The other cards, in the words they were given. Slower than one shot a second counts the seconds for a shot.
  // (Read from the numbers, so a change in balance doesn't break the wording's test. No higher ground on these squares.)
  const T = await page.evaluate(() => TowersEngine.TOWERS);
  const every = rate => String(Math.round(10 / rate) / 10);
  const flat = async type => {
    const sq = await page.evaluate(() => { const g = TowersTest.game(); for (let y = 0; y < 10; y++) for (let x = 0; x < 18; x++) if (TowersEngine.canBuild(g, x, y) && !TowersEngine.isHigh(g, x, y)) return { x, y }; return null; });
    await page.evaluate(([t, x, y]) => { TowersTest.build(t, x, y); TowersTest.pick(x, y); }, [type, sq.x, sq.y]);
    const text = await stats.evaluate(el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(''));
    const next = await stats.locator('.tower-next').textContent();
    await page.evaluate(([x, y]) => TowersTest.pick(x, y), [sq.x, sq.y]);
    return { text, next };
  };
  const [p0, p1] = T.poison.levels;
  expect(await flat('poison')).toEqual({
    text: `Damage: PHY- ${p0.damage}, DOT- ${p0.poison}/sec for ${p0.lasts} sec · Reach ${p0.range} · 1 shot/sec`,
    next: `Next level: Damage: PHY- ${p1.damage}, DOT- ${p1.poison}/sec for ${p1.lasts} sec, Reach ${p1.range}, ${p1.rate} shots/sec`
  });
  const [l0, l1] = T.laser.levels;
  expect(await flat('laser')).toEqual({ text: `Damage ${l0.beam}-${l0.peak}/sec · Reach ${l0.range}`, next: `Next level: Damage ${l1.beam}-${l1.peak}/sec, Reach ${l1.range}` });
  const [r0, r1] = T.rocket.levels;
  expect(await flat('rocket')).toEqual({
    text: `Damage ${r0.damage} · Reach ${r0.range} · 1 shot/${every(r0.rate)} sec · Blast ${r0.splash} · Can't hit within ${r0.near} squares of tower`,
    next: `Next level: Damage ${r1.damage}, Reach ${r1.range}, 1 shot/${every(r1.rate)} sec, Blast ${r1.splash}`
  });
  const [n0, n1] = T.net.levels;
  expect(await flat('net')).toEqual({ text: `Reach ${n0.range} · 1 net every ${every(n0.rate)} sec`, next: `Next level: Reach ${n1.range}, 1 net every ${every(n1.rate)} sec` });
  expect([every(0.5), every(0.65), every(0.8), every(0.28)]).toEqual(['2', '1.5', '1.3', '3.6']);
  const [s0, s1] = T.sniper.levels;
  expect(await flat('sniper')).toEqual({ text: `Damage ${s0.damage} · Reach ${s0.range} · 1 shot/${every(s0.rate)} sec`, next: `Next level: Damage ${s1.damage}, Reach ${s1.range}, 1 shot/${every(s1.rate)} sec` });
  expect(await flat('cannon')).toEqual({ text: 'Damage 24 · Reach 2.3 · 1 shot/1.7 sec · Blast 0.9', next: 'Next level: Damage 40, Reach 2.5, 1 shot/1.5 sec, Blast 1' });
  // Every Tesla upgrade reads as faster on its card.
  expect(await flat('tesla')).toEqual({ text: 'Damage 20 · Reach 2.4 · 1 shot/1.1 sec · Jumps ×3', next: 'Next level: Damage 32, Reach 2.6, 1 shot/sec, Jumps ×4' });
  expect(T.tesla.levels.map(l => l.rate)).toEqual([0.9, 1, 1.2]);
  // The keys: how to pick and place on the first line, everything else on a line of its own.
  // (Read from the markup: a touch device hides the keys, and hidden text comes back without its line break.)
  const keys = await page.locator('.keys-hint').evaluate(el => el.innerHTML.split(/<br\s*\/?>/).map(h => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent.trim(); }));
  expect(keys).toEqual([
    'Use 1-9, 0, Q and W to pick a tower, or select the location and the tower you want to place.',
    'Esc or right-click to cancel · U to upgrade · S to sell · Space to call the next wave · +/− change speed · P to pause'
  ]);
  // A tower picked from the row says what it does on a strip over the map, in its own line, and taps go through it.
  const say = page.locator('#towerSay');
  await expect(say).toBeHidden();
  await tower(page, 'Poison').click();
  await expect(say).toBeVisible();
  await expect(say).toHaveText(/Poison\s+Poisons one monster at a time, and the poison keeps hurting it after it gets away; can hit the flying monsters too\./);
  expect(await say.evaluate(el => getComputedStyle(el).pointerEvents)).toBe('none');
  const strip = await say.boundingBox(), stage = await page.locator('#stage').boundingBox();
  expect(strip.y).toBeGreaterThanOrEqual(stage.y);
  expect(strip.y + strip.height).toBeLessThanOrEqual(stage.y + stage.height);
  await tower(page, 'Poison').click();
  await expect(say).toBeHidden();
  // One you can't pay for yet says it too, for a few seconds.
  await page.evaluate(() => { TowersTest.setGold(10); });
  await tower(page, 'Laser').click({ force: true });
  await expect(say).toHaveText(/Laser\s+A beam that hurts more the longer it stays on one monster; can hit the flying monsters too\./);
  await page.evaluate(() => { TowersTest.setGold(5000); });
  // The keys: 1 to 9, then 0, Q and W, in the row's order.
  if (!(await page.evaluate(() => matchMedia('(hover: none)').matches))) {
    for (const [key, name] of [['5', 'Sniper'], ['9', 'Gold Mine'], ['0', 'Rally Flag'], ['q', 'Net'], ['W', 'Laser']]) {
      await page.keyboard.press(key);
      await expect(tower(page, name)).toHaveAttribute('aria-pressed', 'true');
      await expect(tower(page, name).locator('.key')).toHaveText(key.toUpperCase());
    }
    await page.keyboard.press('Escape');
  }
  expect(problems, problems.join('\n')).toEqual([]);
});

test('towers light up when the gold is there and dim when it is not', async ({ page }) => {
  const problems = await open(page);
  await page.evaluate(() => window.TowersTest.setGold(60));
  await expect(tower(page, 'Archer')).toHaveClass(/\bcan\b/);
  for (const name of ['Cannon', 'Frost', 'Tesla']) {
    await expect(tower(page, name)).toHaveClass(/\bcant\b/);
    await expect(tower(page, name)).toHaveAttribute('aria-disabled', 'true');
  }
  // More gold: Frost (65) and Cannon (80) light up and flash, Tesla (120) stays dim.
  await page.evaluate(() => window.TowersTest.setGold(100));
  await expect(tower(page, 'Frost')).toHaveClass(/\bcan\b/);
  await expect(tower(page, 'Cannon')).toHaveClass(/\bcan\b.*\blit\b|\blit\b.*\bcan\b/);
  await expect(tower(page, 'Tesla')).toHaveClass(/\bcant\b/);
  // A tower you can't pay for says how much more you need and doesn't get picked.
  await tower(page, 'Tesla').click({ force: true });   // aria-disabled, but still answers a tap
  await expect(page.locator('.toast, #toast').filter({ hasText: 'You need 20 more gold for the Tesla.' }).first()).toBeVisible();
  await expect(tower(page, 'Tesla')).toHaveAttribute('aria-pressed', 'false');
  await page.evaluate(() => window.TowersTest.setGold(500));
  for (const name of ['Archer', 'Cannon', 'Frost', 'Tesla']) await expect(tower(page, name)).toHaveClass(/\bcan\b/);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('building square first: pick an empty square, then a tower', async ({ page }) => {
  const problems = await open(page);
  const sq = await freeSquare(page);
  await clickSquare(page, sq);
  await expect(page.locator('#buildHow')).toContainText('Now pick a tower');
  await tower(page, 'Cannon').click();
  await expect.poll(async () => (await state(page)).towers).toBe(1);
  expect((await state(page)).gold).toBe(190 - 80);
  // The built tower's card shows; on an upright phone, where it would sit on the wave button, after a tap on the tower.
  const size = page.viewportSize();
  if (size.height > size.width && size.width < 900) {
    await expect(page.locator('#info .tower-actions')).toHaveCount(0);
    await clickSquare(page, sq);
  }
  await expect(page.locator('#info .tower-actions')).toBeVisible();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('building tower first: pick a tower, then a square, and Esc or a right-click cancels', async ({ page }) => {
  const problems = await open(page);
  const sq = await freeSquare(page);
  await tower(page, 'Frost').click();
  await expect(tower(page, 'Frost')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#buildHow')).toContainText(/lit square.*Frost/);
  await page.keyboard.press('Escape');
  await expect(tower(page, 'Frost')).toHaveAttribute('aria-pressed', 'false');
  expect((await state(page)).armed).toBe(null);

  await tower(page, 'Frost').click();
  await clickSquare(page, sq, { button: 'right' });
  await expect(tower(page, 'Frost')).toHaveAttribute('aria-pressed', 'false');
  expect((await state(page)).towers).toBe(0);

  // The number key picks the tower when no square is picked.
  await page.keyboard.press('3');
  await expect(tower(page, 'Frost')).toHaveAttribute('aria-pressed', 'true');
  await clickSquare(page, sq);
  await expect.poll(async () => (await state(page)).towers).toBe(1);
  expect((await state(page)).gold).toBe(190 - 65);
  await expect(tower(page, 'Frost')).toHaveAttribute('aria-pressed', 'false');
  // With a tower built (before any wave), the tip is about upgrading and selling, not wave 1.
  await page.keyboard.press('Escape');
  if (page.viewportSize().width >= 900) {
    await expect(page.locator('#info')).toContainText('to upgrade or sell it.');
    await expect(page.locator('#info')).not.toContainText('Once you build');
  } else await expect(page.locator('#info')).toBeHidden();   // an upright phone keeps the room for the map
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the setup: Campaign lists its six levels, Free Play picks a map and how hard', async ({ page }) => {
  const problems = await open(page, { mode: 'campaign', play: false });
  await expect(page.locator('#setup')).toBeVisible();
  await expect(page.locator('#play')).toBeHidden();
  await expect(page.locator('#campaignList li')).toHaveCount(6);
  await expect(page.locator('#campaignList li').first()).toContainText('1. Snail Shell Garden');
  await expect(page.locator('#campaignList li').last()).toContainText('Hard');
  await expect(page.locator('#freeOpts')).toBeHidden();
  await page.locator('#modeSeg [data-mode="free"]').click();
  await expect(page.locator('#freeOpts')).toBeVisible();
  await expect(page.locator('#mapSeg button')).toHaveCount(6);
  await page.locator('#mapSeg button', { hasText: 'Frosty Fork' }).click();
  await page.locator('#levelSeg [data-level="hard"]').click();
  await expect(page.locator('#mapAbout')).toContainText('splits around a frozen pond');
  // Each map's button has a picture of the map drawn in it.
  const drawn = await page.locator('#mapSeg canvas').first().evaluate(cv => cv.width > 0 && cv.getContext('2d').getImageData(cv.width / 2, cv.height / 2, 1, 1).data[3] > 0);
  expect(drawn).toBe(true);
  await page.locator('#playBtn').click();
  await expect(page.locator('#setup')).toBeHidden();
  const s = await state(page);
  expect([s.screen, s.map, s.level, s.waves, s.run]).toEqual(['play', 'fork', 'hard', 30, null]);
  // The wave list marks a wave on the fork, without saying which road: that shows on the map.
  await expect(page.locator('#nextUp .way')).toHaveText('🔀');
  // Hard starts with 15 lives; the choice is kept for next time.
  await expect(page.locator('#lives')).toHaveText('15');
  expect(await page.evaluate(() => [localStorage.getItem('towers.mode'), localStorage.getItem('towers.map'), localStorage.getItem('towers.level')])).toEqual(['free', 'fork', 'hard']);
  // Back to setup from the end card goes back to the setup screen.
  await page.locator('#waveBtn').click();
  await page.evaluate(() => window.TowersTest.win());
  await page.locator('.ew-card').getByRole('button', { name: '⚙️ Back to setup' }).click();
  await expect(page.locator('#setup')).toBeVisible();
  await expect(page.locator('#play')).toBeHidden();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a Free Play game goes on its map\'s board, with how hard it was', async ({ page }) => {
  const problems = await open(page, { map: 'creek', level: 'easy' });
  await page.locator('#waveBtn').click();
  await page.evaluate(() => window.TowersTest.win());
  const panel = page.locator('.ew-card');
  await expect(panel.locator('.ew-detail')).toHaveText('All 25 waves completed on Wiggle Creek Meadow with 30 lives left.', { timeout: 10000 });
  await expect(panel.getByRole('button', { name: /Next level/ })).toHaveCount(0);
  await expect(panel.locator('.ew-saved')).toContainText(/Saved as .* · #\d+ on Wiggle Creek Meadow/);
  const rows = await (await page.request.get('/api/scores/towers?board=creek&limit=100')).json();
  expect(rows.some(r => r.detail === 'Easy · 🏰 Won')).toBe(true);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a Campaign goes through all six levels with the score carrying on', async ({ page }) => {
  test.slow();
  const problems = await open(page, { mode: 'campaign' });
  let s = await state(page);
  expect([s.map, s.level, s.run.step]).toEqual(['snail', 'easy', 0]);
  await page.locator('#waveBtn').click();
  await page.evaluate(() => window.TowersTest.win());
  const panel = page.locator('.ew-card');
  await expect(panel.locator('.ew-title')).toContainText('Victory', { timeout: 10000 });
  const next = panel.getByRole('button', { name: 'Next level: 2 of 6' });
  await expect(next).toBeVisible();
  // Next level is the big first button, and Play again (the Campaign from level 1) comes after it.
  expect(await panel.locator('.ew-right > button').allTextContents()).toEqual(['Next level: 2 of 6', '▶ Play again']);
  await expect(next).toHaveClass(/ew-play/);
  await expect(panel.locator('.ew-detail')).toContainText('Next up is level 2, Wiggle Creek Meadow, on Easy.');
  const won = await state(page);
  expect(won.score).toBeGreaterThan(0);
  await next.click();
  await expect(panel).toBeHidden();
  s = await state(page);
  expect([s.map, s.level, s.score, s.gold, s.towers, s.wave]).toEqual(['creek', 'easy', won.score, 205, 0, 0]);
  await expect(page.locator('#score')).toHaveText(won.score.toLocaleString('en-US'));
  // Taking the next level saved the game so far on the Campaign board by itself, so Back can't lose it.
  const id = await page.evaluate(() => window.TowersTest.runSaved());
  expect(id).toBeGreaterThan(0);
  const onBoard = async () => (await (await page.request.get('/api/scores/towers?board=campaign&limit=100')).json()).filter(r => r.id === id);
  expect((await onBoard()).map(r => [r.score, r.detail])).toEqual([[won.score, 'Beat Level 1: Snail Shell Garden']]);

  // The Campaign is kept on the device: after a reload the setup offers to continue at level 2,
  // and going on raises the same row.
  await page.reload();
  await page.waitForFunction(() => window.TowersTest);
  const go = page.locator('#continueBtn');
  await expect(go).toHaveText(`▶ Continue at level 2: Wiggle Creek Meadow (${won.score.toLocaleString('en-US')} points)`);
  await expect(page.locator('#playBtn')).toHaveText('▶ Start over at level 1');
  // Continue is the bright button and Start over the quiet one, and on a sideways phone they share a row.
  await expect(go).toHaveClass(/primary/);
  await expect(page.locator('#playBtn')).toHaveClass(/ghost/);
  await expect(page.locator('#playBtn')).not.toHaveClass(/primary/);
  const upright = page.viewportSize();
  await page.setViewportSize({ width: 740, height: 334 });
  const row = await page.evaluate(() => {
    const box = id => document.getElementById(id).getBoundingClientRect();
    return { cont: box('continueBtn').top, play: box('playBtn').top, right: box('continueBtn').right, left: box('playBtn').left };
  });
  expect(Math.abs(row.cont - row.play)).toBeLessThan(2);
  expect(row.right).toBeLessThanOrEqual(row.left);
  await page.setViewportSize(upright);
  // It isn't offered to someone else on this device, or when what's stored makes no sense.
  const key = await page.evaluate(() => Object.keys(localStorage).find(k => k.startsWith('towers.campaign:')));
  const stored = await page.evaluate(k => localStorage.getItem(k), key);
  // A guest's Campaign is kept under the device's guest id and the guest's name.
  expect(JSON.parse(stored).who).toMatch(/^g:[^:]*:.+$/);
  for (const junk of [JSON.stringify({ ...JSON.parse(stored), who: 'g:someone-else' }), JSON.stringify({ ...JSON.parse(stored), who: JSON.parse(stored).who.replace(/:[^:]*$/, ':another guest') }), JSON.stringify({ ...JSON.parse(stored), step: 99 }), JSON.stringify({ ...JSON.parse(stored), score: -1 }), 'not json']) {
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, junk]);
    await page.reload();
    await page.waitForFunction(() => window.TowersTest);
    await expect(page.locator('#playBtn')).toHaveText('▶ Play');
    await expect(go).toBeHidden();
    await expect(page.locator('#playBtn')).toHaveClass(/primary/);
  }
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, stored]);
  await page.reload();
  await page.waitForFunction(() => window.TowersTest);
  // Start over erases the saved Campaign, so it asks first. Keep it changes nothing.
  await page.locator('#playBtn').click();
  const asks = page.locator('.ab-confirm');
  await expect(asks).toContainText('Start over? Your saved Campaign will be erased.');
  await asks.getByRole('button', { name: 'Keep it' }).click();
  await expect(asks).toHaveCount(0);
  await expect(page.locator('#setup')).toBeVisible();
  await expect(go).toBeVisible();
  expect(await page.evaluate(k => localStorage.getItem(k), key)).toBe(stored);
  // A double click on Start over doesn't answer its own question, wherever the card's button lands.
  await page.locator('#playBtn').click();
  await asks.getByRole('button', { name: 'Start over' }).evaluate(b => b.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })));
  await expect(asks).toBeVisible();
  await expect(page.locator('#setup')).toBeVisible();
  expect(await page.evaluate(k => localStorage.getItem(k), key)).toBe(stored);
  await asks.getByRole('button', { name: 'Keep it' }).click();
  await expect(asks).toHaveCount(0);
  await go.click();
  s = await state(page);
  expect([s.map, s.score, s.run.step]).toEqual(['creek', won.score, 1]);

  // Levels 2 to 5, each a Next level away. Enter presses the big first button, Next level.
  await page.locator('#waveBtn').click();
  await page.evaluate(() => window.TowersTest.win());
  await expect(panel.getByRole('button', { name: 'Next level: 3 of 6' })).toBeFocused({ timeout: 10000 });
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await expect(panel).toBeHidden();
  s = await state(page);
  expect([s.map, s.level, s.run.step]).toEqual(['fair', 'medium', 2]);
  expect((await onBoard()).map(r => r.detail)).toEqual(['Beat Level 2: Wiggle Creek Meadow']);
  for (const [n, map, level] of [[4, 'loop', 'medium'], [5, 'fork', 'hard'], [6, 'lava', 'hard']]) {
    await page.locator('#waveBtn').click();
    await page.evaluate(() => window.TowersTest.win());
    await panel.getByRole('button', { name: `Next level: ${n} of 6` }).click({ timeout: 10000 });
    s = await state(page);
    expect([s.map, s.level, s.run.step]).toEqual([map, level, n - 1]);
  }
  await page.locator('#waveBtn').click();
  await page.evaluate(() => window.TowersTest.win());
  await expect(panel.locator('.ew-detail')).toHaveText('All 30 waves completed on Lava Run. You beat every level of Campaign 1!', { timeout: 10000 });
  await expect(panel.getByRole('button', { name: /Next level/ })).toHaveCount(0);
  await expect(panel.locator('.ew-saved')).toContainText(/Saved as .* · #\d+ on the Campaign 1 leaderboard/);
  const final = await state(page);
  // Still one row for the whole game, raised to the final score; no map's board has it.
  expect((await onBoard()).map(r => [r.score, r.detail])).toEqual([[final.score, 'Beat every level']]);
  const lava = await (await page.request.get('/api/scores/towers?board=lava&limit=100')).json();
  expect(lava.some(r => r.score === final.score)).toBe(false);
  // A Campaign that's over isn't kept on the device, even once its last save has landed.
  await page.evaluate(() => window.TowersTest.runSaved());
  expect(await page.evaluate(k => localStorage.getItem(k), key)).toBeNull();
  // The high scores, inside the end window, open on the Campaign board.
  await panel.getByRole('button', { name: '🏆 High scores' }).click();
  await expect(panel.locator('.ew-tabs button', { hasText: 'Campaign 1' })).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: '‹ Back to my score' }).click();
  // Play again starts the Campaign over from level 1.
  await panel.getByRole('button', { name: '▶ Play again' }).click();
  const again = await state(page);
  expect([again.map, again.score, again.run.step]).toEqual(['snail', 0, 0]);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a saved map or difficulty that isn\'t one of the game\'s own falls back to Snail Shell Garden on Medium', async ({ page }) => {
  const problems = await open(page, { map: 'constructor', level: 'toString' });
  const s = await state(page);
  expect([s.map, s.level]).toEqual(['snail', 'medium']);
  expect(problems, problems.join('\n')).toEqual([]);
});

// The play screen is whole the moment Play is pressed. The line over the towers used to be written a frame
// later, which pushed the towers down, so a press that came in between landed on the line and not on a tower.
test('the towers are where they stay from the moment Play is pressed', async ({ page }) => {
  const problems = await open(page, { play: false });
  // (Pressed and looked at in one go, before the page gets to draw its next frame.)
  const first = await page.evaluate(() => {
    document.getElementById('playBtn').click();
    return { how: document.getElementById('buildHow').textContent, top: document.querySelector('#buildRow button').getBoundingClientRect().top };
  });
  expect(first.how).not.toBe('');
  const later = await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done({
    how: document.getElementById('buildHow').textContent, top: document.querySelector('#buildRow button').getBoundingClientRect().top
  })))));
  expect(later).toEqual(first);
  expect(problems, problems.join('\n')).toEqual([]);
});

// The same on short upright phones, where the map is as tall as the room that's left. The map used to be
// fitted before the lines under it were written, so the first Play after the page opened drew it too tall
// and the towers 14 to 17px low (the last row partly off the screen) until the next frame fitted it again.
// (The fourth number is how much of the page Chrome's row of tabs covers, told through the visual viewport.)
for (const [width, height, covered] of [[412, 640, 0], [360, 640, 0], [320, 568, 0], [412, 860, 136]]) {
  test(`the towers are where they stay from the moment Play is pressed on a short phone (${width}×${height}${covered ? ' with Chrome\'s tab row' : ''})`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    if (covered) {
      await page.addInitScript(cov => {
        const vv = new EventTarget();
        for (const [k, get] of Object.entries({ height: () => innerHeight - cov, width: () => innerWidth, scale: () => 1, offsetTop: () => 0, offsetLeft: () => 0, pageTop: () => scrollY, pageLeft: () => scrollX })) {
          Object.defineProperty(vv, k, { get });
        }
        Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
      }, covered);
    }
    const problems = await open(page, { play: false });
    const look = `(() => {
      const rows = [...document.querySelectorAll('#buildRow button')].map(b => b.getBoundingClientRect());
      const vv = window.visualViewport;
      return { top: rows[0].top, bottom: Math.max(...rows.map(r => r.bottom)), map: document.getElementById('canvas').getBoundingClientRect().height,
        seen: vv ? Math.min(window.innerHeight, vv.height) : window.innerHeight };
    })()`;
    const first = await page.evaluate(`(() => { document.getElementById('playBtn').click(); return ${look}; })()`);
    const later = await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(${look}))))`);
    expect(first, 'the same at the press and two frames later').toEqual(later);
    expect(first.bottom, 'the last row of towers is on the screen').toBeLessThanOrEqual(first.seen + 0.5);
    expect(problems, problems.join('\n')).toEqual([]);
    await ctx.close();
  });
}

// Dragging a tower from the bar onto the map builds it where it's let go; a tap still works as before.
test('a tower dragged from the bar onto a lit square is built there, and let go anywhere else it goes back', async ({ page }) => {
  const problems = await open(page);
  const sq = await freeSquare(page);
  let from = await tower(page, 'Archer').boundingBox();
  const map = await page.locator('#canvas').boundingBox();
  const gold = (await state(page)).gold;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y - 20, { steps: 4 });
  await expect(page.locator('#buildHow')).toHaveText('Let go on a lit square to build.');
  await page.mouse.move(map.x + sq.fx * map.width, map.y + sq.fy * map.height, { steps: 6 });
  await page.mouse.up();
  let s = await state(page);
  expect([s.towers, s.gold, s.armed]).toEqual([1, gold - 50, null]);
  // Let go back over the bar: nothing is built, nothing stays picked, and the gold is untouched.
  // (Beside the map, the new tower's card moves the bar, so find the Archer again.)
  from = await tower(page, 'Archer').boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y - 30, { steps: 4 });
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2, { steps: 4 });
  await page.mouse.up();
  s = await state(page);
  expect([s.towers, s.gold, s.armed]).toEqual([1, gold - 50, null]);
  await expect(page.locator('.td-ghost')).toBeHidden();
  // Let go on the tower just built (not a free square): still one tower.
  from = await tower(page, 'Archer').boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(map.x + sq.fx * map.width, map.y + sq.fy * map.height, { steps: 6 });
  await page.mouse.up();
  s = await state(page);
  expect([s.towers, s.armed]).toEqual([1, null]);
  // A plain tap on the tower still picks it.
  await tower(page, 'Archer').click();
  expect((await state(page)).armed).toBe('archer');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a tower dragged with a finger lands a little above the finger, and one you can\'t pay for isn\'t dragged', async ({ page }) => {
  const problems = await open(page);
  const sq = await freeSquare(page);
  // A finger is a pointer of type touch; the tower lands 44px above it.
  const drop = (name, lift) => page.evaluate(({ name, sq, lift }) => {
    const b = [...document.querySelectorAll('#buildRow button')].find(x => x.textContent.includes(name));
    const r = b.getBoundingClientRect(), m = document.getElementById('canvas').getBoundingClientRect();
    const ev = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX: x, clientY: y });
    const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2, x1 = m.left + sq.fx * m.width, y1 = m.top + sq.fy * m.height + lift;
    b.dispatchEvent(ev('pointerdown', x0, y0));
    window.dispatchEvent(ev('pointermove', x0, y0 - 30));
    window.dispatchEvent(ev('pointermove', x1, y1));
    window.dispatchEvent(ev('pointerup', x1, y1));
  }, { name, sq, lift });
  await page.evaluate(() => window.TowersTest.setGold(60));
  await drop('Tesla', 44);
  let s = await state(page);
  expect([s.towers, s.gold, s.armed]).toEqual([0, 60, null]);
  await drop('Archer', 44);
  s = await state(page);
  expect([s.towers, s.gold]).toEqual([1, 10]);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a drag is ended by Esc, by a second finger and by the game ending, and a tap that slides a little is still a tap', async ({ page }) => {
  const problems = await open(page);
  const sq = await freeSquare(page);
  const from = await tower(page, 'Archer').boundingBox();
  const map = await page.locator('#canvas').boundingBox();
  const cx = from.x + from.width / 2, cy = from.y + from.height / 2;
  const tx = map.x + sq.fx * map.width, ty = map.y + sq.fy * map.height;
  // Esc in the middle of a mouse drag: letting go afterward builds nothing and picks nothing.
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(tx, ty, { steps: 6 });
  // A number key in the middle of a drag doesn't swap the tower being dragged.
  await page.keyboard.press('2');
  expect((await state(page)).armed).toBe('archer');
  await page.keyboard.press('Escape');
  await expect(page.locator('.td-ghost')).toBeHidden();
  await page.mouse.up();
  await page.waitForTimeout(100);
  let s = await state(page);
  expect([s.towers, s.armed]).toEqual([0, null]);
  for (const b of await bar(page).all()) await expect(b).toHaveAttribute('aria-pressed', 'false');
  // A tap that slides 12px along the bar with a square already picked still builds on that square.
  await page.waitForTimeout(450);
  await clickSquare(page, sq);
  await page.mouse.move(cx - 6, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 6, cy, { steps: 3 });
  await page.mouse.up();
  await expect.poll(async () => (await state(page)).towers).toBe(1);
  // The same with a finger, which gets no click after it has moved: a 20px slide along the bar picks the tower.
  await page.waitForTimeout(450);
  await page.evaluate(() => {
    const b = document.querySelector('#buildRow button'), r = b.getBoundingClientRect();
    const ev = (type, x) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 5, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: r.top + r.height / 2 });
    b.dispatchEvent(ev('pointerdown', r.left + r.width / 2 - 10));
    window.dispatchEvent(ev('pointermove', r.left + r.width / 2 + 10));
    window.dispatchEvent(ev('pointerup', r.left + r.width / 2 + 10));
  });
  expect((await state(page)).armed).toBe('archer');
  await page.keyboard.press('Escape');
  // Fingers: a second one on the bar or on the map during a drag changes nothing, and the first still builds once.
  const sq2 = await freeSquare(page);
  const before = (await state(page)).towers;
  await page.evaluate(({ sq2 }) => {
    const btns = [...document.querySelectorAll('#buildRow button')];
    const r = btns[0].getBoundingClientRect(), r2 = btns[1].getBoundingClientRect(), m = document.getElementById('canvas').getBoundingClientRect();
    const ev = (type, id, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: 'touch', isPrimary: id === 7, button: 0, buttons: 1, clientX: x, clientY: y });
    const x1 = m.left + sq2.fx * m.width, y1 = m.top + sq2.fy * m.height + 44;
    btns[0].dispatchEvent(ev('pointerdown', 7, r.left + r.width / 2, r.top + r.height / 2));
    window.dispatchEvent(ev('pointermove', 7, r.left + r.width / 2, r.top - 40));
    window.dispatchEvent(ev('pointermove', 7, x1, y1));
    btns[1].dispatchEvent(ev('pointerdown', 8, r2.left + r2.width / 2, r2.top + r2.height / 2));
    document.getElementById('stage').dispatchEvent(ev('pointerdown', 9, m.left + m.width / 2, m.top + m.height / 2));
    window.dispatchEvent(ev('pointerup', 8, r2.left, r2.top));
    window.dispatchEvent(ev('pointerup', 9, m.left, m.top));
    window.dispatchEvent(ev('pointerup', 7, x1, y1));
  }, { sq2 });
  s = await state(page);
  expect([s.towers, s.armed]).toEqual([before + 1, null]);
  await expect(page.locator('.td-ghost')).toBeHidden();
  // The game ending in the middle of a drag ends the drag: the tower stops following, and letting go builds nothing.
  await page.locator('#waveBtn').click();
  await page.evaluate(() => {
    const b = document.querySelector('#buildRow button'), r = b.getBoundingClientRect();
    const ev = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: y });
    b.dispatchEvent(ev('pointerdown', r.left + r.width / 2, r.top + r.height / 2));
    window.dispatchEvent(ev('pointermove', r.left + r.width / 2, r.top - 60));
    window.TowersTest.win();
  });
  await expect(page.locator('.td-ghost')).toBeHidden();
  const built = (await state(page)).towers;
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: 100, clientY: 300 })));
  s = await state(page);
  expect([s.towers, s.armed]).toEqual([built, null]);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('three campaigns and three groups of six maps in Free Play', async ({ page }) => {
  const problems = await open(page, { mode: 'campaign', play: false });
  await expect(page.locator('#modeSeg button')).toHaveText(['🏰 Campaign 1', '🏰 Campaign 2', '🏰 Campaign 3', '🗺️ Free Play']);
  await page.locator('#modeSeg [data-camp="1"]').click();
  await expect(page.locator('#campaignList li')).toHaveCount(6);
  await expect(page.locator('#campaignList li').first()).toContainText('1. Fishhook Harbor');
  await expect(page.locator('#campaignList li').last()).toContainText('6. Boardwalk Bog');
  await page.locator('#playBtn').click();
  expect((await state(page)).map).toBe('harbor');
  // Its leaderboard is its own.
  await page.locator('#scoresBtn').click({ force: true }).catch(() => {});
  await page.evaluate(() => history.back()).catch(() => {});
  await page.reload();
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.waitForFunction(() => window.TowersTest);
  // The campaign picked is remembered, and Free Play shows six maps at a time.
  await expect(page.locator('#modeSeg [data-camp="1"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#modeSeg [data-mode="free"]').click();
  await expect(page.locator('#groupSeg button')).toHaveText(['Maps 1-6', 'Maps 7-12', 'Maps 13-18']);
  await expect(page.locator('#mapSeg button')).toHaveCount(6);
  await page.locator('#groupSeg [data-group="2"]').click();
  await expect(page.locator('#mapSeg button')).toHaveCount(6);
  await expect(page.locator('#mapSeg button').first()).toHaveText('Volcano Switchbacks');
  await expect(page.locator('#mapSeg button').first()).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#mapSeg [data-map="mine"]').click();
  await page.locator('#playBtn').click();
  expect((await state(page)).map).toBe('mine');
  expect(problems, problems.join('\n')).toEqual([]);
});
