'use strict';

// Remove Player, with a reason: the host's card (a reason and a note are needed),
// the card the removed player gets, their chat log, and the host's own list.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage, nextStep } = require('./helpers');

// KICK_SHOTS=<folder> keeps pictures of the cards.
const shot = async (page, name) => {
  if (process.env.KICK_SHOTS) await page.screenshot({ path: path.join(process.env.KICK_SHOTS, `${test.info().project.name}-${name}.png`) });
};

async function asGuest(page, where) {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, where);
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  const close = page.locator('.tut-x');
  if (await close.isVisible().catch(() => false)) await close.click();
  return problems;
}

test('Uh-Oh: Part Deux: the host removes a player with a reason, and the player is told why', async ({ browser }) => {
  const ctxs = await Promise.all([browser.newContext(), browser.newContext()]);
  const [host, joiner] = await Promise.all(ctxs.map(c => c.newPage()));
  const who = test.info().project.name === 'phone' ? 'Dana' : 'Dana2';

  const hostProblems = await asGuest(host, '/partdeux.html');
  await host.locator('#modeSeg [data-mode="host"]').click();
  await host.locator('#hostName').fill(who);
  await nextStep(host);
  await host.locator('#goBtn').click();
  await expect(host.locator('#lobby')).toBeVisible();

  const joinProblems = await asGuest(joiner, '/partdeux.html');
  await joiner.locator('#modeSeg [data-mode="join"]').click();
  await joiner.locator('#joinSetup .lb-row', { hasText: `${who}'s lobby` }).click();
  await joiner.locator('.pl-details [data-name]').fill('Sam');
  await joiner.locator('.pl-details [data-join]').click();
  await expect(joiner.locator('#lobby')).toBeVisible();
  await joiner.locator('.lb-chat input, .lb-chat textarea').first().fill('this game stinks');
  await joiner.locator('.lb-chat input, .lb-chat textarea').first().press('Enter');
  await expect(host.locator('#lobby')).toContainText('this game stinks');

  // The host's card: nothing goes without a reason and a note.
  await host.getByRole('button', { name: 'Remove Player' }).click();
  const card = host.getByRole('dialog', { name: 'Remove Sam?' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Sam can join again.');
  await expect(card).toContainText('The admin gets the lobby\'s chat log with this. Sam can see the chat log and your screenshot, but not your note.');
  await card.getByRole('button', { name: 'Remove Sam' }).click();
  await expect(card).toContainText('Choose a reason first.');
  await card.getByRole('radio', { name: 'Other' }).click();
  await expect(card.getByLabel('What happened?')).toBeVisible();
  await card.getByRole('button', { name: 'Remove Sam' }).click();
  await expect(card).toContainText('Say what happened first.');
  await card.getByRole('radio', { name: 'Swearing' }).click();
  await expect(card.getByLabel('What happened?')).toBeHidden();
  await card.getByRole('button', { name: 'Remove Sam' }).click();
  await expect(card).toContainText('Add a note for the admin first.');
  await shot(host, 'host-card');
  // Keys typed in the card stay in the card, and Cancel removes nobody.
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toBeHidden();
  await expect(host.locator('#lobbyPlayers')).toContainText('Sam');

  await host.getByRole('button', { name: 'Remove Player' }).click();
  await card.getByRole('radio', { name: 'Swearing' }).click();
  await card.getByLabel('Add a note for the admin').fill('kept swearing at everyone');
  await card.getByRole('button', { name: 'Remove Sam' }).click();
  await expect(card).toBeHidden();
  await expect(host.locator('#lobbyPlayers')).not.toContainText('Sam');

  // The removed player's card, and the chat log behind it.
  const told = joiner.getByRole('dialog', { name: `${who} removed you from the lobby for swearing.` });
  await expect(told).toBeVisible();
  await expect(told).toContainText('You can join again.');
  await expect(told.getByRole('button', { name: 'See the screenshot' })).toHaveCount(0);
  await shot(joiner, 'removed-card');
  await told.getByRole('button', { name: 'See the chat log' }).click();
  const log = joiner.getByRole('dialog', { name: 'Chat log', exact: true });
  await expect(log).toContainText('The Uh-Oh: Part Deux lobby,');
  await expect(log).toContainText('Sam: this game stinks');
  await expect(log).toContainText(`${who} removed Sam for swearing.`);
  await expect(log).not.toContainText('kept swearing at everyone');
  // Close stays at the bottom of the card, and the log opens at its last line, the removal.
  await expect(log.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });
  await expect(log.getByText(`${who} removed Sam for swearing.`)).toBeInViewport();
  await shot(joiner, 'chat-log');
  await log.getByRole('button', { name: 'Close' }).click();
  await told.getByRole('button', { name: 'OK' }).click();
  await expect(told).toBeHidden();
  await expect(joiner.locator('#setup')).toBeVisible();
  // Shown once: a reload doesn't bring it back.
  await joiner.reload();
  await expect(joiner.locator('.arm-card')).toHaveCount(0);

  // The host's own list.
  await host.evaluate(() => ArcadeRemoval.hosted());
  const mine = host.getByRole('dialog', { name: 'Players you removed' });
  await expect(mine).toContainText('You removed Sam from the Uh-Oh: Part Deux lobby.');
  await expect(mine).toContainText('For swearing.');
  await shot(host, 'players-you-removed');

  expect(hostProblems, 'host page problems').toEqual([]);
  expect(joinProblems, 'joiner page problems').toEqual([]);
  await Promise.all(ctxs.map(c => c.close()));
});

// The host's card at every size a person holds: the red line and the buttons stay in reach while the rest
// scrolls, a bad file's red line shows where the person is looking, and a double tap opens one card.
// [width, height, how much of the bottom Chrome's row of tabs covers]
const SIZES = [[390, 844, 0], [412, 640, 56], [320, 568, 0], [844, 390, 0], [740, 360, 0], [768, 1024, 0], [1366, 768, 0]];
test('the host\'s card fits every size: buttons in reach, the red line in sight, one card for two taps', async ({ browser }) => {
  test.skip(test.info().project.name !== 'phone', 'the sizes are set here, so one project is enough');
  test.slow();
  const ctxs = await Promise.all([browser.newContext(), browser.newContext()]);
  const [host, joiner] = await Promise.all(ctxs.map(c => c.newPage()));
  await asGuest(host, '/partdeux.html');
  await host.locator('#modeSeg [data-mode="host"]').click();
  await host.locator('#hostName').fill('Fitz');
  await nextStep(host);
  await host.locator('#goBtn').click();
  await expect(host.locator('#lobby')).toBeVisible();
  await asGuest(joiner, '/partdeux.html');
  await joiner.locator('#modeSeg [data-mode="join"]').click();
  await joiner.locator('#joinSetup .lb-row', { hasText: 'Fitz\'s lobby' }).click();
  await joiner.locator('.pl-details [data-name]').fill('Sam');
  await joiner.locator('.pl-details [data-join]').click();
  await expect(host.getByRole('button', { name: 'Remove Player' })).toBeVisible();

  for (const [w, h, tabs] of SIZES) {
    const at = `${w}x${h}${tabs ? ' with the tab row' : ''}`;
    await host.setViewportSize({ width: w, height: h });
    await host.waitForTimeout(250);   // the arcade measures the new size first
    const seen = h - tabs;
    // (The arcade works out what Chrome's row of tabs covers by itself on a real phone; here it's told.)
    await host.evaluate(px => {
      let st = document.getElementById('testAppH');
      if (!st) { st = document.createElement('style'); st.id = 'testAppH'; document.head.append(st); }
      st.textContent = `html{--app-h:${px}px !important}`;
    }, seen);
    // Mute and Remove Player are big enough for a finger, with room between them.
    const sizes = await host.evaluate(() => [...document.querySelectorAll('#lobbyPlayers .lb-mute')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.height), Math.round(r.left), Math.round(r.right), Math.round(r.top)]; }));
    expect(sizes.length, at).toBe(2);
    for (const sz of sizes) expect(sz[0], `${at}: a button's height`).toBeGreaterThanOrEqual(36);
    if (sizes[0][3] === sizes[1][3]) expect(sizes[1][1] - sizes[0][2], `${at}: the gap between Mute and Remove Player`).toBeGreaterThanOrEqual(8);

    // Two taps at once: one card.
    await host.evaluate(() => { const b = [...document.querySelectorAll('#lobbyPlayers .lb-mute')].find(x => x.textContent === 'Remove Player'); b.click(); b.click(); });
    const card = host.getByRole('dialog', { name: 'Remove Sam?' });
    await expect(card).toBeVisible();
    await expect(host.locator('.arm-back')).toHaveCount(1);

    // The buttons are on the screen, above anything that covers its bottom, and a tap there reaches them.
    const reach = async name => host.evaluate(([label, bottom]) => {
      const b = [...document.querySelectorAll('.arm-card button')].find(x => x.textContent === label);
      const r = b.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), limit: bottom, hit: top === b };
    }, [name, seen]);
    for (const name of ['Remove Sam', 'Cancel']) {
      const r = await reach(name);
      expect(r.top, `${at}: ${name} starts on the screen`).toBeGreaterThanOrEqual(0);
      expect(r.bottom, `${at}: ${name} ends above the bottom`).toBeLessThanOrEqual(r.limit);
      expect(r.hit, `${at}: a tap on ${name} reaches it`).toBe(true);
    }
    // Every reason is there, none hidden, and the list can be scrolled to each one.
    await expect(card.getByRole('radio')).toHaveCount(11);
    await card.getByRole('radio', { name: 'Other' }).scrollIntoViewIfNeeded();
    await expect(card.getByRole('radio', { name: 'Other' })).toBeInViewport();

    // A file that isn't a picture: the red line shows without scrolling, wherever the card was scrolled to.
    await card.locator('input[type=file]').setInputFiles({ name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('not a picture at all') });
    const err = card.locator('.arm-err');
    await expect(err, at).toHaveText('That picture couldn\'t be read. Try another one.');
    await expect(err, at).toBeInViewport({ ratio: 1 });
    const eb = await err.boundingBox();
    expect(eb.y + eb.height, `${at}: the red line ends above the bottom`).toBeLessThanOrEqual(seen);

    await shot(host, `card-${w}x${h}`);
    // The arrows move through the reasons, which are one Tab stop.
    await card.getByRole('radio', { name: 'Being rude' }).focus();
    await host.keyboard.press('ArrowDown');
    await expect(card.getByRole('radio', { name: 'Swearing' })).toHaveAttribute('aria-checked', 'true');
    await expect(card.getByRole('radio', { name: 'Swearing' })).toBeFocused();
    await host.keyboard.press('ArrowUp');
    await host.keyboard.press('ArrowUp');
    await expect(card.getByRole('radio', { name: 'Other' })).toHaveAttribute('aria-checked', 'true');
    expect(await card.locator('[role=radio][tabindex="0"]').count(), `${at}: one Tab stop`).toBe(1);

    await card.getByRole('button', { name: 'Cancel' }).click();
    await expect(host.locator('.arm-back')).toHaveCount(0);
  }
  await Promise.all(ctxs.map(c => c.close()));
});
