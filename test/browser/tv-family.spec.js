'use strict';

// A TV for adults and a TV for kids (ARKS ID contract v26), at 1920 by 1080 and at 960 by 540, with only the remote's
// arrows and OK: an adults' TV plays an adult level with nothing to scan, and a kids' TV shows a code for an adult's
// device first, says until when the adult games are open, goes back to the family games, and says what happened when
// they close in the middle of a game.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const FAKE = `http://localhost:${PORT + 1}`;   // the pretend ARKS ID (serve.js)
const TV_UA = 'Mozilla/5.0 (Linux; Android 11; SHIELD Android TV Build/RQ1A.210105.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Safari/537.36 ARKS-TV/1.0.0';

test.use({ userAgent: TV_UA, isMobile: false, hasTouch: false });
test.beforeEach(({}, info) => {
  info.skip(info.project.name !== 'laptop', 'TV tests run once, at TV sizes');
  info.setTimeout(120000);
});

const fake = (p, body) => fetch(FAKE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());

// The whole card is on the screen, and nothing in it is cut off.
async function cardFits(page, sel) {
  const at = await page.locator(sel).evaluate(o => {
    const r = o.querySelector('.tv-card').getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: innerHeight, w: innerWidth, scrolls: o.scrollHeight > o.clientHeight + 1 };
  });
  expect(at.top, JSON.stringify(at)).toBeGreaterThanOrEqual(0);
  expect(at.bottom, JSON.stringify(at)).toBeLessThanOrEqual(at.h);
  expect(at.left).toBeGreaterThanOrEqual(0);
  expect(at.right).toBeLessThanOrEqual(at.w);
  expect(at.scrolls).toBe(false);
}

// Sets the TV up as one of the pretend ARKS ID's TVs (a key in its users).
async function pairTv(page, path, as, name) {
  await quietFonts(page);
  await page.goto(path);
  const code = page.locator('.tv-pair .tv-code');
  await expect(code).toBeVisible();
  await expect(page.locator('.tv-pair .tv-steps li')).toHaveCount(3);
  await expect(page.locator('.tv-pair .tv-steps')).toContainText('An admin scans this code with their phone.');
  await cardFits(page, '.tv-pair');
  const userCode = (await code.textContent()).replace(/\s/g, '');
  expect((await fake('/test/tv/approve', { userCode, as })).ok).toBe(true);
  await expect(page.locator('#tvBar')).toContainText(name, { timeout: 20000 });
  await expect(page.locator('.tv-pair')).toHaveCount(0);
}

// Moves the highlight onto something with the arrows alone, toward it, one press at a time.
async function arrowTo(page, selector, max = 60) {
  for (let i = 0; i < max; i++) {
    const at = await page.evaluate(sel => {
      const t = document.querySelector(sel);
      if (!t) return { missing: true };
      const a = document.activeElement;
      if (a === t) return { done: true };
      const box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
      return { t: box(t), a: a && a !== document.body ? box(a) : null, bar: !!t.closest('#tvBar'), from: !!(a && a.closest('#tvBar')) };
    }, selector);
    if (at.done) return;
    if (at.missing) throw new Error(`${selector} isn't on the page`);
    let key = 'ArrowDown';
    if (at.from && !at.bar) key = 'ArrowUp';
    else if (at.a && !at.bar) {
      const [tl, tt, tr, tb] = at.t, [al, aT, ar, ab] = at.a;
      if (tb <= aT + 1) key = 'ArrowUp';
      else if (tt >= ab - 1) key = 'ArrowDown';
      else if (tl >= ar - 1) key = 'ArrowRight';
      else if (tr <= al + 1) key = 'ArrowLeft';
      else key = (tt + tb) / 2 > (aT + ab) / 2 ? 'ArrowDown' : 'ArrowUp';
    }
    await page.keyboard.press(key);
  }
  throw new Error(`couldn't reach ${selector} with the arrows`);
}
const press = async (page, selector) => { await arrowTo(page, selector); await page.keyboard.press('Enter'); };

