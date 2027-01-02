'use strict';

// Shuffle Scuffle rooms: a device each, everyone racing on the same letters
// at the same time. A room is a lobby anyone can find in List Hosted Games and
// join; its four-letter code is only its name in links and QR codes. The
// server keeps the clock, checks every word and adds up every score; devices
// only send the words people spell.
// A room can be hosted by a screen (a TV): it shows the letters, the clock
// and everyone's counts to the whole room, and isn't a player itself.
// Rooms live in memory, and each one is written down as it changes
// (arcade/room-store.js) and read back when the arcade starts, so a restart
// or a power cut ends nobody's game: the seats, the scores, the round and the
// time left on its clock all come back, and the pages carry on by themselves.
// Back in the middle of a game keeps a signed-in player's seat, words and score
// (arcade/away.js). The rounds go on, and nobody waits for them to be done.

const crypto = require('node:crypto');
const seats = require('../arcade/seats');
const game = require('./game');
const adultJoin = require('../arcade/adult-join');
// A seat saved before kids were marked (2026-11-15) has no kid field. One that
// also had no adult's sign-in may be a kid's, so it counts as one.
const oldKid = p => ('kid' in p ? !!p.kid : !p.adultSignin);
const store = require('../arcade/room-store')('scuffle');
const clock = require('../arcade/room-clock');
const makeAway = require('../arcade/away');
// The lobby has a chat while everyone waits. It isn't there during the game.
const chat = require('../arcade/room-chat').create('scuffle');

const rooms = new Map();
const MAX_ROOMS = 200;
const MAX_PLAYERS = 12;
const MAX_WORDS = 300;
const GRACE_MS = 1500;
const TTL_MS = 6 * 60 * 60 * 1000;
const HEARTBEAT_MS = 25000;
const NOTICE_MS = 15000;
// No O/0 or I/1, so a code is easy to read in a link.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const makeToken = () => crypto.randomBytes(24).toString('hex');
const makeId = () => crypto.randomBytes(8).toString('hex');
const cleanName = (raw, fallback) => String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 16) || fallback;

