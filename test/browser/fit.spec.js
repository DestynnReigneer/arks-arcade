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
// through the visual viewport (`--app-h` in waffle.js), so the test browser reports
// it that way. `covered` is how much of the bottom the row hides; what you play
// with has to sit above it.
//
// A size a game doesn't fit yet is listed in KNOWN with the reason, and that
// test is expected to fail. When a fix makes it pass, Playwright reports the
// "expected to fail" test as passing unexpectedly: take it off the list then. One
// that fits on some machines and not others starts with "skip: " and isn't run.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage, nextStep, wordlessGuess } = require('./helpers');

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
  { name: 'Corpo Run', path: '/corporun.html', start: ['[data-a="play"]'], board: '#crStage', need: ['#crStage', '#crScore', '#crShield', '#crPause'], touch: ['#crArms', '#crJoy'], slow: true },
  { name: 'Tower Defense', path: '/towers.html', start: ['#playBtn', '#waveBtn'], board: '#canvas', cell: { cols: 'map', min: 22 }, need: ['#stage', '#waveBtn', '#buildRow'],
    setup: ['#modeSeg', '#campaignList', '#playBtn'] },
  { name: 'Words with Family', path: '/crisscross.html', start: ['#newBotBtn', { fill: '#localPlayers input', text: 'Tester' }, '#localGo'], board: '#board', need: ['#board', '#rack', '#playBtn'] },
  { name: 'Spin & Solve', path: '/spinsolve.html', start: ['?.steps-next', '#goBtn'], board: null, need: ['#puzzleBoard', '#spinBtn', '#vowelBtn', '#solveBtn'],
    setup: ['#levelList', '#packSelect', '#suggestBtn', '#modeSeg', '#roundSeg', '#timerSeg', '#goBtn'],
    steps: { one: ['#modeSeg', '#levelList', '.steps-next'], next: '.steps-next',
      two: ['#packSelect', '#suggestBtn', '#roundSeg', '#timerSeg', '.steps-back', '#goBtn'] },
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
  // (Wordless's board of six rows is what gives way, so it can be a short strip; the sizes with hints are below.)
  { name: 'Wordless', path: '/wordless.html', start: ['.difficulty-choice:nth-child(2)'], board: null, need: ['#puzzleTitle', '#hintBtn', '#board', '#keyboard'] },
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

// Wordless down to the smallest phones, for the shortest and the longest words, with three hints used (the clue on two
// lines): the category, the hints, all six rows and every key are on the screen, the keys as tall as a finger needs, and
// the bug button is in the menu. FIT_SHOTS=<folder> keeps pictures.
for (const [label, viewport, covered, keys = 40] of [['small phone with Chrome\'s tab row', { width: 360, height: 640 }, 136], ['the smallest phone', { width: 320, height: 568 }, 0], ['phone', { width: 390, height: 844 }, 0],
  ['phone with the browser bars', { width: 412, height: 640 }, 0], ['phone turned sideways', { width: 844, height: 390 }, 0, 36], ['small phone turned sideways', { width: 667, height: 375 }, 0, 36]]) {
  test(`Wordless with every hint used fits a ${label} (${viewport.width}×${viewport.height})`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    test.setTimeout(120000);
    const { ctx, page } = await openAt(browser, '/trophies.html', viewport, covered);
    let word = '';
    await page.addInitScript(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('paused')) localStorage.removeItem(k); });
    await page.route('**/api/themes*', r => r.fulfill({ json: [{ id: 'classic', label: 'Classic', emoji: '🔤', subject: 'word', accent: '#7dd3fc', bg: '#0f1115', font: 'sans-serif', words: [word] }] }));
    await page.route('**/api/wordless/hints*', r => r.fulfill({ json: { category: 'Something at home', clue: 'You would look for one of these in the kitchen, or in the garden beside the shed', endsLike: 'banana' } }));
    for (word of ['cat', 'plant', 'kitchen', 'strawberry']) {
      await openPage(page, '/wordless.html');
      await page.locator(`.difficulty-choice:nth-child(${[4, 6, 8, 10].findIndex(n => word.length <= n) + 1})`).click();
      for (let i = 0; i < 3; i++) await page.locator('#hintBtn').click();
      await expect(page.locator('#hintList li')).toHaveCount(3);
      await page.waitForTimeout(400);
      if (process.env.FIT_SHOTS) await page.screenshot({ path: `${process.env.FIT_SHOTS}/wordless-${viewport.width}x${viewport.height}-${word.length}.png` });
      const got = await page.evaluate(cov => {
        const box = e => { const r = e.getBoundingClientRect(); return { what: e.id || e.className, left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
        const all = [...document.querySelectorAll('#puzzleTitle, #hintBtn, #hintList li, .tile, .key')].map(box), bar = document.querySelector('.ah').getBoundingClientRect().bottom, bug = document.querySelector('.fb-corner');
        const over = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        return { outside: all.filter(b => b.left < -1 || b.right > innerWidth + 1 || b.top < bar - 1 || b.bottom > innerHeight - cov + 1).map(b => `${b.what} ${Math.round(b.top)}-${Math.round(b.bottom)}`),
          touching: all.filter((a, i) => all.some((b, k) => k > i && over(a, b))).map(b => b.what), sideways: document.documentElement.scrollWidth > innerWidth + 1,
          key: Math.round(Math.min(...[...document.querySelectorAll('.key')].map(k => k.getBoundingClientRect().height))), tile: Math.min(...[...document.querySelectorAll('.tile')].map(k => k.getBoundingClientRect().height)),
          bug: !!bug && getComputedStyle(bug).display !== 'none' };
      }, covered);
      expect(got, word).toMatchObject({ outside: [], touching: [], sideways: false, bug: false });
      expect(got.key, word).toBeGreaterThanOrEqual(keys);
      expect(got.tile, word).toBeGreaterThanOrEqual(18);
    }
    // What isn't on the screen is in the menu.
    await page.locator('.ah-waffle').click();
    await expect(page.locator('.ah-menu')).toContainText('Report a problem');
    if (viewport.width <= 640 || viewport.height < 600) await expect(page.locator('.ah-menu')).toContainText('Suggest a theme or topic');
    await ctx.close();
  });
}

// A taller phone never has smaller tiles than a shorter one of the same width, with the hints used and without, and
// everything is on the screen at every height.
test('Wordless: the taller the phone, the bigger the tiles, or the same', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
  test.setTimeout(180000);
  for (const width of [360, 390, 412]) {
    const { ctx, page } = await openAt(browser, '/trophies.html', { width, height: 932 }, 0);
    let word = '';
    await page.addInitScript(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('paused')) localStorage.removeItem(k); });
    await page.route('**/api/themes*', r => r.fulfill({ json: [{ id: 'classic', label: 'Classic', emoji: '🔤', subject: 'word', accent: '#7dd3fc', bg: '#0f1115', font: 'sans-serif', words: [word] }] }));
    await page.route('**/api/wordless/hints*', r => r.fulfill({ json: { category: 'Something at home', clue: 'You would look for one of these in the kitchen, or in the garden beside the shed', endsLike: 'banana' } }));
    for (word of ['cat', 'plant', 'strawberry']) {
      await openPage(page, '/wordless.html');
      await page.locator(`.difficulty-choice:nth-child(${[4, 6, 8, 10].findIndex(n => word.length <= n) + 1})`).click();
      for (const hints of [0, 3]) {
        for (let i = 0; i < hints; i++) await page.locator('#hintBtn').click();
        let last = 0;
        for (const height of [568, 600, 640, 667, 700, 740, 780, 799, 800, 820, 844, 860, 896, 915, 932]) {
          await page.setViewportSize({ width, height });
          await page.waitForTimeout(120);
          const got = await page.evaluate(() => ({ tile: document.querySelector('.tile').getBoundingClientRect().width, keys: Math.round(document.getElementById('keyboard').getBoundingClientRect().bottom) <= innerHeight + 1, sideways: document.documentElement.scrollWidth > innerWidth }));
          const what = `${word} with ${hints} hints at ${width}×${height}`;
          expect(got, what).toMatchObject({ keys: true, sideways: false });
          expect(got.tile, what).toBeGreaterThanOrEqual(last);
          if (word === 'plant' && height >= 640) expect(got.tile, what).toBeGreaterThanOrEqual(34);
          last = got.tile;
        }
      }
    }
    await ctx.close();
  }
});

