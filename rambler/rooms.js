'use strict';

const crypto = require('node:crypto');
const seats = require('../arcade/seats');
const round = require('./round');
const boards = require('./boards');
const { isThemeWord } = require('./dictionary');

// Rooms live in memory, and each one is written down as it changes
// (arcade/room-store.js) and read back when the arcade starts, so a restart
// or a power cut ends nobody's round: the seats, the board, the words found
// and the time left on the clock all come back, and the pages carry on by
// themselves. Finished scores still go to their own tables.
//
// A room can be hosted by a screen (a TV): it shows the board, the clock and
// everyone's word counts to the whole room, and isn't a player itself.
//
// Back in the middle of a game keeps a signed-in player's seat and words
// (arcade/away.js). The round goes on, and nobody waits for them to be done.
const rooms = new Map();

const MAX_PLAYERS = 8;
const MAX_ROOMS = 200;
const ROOM_TTL_MS = 3 * 60 * 60 * 1000;
const SWEEP_MS = 5 * 60 * 1000;
const GRACE_MS = 2500;          // allow for latency on words sent as the timer dies
const HEARTBEAT_MS = 25000;
const NOTICE_MS = 15000;

// No O/0 or I/1, so a code is easy to read in a link.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCode() {
  let code;
  do {
    code = Array.from({ length: 4 }, () =>
      CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join('');
  } while (rooms.has(code));
  return code;
}

const makeToken = () => crypto.randomBytes(24).toString('hex');
const makePlayerId = () => crypto.randomBytes(8).toString('hex');

function cleanName(raw, fallback) {
  const name = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 16);
  return name || fallback;
}

function touch(room) {
  room.lastActivity = Date.now();
}

function fail(message, status) {
  return Object.assign(new Error(message), { status });
}

// ---- snapshots -------------------------------------------------------------

// What a given player is allowed to see. The board stays hidden until the
// round starts, and nobody sees another player's actual words until the
// results are in -- only how many they have found.
function snapshot(room, forPlayerId) {
  const me = room.players.get(forPlayerId);
  const host = room.players.get(room.hostId) || (room.screen && room.screen.id === room.hostId ? room.screen : null);
  return {
    code: room.code,
    state: room.state,
    hostId: room.hostId,
    hostName: host ? host.name : '',
    youAreHost: room.hostId === forPlayerId,
    // This player was the host, and someone else is now: their page says so when it opens.
    lostHost: !!(me && me.lostHost) && room.hostId !== forPlayerId,
    // screen: a TV hosts this room; isScreen: you're that TV.
    screen: !!room.screen,
    isScreen: !!(room.screen && room.screen.id === forPlayerId),
    // Something everyone still in the room should read once (who was moved out, and why).
    notice: room.notice && Date.now() - room.notice.at < NOTICE_MS ? { id: room.notice.id, text: room.notice.text } : null,
    you: me ? { id: me.id, name: me.name, done: !!me.ready } : null,
    // This player's own words so far, for the device they carry on with the round on.
    mine: me && room.state === 'playing' ? me.words.map(word => ({ word, themed: isThemeWord(word) })) : null,
    // The lobby's chat, and whether the host turned yours off.
    muted: !!(me && me.muted),
    chat: room.state === 'lobby' ? chat.list(room.code, forPlayerId) : [],
    settings: room.settings,
    board: room.state === 'lobby' ? null : room.board,
    boardId: room.state === 'lobby' ? null : room.boardId,
    minLength: room.minLength,
    startedAt: room.startedAt,
    endsAt: room.endsAt,
    serverNow: Date.now(),
    maxPlayers: MAX_PLAYERS,
    players: [...room.players.values()].map(p => ({
      id: p.id,
      name: p.name,
      isHost: p.id === room.hostId,
      connected: !p.left && p.clients > 0,
      wordCount: p.words.length,
      ready: p.ready,
      mutedChat: !!p.muted
    })),
    results: room.results
  };
}

