'use strict';

// A restart in the middle of things. The arcade is stopped the hard way (the
// way a power cut or a new image stops it) and started again on the same
// database, and the games it keeps have to come back exactly as they were:
// Spin & Solve games, Shuffle Scuffle and Rambler rooms with a round going, a
// Know-It-All room in the middle of a question, and card games in the middle
// of a hand (in a room, and on one device).

const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

async function run({ base, root, restart }) {
  const scuffleGame = require(path.join(root, 'scuffle/game.js'));
  const solver = require(path.join(root, 'rambler/solver.js'));
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function api(p, method = 'GET', body, headers = {}) {
    const res = await fetch(base + p, {
      method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  }
  // The first thing a room's live updates send is the room as it stands.
  async function firstState(url) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 8000);
    try {
      const res = await fetch(base + url, { signal: ac.signal });
      if (res.status !== 200) return { status: res.status };
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return { status: 200 };
        buf += dec.decode(value, { stream: true });
        const m = buf.match(/event: state\ndata: (.*)\n\n/);
        if (m) return { status: 200, state: JSON.parse(m[1]) };
      }
    } catch { return { status: 0 }; } finally { clearTimeout(timer); ac.abort(); }
  }
  // A device that stays connected to a room's live updates (until the arcade stops, or stop() is called).
  function connected(url) {
    const ac = new AbortController();
    fetch(base + url, { signal: ac.signal }).then(async res => {
      const reader = res.body.getReader();
      for (;;) { const { done } = await reader.read(); if (done) break; }
    }).catch(() => { /* the arcade stopped, or the test let go */ });
    return () => ac.abort();
  }
  const ADMIN = { 'X-Admin-Token': 'test-admin-token' };
  const PIN = { 'X-Adult-Pin': '246810' };
  const seat = s => ({ playerId: s.playerId, token: s.token });
  const spin = (p, body, headers) => api(`/api/spinsolve/run${p}`, 'POST', body || {}, headers);
  const look = (id, headers) => api(`/api/spinsolve/run/${id}`, 'GET', null, headers);
  const answerOf = async id => (await api(`/api/spinsolve/test/answer/${id}`)).data.answer;

  console.log('\n-- restart: setting the games up --');
  // Spin & Solve. A profile, so the game is theirs and shows in their Continue row.
  const asked = await api('/api/profiles/test/signin', 'POST', { name: 'RS Kim', avatar: 'shiba:1' });
  const kim = { 'X-Profile-Token': asked.data.token };
  const mine = (await spin('/start', { level: 'kids', names: ['Kim'], rounds: 3 }, kim)).data;
  const guests = (await spin('/start', { level: 'kids', names: ['Gus', 'Ana'], rounds: 3 })).data;
  const untouched = (await spin('/start', { level: 'kids', names: ['Lee'], rounds: 1 })).data;
  const adult = (await spin('/start', { level: 'spicy', names: ['Kim'], rounds: 1 }, PIN)).data;
  // A move in each: a wrong answer is a strike when playing alone, and passes the turn with two players.
  await spin(`/${mine.id}/solve`, { guess: 'NOT THE ANSWER' }, kim);
  await spin(`/${guests.id}/solve`, { guess: 'NOT THE ANSWER' });
  await spin(`/${adult.id}/solve`, { guess: 'NOT THE ANSWER' }, PIN);
  const before = (await look(mine.id, kim)).data;
  const beforeGuests = (await look(guests.id)).data;
  const answer = await answerOf(mine.id);
  ok('Spin & Solve: a strike in one game, the second player\'s turn in the other',
    before.state.strikes === 1 && beforeGuests.state.cur === 1 && adult.adult === true, JSON.stringify([before.state.strikes, beforeGuests.state.cur]));
  ok('nothing is in the Continue row for someone with no profile', (await api('/api/continue')).data.games.length === 0);

  // Spin & Solve on several devices: a lobby that's waiting, and a room with a game going in it.
  const sr = (p, body, headers) => api(`/api/spinsolve/rooms${p}`, 'POST', body || {}, headers);
  const srLook = t => api(`/api/spinsolve/rooms/${t.code}?playerId=${t.playerId}&token=${t.token}`);
  const srSeat = t => ({ playerId: t.playerId, token: t.token });
  const srLobby = (await sr('', { name: 'Lobby Lou', level: 'kids', rounds: 5, turnSecs: 0 })).data;
  const srHost = (await sr('', { name: 'Room Rae', level: 'kids', rounds: 3, turnSecs: 0 })).data;
  const srGuest = (await sr(`/${srHost.code}/join`, { name: 'Room Max' })).data;
  await sr(`/${srHost.code}/ready`, { ...srSeat(srGuest), ready: true });
  await sr(`/${srHost.code}/start`, srSeat(srHost));
  await sr(`/${srHost.code}/act`, { ...srSeat(srHost), kind: 'solve', guess: 'NOT THE ANSWER' });
  const srBefore = (await srLook(srGuest)).data;
  ok('Spin & Solve on several devices: a game is going, and it\'s the second player\'s turn', srBefore.phase === 'playing' && srBefore.game.cur === 1 && srBefore.you === 1);

  // Three more rooms whose game and room are made to disagree while the arcade is stopped, the way a power cut
  // between two writes leaves them: a game that's over, a player the room says left, and one only the game says left.
  const pal = { 'X-Profile-Token': (await api('/api/profiles/test/signin', 'POST', { name: 'RS Pal', avatar: 'shiba:1' })).data.token };
  const srPair = async name => {
    const h = (await sr('', { name, level: 'kids', rounds: 3, turnSecs: 30 })).data;
    const g = (await sr(`/${h.code}/join`, {}, pal)).data;
    await sr(`/${h.code}/ready`, { ...srSeat(g), ready: true });
    await sr(`/${h.code}/start`, srSeat(h));
    return { h, g };
  };
  const srOver = await srPair('Over Ola'), srGone = await srPair('Gone Gil'), srHere = await srPair('Here Hal');
  // And one where the player was solving.
  const srSolving = await srPair('Solve Sol');
  await sr(`/${srSolving.h.code}/doing`, { ...srSeat(srSolving.h), what: 'solve' });

  // Rows that aren't games anymore, written straight into the database while the
  // arcade is stopped (a file someone edited, or a mistake in a later version).
  // The arcade has to start anyway, leave them out and clear them away.
  const hex = ch => ch.repeat(32);
  const damaged = { [hex('a')]: { revealed: 5 }, [hex('b')]: { revealed: {} }, [hex('c')]: { usedPuzzles: true }, [hex('d')]: { players: [null] } };
  const spinRows = () => {
    const db = new DatabaseSync(path.join(root, 'data', 'test.db'), { timeout: 5000 });
    try { return db.prepare('SELECT id FROM spin_games').all().map(r => r.id); } finally { db.close(); }
  };
  const damage = () => {
    const db = new DatabaseSync(path.join(root, 'data', 'test.db'), { timeout: 5000 });
    const good = JSON.parse(db.prepare('SELECT state FROM spin_games WHERE id = ?').get(mine.id).state);
    const put = db.prepare('INSERT INTO spin_games (id, state, touched) VALUES (?, ?, ?)');
    for (const [id, change] of Object.entries(damaged)) put.run(id, JSON.stringify({ ...good, id, ...change }), Date.now());
    put.run(hex('e'), '{not a game', Date.now());
    // A family game whose row was pointed at an adult level's list of puzzles.
    put.run(hex('f'), JSON.stringify({ ...good, id: hex('f'), poolKey: 'level:filthy', profileId: null }), Date.now());
    // Rooms that can't be put back together, beside the real ones.
    const room = (game, code) => JSON.parse(db.prepare('SELECT data FROM saved_rooms WHERE game = ? AND code = ?').get(game, code).data);
    const putRoom = db.prepare('INSERT INTO saved_rooms (game, code, data, saved_at) VALUES (?, ?, ?, ?)');
    const change = (table, key, row, fn) => {
      const col = table === 'spin_games' ? 'state' : 'data';
      const now = JSON.parse(db.prepare(`SELECT ${col} AS s FROM ${table} WHERE ${key} = ?`).get(row).s);
      fn(now);
      db.prepare(`UPDATE ${table} SET ${col} = ? WHERE ${key} = ?`).run(JSON.stringify(now), row);
    };
    const gameId = code => room('spinsolve', code).gameId;
    change('spin_games', 'id', gameId(srOver.h.code), g => { g.phase = 'over'; g.round = g.rounds + 1; g.puzzle = null; g.overAt = Date.now(); g.players[0].total = 4000; });
    change('saved_rooms', 'code', srGone.h.code, r => { r.players[1].left = true; });
    change('spin_games', 'id', gameId(srHere.h.code), g => { g.out = [1]; });
    const scGood = room('scuffle', sc.code), rbGood = room('rambler', rb.code);
    for (const [code, change] of Object.entries(damagedRooms.scuffle)) putRoom.run('scuffle', code, JSON.stringify({ ...scGood, code, ...change }), Date.now());
    for (const [code, change] of Object.entries(damagedRooms.rambler)) putRoom.run('rambler', code, JSON.stringify({ ...rbGood, code, ...change }), Date.now());
    putRoom.run('scuffle', 'ZZZZ', '{not a room', Date.now());
    const soloGood = room('scuffle-solo', soloSc.gameId);
    for (const [code, change] of Object.entries(damagedRooms.solo)) putRoom.run('scuffle-solo', code, JSON.stringify({ ...soloGood, id: code, ...change }), Date.now());
    const maraGood = room('rambler-marathon', mara.id);
    putRoom.run('rambler-marathon', 'a'.repeat(24), JSON.stringify({ ...maraGood, id: 'a'.repeat(24), found: [null] }), Date.now());
    putRoom.run('rambler-marathon', 'b'.repeat(24), JSON.stringify({ ...maraGood, id: 'b'.repeat(24), board: 5 }), Date.now());
    putRoom.run('rambler-boards', 'c'.repeat(24), JSON.stringify({ id: 'c'.repeat(24), board: 'none' }), Date.now());
    const kiGood = room('trivia', ki.code);
    for (const [code, change] of Object.entries(damagedRooms.trivia)) putRoom.run('trivia', code, JSON.stringify({ ...kiGood, code, ...change }), Date.now());
    for (const game of ['partdeux', 'daredevil']) {
      const tableGood = room(game, cards[game].host.code);
      for (const [code, change] of Object.entries(damagedRooms.cards)) putRoom.run(game, code, JSON.stringify({ ...tableGood, id: code, ...change }), Date.now());
      // Tables saved before a table counted its games (no deal), with a game and without one, and one whose count isn't a number.
      for (const [end, change] of Object.entries(oldTables)) putRoom.run(game, oldCode(game, end), JSON.stringify({ ...tableGood, id: oldCode(game, end), ...change }), Date.now());
    }
    db.close();
  };
  // players: [null] can't be read at all; a word list that isn't one breaks the seat it belongs to.
  const damagedRooms = {
    scuffle: { ZZZA: { players: [null] }, ZZZB: { players: [{ id: 'x', token: 'y', name: 'Z', found: [5] }] }, ZZZC: { phase: 'paused' } },
    rambler: { ZZZA: { players: [null] }, ZZZB: { screen: null, players: [] }, ZZZC: { state: 'paused' } },
    trivia: { ZZZA: { players: [null] }, ZZZB: { screen: null, players: [] }, ZZZC: { phase: 'paused' } },
    solo: { [hex('1')]: { played: [null] }, [hex('2')]: { rounds: 7 }, [hex('3')]: { played: [{ found: [5] }] } },
    cards: { ZZZA: { players: [null] }, ZZZB: { kind: 'neither' }, ZZZC: { hostId: 'nobody', players: [{ id: 'x', name: 'Z' }] } }
  };
  const oldTables = { A: { deal: undefined }, B: { deal: undefined, game: null }, C: { deal: 'x' } };
  // (A code means one table across both card games, so each game's copies get their own.)
  const oldCode = (game, end) => `${game === 'partdeux' ? 'OLP' : 'OLD'}${end}`;
  const roomRows = () => {
    const db = new DatabaseSync(path.join(root, 'data', 'test.db'), { timeout: 5000 });
    try { return db.prepare('SELECT game, code FROM saved_rooms').all().map(r => `${r.game}:${r.code}`); } finally { db.close(); }
  };

  // Shuffle Scuffle: a room in the middle of a round with a word found, a lobby nobody started, and an adult lobby.
  const scRoom = p => `/api/scuffle/rooms/${p}`;
  const sc = (await api('/api/scuffle/rooms', 'POST', { name: 'Sam', settings: { rounds: 3, seconds: 60, dictionary: 'kids' } })).data;
  const scAlex = (await api(scRoom(`${sc.code}/join`), 'POST', { name: 'Alex' })).data;
  await api(scRoom(`${sc.code}/start`), 'POST', seat(sc));
  const scSee = who => api(scRoom(`${sc.code}?playerId=${who.playerId}&token=${who.token}`));
  const scWords = scuffleGame.findWords((await scSee(sc)).data.round.letters, 'kids');
  const scFound = (await api(scRoom(`${sc.code}/word`), 'POST', { ...seat(scAlex), word: scWords[0] })).data;
  const scLobby = (await api('/api/scuffle/rooms', 'POST', { name: 'Robin', settings: { dictionary: 'kids' } })).data;
  const scAdult = (await api('/api/scuffle/rooms', 'POST', { name: 'Kim', settings: { dictionary: 'adult' }, password: 'limes' }, PIN)).data;
  const scBefore = (await scSee(scAlex)).data;
  ok('Shuffle Scuffle: a round is going, with a word found', scBefore.phase === 'playing' && scFound.ok === true && scBefore.mine.found.length === 1, JSON.stringify(scFound));

  // Rambler: a room in the middle of a round with words sent in, and a lobby nobody started.
  const rbRoom = p => `/api/rambler/rooms/${p}`;
  const rb = (await api('/api/rambler/rooms', 'POST', { name: 'Ada', size: 4, durationSec: 60 })).data;
  const rbBo = (await api(rbRoom(`${rb.code}/join`), 'POST', { name: 'Bo' })).data;
  const rbStarted = (await api(rbRoom(`${rb.code}/start`), 'POST', seat(rb))).data;
  const rbWords = solver.solveWords(rbStarted.board, { cols: 4, rows: 4 }, 'kids').filter(w => w.length >= 4).slice(0, 3);
  await api(rbRoom(`${rb.code}/words`), 'POST', { ...seat(rbBo), words: rbWords });
  const rbLobby = (await api('/api/rambler/rooms', 'POST', { name: 'Cy', size: 5, durationSec: 120 })).data;
  // Someone waiting in each of those two lobbies, with the key the arcade gave their device.
  const waiting = [];
  for (const [game, lobby] of [['scuffle', scLobby], ['rambler', rbLobby]]) {
    const res = await fetch(`${base}/api/${game}/rooms/${lobby.code}/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Zed' }) });
    const zed = await res.json();
    await api(`/api/${game}/rooms/${lobby.code}/chat`, 'POST', { ...seat(zed), text: 'anyone else coming?' });
    await api(`/api/${game}/rooms/${lobby.code}/mute`, 'POST', { ...seat(lobby), seat: zed.playerId, on: true });
    waiting.push({ game, lobby, cookie: res.headers.getSetCookie().map(c => c.split(';')[0]).join('; '), seat: zed });
  }
  const rbEvents = who => firstState(rbRoom(`${rb.code}/events?playerId=${who.playerId}&token=${who.token}`));
  const rbBefore = (await rbEvents(rbBo)).state;
  ok('Rambler: a round is going, with words sent in', rbStarted.state === 'playing' && rbWords.length === 3 &&
    !!rbBefore && rbBefore.players.find(p => p.name === 'Bo').wordCount === 3, JSON.stringify(rbBefore && rbBefore.players));

  // Know-It-All: a room on its second question. One of the two has answered it, and there's a message in the chat.
  const kiRoom = p => `/api/trivia/rooms/${p}`;
  const ki = (await api('/api/trivia/rooms', 'POST', { name: 'Sam', settings: { level: 'kids', count: 5, seconds: 30 } })).data;
  const kiAlex = (await api(kiRoom(`${ki.code}/join`), 'POST', { name: 'Alex' })).data;
  await api(kiRoom(`${ki.code}/lobby-ready`), 'POST', { ...seat(kiAlex), ready: true });
  await api(kiRoom(`${ki.code}/start`), 'POST', seat(ki));
  const kiSee = who => api(kiRoom(`${ki.code}?playerId=${who.playerId}&token=${who.token}`));
  const kiAnswer = (who, choice) => api(kiRoom(`${ki.code}/answer`), 'POST', { ...seat(who), choice });
  // With nobody else connected, one answer is everyone's, so question 1 ends with the host's answer.
  await kiAnswer(ki, 0);
  await api(kiRoom(`${ki.code}/next`), 'POST', seat(ki));    // on to question 2
  // The host's device is connected now, so the question waits for the host after the other player answers.
  connected(kiRoom(`${ki.code}/events?playerId=${ki.playerId}&token=${ki.token}`));
  await wait(300);
  await kiAnswer(kiAlex, 0);
  await api(kiRoom(`${ki.code}/chat`), 'POST', { ...seat(kiAlex), text: 'see you after the break' });
  const kiBefore = (await kiSee(ki)).data;
  const kiTally = snap => snap.players.map(q => `${q.name}:${q.score}:${q.streak}`).join();
  ok('Know-It-All: on question 2, and one of the two has answered it', kiBefore.phase === 'question' && kiBefore.question.index === 1 &&
    kiBefore.players.find(q => q.name === 'Alex').answered === true && kiBefore.players.find(q => q.name === 'Sam').answered === false,
    JSON.stringify(kiBefore.players));

  // The card games: a room in the middle of a hand, and a game on one device.
  const cards = {};
  for (const [game, options] of [['partdeux', {}], ['daredevil', { length: 'quick' }]]) {
    const at = p => `/api/${game}/${p}`;
    const host = (await api(at('rooms'), 'POST', { name: 'Host', level: 'kids', options })).data;
    const pal = (await api(at(`rooms/${host.code}/join`), 'POST', { name: 'Pal' })).data;
    await api(at(`rooms/${host.code}/lobby-ready`), 'POST', { ...seat(pal), ready: true });
    await api(at(`rooms/${host.code}/start`), 'POST', seat(host));
    const see = who => api(at(`rooms/${host.code}?playerId=${who.playerId}&token=${who.token}`));
    // Whoever's turn it is draws a card, so the table isn't as it was dealt.
    const turn = (await see(host)).data.game.turn;
    const drew = await api(at(`rooms/${host.code}/act`), 'POST', { ...seat(turn === host.playerId ? host : pal), action: 'draw' });
    await api(at(`rooms/${host.code}/chat`), 'POST', { ...seat(pal), text: 'deal me in after the break' });
    const local = (await api(at('local'), 'POST', { names: ['Ann', 'Bo', 'Cy'], level: 'kids', options })).data;
    const key = { 'X-Table-Token': local.token };
    const localDrew = await api(at(`local/${local.id}/act`), 'POST', { action: 'draw', as: local.game.turn }, key);
    cards[game] = {
      at, host, pal, see, local, key,
      beforeHost: (await see(host)).data, beforePal: (await see(pal)).data, beforeLocal: (await api(at(`local/${local.id}`), 'GET', null, key)).data
    };
    ok(`${game}: a room and a one-device game are in the middle of a hand`, drew.status === 200 && localDrew.status === 200 &&
      !!cards[game].beforeHost.game && cards[game].beforeHost.game.phase !== 'over', JSON.stringify(drew.data).slice(0, 200));
  }

  // The word games played alone: a Shuffle Scuffle round with a word found, a Rambler
  // board in the middle of a round, and a Marathon run with a word in it.
  const soloSc = (await api('/api/scuffle/solo', 'POST', { mode: 'free', rounds: 3, seconds: 60, dictionary: 'kids' })).data;
  const soloRound = (await api(`/api/scuffle/solo/${soloSc.gameId}/next`, 'POST', {})).data;
  const soloWord = scuffleGame.findWords(soloRound.round.letters, 'kids')[0];
  const soloFound = (await api(`/api/scuffle/solo/${soloSc.gameId}/word`, 'POST', { word: soloWord })).data;
  const soloBefore = (await api(`/api/scuffle/solo/${soloSc.gameId}`)).data;
  const soloBoard = (await api('/api/rambler/board', 'POST', { size: 4, profile: 'kids' })).data;
  const soloBoardWords = solver.solveWords(soloBoard.board, { cols: 4, rows: 4 }, 'kids').filter(w => w.length >= (soloBoard.minLength || 3)).slice(0, 3);
  const mara = (await api('/api/rambler/marathon', 'POST', { profile: 'kids', difficulty: 'easy' })).data;
  const maraWords = solver.solveWords(mara.board, { cols: mara.cols, rows: mara.rows }, 'kids').filter(w => w.length >= mara.minLength);
  const maraBefore = (await api(`/api/rambler/marathon/${mara.id}/word`, 'POST', { word: maraWords[0] })).data;
  ok('the solo games are set up: a word found in Shuffle Scuffle, a Rambler board, and a word in a Marathon run',
    soloFound.ok === true && soloBefore.phase === 'playing' && soloBefore.round.found.length === 1 && !!soloBoard.boardId && soloBoardWords.length === 3 &&
    maraBefore.valid === true && maraBefore.wordCount === 1, JSON.stringify([soloFound.ok, soloBefore.phase, maraBefore.valid, maraBefore.reason]));

  // A room is written down within a moment of changing. Then the plug is pulled,
  // and the arcade stays away for a few seconds, long enough to tell a clock that
  // stood still from one that kept running.
  await wait(900);
  const DOWN_MS = 4000;
  await restart({ downMs: DOWN_MS, whileDown: damage });
  const scAfter = await scSee(scAlex);
  const rbAfter = (await rbEvents(rbBo)).state;
  const kiAfter = (await kiSee(ki)).data;

  console.log('\n-- restart: Spin & Solve --');
  const srAfter = (await srLook(srGuest)).data;
  ok('a room on several devices comes back with its seats and its game, exactly as they were',
    JSON.stringify({ ...srAfter, made: 0, seats: 0, chat: 0, banter: 0 }) === JSON.stringify({ ...srBefore, made: 0, seats: 0, chat: 0, banter: 0 }) && srAfter.seats.length === 2 && srAfter.seats.map(x => x.name).join() === 'Room Rae,Room Max',
    JSON.stringify(srAfter).slice(0, 300));
  ok('…and whoever\'s turn it was plays on, while the other still can\'t',
    (await sr(`/${srHost.code}/act`, { ...srSeat(srHost), kind: 'spin' })).status === 409 && (await sr(`/${srHost.code}/act`, { ...srSeat(srGuest), kind: 'spin' })).status === 200);
  const srGameId = (await api(`/api/spinsolve/test/room-answer/${srHost.code}?id=1`)).data.id;
  ok('…and the routes for a game on one device still refuse a lobby\'s game',
    /^[0-9a-f]{32}$/.test(srGameId) && (await look(srGameId)).status === 404 && (await spin(`/${srGameId}/timeup`)).status === 404);
  const overNow = (await srLook(srOver.h)).data;
  ok('a room whose game had ended comes back on its results', overNow.phase === 'over' && overNow.game && overNow.game.phase === 'over' && overNow.game.players[0].total === 4000, JSON.stringify(overNow).slice(0, 200));
  const goneNow = (await srLook(srGone.h)).data;
  ok('a player the room says left is out of the game too', goneNow.seats.length === 1 && goneNow.game.out.join() === '1' && goneNow.game.cur === 0, JSON.stringify(goneNow.game && goneNow.game.out));
  ok('…and can come back to it', (await sr(`/${srGone.h.code}/seat`, {}, pal)).status === 200 && (await srLook(srGone.h)).data.game.out.length === 0);
  const hereNow = (await srLook(srHere.h)).data;
  ok('a player who\'s still in the room is in the game', hereNow.seats.length === 2 && hereNow.game.out.length === 0);
  const solvingNow = (await srLook(srSolving.g)).data;
  ok('someone who was solving still is, with their time back', !!solvingNow.clock && solvingNow.clock.kind === 'solve' && solvingNow.clock.left > 20000, JSON.stringify(solvingNow.clock));
  const srLobbyAfter = (await srLook(srLobby)).data;
  ok('a lobby that was waiting is still waiting, and still listed',
    srLobbyAfter.phase === 'lobby' && srLobbyAfter.settings.rounds === 5 && (await api('/api/spinsolve/lobbies')).data.lobbies.some(l => l.code === srLobby.code));
  const after = await look(mine.id, kim);
  ok('a game comes back after a restart, exactly as it was',
    after.status === 200 && JSON.stringify(after.data.state) === JSON.stringify(before.state) && after.data.level === 'kids',
    JSON.stringify(after.data).slice(0, 300));
  ok('…with its strike, its puzzle still hidden, and its jokes',
    after.data.state.strikes === 1 && after.data.state.board === before.state.board && !('answer' in after.data.state) && after.data.banter.jokes.length >= 20);
  const afterGuests = await look(guests.id);
  ok('a guest\'s game with two players comes back too, on the same player\'s turn',
    afterGuests.status === 200 && JSON.stringify(afterGuests.data.state) === JSON.stringify(beforeGuests.state));
  ok('…and so does a game nobody had moved in yet', (await look(untouched.id)).status === 200);
  ok('an adult game still needs the pass after a restart', (await look(adult.id)).status === 403 && (await look(adult.id, PIN)).status === 200);
  ok('the puzzle is the same one', (await answerOf(mine.id)) === answer);
  const leftOut = await Promise.all([...Object.keys(damaged), hex('e')].map(id => look(id)));
  ok('the arcade started with five damaged rows in the database, and none of them is a game', leftOut.every(r => r.status === 404), leftOut.map(r => r.status).join());
  // The family game that pointed at an adult list plays on with the puzzle it had, round after round.
  const crossed = hex('f');
  const crossedAnswers = [];
  for (let round = 1; round <= 3; round++) {
    crossedAnswers.push(await answerOf(crossed));
    await spin(`/${crossed}/solve`, { guess: crossedAnswers[round - 1] });
    await spin(`/${crossed}/next`);
  }
  ok('a family game pointed at an adult list never draws from it', crossedAnswers.length === 3 && crossedAnswers.every(a => a === answer), crossedAnswers.join(' | '));

  const row = (await api('/api/continue', 'GET', null, kim)).data.games.find(g => g.game === 'spinsolve');
  ok('a profile\'s game that was played is in their Continue row', !!row && row.title === 'Spin & Solve' &&
    /^Round 1 of 3, \$[\d,]+ so far$/.test(row.detail) && row.href === `spinsolve.html?game=${mine.id}`, JSON.stringify(row));
  ok('…and only one of them: the untouched game and the guests\' games aren\'t there',
    (await api('/api/continue', 'GET', null, kim)).data.games.filter(g => g.game === 'spinsolve').length === 1);

  console.log('\n-- restart: Shuffle Scuffle --');
  const tally = snap => snap.players.map(p => `${p.name}:${p.score}:${p.count}`).join();
  ok('a room comes back in the middle of its round, on the same letters',
    scAfter.status === 200 && scAfter.data.phase === 'playing' && scAfter.data.index === scBefore.index && scAfter.data.round.letters === scBefore.round.letters,
    JSON.stringify(scAfter.data).slice(0, 200));
  ok('…with every seat, score and word found', tally(scAfter.data) === tally(scBefore) && scAfter.data.mine.found.length === 1 &&
    scAfter.data.mine.found[0].word === scBefore.mine.found[0].word, tally(scAfter.data));
  // The clock stood still while the arcade was away: what was left then is what's left now, give or take
  // the moments either side of the stop. A clock that had kept running would have lost the whole time away.
  const stoodStill = (was, is) => is > 0 && is <= was + 200 && is >= was - (DOWN_MS - 1000);
  const leftBefore = scBefore.endsAt - scBefore.serverNow, leftAfter = scAfter.data.endsAt - scAfter.data.serverNow;
  ok('…and the time that was left on the clock', stoodStill(leftBefore, leftAfter), `${leftBefore} ms before, ${leftAfter} ms after`);
  ok('the host is still the host, and a stranger still isn\'t let in',
    (await scSee(sc)).data.host === true && (await api(scRoom(`${sc.code}?playerId=${scAlex.playerId}&token=nope`))).status === 403);
  ok('a word found before the restart can\'t be found again', (await api(scRoom(`${sc.code}/word`), 'POST', { ...seat(scAlex), word: scWords[0] })).data.reason === 'again');
  const scMore = (await api(scRoom(`${sc.code}/word`), 'POST', { ...seat(sc), word: scWords[1] })).data;
  ok('…and the round plays on: a new word scores', scMore.ok === true && scMore.points > 0, JSON.stringify(scMore));
  ok('live updates start again for a seat from before the restart',
    (await firstState(scRoom(`${sc.code}/events?playerId=${scAlex.playerId}&token=${scAlex.token}`))).status === 200);
  for (const w of waiting) {
    const sees = (await api(`/api/${w.game}/rooms/${w.lobby.code}?playerId=${w.seat.playerId}&token=${w.seat.token}`)).data;
    ok(`${w.game}: the lobby's chat came back, and whoever the host muted is still muted`, sees.muted === true && sees.chat.some(m => m.text === 'anyone else coming?' && m.mine), JSON.stringify([sees.muted, sees.chat]));
    const gone = await api('/api/removals', 'POST', { game: w.game, code: w.lobby.code, ...seat(w.lobby), seat: w.seat.playerId, reason: 'away', note: 'a test' });
    const told = (await api('/api/removals/news', 'GET', null, { Cookie: w.cookie })).data.removals;
    ok(`${w.game}: after a restart the host can still remove someone waiting in the lobby, and their device is told`, gone.status === 200 && told.some(n => n.id === gone.data.id), JSON.stringify([gone.data, told]));
  }
  const scListed = (await api('/api/scuffle/lobbies')).data.lobbies;
  ok('both rooms are still in List Hosted Games', scListed.some(l => l.code === sc.code && l.status === 'playing' && l.count === 2) &&
    scListed.some(l => l.code === scLobby.code && l.status === 'open' && l.host === 'Robin'), JSON.stringify(scListed).slice(0, 300));
  ok('a lobby nobody had started can still be joined and started',
    (await api(scRoom(`${scLobby.code}/join`), 'POST', { name: 'Late' })).status === 200 && (await api(scRoom(`${scLobby.code}/start`), 'POST', seat(scLobby))).status === 200);
  ok('an adult lobby comes back too, and a guest joins it with nothing to type',
    (await api(scRoom(`${scAdult.code}/join`), 'POST', { name: 'X' })).status === 200);
  // The host ends the round: the words and the scores are all there.
  await api(scRoom(`${sc.code}/next`), 'POST', seat(sc));
  const scReveal = (await scSee(sc)).data;
  ok('the round ends with everyone\'s words, found before the restart and after it', scReveal.phase === 'reveal' &&
    scReveal.reveal.players.find(p => p.name === 'Alex').words.includes(scWords[0]) && scReveal.reveal.players.find(p => p.name === 'Sam').words.includes(scWords[1]));

  console.log('\n-- restart: Rambler --');
  ok('a room comes back in the middle of its round, on the same board',
    !!rbAfter && rbAfter.state === 'playing' && JSON.stringify(rbAfter.board) === JSON.stringify(rbStarted.board) && rbAfter.boardId === rbStarted.boardId,
    JSON.stringify(rbAfter).slice(0, 200));
  ok('…with every seat and the words sent in', !!rbAfter && rbAfter.players.map(p => `${p.name}:${p.wordCount}`).join() === 'Ada:0,Bo:3' &&
    rbAfter.hostId === rb.playerId && rbAfter.you.name === 'Bo', JSON.stringify(rbAfter && rbAfter.players));
  const rbLeftBefore = rbBefore.endsAt - rbBefore.serverNow, rbLeftAfter = rbAfter ? rbAfter.endsAt - rbAfter.serverNow : -1;
  ok('…and the time that was left on the clock', stoodStill(rbLeftBefore, rbLeftAfter), `${rbLeftBefore} ms before, ${rbLeftAfter} ms after`);
  ok('words can still be checked against the board it had',
    (await api('/api/rambler/check', 'POST', { boardId: rbStarted.boardId, word: rbWords[0] })).data.valid === true);
  ok('…and sent in', (await api(rbRoom(`${rb.code}/words`), 'POST', { ...seat(rbBo), words: rbWords })).data.accepted === 3);
  await api(rbRoom(`${rb.code}/ready`), 'POST', seat(rb));
  const rbDone = (await api(rbRoom(`${rb.code}/ready`), 'POST', seat(rbBo))).data;
  ok('the round ends and is scored, with the words from before the restart',
    rbDone.state === 'results' && rbDone.results.results.find(r => r.name === 'Bo').words.filter(w => w.valid).length === 3, JSON.stringify(rbDone.results && rbDone.results.results).slice(0, 300));
  const rbListed = (await api('/api/rambler/lobbies')).data.lobbies;
  ok('both rooms are still in List Hosted Games', rbListed.some(l => l.code === rb.code && l.count === 2) &&
    rbListed.some(l => l.code === rbLobby.code && l.status === 'open' && l.host === 'Cy' && l.size === 5), JSON.stringify(rbListed).slice(0, 300));
  ok('a lobby nobody had started can still be joined', (await api(rbRoom(`${rbLobby.code}/join`), 'POST', { name: 'Late' })).status === 201);

  console.log('\n-- restart: Know-It-All --');
  ok('a room comes back on the question it was on',
    kiAfter.phase === 'question' && kiAfter.question.index === 1 && kiAfter.question.question === kiBefore.question.question &&
    JSON.stringify(kiAfter.question.answers) === JSON.stringify(kiBefore.question.answers), JSON.stringify(kiAfter).slice(0, 200));
  ok('…with the scores from the question before', kiTally(kiAfter) === kiTally(kiBefore), kiTally(kiAfter));
  const kiLeft = kiAfter.endsAt - kiAfter.serverNow;
  ok('…and that question starts over: a full clock, and nobody\'s answer in yet',
    kiAfter.players.every(q => !q.answered) && kiAfter.yourChoice === null && kiLeft > 25000 && kiLeft <= 30000, `${kiLeft} ms left`);
  ok('the chat is still there', kiAfter.chat.some(m => m.text === 'see you after the break'), JSON.stringify(kiAfter.chat));
  await kiAnswer(ki, 0);
  await kiAnswer(kiAlex, 0);
  const kiShown = (await kiSee(kiAlex)).data;
  ok('the game plays on: both answer, and the answer shows', kiShown.phase === 'reveal' && kiShown.reveal.results.length === 2 &&
    Number.isInteger(kiShown.reveal.correctIndex), JSON.stringify(kiShown.reveal).slice(0, 200));
  ok('the room is still in List Hosted Games, as a game that\'s going',
    (await api('/api/trivia/lobbies')).data.lobbies.some(l => l.code === ki.code && l.status === 'playing' && l.count === 2));

  console.log('\n-- restart: the card games --');
  const same = (a, b) => JSON.stringify({ ...a, made: 0 }) === JSON.stringify({ ...b, made: 0 });   // (all but the picture's number)
  for (const [game, name] of [['partdeux', 'Uh-Oh: Part Deux'], ['daredevil', 'Dare Devil']]) {
    const c = cards[game];
    const afterHost = (await c.see(c.host)).data, afterPal = (await c.see(c.pal)).data;
    const afterLocal = (await api(c.at(`local/${c.local.id}`), 'GET', null, c.key));
    ok(`${name}: a room comes back exactly as it was for each player, hands, turn and chat`,
      same(afterHost, c.beforeHost) && same(afterPal, c.beforePal),
      JSON.stringify(afterHost).slice(0, 300));
    ok(`${name}: a game on one device comes back exactly as it was`, afterLocal.status === 200 && JSON.stringify(afterLocal.data) === JSON.stringify(c.beforeLocal),
      JSON.stringify(afterLocal.data).slice(0, 200));
    ok(`${name}: the wrong token still isn't let in`, (await api(c.at(`local/${c.local.id}`), 'GET', null, { 'X-Table-Token': 'nope' })).status === 403 &&
      (await api(c.at(`rooms/${c.host.code}?playerId=${c.pal.playerId}&token=nope`))).status === 403);
    // The host's seat is the same in the copies made while the arcade was stopped.
    const dealOf = async code => (await api(c.at(`rooms/${code}?playerId=${c.host.playerId}&token=${c.host.token}`))).data.deal;
    const deals = [await dealOf(oldCode(game, 'A')), await dealOf(oldCode(game, 'B')), await dealOf(oldCode(game, 'C')), afterHost.deal];
    ok(`${name}: a table saved before games were counted comes back on its first game, or on none if it had none`,
      JSON.stringify(deals) === '[1,0,1,1]', JSON.stringify(deals));
    for (const end of Object.keys(oldTables)) for (const who of [c.host, c.pal]) await api(c.at(`rooms/${oldCode(game, end)}/leave`), 'POST', seat(who));
    ok(`${name}: the room is still in List Hosted Games, as a game that's going`,
      (await api(c.at('lobbies'))).data.lobbies.some(l => l.code === c.host.code && l.status === 'playing' && l.count === 2));
  }
  // Dare Devil plays on: whoever drew does the dare, and the turn passes.
  {
    const c = cards.daredevil;
    const turn = c.beforeHost.game.turn;
    const done = await api(c.at(`rooms/${c.host.code}/act`), 'POST', { ...seat(turn === c.host.playerId ? c.host : c.pal), action: 'done' });
    ok('Dare Devil: the hand plays on, and the turn passes', done.status === 200 && done.data.game.turn !== turn, JSON.stringify(done.data).slice(0, 200));
    const localDone = await api(c.at(`local/${c.local.id}/act`), 'POST', { action: 'done', as: c.beforeLocal.game.turn }, c.key);
    ok('Dare Devil: and so does the game on one device', localDone.status === 200 && localDone.data.game.turn !== c.beforeLocal.game.turn);
  }
  // Uh-Oh plays on: whoever's turn it is draws (or passes after the draw they already made).
  {
    const c = cards.partdeux;
    const turn = c.beforeHost.game.turn;
    const who = turn === c.host.playerId ? c.host : c.pal;
    const again = await api(c.at(`rooms/${c.host.code}/act`), 'POST', { ...seat(who), action: 'pass' });
    const more = again.status === 200 ? again : await api(c.at(`rooms/${c.host.code}/act`), 'POST', { ...seat(who), action: 'draw' });
    ok('Uh-Oh: Part Deux: the hand plays on', more.status === 200 && !!more.data.game, JSON.stringify(more.data).slice(0, 200));
  }

  console.log('\n-- restart: the word games played alone --');
  const soloAfter = (await api(`/api/scuffle/solo/${soloSc.gameId}`)).data;
  ok('Shuffle Scuffle alone: the round comes back with the word found and the score',
    soloAfter.phase === 'playing' && soloAfter.index === soloBefore.index && soloAfter.total === soloBefore.total &&
    JSON.stringify(soloAfter.round.found) === JSON.stringify(soloBefore.round.found) && soloAfter.round.letters === soloBefore.round.letters,
    JSON.stringify(soloAfter).slice(0, 200));
  const soloLeftBefore = soloBefore.round.endsAt - soloBefore.serverNow, soloLeftAfter = soloAfter.round.endsAt - soloAfter.serverNow;
  ok('…and its clock stood still while the arcade was away', soloLeftAfter <= soloLeftBefore + 200 && soloLeftAfter > soloLeftBefore - 2500,
    `${soloLeftBefore} ms left before, ${soloLeftAfter} after`);
  const soloMore = scuffleGame.findWords(soloAfter.round.letters, 'kids').find(w => w !== soloWord);
  ok('…and it plays on', (await api(`/api/scuffle/solo/${soloSc.gameId}/word`, 'POST', { word: soloMore })).data.ok === true);
  const checked = await api('/api/rambler/check', 'POST', { boardId: soloBoard.boardId, word: soloBoardWords[0] });
  ok('Rambler alone: the board is still there to check a word against', checked.status === 200 && checked.data.valid === true, JSON.stringify(checked.data));
  const scoredSolo = await api('/api/rambler/score', 'POST', { boardId: soloBoard.boardId, players: [{ id: 'p0', name: 'Solo', words: soloBoardWords }] });
  ok('…and the round is scored at the end', scoredSolo.status === 200 && scoredSolo.data.results[0].wordCount === 3, JSON.stringify(scoredSolo.data).slice(0, 200));
  const maraAfter = (await api(`/api/rambler/marathon/${mara.id}/word`, 'POST', { word: maraWords[1] })).data;
  ok('Marathon: the run comes back with its word and its score, and takes another word',
    maraAfter.valid === true && maraAfter.wordCount === 2 && maraAfter.found[0].word === maraBefore.found[0].word && maraAfter.score > maraBefore.score,
    JSON.stringify(maraAfter).slice(0, 200));
  const maraLeftBefore = maraBefore.endsAt - maraBefore.serverNow, maraLeftAfter = maraAfter.endsAt - maraAfter.serverNow - maraAfter.found[1].seconds * 1000;
  ok('…and its clock stood still too', maraLeftAfter <= maraLeftBefore + 200 && maraLeftAfter > maraLeftBefore - 4000, `${maraLeftBefore} ms left before, ${maraLeftAfter} after`);
  const leftOutSolo = await Promise.all(Object.keys(damagedRooms.solo).map(id => api(`/api/scuffle/solo/${id}`)));
  ok('damaged solo games and runs were left out', leftOutSolo.every(r => r.status === 404) &&
    (await api(`/api/rambler/marathon/${'a'.repeat(24)}/word`, 'POST', { word: 'CAT' })).status === 404);

  console.log('\n-- restart: played on, and stopped again --');
  // Spin & Solve: played on to the end.
  const solved = await spin(`/${mine.id}/solve`, { guess: answer }, kim);
  ok('Spin & Solve can be played on: the right answer solves the round', solved.status === 200 && solved.data.correct === true && solved.data.state.players[0].total >= 1000,
    JSON.stringify(solved.data).slice(0, 200));
  for (let round = 2; round <= 3; round++) {
    await spin(`/${mine.id}/next`, {}, kim);
    await spin(`/${mine.id}/solve`, { guess: await answerOf(mine.id) }, kim);
  }
  const over = (await spin(`/${mine.id}/next`, {}, kim)).data.state;
  ok('three rounds on, the game is over with its total', over.phase === 'over' && over.canSave === true && over.players[0].total >= 3000, JSON.stringify(over).slice(0, 200));
  const total = over.players[0].total;
  // The Rambler room is on its results, and the host of the other Scuffle room has left (the room passes on).
  await api(scRoom(`${scLobby.code}/leave`), 'POST', seat(scLobby));

  await wait(900);
  let rowsLeft = [], roomsLeft = [];
  await restart({ whileDown: () => { rowsLeft = spinRows(); roomsLeft = roomRows(); } });

  ok('the damaged rows were cleared out of the database, and the games are still in it',
    rowsLeft.includes(guests.id) && ![...Object.keys(damaged), hex('e')].some(id => rowsLeft.includes(id)), rowsLeft.join());
  ok('…and so were sixteen rooms and tables that couldn\'t be put back together, in all five games, while the real ones stayed',
    roomsLeft.includes(`scuffle:${sc.code}`) && roomsLeft.includes(`rambler:${rb.code}`) && roomsLeft.includes(`trivia:${ki.code}`) &&
    roomsLeft.includes(`partdeux:${cards.partdeux.host.code}`) && roomsLeft.includes(`daredevil:${cards.daredevil.host.code}`) &&
    !roomsLeft.some(r => /:ZZZ/.test(r)), roomsLeft.join());
  ok('…and the damaged solo games, runs and boards, while the real ones stayed',
    roomsLeft.includes(`scuffle-solo:${soloSc.gameId}`) && roomsLeft.includes(`rambler-marathon:${mara.id}`) && roomsLeft.includes(`rambler-boards:${soloBoard.boardId}`) &&
    !roomsLeft.some(r => /:(1{32}|2{32}|3{32}|a{24}|b{24}|c{24})$/.test(r)), roomsLeft.filter(r => /solo|marathon|boards/.test(r)).join());
  const stillOver = await look(mine.id, kim);
  ok('a finished Spin & Solve game waiting for its score comes back as well', stillOver.status === 200 && stillOver.data.state.phase === 'over' && stillOver.data.state.players[0].total === total);
  ok('…and it has left the Continue row', !(await api('/api/continue', 'GET', null, kim)).data.games.some(g => g.game === 'spinsolve'));
  const savedScore = await spin(`/${mine.id}/save`, {}, kim);
  ok('its score saves to the board', savedScore.status === 201, JSON.stringify(savedScore.data));
  ok('…and then the game is gone', (await look(mine.id, kim)).status === 404);
  ok('the guests\' game is still there after the second restart', (await look(guests.id)).status === 200);
  const scAgain = (await scSee(sc)).data;
  ok('the Shuffle Scuffle room is on its reveal, as it was left', scAgain.phase === 'reveal' && scAgain.reveal.players.length === 2 && tally(scAgain) === tally(scReveal));
  const rbAgain = (await rbEvents(rb)).state;
  ok('the Rambler room is on its results, as it was left', !!rbAgain && rbAgain.state === 'results' && rbAgain.results.results.length === 2 &&
    JSON.stringify(rbAgain.results.results.map(r => [r.name, r.score])) === JSON.stringify(rbDone.results.results.map(r => [r.name, r.score])));
  ok('the host can start the next Rambler round', (await api(rbRoom(`${rb.code}/next`), 'POST', seat(rb))).data.state === 'lobby');
  // Both rooms close when everyone leaves, and a closed room doesn't come back.
  for (const who of [scAlex, sc]) await api(scRoom(`${sc.code}/leave`), 'POST', seat(who));
  for (const who of [rbBo, rb]) await api(rbRoom(`${rb.code}/leave`), 'POST', seat(who));

  // A seat that moved to another device (arcade/seats.js), in each game with rooms.
  const moved = [];
  for (const [game, make] of [['chess', { color: 'w' }], ['spinsolve', { level: 'kids' }], ['trivia', { settings: {} }], ['partdeux', { level: 'kids' }], ['rambler', {}], ['scuffle', { settings: {} }]]) {
    const was = (await api(`/api/${game}/rooms`, 'POST', make, kim)).data;
    const now = (await api(`/api/${game}/rooms/${was.code}/seat`, 'POST', {}, kim)).data;
    moved.push({ game, was, now });
  }
  // A game of cards someone went Back from: their seat is still left after a restart. And one nobody touched for a while.
  const leftIn = [];
  for (const game of ['partdeux', 'daredevil']) {
    const at = (code, p) => `/api/${game}/rooms/${code}${p}`;
    for (const hours of [0, 20, 25]) {
      const kims = (await api(`/api/${game}/rooms`, 'POST', { level: 'kids' }, kim)).data;
      const g = (await api(at(kims.code, '/join'), 'POST', { name: 'Guest' })).data;
      await api(at(kims.code, '/lobby-ready'), 'POST', { ...seat(g), ready: true });
      await api(at(kims.code, '/start'), 'POST', seat(kims));
      await api(at(kims.code, '/leave'), 'POST', seat(kims));
      leftIn.push({ game, hours, kims, at: p => at(kims.code, p) });
    }
  }
  const quiet = () => {
    const db = new DatabaseSync(path.join(root, 'data', 'test.db'), { timeout: 5000 });
    for (const { game, hours, kims } of leftIn) {
      const row = JSON.parse(db.prepare('SELECT data FROM saved_rooms WHERE game = ? AND code = ?').get(game, kims.code).data);
      row.lastActivity -= hours * 3600 * 1000;
      db.prepare('UPDATE saved_rooms SET data = ? WHERE game = ? AND code = ?').run(JSON.stringify(row), game, kims.code);
    }
    db.close();
  };
  // The numbers that say which picture of a game is newer (arcade/news-order.js): one higher each time, and a new run
  // after a restart, for rooms that were kept too. They aren't written down with the rooms.
  const numbered = moved.filter(m => ['chess', 'spinsolve', 'partdeux'].includes(m.game));
  const picture = async ({ game, now }) => (await api(`/api/${game}/rooms/${now.code}?playerId=${now.playerId}&token=${now.token}`)).data.made;
  const lastRun = [];
  for (const m of numbered) { const a = await picture(m), b = await picture(m); lastRun.push(b); ok(`${m.game}: each picture of a room has a higher number than the one before`, !!a && a.run === b.run && b.n > a.n, JSON.stringify([a, b])); }
  await wait(600);   // (a room is written down within a moment)
  await restart({ whileDown: () => { quiet(); const db = new DatabaseSync(path.join(root, 'data', 'test.db'), { timeout: 5000 }); ok('…and no room is kept with its numbers', !db.prepare('SELECT data FROM saved_rooms').all().some(x => /"made"/.test(x.data))); db.close(); } });
  for (const [i, m] of numbered.entries()) { const a = await picture(m); ok(`${m.game}: a kept room is numbered from a new run after a restart`, !!a && a.run !== lastRun[i].run && a.n > 0, JSON.stringify([lastRun[i], a])); }
  for (const { game, hours, kims, at } of leftIn) {
    const view = await api(at(`?playerId=${kims.playerId}&token=${kims.token}`));
    if (hours === 25) { ok(`${game}: a game nobody touched for more than a day is gone`, view.status === 404, String(view.status)); continue; }
    if (hours) { ok(`${game}: …and one from 20 hours ago is still there`, (await api(at('/seat'), 'POST', {}, kim)).status === 200); await api('/api/continue/leave', 'POST', { game, ref: kims.code }, kim); continue; }
    ok(`${game}: a seat that was left is still left after a restart, and it's there to come back to`, view.status === 403 && !view.data.moved && (await api(at('/seat'), 'POST', {}, kim)).status === 200, JSON.stringify(view.data));
    await api('/api/continue/leave', 'POST', { game, ref: kims.code }, kim);
  }
  for (const { game, was, now } of moved) {
    const view = s => api(`/api/${game}/rooms/${s.code}?playerId=${s.playerId}&token=${s.token}`);
    const [old, mineNow] = [await view(was), await view(now)];
    ok(`${game}: a seat that moved is still on the newer device after a restart, and the first one hears why`,
      was.token !== now.token && mineNow.status === 200 && old.status === 403 && old.data.moved === true, `${mineNow.status} ${old.status} ${JSON.stringify(old.data)}`);
    await api(`/api/${game}/rooms/${now.code}/leave`, 'POST', seat(now));
  }

  ok('a saved Spin & Solve game stays gone after another restart', (await look(mine.id, kim)).status === 404);
  ok('…and the others are still there', (await look(guests.id)).status === 200 && (await look(untouched.id)).status === 200);
  ok('rooms that closed stay closed', (await scSee(sc)).status === 404 && (await api(rbRoom(`${rb.code}/join`), 'POST', { name: 'X' })).status === 404);
  const kiLater = await kiSee(ki);
  ok('the Know-It-All room is still there after three restarts, with its scores', kiLater.status === 200 && kiLater.data.players.length === 2 &&
    kiLater.data.players.reduce((a, q) => a + q.score, 0) >= kiBefore.players.reduce((a, q) => a + q.score, 0), JSON.stringify(kiLater.data).slice(0, 200));
  ok('…and so are both card rooms, with their chat', (await cards.partdeux.see(cards.partdeux.host)).data.chat.some(m => m.text === 'deal me in after the break') &&
    (await cards.daredevil.see(cards.daredevil.pal)).data.chat.some(m => m.text === 'deal me in after the break'));
  ok('a room whose host left before the restart came back with its new host',
    (await api('/api/scuffle/lobbies')).data.lobbies.some(l => l.code === scLobby.code && l.host === 'Late'));

  console.log(`\n  ${pass} passed, ${fail} failed`);
  return { pass, fail };
}

module.exports = { run };
