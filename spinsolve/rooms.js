'use strict';

// Spin & Solve on several devices: a host opens a lobby, up to four players
// join it from the lists or a QR code, and each plays from their own device.
//
// A room is the lobby and the seats. The game itself is the same one a single
// device plays (game.js), run on the server: a room only adds who may make
// which move. Whoever's turn it is spins, calls letters and solves; everyone
// else's device is told each move as it happens and shows the same wheel and
// the same board.
//
// Rooms are written down (arcade/room-store.js) and read back when the arcade
// starts, like the games they hold.

const crypto = require('node:crypto');
const game = require('./game');
const roomChat = require('../arcade/room-chat');
const chat = roomChat.create('spinsolve');
const store = require('../arcade/room-store')('spinsolve');
const clock = require('../arcade/room-clock');
const live = require('../arcade/live-cap');
const seats = require('../arcade/seats');
const { makesRoom } = require('./make-room');
const { stamp } = require('../arcade/news-order');

const rooms = new Map();
const MAX_ROOMS = 300;
const MAX_PLAYERS = game.MAX_PLAYERS;
const TTL_MS = 24 * 60 * 60 * 1000;   // a room nobody has touched for a day is closed
const OVER_TTL_MS = 60 * 60 * 1000;   // one that's on its results, with nobody there, after an hour
const PER_ADDRESS = 10;               // lobbies and games one address can host at once
const ABANDONED_MS = 15 * 60 * 1000;  // nobody has been there this long: it doesn't count as one of the ten
const SWEEP_MS = 10 * 60 * 1000;
const HEARTBEAT_MS = 25000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROUNDS = [1, 3, 5];
const TURN_SECS = [0, 30, 45, 60, 90];
// A player who owes a letter, or is buying a vowel or solving, has the turn timer's
// seconds. The room keeps when that ends, so every device shows the same time, one
// that reloads included. The player's own device says time's up; this is how much
// longer the server waits before it passes the turn itself, for a device that went away.
const CLOCK_GRACE_MS = 4000;
const WHEEL_MS = 4250;                // the wheel turning on every device, before the time for a letter starts
const HOST_GONE_MS = 60 * 1000;       // the host's device is away this long: someone else becomes the host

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
  } while (rooms.has(code));
  return code;
}

// ---- kept between restarts ---------------------------------------------------------
// A room as plain data: everything but who's connected and its running clock.
// It holds the seats' tokens, so it never leaves the server.
function pack(r) {
  return {
    code: r.code, phase: r.phase, hostId: r.hostId, settings: r.settings, lastActivity: r.lastActivity, ip: r.ip,
    players: r.players.map(p => ({ id: p.id, token: p.token, was: p.was || [], name: p.name, profileId: p.profileId, ready: p.ready, kid: !!p.kid, dev: p.dev || null, left: !!p.left, lostHost: !!p.lostHost })),
    muted: [...r.muted], order: r.order, gameId: r.gameId, seq: r.seq, final: r.final, clock: r.clock
  };
}
function changed(r) {
  r.lastActivity = Date.now();
  store.saveSoon(r.code, () => (rooms.get(r.code) === r ? pack(r) : null));
  broadcast(r);
}
const saveNow = r => store.saveNow(r.code, pack(r));
function drop(r, event = 'closed') {
  stopClock(r);
  clearTimeout(r.hostTimer);
  for (const c of r.clients) {
    try { c.res.write(`event: ${event}\ndata: {}\n\n`); c.res.end(); } catch { /* gone */ }
  }
  r.clients.clear();
  rooms.delete(r.code);
  store.remove(r.code);
  chat.clear(r.code);
  if (r.gameId) game.drop(r.gameId);
}
const isText = v => typeof v === 'string';
function restore() {
  return store.restoreEach(({ code, data }) => {
    if (!/^[A-Z2-9]{4}$/.test(code) || data.code !== code || !Array.isArray(data.players) || !data.players.length || data.players.length > MAX_PLAYERS) return false;
    if (!data.players.every(p => p && isText(p.id) && isText(p.token) && p.token.length >= 32 && isText(p.name))) return false;
    if (!data.players.some(p => p.id === data.hostId) || !data.settings || !['lobby', 'playing', 'over'].includes(data.phase)) return false;
    const r = {
      code, phase: data.phase, hostId: data.hostId, settings: cleanSettings(data.settings), lastActivity: Number(data.lastActivity) || Date.now(), ip: isText(data.ip) ? data.ip : '',
      players: data.players.map(p => ({ id: p.id, token: p.token, was: seats.readWas(p.was), name: p.name, profileId: p.profileId || null, ready: !!p.ready, kid: !!p.kid,
        dev: typeof p.dev === 'string' && /^[a-f0-9]{32}$/.test(p.dev) ? p.dev : null, left: !!p.left, lostHost: !!p.lostHost, clients: 0 })),
      muted: new Set(Array.isArray(data.muted) ? data.muted : []), order: Array.isArray(data.order) ? data.order.filter(isText) : [],
      gameId: isText(data.gameId) ? data.gameId : null, seq: Number.isInteger(data.seq) ? data.seq : 0, final: data.final || null,
      clients: new Set(), timer: null, clock: null, hostTimer: null, hostAway: 0, seenAt: Number(data.lastActivity) || Date.now()
    };
    // A game the arcade no longer has (it was over, or its row was lost): back to the lobby.
    if (r.phase === 'playing' && !game.games.has(r.gameId)) toLobby(r);
    if (r.phase === 'playing') agree(r, game.games.get(r.gameId));
    if (!r.players.length || (r.phase !== 'playing' && !here(r).length)) return false;
    rooms.set(code, r);
    // A letter that was owed is owed again, with the full time, since the arcade was the one that was away.
    const g = r.phase === 'playing' ? game.games.get(r.gameId) : null;
    const was = data.clock && typeof data.clock === 'object' ? data.clock : null;
    if (g && here(r).length) {
      if (g.phase === 'letter') startClock(r, g, 'letter', 0);
      else if (g.phase === 'turn' && was && ['vowel', 'solve'].includes(was.kind) && was.by === g.cur) startClock(r, g, was.kind);
    }
    watchHost(r);
    store.saveSoon(r.code, () => (rooms.get(r.code) === r ? pack(r) : null));
    return true;
  });
}