function makeCode() {
  let code;
  do code = Array.from({ length: 4 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join('');
  while (rooms.has(code));
  return code;
}

const cleanSettings = (s = {}) => ({
  rounds: game.roundsOf(s.rounds),
  seconds: game.secondsOf(s.seconds),
  dictionary: game.profileOf(s.dictionary)
});

function newPlayer(r, name) {
  const used = new Set(r.players.map(p => p.name.toLowerCase()));
  const base = cleanName(name, `Player ${r.players.length + 1}`);
  let out = base;
  for (let n = 2; used.has(out.toLowerCase()); n++) out = `${base} ${n}`;
  return { id: makeId(), token: makeToken(), name: out, score: 0, found: new Map(), roundScore: 0, done: false, clients: 0, joinedAt: Date.now(), seenAt: Date.now() };
}

// screen: this device (a TV) hosts and shows the game, and doesn't play.
// profile: { id, name } when the host has one.
// kid: the lobby is being made on a kid's or a teen's device, which its host seat remembers.
// dev: the key of the device making it, for a ban (arcade/removals.js).
function create({ name, settings, screen = false, profile = null, kid = false, dev = null }) {
  if (rooms.size >= MAX_ROOMS) sweep();
  if (rooms.size >= MAX_ROOMS) away.makeRoom();
  if (rooms.size >= MAX_ROOMS) throw fail('Too many games running right now. Try again later.', 503);
  const r = {
    code: makeCode(), settings: cleanSettings(settings), phase: 'lobby', players: [], hostId: null, screen: null,
    rounds: [], index: -1, endsAt: 0, firstFull: null, timer: null, clients: new Set(),
    lastActivity: Date.now(), history: []
  };
  if (screen) {
    r.screen = { id: makeId(), token: makeToken(), name: cleanName(name, 'TV'), clients: 0, screen: true, kid: !!kid, profileId: profile ? profile.id : null, dev: dev || null };
    r.hostId = r.screen.id;
    rooms.set(r.code, r);
    store.saveNow(r.code, pack(r));
    return { code: r.code, playerId: r.screen.id, token: r.screen.token };
  }
  const host = newPlayer(r, name || 'Host');
  host.profileId = profile ? profile.id : null;
  host.kid = !!kid;
  host.dev = dev || null;
  r.players.push(host);
  r.hostId = host.id;
  rooms.set(r.code, r);
  store.saveNow(r.code, pack(r));
  return { code: r.code, playerId: host.id, token: host.token };
}

// ---- kept between restarts ---------------------------------------------------------
// A room as plain data: everything but who's connected right now and its
// running timer. It holds the seats' tokens and the round's words, so it never
// leaves the server.
function pack(r) {
  return {
    code: r.code, settings: r.settings, phase: r.phase, hostId: r.hostId,
    players: r.players.map(p => ({
      id: p.id, token: p.token, was: p.was || [], name: p.name, score: p.score, found: [...p.found], roundScore: p.roundScore,
      done: p.done, joinedAt: p.joinedAt, kid: !!p.kid, profileId: p.profileId || null, dev: p.dev || null, muted: !!p.muted,
      left: !!p.left, lostHost: !!p.lostHost
    })),
    screen: r.screen ? { id: r.screen.id, token: r.screen.token, name: r.screen.name, kid: !!r.screen.kid,
      profileId: r.screen.profileId || null, dev: r.screen.dev || null } : null,
    rounds: r.rounds, index: r.index, endsAt: r.endsAt, firstFull: r.firstFull, history: r.history,
    lastActivity: r.lastActivity
  };
}

// Brings the rooms back when the arcade starts. A round that was being played
// gets the time it had left when it was last written down, because the clock
// stood still while the arcade was away. -> how many came back.
function restore(now = Date.now()) {
  const back = store.restoreEach(({ code, data, savedAt }) => {
    const good = typeof data.code === 'string' && data.code === code && !rooms.has(code) && Array.isArray(data.players) &&
      data.settings && ['lobby', 'playing', 'reveal', 'over'].includes(data.phase) && (data.players.length || data.screen);
    const long = good && ['playing', 'reveal'].includes(data.phase) && data.players.some(p => p && p.profileId);
    if (!good || now - (Number(data.lastActivity) || savedAt) > (long ? Math.max(makeAway.KEPT_MS, TTL_MS) : TTL_MS)) return false;
    const r = {
      code, settings: cleanSettings(data.settings), phase: data.phase, hostId: data.hostId,
      players: data.players.map(p => ({
        id: String(p.id), token: String(p.token), was: seats.readWas(p.was), name: cleanName(p.name, 'Player'), score: Number(p.score) || 0,
        found: new Map(Array.isArray(p.found) ? p.found : []), roundScore: Number(p.roundScore) || 0, done: !!p.done,
        clients: 0, joinedAt: Number(p.joinedAt) || now, kid: oldKid(p),
        profileId: p.profileId || null, dev: typeof p.dev === 'string' && /^[a-f0-9]{32}$/.test(p.dev) ? p.dev : null, muted: !!p.muted,
        left: !!p.left, lostHost: !!p.lostHost, seenAt: now
      })),
      screen: data.screen ? { id: String(data.screen.id), token: String(data.screen.token), name: cleanName(data.screen.name, 'TV'), clients: 0, screen: true, kid: !!data.screen.kid,
        profileId: data.screen.profileId || null, dev: typeof data.screen.dev === 'string' && /^[a-f0-9]{32}$/.test(data.screen.dev) ? data.screen.dev : null } : null,
      rounds: Array.isArray(data.rounds) ? data.rounds : [], index: Number.isInteger(data.index) ? data.index : -1,
      endsAt: Number(data.endsAt) || 0, firstFull: data.firstFull || null, timer: null, clients: new Set(),
      lastActivity: Number(data.lastActivity) || savedAt, history: Array.isArray(data.history) ? data.history : []
    };
    // A round or a reveal with no round behind it can't be shown: back to the lobby, seats and scores kept.
    if ((r.phase === 'playing' || r.phase === 'reveal') && !r.rounds[r.index]) { r.phase = 'lobby'; r.index = -1; r.rounds = []; }
    if (!member(r, r.hostId)) r.hostId = r.screen ? r.screen.id : r.players.slice().sort((a, b) => a.joinedAt - b.joinedAt)[0].id;
    if (r.phase === 'playing') {
      const left = Math.min(r.settings.seconds * 1000, Math.max(1000, r.endsAt - savedAt));
      r.endsAt = now + left;
      r.timer = clock(left + GRACE_MS, () => endRound(r), () => close(r));
    }
    rooms.set(code, r);
    away.watch(r);
    return true;
  });
  chat.keepOnly([...rooms.keys()]);
  return back;
}

function room(code) {
  const r = rooms.get(String(code || '').toUpperCase());
  if (!r) throw fail('This game isn\'t available.', 404);
  return r;
}

// A device in the room: a player, or the screen.
const member = (r, id) => r.players.find(x => x.id === id) || (r.screen && r.screen.id === id ? r.screen : null);
function authenticate(r, playerId, token) {
  // Only text counts: anything else a request can carry here (a list, an object) is nobody's seat or token.
  const p = member(r, typeof playerId === 'string' ? playerId : '');
  // (Someone who left the game comes back to their seat through seatFor.)
  seats.check(p && !p.left ? p : null, token);
  away.seen(p);
  return p;
}
// Who's away (arcade/away.js). A round has no turns, so there's only its end: when everyone who's there is done.
const away = makeAway('scuffle', {
  rooms, code: r => r.code, devices: r => r.players, going: r => isGoing(r),
  settle: r => {
    const here = r.phase === 'playing' ? r.players.filter(p => !away.isAway(p)) : [];
    if (!here.length || !here.every(p => p.done)) return false;
    endRound(r);
    return true;
  },
  hosting: (r, p) => {
    p.muted = false;   // nobody could turn the new host's messages back on
    if (r.phase === 'lobby') chat.note(r.code, `${p.name} is the host now`);
  },
  changed: r => touch(r), close: r => close(r)
});
const requireHost = (r, p) => { if (r.hostId !== p.id) throw fail('Only the host can do that.', 403); };

// One seat per person: joining again gets them their own, on the device asking (arcade/seats.js). If they had left
// the game, they're back in it.
const seatOf = (r, profile) => (profile ? r.players.find(p => p.profileId === profile.id) || null : null);
function sitDown(r, p, kid, dev) {
  seats.move(r.clients, p);
  p.kid = !!kid;
  if (dev) p.dev = dev;
  away.back(r, p);
  touch(r);
  return { code: r.code, playerId: p.id, token: p.token };
}
function mySeat(code, profile) {
  const r = room(code);
  const p = seatOf(r, profile);
  if (!p) throw fail('You don\'t have a seat in this game.', 404);
  return { r, p };
}
function seatFor(code, profile, kid = false, dev = null) {
  const { r, p } = mySeat(code, profile);
  return sitDown(r, p, kid, dev);
}
const isGoing = r => r.phase === 'playing' || r.phase === 'reveal';
const going = code => isGoing(room(code));
const hasLeft = (code, profile) => away.hasLeft(room(code), profile);
// Leaving from the Continue row, as the person whose seat it is.
function quit(code, profile) {
  const { r, p } = mySeat(code, profile);
  seats.hangUp(r.clients, p);
  giveUp(r, p);
}
// The Continue row: the games one person is playing.
function mine(profile) {
  return [...rooms.values()].filter(r => isGoing(r) && seatOf(r, profile)).map(r => ({
    code: r.code, round: r.index + 1, rounds: r.rounds.length, others: r.players.filter(p => p.profileId !== profile.id).map(p => p.name), updatedAt: r.lastActivity
  }));
}

// Joining is open any time, even mid-game: a latecomer starts on zero.
// kid: this device is a kid's or a teen's (arcade/adult-join.js), so it leaves if the game turns adult.
// profile: { id, name } when the person joining has one.
// dev: the key of the device joining (arcade/removals.js), kept with the seat.
function join(code, name, kid = false, profile = null, dev = null) {
  const r = room(code);
  const mine = seatOf(r, profile);
  if (mine) return sitDown(r, mine, kid, dev);
  if (r.players.length >= MAX_PLAYERS) throw fail(`That game is full (${MAX_PLAYERS} players).`, 409);
  const p = newPlayer(r, name);
  p.kid = !!kid;
  p.profileId = profile ? profile.id : null;
  p.dev = dev || null;
  r.players.push(p);
  if (r.phase === 'lobby') chat.note(r.code, `${p.name} joined`);
  touch(r);
  return { code: r.code, playerId: p.id, token: p.token };
}

// A message in the lobby's chat (arcade/room-chat.js). Everyone in the lobby can write one, until the game starts.
function say(code, playerId, token, text) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  if (r.phase !== 'lobby') throw fail('The game has already started.', 409);
  chat.say(r.code, { seat: p.id, name: p.screen ? 'TV' : p.name, muted: !!p.muted, family: r.settings.dictionary !== 'adult',
    tell: { to: r.players.filter(x => x.profileId && !(x.clients > 0)).map(x => x.profileId), from: p.profileId || null, game: 'Shuffle Scuffle', url: `/scuffle.html?join=${r.code}` } }, text);
  touch(r);
}
// The host turning someone's messages off or back on.
function mute(code, playerId, token, target, on) {
  const r = room(code);
  requireHost(r, authenticate(r, playerId, token));
  const t = r.players.find(p => p.id === target);
  if (!t) throw fail('That player already left.', 400);
  if (t.id === r.hostId) throw fail('Choose someone else in the game.', 400);
  t.muted = !!on;
  touch(r);
}

// Who a seat is, for the host asking (arcade/removals.js).
function find(code, playerId, token, target) {
  const r = room(code);
  const h = authenticate(r, playerId, token);
  requireHost(r, h);
  const t = r.players.find(p => p.id === target);
  if (!t) throw fail('That player already left.', 400);
  if (t.id === r.hostId) throw fail('Choose someone else in the game.', 400);
  return { host: { name: h.name, profileId: h.profileId || null, kid: !!h.kid }, player: { name: t.name, profileId: t.profileId || null, dev: t.dev || null } };
}

// The host taking someone out of the lobby. Only through arcade/removals.js, which has
// checked the host's reason and note: made() writes the record.
function remove(code, playerId, token, target, made) {
  const who = find(code, playerId, token, target);
  const r = room(code);
  if (r.phase !== 'lobby') throw fail('The game has already started.', 409);
  const done = made ? made({ ...who, room: r.code }) : null;
  r.players = r.players.filter(p => p.id !== target);
  for (const c of [...r.clients]) {
    if (c.playerId !== target) continue;
    try { c.res.write(`event: removed\ndata: ${JSON.stringify(done ? { removal: done.id } : {})}\n\n`); c.res.end(); } catch { /* gone */ }
    r.clients.delete(c);
  }
  chat.note(r.code, `${who.player.name} was removed.`);
  touch(r);
}
require('../arcade/removals').register('scuffle', { title: 'Shuffle Scuffle', find, remove });

function updateSettings(code, playerId, token, settings = {}) {
  const r = room(code);
  requireHost(r, authenticate(r, playerId, token));
  if (r.phase === 'playing' || r.phase === 'reveal') throw fail('Change the settings between games.', 409);
  const next = cleanSettings({ ...r.settings, ...settings });
  const turningAdult = next.dictionary === 'adult' && r.settings.dictionary !== 'adult';
  if (turningAdult) moveOutForAdultWords(r);
  if (next.dictionary !== 'adult' && r.settings.dictionary === 'adult') chat.familyNow(r.code);
  r.settings = next;
  touch(r);
}

// The room just switched to the unfiltered word list, which is only for adults.
// Everyone the arcade doesn't know to be one leaves, and their page is told why.
// The host stays, and so does anyone signed in with ARKS ID as an adult (asked
// now, not remembered from when they joined).
function moveOutForAdultWords(r) {
  const going = r.players.filter(p => p.id !== r.hostId && p.kid);
  if (!going.length) return;
  const ids = new Set(going.map(p => p.id));
  r.players = r.players.filter(p => !ids.has(p.id));
  for (const c of [...r.clients]) {
    if (!ids.has(c.playerId)) continue;
    try { c.res.write('event: moved\ndata: {"why":"adult"}\n\n'); c.res.end(); } catch { /* gone */ }
    r.clients.delete(c);
  }
  const names = going.map(p => p.name);
  const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  r.notice = { id: makeId(), at: Date.now(), text: `${who} ${names.length === 1 ? 'was' : 'were'} removed, the host switched game mode to adult.` };
}

// List Hosted Games and the home page's list of lobbies: every room, for everyone.
// Joining is open any time, so a room that's in the middle of a game is listed
// too, with the round it's on.
// profile: who's asking, so the room they're already in can be marked as theirs.
function lobbies(profile = null) {
  return [...rooms.values()].filter(r => !away.deserted(r)).map(r => {
    const host = member(r, r.hostId);
    const going = r.phase === 'playing' || r.phase === 'reveal';
    return {
      code: r.code, host: host ? host.name : '', screen: !!r.screen,
      players: r.players.map(p => p.name), count: r.players.length, max: MAX_PLAYERS,
      status: r.players.length >= MAX_PLAYERS ? 'full' : going ? 'playing' : 'open',
      round: going ? { index: r.index + 1, total: r.rounds.length } : null,
      rounds: r.settings.rounds, seconds: r.settings.seconds,
      adult: r.settings.dictionary === 'adult', mine: !!seatOf(r, profile)
    };
  });
}

function start(code, playerId, token) {
  require('../arcade/removals').tidy('scuffle', code);
  const r = room(code);
  requireHost(r, authenticate(r, playerId, token));
  if (r.phase === 'playing' || r.phase === 'reveal') throw fail('A game is already going.', 409);
  // (Whoever left the game before this one has nothing to come back to.)
  r.players = r.players.filter(p => !p.left);
  if (!r.players.length) throw fail('Nobody has joined yet.', 409);
  r.rounds = game.makeRounds({ count: r.settings.rounds, profile: r.settings.dictionary });
  r.history = [];
  for (const p of r.players) p.score = 0;
  r.index = -1;
  nextRound(r);
}

function nextRound(r) {
  clearTimeout(r.timer);
  r.index++;
  r.phase = 'playing';
  r.firstFull = null;
  r.endsAt = Date.now() + r.settings.seconds * 1000;
  for (const p of r.players) { p.found = new Map(); p.roundScore = 0; p.done = false; }
  r.timer = clock(r.settings.seconds * 1000 + GRACE_MS, () => endRound(r), () => close(r));
  touch(r);
}

function word(code, playerId, token, raw) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  if (p.screen) throw fail('TVs display the Game; Players play on devices.', 403);
  if (r.phase !== 'playing' || Date.now() > r.endsAt + GRACE_MS) throw fail('Time\'s up for this round.', 409);
  if (p.found.size >= MAX_WORDS) throw fail('That\'s every word this round can hold.', 409);
  const def = r.rounds[r.index];
  const verdict = game.checkWord(def, raw, p.found);
  if (verdict.ok) {
    // The first person in the room to find the full word gets a bonus.
    const first = verdict.full && !r.firstFull;
    if (first) r.firstFull = { id: p.id, name: p.name };
    verdict.first = first;
    verdict.points = game.pointsFor(verdict.word, def.letters.length, { first });
    p.found.set(verdict.word, verdict.points);
    p.roundScore += verdict.points;
    p.score += verdict.points;
    touch(r);
  }
  return verdict;
}

