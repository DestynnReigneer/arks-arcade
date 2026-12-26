'use strict';

// A profile token only counts on the device that is signed in as that person
// (arcade/token-device.js). Runs against an arcade of its own that signs in
// through the pretend sign-in service, with plain fetch, so a token goes out
// with exactly the cookies the test gives it.

async function run({ base, fake, fetch: bare, admin: ADMIN }) {
  let pass = 0;
  let fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };

  // A device: keeps its own cookies and signs in through the pretend service.
  function device() {
    const jar = new Map();
    const cookie = () => [...jar].filter(([k]) => k.startsWith(new URL(base).host + ' ')).map(([k, v]) => `${k.split(' ')[1]}=${v}`).join('; ');
    async function go(url) {
      let target = url.startsWith('http') ? url : base + url;
      for (let hop = 0; hop < 8; hop++) {
        const host = new URL(target).host;
        const mine = [...jar].filter(([k]) => k.startsWith(host + ' ')).map(([k, v]) => `${k.split(' ')[1]}=${v}`).join('; ');
        const res = await bare(target, { headers: mine ? { Cookie: mine } : {}, redirect: 'manual' });
        for (const c of res.headers.getSetCookie()) {
          const [pair] = c.split(';');
          const i = pair.indexOf('=');
          const k = `${host} ${pair.slice(0, i)}`, v = pair.slice(i + 1);
          if (!v || /Expires=Thu, 01 Jan 1970/i.test(c)) jar.delete(k); else jar.set(k, v);
        }
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { target = new URL(res.headers.get('location'), target).href; continue; }
        return res;
      }
      throw new Error('too many redirects');
    }
    async function signIn(as) {
      fake.next = as;
      await go('/auth/signin?return=%2F');
      const me = await (await go('/api/arksid/me')).json();
      return { token: me.token, id: me.profile && me.profile.id, name: me.profile && me.profile.name };
    }
    return { cookie, signIn };
  }

  // One request: a token (in the header, or wherever `body` puts it) and the cookies of one device, or none.
  async function ask(path, { method = 'GET', token, cookie, body, admin = false } = {}) {
    const headers = {};
    if (admin) headers['X-Admin-Token'] = ADMIN;
    if (token) headers['X-Profile-Token'] = token;
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await bare(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, text, setCookie: res.headers.getSetCookie().join('\n') };
  }

  console.log('\n-- a profile token only counts on its own device --');
  const kimPhone = device(), kimLaptop = device(), alexPhone = device(), nobody = device();
  const kim = await kimPhone.signIn('kim');
  const kim2 = await kimLaptop.signIn('kim');
  const alex = await alexPhone.signIn('alex');
  ok('each device that signs in gets a token of its own', !!kim.token && !!kim2.token && !!alex.token && kim.token !== kim2.token && kim.id === kim2.id && kim.id !== alex.id);
  const TD = require('../arcade/token-device');
  ok('the check knows a real token when it sees one', [kim, kim2, alex].every(p => TD.keyIn(p.token) && TD.parse(p.token).id === p.id));

  // The ways a token can arrive. Each is tried five ways: on its own device (counts), with no cookie at all,
  // beside another person's cookie, beside the same person's cookie from another device, and with no token.
  // `as(answer)` says whether the arcade treated the request as Kim's.
  // signIn: a seat in a lobby is whoever is signed in on the device, so the sign-in alone is enough there, on any
  // of Kim's devices. The token still adds nothing on a device that isn't Kim's.
  let n = 0;
  const guest = () => `Zed${++n}`;
  // A lobby's answer only names the seat, so the lobby itself says whose seat it is.
  const seated = game => async r => {
    if (!r.data || !r.data.code) return false;
    const room = await ask(`/api/${game}/rooms/${r.data.code}?playerId=${r.data.playerId}&token=${r.data.token}`);
    return room.text.includes('"Kim"');
  };
  // A score's answer only has its number, so the leaderboard says whose it is.
  const scored = async r => {
    const board = await ask('/api/scores/snake?limit=100');
    const row = (Array.isArray(board.data) ? board.data : board.data.scores || []).find(x => x.id === (r.data && r.data.id));
    return !!row && JSON.stringify(row).includes('Kim');
  };
  const WAYS = [
    { what: 'the trophy page', ask: (t, c) => ask('/api/trophies?summary=1', { token: t, cookie: c }), as: r => r.data && r.data.you === true },
    { what: 'reading a paused game', ask: (t, c) => ask('/api/paused/snake', { token: t, cookie: c }), as: r => r.status === 200 },
    { what: 'keeping a paused game', ask: (t, c) => ask('/api/paused/snake', { method: 'PUT', token: t, cookie: c, body: { data: { v: 1 }, stamp: 'a1b2c3d4e5f6a7b8', line: 'x' } }), as: r => r.status !== 401 },
    { what: 'reading a setting of your own', ask: (t, c) => ask('/api/my-settings/sharks-auto-shoot', { token: t, cookie: c }), as: r => r.status === 200 },
    { what: 'changing a setting of your own', ask: (t, c) => ask('/api/my-settings/sharks-auto-shoot', { method: 'PUT', token: t, cookie: c, body: { value: true } }), as: r => r.status === 200 },
    { what: 'the Continue row', ask: (t, c) => ask('/api/continue/leave', { method: 'POST', token: t, cookie: c, body: { game: 'nothing', id: 'x' } }), as: r => r.status !== 401 && r.status !== 403, same: true },
    { what: 'saving an avatar (the token in the body)', ask: (t, c) => ask(`/api/profiles/${kim.id}`, { method: 'PATCH', cookie: c, body: { token: t, boardShow: 'name' } }), as: r => r.status !== 401 },
    { what: 'a score (the token in the body)', ask: (t, c) => ask('/api/scores/snake', { method: 'POST', cookie: c, body: { score: 10, name: guest(), profileToken: t } }), as: scored },
    { what: 'your own order of the games', ask: (t, c) => ask('/api/stats/arrangement/save', { method: 'POST', cookie: c, body: { token: t, pinned: [], order: null } }), as: r => r.status === 200 },
    { what: 'a Chess lobby', ask: (t, c) => ask('/api/chess/rooms', { method: 'POST', token: t, cookie: c, body: { name: guest() } }), as: seated('chess'), signIn: true },
    { what: 'a Know-It-All lobby', ask: (t, c) => ask('/api/trivia/rooms', { method: 'POST', token: t, cookie: c, body: { name: guest(), settings: { level: 'kids', count: 5 } } }), as: seated('trivia'), signIn: true },
    { what: 'an Uh-Oh: Part Deux lobby', ask: (t, c) => ask('/api/partdeux/rooms', { method: 'POST', token: t, cookie: c, body: { name: guest(), level: 'kids' } }), as: seated('partdeux'), signIn: true },
    { what: 'a Dare Devil lobby', ask: (t, c) => ask('/api/daredevil/rooms', { method: 'POST', token: t, cookie: c, body: { name: guest(), level: 'kids' } }), as: seated('daredevil'), signIn: true },
    { what: 'a Spin & Solve lobby', ask: (t, c) => ask('/api/spinsolve/rooms', { method: 'POST', token: t, cookie: c, body: { name: guest(), level: 'kids' } }), as: seated('spinsolve'), signIn: true },
    { what: 'a Words with Family lobby', ask: (t, c) => ask('/api/crisscross/games', { method: 'POST', token: t, cookie: c, body: { kind: 'online', seats: 2, dictionary: 'kids' } }), as: r => r.status === 201 || r.status === 200 }
  ];
  for (const w of WAYS) {
    const own = await w.ask(kim.token, kimPhone.cookie());
    const none = await w.ask(null, kimPhone.cookie());
    const noCookie = await w.ask(kim.token, null);
    const others = await w.ask(kim.token, alexPhone.cookie());
    const otherDevice = await w.ask(kim.token, kimLaptop.cookie());
    const stranger = await w.ask(kim.token, nobody.cookie());
    const plain = await w.ask(null, null);
    if (w.signIn) ok(`${w.what}: the sign-in is enough, with its token or without it`, await w.as(own) && await w.as(none));
    else if (!w.same) ok(`${w.what}: the token counts on the device it was handed to`, await w.as(own) && !(await w.as(none)), `${own.status} ${own.text.slice(0, 120)} | ${none.status} ${none.text.slice(0, 120)}`);
    ok(`${w.what}: it doesn't count with no sign-in cookie`, !(await w.as(noCookie)) && noCookie.status === plain.status, `${noCookie.status} ${noCookie.text.slice(0, 120)}`);
    ok(`${w.what}: …or on a device signed in as someone else`, !(await w.as(others)) && others.status === plain.status, `${others.status} ${others.text.slice(0, 120)}`);
    if (w.signIn) ok(`${w.what}: …and on the same person's other device it's that device's sign-in that counts`, await w.as(otherDevice));
    else ok(`${w.what}: …or on the same person's other device`, !(await w.as(otherDevice)) && otherDevice.status === plain.status, `${otherDevice.status} ${otherDevice.text.slice(0, 120)}`);
    ok(`${w.what}: …or on a device nobody is signed in on`, !(await w.as(stranger)) && stranger.status === plain.status, `${stranger.status} ${stranger.text.slice(0, 120)}`);
  }

  // Joining a lobby: the seat is the person signed in on that device (Alex), never the one the token names.
  for (const game of ['chess', 'trivia', 'partdeux', 'daredevil']) {
    const body = game === 'trivia' ? { name: 'Host', settings: { level: 'kids', count: 5 } } : game === 'chess' ? { name: 'Host' } : { name: 'Host', level: 'kids' };
    const made = await ask(`/api/${game}/rooms`, { method: 'POST', body });
    const code = made.data && made.data.code;
    const joined = await ask(`/api/${game}/rooms/${code}/join`, { method: 'POST', token: kim.token, cookie: alexPhone.cookie(), body: { name: 'Walk-in' } });
    const room = await ask(`/api/${game}/rooms/${code}?playerId=${made.data.playerId}&token=${made.data.token}`);
    ok(`joining a ${game} lobby with a token from another device takes the seat of whoever is signed in there`, !!code && joined.status < 300 && room.text.includes(`"${alex.name}"`) && !room.text.includes('"Kim"'), `${made.status} ${joined.status} ${room.text.slice(0, 200)}`);
  }

  // Taking your seat on another device (arcade/seats.js): only a device signed in as that person gets it.
  for (const game of ['chess', 'trivia', 'partdeux', 'daredevil', 'spinsolve', 'rambler', 'scuffle']) {
    const body = { name: 'Host', level: 'kids', settings: { level: 'kids', count: 5 } };
    const made = await ask(`/api/${game}/rooms`, { method: 'POST', token: kim.token, cookie: kimPhone.cookie(), body });
    const take = (token, cookie) => ask(`/api/${game}/rooms/${made.data.code}/seat`, { method: 'POST', token, cookie, body: {} });
    const bareToken = await take(kim.token, null), others = await take(kim.token, alexPhone.cookie()), stranger = await take(kim.token, nobody.cookie());
    ok(`${game}: a profile token gets nobody's seat on a device that isn't signed in as them`, bareToken.status === 401 && others.status === 404 && stranger.status === 401 &&
      ![bareToken, others, stranger].some(r => r.data && r.data.token), `${bareToken.status} ${others.status} ${stranger.status}`);
    const mineNow = await take(kim2.token, kimLaptop.cookie());
    ok('…and their own other device gets it', mineNow.status === 200 && mineNow.data.playerId === made.data.playerId && mineNow.data.token !== made.data.token, `${mineNow.status} ${mineNow.text.slice(0, 120)}`);
  }

  // Feedback reads its own, bigger body, so it has its own check.
  const note = `token device ${Date.now()}`;
  const sent = await ask('/api/comm/feedback', { method: 'POST', cookie: alexPhone.cookie(), body: { kind: 'message', message: note, profileToken: kim.token } });
  const kimsNotes = await ask('/api/comm/mine', { method: 'POST', cookie: kimPhone.cookie(), body: { token: kim.token } });
  ok('feedback sent with a token from another device isn\'t signed with that profile', sent.status < 300 && kimsNotes.status === 200 && !kimsNotes.text.includes(note), `${sent.status} ${sent.text.slice(0, 120)}`);

  // The same, with the note kept by the arcade itself (a sign-in service without the feedback inbox): there the
  // name on the note comes from the token. Sent as the admin too, who has no hourly limit on notes, so the
  // suites before this one can't have used it up.
  fake.inboxMissing = true;
  try {
    const kept = `kept here ${Date.now()}`;
    const copied = await ask('/api/comm/feedback', { method: 'POST', admin: true, body: { kind: 'message', message: `${kept} copied`, from: 'Walk-in', profileToken: kim.token } });
    const beside = await ask('/api/comm/feedback', { method: 'POST', admin: true, cookie: alexPhone.cookie(), body: { kind: 'message', message: `${kept} beside`, from: 'Walk-in', profileToken: kim.token } });
    const own = await ask('/api/comm/feedback', { method: 'POST', admin: true, cookie: kimPhone.cookie(), body: { kind: 'message', message: `${kept} own`, from: 'Walk-in', profileToken: kim.token } });
    const items = (await ask('/api/comm/admin/feedback', { admin: true })).data.items || [];
    const from = end => (items.find(i => i.message === `${kept} ${end}`) || {}).from;
    ok('a note the arcade keeps itself is signed with the profile only from that profile\'s own device', copied.status === 201 && beside.status === 201 && own.status === 201 &&
      from('copied') === 'Walk-in' && from('beside') === 'Walk-in' && from('own') === 'Kim', `${copied.status} ${beside.status} ${own.status} ${from('copied')} ${from('beside')} ${from('own')}`);
  } finally { fake.inboxMissing = false; }

  // A sign-in lasts 15 days since it was last used, so the cookie's 15 days start again while it's in use.
  const days = c => { const m = /arcade_me=[^;]+;[^\n]*Max-Age=(\d+)/i.exec(c); return m ? Number(m[1]) / 86400 : 0; };
  const tablet = device();
  const onTablet = await tablet.signIn('kim');
  const meAgain = await ask('/api/arksid/me', { cookie: tablet.cookie() });
  ok('asking who\'s signed in starts the cookie\'s 15 days again', days(meAgain.setCookie) === 15, meAgain.setCookie.slice(0, 160));
  // (Using the device's own token does it too, once a day at the most; test/unit.test.js checks that a request
  // with the device's own token is the one that says so. Right after the page asked, it has been done today.)
  const nextUse = await ask('/api/trophies?summary=1', { token: onTablet.token, cookie: tablet.cookie() });
  ok('…and it isn\'t sent again with every request after that', nextUse.data && nextUse.data.you === true && !/arcade_me=/.test(nextUse.setCookie), nextUse.setCookie.slice(0, 120));
  const noRenew = await ask('/api/trophies?summary=1', { token: onTablet.token, cookie: alexPhone.cookie() });
  const guestAsk = await ask('/api/trophies?summary=1', { cookie: nobody.cookie() });
  ok('a token on someone else\'s device, or no token, renews nothing', !/arcade_me=/.test(noRenew.setCookie) && !/arcade_me=/.test(guestAsk.setCookie));

  // A kid's device and an adult's pass: the answer is the same however the address is spelled.
  const kidTablet = device();
  await kidTablet.signIn('milo');
  const kimPass = (await ask('/api/arksid/adult-pass', { method: 'POST', cookie: kimPhone.cookie(), body: {} })).data.pass;
  const adultSays = await ask('/api/adult-check', { method: 'POST', cookie: kimPhone.cookie(), body: { pin: kimPass } });
  const spellings = ['/api/adult-check', '/api/adult-check/', '/api/ADULT-CHECK', '/api/Adult-Check/', '/api/rambler/unlock', '/api/rambler/unlock/', '/api/rambler/UNLOCK', '/api/Rambler/Unlock/'];
  const kidSays = [];
  for (const path of spellings) for (const pin of [kimPass, [kimPass]]) kidSays.push(await ask(path, { method: 'POST', cookie: kidTablet.cookie(), body: { pin } }));
  ok('an adult\'s pass checks out on the adult\'s own device', !!kimPass && adultSays.data && adultSays.data.ok === true, JSON.stringify(adultSays.data));
  ok('on a kid\'s device it never does, with a slash after the address or capitals in it', kidSays.every(r => r.status === 200 && r.data && r.data.ok === false), kidSays.map(r => `${r.status}:${r.data && r.data.ok}`).join(' '));

  // What must keep working.
  const again = await ask('/api/trophies?summary=1', { token: kim2.token, cookie: kimLaptop.cookie() });
  ok('the same person on a second device uses that device\'s own token', again.data && again.data.you === true);
  const seat = await ask('/api/chess/rooms', { method: 'POST', token: kim.token, cookie: kimPhone.cookie(), body: {} });
  const { code, playerId, token: seatToken } = seat.data || {};
  const look = await ask(`/api/chess/rooms/${code}?playerId=${playerId}&token=${seatToken}`);
  const leave = await ask(`/api/chess/rooms/${code}/leave`, { method: 'POST', cookie: alexPhone.cookie(), body: { playerId, token: seatToken } });
  ok('a seat\'s own token in a room is left alone, with or without cookies', !!seatToken && look.status === 200 && look.text.includes('"Kim"') && leave.status === 200, `${look.status} ${look.text.slice(0, 160)} | ${leave.status} ${leave.text.slice(0, 120)}`);

  // Signing out and in again on the same device: the new token works there, the old one nowhere.
  await bare(base + '/auth/signout', { method: 'POST', headers: { Cookie: kimLaptop.cookie(), 'Content-Type': 'application/json' }, body: '{}' });
  const back = await kimLaptop.signIn('kim');
  const fresh = await ask('/api/trophies?summary=1', { token: back.token, cookie: kimLaptop.cookie() });
  const stale = await ask('/api/trophies?summary=1', { token: kim2.token, cookie: kimLaptop.cookie() });
  ok('after signing out and in again, the new token works on that device and the old one doesn\'t', fresh.data && fresh.data.you === true && stale.data && stale.data.you === false);
  const phoneStill = await ask('/api/trophies?summary=1', { token: kim.token, cookie: kimPhone.cookie() });
  ok('…and the other device stays signed in', phoneStill.data && phoneStill.data.you === true);

  return { pass, fail };
}

module.exports = { run };
