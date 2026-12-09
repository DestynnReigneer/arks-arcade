'use strict';

// A profile token only counts on the device that is signed in as that person
// (arcade/token-device.js). Runs against the arcade signing in through the
// pretend sign-in service. Every request here is made with the fetch underneath
// the suite's cookie helper (test/token-cookie.js), so a token goes out with
// exactly the cookies the test gives it.

async function run({ base, fake, fetch: bare }) {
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
  async function ask(path, { method = 'GET', token, cookie, body } = {}) {
    const headers = {};
    if (token) headers['X-Profile-Token'] = token;
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await bare(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, text };
  }

  console.log('\n-- a profile token only counts on its own device --');
  const kimPhone = device(), kimLaptop = device(), alexPhone = device(), nobody = device();
  const kim = await kimPhone.signIn('kim');
  const kim2 = await kimLaptop.signIn('kim');
  const alex = await alexPhone.signIn('alex');
  ok('each device that signs in gets a token of its own', !!kim.token && !!kim2.token && !!alex.token && kim.token !== kim2.token && kim.id === kim2.id && kim.id !== alex.id);

  // The ways a token can arrive. Each is tried five ways: on its own device (counts), with no cookie at all,
  // beside another person's cookie, beside the same person's cookie from another device, and with no token.
  // `as(answer)` says whether the arcade treated the request as Kim's.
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
    { what: 'the Continue row', ask: (t, c) => ask('/api/continue/leave', { method: 'POST', token: t, cookie: c, body: { game: 'nothing', id: 'x' } }), as: r => r.status !== 401 && r.status !== 403, same: true },
    { what: 'saving an avatar (the token in the body)', ask: (t, c) => ask(`/api/profiles/${kim.id}`, { method: 'PATCH', cookie: c, body: { token: t, boardShow: 'name' } }), as: r => r.status !== 401 },
    { what: 'a score (the token in the body)', ask: (t, c) => ask('/api/scores/snake', { method: 'POST', cookie: c, body: { score: 10, name: guest(), profileToken: t } }), as: scored },
    { what: 'your own order of the games', ask: (t, c) => ask('/api/stats/arrangement/save', { method: 'POST', cookie: c, body: { token: t, pinned: [], order: null } }), as: r => r.status === 200 },
    { what: 'a Chess lobby', ask: (t, c) => ask('/api/chess/rooms', { method: 'POST', token: t, cookie: c, body: { name: guest() } }), as: seated('chess') },
    { what: 'a Know-It-All lobby', ask: (t, c) => ask('/api/trivia/rooms', { method: 'POST', token: t, cookie: c, body: { name: guest(), settings: { level: 'kids', count: 5 } } }), as: seated('trivia') },
    { what: 'an Uh-Oh: Part Deux lobby', ask: (t, c) => ask('/api/partdeux/rooms', { method: 'POST', token: t, cookie: c, body: { name: guest(), level: 'kids' } }), as: seated('partdeux') },
    { what: 'a Dare Devil lobby', ask: (t, c) => ask('/api/daredevil/rooms', { method: 'POST', token: t, cookie: c, body: { name: guest(), level: 'kids' } }), as: seated('daredevil') },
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
    if (!w.same) ok(`${w.what}: the token counts on the device it was handed to`, await w.as(own) && !(await w.as(none)), `${own.status} ${own.text.slice(0, 120)} | ${none.status} ${none.text.slice(0, 120)}`);
    ok(`${w.what}: it doesn't count with no sign-in cookie`, !(await w.as(noCookie)) && noCookie.status === plain.status, `${noCookie.status} ${noCookie.text.slice(0, 120)}`);
    ok(`${w.what}: …or on a device signed in as someone else`, !(await w.as(others)) && others.status === plain.status, `${others.status} ${others.text.slice(0, 120)}`);
    ok(`${w.what}: …or on the same person's other device`, !(await w.as(otherDevice)) && otherDevice.status === plain.status, `${otherDevice.status} ${otherDevice.text.slice(0, 120)}`);
    ok(`${w.what}: …or on a device nobody is signed in on`, !(await w.as(stranger)) && stranger.status === plain.status, `${stranger.status} ${stranger.text.slice(0, 120)}`);
  }

  // Joining a lobby: the seat takes the name that was typed, not the profile's.
  for (const game of ['chess', 'trivia', 'partdeux', 'daredevil']) {
    const body = game === 'trivia' ? { name: 'Host', settings: { level: 'kids', count: 5 } } : game === 'chess' ? { name: 'Host' } : { name: 'Host', level: 'kids' };
    const made = await ask(`/api/${game}/rooms`, { method: 'POST', body });
    const code = made.data && made.data.code;
    const joined = await ask(`/api/${game}/rooms/${code}/join`, { method: 'POST', token: kim.token, cookie: alexPhone.cookie(), body: { name: 'Walk-in' } });
    const room = await ask(`/api/${game}/rooms/${code}?playerId=${made.data.playerId}&token=${made.data.token}`);
    ok(`joining a ${game} lobby with a token from another device takes a guest's seat`, !!code && joined.status < 300 && room.text.includes('Walk-in') && !room.text.includes('"Kim"'), `${made.status} ${joined.status} ${room.text.slice(0, 200)}`);
  }

  // Feedback reads its own, bigger body, so it has its own check. (The suites before this one may have used up
  // what a device without a profile can send in an hour; being told so shows the same thing.)
  const note = `token device ${Date.now()}`;
  const sent = await ask('/api/comm/feedback', { method: 'POST', cookie: alexPhone.cookie(), body: { kind: 'message', message: note, profileToken: kim.token } });
  const kimsNotes = await ask('/api/comm/mine', { method: 'POST', cookie: kimPhone.cookie(), body: { token: kim.token } });
  ok('feedback sent with a token from another device isn\'t signed with that profile', (sent.status < 300 || /Without a profile/.test(sent.text)) && kimsNotes.status === 200 && !kimsNotes.text.includes(note), `${sent.status} ${sent.text.slice(0, 120)}`);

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