// Once a word is over and its results are closed, the last line is beside New Game, and nothing is on the board.
for (const [viewport, covered] of [[{ width: 360, height: 640 }, 136], [{ width: 320, height: 568 }, 0], [{ width: 390, height: 844 }, 0], [{ width: 844, height: 390 }, 0], [{ width: 667, height: 375 }, 0]]) {
  test(`Wordless: a lost word's board has nothing on it at ${viewport.width}×${viewport.height - covered}`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    test.setTimeout(120000);
    const { ctx, page } = await openAt(browser, '/trophies.html', viewport, covered);
    let word = '';
    await page.addInitScript(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('paused')) localStorage.removeItem(k); });
    await page.route('**/api/themes*', r => r.fulfill({ json: [{ id: 'classic', label: 'Classic', emoji: '🔤', subject: 'word', accent: '#7dd3fc', bg: '#0f1115', font: 'sans-serif', words: [word] }] }));
    for (word of ['plant', 'strawberry']) {
      await openPage(page, '/wordless.html');
      await page.locator(`.difficulty-choice:nth-child(${word.length > 8 ? 4 : 2})`).click();
      for (let r = 0; r < 6; r++) await wordlessGuess(page, r, 'q'.repeat(word.length));
      await expect(page.locator('.ew-card')).toBeVisible({ timeout: 10000 });
      await page.evaluate(() => ArcadeEnd.close());
      await page.waitForTimeout(300);
      if (process.env.FIT_SHOTS) await page.screenshot({ path: `${process.env.FIT_SHOTS}/lost-${viewport.width}x${viewport.height}-${word.length}.png` });
      await expect(page.locator('#message')).toContainText(word.toUpperCase());
      const got = await page.evaluate(cov => {
        const over = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom, box = e => e.getBoundingClientRect();
        const said = box(document.getElementById('message')), again = box(document.getElementById('newGameBtn')), tiles = [...document.querySelectorAll('.tile')], keys = box(document.getElementById('keyboard'));
        return { onTiles: tiles.filter(t => over(box(t), said) || over(box(t), again)).length, apart: !over(said, again), left: said.left >= 0, right: again.right <= innerWidth && again.width > 60,
          covered: tiles.filter(t => { const b = box(t); return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) !== t; }).length, keys: keys.bottom <= innerHeight - cov + 1, tile: box(tiles[0]).width >= 18 };
      }, covered);
      expect(got, word).toEqual({ onTiles: 0, apart: true, left: true, right: true, covered: 0, keys: true, tile: true });
      // The next word's messages are over the top of the board again, for their moment only.
      await page.locator('#newGameBtn').click();
      await expect(page.locator('html')).not.toHaveClass(/wl-over/);
      await expect(page.locator('#message')).toHaveText('');
    }
    await ctx.close();
  });
}

// A lost word with every hint used: its letters can still be read on the shortest phones. The board takes the keys' room
// where it has to, and New Game is on the screen. (FIT_SHOTS keeps pictures.)
test('Wordless: a finished board is never smaller than 24 pixels a tile, with every hint used', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
  test.setTimeout(240000);
  for (const [viewport, covered] of [[{ width: 360, height: 640 }, 136], [{ width: 320, height: 568 }, 0], [{ width: 390, height: 844 }, 0], [{ width: 667, height: 375 }, 0], [{ width: 844, height: 390 }, 0]]) {
    const { ctx, page } = await openAt(browser, '/trophies.html', viewport, covered);
    let word = '';
    await page.addInitScript(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('paused')) localStorage.removeItem(k); });
    await page.route('**/api/themes*', r => r.fulfill({ json: [{ id: 'classic', label: 'Classic', emoji: '🔤', subject: 'word', accent: '#7dd3fc', bg: '#0f1115', font: 'sans-serif', words: [word] }] }));
    await page.route('**/api/wordless/hints*', r => r.fulfill({ json: { category: 'Something at home', clue: 'You would look for one of these in the kitchen, or in the garden beside the shed', endsLike: 'banana' } }));
    for (word of ['plant', 'strawberry']) {
      await openPage(page, '/wordless.html');
      await page.locator(`.difficulty-choice:nth-child(${word.length > 8 ? 4 : 2})`).click();
      for (let i = 0; i < 3; i++) await page.locator('#hintBtn').click();
      for (let r = 0; r < 6; r++) await wordlessGuess(page, r, 'q'.repeat(word.length - 1));
      await expect(page.locator('.ew-card')).toBeVisible({ timeout: 10000 });
      await page.evaluate(() => ArcadeEnd.close());
      await page.waitForTimeout(300);
      if (process.env.FIT_SHOTS) await page.screenshot({ path: `${process.env.FIT_SHOTS}/hintslost-${viewport.width}x${viewport.height - covered}-${word.length}.png` });
      const got = await page.evaluate(cov => {
        const box = e => e.getBoundingClientRect(), tiles = [...document.querySelectorAll('.tile')].map(box), again = box(document.getElementById('newGameBtn'));
        const whole = b => b.top >= 0 && b.bottom <= innerHeight - cov + 1 && b.left >= -1 && b.right <= innerWidth + 1;
        return { tile: Math.floor(tiles[0].width), board: tiles.every(whole), again: whole(again) && again.width > 60, clear: tiles.every(t => t.top >= again.bottom || t.right <= again.left),
          keys: [...document.querySelectorAll('.key')].filter(k => k.getClientRects().length).map(box).every(whole) };
      }, covered);
      const what = `${word} at ${viewport.width}×${viewport.height - covered}`;
      expect(got, what).toMatchObject({ board: true, again: true, clear: true, keys: true });
      expect(got.tile, what).toBeGreaterThanOrEqual(24);
      // The keys are back for the next word.
      await page.locator('#newGameBtn').click();
      await expect(page.locator('#key-q')).toBeVisible();
    }
    await ctx.close();
  }
});

// What to do is under the keys where there's room for it, and the tiles are as big as they'd be without it.
test('Wordless says what to do under the keys where there\'s room, and never at the tiles\' cost', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
  const { ctx, page } = await openAt(browser, '/trophies.html', { width: 390, height: 844 }, 0);
  await page.addInitScript(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('paused')) localStorage.removeItem(k); });
  await page.route('**/api/themes*', r => r.fulfill({ json: [{ id: 'classic', label: 'Classic', emoji: '🔤', subject: 'word', accent: '#7dd3fc', bg: '#0f1115', font: 'sans-serif', words: ['plant'] }] }));
  await openPage(page, '/wordless.html');
  await page.locator('.difficulty-choice:nth-child(2)').click();
  const seen = {};
  for (const [width, height] of [[390, 844], [390, 760], [390, 700], [360, 640], [320, 568], [844, 390], [667, 375], [390, 932]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);
    if (process.env.FIT_SHOTS) await page.screenshot({ path: `${process.env.FIT_SHOTS}/goal-${width}x${height}.png` });
    const got = await page.evaluate(() => {
      const goal = document.getElementById('goal'), g = goal.getBoundingClientRect(), tile = () => document.querySelector('.tile').getBoundingClientRect().width, was = tile(), keys = document.getElementById('keyboard').getBoundingClientRect();
      goal.style.display = 'none';
      const words = goal.textContent, wide = g.width > 0;
      dispatchEvent(new Event('resize'));
      return new Promise(done => setTimeout(() => { const without = tile(); goal.style.display = ''; done({ shown: wide, words, below: !wide || (g.top >= keys.bottom - 1 && g.bottom <= innerHeight + 1), same: was === without }); }, 100));
    });
    expect(got, `${width}×${height}`).toMatchObject({ words: 'Guess the word in 6 tries', below: true, same: true });
    seen[`${width}×${height}`] = got.shown;
  }
  expect(seen).toMatchObject({ '390×844': true, '390×932': true, '360×640': false, '320×568': false });
  await ctx.close();
});

// A laptop's window: tiles of 30 or more and never smaller than they were before the phones' layouts came, with every row,
// the whole keyboard and New Game in view and nothing to scroll. The three numbers are the tiles of a 5-letter word back
// then: new, with three hints used, and over.
const LAPTOPS = [[1280, 650, 30, 30, 30], [1280, 720, 32, 30, 30], [1280, 800, 45, 30, 30], [1366, 768, 40, 30, 30], [1440, 900, 60, 46, 38],
  [768, 1024, 60, 60, 58], [1024, 768, 40, 30, 30], [1920, 950, 60, 54, 46], [1920, 1080, 60, 60, 60], [700, 620, 30, 30, 30], [900, 1000, 60, 60, 54]];
