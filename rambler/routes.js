'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');

const db = require('../db');
const boards = require('./boards');
const dictionary = require('./dictionary');
const round = require('./round');
const { solve } = require('./solver');
const rooms = require('./rooms');
const marathon = require('./marathon');
const progress = require('./progress');
const seasons = require('./seasons');
const packs = require('./packs');
const adminRouter = require('./admin');

const router = express.Router();
router.use('/admin', adminRouter);

// The unfiltered dictionary needs an adult's ARKS ID adult pass (arcade/adult-pin.js).
const adultPin = require('../arcade/adult-pin');
const adultJoin = require('../arcade/adult-join');
const tvFamily = require('../arcade/tv-family');
const seats = require('../arcade/seats');
const comm = require('../arcade/comm');

const { boardWho } = require('../arcade/board-who');
const { firstPlace } = require('../arcade/trophies');

// ---- who's asking ----------------------------------------------------------
// A Rambler player is a profile (it has the profile's id) with coins, a streak
// and badges. Who a request is for comes from the profile token it carries
// (X-Profile-Token), never from an id it names: an id that isn't the asker's
// own counts as nobody, and the round is a guest's. Without ARKS ID there are
// no profiles (the maintainer, 2026-11-28), so every round there is a guest's.
// Rambler's own list of profiles that anyone could pick from is gone; its rows
// stay in the database, unused.
const arcadeProfiles = () => require('../arcade/profiles');
const signInOn = () => arcadeProfiles().arksMode();
const asker = req => arcadeProfiles().verify(req.get('X-Profile-Token'));
const SIGN_IN_ONLY = 'Profiles come from ARKS ID on this arcade. Sign in with your ARKS ID instead.';
const NO_PROFILES = 'This arcade has no profiles. Everyone plays as a guest.';
const noProfiles = () => fail(signInOn() ? SIGN_IN_ONLY : NO_PROFILES, 403);
// -> the profile this request may bank coins, streaks and scores for, or null.
function profileFor(req, claimed) {
  const id = String(claimed || '');
  if (!id || !db.getPlayer(id)) return null;
  const me = asker(req);
  return me && me.id === id ? id : null;
}

// A guest on the daily board: their name and avatar, or null with no name. guestId is
// the hidden id their browser keeps, so two guests with the same name get a row each.
function dailyGuest(name, avatar, guestId) {
  try { return name ? boardWho({ profile: null, name, avatar, guestId }) : null; } catch { return null; }
}

function fail(message, status) {
  return Object.assign(new Error(message), { status });
}

function profileOf(raw) {
  return raw === 'adult' ? 'adult' : 'kids';
}

// Enforced on every path that could reach unfiltered words: creating a board,
// creating a room, and changing a room's settings mid-session.
function assertProfileAllowed(profile, req) {
  if (profile !== 'adult') return;
  const supplied = req.get('X-Adult-Pin') || (req.body && req.body.adultPin) || '';
  if (!adultPin.matches(supplied)) {
    throw fail('Adult games aren\'t available on this device.', 403);
  }
}

// The two dictionaries share a board, so an adult round could put a rude word
// on a wall the kids read. The score still counts -- only the word is withheld.
function publicEntry(row) {
  const clean = row.bestWord && dictionary.isWord(row.bestWord, 'kids');
  // A profile's score shows what the profile chose today (its name or its
  // initials). A guest's shows the name they played under; rows from before
  // names were kept show their initials.
  const now = row.playerId ? require('../arcade/profiles').boardName(row.playerId) : null;
  return {
    ...row, initials: now ? now.label : row.initials, bestWord: clean ? row.bestWord : '', profile: undefined,
    name: now ? now.label : row.playerName || row.initials, avatar: now ? now.avatar : row.playerAvatar || null,
    playerName: undefined, playerAvatar: undefined
  };
}

