'use strict';

// The chat every lobby shares (LobbyUI.chat in lobby-ui.js), in every game that has one: nothing sits on Send, someone who
// is muted is told, a message that comes while the chat is off the screen says so, nobody is pulled away from the older
// messages they're reading, and the keys someone is still pressing when the game starts don't go into it. And the host's
// buttons beside each player's name.
//
// The page is someone who joined; the host and the others are played over the web.

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems, openPage } = require('./helpers');

const shot = async (page, name) => { if (process.env.LOBBY_SHOTS) await page.screenshot({ path: path.join(process.env.LOBBY_SHOTS, `${name}.png`) }); };

const card = { name: '#joinName', join: '#joinBtn' };
const GAMES = [
  { game: 'rambler', page: '/rambler.html', make: {}, lobby: '#lobbyScreen', people: '#lobbyRoster', name: '#hostedName', join: '#hostedJoinBtn', others: 6, turns: false },
  { game: 'scuffle', page: '/scuffle.html', make: { settings: {} }, lobby: '#lobby', people: '#lobbyPlayers', ...card, others: 6, turns: false },
  { game: 'trivia', page: '/trivia.html', make: { settings: {} }, lobby: '#lobby', people: '#lobbyPlayers', ...card, others: 6, ready: 'lobby-ready' },
  { game: 'partdeux', page: '/partdeux.html', make: { level: 'kids' }, lobby: '#lobby', people: '#lobbyPlayers', name: '.pl-details [data-name]', join: '.pl-details [data-join]', others: 5, ready: 'lobby-ready' },
  { game: 'daredevil', page: '/daredevil.html', make: { level: 'kids' }, lobby: '#lobby', people: '#lobbyPlayers', name: '.pl-details [data-name]', join: '.pl-details [data-join]', others: 5, ready: 'lobby-ready' },
  { game: 'chess', page: '/chess.html', make: { color: 'white' }, lobby: '#lobby', people: '#lobbySeats', ...card, others: 0, ready: 'ready' },
  { game: 'spinsolve', page: '/spinsolve.html', make: { level: 'kids' }, lobby: '#lobby', people: '#lobbySeats', ...card, others: 2, ready: 'ready' }
];

async function asGuest(page, where) {
  await quietFonts(page);
  const problems = watchProblems(page);
  await openPage(page, where);
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.apf')).toBeHidden();
  return problems;
}
// Someone playing over the web: the lobby's host, or another player in it.
async function call(request, where, data) {
  const r = await request.post('/api' + where, { data });
  expect(r.ok(), `${where}: ${r.status()} ${r.ok() ? '' : await r.text()}`).toBe(true);
  return r.json();
}
const seat = s => ({ playerId: s.playerId, token: s.token });
// What's on top of Send anywhere on it. (Its round corners show the box it's in, which is under it.)
const onSend = page => page.locator('.lb-send:visible').evaluate(b => {
  const r = b.getBoundingClientRect(), found = [];
  for (let x = r.left + 1; x < r.right; x += 4) for (let y = r.top + 1; y < r.bottom; y += 4) {
    const n = document.elementFromPoint(x, y);
    if (n && !b.contains(n) && !n.contains(b)) found.push(`${n.tagName}.${String(n.className.baseVal === undefined ? n.className : n.className.baseVal)}`);
  }
  return [...new Set(found)];
});