for (const word of ['cat', 'plant', 'strawberry']) {
  test(`Wordless fits a laptop's window with a word of ${word.length} letters, new, with every hint, won and lost`, async ({ page }, info) => {
    test.skip(info.project.name !== 'laptop', 'The sizes are set here, so one project runs them all.');
    test.setTimeout(150000);
    await page.addInitScript(() => {
      localStorage.setItem('arcade.profile', JSON.stringify({ guest: true, name: 'Guest 7', avatar: 'shiba:2' }));
      for (const k of Object.keys(localStorage)) if (k.startsWith('paused')) localStorage.removeItem(k);
    });
    await quietFonts(page);
    await page.route('**/api/leaderboard', r => (r.request().method() === 'POST' ? r.fulfill({ json: { id: 1, rank: 1 } }) : r.continue()));
    await page.route('**/api/themes*', r => r.fulfill({ json: [{ id: 'classic', label: 'Classic', emoji: '🔤', subject: 'word', accent: '#7dd3fc', bg: '#0f1115', font: 'sans-serif', words: [word] }] }));
    await page.route('**/api/wordless/hints*', r => r.fulfill({ json: { category: 'Something at home', clue: 'You would look for one of these in the kitchen, or in the garden beside the shed', endsLike: 'banana' } }));
    const look = async (when, k) => {
      for (const [width, height, ...was] of LAPTOPS) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(150);
        if (process.env.FIT_SHOTS) await page.screenshot({ path: `${process.env.FIT_SHOTS}/laptop-${width}x${height}-${word.length}-${when}.png` });
        const got = await page.evaluate(over => {
          const box = e => e.getBoundingClientRect(), whole = b => b.width > 0 && b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth;
          const tiles = [...document.querySelectorAll('.tile')].map(box), keys = [...document.querySelectorAll('.key')].map(box), hints = [...document.querySelectorAll('#hintList li, #hintBtn, #puzzleTitle')].map(box);
          const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
          return { tile: Math.round(tiles[0].width), board: tiles.every(whole), keys: keys.every(whole), again: !over || whole(box(document.getElementById('newGameBtn'))),
            apart: [...keys, ...hints].every(k => tiles.every(t => apart(k, t))), scrolls: document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth };
        }, k === 2);
        const what = `${width}×${height}, ${when}`;
        expect(got, what).toMatchObject({ board: true, keys: true, again: true, apart: true, scrolls: false });
        expect(got.tile, what).toBeGreaterThanOrEqual(Math.min(was[k], word.length > 5 ? 40 : 60));
      }
      await page.setViewportSize({ width: 1280, height: 800 });
    };
    for (const end of ['lost', 'won']) {
      await openPage(page, '/wordless.html');
      await page.locator(`.difficulty-choice:nth-child(${[4, 6, 8, 10].findIndex(n => word.length <= n) + 1})`).click();
      if (end === 'lost') await look('new', 0);
      for (let i = 0; i < 3; i++) await page.locator('#hintBtn').click();
      await expect(page.locator('#hintList li')).toHaveCount(3);
      if (end === 'lost') await look('hints', 1);
      const open = await page.locator('#row-0 .tile').evaluateAll(els => els.map(e => !e.classList.contains('hinted')));
      const typed = [...word].filter((_, i) => open[i]).map(c => (end === 'won' ? c : 'q')).join('');
      for (let r = 0; r < (end === 'won' ? 1 : 6); r++) await wordlessGuess(page, r, typed);
      await expect(page.locator('.ew-card')).toBeVisible({ timeout: 10000 });
      await page.evaluate(() => ArcadeEnd.close());
      await look(end, 2);
    }
  });
}

// Beside each other, the board and the keys are close, in the middle of the window, and don't move as hints come up or
// the word ends.
test('Wordless on a laptop keeps the board and the keys close together, in the middle and in place', async ({ page }, info) => {
  test.skip(info.project.name !== 'laptop', 'The sizes are set here, so one project runs them all.');
  test.setTimeout(120000);
  let word = '';
  await laptopWord(page, () => word);
  const at = () => page.evaluate(() => {
    const box = e => e.getBoundingClientRect(), row = [...document.querySelectorAll('#row-0 .tile')].map(box), q = box(document.getElementById('key-q')), back = box(document.getElementById('key-back'));
    return { left: Math.round(row[0].left), gap: Math.round(q.left - row.at(-1).right), right: Math.round(document.documentElement.clientWidth - back.right), top: Math.round(row[0].top), q: Math.round(q.left) };
  });
  for (word of ['cat', 'plant', 'strawberry']) {
    await openPage(page, '/wordless.html');
    await page.locator(`.difficulty-choice:nth-child(${[4, 6, 8, 10].findIndex(n => word.length <= n) + 1})`).click();
    const was = {};
    const SIZES = [[1280, 650], [1366, 768], [1440, 900], [1920, 950]];
    const look = async when => {
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(150);
        const got = await at(), what = `${word} at ${width}×${height}, ${when}`;
        expect(got.gap, what).toBeGreaterThanOrEqual(60);
        expect(got.gap, what).toBeLessThanOrEqual(90);
        expect(Math.abs(got.left - got.right), what).toBeLessThanOrEqual(45);
        was[width] = was[width] || got;
        expect(got, what).toEqual(was[width]);
      }
      await page.setViewportSize({ width: 1280, height: 800 });
    };
    await look('new');
    for (let i = 0; i < 3; i++) await page.locator('#hintBtn').click();
    await expect(page.locator('#hintList li')).toHaveCount(3);
    await look('with every hint');
    for (let r = 0; r < 6; r++) await wordlessGuess(page, r, 'q'.repeat(word.length - 1));
    await expect(page.locator('.ew-card')).toBeVisible({ timeout: 10000 });
    await page.evaluate(() => ArcadeEnd.close());
    await look('over');
  }
});

// The title and the theme start below the top bar, and in a window that isn't a phone's they're one line.
test('Wordless\'s title and theme are below the bar and on one line in a smaller window', async ({ page }, info) => {
  test.skip(info.project.name !== 'laptop', 'The sizes are set here, so one project runs them all.');
  await laptopWord(page, () => 'plant');
  await page.route('**/api/themes*', r => r.fulfill({ json: [{ id: 'classic', label: 'A theme with quite a long name to read', emoji: '🔤', subject: 'word', accent: '#7dd3fc', bg: '#0f1115', font: 'sans-serif', words: ['plant'] }] }));
  await openPage(page, '/wordless.html');
  await page.locator('.difficulty-choice:nth-child(2)').click();
  for (const [width, height] of [[700, 600], [820, 900], [768, 954], [900, 1000], [900, 700], [960, 700], [1024, 768], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);
    if (process.env.FIT_SHOTS) await page.screenshot({ path: `${process.env.FIT_SHOTS}/title-${width}x${height}.png` });
    const got = await page.evaluate(() => {
      const box = e => e.getBoundingClientRect(), bar = box(document.querySelector('.ah')).bottom;
      const row = [...document.querySelectorAll('#headerTop h1, #headerTop button, #themeBar select, #themeBar button')].filter(e => e.getClientRects().length).map(box);
      const goal = [...document.querySelectorAll('#subtitle, #goal')].filter(e => e.getClientRects().length).map(box);
      return { under: row.filter(b => b.top < bar + 4).length, wrapped: Math.max(...row.map(b => b.top + b.height / 2)) - Math.min(...row.map(b => b.top + b.height / 2)) > 8, off: row.filter(b => b.left < 0 || b.right > innerWidth).length,
        goal: goal.length === 1 && goal[0].bottom <= innerHeight, keys: box(document.getElementById('key-m')).bottom <= innerHeight, scrolls: document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth };
    });
    expect(got, `${width}×${height}`).toEqual({ under: 0, wrapped: false, off: 0, goal: got.goal, keys: true, scrolls: false });
    if (width >= 900 && height < width) expect(got.goal, `what to do, at ${width}×${height}`).toBe(true);
  }
});
async function laptopWord(page, word) {
  await page.addInitScript(() => {
    localStorage.setItem('arcade.profile', JSON.stringify({ guest: true, name: 'Guest 7', avatar: 'shiba:2' }));
    for (const k of Object.keys(localStorage)) if (k.startsWith('paused')) localStorage.removeItem(k);
  });
  await quietFonts(page);
  await page.route('**/api/themes*', r => r.fulfill({ json: [{ id: 'classic', label: 'Classic', emoji: '🔤', subject: 'word', accent: '#7dd3fc', bg: '#0f1115', font: 'sans-serif', words: [word()] }] }));
  await page.route('**/api/wordless/hints*', r => r.fulfill({ json: { category: 'Something at home', clue: 'You would look for one of these in the kitchen, or in the garden beside the shed', endsLike: 'banana' } }));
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
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');   // (Undo does nothing until the puzzle is there)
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

// The home page's menu, a game's, and the list of notifications in them end above Chrome's tab row too.
for (const [where, path] of [['the home page', '/'], ['a game', '/bricks.html']]) {
  test(`on ${where}, the menu and the notifications list clear Chrome's tab row`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The size is set here.');
    const { ctx, page } = await openAt(browser, path, { width: 412, height: 860 }, 136);
    const items = Array.from({ length: 30 }, (_, i) => ({ id: 30 - i, app: 'arcade', appName: 'Arcade', kind: 'turn', title: 'Chess', body: 'Tobias moved. Your move!', at: Date.now() - i * 60e3, isNew: i < 3, action: null, path: '/chess.html', href: null }));
    await ctx.route('**/api/bell**', r => r.fulfill({ json: /count|seen/.test(r.request().url()) ? { on: true, signedIn: true, new: 3 } : { on: true, signedIn: true, new: 3, upTo: 30, items } }));
    await page.reload();
    await page.waitForLoadState('networkidle');
    const ends = async () => { await page.waitForTimeout(400); const b = await page.locator('.ah-menu').boundingBox(); return [b.y >= 0, b.y + b.height <= 860 - 136]; };
    await page.locator('.ah-waffle').click();
    expect(await ends()).toEqual([true, true]);
    await page.locator('.ah-menu [data-key="bell"]').click();
    await expect(page.locator('.nc-item').first()).toBeVisible();
    expect(await ends()).toEqual([true, true]);
    // The end of the list, and its last line, can be reached.
    await page.locator('.nc-list').evaluate(l => { l.scrollTop = l.scrollHeight; });
    const last = await page.locator('.nc-foot').boundingBox();
    expect(last.y + last.height).toBeLessThanOrEqual(860 - 136);
    await ctx.close();
  });
}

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