// Who a score goes up as: the profile banking it (its name), the player's name
// in a room or a pass-around game, or the name a guest plays under. Nobody types
// initials (arcade/board-who.js).
function boardPlayer(req, { profileId, name, avatar, initials }) {
  const id = profileFor(req, profileId);
  const p = id ? db.getPlayer(id) : null;
  // (initials only ever come from a page loaded before this change)
  const as = p ? boardWho({ profile: { id, name: p.name, avatar: p.avatar } }) : boardWho({ profile: null, name, avatar, initials });
  return { playerId: id, initials: as.initials, name: as.name, avatar: as.avatar };
}

function evictedNames(saved) {
  if (!saved.evicted) return saved;
  const names = require('../arcade/profiles');
  return {
    ...saved,
    evicted: saved.evicted.map(e => {
      const now = e.playerId ? names.boardName(e.playerId) : null;
      return { initials: e.initials, name: now ? now.label : e.name, score: e.score };
    })
  };
}

// Only a new number one makes the Comm Center; a whole board's worth of
// shout-outs would bury everything else on it.
// first: who was in 1st place until now.
function announceTopScore(saved, who, board, first) {
  if (!saved.made || saved.rank !== 1) return;
  const now = who.playerId ? require('../arcade/profiles').boardName(who.playerId) : null;
  const name = now ? now.label : who.name || who.initials;
  comm.safePost({
    trophy: { game: 'Rambler', profileId: who.playerId, name, score: comm.many(saved.score, 'point'), board, lost: first && first.profileId, url: '/rambler.html' },
    kind: 'highscore', emoji: '🏆', game: 'rambler',
    title: `${name} took 1st place on Rambler ${board}`,
    body: `${name} just set the top score on the ${board} leaderboard with ${comm.many(saved.score, 'point')}. Think you can beat it?`
  });
}

function boardLabel(key) {
  return key === 'marathon' ? 'Marathon' : key === '5' ? '5x5 Big' : '4x4 Classic';
}

function solverSolve(board, spec, profile, min) {
  return solve(board, spec, profile, { min });
}

const limit = (windowMinutes, max, message) => rateLimit({
  windowMs: windowMinutes * 60 * 1000,
  limit: max,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: message }
});

const boardLimiter = limit(10, 120, 'Too many boards. Give it a minute.');
const checkLimiter = limit(10, 2000, 'Slow down a moment.');
const scoreLimiter = limit(10, 120, 'Too many rounds scored. Try again shortly.');
const leaderboardLimiter = limit(10, 30, 'Too many score submissions. Try again in a few minutes.');
const roomLimiter = limit(60, 40, 'Too many rooms created. Try again later.');
// One address only gets so many tries at joining a lobby.
const joinLimiter = limit(10, 40, 'Too many tries, wait a few minutes, then try again.');

// ---- config ----------------------------------------------------------------

// Checks an ARKS ID adult pass before the page keeps it.
router.post('/unlock', adultPin.tryLimiter(), (req, res) => res.json(adultPin.check(req, res)));

router.get('/config', (req, res) => {
  res.json({
    sizes: round.SIZES.map(size => ({
      size,
      minLength: size >= 5 ? 4 : 3,
      label: size === 4 ? '4x4 Classic' : '5x5 Big'
    })),
    durations: round.DURATIONS,
    defaultDuration: round.DEFAULT_DURATION,
    difficulties: Object.values(round.DIFFICULTIES).map(d => ({
      id: d.id, label: d.label, blurb: d.blurb,
      minLength: d.minLength, hintCost: d.hintCost, scoreMultiplier: d.scoreMultiplier
    })),
    defaultDifficulty: round.DEFAULT_DIFFICULTY,
    marathon: { start: marathon.START, timeBonus: marathon.TIME_BONUS },
    milestones: progress.catalog(),
    today: progress.today(),
    season: seasons.status(),
    theme: packs.active(),
    profiles: dictionary.listProfiles(),
    adultRequiresPin: adultPin.status().set,
    maxPlayers: rooms.MAX_PLAYERS,
    dictionary: dictionary.stats
  });
});

// ---- single-device rounds (solo, the daily, Pass & Play turns) -------------

