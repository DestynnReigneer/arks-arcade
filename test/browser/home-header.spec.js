'use strict';

// The home page's top bar on a phone: the profile button keeps its size, the logo is as big as the room that leaves and
// stays in the middle, and nothing touches it, at the top of the page, scrolled, and with the LIVE button.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

const LOGO = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 678 445"><path d="M0 0h678v445H0z"/></svg>');
const room = { game: 'rambler', code: 'ABCD', host: 'Milo', players: 1, max: 8, status: 'open', detail: '4x4 board', label: 'Rambler' };

for (const width of [320, 360, 390, 412]) {
  for (const live of [false, true]) {
    test(`the bar at ${width} wide${live ? ', with a game being hosted' : ''}`, async ({ page, isMobile }) => {
      test.skip(!isMobile, 'a phone\'s bar');
      await quietFonts(page);
      await page.setViewportSize({ width, height: 760 });
      await page.addInitScript(() => localStorage.setItem('arcade.profile', JSON.stringify({ guest: true, name: 'Guest 7', avatar: 'shiba:2' })));
      await page.route('**/api/custom', r => r.fulfill({ json: { brand: { avatar: LOGO, wide: LOGO, square: LOGO }, sprites: [], coin: [], clips: [], images: [], surprise: 0 } }));
      await page.route('**/api/lobby', r => r.fulfill({ json: { rooms: live ? [room] : [] } }));
      await openPage(page, '/');
      await expect(page.locator('#lockup')).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.getElementById('lockup').style.getPropertyValue('--lock-w'))).not.toBe('');
      // (Before the page is scrolled the LIVE button is there, but folded up to nothing.)
      const look = () => page.evaluate(() => {
        const box = s => { const e = document.querySelector(s), r = e && e.getBoundingClientRect(); return r && r.width > 4 ? r : null; };
        const chip = box('#playerChip'), logo = box('#lockup'), left = [chip, box('#trophyLink'), box('#liveDock')].filter(Boolean), right = box('.ah-waffle');
        const apart = left.every((b, i) => !i || b.left >= left[i - 1].right);
        return { chip: [Math.round(chip.width), Math.round(chip.height)], trophy: !!box('#trophyLink'), live: !!box('#liveDock'), apart, wide: logo.width > 40,
          clear: logo.left >= left.at(-1).right + 6 && logo.right <= right.left - 6, middle: Math.abs((logo.left + logo.right) / 2 - innerWidth / 2) < 2, page: document.documentElement.scrollWidth };
      });
      const good = { chip: [36, 36], apart: true, wide: true, clear: true, middle: true, page: width };
      await expect.poll(look).toMatchObject({ ...good, trophy: true });
      await page.evaluate(() => scrollTo(0, 700));
      await expect(page.locator('.top-bar')).toHaveClass(/docked/);
      // The LIVE button takes the trophy's place while it's there.
      await expect.poll(look).toMatchObject({ ...good, trophy: !live, live });
      await page.evaluate(() => scrollTo(0, 0));
      await expect.poll(look).toMatchObject({ ...good, trophy: true });
    });
  }
}
