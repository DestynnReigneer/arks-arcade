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
    await expect(err, at).toHaveText('That screenshot couldn\'t be read. Try another one.');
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

// Up to five screenshots with a removal, everyone who may see them sees them all, and the admin's cleanout.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const png = name => ({ name, mimeType: 'image/png', buffer: PNG });
test('several screenshots go with a removal, and the admin can delete one, or the removal', async ({ browser }) => {
  test.slow();
  const who = test.info().project.name === 'phone' ? 'Shay' : 'Shay2';
  const r5 = async (page, name) => {
    if (process.env.KICK_SHOTS) await page.screenshot({ path: path.join(process.env.KICK_SHOTS, 'r5', `${test.info().project.name}-${name}.png`) });
  };
  const ctxs = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext()]);
  const [host, joiner, admin] = await Promise.all(ctxs.map(c => c.newPage()));
  await asGuest(host, '/partdeux.html');
  await host.locator('#modeSeg [data-mode="host"]').click();
  await host.locator('#hostName').fill(who);
  await nextStep(host);
  await host.locator('#goBtn').click();
  await expect(host.locator('#lobby')).toBeVisible();
  await asGuest(joiner, '/partdeux.html');
  await joiner.locator('#modeSeg [data-mode="join"]').click();
  await joiner.locator('#joinSetup .lb-row', { hasText: `${who}'s lobby` }).click();
  await joiner.locator('.pl-details [data-name]').fill('Sam');
  await joiner.locator('.pl-details [data-join]').click();
  await expect(joiner.locator('#lobby')).toBeVisible();

  // The host's card: the first with Add a screenshot, more with the +, each with its own ✕, five at most.
  await host.getByRole('button', { name: 'Remove Player' }).click();
  const card = host.getByRole('dialog', { name: 'Remove Sam?' });
  const file = card.locator('input[type=file]');
  const plus = card.getByRole('button', { name: 'Add another screenshot' });
  await expect(plus).toBeHidden();
  await file.setInputFiles(png('one.png'));
  await expect(card.locator('.arm-thumb')).toHaveCount(1);
  await expect(card.getByRole('button', { name: '📷 Add a screenshot' })).toBeHidden();
  await expect(plus).toBeVisible();
  await expect(plus).toHaveText('+');
  await file.setInputFiles([png('two.png'), png('three.png'), png('four.png'), png('five.png'), png('six.png')]);
  await expect(card.locator('.arm-thumb'), 'five at most').toHaveCount(5);
  await expect(plus, 'the + goes at five').toBeHidden();
  // Six were picked at once: the card says why one didn't go in.
  await expect(card.locator('.arm-err')).toHaveText('Up to 5 screenshots go with one removal.');
  await expect(card).toContainText('Sam can see the chat log and your screenshots, but not your note.');
  // Five on the narrowest phone: every ✕ is a finger's size and none sits on a neighbor.
  const size = host.viewportSize();
  await host.setViewportSize({ width: 360, height: 740 });
  const boxes = await card.locator('.arm-thumb').evaluateAll(list => list.map(t => {
    const i = t.querySelector('img').getBoundingClientRect(), x = t.querySelector('button').getBoundingClientRect();
    return { img: [i.left, i.top, i.right, i.bottom], x: [x.left, x.top, x.right, x.bottom] };
  }));
  const over = (a, b) => a[0] < b[2] - 0.5 && b[0] < a[2] - 0.5 && a[1] < b[3] - 0.5 && b[1] < a[3] - 0.5;
  for (const [n, b] of boxes.entries()) {
    expect(b.x[3] - b.x[1], `✕ ${n + 1} is at least 36 tall`).toBeGreaterThanOrEqual(36);
    expect(b.x[2] - b.x[0], `✕ ${n + 1} is at least 36 wide`).toBeGreaterThanOrEqual(36);
    expect(Math.abs((b.img[2] - b.img[0]) - (b.img[3] - b.img[1])), `thumbnail ${n + 1} is a square`).toBeLessThan(1.5);
    for (const [m, o] of boxes.entries()) {
      if (m === n) continue;
      expect(over(b.x, o.x) || over(b.x, o.img), `✕ ${n + 1} sits on screenshot ${m + 1}`).toBe(false);
    }
  }
  expect(await host.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'nothing runs off the side').toBe(true);
  await host.setViewportSize(size);
  await card.getByRole('button', { name: 'Take screenshot 2 off' }).click();
  await card.getByRole('button', { name: 'Take screenshot 4 off' }).click();
  await expect(card.locator('.arm-thumb')).toHaveCount(3);
  await expect(plus).toBeVisible();
  await card.getByRole('radio', { name: 'Swearing' }).click();
  await card.getByLabel('Add a note for the admin').fill('three screenshots of it');
  await r5(host, 'host-card-three-screenshots');
  await card.getByRole('button', { name: 'Remove Sam' }).click();
  await expect(card).toBeHidden();

  // The removed player sees all three, one under the other, with Close in reach.
  const told = joiner.getByRole('dialog', { name: `${who} removed you from the lobby for swearing.` });
  await told.getByRole('button', { name: 'See the screenshots' }).click();
  // The card's heading says how many there are.
  const viewer = joiner.getByRole('dialog', { name: 'Screenshots (3)' });
  await expect(viewer.getByRole('heading', { name: 'Screenshots (3)' })).toBeVisible();
  await expect(viewer.locator('img.arm-pic')).toHaveCount(3);
  await expect.poll(() => viewer.locator('img.arm-pic').evaluateAll(list => list.every(i => i.complete && i.naturalWidth > 0))).toBe(true);
  await expect(viewer.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });
  await expect(viewer.getByRole('button', { name: 'Delete this screenshot' })).toHaveCount(0);
  await r5(joiner, 'viewer-three-screenshots');
  await viewer.getByRole('button', { name: 'Close' }).click();
  await told.getByRole('button', { name: 'OK' }).click();

  // The admin page: how much room they take, and the cleanout. Each asks first, with Cancel in focus.
  expect((await admin.request.post('/api/admin/login', { data: { password: 'browser-test-admin' } })).ok()).toBe(true);
  await quietFonts(admin);
  await openPage(admin, '/admin.html');
  const section = admin.locator('#removals');
  await expect(section).toContainText(/Screenshots: [\d.]+ MB of 200 MB/);
  const row = section.locator('.arm-log > div', { hasText: `${who} removed Sam` });
  await expect(row.getByRole('button', { name: 'See the screenshots' })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Delete this removal' })).toBeVisible();
  // The delete buttons look like what they are, and Delete this removal has a row of its own.
  for (const b of [row.getByRole('button', { name: 'Delete this removal' }), section.getByRole('button', { name: 'Delete all screenshots' }), section.getByRole('button', { name: 'Delete all removals' })]) {
    await expect(b).toHaveClass(/danger/);
  }
  const chatBox = await row.getByRole('button', { name: 'See the chat log' }).boundingBox();
  const delBox = await row.getByRole('button', { name: 'Delete this removal' }).boundingBox();
  expect(delBox.y, 'Delete this removal sits under the other buttons, with a gap').toBeGreaterThanOrEqual(chatBox.y + chatBox.height + 8);
  await section.scrollIntoViewIfNeeded();
  await r5(admin, 'admin-delete-buttons');
  const ask = async (button, title, text, name) => {
    await button.click();
    const q = admin.getByRole('dialog', { name: title });
    await expect(q).toContainText(text);
    await expect(q.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await r5(admin, name);
    return q;
  };
  let q = await ask(section.getByRole('button', { name: 'Delete all screenshots' }), 'Delete all screenshots?', 'Every removal stays in the log, without its screenshots. This can\'t be undone.', 'confirm-all-screenshots');
  await q.getByRole('button', { name: 'Cancel' }).click();
  q = await ask(section.getByRole('button', { name: 'Delete all removals' }), 'Delete all removals?', 'Every removal goes, with its screenshots and chat log.', 'confirm-all-removals');
  await expect(q).toContainText('This can\'t be undone.');
  await q.getByRole('button', { name: 'Cancel' }).click();
  await expect(row, 'Cancel deletes nothing').toBeVisible();

  // One screenshot: the removal stays, with the other two.
  await row.getByRole('button', { name: 'See the screenshots' }).click();
  const adminView = admin.getByRole('dialog', { name: /^Screenshots \(\d\)$/ });
  await expect(adminView.getByRole('button', { name: 'Delete this screenshot' })).toHaveCount(3);
  await r5(admin, 'admin-viewer');
  q = await ask(adminView.getByRole('button', { name: 'Delete this screenshot' }).first(), 'Delete this screenshot?', 'The removal stays in the log. This can\'t be undone.', 'confirm-one-screenshot');
  await q.getByRole('button', { name: 'Delete it' }).click();
  // The card stays open, counts again, and the focus is on the next screenshot's button.
  await expect(adminView.locator('img.arm-pic')).toHaveCount(2);
  await expect(adminView.getByRole('heading', { name: 'Screenshots (2)' })).toBeVisible();
  await expect(adminView.getByRole('button', { name: 'Delete this screenshot' }).first()).toBeFocused();
  await adminView.getByRole('button', { name: 'Close' }).click();
  await row.getByRole('button', { name: 'See the screenshots' }).click();
  await expect(adminView.locator('img.arm-pic'), 'and it is gone for good').toHaveCount(2);
  await adminView.getByRole('button', { name: 'Close' }).click();

  // The removal: it goes from the log, and from the host's own list.
  q = await ask(row.getByRole('button', { name: 'Delete this removal' }), 'Delete this removal?', `Its screenshots and chat log go too. ${who} and Sam won't be able to open it anymore. This can't be undone.`, 'confirm-one-removal');
  await q.getByRole('button', { name: 'Delete it' }).click();
  await expect(row).toHaveCount(0);
  await host.evaluate(() => { ArcadeRemoval.hosted(); });
  await expect(host.getByRole('dialog', { name: 'Players you removed' })).toContainText('You haven\'t removed anyone.');
  await Promise.all(ctxs.map(c => c.close()));
});

