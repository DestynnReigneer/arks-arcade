'use strict';

// Know-It-All with a room code. The server runs the clock, keeps the right
// answer to itself until time's up, and decides every score.
//
// Two styles:
//   - together: everyone answers each question on their own phone at the same
//     time, and faster right answers score more.
//   - turns: each question belongs to one player in turn. A device can hold
//     several players (seats), so one phone can be passed around, or the TV
//     remote can play for everyone. Before each turn the room waits until
//     that player says they're ready, then the clock starts.
//
// A room can also be shown on a screen (a TV): the screen hosts it, shows the
// questions, the code to join and the scores, and isn't a player itself.
//
// The lobby: a room shows up in List Hosted Games and on the home page, and anyone
// at the arcade can join it. Nobody is picked or told about it: people find it in
// the lists. Whoever joins taps Ready, and the
// host can start once everyone is. A game everyone answers together can be joined
// while it's going: you're in from the next question with 0 points. The lobby and
// the game have a chat (arcade/room-chat.js).
//
// Back in the middle of a game keeps a signed-in player's seat and score
// (arcade/away.js): nobody waits for their answer, their turn is skipped, and when
// nobody is there at all the next question waits until someone is.

const crypto = require('node:crypto');
const seats = require('../arcade/seats');
const store = require('./store');
const bank = require('./bank');
const Rules = require('../public/trivia-rules');
const chat = require('../arcade/room-chat').create('trivia');
// Rooms live in memory, and each one is written down as it changes and read back
// when the arcade starts (restore, below), so a restart ends nobody's game.
const saved = require('../arcade/room-store')('trivia');
const clock = require('../arcade/room-clock');
const makeAway = require('../arcade/away');

const rooms = new Map();
const MAX_ROOMS = 200;
const MAX_PLAYERS = 12;
const MAX_TURN_QUESTIONS = 240;     // 12 players x 20 questions each
const REVEAL_MS = 6000;
const REVEAL_EXTRA_MS = 3500;       // more time to read a drink or a dare
const TTL_MS = 6 * 60 * 60 * 1000;
const HEARTBEAT_MS = 25000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}
const makeToken = () => crypto.randomBytes(24).toString('hex');
const makeId = () => crypto.randomBytes(8).toString('hex');
const cleanDevice = d => (typeof d === 'string' && /^[a-f0-9]{16,64}$/.test(d) ? d : null);
const cleanName = (raw, fallback) => String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 16) || fallback;

