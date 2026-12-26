'use strict';

// ARKS Train Station's cars on the admin page: a car's 8-Bit character, a picture in its place, and what's typed but not
// saved yet staying there while a picture is added or taken away.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

test('a new picture for one car keeps what was typed and chosen for the others', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone', 'one arcade, so one size at a time');
  await quietFonts(page);
  expect((await page.request.post('/api/admin/login', { data: { password: 'browser-test-admin' } })).ok()).toBe(true);
  await openPage(page, '/admin.html');
  await page.locator('#tabGames').click();
  const row = n => page.locator('#trainCars > div').nth(n - 1);
  const saved = async () => (await (await page.request.get('/api/train-cars')).json()).cars;
  const before = await saved();
  await expect(row(1).locator('.train-pic svg')).toBeVisible();
  await row(1).locator('.train-name').fill('Tester');
  await row(1).locator('.train-kind').selectOption('hard');
  await row(1).locator('.train-character').selectOption({ label: 'Alley Cat' });
  await row(2).locator('.train-character').selectOption({ label: 'Penguin' });
  const stays = async () => {
    await expect(row(1).locator('.train-name')).toHaveValue('Tester');
    await expect(row(1).locator('.train-kind')).toHaveValue('hard');
    await expect(row(1).locator('.train-character')).toHaveValue('bit:4');
    await expect(row(2).locator('.train-character')).toHaveValue('bit:19');
  };
  const png = await row(1).screenshot();      // (any picture does)
  await row(2).locator('input[type=file]').setInputFiles({ name: 'car.png', mimeType: 'image/png', buffer: png });
  await expect(row(2).getByRole('button', { name: 'Remove picture' })).toBeVisible();
  await expect(row(2).locator('.train-character')).toBeHidden();
  // It says so in that car's own row, where the admin is looking.
  await expect(row(2).getByRole('status')).toHaveText('The picture is saved. You\'ll see it when the next train game starts.');
  await expect(page.locator('#trainCars').getByRole('status').filter({ hasText: /./ })).toHaveCount(1);
  if (process.env.LOBBY_SHOTS) await row(2).evaluate(n => n.scrollIntoView({ block: 'center' })), await page.screenshot({ path: path.join(process.env.LOBBY_SHOTS, 'admin-car-390.png') });
  await stays();
  // A file that isn't a picture is answered in the row it was added to as well.
  await row(5).locator('input[type=file]').setInputFiles({ name: 'car.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  await expect(row(5).getByRole('status')).toHaveText('That file isn\'t a picture. Try a JPG or PNG.');
  await stays();
  await row(2).getByRole('button', { name: 'Remove picture' }).click();
  await expect(row(2).locator('.train-character')).toBeVisible();
  await stays();
  expect((await saved()).map(c => [c.name, c.character]), 'nothing but the picture was saved').toEqual(before.map(c => [c.name, c.character]));
});