function send(client, event, payload) {
  try {
    client.res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  } catch {
    // Broken pipe -- the close handler and the sweep will clear it up.
  }
}

// Every change to a room ends here: it's sent to whoever is connected, and
// written down within a moment (unless the room closed in the meantime).
function broadcast(room) {
  store.saveSoon(room.code, () => (rooms.get(room.code) === room ? pack(room) : null));
  for (const client of room.clients) {
    send(client, 'state', snapshot(room, client.playerId));
  }
  away.watch(room);
}

// ---- kept between restarts ---------------------------------------------------------
// A room as plain data: everything but who's connected right now and its
// running timer. It holds the seats' tokens, so it never leaves the server.
function pack(room) {
  return {
    code: room.code, createdAt: room.createdAt, lastActivity: room.lastActivity, state: room.state, settings: room.settings,
    built: room.built || null, boardId: room.boardId, startedAt: room.startedAt, endsAt: room.endsAt,
    players: [...room.players.values()].map(p => ({
      id: p.id, token: p.token, was: p.was || [], name: p.name, words: p.words, ready: p.ready, joinedAt: p.joinedAt, kid: !!p.kid,
      profileId: p.profileId || null, dev: p.dev || null, muted: !!p.muted,
      left: !!p.left, lostHost: !!p.lostHost
    })),
    hostId: room.hostId, results: room.results, posted: room.posted || {},
    screen: room.screen ? { id: room.screen.id, token: room.screen.token, name: room.screen.name, kid: !!room.screen.kid,
      profileId: room.screen.profileId || null, dev: room.screen.dev || null } : null
  };
}

// Brings the rooms back when the arcade starts. A round that was being played
// gets its board back under the id it had, and the time it had left when it
// was last written down, because the clock stood still while the arcade was
// away. -> how many came back.
function restore(now = Date.now()) {
  const back = store.restoreEach(({ code, data, savedAt }) => {
    const good = typeof data.code === 'string' && data.code === code && !rooms.has(code) && Array.isArray(data.players) &&
      data.settings && ['lobby', 'playing', 'results'].includes(data.state) && (data.players.length || data.screen);
    const long = good && data.state !== 'lobby' && data.players.some(p => p && p.profileId);
    if (!good || now - (Number(data.lastActivity) || savedAt) > (long ? Math.max(makeAway.KEPT_MS, ROOM_TTL_MS) : ROOM_TTL_MS)) return false;
    const room = {
      code, createdAt: Number(data.createdAt) || savedAt, lastActivity: Number(data.lastActivity) || savedAt, state: data.state,
      settings: normalizeSettings(data.settings), board: null, boardId: null, minLength: null, totalWords: 0, built: null,
      startedAt: Number(data.startedAt) || null, endsAt: Number(data.endsAt) || null,
      players: new Map(), clients: new Set(), results: data.results || null, posted: data.posted && typeof data.posted === 'object' ? data.posted : {}, timer: null,
      hostId: data.hostId, onFinish: null,
      screen: data.screen ? { id: String(data.screen.id), token: String(data.screen.token), name: cleanName(data.screen.name, 'TV'), clients: 0, screen: true, kid: !!data.screen.kid,
        profileId: data.screen.profileId || null, dev: typeof data.screen.dev === 'string' && /^[a-f0-9]{32}$/.test(data.screen.dev) ? data.screen.dev : null } : null
    };
    for (const p of data.players) {
      room.players.set(String(p.id), {
        id: String(p.id), token: String(p.token), was: seats.readWas(p.was), name: cleanName(p.name, 'Player'), words: Array.isArray(p.words) ? p.words : [],
        ready: !!p.ready, clients: 0, joinedAt: Number(p.joinedAt) || now, kid: oldKid(p),
        profileId: p.profileId || null, dev: typeof p.dev === 'string' && /^[a-f0-9]{32}$/.test(p.dev) ? p.dev : null, muted: !!p.muted,
        left: !!p.left, lostHost: !!p.lostHost, seenAt: now
      });
    }
    if (!room.players.has(room.hostId) && !(room.screen && room.screen.id === room.hostId)) {
      room.hostId = room.screen ? room.screen.id : [...room.players.values()].sort((a, b) => a.joinedAt - b.joinedAt)[0].id;
    }
    const built = data.built;
    if (room.state !== 'lobby' && built && Array.isArray(built.board) && (room.state === 'playing' || room.results)) {
      room.built = built;
      room.board = built.board;
      room.minLength = built.minLength;
      room.totalWords = built.totalWords;
      room.boardId = boards.stash(built, data.boardId).id;
    } else if (room.state !== 'lobby') {
      // A round with no board behind it can't be shown: back to the lobby, with everyone still in their seat.
      room.state = 'lobby';
      room.results = null;
      room.startedAt = null;
      room.endsAt = null;
      for (const p of room.players.values()) { p.words = []; p.ready = false; }
    }
    if (room.state === 'playing') {
      const left = Math.min(room.settings.durationSec * 1000, Math.max(1000, room.endsAt - savedAt));
      room.endsAt = now + left;
      room.timer = clock(left + GRACE_MS, () => finishRound(room), () => closeRoom(room));
    }
    rooms.set(code, room);
    away.watch(room);
    return true;
  });
  chat.keepOnly([...rooms.keys()]);
  return back;
}

