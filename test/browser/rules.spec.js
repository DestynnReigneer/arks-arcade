'use strict';

// The browser tests fail when a page does something the arcade's own security rules block (watchRules in helpers.js).
// Both ways a test opens a page are watched. These two tests are meant to fail, and say so: if one passes, nothing is
// watching anymore.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

// A picture from memory, which the rules don't let a page show.
const breakRule = page => page.evaluate(() => new Promise(done => {
  document.addEventListener('securitypolicyviolation', () => setTimeout(done, 200));
  const img = new Image();
  img.src = URL.createObjectURL(new Blob(['x'], { type: 'image/png' }));
  document.body.append(img);
}));

test('a page that does something its rules block fails the test, when it was opened with openPage', async ({ page }) => {
  test.fail();
  await openPage(page, '/trophies.html');
  await breakRule(page);
});

test('...and when only quietFonts was used', async ({ page }) => {
  test.fail();
  await quietFonts(page);
  await page.goto('/trophies.html');
  await expect(page.locator('body')).toBeVisible();
  await breakRule(page);
});
