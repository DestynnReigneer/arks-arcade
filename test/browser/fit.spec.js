'use strict';

// The screen-size check. Every game whose layout is meant to fit the screen is
// opened at five sizes and played up to its first move. At each size, the board
// and everything you play with must be fully on the screen and not covered, the
// board can't be squashed to almost nothing, and the page can't scroll sideways.
//
// The sizes are the ones people really use. Three are about Chrome on a phone: its
// address bar makes the page shorter (upright and sideways), and its row of tabs along the bottom covers
// the page without making it shorter. A game that spreads itself over the whole
// height (100dvh) hides its buttons under that row. The page can only see the row
// through the visual viewport (`--app-h` in topbar.js), so the test browser reports
// it that way. `covered` is how much of the bottom the row hides; what you play
// with has to sit above it.
//
// A size a game doesn't fit yet is listed in KNOWN with the reason, and that
// test is expected to fail. When a fix makes it pass, Playwright reports the
// "expected to fail" test as passing unexpectedly: take it off the list then. One
// that fits on some machines and not others starts with "skip: " and isn't run.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage, nextStep } = require('./helpers');

const SIZES = [
  ['phone', { width: 390, height: 844 }, true],
  ['phone with the browser bars showing', { width: 412, height: 640 }, true],
  ["phone with Chrome's tab row", { width: 412, height: 860 }, true, 136],
  ['phone turned sideways', { width: 844, height: 390 }, true],
  ['small phone turned sideways', { width: 740, height: 360 }, true],
  ['phone turned sideways with the browser bars showing', { width: 844, height: 334 }, true],
  ['tablet', { width: 768, height: 1024 }, true],
  ['laptop', { width: 1366, height: 768 }, false]
];

// start: what a person taps to get to the first move ({ fill, text } types into a box; a selector starting with
// "?" is tapped only when it's showing, like Next on a phone's setup in steps). need: what must be on the
// screen then (touch: only on a touch screen). board: the part that can't get tiny
// (null for a game whose board is a wide strip, like Spin & Solve's puzzle).
// cell: a board of squares to tap ({ cols, min }): on a touch screen each square is at least min pixels across. cols
// 'map' is Tower Defense's map, 18 squares across when it's wide and 10 when it's turned to stand tall.
// setup: what has to be whole on the screen on the setup screen, before anything is tapped (every choice up to and
// including Start), checked at the upright sizes. steps: a setup that's two steps on a phone (setup-steps.js): what
// has to be whole on the screen on step 1 (one), what's tapped to go on (next), and what on step 2 (two). On an
// upright phone those are checked instead of `setup`, which a tablet and a laptop still get.
const GAMES = [
  { name: 'Sudoku', path: '/sudoku.html', start: ['#coverBtn'], board: '#board, .sd-board', need: ['.sd-board', '#tools', '#pad'] },
  { name: 'Clueless Crosswords', path: '/clueless.html', start: ['#coverBtn'], board: '#grid', need: ['#clueBar', '#grid', '#tools'], touch: ['#keys'] },
  { name: 'Snake', path: '/snake.html', start: [], board: '#canvas', need: ['#canvas'], touch: ['#pad'] },
  { name: 'Block Drop', path: '/blocks.html', start: [], board: '#canvas', need: ['#canvas'], touch: ['#pad'] },
  { name: 'Brick Breaker', path: '/bricks.html', start: [], board: '#canvas', need: ['#canvas'] },
  { name: 'Space Sharks', path: '/sharks.html', start: [], board: '#canvas', need: ['#canvas'] },
  { name: 'Tower Defense', path: '/towers.html', start: ['#playBtn', '#waveBtn'], board: '#canvas', cell: { cols: 'map', min: 22 }, need: ['#stage', '#waveBtn', '#buildRow'],
    setup: ['#modeSeg', '#campaignList', '#playBtn'] },
  { name: 'Words with Family', path: '/crisscross.html', start: ['#newBotBtn', { fill: '#localPlayers input', text: 'Tester' }, '#localGo'], board: '#board', need: ['#board', '#rack', '#playBtn'] },
  { name: 'Spin & Solve', path: '/spinsolve.html', start: ['?.steps-next', '#goBtn'], board: null, need: ['#puzzleBoard', '#spinBtn', '#vowelBtn', '#solveBtn'],
    setup: ['#levelList', '#packSelect', '#suggestBtn', '#modeSeg', '#roundSeg', '#timerSeg', '#goBtn'],
    steps: { one: ['#modeSeg', '#levelList', '#packSelect', '#suggestBtn', '.steps-next'], next: '.steps-next',
      two: ['#roundSeg', '#timerSeg', '.steps-back', '#goBtn'] },
    // Sideways, the puzzle list and Suggest move to step 2, so step 1 fits.
    wideSteps: { one: ['#modeSeg', '#levelList', '.steps-next'], next: '.steps-next',
      two: ['#packSelect', '#suggestBtn', '#roundSeg', '#timerSeg', '.steps-back', '#goBtn'] } },
  { name: 'Chess', path: '/chess.html', start: ['#goBtn'], board: '#board', need: ['#board', '#statusLine', '#gameBtns'],
    setup: ['#modeSeg', '#levelSeg', '#colorSeg', '#goBtn'] },
  { name: 'Know-It-All', path: '/trivia.html', start: ['?.steps-next', '#goBtn'], board: null, need: ['#qText', '#answers'],
    setup: ['#levelList', '#genreChips', '#packSelect', '#diffSeg', '#countSeg', '#secsSeg', '#suggestBtn', '#modeSeg', '#goBtn'],
    steps: { one: ['#modeSeg', '#levelList', '.steps-next'], next: '.steps-next',
      two: ['#genreChips', '#packSelect', '#diffSeg', '#countSeg', '#secsSeg', '#suggestBtn', '.steps-back', '#goBtn'] } },
  // Rambler's first step is its ways to play, and tapping one goes on (there's no Next).
  { name: 'Rambler', path: '/rambler.html', start: ['#modeList .mode.no-tv[data-mode="solo"]', '#startBtn'], board: '#board', need: ['#board', '#traceBar', '#doneBtn'],
    setup: ['#dailyCard', '#modeList', '#sizeSeg', '#durationSeg', '#difficultySeg', '#profileSeg', '#startBtn'],
    steps: { one: ['#dailyCard', '#modeList'], next: '#modeList .mode.no-tv[data-mode="solo"]',
      two: ['#sizeSeg', '#durationSeg', '#difficultySeg', '#profileSeg', '.steps-back', '#startBtn'] },
    // Sideways the ways to play are cards in a grid with today's board, so each card is checked by itself.
    wideSteps: { one: ['#dailyCard', '#modeList .mode.no-tv[data-mode="room"]', '#modeList .mode.no-tv[data-mode="find"]', '#modeList .mode.no-tv[data-mode="marathon"]',
      '#modeList .mode.no-tv[data-mode="solo"]', '#modeList .mode.no-tv[data-mode="turns"]'], next: '#modeList .mode.no-tv[data-mode="solo"]',
      two: ['#sizeSeg', '#durationSeg', '#difficultySeg', '#profileSeg', '.steps-back', '#startBtn'] } },
  { name: 'Dare Devil', path: '/daredevil.html', start: ['?.steps-next', '#goBtn'], board: '#deckBtn', need: ['#scoreStrip', '#deckBtn'],
    setup: ['#levelList', '#lengthSeg', '#modeSeg', '#nameList .name-row:last-child', '#addPlayerBtn', '#goBtn'],
    steps: { one: ['#modeSeg', '#nameList .name-row:last-child', '#addPlayerBtn', '.steps-next'], next: '.steps-next',
      two: ['#levelList', '#lengthSeg', '.steps-back', '#goBtn'] } },
  { name: 'Uh-Oh: Part Deux', path: '/partdeux.html', start: ['#goBtn', '#passReady'], board: null, need: ['#drawPile', '#discard', '#hand', '#drawBtn'],
    setup: ['#levelList', '#modeSeg', '#nameList .name-row:last-child', '#addPlayerBtn', '#goBtn'] },
  { name: 'Shuffle Scuffle', path: '/scuffle.html', start: ['#goBtn'], board: null,
    need: ['.hud', '#guess', '#tiles', '#shuffleBtn', '#clearBtn', '#backBtn', '#enterBtn', '#goal', '#found', '#doneBtn'],
    setup: ['#modeSeg', '#dictSeg', '#goBtn'] },
  // The 3D cabinet games draw in software in the test browser, slowly, so they get triple time.
  { name: 'Big Swing', path: '/bigswing.html', start: ['.cab-go'], board: '#stage', need: ['#stage', '.cab-pad'], slow: true },
  // Two more cabinet games: Bucket Drop's score row is the longest, and the Racer has three big buttons.
  { name: 'Bucket Drop', path: '/bucketdrop.html', start: ['.cab-go'], board: '#stage', need: ['#stage', '.cab-pad'], slow: true },
  { name: 'Racer', path: '/racer.html', start: ['.cab-go'], board: '#stage', need: ['#stage', '.cab-pad'], slow: true },
];