// A room and its game are written at different moments, so a power cut can leave one a step behind the
// other. The game says whether it's over; the room says who left it.
function agree(r, g) {
  r.order.forEach((id, seat) => {
    const p = r.players.find(x => x.id === id);
    const gone = !p || p.left;
    if (gone && !g.out.includes(seat)) game.sitOut(g, seat);
    else if (!gone && g.out.includes(seat)) game.comeBack(g, seat);
  });
  if (g.phase === 'over') { r.phase = 'over'; r.final = viewOf(g); }
}

// ---- the room ------------------------------------------------------------------------
// What the host chooses: the puzzles (a level, or one pack), how many rounds,
// and the turn timer. level and adult are worked out by routes.js from the
// puzzles picked, which also checks the host may play them.
function cleanSettings(s) {
  return {
    level: isText(s.level) ? s.level.slice(0, 20) : 'kids', adult: !!s.adult, pack: Number.isInteger(s.pack) && s.pack > 0 ? s.pack : 0,
    packLabel: isText(s.packLabel) ? s.packLabel.slice(0, 40) : '', levelLabel: isText(s.levelLabel) ? s.levelLabel.slice(0, 40) : '',
    rounds: ROUNDS.includes(Number(s.rounds)) ? Number(s.rounds) : 3,
    turnSecs: TURN_SECS.includes(Number(s.turnSecs)) ? Number(s.turnSecs) : 45
  };
}

// Who's in the room right now. Someone who left a game keeps their seat (`left`) until it's over, so
// they can come back to it; until then they're not in the room.
const here = r => r.players.filter(p => !p.left);

function toLobby(r) {
  stopClock(r);
  // Whoever left the game that's over has nothing to come back to.
  r.players = here(r);
  if (r.players.length && !r.players.some(p => p.id === r.hostId)) r.hostId = r.players[0].id;
  if (r.gameId) game.drop(r.gameId);
  r.phase = 'lobby';
  r.gameId = null;
  r.order = [];
  r.final = null;
  for (const p of r.players) p.ready = p.id === r.hostId;
}

// Games people closed the tab on. They can still be picked up from Continue, but they don't keep the same
// address (a whole household is one) from starting another.
const abandoned = (r, now = Date.now()) => !r.clients.size && now - r.seenAt >= ABANDONED_MS;
function roomForOne() {
  const out = makesRoom([...rooms.values()], abandoned);
  if (out) drop(out);
}