function makeCode() {
  let code;
  do code = Array.from({ length: 4 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join('');
  while (rooms.has(code));
  return code;
}

// Settings from the setup screen, kept within sensible bounds.
function cleanSettings(s = {}) {
  const level = bank.levelOf(s.level);
  const adult = bank.LEVELS[level].adult;
  return {
    level,
    drinking: adult && !!s.drinking,
    couples: adult && !!s.couples,
    genres: (Array.isArray(s.genres) ? s.genres : []).map(g => String(g).slice(0, 30)).slice(0, 30),
    difficulty: ['easy', 'medium', 'hard'].includes(s.difficulty) ? s.difficulty : 'mixed',
    count: [5, 10, 15, 20].includes(Number(s.count)) ? Number(s.count) : 10,
    seconds: [10, 15, 20, 30].includes(Number(s.seconds)) ? Number(s.seconds) : 20,
    packId: Number(s.packId) || null,
    style: s.style === 'turns' ? 'turns' : 'together'
  };
}
const turns = r => r.settings.style === 'turns';

// screen: this device shows the game (a TV) and doesn't play.
// profile: { id, name } when the host has one.
// device: the random key the page keeps for not repeating questions (store.memoryKeys).
// kid: the lobby is being made on a kid's or a teen's device, which its host seat remembers.
// dev: the key of the device making it, for a ban (arcade/removals.js).
function create({ name, settings, screen = false, profile = null, device = null, kid = false, dev = null }) {
  if (rooms.size >= MAX_ROOMS) away.makeRoom();
  if (rooms.size >= MAX_ROOMS) throw fail('Too many trivia games running. Try again later.', 503);
  const host = { id: makeId(), token: makeToken(), name: cleanName(profile && !screen ? profile.name : name, screen ? 'TV' : 'Host'), score: 0, streak: 0, clients: 0, owner: null,
    profileId: profile ? profile.id : null, ready: true, device: cleanDevice(device), kid: !!kid, dev: dev || null, seenAt: Date.now() };
  const r = {
    code: makeCode(), hostId: host.id, players: screen ? [] : [host], screen: screen ? { ...host, screen: true } : null,
    settings: cleanSettings(settings),
    phase: 'lobby', qIndex: -1, questions: [], answers: {}, qEndsAt: 0, qStartedAt: 0, turnId: null,
    reveal: null, finale: null, timer: null, clients: new Set(), lastActivity: Date.now(),
    muted: new Set()
  };
  rooms.set(r.code, r);
  saved.saveNow(r.code, pack(r));
  return { code: r.code, playerId: host.id, token: host.token };
}

// ---- kept between restarts ---------------------------------------------------------
// A room as plain data: everything but who's connected right now, its running
// timer and this question's answers (an interrupted question starts over). It
// holds the seats' tokens and the questions with their right answers, so it
// never leaves the server.
function pack(r) {
  const seat = p => ({
    id: p.id, token: p.token || null, was: p.was || [], name: p.name, score: p.score, streak: p.streak, owner: p.owner || null,
    profileId: p.profileId || null, ready: !!p.ready, device: p.device || null, dev: p.dev || null, kid: !!p.kid,
    left: !!p.left, lostHost: !!p.lostHost
  });
  return {
    code: r.code, hostId: r.hostId, players: r.players.map(seat), screen: r.screen ? seat(r.screen) : null, settings: r.settings,
    phase: r.phase, qIndex: r.qIndex, held: !!r.held, questions: r.questions, turnId: r.turnId, reveal: r.reveal, finale: r.finale,
    lastActivity: r.lastActivity, muted: [...r.muted]
  };
}

// Brings the rooms back when the arcade starts. A question that was being
// answered starts over with a full clock (the maintainer's call) once someone is
// there, and an answer that was showing is shown again before the next question. The chat stays for
// the rooms that came back. -> how many came back.
function restore(now = Date.now()) {
  const seat = p => ({
    id: String(p.id), token: p.token ? String(p.token) : null, was: seats.readWas(p.was), name: cleanName(p.name, 'Player'), score: Number(p.score) || 0,
    streak: Number(p.streak) || 0, clients: 0, owner: p.owner || null, profileId: p.profileId || null, ready: !!p.ready,
    device: cleanDevice(p.device), dev: typeof p.dev === 'string' && /^[a-f0-9]{32}$/.test(p.dev) ? p.dev : null, kid: !!p.kid,
    left: !!p.left, lostHost: !!p.lostHost, seenAt: now
  });
  // A room that can't be put back together is left out and removed (room-store.js), so it can't stop the arcade from starting.
  const back = saved.restoreEach(({ code, data, savedAt }) => {
    const good = typeof data.code === 'string' && data.code === code && !rooms.has(code) && Array.isArray(data.players) && data.settings &&
      ['lobby', 'ready', 'question', 'reveal', 'over'].includes(data.phase) && (data.players.length || data.screen);
    const long = good && ['ready', 'question', 'reveal'].includes(data.phase) && data.players.some(p => p && p.profileId);
    if (!good || now - (Number(data.lastActivity) || savedAt) > (long ? Math.max(makeAway.KEPT_MS, TTL_MS) : TTL_MS)) return false;
    const r = {
      code, hostId: data.hostId, players: data.players.map(seat), screen: data.screen ? { ...seat(data.screen), screen: true } : null,
      settings: cleanSettings(data.settings), phase: data.phase, qIndex: Number.isInteger(data.qIndex) ? data.qIndex : -1,
      held: !!data.held, questions: Array.isArray(data.questions) ? data.questions : [], answers: {}, qEndsAt: 0, qStartedAt: 0, turnId: data.turnId || null,
      reveal: data.reveal || null, finale: data.finale || null, timer: null, clients: new Set(),
      lastActivity: Number(data.lastActivity) || savedAt, nobodyYet: true,
      muted: new Set(Array.isArray(data.muted) ? data.muted : [])
    };
    if (!member(r, r.hostId)) r.hostId = r.screen ? r.screen.id : r.players[0].id;
    // A game with no question behind it can't be shown: back to the lobby, with everyone still in their seat.
    const going = ['ready', 'question', 'reveal'].includes(r.phase);
    if ((going && !r.questions[r.qIndex]) || (r.phase === 'reveal' && !r.reveal) || (r.phase === 'over' && !r.finale)) {
      r.phase = 'lobby'; r.qIndex = -1; r.questions = []; r.reveal = null; r.finale = null; r.turnId = null;
    }
    rooms.set(code, r);
    try {
      if (r.phase === 'reveal' && !r.held) r.timer = clock(REVEAL_MS, () => nextQuestion(r), () => close(r));
      away.watch(r);
    } catch (e) {
      clearTimeout(r.timer);
      rooms.delete(code);
      throw e;
    }
    return true;
  });
  chat.keepOnly([...rooms.keys()]);
  return back;
}

// A game everyone answers together can be joined while it's going.
const joinsLate = r => !turns(r) && (r.phase === 'question' || r.phase === 'reveal');

function room(code) {
  const r = rooms.get(String(code || '').toUpperCase());
  if (!r) throw fail('This game isn\'t available.', 404);
  return r;
}

// A device in the room: a player, or the screen.
const member = (r, id) => r.players.find(x => x.id === id) || (r.screen && r.screen.id === id ? r.screen : null);

function authenticate(r, playerId, token) {
  const p = member(r, playerId);
  // (Someone who left the game comes back to their seat through seatFor.)
  seats.check(p && !p.left ? p : null, token);
  away.seen(p);
  someoneIsBack(r);
  return p;
}
// After a restart nothing in a room moves on until someone from it is heard from (restore): a question would come up
// and run out with nobody there.
function someoneIsBack(r) {
  if (!r.nobodyYet) return;
  r.nobodyYet = false;
  if (r.phase === 'question') startClock(r); else away.watch(r);
}

// ---- who's away (arcade/away.js) -------------------------------------------------------
// The device a player answers on: their own, or the one they're passed around on.
const deviceOf = (r, p) => (p && p.owner ? member(r, p.owner) || p : p);
const around = r => r.players.filter(p => !away.isAway(deviceOf(r, p)));
const away = makeAway('trivia', {
  rooms, code: r => r.code, devices: r => r.players.filter(p => p.token), going: r => isGoing(r),
  turn: r => (r.phase === 'ready' ? deviceOf(r, r.players.find(p => p.id === r.turnId)) || null : null),
  settle: r => {
    if (r.nobodyYet) return false;
    // Nobody was there when the next question came up, and now someone is.
    if (r.held && around(r).length) { nextQuestion(r); return true; }
    if (turns(r)) {
      const d = deviceOf(r, r.players.find(p => p.id === r.turnId));
      // Their turn passes, unless there's nobody else to pass it to: then it waits for them.
      const others = d && around(r).some(p => deviceOf(r, p) !== d);
      if (others && ((r.phase === 'ready' && away.out(d)) || (r.phase === 'question' && d.left))) { nextQuestion(r); return true; }
      return false;
    }
    // Everyone who's there has answered: no need to wait for the clock.
    const here = r.phase === 'question' ? around(r) : [];
    if (!here.length || !here.every(p => r.answers[p.id])) return false;
    reveal(r);
    return true;
  },
  hosting: (r, p) => { r.muted.delete(p.id); chat.note(r.code, `${p.name} is the host now`); },   // (nobody could turn the new host's messages back on)
  changed: r => touch(r), close: r => close(r)
});

// Can this device answer for that player? Its own, or a seat it holds.
const controls = (device, player) => !!player && !player.screen && (player.id === device.id || player.owner === device.id);

function uniqueName(r, raw) {
  const used = new Set(r.players.map(p => p.name.toLowerCase()));
  const base = cleanName(raw, `Player ${r.players.length + 1}`);
  let out = base;
  for (let n = 2; used.has(out.toLowerCase()); n++) out = `${base} ${n}`;
  return out;
}

// One seat per person: joining again gets them their own (arcade/seats.js).
// profile: { id, name } when the person joining has one.
// dev: the key of the device joining (arcade/removals.js), kept with the seat.
// kid: a kid's or a teen's device, kept with the seat: a lobby whose host leaves passes to the next seat.
function join(code, name, profile = null, device = null, dev = null, kid = false) {
  const r = room(code);
  const mine = seatOf(r, profile);
  if (mine) return sitDown(r, mine, device, dev, kid);
  if (r.phase !== 'lobby' && !joinsLate(r)) {
    throw fail(turns(r) ? 'That game takes turns, so it can\'t be joined partway. Catch the next one!' : 'That game has already started.', 409);
  }
  if (r.players.length >= MAX_PLAYERS) throw fail('That game is full.', 409);
  const late = r.phase !== 'lobby';
  const p = { id: makeId(), token: makeToken(), name: uniqueName(r, profile ? profile.name : name), score: 0, streak: 0, clients: 0, owner: null,
    profileId: profile ? profile.id : null, ready: false, device: cleanDevice(device), dev: dev || null, kid: !!kid, seenAt: Date.now() };
  r.players.push(p);
  // Joining late: this question is already being answered, so you start with the next one.
  if (late && r.phase === 'question') r.answers[p.id] = { choice: null, at: 0, late: true };
  chat.note(r.code, late ? `${p.name} joined the game in progress` : `${p.name} joined`);
  touch(r);
  return { code: r.code, playerId: p.id, token: p.token };
}

const seatOf = (r, profile) => (profile ? r.players.find(p => p.token && p.profileId === profile.id) || null : null);
// Someone's own seat, on the device asking, with the players they added on the one before. That one is told.
// If they had left the game, they're back in it.
function sitDown(r, p, device, dev, kid) {
  seats.move(r.clients, p);
  someoneIsBack(r);
  if (cleanDevice(device)) p.device = cleanDevice(device);
  if (dev) p.dev = dev;
  p.kid = !!kid;
  if (away.back(r, p)) chat.note(r.code, `${p.name} is back`);
  touch(r);
  return { code: r.code, playerId: p.id, token: p.token };
}
function mySeat(code, profile) {
  const r = room(code);
  const p = seatOf(r, profile);
  if (!p) throw fail('You don\'t have a seat in this game.', 404);
  return { r, p };
}
function seatFor(code, profile, device = null, dev = null, kid = false) {
  const { r, p } = mySeat(code, profile);
  return sitDown(r, p, device, dev, kid);
}
const isGoing = r => ['ready', 'question', 'reveal'].includes(r.phase);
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
  return [...rooms.values()].filter(r => isGoing(r) && seatOf(r, profile)).map(r => {
    const me = seatOf(r, profile);
    return {
      code: r.code, question: r.qIndex + 1, questions: r.questions.length, others: r.players.filter(p => p !== me && p.owner !== me.id).map(p => p.name),
      yourTurn: r.phase === 'ready' && !me.left && controls(me, r.players.find(p => p.id === r.turnId)), updatedAt: r.lastActivity
    };
  });
}

// Someone in the lobby saying they're ready (or not yet). The host always is.
function lobbyReady(code, playerId, token, on) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  if (r.phase !== 'lobby') throw fail('The game has already started.', 409);
  if (p.id === r.hostId || p.screen) return;
  p.ready = !!on;
  touch(r);
}
const devices = r => r.players.filter(p => p.token && p.id !== r.hostId);
// A game the TV hosts keeps its own flow: the remote starts it whenever the room is set.
const allReady = r => !!r.screen || devices(r).every(p => p.ready);