// A kids' TV can't go on with the unfiltered words once the adult games on it closed. A round that's over can still
// be scored and saved (arcade/tv-family.js).
const onBoard = tvFamily.guard({ adult: req => boards.require((req.body || {}).boardId).profile === 'adult' });
router.use('/check', onBoard);
router.use('/hint', onBoard);
router.use('/marathon/:id', tvFamily.guard({ adult: req => marathon.get(req.params.id).profile === 'adult', keeps: ['/finish'] }));
router.use('/rooms/:code', tvFamily.guard({ adult: req => rooms.requireRoom(req.params.code).settings.profile === 'adult', over: req => rooms.requireRoom(req.params.code).state === 'results', keeps: ['/leave'] }));
tvFamily.rooms(rooms.tvRooms);

router.post('/board', boardLimiter, (req, res, next) => {
  try {
    const body = req.body || {};
    const profile = profileOf(body.profile);
    assertProfileAllowed(profile, req);

    const entry = boards.keep(boards.stash(round.createBoard({
      size: body.size,
      profile,
      difficulty: body.difficulty
    })));
    res.status(201).json({
      boardId: entry.id,
      board: entry.board,
      size: entry.size,
      cols: entry.cols,
      rows: entry.rows,
      profile: entry.profile,
      difficulty: entry.difficulty,
      minLength: entry.minLength
    });
  } catch (e) {
    next(e);
  }
});

// Live feedback while a word is being entered. Deliberately does not reveal
// anything beyond a yes/no about the word actually submitted -- handing the
// client the solved board would make cheating trivial.
router.post('/check', checkLimiter, (req, res, next) => {
  try {
    const body = req.body || {};
    const entry = boards.require(body.boardId);
    const verdict = round.validateWord(
      entry.board,
      { cols: entry.cols, rows: entry.rows },
      entry.profile,
      body.word,
      entry.minLength
    );
    const word = String(body.word || '').toUpperCase().replace(/[^A-Z]/g, '');
    res.json({
      word,
      valid: verdict.valid,
      reason: verdict.reason,
      path: verdict.path || null,
      themed: verdict.valid && dictionary.isThemeWord(word)
    });
  } catch (e) {
    next(e);
  }
});

router.post('/score', scoreLimiter, (req, res, next) => {
  try {
    const body = req.body || {};
    const entry = boards.require(body.boardId);

    const rawPlayers = Array.isArray(body.players) ? body.players.slice(0, rooms.MAX_PLAYERS) : [];
    if (rawPlayers.length === 0) throw fail('No players submitted.', 400);

    const players = rawPlayers.map((p, i) => ({
      id: String(p.id || `p${i}`),
      name: String(p.name || `Player ${i + 1}`).trim().slice(0, 16) || `Player ${i + 1}`,
      words: Array.isArray(p.words) ? p.words.slice(0, 400) : []
    }));

    const result = round.scoreSubmissions({
      board: entry.board,
      cols: entry.cols,
      rows: entry.rows,
      profile: entry.profile,
      difficulty: entry.difficulty,
      minLength: entry.minLength,
      players
    });
    result.board = entry.board;
    result.size = entry.size;
    result.cols = entry.cols;
    result.rows = entry.rows;
    result.profile = entry.profile;
    result.difficulty = entry.difficulty;
    entry.result = result;
    boards.keep(entry);

    // If a profile was playing, this is where the streak, coins and
    // milestones move. Guests can still play; they just bank nothing.
    //
    // `profileId` is the field; `playerId` is accepted as a fallback only
    // because an earlier version used it, and it means something different
    // everywhere else (which player of the round, or which room member).
    const profileId = profileFor(req, body.profileId || body.playerId);
    if (profileId) {
      const mine = result.results.find(r => r.playerId === (body.forPlayer || players[0].id))
        || result.results[0];
      result.progress = progress.recordRound(profileId, {
        score: mine.score,
        wordCount: mine.wordCount,
        longestWord: mine.longest || '',
        bestWord: mine.best ? mine.best.word : '',
        daily: !!entry.daily,
        day: entry.daily || progress.today(),
        profile: entry.profile
      });
    }

    // The daily's own board: who in the house is where, once this round has
    // been filed. Sent with the result so the screen can show the standing
    // without a second request and a visible flicker.
    // A guest's daily counts too, under the name they play under (one first go per
    // name per day, like the other games' daily boards).
    if (entry.daily) {
      let counted = !!(result.progress && result.progress.dailyCounted);
      let youId = profileId;
      const guest = !profileId && dailyGuest(body.guestName, body.guestAvatar, body.guestId);
      if (guest) {
        const mine = result.results.find(r => r.playerId === players[0].id) || result.results[0];
        youId = guest.key;
        counted = db.recordDaily({
          day: entry.daily, playerId: guest.key, score: mine.score, words: mine.wordCount,
          bestWord: (mine.best ? mine.best.word : '') || mine.longest || '', profile: entry.profile,
          name: guest.name, avatar: guest.avatar
        });
      }
      const standings = db.listDaily(entry.daily);
      result.daily = {
        day: entry.daily,
        counted,
        standings,
        you: youId ? standings.find(r => r.playerId === youId) || null : null
      };
    }

    // What the arcade board makes of it, so the client knows whether to offer
    // the button to put the score on the board or show the player how far off they were.
    const top = result.results[0];
    if (top) {
      result.arcade = db.arcadeStanding(db.boardKeyFor('solo', entry.size), top.score);
      result.arcade.entries = db.listArcadeBoard(result.arcade.boardKey).map(publicEntry);
    }

    res.json(result);
  } catch (e) {
    next(e);
  }
});

