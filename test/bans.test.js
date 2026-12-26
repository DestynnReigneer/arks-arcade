'use strict';

// What a ban from the lobbies covers, and who it must never touch (arcade/removals.js): a guest on the device a
// banned person was just signed in on, and already sitting in another lobby when it starts. Everyone here has the same address,
// the way a whole house does.

async function run({ base }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  // A browser that keeps its cookies. on: another browser whose device this is too.
  function browser(headers0 = {}, on = null) {
    const jar = on ? on.jar : new Map();
    async function call(p, { method = 'GET', body } = {}) {
      const h = { ...headers0 };
      if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
      if (body !== undefined) h['Content-Type'] = 'application/json';
      const res = await fetch(base + '/api' + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
      for (const c of res.headers.getSetCookie()) { const [pair] = c.split(';'); const i = pair.indexOf('='); jar.set(pair.slice(0, i), pair.slice(i + 1)); }
      return { status: res.status, data: await res.json().catch(() => null) };
    }
    return { call, jar, post: (p, body = {}) => call(p, { method: 'POST', body }) };
  }
  async function person(name, on = null) {
    const asked = await browser().post('/profiles/test/signin', { name, avatar: 'shiba:1' });
    return Object.assign(browser({ 'X-Profile-Token': asked.data.token }, on), { id: asked.data.id, name });
  }
  const admin = browser({ 'X-Admin-Token': 'test-admin-token' });
  const seat = t => ({ playerId: t.playerId, token: t.token });
  const wait = ms => new Promise(r => setTimeout(r, ms));

  // The live updates of one seat: every event it's sent.
  async function listen(game, code, s) {
    const stop = new AbortController(), got = [];
    const res = await fetch(`${base}/api/${game}/rooms/${code}/events?playerId=${s.playerId}&token=${s.token}`, { signal: stop.signal });
    (async () => { const td = new TextDecoder(); try { for await (const c of res.body) got.push(td.decode(c)); } catch { /* stopped */ } })();
    return { text: () => got.join(''), stop: () => stop.abort() };
  }

  // Kim removes someone twice in Uh-Oh: Part Deux, and asks for a ban the second time.
  const Kim = await person('Bans Kim');
  async function banned(who) {
    const room = (await Kim.post('/partdeux/rooms', { name: 'x', level: 'kids' })).data;
    let last;
    for (const ban of [false, true]) {
      const s = (await who.post(`/partdeux/rooms/${room.code}/join`, { name: 'x' })).data;
      last = await Kim.post('/removals', { game: 'partdeux', code: room.code, ...seat(room), seat: s.playerId, reason: 'rude', note: 'a test', ban });
    }
    await Kim.post(`/partdeux/rooms/${room.code}/leave`, seat(room));
    const w = (await admin.call('/removals/admin/bans')).data.waiting.find(x => x.id === last.data.id);
    return { asked: last.data.asked, ban: w && w.ban };
  }

  const GAMES = [
    ['rambler', { name: 'Hal' }], ['scuffle', { name: 'Hal', settings: {} }], ['trivia', { name: 'Hal', settings: {} }], ['chess', { name: 'Hal', color: 'white' }],
    ['partdeux', { name: 'Hal', level: 'kids' }], ['daredevil', { name: 'Hal', level: 'kids' }], ['spinsolve', { name: 'Hal', level: 'kids' }]
  ];
  const seated = async (game, code, s) => (await browser().call(`/${game}/rooms/${code}?playerId=${s.playerId}&token=${s.token}`)).status === 200;

  console.log('\n-- a ban reaches the lobbies they\'re already in --');
  const Sal = await person('Bans Sal');
  const Sib = await person('Bans Sib', Sal);      // someone else who signs in on the same device
  const guest = browser({}, Sal);                 // and someone who doesn't
  const Hal = browser();
  const lobbies = [];
  for (const [game, make] of GAMES) {
    const room = (await Hal.post(`/${game}/rooms`, make)).data;
    const mine = (await Sal.post(`/${game}/rooms/${room.code}/join`, { name: 'x' })).data;
    // (Chess has two seats, so nobody else fits there.)
    const others = game === 'chess' ? [] : [(await Sib.post(`/${game}/rooms/${room.code}/join`, { name: 'x' })).data, (await guest.post(`/${game}/rooms/${room.code}/join`, { name: 'Gail' })).data];
    lobbies.push({ game, room, mine, others, live: await listen(game, room.code, mine) });
  }
  // A lobby Sal hosts with someone in it, one of each kind of leaving; a round that's being played; Words with Family.
  const theirs = (await Sal.post('/scuffle/rooms', { name: 'x', settings: {} })).data;
  const inTheirs = (await Hal.post(`/scuffle/rooms/${theirs.code}/join`, { name: 'Hal' })).data;
  const going = (await Hal.post('/rambler/rooms', { name: 'Hal' })).data;
  const inGoing = (await Sal.post(`/rambler/rooms/${going.code}/join`, { name: 'x' })).data;
  await Hal.post(`/rambler/rooms/${going.code}/start`, seat(going));
  // A TV they're signed in on, showing a lobby of every game that can have one, with someone in it.
  const screens = [];
  for (const [game, make] of GAMES.filter(([g]) => !['chess', 'spinsolve'].includes(g))) {
    const room = (await Sal.post(`/${game}/rooms`, { ...make, name: 'TV', screen: true })).data;
    await Hal.post(`/${game}/rooms/${room.code}/join`, { name: 'Hal' });
    screens.push({ game, room, live: await listen(game, room.code, room) });
  }
  const Wes = await person('Bans Wes');
  const wwf = (await Wes.post('/crisscross/games', { seats: 3 })).data;
  const wwfCode = (await browser().call('/crisscross/lobbies')).data;
  const wwfList = (wwfCode && (wwfCode.lobbies || wwfCode)) || [];
  const wwfRow = wwfList.find(l => l.host === 'Bans Wes') || {};
  const joined = await Sal.post(`/crisscross/lobby/${wwfRow.code}/join`);
  ok('they sit in a lobby of every game first', lobbies.every(l => l.mine.playerId) && !!inGoing.playerId && joined.status === 200, JSON.stringify([joined.status, wwfRow]).slice(0, 200));

  const b = await banned(Sal);
  ok('a host asks for the ban', b.asked === true && !!b.ban);
  await wait(100);
  for (const l of lobbies) {
    ok(`${l.game}: they're out of the lobby`, !(await seated(l.game, l.room.code, l.mine)));
    ok(`${l.game}: …and their page is told it was a ban`, l.live.text().includes('event: removed\ndata: {"banned":true}'), l.live.text().slice(-200));
    l.live.stop();
    ok(`${l.game}: nobody else on that device lost their seat, and the host kept the lobby`, (await Promise.all([l.room, ...l.others].map(s => seated(l.game, l.room.code, s)))).every(Boolean));
  }
  for (const s of screens) {
    ok(`${s.game}: the lobby on a TV they're signed in on closes, and the TV is told why`,
      (await browser().call(`/${s.game}/rooms/${s.room.code}?playerId=${s.room.playerId}&token=${s.room.token}`)).status === 404 && s.live.text().includes('event: removed\ndata: {"banned":true}'), s.live.text().slice(-200));
    s.live.stop();
  }
  const passed = (await Hal.call(`/scuffle/rooms/${theirs.code}?playerId=${inTheirs.playerId}&token=${inTheirs.token}`)).data;
  ok('a lobby they hosted goes on with the next player as its host', passed.host === true && passed.players.length === 1, JSON.stringify(passed).slice(0, 200));
  ok('they\'re out of the Words with Family lobby, and its host isn\'t', (await Sal.call(`/crisscross/games/${wwf.id}`)).status === 403 && (await Wes.call(`/crisscross/games/${wwf.id}`)).data.players.length === 1);
  ok('a round that\'s being played is left alone', await seated('rambler', going.code, inGoing));
  await Hal.post(`/rambler/rooms/${going.code}/ready`, seat(going));
  await Sal.post(`/rambler/rooms/${going.code}/ready`, seat(inGoing));
  const again = await Hal.post(`/rambler/rooms/${going.code}/next`, seat(going));
  ok('…and they\'re out before the next one', again.status === 200 && !(await seated('rambler', going.code, inGoing)) && again.data.players.length === 1, JSON.stringify(again.data).slice(0, 200));

  console.log('\n-- guests on their device, and nobody else is locked out --');
  const door = (await Hal.post('/daredevil/rooms', { name: 'Hal', level: 'kids' })).data;
  const tries = who => who.post(`/daredevil/rooms/${door.code}/join`, { name: 'Gail' });
  const LINE = /^Guests can't join or create lobbies on this device for (60|59) more minutes\. Sign in to use one now, or play on your own\.$/;
  await Sal.call('/removals/news');   // their page, open on the device
  let r = await tries(guest);
  ok('signed out on the same device, they can\'t come back as a guest', r.status === 403 && LINE.test(r.data.error), JSON.stringify(r.data));
  ok('…or make a lobby', (await guest.post('/scuffle/rooms', { name: 'x', settings: {} })).status === 403);
  const asks = (await guest.call('/removals/banned')).data;
  ok('…and the page is told before it tries, without naming anyone or a ban', asks.banned === true && LINE.test(asks.line) && !/banned|Sal/.test(asks.line), JSON.stringify(asks));
  ok('…while games of their own still open', (await guest.post('/partdeux/local', { names: ['Gail', 'Pat'], level: 'kids' })).status === 201);
  ok('trying again doesn\'t start the hour over', (await admin.post('/removals/test/age-devices')).status === 200 && (await tries(guest)).status < 300);
  ok('other devices at the same address were never touched', (await tries(browser())).status < 300);
  await Sal.call('/removals/news');
  ok('signed in there again, the hour starts over', (await tries(guest)).status === 403);
  ok('someone else signing in on that device gets in', (await tries(Sib)).status < 300);
  ok('…and it\'s over for guests there too', (await tries(guest)).status < 300);
  ok('the banned person is still out, on any device', (await tries(Sal)).status === 403);
  ok('…and the admin isn\'t, on that device', (await browser({ 'X-Admin-Token': 'test-admin-token' }, Sal).post('/scuffle/rooms', { name: 'Admin', settings: {} })).status === 201);
  await Sal.call('/removals/news');
  await admin.post(`/removals/admin/bans/${b.ban}/decide`, { ban: true, length: '5m' });
  r = await tries(guest);
  ok('a ban shorter than the hour ends it sooner', r.status === 403 && /for [45] more minutes\./.test(r.data.error), JSON.stringify(r.data));
  await admin.post(`/removals/admin/bans/${b.ban}/end`);
  ok('and when the ban is over, guests there are back at once', (await tries(guest)).status < 300);

  console.log('\n-- a guest\'s ban, and an answer that comes after the wait --');
  const Gus = browser();
  const Pam = await person('Bans Pam', Gus);      // signs in on the guest's device
  const spot = (await Hal.post('/scuffle/rooms', { name: 'Hal', settings: {} })).data;
  const gus = (await Gus.post(`/scuffle/rooms/${spot.code}/join`, { name: 'Gus' })).data;
  const pam = (await Pam.post(`/scuffle/rooms/${spot.code}/join`, { name: 'x' })).data;
  const own = (await Gus.post('/trivia/rooms', { name: 'Gus', settings: {} })).data;   // hosting, on their own
  const g = await banned(Gus);
  ok('a banned guest is out of the lobby they were in, and the one they hosted closed', g.asked === true && !(await seated('scuffle', spot.code, gus)) && (await Gus.call(`/trivia/rooms/${own.code}?playerId=${own.playerId}&token=${own.token}`)).status === 404);
  ok('…and whoever is signed in on that device kept their seat', await seated('scuffle', spot.code, pam));
  await Gus.post(`/removals/test/age/${g.ban}`);
  const back = (await Gus.post(`/scuffle/rooms/${spot.code}/join`, { name: 'Gus' }));
  ok('once the day\'s wait is over they can join again', back.status === 200);
  await admin.post(`/removals/admin/bans/${g.ban}/decide`, { ban: true, length: '1h' });
  ok('and a ban given then takes them out', !(await seated('scuffle', spot.code, back.data)) && await seated('scuffle', spot.code, pam));
  await admin.post(`/removals/admin/bans/${g.ban}/end`);
  return { pass, fail };
}

module.exports = { run };