// An adult says yes to the code on the screen, from their own device.
async function adultSaysYes(page, by = 'kim') {
  const code = page.locator('.tv-unlock .tv-code');
  await expect(code).toBeVisible();
  await expect(page.locator('.tv-unlock img.tv-qr')).toBeVisible();
  await expect(page.locator('.tv-unlock')).toContainText('An adult scans this code with their own device.');
  await cardFits(page, '.tv-unlock');
  const userCode = (await code.textContent()).replace(/\s/g, '');
  expect((await fake('/test/tv/unlock', { userCode, by: 'milo' })).ok, 'a kid can\'t').toBe(false);
  await expect(page.locator('.tv-unlock')).toBeVisible();
  expect((await fake('/test/tv/unlock', { userCode, by })).ok).toBe(true);
  await expect(page.locator('.tv-unlock')).toHaveCount(0, { timeout: 15000 });
}
// An adult closes them from their own device. The arcade looks within a minute, and a page that's told no looks at once:
// this asks for something adult without a pass, so the test doesn't wait for the minute.
async function closeFromPhone(page, as) {
  await fake('/test/tv/set', { as, end: true });
  // (An answer the arcade got a moment ago still counts, so it can take more than one.)
  await expect.poll(async () => {
    await page.waitForTimeout(3200);
    return page.evaluate(async () => { await fetch('/api/tv/state?waiting=1'); await fetch('/api/themes?adult=1'); await new Promise(r => setTimeout(r, 200)); return ArcadeTV.adult(); });
  }, { timeout: 20000, intervals: [10] }).toBe(false);
}
// Is the line along the bottom over the words on this button, as the page first shows it?
const wordsCovered = (page, sel) => page.evaluate(s => {
  window.scrollTo(0, 0);
  const range = document.createRange(); range.selectNodeContents(document.querySelector(s));
  const a = range.getBoundingClientRect(), b = document.getElementById('tvBar').getBoundingClientRect();
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}, sel);
const SPICY = '#levelList .level:nth-child(3)', FAMILY = '#levelList .level:nth-child(1)';