// Shuffle Scuffle at its fullest on a phone turned sideways (2026-12-19): 41 words found, then nine players' scores
// too, each with the line that counts the words on its usual lines and on one more, and with seven letters. The
// letters and the keys stay 40px or more, the round's button stays on the screen and nothing scrolls but the two
// boxes. A box that holds more than it shows must look it: its bottom edge falls partway down a row, never between
// two, under a fade. And your own score is in view without sliding, though the scores are sorted highest first.
const SCUFFLE_SIDEWAYS = [...SIDEWAYS, ['smaller phone turned sideways', { width: 667, height: 375 }], ['narrowest phone turned sideways', { width: 560, height: 360 }]];
for (const [label, viewport] of SCUFFLE_SIDEWAYS) {
  test(`Shuffle Scuffle's fullest round fits a ${label} (${viewport.width}×${viewport.height})`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/scuffle.html', viewport, 0);
    await page.locator('[data-mode="free"]').click();
    await page.locator('#goBtn').click();
    await expect(page.locator('#tiles .sc-tile').first()).toBeVisible();
    const goal = await page.locator('#goal').innerHTML();
    const bad = [];
    for (const [what, opt] of [
      ['41 words', { words: 41 }],
      ['41 words, a longer count line', { words: 41, longGoal: true }],
      ['nine players', { words: 41, players: 9 }],
      ['nine players, a longer count line, seven letters', { words: 41, players: 9, longGoal: true, seven: true }]
    ]) {
      // The page draws these itself in a real game; here they're put in, and a resize makes it fit them again.
      await page.evaluate(({ goal, opt }) => {
        const found = document.getElementById('found'), strip = document.getElementById('strip');
        found.innerHTML = '';
        for (let i = 0; i < opt.words; i++) found.insertAdjacentHTML('beforeend', `<li>${'WORDSXY'.slice(0, i < 6 ? 6 : i < 16 ? 5 : i < 28 ? 4 : 3)}<small>+${i < 6 ? 60 : 40}</small></li>`);
        strip.innerHTML = '';
        strip.classList.toggle('hidden', !opt.players);
        // Sorted highest first, as the game does, so the player's own score ("Tester") is the last of nine.
        const names = ['Jo', 'Maribel', 'Sam', 'Katerina', 'Rowan', 'Alexandria', 'Kim', 'Bo', 'Tester'];
        for (let i = 0; i < (opt.players || 0); i++) strip.insertAdjacentHTML('beforeend', `<li class="${i === opt.players - 1 ? 'me' : i % 3 === 0 ? 'done' : ''}"><span>${names[i]} (${12 - i})</span><b>${(1240 - i * 90).toLocaleString('en-US')}</b></li>`);
        document.getElementById('goal').innerHTML = opt.longGoal
          ? 'There are <b>44</b> words of 3 or more letters hiding in here. You\'ve found <b>41</b>. <span class="got">★ You found the full word!</span>' : goal;
        const tiles = document.getElementById('tiles');
        if (opt.seven && tiles.children.length < 7) tiles.appendChild(tiles.lastElementChild.cloneNode(true));
        // The longest line the game says over the letters: a 16-letter name found the full word first.
        document.getElementById('news').textContent = opt.players ? '⚡ Samantha12345678 found the full word first! You can still find it too.' : '';
        found.scrollTop = strip.scrollTop = 0;
        window.dispatchEvent(new Event('resize'));
      }, { goal, opt });
      await page.waitForTimeout(250);
      const out = await page.evaluate(opt => {
        const bad = [];
        const box = s => document.querySelector(s).getBoundingClientRect();
        for (const sel of ['.hud', '#news', '#guess', '#tiles', '#enterBtn', '#goal', '#found', ...(opt.players ? ['#strip'] : []), '#doneBtn']) {
          const r = box(sel);
          if (r.top < 60 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1) bad.push(`${sel} is at ${Math.round(r.top)}-${Math.round(r.bottom)} of ${innerHeight}`);
        }
        for (const b of document.querySelectorAll('#tiles .sc-tile, .sc-keys .sc-key, #doneBtn')) {
          const r = b.getBoundingClientRect();
          // Letters and keys are 44px or more wherever the screen is 700 wide or wider; a narrower one gets 40.
          const floor = b.id === 'doneBtn' ? 40 : (innerWidth >= 700 ? 44 : 40);
          if ((b.id !== 'doneBtn' && r.width < floor) || r.height < floor) bad.push(`${b.id || 'a letter'} is ${Math.round(r.width)}x${Math.round(r.height)}, under ${floor}px`);
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (!hit || !(hit === b || b.contains(hit))) bad.push(`${b.id || 'a letter'} is covered`);
        }
        if (box('.sc-keys').right > box('#found').left) bad.push('the keys run under the words found');
        // Nothing sits on the thing under it: the left part top to bottom, and the game's name over the count line.
        const stack = ['.hud', '#news', '#guess', '#tiles', '.sc-keys'];
        for (let i = 1; i < stack.length; i++) if (box(stack[i - 1]).bottom > box(stack[i]).top + 0.5) bad.push(`${stack[i - 1]} runs ${Math.round(box(stack[i - 1]).bottom - box(stack[i]).top)}px onto ${stack[i]}`);
        if (box('header.top h1').bottom > box('#goal').top + 0.5) bad.push(`the game's name runs ${Math.round(box('header.top h1').bottom - box('#goal').top)}px onto the count line`);
        const name = document.querySelector('header.top h1');
        if (name.scrollWidth > name.clientWidth + 1) bad.push('the game\'s name is cut off');
        for (const sel of opt.players ? ['#found', '#strip'] : ['#found']) {
          const el = document.querySelector(sel), b = el.getBoundingClientRect();
          const rows = [...el.children].map(li => li.getBoundingClientRect()).sort((x, y) => x.top - y.top);
          // The first row is whole, so there's always something to read.
          if (rows[0].bottom > b.bottom + 0.5) bad.push(`${sel} is ${Math.round(b.height)}px tall, less than a row`);
          if (el.scrollHeight <= el.clientHeight + 1) { bad.push(`${sel} was meant to hold more than it shows`); continue; }
          const cut = rows.find(r => r.top < b.bottom && r.bottom > b.bottom);
          const share = cut ? (b.bottom - cut.top) / cut.height : 0;
          if (!cut || share < 0.3 || share > 0.85) bad.push(`${sel} (${Math.round(b.height)}px) ends ${cut ? Math.round(share * 100) + '% down a row' : 'between two rows'}, so it looks complete`);
          const mask = getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage;
          if (!mask || mask === 'none') bad.push(`${sel} slides but nothing fades at its edge`);
        }
        if (opt.players) {
          const me = box('#strip li.me'), b = box('#strip');
          if (me.top < b.top - 0.5 || me.bottom > b.bottom + 0.5) bad.push(`the player's own score is out of sight (${Math.round(me.top)}-${Math.round(me.bottom)}, the box is ${Math.round(b.top)}-${Math.round(b.bottom)})`);
        }
        if (document.documentElement.scrollHeight > innerHeight + 1) bad.push(`the page scrolls (${document.documentElement.scrollHeight} tall)`);
        if (document.documentElement.scrollWidth > innerWidth + 1) bad.push(`the page scrolls sideways (${document.documentElement.scrollWidth} wide)`);
        return bad;
      }, opt);
      bad.push(...out.map(x => `${what}: ${x}`));
      // The longer count line really is a line longer on the small sideways phone, where it's three lines.
      if (opt.longGoal && viewport.width === 740) expect((await page.locator('#goal').boundingBox()).height, 'the count line wraps (two lines or three, by the font)').toBeGreaterThan(30);
      await page.screenshot({ path: info.outputPath(`scuffle-${what.replace(/[^a-z0-9]+/gi, '-')}.png`) });
    }
    expect(bad, bad.join('\n')).toEqual([]);
    await ctx.close();
  });
}

