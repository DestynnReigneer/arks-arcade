'use strict';

// A guest's hidden id (ArcadeProfile.guestId(), public/profile.js) is kept in the browser,
// so the same guest is the same row on a daily board after a reload. An arcade opened by its
// plain-http address has no crypto.randomUUID (browsers only offer it on https and
// localhost), and the tests run on localhost, so the test takes it away to check that case.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

for (const [label, plainHttp] of [['on https or localhost', false], ['on a plain-http address (no randomUUID)', true]]) {
  test(`a guest keeps the same hidden id after a reload, ${label}`, async ({ page }) => {
    if (plainHttp) await page.addInitScript(() => { try { delete Crypto.prototype.randomUUID; } catch { /* already gone */ } });
    await quietFonts(page);
    await openPage(page, '/sudoku.html');
    const first = await page.evaluate(() => ArcadeProfile.guestId());
    expect(first).toMatch(/^[A-Za-z0-9]{16,40}$/);
    if (plainHttp) expect(await page.evaluate(() => typeof crypto.randomUUID)).toBe('undefined');
    await page.reload();
    expect(await page.evaluate(() => ArcadeProfile.guestId())).toBe(first);
    expect(await page.evaluate(() => localStorage.getItem('arcade.guestId'))).toBe(first);
  });
}