for (const [size, big, bigName, kids, kidsName] of [
  [{ width: 1920, height: 1080 }, 'porch', 'Porch TV', 'nursery', 'Nursery TV'],
  [{ width: 960, height: 540 }, 'studio', 'Studio TV', 'bunk', 'Bunk room TV']
]) {
  test.describe(`at ${size.width} by ${size.height}`, () => {
    test.use({ viewport: size });

    test('a TV for adults plays an adult level with nothing to scan', async ({ page }) => {
      const problems = watchProblems(page);
      await pairTv(page, '/daredevil.html', big, bigName);
      await press(page, SPICY);
      await expect(page.locator(SPICY)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.tv-unlock')).toHaveCount(0);
      await expect(page.locator('html')).toHaveClass(/adult-mode/);
      // No sign and no button: there's nothing to close on this TV.
      await expect(page.locator('#tvBar')).not.toHaveClass(/adult/);
      await expect(page.locator('#tvBar button')).toHaveCount(0);
      expect(problems, problems.join('\n')).toEqual([]);
    });

    test('a TV for kids asks an adult first, and goes back to the family games', async ({ page }) => {
      const problems = watchProblems(page);
      await pairTv(page, '/', kids, kidsName);
      // Every game is on the home page: each of them has a part for the family.
      expect(await page.locator('a.game:visible').count()).toBeGreaterThan(20);
      await expect(page.locator('#tvAdults')).toBeVisible();
      await page.goto('/daredevil.html');
      await expect(page.locator(SPICY)).toContainText('Adults only');
      await press(page, SPICY);
      // Back is Cancel, and stays on the page. Cancel changes nothing.
      await expect(page.locator('.tv-unlock .tv-btn')).toBeFocused();
      await page.goBack();
      await expect(page.locator('.tv-unlock')).toHaveCount(0);
      expect(page.url()).toContain('/daredevil.html');
      await expect(page.locator(FAMILY)).toHaveAttribute('aria-pressed', 'true');
      await press(page, SPICY);
      await expect(page.locator('.tv-unlock')).toBeVisible();
      await expect(page.locator('.tv-unlock .tv-btn')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('.tv-unlock')).toHaveCount(0);
      await expect(page.locator(FAMILY)).toHaveAttribute('aria-pressed', 'true');
      // Asked again, an adult says yes, and the level is chosen by itself.
      await press(page, SPICY);
      await adultSaysYes(page);
      await expect(page.locator(SPICY)).toHaveAttribute('aria-pressed', 'true');
      // The highlight is back on what was chosen, not at the top of the page.
      await expect(page.locator(SPICY)).toBeFocused();
      // In a game the line is short and in the corner, and the button under it keeps its words.
      await expect(page.locator('#tvBar .tv-sign')).toHaveText(/^🔞 Adult games until \d\d:\d\d\.$/);
      expect(await wordsCovered(page, '#goBtn')).toBe(false);
      const until = await page.evaluate(() => window.ArcadeTV.state.adultMode.until - Date.now());
      expect(until).toBeGreaterThan(3.9 * 3600e3);
      // Back to the family games, from the bar at the bottom.
      await press(page, '#tvFamily');
      await expect(page.locator('#tvBar')).not.toHaveClass(/adult/);
      await expect(page.locator(FAMILY)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('html')).not.toHaveClass(/adult-mode/);
      await expect(page.locator('.tv-toast').last()).toHaveText('This TV is back to the family games.');
      await expect(page.locator('.tv-closed')).toHaveCount(0);
      expect(problems, problems.join('\n')).toEqual([]);
    });

    test('a TV for kids says what happened when the adult games close in the middle of one', async ({ page }) => {
      const wrong = [];
      page.on('pageerror', e => wrong.push(e.message));
      await pairTv(page, '/', kids, kidsName);
      // From the home page this time.
      await press(page, '#tvAdults');
      await adultSaysYes(page, 'alex');
      await expect(page.locator('#tvBar .tv-sign')).toContainText('Alex opened the adult games');
      await page.goto('/daredevil.html');
      await press(page, '[data-mode="tvremote"]');
      await press(page, SPICY);
      await expect(page.locator(SPICY)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.tv-unlock')).toHaveCount(0);
      await press(page, '#goBtn');
      await expect(page.locator('#game')).toBeVisible();
      await closeFromPhone(page, kids);
      await expect(page.locator('.tv-closed h2')).toHaveText('The adult games are closed');
      await cardFits(page, '.tv-closed');
      await expect(page.locator('.tv-closed .tv-btn').first()).toBeFocused();
      await expect(page.locator('#setup')).toBeVisible();
      await expect(page.locator(FAMILY)).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Enter');
      await expect(page.locator('.tv-closed')).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => !!document.activeElement.closest('#setup'))).toBe(true);
      expect(wrong, wrong.join('\n')).toEqual([]);
    });
  });
}