// Game and size pairs that don't fit yet, with why. Fixed in order on the to-do list.
const KNOWN = {
  "Space Sharks @ phone turned sideways": "skip: Space Sharks is played upright; turned sideways it pauses and asks for the phone to be upright (sharks-pause.spec.js)",
  "Space Sharks @ small phone turned sideways": "skip: Space Sharks is played upright; turned sideways it pauses and asks for the phone to be upright (sharks-pause.spec.js)",
  "Space Sharks @ phone turned sideways with the browser bars showing": "skip: Space Sharks is played upright; turned sideways it pauses and asks for the phone to be upright (sharks-pause.spec.js)",
  "Uh-Oh: Part Deux @ laptop": "skip: fits on some machines and not others; on Windows the page scrolls a little below the hand",
};

test.describe.configure({ mode: 'parallel' });

for (const game of GAMES) {
  for (const [label, viewport, touch, covered = 0] of SIZES) {
    test(`${game.name} fits a ${label} (${viewport.width}×${viewport.height})`, async ({ browser }, info) => {
      test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
      if (game.slow) test.slow();
      const known = KNOWN[`${game.name} @ ${label}`];
      if (known && known.startsWith('skip: ')) test.skip(true, known.slice(6));
      else if (known) test.fail(true, known);
      const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch && viewport.width < 900 });
      const page = await ctx.newPage();
      // Chrome reports the part its tab row covers through the visual viewport, so
      // the test browser is made to report it the same way.
      if (covered) {
        await page.addInitScript(cov => {
          const vv = new EventTarget();
          for (const [k, get] of Object.entries({ height: () => innerHeight - cov, width: () => innerWidth, scale: () => 1, offsetTop: () => 0, offsetLeft: () => 0, pageTop: () => scrollY, pageLeft: () => scrollX })) {
            Object.defineProperty(vv, k, { get });
          }
          Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
        }, covered);
      }
      await quietFonts(page);
      const problems = watchProblems(page);
      await openPage(page, game.path);
      const guest = page.getByRole('button', { name: /Play as a guest/ });
      if (await guest.isVisible().catch(() => false)) {
        await guest.click();
        await page.getByRole('button', { name: 'Play', exact: true }).click();
      }
      const close = page.locator('.tut-x');
      if (await close.isVisible().catch(() => false)) await close.click();
      for (const s of game.start) {
        if (typeof s === 'string' && s.startsWith('?')) {
          const maybe = page.locator(s.slice(1)).first();
          if (await maybe.isVisible().catch(() => false)) await maybe.click();
        } else if (typeof s === 'string') await page.locator(s).first().click();
        else await page.locator(s.fill).first().fill(s.text);
      }
      await page.waitForTimeout(1000);

      const need = [...game.need, ...(touch ? game.touch || [] : [])];
      const report = await page.evaluate(({ need, board, covered, cell, touch }) => {
        const vw = innerWidth, vh = innerHeight - covered, out = [];
        for (const sel of need) {
          const el = document.querySelector(sel);
          if (!el) { out.push(`${sel} isn't on the page`); continue; }
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) { out.push(`${sel} is hidden`); continue; }
          if (r.top < -1 || r.left < -1 || r.bottom > vh + 1 || r.right > vw + 1) {
            out.push(`${sel} runs off the screen (top ${Math.round(r.top)}, bottom ${Math.round(r.bottom)} of ${vh}; left ${Math.round(r.left)}, right ${Math.round(r.right)} of ${vw})`);
            continue;
          }
          // Something else on top of it (a banner, another panel) counts as covered.
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) out.push(`${sel} is covered by ${hit.tagName.toLowerCase()}${hit.id ? '#' + hit.id : ''}${hit.className && typeof hit.className === 'string' ? '.' + hit.className.split(' ')[0] : ''}`);
        }
        const b = board && document.querySelector(board);
        if (b) {
          const r = b.getBoundingClientRect();
          // A board narrower than a third of the screen's short side is too small to play.
          const least = Math.min(vw, vh) * 0.33;
          if (Math.min(r.width, r.height) < least) out.push(`the board is squashed to ${Math.round(r.width)}×${Math.round(r.height)}`);
          // A board of squares to tap: each one at least this many pixels across on a touch screen.
          const cols = cell && (cell.cols === 'map' ? (r.width > r.height ? 18 : 10) : cell.cols);
          if (cell && touch && r.width / cols < cell.min - 0.01) out.push(`the board's squares are ${(r.width / cols).toFixed(1)}px, under ${cell.min}px`);
        }
        if (document.documentElement.scrollWidth > vw + 1) out.push(`the page scrolls sideways (${document.documentElement.scrollWidth} wide)`);
        // Turned sideways there's no room to spare, so the page mustn't scroll at all.
        if (innerWidth > innerHeight && document.documentElement.scrollHeight > innerHeight + 1) out.push(`the page scrolls (${document.documentElement.scrollHeight} tall)`);
        // The bug-report button mustn't sit on anything you play with.
        const bug = document.querySelector('.fb-bug');
        const br = bug && getComputedStyle(bug).display !== 'none' && bug.getBoundingClientRect();
        if (br && br.width) for (const sel of need) {
          const el = document.querySelector(sel);
          for (const c of el ? [el, ...el.querySelectorAll('button')] : []) {
            const r = c.getBoundingClientRect();
            if (r.width && r.left < br.right && r.right > br.left && r.top < br.bottom && r.bottom > br.top) { out.push(`the bug-report button sits on ${sel}`); break; }
          }
        }
        return out;
      }, { need, board: game.board, covered, cell: game.cell || null, touch });
      await page.screenshot({ path: info.outputPath('screen.png') });
      expect(report, report.join('\n')).toEqual([]);
      expect(problems, problems.join('\n')).toEqual([]);
      await ctx.close();
    });
  }
}

// Opens a page at a size, with Chrome's tab row reported the way the check above does.
async function openAt(browser, path, viewport, covered, touch = true, mobile = touch) {
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: mobile });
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
  await quietFonts(page);
  await openPage(page, path);
  // The Who's playing? card can open a moment after the page does (on a slow machine, after this
  // would have looked). Without ARKS ID it's the guest card itself, with no "Play as a guest" button.
  const card = page.locator('.apf.open');
  await card.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
  if (await card.isVisible().catch(() => false)) {
    const guest = card.getByRole('button', { name: /Play as a guest/ });
    if (await guest.isVisible().catch(() => false)) await guest.click();
    await card.getByRole('button', { name: 'Play', exact: true }).click();
    await card.waitFor({ state: 'hidden' });
  }
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  return { ctx, page };
}

// The setup screens: every choice and the Start button are whole on the screen without scrolling, not covered,
// and clear of the bug-report button. A phone turned sideways too (2026-12-03): the long setups keep their two
// steps there, each in two columns, the short ones are one screen, and the start button is at the bottom.
for (const game of GAMES.filter(g => g.setup)) {
  for (const [label, viewport, touch, covered = 0] of SIZES) {
    test(`${game.name}'s setup fits a ${label} (${viewport.width}×${viewport.height})`, async ({ browser }, info) => {
      test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
      const known = KNOWN[`${game.name}'s setup @ ${label}`];
      if (known && known.startsWith('skip: ')) test.skip(true, known.slice(6));
      else if (known) test.fail(true, known);
      const { ctx, page } = await openAt(browser, game.path, viewport, covered, touch, touch && viewport.width < 900);
      await page.waitForTimeout(600);
      // An upright phone, or one turned sideways: the setup in two steps, each whole on the screen.
      const sideways = viewport.width > viewport.height && viewport.height < 500;
      const steps = game.steps && (viewport.width < 760 || sideways) ? (sideways && game.wideSteps) || game.steps : null;
      if (steps) {
        const one = await setupReport(page, steps.one, covered);
        await page.screenshot({ path: info.outputPath('setup-step1.png') });
        await page.locator(steps.next).first().click();
        await page.waitForTimeout(400);
        const two = await setupReport(page, steps.two, covered);
        await page.screenshot({ path: info.outputPath('setup-step2.png') });
        expect([...one.map(x => `step 1: ${x}`), ...two.map(x => `step 2: ${x}`)], [...one, ...two].join('\n')).toEqual([]);
        await ctx.close();
        return;
      }
      const report = await setupReport(page, game.setup, covered);
      await page.screenshot({ path: info.outputPath('setup.png') });
      expect(report, report.join('\n')).toEqual([]);
      await ctx.close();
    });
  }
}

