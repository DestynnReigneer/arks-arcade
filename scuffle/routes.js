'use strict';

// /api/scuffle: Shuffle Scuffle's solo games, the daily board and rooms.

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const adultPin = require('../arcade/adult-pin');
const adultJoin = require('../arcade/adult-join');
const tvFamily = require('../arcade/tv-family');
const { today } = require('../rambler/progress');
const game = require('./game');
const solo = require('./solo');
const rooms = require('./rooms');
const seats = require('../arcade/seats');

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// The adult word list needs an ARKS ID adult pass, checked on every path that could reach it. Guests joining a room
// don't need it: anyone but a kid's or a teen's device can join.
function assertDictionary(dictionary, req) {
  if (game.profileOf(dictionary) !== 'adult') return;
  const supplied = req.get('X-Adult-Pin') || (req.body && req.body.adultPin) || '';
  if (!adultPin.matches(supplied)) throw fail('Adult games aren\'t available on this device.', 403);
}

function nextMidnight(now = new Date()) {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d;
}

const router = express.Router();
const limiter = (limit, windowMin = 10, message = 'Too many tries, wait a few minutes, then try again.') =>
  rateLimit({ windowMs: windowMin * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false, message: { error: message } });
// (statusLimit: the page only reads this, each time it opens and when someone else is picked.)
const startLimit = limiter(120), statusLimit = limiter(600), wordLimit = limiter(3000), saveLimit = limiter(30);
// New games, joins and seats that move. (The browser tests share one address and one server, and make more than a family does.)
const roomLimit = limiter(process.env.NODE_ENV === 'test' ? 600 : 40, 10, 'Too many new games at once.');
const body = req => req.body || {};
const wrap = fn => (req, res, next) => { try { res.json(fn(req)); } catch (e) { next(e); } };

router.get('/config', (req, res) => res.json({
  day: today(), resetsAt: nextMidnight().toISOString(),
  rounds: game.ROUND_CHOICES, seconds: game.SECOND_CHOICES,
  defaultRounds: game.DEFAULT_ROUNDS, defaultSeconds: game.DEFAULT_SECONDS,
  daily: game.DAILY, points: game.POINTS, fullBonus: game.FULL_BONUS, firstBonus: game.FIRST_BONUS,
  adultRequiresPin: adultPin.status().set, maxPlayers: rooms.MAX_PLAYERS
}));
router.post('/unlock', adultPin.tryLimiter(), (req, res) => res.json(adultPin.check(req, res)));

// A kids' TV can't go on with the unfiltered words once the adult games on it closed. A game that's over can
// still be saved (arcade/tv-family.js).
router.use('/solo/:id', tvFamily.guard({ adult: req => solo.view(req.params.id).dictionary === 'adult', over: req => solo.view(req.params.id).phase === 'over', keeps: ['/stop', '/save'] }));
router.use('/rooms/:code', tvFamily.guard({ adult: req => rooms.room(req.params.code).settings.dictionary === 'adult', over: req => rooms.room(req.params.code).phase === 'over', keeps: ['/leave'] }));
tvFamily.rooms(rooms.tvRooms);

// ---- on your own ------------------------------------------------------------------
router.post('/solo', startLimit, (req, res, next) => {
  try {
    assertDictionary(body(req).dictionary, req);
    res.status(201).json(solo.start(body(req)));
  } catch (e) { next(e); }
});
router.get('/solo/:id', wrap(req => solo.view(req.params.id)));
router.post('/solo/:id/next', wordLimit, wrap(req => solo.next(req.params.id)));
router.post('/solo/:id/word', wordLimit, wrap(req => solo.word(req.params.id, body(req).word)));
router.post('/solo/:id/hold', wordLimit, wrap(req => solo.hold(req.params.id, !!body(req).on)));
router.post('/solo/:id/stop', wordLimit, wrap(req => solo.stop(req.params.id)));
router.post('/solo/:id/save', saveLimit, (req, res, next) => {
  try { res.status(201).json(solo.save(req.params.id, body(req))); } catch (e) { next(e); }
});
router.get('/board', wrap(req => solo.board({ scope: req.query.scope, day: req.query.day, limit: req.query.limit, dictionary: req.query.dictionary })));
// Which of today's dailies this profile has finished. A POST, so the profile
// token stays out of the address.
router.post('/daily-status', statusLimit, wrap(req => solo.dailyStatus(body(req))));

