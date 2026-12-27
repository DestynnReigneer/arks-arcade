'use strict';

// Wordless's own screen (public/app.js): changing the theme or the difficulty in the middle of a word asks first, Back
// closes a window over the word, the High scores are readable, and a score that got no answer is sent once more.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, openPage, wordlessGuess, staying } = require('./helpers');

const shot = async (page, name) => { if (process.env.WORD_SHOTS) await page.screenshot({ path: path.join(process.env.WORD_SHOTS, `${test.info().project.name}-${name}.png`) }); };
async function guest(page) {
  await quietFonts(page);
  await openPage(page, '/wordless.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  const tut = page.locator('.tut-x');
  if (await tut.isVisible().catch(() => false)) await tut.click();
}
const start = async page => { await page.locator('.difficulty-choice', { hasText: 'Normal' }).click(); await expect(page.locator('.board-row')).toHaveCount(6); };
const answer = page => page.evaluate(() => WordlessTest.answer());
async function wrongGuess(page) {
  const word = await answer(page), letter = 'qxzjv'.split('').find(l => !word.includes(l));
  for (let i = 0; i < word.length; i++) await page.keyboard.press(letter);
  await page.keyboard.press('Enter');
  await expect(page.locator('#row-0 .correct, #row-0 .present, #row-0 .absent')).toHaveCount(word.length);
  await page.waitForTimeout(400);
}

test('changing the theme or the difficulty in the middle of a word asks first', async ({ page }) => {
  await guest(page);
  await start(page);
  const card = page.locator('.ab-confirm'), theme = page.locator('#themeSelect');
  const ids = await theme.locator('option').evaluateAll(o => o.map(x => x.value)), other = ids.find(i => i !== 'classic');
  // Nothing in the word yet, so nothing to lose.
  await page.keyboard.press('k');
  await theme.selectOption(other);
  await expect(card).toHaveCount(0);
  await expect(theme).toHaveValue(other);
  await theme.selectOption('classic');
  await expect(card).toHaveCount(0);
  await wrongGuess(page);
  const word = await answer(page);
  await theme.selectOption(other);
  await expect(card.locator('h2')).toHaveText('Change the theme? You\'ll lose this word.');
  await expect(card.getByRole('button', { name: 'Keep playing' })).toBeFocused();
  await shot(page, 'theme-asks');
  await card.getByRole('button', { name: 'Keep playing' }).click();
  await expect(theme).toHaveValue('classic');
  expect(await answer(page)).toBe(word);
  await page.locator('#difficultyBtn').click();
  await expect(card.locator('h2')).toHaveText('Change the difficulty? You\'ll lose this word.');
  await card.getByRole('button', { name: 'Keep playing' }).click();
  await expect(page.locator('#difficultyOverlay')).toBeHidden();
  expect(await answer(page)).toBe(word);
  // Yes, and then Back from How hard?: the word is still there until one is chosen.
  await page.locator('#difficultyBtn').click();
  await card.getByRole('button', { name: 'Change it' }).click();
  await expect(page.locator('#difficultyOverlay')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#difficultyOverlay')).toBeHidden();
  expect(await answer(page)).toBe(word);
  await theme.selectOption(other);
  await card.getByRole('button', { name: 'Change it' }).click();
  await expect(theme).toHaveValue(other);
  await expect(page.locator('.tile.absent, .tile.present, .tile.correct')).toHaveCount(0);
  // A hint is something to lose too.
  await page.locator('#hintBtn').click();
  await theme.selectOption('classic');
  await expect(card).toHaveCount(1);
});

test('hiding the 🔞 themes in the middle of a word from one asks first', async ({ page, context }) => {
  const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
  await context.addCookies([{ name: 'fake_as', value: 'alex', url: `http://127.0.0.1:${PORT + 1}` }]);
  await quietFonts(page);
  await page.route('**/api/paused/wordless*', r => r.fulfill({ json: { paused: null, gone: '', went: [], waiting: 0, kept: true, had: true } }));
  await page.goto('/auth/signin?return=/wordless.html');
  await page.waitForFunction(() => typeof WordlessTest !== 'undefined' && !!ArcadeProfile.token() && document.querySelectorAll('#themeSelect option').length > 0);
  await start(page);
  await wrongGuess(page);
  // Showing them loses nothing.
  await page.locator('#adultBtn').click();
  await expect(page.locator('#adultBtn')).toHaveClass(/on/);
  await expect(page.locator('.ab-confirm')).toHaveCount(0);
  const id = await page.locator('#themeSelect optgroup[label*="Adult"] option').first().getAttribute('value');
  await page.locator('#themeSelect').selectOption(id);
  await page.locator('.ab-confirm').getByRole('button', { name: 'Change it' }).click();
  await wrongGuess(page);
  await page.locator('#adultBtn').click();
  await expect(page.locator('.ab-confirm h2')).toHaveText('Change the theme? You\'ll lose this word.');
  await page.locator('.ab-confirm').getByRole('button', { name: 'Keep playing' }).click();
  await expect(page.locator('#adultBtn')).toHaveClass(/on/);
  await expect(page.locator('#themeSelect')).toHaveValue(id);
});

test('Back with High scores open closes them, and the names stay clear of the rest', async ({ page }) => {
  await page.route('**/api/leaderboard?*', r => r.fulfill({ json: [
    { id: 1, score: 1180, won: true, guesses: 2, hintsUsed: 0, difficulty: 'easy', themeEmoji: '🔤', themeLabel: 'Classic', profileName: 'Guest 7', profileAvatar: 'shiba:2', initials: 'GUE' },
    { id: 2, score: 1060, won: true, guesses: 3, hintsUsed: 1, difficulty: 'ludicrous', themeEmoji: '🔤', themeLabel: 'Something with a very long name', profileName: 'Bartholomew the Third', profileAvatar: 'shiba:1', initials: 'BAR' },
    { id: 3, score: 940, won: true, guesses: 4, hintsUsed: 1, difficulty: 'normal', themeEmoji: '🔤', themeLabel: 'Classic', initials: 'ABC' }
  ] }));
  await guest(page);
  await start(page);
  await wrongGuess(page);
  const word = await answer(page), list = page.locator('#leaderboardOverlay');
  for (const back of [() => page.goBack(), () => page.evaluate(() => document.querySelector('.ah-back').click())]) {
    await page.locator('#leaderboardBtn').click();
    await expect(list.locator('.lb-row')).toHaveCount(3);
    const wrong = await page.evaluate(() => [...document.querySelectorAll('#leaderboardOverlay .lb-row')].flatMap((row, i) => {
      const parts = ['.lb-rank', '.lb-initials', '.lb-meta', '.lb-score'].map(s => { const e = row.querySelector(s), r = document.createRange(); r.selectNodeContents(e); const w = r.getBoundingClientRect(), b = e.getBoundingClientRect(); return { s, left: b.left, right: Math.max(b.right, s === '.lb-initials' ? b.right : w.right), top: b.top, bottom: b.bottom, spill: e.scrollWidth > e.clientWidth + 1 }; });
      const over = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
      return parts.flatMap((a, k) => [...(a.spill ? [`${i} ${a.s} spills`] : []), ...parts.slice(k + 1).filter(b => over(a, b)).map(b => `${i} ${a.s} on ${b.s}`)]);
    }));
    expect(wrong).toEqual([]);
    await page.waitForTimeout(200);
    await shot(page, 'high-scores');
    await back();
    await expect(list).toBeHidden();
    expect(new URL(page.url()).pathname).toBe('/wordless.html');
    expect(await answer(page)).toBe(word);
  }
  // With nothing open Back is the arcade.
  await page.locator('.ah-back').click();
  await page.waitForURL(u => new URL(u).pathname === '/');
});

const hide = (page, on) => page.evaluate(h => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, on);
for (const got of [false, true]) {
  test(`a score sent from a hidden page that never got an answer${got ? ', though it got there,' : ''} is sent once more and counts once`, async ({ page }) => {
    await guest(page);
    await start(page);
    await wrongGuess(page);
    const word = await answer(page), sent = [], score = '**/api/leaderboard';
    const rows = () => page.evaluate(async w => (await (await fetch('/api/leaderboard?theme=all&difficulty=normal&limit=100')).json()).filter(r => r.word === w).length, word);
    const before = await rows();
    await page.route(score, async r => {
      if (r.request().method() !== 'POST') return r.continue();
      sent.push(r.request().postDataJSON());
      if (sent.length > 1) return r.continue();
      if (got) await r.fetch();
      return r.abort();
    });
    for (const c of word) await page.keyboard.press(c);
    await page.keyboard.press('Enter');
    await hide(page, true);
    await expect.poll(() => sent.length).toBe(1);
    await page.waitForTimeout(word.length * 250 + 1500);
    expect(sent.length).toBe(1);   // (nobody is looking yet)
    await hide(page, false);
    await expect(page.locator('.ew-card')).toContainText('Saved as', { timeout: 10000 });
    expect(sent.length).toBe(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(await rows()).toBe(before + 1);
  });
}

// The page isn't left, the word and the theme are as they were, and the next Back leaves as it always did.
test('Back with a question up is Keep playing, and the next Back still leaves', async ({ page }) => {
  await page.goto('/trophies.html');
  await guest(page);
  await start(page);
  await wrongGuess(page);
  const word = await answer(page), card = page.locator('.ab-confirm'), theme = page.locator('#themeSelect');
  const other = (await theme.locator('option').evaluateAll(o => o.map(x => x.value))).find(i => i !== 'classic');
  for (const ask of [() => theme.selectOption(other), () => page.locator('#difficultyBtn').click(), () => theme.selectOption(other)]) {
    await ask();
    await expect(card).toHaveCount(1);
    await page.evaluate(() => history.back());
    await expect(card).toHaveCount(0);
    await expect(page.locator('#difficultyOverlay')).toBeHidden();
    await expect(theme).toHaveValue('classic');
    expect(await answer(page)).toBe(word);
    expect(new URL(page.url()).pathname).toBe('/wordless.html');
  }
  // Answered with its buttons, the question leaves no step of its own behind.
  await theme.selectOption(other);
  await card.getByRole('button', { name: 'Keep playing' }).click();
  await expect(card).toHaveCount(0);
  await theme.selectOption(other);
  await card.getByRole('button', { name: 'Change it' }).click();
  await expect(theme).toHaveValue(other);
  await expect.poll(() => page.evaluate(() => (history.state || {}).arcadeAsk || 0)).toBe(0);
  await page.evaluate(() => history.back());
  await page.waitForURL('**/trophies.html');
});

// Every way to another word in the second the winning letters turn, or right after it: the score goes first.
for (const how of ['the theme', 'the difficulty', 'New Game', 'the 🔞 themes']) {
  test(`a word just solved keeps its score when ${how} starts another`, async ({ page, context }) => {
    const sent = [];
    await page.route('**/api/leaderboard', async r => { if (r.request().method() === 'POST') sent.push(r.request().postDataJSON()); await r.continue(); });
    let adult = '';
    if (how === 'the 🔞 themes') {
      const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
      await context.addCookies([{ name: 'fake_as', value: 'alex', url: `http://127.0.0.1:${PORT + 1}` }]);
      await quietFonts(page);
      await page.route('**/api/paused/wordless*', r => r.fulfill({ json: { paused: null, gone: '', went: [], waiting: 0, kept: true, had: true } }));
      await page.goto('/auth/signin?return=/wordless.html');
      await page.waitForFunction(() => typeof WordlessTest !== 'undefined' && !!ArcadeProfile.token() && document.querySelectorAll('#themeSelect option').length > 0);
      await page.locator('#difficultyOverlay').waitFor();
      await start(page);
      await page.locator('#adultBtn').click();
      await expect(page.locator('#adultBtn')).toHaveClass(/on/);
      adult = await page.locator('#themeSelect optgroup[label*="Adult"] option').first().getAttribute('value');
      await page.locator('#themeSelect').selectOption(adult);
    } else { await guest(page); await start(page); }
    const word = await answer(page);
    await page.keyboard.type(word);
    await page.keyboard.press('Enter');
    if (how === 'the theme') await page.locator('#themeSelect').selectOption({ index: 1 });
    else if (how === 'the difficulty') { await page.evaluate(() => document.getElementById('difficultyBtn').click()); await page.evaluate(() => document.querySelectorAll('.difficulty-choice')[2].click()); }
    else if (how === 'New Game') await page.evaluate(() => new Promise(done => { const b = document.getElementById('newGameBtn'), go = () => (b.style.display === 'inline-block' ? (b.click(), done()) : setTimeout(go, 10)); go(); }));
    else await page.locator('#adultBtn').click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ won: true, guesses: 1, word, themeId: adult || 'classic', difficulty: 'normal' });
    await expect(page.locator('.tile.correct')).toHaveCount(0);
    expect(await answer(page)).not.toBe('');
    // Only once, and no results over the new word.
    await page.waitForTimeout(2500);
    expect(sent).toHaveLength(1);
    await expect(page.locator('.ew-card')).toBeHidden();
  });
}

test('in How hard?, only the difficulty that was chosen looks chosen', async ({ page, isMobile }) => {
  await guest(page);
  const choice = name => page.locator('.difficulty-choice', { hasText: name });
  if (isMobile) await choice('Hard').tap(); else await choice('Hard').click();
  await expect(page.locator('.board-row')).toHaveCount(6);
  await page.locator('#difficultyBtn').click();
  await expect(page.locator('#difficultyOverlay')).toBeVisible();
  // A touch screen leaves the last thing tapped hovered, and How hard? comes up under that spot. (The browser is asked to
  // hold a button there, because a test's tap doesn't stay the way a finger's does.)
  const dev = await page.context().newCDPSession(page);
  await dev.send('DOM.enable');
  await dev.send('CSS.enable');
  const { root } = await dev.send('DOM.getDocument');
  const { nodeId } = await dev.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.difficulty-choice:first-child' });
  await dev.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
  const marked = () => page.locator('.difficulty-choice').evaluateAll(els => { const c = els.map(e => getComputedStyle(e).borderColor); const on = getComputedStyle(document.querySelector('.difficulty-choice.current')).borderColor; return els.filter((e, i) => c[i] === on).map(e => e.querySelector('.d-name').textContent); });
  expect(await marked()).toEqual(isMobile ? ['Hard'] : ['Easy', 'Hard']);
});

test('a key is lighter while it is held down, a colored one too', async ({ page }) => {
  await guest(page);
  await start(page);
  const color = k => page.locator(`#key-${k}`).evaluate(e => getComputedStyle(e).backgroundColor);
  const light = c => c.match(/[\d.]+/g).slice(0, 3).reduce((a, n) => a + Number(n), 0);
  const word = await answer(page), other = 'qxzjv'.split('').find(l => !word.includes(l));
  const press = async k => {
    const was = await color(k);
    const dev = await page.context().newCDPSession(page);
    const at = await page.locator(`#key-${k}`).boundingBox(), touchPoints = [{ x: at.x + at.width / 2, y: at.y + at.height / 2 }];
    // (A finger that's really down on a phone, the mouse's button on a laptop.)
    if (test.info().project.name === 'phone') await dev.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
    else { await page.mouse.move(touchPoints[0].x, touchPoints[0].y); await page.mouse.down(); }
    await expect.poll(async () => light(await color(k)), { message: `${k} held` }).toBeGreaterThan(light(was) + 60);
    if (test.info().project.name === 'phone') await dev.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else { await page.mouse.up(); await page.mouse.move(2, 2); }
    await expect.poll(() => color(k), { message: `${k} let go` }).toBe(was);
    await dev.detach();
  };
  await press(other);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(page.locator('#row-0 .filled')).toHaveCount(0);
  await wordlessGuess(page, 0, word[0] + other.repeat(word.length - 1));
  await expect(page.locator(`#key-${word[0]}`)).toHaveClass(/correct/);
  await press(word[0]);
});

test('Escape closes High scores and Suggest a theme, and keeps what was typed until it is sent', async ({ page }) => {
  await page.route('**/api/theme-requests', r => r.fulfill({ status: 201, json: { ok: true } }));
  await guest(page);
  await start(page);
  const word = await answer(page);
  const open = id => page.evaluate(i => document.getElementById(i).click(), id);   // (on a phone they're in the menu)
  await open('leaderboardBtn');
  await expect(page.locator('#leaderboardOverlay')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#leaderboardOverlay')).toBeHidden();
  await open('suggestThemeBtn');
  await page.locator('#requestTopicInput').fill('Space sha');
  await page.locator('#requestNoteInput').fill('Comets');
  await page.keyboard.press('Escape');
  await expect(page.locator('#themeRequestOverlay')).toBeHidden();
  expect(await answer(page)).toBe(word);
  await open('suggestThemeBtn');
  await expect(page.locator('#requestTopicInput')).toHaveValue('Space sha');
  await expect(page.locator('#requestNoteInput')).toHaveValue('Comets');
  // Sent, it starts empty the next time, and the thanks on its way out doesn't close the new one.
  await page.locator('#themeRequestForm button[type="submit"]').click();
  await expect(page.locator('#themeRequestThanks')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#themeRequestOverlay')).toBeHidden();
  await open('suggestThemeBtn');
  await expect(page.locator('#requestTopicInput')).toHaveValue('');
  await page.waitForTimeout(2000);
  await expect(page.locator('#themeRequestForm')).toBeVisible();
});

test('with two fingers on the keys, each key goes back when its own finger lifts', async ({ page }) => {
  await guest(page);
  await start(page);
  // (Two fingers' events, as the browser sends them: a test can't lift one finger of two.)
  const finger = (type, k, pointerId) => page.evaluate(([t, key, id]) => { document.getElementById(`key-${key}`).dispatchEvent(new PointerEvent(t, { pointerId: id, pointerType: 'touch', bubbles: true })); }, [type, k, pointerId]);
  const down = () => page.evaluate(() => ['q', 'm'].filter(k => document.getElementById(`key-${k}`).classList.contains('down')).join(''));
  await finger('pointerdown', 'q', 11);
  await finger('pointerdown', 'm', 12);
  expect(await down()).toBe('qm');
  await finger('pointerup', 'q', 11);
  await page.waitForTimeout(300);
  expect(await down()).toBe('m');
  await finger('pointercancel', 'm', 12);
  await expect.poll(down).toBe('');
});

const boxes = page => page.evaluate(() => ['requestTopicInput', 'requestNoteInput', 'requestByInput'].map(i => document.getElementById(i).value));
const fillIdea = async (page, ...words) => { for (const [i, w] of words.entries()) await page.locator(['#requestTopicInput', '#requestNoteInput', '#requestByInput'][i]).fill(w); };
const suggest = page => page.evaluate(() => document.getElementById('suggestThemeBtn').click());

test('a half-typed suggestion is gone for the next person, after a sign-out and Back too', async ({ page, context }) => {
  const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
  await context.addCookies([{ name: 'fake_as', value: 'alex', url: `http://127.0.0.1:${PORT + 1}` }]);
  await quietFonts(page);
  await page.route('**/api/paused/wordless*', r => r.fulfill({ json: { paused: null, gone: '', went: [], waiting: 0, kept: true, had: true } }));
  await page.goto('/auth/signin?return=/wordless.html');
  await page.waitForFunction(() => typeof WordlessTest !== 'undefined' && !!ArcadeProfile.token() && document.querySelectorAll('#themeSelect option').length > 0);
  await start(page);
  await suggest(page);
  await fillIdea(page, 'Space sharks', 'Comets', 'Milo');
  await page.keyboard.press('Escape');
  // The real button, and then Back from the page it lands on.
  const out = page.waitForResponse(r => new URL(r.url()).pathname === '/auth/signout');
  await page.evaluate(() => { ArcadeProfile.open(); });
  await page.locator('.apf [data-out]').click();
  await out;
  await page.waitForURL(u => new URL(u).pathname === '/');
  await staying(page);
  await page.goBack();
  await page.waitForURL(u => new URL(u).pathname === '/wordless.html');
  await page.waitForFunction(() => typeof WordlessTest !== 'undefined' && document.querySelectorAll('#themeSelect option').length > 0);
  await suggest(page);
  await expect(page.locator('#themeRequestForm')).toBeVisible();
  expect(await boxes(page)).toEqual(['', '', '']);
});

test('a half-typed suggestion goes when the person changes, and when the browser brings the page back', async ({ page }) => {
  await guest(page);
  await start(page);
  await suggest(page);
  await fillIdea(page, 'Space sharks', 'Comets', 'Milo');
  await page.evaluate(() => { ArcadeProfile.set({ guest: true, name: 'Someone else', avatar: 'shiba:1' }); });
  await expect.poll(() => boxes(page)).toEqual(['', '', '']);
  await fillIdea(page, 'Volcanoes', 'Lava', 'Kim');
  // (The page is loaded again then, profile.js: the form is empty before that, and after it.)
  const loaded = page.waitForEvent('load');
  expect(await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    return ['requestTopicInput', 'requestNoteInput', 'requestByInput'].map(i => document.getElementById(i).value);
  })).toEqual(['', '', '']);
  await loaded;
  await page.waitForFunction(() => typeof WordlessTest !== 'undefined');
  expect(await boxes(page)).toEqual(['', '', '']);
});

test('a slow Send goes out once, and leaves another idea typed meanwhile alone', async ({ page }) => {
  let go, sent = 0;
  const open = new Promise(r => { go = r; });
  await page.route('**/api/theme-requests', async r => { sent++; await open; await r.fulfill({ status: 201, json: { ok: true } }); });
  await guest(page);
  await start(page);
  await suggest(page);
  await fillIdea(page, 'Space sharks', 'Comets', 'Milo');
  const send = page.locator('#themeRequestForm button[type="submit"]');
  await send.click();
  await expect(send).toBeDisabled();
  await page.locator('#requestTopicInput').press('Enter');
  await page.keyboard.press('Escape');
  await suggest(page);
  await fillIdea(page, 'Volcanoes', 'Lava', 'Milo');
  const back = page.waitForResponse('**/api/theme-requests');
  go();
  await back;
  await expect(send).toBeEnabled();
  expect(sent).toBe(1);
  expect(await boxes(page)).toEqual(['Volcanoes', 'Lava', 'Milo']);
  await page.waitForTimeout(2000);
  await expect(page.locator('#themeRequestForm')).toBeVisible();
  // The second one goes the usual way.
  await send.click();
  await expect(page.locator('#themeRequestThanks')).toBeVisible();
  expect(sent).toBe(2);
  expect(await boxes(page)).toEqual(['', '', '']);
});

// (wordlessGuess in helpers.js keeps trying, so it wouldn't notice a page that takes letters again far too late.)
test('the page takes letters again within two seconds of a guess\'s last letter turning', async ({ page }) => {
  await guest(page);
  await start(page);
  const word = await answer(page), other = 'qxzjv'.split('').find(l => !word.includes(l));
  await page.keyboard.type(other.repeat(word.length));
  const waited = await page.evaluate(([n, letter]) => new Promise(done => {
    const press = key => window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    const last = document.getElementById(`tile-0-${n - 1}`);
    let turned = 0;
    const look = setInterval(() => {
      if (!turned) { if (last.classList.contains('absent')) turned = performance.now(); return; }
      press(letter);
      if (document.getElementById('tile-1-0').textContent || performance.now() - turned > 10000) { clearInterval(look); done(performance.now() - turned); }
    }, 10);
    press('Enter');
  }), [word.length, other]);
  expect(waited).toBeLessThan(2000);
});

test('a suggestion that never gets an answer says to try again after 15 seconds, and keeps the text', async ({ page }) => {
  let answers = false;
  await page.route('**/api/theme-requests', r => { if (answers) return r.fulfill({ status: 201, json: { ok: true } }); });   // (nothing: it's never answered)
  await guest(page);
  await start(page);
  await suggest(page);
  await fillIdea(page, 'Space sharks', 'Comets', 'Milo');
  await page.clock.install();
  const send = page.locator('#themeRequestForm button[type="submit"]');
  await send.click();
  await expect(send).toBeDisabled();
  await page.clock.runFor(14000);
  await expect(send).toBeDisabled();
  await expect(page.locator('#themeRequestError')).toHaveText('');
  await page.clock.runFor(1500);
  await expect(page.locator('#themeRequestError')).toHaveText('That didn\'t work. Try again in a moment.');
  await expect(send).toBeEnabled();
  expect(await boxes(page)).toEqual(['Space sharks', 'Comets', 'Milo']);
  answers = true;
  await send.click();
  await expect(page.locator('#themeRequestThanks')).toBeVisible();
});