// "I'm done": when everyone still here is done, the round ends early.
function done(code, playerId, token) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  if (r.phase !== 'playing' || p.screen) return;
  p.done = true;
  const here = r.players.filter(x => x.clients > 0 || x.id === p.id);
  if (here.every(x => x.done)) endRound(r); else touch(r);
}

function endRound(r) {
  if (r.phase !== 'playing') return;
  clearTimeout(r.timer);
  const def = r.rounds[r.index];
  r.history.push({
    letters: def.letters, word: def.word, full: def.full, words: def.words, firstFull: r.firstFull,
    players: r.players.map(p => ({ id: p.id, name: p.name, roundScore: p.roundScore, words: [...p.found.keys()] }))
  });
  r.phase = r.index === r.rounds.length - 1 ? 'over' : 'reveal';
  touch(r);
}

function next(code, playerId, token) {
  const r = room(code);
  requireHost(r, authenticate(r, playerId, token));
  if (r.phase === 'playing') endRound(r);
  else if (r.phase === 'reveal') nextRound(r);
}

function leave(code, playerId, token) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  // The screen going away ends the game: there's nothing left to look at.
  if (p.screen) { close(r); return; }
  // Someone signed in keeps their seat and their score in a game that's going (the Continue row opens it).
  if (isGoing(r) && p.profileId) { away.leave(r, p); touch(r); return; }
  giveUp(r, p);
}
// Leaving for good: the seat goes, and with it the score.
function giveUp(r, p) {
  r.players = r.players.filter(x => x.id !== p.id);
  if (!r.players.length && !r.screen) { close(r); return; }
  // Nobody can come back to a game that's over, or to a lobby they left.
  if (!isGoing(r) && away.empty(r)) { close(r); return; }
  if (r.hostId === p.id) {
    const rest = r.players.slice().sort((a, b) => a.joinedAt - b.joinedAt);
    const next = rest.find(x => !away.isAway(x)) || rest.find(x => !x.left) || rest[0];
    r.hostId = next.id;
    next.muted = false;   // nobody could turn the new host's messages back on
  }
  touch(r);
}

