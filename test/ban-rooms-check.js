'use strict';

// Run by unit.test.js in its own process and database, so it can put a room at the end of a game and a ban in the
// database without playing either out. Checks arcade/removals.js where the tests over the web would take too long:
// someone banned during a game is out before the next one in that room, in every game that can play again; an
// admin who was let in while banned isn't let off the next ban; someone signed in never waits like a guest; and a
// TV's screen remembers whose it is across a restart.
// Prints a JSON list of [label, passed, extra].

const R = require('../arcade/removals');
const adultJoin = require('../arcade/adult-join');
const adminSession = require('../arcade/admin-session');
const db = R.db.db;

const rows = [];
const ok = (label, passed, extra = '') => rows.push([label, !!passed, typeof extra === 'string' ? extra : JSON.stringify(extra)]);
const ban = ({ profile = null, dev = null }) => Number(db.prepare("INSERT INTO lobby_bans (removal_id, asked_at, player_name, player_profile, player_dev) VALUES (0, ?, 'T', ?, ?)")
  .run(Date.now(), profile, dev).lastInsertRowid);
const unban = id => db.prepare('DELETE FROM lobby_bans WHERE id = ?').run(id);

// ---- out before the next game ---------------------------------------------------------------------------
const rambler = require('../rambler/rooms');
const scuffle = require('../scuffle/rooms');
const trivia = require('../trivia/rooms');
const chess = require('../chess/rooms');
const spinsolve = require('../spinsolve/rooms');
const party = name => {
  const T = require(`../${name}/tables`);
  return {
    make: () => { const { table, player } = T.createRoom({ name: 'Hal', level: 'kids' }); return { code: table.id, id: player.id, token: player.token }; },
    join: (code, p) => T.joinRoom(code, 'x', p).player.id,
    over: code => { T._tables.get(code).game = { phase: 'over', players: [] }; },
    next: h => T.startRoom(h.code, h.id, h.token),
    in: code => [...T._tables.get(code).players.keys()]
  };
};
const seat = x => ({ code: x.code, id: x.playerId, token: x.token });
const GAMES = {
  Rambler: {
    make: () => { const { room, player } = rambler.createRoom({ hostName: 'Hal' }); return { code: room.code, id: player.id, token: player.token }; },
    join: (code, p) => rambler.joinRoom(code, 'x', false, p).player.id,
    over: code => { rambler._rooms.get(code).state = 'results'; },
    next: h => rambler.startRound(h.code, h.id, h.token),
    in: code => [...rambler._rooms.get(code).players.keys()]
  },
  'Rambler, back in its lobby': {
    make: () => GAMES.Rambler.make(), join: (code, p) => GAMES.Rambler.join(code, p), over: code => GAMES.Rambler.over(code), in: code => GAMES.Rambler.in(code),
    next: h => rambler.resetToLobby(h.code, h.id, h.token)
  },
  'Shuffle Scuffle': {
    make: () => seat(scuffle.create({ name: 'Hal', settings: {} })),
    join: (code, p) => scuffle.join(code, 'x', false, p).playerId,
    over: code => { scuffle._rooms.get(code).phase = 'over'; },
    next: h => scuffle.start(h.code, h.id, h.token),
    in: code => scuffle._rooms.get(code).players.map(p => p.id)
  },
  'Know-It-All': {
    make: () => seat(trivia.create({ name: 'Hal', settings: {} })),
    join: (code, p) => trivia.join(code, 'x', p).playerId,
    over: code => { trivia._rooms.get(code).phase = 'over'; },
    next: h => trivia.start(h.code, h.id, h.token),
    in: code => trivia._rooms.get(code).players.map(p => p.id)
  },
  'Uh-Oh: Part Deux': party('partdeux'),
  'Dare Devil': party('daredevil'),
  'Spin & Solve': {
    make: () => seat(spinsolve.create({ name: 'Hal', settings: { level: 'kids' } })),
    join: (code, p) => spinsolve.join(code, 'x', p).playerId,
    over: code => { spinsolve._rooms.get(code).phase = 'over'; },
    next: h => spinsolve.again(h.code, h.id, h.token),
    in: code => spinsolve._rooms.get(code).players.map(p => p.id)
  }
};
(async () => {
  for (const [name, G] of Object.entries(GAMES)) {
    const h = G.make();
    const out = G.join(h.code, { id: 'prof-out', name: 'Out' }), stays = G.join(h.code, { id: 'prof-stays', name: 'Stays' });
    // The third player keeps the card games at two, so the next one can start.
    G.over(h.code);
    const id = ban({ profile: 'prof-out' });
    const before = G.in(h.code);
    let said = '';
    try { G.next(h); } catch (e) { said = e.message; }
    const after = G.in(h.code);
    ok(`${name}: someone banned during a game is out before the next one`, before.includes(out) && !after.includes(out), said);
    ok(`${name}: ...and the next one goes on with the others`, said === '' && after.includes(h.id) && after.includes(stays), said);
    unban(id);
  }
  // Chess plays again when both say so, in the same two seats.
  {
    const h = chess.create({ name: 'Hal', color: 'white' });
    const j = chess.join(h.code, 'x', { id: 'prof-out', name: 'Out' });
    const r = chess._rooms.get(h.code);
    r.phase = 'playing';
    r.players[0].color = r.players[0].color || 'w'; r.players[1].color = r.players[0].color === 'w' ? 'b' : 'w';
    r.ended = { result: '1-0', reason: 'resignation', winner: 'w' };
    const id = ban({ profile: 'prof-out' });
    let said = '';
    chess.act(h.code, h.playerId, h.token, 'rematch');
    try { chess.act(h.code, j.playerId, j.token, 'rematch'); } catch (e) { said = e.message; }
    ok('Chess: someone banned during a game can\'t play the next one', !!r.ended && said === 'You\'re banned from every lobby until the admin reviews the ban.', said);
    unban(id);
    chess.act(h.code, j.playerId, j.token, 'rematch');
    ok('Chess: ...and can once the ban is over', !r.ended);
    // The other way around: they had said yes before the ban.
    chess.act(h.code, h.playerId, h.token, 'resign');
    chess.act(h.code, j.playerId, j.token, 'rematch');
    const again = ban({ profile: 'prof-out' });
    chess.act(h.code, h.playerId, h.token, 'rematch');
    ok('Chess: a yes from before the ban doesn\'t start the next one', !!r.ended && r.rematch.size === 1);
    unban(again);
    chess.act(h.code, j.playerId, j.token, 'rematch');
    ok('Chess: ...and a new yes after the ban does', !r.ended);
  }

  // ---- who the door lets in ----------------------------------------------------------------------------
  const res = { cookie() { /* the key it would hand out */ } };
  const from = dev => ({ headers: {}, get: () => undefined, arcadeDev: dev, secure: false });
  const enters = async dev => { try { await R.enter(from(dev), res); return ''; } catch (e) { return e.message; } };
  const was = adminSession.isAdminNow;
  {
    // One seat in a game of our own, so there's a lobby to be taken out of.
    const dev = 'a1'.repeat(16);
    let here = true;
    R.waiting('check', () => (here ? [{ code: 'CHEK', id: 's', profileId: null, dev, clients: [], leave: () => { here = false; } }] : []));
    const first = ban({ dev });
    adminSession.isAdminNow = async () => true;
    ok('an admin is let in while their device is banned', await enters(dev) === '');
    R.tidy('check', 'CHEK');
    ok('...and stays in', here);
    unban(first);
    adminSession.isAdminNow = async () => false;
    ok('with no ban, that device comes in as anyone', await enters(dev) === '');
    const second = ban({ dev });
    R.tidy('check', 'CHEK');
    ok('...and the next ban there counts', !here);
    unban(second);
  }
  {
    // The device a banned person was just signed in on.
    const dev = 'b2'.repeat(16);
    const id = ban({ profile: 'prof-out' });
    db.prepare('INSERT INTO lobby_ban_devices (dev, profile, at) VALUES (?, ?, ?)').run(dev, 'prof-out', Date.now());
    ok('a guest there has to wait', /^Guests can't join or create lobbies on this device for \d+ more minutes\./.test(await enters(dev)));
    // Signed in through the sign-in service, with no profile here yet.
    adultJoin.use(() => ({ account: { role: 'adult' }, profile: null }), null);
    ok('someone signed in there never does', await enters(dev) === '');
    adultJoin.use(null, null);
    db.prepare('DELETE FROM lobby_ban_devices WHERE dev = ?').run(dev);
    unban(id);
  }
  adminSession.isAdminNow = was;

  // ---- a TV's screen, after a restart --------------------------------------------------------------------
  {
    const owner = { id: 'prof-tv', name: 'Tess' }, dev = 'c3'.repeat(16);
    const codes = {
      rambler: rambler.createRoom({ hostName: 'TV', screen: true, person: owner, dev }).room.code,
      scuffle: scuffle.create({ name: 'TV', settings: {}, screen: true, profile: owner, dev }).code,
      trivia: trivia.create({ name: 'TV', settings: {}, screen: true, profile: owner, dev }).code,
      partdeux: require('../partdeux/tables').createRoom({ name: 'TV', level: 'kids', screen: true, profile: owner, dev }).table.id,
      daredevil: require('../daredevil/tables').createRoom({ name: 'TV', level: 'kids', screen: true, profile: owner, dev }).table.id
    };
    // The games start again and read their rooms from the database, the way they do when the arcade starts.
    const root = require('node:path').join(__dirname, '..');
    const stays = new Set(['../db', '../arcade/removals', '../arcade/adult-join', '../arcade/admin-session'].map(m => require.resolve(m)));
    for (const k of Object.keys(require.cache)) if (k.startsWith(root) && !k.includes('node_modules') && !stays.has(k)) delete require.cache[k];
    const log = console.log;
    console.log = () => {};
    const again = {
      rambler: require('../rambler/rooms')._rooms, scuffle: require('../scuffle/rooms')._rooms, trivia: require('../trivia/rooms')._rooms,
      partdeux: require('../partdeux/tables')._tables, daredevil: require('../daredevil/tables')._tables
    };
    console.log = log;
    for (const [game, code] of Object.entries(codes)) {
      const s = (again[game].get(code) || {}).screen || {};
      ok(`${game}: a TV's screen keeps its person and its device across a restart`, s.profileId === owner.id && s.dev === dev, s);
    }
    const id = ban({ profile: owner.id });
    for (const [game, code] of Object.entries(codes)) {
      const there = again[game].has(code);
      R.tidy(game, code);
      ok(`${game}: ...and the lobby closes when that person is banned`, there && !again[game].has(code));
    }
    unban(id);
  }
  console.log('\n' + JSON.stringify(rows));
  process.exit(0);
})().catch(e => { console.log('\n' + JSON.stringify([...rows, ['the checks ran to the end', false, e.stack]])); process.exit(0); });