// A word just found is slid into view once (the words found are sorted longest first, so a short one lands below
// the others), the edge it slid away from fades, and drawing the round again for anything else leaves the box where
// a finger left it. Thirty made-up longer words are added to what the arcade answers, so the box is full.
test('Shuffle Scuffle slides the words found to a new word once, on a small phone turned sideways', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here.');
  const { ctx, page } = await openAt(browser, '/scuffle.html', { width: 740, height: 360 }, 0);
  const pads = Array.from({ length: 30 }, (_, i) => ({ word: `${i < 26 ? 'AAAA' : 'AAAB'}${String.fromCharCode(65 + (i % 26))}`, points: 40 }));
  await page.route(/\/api\/scuffle\/solo\/[^/]+\/word$/, async route => {
    const res = await route.fetch();
    const body = await res.json();
    if (body.state && body.state.round && Array.isArray(body.state.round.found)) body.state.round.found.push(...pads);
    await route.fulfill({ response: res, json: body });
  });
  await page.locator('[data-mode="free"]').click();
  await page.locator('#secondsSeg button').last().click();
  await page.locator('#goBtn').click();
  await expect(page.locator('#tiles .sc-tile').first()).toBeVisible();
  const letters = (await page.locator('#tiles .sc-tile').allInnerTexts()).map(t => t.trim().toUpperCase());
  const can = w => { const left = [...letters]; return [...w].every(ch => { const at = left.indexOf(ch); if (at < 0) return false; left.splice(at, 1); return true; }); };
  const tries = COMMON.filter(w => w.length <= 4 && can(w)).sort((a, b) => a.length - b.length);
  const found = page.locator('#found');
  const has = w => found.locator('li').filter({ hasText: new RegExp(`^${w}\\+`) }).count();
  const got = [];
  // Find one word (the arcade's answer brings the thirty with it), then leave the box at its top.
  const play = async () => {
    while (tries.length) {
      const w = tries.shift();
      await page.keyboard.type(w);
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await has(w)) || (await page.locator('#guess .sc-slot.on').count()) === 0 || await page.locator('#guess.bad').count(), { timeout: 5000 }).toBeTruthy();
      await page.waitForTimeout(150);
      if (await has(w)) { got.push(w); return w; }
      await page.keyboard.press('Escape');
    }
    throw new Error(`no more words to try from ${letters.join('')}`);
  };
  await play();
  await page.waitForTimeout(700);
  await found.evaluate(el => { el.scrollTop = 0; });
  await page.locator('#shuffleBtn').click();
  await page.locator('#tiles .sc-tile').first().click();
  await page.locator('#clearBtn').click();
  await page.waitForTimeout(400);
  expect(await found.evaluate(el => el.scrollTop), 'drawing the round again leaves the box at its top').toBe(0);
  // A second word: it sorts after the thirty, below what the box shows.
  const word = await play();
  const where = () => found.evaluate((el, word) => {
    const b = el.getBoundingClientRect();
    const li = [...el.children].find(x => x.textContent.startsWith(word + '+'));
    const r = li.getBoundingClientRect();
    const more = el.scrollTop < el.scrollHeight - el.clientHeight - 1;
    const cut = [...el.children].map(x => x.getBoundingClientRect()).find(x => x.top < b.bottom && x.bottom > b.bottom);
    const mask = getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage || '';
    return { inside: r.top >= b.top - 0.5 && r.bottom <= b.bottom - (more ? 8 : -0.5), at: el.scrollTop, more,
      share: cut ? Math.round((b.bottom - cut.top) / cut.height * 100) : null, topFades: /transparent,/.test(mask.replace(/rgba\(0, 0, 0, 0\)/g, 'transparent')) };
  }, word);
  await expect.poll(async () => (await where()).inside, { timeout: 4000, message: `${word} is slid into view` }).toBe(true);
  await page.waitForTimeout(500);
  const end = await where();
  expect(end.at, 'the box slid').toBeGreaterThan(0);
  expect(end.topFades, 'the top edge fades once there are words above it').toBe(true);
  if (end.more) { expect(end.share, 'the bottom edge cuts a row').toBeGreaterThanOrEqual(30); expect(end.share).toBeLessThanOrEqual(85); }
  // Back at the top by a finger, and another drawing doesn't pull it down to that word again.
  await found.evaluate(el => { el.scrollTop = 0; });
  await page.locator('#shuffleBtn').click();
  await page.waitForTimeout(500);
  expect(await found.evaluate(el => el.scrollTop), 'the box stays where a finger left it').toBe(0);
  await page.screenshot({ path: info.outputPath('scuffle-slid.png') });
  await ctx.close();
});

// What's wrong with the two sliding boxes and the round's button as they are now (a phone turned sideways): the
// button on the screen, nothing for the page to scroll, and a box that holds more than it shows ending partway
// down a row. Each box has to be at a whole row for the last one, which it is unless a finger moved it.
const slideReport = page => page.evaluate(() => {
  const bad = [];
  const done = document.getElementById('doneBtn').getBoundingClientRect();
  if (done.top < 60 || done.bottom > innerHeight + 1) bad.push(`the round's button is at ${Math.round(done.top)}-${Math.round(done.bottom)} of ${innerHeight}`);
  if (document.documentElement.scrollHeight > innerHeight + 1) bad.push(`the page scrolls (${document.documentElement.scrollHeight} tall of ${innerHeight})`);
  for (const id of ['found', 'strip']) {
    const el = document.getElementById(id), b = el.getBoundingClientRect();
    if (!b.height) continue;
    if (b.bottom > innerHeight + 1) bad.push(`#${id} ends at ${Math.round(b.bottom)} of ${innerHeight}`);
    const rows = [...el.children].map(li => li.getBoundingClientRect());
    const below = rows.some(r => r.top >= b.bottom - 0.5);
    const cut = rows.find(r => r.top < b.bottom - 0.5 && r.bottom > b.bottom + 0.5);
    const share = cut ? Math.round((b.bottom - cut.top) / cut.height * 100) : null;
    if (cut ? share < 30 || share > 85 : below) bad.push(`#${id} (${Math.round(b.height)}px) ends ${cut ? share + '% down a row' : 'between two rows'}`);
  }
  return bad;
});
// Whether a word found is whole inside the words-found box, clear of the fade when there's more below.
const wordInside = (page, word) => page.locator('#found').evaluate((el, word) => {
  const b = el.getBoundingClientRect();
  const li = [...el.children].find(x => x.textContent.startsWith(word + '+'));
  if (!li) return `${word} isn't in the list`;
  const r = li.getBoundingClientRect();
  const more = el.scrollTop < el.scrollHeight - el.clientHeight - 1;
  return r.top >= b.top - 0.5 && r.bottom <= b.bottom - (more ? 8 : -0.5) ? '' : `${word} is at ${Math.round(r.top)}-${Math.round(r.bottom)}, the box is ${Math.round(b.top)}-${Math.round(b.bottom)} (slid to ${Math.round(el.scrollTop)})`;
}, word);
// Types a word that the game will take, and waits until it's in the list.
async function findWord(page, word) {
  const before = await page.locator('#found li:not(.empty)').count();
  await page.keyboard.type(word);
  await page.keyboard.press('Enter');
  await expect(page.locator('#found li:not(.empty)')).not.toHaveCount(before, { timeout: 8000 });
  await expect(page.locator('#guess .sc-slot.on')).toHaveCount(0);
}
// The words hiding in a round's letters, in the order the page lists them (longest first, then by the alphabet).
const scuffle = require('../../scuffle/game');
const hiding = letters => scuffle.findWords(letters.join(''), 'kids').sort((a, b) => b.length - a.length || a.localeCompare(b));
const TURNS = [[{ width: 360, height: 740 }, { width: 740, height: 360 }], [{ width: 844, height: 334 }], [{ width: 667, height: 375 }], [{ width: 740, height: 360 }]];