// ---- seasons ---------------------------------------------------------------

// The countdown, and whatever the asking profile has won before.
router.get('/season', (req, res) => {
  seasons.checkDue();
  packs.refresh();
  const status = seasons.status();
  // Only the asker's own badges: an id that isn't theirs gets none.
  const playerId = profileFor(req, req.query.playerId);
  res.json({
    ...status,
    badges: playerId ? db.badgesForPlayer(playerId) : [],
    past: db.listSeasons(8).filter(s => s.endedAt).map(s => ({
      ...s,
      winners: db.badgesForSeason(s.id).filter(b => b.rank === 1)
    }))
  });
});

// ---- the arcade board ------------------------------------------------------

// Ten slots per board, and you only get on by beating the tenth score.
router.get('/arcade', (req, res) => {
  seasons.checkDue();
  const key = db.ARCADE_BOARDS.includes(String(req.query.board)) ? String(req.query.board) : '4';
  const entries = db.listArcadeBoard(key).map(publicEntry);
  res.json({
    boardKey: key,
    label: boardLabel(key),
    slots: db.ARCADE_SLOTS,
    filled: entries.length,
    entries,
    boards: db.ARCADE_BOARDS.map(k => ({ key: k, label: boardLabel(k) }))
  });
});

// ---- leaderboard -----------------------------------------------------------

router.get('/leaderboard', (req, res) => {
  const key = req.query.mode === 'marathon'
    ? 'marathon'
    : db.boardKeyFor('solo', req.query.size);
  res.json(db.listArcadeBoard(key, req.query.limit).map(publicEntry));
});