// The word games' lobbies: the same card, and the same chat while everyone waits. Each one's own ids for the same steps.
const WORD_GAMES = [
  { title: 'Rambler', page: '/rambler.html', host: '#modeList .no-tv[data-mode="room"]', find: '#modeList [data-mode="find"]', hostName: '#nameInput', go: '#startBtn',
    lobby: '#lobbyScreen', people: '#lobbyRoster', row: '.hosted-row', name: '#hostedName', join: '#hostedJoinBtn', setup: '#setupScreen', play: '#playScreen', start: '#lobbyStartBtn' },
  { title: 'Shuffle Scuffle', page: '/scuffle.html', host: '#modeSeg [data-mode="host"]', find: '#modeSeg [data-mode="join"]', hostName: '#hostName', go: '#goBtn',
    lobby: '#lobby', people: '#lobbyPlayers', row: '.lb-row', name: '#joinName', join: '#joinBtn', setup: '#setup', play: '#play', start: '#startBtn' }
];
const hostWordGame = async (page, g, name) => {
  await page.locator(g.host).click();
  await nextStep(page);
  await page.locator(g.hostName).fill(name);
  await page.locator(g.go).click();
  await expect(page.locator(g.lobby)).toBeVisible();
};
const joinWordGame = async (page, g, hostName, name) => {
  await page.locator(g.find).click();
  await nextStep(page);
  await page.locator(g.row, { hasText: `${hostName}'s lobby` }).click();
  await page.locator(g.name).fill(name);
  await page.locator(g.join).click();
  await expect(page.locator(g.lobby)).toBeVisible();
};
// The live updates of the lobby this page is in, so a test can cut them the way a locked phone does.
const keepStreams = page => page.addInitScript(() => {
  const Real = window.EventSource;
  window.testStreams = [];
  window.EventSource = class extends Real { constructor(...a) { super(...a); window.testStreams.push(this); } };
});

