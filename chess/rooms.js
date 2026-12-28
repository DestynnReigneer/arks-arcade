'use strict';

// Chess on two phones. Each game is a room with a four-letter code and one seat
// per color. The server owns the position and checks every move with the same
// engine the page uses, so a phone can only ever play a legal move. Updates go
// to both phones over server-sent events.
//
// Playing together (the play-together design, 2026-11-11, and the maintainer's
// second round, 2026-11-12):
//  - A room starts in its lobby, which shows up in the game's lobby list and on
//    the arcade's home page, and anyone at the arcade can join it. Nobody types a
//    code, and nobody is picked or told about it: people find it in the lists.
//    The host chooses the color. Whoever joins sees the settings but can't change
//    them, and taps Ready; the host can only start once everyone in the lobby is
//    ready.
//  - The lobby and the game have a chat (arcade/room-chat.js), filtered with the
//    kids word list, and the host can mute someone.
//  - A seat taken with a profile belongs to that profile, not the browser tab:
//    opening the room on another device (seatFor) moves it there (arcade/seats.js).
//  - Rooms are saved in the database on every change and read back when the
//    server starts, so a restart doesn't lose a game. A game between two
//    profiles that nobody touches for 30 days is cleared, chat and all. Anything
//    else (a lobby nobody started, a game with a guest in it or no moves yet, a
//    finished game) is cleared after a quiet day, so rooms can't be filled up.
//  - Each profile can be in at most 5 unfinished games, and one address can
//    host at most 10 at once.

const crypto = require('node:crypto');
const seats = require('../arcade/seats');
const { stamp } = require('../arcade/news-order');
const Chess = require('../public/chess-engine');
const db = require('../db');
const chat = require('../arcade/room-chat').create('chess');

const rooms = new Map();
const MAX_ROOMS = 300;
const TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SHORT_TTL_MS = 24 * 60 * 60 * 1000;
const PER_PROFILE = 5;
const PER_ADDRESS = 10;
const SWEEP_MS = 10 * 60 * 1000;
const HEARTBEAT_MS = 25000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const COLORS = ['w', 'b', 'random'];

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

const makeToken = () => crypto.randomBytes(24).toString('hex');
const makeId = () => crypto.randomBytes(8).toString('hex');
const cleanName = (raw, fallback) => String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 16) || fallback;

