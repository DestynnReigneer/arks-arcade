'use strict';

// Announce a new game, on the admin page's Arcade tab: the card asks where it goes and only sends it after a second
// press, and the admin is told in plain words when nothing was sent. (Who hears about it is in test/announce.test.js.)

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

const ID = `http://127.0.0.1:${Number(process.env.BROWSER_TEST_PORT || 3101) + 1}`;

// Every test here uses the one pretend sign-in service, so they take turns.
test.describe.configure({ mode: 'serial' });

async function openAdmin(page) {
  await quietFonts(page);
  expect((await page.request.post('/api/admin/login', { data: { password: 'browser-test-admin' } })).ok()).toBe(true);
  await openPage(page, '/admin.html');
}
const box = page => page.locator('#announceBox');
const card = page => page.getByRole('dialog', { name: /^Announce / });
const sent = async page => (await (await page.request.get(`${ID}/test/news`)).json()).length;
// Each size announces games of its own, because one that was announced isn't sent again.
const own = info => (info.project.name === 'phone' ? ['sharks', 'Space Sharks', 'snake'] : ['towers', 'Tower Defense', 'dino']);

test('nothing is sent until the second press, and then the admin hears where it went', async ({ page }, info) => {
  const [id, name] = own(info);
  await openAdmin(page);
  await expect(box(page)).toBeVisible();
  const before = await sent(page);
  await box(page).getByRole('button', { name: 'Announce', exact: true }).click();
  await expect(page.locator('#announceMsg')).toHaveText('Choose a game first.');
  await page.locator('#announceGame').selectOption(id);
  await box(page).getByRole('button', { name: 'Announce', exact: true }).click();
  const c = card(page);
  await expect(c).toContainText(`${name} just landed in the Arcade. Come try it!`);
  await expect(c).toContainText('You can\'t take it back once it\'s sent.');
  await expect(c.getByRole('radio', { name: 'Both' })).toHaveAttribute('aria-checked', 'true');
  // Cancel has the focus, so a stray Enter sends nothing.
  await expect(c.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(c).toHaveCount(0);
  expect(await sent(page)).toBe(before);
  // What was chosen is still there.
  await box(page).getByRole('button', { name: 'Announce', exact: true }).click();
  await c.getByRole('radio', { name: 'Discord' }).click();
  await expect(c).toContainText('No device makes a sound, but it\'s still in the list of notifications.');
  // Everything on the card is on the screen, nothing runs off the side.
  const fits = await c.evaluate(el => { const r = el.getBoundingClientRect(); const go = [...el.querySelectorAll('button')].pop().getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && go.bottom <= innerHeight && el.scrollWidth <= el.clientWidth; });
  expect(fits).toBe(true);
  await c.getByRole('radio', { name: 'Both' }).click();
  await c.getByRole('button', { name: 'Announce' }).click();
  await expect(page.locator('#announceMsg')).toHaveText('Announced! It\'s on its way to devices and Discord.');
  await expect(c).toHaveCount(0);
  expect(await sent(page)).toBe(before + 1);
  // Again: the admin is told it didn't go out.
  await page.locator('#announceGame').selectOption(id);
  await box(page).getByRole('button', { name: 'Announce', exact: true }).click();
  await c.getByRole('button', { name: 'Announce' }).click();
  await expect(page.locator('#announceMsg')).toHaveText(`Nothing was sent. ${name} was already announced in the last 30 days.`);
});

test('something new in a game goes out in the admin\'s own words', async ({ page }, info) => {
  const [, , id] = own(info);
  await openAdmin(page);
  await page.locator('#announceGame').selectOption(id);
  await expect(page.locator('#announceText')).toBeHidden();
  await box(page).getByRole('radio', { name: 'Something in it' }).click();
  await box(page).getByRole('button', { name: 'Announce', exact: true }).click();
  await expect(page.locator('#announceMsg')).toHaveText('Write what\'s new first.');
  await page.locator('#announceText').fill('There\'s a new level.');
  await box(page).getByRole('button', { name: 'Announce', exact: true }).click();
  await expect(card(page)).toContainText('There\'s a new level.');
  await card(page).getByRole('radio', { name: 'Devices' }).click();
  await card(page).getByRole('button', { name: 'Announce' }).click();
  await expect(page.locator('#announceMsg')).toHaveText('Announced! It\'s on its way to devices.');
  await expect(page.locator('#announceText')).toBeHidden();
});

test('a game not everyone can open starts on devices, and so does one nobody could check', async ({ page }) => {
  let unknown = false;
  await page.route('**/api/admin/announce/sharks', route => route.fulfill({ json: { everyone: false, unknown } }));
  await openAdmin(page);
  await page.locator('#announceGame').selectOption('sharks');
  await box(page).getByRole('button', { name: 'Announce', exact: true }).click();
  await expect(card(page).getByRole('radio', { name: 'Devices' })).toHaveAttribute('aria-checked', 'true');
  await expect(card(page)).toContainText('Not everyone can open Space Sharks, and anyone in the Discord channel can read what\'s posted there.');
  unknown = true;
  await page.keyboard.press('Escape');
  await box(page).getByRole('button', { name: 'Announce', exact: true }).click();
  await expect(card(page).getByRole('radio', { name: 'Devices' })).toHaveAttribute('aria-checked', 'true');
  await expect(card(page)).toContainText('I couldn\'t check who can open Space Sharks, and anyone in the Discord channel can read what\'s posted there.');
});

test('an older ARKS ID, one that\'s away, and none at all', async ({ page }) => {
  let answer = { on: true, ready: false, message: 'ARKS ID needs its update first. After that, you can announce new games from here.', games: [] };
  await page.route('**/api/admin/announce', route => route.fulfill({ json: answer }));
  await openAdmin(page);
  await expect(page.locator('#announceMsg')).toHaveText(answer.message);
  await expect(page.locator('#announceForm')).toBeHidden();
  // It's back: Try again brings the form.
  await page.unroute('**/api/admin/announce');
  await box(page).getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#announceForm')).toBeVisible();
  await expect(page.locator('#announceMsg')).toHaveText('');
  answer = { on: false };
  await page.route('**/api/admin/announce', route => route.fulfill({ json: answer }));
  const asked = page.waitForResponse(r => new URL(r.url()).pathname === '/api/admin/announce');
  await page.reload();
  await asked;
  await expect(page.locator('#postBtn')).toBeVisible();
  await expect(box(page)).toBeHidden();
});

test('an answer that never came is said on the card, and it can be pressed again', async ({ page }) => {
  await openAdmin(page);
  await page.route('**/api/admin/announce', route => (route.request().method() === 'POST'
    ? route.fulfill({ status: 503, json: { error: 'ARKS ID can\'t be reached right now, so nothing was sent. Try again in a few minutes.' } }) : route.continue()));
  await page.locator('#announceGame').selectOption('chess');
  await box(page).getByRole('button', { name: 'Announce', exact: true }).click();
  await card(page).getByRole('button', { name: 'Announce' }).click();
  await expect(card(page).getByRole('alert')).toContainText('nothing was sent');
  await expect(card(page).getByRole('button', { name: 'Announce' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
});
