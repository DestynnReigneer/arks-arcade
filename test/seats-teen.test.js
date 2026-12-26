'use strict';

// A seat in an adult game is no way in for a kid's or a teen's device (arcade/seats.js, arcade/adult-join.js), in
// every game with adult levels: here an adult's account becomes a teen's while they have a seat. On the arcade
// that signs in through the pretend service (fake-arksid.js), because without it nobody can be told apart.

async function run({ base, fake, fetch: ask }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  async function signIn(as) {
    fake.next = as;
    const jar = new Map();
    const cookies = host => [...jar].filter(([k]) => k.startsWith(host + ' ')).map(([k, v]) => `${k.split(' ')[1]}=${v}`).join('; ');
    async function call(path, { body, headers = {} } = {}) {
      let target = base + path;
      for (let hop = 0; hop < 8; hop++) {
        const host = new URL(target).host;
        const res = await ask(target, { method: body ? 'POST' : 'GET', redirect: 'manual', body: body && JSON.stringify(body),
          headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers, ...(cookies(host) ? { Cookie: cookies(host) } : {}) } });
        for (const c of res.headers.getSetCookie()) {
          const [pair] = c.split(';'), i = pair.indexOf('=');
          jar.set(`${host} ${pair.slice(0, i)}`, pair.slice(i + 1));
        }
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { target = new URL(res.headers.get('location'), target).href; continue; }
        const text = await res.text();
        try { return { status: res.status, data: JSON.parse(text) }; } catch { return { status: res.status, data: text }; }
      }
      throw new Error('too many redirects');
    }
    await call('/auth/signin?return=%2F');
    const me = (await call('/api/arksid/me')).data;
    return { post: (path, body = {}, headers = {}) => call(path, { body, headers: { 'X-Profile-Token': me.token, ...headers } }), get: path => call(path, { headers: { 'X-Profile-Token': me.token } }) };
  }

  console.log('\n-- an account that becomes a teen\'s while it has a seat in an adult game --');
  const kim = await signIn('kim'), alex = await signIn('alex');
  const pass18 = { 'X-Adult-Pin': (await kim.post('/api/arksid/adult-pass')).data.pass };
  const GAMES = [
    ['trivia', { settings: { level: 'spicy', count: 5 } }, 'lobby-ready'], ['partdeux', { level: 'spicy' }, 'lobby-ready'], ['daredevil', { level: 'spicy' }, 'lobby-ready'],
    ['spinsolve', { level: 'spicy' }, 'ready'], ['rambler', { profile: 'adult' }, null], ['scuffle', { settings: { dictionary: 'adult' } }, null]
  ];
  const seat = t => ({ playerId: t.playerId, token: t.token });
  // (One address has ten Spin & Solve rooms at once, and the suites before this one left some.)
  for (const l of (await kim.get('/api/spinsolve/lobbies')).data.lobbies) await kim.post(`/api/spinsolve/test/hurry/${l.code}`, { what: 'close' });
  const tables = [];
  for (const [game, make, ready] of GAMES) {
    // One that's going, one Alex left with Back, and one that's still a lobby.
    for (const how of ['going', 'left', 'lobby']) {
      const at = `/api/${game}/rooms`;
      const h = (await kim.post(at, { name: 'Kim', ...make }, pass18)).data;
      if (!h.code) ok(`${game}, ${how}: the lobby opens`, false, JSON.stringify(h));
      const a = (await alex.post(`${at}/${h.code}/join`, { name: 'Alex' })).data;
      if (how !== 'lobby') {
        if (ready) await alex.post(`${at}/${h.code}/${ready}`, { ...seat(a), ready: true });
        const go = await kim.post(`${at}/${h.code}/start`, seat(h), pass18);
        if (go.status !== 200) ok(`${game} starts`, false, JSON.stringify([h, a, go.data]).slice(0, 300));
      }
      if (how === 'left') await alex.post(`${at}/${h.code}/leave`, seat(a));
      tables.push({ game, how, at: `${at}/${h.code}`, h, a });
    }
  }
  // As an adult they get it on another device, in every one of these.
  const second = await signIn('alex');
  for (const t of tables) { const r = await second.post(`${t.at}/seat`); t.was = r.status; t.a = r.data; if (t.how === 'left' && r.status === 200) await second.post(`${t.at}/leave`, seat(r.data)); }
  ok('as an adult, they get their seat on another device', tables.every(t => t.was === 200), JSON.stringify(tables.filter(t => t.was !== 200).map(t => [t.game, t.how, t.was, t.a])));
  const role = fake.users.alex.role;
  try {
    fake.users.alex.role = 'teen';
    const teen = await signIn('alex');
    for (const t of tables) {
      const back = await teen.post(`${t.at}/seat`), join = await teen.post(`${t.at}/join`, { name: 'Alex' });
      ok(`${t.game}, ${t.how}: a teen's device doesn't get the seat, by coming back or by joining`, back.status === 403 && join.status === 403 && !back.data.token && !join.data.token,
        JSON.stringify([back, join]).slice(0, 300));
    }
  } finally { fake.users.alex.role = role; }
  for (const t of tables) await kim.post(`${t.at}/leave`, seat(t.h));
  return { pass, fail };
}

module.exports = { run };