// An upright phone whose page gets wider than tall (the keyboard is up, or a split screen) is not a phone turned
// sideways: it keeps the upright layout, and so does a small phone turned sideways get room for a name.
test('a setup wider than tall but narrow keeps the upright layout', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
  for (const path of ['/trivia.html', '/partdeux.html']) {
    const { ctx, page } = await openAt(browser, path, { width: 412, height: 340 }, 0);
    await page.waitForTimeout(300);
    expect(await page.locator('.steps-wide').count(), path).toBe(0);
    await ctx.close();
  }
});
test("Rambler's Pass & Play names have room on a small phone turned sideways", async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
  for (const viewport of [{ width: 667, height: 375 }, { width: 740, height: 360 }]) {
    const { ctx, page } = await openAt(browser, '/rambler.html', viewport, 0);
    await page.locator('#modeList .mode.no-tv[data-mode="turns"]').click();
    await page.waitForTimeout(300);
    const w = await page.locator('#playersEdit input').first().evaluate(el => el.getBoundingClientRect().width);
    expect(w, `${viewport.width} wide`).toBeGreaterThanOrEqual(80);
    await ctx.close();
  }
});

// What's wrong with a setup screen as it is now: each of `need` whole on the screen, not covered and clear of the
// bug-report button, and nothing scrolling sideways.
function setupReport(page, need, covered) {
  return page.evaluate(({ need, covered }) => {
    const vw = innerWidth, vh = innerHeight - covered, out = [];
    const bug = document.querySelector('.fb-bug');
    const br = bug && getComputedStyle(bug).display !== 'none' && bug.getBoundingClientRect();
    for (const sel of need) {
      const el = document.querySelector(sel);
      if (!el) { out.push(`${sel} isn't on the page`); continue; }
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) { out.push(`${sel} is hidden`); continue; }
      if (r.top < -1 || r.left < -1 || r.bottom > vh + 1 || r.right > vw + 1) {
        out.push(`${sel} runs off the screen (top ${Math.round(r.top)}, bottom ${Math.round(r.bottom)} of ${vh})`);
        continue;
      }
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) out.push(`${sel} is covered by ${hit.tagName.toLowerCase()}${hit.id ? '#' + hit.id : ''}`);
      if (br && br.width && r.left < br.right && r.right > br.left && r.top < br.bottom && r.bottom > br.top) out.push(`the bug-report button sits on ${sel}`);
    }
    if (document.documentElement.scrollWidth > vw + 1) out.push(`the page scrolls sideways (${document.documentElement.scrollWidth} wide)`);
    return out;
  }, { need, covered });
}

const UPRIGHT_PHONES = SIZES.filter(s => s[2] && s[1].height > s[1].width && s[1].width < 600);

// Whole on the screen above anything covering its bottom, and the thing in its middle is itself.
const onScreen = (page, sel, covered) => page.evaluate(({ sel, covered }) => {
  const el = document.querySelector(sel);
  const r = el.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return r.top >= -1 && r.bottom <= innerHeight - covered + 1 && !!hit && (el === hit || el.contains(hit))
    ? '' : `${sel}: ${Math.round(r.top)}-${Math.round(r.bottom)} of ${innerHeight - covered}`;
}, { sel, covered });

// With four players, the names take another row; Start must still be on the screen.
for (const [game, path] of [['Dare Devil', '/daredevil.html'], ['Uh-Oh: Part Deux', '/partdeux.html']]) {
  for (const [label, viewport, , covered = 0] of UPRIGHT_PHONES) {
    test(`${game}'s Start is on the screen with four players on a ${label}`, async ({ browser }, info) => {
      test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
      const { ctx, page } = await openAt(browser, path, viewport, covered);
      await page.locator('#addPlayerBtn').click();
      await page.locator('#addPlayerBtn').click();
      await expect(page.locator('#nameList .name-row')).toHaveCount(4);
      await page.waitForTimeout(200);
      // Dare Devil's setup is two steps on a phone, so Next stands where Start does on one screen.
      const start = await page.locator('.steps-next').isVisible() ? '.steps-next' : '#goBtn';
      expect(await onScreen(page, start, covered)).toBe('');
      expect(await onScreen(page, '#addPlayerBtn', covered)).toBe('');
      await ctx.close();
    });
  }
}

// Uh-Oh: Part Deux and Dare Devil at their fullest: the Drinking switch showing (an adult deck), four players, and
// back from Create a game lobby. Start stays on the screen, and every mode button is big enough to tap. The shared
// device button sits over the heading, and the two multiple-device buttons side by side under it.
for (const [game, path] of [['Uh-Oh: Part Deux', '/partdeux.html'], ['Dare Devil', '/daredevil.html']])
for (const [label, viewport, , covered = 0] of [...UPRIGHT_PHONES, ['small phone', { width: 360, height: 640 }, true]]) {
  test(`${game}'s Start and mode buttons with everything showing on a ${label}`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, path, viewport, covered);
    const rows = await page.evaluate(() => ['[data-mode="local"]', '#modeSeg > .mode-label', '[data-mode="host"]', '[data-mode="join"]']
      .map(s => Math.round(document.querySelector(s).getBoundingClientRect().top)));
    expect(rows[0], 'the shared device button is above the heading').toBeLessThan(rows[1]);
    expect(rows[1], 'the heading is above its two buttons').toBeLessThan(rows[2]);
    expect(rows[2], 'the two multiple-device buttons share a row').toBe(rows[3]);
    await page.evaluate(() => document.getElementById('drinkRow').classList.remove('hidden'));
    await page.locator('#addPlayerBtn').click();
    await page.locator('#addPlayerBtn').click();
    await page.locator('[data-mode="host"]').click();
    await page.locator('[data-mode="local"]').click();
    await expect(page.locator('#nameList .name-row')).toHaveCount(4);
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(200);
    // Dare Devil's setup is two steps on a phone: Next on the first, then the Drinking switch and Start on the second.
    const stepped = await page.locator('.steps-next').isVisible();
    expect(await onScreen(page, stepped ? '.steps-next' : '#goBtn', covered)).toBe('');
    const short = await page.evaluate(() => [...document.querySelectorAll('#modeSeg > button')].filter(b => b.offsetParent)
      .map(b => [b.textContent.trim(), Math.round(b.getBoundingClientRect().height)]).filter(([, h]) => h < 36));
    expect(short, 'mode buttons under 36px').toEqual([]);
    if (stepped) {
      const small = sel => page.evaluate(s => [...document.querySelectorAll(s)].filter(b => b.offsetParent)
        .map(b => [b.id || b.placeholder || b.textContent.trim(), Math.round(b.getBoundingClientRect().height)]).filter(([, h]) => h < 36), sel);
      expect(await small('#nameList input, #nameList button, #addPlayerBtn'), 'names and Add player under 36px').toEqual([]);
      // A message about the last try goes when the mode or the step changes.
      await page.evaluate(() => { document.getElementById('setupMsg').textContent = 'Something went wrong.'; });
      await page.locator('.steps-next').click();
      await page.waitForTimeout(200);
      await expect(page.locator('#setupMsg')).toHaveText('');
      for (const sel of ['#levelList', '#drinkRow', '#lengthSeg', '.steps-back', '#goBtn']) expect(await onScreen(page, sel, covered)).toBe('');
      expect(await small('#lengthSeg button'), 'How long? buttons under 36px').toEqual([]);
      // List Hosted Games has no second step: picked after turning the phone sideways (still in steps there, so
      // Back first), it's on step 1 when the phone is upright again, with its lobbies showing and no dots
      // promising a step 2.
      await page.setViewportSize({ width: 844, height: 390 });
      await page.locator('.steps-back').click();
      await page.locator('[data-mode="join"]').click();
      await page.setViewportSize(viewport);
      await expect(page.locator('#joinSetup')).toBeVisible();
      await expect(page.locator('.steps-back')).toBeHidden();
      await expect(page.locator('.steps-dots')).toBeHidden();
      await page.locator('[data-mode="local"]').click();
      await expect(page.locator('.steps-next')).toBeVisible();
      await expect(page.locator('.steps-dots')).toBeVisible();
    }
    await ctx.close();
  });
}

// Rambler's 5x5 board on a short screen: every die inside the board, and its last row above the word being traced.
for (const [label, viewport, , covered = 0] of UPRIGHT_PHONES.filter(s => s[1].width === 412)) {
  test(`Rambler's 5x5 board fits a ${label}`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/rambler.html', viewport, covered);
    await page.locator('#modeList .mode.no-tv[data-mode="solo"]').click();
    await page.locator('#sizeSeg button').nth(1).click();
    await page.locator('#startBtn').click();
    await expect(page.locator('#board .die')).toHaveCount(25);
    await page.waitForTimeout(500);
    const out = await page.evaluate(() => {
      const b = document.querySelector('#board').getBoundingClientRect();
      const trace = document.querySelector('#traceBar').getBoundingClientRect();
      const bad = [];
      for (const d of document.querySelectorAll('#board .die')) {
        const r = d.getBoundingClientRect();
        if (r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1) bad.push(`a die runs out of the board (${Math.round(r.bottom)} > ${Math.round(b.bottom)})`);
        if (r.bottom > trace.top + 1) bad.push(`a die sits on the traced word (${Math.round(r.bottom)} > ${Math.round(trace.top)})`);
      }
      return [...new Set(bad)];
    });
    expect(out).toEqual([]);
    expect(await onScreen(page, '#doneBtn', covered)).toBe('');
    await ctx.close();
  });
}

