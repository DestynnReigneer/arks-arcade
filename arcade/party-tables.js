'use strict';

// Tables for the party card games (Uh-Oh: Part Deux, Dare Devil). A table lives
// in memory, and it's written down as it changes (room-store.js) and read back
// when the arcade starts, so a restart ends nobody's game: the seats, the hands
// and whose turn it is all come back. Two kinds:
//   - local: one phone passed around; one token speaks for every seat.
//   - room: everyone on their own phone, a four-letter code, live updates.
//     A phone in a room can hold more players (seats) and be passed around
//     between them, and a room can be hosted by a screen (a TV): it shows the
//     table to everyone and starts the game, but it isn't a player itself.
// Each game supplies its own engine; this handles the seats, codes and sockets.
//
// The lobby: a room shows up in List Hosted Games and on the home page, and anyone at
// the arcade can join it. Nobody is picked or told about it: people find it in the
// lists. Whoever joins taps Ready, and the host
// can start once everyone is (a TV-hosted room starts from the remote as before). The
// lobby and the game have a chat (room-chat.js). A card game can't be joined partway,
// because nobody can be dealt in mid-round.
//
// Back in the middle of a game keeps a signed-in player's seat and hand (away.js): the turns go around
// without them until they're back, and with fewer than two players there the game waits.
//
//   makeTables({ game, title, engine, act, levels, minPlayers, maxPlayers, cleanOptions })
//     game, title: the game's id and name (for the chat and the lists)
//     engine.createGame({ players, level, drinking, ...options })
//     engine.snapshot(game, viewerId, { allHands })
//     engine.removePlayer(game, playerId)
//     engine.setOut(game, playerId, away), engine.skipAway(game) -> the turn moved on from someone away
//     act(game, actorId, body)          one move; throws if not allowed
//     levels: { [id]: { adult } }       which levels are adult

const crypto = require('node:crypto');
// A table's or a seat's token is compared in constant time, whatever was sent (kit/security.js).
const { sameSecret } = require('./security');
const sameToken = (given, real) => typeof given === 'string' && sameSecret(given, real);
const seats = require('./seats');
// A seat saved before kids were marked (2026-11-15) has no kid field. One that
// also had no adult's sign-in may be a kid's, so it counts as one.
const oldKid = p => ('kid' in p ? !!p.kid : !p.adultSignin);
const roomChat = require('./room-chat');
const roomStore = require('./room-store');
const makeAway = require('./away');
const { stamp } = require('./news-order');

const TTL_MS = 6 * 60 * 60 * 1000;
const HEARTBEAT_MS = 25000;
const MAX_TABLES = 300;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// Room codes are unique across every party game, so a code means one thing.
const allCodes = new Set();

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}
const makeToken = () => crypto.randomBytes(24).toString('hex');
const makeId = () => crypto.randomBytes(8).toString('hex');
const cleanName = (raw, fallback) => String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 16) || fallback;