// ---- lifecycle -------------------------------------------------------------

function normalizeSettings({ size, profile, durationSec }) {
  const s = round.SIZES.includes(Number(size)) ? Number(size) : 4;
  const p = profile === 'adult' ? 'adult' : 'kids';
  const d = round.DURATIONS.includes(Number(durationSec)) ? Number(durationSec) : round.DEFAULT_DURATION;
  return { size: s, profile: p, durationSec: d };
}

function addPlayer(room, rawName) {
  const taken = new Set([...room.players.values()].map(p => p.name.toLowerCase()));
  let name = cleanName(rawName, `Player ${room.players.size + 1}`);
  if (taken.has(name.toLowerCase())) {
    let n = 2;
    while (taken.has(`${name} ${n}`.toLowerCase())) n++;
    name = `${name} ${n}`;
  }
  const player = {
    id: makePlayerId(),
    token: makeToken(),
    name,
    words: [],
    ready: false,
    clients: 0,
    joinedAt: Date.now(),
    seenAt: Date.now()
  };
  room.players.set(player.id, player);
  touch(room);
  return player;
}

const adultJoin = require('../arcade/adult-join');
// A seat saved before kids were marked (2026-11-15) has no kid field. One that
// also had no adult's sign-in may be a kid's, so it counts as one.
const oldKid = p => ('kid' in p ? !!p.kid : !p.adultSignin);
const store = require('../arcade/room-store')('rambler');
const clock = require('../arcade/room-clock');
const makeAway = require('../arcade/away');
// The lobby has a chat while everyone waits. It isn't there during a round, and it's back, with
// what was said before, when the host goes back to the lobby.
const chat = require('../arcade/room-chat').create('rambler');