// Typing a word in Rambler opens the phone's keyboard, which makes the visual viewport about 300px shorter. The board
// must not shrink to nothing or spill over the typing row.
test('Rambler keeps its board when the keyboard opens for typing a word', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here.');
  const ctx = await browser.newContext({ viewport: { width: 412, height: 640 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    const vv = new EventTarget();
    window.__keyboard = 0;
    window.__openKeyboard = px => { window.__keyboard = px; vv.dispatchEvent(new Event('resize')); };
    for (const [k, get] of Object.entries({ height: () => innerHeight - window.__keyboard, width: () => innerWidth, scale: () => 1, offsetTop: () => 0, offsetLeft: () => 0, pageTop: () => scrollY, pageLeft: () => scrollX })) {
      Object.defineProperty(vv, k, { get });
    }
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
  });
  await quietFonts(page);
  await openPage(page, '/rambler.html');
  const guest = page.getByRole('button', { name: /Play as a guest/ });
  if (await guest.isVisible().catch(() => false)) {
    await guest.click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
  }
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator('#modeList .mode.no-tv[data-mode="solo"]').click();
  await page.locator('#startBtn').click();
  await expect(page.locator('#board .die')).toHaveCount(16);
  await page.locator('#typeInput').focus();
  await page.evaluate(() => window.__openKeyboard(300));
  await page.waitForTimeout(400);
  const out = await page.evaluate(() => {
    const b = document.querySelector('#board').getBoundingClientRect();
    const row = document.querySelector('#typeRow').getBoundingClientRect();
    const bad = [];
    if (Math.min(b.width, b.height) < 150) bad.push(`the board shrank to ${Math.round(b.width)}x${Math.round(b.height)}`);
    for (const d of document.querySelectorAll('#board .die')) {
      const r = d.getBoundingClientRect();
      if (r.bottom > row.top + 1 && r.top < row.bottom - 1) { bad.push('a die sits on the typing row'); break; }
    }
    return bad;
  });
  expect(out).toEqual([]);
  await ctx.close();
});

// Know-It-All while playing: the bug-report button isn't over the answers or Quit.
for (const [label, viewport, , covered = 0] of UPRIGHT_PHONES) {
  test(`Know-It-All's answers and Quit are clear of the bug-report button on a ${label}`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/trivia.html', viewport, covered);
    await nextStep(page);
    await page.locator('#goBtn').click();
    await expect(page.locator('#answers button').first()).toBeVisible({ timeout: 10000 });
    const out = await page.evaluate(() => {
      const bug = document.querySelector('.fb-bug');
      const br = bug && getComputedStyle(bug).display !== 'none' && bug.getBoundingClientRect();
      if (!br || !br.width) return [];
      const bad = [];
      for (const el of [...document.querySelectorAll('#answers button'), document.querySelector('#quitBtn')]) {
        const r = el.getBoundingClientRect();
        if (r.width && r.left < br.right && r.right > br.left && r.top < br.bottom && r.bottom > br.top) bad.push(`the bug-report button sits on ${el.id || el.textContent.trim()}`);
      }
      return bad;
    });
    expect(out).toEqual([]);
    await ctx.close();
  });
}

// Know-It-All's setup in two columns on a tablet: each row of choices stays one row.
test('Know-It-All\'s setup keeps each row of choices on one row on a tablet', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here.');
  const { ctx, page } = await openAt(browser, '/trivia.html', { width: 768, height: 1024 }, 0);
  await page.waitForTimeout(400);
  const out = await page.evaluate(() => {
    const bad = [];
    for (const seg of document.querySelectorAll('#setup .seg')) {
      const tops = new Set([...seg.children].filter(b => b.getBoundingClientRect().width).map(b => Math.round(b.getBoundingClientRect().top)));
      if (tops.size > 1) bad.push(`#${seg.id} wraps onto ${tops.size} rows`);
    }
    // Start comes after every choice: below the last one in the right-hand column.
    const go = document.querySelector('#goBtn').getBoundingClientRect();
    const panels = [...document.querySelectorAll('#setup > .panel')].map(p => p.getBoundingClientRect());
    const right = panels.filter(p => p.left > innerWidth / 2 - 20);
    if (!right.length || go.bottom < Math.max(...right.map(p => p.bottom)) - 30) bad.push('Let\'s play isn\'t at the end of the right-hand column');
    return bad;
  });
  expect(out).toEqual([]);
  await ctx.close();
});

// A start card that shrinks with its board must still fit inside it, or its text
// spills over the buttons around it and catches their taps.
for (const [label, viewport, , covered = 0] of SIZES.filter(s => s[2] && s[1].height > s[1].width)) {
  test(`Clueless Crosswords' start card fits inside the grid on a ${label}`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/clueless.html', viewport, covered);
    await page.waitForTimeout(600);
    const grid = await page.locator('#grid').boundingBox();
    const card = await page.locator('.cl-cover-box').boundingBox();
    expect(card.y).toBeGreaterThanOrEqual(grid.y - 1);
    expect(card.y + card.height).toBeLessThanOrEqual(grid.y + grid.height + 1);
    await ctx.close();
  });
}

// A pop-up message sits above Chrome's tab row, where it can be seen.
test('a pop-up message clears Chrome\'s tab row', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here.');
  const { ctx, page } = await openAt(browser, '/sudoku.html', { width: 412, height: 860 }, 136);
  await page.locator('#coverBtn').click();
  await page.locator('#undoBtn').click();   // nothing to undo yet, so it says so
  const toast = page.locator('.toast').first();
  await expect(toast).toBeVisible();
  const box = await toast.boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(860 - 136);
  await ctx.close();
});

// The ☰ sheet sits above Chrome's tab row, so its first item (the last game's results) can be tapped.
test('the menu clears Chrome\'s tab row, last game\'s results included', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here.');
  const { ctx, page } = await openAt(browser, '/snake.html', { width: 412, height: 860 }, 136);
  await expect(async () => {
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => page.evaluate(() => document.body.dataset.state), { timeout: 1500 }).toBe('playing');
  }).toPass({ timeout: 10000 });
  await expect(page.locator('.ew-card')).toBeVisible({ timeout: 20000 });
  await page.locator('.ew-card').getByRole('button', { name: 'Close' }).click();
  await page.locator('.ah-waffle').click();
  const item = page.locator('.ah-menu button', { hasText: 'Last game\'s results' });
  await expect(item).toBeVisible();
  await page.waitForTimeout(400);
  const box = await item.boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(860 - 136);
  const sheet = await page.locator('.ah-menu').boundingBox();
  expect(sheet.y + sheet.height).toBeLessThanOrEqual(860 - 136);
  await ctx.close();
});

// Turned sideways, the menu holds what moved off the screen, so all of it has to be
// reachable, and what moved has to work there.
for (const [label, viewport] of SIZES.filter(s => s[2] && s[1].width > s[1].height)) {
  test(`Clueless Crosswords sideways on a ${label}: the menu, the clues and pausing work`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/clueless.html', viewport, 0);
    await expect(page.locator('#levelSeg')).toBeVisible();
    await page.locator('#coverBtn').click();
    await expect(page.locator('#levelSeg')).toBeHidden();
    // The keyboard is all on the screen.
    const keys = await page.locator('#keys').boundingBox();
    expect(keys.y + keys.height).toBeLessThanOrEqual(viewport.height + 1);
    // Every item in the menu is on the screen.
    await page.locator('.ah-waffle, [aria-label="Menu"]').first().click();
    const items = page.locator('.ah-menu .grid button');
    await expect(items.first()).toBeVisible();
    const last = await items.last().boundingBox();
    const menu = await page.locator('.ah-menu').boundingBox();
    expect(menu.y + menu.height).toBeLessThanOrEqual(viewport.height + 1);
    // All the clues opens a sheet that's on the screen.
    await page.locator('.ah-menu .grid button', { hasText: /clues/i }).first().click();
    const lists = page.locator('#lists');
    await expect(lists).toBeVisible();
    const box = await lists.boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
    await page.locator('#cluesClose').click();
    await expect(lists).toBeHidden();
    expect(last).toBeTruthy();
    await ctx.close();
  });
}