test('the adult games close on the results of a game, and the score is still saved', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const wrong = [];
  page.on('pageerror', e => wrong.push(e.message));
  // Wordless asks for hints for the word it chose, so the test knows it too.
  let word = '';
  page.on('request', r => { const u = new URL(r.url()); if (u.pathname === '/api/wordless/hints') word = u.searchParams.get('word'); });
  await pairTv(page, '/wordless.html', 'loft', 'Loft TV');
  await expect(page.locator('.difficulty-choice').first()).toBeVisible({ timeout: 15000 });
  await press(page, '.difficulty-choice:nth-child(1)');
  await press(page, '#adultBtn');
  await adultSaysYes(page);
  await expect(page.locator('#themeSelect optgroup[label*="Adult"] option').first()).toBeAttached();
  // OK on the theme goes to the next one in the list.
  await arrowTo(page, '#themeSelect');
  const isAdult = () => page.evaluate(() => /Adult/.test(document.getElementById('themeSelect').selectedOptions[0].parentNode.label));
  for (let i = 0; i < 60 && !(await isAdult()); i++) { await page.keyboard.press('Enter'); await page.waitForTimeout(50); }
  expect(await isAdult()).toBe(true);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#row-0 .tile')).toHaveCount(word.length);
  for (const c of word) await press(page, `#key-${c}`);
  await press(page, '#key-enter');
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.ew-card')).toContainText('Play again');
  await closeFromPhone(page, 'loft');
  await expect(page.locator('.tv-toast').last()).toContainText('your results are still here');
  await expect(page.locator('.tv-closed')).toHaveCount(0);
  await expect(page.locator('.ew-card')).toBeVisible();
  await expect(page.locator('.ew-card')).not.toContainText('Play again');
  // A lobby's next update says who may play again. It doesn't come back on these results.
  await page.evaluate(() => ArcadeEnd.setAgain(() => {}));
  await expect(page.locator('.ew-card')).not.toContainText('Play again');
  // Who played? Guest is one of the answers, and the arrows get there.
  const saved = page.waitForResponse(r => r.url().endsWith('/api/leaderboard') && r.request().method() === 'POST');
  await page.evaluate(() => { const g = [...document.querySelectorAll('.ew-card button')].find(b => /Guest/.test(b.textContent)); g.id = 'theGuest'; });
  await press(page, '#theGuest');
  expect((await saved).status()).toBe(201);
  // The next word is a family one.
  await page.keyboard.press('Escape');
  await expect(page.locator('.ew-card')).toBeHidden();
  await press(page, '#newGameBtn');
  await expect.poll(isAdult).toBe(false);
  expect(wrong, wrong.join('\n')).toEqual([]);
});

test('Back to the family games works with the results put away', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  let word = '';
  page.on('request', r => { const u = new URL(r.url()); if (u.pathname === '/api/wordless/hints') word = u.searchParams.get('word'); });
  await pairTv(page, '/', 'loft', 'Loft TV');
  await press(page, '#tvAdults');
  await adultSaysYes(page);
  // The other button took its place on the home page, with the highlight.
  await expect(page.locator('#tvBar .tv-sign')).toHaveText(/^🔞 Kim opened the adult games\. They're open until \d\d:\d\d\.$/);
  await page.goto('/wordless.html');
  await expect(page.locator('.difficulty-choice').first()).toBeVisible({ timeout: 15000 });
  await press(page, '.difficulty-choice:nth-child(1)');
  await expect.poll(() => word.length).toBeGreaterThan(0);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#row-0 .tile')).toHaveCount(word.length);
  for (const c of word) await press(page, `#key-${c}`);
  await press(page, '#key-enter');
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 15000 });
  await page.keyboard.press('Escape');
  await expect(page.locator('.ew-card')).toBeHidden();
  await press(page, '#tvFamily');
  await expect(page.locator('#tvBar')).not.toHaveClass(/adult/);
  await expect(page.locator('.tv-toast').last()).toHaveText('This TV is back to the family games.');
  await expect(page.locator('.ew-card')).toBeHidden();
  // From the home page it says so too, and the highlight stays in the bar.
  await page.goto('/');
  // Back closes the code there too, and the next Back leaves as usual.
  await press(page, '#tvAdults');
  await expect(page.locator('.tv-unlock .tv-code')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.tv-unlock')).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/');
  await expect(page.locator('#tvAdults')).toBeFocused();
  // A reload with the code up leaves nothing behind for Back to use up first.
  await page.keyboard.press('Enter');
  await expect(page.locator('.tv-unlock .tv-code')).toBeVisible();
  await page.reload();
  await expect(page.locator('#tvAdults')).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!(history.state && history.state.tvAsk))).toBe(false);
  await arrowTo(page, '#tvAdults');
  // Also before the code is there.
  await page.route('**/api/tv/unlock', async r => { await new Promise(go => setTimeout(go, 1500)); await r.continue(); });
  await page.keyboard.press('Enter');
  await expect(page.locator('.tv-unlock .tv-status')).toHaveText('Getting a code…');
  await expect(page.locator('.tv-unlock .tv-btn')).toBeFocused();
  await page.goBack();
  await expect(page.locator('.tv-unlock')).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/');
  await page.waitForTimeout(1800);
  await expect(page.locator('.tv-unlock')).toHaveCount(0);
  await page.unroute('**/api/tv/unlock');
  await press(page, '#tvAdults');
  await adultSaysYes(page);
  await page.waitForTimeout(700);
  await press(page, '#tvFamily');
  await expect(page.locator('#tvAdults')).toBeFocused();
  // A second quick press doesn't ask for a code.
  await page.keyboard.press('Enter');
  await expect(page.locator('.tv-toast').last()).toHaveText('This TV is back to the family games.');
  await page.waitForTimeout(300);
  await expect(page.locator('.tv-unlock')).toHaveCount(0);
});