// screen: this device (a TV) hosts and shows the game, and doesn't play.
// person: the host's own profile, { id, name }, when they have one (profile here is the word list).
// kid: the lobby is being made on a kid's or a teen's device, which its host seat remembers.
// dev: the key of the device making it, for a ban (arcade/removals.js).
function createRoom({ hostName, size, profile, durationSec, screen = false, person = null, kid = false, dev = null }) {
  if (rooms.size >= MAX_ROOMS) {
    sweep();
    if (rooms.size >= MAX_ROOMS) away.makeRoom();
    if (rooms.size >= MAX_ROOMS) throw fail('Too many rooms open right now.', 503);
  }

  const room = {
    code: makeCode(),
    createdAt: Date.now(),
    lastActivity: Date.now(),
    state: 'lobby',
    settings: normalizeSettings({ size, profile, durationSec }),
    board: null,
    boardId: null,
    minLength: null,
    totalWords: 0,
    startedAt: null,
    endsAt: null,
    players: new Map(),
    clients: new Set(),
    results: null,
    timer: null,
    hostId: null,
    onFinish: null,
    screen: null
  };
  rooms.set(room.code, room);

  if (screen) {
    room.screen = { id: makePlayerId(), token: makeToken(), name: cleanName(hostName, 'TV'), clients: 0, screen: true, kid: !!kid, profileId: person ? person.id : null, dev: dev || null };
    room.hostId = room.screen.id;
    store.saveNow(room.code, pack(room));
    return { room, player: room.screen };
  }
  const host = addPlayer(room, hostName || 'Host');
  host.profileId = person ? person.id : null;
  host.kid = !!kid;
  host.dev = dev || null;
  room.hostId = host.id;
  store.saveNow(room.code, pack(room));
  return { room, player: host };
}

function getRoom(code) {
  return rooms.get(String(code || '').toUpperCase()) || null;
}

function requireRoom(code) {
  const room = getRoom(code);
  if (!room) throw fail('This game isn\'t available.', 404);
  return room;
}

function authenticate(room, id, suppliedToken) {
  // Only text counts: anything else a request can carry here (a list, an object) is nobody's seat or token.
  const key = typeof id === 'string' ? id : '';
  const player = room.players.get(key) || (room.screen && room.screen.id === key ? room.screen : null);
  // (Someone who left the game comes back to their seat through seatFor.)
  seats.check(player && !player.left ? player : null, suppliedToken, 'You\'re not in this game.');
  away.seen(player);
  return player;
}

// Who's away (arcade/away.js). A round has no turns, so there's only its end: when everyone who's there is done.
// A game that has started is one until the host goes back to the lobby, results included.
const isGoing = room => room.state !== 'lobby';
const away = makeAway('rambler', {
  rooms, code: room => room.code, devices: room => [...room.players.values()], going: isGoing,
  settle: room => {
    const here = room.state === 'playing' ? [...room.players.values()].filter(p => !away.isAway(p)) : [];
    if (!here.length || !here.every(p => p.ready)) return false;
    finishRound(room);
    return true;
  },
  hosting: (room, p) => {
    p.muted = false;   // nobody could turn the new host's messages back on
    if (room.state === 'lobby') chat.note(room.code, `${p.name} is the host now`);
  },
  changed: room => { touch(room); broadcast(room); }, close: room => closeRoom(room)
});

function requireHost(room, player) {
  if (room.hostId !== player.id) throw fail('Only the host can do that.', 403);
}

// One seat per person: joining again gets them their own, on the device asking (arcade/seats.js).
const seatOf = (room, person) => (person ? [...room.players.values()].find(p => p.profileId === person.id) || null : null);
function sitDown(room, player, kid, dev) {
  seats.move(room.clients, player);
  player.kid = !!kid;
  if (dev) player.dev = dev;
  away.back(room, player);   // (they had left the game: they're back in it)
  touch(room);
  broadcast(room);
  return { room, player };
}
function mySeat(code, person) {
  const room = requireRoom(code);
  const player = seatOf(room, person);
  if (!player) throw fail('You don\'t have a seat in this game.', 404);
  return { room, player };
}
function seatFor(code, person, kid = false, dev = null) {
  const { room, player } = mySeat(code, person);
  return sitDown(room, player, kid, dev);
}
const going = code => isGoing(requireRoom(code));
const hasLeft = (code, person) => away.hasLeft(requireRoom(code), person);
// Leaving from the Continue row, as the person whose seat it is.
function quit(code, person) {
  const { room, player } = mySeat(code, person);
  seats.hangUp(room.clients, player);
  giveUp(room, player);
}
// The Continue row: the games one person is in, once the round has started. (Its results, with nobody else left to
// play the next round with, aren't a game to go back to.)
function mine(person) {
  return [...rooms.values()].filter(room => isGoing(room) && seatOf(room, person) && (room.state === 'playing' || room.screen || room.players.size > 1)).map(room => ({
    code: room.code, between: room.state === 'results', updatedAt: room.lastActivity,
    others: [...room.players.values()].filter(p => p.profileId !== person.id).map(p => p.name)
  }));
}