// Tower Defense turned sideways: the towers are always in the build bar, and after
// picking a square every one of them has to be on the screen to be tapped.
for (const [label, viewport] of SIZES.filter(s => s[2] && s[1].width > s[1].height)) {
  test(`Tower Defense sideways on a ${label}: the towers are on the screen after picking a square`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/towers.html', viewport, 0);
    await page.locator('#playBtn').tap();
    const map = await page.locator('#canvas').boundingBox();
    const sq = await page.evaluate(() => window.TowersTest.free());
    await page.touchscreen.tap(map.x + sq.fx * map.width, map.y + sq.fy * map.height);
    await expect(page.locator('#buildHow')).toContainText('Now pick a tower');
    const buttons = page.locator('#buildRow button');
    await expect(buttons).toHaveCount(12);
    await expect(buttons.first()).toBeVisible();
    for (const b of await buttons.all()) {
      const r = await b.boundingBox();
      expect(r.y + r.height, await b.innerText()).toBeLessThanOrEqual(viewport.height + 1);
    }
    await ctx.close();
  });
}

// Tower Defense at every size: the build bar is whole on the screen before the first
// wave, a picked tower's Upgrade and Sell are whole on the screen during one, and the
// bug-report button never sits on either.
for (const [label, viewport, , covered = 0] of SIZES) {
  test(`Tower Defense on a ${label}: the towers, and a picked tower's Upgrade and Sell, are on the screen`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/towers.html', viewport, covered);
    // Who's playing? can open a moment after the page settles.
    await page.waitForTimeout(800);
    const guest = page.getByRole('button', { name: /Play as a guest/ });
    if (await guest.isVisible().catch(() => false)) {
      await guest.click();
      await page.getByRole('button', { name: 'Play', exact: true }).click();
    }
    await expect(page.locator('.apf').first()).toBeHidden();
    await page.locator('#playBtn').click();
    // Whole on the screen, not covered by anything, and clear of the bug-report button.
    const check = sel => page.evaluate(({ sel, covered }) => {
      const vw = innerWidth, vh = innerHeight - covered, out = [];
      const bug = document.querySelector('.fb-corner');
      const b = bug && bug.getBoundingClientRect();
      const bugOn = b && b.width && b.height && getComputedStyle(bug).display !== 'none' && getComputedStyle(bug).visibility !== 'hidden';
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        const name = `${sel} "${el.textContent.trim().replace(/\s+/g, ' ')}"`;
        if (!r.width || !r.height) { out.push(`${name} is hidden`); continue; }
        if (r.top < -1 || r.left < -1 || r.bottom > vh + 1 || r.right > vw + 1) out.push(`${name} runs off the screen (${Math.round(r.top)}-${Math.round(r.bottom)} of ${vh})`);
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) out.push(`${name} is covered by ${hit.tagName.toLowerCase()}.${String(hit.className).split(' ')[0]}`);
        if (bugOn && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top) out.push(`the bug-report button sits on ${name}`);
      }
      if (!document.querySelectorAll(sel).length) out.push(`${sel} isn't on the page`);
      if (document.documentElement.scrollWidth > vw + 1) out.push('the page scrolls sideways');
      return out;
    }, { sel, covered });
    expect(await check('#buildRow, #buildRow button')).toEqual([]);
    await page.locator('#waveBtn').click();
    await page.waitForTimeout(600);
    expect(await check('#buildRow button')).toEqual([]);
    const sq = await page.evaluate(() => window.TowersTest.free());
    const map = await page.locator('#canvas').boundingBox();
    await page.touchscreen.tap(map.x + sq.fx * map.width, map.y + sq.fy * map.height);
    await page.locator('#buildRow button', { hasText: 'Archer' }).tap();
    // Upright, the card would sit on the wave button, and on a phone turned sideways it takes the towers' place,
    // so it waits for a tap on the tower.
    if ((viewport.height > viewport.width && viewport.width < 900) || viewport.height < 600) {
      await expect(page.locator('.tower-actions')).toHaveCount(0);
      await page.touchscreen.tap(map.x + sq.fx * map.width, map.y + sq.fy * map.height);
    }
    await expect(page.locator('.tower-actions')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await check('.tower-actions button')).toEqual([]);
    if (viewport.height > viewport.width) {
      // Upright, the card sits over the controls under the map (the build bar), never over the map and its castle.
      const card = await page.locator('#info').boundingBox();
      expect(card.y).toBeGreaterThanOrEqual(map.y + map.height - 1);
    } else if (viewport.height < 600) {
      // On a phone turned sideways the card takes the twelve towers' place until it's put away, and then they're back.
      await expect(page.locator('#buildBar')).toBeHidden();
    } else expect(await check('#buildRow button')).toEqual([]);
    // The tower's description and its count on a line of its own are never left out, even on the smallest
    // sideways phone.
    await expect(page.locator('.tower-head .kills')).toHaveText('Monsters defeated: 0');
    expect(await check('.tower-head small')).toEqual([]);
    if (viewport.width > viewport.height && viewport.height < 600) {
      expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1);
    }
    await ctx.close();
  });
}

// Tower Defense with twelve towers (2026-12-08, from a play-test). From wave 7 the next wave's list can be two lines
// long, and every tower still has to be on a sideways phone's screen under it.
for (const [label, viewport] of [['a small phone turned sideways', { width: 740, height: 360 }], ['a phone turned sideways', { width: 844, height: 390 }]]) {
  test(`Tower Defense on ${label}: all twelve towers are on the screen under the fullest next-wave list`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    await browser.newContext().then(c => c.close());
    const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.addInitScript(() => { try { localStorage.setItem('towers.mode', 'free'); localStorage.setItem('towers.map', 'fork'); localStorage.setItem('towers.level', 'medium'); } catch { /* none */ } });
    await quietFonts(page);
    await openPage(page, '/towers.html');
    const guest = page.getByRole('button', { name: /Play as a guest/ });
    if (await guest.isVisible().catch(() => false)) { await guest.click(); await page.getByRole('button', { name: 'Play', exact: true }).click(); }
    const close = page.locator('.tut-x');
    if (await close.isVisible().catch(() => false)) await close.click();
    await page.waitForFunction(() => window.TowersTest);
    await page.locator('#playBtn').click();
    // Wave 12 on its way, so wave 13's list (four kinds of monster, and which road) is showing.
    await page.evaluate(() => { const f = TowersTest.free(); TowersTest.setGold(5000); TowersTest.build('archer', f.x, f.y); TowersTest.game().wave = 11; });
    await page.locator('#waveBtn').click();
    await expect(page.locator('#nextUp')).toContainText('Wave 13');
    await expect(page.locator('#nextUp span')).not.toHaveCount(0);
    const buttons = page.locator('#buildRow button');
    await expect(buttons).toHaveCount(12);
    for (const b of await buttons.all()) {
      await expect(b).toBeVisible();
      const r = await b.boundingBox();
      expect(r.y + r.height, await b.innerText()).toBeLessThanOrEqual(viewport.height);
    }
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1);
    await ctx.close();
  });
}

// A picked Rocket has the longest card. On a short laptop its Upgrade and Sell are on the screen without scrolling,
// and on a short phone the card leaves the wave button showing.
for (const [label, viewport, touch] of [['a short laptop', { width: 1280, height: 640 }, false], ['a short phone', { width: 360, height: 640 }, true]]) {
  test(`Tower Defense on ${label}: a picked Rocket's Upgrade and Sell are on the screen${touch ? ', and its card leaves the wave button showing' : ''}`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const page = await ctx.newPage();
    await page.addInitScript(() => { try { localStorage.setItem('towers.mode', 'free'); localStorage.setItem('towers.map', 'creek'); localStorage.setItem('towers.level', 'medium'); } catch { /* none */ } });
    await quietFonts(page);
    await openPage(page, '/towers.html');
    const guest = page.getByRole('button', { name: /Play as a guest/ });
    if (await guest.isVisible().catch(() => false)) { await guest.click(); await page.getByRole('button', { name: 'Play', exact: true }).click(); }
    const close = page.locator('.tut-x');
    if (await close.isVisible().catch(() => false)) await close.click();
    await page.waitForFunction(() => window.TowersTest);
    await page.locator('#playBtn').click();
    await page.evaluate(() => { const f = TowersTest.free(); TowersTest.setGold(5000); TowersTest.build('rocket', f.x, f.y); TowersTest.game().wave = 11; window.rocketAt = f; });
    await page.locator('#waveBtn').click();
    await page.evaluate(() => TowersTest.pick(window.rocketAt.x, window.rocketAt.y));
    const actions = page.locator('#info .tower-actions button');
    await expect(actions).toHaveCount(2);
    await page.waitForTimeout(300);
    for (const b of await actions.all()) {
      await expect(b).toBeVisible();
      const r = await b.boundingBox();
      expect(r.y, await b.innerText()).toBeGreaterThanOrEqual(0);
      expect(r.y + r.height, await b.innerText()).toBeLessThanOrEqual(viewport.height);
      // Nothing sits on top of it.
      expect(await b.evaluate(el => { const q = el.getBoundingClientRect(); const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!hit && (hit === el || el.contains(hit)); })).toBe(true);
    }
    // The whole card says everything: the description, the numbers and what the next level gives.
    await expect(page.locator('#info .tower-head small').first()).toBeVisible();
    await expect(page.locator('#info .tower-next')).toBeVisible();
    if (touch) {
      const card = await page.locator('#info').boundingBox(), wave = await page.locator('#waveBtn').boundingBox(), map = await page.locator('#canvas').boundingBox();
      expect(card.y, 'the card starts under the wave button').toBeGreaterThanOrEqual(wave.y + wave.height - 1);
      expect(card.y).toBeGreaterThanOrEqual(map.y + map.height - 1);
      expect(await page.locator('#waveBtn').evaluate(el => { const q = el.getBoundingClientRect(); const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!hit && (hit === el || el.contains(hit)); })).toBe(true);
    } else expect(await page.evaluate(() => scrollY)).toBe(0);
    await ctx.close();
  });
}