test('after every dare the highlight is on Did it!, with the whole card on the screen', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await pairTv(page, '/daredevil.html', 'loft', 'Loft TV');
  await press(page, '[data-mode="tvremote"]');
  await press(page, '#goBtn');
  for (let i = 0; i < 4; i++) {
    await expect(page.locator('#deckBtn')).toBeFocused({ timeout: 10000 });
    await page.keyboard.press('Enter');
    await expect(page.locator('#dareCard')).toBeVisible();
    await expect(page.locator('#doneBtn')).toBeFocused();
    const top = await page.locator('#dareCard').evaluate(c => c.getBoundingClientRect().top - document.querySelector('.ah').getBoundingClientRect().bottom);
    expect(top, `card ${i + 1}`).toBeGreaterThanOrEqual(0);
    // A second quick OK doesn't count as done before anyone could read it, and one a moment later does.
    await page.keyboard.press('Enter');
    await expect(page.locator('#dareCard')).toBeVisible();
    await page.waitForTimeout(1100);
    await page.keyboard.press('Enter');
  }
});

test('while the wheel spins, the page stays put and the highlight waits for the next button', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await pairTv(page, '/spinsolve.html', 'loft', 'Loft TV');
  await press(page, '#goBtn');
  await expect(page.locator('#game')).toBeVisible();
  await expect(page.locator('#spinBtn')).toBeFocused({ timeout: 15000 });
  // (The page scrolls the game into place first.)
  let y = -1;
  await expect.poll(async () => { const was = y; y = await page.evaluate(() => scrollY); return y === was; }, { intervals: [300] }).toBe(true);
  await page.evaluate(() => {
    window.seenAt = { y: scrollY, moved: 0, quit: 0 };
    setInterval(() => { if (Math.abs(scrollY - seenAt.y) > 2) seenAt.moved++; if (document.activeElement.id === 'quitBtn') seenAt.quit++; }, 50);
  });
  await page.keyboard.press('Enter');
  // The letters come up, or the wheel stopped on something that ends the turn and Spin is back.
  await page.waitForTimeout(1500);
  await expect.poll(() => page.evaluate(() => !document.getElementById('spinBtn').disabled || !!document.activeElement.closest('[role="dialog"], .overlay')), { timeout: 20000 }).toBe(true);
  expect(await page.evaluate(() => [seenAt.moved, seenAt.quit])).toEqual([0, 0]);
});

