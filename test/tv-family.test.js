'use strict';

// A TV for adults or for kids (ARKS ID contract v26), against the pretend ARKS ID (fake-arksid.js), on a server of
// its own with a short wait before a TV's adult lobbies close (TEST_TV_LEAVE_MS).
//
//   - an adults' TV plays everything; a kids' TV, and one from a service before v26, only the family games;
//   - every way into an adult game is tried on a kids' TV, one by one, and so is going on with each one that was
//     already going when the adult games closed;
//   - a finished score can still be saved;
//   - a TV that joined someone else's lobby hears nothing adult on its live updates after the adult games closed;
//   - the trip through ARKS ID, so one setup is enough: once, never in a loop, and nothing breaks when it fails.

async function run({ base, fake, restart }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : '')); }
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function browser(ua) {
    const jar = new Map();
    async function call(p, { method = 'GET', body, headers = {} } = {}) {
      const h = { ...(ua ? { 'User-Agent': ua } : {}), ...headers };
      if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
      if (body !== undefined) h['Content-Type'] = 'application/json';
      const res = await fetch(base + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        const k = pair.slice(0, i), v = pair.slice(i + 1);
        if (!v || /Expires=Thu, 01 Jan 1970/i.test(c)) jar.delete(k); else jar.set(k, v);
      }
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = text; }
      return { status: res.status, data, location: res.headers.get('location') };
    }
    const post = (p, body = {}, headers = {}) => call(p, { method: 'POST', body, headers });
    // The live updates of one seat: everything that arrives, until they end.
    async function listen(game, r) {
      const stop = new AbortController();
      const res = await fetch(`${base}/api/${game}/rooms/${r.code}/events?playerId=${r.playerId}&token=${r.token}`, { headers: { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }, signal: stop.signal });
      const heard = { text: '', ended: false, status: res.status, stop: () => stop.abort() };
      (async () => {
        const dec = new TextDecoder();
        try { for await (const part of res.body) heard.text += dec.decode(part, { stream: true }); } catch { /* stopped here */ }
        heard.ended = true;
      })();
      await sleep(150);
      return heard;
    }
    return { call, jar, post, listen };
  }
  async function pairAgain(tv) {
    const started = (await tv.post('/api/tv/pair')).data;
    fake.approvePair(started.userCode, tv.as);
    let poll = { status: 'pending' };
    for (let i = 0; i < 12 && poll.status === 'pending'; i++) { await sleep(500); poll = (await tv.call('/api/tv/pair')).data; }
    if (poll.status !== 'approved') throw new Error(`the ${tv.as} TV wasn't set up: ${JSON.stringify(poll)}`);
  }
  async function pair(as, ua) {
    const tv = Object.assign(browser(ua), { as });
    await pairAgain(tv);
    return tv;
  }
  // What the TV's page asks while it shows a code. (An answer a moment old still counts, for 1.5 seconds.)
  const look = async tv => { await sleep(1600); return (await tv.call('/api/tv/state?waiting=1')).data; };
  const passOf = async tv => (await tv.post('/api/arksid/adult-pass')).data.pass || '';
  async function open(tv, by = 'alex') {
    const code = (await tv.post('/api/tv/unlock')).data;
    if (!fake.approveUnlock(code.userCode, by)) throw new Error('the adult games weren\'t opened');
    const st = await look(tv);
    if (!st.adultMode) throw new Error('the TV didn\'t hear that the adult games are open');
    return passOf(tv);
  }
  const tokenOf = async b => (await b.call('/api/arksid/me')).data.token;
  const H = p => ({ 'X-Adult-Pin': p });
  const seat = r => ({ playerId: r.playerId, token: r.token });
  const questions = async (t, key) => (await t.call('/api/trivia/questions?level=spicy&count=5', { headers: H(key) })).status;

  // Every way into something adult: [what it is, the try, which answers its status]. The pass rides where each game carries it.
  const adultTheme = { id: '', words: [] };
  const two = [{ name: 'A' }, { name: 'B' }];
  const DOORS = [
    ['the adult check', async (t, p) => ((await t.post('/api/adult-check', { pin: p })).data.ok ? 200 : 403)],
    ['Wordless: the adult themes', async (t, p) => (await t.call('/api/themes?adult=1', { headers: H(p) })).status],
    ['Wordless: hints for an adult theme', async (t, p) => (await t.call(`/api/wordless/hints?adult=1&theme=${adultTheme.id}&word=${adultTheme.words[0]}`, { headers: H(p) })).status],
    ['Know-It-All: questions', questions],
    ['Know-It-All: a lobby', async (t, p) => (await t.post('/api/trivia/rooms', { name: 'TV', screen: true, settings: { level: 'spicy', count: 5 } }, H(p))).status],
    ['Know-It-All: a lobby, with the pass in the body', async (t, p) => (await t.post('/api/trivia/rooms', { name: 'TV', screen: true, settings: { level: 'spicy', count: 5 }, adultPin: p })).status],
    ['Spin & Solve: a game', async (t, p) => (await t.post('/api/spinsolve/run/start', { level: 'filthy', names: ['Pat'] }, H(p))).status],
    ['Spin & Solve: a lobby', async (t, p) => (await t.post('/api/spinsolve/rooms', { name: 'TV', level: 'spicy' }, H(p))).status],
    ['Dare Devil: on this device', async (t, p) => (await t.post('/api/daredevil/local', { names: ['A', 'B'], level: 'spicy' }, H(p))).status],
    ['Dare Devil: a lobby', async (t, p) => (await t.post('/api/daredevil/rooms', { name: 'TV', screen: true, level: 'spicy' }, H(p))).status],
    ['Uh-Oh: on this device', async (t, p) => (await t.post('/api/partdeux/local', { names: ['A', 'B'], level: 'spicy' }, H(p))).status],
    ['Uh-Oh: a lobby', async (t, p) => (await t.post('/api/partdeux/rooms', { name: 'TV', screen: true, level: 'spicy' }, H(p))).status],
    ['Shuffle Scuffle: on your own', async (t, p) => (await t.post('/api/scuffle/solo', { mode: 'free', dictionary: 'adult', rounds: 3 }, H(p))).status],
    ['Shuffle Scuffle: the unfiltered daily', async (t, p) => (await t.post('/api/scuffle/solo', { mode: 'daily', dictionary: 'adult' }, H(p))).status],
    ['Shuffle Scuffle: a lobby', async (t, p) => (await t.post('/api/scuffle/rooms', { name: 'TV', screen: true, settings: { dictionary: 'adult' } }, H(p))).status],
    ['Rambler: a board', async (t, p) => (await t.post('/api/rambler/board', { size: 4, profile: 'adult' }, H(p))).status],
    ['Rambler: Marathon', async (t, p) => (await t.post('/api/rambler/marathon', { profile: 'adult' }, H(p))).status],
    ['Rambler: the unfiltered daily', async (t, p) => (await t.call('/api/rambler/daily?profile=adult', { headers: H(p) })).status],
    ['Rambler: a lobby', async (t, p) => (await t.post('/api/rambler/rooms', { name: 'TV', screen: true, profile: 'adult' }, H(p))).status],
    ['Words with Family: on this device', async (t, p) => (await t.post('/api/crisscross/games', { kind: 'local', dictionary: 'adult', players: two }, H(p))).status],
    ['Words with Family: as the TV itself', async (t, p) => (await t.post('/api/crisscross/games', { kind: 'local', dictionary: 'adult', players: two }, { ...H(p), 'X-Profile-Token': t.token })).status]
  ];
  const tryAll = async (t, p) => { const out = {}; for (const [what, go] of DOORS) out[what] = await go(t, p); return out; };
  const bad = (got, want) => Object.entries(got).filter(([, s]) => !want(s));
  const opened = s => s === 200 || s === 201, refused = s => s === 403;

  console.log('\n-- a TV for adults --');
  const big = await pair('tv');
  big.token = await tokenOf(big);
  let st = (await big.call('/api/tv/state')).data;
  ok('it says it\'s for adults, with nothing to open', st.tvFor === 'adults' && st.adultMode === null, st);
  const me = (await big.call('/api/arksid/me')).data;
  ok('it counts as an adult, and its role stays a kid\'s', me.adult === true && me.tvFor === 'adults' && me.role === 'kid');
  const bigPass = await passOf(big);
  const list = (await big.call('/api/themes?adult=1', { headers: H(bigPass) })).data;
  Object.assign(adultTheme, Array.isArray(list) ? list.find(t => t.adult) : {});
  ok('its adult themes are in Wordless', !!adultTheme.id);
  const all = await tryAll(big, bigPass);
  ok('every adult game, level and lobby opens with nothing to scan', bad(all, opened).length === 0, bad(all, opened));
  const notNeeded = await big.post('/api/tv/unlock');
  ok('asking for a code anyway says there\'s nothing to open', notNeeded.status === 200 && notNeeded.data.notNeeded === true && notNeeded.data.tvFor === 'adults' && !notNeeded.data.qr, notNeeded.data);

  console.log('\n-- a TV for kids --');
  const kids = await pair('nursery');
  kids.token = await tokenOf(kids);
  st = (await kids.call('/api/tv/state')).data;
  ok('it says it\'s for kids, and the adult games are closed', st.tvFor === 'kids' && st.adultMode === null, st);
  ok('it gets no adult pass', (await kids.post('/api/arksid/adult-pass')).status === 403);
  const guestPass = (await browser().post('/api/arksid/adult-pass')).data.pass;
  for (const [whose, p] of [['no pass', ''], ['a guest\'s pass', guestPass], ['the adults\' TV\'s pass', bigPass]]) {
    const got = await tryAll(kids, p);
    ok(`every adult game, level and lobby is refused with ${whose}`, bad(got, refused).length === 0, bad(got, refused));
  }
  const family = [await kids.call('/api/trivia/questions?level=kids&count=5'), await kids.post('/api/spinsolve/run/start', { level: 'kids', names: ['Pat'] }),
    await kids.post('/api/partdeux/local', { names: ['A', 'B'], level: 'kids' }), await kids.post('/api/rambler/board', { size: 4 }), await kids.post('/api/scuffle/solo', { mode: 'free', dictionary: 'kids', rounds: 3 })];
  ok('the family games all start', family.every(r => opened(r.status)), family.map(r => r.status));
  const adultLobby = (await big.post('/api/partdeux/rooms', { name: 'TV', screen: true, level: 'spicy' }, H(bigPass))).data;
  const joined = await kids.post(`/api/partdeux/rooms/${adultLobby.code}/join`, { name: 'TV' });
  ok('it can\'t join an adult lobby either, and the answer says why', joined.status === 403 && joined.data.error === 'This TV is for kids, so an adult has to open the adult games on it first.', joined.data);
  ok('a kids\' TV that hosts can still remove a player', (await kids.call('/api/removals/me')).data.canRemove === true);
  const fam = (await kids.post('/api/partdeux/rooms', { name: 'TV', screen: true, level: 'kids' })).data;
  const turned = await kids.post(`/api/partdeux/rooms/${fam.code}/settings`, { ...seat(fam), level: 'spicy' }, H(guestPass));
  ok('it can\'t turn its family lobby adult', turned.status === 403, turned.data);

  console.log('\n-- an adult opens the adult games --');
  const pass1 = await open(kids);
  const now1 = await tryAll(kids, pass1);
  ok('then every one of them opens', bad(now1, opened).length === 0, bad(now1, opened));
  st = await look(kids);
  ok('they close 4 hours after the last game', Math.abs(st.adultMode.until - Date.now() - 4 * 3600e3) < 60000 && st.adultMode.by.name === 'Alex', st);

  // A game of each kind going, for after the adult games close.
  const p = H(pass1);
  const room = async (game, body) => { const r = (await kids.post(`/api/${game}/rooms`, { name: 'TV', screen: true, ...body }, p)).data; return { ...r, game }; };
  const rooms = [await room('partdeux', { level: 'spicy' }), await room('daredevil', { level: 'spicy' }), await room('trivia', { settings: { level: 'spicy', count: 5 } }),
    await room('scuffle', { settings: { dictionary: 'adult' } }), await room('rambler', { profile: 'adult' })];
  const deal = (await kids.post('/api/partdeux/local', { names: ['A', 'B'], level: 'spicy' }, p)).data;
  const dare = (await kids.post('/api/daredevil/local', { names: ['A', 'B'], level: 'spicy' }, p)).data;
  const solo = (await kids.post('/api/scuffle/solo', { mode: 'free', dictionary: 'adult', rounds: 3 }, p)).data;
  const board = (await kids.post('/api/rambler/board', { size: 4, profile: 'adult' }, p)).data;
  const mara = (await kids.post('/api/rambler/marathon', { profile: 'adult' }, p)).data;
  const spin = (await kids.post('/api/spinsolve/run/start', { level: 'spicy', names: ['Pat'] }, p)).data;
  const words = (await kids.post('/api/crisscross/games', { kind: 'local', dictionary: 'adult', players: two }, p)).data;
  const goOn = async () => ({
    'Uh-Oh on this device': (await kids.call(`/api/partdeux/local/${deal.id}`, { headers: { 'X-Table-Token': deal.token } })).status,
    'Uh-Oh, again': (await kids.post(`/api/partdeux/local/${deal.id}/rematch`, {}, { 'X-Table-Token': deal.token })).status,
    'Dare Devil on this device': (await kids.post(`/api/daredevil/local/${dare.id}/rematch`, {}, { 'X-Table-Token': dare.token })).status,
    'Shuffle Scuffle': (await kids.post(`/api/scuffle/solo/${solo.gameId}/hold`, { on: false })).status,
    'a word in Rambler': (await kids.post('/api/rambler/check', { boardId: board.boardId, word: 'CAT' })).status,
    'Rambler\'s Marathon': (await kids.post(`/api/rambler/marathon/${mara.id}/hold`, { on: false })).status,
    'Spin & Solve': (await kids.call(`/api/spinsolve/run/${spin.id}`, { headers: p })).status,
    'Words with Family': (await kids.call(`/api/crisscross/games/${words.id}`, { headers: { ...p, 'X-Game-Key': words.key } })).status,
    ...Object.fromEntries(await Promise.all(rooms.map(async r => [`${r.game}'s lobby`, (await kids.call(`/api/${r.game}/rooms/${r.code}?playerId=${r.playerId}&token=${r.token}`)).status])))
  });
  const going = await goOn();
  ok('a game of each kind is going', bad(going, opened).length === 0, bad(going, opened));
  // Someone plays along on their own device, in one of them.
  const phone = browser();
  const sat = (await phone.post(`/api/partdeux/rooms/${rooms[0].code}/join`, { name: 'Pat' })).data;

  // Spin & Solve with every round solved, up to the last one's answer.
  const solved = async () => {
    const g = (await kids.post('/api/spinsolve/run/start', { level: 'spicy', names: ['Pat'] }, p)).data;
    for (let r = 1; r <= g.rounds; r++) {
      const { answer } = (await kids.call(`/api/spinsolve/test/answer/${g.id}`)).data;
      await kids.post(`/api/spinsolve/run/${g.id}/solve`, { guess: answer }, p);
      if (r < g.rounds) await kids.post(`/api/spinsolve/run/${g.id}/next`, {}, p);
    }
    return g.id;
  };
  const over = await solved(), lastRound = await solved();
  await kids.post(`/api/spinsolve/run/${over}/next`, {}, p);
  // Shuffle Scuffle's unfiltered daily, played to its end.
  const daily = (await kids.post('/api/scuffle/solo', { mode: 'daily', dictionary: 'adult' }, p)).data;
  let end = daily;
  for (let i = 0; i < 12 && end.phase !== 'over'; i++) end = (await kids.post(`/api/scuffle/solo/${daily.gameId}/${end.phase === 'playing' ? 'stop' : 'next'}`)).data;
  ok('the unfiltered daily is played to its end', end.phase === 'over', end);

  console.log('\n-- back to the family games --');
  await kids.post('/api/tv/lock');
  const shut = await tryAll(kids, pass1);
  ok('the pass from before opens nothing at all', bad(shut, refused).length === 0, bad(shut, refused));
  ok('not on another device either', await questions(browser(), pass1) === 403 && await questions(browser(), bigPass) === 200);
  const stopped = await goOn();
  ok('and no game that was going goes on', bad(stopped, refused).length === 0, bad(stopped, refused));
  const acted = await Promise.all(rooms.map(async r => [r.game, (await kids.post(`/api/${r.game}/rooms/${r.code}/start`, seat(r))).status]));
  ok('no lobby on the TV can start', acted.every(([, s]) => s === 403), acted);
  const saved = await kids.post(`/api/spinsolve/run/${over}/save`, { name: 'Pat' });
  ok('a finished score is still saved', saved.status === 201, saved.data);
  const results = await kids.post(`/api/spinsolve/run/${lastRound}/next`);
  ok('a game with its last round solved still gets to its results, and its score is saved', results.status === 200 && results.data.state.phase === 'over' &&
    (await kids.post(`/api/spinsolve/run/${lastRound}/save`, { name: 'Pat' })).status === 201, results.data);
  ok('the finished daily is saved too', (await kids.post(`/api/scuffle/solo/${daily.gameId}/save`, { name: 'Pat' })).status === 201);
  ok('Rambler\'s Marathon can be finished', (await kids.post(`/api/rambler/marathon/${mara.id}/finish`)).status === 200);
  await sleep(3000);
  const gone = await Promise.all(rooms.map(async r => [r.game, (await phone.call(`/api/${r.game}/rooms/${r.code}?playerId=${r.playerId}&token=${r.token}`)).status]));
  ok('a moment later its adult lobbies are closed, in every game', gone.every(([, s]) => s === 404), gone);
  ok('also for who played along on their own device', (await phone.call(`/api/partdeux/rooms/${rooms[0].code}?playerId=${sat.playerId}&token=${sat.token}`)).status === 404);
  ok('a family lobby on the TV stays', (await kids.call(`/api/partdeux/rooms/${fam.code}?playerId=${fam.playerId}&token=${fam.token}`)).status === 200);
  ok('and the adults\' TV\'s lobby isn\'t touched', (await big.call(`/api/partdeux/rooms/${adultLobby.code}?playerId=${adultLobby.playerId}&token=${adultLobby.token}`)).status === 200);

  {
    const key = await open(kids);
    // ARKS ID never hears about it, and says at the next check that they're still open.
    const still = new Map(fake.adult);
    await kids.post('/api/tv/lock');
    for (const [id, m] of still) fake.adult.set(id, m);
    st = await look(kids);
    ok('closed on the TV stays closed, even if ARKS ID didn\'t hear about it', st.adultMode === null && await questions(kids, key) === 403, st);
    await sleep(5);
    ok('and an adult can open them again', await questions(kids, await open(kids)) === 200);
    await kids.post('/api/tv/lock');
  }

  console.log('\n-- results stay on the screen --');
  {
    const key = await open(kids, 'kim');
    const r = (await kids.post('/api/trivia/rooms', { name: 'TV', screen: true, settings: { level: 'cheeky', count: 5, style: 'turns', seconds: 10 } }, H(key))).data;
    const at = async () => (await kids.call(`/api/trivia/rooms/${r.code}?playerId=${r.playerId}&token=${r.token}`)).data;
    await kids.post(`/api/trivia/rooms/${r.code}/seats`, { ...seat(r), name: 'Pat' });
    await kids.post(`/api/trivia/rooms/${r.code}/start`, seat(r));
    let s = await at();
    for (let i = 0; i < 40 && s.phase !== 'over'; i++) {
      await kids.post(`/api/trivia/rooms/${r.code}/${s.phase === 'ready' ? 'ready' : s.phase === 'question' ? 'answer' : 'next'}`, { ...seat(r), choice: 0, seat: s.players[0].id });
      s = await at();
    }
    ok('a game on the TV is played to its end', s.phase === 'over', s.phase);
    await kids.post('/api/tv/lock');
    await sleep(3000);
    ok('the adult games close, and its results can still be looked at', (await at()).phase === 'over');
    ok('but it can\'t be played again', (await kids.post(`/api/trivia/rooms/${r.code}/start`, seat(r))).status === 403);
    ok('and the lobby can be left', (await kids.post(`/api/trivia/rooms/${r.code}/leave`, seat(r))).status === 200);
  }

  console.log('\n-- a TV that joined someone else\'s lobby --');
  {
    const phone = browser();   // a guest's own device, which may host adult games
    const ap = H((await phone.post('/api/arksid/adult-pass')).data.pass);
    // [game, a family lobby, what turns it adult, is this update adult?]
    const LOBBIES = [
      ['partdeux', { name: 'Gus', level: 'kids' }, { level: 'spicy' }, '"level":"spicy"'],
      ['daredevil', { name: 'Gus', level: 'kids' }, { level: 'spicy' }, '"level":"spicy"'],
      ['scuffle', { name: 'Gus', settings: { dictionary: 'kids' } }, { settings: { dictionary: 'adult' } }, '"dictionary":"adult"'],
      ['rambler', { name: 'Gus', profile: 'kids' }, { profile: 'adult' }, '"profile":"adult"'],
      ['spinsolve', { name: 'Gus', level: 'kids' }, { level: 'spicy' }, '"level":"spicy"']
    ];
    const signOut = async () => { for (const s of fake.sessions.values()) if (s.key === 'nursery') s.valid = false; await look(kids); };
    const WAYS = [
      ['the adult games close', async () => { await open(kids); }, async () => { await kids.post('/api/tv/lock'); }],
      ['an admin switches the TV to kids', async () => { fake.users.nursery.tvFor = 'adults'; await look(kids); }, async () => { fake.users.nursery.tvFor = 'kids'; await look(kids); }],
      ['the TV is signed out', async () => { await open(kids); }, signOut]
    ];
    for (const [what, before, close] of WAYS) {
      await before();
      // Family lobbies, which turn adult afterwards, and an adult Know-It-All game that's over.
      const fams = [];
      for (const [game, made, turn, mark] of LOBBIES) {
        const host = (await phone.post(`/api/${game}/rooms`, made)).data;
        const tv = (await kids.post(`/api/${game}/rooms/${host.code}/join`, { name: 'TV' })).data;
        fams.push({ game, host, turn, mark, tv, heard: await kids.listen(game, { code: host.code, ...tv }) });
      }
      const quiz = (await phone.post('/api/trivia/rooms', { name: 'Gus', settings: { level: 'cheeky', count: 5, style: 'together', seconds: 10 } }, ap)).data;
      const quizTv = (await kids.post(`/api/trivia/rooms/${quiz.code}/join`, { name: 'TV' })).data;
      const inTv = { code: quiz.code, playerId: quizTv.playerId, token: quizTv.token };
      await kids.post(`/api/trivia/rooms/${quiz.code}/lobby-ready`, seat(inTv));
      await phone.post(`/api/trivia/rooms/${quiz.code}/start`, seat(quiz));
      const at = async () => (await phone.call(`/api/trivia/rooms/${quiz.code}?playerId=${quiz.playerId}&token=${quiz.token}`)).data;
      let s = await at();
      for (let i = 0; i < 30 && s.phase !== 'over'; i++) { await phone.post(`/api/trivia/rooms/${quiz.code}/next`, seat(quiz)); s = await at(); }
      const quizHeard = await kids.listen('trivia', inTv);
      ok(`${what}: before that, the TV is in all six, and the game it joined is over`, s.phase === 'over' && quizHeard.text.includes('"phase":"over"') && !quizHeard.ended && fams.every(f => f.heard.status === 200 && f.heard.text.length > 100 && !f.heard.ended),
        [s.phase, quizHeard.status, fams.map(f => [f.game, f.heard.status, f.heard.ended])]);
      await close();
      await sleep(300);
      ok(`${what}: its seat in the adult game is gone at once, results and all, and its live updates end`, quizHeard.ended && quizHeard.text.includes('event: moved\ndata: {"why":"tv"}'), quizHeard.text.slice(-200));
      const sofar = quizHeard.text.length;
      const again = await phone.post(`/api/trivia/rooms/${quiz.code}/start`, seat(quiz));
      await sleep(300);
      ok(`${what}: the host plays again, and nothing of it reaches the TV`, again.status === 200 && (await at()).phase !== 'over' && quizHeard.text.length === sofar && !(await at()).players.some(x => x.id === inTv.playerId), again.data);
      ok(`${what}: it's still in the family lobbies`, fams.every(f => !f.heard.ended), fams.map(f => [f.game, f.heard.ended]));
      for (const f of fams) f.turned = (await phone.post(`/api/${f.game}/rooms/${f.host.code}/settings`, { ...seat(f.host), ...f.turn }, ap)).status;
      await sleep(300);
      ok(`${what}: a host turning one adult moves the TV out first, in every game`, fams.every(f => f.turned === 200 && f.heard.ended && f.heard.text.includes('event: moved') && !f.heard.text.includes(f.mark)),
        fams.map(f => [f.game, f.turned, f.heard.ended, f.heard.text.includes(f.mark)]));
      for (const f of fams) { f.heard.stop(); await phone.post(`/api/${f.game}/rooms/${f.host.code}/leave`, seat(f.host)); }
      quizHeard.stop();
      await phone.post(`/api/trivia/rooms/${quiz.code}/leave`, seat(quiz));
    }
    await pairAgain(kids);
    kids.token = await tokenOf(kids);
  }

  console.log('\n-- the lobby\'s Ready, chat and Mute, and Words with Family\'s list --');
  {
    const key = await open(kids);
    for (const game of ['partdeux', 'daredevil']) {
      const r = (await kids.post(`/api/${game}/rooms`, { name: 'TV', screen: true, level: 'spicy' }, H(key))).data;
      const words = async () => Object.fromEntries(await Promise.all(['lobby-ready', 'chat', 'mute'].map(async x => [x, (await kids.post(`/api/${game}/rooms/${r.code}/${x}`, { ...seat(r), text: 'hi', seat: 'x' })).data.error || 'ok'])));
      const openWords = await words();
      await kids.post('/api/tv/lock');
      const shutWords = await words();
      ok(`${game}: Ready, the chat and Mute are refused like the rest once they close`, openWords['lobby-ready'] === 'ok' && openWords.chat === 'ok' && Object.values(shutWords).every(e => /^This TV is for kids/.test(e)), [openWords, shutWords]);
      await open(kids);
    }
    // A game of the TV's own on the unfiltered list (made with its profile), and one on the family list.
    const mineOf = async () => (await kids.call('/api/crisscross/mine', { headers: { 'X-Profile-Token': kids.token } })).data.games.map(g => g.dictionary).sort().join();
    for (const dictionary of ['adult', 'kids']) await kids.post('/api/crisscross/games', { kind: 'online', dictionary, openSeats: 1 }, { ...H(await passOf(kids)), 'X-Profile-Token': kids.token });
    const openList = await mineOf();
    await kids.post('/api/tv/lock');
    ok('Words with Family lists a kids\' TV\'s unfiltered games only while the adult games are open', openList === 'adult,kids' && (await mineOf()) === 'kids', [openList, await mineOf()]);
  }

  console.log('\n-- the arcade restarts --');
  {
    const key = await open(kids);
    const r = (await kids.post('/api/partdeux/rooms', { name: 'TV', screen: true, level: 'spicy' }, H(key))).data;
    const fam2 = (await kids.post('/api/partdeux/rooms', { name: 'TV', screen: true, level: 'kids' })).data;
    await sleep(1500);   // (written down within a moment)
    // Meanwhile the adult games close.
    fake.adult.clear();
    await restart();
    const there = async x => (await browser().call(`/api/partdeux/rooms/${x.code}?playerId=${x.playerId}&token=${x.token}`)).status;
    const came = await there(r);
    await kids.call('/api/tv/state');
    await sleep(3000);
    ok('the adult lobby that came back closes once ARKS ID says they aren\'t open, and the family one stays', came === 200 && (await there(r)) === 404 && (await there(fam2)) === 200, [came, await there(r), await there(fam2)]);
  }

  console.log('\n-- an admin changes who it\'s for, while it\'s signed in --');
  const pass3 = await open(kids);
  // (ARKS ID closes the adult games itself when that changes.)
  fake.users.nursery.tvFor = 'adults';
  fake.adult.clear();
  st = await look(kids);
  ok('from kids to adults: everything is open, with nothing to close', st.tvFor === 'adults' && st.adultMode === null && await questions(kids, pass3) === 200, st);
  const r3 = (await kids.post('/api/daredevil/rooms', { name: 'TV', screen: true, level: 'spicy' }, H(pass3))).data;
  fake.users.nursery.tvFor = 'kids';
  st = await look(kids);
  ok('from adults to kids: the family games, and the old pass is no good', st.tvFor === 'kids' && await questions(kids, pass3) === 403, st);
  await sleep(3000);
  ok('the adult lobby it was showing is closed', (await phone.call(`/api/daredevil/rooms/${r3.code}?playerId=${r3.playerId}&token=${r3.token}`)).status === 404);

  console.log('\n-- games start the 4 hours again, and the time can run out --');
  {
    const key = await open(kids);
    for (const m of fake.adult.values()) m.until = Date.now() + 60000;
    const low = (await look(kids)).adultMode.until;
    const a = (await kids.post('/api/tv/activity')).data;
    ok('a game being played starts the 4 hours again', a.sent === true && a.adultMode.until > low + 3 * 3600e3, a);
    ok('the next one within a minute isn\'t sent', (await kids.post('/api/tv/activity')).data.sent === false);
    for (const m of fake.adult.values()) m.until = Date.now() + 2600;
    await look(kids);
    ok('they stay open until the last moment', await questions(kids, key) === 200);
    await sleep(1500);
    ok('and close once the time is up, without asking ARKS ID', await questions(kids, key) === 403 && (await kids.call('/api/tv/state')).data.adultMode === null);
  }

  console.log('\n-- ARKS ID is away --');
  {
    const key = await open(kids);
    fake.sessionDown = true;
    st = await look(kids);
    ok('a kids\' TV goes back to the family games', st.adultMode === null && await questions(kids, key) === 403, st);
    await look(big);
    ok('an adults\' TV keeps its games', await questions(big, bigPass) === 200);
    fake.sessionDown = false;
    await sleep(10500);
    st = (await kids.call('/api/tv/state?waiting=1')).data;
    ok('once it\'s back, so are the adult games that were open', !!st.adultMode && await questions(kids, key) === 200, st);
    await kids.post('/api/tv/lock');
  }

  console.log('\n-- the TV app before its TV is set up --');
  {
    const fresh = browser('Mozilla/5.0 (Linux; Android 11) ARKS-TV/1.0.0');
    ok('it gets no adult pass, and can\'t use a guest\'s', (await fresh.post('/api/arksid/adult-pass')).status === 403 && await questions(fresh, guestPass) === 403);
    const said = (await fresh.post('/api/arksid/adult-pass')).data.error;
    ok('it\'s told to set up the TV first, not that it\'s for kids', said === 'Set up this TV first. Then you can choose the adult games on it.', said);
    ok('a guest on their own device still gets one', (await browser().post('/api/arksid/adult-pass')).status === 200);
  }

  console.log('\n-- the trip through ARKS ID --');
  // The TV's browser following the trip, one stop at a time. -> where each stop sent it.
  async function trip(tv, back = '/trivia.html?tv=1') {
    const out = await tv.call(`/auth/tv/open?return=${encodeURIComponent(back)}`);
    if (!out.location.startsWith(fake.base)) return [out.location];
    const from = await fetch(out.location, { redirect: 'manual' });
    const cb = new URL(from.headers.get('location'));
    const home = await tv.call(cb.pathname + cb.search);
    return [out.location, cb.pathname, home.location];
  }
  const asks = () => fake.tvCalls.filter(c => c === '/api/app/tv/open').length;
  const told = async tv => (await tv.call('/api/tv/state')).data.trip;
  {
    const tv = await pair('bunk');
    await open(tv);
    ok('a TV that\'s signed in is told to make it', (await told(tv)) === true);
    fake.tripFails = true;
    let stops = await trip(tv);
    ok('the arcade\'s server sends it there, with where to come back to', stops[0].startsWith(`${fake.base}/signin/tv?app=arcade&ticket=`) && /&return=%2Ftrivia\.html%3Ftv%3D1&state=/.test(stops[0]));
    ok('ARKS ID says no: the TV carries on where it was', stops[2] === '/trivia.html?tv=1' && (await tv.call('/api/tv/state')).data.signedIn === true, stops[2]);
    ok('it doesn\'t count as done, and it isn\'t told to go again yet', tv.jar.get('arcade_tvtrip').endsWith('.tried') && (await told(tv)) === false);
    const n = asks();
    ok('going anyway sends it straight back, so there\'s no loop', (await trip(tv)).length === 1 && asks() === n);
    tv.jar.delete('arcade_tvtrip');
    ok('not even when its browser forgets', (await told(tv)) === false && (await trip(tv)).length === 1 && asks() === n);
    fake.tripFails = false;
    await pairAgain(tv);
    const key = await open(tv);
    ok('set up again, it goes again', (await told(tv)) === true);
    const held = fake.sessions.size;
    stops = await trip(tv, '/');
    st = (await tv.call('/api/tv/state')).data;
    ok('it comes back with a code for the same TV and the same session', stops[2] === '/' && st.signedIn && st.tv.name === 'Bunk room TV' && fake.sessions.size === held, stops.slice(1));
    ok('the adult games stay open, and the pass from before the trip still works', !!st.adultMode && await questions(tv, key) === 200);
    ok('it\'s done, and never asked for again', st.trip === false && tv.jar.get('arcade_tvtrip').endsWith('.done') && (await trip(tv)).length === 1);
    ok('it only ever comes back to the arcade', (await tv.call('/auth/tv/open?return=https://example.com/')).location === '/');
    const pages = await Promise.all(['/api/tv/state', '/api/arksid/me', '/api/tv/pair'].map(async u => JSON.stringify((await tv.call(u)).data)));
    ok('the page never sees the address', !pages.some(x => /ticket|signin\/tv/.test(x)));
  }
  {
    const tv = await pair('den');
    fake.tripDown = true;
    ok('ARKS ID can\'t give an address: straight back, still signed in', (await trip(tv, '/')).join() === '/' && (await tv.call('/api/tv/state')).data.signedIn === true && (await told(tv)) === false);
    fake.tripDown = false;
    await pairAgain(tv);
    fake.tripAs = 'alex';
    const stops = await trip(tv, '/');
    fake.tripAs = null;
    const held = (await tv.call('/api/arksid/me')).data.signedIn;
    st = (await tv.call('/api/tv/state')).data;
    ok('a code for anyone but this TV changes nothing, and doesn\'t count as done', stops[2] === '/' && st.tv && st.tv.name === 'Den TV' && held && tv.jar.get('arcade_tvtrip').endsWith('.tried'), stops.slice(1));
  }
  {
    const person = browser();
    fake.next = 'alex';
    const to = await person.call('/auth/signin?return=%2F');
    const from = new URL((await fetch(to.location, { redirect: 'manual' })).headers.get('location'));
    await person.call(from.pathname + from.search);
    const n = asks();
    ok('it never happens on a person\'s device', (await person.call('/api/arksid/me')).data.signedIn === true && (await told(person)) === false && (await trip(person, '/')).join() === '/' && asks() === n);
    ok('or for nobody', (await browser().call('/auth/tv/open?return=%2F')).location === '/' && asks() === n);
  }
  {
    // The code is for this TV, but for another sign-in of it; then a user the arcade can't read, so nothing starts.
    const tv = await pair('den');
    fake.tripSession = 's_' + 'a'.repeat(24);
    const other = await trip(tv, '/trivia.html');
    fake.tripSession = null;
    ok('a code for another sign-in of the same TV changes nothing', other[2] === '/trivia.html' && (await tv.call('/api/tv/state')).data.signedIn === true && tv.jar.get('arcade_tvtrip').endsWith('.tried'), other.slice(1));
    await pairAgain(tv);
    fake.tripBroken = true;
    const broken = await trip(tv, '/trivia.html');
    fake.tripBroken = false;
    ok('a trip whose sign-in can\'t start goes back where it was', broken[2] === '/trivia.html' && (await tv.call('/api/tv/state')).data.signedIn === true, broken.slice(1));
    // This browser lost the cookie that says it's on a trip.
    const lost = (await tv.call('/auth/callback?error=signin_needed&return=%2Ftrivia.html&state=tvtrip_abc')).location;
    const plain = (await tv.call('/auth/callback?code=' + 'a'.repeat(43) + '&return=%2Ftrivia.html&state=abc')).location;
    ok('a trip is known by its state too, for where it lands; any other sign-in lands as before', lost === '/trivia.html' && plain === '/?signin=failed', [lost, plain]);
  }
  {
    // An hour later, with a clock of the test's own.
    const express = require('express');
    let t = 1e12, calls = 0;
    const tvMe = { tv: true, sessionId: 's_x', tvFor: 'kids', adultMode: null, profile: { name: 'TV' }, account: { user_id: 'u_x' } };
    const arks = {
      client: { url: 'https://id.example', tvCall: async () => { calls++; return { status: 200, data: { openUrl: 'https://id.example/signin/tv?app=arcade&ticket=t' } }; } },
      whenTrip() {}, whenFamily() {}, current: async () => tvMe, cleanReturn: () => '/', tripUrl: (req, res, url) => `${url}&state=s`
    };
    const visit = async trip => {
      const app = express().use(require('../arcade/tv').createTv({ arks, now: () => t, trip }).routes());
      const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
      const at = `http://127.0.0.1:${server.address().port}`;
      return { go: async () => (await fetch(`${at}/auth/tv/open`, { redirect: 'manual' })).headers.get('location'), state: async () => (await fetch(`${at}/api/tv/state`)).json(), close: () => server.close() };
    };
    const on = await visit(true);
    const first = await on.go(), second = await on.go();
    t += 59 * 60e3;
    const third = await on.go();
    t += 2 * 60e3;
    const fourth = await on.go();
    on.close();
    ok('after one that didn\'t work it\'s tried again an hour later, not sooner', first.includes('ticket') && second === '/' && third === '/' && fourth.includes('ticket') && calls === 2, [second, third, calls]);
    const off = await visit(false);
    ok('turned off, nobody is sent anywhere', (await off.go()) === '/' && (await off.state()).trip === false && calls === 2);
    off.close();
  }

  console.log('\n-- asking whether it\'s a kids\' TV leaves everyone else alone --');
  {
    const db = new (require('node:sqlite').DatabaseSync)(require('path').join(__dirname, '..', 'data', 'test-tv.db'));
    const age = () => db.prepare('UPDATE arcade_signins SET checked_at = checked_at - 600000').run();
    const used = () => JSON.stringify(db.prepare('SELECT token_hash, used_at FROM arcade_signins ORDER BY token_hash').all());
    const person = browser();
    fake.next = 'alex';
    const from = new URL((await fetch((await person.call('/auth/signin?return=%2F')).location, { redirect: 'manual' })).headers.get('location'));
    await person.call(from.pathname + from.search);
    const me = (await person.call('/api/arksid/me')).data;
    const asPerson = { 'X-Profile-Token': me.token };
    const lobby = (await person.post('/api/partdeux/rooms', { name: 'Alex', level: 'spicy' }, H(await passOf(person)))).data;
    ok('someone signed in has an adult lobby going', me.signedIn === true && !!lobby.code, [me, lobby]);
    const pages = async (t, h) => [(await t.call('/api/crisscross/turns', { headers: h })).status, (await t.call('/api/crisscross/mine', { headers: h })).status];
    const kidsPages = { 'X-Profile-Token': await tokenOf(kids) };
    for (const [whose, t, h] of [['a person\'s', person, asPerson], ['a kids\' TV\'s', kids, kidsPages]]) {
      age();
      const touches = fake.sessionTouches, before = used(), got = await pages(t, h);
      ok(`${whose} open page asking for their games doesn't count as using the arcade`, got.join() === '200,200' && fake.sessionTouches === touches && used() === before, [got, fake.sessionTouches - touches]);
    }
    const timed = async go => { const t0 = Date.now(), status = (await go()).status; return { status, ms: Date.now() - t0 }; };
    const view = t => () => t.call(`/api/partdeux/rooms/${lobby.code}?playerId=${lobby.playerId}&token=${lobby.token}`);
    age();
    fake.sessionHangs = true;
    const quick = [await timed(view(person)), await timed(view(person)), await timed(() => person.call('/api/crisscross/turns', { headers: asPerson }))];
    const tvThen = (await view(kids)()).status;
    fake.sessionHangs = false;
    ok('when ARKS ID never answers, a person\'s adult lobby doesn\'t wait for it', quick.every(q => q.status === 200 && q.ms < 1000), quick);
    ok('…and a kids\' TV is still refused', tvThen === 403, tvThen);
    db.close();
  }

  console.log('\n-- a service from before v26 --');
  {
    fake.v25 = true;
    const tv = await pair('tv');
    st = (await tv.call('/api/tv/state')).data;
    ok('a TV it says nothing about counts as a kids\' TV', st.signedIn && st.tvFor === 'kids', st);
    const got = await tryAll(tv, guestPass);
    ok('with the family games only', bad(got, refused).length === 0, bad(got, refused));
    ok('an adult can still open the adult games on it', await questions(tv, await open(tv)) === 200);
    ok('it doesn\'t know the trip: the TV carries on', (await trip(tv, '/')).join() === '/' && (await tv.call('/api/tv/state')).data.signedIn === true);
    fake.v25 = false;
    ok('and it hears that it\'s for adults once the service is newer', (await look(tv)).tvFor === 'adults');
  }
  fake.next = 'milo';
  return { pass, fail };
}

module.exports = { run };