// The pop-up message and a picked tower's own line (2026-12-08, second play-test). The message shows over the map,
// and a tap on any tower lands on that tower while it's up. The tower's line is three lines or fewer on the
// narrowest phone, and never over a way in.
for (const [label, viewport] of [['a short phone', { width: 360, height: 640 }], ['a phone', { width: 390, height: 844 }], ['a small phone turned sideways', { width: 740, height: 360 }]]) {
  test(`Tower Defense on ${label}: the pop-up message covers no tower, and a picked tower's line stays off the way in`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.addInitScript(() => { try { localStorage.setItem('towers.mode', 'free'); localStorage.setItem('towers.map', 'creek'); localStorage.setItem('towers.level', 'medium'); } catch { /* none */ } });
    await quietFonts(page);
    await openPage(page, '/towers.html');
    const guest = page.getByRole('button', { name: /Play as a guest/ });
    if (await guest.isVisible().catch(() => false)) { await guest.click(); await page.getByRole('button', { name: 'Play', exact: true }).click(); }
    const close = page.locator('.tut-x');
    if (await close.isVisible().catch(() => false)) await close.click();
    await page.waitForFunction(() => window.TowersTest);
    await page.locator('#playBtn').click();
    // Wave 12 on its way (the next wave's list at its longest), and too little gold for anything.
    await page.evaluate(() => { const f = TowersTest.free(); TowersTest.setGold(5000); TowersTest.build('archer', f.x, f.y); TowersTest.game().wave = 11; });
    await page.locator('#waveBtn').click();
    await page.evaluate(() => TowersTest.setGold(10));
    const buttons = page.locator('#buildRow button');
    const toast = page.locator('#toast');
    for (const b of await buttons.all()) {
      // Each tap brings the message up again ("You need ... more gold"), so it's showing for the next one.
      await b.tap({ force: true });
      await expect(toast).toBeVisible();
      await expect(toast).toContainText('more gold');
      const hit = await b.evaluate(el => { const q = el.getBoundingClientRect(); const at = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!at && (at === el || el.contains(at)); });
      expect(hit, await b.innerText()).toBe(true);
      const t = await toast.boundingBox(), r = await b.boundingBox();
      expect(t.x < r.x + r.width && t.x + t.width > r.x && t.y < r.y + r.height && t.y + t.height > r.y, `the message is on ${await b.innerText()}`).toBe(false);
    }
    // The message is over the map, and apart from the tower's own line (showing for the tower just tapped).
    const say = page.locator('#towerSay');
    await expect(say).toBeVisible();
    const t = await toast.boundingBox(), s = await say.boundingBox(), stage = await page.locator('#stage').boundingBox();
    expect(t.y).toBeGreaterThanOrEqual(stage.y);
    expect(t.y + t.height).toBeLessThanOrEqual(stage.y + stage.height);
    expect(t.y + t.height <= s.y || s.y + s.height <= t.y, 'the message and the tower\'s line overlap').toBe(true);
    // Every tower's line: three lines or fewer, and no square of the road's first stretch under it.
    await page.evaluate(() => TowersTest.setGold(9000));
    for (const b of await buttons.all()) {
      await b.tap();
      await expect(say).toBeVisible();
      const m = await page.evaluate(() => {
        const box = document.getElementById('towerSay'), r = box.getBoundingClientRect(), cs = getComputedStyle(box);
        const lines = Math.round((r.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 2) / parseFloat(cs.lineHeight));
        const g = TowersTest.game(), st = TowersTest.state(), c = document.getElementById('canvas').getBoundingClientRect();
        // Where the first six squares of each way in are on the screen.
        const covered = g.map.squares.flatMap(road => road.slice(0, 6)).filter(([x, y]) => {
          const fx = st.turned ? 1 - (y + 0.5) / 10 : (x + 0.5) / 18, fy = st.turned ? (x + 0.5) / 18 : (y + 0.5) / 10;
          const py = c.top + fy * c.height, px = c.left + fx * c.width;
          return py > r.top && py < r.bottom && px > r.left && px < r.right;
        }).length;
        return { lines, covered };
      });
      expect(m.lines, await b.innerText()).toBeLessThanOrEqual(3);
      expect(m.covered, await b.innerText()).toBe(0);
      await b.tap();
    }
    await ctx.close();
  });
}

// ---- Sideways extras (2026-11-22, from a play-test of the sideways layouts) ----
const SIDEWAYS = SIZES.filter(s => s[2] && s[1].width > s[1].height);

// Words that can be traced on a Rambler board, found from the common word list, to type in.
const fs = require('fs');
const path = require('path');
const COMMON = fs.readFileSync(path.join(__dirname, '..', '..', 'words', 'common-10k.txt'), 'utf8')
  .split(/\r?\n/).map(w => w.trim().toUpperCase()).filter(w => /^[A-Z]{3,6}$/.test(w));
function wordsOn(letters, cols, max) {
  const out = [];
  const near = (a, b) => a !== b && Math.abs(a % cols - b % cols) <= 1 && Math.abs(Math.floor(a / cols) - Math.floor(b / cols)) <= 1;
  for (const w of COMMON) {
    const walk = (pos, trail) => {
      if (pos === w.length) return true;
      for (let i = 0; i < letters.length; i++) {
        if (trail.includes(i) || (trail.length && !near(trail[trail.length - 1], i))) continue;
        if (w.startsWith(letters[i], pos) && walk(pos + letters[i].length, [...trail, i])) return true;
      }
      return false;
    };
    if (walk(0, [])) { out.push(w); if (out.length >= max) break; }
  }
  return out;
}
async function typeWords(page, board, input, add, n) {
  const { letters, cols } = await page.evaluate(sel => {
    const b = document.querySelector(sel);
    return { letters: [...b.children].map(d => d.textContent.trim().toUpperCase()), cols: getComputedStyle(b).gridTemplateColumns.split(' ').length };
  }, board);
  for (const w of wordsOn(letters, cols, n)) {
    await page.locator(input).fill(w);
    await page.locator(add).click();
    await page.waitForTimeout(250);
  }
}

// Rambler and its marathon: once words are found, the first row of them is on the screen.
for (const [label, viewport] of SIDEWAYS) {
  for (const [mode, board, input, add, chips] of [
    ['solo', '#board', '#typeInput', '#typeBtn', '#foundChips'],
    ['marathon', '#maraBoard', '#maraInput', '#maraAdd', '#maraChips']
  ]) {
    test(`Rambler's ${mode} words found show on a ${label}`, async ({ browser }, info) => {
      test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
      const { ctx, page } = await openAt(browser, '/rambler.html', viewport, 0);
      await page.locator(`#modeList .mode.no-tv[data-mode="${mode}"]`).click();
      await page.locator('#startBtn').click();
      await expect(page.locator(`${board} .die`).first()).toBeVisible();
      await typeWords(page, board, input, add, 3);
      await expect(page.locator(`${chips} > *`).first()).toBeVisible();
      const out = await page.evaluate(sel => {
        const c = document.querySelector(sel).firstElementChild.getBoundingClientRect();
        const bad = [];
        if (c.top < 0 || c.bottom > innerHeight + 1) bad.push(`the first word found is at ${Math.round(c.top)}-${Math.round(c.bottom)} of ${innerHeight}`);
        if (document.documentElement.scrollHeight > innerHeight + 1) bad.push(`the page scrolls (${document.documentElement.scrollHeight} tall)`);
        return bad;
      }, chips);
      expect(out).toEqual([]);
      if (mode === 'marathon') {
        // A long run: with 30 more words found, the screen still ends on the phone and its words found scroll.
        await page.evaluate(sel => {
          const box = document.querySelector(sel);
          const first = box.firstElementChild;
          for (let i = 0; i < 30; i++) box.appendChild(first.cloneNode(true));
        }, chips);
        await page.waitForTimeout(200);
        const long = await page.evaluate(sel => {
          const s = document.querySelector('#marathonScreen').getBoundingClientRect();
          const f = document.querySelector(sel).closest('.found');
          const bad = [];
          if (s.bottom > innerHeight + 1) bad.push(`the marathon screen ends at ${Math.round(s.bottom)} of ${innerHeight}`);
          if (f.scrollHeight <= f.clientHeight) bad.push(`the words found don't scroll (${f.scrollHeight} in ${f.clientHeight})`);
          return bad;
        }, chips);
        expect(long).toEqual([]);
      }
      await ctx.close();
    });
  }
}