test('with only vowels left to find, the highlight goes to what can be pressed', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await pairTv(page, '/spinsolve.html', 'loft', 'Loft TV');
  await page.route('**/api/spinsolve/run/**', async r => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace(/"consonantsLeft":true/g, '"consonantsLeft":false') }); });
  await press(page, '#goBtn');
  await expect(page.locator('#game')).toBeVisible();
  // (Nobody has the money for a vowel yet.)
  await expect(page.locator('#solveBtn')).toBeEnabled({ timeout: 15000 });
  await expect(page.locator('#spinBtn')).toBeDisabled();
  await expect(page.locator('#solveBtn')).toBeFocused({ timeout: 2000 });
});

test('Sudoku keeps the highlight on its card until the puzzle starts', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await pairTv(page, '/sudoku.html', 'loft', 'Loft TV');
  await expect(page.locator('#coverBtn')).toBeFocused();
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft']) {
    await page.keyboard.press(key);
    expect(await page.evaluate(() => !!document.activeElement.closest('#board')), key).toBe(false);
  }
  await press(page, '#coverBtn');
  await expect(page.locator('#cover')).toBeHidden();
});

test('the line along the bottom leaves the board and the Start buttons clear', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await pairTv(page, '/', 'loft', 'Loft TV');
  await press(page, '#tvAdults');
  await adultSaysYes(page);
  for (const game of ['chess', 'daredevil', 'rambler', 'partdeux', 'scuffle', 'spinsolve', 'trivia']) {
    await page.goto(`/${game}.html`);
    await expect(page.locator('#tvFamily')).toBeVisible();
    await page.waitForLoadState('networkidle');
    for (const sel of await page.evaluate(() => [...document.querySelectorAll('button.primary.big')].filter(b => b.id && b.checkVisibility() && !b.closest('#tvBar')).map(b => `#${b.id}`))) {
      expect(await wordsCovered(page, sel), `${game} ${sel}`).toBe(false);
    }
  }
  await page.goto('/crisscross.html');
  await press(page, '#newTvBtn');
  await press(page, '#localGo');
  await expect(page.locator('#board')).toBeVisible();
  const over = await page.evaluate(() => {
    const a = document.getElementById('board').getBoundingClientRect(), b = document.getElementById('tvBar').getBoundingClientRect();
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  });
  expect(over, 'Words with Family\'s board').toBe(false);
});

test('a TV doesn\'t join someone else\'s Know-It-All lobby, and says where to', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await pairTv(page, '/trivia.html', 'loft', 'Loft TV');
  const host = await (await page.request.post('/api/trivia/rooms', { headers: { Cookie: '' }, data: { name: 'Gus', settings: { level: 'kids', count: 5 } } })).json();
  await page.goto(`/trivia.html?join=${host.code}`);
  await expect(page.locator('#setupMsg')).toHaveText('Join that lobby on your own device. On this TV you can start a new game.');
  await expect(page.locator('#detailsView')).toBeHidden();
  // (What it says when the adult games close while it has a seat in someone's game anyway.)
  expect(await page.evaluate(() => ArcadeLive.movedLine({ data: '{"why":"tv"}' }))).toBe('The adult games on this TV just closed, so it left that game.');
  await expect(page.locator('#setup')).toBeVisible();
});

test('a game that\'s going is reported while somebody plays, so the 4 hours can\'t run out in the middle of it', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.clock.install();
  await pairTv(page, '/spinsolve.html', 'loft', 'Loft TV');
  const reports = async () => (await (await fetch(`${FAKE}/test/tv/calls`)).json()).filter(c => c === '/api/app/tv/activity').length;
  const before = await reports();
  // The setup is a menu, not a game.
  await page.keyboard.press('ArrowDown');
  await page.clock.runFor(41000);
  expect(await reports()).toBe(before);
  await press(page, '#goBtn');
  await expect(page.locator('#game')).toBeVisible();
  // Nobody spun the wheel, which reports by itself: looking around the buttons is enough.
  await page.keyboard.press('ArrowRight');
  await page.clock.runFor(21000);
  await expect.poll(reports).toBe(before + 1);
});