// ---- rooms ---------------------------------------------------------------------------
const creds = req => [req.params.code, body(req).playerId, body(req).token];
// List Hosted Games: every room, for anyone to find and join. The page asks every few seconds.
const listLimit = limiter(600, 10, 'Slow down a little, then try again.');
router.get('/lobbies', listLimit, (req, res) => res.json({ lobbies: rooms.lobbies(require('../arcade/profiles').verify(req.get('X-Profile-Token'))) }));
router.post('/rooms', roomLimit, async (req, res, next) => {
  try {
    const settings = rooms.cleanSettings(body(req).settings || {});
    assertDictionary(settings.dictionary, req);
    // Someone waiting on the admin's answer to a ban, or banned, can't make or join a lobby (arcade/removals.js).
    const kid = await adultJoin.kidPerson(req);
    const profile = await require('../arcade/removals').enter(req, res);
    // screen: a TV hosts the room and shows it; it doesn't play.
    res.status(201).json(rooms.create({ name: body(req).name, settings, screen: body(req).screen === true, profile, kid, dev: req.arcadeDev }));
  } catch (e) { next(e); }
});
// A phone signed in to ARKS ID as a kid or a teen, or a TV with the family games only, can't join a room on the unfiltered list.
router.post('/rooms/:code/join', roomLimit, async (req, res, next) => {
  try {
    // Who this device is gets looked up once, and then nothing waits, so the room can't
    // switch to the unfiltered list between the check and the join.
    const kid = await adultJoin.kid(req);
    adultJoin.refuse(kid, rooms.room(req.params.code).settings.dictionary === 'adult');
    const profile = await require('../arcade/removals').enter(req, res);
    res.json(rooms.join(req.params.code, body(req).name, kid, profile, req.arcadeDev));
  } catch (e) { next(e); }
});
// Your own seat, on this device instead (arcade/seats.js).
router.post('/rooms/:code/seat', roomLimit, async (req, res, next) => {
  try {
    const profile = await seats.whose(req, res, rooms.going(req.params.code), who => rooms.hasLeft(req.params.code, who));
    const kid = await adultJoin.kid(req);
    adultJoin.refuse(kid, rooms.room(req.params.code).settings.dictionary === 'adult');
    res.json(rooms.seatFor(req.params.code, profile, kid, req.arcadeDev));
  } catch (e) { next(e); }
});
// The lobby's chat, and the host's Mute.
const talkLimit = limiter(40, 1, 'Slow down a little, then try again.');
router.post('/rooms/:code/chat', talkLimit, wrap(req => { rooms.say(...creds(req), body(req).text); return { ok: true }; }));
router.post('/rooms/:code/mute', limiter(120, 1, 'Slow down a little, then try again.'), wrap(req => { rooms.mute(...creds(req), body(req).seat, !!body(req).on); return { ok: true }; }));
// Remove Player goes through /api/removals (arcade/removals.js), which asks the host why.
router.post('/rooms/:code/settings', (req, res, next) => {
  try {
    const s = body(req).settings || {};
    if (s.dictionary !== undefined) assertDictionary(s.dictionary, req);
    rooms.updateSettings(...creds(req), s);
    res.json({ ok: true });
  } catch (e) { next(e); }
});
router.post('/rooms/:code/start', wrap(req => { rooms.start(...creds(req)); return { ok: true }; }));
router.post('/rooms/:code/word', wordLimit, wrap(req => rooms.word(...creds(req), body(req).word)));
router.post('/rooms/:code/done', wrap(req => { rooms.done(...creds(req)); return { ok: true }; }));
router.post('/rooms/:code/next', wrap(req => { rooms.next(...creds(req)); return { ok: true }; }));
router.post('/rooms/:code/leave', wrap(req => { rooms.leave(...creds(req)); return { ok: true }; }));
router.get('/rooms/:code', wrap(req => {
  const r = rooms.room(req.params.code);
  return rooms.snapshot(r, rooms.authenticate(r, req.query.playerId, req.query.token).id);
}));
router.get('/rooms/:code/events', require('../arcade/live-cap').limiter, (req, res, next) => {
  try { rooms.subscribe(req.params.code, req.query.playerId, req.query.token, res); } catch (e) { next(e); }
});

router.use((err, req, res, next) => {
  if (!err.status) return next(err);
  res.status(err.status).json(seats.answer(err));
});

module.exports = router;
