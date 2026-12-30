'use strict';

// The top bar gets smaller once a page has scrolled a little. Getting smaller makes the page shorter, and the browser
// moves the page up to match, so a bar that grew back at the same spot would jump between its two sizes for as long as
// the page stayed there. It has to settle wherever the scrolling stops.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

for (const path of ['/', '/wordless.html']) {
  test(`the top bar settles wherever the scrolling stops, on ${path}`, async ({ page }) => {
    await quietFonts(page);
    await openPage(page, path);
    // Room to scroll on every page, however tall the screen is.
    await page.evaluate(() => { const d = document.createElement('div'); d.style.height = '2000px'; document.body.append(d); });
    const bar = page.locator('.ah').first();
    await expect(bar).toBeVisible();
    // Scrolls there from the top, lets the bar finish changing size, then counts how often it changes again.
    const changes = (y) => page.evaluate(async (to) => {
      const el = document.querySelector('.ah'), wait = (ms) => new Promise(r => setTimeout(r, ms));
      scrollTo(0, 0); await wait(400);
      scrollTo(0, to); await wait(500);
      let n = 0;
      const seen = new MutationObserver(() => { n++; });
      seen.observe(el, { attributes: true, attributeFilter: ['class'] });
      await wait(900); seen.disconnect();
      return n;
    }, y);
    for (const y of [25, 26, 28, 32, 36]) expect(await changes(y), `stopped ${y} pixels down`).toBe(0);
    // It still gets smaller further down, and is its full size again at the top.
    await page.evaluate(() => scrollTo(0, 300));
    await expect(bar).toHaveClass(/docked/);
    await page.evaluate(() => scrollTo(0, 0));
    await expect(bar).not.toHaveClass(/docked/);
  });
}