// kid: this device is a kid's or a teen's (arcade/adult-join.js), so it leaves if the game turns adult.
// person: the profile of whoever is joining, { id, name }, when they have one.
// dev: the key of the device joining (arcade/removals.js), kept with the seat.
function joinRoom(code, name, kid = false, person = null, dev = null) {
  const room = requireRoom(code);
  const mine = seatOf(room, person);
  if (mine) return sitDown(room, mine, kid, dev);
  if (room.players.size >= MAX_PLAYERS) {
    throw fail(`That game is full (${MAX_PLAYERS} players).`, 409);
  }
  const player = addPlayer(room, name);
  player.kid = !!kid;
  player.profileId = person ? person.id : null;
  player.dev = dev || null;
  chat.note(room.code, room.state === 'lobby' ? `${player.name} joined` : `${player.name} joined the game in progress`);
  broadcast(room);
  return { room, player };
}

function leaveRoom(code, id, suppliedToken) {
  const room = requireRoom(code);
  const player = authenticate(room, id, suppliedToken);
  // The screen going away ends the game: there's nothing left to look at.
  if (player.screen) {
    closeRoom(room);
    return;
  }
  // Someone signed in keeps their seat and their words in a game that's going (the Continue row opens it).
  if (isGoing(room) && player.profileId) {
    away.leave(room, player);
    touch(room);
    broadcast(room);
    return;
  }
  giveUp(room, player);
}
// Leaving for good: the seat goes, and with it the words.
function giveUp(room, player) {
  room.players.delete(player.id);

  if (room.players.size === 0 && !room.screen) {
    closeRoom(room);
    return;
  }
  // Host walked out mid-game; hand the room to whoever has been here longest.
  if (room.hostId === player.id) {
    const rest = [...room.players.values()].sort((a, b) => a.joinedAt - b.joinedAt);
    const next = rest.find(p => !away.isAway(p)) || rest.find(p => !p.left) || rest[0];
    room.hostId = next.id;
    next.muted = false;   // nobody could turn the new host's messages back on
  }
  touch(room);
  broadcast(room);
}

// A message in the lobby's chat (arcade/room-chat.js). Everyone in the lobby can write one, until the round starts.
function say(code, id, suppliedToken, text) {
  const room = requireRoom(code);
  const player = authenticate(room, id, suppliedToken);
  if (room.state !== 'lobby') throw fail('The game has already started.', 409);
  chat.say(room.code, { seat: player.id, name: player.screen ? 'TV' : player.name, muted: !!player.muted, family: room.settings.profile !== 'adult',
    tell: { to: [...room.players.values()].filter(p => p.profileId && !(p.clients > 0)).map(p => p.profileId), from: player.profileId || null, game: 'Rambler', url: `/rambler.html?join=${room.code}` } }, text);
  touch(room);
  broadcast(room);
}
// The host turning someone's messages off or back on.
function mute(code, id, suppliedToken, target, on) {
  const room = requireRoom(code);
  requireHost(room, authenticate(room, id, suppliedToken));
  const player = typeof target === 'string' ? room.players.get(target) : null;
  if (!player) throw fail('That player already left.', 400);
  if (player.id === room.hostId) throw fail('Choose someone else in the game.', 400);
  player.muted = !!on;
  touch(room);
  broadcast(room);
}

