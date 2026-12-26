'use strict';

// A seat in a room follows the person sitting in it (arcade/seats.js), in every
// game with rooms: signed in as the same person on another device they get their
// own seat back, the first device is told and can't play it anymore, and nobody
// else ever gets it. A guest's seat stays with their device.

async function run({ base, only = null }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  // One device: it keeps the arcade's cookies, and is signed in as someone when it has their token.
  function device(token = null) {
    const jar = new Map();
    async function call(p, { method = 'GET', body } = {}) {
      const h = token ? { 'X-Profile-Token': token } : {};
      if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
      if (body !== undefined) h['Content-Type'] = 'application/json';
      const res = await fetch(`${base}/api${p}`, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
      for (const c of res.headers.getSetCookie()) { const [pair] = c.split(';'); const i = pair.indexOf('='); jar.set(pair.slice(0, i), pair.slice(i + 1)); }
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = text; }
      return { status: res.status, data };
    }
    return { call, post: (p, body = {}) => call(p, { method: 'POST', body }) };
  }
  const people = {};
  // Two devices each.
  for (const name of ['Ana', 'Ben', 'Cy']) {
    const { data } = await device().post('/profiles/test/signin', { name: `Seat ${name}`, avatar: 'shiba:1' });
    people[name] = { id: data.id, one: device(data.token), two: device(data.token) };
  }
  const { Ana, Ben, Cy } = people;
  const seat = t => ({ playerId: t.playerId, token: t.token });

  // A live connection: collects the names of the events, and says when it was closed.
  async function listen(path) {
    const stop = new AbortController();
    const res = await fetch(`${base}/api${path}`, { signal: stop.signal });
    const got = { status: res.status, text: '', closed: false, stop: () => stop.abort() };
    got.done = (async () => {
      const read = res.body.getReader(), words = new TextDecoder();
      try { for (;;) { const { value, done } = await read.read(); if (done) break; got.text += words.decode(value); } } catch { /* stopped */ }
      got.closed = true;
    })();
    return got;
  }
  const until = async fn => { for (let i = 0; i < 60; i++) { if (await fn()) return true; await new Promise(r => setTimeout(r, 25)); } return false; };

  const KINDS = [
    { game: 'chess', make: { name: 'Ana', color: 'w' }, ready: 'ready', max: 2, going: s => s.phase === 'playing', move: ['act', { action: 'offer-draw' }], row: /move$/ },
    { game: 'spinsolve', make: { name: 'Ana', level: 'kids' }, ready: 'ready', going: s => s.phase === 'playing', move: ['ready', {}], row: /^(Your move|Round 1 of 3)$/ },
    { game: 'trivia', make: { name: 'Ana', settings: {} }, ready: 'lobby-ready', going: s => s.phase === 'question', move: ['answer', { choice: 0 }], row: /^Question 1 of \d+$/ },
    { game: 'partdeux', make: { name: 'Ana', level: 'kids' }, ready: 'lobby-ready', going: s => !!s.game, hand: s => s.game.players.find(p => p.id === s.you), move: ['act', { action: 'draw', type: 'draw' }], row: /move$/ },
    { game: 'daredevil', make: { name: 'Ana', level: 'kids' }, ready: 'lobby-ready', going: s => !!s.game, move: ['act', { action: 'draw', type: 'draw' }], row: /move$/ },
    { game: 'rambler', make: { name: 'Ana' }, ready: null, going: s => s.state === 'playing', move: ['words', { words: ['CAT'] }], row: /^Playing a round$/ },
    { game: 'scuffle', make: { name: 'Ana', settings: {} }, ready: null, going: s => s.phase === 'playing', move: ['word', { word: 'cat' }], row: /^Round 1 of \d+$/ }
  ].filter(k => !only || only.includes(k.game));

  for (const K of KINDS) {
    console.log(`\n-- ${K.game}: a seat follows the person --`);
    const at = code => `/${K.game}/rooms/${code}`;
    const view = (dev, code, who) => dev.call(`${at(code)}?playerId=${who.playerId}&token=${who.token}`);
    const count = s => (s.seats || s.players).length;
    const rows = async dev => (await dev.call('/continue')).data.games.filter(g => g.game === K.game);

    const host = (await Ana.one.post(`/${K.game}/rooms`, K.make)).data;
    const first = (await Ben.one.post(`${at(host.code)}/join`, { name: 'Ben' })).data;
    const guestDev = device();
    const guest = K.max === 2 ? null : (await guestDev.post(`${at(host.code)}/join`, { name: 'Gus' })).data;
    const before = count((await view(Ana.one, host.code, host)).data);

    // In the lobby first.
    const lobby = await Ben.two.post(`${at(host.code)}/seat`);
    ok('in the lobby, another device signed in as them gets the same seat', lobby.status === 200 && lobby.data.playerId === first.playerId, JSON.stringify(lobby.data).slice(0, 120));
    ok('…and it isn\'t a second player', count((await view(Ana.one, host.code, host)).data) === before);
    const second = (await Ben.one.post(`${at(host.code)}/join`, { name: 'Ben' })).data;
    ok('joining again gives them their own seat too', second.playerId === first.playerId && count((await view(Ana.one, host.code, host)).data) === before, `${before} players`);
    if (K.ready) for (const [dev, who] of [[Ben.one, second], [guestDev, guest]]) if (who) await dev.post(`${at(host.code)}/${K.ready}`, { ...seat(who), ready: true });
    const started = await Ana.one.post(`${at(host.code)}/start`, seat(host));
    ok('the game starts', started.status === 200, JSON.stringify(started.data).slice(0, 200));

    // In the middle of the game.
    const old = second;
    const was = (await view(Ben.one, host.code, old)).data;
    ok('it\'s being played', K.going(was), JSON.stringify(was).slice(0, 200));
    ok('it\'s in their Continue row', (await rows(Ben.one)).some(g => K.row.test(g.detail) && g.href.includes(host.code)), JSON.stringify(await rows(Ben.one)));
    ok('…on their other device too, and in nobody else\'s', (await rows(Ben.two)).length === 1 && !(await rows(Cy.one)).length && !(await rows(guestDev)).length);
    const live = await listen(`${at(host.code)}/events?playerId=${old.playerId}&token=${old.token}`);
    const now = await Ben.two.post(`${at(host.code)}/seat`);
    ok('they pick it up on another device, in the same seat', now.status === 200 && now.data.playerId === old.playerId, JSON.stringify(now.data).slice(0, 120));
    ok('the first device is told, and its live updates stop', await until(() => live.closed) && /event: taken/.test(live.text), live.text.slice(-80));
    live.stop();
    const refused = await view(Ben.one, host.code, old);
    ok('the first device can\'t see the game anymore, and hears why', refused.status === 403 && refused.data.moved === true, JSON.stringify(refused.data).slice(0, 120));
    const [path, body] = K.move;
    const late = await Ben.one.post(`${at(host.code)}/${path}`, { ...seat(old), ...body });
    ok('…or make a move in it', late.status === 403 && late.data.moved === true, `${late.status} ${JSON.stringify(late.data).slice(0, 120)}`);
    ok('…or open its live updates again', (await listen(`${at(host.code)}/events?playerId=${old.playerId}&token=${old.token}`)).status === 403);
    const here = (await view(Ben.two, host.code, now.data)).data;
    ok('the game carries on there as it was', K.going(here) && JSON.stringify(here.game && here.game.hand) === JSON.stringify(was.game && was.game.hand));

    if (K.game === 'rambler') {
      // The words found so far come along.
      const board = here.board;
      const word = await (async () => {
        const solver = require('../rambler/solver.js');
        return [...solver.solve(board, { cols: here.settings.size, rows: here.settings.size }, here.settings.profile, { min: here.minLength }).keys()][0];
      })();
      await Ben.two.post(`${at(host.code)}/words`, { ...seat(now.data), words: [word] });
      now.data = (await Ben.two.post(`${at(host.code)}/seat`)).data;
      const sees = (await view(Ben.two, host.code, now.data)).data;
      ok('the words they found come along', JSON.stringify(sees.mine.map(m => m.word)) === JSON.stringify([word]), JSON.stringify(sees.mine));
      ok('…and nobody else is sent them', !JSON.stringify((await view(Ana.one, host.code, host)).data.players).includes(word) && !(await view(Ana.one, host.code, host)).data.mine.length);
    }

    // Nobody else.
    const cy = await Cy.one.post(`${at(host.code)}/seat`);
    ok('someone else signed in gets nobody\'s seat', cy.status === 404 && !cy.data.token, JSON.stringify(cy.data));
    const nobody = await device().post(`${at(host.code)}/seat`);
    ok('a guest can\'t ask for a seat', nobody.status === 401 && !nobody.data.token, JSON.stringify(nobody.data));
    if (guest) {
      const still = await view(guestDev, host.code, guest);
      ok('a guest\'s own seat is still theirs, on their device', still.status === 200);
      const twin = await device().post(`${at(host.code)}/seat`, { name: 'Gus', playerId: guest.playerId });
      ok('…and naming it from another device gets nothing', twin.status === 401);
    }
    const wrong = await view(Ben.two, host.code, { playerId: old.playerId, token: 'x'.repeat(48) });
    ok('a made-up token isn\'t told the game moved', wrong.status === 403 && !wrong.data.moved);

    // Back and forth: the newest one always has it.
    const back = (await Ben.one.post(`${at(host.code)}/seat`)).data;
    ok('they can take it back, and then the other device is the one that\'s out', (await view(Ben.one, host.code, back)).status === 200 && (await view(Ben.two, host.code, now.data)).data.moved === true);

    // The host too.
    const hostTwo = (await Ana.two.post(`${at(host.code)}/seat`)).data;
    const hv = (await view(Ana.two, host.code, hostTwo)).data;
    ok('the host is still the host on their other device', hostTwo.playerId === host.playerId && (hv.host === true || hv.youAreHost === true));

    // Leaving from Continue gives the seat up.
    const left = await Ben.two.post('/continue/leave', { game: K.game, ref: host.code });
    ok('leaving it from Continue takes it out of the row', left.status === 200 && !left.data.games.some(g => g.game === K.game), JSON.stringify(left.data).slice(0, 160));

    // Someone the host removed has no seat to come back to, on any device.
    const lobby2 = (await Ana.one.post(`/${K.game}/rooms`, K.make)).data;
    const gone = (await Ben.one.post(`${at(lobby2.code)}/join`, { name: 'Ben' })).data;
    const out = await Ana.one.post('/removals', { game: K.game, code: lobby2.code, ...seat(lobby2), seat: gone.playerId, reason: 'rude', note: 'test' });
    const after = await Ben.two.post(`${at(lobby2.code)}/seat`);
    ok('a player the host removed can\'t get the seat back on another device', out.status === 200 && after.status === 404, `${out.status} ${after.status}`);
    await Ana.one.post(`${at(lobby2.code)}/leave`, seat(lobby2));
  }

  // Someone waiting on a ban: a seat in a lobby is no way in, and a game they're already playing goes on.
  console.log('\n-- a ban, and the seat on another device --');
  const Dan = await (async () => {
    const { data } = await device().post('/profiles/test/signin', { name: 'Seat Dan', avatar: 'shiba:1' });
    return { one: device(data.token), two: device(data.token) };
  })();
  const placed = [];
  for (const K of KINDS) {
    const make = async () => {
      const r = (await Cy.one.post(`/${K.game}/rooms`, K.make)).data;
      const d = (await Dan.one.post(`/${K.game}/rooms/${r.code}/join`, { name: 'Dan' })).data;
      return { r, d };
    };
    const waiting = await make(), going = await make();
    const at = `/${K.game}/rooms/${going.r.code}`;
    if (K.ready) await Dan.one.post(`${at}/${K.ready}`, { ...seat(going.d), ready: true });
    await Cy.one.post(`${at}/start`, seat(going.r));
    placed.push({ K, waiting, going });
  }
  const k = KINDS[0];
  for (const ban of [false, true]) {
    const r = (await Ana.one.post(`/${k.game}/rooms`, k.make)).data;
    const d = (await Dan.one.post(`/${k.game}/rooms/${r.code}/join`, { name: 'Dan' })).data;
    const out = await Ana.one.post('/removals', { game: k.game, code: r.code, ...seat(r), seat: d.playerId, reason: 'rude', note: 'test', ban });
    if (ban) ok('Ana asks for a ban', out.data.asked === true, JSON.stringify(out.data));
    await Ana.one.post(`/${k.game}/rooms/${r.code}/leave`, seat(r));
  }
  for (const { K, waiting, going } of placed) {
    const no = await Dan.two.post(`/${K.game}/rooms/${waiting.r.code}/seat`);
    ok(`${K.game}: no seat in a lobby from another device while the admin decides`, [403, 404].includes(no.status) && !no.data.token, `${no.status} ${JSON.stringify(no.data)}`);
    const yes = await Dan.two.post(`/${K.game}/rooms/${going.r.code}/seat`);
    ok('…and the game they were already playing goes on', yes.status === 200 && yes.data.playerId === going.d.playerId, `${yes.status} ${JSON.stringify(yes.data)}`);
  }
  return { pass, fail };
}

module.exports = { run };
