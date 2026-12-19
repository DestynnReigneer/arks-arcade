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