function makeTables({ game = 'party', title = 'the game', engine, act, levels, minPlayers = 2, maxPlayers = 8, cleanOptions = () => ({}) }) {
  const tables = new Map();
  const chat = roomChat.create(game);
  const saved = roomStore(game);
  const levelOf = id => (typeof id === 'string' && Object.hasOwn(levels, id) ? id : Object.keys(levels)[0]);
  const isAdult = level => !!levels[levelOf(level)].adult;

  function makeCode() {
    let code;
    do code = Array.from({ length: 4 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join('');
    while (allCodes.has(code));
    allCodes.add(code);
    return code;
  }

  function roomForMore() {
    if (tables.size < MAX_TABLES) return;
    sweep();
    if (tables.size >= MAX_TABLES) away.makeRoom();
    if (tables.size >= MAX_TABLES) throw fail('Too many games running. Try again later.', 503);
  }

  // t.deal counts the games dealt at this table. It goes out with every snapshot, so a page that missed one
  // game's end and next hears from the table in the middle of the following game can tell it's a new game.
  const newGame = (players, t) => {
    const game = engine.createGame({ players, level: t.level, drinking: t.drinking && isAdult(t.level), ...t.options });
    t.deal = (t.deal || 0) + 1;
    return game;
  };
  // A table saved before the count was kept: its game, if it has one, is its first.
  const dealOf = data => (Number.isSafeInteger(data.deal) && data.deal >= 0 ? data.deal : data.game ? 1 : 0);

  // ---- one phone ---------------------------------------------------------------------

  function createLocal({ names, level, drinking, options }) {
    roomForMore();
    const clean = (Array.isArray(names) ? names : []).map((n, i) => cleanName(n, `Player ${i + 1}`)).slice(0, maxPlayers);
    if (clean.length < minPlayers) throw fail(`Add at least ${minPlayers} players.`);
    const t = {
      id: 'L' + crypto.randomBytes(6).toString('hex').toUpperCase(), kind: 'local', token: makeToken(), names: clean,
      level: levelOf(level), drinking: !!drinking, options: cleanOptions(options || {}), lastActivity: Date.now()
    };
    t.game = newGame(clean.map((name, i) => ({ id: `p${i}`, name })), t);
    tables.set(t.id, t);
    saved.saveNow(t.id, pack(t));
    return t;
  }

  // ---- kept between restarts -------------------------------------------------------
  // A table as plain data: everything but who's connected right now. It holds the
  // seats' tokens and every hand, so it never leaves the server.
  function pack(t) {
    if (t.kind === 'local') {
      return { id: t.id, kind: 'local', token: t.token, names: t.names, level: t.level, drinking: t.drinking, options: t.options, lastActivity: t.lastActivity, game: t.game, deal: t.deal || 0 };
    }
    return {
      id: t.id, kind: 'room', level: t.level, drinking: t.drinking, options: t.options,
      players: [...t.players.values()].map(p => ({
        id: p.id, token: p.token || null, was: p.was || [], name: p.name, owner: p.owner || null, profileId: p.profileId || null, ready: !!p.ready, kid: !!p.kid,
        dev: p.dev || null, left: !!p.left, lostHost: !!p.lostHost, skipped: p.skipped || 0
      })),
      hostId: t.hostId, screen: t.screen ? { id: t.screen.id, token: t.screen.token, name: t.screen.name, kid: !!t.screen.kid,
        profileId: t.screen.profileId || null, dev: t.screen.dev || null } : null,
      game: t.game, deal: t.deal || 0, lastActivity: t.lastActivity, muted: [...t.muted]
    };
  }
  const keep = t => saved.saveSoon(t.id, () => (tables.get(t.id) === t ? pack(t) : null));

  // Brings the tables back when the arcade starts. The chat stays for the rooms
  // that came back. -> how many came back.
  function restore(now = Date.now()) {
    const keepFor = d => (d.kind === 'room' && d.game && d.game.phase !== 'over' && Array.isArray(d.players) && d.players.some(p => p && p.profileId) ? Math.max(makeAway.KEPT_MS, TTL_MS) : TTL_MS);
    // A table that can't be put back together is left out and removed (room-store.js), so it can't stop the arcade from starting.
    const back = saved.restoreEach(({ code, data, savedAt }) => {
      const lastActivity = Number(data.lastActivity) || savedAt;
      let t = null;
      if (data.id === code && !tables.has(code) && !allCodes.has(code) && now - lastActivity <= keepFor(data)) {
        if (data.kind === 'local' && typeof data.token === 'string' && Array.isArray(data.names) && data.game) {
          t = {
            id: code, kind: 'local', token: data.token, names: data.names.map((n, i) => cleanName(n, `Player ${i + 1}`)),
            level: levelOf(data.level), drinking: !!data.drinking, options: cleanOptions(data.options || {}), lastActivity, game: data.game, deal: dealOf(data)
          };
        } else if (data.kind === 'room' && Array.isArray(data.players) && (data.players.length || data.screen)) {
          t = {
            id: code, kind: 'room', level: levelOf(data.level), drinking: !!data.drinking, options: cleanOptions(data.options || {}),
            players: new Map(), hostId: data.hostId,
            screen: data.screen ? { id: String(data.screen.id), token: String(data.screen.token), name: cleanName(data.screen.name, 'TV'), clients: 0, screen: true, kid: !!data.screen.kid, seenAt: now,
              profileId: data.screen.profileId || null, dev: typeof data.screen.dev === 'string' && /^[a-f0-9]{32}$/.test(data.screen.dev) ? data.screen.dev : null } : null,
            game: data.game || null, deal: dealOf(data), clients: new Set(), lastActivity, muted: new Set(Array.isArray(data.muted) ? data.muted : [])
          };
          for (const p of data.players) {
            t.players.set(String(p.id), {
              id: String(p.id), token: p.token ? String(p.token) : null, was: seats.readWas(p.was), name: cleanName(p.name, 'Player'), clients: 0,
              owner: p.owner || null, profileId: p.profileId || null, ready: !!p.ready, kid: oldKid(p),
              dev: typeof p.dev === 'string' && /^[a-f0-9]{32}$/.test(p.dev) ? p.dev : null,
              left: !!p.left, lostHost: !!p.lostHost, skipped: Number(p.skipped) || 0, seenAt: now
            });
          }
          if (!member(t, t.hostId)) t.hostId = t.screen ? t.screen.id : ([...t.players.values()].find(x => x.token) || {}).id || null;
          // Only an adult level has Drinking; a room with no host can't be run.
          if (!isAdult(t.level)) t.drinking = false;
          if (!t.hostId) t = null;
        }
      }
      if (!t) return false;
      tables.set(code, t);
      if (t.kind === 'room') { allCodes.add(code); away.watch(t); }
      return true;
    });
    chat.keepOnly([...tables.values()].filter(t => t.kind === 'room').map(t => t.id));
    return back;
  }

  function local(id, token) {
    const t = tables.get(String(id || ''));
    if (!t || t.kind !== 'local') throw fail('That game has ended.', 404);
    if (!sameToken(token, t.token)) throw fail('Not your game.', 403);
    return t;
  }

  const localSnapshot = t => ({ id: t.id, kind: 'local', level: t.level, drinking: t.drinking, options: t.options, deal: t.deal || 0, game: engine.snapshot(t.game, null, { allHands: true }) });

  function actLocal(id, token, body) {
    const t = local(id, token);
    act(t.game, String(body.as || ''), body);
    t.lastActivity = Date.now();
    keep(t);
    return localSnapshot(t);
  }

  function rematchLocal(id, token) {
    const t = local(id, token);
    t.game = newGame(t.names.map((name, i) => ({ id: `p${i}`, name })), t);
    t.lastActivity = Date.now();
    keep(t);
    return localSnapshot(t);
  }

  // ---- a phone each -------------------------------------------------------------------

  function room(code) {
    const t = tables.get(String(code || '').toUpperCase());
    if (!t || t.kind !== 'room') throw fail('This game isn\'t available.', 404);
    return t;
  }

  // A device in the room: a player with a phone of their own, or the screen.
  // Seats (more players on one phone) have no token, so they never sign in.
  const member = (t, id) => t.players.get(id) || (t.screen && t.screen.id === id ? t.screen : null);
  function authenticate(t, playerId, token) {
    const p = member(t, typeof playerId === 'string' ? playerId : '');
    // (Someone who left the game comes back to their seat through seatFor.)
    seats.check(p && !p.left ? p : null, token);
    away.seen(p);
    return p;
  }
  // The players a device plays for: itself (unless it's the screen) and its seats.
  const controlled = (t, device) => [...t.players.values()].filter(p => p.id === device.id || p.owner === device.id).map(p => p.id);

  function addPlayer(t, name, owner = null, profile = null) {
    const used = new Set([...t.players.values()].map(p => p.name.toLowerCase()));
    const base = cleanName(profile ? profile.name : name, `Player ${t.players.size + 1}`);
    let n = base;
    for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base} ${i}`;
    const p = { id: makeId(), token: owner ? null : makeToken(), name: n, clients: 0, owner, profileId: profile ? profile.id : null, ready: false, seenAt: Date.now() };
    t.players.set(p.id, p);
    return p;
  }

  const playing = t => !!t.game && t.game.phase !== 'over';
  // The device a player plays on: their own, or the one they're passed around on.
  const deviceOf = (t, id) => { const p = t.players.get(id); return p && p.owner ? member(t, p.owner) : p || null; };
  const away = makeAway(game, {
    rooms: tables, code: t => t.id, devices: t => (t.kind === 'room' ? [...t.players.values()].filter(p => p.token) : []), going: playing,
    turn: t => (playing(t) ? deviceOf(t, engine.snapshot(t.game, null).turn) : null),
    settle: t => {
      if (!playing(t)) return false;
      for (const p of t.players.values()) { const d = deviceOf(t, p.id); engine.setOut(t.game, p.id, !!d && away.out(d)); }
      const missed = deviceOf(t, engine.snapshot(t.game, null).turn);
      if (!engine.skipAway(t.game)) return false;
      // Someone whose device fell asleep hears about it when it's back. (Whoever pressed Back knows.)
      if (missed && !missed.left) missed.skipped = (missed.skipped || 0) + 1;
      touch(t);
      return true;
    },
    hosting: (t, p) => { t.muted.delete(p.id); chat.note(t.id, `${p.name} is the host now`); },   // (nobody could turn the new host's messages back on)
    changed: t => touch(t), close: t => close(t)
  });
  // A TV-hosted room keeps its own flow: the remote starts it whenever the room is set.
  const allReady = t => !!t.screen || [...t.players.values()].every(p => !p.token || p.id === t.hostId || p.ready);

  // screen: this device (a TV) hosts and shows the game, and doesn't play.
  // profile: the host's { id, name }.
  // kid: the lobby is being made on a kid's or a teen's device (arcade/adult-join.js), which its host seat remembers.
  // dev: the key of the device making it, for a ban (arcade/removals.js).
  function createRoom({ name, level, drinking, options, screen = false, profile = null, kid = false, dev = null }) {
    roomForMore();
    const lv = levelOf(level);
    const t = {
      id: makeCode(), kind: 'room', level: lv, drinking: !!drinking && isAdult(lv), options: cleanOptions(options || {}),
      players: new Map(), hostId: null, screen: null, game: null, clients: new Set(), lastActivity: Date.now(),
      muted: new Set()
    };
    tables.set(t.id, t);
    if (screen) {
      t.screen = { id: makeId(), token: makeToken(), name: cleanName(name, 'TV'), clients: 0, screen: true, kid: !!kid, profileId: profile ? profile.id : null, dev: dev || null };
      t.hostId = t.screen.id;
      saved.saveNow(t.id, pack(t));
      return { table: t, player: t.screen };
    }
    const host = addPlayer(t, name || 'Host', null, profile);
    host.kid = !!kid;
    host.dev = dev || null;
    host.ready = true;
    t.hostId = host.id;
    saved.saveNow(t.id, pack(t));
    return { table: t, player: host };
  }

  // Another player on this phone, to pass it around; or taking one off again.
  function addSeat(code, playerId, token, name) {
    const t = room(code);
    const device = authenticate(t, playerId, token);
    if (device.screen) throw fail('Players can join from their own devices.', 400);
    if (t.game && t.game.phase !== 'over') throw fail('That game has already started. Wait for the next one.', 409);
    if (t.players.size >= maxPlayers) throw fail(`That game is full (${maxPlayers} players).`, 409);
    const seat = addPlayer(t, name, device.id);
    touch(t);
    return { seatId: seat.id, name: seat.name };
  }

  function removeSeat(code, playerId, token, seatId) {
    const t = room(code);
    const device = authenticate(t, playerId, token);
    const seat = t.players.get(String(seatId || ''));
    if (!seat || seat.owner !== device.id) throw fail('That player isn\'t on this device.', 403);
    if (t.game && t.game.phase !== 'over') throw fail('That game has already started.', 409);
    t.players.delete(seat.id);
    touch(t);
  }

  const seatOf = (t, profile) => (profile ? [...t.players.values()].find(p => p.token && p.profileId === profile.id) || null : null);
  // Someone's own seat, on the device asking, with the players they added on the one before. That one is told.
  // If they had left the game, they're back in it.
  function sitDown(t, p, kid, dev) {
    seats.move(t.clients, p);
    p.kid = !!kid;
    if (dev) p.dev = dev;
    if (away.back(t, p)) chat.note(t.id, `${p.name} is back`);
    touch(t);
    return { table: t, player: p };
  }
  function mySeat(code, profile) {
    const t = room(code);
    const p = seatOf(t, profile);
    if (!p) throw fail('You don\'t have a seat in this game.', 404);
    return { t, p };
  }
  function seatFor(code, profile, kid = false, dev = null) {
    const { t, p } = mySeat(code, profile);
    return sitDown(t, p, kid, dev);
  }
  const going = code => playing(room(code));
  const hasLeft = (code, profile) => away.hasLeft(room(code), profile);
  // Leaving from the Continue row, as the person whose seat it is.
  function quit(code, profile) {
    const { t, p } = mySeat(code, profile);
    seats.hangUp(t.clients, p);
    giveUp(t, p);
  }
  // The Continue row: the games one person is playing, with whose move it is.
  function mine(profile) {
    return [...tables.values()].filter(t => t.kind === 'room' && playing(t) && seatOf(t, profile)).map(t => {
      const me = seatOf(t, profile);
      const held = controlled(t, me);
      const turn = engine.snapshot(t.game, null).turn;
      return {
        code: t.id, others: [...t.players.values()].filter(p => !held.includes(p.id)).map(p => p.name),
        yourTurn: held.includes(turn) && !me.left, turn: (t.players.get(turn) || {}).name || '', updatedAt: t.lastActivity
      };
    });
  }

  // kid: this device is a kid's or a teen's (arcade/adult-join.js), so it leaves if the game turns adult.
  // dev: the key of the device joining (arcade/removals.js), kept with the seat.
  function joinRoom(code, name, profile = null, kid = false, dev = null) {
    const t = room(code);
    // One seat per profile: joining again (another device, or after a reload) gets the same seat back.
    const mine = seatOf(t, profile);
    if (mine) return sitDown(t, mine, kid, dev);
    if (t.game && t.game.phase !== 'over') throw fail('That game has already started. Wait for the next one.', 409);
    if (t.players.size >= maxPlayers) throw fail(`That game is full (${maxPlayers} players).`, 409);
    const p = addPlayer(t, name, null, profile);
    p.kid = !!kid;
    p.dev = dev || null;
    chat.note(t.id, `${p.name} joined`);
    touch(t);
    return { table: t, player: p };
  }

  // Someone in the lobby saying they're ready (or not yet). The host always is.
  function lobbyReady(code, playerId, token, on) {
    const t = room(code);
    const p = authenticate(t, playerId, token);
    if (playing(t)) throw fail('The game has already started.', 409);
    if (p.id === t.hostId || p.screen) return;
    p.ready = !!on;
    touch(t);
  }
  function say(code, playerId, token, text) {
    const t = room(code);
    const p = authenticate(t, playerId, token);
    chat.say(t.id, { seat: p.id, name: p.screen ? 'TV' : p.name, muted: t.muted.has(p.id), family: !isAdult(t.level),
      tell: { to: [...t.players.values()].filter(x => x.profileId && !x.left && !(x.clients > 0)).map(x => x.profileId), from: p.profileId || null, game: title, url: `/${game}.html?join=${t.id}` } }, text);
    touch(t);
  }
  const hostOnly = (t, p) => { if (p.id !== t.hostId) throw fail('Only the host can do that.', 403); };
  function mute(code, playerId, token, target, on) {
    const t = room(code);
    hostOnly(t, authenticate(t, playerId, token));
    const x = t.players.get(String(target || ''));
    if (!x) throw fail('That player already left.', 400);
    if (!x.token || x.id === t.hostId) throw fail('Choose someone else in the game.', 400);
    if (on) t.muted.add(x.id); else t.muted.delete(x.id);
    touch(t);
  }
  // The host taking someone (and the players on their phone) out of the lobby. Only through
  // arcade/removals.js, which has checked the host's reason and note: made() writes the record.
  function remove(code, playerId, token, target, made) {
    const t = room(code);
    const h = authenticate(t, playerId, token);
    hostOnly(t, h);
    if (playing(t)) throw fail('The game has already started.', 409);
    const x = t.players.get(String(target || ''));
    if (!x) throw fail('That player already left.', 400);
    if (!x.token || x.id === t.hostId) throw fail('Choose someone else in the game.', 400);
    const done = made ? made({ host: { name: h.name, profileId: h.profileId || null, kid: !!h.kid }, player: { name: x.name, profileId: x.profileId || null, dev: x.dev || null }, room: t.id }) : null;
    for (const id of controlled(t, x)) t.players.delete(id);
    t.muted.delete(x.id);
    for (const c of t.clients) {
      if (c.playerId !== x.id) continue;
      try { c.res.write(`event: removed\ndata: ${JSON.stringify(done ? { removal: done.id } : {})}\n\n`); c.res.end(); } catch { /* gone */ }
    }
    chat.note(t.id, `${x.name} was removed.`);
    touch(t);
  }

  // The lobby just turned adult. Adult levels are only for adults, so everyone the
  // arcade doesn't know to be one leaves, with the players they added on their own
  // device, and their page is told why. The host stays, and so does anyone signed
  // in with ARKS ID as an adult: that's asked again now, not remembered from when
  // they joined, so someone who signed out since, or whose account stopped being
  // an adult's, goes too.
  function moveOutForAdultLevel(t) {
    const going = [...t.players.values()].filter(p => p.token && p.id !== t.hostId && p.kid);
    const names = [];
    for (const x of going) {
      for (const id of controlled(t, x)) { names.push(t.players.get(id).name); t.players.delete(id); }
      t.muted.delete(x.id);
      for (const c of t.clients) {
        if (c.playerId !== x.id) continue;
        try { c.res.write('event: moved\ndata: {"why":"adult"}\n\n'); c.res.end(); } catch { /* gone */ }
      }
    }
    if (!names.length) return;
    const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    chat.note(t.id, `${who} ${names.length === 1 ? 'was' : 'were'} removed, the host switched game mode to adult.`);
  }

  function settings(code, playerId, token, { level, drinking, options }) {
    const t = room(code);
    const p = authenticate(t, playerId, token);
    if (p.id !== t.hostId) throw fail('Only the host can change that.', 403);
    if (t.game && t.game.phase !== 'over') throw fail('Not while a game is running.', 409);
    if (level !== undefined) {
      const lv = levelOf(level);
      // It's the host's lobby, so the host can turn it adult at any time (the maintainer's
      // call, 2026-11-14). Nobody who joined a family game is left sitting in an adult one:
      // whoever isn't known to be an adult is moved out first.
      const turningAdult = isAdult(lv) && !isAdult(t.level);
      if (turningAdult) moveOutForAdultLevel(t);
      t.level = lv;
    }
    if (drinking !== undefined) t.drinking = !!drinking;
    if (!isAdult(t.level)) t.drinking = false;
    if (options) t.options = cleanOptions({ ...t.options, ...options });
    touch(t);
  }

  function startRoom(code, playerId, token) {
    require('./removals').tidy(game, code);
    const t = room(code);
    const p = authenticate(t, playerId, token);
    if (p.id !== t.hostId) throw fail('Only the host can start.', 403);
    if (t.game && t.game.phase !== 'over') throw fail('Already playing.', 409);
    // (Whoever left the game before this one has nothing to come back to.)
    for (const x of away.gone(t)) for (const id of controlled(t, x)) t.players.delete(id);
    if (t.players.size < minPlayers) throw fail(t.players.size ? 'Wait for at least one more player.' : 'Nobody has joined yet.', 409);
    const first = !t.game;
    if (first && !allReady(t)) throw fail('Wait until everyone is ready.', 409);
    if (first) chat.note(t.id, 'The game started');
    t.game = newGame([...t.players.values()].map(x => ({ id: x.id, name: x.name })), t);
    touch(t);
  }

  // body.as: which of this phone's players makes the move (its own by default).
  function actRoom(code, playerId, token, body) {
    const t = room(code);
    const device = authenticate(t, playerId, token);
    if (!t.game) throw fail('The game hasn\'t started.', 409);
    const actor = body.as ? String(body.as) : device.screen ? null : device.id;
    if (!actor || !controlled(t, device).includes(actor)) throw fail('You can only play for the players on your device.', 403);
    act(t.game, actor, body);
    touch(t);
    return roomSnapshot(t, device.id);
  }

  function leaveRoom(code, playerId, token) {
    const t = room(code);
    const p = authenticate(t, playerId, token);
    // The screen going away ends the game: there's nothing left to look at.
    if (p.screen) return close(t);
    // Someone signed in keeps their seat and their cards in a game that's going (the Continue row opens it).
    if (playing(t) && p.profileId) {
      chat.note(t.id, `${p.name} left`);
      away.leave(t, p);
      return touch(t);
    }
    giveUp(t, p);
  }
  // Leaving for good: the seat goes, and with it the hand.
  function giveUp(t, p) {
    // A phone leaving takes the players it held with it.
    for (const id of controlled(t, p)) {
      t.players.delete(id);
      if (t.game && t.game.phase !== 'over') engine.removePlayer(t.game, id);
    }
    if (!t.players.size && !t.screen) return close(t);
    // Nobody can come back to a game that's over, or to a lobby they left.
    if (!playing(t) && away.empty(t)) return close(t);
    if (t.hostId === p.id) {
      const rest = [...t.players.values()].filter(x => x.token);
      t.hostId = (rest.find(x => x.clients > 0) || rest.find(x => !x.left) || rest[0] || {}).id || null;
      t.muted.delete(t.hostId);
    }
    touch(t);
  }

  // Whose cards a device sees: on a phone of one player, theirs; on a phone
  // passed around, only the hand of whoever's turn it is (so nobody peeks at
  // someone else's); on the screen, nobody's.
  function viewerOf(t, device, mine) {
    if (!device || device.screen || !mine.length) return null;
    if (mine.length === 1) return mine[0];
    const turn = t.game && t.game.phase !== 'over' ? engine.snapshot(t.game, null).turn : null;
    return mine.includes(turn) ? turn : null;
  }

  function roomSnapshot(t, viewerId) {
    const device = member(t, viewerId);
    const mine = device ? controlled(t, device) : [];
    const as = viewerOf(t, device, mine);
    const owner = p => (p.owner ? member(t, p.owner) : null);
    const host = member(t, t.hostId);
    return {
      made: stamp(), code: t.id, kind: 'room', level: t.level, drinking: t.drinking, options: t.options, deal: t.deal || 0,
      you: viewerId, youAreHost: t.hostId === viewerId,
      // screen: a TV hosts this room; isScreen: you're that TV. mine: the
      // players this phone plays for; as: whose hand this snapshot shows.
      screen: !!t.screen, isScreen: !!(device && device.screen), hostName: host ? host.name : '', mine, as,
      allReady: allReady(t), muted: !!(device && t.muted.has(device.id)), chat: chat.list(t.id, viewerId),
      // This player was the host, and someone else is now: their page says so when it opens.
      lostHost: !!(device && device.lostHost) && t.hostId !== viewerId,
      // How many of this device's turns were skipped while it wasn't there. Its page says so too.
      skipped: (device && device.skipped) || 0,
      players: [...t.players.values()].map(p => ({
        id: p.id, name: p.name, online: !(owner(p) || p).left && (owner(p) || p).clients > 0, host: p.id === t.hostId,
        on: owner(p) ? owner(p).name : null, device: !!p.token, ready: !p.token || p.id === t.hostId || !!p.ready, mutedChat: t.muted.has(p.id)
      })),
      game: t.game ? engine.snapshot(t.game, as) : null
    };
  }

  // Every change to a room ends here: it's sent to whoever is connected, and written down within a moment.
  function touch(t) {
    t.lastActivity = Date.now();
    keep(t);
    for (const c of t.clients) {
      try { c.res.write(`event: state\ndata: ${JSON.stringify(roomSnapshot(t, c.playerId))}\n\n`); } catch { /* closed */ }
    }
    away.watch(t);
  }

  function subscribe(code, playerId, token, res) {
    const t = room(code);
    const p = authenticate(t, playerId, token);
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    const client = { playerId: p.id, res };
    require('./live-cap').capStreams(t.clients, p.id);   // one seat keeps a few connections; the oldest closes
    t.clients.add(client);
    p.clients++;
    const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } }, HEARTBEAT_MS);
    touch(t);
    p.lostHost = false;
    p.skipped = 0;
    const end = () => {
      clearInterval(beat);
      if (t.clients.delete(client)) { p.clients = Math.max(0, p.clients - 1); p.seenAt = Date.now(); if (tables.get(t.id) === t) touch(t); }
    };
    res.on('close', end);
    res.on('error', end);
  }

  function close(t) {
    clearTimeout(t.awayTimer);
    tables.delete(t.id);
    if (t.clients) for (const c of t.clients) { try { c.res.end(); } catch { /* gone */ } }
    allCodes.delete(t.id);
    saved.remove(t.id);
    if (t.kind === 'room') chat.clear(t.id);
  }

  // List Hosted Games and the home page's list of lobbies: every room, for everyone.
  // profile: who's asking, so the room they're already in can be marked as theirs.
  function lobbies(profile) {
    const out = [];
    for (const t of tables.values()) {
      if (t.kind !== 'room' || away.deserted(t)) continue;
      const host = member(t, t.hostId);
      out.push({ code: t.id, host: host ? host.name : '', screen: !!t.screen, players: [...t.players.values()].map(p => p.name), count: t.players.size, max: maxPlayers,
        status: t.players.size >= maxPlayers ? 'full' : playing(t) ? 'playing' : 'open', level: t.level, adult: isAdult(t.level),
        drinking: !!t.drinking, mine: !!profile && [...t.players.values()].some(p => p.profileId === profile.id) });
    }
    return out;
  }

  // Who a seat is, for the host asking (arcade/removals.js).
  function find(code, playerId, token, target) {
    const t = room(code);
    const h = authenticate(t, playerId, token);
    hostOnly(t, h);
    const x = t.players.get(String(target || ''));
    if (!x) throw fail('That player already left.', 400);
    if (!x.token || x.id === t.hostId) throw fail('Choose someone else in the game.', 400);
    return { host: { name: h.name, profileId: h.profileId || null, kid: !!h.kid }, player: { name: x.name, profileId: x.profileId || null, dev: x.dev || null } };
  }
  require('./removals').register(game, { title, find, remove });
  // The seats a ban can take someone out of.
  require('./removals').waiting(game, () => [...tables.values()].filter(t => t.kind === 'room' && !playing(t)).flatMap(t => [...t.players.values(), ...(t.screen ? [t.screen] : [])].filter(p => p.token).map(p => (
    { code: t.id, id: p.id, profileId: p.profileId || null, dev: p.dev || null, clients: t.clients, leave: () => (p === t.screen ? leaveRoom(t.id, p.id, p.token) : giveUp(t, p)) }))));

  function sweep() {
    const now = Date.now();
    for (const t of [...tables.values()]) if (now - t.lastActivity > (t.kind === 'room' ? away.ttl(t, TTL_MS) : TTL_MS)) close(t);
  }
  // The rooms as arcade/tv-family.js reads them, for the day the adult games on a TV close.
  const tvRooms = () => [...tables.values()].filter(t => t.kind === 'room').map(t => ({
    adult: isAdult(t.level), over: !!t.game && !playing(t), screen: t.screen, players: t.players.values(), clients: t.clients,
    out: p => giveUp(t, p), close: () => close(t), save: () => touch(t)
  }));
  const sweeper = setInterval(sweep, 10 * 60 * 1000);
  if (typeof sweeper.unref === 'function') sweeper.unref();

  // The tables that were open when the arcade last stopped.
  const cameBack = restore();
  if (cameBack) console.log(`${title} picked ${cameBack} game${cameBack === 1 ? '' : 's'} back up.`);

  return {
    MAX_PLAYERS: maxPlayers, isAdult, levelOf,
    createLocal, local, localSnapshot, actLocal, rematchLocal,
    createRoom, joinRoom, seatFor, going, hasLeft, quit, mine, lobbyReady, say, mute, remove, lobbies, addSeat, removeSeat, settings, startRoom, actRoom, leaveRoom, roomSnapshot, room, authenticate, subscribe, tvRooms,
    _tables: tables
  };
}

module.exports = { makeTables };