function say(code, playerId, token, text) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  const adult = !!bank.LEVELS[r.settings.level].adult;
  chat.say(r.code, { seat: p.id, name: p.screen ? 'TV' : p.name, muted: r.muted.has(p.id), family: !adult,
    tell: { to: r.players.filter(x => x.profileId && !x.left && !(x.clients > 0)).map(x => x.profileId), from: p.profileId || null, game: 'Know-It-All', url: `/trivia.html?join=${r.code}` } }, text);
  touch(r);
}
const hostOnly = (r, p) => { if (p.id !== r.hostId) throw fail('Only the host can do that.', 403); };
function mute(code, playerId, token, target, on) {
  const r = room(code);
  hostOnly(r, authenticate(r, playerId, token));
  const t = r.players.find(p => p.id === target && p.token);
  if (!t) throw fail('That player already left.', 400);
  if (t.id === r.hostId) throw fail('Choose someone else in the game.', 400);
  if (on) r.muted.add(t.id); else r.muted.delete(t.id);
  touch(r);
}
// The host taking someone (and the players on their device) out of the lobby.
// Only through arcade/removals.js, which has checked the host's reason and note: made() writes the record.
function remove(code, playerId, token, target, made) {
  const r = room(code);
  const h = authenticate(r, playerId, token);
  hostOnly(r, h);
  if (r.phase !== 'lobby') throw fail('The game has already started.', 409);
  const t = r.players.find(p => p.id === target && p.token);
  if (!t) throw fail('That player already left.', 400);
  if (t.id === r.hostId) throw fail('Choose someone else in the game.', 400);
  const done = made ? made({ host: { name: h.name, profileId: h.profileId || null, kid: !!h.kid }, player: { name: t.name, profileId: t.profileId || null, dev: t.dev || null }, room: r.code }) : null;
  r.players = r.players.filter(x => x.id !== t.id && x.owner !== t.id);
  r.muted.delete(t.id);
  for (const c of r.clients) {
    if (c.playerId !== t.id) continue;
    try { c.res.write(`event: removed\ndata: ${JSON.stringify(done ? { removal: done.id } : {})}\n\n`); c.res.end(); } catch { /* gone */ }
  }
  chat.note(r.code, `${t.name} was removed.`);
  touch(r);
}