// Who a seat is, for the host asking (arcade/removals.js).
function findSeat(code, id, suppliedToken, target) {
  const room = requireRoom(code);
  const host = authenticate(room, id, suppliedToken);
  requireHost(room, host);
  const player = typeof target === 'string' ? room.players.get(target) : null;
  if (!player) throw fail('That player already left.', 400);
  if (player.id === room.hostId) throw fail('Choose someone else in the game.', 400);
  return {
    host: { name: host.name, profileId: host.profileId || null, kid: !!host.kid },
    player: { name: player.name, profileId: player.profileId || null, dev: player.dev || null }
  };
}

// The host taking someone out of the lobby. Only through arcade/removals.js, which has
// checked the host's reason and note: made() writes the record.
function removePlayer(code, id, suppliedToken, target, made) {
  const who = findSeat(code, id, suppliedToken, target);
  const room = requireRoom(code);
  if (room.state !== 'lobby') throw fail('The game has already started.', 409);
  const done = made ? made({ ...who, room: room.code }) : null;
  room.players.delete(target);
  for (const client of [...room.clients]) {
    if (client.playerId !== target) continue;
    send(client, 'removed', done ? { removal: done.id } : {});
    try { client.res.end(); } catch { /* gone */ }
    room.clients.delete(client);
  }
  chat.note(room.code, `${who.player.name} was removed.`);
  touch(room);
  broadcast(room);
}
require('../arcade/removals').register('rambler', { title: 'Rambler', find: findSeat, remove: removePlayer });

function updateSettings(code, id, suppliedToken, settings) {
  const room = requireRoom(code);
  const player = authenticate(room, id, suppliedToken);
  requireHost(room, player);
  if (room.state === 'playing') throw fail('Round in progress.', 409);

  // Only what the request names changes. The page sends one setting at a time, and a
  // setting it leaves out stays as it is instead of going back to where it started.
  const named = Object.fromEntries(Object.entries(settings || {}).filter(([, value]) => value !== undefined && value !== null));
  const next = normalizeSettings({ ...room.settings, ...named });
  const turningAdult = next.profile === 'adult' && room.settings.profile !== 'adult';
  if (turningAdult) moveOutForAdultWords(room);
  if (next.profile !== 'adult' && room.settings.profile === 'adult') chat.familyNow(room.code);
  room.settings = next;
  touch(room);
  broadcast(room);
  return room;
}

// The room just switched to the unfiltered word list, which is only for adults.
// Everyone the arcade doesn't know to be one leaves, and their page is told why.
// The host stays, and so does anyone signed in with ARKS ID as an adult (asked
// now, not remembered from when they joined).
function moveOutForAdultWords(room) {
  const going = [...room.players.values()].filter(p => p.id !== room.hostId && p.kid);
  if (!going.length) return;
  for (const p of going) {
    room.players.delete(p.id);
    for (const client of [...room.clients]) {
      if (client.playerId !== p.id) continue;
      send(client, 'moved', { why: 'adult' });
      try { client.res.end(); } catch { /* gone */ }
      room.clients.delete(client);
    }
  }
  const names = going.map(p => p.name);
  const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  room.notice = { id: makePlayerId(), at: Date.now(), text: `${who} ${names.length === 1 ? 'was' : 'were'} removed, the host switched game mode to adult.` };
}

// List Hosted Games and the home page's list of lobbies: every room, for everyone.
// A room can be joined at any time, so one that's in the middle of a round is
// listed too (playing). between: the last round's results are up and the next
// round hasn't started.
// person: who's asking, so the room they're already in can be marked as theirs.
function lobbies(person = null) {
  return [...rooms.values()].filter(room => !away.deserted(room)).map(room => {
    const host = room.players.get(room.hostId) || (room.screen && room.screen.id === room.hostId ? room.screen : null);
    return {
      code: room.code, host: host ? host.name : '', screen: !!room.screen,
      players: [...room.players.values()].map(p => p.name), count: room.players.size, max: MAX_PLAYERS,
      status: room.players.size >= MAX_PLAYERS ? 'full' : room.state === 'playing' ? 'playing' : 'open',
      between: room.state === 'results',
      size: room.settings.size, durationSec: room.settings.durationSec,
      adult: room.settings.profile === 'adult', mine: !!seatOf(room, person)
    };
  });
}