// Chess: after a move, the moves list is at least two lines tall and clear of Back to setup.
for (const [label, viewport] of SIDEWAYS) {
  test(`Chess's moves show above Back to setup on a ${label}`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/chess.html', viewport, 0);
    await page.locator('#goBtn').click();
    await page.locator('[data-sq="52"]').click();
    await page.locator('[data-sq="36"]').click();
    await expect(page.locator('#moveList')).toBeVisible();
    await page.waitForTimeout(600);
    const out = await page.evaluate(() => {
      const m = document.querySelector('#moveList').getBoundingClientRect();
      const q = document.querySelector('#quitBtn').getBoundingClientRect();
      const bad = [];
      if (m.height < 24) bad.push(`the moves are ${Math.round(m.height)}px tall`);
      if (m.bottom > q.top + 1) bad.push(`the moves run under Back to setup (${Math.round(m.bottom)} > ${Math.round(q.top)})`);
      if (q.bottom > innerHeight + 1) bad.push(`Back to setup is off the screen (${Math.round(q.bottom)} of ${innerHeight})`);
      if (document.documentElement.scrollHeight > innerHeight + 1) bad.push(`the page scrolls (${document.documentElement.scrollHeight} tall)`);
      return bad;
    });
    expect(out).toEqual([]);
    await ctx.close();
  });
}

// Shuffle Scuffle at its fullest on a phone turned sideways (2026-12-19): 26 words found, twelve players' scores and
// a two-line message. The letters and the four keys stay big enough for a thumb, the round's button stays on the
// screen, and the words found and the scores slide inside their own boxes under a fade, not the page.
for (const [label, viewport] of SIDEWAYS) {
  test(`Shuffle Scuffle's fullest round fits a ${label}`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/scuffle.html', viewport, 0);
    await page.locator('[data-mode="free"]').click();
    await page.locator('#goBtn').click();
    await expect(page.locator('#tiles .sc-tile').first()).toBeVisible();
    await page.evaluate(() => {
      const found = document.getElementById('found');
      found.innerHTML = '';
      for (let i = 0; i < 26; i++) found.insertAdjacentHTML('beforeend', '<li>WORDS<small>+40</small></li>');
      const strip = document.getElementById('strip');
      strip.classList.remove('hidden');
      strip.innerHTML = '';
      for (let i = 0; i < 12; i++) strip.insertAdjacentHTML('beforeend', `<li><span>Player Name${i} (12)</span><b>1,240</b></li>`);
      document.getElementById('news').textContent = '⚡ Samantha12345678 found the full word first! You can still find it too.';
    });
    await page.waitForTimeout(300);
    const out = await page.evaluate(() => {
      const bad = [];
      const box = s => document.querySelector(s).getBoundingClientRect();
      for (const sel of ['.hud', '#news', '#guess', '#tiles', '#enterBtn', '#goal', '#found', '#strip', '#doneBtn']) {
        const r = box(sel);
        if (r.top < 70 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1) bad.push(`${sel} is at ${Math.round(r.top)}-${Math.round(r.bottom)} of ${innerHeight}`);
      }
      for (const b of document.querySelectorAll('#tiles .sc-tile, .sc-keys .sc-key, #doneBtn')) {
        const r = b.getBoundingClientRect();
        const least = b.id === 'doneBtn' ? 36 : 44;
        if (r.width < least || r.height < least) bad.push(`${b.id || 'a letter'} is ${Math.round(r.width)}x${Math.round(r.height)}, under ${least}px`);
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!hit || !(hit === b || b.contains(hit))) bad.push(`${b.id || 'a letter'} is covered`);
      }
      // The two halves don't overlap: nothing on the left reaches the words found.
      if (box('.sc-keys').right > box('#found').left) bad.push('the keys run under the words found');
      for (const sel of ['#found', '#strip']) {
        const el = document.querySelector(sel);
        if (el.getBoundingClientRect().height < 30) bad.push(`${sel} is ${Math.round(el.getBoundingClientRect().height)}px tall`);
        const mask = getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage;
        if (el.scrollHeight > el.clientHeight + 1 && (!mask || mask === 'none')) bad.push(`${sel} slides but nothing fades at its edge`);
      }
      if (document.documentElement.scrollHeight > innerHeight + 1) bad.push(`the page scrolls (${document.documentElement.scrollHeight} tall)`);
      if (document.documentElement.scrollWidth > innerWidth + 1) bad.push(`the page scrolls sideways (${document.documentElement.scrollWidth} wide)`);
      return bad;
    });
    await page.screenshot({ path: info.outputPath('scuffle-full.png') });
    expect(out, out.join('\n')).toEqual([]);
    await ctx.close();
  });
}

// Chess's "Your game's settings" (after Create a game lobby), at every size: the note, the name, Play as, Create lobby
// and Back are whole on the screen, and on a phone turned sideways nothing scrolls, with or without a message, and
// with a profile (no name to type).
for (const [label, viewport, touch, covered = 0] of SIZES) {
  test(`Chess's game settings fit a ${label} (${viewport.width}×${viewport.height})`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/chess.html', viewport, covered, touch, touch && viewport.width < 900);
    await page.locator('#modeSeg [data-mode="host"]').click();
    await expect(page.locator('#create')).toBeVisible();
    await page.waitForTimeout(300);
    const need = ['#create h2', '#create .lb-section-label', '#create .hint', '#hostNameRow', '#createColorSeg', '#createBtn', '#createBack'];
    const sideways = viewport.width > viewport.height && viewport.height < 500;
    const scrolls = async () => {
      const tall = await page.evaluate(() => document.documentElement.scrollHeight);
      return sideways && tall > viewport.height + 1 ? [`the page scrolls (${tall} tall of ${viewport.height})`] : [];
    };
    const report = [...await setupReport(page, need, covered), ...await scrolls()];
    await page.screenshot({ path: info.outputPath('chess-settings.png') });
    const small = await page.evaluate(() => [...document.querySelectorAll('#createColorSeg button, #createBtn, #createBack')]
      .map(b => [b.textContent.trim(), Math.round(b.getBoundingClientRect().height)]).filter(([, h]) => h < 36));
    expect(small, 'buttons under 36px').toEqual([]);
    // A message about the last try.
    await page.evaluate(() => { document.getElementById('createMsg').textContent = 'Could not reach the server.'; });
    report.push(...(await setupReport(page, ['#createMsg', '#createBtn', '#createBack'], covered)).map(x => `with a message: ${x}`), ...await scrolls());
    // With a profile the name row is away.
    await page.evaluate(() => { document.getElementById('createMsg').textContent = ''; document.getElementById('hostNameRow').classList.add('hidden'); });
    report.push(...(await setupReport(page, need.filter(s => s !== '#hostNameRow'), covered)).map(x => `with a profile: ${x}`), ...await scrolls());
    expect(report, report.join('\n')).toEqual([]);
    await ctx.close();
  });
}

// Know-It-All's Ways to play table in How to play on a narrow phone: the name of each way and what it means are
// both wide enough to read. Side by side, what it means was 68px wide at 360, a word to a line.
for (const viewport of [{ width: 360, height: 640 }, { width: 390, height: 844 }]) {
  test(`Know-It-All's Ways to play can be read on a ${viewport.width}x${viewport.height} phone`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/trivia.html', viewport, 0);
    await page.evaluate(() => document.getElementById('helpBtn').click());
    await expect(page.locator('.tut-card')).toBeVisible();
    await page.locator('.tut-next').click();
    await expect(page.locator('.tut-title')).toHaveText('Ways to play');
    const cells = await page.evaluate(() => [...document.querySelectorAll('.tut-body td')].map(td => {
      const r = td.getBoundingClientRect(), cs = getComputedStyle(td);
      const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6;
      return { text: td.textContent.trim().replace(/\s+/g, ' '), width: Math.round(r.width), right: Math.round(r.right),
        lines: Math.round((r.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / line), cut: td.scrollWidth > td.clientWidth + 1 };
    }));
    expect(cells).toHaveLength(6);
    await page.screenshot({ path: info.outputPath('ways-to-play.png') });
    const bad = [];
    for (const c of cells) {
      const words = c.text.split(' ').length;
      if (c.width < 200) bad.push(`"${c.text}" is ${c.width}px wide`);
      // At 200px and more, about five words fit a line; a word to a line would be as many lines as words.
      if (c.lines > Math.ceil(words / 3)) bad.push(`"${c.text}" takes ${c.lines} lines for ${words} words`);
      if (c.cut || c.right > viewport.width) bad.push(`"${c.text}" is cut off`);
    }
    expect(bad, bad.join('\n')).toEqual([]);
    // Every word is still there.
    expect(cells.map(c => c.text).join(' | ')).toBe('🙂 Solo | Just you. Get on the 🏆 board. | 📱 Multiplayer-Shared device | Take turns; everyone gets their own questions. | '
      + '📱📱 Multiplayer-Multiple devices | Players use their own devices. The quickest to answer correctly, receives the highest score. Join from 🔎 List Hosted Games.');
    await ctx.close();
  });
}