// Another player on this device, for taking turns (passing one phone
// around, or the TV remote playing for everyone).
function addSeat(code, playerId, token, name) {
  const r = room(code);
  const device = authenticate(r, playerId, token);
  if (!turns(r)) throw fail('Extra players on one device are for games where you take turns.', 400);
  if (r.phase !== 'lobby') throw fail('That game has already started.', 409);
  if (r.players.length >= MAX_PLAYERS) throw fail('That game is full.', 409);
  const seat = { id: makeId(), token: null, name: uniqueName(r, name), score: 0, streak: 0, clients: 0, owner: device.id };
  r.players.push(seat);
  touch(r);
  return { seatId: seat.id, name: seat.name };
}

function removeSeat(code, playerId, token, seatId) {
  const r = room(code);
  const device = authenticate(r, playerId, token);
  const seat = r.players.find(x => x.id === seatId);
  if (!seat || seat.owner !== device.id) throw fail('That player isn\'t on this device.', 403);
  if (r.phase !== 'lobby') throw fail('That game has already started.', 409);
  r.players = r.players.filter(x => x !== seat);
  touch(r);
}

function touch(r) { r.lastActivity = Date.now(); broadcast(r); away.watch(r); }
const extras = level => bank.LEVELS[level].adult
  ? { drinks: bank.DRINKS[level], dares: bank.DARES[level] }
  : { drinks: null, dares: null };