// What one player is allowed to see. Nobody sees another player's words, or
// the round's words, until the round is over: only how many they've found.
function snapshot(r, viewerId) {
  const me = r.players.find(p => p.id === viewerId);
  const def = r.index >= 0 ? r.rounds[r.index] : null;
  const last = r.history[r.history.length - 1] || null;
  const showing = r.phase === 'reveal' || r.phase === 'over';
  return {
    code: r.code, phase: r.phase, you: viewerId, host: r.hostId === viewerId,
    hostName: (member(r, r.hostId) || {}).name || '',
    // screen: a TV hosts this room; isScreen: you're that TV.
    screen: !!r.screen, isScreen: !!(r.screen && r.screen.id === viewerId),
    // This player was the host, and someone else is now: their page says so when it opens.
    lostHost: !!(me && me.lostHost) && r.hostId !== viewerId,
    // Something everyone still in the room should read once (who was moved out, and why).
    notice: r.notice && Date.now() - r.notice.at < NOTICE_MS ? { id: r.notice.id, text: r.notice.text } : null,
    // The lobby's chat, and whether the host turned yours off.
    muted: !!(me && me.muted),
    chat: r.phase === 'lobby' ? chat.list(r.code, viewerId) : [],
    settings: r.settings, maxPlayers: MAX_PLAYERS,
    index: r.index, totalRounds: r.rounds.length || r.settings.rounds,
    endsAt: r.phase === 'playing' ? r.endsAt : null, serverNow: Date.now(),
    round: def && r.phase === 'playing' ? {
      letters: def.letters, length: def.letters.length, wordCount: def.words.length,
      firstFull: r.firstFull ? r.firstFull.name : null
    } : null,
    mine: me ? { found: [...me.found].map(([word, points]) => ({ word, points })), roundScore: me.roundScore, done: me.done } : null,
    players: r.players.map(p => ({
      id: p.id, name: p.name, score: p.score, roundScore: p.roundScore, count: p.found.size,
      gotFull: def ? [...p.found.keys()].some(w => w.length === def.letters.length) : false,
      done: p.done, online: !p.left && p.clients > 0, mutedChat: !!p.muted
    })),
    reveal: showing && last ? last : null
  };
}