// One device, on a small phone turned sideways, with the box full (thirty made-up longer words come with what the
// arcade answers). Turning the device upright and back, or to another sideways size, fits the boxes again with
// nobody tapping (2026-12-19: they were fitted before the top bar had said how tall the screen is, and stayed
// wrong until the next tap). A letter tapped while the box slides to a new word doesn't stop the slide short. And
// a box slid by a finger keeps its place through a tap, to the pixel, even at its very end.
test('Shuffle Scuffle on one device, sideways: the words found are fitted after a turn, reach a new word under a tap, and keep their place', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here.');
  test.setTimeout(60000);
  const { ctx, page } = await openAt(browser, '/scuffle.html', { width: 740, height: 360 }, 0);
  const pads = Array.from({ length: 30 }, (_, i) => ({ word: `${i < 26 ? 'AAAA' : 'AAAB'}${String.fromCharCode(65 + (i % 26))}`, points: 40 }));
  await page.route(/\/api\/scuffle\/solo\/[^/]+\/word$/, async route => {
    const res = await route.fetch();
    const body = await res.json();
    if (body.state && body.state.round && Array.isArray(body.state.round.found)) body.state.round.found.push(...pads);
    await route.fulfill({ response: res, json: body });
  });
  await page.locator('[data-mode="free"]').click();
  await page.locator('#secondsSeg button').last().click();
  await page.locator('#goBtn').click();
  await expect(page.locator('#tiles .sc-tile').first()).toBeVisible();
  const letters = (await page.locator('#tiles .sc-tile').allInnerTexts()).map(t => t.trim().toUpperCase());
  const short = hiding(letters).filter(w => w.length <= 4);
  expect(short.length, `short words in ${letters.join('')}`).toBeGreaterThanOrEqual(3);
  const found = page.locator('#found');
  await findWord(page, short[0]);
  await page.waitForTimeout(900);
  await found.evaluate(el => { el.scrollTop = 0; });
  await page.waitForTimeout(100);
  expect(await slideReport(page), 'at rest').toEqual([]);

  // Turned upright and back, then to two other sideways sizes, and back: nobody taps.
  for (const sizes of TURNS) {
    for (const size of sizes) { await page.setViewportSize(size); await page.waitForTimeout(350); }
    await page.waitForTimeout(400);
    const size = sizes[sizes.length - 1];
    const report = await slideReport(page);
    await page.screenshot({ path: info.outputPath(`turned-${size.width}x${size.height}.png`) });
    expect(report, `after turning to ${size.width}x${size.height}: ${report.join('; ')}`).toEqual([]);
  }

  // A second word, and a letter tapped 60ms after it lands in the list, while the box is on its way to it.
  await found.evaluate(el => { el.scrollTop = 0; });
  await page.evaluate(word => {
    const list = document.getElementById('found');
    const watch = new MutationObserver(() => {
      if (![...list.children].some(li => li.textContent.startsWith(word + '+'))) return;
      watch.disconnect();
      setTimeout(() => { document.querySelector('#tiles .sc-tile:not(.used)').click(); window.tappedDuringSlide = true; }, 60);
    });
    watch.observe(list, { childList: true });
  }, short[1]);
  await page.keyboard.type(short[1]);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.tappedDuringSlide);
  await page.waitForTimeout(1000);
  expect(await wordInside(page, short[1]), 'a second later, with a letter tapped during the slide').toBe('');
  await page.locator('#clearBtn').click();

  // Slid by a finger to its very end, and to a place between rows: a tap leaves it there.
  await page.waitForTimeout(900);
  for (const where of ['end', 'between rows']) {
    const at = await found.evaluate((el, where) => { el.scrollTop = where === 'end' ? el.scrollHeight : 47; return el.scrollTop; }, where);
    expect(at).toBeGreaterThan(0);
    await page.locator('#tiles .sc-tile').first().click();
    await page.locator('#shuffleBtn').click();
    await page.waitForTimeout(300);
    expect(await found.evaluate(el => el.scrollTop), `slid to the ${where}, then a letter and Shuffle`).toBe(at);
    await page.locator('#clearBtn').click();
    expect(await found.evaluate(el => el.scrollTop), `slid to the ${where}, then Clear`).toBe(at);
  }
  await ctx.close();
});

// The same in a real room of seven (2026-12-19): the host's device is a small phone turned sideways, and six more
// players join through the arcade's own API. The room's own updates draw the round again a moment after every
// word, which is what stopped the slide short and moved a slid box back.
test('Shuffle Scuffle in a room, sideways: the boxes are fitted after a turn, reach a new word, and keep their place through the room\'s updates', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here.');
  test.setTimeout(120000);
  const { ctx, page } = await openAt(browser, '/scuffle.html', { width: 740, height: 360 }, 0);
  await page.locator('#modeSeg [data-mode="host"]').click();
  await page.locator('#hostName').fill('Tester');
  await page.locator('#roundsSeg button').last().click();
  await page.locator('#secondsSeg button').last().click();
  await page.locator('#goBtn').click();
  await expect(page.locator('#lobby')).toBeVisible();
  const room = await page.evaluate(() => JSON.parse(sessionStorage.getItem('scuffle.room')));
  const post = async (path, body) => {
    const res = await page.request.post(`/api/scuffle/rooms/${room.code}${path}`, { data: body });
    expect(res.ok(), `${path}: ${res.status()}`).toBe(true);
    return res.json();
  };
  const others = [];
  for (const name of ['Maribel', 'Katerina', 'Rowan', 'Alexandria', 'Kim', 'Bo']) others.push(await post('/join', { name }));
  await expect(page.locator('#lobbyPlayers li')).toHaveCount(7);
  await page.locator('#startBtn').click();
  await expect(page.locator('#play')).toBeVisible();
  // A round with enough words to fill the box (a round has eight at the least; most have far more). The host
  // ends a thin round and starts the next.
  const me = { playerId: room.playerId, token: room.token };
  let letters, words;
  for (let round = 0; ; round++) {
    await expect(page.locator('#tiles .sc-tile').first()).toBeVisible();
    letters = (await page.locator('#tiles .sc-tile').allInnerTexts()).map(t => t.trim().toUpperCase());
    words = hiding(letters);
    if (words.length >= 14) break;
    expect(round, 'a round with 14 words or more in seven rounds').toBeLessThan(6);
    await post('/next', me);
    await expect(page.locator('#reveal')).toBeVisible();
    await post('/next', me);
    await expect(page.locator('#play')).toBeVisible();
    await expect.poll(async () => (await page.locator('#tiles .sc-tile').allInnerTexts()).join(''), { timeout: 5000 }).not.toBe(letters.join(''));
  }
  // Every word but the one that sorts last, which is kept for later.
  const last = words[words.length - 1];
  for (const w of words.slice(0, -1)) await findWord(page, w);
  await page.waitForTimeout(900);
  const found = page.locator('#found'), strip = page.locator('#strip');
  await found.evaluate(el => { el.scrollTop = 0; });
  await page.waitForTimeout(200);
  for (const box of [found, strip]) expect(await box.evaluate(el => el.scrollHeight > el.clientHeight + 1), 'both boxes hold more than they show').toBe(true);
  expect(await slideReport(page), 'at rest').toEqual([]);

  // Turned upright and back, then to two other sideways sizes, and back: nobody taps.
  for (const sizes of TURNS) {
    for (const size of sizes) { await page.setViewportSize(size); await page.waitForTimeout(350); }
    await page.waitForTimeout(400);
    const size = sizes[sizes.length - 1];
    const report = await slideReport(page);
    await page.screenshot({ path: info.outputPath(`room-turned-${size.width}x${size.height}.png`) });
    expect(report, `after turning to ${size.width}x${size.height}: ${report.join('; ')}`).toEqual([]);
  }

  // Both boxes slid by a finger, to places between rows: another player's word (the room tells everyone) and
  // then a tap leave them there.
  const at = [await found.evaluate(el => { el.scrollTop = 20; return el.scrollTop; }), await strip.evaluate(el => { el.scrollTop = 30; return el.scrollTop; })];
  expect(at).toEqual([20, 30]);
  await post('/word', { playerId: others[0].playerId, token: others[0].token, word: words[0] });
  await expect(strip.locator('li', { hasText: 'Maribel (1)' })).toBeVisible();
  await page.waitForTimeout(300);
  expect([await found.evaluate(el => el.scrollTop), await strip.evaluate(el => el.scrollTop)], 'after another player found a word').toEqual(at);
  await page.locator('#tiles .sc-tile').first().click();
  await page.locator('#clearBtn').click();
  expect([await found.evaluate(el => el.scrollTop), await strip.evaluate(el => el.scrollTop)], 'after a letter and Clear').toEqual(at);

  // The word that sorts last, found with the box at its top: a second later it's whole inside the box.
  await found.evaluate(el => { el.scrollTop = 0; });
  await strip.evaluate(el => { el.scrollTop = 0; });
  await findWord(page, last);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: info.outputPath('room-new-word.png') });
  expect(await wordInside(page, last), 'a second after it was found').toBe('');
  expect(await found.evaluate(el => el.scrollTop), 'the box slid to it').toBeGreaterThan(0);
  await ctx.close();
});