function start(code, playerId, token) {
  require('../arcade/removals').tidy('trivia', code);
  const r = room(code);
  const p = authenticate(r, playerId, token);
  if (p.id !== r.hostId) throw fail('Only the host can start.', 403);
  if (r.phase !== 'lobby' && r.phase !== 'over') throw fail('The game has already started.', 409);
  // (Whoever left the game before this one has nothing to come back to.)
  const gone = new Set(away.gone(r).map(x => x.id));
  r.players = r.players.filter(x => !gone.has(x.id) && !gone.has(x.owner));
  if (!r.players.length) throw fail('Nobody has joined yet.', 409);
  if (r.phase === 'lobby' && !allReady(r)) throw fail('Wait until everyone is ready.', 409);
  if (r.phase === 'lobby') chat.note(r.code, 'The game started');
  const s = r.settings;
  // Taking turns: everyone gets the number of questions picked.
  const count = turns(r) ? Math.min(MAX_TURN_QUESTIONS, s.count * r.players.length) : s.count;
  // Questions anyone at the table saw lately wait for another night. (A screen is its device, not whoever is signed in on it.)
  const keys = [...r.players, ...(r.screen ? [r.screen] : [])].flatMap(x => store.memoryKeys({ profileId: x.screen ? null : x.profileId, device: x.device }));
  r.questions = store.pick({ level: s.level, genres: s.genres, difficulty: s.difficulty, count, packId: s.packId, seen: store.seenBy(keys) }).map(store.deal);
  store.remember(keys, r.questions.map(q => q.id));
  if (!r.questions.length) throw fail('No questions match those settings.', 409);
  for (const x of r.players) { x.score = 0; x.streak = 0; }
  r.qIndex = -1;
  r.finale = null;
  r.held = false;
  nextQuestion(r);
}

// forced: the host asked for it.
function nextQuestion(r, forced = false) {
  clearTimeout(r.timer);
  // Nobody is there to answer it: it waits until someone is.
  if (!forced && r.qIndex >= 0 && r.players.length && (r.nobodyYet || !around(r).length)) {
    r.timer = null;
    if (!r.held) { r.held = true; touch(r); }
    return;
  }
  r.held = false;
  r.qIndex++;
  // Taking turns: the questions of someone who's away are passed over.
  const gone = i => away.out(deviceOf(r, r.players[i % r.players.length]));
  if (turns(r) && around(r).length) while (r.qIndex < r.questions.length && gone(r.qIndex)) r.qIndex++;
  if (r.qIndex >= r.questions.length || !r.players.length) return finish(r);
  r.answers = {};
  r.reveal = null;
  if (turns(r)) {
    // Whose turn: round the table. The clock waits until they're ready.
    r.turnId = r.players[r.qIndex % r.players.length].id;
    r.phase = 'ready';
    touch(r);
    return;
  }
  startClock(r);
}