function startRound(code, id, suppliedToken) {
  require('../arcade/removals').tidy('rambler', code);
  const room = requireRoom(code);
  const player = authenticate(room, id, suppliedToken);
  requireHost(room, player);
  if (room.state === 'playing') throw fail('Round already running.', 409);
  if (room.players.size === 0) throw fail('Nobody has joined yet.', 409);

  const built = round.createBoard({ size: room.settings.size, profile: room.settings.profile });

  // Stash before the broadcast below, not after. Clients move to the playing
  // screen on that SSE event and immediately start checking words against
  // this id -- publishing the state first would hand them a null one.
  room.built = built;
  room.board = built.board;
  room.boardId = boards.stash(built).id;
  room.minLength = built.minLength;
  room.totalWords = built.totalWords;
  room.state = 'playing';
  room.results = null;
  room.posted = {};
  room.startedAt = Date.now();
  room.endsAt = room.startedAt + room.settings.durationSec * 1000;

  for (const p of room.players.values()) {
    p.words = [];
    p.ready = false;
  }

  clearTimeout(room.timer);
  room.timer = clock(room.settings.durationSec * 1000 + GRACE_MS, () => finishRound(room), () => closeRoom(room));
  touch(room);
  broadcast(room);
  return room;
}

// Clients post their whole found-list each time they find something, so a
// dropped request is simply corrected by the next one, and nothing is lost
// if a phone dies before the timer runs out.
function submitWords(code, id, suppliedToken, words) {
  const room = requireRoom(code);
  const player = authenticate(room, id, suppliedToken);
  if (player.screen) throw fail('TVs display the Game; Players play on devices.', 403);
  if (room.state !== 'playing') throw fail('No round in progress.', 409);
  if (Date.now() > room.endsAt + GRACE_MS) throw fail('Time is up.', 409);

  const list = Array.isArray(words) ? words : [];
  const seen = new Set();
  const clean = [];
  for (const raw of list.slice(0, 400)) {
    const w = String(raw || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 25);
    if (w && !seen.has(w)) {
      seen.add(w);
      clean.push(w);
    }
  }
  player.words = clean;
  touch(room);
  broadcast(room);
  return { accepted: clean.length };
}

function markReady(code, id, suppliedToken) {
  const room = requireRoom(code);
  const player = authenticate(room, id, suppliedToken);
  if (player.screen) return room;
  player.ready = true;
  touch(room);

  // Everyone has stopped early -- no reason to make them watch the clock.
  if (room.state === 'playing' && [...room.players.values()].every(p => p.ready || away.isAway(p))) {
    finishRound(room);
  } else {
    broadcast(room);
  }
  return room;
}

function finishRound(room) {
  if (room.state !== 'playing') return;
  clearTimeout(room.timer);
  room.timer = null;
  room.state = 'results';

  const players = [...room.players.values()].map(p => ({ id: p.id, name: p.name, words: p.words }));
  room.results = round.scoreSubmissions({
    board: room.board,
    size: room.settings.size,
    profile: room.settings.profile,
    players
  });
  room.results.board = room.board;
  room.results.size = room.settings.size;
  room.results.profile = room.settings.profile;
  room.results.durationSec = room.settings.durationSec;

  touch(room);
  broadcast(room);

  if (typeof room.onFinish === 'function') {
    try {
      room.onFinish(room);
    } catch (e) {
      console.error('rambler room onFinish failed:', e.message);
    }
  }
}