function makeCode() {
  let code;
  do {
    code = Array.from({ length: 4 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join('');
  } while (rooms.has(code) || db.db.prepare('SELECT 1 FROM chess_rooms WHERE code = ?').get(code));
  return code;
}

// ---- saving ---------------------------------------------------------------------------------------------
db.db.exec(`
  CREATE TABLE IF NOT EXISTS chess_rooms (
    code TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

function save(r) {
  const data = {
    code: r.code, phase: r.phase, hostId: r.hostId, settings: r.settings, muted: [...r.muted], ip: r.ip || '',
    players: r.players.map(({ id, token, was, name, color, profileId, ready, dev, kid }) => ({ id, token, was: was || [], name, color, profileId, ready: !!ready, dev: dev || null, kid: !!kid })),
    state: r.state, moves: r.moves, lastMove: r.lastMove, ended: r.ended, drawOffer: r.drawOffer,
    rematch: [...r.rematch], lastActivity: r.lastActivity
  };
  db.db.prepare('INSERT INTO chess_rooms (code, data, updated_at) VALUES (?, ?, ?) ON CONFLICT (code) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
    .run(r.code, JSON.stringify(data), r.lastActivity);
}

function load() {
  for (const row of db.db.prepare('SELECT data FROM chess_rooms').all()) {
    try {
      const d = JSON.parse(row.data);
      // A room saved before fingerprints still has its host's address: it's swapped for the fingerprint, and saved so.
      const live = require('../arcade/live-cap');
      const old = live.isAddress(d.ip);
      if (old) d.ip = live.fingerprint(d.ip, 'chess');
      rooms.set(d.code, {
        ...d, muted: new Set(d.muted || []), rematch: new Set(d.rematch || []), clients: new Set(),
        players: d.players.map(p => ({ ...p, was: seats.readWas(p.was), clients: 0 }))
      });
      if (old) save(rooms.get(d.code));
    } catch { /* a broken row is skipped */ }
  }
}

function drop(r) {
  for (const c of r.clients) {
    try { c.res.write('event: closed\ndata: {}\n\n'); c.res.end(); } catch { /* gone */ }
  }
  rooms.delete(r.code);
  db.db.prepare('DELETE FROM chess_rooms WHERE code = ?').run(r.code);
  chat.clear(r.code);
}

// ---- the room -------------------------------------------------------------------------------------------
function newGame(r) {
  r.state = Chess.fromFen();
  r.moves = [];
  r.lastMove = null;
  r.ended = null;       // { result, reason, winner }
  r.drawOffer = null;   // color that offered
  r.rematch = new Set();
}

function changed(r) {
  r.lastActivity = Date.now();
  save(r);
  broadcast(r);
}

// Unfinished games someone with this profile is in.
const unfinished = profileId => [...rooms.values()].filter(r => !r.ended && r.players.some(p => p.profileId === profileId)).length;
function roomForProfile(profile) {
  if (profile && unfinished(profile.id) >= PER_PROFILE) {
    throw fail(`You already have ${PER_PROFILE} chess games going. Finish or resign one first.`, 409);
  }
}

// profile: { id, name } when the host has one.
// ip: who's asking, for the per-address cap.
// kid: the lobby is being made on a kid's or a teen's device, which its host seat remembers.
// dev: the key of the device making it, for a ban (arcade/removals.js).
function create({ name, color, profile, ip = '', kid = false, dev = null }) {
  if (rooms.size >= MAX_ROOMS) throw fail('The arcade is full of chess games. Try again later.', 503);
  // Counted the way the rate limiter counts a visitor, and only a fingerprint of the address is kept.
  ip = require('../arcade/live-cap').fingerprint(ip, 'chess');
  if (ip && [...rooms.values()].filter(r => r.ip === ip && !r.ended).length >= PER_ADDRESS) {
    throw fail('That\'s a lot of chess games at once. Finish one first.', 429);
  }
  roomForProfile(profile);
  const host = { id: makeId(), token: makeToken(), name: cleanName(profile ? profile.name : name, 'Player 1'), color: null,
    profileId: profile ? profile.id : null, ready: true, clients: 0, kid: !!kid, dev: dev || null };
  const r = { code: makeCode(), phase: 'lobby', hostId: host.id,
    settings: { color: COLORS.includes(color) ? color : 'w' },
    players: [host], muted: new Set(), clients: new Set(), lastActivity: Date.now(), ip };
  newGame(r);
  rooms.set(r.code, r);
  save(r);
  return { code: r.code, playerId: host.id, token: host.token };
}

function room(code) {
  const r = rooms.get(String(code || '').toUpperCase());
  if (!r) throw fail('This game isn\'t available.', 404);
  return r;
}

function authenticate(r, playerId, token) {
  return seats.check(r.players.find(x => x.id === playerId), token);
}

function host(r, playerId, token) {
  const p = authenticate(r, playerId, token);
  if (p.id !== r.hostId) throw fail('Only the host can do that.', 403);
  return p;
}

const seatOf = (r, profile) => (profile ? r.players.find(p => p.profileId && p.profileId === profile.id) : null);
const ticket = (r, p) => ({ code: r.code, playerId: p.id, token: p.token, color: p.color });

// Someone's own seat, on the device asking. The one that had it is told, and can't play it anymore.
function sitDown(r, p, dev, kid) {
  seats.move(r.clients, p);
  if (dev) p.dev = dev;
  p.kid = !!kid;
  changed(r);
  return ticket(r, p);
}

// Joining from a list or a link. Someone already in it with this profile gets
// their own seat back.
// dev: the key of the device joining (arcade/removals.js), kept with the seat.
// kid: a kid's or a teen's device, kept with the seat like the host's.
function join(code, name, profile, dev = null, kid = false) {
  const r = room(code);
  const mine = seatOf(r, profile);
  if (mine) return sitDown(r, mine, dev, kid);
  if (r.phase !== 'lobby') throw fail('That game has already started.', 409);
  if (r.players.length >= 2) throw fail('That game already has two players.', 409);
  roomForProfile(profile);
  const p = { id: makeId(), token: makeToken(), name: cleanName(profile ? profile.name : name, 'Player 2'), color: null,
    profileId: profile ? profile.id : null, ready: false, clients: 0, dev: dev || null, kid: !!kid };
  r.players.push(p);
  chat.note(r.code, `${p.name} joined`);
  changed(r);
  return ticket(r, p);
}

// Your seat in a room, on any device, found by your profile.
function seatFor(code, profile, dev = null, kid = false) {
  const r = room(code);
  const mine = seatOf(r, profile);
  if (!mine) throw fail('You don\'t have a seat in this game.', 404);
  return sitDown(r, mine, dev, kid);
}
const going = code => { const r = room(code); return r.phase === 'playing' && !r.ended; };
// Giving up a game from the Continue row, as the person whose seat it is.
function resign(code, profile) {
  const p = seatOf(room(code), profile);
  if (!p) throw fail('You don\'t have a seat in this game.', 404);
  return act(code, p.id, p.token, 'resign');
}

function setSettings(code, playerId, token, { color }) {
  const r = room(code);
  host(r, playerId, token);
  if (r.phase !== 'lobby') throw fail('The game has already started.', 409);
  if (!COLORS.includes(color)) throw fail('Choose white, black or random.');
  // A new color means everyone agrees again: Ready goes back to Not ready.
  if (r.settings.color !== color) for (const p of r.players) if (p.id !== r.hostId) p.ready = false;
  r.settings.color = color;
  changed(r);
  return snapshot(r, playerId);
}

// A player in the lobby saying they're ready (or not yet). The host is always ready.
function ready(code, playerId, token, on) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  if (r.phase !== 'lobby') throw fail('The game has already started.', 409);
  if (p.id === r.hostId) return snapshot(r, playerId);
  p.ready = !!on;
  changed(r);
  return snapshot(r, playerId);
}

function start(code, playerId, token) {
  const r = room(code);
  host(r, playerId, token);
  if (r.phase !== 'lobby') throw fail('The game has already started.', 409);
  if (r.players.length < 2) throw fail('Wait for someone to join first.', 409);
  if (r.players.some(p => p.id !== r.hostId && !p.ready)) throw fail('Wait until everyone is ready.', 409);
  const pick = r.settings.color === 'random' ? (crypto.randomInt(2) ? 'w' : 'b') : r.settings.color;
  for (const p of r.players) p.color = p.id === r.hostId ? pick : (pick === 'w' ? 'b' : 'w');
  r.phase = 'playing';
  newGame(r);
  chat.note(r.code, 'The game started');
  changed(r);
  tellStarted(r);
  return snapshot(r, playerId);
}

function say(code, playerId, token, text) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  chat.say(r.code, { seat: p.id, name: p.name, muted: r.muted.has(p.id), family: true,
    tell: { to: r.players.filter(x => x.profileId && !(x.clients > 0)).map(x => x.profileId), from: p.profileId || null, game: 'Chess', url: `/chess.html?room=${r.code}` } }, text);
  r.lastActivity = Date.now();
  broadcast(r);
  return { ok: true };
}

function mute(code, playerId, token, target, on) {
  const r = room(code);
  host(r, playerId, token);
  const t = r.players.find(p => p.id === target);
  if (!t) throw fail('That player already left.', 400);
  if (t.id === r.hostId) throw fail('Choose someone else in the game.', 400);
  if (on) r.muted.add(t.id); else r.muted.delete(t.id);
  changed(r);
  return snapshot(r, playerId);
}

// The host taking someone out of a seat in the lobby. Only through arcade/removals.js,
// which has checked the host's reason and note: made() writes the record.
function remove(code, playerId, token, target, made) {
  const r = room(code);
  const h = host(r, playerId, token);
  if (r.phase !== 'lobby') throw fail('The game has already started.', 409);
  const t = r.players.find(p => p.id === target);
  if (!t) throw fail('That player already left.', 400);
  if (t.id === r.hostId) throw fail('Choose someone else in the game.', 400);
  const done = made ? made({ host: { name: h.name, profileId: h.profileId || null, kid: !!h.kid }, player: { name: t.name, profileId: t.profileId || null, dev: t.dev || null }, room: r.code }) : null;
  r.players = r.players.filter(p => p.id !== t.id);
  r.muted.delete(t.id);
  for (const c of r.clients) {
    if (c.playerId !== t.id) continue;
    try { c.res.write(`event: removed\ndata: ${JSON.stringify(done ? { removal: done.id } : {})}\n\n`); c.res.end(); } catch { /* gone */ }
  }
  chat.note(r.code, `${t.name} was removed.`);
  changed(r);
  return snapshot(r, playerId);
}

// Leaving the lobby. The host leaving closes the room; anyone else gives up
// their seat. Once the game has started, a seat is kept (resign ends it).
function leave(code, playerId, token) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  if (p.id === r.hostId && r.phase === 'lobby') { drop(r); return { ok: true, closed: true }; }
  if (r.phase === 'lobby') {
    r.players = r.players.filter(x => x.id !== p.id);
    r.muted.delete(p.id);
    chat.note(r.code, `${p.name} left`);
    changed(r);
  }
  return { ok: true };
}

function snapshot(r, viewerId) {
  const seat = c => {
    const p = r.players.find(x => x.color === c);
    return p ? { name: p.name, online: p.clients > 0 } : null;
  };
  const me = r.players.find(p => p.id === viewerId);
  const live = Chess.status(r.state);
  const hostP = r.players.find(p => p.id === r.hostId);
  return {
    made: stamp(),
    code: r.code,
    phase: r.phase,
    host: !!me && me.id === r.hostId,
    hostName: hostP ? hostP.name : '',
    settings: { color: r.settings.color },
    seats: r.players.map(p => ({ id: p.id, name: p.name, online: p.clients > 0, host: p.id === r.hostId,
      ready: p.id === r.hostId || !!p.ready, muted: r.muted.has(p.id), you: p.id === viewerId })),
    max: 2,
    allReady: r.players.length >= 2 && r.players.every(p => p.id === r.hostId || p.ready),
    muted: !!me && r.muted.has(me.id),
    chat: chat.list(r.code, viewerId),
    fen: Chess.toFen(r.state),
    turn: r.state.turn,
    moves: r.moves,
    lastMove: r.lastMove,
    check: !!live.check,
    ended: r.ended,
    drawOffer: r.drawOffer,
    rematch: [...r.rematch],
    players: { w: seat('w'), b: seat('b') },
    you: me ? me.color : null
  };
}

function finish(r, ended) {
  r.ended = ended;
  r.drawOffer = null;
}

// ---- telling people -------------------------------------------------------------------------------------
// When it becomes someone's move and they aren't looking at the game, their
// phone gets a notification (arcade/push.js, only with the sign-in service on).
let notifier = null;
function setNotifier(fn) { notifier = fn; }
function tellTurn(r, mover) {
  const next = r.players.find(p => p.color === r.state.turn);
  if (!notifier || !next || !next.profileId || next.clients > 0 || r.ended) return;
  try {
    notifier(next.profileId, { title: 'Chess', body: `${mover.name} moved. Your move!`, url: `/chess.html?room=${r.code}`, tag: `chess-${r.code}`, kind: 'turn', from: mover.profileId || null, game: 'Chess' });
  } catch { /* a notification never stops a game */ }
}

// The host started it, and the other player isn't looking.
function tellStarted(r) {
  const hostSeat = r.players.find(p => p.id === r.hostId);
  for (const p of r.players) {
    if (!notifier || p.id === r.hostId || !p.profileId || p.clients > 0) continue;
    const body = p.color === r.state.turn ? 'Everyone\'s ready, the game started. You\'re first!'
      : `${hostSeat.name} started a game with you. ${hostSeat.name} is first, I'll let you know when it's your turn.`;
    try {
      notifier(p.profileId, { title: 'Chess', body, url: `/chess.html?room=${r.code}`, tag: `chess-${r.code}`, kind: 'started', from: hostSeat.profileId || null, game: 'Chess' });
    } catch { /* a notification never stops a game */ }
  }
}

function playing(r) {
  if (r.phase !== 'playing') throw fail('The game hasn\'t started yet.', 409);
}

function move(code, playerId, token, wanted) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  playing(r);
  if (r.ended) throw fail('This game is over.', 409);
  if (r.state.turn !== p.color) throw fail('It\'s not your turn.', 409);
  const played = Chess.play(r.state, wanted || {});
  if (!played) throw fail('You can\'t make that move.', 400);
  r.moves.push(played.san);
  r.lastMove = { from: played.from, to: played.to };
  r.drawOffer = null;
  const s = Chess.status(r.state);
  if (s.over) finish(r, { result: s.result, reason: s.reason, winner: s.winner });
  changed(r);
  tellTurn(r, p);
  return snapshot(r, p.id);
}

function act(code, playerId, token, action) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  playing(r);
  if (action === 'resign') {
    if (r.ended) throw fail('This game is over.', 409);
    const winner = p.color === 'w' ? 'b' : 'w';
    finish(r, { result: winner === 'w' ? '1-0' : '0-1', reason: 'resignation', winner });
  } else if (action === 'offer-draw') {
    if (r.ended) throw fail('This game is over.', 409);
    r.drawOffer = p.color;
  } else if (action === 'accept-draw') {
    if (!r.drawOffer || r.drawOffer === p.color) throw fail('There is no draw offer to accept.', 409);
    finish(r, { result: '1/2-1/2', reason: 'agreement', winner: null });
  } else if (action === 'decline-draw') {
    r.drawOffer = null;
  } else if (action === 'rematch') {
    if (!r.ended) throw fail('Finish this game first.', 409);
    const { keptOut } = require('../arcade/removals');
    const out = keptOut(p);   // banned while this game was going
    if (out) throw fail(out, 403);
    r.rematch.add(p.color);
    // The other one may have been banned after saying yes. Then their yes doesn't count, and they can say it again later.
    for (const x of r.players) if (x !== p && r.rematch.has(x.color) && keptOut(x)) r.rematch.delete(x.color);
    // Both said yes: swap colors and go again.
    if (r.rematch.size === 2) {
      for (const x of r.players) x.color = x.color === 'w' ? 'b' : 'w';
      newGame(r);
    }
  } else {
    throw fail('Unknown action.');
  }
  changed(r);
  return snapshot(r, p.id);
}

// ---- live updates ---------------------------------------------------------------------------------------

function broadcast(r) {
  for (const c of r.clients) {
    try { c.res.write(`event: state\ndata: ${JSON.stringify(snapshot(r, c.playerId))}\n\n`); } catch { /* closed */ }
  }
}

function subscribe(code, playerId, token, res) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 2000\n\n');
  const client = { playerId: p.id, res };
  require('../arcade/live-cap').capStreams(r.clients, p.id);   // one seat keeps a few connections; the oldest closes
  r.clients.add(client);
  p.clients++;
  const heartbeat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } }, HEARTBEAT_MS);
  broadcast(r);
  const close = () => {
    clearInterval(heartbeat);
    if (r.clients.delete(client)) {
      p.clients = Math.max(0, p.clients - 1);
      broadcast(r);
    }
  };
  res.on('close', close);
  res.on('error', close);
}

// ---- other parts of the arcade --------------------------------------------------------------------------

// Every lobby, for everyone (List Hosted Games, and the home page's list).
// profile: who's asking, so the lobby they're already in can be marked as theirs.
function lobbies(profile) {
  const out = [];
  for (const r of rooms.values()) {
    if (r.phase !== 'lobby') continue;
    const h = r.players.find(p => p.id === r.hostId) || r.players[0] || {};
    out.push({ code: r.code, host: h.name || '', players: r.players.map(p => p.name), count: r.players.length, max: 2,
      status: r.players.length >= 2 ? 'full' : 'open', color: r.settings.color,
      mine: !!profile && r.players.some(p => p.profileId === profile.id) });
  }
  return out;
}

// The Continue row: one person's games in progress.
function mine(profile) {
  const out = [];
  for (const r of rooms.values()) {
    const me = seatOf(r, profile);
    if (!me || r.phase !== 'playing' || r.ended) continue;
    const other = r.players.find(p => p.id !== me.id);
    const yourTurn = r.state.turn === me.color;
    out.push({ code: r.code, opponent: other ? other.name : '', yourTurn, updatedAt: r.lastActivity });
  }
  return out;
}

// Only a game between two profiles that has really started is kept long.
const keepsLong = r => r.phase === 'playing' && !r.ended && r.moves.length > 0 && r.players.length === 2 && r.players.every(p => p.profileId);

function sweep(now = Date.now()) {
  for (const r of [...rooms.values()]) {
    const ttl = keepsLong(r) ? TTL_MS : SHORT_TTL_MS;
    if (now - r.lastActivity >= ttl) drop(r);
  }
  // A backstop: chat for rooms that are gone.
  db.db.prepare("DELETE FROM room_chat WHERE game = 'chess' AND room NOT IN (SELECT code FROM chess_rooms)").run();
}

load();
const sweeper = setInterval(sweep, SWEEP_MS);
if (typeof sweeper.unref === 'function') sweeper.unref();

// Who a seat is, for the host asking (arcade/removals.js).
function find(code, playerId, token, target) {
  const r = room(code);
  const h = host(r, playerId, token);
  const t = r.players.find(p => p.id === target);
  if (!t) throw fail('That player already left.', 400);
  if (t.id === r.hostId) throw fail('Choose someone else in the game.', 400);
  return { host: { name: h.name, profileId: h.profileId || null, kid: !!h.kid }, player: { name: t.name, profileId: t.profileId || null, dev: t.dev || null } };
}
require('../arcade/removals').register('chess', { title: 'Chess', find, remove });
// The seats a ban can take someone out of.
require('../arcade/removals').waiting('chess', () => [...rooms.values()].filter(r => r.phase === 'lobby').flatMap(r => r.players.map(p => (
  { code: r.code, id: p.id, profileId: p.profileId || null, dev: p.dev || null, clients: r.clients, leave: () => leave(r.code, p.id, p.token) }))));

module.exports = { create, join, seatFor, going, resign, setSettings, ready, start, say, mute, remove, leave, move, act, snapshot, room,
  authenticate, subscribe, mine, lobbies, sweep, setNotifier, _rooms: rooms };