// The score is never taken from the request body. It is looked up from the
// round the server already scored, so a crafted POST cannot invent one.
router.post('/leaderboard', leaderboardLimiter, (req, res, next) => {
  try {
    const body = req.body || {};
    // Roll the season over first, so a score submitted a minute after
    // midnight lands on the new board rather than the one being frozen.
    seasons.checkDue();

    let result;
    let playerId;
    let mode;
    let durationSec;

    // A finished Marathon run. The score comes off the session the server
    // scored, exactly like every other mode -- never off the request.
    if (body.marathonId) {
      const done = marathon.finish(body.marathonId);
      const who = boardPlayer(req, body);
      const first = firstPlace('rambler', 'marathon');
      const saved = evictedNames(db.insertArcadeScore({
        ...who,
        score: done.finalScore,
        mode: 'marathon',
        boardSize: 4,
        profile: done.profile,
        wordCount: done.wordCount,
        bestWord: done.best ? done.best.word : '',
        longestWord: done.longest || '',
        durationSec: Math.round(done.survivedMs / 1000),
        players: 1
      }));
      announceTopScore(saved, who, 'Marathon', first);
      return res.status(saved.made ? 201 : 200).json(saved);
    }

    if (body.code) {
      const room = rooms.requireRoom(body.code);
      rooms.authenticate(room, body.playerId, body.token);
      if (!room.results) throw fail('That round has no results yet.', 409);
      // A page that opens the results again (from Continue, or on another device) doesn't put the score up twice.
      const before = room.posted && Object.hasOwn(room.posted, String(body.playerId)) ? room.posted[String(body.playerId)] : null;
      if (before) return res.status(200).json(before);
      result = room.results;
      playerId = String(body.playerId);
      mode = 'room';
      durationSec = room.settings.durationSec;
    } else {
      const entry = boards.require(body.boardId);
      if (!entry.result) throw fail('That round has not been scored yet.', 409);
      result = entry.result;
      playerId = String(body.playerId || 'p0');
      mode = ['solo', 'turns'].includes(body.mode) ? body.mode : 'solo';
      durationSec = Math.max(0, Math.min(3600, parseInt(body.durationSec, 10) || 0));
    }

    const player = result.results.find(r => r.playerId === playerId);
    if (!player) throw fail('Unknown player for that round.', 400);

    // `playerId` above identifies the player *within the round*; the profile
    // that banks the badge is a separate thing and has its own field. Without a
    // profile, a room's or a pass-around game's player goes up under the name
    // the round knows them by; a solo guest under the name they play under.
    const who = boardPlayer(req, {
      profileId: body.profileId, avatar: body.avatar, initials: body.initials,
      name: mode === 'solo' ? body.name : player.name || body.name
    });
    const key = db.boardKeyFor(mode, result.size);
    const first = firstPlace('rambler', key);
    const saved = evictedNames(db.insertArcadeScore({
      ...who,
      score: player.score,
      mode,
      boardSize: result.size,
      profile: result.profile,
      wordCount: player.wordCount,
      bestWord: player.best ? player.best.word : '',
      longestWord: player.longest || '',
      durationSec,
      players: result.results.length
    }));
    announceTopScore(saved, who, boardLabel(key), first);
    if (body.code) { const room = rooms.requireRoom(body.code); (room.posted = room.posted || {})[playerId] = saved; }
    // Missing the board is not an error -- it is the answer to the question.
    res.status(saved.made ? 201 : 200).json(saved);
  } catch (e) {
    next(e);
  }
});

// ---- rooms (each player on their own phone) --------------------------------

// List Hosted Games: every room, for anyone to find and join. The page asks every few seconds.
const listLimiter = limit(10, 600, 'Slow down a little, then try again.');
router.get('/lobbies', listLimiter, (req, res) => res.json({ lobbies: rooms.lobbies(require('../arcade/profiles').verify(req.get('X-Profile-Token'))) }));

router.post('/rooms', roomLimiter, async (req, res, next) => {
  try {
    // Someone waiting on the admin's answer to a ban, or banned, can't make or join a lobby (arcade/removals.js).
    const person = await require('../arcade/removals').enter(req, res);
    const body = req.body || {};
    const profile = profileOf(body.profile);
    assertProfileAllowed(profile, req);
    const kid = await adultJoin.kidPerson(req);

    const { room, player } = rooms.createRoom({
      hostName: body.name,
      size: body.size,
      profile,
      durationSec: body.durationSec,
      // screen: a TV hosts the room and shows the board; it doesn't play.
      screen: body.screen === true,
      person,
      kid,
      dev: req.arcadeDev
    });
    res.status(201).json({
      code: room.code,
      playerId: player.id,
      token: player.token,
      state: rooms.snapshot(room, player.id)
    });
  } catch (e) {
    next(e);
  }
});

