'use strict';

// Shared bits for the browser tests.

// Every page the arcade serves to people: the home page, each game, and the
// admin sign-in page.
const PAGES = ['/', '/wordless.html', '/rambler.html', '/spinsolve.html', '/chess.html', '/dino.html', '/snake.html',
  '/bricks.html', '/sharks.html', '/blocks.html', '/towers.html', '/sudoku.html', '/scuffle.html', '/crisscross.html', '/clueless.html', '/tumbler.html', '/racer.html', '/train.html', '/launcher.html', '/bucketdrop.html', '/bigswing.html', '/corporun.html', '/trivia.html', '/partdeux.html', '/daredevil.html', '/trophies.html', '/admin.html'];

// The top bar asks Google Fonts for its lettering. The tests answer that
// themselves with an empty stylesheet, so they don't depend on the internet
// and a slow font server never fails a run.
async function quietFonts(page) {
  await watchRules(page);
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
}

// Fails the test when a page does something the arcade's own security rules block (arcade/security.js): a picture from an
// address they don't allow, say. The page only sees something not work, so nobody notices until a person does.
// Every page a test opens with quietFonts or openPage is watched.
const watched = new WeakSet();
async function watchRules(page) {
  if (watched.has(page)) return;
  watched.add(page);
  const { test, expect } = require('@playwright/test');
  await page.exposeBinding('rulesBlocked', (source, what) => {
    try { test.info(); } catch { return; }   // (the test is over)
    expect.soft(what, 'the page did something its own security rules block').toBe('');
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', e => {
      if (e.disposition === 'enforce') window.rulesBlocked(`${location.pathname}: ${e.effectiveDirective} blocked ${e.blockedURI || 'something'}${e.sourceFile ? ` (${e.sourceFile}:${e.lineNumber})` : ''}`);
    });
  });
}

// Collects what went wrong while a page was open: console errors, uncaught
// errors, requests that never finished, and answers of 400 or worse.
function watchProblems(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`error: ${e.message}`));
  page.on('requestfailed', r => {
    const why = (r.failure() || {}).errorText || '';
    // A page leaving mid-request (the quick stops at ARKS ID) isn't a failure.
    if (/ERR_ABORTED/.test(why)) return;
    problems.push(`failed: ${r.method()} ${r.url()} ${why}`);
  });
  page.on('response', r => { if (r.status() >= 400) problems.push(`answer ${r.status()}: ${r.request().method()} ${r.url()}`); });
  return problems;
}

// Opens a page and waits until the quick stops at ARKS ID (silent sign-in,
// whose device is this) are over and the page has settled.
async function openPage(page, path) {
  await watchRules(page);
  const open = new Set(), add = r => open.add(r), drop = r => open.delete(r);
  page.on('request', add); page.on('requestfinished', drop); page.on('requestfailed', drop);
  await page.goto(path);
  await page.waitForURL(u => new URL(u).pathname === (path === '/' ? '/' : path.split('?')[0]), { timeout: 15000 });
  // On a slow machine Chromium sometimes asks for the page twice after those stops, throws the first one away, and
  // now and then never says that one of its requests ended. The page is fine, but the network never counts as quiet,
  // so after 10 seconds a page that has finished loading is good enough. Each time that's used it goes on the test,
  // and quiet-reporter.js prints them all at the end and fails the run if there are more than a few.
  // (A page that's still loading then, like the 3D games on a slow machine, gets its ten seconds after that.)
  for (let quiet = false; !quiet;) {
    await page.waitForLoadState('load');
    quiet = await page.waitForLoadState('networkidle', { timeout: 10000 }).then(() => true, async e => {
      if (!/Timeout/.test(e.message)) throw e;
      if (await page.evaluate(() => document.readyState).catch(() => '') !== 'complete') return false;
      const { test } = require('@playwright/test');
      const left = [...open].map(r => `${r.method()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`);
      test.info().annotations.push({ type: 'never quiet', description: `${path}, still waiting for: ${left.join(', ') || 'nothing the test could see'}` });
      return true;
    });
  }
  page.off('request', add); page.off('requestfinished', drop); page.off('requestfailed', drop);
}

const chooser = page => page.locator('.apf');

// A setup in two steps on a phone (setup-steps.js): go on to step 2, or back to
// step 1. Each does nothing when the setup isn't in steps (a laptop, a tablet, a TV)
// or is already there.
async function nextStep(page) {
  const next = page.locator('.steps-next');
  if (await next.isVisible().catch(() => false)) await next.click();
}
async function firstStep(page) {
  const back = page.locator('.steps-back');
  if (await back.isVisible().catch(() => false)) await back.click();
}

// Signs out from the profile card, then opens a page. The home page it lands on may make a quick stop at the sign-in
// service first, which would cut off a page opened too soon, so this waits until it's staying where it is.
async function signOutTo(page, path) {
  const done = page.waitForResponse(r => new URL(r.url()).pathname === '/auth/signout');
  await page.evaluate(() => { ArcadeProfile.open(); });
  await page.locator('.apf [data-out]').click();
  await done;
  await page.waitForURL(u => new URL(u).pathname === '/');
  await staying(page);
  await page.goto(path);
}
// The page has made its quick stops at the sign-in service and isn't about to leave for another one.
// (waitForFunction takes a promise as a yes, whatever it answers, so what the page knows is kept on it, and whether it's
// leaving is read each time: a page that was staying can start to leave, like after Play as someone.)
const staying = page => page.waitForFunction(() => {
  if (typeof ArcadeProfile === 'undefined') return false;
  if (window.testId === undefined) {
    window.testId = null;
    ArcadeProfile.arksId().ready.then(id => { window.testId = id; });
  }
  return !!window.testId && !window.testId.leaving;
});
// The menu, or the list in it, takes taps and clicks again (they wait half a second after one replaces the other).
const settled = page => page.waitForFunction(() => !document.querySelector('.ah-menu.ah-settling'));

// One guess in Wordless, on row r (0 is the first). The page takes no letters while the guess before it is still turning,
// and how long that is depends on the computer: so the first letter is pressed until it shows, and Enter only once
// every letter is on the row. (Letters a hint gave, or that were right before, are there by themselves.)
async function wordlessGuess(page, r, letters) {
  const { expect } = require('@playwright/test');
  const typed = page.locator(`#row-${r} .tile.filled:not(.hinted)`);
  await expect(async () => {
    if (!await typed.count()) await page.keyboard.press(letters[0]);
    expect(await typed.count()).toBe(1);
  }).toPass({ timeout: 20000, intervals: [50] });
  await page.keyboard.type(letters.slice(1));
  await expect(typed).toHaveCount(letters.length);
  await page.keyboard.press('Enter');
  await expect(page.locator(`#row-${r} .tile:is(.correct, .present, .absent)`)).toHaveCount(await page.locator(`#row-${r} .tile`).count(), { timeout: 20000 });
}

module.exports = { wordlessGuess, watchRules, signOutTo, staying, settled, PAGES, quietFonts, watchProblems, openPage, chooser, nextStep, firstStep };