function resetToLobby(code, id, suppliedToken) {
  require('../arcade/removals').tidy('rambler', code);
  const room = requireRoom(code);
  const player = authenticate(room, id, suppliedToken);
  requireHost(room, player);

  // Whoever left the game that's over has nothing to come back to.
  for (const p of away.gone(room)) room.players.delete(p.id);
  room.state = 'lobby';
  room.built = null;
  room.board = null;
  room.boardId = null;
  room.results = null;
  room.startedAt = null;
  room.endsAt = null;
  for (const p of room.players.values()) {
    p.words = [];
    p.ready = false;
  }
  touch(room);
  broadcast(room);
  return room;
}

// ---- SSE -------------------------------------------------------------------

function subscribe(code, id, suppliedToken, res) {
  const room = requireRoom(code);
  const player = authenticate(room, id, suppliedToken);

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // nginx buffers event streams by default, which makes the whole feature
    // look broken behind a reverse proxy. This turns that off.
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 2000\n\n');

  const client = { playerId: player.id, res };
  require('../arcade/live-cap').capStreams(room.clients, player.id);   // one seat keeps a few connections; the oldest closes
  room.clients.add(client);
  player.clients++;

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      // closed
    }
  }, HEARTBEAT_MS);

  send(client, 'state', snapshot(room, player.id));
  broadcast(room);
  player.lostHost = false;

  const close = () => {
    clearInterval(heartbeat);
    if (room.clients.delete(client)) {
      player.clients = Math.max(0, player.clients - 1);
      player.seenAt = Date.now();
      if (rooms.get(room.code) !== room) return;
      touch(room);
      broadcast(room);
    }
  };
  res.on('close', close);
  res.on('error', close);
}

// ---- housekeeping ----------------------------------------------------------

function closeRoom(room) {
  clearTimeout(room.timer);
  clearTimeout(room.awayTimer);
  rooms.delete(room.code);
  for (const client of room.clients) {
    try {
      client.res.end();
    } catch {
      // already gone
    }
  }
  room.clients.clear();
  rooms.delete(room.code);
  store.remove(room.code);
  chat.clear(room.code);
}

// The seats a ban can take someone out of.
require('../arcade/removals').waiting('rambler', () => [...rooms.values()].filter(room => room.state !== 'playing').flatMap(room => [...room.players.values(), ...(room.screen ? [room.screen] : [])].map(p => (
  { code: room.code, id: p.id, profileId: p.profileId || null, dev: p.dev || null, clients: room.clients, leave: () => (p === room.screen ? leaveRoom(room.code, p.id, p.token) : giveUp(room, p)) }))));

// The rooms as arcade/tv-family.js reads them, for the day the adult games on a TV close.
const tvRooms = () => [...rooms.values()].map(room => ({
  adult: room.settings.profile === 'adult', over: room.state === 'results', screen: room.screen, players: room.players.values(), clients: room.clients,
  out: p => giveUp(room, p), close: () => closeRoom(room), save: () => { touch(room); broadcast(room); }
}));
function sweep() {
  const now = Date.now();
  for (const room of [...rooms.values()]) {
    if (now - room.lastActivity > away.ttl(room, ROOM_TTL_MS) || (room.players.size === 0 && room.clients.size === 0)) {
      closeRoom(room);
    }
  }
}

const sweeper = setInterval(sweep, SWEEP_MS);
if (typeof sweeper.unref === 'function') sweeper.unref();

// The rooms that were open when the arcade last stopped.
const cameBack = restore();
if (cameBack) console.log(`Rambler picked ${cameBack} room${cameBack === 1 ? '' : 's'} back up.`);

module.exports = {
  MAX_PLAYERS,
  createRoom, joinRoom, seatFor, going, hasLeft, quit, mine, say, mute, removePlayer, leaveRoom, getRoom, requireRoom, authenticate,
  updateSettings, startRound, submitWords, markReady, finishRound,
  resetToLobby, subscribe, snapshot, sweep, lobbies, tvRooms,
  get count() { return rooms.size; },
  _rooms: rooms
};