function startClock(r) {
  r.phase = 'question';
  r.qStartedAt = Date.now();
  r.qEndsAt = r.qStartedAt + r.settings.seconds * 1000;
  r.timer = clock(r.settings.seconds * 1000 + 200, () => reveal(r), () => close(r));
  touch(r);
}

// Taking turns: the player whose turn it is (or whoever holds their device,
// or the host) says they're ready, and the clock starts.
function ready(code, playerId, token) {
  const r = room(code);
  const device = authenticate(r, playerId, token);
  if (r.phase !== 'ready') throw fail('That question already started.', 409);
  const turn = r.players.find(x => x.id === r.turnId);
  if (device.id !== r.hostId && !controls(device, turn)) throw fail('It\'s not your turn.', 403);
  startClock(r);
}

// seat: which player this device is answering for (a seat it holds).
function answer(code, playerId, token, choice, seat) {
  const r = room(code);
  const device = authenticate(r, playerId, token);
  if (r.phase !== 'question') throw fail('It\'s too late to answer that one.', 409);
  const p = seat ? r.players.find(x => x.id === seat) : device;
  if (!controls(device, p)) throw fail('You can only answer for the players on your device.', 403);
  if (turns(r) && p.id !== r.turnId) throw fail('It\'s not your turn.', 409);
  if (r.answers[p.id]) throw fail('You already answered.', 409);
  const q = r.questions[r.qIndex];
  const c = Number(choice);
  if (!Number.isInteger(c) || c < 0 || c >= q.answers.length) throw fail('Pick one of the answers.');
  r.answers[p.id] = { choice: c, at: Date.now() };
  // Everyone's in: no need to wait for the clock.
  if (turns(r)) return reveal(r);
  const online = r.players.filter(x => (x.clients > 0 && !x.left) || x.id === p.id);
  if (online.every(x => r.answers[x.id])) reveal(r);
  else touch(r);
}

function reveal(r) {
  if (r.phase !== 'question') return;
  clearTimeout(r.timer);
  const q = r.questions[r.qIndex];
  const total = r.settings.seconds * 1000;
  // Taking turns, only the player whose turn it was is scored.
  // Someone who joined during this question starts with the next one.
  // Someone who's away and hadn't answered isn't wrong either: no points, and no drink.
  const scored = (turns(r) ? r.players.filter(p => p.id === r.turnId) : r.players)
    .filter(p => (r.answers[p.id] ? !r.answers[p.id].late : !away.isAway(deviceOf(r, p))));
  const results = scored.map(p => {
    const a = r.answers[p.id];
    const correct = !!a && a.choice === q.correctIndex;
    const pts = Rules.points(q.difficulty, correct, a ? r.qEndsAt - a.at : 0, total);
    p.score += pts;
    p.streak = correct ? p.streak + 1 : 0;
    return { id: p.id, name: p.name, choice: a ? a.choice : null, correct, points: pts, streak: p.streak };
  });
  const callouts = Rules.afterQuestion(results, { ...r.settings, ...extras(r.settings.level) });
  r.phase = 'reveal';
  r.reveal = { correctIndex: q.correctIndex, results, callouts };
  r.timer = clock(REVEAL_MS + (callouts.length ? REVEAL_EXTRA_MS : 0), () => nextQuestion(r), () => close(r));
  touch(r);
}

function next(code, playerId, token) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  if (p.id !== r.hostId) throw fail('Only the host can skip ahead.', 403);
  if (r.phase === 'reveal') nextQuestion(r, true);
  else if (r.phase === 'question') reveal(r);
  else if (r.phase === 'ready') startClock(r);
}

function finish(r) {
  clearTimeout(r.timer);
  r.phase = 'over';
  r.turnId = null;
  const standings = r.players.map(p => ({ id: p.id, name: p.name, score: p.score })).sort((a, b) => b.score - a.score);
  const here = new Set(around(r).map(p => p.id));
  r.finale = { standings, callouts: Rules.afterGame(standings.filter(p => here.has(p.id)), { ...r.settings, ...extras(r.settings.level) }) };
  touch(r);
}

