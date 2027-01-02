'use strict';

// /api/spinsolve: puzzle levels and packs, theme requests, and the admin side
// of building packs (copy a prompt, paste the AI's answer back), and the game
// itself (game.js): the server spins the wheel, keeps the answer, and decides
// every score.

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const db = require('../db');
const comm = require('../arcade/comm');
const adultPin = require('../arcade/adult-pin');
const P = require('./puzzles');
const banter = require('./banter');
const game = require('./game');
const scores = require('../arcade/scores');
const seats = require('../arcade/seats');

db.db.exec(`
  CREATE TABLE IF NOT EXISTS spin_packs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL,
    emoji TEXT NOT NULL DEFAULT '🎡',
    level TEXT NOT NULL DEFAULT 'kids',
    puzzles TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS spin_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    requested_by TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    pack_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Games in progress, so a restart of the arcade ends nobody's game (game.js).
  CREATE TABLE IF NOT EXISTS spin_games (
    id TEXT PRIMARY KEY,
    state TEXT NOT NULL,
    touched INTEGER NOT NULL
  );
`);

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

const clean = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const unlocked = req => adultPin.matches(req.get('X-Adult-Pin') || '');

function rowToPack(r, withPuzzles = false) {
  const puzzles = JSON.parse(r.puzzles);
  return {
    id: r.id, label: r.label, emoji: r.emoji, level: r.level, adult: P.LEVELS[r.level].adult,
    count: puzzles.length, createdAt: r.created_at, ...(withPuzzles ? { puzzles } : {})
  };
}
const allPacks = () => db.db.prepare('SELECT * FROM spin_packs ORDER BY created_at DESC, id DESC').all();

function requireLevel(level, req) {
  if (P.LEVELS[level].adult && !unlocked(req)) throw fail('Adult games aren\'t available on this device.', 403);
}