// A phone signed in to ARKS ID as a kid or a teen, or a TV with the family games only, can't join an Unfiltered room.
router.post('/rooms/:code/join', joinLimiter, async (req, res, next) => {
  try {
    // Who this device is gets looked up once, and then nothing waits, so the room can't
    // switch to the unfiltered list between the check and the join.
    const kid = await adultJoin.kid(req);
    adultJoin.refuse(kid, rooms.requireRoom(req.params.code).settings.profile === 'adult');
    const person = await require('../arcade/removals').enter(req, res);
    const { room, player } = rooms.joinRoom(req.params.code, (req.body || {}).name, kid, person, req.arcadeDev);
    res.status(201).json({
      code: room.code,
      playerId: player.id,
      token: player.token,
      state: rooms.snapshot(room, player.id)
    });
  } catch (e) {
    next(e);
  }
});

// Your own seat, on this device instead (arcade/seats.js).
router.post('/rooms/:code/seat', joinLimiter, async (req, res, next) => {
  try {
    const person = await seats.whose(req, res, rooms.going(req.params.code), who => rooms.hasLeft(req.params.code, who));
    const kid = await adultJoin.kid(req);
    adultJoin.refuse(kid, rooms.requireRoom(req.params.code).settings.profile === 'adult');
    const { room, player } = rooms.seatFor(req.params.code, person, kid, req.arcadeDev);
    res.json({ code: room.code, playerId: player.id, token: player.token });
  } catch (e) {
    next(e);
  }
});

// The room as one of its members sees it. A page asks when its live updates drop, to tell a
// room that's gone from an arcade that's away for a moment.
router.get('/rooms/:code', (req, res, next) => {
  try {
    const room = rooms.requireRoom(req.params.code);
    const player = rooms.authenticate(room, req.query.playerId, req.query.token);
    res.set('Cache-Control', 'no-store').json(rooms.snapshot(room, player.id));
  } catch (e) {
    next(e);
  }
});

router.get('/rooms/:code/events', require('../arcade/live-cap').limiter, (req, res, next) => {
  try {
    rooms.subscribe(req.params.code, req.query.playerId, req.query.token, res);
  } catch (e) {
    next(e);
  }
});

