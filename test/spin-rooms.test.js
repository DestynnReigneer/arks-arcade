'use strict';

// Spin & Solve on several devices: the lobby (create, list, join, ready,
// start), whose turn a move belongs to, every device being told each move,
// someone leaving or being removed mid-game, the end, and another game.

async function run({ base }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  async function api(p, method = 'GET', body, headers = {}) {
    const res = await fetch(base + '/api' + p, {
      method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  }
  const asked = await api('/profiles/test/signin', 'POST', { name: 'Spin Sam', avatar: 'shiba:1' });
  const Sam = { h: { 'X-Profile-Token': asked.data.token } };
  const seat = t => ({ playerId: t.playerId, token: t.token });
  const room = code => `/spinsolve/rooms/${code}`;
  const look = async t => (await api(`${room(t.code)}?playerId=${t.playerId}&token=${t.token}`)).data;
  const remove = (t, who, more = {}) => api('/removals', 'POST', { game: 'spinsolve', code: t.code, ...seat(t), seat: who.playerId, reason: 'away', note: 'test', ...more });
  const act = (t, kind, more = {}) => api(`${room(t.code)}/act`, 'POST', { ...seat(t), kind, ...more });
  const answer = async code => (await api(`/spinsolve/test/room-answer/${code}`)).data.answer;

  console.log('\n-- spin & solve on several devices: the lobby --');
  const made = await api('/spinsolve/rooms', 'POST', { level: 'kids', rounds: 1, turnSecs: 30 }, Sam.h);
  const host = made.data;
  const code = host.code;
  ok('a host opens a lobby', made.status === 201 && /^[A-Z2-9]{4}$/.test(code) && !!host.token);
  let s = await look(host);
  ok('it waits in its lobby with the host in it', s.phase === 'lobby' && s.host && s.seats.length === 1 && s.seats[0].name === 'Spin Sam' && s.max === 4);
  ok('the settings are the ones chosen', s.settings.level === 'kids' && s.settings.rounds === 1 && s.settings.turnSecs === 30 && s.settings.adult === false);
  ok('the host can\'t start alone', (await api(`${room(code)}/start`, 'POST', seat(host))).status === 409);
  const listed = (await api('/spinsolve/lobbies')).data.lobbies.find(l => l.code === code);
  ok('List Hosted Games shows it as open', !!listed && listed.status === 'open' && listed.host === 'Spin Sam' && listed.count === 1 && listed.max === 4);
  ok('the list hands out no seat tokens', !JSON.stringify(listed).includes(host.token));
  const home = (await api('/lobby')).data.rooms.find(r => r.game === 'spinsolve' && r.code === code);
  ok('the home page\'s list has it too', !!home && home.href === `spinsolve.html?join=${code}` && /1 round/.test(home.detail));
  // (The seat goes to the device that asked last, with a new token: test/seats.test.js.)
  const joinedAgain = (await api(`${room(code)}/join`, 'POST', {}, Sam.h)).data;
  ok('the same profile gets its own seat back', joinedAgain.playerId === host.playerId);
  const elsewhere = (await api(`${room(code)}/seat`, 'POST', {}, Sam.h)).data;
  ok('and finds it from another device', elsewhere.playerId === host.playerId);
  host.token = elsewhere.token;

  const milo = (await api(`${room(code)}/join`, 'POST', { name: 'Milo' })).data;
  const kim = (await api(`${room(code)}/join`, 'POST', { name: 'Kim' })).data;
  const ana = (await api(`${room(code)}/join`, 'POST', { name: 'Ana' })).data;
  ok('three guests join', !!milo.token && !!kim.token && !!ana.token);
  const five = await api(`${room(code)}/join`, 'POST', { name: 'Five' });
  ok('a fifth player is turned away', five.status === 409 && five.data.error === 'That game is full.');
  ok('a full lobby is listed as full', (await api('/spinsolve/lobbies')).data.lobbies.find(l => l.code === code).status === 'full');
  ok('someone with a wrong token is not in the game', (await api(`${room(code)}?playerId=${milo.playerId}&token=nope`)).status === 403);
  ok('only the host changes the settings', (await api(`${room(code)}/settings`, 'POST', { ...seat(milo), level: 'kids', rounds: 3 })).status === 403);
  ok('the host can\'t start until everyone is ready', (await api(`${room(code)}/start`, 'POST', seat(host))).status === 409);
  for (const t of [milo, kim, ana]) await api(`${room(code)}/ready`, 'POST', { ...seat(t), ready: true });
  s = await look(host);
  ok('everyone is ready', s.allReady === true);
  await api(`${room(code)}/settings`, 'POST', { ...seat(host), level: 'kids', rounds: 3, turnSecs: 0 });
  s = await look(host);
  ok('a changed setting asks everyone to be ready again', s.settings.rounds === 3 && s.settings.turnSecs === 0 && s.allReady === false);
  ok('the host removes a player from the lobby', (await remove(host, ana)).status === 200 && (await look(ana)).error === 'You are not in this game.');
  ok('…and not without a reason', (await api(`${room(code)}/remove`, 'POST', { ...seat(host), seat: kim.playerId })).status === 404 && (await remove(host, kim, { reason: '' })).status === 400 && !(await look(kim)).error);
  for (const t of [milo, kim]) await api(`${room(code)}/ready`, 'POST', { ...seat(t), ready: true });
  const early = await act(host, 'spin');
  ok('a move before the start is refused', early.status === 409 && early.data.error === 'The game hasn\'t started yet.');
  ok('a guest can\'t start it', (await api(`${room(code)}/start`, 'POST', seat(milo))).status === 403);

  // Every device hears each move: Kim's listens while the game is played.
  const heard = [];
  const stream = await fetch(`${base}/api${room(code)}/events?playerId=${kim.playerId}&token=${kim.token}`);
  const reader = stream.body.getReader();
  (async () => {
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read().catch(() => ({ done: true }));
      if (done) return;
      buf += dec.decode(value, { stream: true });
      let cut;
      while ((cut = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, cut);
        buf = buf.slice(cut + 2);
        const ev = (block.match(/^event: (.+)$/m) || [])[1];
        const data = (block.match(/^data: (.+)$/m) || [])[1];
        if (ev) heard.push({ ev, data: data ? JSON.parse(data) : null });
      }
    }
  })();

  console.log('\n-- spin & solve on several devices: the game --');
  const started = await api(`${room(code)}/start`, 'POST', seat(host));
  s = started.data;
  ok('the host starts the game', started.status === 200 && s.phase === 'playing' && s.game && s.game.players.length === 3 && s.game.players[0].name === 'Spin Sam');
  ok('the board hides its letters', /_/.test(s.game.board) && s.game.answer === undefined);
  ok('a token with a letter that takes two bytes is just a wrong token', (await api(`${room(code)}?playerId=${milo.playerId}&token=${encodeURIComponent('é' + milo.token.slice(1))}`)).status === 403);
  ok('each device knows its own place', s.you === 0 && (await look(milo)).you === 1 && (await look(kim)).you === 2);
  ok('and each seat says which player in the game it is', s.seats.map(x => x.seat).join() === '0,1,2');
  ok('a game that\'s going is off the list', !(await api('/spinsolve/lobbies')).data.lobbies.some(l => l.code === code));
  ok('and takes nobody new', (await api(`${room(code)}/join`, 'POST', { name: 'Late' })).status === 409);
  const tickets = [host, milo, kim];
  const cur = async () => (await look(host)).game.cur;
  let c = await cur();
  const other = tickets[(c + 1) % 3];
  ok('spinning out of turn is refused', (await act(other, 'spin')).status === 409);
  ok('so is solving out of turn', (await act(other, 'solve', { guess: await answer(code) })).status === 409);
  ok('someone who isn\'t in the game can\'t move', (await act({ code, playerId: ana.playerId, token: ana.token }, 'spin')).status === 403);
  ok('a move that isn\'t one is refused', (await act(tickets[c], 'constructor')).status === 400);
  // Opening the vowels or the answer box is told to the other devices, and changes nothing.
  const doing = (t, what) => api(`${room(code)}/doing`, 'POST', { ...seat(t), what });
  const seqBefore = (await look(host)).seq;
  ok('whoever\'s turn it is says they\'re solving', (await doing(tickets[c], 'solve')).data.ok === true);
  ok('someone else saying so is ignored', (await doing(other, 'solve')).data.ok === false);
  await new Promise(r => setTimeout(r, 150));
  const told = heard.filter(h => h.ev === 'doing');
  ok('the other devices are told, once, and the game hasn\'t moved', (c === 2 ? told.length === 0 : told.length === 1 && told[0].data.by === c && told[0].data.what === 'solve') && (await look(host)).seq === seqBefore);
  const spun = await act(tickets[c], 'spin', { nonce: 'n-1' });
  ok('whoever\'s turn it is spins', spun.status === 200 && Number.isInteger(spun.data.wedge) && spun.data.seq > 0 && spun.data.room.game !== undefined);
  await new Promise(r => setTimeout(r, 150));
  const move = heard.filter(h => h.ev === 'move').pop();
  ok('the other devices are told where the wheel stopped', !!move && move.data.kind === 'spin' && move.data.by === c && move.data.result.wedge === spun.data.wedge && move.data.nonce === 'n-1' && move.data.room.you === 2);
  ok('and never the answer', !JSON.stringify(heard).includes(`"answer"`));
  // The game inside the room has a name of its own on the server. No device is ever told it, and the
  // routes for a game on one device don't know it, so the room is the only way to make a move.
  const gameId = (await api(`/spinsolve/test/room-answer/${code}?id=1`)).data.id;
  ok('no device is told the game\'s own id', /^[0-9a-f]{32}$/.test(gameId) && !JSON.stringify([heard, spun.data, await look(host), await look(kim)]).includes(gameId));
  ok('and the routes for a game on one device refuse it', (await api(`/spinsolve/run/${gameId}`)).status === 404
    && (await api(`/spinsolve/run/${gameId}/timeup`, 'POST', {})).status === 404 && (await api(`/spinsolve/run/${gameId}/spin`, 'POST', {})).status === 404
    && (await api(`/spinsolve/run/${gameId}/solve`, 'POST', { guess: 'X' })).status === 404 && (await look(host)).seq === spun.data.seq);

  // A round: whoever's turn it is (after any letter that's owed) solves it.
  async function solveRound() {
    let st = (await look(host)).game;
    if (st.phase === 'letter') {
      const ans = await answer(code);
      const hit = [...'BCDFGHJKLMNPQRSTVWXYZ'].find(ch => ans.includes(ch) && !st.used.includes(ch));
      await act(tickets[st.cur], 'letter', { letter: hit });
      st = (await look(host)).game;
    }
    if (st.phase === 'roundover') return st;
    const r = await act(tickets[st.cur], 'solve', { guess: await answer(code) });
    return r.data.state;
  }
  let st = await solveRound();
  ok('a right answer ends the round and shows it to everyone', st.phase === 'roundover' && typeof st.answer === 'string' && (await look(kim)).game.answer === st.answer);
  const solver = st.players.findIndex(p => p.total > 0);
  ok('the solver banks at least $1,000', solver >= 0 && st.players[solver].total >= 1000);
  ok('anyone playing goes on to the next round', (await act(kim, 'next')).status === 200 && (await look(host)).game.round === 2);
  ok('a second tap on Next round does nothing more', (await act(milo, 'next')).status === 409 && (await look(host)).game.round === 2);

  console.log('\n-- spin & solve on several devices: leaving --');
  c = await cur();
  const leaver = tickets[c];
  const stays = tickets.filter(t => t !== leaver);
  ok('whoever\'s turn it is leaves', (await api(`${room(code)}/leave`, 'POST', seat(leaver))).status === 200);
  s = await look(stays[0]);
  await new Promise(r => setTimeout(r, 150));
  const leftMove = heard.filter(h => h.ev === 'move' && h.data.kind === 'left').pop();
  ok('the devices still there are told who left, and that nobody removed them', leaver === kim || (!!leftMove && leftMove.data.result.removed === false && typeof leftMove.data.result.name === 'string'));
  ok('the game goes on, the turn skips them, and their total stays', s.phase === 'playing' && s.game.out.includes(c) && s.game.cur !== c && s.game.players.length === 3 && s.seats.length === 2);
  ok('exactly one of the two left is the host', s.seats.filter(x => x.host).length === 1);
  ok('the one who left can\'t move anymore', (await act(leaver, 'spin')).status === 403);
  st = await solveRound();
  await act(stays[0], 'next');
  s = await look(stays[0]);
  ok('the next round starts with someone still playing', s.game.round === 3 && !s.game.out.includes(s.game.cur));
  st = await solveRound();
  const last = await act(stays[1], 'next');
  s = await look(stays[0]);
  ok('after the last round the game is over, with everyone\'s totals', last.status === 200 && s.phase === 'over' && s.game.phase === 'over' && s.game.players.length === 3 && s.game.canSave === undefined && s.game.id === undefined);
  ok('a game on several devices never goes on the solo leaderboard', (await api(`/spinsolve/run/${'0'.repeat(32)}/save`, 'POST', {})).status === 404);
  const hostNow = stays.find((t, i) => s.seats[i] && s.seats.find(x => x.id === t.playerId).host);
  const guestNow = stays.find(t => t !== hostNow);
  ok('only the host takes everyone back to the lobby', (await api(`${room(code)}/again`, 'POST', seat(guestNow))).status === 403);
  const back = await api(`${room(code)}/again`, 'POST', seat(hostNow));
  ok('and it\'s a lobby again, listed, waiting on Ready', back.status === 200 && back.data.phase === 'lobby' && back.data.game === null && back.data.allReady === false
    && (await api('/spinsolve/lobbies')).data.lobbies.some(l => l.code === code));
  await api(`${room(code)}/ready`, 'POST', { ...seat(guestNow), ready: true });
  s = (await api(`${room(code)}/start`, 'POST', seat(hostNow))).data;
  ok('a second game starts with the two who stayed', s.phase === 'playing' && s.game.players.length === 2 && s.game.round === 1);
  ok('the host removes the other player mid-game', (await remove(hostNow, guestNow)).status === 200);
  s = await look(hostNow);
  ok('and plays on alone', s.phase === 'playing' && s.game.out.length === 1 && s.game.cur === s.you);
  await api(`${room(code)}/leave`, 'POST', seat(hostNow));
  ok('the last one leaving closes the game, unless they have a profile to come back with', (await api(`${room(code)}?playerId=${hostNow.playerId}&token=${hostNow.token}`)).status === (hostNow === host ? 403 : 404));
  if (hostNow === host) await api('/continue/leave', 'POST', { game: 'spinsolve', ref: code }, Sam.h);
  await reader.cancel().catch(() => {});

  console.log('\n-- spin & solve on several devices: coming back to a game --');
  const hurry = (code, what) => api(`/spinsolve/test/hurry/${code}`, 'POST', { what });
  // Someone with a profile who leaves a game keeps their seat, and comes back to it from the home page's Continue row.
  const askedLee = await api('/profiles/test/signin', 'POST', { name: 'Spin Lee', avatar: 'shiba:1' });
  const Lee = { h: { 'X-Profile-Token': askedLee.data.token } };
  const gA = (await api('/spinsolve/rooms', 'POST', { level: 'kids', rounds: 3, turnSecs: 0 }, Sam.h)).data;
  const gB = (await api(`${room(gA.code)}/join`, 'POST', {}, Lee.h)).data;
  await api(`${room(gA.code)}/ready`, 'POST', { ...seat(gB), ready: true });
  await api(`${room(gA.code)}/start`, 'POST', seat(gA));
  await api(`${room(gA.code)}/leave`, 'POST', seat(gA));
  s = await look(gB);
  ok('the host leaves: the turn moves on and the other player hosts', s.phase === 'playing' && s.host && s.game.cur === s.you && s.game.out.join() === '0' && s.seats.length === 1);
  ok('…and their old seat does nothing until they\'re back', (await look(gA)).error === 'You are not in this game.' && (await act(gA, 'spin')).status === 403);
  const again1 = await api(`${room(gA.code)}/seat`, 'POST', {}, Sam.h);
  gA.token = again1.data.token;
  s = await look(gA);
  ok('they come back to the same seat, and get turns again', again1.status === 200 && again1.data.playerId === gA.playerId && s.game.out.length === 0 && s.you === 0 && s.seats.length === 2 && !s.host);
  await act(gB, 'solve', { guess: 'NOT THE ANSWER' });
  ok('…starting with the next one', (await look(gA)).game.cur === 0);
  await api(`${room(gA.code)}/leave`, 'POST', seat(gA));
  await api(`${room(gA.code)}/leave`, 'POST', seat(gB));
  ok('everyone leaves, and the game waits', (await api('/continue', 'GET', null, Lee.h)).data.games.some(g => g.ref === gA.code) && (await look(gB)).error === 'You are not in this game.');
  gA.token = (await api(`${room(gA.code)}/seat`, 'POST', {}, Sam.h)).data.token;
  s = await look(gA);
  ok('the first one back is the host, and it\'s their turn', s.host && s.game.cur === 0 && s.game.out.join() === '1' && (await act(gA, 'solve', { guess: await answer(gA.code) })).status === 200);
  // Lee stays away until the game is over: nothing is left to come back to.
  for (const round of [2, 3]) { await act(gA, 'next'); await act(gA, 'solve', { guess: await answer(gA.code) }); if (round === 3) await act(gA, 'next'); }
  s = await look(gA);
  ok('the game ends without the one who left', s.phase === 'over' && !(await api('/continue', 'GET', null, Lee.h)).data.games.some(g => g.ref === gA.code));
  await api(`${room(gA.code)}/again`, 'POST', seat(gA));
  ok('…and the lobby after it has only who\'s there', (await look(gA)).seats.length === 1 && (await api(`${room(gA.code)}/seat`, 'POST', {}, Lee.h)).status === 404);
  // Removed by the host in the middle of a game: the seat is gone for good, and the player is told it was the game.
  const gC = (await api(`${room(gA.code)}/join`, 'POST', {}, Lee.h)).data;
  await api(`${room(gA.code)}/ready`, 'POST', { ...seat(gC), ready: true });
  await api(`${room(gA.code)}/start`, 'POST', seat(gA));
  const gone = await remove(gA, gC);
  const card = (await api('/removals/news', 'GET', null, Lee.h)).data.removals.find(x => x.id === gone.data.id);
  ok('someone removed from a game is told it was the game, and has no seat to come back to', !!card && card.inGame === true && card.lobby === 'Spin & Solve'
    && (await api(`${room(gA.code)}/seat`, 'POST', {}, Lee.h)).status === 404, JSON.stringify(card));
  await api(`${room(gA.code)}/leave`, 'POST', seat(gA));
  await api('/continue/leave', 'POST', { game: 'spinsolve', ref: gA.code }, Sam.h);
  ok('leaving it from the Continue row closes a game nobody is in', (await api(`${room(gA.code)}/seat`, 'POST', {}, Sam.h)).status === 404);

  console.log('\n-- spin & solve on several devices: the clock --');
  {
    const t1 = (await api('/spinsolve/rooms', 'POST', { name: 'Tim', level: 'kids', rounds: 3, turnSecs: 30 })).data;
    const t2 = (await api(`${room(t1.code)}/join`, 'POST', {}, Lee.h)).data;
    const t3 = (await api(`${room(t1.code)}/join`, 'POST', { name: 'tim' })).data;
    for (const t of [t2, t3]) await api(`${room(t1.code)}/ready`, 'POST', { ...seat(t), ready: true });
    let v = (await api(`${room(t1.code)}/start`, 'POST', seat(t1))).data;
    ok('a second Tim is Tim 2', v.game.players.map(p => p.name).join() === 'Tim,Spin Lee,tim 2', v.game.players.map(p => p.name).join());
    ok('nothing runs before anyone owes anything', v.clock === null);
    const say = (t, what) => api(`${room(t1.code)}/doing`, 'POST', { ...seat(t), what });
    const first = (await say(t1, 'solve')).data.clock;
    await new Promise(r => setTimeout(r, 300));
    const again = (await say(t1, 'solve')).data.clock;
    ok('solving starts the time, and saying it again doesn\'t start it over', first.kind === 'solve' && first.left > 29000 && again.left <= first.left - 250, JSON.stringify([first, again]));
    await api(`${room(t1.code)}/leave`, 'POST', seat(t2));
    t2.token = (await api(`${room(t1.code)}/seat`, 'POST', {}, Lee.h)).data.token;
    v = await look(t3);
    ok('someone else leaving and coming back doesn\'t touch it, and every device gets the same time', v.clock.kind === 'solve' && v.clock.by === 0 && v.clock.left <= again.left);
    await hurry(t1.code, 'clock');
    await new Promise(r => setTimeout(r, 120));
    v = await look(t3);
    ok('nobody answers: the arcade passes the turn', v.game.cur === 1 && v.clock === null);
    await say(t2, 'vowel');
    ok('putting it away stops it', (await look(t3)).clock.kind === 'vowel' && (await say(t2, '')).data.clock === null && (await look(t3)).clock === null);
    await say(t2, 'vowel');
    await hurry(t1.code, 'clock');
    await new Promise(r => setTimeout(r, 120));
    ok('buying a vowel runs out too', (await look(t3)).game.cur === 2);
    // Spin until a letter is owed.
    const at = [t1, t2, t3];
    for (let i = 0; i < 30; i++) {
      const g = (await look(t1)).game;
      if (g.phase === 'letter') break;
      await act(at[g.cur], 'spin');
    }
    v = await look(t1);
    ok('a letter that\'s owed has its time after the wheel stops', v.game.phase === 'letter' && v.clock.kind === 'letter' && v.clock.left > 30000 && v.clock.left < 35000, JSON.stringify(v.clock));
    const who = v.game.cur;
    await hurry(t1.code, 'clock');
    await new Promise(r => setTimeout(r, 120));
    v = await look(t1);
    ok('and the turn passes if it never comes', v.game.phase === 'turn' && v.game.cur !== who);
    // The others see what a wrong try was; a family game stars out rude words.
    const wrongs = [];
    const s2 = await fetch(`${base}/api${room(t1.code)}/events?playerId=${t3.playerId}&token=${t3.token}`);
    const rd = s2.body.getReader();
    (async () => { const dec = new TextDecoder(); for (;;) { const { done, value } = await rd.read().catch(() => ({ done: true })); if (done) return; wrongs.push(dec.decode(value)); } })();
    if (v.game.cur === 2) await act(t3, 'solve', { guess: 'zz' });
    v = await look(t1);
    await act(at[v.game.cur], 'solve', { guess: 'big <b>shit</b> dog' });
    await new Promise(r => setTimeout(r, 150));
    const lastGuess = () => (/"guess":"([^"]*)"/.exec(wrongs.join('').split('event: move').pop()) || [])[1];
    const guess = lastGuess();
    ok('a wrong try is shown to the others, starred out in a family game', guess === 'BIG B S*** B DOG', String(guess));
    // Tim 2's turn is kept out of it: the listener is theirs. A long try is cut with an …, and a muted player's isn't passed on.
    const tryNow = async text => {
      let g = (await look(t1)).game;
      while (g.cur !== 1) { await act(at[g.cur], 'solve', { guess: 'zz' }); g = (await look(t1)).game; }
      await act(t2, 'solve', { guess: text });
      await new Promise(r => setTimeout(r, 150));
      return lastGuess();
    };
    const long = await tryNow('the quick brown fox jumps over the lazy dog again');
    ok('a long try ends with an …', long === 'THE QUICK BROWN FOX JUMPS OVER THE LAZY…', String(long));
    await api(`${room(t1.code)}/mute`, 'POST', { ...seat(t1), seat: t2.playerId, on: true });
    ok('a muted player\'s try isn\'t shown to the others', await tryNow('something loud') === undefined && !wrongs.join('').includes('SOMETHING LOUD'));
    await rd.cancel().catch(() => {});
    for (const t of [t1, t3]) await api(`${room(t1.code)}/leave`, 'POST', seat(t));
    await api('/continue/leave', 'POST', { game: 'spinsolve', ref: t1.code }, Lee.h);
  }

  console.log('\n-- spin & solve on several devices: the host\'s device goes away --');
  {
    const h = (await api('/spinsolve/rooms', 'POST', { name: 'Hana', level: 'kids' })).data;
    const j = (await api(`${room(h.code)}/join`, 'POST', { name: 'Jo' })).data;
    const k = (await api(`${room(h.code)}/join`, 'POST', { name: 'Kai' })).data;
    const open = async t => (await fetch(`${base}/api${room(h.code)}/events?playerId=${t.playerId}&token=${t.token}`)).body.getReader();
    const hostOf = async () => (await look(k)).hostName;
    const pause = () => new Promise(r => setTimeout(r, 150));
    const hs = await open(h);
    const ks = await open(k);
    await pause();
    await hurry(h.code, 'host');
    ok('a host who\'s here stays the host', await hostOf() === 'Hana');
    await hs.cancel();
    await pause();
    const away = (await look(k)).seats.find(x => x.name === 'Hana');
    ok('a device that went away shows as away, and is still the host for now', away.online === false && await hostOf() === 'Hana');
    await hurry(h.code, 'host');
    ok('after a minute the next player who\'s here is the host', await hostOf() === 'Kai' && (await look(k)).host === true);
    const back = await open(h);
    await pause();
    ok('coming back doesn\'t take it back', await hostOf() === 'Kai');
    const kais = await look(k);
    ok('…and a device that went away says so in the lobby', kais.seats.find(x => x.name === 'Jo').online === false && kais.lostHost === false);
    await ks.cancel();
    await back.cancel();
    await pause();
    await hurry(h.code, 'host');
    ok('with nobody here it waits', await hostOf() === 'Kai');
    const js = await open(j);
    await pause();
    ok('…for the first one who opens it', await hostOf() === 'Jo');
    await js.cancel();
    await api(`${room(h.code)}/leave`, 'POST', seat(j));
  }

  // When the arcade is full of games, one address with many gives one up, and never someone else's game.
  {
    const { makesRoom } = require('../spinsolve/make-room');
    const quiet = r => !r.here;
    let rooms = [1, 2, 3].map(i => ({ code: `home${i}`, ip: `home${i}`, phase: 'playing', seenAt: i }));
    for (let i = 0; i < 297; i++) rooms.push({ code: `many${i}`, ip: 'many', phase: 'playing', seenAt: 1000 + i });
    const first = makesRoom(rooms, quiet).code;
    for (let i = 0; i < 1000; i++) {
      const out = makesRoom(rooms, quiet);
      rooms = rooms.filter(r => r !== out);
      rooms.push({ code: `more${i}`, ip: 'many', phase: 'playing', seenAt: 5000 + i });
    }
    ok('a full arcade: the address with the most games gives one up, its oldest first', first === 'many0');
    ok('…and other people\'s games stay, however many it opens', rooms.filter(r => r.ip.startsWith('home')).length === 3 && rooms.length === 300);
    const mixed = [{ code: 'going', ip: 'a', phase: 'playing', seenAt: 1 }, { code: 'lobby', ip: 'a', phase: 'lobby', seenAt: 9 }, { code: 'here', ip: 'a', phase: 'lobby', seenAt: 0, here: true }];
    ok('a lobby goes before a game that\'s going, and one with somebody in it never does', makesRoom(mixed, quiet).code === 'lobby' && makesRoom([mixed[2]], quiet) === null);
  }

  // One address has ten lobbies and games at once. A game that's over isn't one of them.
  {
    const h = (await api('/spinsolve/rooms', 'POST', { name: 'Uma', level: 'kids', rounds: 1 })).data;
    const j = (await api(`${room(h.code)}/join`, 'POST', { name: 'Vic' })).data;
    await api(`${room(h.code)}/ready`, 'POST', { ...seat(j), ready: true });
    await api(`${room(h.code)}/start`, 'POST', seat(h));
    // Games nobody has been in for a quarter of an hour don't count either, and they're still there to go back to.
    const left = [];
    for (let i = 0; i < 9; i++) {
      const r = await api('/spinsolve/rooms', 'POST', { name: 'Uma', level: 'kids' });
      if (r.status === 201) left.push(r.data);
    }
    const before = await api('/spinsolve/rooms', 'POST', { name: 'Uma', level: 'kids' });
    for (const r of left) await hurry(r.code, 'quiet');
    // (One of them has somebody in it: it still counts.)
    const there = (await fetch(`${base}/api${room(left[0].code)}/events?playerId=${left[0].playerId}&token=${left[0].token}`)).body.getReader();
    await new Promise(r => setTimeout(r, 100));
    const more = [];
    let full = null;
    while (!full && more.length < 12) {
      const r = await api('/spinsolve/rooms', 'POST', { name: 'Uma', level: 'kids' });
      if (r.status === 201) more.push(r.data); else full = r;
    }
    await act(h, 'solve', { guess: await answer(h.code) });
    await act(h, 'next');
    const after = await api('/spinsolve/rooms', 'POST', { name: 'Uma', level: 'kids' });
    // A room on its results with nobody there goes after an hour, and one that's waiting doesn't.
    const later = async ms => { await api('/spinsolve/test/sweep', 'POST', { ms }); return [(await look(h)).phase, (await look(after.data)).phase].join(); };
    const soon = await later(59 * 60 * 1000), hour = await later(61 * 60 * 1000);
    ok('finished rooms nobody is in go after an hour', soon === 'over,lobby' && hour === ',lobby', `${soon} ${hour}`);
    ok('ten at once from one address, and a finished game makes room for another', full && full.status === 429 && more.length <= 9 && after.status === 201, JSON.stringify([full && full.status, more.length, after.status]));
    ok('games nobody has been in for a while don\'t count, and can still be opened', before.status === 429 && more.length === 8 && (await look(left[1])).phase === 'lobby', JSON.stringify([before.status, more.length]));
    await there.cancel().catch(() => {});
    for (const r of [...left, ...more, after.data]) await api(`${room(r.code)}/leave`, 'POST', seat(r));
    for (const t of [h, j]) await api(`${room(h.code)}/leave`, 'POST', seat(t));
  }

  console.log('\n-- spin & solve on several devices: a lobby the host leaves --');
  const two = (await api('/spinsolve/rooms', 'POST', { name: 'Guest Host', level: 'kids' })).data;
  const joiner = (await api(`${room(two.code)}/join`, 'POST', { name: 'Joiner' })).data;
  ok('a guest hosts too, with three rounds and a 45 second timer unless told otherwise', (await look(two)).settings.rounds === 3 && (await look(two)).settings.turnSecs === 45);
  ok('a level that doesn\'t exist falls back to the family puzzles', (await api('/spinsolve/rooms', 'POST', { name: 'X', level: 'constructor' })).status === 201);
  ok('an adult lobby needs a device that may play adult games', (await api('/spinsolve/rooms', 'POST', { name: 'X', level: 'filthy' })).status === 403);
  // One seat keeps four live connections: a fifth and a sixth close the two oldest.
  const streams = [];
  for (let i = 0; i < 6; i++) {
    const res = await fetch(`${base}/api${room(two.code)}/events?playerId=${joiner.playerId}&token=${joiner.token}`);
    const rd = res.body.getReader();
    const st = { ended: false };
    (async () => { for (;;) { const { done } = await rd.read().catch(() => ({ done: true })); if (done) { st.ended = true; return; } } })();
    streams.push({ st, rd });
    await new Promise(r => setTimeout(r, 40));
  }
  await new Promise(r => setTimeout(r, 200));
  ok('a seat keeps four live connections, and the oldest two were closed', streams.map(x => x.st.ended).join() === 'true,true,false,false,false,false', streams.map(x => x.st.ended).join());
  for (const x of streams) await x.rd.cancel().catch(() => {});
  ok('the host leaving closes the lobby for everyone', (await api(`${room(two.code)}/leave`, 'POST', seat(two))).data.closed === true && (await api(`${room(two.code)}?playerId=${joiner.playerId}&token=${joiner.token}`)).status === 404);

  return { pass, fail };
}

module.exports = { run };
