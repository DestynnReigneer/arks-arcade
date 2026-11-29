'use strict';

// An arcade without ARKS ID has no profiles (the maintainer, 2026-11-28): everyone
// plays as a guest. The browser tests' server runs with ARKS ID, so these answer
// the page's "is ARKS ID on?" question with no, the way an arcade without it does.

const { test, expect } = require('@playwright/test');
const { quietFonts, chooser } = require('./helpers');

async function withoutArksId(page, stored) {
  await quietFonts(page);
  await page.route('**/api/arksid/me*', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ on: false }) }));
  if (stored) await page.addInitScript(p => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('arcade.profile', JSON.stringify(p)); } }, stored);
}

test('a profile picked before turns into a guest with the same name and avatar', async ({ page }) => {
  test.skip(test.info().project.name !== 'laptop', 'once is enough');
  await withoutArksId(page, { id: '0ldpr0f11e000001', name: 'Kim', avatar: 'shiba:2', token: '0ldpr0f11e000001.abc', boardShow: 'name', initials: 'KIM' });
  await page.goto('/');
  await page.evaluate(() => ArcadeProfile.arksId().ready);
  expect(await page.evaluate(() => ArcadeProfile.get())).toEqual({ guest: true, name: 'Kim', avatar: 'shiba:2' });
  expect(await page.evaluate(() => ArcadeProfile.token())).toBeNull();
  // Someone is playing (the guest), so the home page doesn't ask.
  await expect(chooser(page)).toBeHidden();

  // Who's playing? goes straight to the guest card, with the name kept: no
  // list of profiles, no New profile, no My profile.
  await page.evaluate(() => { ArcadeProfile.open(); });
  await expect(chooser(page).getByRole('heading', { name: 'Playing as a guest' })).toBeVisible();
  await expect(chooser(page).locator('input[placeholder="Your name (optional)"]')).toHaveValue('Kim');
  await expect(chooser(page).locator('.apf-tile, [data-new], [data-manage], [data-myfb]')).toHaveCount(0);
  // Back closes the card, since there's no list to go back to.
  await chooser(page).getByRole('button', { name: 'Back' }).click();
  await expect(chooser(page)).toBeHidden();
  expect(await page.evaluate(() => ArcadeProfile.get().name)).toBe('Kim');
});

test('a first visit goes straight to the guest card, with nothing to go back to', async ({ page }) => {
  test.skip(test.info().project.name !== 'laptop', 'once is enough');
  await withoutArksId(page, null);
  await page.goto('/');
  const card = chooser(page);
  await expect(card.getByRole('heading', { name: 'Playing as a guest' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Back' })).toHaveCount(0);
  await card.locator('input[placeholder="Your name (optional)"]').fill('Robin');
  await card.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(card).toBeHidden();
  expect(await page.evaluate(() => ArcadeProfile.get())).toMatchObject({ guest: true, name: 'Robin' });
});