// profile: { id, name } when the host has one. ip: who's asking, for the per-address cap.
// dev: the key of the device making it, for a ban (arcade/removals.js).
function create({ name, settings, profile, ip = '', kid = false, dev = null }) {
  // Counted the way the rate limiter counts a visitor (a whole IPv6 network is one), and only a fingerprint is kept.
  ip = live.fingerprint(ip, 'spinsolve');
  if (ip && [...rooms.values()].filter(r => r.ip === ip && r.phase !== 'over' && !abandoned(r)).length >= PER_ADDRESS) {
    throw fail('That\'s a lot of Spin & Solve games at once. Finish one first.', 429);
  }
  // (After the check above, so a request that's refused never costs anyone a game.)
  if (rooms.size >= MAX_ROOMS) roomForOne();
  if (rooms.size >= MAX_ROOMS) throw fail('The arcade is full of Spin & Solve games. Try again later.', 503);
  const host = { id: makeId(), token: makeToken(), name: cleanName(profile ? profile.name : name, 'Player 1'), profileId: profile ? profile.id : null, ready: true, kid: !!kid, dev: dev || null, clients: 0 };
  const r = {
    code: makeCode(), phase: 'lobby', hostId: host.id, settings: cleanSettings(settings || {}), players: [host], muted: new Set(),
    order: [], gameId: null, seq: 0, final: null, clients: new Set(), timer: null, clock: null, hostTimer: null, hostAway: 0, seenAt: Date.now(), lastActivity: Date.now(), ip
  };
  rooms.set(r.code, r);
  store.saveNow(r.code, pack(r));
  return ticket(r, host);
}

function room(code) {
  const r = rooms.get(String(code || '').toUpperCase());
  if (!r) throw fail('This game isn\'t available.', 404);
  return r;
}
function authenticate(r, playerId, token) {
  const p = r.players.find(x => x.id === playerId);
  return seats.check(p && !p.left ? p : null, token);
}
function host(r, playerId, token) {
  const p = authenticate(r, playerId, token);
  if (p.id !== r.hostId) throw fail('Only the host can do that.', 403);
  return p;
}
const seatOf = (r, profile) => (profile ? r.players.find(p => p.profileId && p.profileId === profile.id) : null);
const ticket = (r, p) => ({ code: r.code, playerId: p.id, token: p.token });

// Someone's own seat, on the device asking (arcade/seats.js). If they had left the game, they're back in it.
function sitDown(r, p, kid, dev) {
  seats.move(r.clients, p);
  p.kid = !!kid;
  if (dev) p.dev = dev;
  if (p.left) {
    p.left = false;
    saveNow(r);
    // Everyone had left: whoever comes back first is the host.
    if (!here(r).some(x => x.id === r.hostId)) r.hostId = p.id;
    chat.note(r.code, `${p.name} is back`);
    const g = gameOf(r);
    const seat = seatIndex(r, p);
    if (g && r.phase === 'playing' && seat >= 0) {
      game.comeBack(g, seat);
      publish(r, g, 'back', seat, { name: p.name }, '');
    }
  }
  saveNow(r);
  changed(r);
  watchHost(r);
  return ticket(r, p);
}

