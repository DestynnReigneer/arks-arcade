'use strict';

// The line at the bottom of the admin page that says how the nightly backups
// are going (kit/backup.js). The answers are made up here; the real ones are
// in test/backup.test.js.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

const HOUR = 3600000;
const none = { at: null, bytes: null, count: 0, late: false, error: null, copiedAt: null, copyLate: false };
const states = {
  good: { ...none, at: Date.now() - 10 * 24 * HOUR, bytes: 2240512, count: 14 },
  first: none,
  late: { ...none, at: Date.now() - 3 * 24 * HOUR, bytes: 2240512, count: 14, late: true, error: 'The latest try didn\'t work: there isn\'t enough free space on the disk.' },
  none: { ...none, late: true, error: 'The latest try didn\'t work: the app isn\'t allowed to write in its data folder (EACCES: permission denied, mkdir \'/app/data/backups\').' },
  copy: { ...none, at: Date.now(), bytes: 2240512, count: 14, copiedAt: Date.now() - 3 * 24 * HOUR, copyLate: true }
};

test('the admin page says when the last backup was made, in red when something is wrong', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await quietFonts(page);
  expect((await page.request.post('/api/admin/login', { data: { password: 'browser-test-admin' } })).ok()).toBe(true);
  let now = 'good';
  await page.route('**/api/admin/backup', r => r.fulfill({ json: states[now] }));
  const line = page.locator('#backupLine');
  for (const [name, says, red] of [
    ['good', /^Last backup: \w{3} \d+, \d{4} at \d\d:\d\d \(2\.2 MB\)\.$/, false],
    ['first', /^The first backup is made about a minute after the arcade starts\. Reload this page to see it\.$/, false],
    ['late', /more than two days ago\. The latest try didn't work: there isn't enough free space on the disk\. The arcade tries again every hour\.$/, true],
    ['copy', /^Last backup: today at .* Last copied off this server: .* so check the script on your server that copies the backups\.$/, true],
    ['none', /^There's no backup yet, and there should be one by now\. The latest try didn't work: .* tries again every hour\.$/, true]
  ]) {
    now = name;
    await openPage(page, '/admin.html');
    await expect(line).toHaveText(says);
    if (red) await expect(line).toHaveClass(/late/); else await expect(line).not.toHaveClass(/late/);
    // Something wrong is at the top of the page; otherwise it's under the version.
    if (red) await expect(line).toBeInViewport(); else expect(await line.evaluate(l => l.previousElementSibling.id)).toBe('versionLine');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.SHOTS) { await line.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); }
  }
});