function touch(r) {
  r.lastActivity = Date.now();
  // Written down within a moment, unless the room closed in the meantime.
  store.saveSoon(r.code, () => (rooms.get(r.code) === r ? pack(r) : null));
  for (const c of r.clients) {
    try { c.res.write(`event: state\ndata: ${JSON.stringify(snapshot(r, c.playerId))}\n\n`); } catch { /* closed */ }
  }
  away.watch(r);
}

function subscribe(code, playerId, token, res) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 2000\n\n');
  const client = { playerId: p.id, res };
  require('../arcade/live-cap').capStreams(r.clients, p.id);   // one seat keeps a few connections; the oldest closes
  r.clients.add(client);
  p.clients++;
  const heartbeat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } }, HEARTBEAT_MS);
  touch(r);
  p.lostHost = false;
  const closed = () => {
    clearInterval(heartbeat);
    if (r.clients.delete(client)) { p.clients = Math.max(0, p.clients - 1); p.seenAt = Date.now(); if (rooms.get(r.code) === r) touch(r); }
  };
  res.on('close', closed);
  res.on('error', closed);
}

function close(r) {
  clearTimeout(r.timer);
  clearTimeout(r.awayTimer);
  rooms.delete(r.code);
  for (const c of r.clients) { try { c.res.end(); } catch { /* gone */ } }
  store.remove(r.code);
  chat.clear(r.code);
}