// Joining from a list or a QR code. Someone already in it with this profile
// gets their own seat back, on any device.
// kid: a kid's or a teen's device, and dev: the key of the device joining (arcade/removals.js), both kept with the seat.
function join(code, name, profile, kid = false, dev = null) {
  const r = room(code);
  const mine = seatOf(r, profile);
  if (mine) return sitDown(r, mine, kid, dev);
  if (r.phase !== 'lobby') throw fail('That game has already started.', 409);
  if (r.players.length >= MAX_PLAYERS) throw fail('That game is full.', 409);
  const p = { id: makeId(), token: makeToken(), name: freeName(r, cleanName(profile ? profile.name : name, `Player ${r.players.length + 1}`)), profileId: profile ? profile.id : null, ready: false, kid: !!kid, dev: dev || null, clients: 0 };
  r.players.push(p);
  chat.note(r.code, `${p.name} joined`);
  changed(r);
  return ticket(r, p);
}
// A second Milo is "Milo 2", so everyone can tell whose turn it is.
function freeName(r, base) {
  const used = new Set(r.players.map(p => p.name.toLowerCase()));
  let n = base;
  for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base.slice(0, 15 - String(i).length).trim()} ${i}`;
  return n;
}
// Has this profile left the game it has a seat in? Coming back is a way in, like joining (routes.js asks).
function isAway(code, profile) {
  const mine = seatOf(room(code), profile);
  return !!mine && !!mine.left;
}
const going = code => room(code).phase === 'playing';
function seatFor(code, profile, kid = false, dev = null) {
  const r = room(code);
  const mine = seatOf(r, profile);
  if (!mine) throw fail('You don\'t have a seat in this game.', 404);
  return sitDown(r, mine, kid, dev);
}

function tell(r, p, event, data = {}) {
  for (const c of [...r.clients]) {
    if (c.playerId !== p.id) continue;
    try { c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); c.res.end(); } catch { /* gone */ }
  }
}
function unseat(r, p) {
  r.players = r.players.filter(x => x.id !== p.id);
  r.muted.delete(p.id);
}

// The lobby just turned adult: a kid's or a teen's device leaves, and its page is told why.
function moveOutForAdultLevel(r) {
  const going = r.players.filter(p => p.id !== r.hostId && p.kid);
  for (const p of going) { unseat(r, p); tell(r, p, 'moved', { why: 'adult' }); }
  if (!going.length) return;
  const names = going.map(p => p.name);
  const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  chat.note(r.code, `${who} ${names.length === 1 ? 'was' : 'were'} removed, the host switched game mode to adult.`);
}

// settings: already checked by routes.js (the puzzles exist and the host may play them).
function setSettings(code, playerId, token, settings) {
  const r = room(code);
  host(r, playerId, token);
  if (r.phase !== 'lobby') throw fail('The game has already started.', 409);
  const next = cleanSettings(settings);
  // New settings mean everyone agrees again: Ready goes back to Not ready.
  if (JSON.stringify(next) !== JSON.stringify(r.settings)) for (const p of r.players) if (p.id !== r.hostId) p.ready = false;
  const turnedAdult = next.adult && !r.settings.adult;
  r.settings = next;
  if (turnedAdult) moveOutForAdultLevel(r);
  changed(r);
  return snapshot(r, playerId);
}

function ready(code, playerId, token, on) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  if (r.phase !== 'lobby') throw fail('The game has already started.', 409);
  if (p.id !== r.hostId) { p.ready = !!on; changed(r); }
  return snapshot(r, playerId);
}

// pool: the puzzles for the room's settings, from routes.js -> { pool, poolKey, level, packLabel }.
function start(code, playerId, token, pool) {
  const r = room(code);
  host(r, playerId, token);
  if (r.phase !== 'lobby') throw fail('The game has already started.', 409);
  if (r.players.length < 2) throw fail('Wait for someone to join first.', 409);
  if (r.players.some(p => p.id !== r.hostId && !p.ready)) throw fail('Wait until everyone is ready.', 409);
  // The game belongs to the room, not to one visitor: it isn't counted against anyone's share of games.
  const g = game.start({ pool: pool.pool, poolKey: pool.poolKey, names: r.players.map(p => p.name), rounds: r.settings.rounds,
    level: pool.level, adult: r.settings.adult, packLabel: pool.packLabel, profileId: null, ip: null, room: true });
  r.gameId = g.id;
  r.order = r.players.map(p => p.id);
  r.phase = 'playing';
  r.final = null;
  r.seq++;
  chat.note(r.code, 'The game started');
  changed(r);
  return snapshot(r, playerId);
}

function say(code, playerId, token, text) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  chat.say(r.code, { seat: p.id, name: p.name, muted: r.muted.has(p.id), family: !r.settings.adult,
    tell: { to: here(r).filter(x => x.profileId && !(x.clients > 0)).map(x => x.profileId), from: p.profileId || null, game: 'Spin & Solve', url: `/spinsolve.html?room=${r.code}` } }, text);
  r.lastActivity = Date.now();
  broadcast(r);
  return { ok: true };
}

function mute(code, playerId, token, target, on) {
  const r = room(code);
  host(r, playerId, token);
  const t = here(r).find(p => p.id === target);
  if (!t) throw fail('That player already left.', 400);
  if (t.id === r.hostId) throw fail('Choose someone else in the game.', 400);
  if (on) r.muted.add(t.id); else r.muted.delete(t.id);
  changed(r);
  return snapshot(r, playerId);
}

// ---- the game ------------------------------------------------------------------------
const gameOf = r => (r.gameId && game.games.has(r.gameId) ? game.get(r.gameId) : null);
// What a device may see of the room's game: game.js's own view, without the game's id (the room is
// the only way to make a move in it, and nothing else needs its name) and without the solo save.
function viewOf(g) {
  const v = game.view(g);
  delete v.id;
  delete v.canSave;
  return v;
}
// What whoever's turn it is still owes: { kind: 'letter' | 'vowel' | 'solve', by: their place, ends }. ends is
// when their time is up, or null with the turn timer off. If the answer never comes, the server passes the turn.
function stopClock(r) {
  clearTimeout(r.timer);
  r.timer = null;
  r.clock = null;
}
function startClock(r, g, kind, first = kind === 'letter' ? WHEEL_MS : 0) {
  stopClock(r);
  r.clock = { kind, by: g.cur, ends: r.settings.turnSecs ? Date.now() + first + r.settings.turnSecs * 1000 : null };
  armClock(r);
}
function armClock(r) {
  clearTimeout(r.timer);
  r.timer = null;
  const c = r.clock;
  if (!c || !c.ends) return;
  r.timer = clock(Math.max(0, c.ends + CLOCK_GRACE_MS - Date.now()), () => {
    const now = gameOf(r);
    if (rooms.get(r.code) !== r || r.clock !== c || !now || now.cur !== c.by || now.phase !== (c.kind === 'letter' ? 'letter' : 'turn')) return;
    publish(r, now, 'timeup', c.by, game.timeUp(now), '');
  }, () => drop(r));
  if (typeof r.timer.unref === 'function') r.timer.unref();
}
// As the devices see it: how long is left, so a clock that's set wrong on one of them doesn't matter.
const clockView = r => (r.clock ? { kind: r.clock.kind, by: r.clock.by, left: r.clock.ends ? Math.max(0, r.clock.ends - Date.now()) : null } : null);

// The host's device has been away for a while: the next player who's here becomes the host, so the game can go on.
const nextHost = r => {
  const can = here(r).filter(p => p.id !== r.hostId);
  return can.find(p => p.clients > 0 && !p.kid) || can.find(p => p.clients > 0) || null;
};
function watchHost(r) {
  clearTimeout(r.hostTimer);
  r.hostTimer = null;
  const h = r.players.find(p => p.id === r.hostId);
  if (rooms.get(r.code) !== r || !h) return;
  if (h.clients > 0) { r.hostAway = 0; return; }
  if (!r.hostAway) r.hostAway = Date.now();
  const wait = r.hostAway + HOST_GONE_MS - Date.now();
  if (wait > 0) {
    r.hostTimer = clock(wait, () => watchHost(r), () => drop(r));
    if (typeof r.hostTimer.unref === 'function') r.hostTimer.unref();
    return;
  }
  // (With nobody here, it's asked again when someone connects.)
  const next = nextHost(r);
  if (!next) return;
  h.ready = false;
  h.lostHost = true;
  r.hostId = next.id;
  r.hostAway = 0;
  chat.note(r.code, `${next.name} is the host now`);
  changed(r);
}
const seatIndex = (r, p) => r.order.indexOf(p.id);

// Every move is numbered and sent to every device with what happened (where the
// wheel stopped, where the letters are), so each one can show it the way the
// device that made the move does. nonce: the mover's own mark, so its page can
// tell its own move from someone else's.
function publish(r, g, kind, by, result, nonce) {
  // Someone else leaving or coming back doesn't touch the time of whoever's turn it is.
  const same = ['left', 'back'].includes(kind) && r.clock && r.clock.by === g.cur && g.phase === (r.clock.kind === 'letter' ? 'letter' : 'turn');
  if (!same) {
    stopClock(r);
    if (g.phase === 'letter') startClock(r, g, 'letter');
  }
  r.seq++;
  const v = viewOf(g);
  if (v.phase === 'over') {
    r.phase = 'over';
    r.final = v;
  }
  r.lastActivity = Date.now();
  store.saveSoon(r.code, () => (rooms.get(r.code) === r ? pack(r) : null));
  const move = { seq: r.seq, kind, by, nonce: nonce || '', result };
  for (const c of r.clients) {
    try { c.res.write(`event: move\ndata: ${JSON.stringify({ ...move, room: snapshot(r, c.playerId) })}\n\n`); } catch { /* closed */ }
  }
  return move;
}

const MOVES = {
  spin: g => game.spin(g),
  letter: (g, b) => game.call(g, b.letter, b.vowel === true),
  solve: (g, b) => game.solve(g, b.guess),
  timeup: g => game.timeUp(g),
  next: g => { game.nextRound(g); return {}; }
};
// A move from a device: only whoever's turn it is may spin, call a letter, solve
// or run out of time. Anyone playing may go on to the next round.
function act(code, playerId, token, body = {}) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  const g = r.phase === 'playing' ? gameOf(r) : null;
  if (!g) throw fail(r.phase === 'lobby' ? 'The game hasn\'t started yet.' : 'This game is over.', 409);
  const kind = String(body.kind || '');
  if (!Object.hasOwn(MOVES, kind)) throw fail('That isn\'t a move in this game.');
  const seat = seatIndex(r, p);
  if (seat < 0 || g.out.includes(seat)) throw fail('You\'re not in this game.', 403);
  if (kind !== 'next' && g.cur !== seat) throw fail('It\'s not your turn.', 409);
  const by = kind === 'next' ? seat : g.cur;
  const result = MOVES[kind](g, body);
  // The others see what a wrong try was, starred out like the chat in a family game. A muted player's isn't passed on.
  let tried = kind === 'solve' && !result.correct && !r.muted.has(p.id) ? String(body.guess).slice(0, 200).replace(/[^\p{L}\p{N}' &-]+/gu, ' ').replace(/\s+/g, ' ').trim().toUpperCase() : '';
  if (!r.settings.adult) tried = roomChat.familyFilter(tried);
  if (tried.length > 40) tried = `${tried.slice(0, 39).trim()}…`;
  const move = publish(r, g, kind, by, tried ? { ...result, guess: tried } : result, typeof body.nonce === 'string' ? body.nonce.slice(0, 40) : '');
  return { ...result, seq: move.seq, room: snapshot(r, p.id), state: viewOf(g) };
}

// Whoever's turn it is opened the vowels or the answer box (or closed it again): the other devices are
// told, so they see what the wait is for. Their time starts here, and saying it again doesn't start it over.
function doing(code, playerId, token, what) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  const g = r.phase === 'playing' ? gameOf(r) : null;
  if (!g || g.phase !== 'turn' || g.cur !== seatIndex(r, p)) return { ok: false };
  const kind = ['vowel', 'solve'].includes(what) ? what : '';
  if (kind === (r.clock ? r.clock.kind : '')) return { ok: true, clock: clockView(r) };
  if (kind) startClock(r, g, kind); else stopClock(r);
  store.saveSoon(r.code, () => (rooms.get(r.code) === r ? pack(r) : null));
  const data = JSON.stringify({ by: g.cur, what: kind, clock: clockView(r) });
  for (const c of r.clients) {
    if (c.playerId === p.id) continue;
    try { c.res.write(`event: doing\ndata: ${data}\n\n`); } catch { /* closed */ }
  }
  return { ok: true, clock: clockView(r) };
}

// Someone is gone from a game that's going: their place and total stay, and the turn skips them.
// keep: they left by themselves and have a profile, so their seat waits for them. The game waits too,
// even when nobody is left in it, as long as someone can come back.
function sitOut(r, p, note, { removed = false, keep = false } = {}) {
  const g = r.phase === 'playing' ? gameOf(r) : null;
  const seat = seatIndex(r, p);
  const wasHere = !p.left;
  if (keep) p.left = true; else unseat(r, p);
  if (!r.players.length || (!g && !here(r).length)) { drop(r); return; }
  if (!here(r).some(x => x.id === r.hostId)) {
    r.hostId = (nextHost(r) || here(r)[0] || r.players[0]).id;
    r.hostAway = 0;
    p.lostHost = p.id !== r.hostId;   // told who the host is when they come back
  }
  saveNow(r);
  if (wasHere) {
    chat.note(r.code, note);
    if (g && seat >= 0) {
      const out = game.sitOut(g, seat);
      if (out.empty) stopClock(r); else publish(r, g, 'left', seat, { name: p.name, removed }, '');
    }
  }
  changed(r);
  watchHost(r);
}

// Who a seat is, for the host asking (arcade/removals.js). inGame: the game has started.
function find(code, playerId, token, target) {
  const r = room(code);
  const h = host(r, playerId, token);
  const t = here(r).find(p => p.id === target);
  if (!t) throw fail('That player already left.', 400);
  if (t.id === r.hostId) throw fail('Choose someone else in the game.', 400);
  return { host: { name: h.name, profileId: h.profileId || null, kid: !!h.kid }, player: { name: t.name, profileId: t.profileId || null, dev: t.dev || null },
    room: r.code, inGame: r.phase !== 'lobby' };
}
// The host taking someone out: from a seat in the lobby, or out of a game that's going. Only through
// arcade/removals.js, which has checked the host's reason and note: made() writes the record.
function remove(code, playerId, token, target, made) {
  const r = room(code);
  const who = find(code, playerId, token, target);
  const t = r.players.find(p => p.id === target);
  const done = made ? made(who) : null;
  tell(r, t, 'removed', done ? { removal: done.id } : {});
  if (r.phase === 'lobby') {
    unseat(r, t);
    chat.note(r.code, `${t.name} was removed.`);
    changed(r);
  } else sitOut(r, t, `${t.name} was removed.`, { removed: true });
  return snapshot(r, playerId);
}
require('../arcade/removals').register('spinsolve', { title: 'Spin & Solve', find, remove });
// The seats a ban can take someone out of.
require('../arcade/removals').waiting('spinsolve', () => [...rooms.values()].filter(r => r.phase !== 'playing').flatMap(r => here(r).map(p => (
  { code: r.code, id: p.id, profileId: p.profileId || null, dev: p.dev || null, clients: r.clients, leave: () => leave(r.code, p.id, p.token) }))));

// Leaving. In the lobby the host leaving closes it and anyone else gives up
// their seat. In a game, the one leaving sits out and the game goes on; if it
// was the host, the next player becomes the host. With a profile they can come
// back to their seat (the home page's Continue row), until the game is over.
function leave(code, playerId, token) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  if (r.phase === 'lobby') {
    if (p.id === r.hostId) { drop(r); return { ok: true, closed: true }; }
    unseat(r, p);
    chat.note(r.code, `${p.name} left`);
    changed(r);
    return { ok: true };
  }
  tell(r, p, 'left');
  sitOut(r, p, `${p.name} left`, { keep: r.phase === 'playing' && !!p.profileId });
  return { ok: true };
}
// Leaving for good, from the Continue row: the seat goes too.
function quit(code, profile) {
  const r = room(code);
  const p = seatOf(r, profile);
  if (!p) throw fail('You don\'t have a seat in this game.', 404);
  if (r.phase === 'lobby') return leave(code, p.id, p.token);
  tell(r, p, 'left');
  sitOut(r, p, `${p.name} left`);
  return { ok: true };
}

// The rooms as arcade/tv-family.js reads them, for the day the adult games on a TV close.
const tvRooms = () => [...rooms.values()].map(r => ({
  adult: !!r.settings.adult, over: r.phase === 'over', screen: null, players: r.players, clients: r.clients,
  out: p => {
    if (r.phase !== 'lobby') return sitOut(r, p, `${p.name} left`);
    if (p.id === r.hostId) return drop(r);
    unseat(r, p);
    chat.note(r.code, `${p.name} left`);
    changed(r);
  },
  close: () => drop(r), save: () => changed(r)
}));

// After the results: the host takes everyone still here back to the lobby for another game.
function again(code, playerId, token) {
  require('../arcade/removals').tidy('spinsolve', code);
  const r = room(code);
  host(r, playerId, token);
  if (r.phase !== 'over') throw fail('This game isn\'t over yet.', 409);
  toLobby(r);
  r.seq++;
  changed(r);
  return snapshot(r, playerId);
}

// What one device may see. The game inside it is game.js's own view: the board
// with every hidden letter as _, and the answer only once the round is over.
function snapshot(r, viewerId) {
  const me = r.players.find(p => p.id === viewerId);
  const hostP = r.players.find(p => p.id === r.hostId);
  const g = r.phase === 'playing' ? gameOf(r) : null;
  return {
    made: stamp(), code: r.code, phase: r.phase, seq: r.seq,
    host: !!me && me.id === r.hostId, hostName: hostP ? hostP.name : '',
    settings: { ...r.settings },
    // seat: the player's place in the game's list of players (-1 in the lobby).
    seats: here(r).map(p => ({ id: p.id, name: p.name, seat: r.order.indexOf(p.id), online: p.clients > 0, host: p.id === r.hostId,
      ready: p.id === r.hostId || !!p.ready, muted: r.muted.has(p.id), you: p.id === viewerId })),
    max: MAX_PLAYERS,
    allReady: r.players.length >= 2 && r.players.every(p => p.id === r.hostId || p.ready),
    muted: !!me && r.muted.has(me.id),
    chat: chat.list(r.code, viewerId),
    you: me ? r.order.indexOf(me.id) : -1,
    clock: clockView(r),
    // This player was the host, and someone else is now: their page says so when it opens.
    lostHost: !!me && !!me.lostHost && me.id !== r.hostId,
    game: g ? viewOf(g) : r.final
  };
}

// ---- live updates --------------------------------------------------------------------
function broadcast(r) {
  for (const c of r.clients) {
    try { c.res.write(`event: state\ndata: ${JSON.stringify(snapshot(r, c.playerId))}\n\n`); } catch { /* closed */ }
  }
}
function subscribe(code, playerId, token, res) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 2000\n\n');
  const client = { playerId: p.id, res };
  live.capStreams(r.clients, p.id);   // one seat keeps a few connections; the oldest closes
  r.clients.add(client);
  p.clients++;
  watchHost(r);
  const heartbeat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } }, HEARTBEAT_MS);
  broadcast(r);
  p.lostHost = false;
  const close = () => {
    clearInterval(heartbeat);
    if (r.clients.delete(client)) {
      p.clients = Math.max(0, p.clients - 1);
      r.seenAt = Date.now();
      if (rooms.get(r.code) === r) { broadcast(r); watchHost(r); }
    }
  };
  res.on('close', close);
  res.on('error', close);
}

// ---- other parts of the arcade -------------------------------------------------------
// Every lobby, for everyone (List Hosted Games, and the home page's list).
function lobbies(profile) {
  const out = [];
  for (const r of rooms.values()) {
    if (r.phase !== 'lobby') continue;
    const h = r.players.find(p => p.id === r.hostId) || r.players[0] || {};
    out.push({ code: r.code, host: h.name || '', players: r.players.map(p => p.name), count: r.players.length, max: MAX_PLAYERS,
      // Anyone can see this list, so an adult lobby says only its level, not what its pack is called.
      status: r.players.length >= MAX_PLAYERS ? 'full' : 'open', adult: r.settings.adult, settings: { ...r.settings, ...(r.settings.adult ? { pack: 0, packLabel: '' } : {}) },
      mine: !!profile && r.players.some(p => p.profileId === profile.id) });
  }
  return out;
}

// The Continue row: one person's games in progress, the ones they left included.
function mine(profile) {
  const out = [];
  for (const r of rooms.values()) {
    const me = seatOf(r, profile);
    const g = me && r.phase === 'playing' ? game.games.get(r.gameId) : null;
    if (!g) continue;
    out.push({ code: r.code, round: g.round, rounds: g.rounds, others: r.players.filter(p => p.id !== me.id).map(p => p.name),
      yourTurn: !me.left && g.phase !== 'roundover' && g.cur === seatIndex(r, me), updatedAt: r.lastActivity });
  }
  return out;
}

function sweep(now = Date.now()) {
  for (const r of [...rooms.values()]) {
    if (now - r.lastActivity >= (r.phase === 'over' && !r.clients.size ? OVER_TTL_MS : TTL_MS)) drop(r);
    // A game that was swept from under its room (nobody moved for a day): the room goes with it.
    else if (r.phase === 'playing' && !game.games.has(r.gameId)) drop(r);
  }
}
const sweeper = setInterval(sweep, SWEEP_MS);
if (typeof sweeper.unref === 'function') sweeper.unref();

// Only for the test suite: moves a room's times up, so a test doesn't have to wait them out, or closes it.
function hurry(code, what) {
  const r = room(code);
  if (what === 'quiet') r.seenAt = Date.now() - ABANDONED_MS;
  if (what === 'close') drop(r);   // one address has ten rooms at once, so a test that's done takes its own away
  if (what === 'host') { r.hostAway = r.hostAway ? Date.now() - HOST_GONE_MS : 0; watchHost(r); }
  if (what === 'clock' && r.clock && r.clock.ends) { r.clock.ends = Date.now() - CLOCK_GRACE_MS; armClock(r); }
  return { ok: true };
}

module.exports = { tvRooms, hurry, isAway, going, create, join, seatFor, setSettings, ready, start, say, mute, remove, leave, quit, again, act, doing, snapshot, room,
  authenticate, subscribe, lobbies, mine, sweep, restore, MAX_PLAYERS, ROUNDS, TURN_SECS, CLOCK_GRACE_MS, _rooms: rooms };