function leave(code, playerId, token) {
  const r = room(code);
  const p = authenticate(r, playerId, token);
  // The screen going away ends the game: there's nothing left to watch.
  if (p.screen) { close(r); return; }
  // Someone signed in keeps their seat and their score in a game that's going (the Continue row opens it).
  if (isGoing(r) && p.profileId) {
    chat.note(r.code, `${p.name} left`);
    away.leave(r, p);
    touch(r);
    return;
  }
  giveUp(r, p);
}
// Leaving for good: the seat goes, and with it the score.
function giveUp(r, p) {
  // A device leaving takes its seats with it.
  r.players = r.players.filter(x => x.id !== p.id && x.owner !== p.id);
  if (!r.players.length && !r.screen) { close(r); return; }
  // Nobody can come back to a game that's over, or to a lobby they left.
  if (!isGoing(r) && away.empty(r)) { close(r); return; }
  if (r.hostId === p.id) {
    const rest = r.players.filter(x => x.token);
    r.hostId = (rest.find(x => x.clients > 0) || rest.find(x => !x.left) || rest[0] || r.players[0]).id;
    r.muted.delete(r.hostId);
  }
  if (r.turnId && !r.players.some(x => x.id === r.turnId)) {
    // Whoever's turn it was has gone: on to the next question.
    if (r.phase === 'ready' || r.phase === 'question') { r.phase = 'reveal'; r.reveal = { correctIndex: null, results: [], callouts: [] }; nextQuestion(r); return; }
  }
  touch(r);
}

function snapshot(r, viewerId) {
  const q = r.qIndex >= 0 && r.qIndex < r.questions.length ? r.questions[r.qIndex] : null;
  const showQ = q && (r.phase === 'question' || r.phase === 'reveal');
  const viewer = member(r, viewerId);
  const turn = r.turnId && ['ready', 'question', 'reveal'].includes(r.phase) ? r.players.find(p => p.id === r.turnId) : null;
  const host = member(r, r.hostId);
  // The players this device answers for.
  const mine = viewer ? r.players.filter(p => controls(viewer, p)).map(p => p.id) : [];
  const answering = turn ? (mine.includes(turn.id) ? turn.id : null) : (viewer && !viewer.screen ? viewer.id : null);
  return {
    code: r.code,
    phase: r.phase,
    you: viewerId,
    host: r.hostId === viewerId,
    isScreen: !!(viewer && viewer.screen),
    screen: !!r.screen,
    hostName: host ? host.name : '',
    // This player was the host, and someone else is now: their page says so when it opens.
    lostHost: !!(viewer && viewer.lostHost) && r.hostId !== viewerId,
    settings: { ...r.settings, levelLabel: bank.LEVELS[r.settings.level].label },
    allReady: allReady(r),
    muted: !!(viewer && r.muted.has(viewer.id)),
    chat: chat.list(r.code, viewerId),
    players: r.players.map(p => ({
      id: p.id, name: p.name, score: p.score, streak: p.streak, answered: !!r.answers[p.id] && !r.answers[p.id].late,
      ready: p.id === r.hostId || !p.token ? true : !!p.ready, device: !!p.token, mutedChat: r.muted.has(p.id),
      online: !deviceOf(r, p).left && deviceOf(r, p).clients > 0,
      // Whose device a seat is on: the screen's, or another player's.
      on: p.owner ? (r.screen && r.screen.id === p.owner ? 'screen' : (r.players.find(x => x.id === p.owner) || {}).name || null) : null
    })),
    mine,
    turn: turn ? { id: turn.id, name: turn.name, yours: mine.includes(turn.id) } : null,
    question: showQ ? {
      index: r.qIndex, total: r.questions.length, genre: q.genre, difficulty: q.difficulty,
      question: q.question, picture: q.picture || null, answers: q.answers
    } : null,
    upNext: q && r.phase === 'ready' ? { index: r.qIndex, total: r.questions.length, genre: q.genre, difficulty: q.difficulty } : null,
    answeringFor: answering,
    yourChoice: answering && r.answers[answering] ? r.answers[answering].choice : null,
    endsAt: r.phase === 'question' ? r.qEndsAt : null,
    serverNow: Date.now(),
    reveal: r.phase === 'reveal' ? r.reveal : null,
    finale: r.phase === 'over' ? r.finale : null
  };
}

// ---- live updates ----------------------------------------------------------------