// The seats a ban can take someone out of.
require('../arcade/removals').waiting('scuffle', () => [...rooms.values()].filter(r => r.phase === 'lobby' || r.phase === 'over').flatMap(r => [...r.players, ...(r.screen ? [r.screen] : [])].map(p => (
  { code: r.code, id: p.id, profileId: p.profileId || null, dev: p.dev || null, clients: r.clients, leave: () => (p === r.screen ? leave(r.code, p.id, p.token) : giveUp(r, p)) }))));

// The rooms as arcade/tv-family.js reads them, for the day the adult games on a TV close.
const tvRooms = () => [...rooms.values()].map(r => ({
  adult: r.settings.dictionary === 'adult', over: r.phase === 'over', screen: r.screen, players: r.players, clients: r.clients,
  out: p => giveUp(r, p), close: () => close(r), save: () => touch(r)
}));
function sweep() {
  const now = Date.now();
  for (const r of [...rooms.values()]) if (now - r.lastActivity > away.ttl(r, TTL_MS)) close(r);
}
const sweeper = setInterval(sweep, 10 * 60 * 1000);
if (typeof sweeper.unref === 'function') sweeper.unref();

// The rooms that were open when the arcade last stopped.
const cameBack = restore();
if (cameBack) console.log(`Shuffle Scuffle picked ${cameBack} room${cameBack === 1 ? '' : 's'} back up.`);

module.exports = {
  MAX_PLAYERS, create, join, seatFor, going, hasLeft, quit, mine, say, mute, remove, updateSettings, start, word, done, next, leave, snapshot, room, authenticate,
  subscribe, cleanSettings, lobbies, tvRooms, _rooms: rooms
};