// The lobby's chat, and the host's Mute.
router.post('/rooms/:code/chat', limit(1, 40, 'Slow down a little, then try again.'), (req, res, next) => {
  try {
    const body = req.body || {};
    rooms.say(req.params.code, body.playerId, body.token, body.text);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});
router.post('/rooms/:code/mute', limit(1, 120, 'Slow down a little, then try again.'), (req, res, next) => {
  try {
    const body = req.body || {};
    rooms.mute(req.params.code, body.playerId, body.token, body.seat, !!body.on);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

// Remove Player goes through /api/removals (arcade/removals.js), which asks the host why.
router.post('/rooms/:code/settings', (req, res, next) => {
  try {
    const body = req.body || {};
    if (body.profile) assertProfileAllowed(profileOf(body.profile), req);
    const room = rooms.updateSettings(req.params.code, body.playerId, body.token, {
      size: body.size,
      profile: body.profile,
      durationSec: body.durationSec
    });
    res.json(rooms.snapshot(room, body.playerId));
  } catch (e) {
    next(e);
  }
});

router.post('/rooms/:code/start', (req, res, next) => {
  try {
    const body = req.body || {};
    const room = rooms.startRound(req.params.code, body.playerId, body.token);
    res.json(rooms.snapshot(room, body.playerId));
  } catch (e) {
    next(e);
  }
});

router.post('/rooms/:code/words', (req, res, next) => {
  try {
    const body = req.body || {};
    res.json(rooms.submitWords(req.params.code, body.playerId, body.token, body.words));
  } catch (e) {
    next(e);
  }
});

router.post('/rooms/:code/ready', (req, res, next) => {
  try {
    const body = req.body || {};
    const room = rooms.markReady(req.params.code, body.playerId, body.token);
    res.json(rooms.snapshot(room, body.playerId));
  } catch (e) {
    next(e);
  }
});

router.post('/rooms/:code/next', (req, res, next) => {
  try {
    const body = req.body || {};
    const room = rooms.resetToLobby(req.params.code, body.playerId, body.token);
    res.json(rooms.snapshot(room, body.playerId));
  } catch (e) {
    next(e);
  }
});

router.post('/rooms/:code/leave', (req, res, next) => {
  try {
    const body = req.body || {};
    rooms.leaveRoom(req.params.code, body.playerId, body.token);
    res.json({ left: true });
  } catch (e) {
    next(e);
  }
});

// ---- hints on a classic board ----------------------------------------------

// Costs coins, and the coins are deducted before the word is revealed. Order
// matters: reveal-then-charge would hand out a free hint whenever the charge
// failed.
router.post('/hint', checkLimiter, (req, res, next) => {
  try {
    const body = req.body || {};
    const entry = boards.require(body.boardId);
    const player = db.getPlayer(profileFor(req, body.playerId));
    if (!player) throw fail('Pick a profile before spending coins.', 400);

    const cost = round.difficultyOf(entry.difficulty).hintCost;
    if (!db.spendCoins(player.id, cost)) {
      throw fail(`Not enough coins — a hint costs ${cost}.`, 402);
    }

    const spec = { cols: entry.cols, rows: entry.rows };
    const all = solverSolve(entry.board, spec, entry.profile, entry.minLength);
    const had = new Set((Array.isArray(body.found) ? body.found : []).map(w => String(w).toUpperCase()));
    const candidates = [...all.keys()].filter(w => !had.has(w));

    if (!candidates.length) {
      db.grantCoins(player.id, cost);              // nothing to give, so give it back
      throw fail('You have found everything on this board.', 409);
    }

    candidates.sort((a, b) => b.length - a.length);
    const word = candidates[Math.min(candidates.length - 1, Math.floor(Math.random() * 5))];

    res.json({ word, path: all.get(word), cost, coins: db.getPlayer(player.id).coins });
  } catch (e) {
    next(e);
  }
});

// ---- marathon ---------------------------------------------------------------

router.post('/marathon', boardLimiter, (req, res, next) => {
  try {
    const body = req.body || {};
    const profile = profileOf(body.profile);
    assertProfileAllowed(profile, req);
    res.status(201).json(marathon.view(marathon.create({ profile, difficulty: body.difficulty })));
  } catch (e) {
    next(e);
  }
});

router.post('/marathon/:id/word', checkLimiter, (req, res, next) => {
  try {
    res.json(marathon.submit(req.params.id, (req.body || {}).word));
  } catch (e) {
    next(e);
  }
});

router.post('/marathon/:id/hold', checkLimiter, (req, res, next) => {
  try {
    res.json(marathon.hold(req.params.id, !!(req.body || {}).on));
  } catch (e) {
    next(e);
  }
});

router.post('/marathon/:id/hint', checkLimiter, (req, res, next) => {
  try {
    const body = req.body || {};
    const session = marathon.get(req.params.id);
    const player = db.getPlayer(profileFor(req, body.playerId));
    if (!player) throw fail('Pick a profile before spending coins.', 400);

    const cost = round.difficultyOf(session.difficulty).hintCost;
    if (!db.spendCoins(player.id, cost)) {
      throw fail(`Not enough coins — a hint costs ${cost}.`, 402);
    }

    try {
      const result = marathon.hint(req.params.id);
      res.json({ ...result, cost, coins: db.getPlayer(player.id).coins });
    } catch (inner) {
      db.grantCoins(player.id, cost);              // refund if there was nothing to reveal
      throw inner;
    }
  } catch (e) {
    next(e);
  }
});

router.post('/marathon/:id/finish', scoreLimiter, (req, res, next) => {
  try {
    const body = req.body || {};
    const result = marathon.finish(req.params.id);

    const finishProfile = profileFor(req, body.profileId || body.playerId);
    if (finishProfile) {
      result.progress = progress.recordRound(finishProfile, {
        score: result.finalScore,
        wordCount: result.wordCount,
        longestWord: result.longest,
        bestWord: result.best ? result.best.word : '',
        marathonScore: result.finalScore,
        marathonLevel: result.level
      });
    }

    result.arcade = db.arcadeStanding('marathon', result.finalScore);
    result.arcade.entries = db.listArcadeBoard('marathon').map(publicEntry);

    res.json(result);
  } catch (e) {
    next(e);
  }
});

// ---- daily challenge --------------------------------------------------------

// Local midnight, matching progress.today(): the day rolls over when the
// house goes to bed, not when UTC decides.
function nextMidnight(now = new Date()) {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d;
}

// One board a day for the whole house, generated from the date rather than
// stored — so it is reproducible anywhere and survives losing the database.
router.get('/daily', (req, res, next) => {
  try {
    const profile = profileOf(req.query.profile);
    // A GET that hands back an unfiltered board is still a way to reach
    // unfiltered words, so it is gated like every other one. The PIN travels
    // in a header here because there is no body to put it in.
    assertProfileAllowed(profile, req);
    const day = progress.today();
    const built = progress.dailyBoard(day, profile);
    const entry = boards.keep(boards.stash({ ...built, daily: day }));

    // A profile asks by its id, a guest by the name they play under.
    const guest = !req.query.playerId && dailyGuest(req.query.guest, undefined, req.get('X-Guest-Id'));
    // A profile's own result only goes to that profile (its token); someone else's id gets nothing.
    const youId = req.query.playerId ? profileFor(req, req.query.playerId) : guest ? guest.key : null;
    const already = youId ? db.getDailyResult(day, youId) : null;

    res.json({
      boardId: entry.id,
      day,
      board: entry.board,
      size: entry.size,
      cols: entry.cols,
      rows: entry.rows,
      profile: entry.profile,
      difficulty: entry.difficulty,
      minLength: entry.minLength,
      // Fixed for everyone. The client does not get to pick this one.
      durationSec: progress.DAILY_DURATION,
      totalWords: built.totalWords,
      // When the board turns over, so the screen can count down to it rather
      // than leaving people guessing what "tomorrow" means.
      resetsAt: nextMidnight().toISOString(),
      youId,
      alreadyPlayed: !!already,
      yourResult: already,
      standings: db.listDaily(day)
    });
  } catch (e) {
    next(e);
  }
});

router.get('/daily/standings', (req, res) => {
  const day = String(req.query.day || progress.today());
  res.json({ day, standings: db.listDaily(day) });
});

// ---- profiles ---------------------------------------------------------------

const AVATARS = ['\u{1F98A}', '\u{1F43B}', '\u{1F431}', '\u{1F436}', '\u{1F984}', '\u{1F996}',
  '\u{1F438}', '\u{1F419}', '\u{1F427}', '\u{1F981}', '\u{1F42F}', '\u{1F435}',
  '\u{1F47D}', '\u{1F916}', '\u{1F47B}', '\u{1F3AE}'];

// The list is only ever the asker's own profile (nobody else's coins and streaks
// are anyone's to read): empty for a guest, and always empty without ARKS ID.
// signIn tells the page to follow the arcade's Who's playing? card; it's always
// true now, since Rambler has no list of its own to pick from anymore.
router.get('/players', (req, res) => {
  const me = asker(req);
  res.set('Cache-Control', 'no-store');
  res.json({ players: me ? db.listPlayers().filter(p => p.id === me.id) : [], avatars: AVATARS, signIn: true });
});

// A profile's coins, streaks and milestones, for that profile only.
router.get('/players/:id', (req, res, next) => {
  try {
    if (!profileFor(req, req.params.id)) throw fail('No such profile.', 404);
    const p = progress.profile(req.params.id);
    if (!p) throw fail('No such profile.', 404);
    res.json(p);
  } catch (e) {
    next(e);
  }
});

// Making, renaming and deleting Rambler profiles are gone on every arcade
// (with ARKS ID they come from sign-ins). Pages loaded before still call these.
router.post('/players', (req, res, next) => next(noProfiles()));
router.patch('/players/:id', (req, res, next) => next(noProfiles()));
router.delete('/players/:id', (req, res, next) => next(noProfiles()));

// Router-local error handler so a thrown fail() becomes clean JSON rather
// than an HTML stack trace.
router.use((err, req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error('rambler:', err);
  res.status(status).json(status >= 500 ? { error: 'Something went wrong.' } : seats.answer(err));
});

module.exports = router;