// Every change to a room ends here: it's sent to whoever is connected, and
// written down within a moment (unless the room closed in the meantime).
function broadcast(r) {
  saved.saveSoon(r.code, () => (rooms.get(r.code) === r ? pack(r) : null));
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
  require('../arcade/live-cap').capStreams(r.clients, p.id);   // one seat keeps a few connections; the oldest closes
  r.clients.add(client);
  p.clients++;
  const heartbeat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } }, HEARTBEAT_MS);
  broadcast(r);
  p.lostHost = false;
  away.watch(r);
  const close = () => {
    clearInterval(heartbeat);
    if (r.clients.delete(client)) { p.clients = Math.max(0, p.clients - 1); p.seenAt = Date.now(); if (rooms.get(r.code) === r) { broadcast(r); away.watch(r); } }
  };
  res.on('close', close);
  res.on('error', close);
}

function close(r) {
  clearTimeout(r.timer);
  clearTimeout(r.awayTimer);
  rooms.delete(r.code);
  for (const c of r.clients) { try { c.res.end(); } catch { /* gone */ } }
  saved.remove(r.code);
  chat.clear(r.code);
}

// List Hosted Games and the home page's list of lobbies: every room, for everyone.
// A lobby, or a game everyone answers together that's still going, with a free seat.
// profile: who's asking, so the room they're already in can be marked as theirs.
// The rooms as arcade/tv-family.js reads them, for the day the adult games on a TV close.
const tvRooms = () => [...rooms.values()].map(r => ({
  adult: bank.LEVELS[r.settings.level].adult, over: r.phase === 'over', screen: r.screen, players: r.players, clients: r.clients,
  out: p => giveUp(r, p), close: () => close(r), save: () => touch(r)
}));
function lobbies(profile) {
  const out = [];
  for (const r of rooms.values()) {
    if (r.phase === 'over') continue;
    if (r.phase !== 'lobby' && !joinsLate(r)) continue;
    if (away.deserted(r)) continue;
    const host = member(r, r.hostId);
    out.push({ code: r.code, host: host ? host.name : '', screen: !!r.screen, players: r.players.map(p => p.name), count: r.players.length, max: MAX_PLAYERS,
      status: r.players.length >= MAX_PLAYERS ? 'full' : r.phase === 'lobby' ? 'open' : 'playing',
      question: r.phase === 'lobby' ? null : { index: r.qIndex + 1, total: r.questions.length },
      level: bank.LEVELS[r.settings.level].label, adult: !!bank.LEVELS[r.settings.level].adult,
      style: r.settings.style, questions: r.settings.count,
      mine: !!profile && r.players.some(p => p.profileId === profile.id) });
  }
  return out;
}

const sweeper = setInterval(() => {
  const now = Date.now();
  for (const r of [...rooms.values()]) if (now - r.lastActivity > away.ttl(r, TTL_MS)) close(r);
}, 10 * 60 * 1000);
if (typeof sweeper.unref === 'function') sweeper.unref();

// The rooms that were open when the arcade last stopped.
const cameBack = restore();
if (cameBack) console.log(`Know-It-All picked ${cameBack} room${cameBack === 1 ? '' : 's'} back up.`);

// Who a seat is, for the host asking (arcade/removals.js).
function find(code, playerId, token, target) {
  const r = room(code);
  const h = authenticate(r, playerId, token);
  hostOnly(r, h);
  const t = r.players.find(p => p.id === target && p.token);
  if (!t) throw fail('That player already left.', 400);
  if (t.id === r.hostId) throw fail('Choose someone else in the game.', 400);
  return { host: { name: h.name, profileId: h.profileId || null, kid: !!h.kid }, player: { name: t.name, profileId: t.profileId || null, dev: t.dev || null } };
}
require('../arcade/removals').register('trivia', { title: 'Know-It-All', find, remove });
// The seats a ban can take someone out of.
require('../arcade/removals').waiting('trivia', () => [...rooms.values()].filter(r => r.phase === 'lobby' || r.phase === 'over').flatMap(r => [...r.players, ...(r.screen ? [r.screen] : [])].filter(p => p.token).map(p => (
  { code: r.code, id: p.id, profileId: p.profileId || null, dev: p.dev || null, clients: r.clients, leave: () => (p === r.screen ? leave(r.code, p.id, p.token) : giveUp(r, p)) }))));

module.exports = { create, join, seatFor, going, hasLeft, quit, mine, lobbyReady, say, mute, remove, lobbies, addSeat, removeSeat, start, ready, answer, next, leave, snapshot, room, authenticate, subscribe, cleanSettings, tvRooms, MAX_PLAYERS, MAX_TURN_QUESTIONS, _rooms: rooms };
