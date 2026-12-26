'use strict';

// Back in the middle of a game on several devices (arcade/away.js), in every game that has it: someone signed in
// keeps their seat, the others play on without waiting for them, and opening the game again puts them back.

async function run({ base }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  // One device: it keeps the arcade's cookies, and is signed in as someone when it has their token.
  function device(token = null) {
    const jar = new Map();
    async function call(p, { method = 'GET', body } = {}) {
      const h = { ...(token ? { 'X-Profile-Token': token } : {}), 'X-Adult-Pin': '246810' };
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
  for (const name of ['Ana', 'Ben', 'Cy']) {
    const { data } = await device().post('/profiles/test/signin', { name: `Away ${name}`, avatar: 'shiba:1' });
    people[name] = { one: device(data.token), two: device(data.token), profile: data.id };
  }
  const { Ana, Ben, Cy } = people;
  const until = async fn => { for (let i = 0; i < 80; i++) { if (await fn()) return true; await new Promise(r => setTimeout(r, 25)); } return false; };
  const lives = [];
  // A game with everyone in it, and each player's page open (the arcade counts who's connected).
  async function table(game, make, players, { ready = null } = {}) {
    const at = code => `/${game}/rooms/${code}`;
    const [[hostName, hostDev], ...others] = players;
    const h = (await hostDev.post(`/${game}/rooms`, { name: hostName, ...make })).data;
    const t = { game, code: h.code, at: at(h.code), who: { [hostName]: { dev: hostDev, ...h } } };
    for (const [name, dev] of others) {
      const r = (await dev.post(`${t.at}/join`, { name })).data;
      t.who[name] = { dev, ...r };
      if (ready) await dev.post(`${t.at}/${ready}`, { playerId: r.playerId, token: r.token, ready: true });
    }
    const creds = w => ({ playerId: w.playerId, token: w.token });
    t.creds = name => creds(t.who[name]);
    t.post = (name, path, body = {}) => t.who[name].dev.post(`${t.at}/${path}`, { ...creds(t.who[name]), ...body });
    t.see = async name => (await t.who[name].dev.call(`${t.at}?playerId=${t.who[name].playerId}&token=${t.who[name].token}`)).data;
    t.open = async name => {
      const stop = new AbortController(), w = t.who[name];
      const res = await fetch(`${base}/api${t.at}/events?playerId=${w.playerId}&token=${w.token}`, { signal: stop.signal });
      w.live = { text: '', closed: false, stop: () => stop.abort() };
      lives.push(w.live);
      const live = w.live;
      (async () => { const read = res.body.getReader(), words = new TextDecoder(); try { for (;;) { const { value, done } = await read.read(); if (done) break; live.text += words.decode(value); } } catch { /* stopped */ } live.closed = true; })();
    };
    for (const name of Object.keys(t.who)) await t.open(name);
    t.player = async (name, by) => (await t.see(by)).players.find(p => p.id === t.who[name].playerId);
    t.online = async (name, by) => { const p = await t.player(name, by); return p ? (p.online !== undefined ? p.online : p.connected) : null; };
    t.hurry = () => device().post(`/test/away/${game}/${t.code}`);
    // Closes a page without a word, the way a phone that falls asleep does.
    t.sleep = async (name, by) => { t.who[name].live.stop(); await until(async () => (await t.online(name, by)) === false); };
    t.back = async (name, dev) => {
      const r = await (dev || t.who[name].dev).post(`${t.at}/seat`);
      if (r.status === 200) { Object.assign(t.who[name], r.data, { dev: dev || t.who[name].dev }); await t.open(name); }
      return r;
    };
    return t;
  }
  const started = async t => { const r = await t.post(Object.keys(t.who)[0], 'start'); if (r.status !== 200) throw new Error(`${t.game}: ${JSON.stringify(r.data)}`); return t; };
  const rows = async (dev, game) => (await dev.call('/continue')).data.games.filter(g => g.game === game);
  const isHost = s => s.host === true || s.youAreHost === true;

  const KINDS = [
    { game: 'trivia', make: { settings: { count: 5, seconds: 30 } }, ready: 'lobby-ready' },
    { game: 'partdeux', make: { level: 'kids' }, ready: 'lobby-ready', mine: s => JSON.stringify(s.game.hand) },
    { game: 'daredevil', make: { level: 'kids' }, ready: 'lobby-ready' },
    { game: 'rambler', make: {} },
    { game: 'scuffle', make: { settings: {} } }
  ];
  for (const K of KINDS) {
    const { game } = K;
    console.log(`\n-- ${game}: Back keeps the seat --`);
    const all = [['Ana', Ana.one], ['Ben', Ben.one], ['Cy', Cy.one], ['Gus', device()]];

    // The lobby first: Back gives the seat up there.
    const lobby = await table(game, K.make, all.slice(0, 2), K);
    await lobby.post('Ben', 'leave');
    ok('in a lobby Back still leaves', (await lobby.see('Ana')).players.length === 1 && (await lobby.back('Ben')).status === 404);
    await lobby.post('Ana', 'leave');

    const t = await started(await table(game, K.make, all, K));
    const before = K.mine ? K.mine(await t.see('Ben')) : '';
    const left = await t.post('Ben', 'leave');
    ok('Back in the middle of a game: the seat stays, and the others see them away', left.status === 200 && (await t.see('Ana')).players.length === 4 && (await t.online('Ben', 'Ana')) === false);
    ok('…every page they had it open on is told', await until(() => t.who.Ben.live.closed) && /event: left/.test(t.who.Ben.live.text), t.who.Ben.live.text.slice(-60));
    const late = await t.who.Ben.dev.call(`${t.at}?playerId=${t.who.Ben.playerId}&token=${t.who.Ben.token}`);
    ok('…and that device can\'t play the seat anymore', late.status === 403 && !late.data.moved, JSON.stringify(late.data));
    ok('it\'s in their Continue row, and not as their move', (await rows(Ben.two, game)).length === 1 && !(await rows(Ben.two, game))[0].yourTurn);
    ok('nobody else gets the seat', (await device().post(`${t.at}/seat`)).status === 401 && (await device().post(`${t.at}/seat`, { playerId: t.who.Ben.playerId })).status === 401);
    const seat = t.who.Ben.playerId;
    const again = await t.back('Ben', Ben.two);
    ok('opening it on another device puts them back in the same seat', again.status === 200 && again.data.playerId === seat && (await t.online('Ben', 'Ana')) === true, JSON.stringify(again.data));
    if (K.mine) ok('…with the hand they had', K.mine(await t.see('Ben')) === before);

    await t.post('Gus', 'leave');
    ok('a guest gives the seat up', (await t.see('Ana')).players.length === 3);
    // The host leaves: someone who's there is the host, and it stays that way.
    await t.post('Ana', 'leave');
    const hosts = [await t.see('Ben'), await t.see('Cy')];
    ok('the host leaving passes the hosting on to someone who\'s there', hosts.filter(isHost).length === 1);
    await t.back('Ana');
    const old = await t.see('Ana');
    ok('…and coming back doesn\'t take it back', !isHost(old) && /"lostHost":true/.test(t.who.Ana.live.text));
    const now = isHost(hosts[0]) ? 'Ben' : 'Cy', other = now === 'Ben' ? 'Cy' : 'Ben';
    // The host's device goes away without a word.
    await t.sleep(now, 'Ana');
    ok('a host whose device is away for a moment is still the host', !isHost(await t.see('Ana')) && !isHost(await t.see(other)));
    await t.hurry();
    ok('…and after a minute someone who\'s there is', isHost(await t.see('Ana')) || isHost(await t.see(other)));
    await t.open(now);
    // Everybody leaves: the game waits, and nobody is offered it.
    for (const name of ['Ana', 'Ben', 'Cy']) await t.post(name, 'leave');
    const listed = (await device().call(`/${game}/lobbies`)).data.lobbies;
    ok('with everyone gone the game isn\'t in the list of lobbies', !listed.some(l => l.code === t.code));
    const first = await t.back('Cy');
    ok('…and it waits for them: the first one back is the host', first.status === 200 && isHost(await t.see('Cy')), JSON.stringify(first.data));
    ok('the seats still count: a full game stays full', (await t.see('Cy')).players.length === 3);
    // Really leaving is from Continue.
    await Ben.one.post('/continue/leave', { game, ref: t.code });
    ok('ending it from Continue gives the seat up for good', !(await rows(Ben.one, game)).length && (await Ben.one.post(`${t.at}/seat`)).status === 404 && (await t.see('Cy')).players.length === 2);
    await Ana.one.post('/continue/leave', { game, ref: t.code });
    await Cy.one.post('/continue/leave', { game, ref: t.code });
    ok('when nobody has a seat in it anymore, the game is gone', (await Cy.one.call(`${t.at}?playerId=${t.who.Cy.playerId}&token=${t.who.Cy.token}`)).status === 404);
  }

  console.log('\n-- the turns go around without someone who\'s away --');
  for (const [game, move] of [['partdeux', async (t, name) => { const s = await t.see(name); await t.post(name, 'act', { action: s.game.drew ? 'pass' : 'draw' }); }],
    ['daredevil', async (t, name) => { const s = await t.see(name); await t.post(name, 'act', { action: s.game.card ? 'done' : 'draw' }); }]]) {
    const t = await started(await table(game, { level: 'kids' }, [['Ana', Ana.one], ['Ben', Ben.one], ['Cy', Cy.one]], { ready: 'lobby-ready' }));
    const turn = async by => { const s = await t.see(by); return Object.keys(t.who).find(n => t.who[n].playerId === s.game.turn); };
    ok(`${game}: Ana starts`, (await turn('Ana')) === 'Ana');
    await t.post('Ana', 'leave');
    ok('her turn passes on the moment she presses Back', (await turn('Ben')) === 'Ben');
    const seen = [];
    for (let i = 0; i < 14; i++) { const who = await turn('Ben'); seen.push(who); await move(t, who); }
    ok('…and never comes to her while she\'s away', !seen.includes('Ana') && seen.includes('Ben') && seen.includes('Cy'), seen.join());
    // Two left, then one: the game waits instead of giving one player every turn.
    while ((await turn('Ben')) !== 'Ben') await move(t, 'Cy');
    await t.post('Cy', 'leave');
    for (let i = 0; i < 6 && (await turn('Ben')) === 'Ben'; i++) await move(t, 'Ben');
    const held = await turn('Ben');
    ok('with one player there, the game waits for the next one', held !== 'Ben', held);
    await t.hurry();
    ok('…however long that is', (await turn('Ben')) === held);
    const came = held === 'Ana' ? 'Cy' : 'Ana';
    await t.back(came);
    ok('someone else coming back gets it going again', (await turn('Ben')) !== held, await turn('Ben'));
    await t.back(held);
    // A device that isn't connected gets a while, once.
    while ((await turn('Ben')) !== 'Ben') await move(t, await turn('Ben'));
    await t.sleep('Cy', 'Ben');
    const next = async () => { for (let i = 0; i < 8 && (await turn('Ben')) !== 'Cy'; i++) { const w = await turn('Ben'); await move(t, w); } return turn('Ben'); };
    ok('a player whose device fell asleep still gets their turn', (await next()) === 'Cy');
    await t.hurry();
    ok('…and the game goes on without them after a while', (await turn('Ben')) !== 'Cy');
    ok('…and the log says so', (await t.see('Ben')).game.log.includes('Away Cy is away, so their turn was skipped'), JSON.stringify((await t.see('Ben')).game.log));
    const skipped = [];
    for (let i = 0; i < 8; i++) { const w = await turn('Ben'); skipped.push(w); await move(t, w); }
    ok('…and doesn\'t wait that long every time', !skipped.includes('Cy'), skipped.join());
    // The device wakes up. A tap on what it still shows is turned down, and the page finds out why.
    const tap = await t.post('Cy', 'act', { action: 'draw' });
    const woke = await t.see('Cy');
    ok('a tap right after waking up is too late, and the room says the turn was skipped', tap.status === 409 && woke.skipped > 0 && woke.game.turn !== t.who.Cy.playerId, JSON.stringify([tap.status, woke.skipped]));
    await t.open('Cy');
    await until(() => /"skipped":[1-9]/.test(t.who.Cy.live.text));
    ok('…and says it to the page once it\'s listening again, once', /"skipped":[1-9]/.test(t.who.Cy.live.text) && (await t.see('Cy')).skipped === 0 && (await t.see('Ben')).skipped === 0);
    let got = false;
    for (let i = 0; i < 8 && !got; i++) { const w = await turn('Ben'); got = w === 'Cy'; if (!got) await move(t, w); }
    ok('once the device is back, so are their turns', got);
    for (const n of ['Ana', 'Ben', 'Cy']) await people[n].one.post('/continue/leave', { game, ref: t.code });
  }

  console.log('\n-- a round or a question doesn\'t wait for them --');
  {
    const t = await started(await table('trivia', { settings: { count: 5, seconds: 30 } }, [['Ana', Ana.one], ['Ben', Ben.one], ['Cy', Cy.one]], { ready: 'lobby-ready' }));
    await t.post('Ana', 'answer', { choice: 0 });
    await t.post('Ben', 'answer', { choice: 0 });
    ok('Know-It-All waits for the one who hasn\'t answered', (await t.see('Ana')).phase === 'question');
    await t.post('Cy', 'leave');
    const s = await t.see('Ana');
    ok('…until they press Back', s.phase === 'reveal');
    ok('…and someone away isn\'t in the results, so there\'s no wrong answer and no drink for them', s.reveal.results.length === 2 && !s.reveal.results.some(r => r.id === t.who.Cy.playerId));
    await t.post('Ana', 'leave');
    await t.post('Ben', 'leave');
    await new Promise(r => setTimeout(r, 7000));
    const back = await t.back('Ben');
    const later = await t.see('Ben');
    ok('with nobody there the next question waits, and comes up when someone is back', back.status === 200 && later.phase === 'question' && later.question.index === 1, `${later.phase} ${later.question && later.question.index}`);
    for (const n of ['Ana', 'Ben', 'Cy']) await people[n].one.post('/continue/leave', { game: 'trivia', ref: t.code });

    const u = await started(await table('trivia', { settings: { count: 5, seconds: 30, style: 'turns' } }, [['Ana', Ana.one], ['Ben', Ben.one], ['Cy', Cy.one]], { ready: 'lobby-ready' }));
    const turn = async by => (await u.see(by)).turn.name;
    const first = await turn('Ben');
    ok('taking turns: it\'s Ana\'s question', first === 'Away Ana', first);
    await u.post('Ana', 'leave');
    ok('her question is passed over', (await turn('Ben')) === 'Away Ben');
    await u.post('Ben', 'ready');
    await u.post('Ben', 'answer', { choice: 0 });
    const cy = await u.sleep('Cy', 'Ben').then(() => u.post('Ben', 'next')).then(() => u.see('Ben'));
    const who = cy.turn && cy.turn.name;
    ok('a player whose device fell asleep still gets their question', who === 'Away Cy' || cy.phase === 'reveal', JSON.stringify([cy.phase, who]));
    if (cy.phase === 'reveal') await u.post(['Ana', 'Ben', 'Cy'].find(n => u.who[n].playerId === cy.you) || 'Ben', 'next');
    await u.hurry();
    ok('…and after a while it\'s the next player\'s', (await turn('Ben')) === 'Away Ben', await turn('Ben'));
    for (const n of ['Ana', 'Ben', 'Cy']) await people[n].one.post('/continue/leave', { game: 'trivia', ref: u.code });
  }
  for (const [game, done, over] of [['rambler', 'ready', s => s.state === 'results'], ['scuffle', 'done', s => s.phase === 'reveal']]) {
    const t = await started(await table(game, {}, [['Ana', Ana.one], ['Ben', Ben.one], ['Cy', Cy.one]]));
    await t.post('Ana', done);
    await t.post('Ben', done);
    ok(`${game}: the round goes on while someone who's there isn't done`, !over(await t.see('Ana')));
    await t.post('Cy', 'leave');
    ok('…and ends when they press Back', over(await t.see('Ana')));
    if (game === 'rambler') {
      // The host closes the page between rounds: the others can still go on.
      await t.sleep('Ana', 'Ben');
      ok('between rounds the host\'s page closes, and Ben can\'t start the next round yet', (await t.post('Ben', 'next')).status === 403);
      await t.hurry();
      const go = await t.post('Ben', 'next');
      ok('…and after a minute he can', go.status === 200 && go.data.state === 'lobby', JSON.stringify(go.data).slice(0, 200));
      ok('…and is told so', /Away Ben is the host now|"youAreHost":true/.test(t.who.Ben.live.text));
      ok('who left the round before isn\'t in the next one', !go.data.players.some(p => p.name === 'Away Cy'));
      ok('…and starts it', (await t.post('Ben', 'start')).status === 200);
    }
    for (const n of ['Ana', 'Ben', 'Cy']) await people[n].one.post('/continue/leave', { game, ref: t.code });
  }
  {
    // A Rambler score goes up once, however many times the results are opened.
    const t = await started(await table('rambler', {}, [['Ana', Ana.one], ['Ben', Ben.one]]));
    await t.post('Ana', 'ready'); await t.post('Ben', 'ready');
    const save = () => t.who.Ana.dev.post('/rambler/leaderboard', { code: t.code, ...t.creds('Ana'), profileId: Ana.profile });
    const one = await save();
    await t.post('Ana', 'leave');
    await t.back('Ana', Ana.two);
    const two = await save();
    ok('a round\'s score is saved once, on the second device too', one.status < 300 && two.status === 200 && JSON.stringify(one.data) === JSON.stringify(two.data), JSON.stringify([one, two]).slice(0, 300));
    // Everyone else is gone for good: its results aren't a game to go back to.
    await Ben.one.post('/continue/leave', { game: 'rambler', ref: t.code });
    ok('results with nobody left to play the next round with aren\'t in Continue', !(await rows(Ana.one, 'rambler')).length);
  }
  for (const l of lives) l.stop();

  // A ban while they're away: coming back is a way in, like joining.
  console.log('\n-- a ban, and coming back --');
  const Dan = await (async () => { const { data } = await device().post('/profiles/test/signin', { name: 'Away Dan', avatar: 'shiba:1' }); return { one: device(data.token), two: device(data.token) }; })();
  const games = [];
  for (const K of KINDS) {
    const t = await started(await table(K.game, K.make, [['Ana', Ana.one], ['Dan', Dan.one], ['Cy', Cy.one]], K));
    await t.post('Dan', 'leave');
    games.push(t);
  }
  for (const ban of [false, true]) {
    const r = (await Ana.one.post('/chess/rooms', { name: 'Ana', color: 'w' })).data;
    const d = (await Dan.one.post(`/chess/rooms/${r.code}/join`, { name: 'Dan' })).data;
    await Ana.one.post('/removals', { game: 'chess', code: r.code, playerId: r.playerId, token: r.token, seat: d.playerId, reason: 'rude', note: 'test', ban });
    await Ana.one.post(`/chess/rooms/${r.code}/leave`, { playerId: r.playerId, token: r.token });
  }
  for (const t of games) {
    const r = await Dan.two.post(`${t.at}/seat`);
    ok(`${t.game}: someone banned can't come back to a game they left`, r.status === 403 && !r.data.token, `${r.status} ${JSON.stringify(r.data)}`);
  }
  for (const l of lives) l.stop();
  return { pass, fail };
}

module.exports = { run };