for (const g of WORD_GAMES) {
  test(`${g.title}: the host removes a player in the lobby, and the player is told why`, async ({ browser }) => {
    test.setTimeout(90000);
    const at = test.info().project.name, id = g.title.split(' ')[0].toLowerCase();
    const who = at === 'phone' ? 'Dana' : 'Dana2';
    const ctxs = await Promise.all([browser.newContext(), browser.newContext()]);
    const [host, joiner] = await Promise.all(ctxs.map(c => c.newPage()));
    await keepStreams(joiner);
    const hostProblems = await asGuest(host, g.page);
    await hostWordGame(host, g, who);
    const joinProblems = await asGuest(joiner, g.page);
    await joinWordGame(joiner, g, who, 'Sam the Champion');   // as long as a name can be
    await expect(host.locator(g.people)).toContainText('Sam the Champion');

    // One button, beside the other player only, and none on a page that isn't the host's.
    const button = host.locator(g.lobby).getByRole('button', { name: 'Remove Player' });
    await expect(button).toHaveCount(1);
    await expect(joiner.locator('.arm-remove')).toHaveCount(0);
    // At every size it's big enough for a finger, on the screen's width, and not on top of the name.
    const usual = host.viewportSize();
    for (const [w, h] of [[320, 568], [844, 390], [usual.width, usual.height]]) {
      await host.setViewportSize({ width: w, height: h });
      await host.waitForTimeout(250);
      await button.scrollIntoViewIfNeeded();
      const box = await button.boundingBox();
      expect(box.height, `${w}x${h}: the button's height`).toBeGreaterThanOrEqual(36);
      expect(box.x + box.width, `${w}x${h}: the button is on the screen`).toBeLessThanOrEqual(w);
      expect(await host.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${w}x${h}: nothing runs off the side`).toBe(true);
      await shot(host, `${id}-lobby-${w}x${h}`);
    }

    await button.click();
    const card = host.getByRole('dialog', { name: 'Remove Sam the Champion?' });
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'Remove Sam the Champion' }).click();
    await expect(card).toContainText('Choose a reason first.');
    await expect(card.getByRole('radio', { name: 'Spamming the chat' })).toHaveCount(1);
    await expect(card).toContainText('Sam the Champion can see the chat log and your screenshot, but not your note.');
    await card.getByRole('radio', { name: 'Stalling' }).click();
    await card.getByLabel('Add a note for the admin').fill('never starts');
    await shot(host, `${id}-host-card`);
    if (at === 'phone') {
      await host.setViewportSize({ width: 844, height: 390 });
      await host.waitForTimeout(250);
      await shot(host, `${id}-host-card-sideways`);
      await host.setViewportSize(usual);
    }
    await card.getByRole('button', { name: 'Remove Sam the Champion' }).click();
    await expect(card).toBeHidden();
    await expect(host.locator(g.people)).not.toContainText('Sam the Champion');
    await expect(host.locator('#lobbyChat .lb-lines')).toContainText('Sam the Champion was removed.');
    await shot(host, `${id}-lobby-after`);

    // The removed player is back at the setup, with the card that says who and why.
    const told = joiner.getByRole('dialog', { name: `${who} removed you from the lobby for stalling.` });
    await expect(told).toBeVisible();
    await expect(told).toContainText('You can join again.');
    await expect(joiner.locator(g.lobby)).toBeHidden();
    await expect(joiner.locator(g.setup)).toBeVisible();
    await shot(joiner, `${id}-removed-card`);
    if (at === 'phone') {
      await joiner.setViewportSize({ width: 844, height: 390 });
      await joiner.waitForTimeout(250);
      await shot(joiner, `${id}-removed-card-sideways`);
      await joiner.setViewportSize(usual);
    }
    await expect(told.getByRole('button', { name: 'See the chat log' })).toBeVisible();
    await told.getByRole('button', { name: 'OK' }).click();
    await expect(told).toBeHidden();
    expect(joinProblems, 'joiner page problems').toEqual([]);

    // They can join again, and a device that was asleep when it's removed is told when it wakes up.
    const backToStart = joiner.locator('.steps-back');
    if (await backToStart.isVisible().catch(() => false)) await backToStart.click();
    await joinWordGame(joiner, g, who, 'Sam');
    await joiner.evaluate(() => window.testStreams.at(-1).close());
    await button.click();
    const second = host.getByRole('dialog', { name: 'Remove Sam again?' });
    await second.getByRole('radio', { name: 'Away or not playing' }).click();
    await second.getByLabel('Add a note for the admin').fill('went to sleep');
    await second.getByRole('button', { name: 'Remove Sam', exact: true }).click();
    await expect(host.locator(g.people)).not.toContainText('Sam');
    await expect(joiner.locator(g.lobby)).toBeVisible();
    await joiner.evaluate(() => window.testStreams.at(-1).onerror());
    await expect(joiner.getByRole('dialog', { name: `${who} removed you from the lobby because you were away or not playing.` })).toBeVisible();
    await expect(joiner.locator(g.setup)).toBeVisible();
    // The lobby is still open, so nothing says it ended.
    await expect(joiner.getByText('That game has ended.')).toHaveCount(0);

    expect(hostProblems, 'host page problems').toEqual([]);
    await Promise.all(ctxs.map(c => c.close()));
  });

  test(`${g.title}: chat while waiting, Mute, and no chat once the game starts`, async ({ browser }) => {
    test.setTimeout(90000);
    const at = test.info().project.name, id = g.title.split(' ')[0].toLowerCase();
    const who = at === 'phone' ? 'Chatty' : 'Chatty2';
    const ctxs = await Promise.all([browser.newContext(), browser.newContext()]);
    const [host, joiner] = await Promise.all(ctxs.map(c => c.newPage()));
    const problems = [await asGuest(host, g.page), await asGuest(joiner, g.page)];
    await hostWordGame(host, g, who);
    await expect(host.locator('#lobbyChat .lb-lines')).toContainText('Nobody has said anything yet. Say hi!');
    await joinWordGame(joiner, g, who, 'Alexander the Gr');
    await expect(host.locator('#lobbyChat .lb-lines')).toContainText('Alexander the Gr joined');
    await joiner.getByLabel('Chat message').fill('ready to win');
    await joiner.getByLabel('Chat message').press('Enter');
    await expect(host.locator('#lobbyChat .lb-line').last()).toHaveText('Alexander the Gr ready to win');
    await expect(joiner.locator('#lobbyChat .lb-line').last()).toHaveText('You ready to win');
    await host.locator('#lobbyChat .lb-quick').getByRole('button', { name: 'GG' }).click();
    await expect(joiner.locator('#lobbyChat .lb-line').last()).toHaveText(`${who} GG`);
    // Typing isn't lost when the lobby is drawn again.
    await host.getByLabel('Chat message').fill('half a thou');
    await joiner.locator('#lobbyChat .lb-quick').getByRole('button', { name: '😂' }).click();
    await expect(host.locator('#lobbyChat .lb-line').last()).toContainText('😂');
    await expect(host.getByLabel('Chat message')).toHaveValue('half a thou');

    // Mute, from the button beside the player.
    const people = host.locator(g.people);
    await people.getByRole('button', { name: 'Mute', exact: true }).click();
    await expect(joiner.locator('#lobbyChat').getByText('The host muted you')).toBeVisible();
    await expect(joiner.getByLabel('Chat message')).toBeDisabled();
    await expect(people).toContainText('🔇');
    await expect(joiner.locator('.lb-mute')).toHaveCount(0);

    // Every size: the two buttons are big enough for a finger, and the whole chat is on the screen's width.
    const usual = host.viewportSize();
    for (const [w, h] of [[320, 568], [568, 320], [844, 390], [768, 1024], [usual.width, usual.height]]) {
      await host.setViewportSize({ width: w, height: h });
      await host.waitForTimeout(250);
      expect(await host.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${w}x${h}: nothing runs off the side`).toBe(true);
      const boxes = [];
      for (const b of [people.getByRole('button', { name: 'Unmute' }), people.getByRole('button', { name: 'Remove Player' })]) {
        await b.scrollIntoViewIfNeeded();
        boxes.push(await b.evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, right: r.right, bottom: r.bottom + scrollY, h: r.height }; }));
      }
      for (const b of boxes) { expect(b.h, `${w}x${h}`).toBeGreaterThanOrEqual(36); expect(b.right, `${w}x${h}`).toBeLessThanOrEqual(w); }
      expect(boxes[1].x >= boxes[0].right || boxes[1].y >= boxes[0].bottom, `${w}x${h}: the two buttons don't touch`).toBe(true);
      await host.evaluate(() => scrollTo(0, 0));
      await shot(host, `${id}-chat-${w}x${h}`);
      const send = host.locator('#lobbyChat .lb-send');
      await send.scrollIntoViewIfNeeded();
      const s = await send.boundingBox();
      expect(s.x + s.width, `${w}x${h}: Send is on the screen`).toBeLessThanOrEqual(w);
      await shot(host, `${id}-chat-${w}x${h}-down`);
    }
    await people.getByRole('button', { name: 'Unmute' }).click();
    await expect(joiner.getByPlaceholder('Say something…')).toBeEnabled();

    // The game itself has no chat.
    await host.locator(g.start).click();
    await expect(joiner.locator(g.play)).toBeVisible();
    await expect(joiner.locator('#lobbyChat')).toBeHidden();
    await expect(joiner.locator('.lb-chat:visible')).toHaveCount(0);
    for (const p of problems) expect(p, p.join('\n')).toEqual([]);
    await Promise.all(ctxs.map(c => c.close()));
  });

  test(`${g.title}: the card on a sideways phone, a double tap, and the widest name there is`, async ({ browser }) => {
    test.skip(test.info().project.name !== 'phone', 'the sizes are set here, so one project is enough');
    test.setTimeout(90000);
    const wide = 'W'.repeat(16);
    const ctxs = await Promise.all([browser.newContext(), browser.newContext()]);
    const [host, joiner] = await Promise.all(ctxs.map(c => c.newPage()));
    await asGuest(host, g.page);
    await hostWordGame(host, g, 'Wendy');
    await asGuest(joiner, g.page);
    await joinWordGame(joiner, g, 'Wendy', wide);
    await expect(host.locator(g.people)).toContainText(wide);
    const button = host.locator(g.lobby).getByRole('button', { name: 'Remove Player' });
    const card = host.getByRole('dialog', { name: `Remove ${wide}?` });
    for (const [w, h] of [[320, 568], [844, 390], [740, 360]]) {
      await host.setViewportSize({ width: w, height: h });
      await host.waitForTimeout(250);
      expect(await host.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${w}x${h}: the lobby doesn't slide sideways`).toBe(true);
      // The second half of a double tap lands on the card that just opened, and chooses nothing there.
      await button.scrollIntoViewIfNeeded();
      const at = await button.boundingBox();
      const x = at.x + at.width / 2, y = at.y + at.height / 2;
      await host.mouse.click(x, y);
      await card.waitFor();
      await host.mouse.click(x, y);
      await expect(card).toBeVisible();
      await expect(card.locator('[role=radio][aria-checked=true]')).toHaveCount(0);
      expect(await card.evaluate(c => c.scrollWidth <= c.clientWidth), `${w}x${h}: the whole card is on the screen`).toBe(true);
      // Whichever box has the cursor is above the card's buttons, never under them.
      await host.waitForTimeout(450);
      await card.getByRole('radio', { name: 'Other' }).click();
      for (const label of ['What happened?', 'Add a note for the admin']) {
        const field = card.getByLabel(label);
        await field.focus();
        await expect.poll(() => field.evaluate(el => {
          const r = el.getBoundingClientRect(), c = el.closest('.arm-card');
          return r.bottom <= c.querySelector('.arm-foot').getBoundingClientRect().top && r.top >= c.getBoundingClientRect().top;
        }), { message: `${w}x${h}: ${label} is in sight` }).toBe(true);
        await shot(host, `${g.title.split(' ')[0].toLowerCase()}-typing-${w}x${h}-${label.startsWith('What') ? 'other' : 'note'}`);
      }
      await card.getByRole('button', { name: 'Cancel' }).click();
      await expect(card).toHaveCount(0);
    }
    await Promise.all(ctxs.map(c => c.close()));
  });

  test(`${g.title}: a kid's or a teen's device that hosts has no Remove Player`, async ({ browser }) => {
    test.skip(test.info().project.name !== 'phone', 'once is enough');
    const ctxs = await Promise.all([browser.newContext(), browser.newContext()]);
    const [host, joiner] = await Promise.all(ctxs.map(c => c.newPage()));
    // What the arcade answers a kid's device (test/tv-party-arksid.test.js checks that it does).
    await host.route('**/api/removals/me', async route => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), canRemove: false, canAskBan: false } });
    });
    await asGuest(host, g.page);
    await hostWordGame(host, g, 'Kip');
    await asGuest(joiner, g.page);
    await joinWordGame(joiner, g, 'Kip', 'Sam');
    await expect(host.locator(g.people)).toContainText('Sam');
    await expect(host.locator('.arm-remove')).toHaveCount(1);   // drawn, and hidden by removal.js
    await expect(host.locator('.arm-remove')).toBeHidden();
    await Promise.all(ctxs.map(c => c.close()));
  });
}