for (const g of GAMES) {
  test(`${g.game}: the lobby's chat, from the first message to the game starting`, async ({ page, request }) => {
    test.skip(test.info().project.name !== 'phone', 'the sizes are set here, so one project is enough');
    test.setTimeout(120000);
    const code = (await call(request, `/${g.game}/rooms`, { name: 'Tina', ...g.make }));
    const host = { ...seat(code) }, at = `/${g.game}/rooms/${code.code}`;
    const others = [];
    for (let i = 0; i < g.others; i++) others.push(seat(await call(request, `${at}/join`, { name: `Player ${i + 2}` })));
    const say = (who, text) => call(request, `${at}/chat`, { ...who, text });

    const problems = await asGuest(page, `${g.page}?join=${code.code}`);
    await page.locator(g.name).fill('Joy');
    await page.locator(g.join).click();
    await expect(page.locator(g.lobby)).toBeVisible();
    const chat = page.locator(`${g.lobby} .lb-chat`), lines = chat.locator('.lb-lines'), box = chat.locator('.lb-say input'), send = chat.locator('.lb-send');
    const mine = (await (await request.get(`/api${at}?playerId=${host.playerId}&token=${host.token}`)).json());
    const me = (Array.isArray(mine.seats) ? mine.seats : mine.players).find(p => p.name === 'Joy').id;

    // Nothing on top of Send, wherever it is on the screen, on a phone and with the keyboard up.
    for (const [w, h] of [[320, 568], [360, 640], [390, 844], [412, 860], [390, 420], [320, 300]]) {
      await page.setViewportSize({ width: w, height: h });
      for (const up of [2, 20, 40]) {
        await send.evaluate((b, gap) => { const r = b.getBoundingClientRect(); scrollBy(0, r.bottom - innerHeight + gap); }, up);
        await expect.poll(() => onSend(page), { message: `${w}x${h}, Send ${up}px from the bottom` }).toEqual([]);
      }
      if (h > 500) await shot(page, `${g.game}-send-${w}`);
    }
    // The quick buttons: a finger's size, and only what makes sense in this game.
    for (const b of await chat.locator('.lb-quick button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(32);
    await expect(chat.locator('.lb-quick button', { hasText: 'Your move!' })).toHaveCount(g.turns === false ? 0 : 1);

    // A message while the chat is off the screen: a note says so, and goes to it.
    await page.setViewportSize({ width: 360, height: 300 });
    const note = page.locator('.lb-far');
    await page.evaluate(() => scrollTo(0, 0));
    await expect(send).not.toBeInViewport();
    await expect(note).toBeHidden();
    await say(host, 'anyone there?');
    await expect(note).toBeVisible();
    await expect(note).toBeInViewport({ ratio: 1 });
    // Under the top bar, away from the host's Start button at the bottom of the screen.
    expect(await note.evaluate(n => { const b = document.querySelector('.ah').getBoundingClientRect(), r = n.getBoundingClientRect(); return [r.top >= b.bottom, r.top - b.bottom <= 12]; })).toEqual([true, true]);
    await shot(page, `${g.game}-note-360x300`);
    await note.click();
    await expect(send).toBeInViewport();
    await expect(lines).toContainText('anyone there?');
    await expect(note).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });

    // Reading older messages: a new one doesn't move them, and says it came.
    for (let i = 1; i <= 4; i++) await say(host, `host line ${i}, long enough to take two lines of the box on a phone this wide`);
    for (let i = 1; i <= 4; i++) { await box.fill(`mine ${i}, and this one takes more than one line on a phone as well, I think`); await send.click(); await expect(box).toHaveValue(''); }
    await expect.poll(() => lines.evaluate(n => n.scrollHeight - n.scrollTop - n.clientHeight), 'at the newest').toBeLessThan(3);
    await lines.evaluate(n => { n.scrollTop = 30; });
    const top = () => lines.evaluate(n => { const r = n.getBoundingClientRect(); const k = [...n.children].find(c => c.getBoundingClientRect().bottom > r.top + 1); return [k.textContent, Math.round(k.getBoundingClientRect().top - r.top)]; });
    const was = await top();
    await page.waitForTimeout(100);
    const talker = others[0] || host;
    if (!others.length) await page.waitForTimeout(10500);   // (five messages in ten seconds is the most one person can send)
    await say(talker, 'and one more');
    await expect(lines).toContainText('and one more');
    expect(await top()).toEqual(was);
    const newer = chat.locator('.lb-new');
    await expect(newer).toBeVisible();
    await shot(page, `${g.game}-older`);
    await newer.click();
    await expect.poll(() => lines.evaluate(n => n.scrollHeight - n.scrollTop - n.clientHeight), 'the note goes to the newest').toBeLessThan(3);
    await expect(newer).toBeHidden();

    // Muted in the middle of typing: it says so beside the box, and what was typed stays.
    await box.fill('half a thou');
    await call(request, `${at}/mute`, { ...host, seat: me, on: true });
    await expect(chat.getByText('The host muted you')).toBeVisible();
    await expect(box).toBeDisabled();
    await expect(box).toHaveValue('half a thou');
    await shot(page, `${g.game}-muted`);
    await call(request, `${at}/mute`, { ...host, seat: me, on: false });
    await expect(chat.getByText('The host muted you')).toBeHidden();
    await expect(box).toHaveValue('half a thou');

    // The host starts while they're typing: the next keys go nowhere, and a second later they work.
    if (g.ready) for (const s of others) await call(request, `${at}/${g.ready}`, { ...s, ready: true });
    if (g.ready) { await page.getByRole('button', { name: 'Ready!' }).click(); }
    await page.evaluate(() => {
      window.heard = [];
      window.addEventListener('keydown', e => { window.heard.push(e.key); });
    });
    await box.focus();
    await page.keyboard.type('gh');
    await expect(box).toHaveValue(/gh/);
    await page.evaluate(() => { window.heard = []; });
    // The page presses them itself, the moment the lobby is off the screen, so a slow machine can't miss the second.
    await page.evaluate(sel => {
      const look = () => {
        if (document.querySelector(sel).offsetParent) return void requestAnimationFrame(look);
        for (const key of ['e', 'a', 'Enter', ' ', 'Backspace']) (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        window.gotIn = window.heard.slice();
      };
      look();
    }, g.lobby);
    await call(request, `${at}/start`, host);
    await expect(page.locator(g.lobby)).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.gotIn)).toEqual([]);
    if (g.game === 'scuffle') await expect(page.locator('#guess .sc-slot.on')).toHaveCount(0);
    await page.waitForTimeout(1100);
    await page.keyboard.press('Shift');
    expect(await page.evaluate(() => window.heard)).toEqual(['Shift']);
    if (g.game === 'scuffle') {
      await page.keyboard.press((await page.locator('#tiles .sc-tile').first().textContent()).toLowerCase());
      await expect(page.locator('#guess .sc-slot.on')).toHaveCount(1);
    }
    if (g.game === 'trivia') {
      // Its chat goes on beside the question. On a sideways phone it's small, and the box and Send are still whole.
      await page.setViewportSize({ width: 844, height: 390 });
      await expect.poll(() => page.locator('#gameChat .lb-send').evaluate(b => { const r = b.getBoundingClientRect(), c = b.closest('.lb-chat').getBoundingClientRect(); return r.bottom <= c.bottom && r.top >= c.top; })).toBe(true);
      await shot(page, 'trivia-game-844');
      // The turned phone's smaller list still follows along: a new message is in view, with no note over it.
      const list = page.locator('#gameChat .lb-lines');
      const left = () => list.evaluate(n => n.scrollHeight - n.scrollTop - n.clientHeight);
      await expect.poll(left, 'still at the newest').toBeLessThan(3);
      await page.waitForTimeout(10500);      // (five messages in ten seconds is the most one person can send)
      await say(host, 'after the turn');
      await expect(list).toContainText('after the turn');
      await expect.poll(left, 'and it follows along').toBeLessThan(3);
      await expect(page.locator('#gameChat .lb-new')).toBeHidden();
      await page.setViewportSize({ width: 390, height: 844 });
    }
    // The feedback bug is back once there's no chat on the screen, and nothing is left of the note.
    await expect(page.locator('.lb-far')).toBeHidden();
    await shot(page, `${g.game}-game`);
    expect(problems, problems.join('\n')).toEqual([]);
  });
}

