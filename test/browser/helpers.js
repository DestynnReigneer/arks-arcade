'use strict';

// Shared bits for the browser tests.

// Every page the arcade serves to people: the home page, each game, and the
// admin sign-in page.
const PAGES = ['/', '/wordless.html', '/rambler.html', '/spinsolve.html', '/chess.html', '/dino.html', '/snake.html',
  '/bricks.html', '/sharks.html', '/blocks.html', '/towers.html', '/sudoku.html', '/scuffle.html', '/crisscross.html', '/clueless.html', '/tumbler.html', '/racer.html', '/train.html', '/launcher.html', '/bucketdrop.html', '/bigswing.html', '/trivia.html', '/partdeux.html', '/daredevil.html', '/trophies.html', '/admin.html'];

// The top bar asks Google Fonts for its lettering. The tests answer that
// themselves with an empty stylesheet, so they don't depend on the internet
// and a slow font server never fails a run.
async function quietFonts(page) {
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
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
  await page.goto(path);
  await page.waitForURL(u => new URL(u).pathname === (path === '/' ? '/' : path.split('?')[0]), { timeout: 15000 });
  // On a slow machine Chromium sometimes asks for the page twice after those stops, throws the first one away, and
  // now and then never says that one of its requests ended. The page is fine, but the network never counts as quiet,
  // so after 20 quiet-less seconds a page that has finished loading is good enough.
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(async e => {
    if (!/Timeout/.test(e.message) || await page.evaluate(() => document.readyState) !== 'complete') throw e;
  });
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
  await page.waitForFunction(() => typeof ArcadeProfile !== 'undefined' && ArcadeProfile.arksId().ready.then(id => !id.leaving));
  await page.goto(path);
}

module.exports = { signOutTo, PAGES, quietFonts, watchProblems, openPage, chooser, nextStep, firstStep };