// Chess's "Your game's settings" (after Create a game lobby), at every size: the note, the name, Create lobby
// and Back are whole on the screen, and on a phone turned sideways nothing scrolls, with or without a message, and
// with a profile (no name to type).
for (const [label, viewport, touch, covered = 0] of SIZES) {
  test(`Chess's game settings fit a ${label} (${viewport.width}×${viewport.height})`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/chess.html', viewport, covered, touch, touch && viewport.width < 900);
    await page.locator('#modeSeg [data-mode="host"]').click();
    await expect(page.locator('#create')).toBeVisible();
    await page.waitForTimeout(300);
    const need = ['#create h2', '#create .lb-section-label', '#create .hint', '#hostNameRow', '#createBtn', '#createBack'];
    const sideways = viewport.width > viewport.height && viewport.height < 500;
    const scrolls = async () => {
      const tall = await page.evaluate(() => document.documentElement.scrollHeight);
      return sideways && tall > viewport.height + 1 ? [`the page scrolls (${tall} tall of ${viewport.height})`] : [];
    };
    const report = [...await setupReport(page, need, covered), ...await scrolls()];
    await page.screenshot({ path: info.outputPath('chess-settings.png') });
    const small = await page.evaluate(() => [...document.querySelectorAll('#createBtn, #createBack')]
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

// Know-It-All's Ways to play table in How to play, at every size: the name of each way and what it means are both
// wide enough to read. The card is never wider than 440px, so side by side what it means was 157px wide at the
// most and 68px on a 360-wide phone, a word to a line. Each row is a small block now, the name over what it means.
for (const viewport of [{ width: 360, height: 640 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 740, height: 360 }, { width: 768, height: 1024 }, { width: 1366, height: 768 }]) {
  test(`Know-It-All's Ways to play can be read on a ${viewport.width}x${viewport.height} screen`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const touch = viewport.width < 1300;
    const { ctx, page } = await openAt(browser, '/trivia.html', viewport, 0, touch, touch && viewport.width < 900);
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
    expect(cells.map(c => c.text).join(' | ')).toBe('🙂 Solo | Play by yourself and go for the 🏆 leaderboard. | 📱 Multiplayer-Shared device | Take turns, and everyone gets their own questions. | '
      + '📱📱 Create a game lobby | Players use their own devices. The quickest to answer correctly receives the highest score. Join from 🔎 List Hosted Games.');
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

// The Points chart (points.js) on every game that has one, at the phone sizes it's hardest to fit: the card is inside
// the window, the label column is wide enough that a short label doesn't break (or its text is on one line), a
// table with column names keeps them in view after scrolling to the bottom, nothing covers the card (the
// bug-report button waits while it's open), and a double tap on Points leaves it open.
const POINT_GAMES = ['wordless', 'rambler', 'crisscross', 'scuffle', 'spinsolve', 'trivia', 'snake', 'blocks', 'bricks',
  'towers', 'chess', 'daredevil', 'bucketdrop', 'train', 'launcher', 'bigswing', 'sharks', 'corporun'];
for (const [label, viewport] of [['small phone', { width: 360, height: 640 }], ['phone with the browser bars showing', { width: 412, height: 640 }],
  ['small phone turned sideways', { width: 740, height: 360 }], ['phone turned sideways', { width: 844, height: 390 }]]) {
  test(`every Points chart fits a ${label} (${viewport.width}×${viewport.height})`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    test.setTimeout(240000);
    const { ctx, page } = await openAt(browser, '/snake.html', viewport, 0);

    // A double tap on Points: the second tap lands on the dim around the card, and the chart stays open.
    await page.locator('.ah-waffle').click();
    const tile = page.locator('.ah-menu').getByRole('button', { name: /Points/ });
    await expect(tile).toBeVisible();
    const t = await tile.boundingBox();
    await page.mouse.dblclick(t.x + t.width / 2, t.y + t.height / 2);
    await page.waitForTimeout(600);
    await expect(page.locator('.pc-layer'), 'a double tap on Points leaves the chart open').toBeVisible();

    for (const game of POINT_GAMES) {
      await openPage(page, `/${game}.html`);
      const card = page.locator('.apf.open');
      if (await card.isVisible().catch(() => false)) {
        const guest = card.getByRole('button', { name: /Play as a guest/ });
        if (await guest.isVisible().catch(() => false)) await guest.click();
        await card.getByRole('button', { name: 'Play', exact: true }).click();
        await card.waitFor({ state: 'hidden' });
      }
      await page.waitForFunction(() => window.ArcadePoints);
      await page.evaluate(() => window.ArcadePoints.open());
      await page.locator('.pc-table').waitFor();
      await page.waitForTimeout(250);
      const m = await page.evaluate(() => {
        const card = document.querySelector('.pc-card').getBoundingClientRect();
        const body = document.querySelector('.pc-body');
        const table = body.querySelector('.pc-table');
        // The label column: a real share of the table, or every label on one line.
        const firsts = [...table.querySelectorAll('tbody tr:not(.pc-group) td:first-child')];
        const share = firsts.length ? firsts[0].getBoundingClientRect().width / table.getBoundingClientRect().width : 1;
        const lines = td => { const r = document.createRange(); r.selectNodeContents(td); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; };
        const broken = share >= 0.4 ? [] : firsts.filter(td => lines(td) > 1).map(td => td.textContent);
        // Nothing over the card: what's on top at its corners and middle belongs to the chart.
        const pts = [[card.left + 8, card.top + 8], [card.right - 8, card.top + 8], [card.left + 8, card.bottom - 8], [card.right - 8, card.bottom - 8],
          [(card.left + card.right) / 2, (card.top + card.bottom) / 2]];
        const covered = pts.filter(([x, y]) => { const e = document.elementFromPoint(x, y); return !e || !e.closest('.pc-layer'); })
          .map(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? e.className || e.tagName : 'nothing'; });
        // Scrolled to the bottom, the column names are still in view at the top.
        body.scrollTop = body.scrollHeight;
        let head = true;
        const th = table.querySelector('thead th');
        if (th) {
          const b = body.getBoundingClientRect(), h = th.getBoundingClientRect();
          head = h.top >= b.top - 1 && h.bottom <= b.bottom + 1;
        }
        return {
          inside: card.left >= 0 && card.top >= 0 && card.right <= innerWidth + 0.5 && card.bottom <= innerHeight + 0.5,
          share: Math.round(share * 100), broken, covered, head
        };
      });
      expect(m.inside, `${game}: the card is inside the window`).toBe(true);
      expect(m.broken, `${game}: the label column is ${m.share}% wide and these labels break`).toEqual([]);
      expect(m.covered, `${game}: nothing covers the card`).toEqual([]);
      expect(m.head, `${game}: the column names stay in view`).toBe(true);
    }
    // Leave the 3D game first: closing the browser on a live 3D page can hang when two of these run at once.
    await page.goto('about:blank');
    await ctx.close();
  });
}

test("Space Sharks' How to play: every page's Back and Next are on a 360x640 screen without scrolling", async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here, so one project runs it.');
  const viewport = { width: 360, height: 640 };
  const { ctx, page } = await openAt(browser, '/sharks.html', viewport, 0);
  await page.evaluate(() => document.getElementById('helpBtn').click());
  await expect(page.locator('.tut-card')).toBeVisible();
  const pages = await page.locator('.tut-dots > *').count();
  expect(pages).toBeGreaterThan(5);
  for (let i = 0; i < pages; i++) {
    const title = await page.locator('.tut-title').textContent();
    for (const sel of ['.tut-back', '.tut-next']) {
      const b = page.locator(sel);
      if (!(await b.isVisible())) continue;
      const box = await b.boundingBox();
      expect(box.y + box.height, `${title}: ${sel} is on the screen`).toBeLessThanOrEqual(viewport.height);
      expect(box.y, `${title}: ${sel} is on the screen`).toBeGreaterThanOrEqual(0);
    }
    expect(await page.locator('.tut-card').evaluate(c => c.scrollHeight <= c.clientHeight + 1), `${title}: nothing to scroll (${await page.locator(".tut-card").evaluate(c => c.scrollHeight - c.clientHeight)}px over)`).toBe(true);
    if (i < pages - 1) { await page.locator('.tut-next').click(); await page.waitForTimeout(250); }
  }
  await ctx.close();
});

for (const [name, says] of [['The pilot fish', 'needs a while to chew'], ['Hammerheads', "While the ring around it is white, your shots bounce off"]]) test(`Space Sharks' How to play page about ${name} fits a 320x568 screen without scrolling`, async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here, so one project runs it.');
  const { ctx, page } = await openAt(browser, '/sharks.html', { width: 320, height: 568 }, 0);
  await page.evaluate(() => document.getElementById('helpBtn').click());
  for (let i = 0; i < 9 && await page.locator('.tut-title').textContent() !== name; i++) await page.locator('.tut-next').click();
  await expect(page.locator('.tut-title')).toHaveText(name);
  await expect(page.locator('.tut-card')).toContainText(says);
  expect(await page.locator('.tut-card').evaluate(c => c.scrollHeight - c.clientHeight)).toBeLessThanOrEqual(0);
  await ctx.close();
});

// ---- Spin & Solve on several devices: the host has a ✕ on every other player, and four players are in it -----------
const wholeOnScreen = (page, sels) => page.evaluate(list => list.flatMap(sel => {
  const el = document.querySelector(sel);
  const r = el && el.getBoundingClientRect();
  if (!r || !r.width || !r.height || getComputedStyle(el).visibility === 'hidden') return [`${sel} isn't showing`];
  if (r.top < -1 || r.left < -1 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1) return [`${sel} runs off the screen (${Math.round(r.top)} to ${Math.round(r.bottom)} of ${innerHeight})`];
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return hit && (hit === el || el.contains(hit)) ? [] : [`${sel} is covered by ${hit ? hit.className || hit.tagName : 'nothing'}`];
}), sels);
async function spinLobby(browser, request, viewport) {
  const { ctx, page } = await openAt(browser, '/spinsolve.html', viewport, 0);
  await page.locator('#modeSeg [data-mode="host"]').click();
  await page.locator('#hostName').fill('Rosalind');
  const step1 = await wholeOnScreen(page, ['#modeSeg', '#hostName', '#levelList', '.steps-next']);
  await page.locator('.steps-next').click();
  await page.locator('#goBtn').click();
  await expect(page.locator('#lobby')).toBeVisible();
  const code = await page.evaluate(() => JSON.parse(sessionStorage.getItem('spin.room')).code);
  const post = (path, data) => request.post(`/api/spinsolve/rooms/${code}/${path}`, { data });
  for (const name of ['Bartholomew', 'Milo', 'Milo']) {
    const s = await (await post('join', { name })).json();
    await post('ready', { ...s, ready: true });
  }
  await page.locator('#lobbyStart').click();
  await expect(page.locator('#game')).toBeVisible();
  await page.waitForTimeout(600);
  // (One address has ten lobbies at once, so this one is taken away again.)
  const done = async () => { await request.post(`/api/spinsolve/test/hurry/${code}`, { data: { what: 'close' } }); await ctx.close(); };
  return { done, page, step1 };
}
// Spins, on the only device whose turn it is, until a letter is owed.
async function owedLetter(page) {
  for (let i = 0; i < 3 && !(await page.locator('#letterView').isVisible()); i++) {
    await page.locator('#spinBtn').click();
    await expect(page.locator('#letterView, #spinBtn:enabled').first()).toBeVisible({ timeout: 15000 });
  }
  return page.locator('#letterView').isVisible();
}

test('Spin & Solve with a lobby fits a phone with the browser bars showing (412×640)', async ({ browser, request }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here, so one project runs it.');
  test.slow();
  const { done, page, step1 } = await spinLobby(browser, request, { width: 412, height: 640 });
  expect(step1, step1.join('\n')).toEqual([]);
  await expect(page.locator('#playerList .p-remove')).toHaveCount(3);
  const game = await wholeOnScreen(page, ['#puzzleBoard', '#playerList li:nth-child(1) .pt', '#playerList li:nth-child(4) .pr', '#playerList li:nth-child(2) .p-remove', '#spinBtn', '#vowelBtn', '#solveBtn', '#usedLetters']);
  await page.screenshot({ path: info.outputPath('lobby-game.png') });
  expect(game, game.join('\n')).toEqual([]);
  await done();
});

for (const [w, h] of [[412, 640], [390, 844], [844, 390], [1366, 768]]) {
  test(`Spin & Solve: the puzzle and the clock stay in sight while picking and solving (${w}×${h})`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    test.slow();
    const { ctx, page } = await openAt(browser, '/spinsolve.html', { width: w, height: h }, 0, w < 900, w < 900);
    const next = page.locator('.steps-next');
    if (await next.isVisible()) await next.click();
    await page.locator('#goBtn').click();
    await page.locator('#solveBtn').click();
    const solving = await wholeOnScreen(page, ['#solveView .puzzle-board', '#solveView .turn-timer', '#solveInput', '#solveOk', '#solveCancel']);
    await page.screenshot({ path: info.outputPath('solving.png') });
    expect(solving, solving.join('\n')).toEqual([]);
    await page.locator('#solveCancel').click();
    if (await owedLetter(page)) {
      const picking = await wholeOnScreen(page, ['#letterView .puzzle-board', '#letterView .turn-timer', '#letterGrid button:nth-child(2)', '#letterGrid button:nth-child(26)']);
      await page.screenshot({ path: info.outputPath('picking.png') });
      expect(picking, picking.join('\n')).toEqual([]);
      await page.locator('#letterGrid button:not(:disabled)').first().click();
      // The letters called so far are on the screen, sideways too.
      await expect(page.locator('#usedLetters')).toContainText('Called: B', { timeout: 15000 });
      const called = await wholeOnScreen(page, ['#usedLetters', '#spinBtn']);
      await page.screenshot({ path: info.outputPath('called.png') });
      expect(called, called.join('\n')).toEqual([]);
    }
    await ctx.close();
  });
}