module.exports = function spinRoutes({ requireAdmin, notify }) {
  const router = express.Router();

  // Levels, and the packs you're allowed to see: adult packs only once unlocked.
  router.get('/config', (req, res) => {
    const open = unlocked(req);
    res.json({
      levels: Object.values(P.LEVELS).map(l => ({ ...l, builtin: P.BUILTIN[l.id].length })),
      adultRequiresPin: adultPin.status().set,
      packs: allPacks().map(r => rowToPack(r)).filter(p => !p.adult || open),
      // The money rules, for the Points chart (points.js), straight from the game.
      scoring: { wedges: game.WEDGES, vowelCost: game.VOWEL_COST, solveMin: game.SOLVE_MIN, maxStrikes: game.MAX_STRIKES }
    });
  });

  router.post('/unlock', adultPin.tryLimiter(), (req, res) => {
    res.json(adultPin.check(req, res));
  });

  // The puzzles a game can draw from: one pack, or every built-in and pack puzzle
  // at a level. They stay on the server; the page only ever gets the board.
  // Each list is put together once and shared by every game that draws from it
  // (a game never changes its list), and put together again when the packs change.
  let pools = { stamp: '', made: new Map() };
  function pooled(key, build) {
    const packs = db.db.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(id), 0) AS newest, COALESCE(SUM(LENGTH(puzzles)), 0) AS size FROM spin_packs').get();
    const stamp = `${packs.n}.${packs.newest}.${packs.size}`;
    if (pools.stamp !== stamp) pools = { stamp, made: new Map() };
    if (!pools.made.has(key)) pools.made.set(key, Object.freeze(build()));
    return pools.made.get(key);
  }
  // A list by its name: 'pack:12' for one pack, 'level:kids' for a level. A game keeps
  // the name, so its list can be found again after a restart.
  // -> { poolKey, level, packLabel, pool() }, or null when that pack is gone.
  function listOf(key) {
    const name = String(key || '');
    if (name.startsWith('pack:')) {
      const id = /^pack:(\d{1,12})$/.test(name) ? Number(name.slice(5)) : 0;
      const row = id ? db.db.prepare('SELECT id, level, label FROM spin_packs WHERE id = ?').get(id) : null;
      if (!row) return null;
      return {
        poolKey: `pack:${row.id}`, level: row.level, packLabel: row.label,
        pool: () => pooled(`pack:${row.id}`, () => {
          const pack = rowToPack(db.db.prepare('SELECT * FROM spin_packs WHERE id = ?').get(row.id), true);
          return pack.puzzles.map(p => ({ ...p, pack: pack.label }));
        })
      };
    }
    const level = P.levelOf(name.replace(/^level:/, ''));
    return {
      poolKey: `level:${level}`, level, packLabel: '',
      pool: () => pooled(`level:${level}`, () => [...P.BUILTIN[level], ...allPacks().filter(r => r.level === level)
        .flatMap(r => JSON.parse(r.puzzles).map(p => ({ ...p, pack: r.label })))])
    };
  }
  function poolFor(body, req) {
    const packId = Number(body.pack);
    const list = packId ? listOf(`pack:${packId}`) : listOf(`level:${P.levelOf(body.level)}`);
    if (!list) throw fail('That puzzle pack is gone.', 404);
    // Whether this player may have the level is settled before its list is put together.
    requireLevel(list.level, req);
    return { poolKey: list.poolKey, level: list.level, packLabel: list.packLabel, pool: list.pool() };
  }

  // Games are written to the database after every move and read back here, when
  // the arcade starts, so a restart or a power cut ends nobody's game.
  const keepGame = db.db.prepare('INSERT INTO spin_games (id, state, touched) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET state = excluded.state, touched = excluded.touched');
  const dropGame = db.db.prepare('DELETE FROM spin_games WHERE id = ?');
  game.useStore({
    save: (id, state, touched) => { keepGame.run(id, state, touched); },
    remove: id => { dropGame.run(id); },
    all: () => db.db.prepare('SELECT id, state FROM spin_games').all()
  });
  // A game only gets its list back when the list is still the level the game was
  // started on, so a game can never come back holding another level's puzzles.
  const cameBack = game.restore(key => {
    const list = listOf(key);
    return list ? { level: list.level, adult: P.LEVELS[list.level].adult, pool: list.pool() } : null;
  });
  if (cameBack) console.log(`Spin & Solve picked ${cameBack} game${cameBack === 1 ? '' : 's'} back up.`);
  // A game nobody comes back to is cleared in the end (a quiet day, or 30 for a profile's game).
  const sweeper = setInterval(() => game.sweep(), 60 * 60 * 1000);
  if (typeof sweeper.unref === 'function') sweeper.unref();

  const startLimiter = rateLimit({
    windowMs: 10 * 60 * 1000, limit: process.env.NODE_ENV === 'test' ? 600 : 60, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many new games at once, wait a few minutes, then try again.' }
  });
  const moveLimiter = rateLimit({
    windowMs: 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Slow down a little, then try again.' }
  });
  const profileOf = req => require('../arcade/profiles').verify(req.get('X-Profile-Token')) || null;

  // A game: start it, then every spin, letter and answer goes through here.
  // What comes back is this game as it stands right now, so nothing may keep a copy.
  router.use('/run', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.post('/run/start', startLimiter, (req, res, next) => {
    try {
      const body = req.body || {};
      const { poolKey, level, packLabel, pool } = poolFor(body, req);
      const profile = profileOf(req);
      const g = game.start({ pool, poolKey, names: body.names, rounds: body.rounds, level, adult: P.LEVELS[level].adult, packLabel, profileId: profile && profile.id, ip: req.ip });
      res.status(201).json({ ...game.view(g), level, banter: banter.forLevel(level), wedges: game.WEDGES });
    } catch (e) { next(e); }
  });
  // An adult game needs the adult pass on every move, so it stops at once when the adult games close on a TV.
  // finished: a game that's over can still be saved then.
  const run = (req, finished = () => false) => {
    const g = game.get(req.params.id);
    // A game in a lobby is played through its room, which knows whose turn it is. Here it doesn't exist.
    if (g.room) throw fail('This game has ended. Start a new one.', 404);
    if (g.adult && !finished(g) && !unlocked(req)) throw fail('Adult games aren\'t available on this device.', 403);
    return g;
  };
  const act = (fn, finished) => (req, res, next) => {
    try { const g = run(req, finished); const out = fn(g, req.body || {}, req); res.json({ ...out, state: game.view(g) }); } catch (e) { next(e); }
  };
  // The game as it stands, with its level and jokes: what a page needs to pick its game back up after a reload.
  router.get('/run/:id', moveLimiter, act(g => ({ level: g.level, banter: banter.forLevel(g.level) })));
  router.post('/run/:id/spin', moveLimiter, act(g => game.spin(g)));
  router.post('/run/:id/letter', moveLimiter, act((g, b) => game.call(g, b.letter, b.vowel === true)));
  router.post('/run/:id/solve', moveLimiter, act((g, b) => game.solve(g, b.guess)));
  router.post('/run/:id/timeup', moveLimiter, act(g => game.timeUp(g)));
  router.post('/run/:id/next', moveLimiter, act(g => { game.nextRound(g); return {}; },
    // (After the last round this only brings up the results.)
    g => g.phase === 'roundover' && g.round >= g.rounds));
  // Solo games go on the board, with the total the server worked out.
  router.post('/run/:id/save', moveLimiter, (req, res, next) => {
    try {
      const g = run(req, x => game.view(x).canSave);
      const v = game.view(g);
      if (!v.canSave) throw fail(v.solo ? 'This game is already saved, or it isn\'t over yet.' : 'Only solo games go on the board.', 409);
      // The score belongs to whoever started the game: their profile, or a guest's name.
      const token = req.get('X-Profile-Token');
      const now = token ? profileOf(req) : null;
      if (g.profileId && (!now || now.id !== g.profileId)) throw fail('Only the player account that played this game can save this score.', 403);
      const label = (P.LEVELS[g.level] || P.LEVELS.kids).label;
      const out = scores.save('spinsolve', {
        name: (req.body || {}).name, avatar: (req.body || {}).avatar, initials: (req.body || {}).initials, score: g.players[0].total, board: g.adult ? 'adult' : 'solo',
        playedBy: (req.body || {}).playedBy,
        detail: `${g.rounds} rounds · ${label}${g.packLabel ? ` · ${g.packLabel}` : ''}`,
        profileToken: g.profileId || (req.body || {}).playedBy ? token : null, fromServer: true
      });
      g.saved = true;
      game.drop(g.id);
      res.status(201).json(out);
    } catch (e) { next(e); }
  });
  // Only for the test suite: the answer, so a test can solve.
  if (process.env.NODE_ENV === 'test') {
    router.get('/test/answer/:id', (req, res, next) => { try { res.json({ answer: game.get(req.params.id).puzzle.answer }); } catch (e) { next(e); } });
  }

  // ---- on several devices: lobbies and their games (rooms.js) ---------------------------
  const rooms = require('./rooms');
  const adultJoin = require('../arcade/adult-join');
  const removals = require('../arcade/removals');
  const tvFamily = require('../arcade/tv-family');
  const cameBackRooms = rooms.restore();
  if (cameBackRooms) console.log(`Spin & Solve picked ${cameBackRooms} lobb${cameBackRooms === 1 ? 'y' : 'ies'} back up.`);
  const lobbyLimiter = rateLimit({
    windowMs: 10 * 60 * 1000, limit: process.env.NODE_ENV === 'test' ? 600 : 40, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many tries, wait a few minutes, then try again.' }
  });
  // List Hosted Games asks every 5 seconds while it's open.
  const listLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false, message: { error: 'Slow down a little, then try again.' } });
  const seatLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { error: 'Slow down a little, then try again.' } });
  const chatLimiter = rateLimit({ windowMs: 60 * 1000, limit: 40, standardHeaders: true, legacyHeaders: false, message: { error: 'Slow down a little, then try again.' } });
  const b = req => req.body || {};
  const auth = req => [req.params.code, b(req).playerId, b(req).token];
  const wrap = (fn, status = 200) => async (req, res, next) => { try { res.status(status).json(await fn(req, res)); } catch (e) { next(e); } };
  // What a host chose, checked: the puzzles exist, and this device may play them.
  function roomSettings(body, req) {
    const list = poolFor(body, req);
    return {
      level: list.level, adult: P.LEVELS[list.level].adult, levelLabel: P.LEVELS[list.level].label,
      pack: list.poolKey.startsWith('pack:') ? Number(list.poolKey.slice(5)) : 0, packLabel: list.packLabel,
      rounds: body.rounds, turnSecs: body.turnSecs
    };
  }
  router.use('/rooms', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  // A kids' TV can't go on with an adult game once the adult games on it closed (arcade/tv-family.js).
  router.use('/rooms/:code', tvFamily.guard({ adult: req => rooms.room(req.params.code).settings.adult, keeps: ['/leave'] }));
  tvFamily.rooms(rooms.tvRooms);
  router.get('/lobbies', listLimiter, wrap(req => ({ lobbies: rooms.lobbies(profileOf(req)) })));
  // Making a lobby and joining one both ask first whether this person may (removals.enter: someone banned can't).
  router.post('/rooms', lobbyLimiter, wrap(async (req, res) => {
    const kid = await adultJoin.kidPerson(req);
    const profile = await removals.enter(req, res);
    return rooms.create({ name: b(req).name, settings: roomSettings(b(req), req), profile, ip: req.ip, kid, dev: req.arcadeDev });
  }, 201));
  // Guests get into an adult lobby; a kid's or a teen's device doesn't. Who this device is gets looked
  // up once, then the check and the join happen together, so the lobby can't turn adult in between.
  router.post('/rooms/:code/join', lobbyLimiter, wrap(async (req, res) => {
    const kid = await adultJoin.kid(req);
    const profile = await removals.enter(req, res);
    adultJoin.refuse(kid, rooms.room(req.params.code).settings.adult);
    return rooms.join(req.params.code, b(req).name, profile, kid, req.arcadeDev);
  }, 201));
  router.post('/rooms/:code/seat', lobbyLimiter, wrap(async (req, res) => {
    const going = rooms.going(req.params.code);
    const profile = await seats.whose(req, res, going);
    // Coming back to a game they left is a way in, like joining.
    if (going && rooms.isAway(req.params.code, profile)) await removals.enter(req, res);
    // A seat taken as an adult is no way in for a device that's a kid's now.
    const kid = await adultJoin.kid(req);
    adultJoin.refuse(kid, rooms.room(req.params.code).settings.adult);
    return rooms.seatFor(req.params.code, profile, kid, req.arcadeDev);
  }));
  router.post('/rooms/:code/settings', seatLimiter, wrap(req => rooms.setSettings(...auth(req), roomSettings(b(req), req))));
  router.post('/rooms/:code/ready', seatLimiter, wrap(req => rooms.ready(...auth(req), b(req).ready !== false)));
  router.post('/rooms/:code/start', seatLimiter, wrap(req => {
    const s = rooms.room(req.params.code).settings;
    return rooms.start(...auth(req), poolFor(s.pack ? { pack: s.pack } : { level: s.level }, req));
  }));
  router.post('/rooms/:code/chat', chatLimiter, wrap(req => rooms.say(...auth(req), b(req).text)));
  router.post('/rooms/:code/mute', seatLimiter, wrap(req => rooms.mute(...auth(req), b(req).seat, !!b(req).on)));
  // Remove Player goes through /api/removals (arcade/removals.js), which asks the host why.
  router.post('/rooms/:code/leave', seatLimiter, wrap(req => rooms.leave(...auth(req))));
  router.post('/rooms/:code/again', seatLimiter, wrap(req => rooms.again(...auth(req))));
  router.post('/rooms/:code/act', moveLimiter, wrap(req => rooms.act(...auth(req), b(req))));
  router.post('/rooms/:code/doing', moveLimiter, wrap(req => rooms.doing(...auth(req), b(req).what)));
  // The room as it stands, with its level's jokes: what a page needs when the game starts or after a reload.
  router.get('/rooms/:code', moveLimiter, wrap(req => {
    const r = rooms.room(req.params.code);
    const p = rooms.authenticate(r, req.query.playerId, req.query.token);
    return { ...rooms.snapshot(r, p.id), banter: banter.forLevel(r.settings.level), wedges: game.WEDGES };
  }));
  router.get('/rooms/:code/events', require('../arcade/live-cap').limiter, (req, res, next) => {
    try { rooms.subscribe(req.params.code, req.query.playerId, req.query.token, res); } catch (e) { next(e); }
  });
  if (process.env.NODE_ENV === 'test') {
    router.post('/test/sweep', wrap(req => { rooms.sweep(Date.now() + (Number(b(req).ms) || 0)); return { ok: true }; }));
    router.post('/test/hurry/:code', wrap(req => rooms.hurry(req.params.code, b(req).what)));
    router.get('/test/room-answer/:code', (req, res, next) => {
      try { const g = game.get(rooms.room(req.params.code).gameId); res.json({ answer: g.puzzle.answer, ...(req.query.id ? { id: g.id } : {}) }); } catch (e) { next(e); }
    });
  }

  const requestLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many theme requests. Try again later.' }
  });

  router.post('/requests', requestLimiter, (req, res) => {
    const body = req.body || {};
    const topic = clean(body.topic, 60);
    if (!topic) return res.status(400).json({ error: 'Please enter a theme idea.' });
    const request = { topic, note: clean(body.note, 200), requestedBy: clean(body.requestedBy, 30) };
    const info = db.db.prepare('INSERT INTO spin_requests (topic, note, requested_by) VALUES (?, ?, ?)')
      .run(request.topic, request.note, request.requestedBy);
    notify(request, 'Spin & Solve');
    res.status(201).json({ id: Number(info.lastInsertRowid), ...request });
  });

  // ---- admin ------------------------------------------------------------------
  const admin = express.Router();
  admin.use(requireAdmin);

  admin.get('/requests', (req, res) => {
    const status = ['pending', 'done', 'dismissed'].includes(req.query.status) ? req.query.status : 'pending';
    res.json(db.db.prepare('SELECT * FROM spin_requests WHERE status = ? ORDER BY created_at DESC').all(status).map(r => ({
      id: r.id, topic: r.topic, note: r.note, requestedBy: r.requested_by, status: r.status, packId: r.pack_id, createdAt: r.created_at
    })));
  });

  admin.post('/requests/:id/dismiss', (req, res) => {
    const info = db.db.prepare("UPDATE spin_requests SET status = 'dismissed' WHERE id = ? AND status = 'pending'").run(Number(req.params.id));
    if (!info.changes) return res.status(400).json({ error: 'Request not found or already handled.' });
    res.json({ dismissed: true });
  });

  admin.get('/packs', (req, res) => {
    res.json(allPacks().map(r => rowToPack(r, true)));
  });

  admin.post('/packs', (req, res, next) => {
    try {
      const body = req.body || {};
      const label = clean(body.label, 40);
      if (!label) throw fail('Give the pack a name.');
      const level = P.levelOf(body.level);
      const { puzzles, skipped } = P.checkAll(body.puzzles);
      if (puzzles.length < 5) {
        throw fail(`Need at least 5 usable puzzles (got ${puzzles.length}).` +
          (skipped.length ? ` Skipped: ${skipped.slice(0, 3).map(s => `${s.answer} (${s.reason})`).join('; ')}` : ''));
      }
      const emoji = clean(body.emoji, 8) || '🎡';
      const info = db.db.prepare('INSERT INTO spin_packs (label, emoji, level, puzzles) VALUES (?, ?, ?, ?)')
        .run(label, emoji, level, JSON.stringify(puzzles));
      const id = Number(info.lastInsertRowid);
      const requestId = Number(body.requestId);
      if (requestId) {
        db.db.prepare("UPDATE spin_requests SET status = 'done', pack_id = ? WHERE id = ? AND status = 'pending'").run(id, requestId);
      }
      // Adult packs stay off the home page, like adult Wordless themes.
      if (!P.LEVELS[level].adult) {
        comm.safePost({
          kind: 'theme', emoji, game: 'spinsolve',
          title: `New Spin & Solve puzzles: ${label}`,
          body: `${puzzles.length} new ${label} puzzles are ready to spin. Pick "${label}" from the puzzle list.`
        });
      }
      res.status(201).json({ pack: rowToPack(db.db.prepare('SELECT * FROM spin_packs WHERE id = ?').get(id)), skipped });
    } catch (e) { next(e); }
  });

  admin.delete('/packs/:id', (req, res) => {
    db.db.prepare('DELETE FROM spin_packs WHERE id = ?').run(Number(req.params.id));
    res.json({ deleted: true });
  });

  router.use('/admin', admin);
  router.use((err, req, res, next) => {
    res.status(err.status || 500).json(seats.answer(err));
  });
  return router;
};