// The host's buttons beside a name, in the lobbies that list players a line each.
for (const g of GAMES.filter(x => x.people !== '#lobbySeats')) {
  test(`${g.game}: the host's two buttons are on a short name's line, and together under a long one`, async ({ page, request }) => {
    test.skip(test.info().project.name !== 'phone', 'the sizes are set here, so one project is enough');
    test.setTimeout(60000);
    // The page has to be the host here, so it's handed the host's seat.
    await asGuest(page, g.page);
    const room = await call(page.request, `/${g.game}/rooms`, { name: 'Tina', ...g.make });
    const at = `/${g.game}/rooms/${room.code}`;
    for (const name of ['Sam', 'Maximiliana Rose', 'W'.repeat(16)]) await call(request, `${at}/join`, { name });
    const live = await (await request.get(`/api${at}?playerId=${room.playerId}&token=${room.token}`)).json();
    await page.evaluate(([kind, r, snap]) => {
      const mine = { code: r.code, playerId: r.playerId, token: r.token };
      if (kind === 'rambler') { S.creds = mine; S.mode = 'room'; applyRoomState(snap); return; }
      const key = { scuffle: 'scuffle.room', trivia: 'trivia.room', partdeux: 'pd.room', daredevil: 'dd.room' }[kind];
      sessionStorage.setItem(key, JSON.stringify(mine));
      location.reload();
    }, [g.game, room, live]);
    await expect(page.locator(g.lobby)).toBeVisible();
    await expect(page.locator(`${g.people} .lb-acts`)).toHaveCount(3);
    for (const [w, h] of [[320, 568], [360, 640], [390, 844], [844, 390], [820, 1180], [1280, 800]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(150);
      const rows = await page.locator(`${g.people} .lb-acts`).evaluateAll(list => list.map(a => {
        const row = a.parentElement, R = row.getBoundingClientRect(), [m, x] = [...a.children].map(b => b.getBoundingClientRect());
        const range = document.createRange(), nm = row.querySelector('.nm') || row.firstChild;
        range.selectNodeContents(nm);
        const n = range.getBoundingClientRect();
        return { level: Math.abs(m.top - x.top), apart: x.left - m.right, tall: Math.min(m.height, x.height), right: R.right - x.right, inside: x.right <= R.right + 0.5 && m.left >= R.left,
          sameLine: m.top < n.bottom && m.bottom > n.top, clear: m.left >= n.right || m.top >= n.bottom };
      }));
      const said = `${w}x${h}: ${JSON.stringify(rows)}`;
      for (const r of rows) {
        expect(r.level, said).toBeLessThan(1);
        expect(r.apart, said).toBeGreaterThanOrEqual(6);
        expect(r.tall, said).toBeGreaterThanOrEqual(36);
        expect(r.inside && r.clear, said).toBe(true);
        expect(Math.abs(r.right - rows[0].right), said).toBeLessThan(1);
      }
      if (w > 320 || !g.ready) expect(rows[0].sameLine, said).toBe(true);   // (at 320, "not ready" takes the room there was)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${w}x${h}: nothing runs off the side`).toBe(true);
      await page.locator(g.people).scrollIntoViewIfNeeded();
      await shot(page, `${g.game}-host-${w}x${h}`);
    }
  });
}
