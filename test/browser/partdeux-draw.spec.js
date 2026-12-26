'use strict';

// Uh-Oh: Part Deux on one device: a drawn card that fits can be played or kept. The page used to hear
// nothing about the drawn card in a one-device game, so Draw stayed up (a second press was turned down with
// "You already drew."), Keep it never showed, and every card that matched was lit though only the drawn one
// could be played.

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

test('Uh-Oh: Part Deux on one device: a drawn card that fits can be kept, and Draw steps aside', async ({ page }) => {
  test.setTimeout(90000);
  const problems = watchProblems(page);
  await quietFonts(page);
  await openPage(page, '/partdeux.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const names = page.locator('#nameList input');
  if (await names.count() < 2) await page.locator('#addPlayerBtn').click();
  await names.nth(0).fill('Ana');
  await names.nth(1).fill('Ben');
  await page.locator('#goBtn').click();

  // Whoever's turn it is draws, every turn: a card that doesn't fit passes the turn, and one that does is the
  // moment being checked. (Nobody plays a card, so no penalty piles up, and the game can't end.)
  const hint = page.locator('#turnHint');
  let fits = false;
  for (let turn = 0; turn < 60 && !fits; turn++) {
    await expect(page.locator('#passReady').or(page.locator('#drawBtn:enabled')).first()).toBeVisible();
    if (await page.locator('#passReady').isVisible()) await page.locator('#passReady').click();
    await expect(page.locator('#drawBtn')).toBeEnabled();
    const [answer] = await Promise.all([
      page.waitForResponse(r => /\/api\/partdeux\/local\/[^/]+\/act$/.test(r.url())),
      page.locator('#drawBtn').click()
    ]);
    const game = (await answer.json()).game;
    fits = !!game.drew;
    if (!fits) await expect(page.locator('#passReady')).toBeVisible();
  }
  expect(fits, 'a drawn card fit within 60 turns').toBe(true);

  await expect(hint).toHaveText('You drew one that fits. Play it, or keep it.');
  await expect(page.locator('#keepBtn')).toBeVisible();
  await expect(page.locator('#drawBtn')).toBeHidden();
  // Only the drawn card is lit: it's the last one in the hand.
  await expect(page.locator('#hand .ok')).toHaveCount(1);
  expect(await page.locator('#hand > *').last().evaluate(el => el.classList.contains('ok'))).toBe(true);
  // Tapping any other card says why it can't be played.
  await page.locator('#hand > *').first().click({ position: { x: 8, y: 20 } });   // (cards overlap, so its left edge)
  await expect(page.locator('#sheetWhy')).toHaveText('After drawing you can only play the card you drew.');
  await page.locator('#sheetClose').click();
  // Keep it ends the turn.
  await page.locator('#keepBtn').click();
  await expect(page.locator('#passReady')).toBeVisible();
  expect(problems, problems.join('\n')).toEqual([]);
});

// A one-device game for Ana and Ben, with every answer from the arcade kept: the newest one says whose turn it
// is and what each hand holds.
const ACT = /\/api\/partdeux\/local(\/[^/]+\/act)?$/;
async function startForTwo(page) {
  const seen = { game: null };
  page.on('response', async r => {
    if (!ACT.test(r.url()) || r.request().method() !== 'POST' || !r.ok()) return;
    try { const body = await r.json(); if (body.game) seen.game = body.game; } catch { /* the page moved on */ }
  });
  await quietFonts(page);
  await openPage(page, '/partdeux.html');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const names = page.locator('#nameList input');
  if (await names.count() < 2) await page.locator('#addPlayerBtn').click();
  await names.nth(0).fill('Ana');
  await names.nth(1).fill('Ben');
  await page.locator('#goBtn').click();
  await expect(page.locator('#passReady')).toBeVisible();
  await expect.poll(() => seen.game && seen.game.turn).toBeTruthy();
  return seen;
}
// One press of Draw, and the arcade's answer to it.
async function drawOne(page) {
  const [answer] = await Promise.all([page.waitForResponse(r => ACT.test(r.url())), page.locator('#drawBtn').click()]);
  return (await answer.json()).game;
}
// What a hand's number cards read on the screen and in the arcade's answer, in order.
const shownNumbers = page => page.locator('#hand .card').evaluateAll(els => els.map(el => el.title).filter(t => /^\w+ \d$/.test(t)));
const dealtNumbers = (game, id) => game.hands[id].filter(c => c.kind === 'num').map(c => `${c.color} ${c.value}`);

// The hand-over card is see-through, and the last player's hand used to stay drawn under it until "I'm ready"
// was pressed, so the next player could read it.
test('Uh-Oh: Part Deux on one device: no hand is drawn while the hand-over card is up', async ({ page }) => {
  test.setTimeout(90000);
  const problems = watchProblems(page);
  const seen = await startForTwo(page);
  const nameOf = id => seen.game.players.find(p => p.id === id).name;
  await expect(page.locator('#hand > *')).toHaveCount(0);

  for (let turn = 0; turn < 4; turn++) {
    const who = seen.game.turn;
    await page.locator('#passReady').click();
    // The hand that shows is the one of whoever's turn it is.
    await expect(page.locator('#turnLine')).toContainText(nameOf(who).toUpperCase());
    await expect(page.locator('#hand .card')).toHaveCount(seen.game.hands[who].length);
    expect(await shownNumbers(page)).toEqual(dealtNumbers(seen.game, who));
    // They draw (and keep a card that fits), which ends the turn and brings the hand-over card up.
    const game = await drawOne(page);
    if (game.drew) await page.locator('#keepBtn').click();
    await expect(page.locator('#passTitle')).toHaveText(`Pass the device to ${nameOf(who === seen.game.players[0].id ? seen.game.players[1].id : seen.game.players[0].id)}`);
    await expect(page.locator('#passReady')).toBeVisible();
    await expect(page.locator('#hand > *')).toHaveCount(0);
    await expect(page.locator('#uhohBtn')).toBeHidden();
    await expect(page.locator('#keepBtn')).toBeHidden();
    await expect.poll(() => seen.game.turn).not.toBe(who);
  }

  // A reload doesn't bring anyone's hand back: a one-device game isn't kept by the page, so it opens on the setup.
  await page.reload();
  await expect(page.locator('#goBtn')).toBeVisible();
  await expect(page.locator('#hand > *')).toHaveCount(0);
  await expect(page.locator('#passCover')).toBeHidden();
  expect(problems, problems.join('\n')).toEqual([]);
});

// A drawn card goes last in the hand, and a big hand's row slides sideways: on a phone the drawn card used to
// be cut off at the edge, or out of sight, with "Play it, or keep it" over it.
test('Uh-Oh: Part Deux on one device: a drawn card that fits is on the screen in a big hand', async ({ page }) => {
  test.setTimeout(180000);
  const problems = watchProblems(page);
  await startForTwo(page);
  let big = null;
  for (let turn = 0; turn < 90 && !big; turn++) {
    await expect(page.locator('#passReady').or(page.locator('#drawBtn:enabled')).first()).toBeVisible();
    if (await page.locator('#passReady').isVisible()) await page.locator('#passReady').click();
    await expect(page.locator('#drawBtn')).toBeEnabled();
    const game = await drawOne(page);
    if (!game.drew) { await expect(page.locator('#passReady')).toBeVisible(); continue; }
    await expect(page.locator('#keepBtn')).toBeVisible();
    if (game.hands[game.turn].length >= 13) big = game;
    else { await page.locator('#keepBtn').click(); await expect(page.locator('#passReady')).toBeVisible(); }
  }
  expect(big, 'a drawn card fit in a hand of 13 or more within 90 turns').toBeTruthy();

  const at = await page.evaluate(() => {
    const hand = document.getElementById('hand'), row = hand.getBoundingClientRect();
    const lit = hand.querySelectorAll('.ok'), box = lit[0].getBoundingClientRect();
    return { lit: lit.length, last: lit[0] === hand.lastElementChild, cards: hand.children.length,
      left: Math.round(box.left - row.left), right: Math.round(row.right - box.right), top: Math.round(box.top - row.top),
      pageX: window.scrollX, pageWider: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  expect(at.lit).toBe(1);
  expect(at.last).toBe(true);
  expect(at.cards).toBe(big.hands[big.turn].length);
  expect(at.left, 'the lit card starts inside the hand\'s row').toBeGreaterThanOrEqual(0);
  expect(at.right, 'the lit card ends inside the hand\'s row').toBeGreaterThanOrEqual(0);
  expect(at.top, 'the lit card isn\'t cut off at the top of the row').toBeGreaterThanOrEqual(0);
  expect(at.pageX).toBe(0);
  expect(at.pageWider).toBeLessThanOrEqual(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

// A card's sheet can be opened while a move is still on its way (a tap on a card right after Draw). When that
// draw ended the turn, the sheet used to stay open on top of the hand-over card, with the last player's card in it.
test('Uh-Oh: Part Deux on one device: a card\'s sheet doesn\'t stay open over the hand-over card', async ({ page }) => {
  test.setTimeout(120000);
  const problems = watchProblems(page);
  await startForTwo(page);
  // The arcade's answer to a move waits here until the test lets it through.
  let letGo = null;
  await page.route(/\/api\/partdeux\/local\/[^/]+\/act$/, async route => {
    if (letGo) await letGo.promise;
    await route.continue();
  });
  let ended = false;
  for (let turn = 0; turn < 60 && !ended; turn++) {
    await page.locator('#passReady').click();
    await expect(page.locator('#drawBtn')).toBeEnabled();
    letGo = {}; letGo.promise = new Promise(done => { letGo.done = done; });
    const answer = page.waitForResponse(r => ACT.test(r.url()));
    await page.locator('#drawBtn').click();
    // A card that isn't lit is tapped while the draw is on its way, which opens its sheet. The tap goes where
    // that card is the one on top (cards overlap in a big hand, and a lit one lies over its neighbors). A hand
    // with no such spot is left alone, and the next turn tries again.
    const spot = await page.evaluate(() => {
      for (const card of document.querySelectorAll('#hand .card:not(.ok)')) {
        const box = card.getBoundingClientRect();
        for (let x = box.left + 4; x < box.right - 2; x += 6) {
          const y = box.top + box.height / 2, top = document.elementFromPoint(x, y);
          if (top && top.closest('.card') === card) return { x, y };
        }
      }
      return null;
    });
    if (spot) await page.mouse.click(spot.x, spot.y);
    const opened = await page.locator('#cardSheet').isVisible();
    letGo.done();
    const game = (await (await answer).json()).game;
    if (game.drew) {
      // The turn isn't over: put the sheet away, keep the card, and try again on the next turn.
      await expect(page.locator('#keepBtn')).toBeVisible();
      if (await page.locator('#cardSheet').isVisible()) await page.locator('#sheetClose').click();
      letGo = null;
      await page.locator('#keepBtn').click();
      await expect(page.locator('#passReady')).toBeVisible();
      continue;
    }
    await expect(page.locator('#passReady')).toBeVisible();
    if (!opened) continue;
    ended = true;
    // Only the hand-over card is showing, and no card is left in the sheet or the Gift picker.
    await expect(page.locator('#cardSheet, #colorPick, #giftPick').filter({ visible: true })).toHaveCount(0);
    await expect(page.locator('#sheetCard > *, #giftCards > *')).toHaveCount(0);
    await expect(page.locator('#hand > *')).toHaveCount(0);
  }
  expect(ended, 'a draw ended a turn with a card\'s sheet open within 60 turns').toBe(true);
  expect(problems, problems.join('\n')).toEqual([]);
});

// The same on the way back to the setup: no sheet is left over it.
test('Uh-Oh: Part Deux on one device: Back closes a card\'s sheet first, and then leaves nothing over the setup', async ({ page }) => {
  const problems = watchProblems(page);
  await startForTwo(page);
  await page.locator('#passReady').click();
  // Any card will do: a lit one is looked for where it isn't lit, by drawing until the hand has one.
  for (let turn = 0; turn < 30 && !await page.locator('#hand .card:not(.ok)').count(); turn++) {
    const game = await drawOne(page);
    if (game.drew) await page.locator('#keepBtn').click();
    await page.locator('#passReady').click();
  }
  const spot = await page.evaluate(() => {
    for (const card of document.querySelectorAll('#hand .card:not(.ok)')) {
      const box = card.getBoundingClientRect();
      for (let x = box.left + 4; x < box.right - 2; x += 6) {
        const y = box.top + box.height / 2, top = document.elementFromPoint(x, y);
        if (top && top.closest('.card') === card) return { x, y };
      }
    }
    return null;
  });
  expect(spot, 'a card that isn\'t lit can be tapped').toBeTruthy();
  await page.mouse.click(spot.x, spot.y);
  await expect(page.locator('#cardSheet')).toBeVisible();
  await expect(page.locator('#sheetName')).not.toBeEmpty();

  // Back puts the sheet away and stays in the game. The next one leaves.
  await page.goBack();
  await expect(page.locator('#cardSheet')).toBeHidden();
  await expect(page.locator('#game')).toBeVisible();
  await page.goBack();
  const leaveIt = page.locator('.ab-confirm [data-leave]');
  await expect(leaveIt.or(page.locator('#goBtn')).first()).toBeVisible();
  if (await leaveIt.isVisible()) await leaveIt.click();
  await expect(page.locator('#goBtn')).toBeVisible();
  await expect(page.locator('#cardSheet, #colorPick, #giftPick, #passCover').filter({ visible: true })).toHaveCount(0);
  await expect(page.locator('#sheetCard > *')).toHaveCount(0);
  for (const id of ['sheetName', 'sheetQuip', 'sheetRule']) await expect(page.locator('#' + id)).toBeEmpty();
  expect(problems, problems.join('\n')).toEqual([]);
});

// With a device each: the row slides to a drawn card once. Anything new from the room draws the hand again,
// and that used to slide the row back to the drawn card while its holder was looking through the other cards.
test('Uh-Oh: Part Deux with a device each: the hand slides to a drawn card once and then stays where it\'s left', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'Both devices are phones here, so one project runs it.');
  test.setTimeout(180000);
  const ctxs = await Promise.all([0, 1].map(() => browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })));
  const [host, joiner] = await Promise.all(ctxs.map(c => c.newPage()));
  const problems = [];
  for (const p of [host, joiner]) {
    await quietFonts(p);
    problems.push(watchProblems(p));
    await openPage(p, '/partdeux.html');
    await p.getByRole('button', { name: /Play as a guest/ }).click();
    await p.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(p.locator('.apf')).toBeHidden();
  }
  await host.locator('#modeSeg [data-mode="host"]').click();
  // A lobby from an earlier run can still be listed, so each run's host has a name of its own.
  const who = `Slider${Math.floor(Math.random() * 9000) + 1000}`;
  await host.locator('#hostName').fill(who);
  await host.locator('#goBtn').click();
  await expect(host.locator('#lobby')).toBeVisible();
  await joiner.locator('#modeSeg [data-mode="join"]').click();
  await joiner.locator('#joinSetup .lb-row', { hasText: `${who}'s lobby` }).click();
  await joiner.locator('.pl-details [data-name]').fill('Other');
  await joiner.locator('.pl-details [data-join]').click();
  await joiner.getByRole('button', { name: 'Ready!' }).click();
  await expect(host.locator('#startBtn')).toBeEnabled();
  await host.locator('#startBtn').click();
  await expect(joiner.locator('#game')).toBeVisible();

  // Whoever's turn it is draws, and keeps a card that fits, until a card that fits is drawn into a big hand.
  let holder = null, other = null;
  for (let turn = 0; turn < 150 && !holder; turn++) {
    let now = null;
    await expect.poll(async () => {
      for (const p of [host, joiner]) if (await p.locator('#drawBtn:enabled').isVisible()) now = p;
      return !!now;
    }).toBe(true);
    const had = await now.locator('#hand .card').count();
    await now.locator('#drawBtn').click();
    await expect(now.locator('#keepBtn').or(now.locator('#drawBtn:disabled')).first()).toBeVisible();
    if (!await now.locator('#keepBtn').isVisible()) continue;
    if (had + 1 >= 13) { holder = now; other = now === host ? joiner : host; break; }
    await now.locator('#keepBtn').click();
    await expect(now.locator('#drawBtn:disabled')).toBeVisible();
  }
  expect(holder, 'a card that fits was drawn into a hand of 13 or more within 150 turns').toBeTruthy();

  // The row slid to the drawn card. Its holder slides back to look at the other cards.
  // (How far a 13-card hand runs past a 390px row depends on the row's real width, so the test goes back to
  // half of wherever the row slid to, not to a number of its own.)
  const slid = await holder.locator('#hand').evaluate(el => el.scrollLeft);
  expect(slid).toBeGreaterThan(8);
  const back = Math.floor(slid / 2);
  await holder.locator('#hand').evaluate((el, to) => { el.scrollLeft = to; el.firstElementChild.dataset.before = 'yes'; }, back);
  expect(await holder.locator('#hand').evaluate(el => el.scrollLeft)).toBe(back);
  // The other device reloads, which tells the room, and the holder's hand is drawn again.
  await other.reload();
  await expect(holder.locator('#hand [data-before]')).toHaveCount(0);
  expect(await holder.locator('#hand').evaluate(el => el.scrollLeft)).toBe(back);
  await expect(holder.locator('#hand .ok')).toHaveCount(1);
  await expect(holder.locator('#keepBtn')).toBeVisible();
  for (const list of problems) expect(list, list.join('\n')).toEqual([]);
  for (const c of ctxs) await c.close();
});