// Uh-Oh with six players: when the other players don't fit their row, the row says so (a fade and an arrow).
for (const [label, viewport] of SIDEWAYS) {
  test(`Uh-Oh's other players show there are more on a ${label}`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/partdeux.html', viewport, 0);
    for (let i = 0; i < 4; i++) await page.locator('#addPlayerBtn').click();
    await expect(page.locator('#nameList .name-row')).toHaveCount(6);
    await page.locator('#goBtn').click();
    await page.locator('#passReady').click();
    await expect(page.locator('#opponents li')).toHaveCount(5);
    await page.waitForTimeout(300);
    const out = await page.evaluate(() => {
      const o = document.querySelector('#opponents');
      if (o.scrollWidth <= o.clientWidth + 1) return [];
      const bad = [];
      const mask = getComputedStyle(o).maskImage || getComputedStyle(o).webkitMaskImage;
      if (!mask || mask === 'none') bad.push('the row slides but nothing fades at its edge');
      const hint = getComputedStyle(document.querySelector('#game'), '::after').content;
      if (o.scrollLeft < o.scrollWidth - o.clientWidth - 1 && (!hint || hint === 'none')) bad.push('there are more players to the right but no arrow says so');
      return bad;
    });
    expect(out).toEqual([]);
    await ctx.close();
  });
}

// The 3D cabinet games' setup screens on a phone turned sideways (a play-test found Start half off the screen): every
// choice and Start whole on the screen, clear of the bug-report button, and nothing to scroll either way. Big Swing
// and Bucket Drop have no setup. The 3D draws in software here, slowly, so they get triple time.
const CAB_SETUPS = [['Launcher', '/launcher.html'], ['Train Station', '/train.html'], ['Racer', '/racer.html']];
for (const [game, path] of CAB_SETUPS) {
  for (const [label, viewport] of SIDEWAYS) {
    test(`${game}'s setup fits a ${label} (${viewport.width}×${viewport.height})`, async ({ browser }, info) => {
      test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
      test.slow();
      const { ctx, page } = await openAt(browser, path, viewport, 0);
      await expect(page.locator('.cab-setup')).toBeVisible({ timeout: 20000 });
      // Who's playing? can come up a moment after the page opens: play as a guest.
      await page.waitForTimeout(800);
      const guest = page.getByRole('button', { name: /Play as a guest/ });
      if (await guest.isVisible().catch(() => false)) {
        await guest.click();
        await page.getByRole('button', { name: 'Play', exact: true }).click();
        await page.waitForTimeout(400);
      }
      const segs = await page.locator('.cab-opts .cab-seg').count();
      expect(segs).toBeGreaterThan(0);
      const need = [...Array(segs)].map((_, i) => `.cab-opts .cab-seg:nth-child(${i + 1})`).concat('.cab-setup .cab-go');
      const report = await setupReport(page, need, 0);
      const tall = await page.evaluate(() => document.documentElement.scrollHeight);
      if (tall > viewport.height + 1) report.push(`the page scrolls (${tall} tall of ${viewport.height})`);
      await page.screenshot({ path: info.outputPath('cab-setup.png') });
      expect(report, report.join('\n')).toEqual([]);
      await ctx.close();
    });
  }
}

// Rambler's messages on a phone turned sideways: at the top while nothing covers the page (also after the
// Who's playing? card was opened and closed), and beside that card, never on its words, while it's open.
for (const [label, viewport] of SIDEWAYS) {
  test(`Rambler's messages stay clear of the Who's playing? card on a ${label}`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/rambler.html', viewport, 0);
    const toast = () => page.evaluate(() => {
      ArcadeKit.toast('A message');
      const t = document.querySelector('.toast').getBoundingClientRect();
      const open = document.querySelector('.apf.open .apf-card');
      const c = open && open.getBoundingClientRect();
      return { top: Math.round(t.top), centered: Math.abs((t.left + t.right) / 2 - innerWidth / 2) < 2,
        onCard: !!c && !(t.right <= c.left || t.left >= c.right || t.bottom <= c.top || t.top >= c.bottom) };
    });
    const closed = await toast();
    expect(closed.centered, 'the message is centered at the top with the card closed').toBe(true);
    await page.evaluate(() => { ArcadeProfile.open(); });   // it resolves when the card closes, so don't wait on it
    await expect(page.locator('.apf.open')).toBeVisible();
    const open = await toast();
    expect(open.onCard, 'the message sits on the card').toBe(false);
    await ctx.close();
  });
}

// No button's words cut off on a narrow phone: Dare Devil's game lengths and Clueless Crosswords'
// two rows of choices (the play-tester's check, 2026-11-22). Clueless's rows stay inside the width,
// and Words with Family's two ways to play on one device can be reached by a guest.
for (const viewport of [{ width: 360, height: 640 }, { width: 390, height: 844 }]) {
  test(`nothing is cut off on a ${viewport.width}x${viewport.height} phone: Dare Devil's lengths, Clueless's choices, Words with Family's device buttons`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const cut = (page, sel) => page.evaluate(sel => [...document.querySelectorAll(sel)]
      .filter(b => b.offsetParent && b.scrollWidth > b.clientWidth + 1).map(b => b.textContent.trim()), sel);
    const guestIn = async page => {
      const guest = page.getByRole('button', { name: /Play as a guest/ });
      if (await guest.isVisible().catch(() => false)) {
        await guest.click();
        await page.getByRole('button', { name: 'Play', exact: true }).click();
      }
      const close = page.locator('.tut-x');
      if (await close.isVisible().catch(() => false)) await close.click();
    };

    let { ctx, page } = await openAt(browser, '/daredevil.html', viewport, 0);
    await guestIn(page);
    await nextStep(page);
    await expect(page.locator('#lengthSeg button').first()).toBeVisible();
    expect(await cut(page, '#lengthSeg button')).toEqual([]);
    await ctx.close();

    ({ ctx, page } = await openAt(browser, '/clueless.html', viewport, 0));
    await guestIn(page);
    await expect(page.locator('#levelSeg button').first()).toBeVisible();
    expect(await cut(page, '#levelSeg button, #modeSeg button')).toEqual([]);
    const picks = await page.locator('.cl-picks').boundingBox();
    expect(picks.x).toBeGreaterThanOrEqual(-1);
    expect(picks.x + picks.width).toBeLessThanOrEqual(viewport.width + 1);
    for (const seg of ['#levelSeg', '#modeSeg']) {
      const last = await page.locator(`${seg} button`).last().boundingBox();
      expect(last.x + last.width, seg).toBeLessThanOrEqual(viewport.width + 1);
    }
    await ctx.close();

    ({ ctx, page } = await openAt(browser, '/crisscross.html', viewport, 0));
    await guestIn(page);
    for (const id of ['#newSharedBtn', '#newBotBtn']) {
      const btn = page.locator(id);
      await btn.scrollIntoViewIfNeeded();
      await expect(btn).toBeInViewport();
      expect(await cut(page, id), id).toEqual([]);
    }
    await page.locator('#newBotBtn').click();
    await expect(page.locator('#newLocal')).toBeVisible();
    await ctx.close();
  });
}

// Words with Family's "more below" arrow sits above Chrome's row of tabs, where it can be seen, and it shows when
// the tab row covers the rest of the home screen.
test("Words with Family's more-below arrow is above Chrome's tab row", async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here.');
  const [, viewport, , covered] = SIZES.find(s => s[3]);
  const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
  // Enough games on this device to make the home screen longer than what's left above the tab row.
  await ctx.addInitScript(() => {
    if (localStorage.getItem('crisscross.local')) return;
    const games = Array.from({ length: 8 }, (_, i) => ({ id: `fake${i}`, key: 'k', names: ['Kim', 'Computer'], dictionary: 'kids', at: Date.now() }));
    localStorage.setItem('crisscross.local', JSON.stringify(games));
  });
  const page = await ctx.newPage();
  await page.addInitScript(cov => {
    const vv = new EventTarget();
    for (const [k, get] of Object.entries({ height: () => innerHeight - cov, width: () => innerWidth, scale: () => 1, offsetTop: () => 0, offsetLeft: () => 0, pageTop: () => scrollY, pageLeft: () => scrollX })) {
      Object.defineProperty(vv, k, { get });
    }
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
  }, covered);
  await quietFonts(page);
  await openPage(page, '/crisscross.html');
  const guest = page.getByRole('button', { name: /Play as a guest/ });
  if (await guest.isVisible().catch(() => false)) {
    await guest.click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
  }
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  await expect(page.locator('#moreBelow')).toHaveClass(/\bon\b/);
  const box = await page.locator('#moreBelow').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height - covered + 1);
  await ctx.close();
});