// The smallest phone, with four players and with one: the three buttons are on the screen, or a scroll away, and the
// letters are whole in the picker.
test('Spin & Solve on a 320×568 phone: the buttons can be reached and the picker is whole', async ({ browser, request }, info) => {
  test.skip(info.project.name !== 'phone', 'The size is set here, so one project runs it.');
  test.slow();
  const reach = async page => {
    for (const b of ['#spinBtn', '#vowelBtn', '#solveBtn', '#usedLetters']) {
      await page.locator(b).evaluate(el => el.scrollIntoView({ block: 'nearest' }));
      const r = await page.locator(b).evaluate(el => { const x = el.getBoundingClientRect(); return [x.left, x.top, x.right, x.bottom].map(Math.round); });
      expect(r[0] >= 0 && r[1] >= 0 && r[2] <= 320 && r[3] <= 568, `${b} ${r}`).toBe(true);
    }
  };
  const lobby = await spinLobby(browser, request, { width: 320, height: 568 });
  await reach(lobby.page);
  await lobby.page.screenshot({ path: info.outputPath('lobby-320.png') });
  // Every ✕ takes a finger: 36 pixels each way, and none of it is over the money.
  const taps = await lobby.page.evaluate(() => [...document.querySelectorAll('.p-remove')].map(b => {
    const r = b.getBoundingClientRect(), money = b.parentElement.querySelector('.pr').getBoundingClientRect();
    const hits = (x, y) => document.elementFromPoint(x, y) === b;
    let up = 0, left = 0;
    while (up < 60 && hits(r.right - 3, r.bottom - 1 - up)) up++;
    while (left < 60 && hits(r.right - 1 - left, r.top + 2)) left++;
    return up >= 36 && left >= 36 && r.bottom <= money.top + 3;
  }));
  expect(taps).toEqual([true, true, true]);
  await lobby.done();

  const { ctx, page } = await openAt(browser, '/spinsolve.html', { width: 320, height: 568 }, 0);
  await page.locator('.steps-next').click();
  await page.locator('#goBtn').click();
  await expect(page.locator('#game')).toBeVisible();
  await reach(page);
  if (await owedLetter(page)) {
    const picker = await wholeOnScreen(page, ['#letterView .puzzle-board', '#letterGrid button:nth-child(7)', '#letterGrid button:nth-child(14)', '#letterGrid button:nth-child(26)']);
    expect(picker, picker.join('\n')).toEqual([]);
    expect(await page.evaluate(() => document.querySelector('#letterGrid').lastChild.previousSibling.getBoundingClientRect().right <= document.querySelector('#letterView .card-panel').getBoundingClientRect().right)).toBe(true);
  }
  await ctx.close();
});

// The longest puzzle there is, with every consonant called.
const LONGEST = require('../../spinsolve/puzzles').BUILTIN.kids.map(p => p.answer).filter(a => {
  let n = 1, len = 0;
  for (const w of a.split(' ')) { if (len && len + 1 + w.length > 12) { n++; len = w.length; } else len += (len ? 1 : 0) + w.length; }
  return n === 4;
}).sort((a, b) => b.length - a.length)[0];
for (const [w, h] of [[412, 640], [360, 640], [740, 360], [915, 412]]) {
  test(`Spin & Solve: the longest puzzle and the called letters fit (${w}×${h})`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'The sizes are set here, so one project runs them all.');
    const { ctx, page } = await openAt(browser, '/spinsolve.html', { width: w, height: h }, 0, true, w < 900);
    await page.route('**/api/spinsolve/run/start', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), board: LONGEST.replace(/[A-Z]/g, '_'), used: [...'BCDFGHJKLMNPQRSTVWXYZ'] } });
    });
    const next = page.locator('.steps-next');
    if (await next.isVisible()) await next.click();
    await page.locator('#goBtn').click();
    await expect(page.locator('#puzzleBoard .tile')).toHaveCount(48);
    await page.waitForTimeout(3200);   // the robot's hello is over
    const report = await wholeOnScreen(page, ['#puzzleBoard', '#puzzleBoard .tile:last-child', '#usedLetters', '#categoryLabel', '#playerList .pr', '#spinBtn', '#solveBtn']);
    await page.screenshot({ path: info.outputPath('longest.png') });
    if (process.env.SPIN_SHOTS) await page.screenshot({ path: require('node:path').join(process.env.SPIN_SHOTS, `longest-${w}x${h}.png`) });
    expect(report, report.join('\n')).toEqual([]);
    await ctx.close();
  });
}
