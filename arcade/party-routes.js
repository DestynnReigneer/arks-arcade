'use strict';

// The HTTP side of a party card game (Uh-Oh: Part Deux, Dare Devil): one
// phone or a phone each. Hosting an adult level needs an adult's ARKS ID
// sign-in, and anyone but a kid's or a teen's device can join. Each game
// passes in its tables and config.

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const adultPin = require('./adult-pin');
const adultJoin = require('./adult-join');
const tvFamily = require('./tv-family');
const removals = require('./removals');
const seats = require('./seats');

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function makeRoutes({ tables, config }) {
  const router = express.Router();
  // Hosting adult content needs an ARKS ID adult pass; anyone can join someone's adult
  // room but a kid's or a teen's device.
  const assertLevelAllowed = (level, req) => {
    if (!tables.isAdult(level)) return;
    if (!adultPin.matches(req.get('X-Adult-Pin') || '')) throw fail('Adult games aren\'t available on this device.', 403);
  };
  const limiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many new games at once.' } });
  const creds = req => [req.params.code, (req.body || {}).playerId || req.query.playerId, (req.body || {}).token || req.query.token];
  const token = req => req.get('X-Table-Token');
  // For the list, who is asking comes from the X-Profile-Token header. A seat is whoever removals.enter() says.
  const profileOf = req => require('./profiles').verify(req.get('X-Profile-Token')) || null;
  const listLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false, message: { error: 'Slow down a little, then try again.' } });
  const seatLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { error: 'Slow down a little, then try again.' } });
  const chatLimiter = rateLimit({ windowMs: 60 * 1000, limit: 40, standardHeaders: true, legacyHeaders: false, message: { error: 'Slow down a little, then try again.' } });
  // List Hosted Games: the rooms this person can see and join.
  router.get('/lobbies', listLimiter, (req, res) => res.json({ lobbies: tables.lobbies(profileOf(req)) }));
  // A kids' TV can't go on with an adult game once the adult games on it closed (tv-family.js). It comes
  // before every route of a table, the chat's included.
  const onTable = find => ({ adult: req => tables.isAdult(find(req).level), over: req => { const g = find(req).game; return !!g && g.phase === 'over'; } });
  router.use('/local/:id', tvFamily.guard(onTable(req => tables.local(req.params.id, token(req)))));
  router.use('/rooms/:code', tvFamily.guard({ ...onTable(req => tables.room(req.params.code)), keeps: ['/leave'] }));
  tvFamily.rooms(tables.tvRooms);

  // The lobby: Ready, the chat, and the host's Mute and Remove Player.
  router.post('/rooms/:code/lobby-ready', seatLimiter, (req, res, next) => { try { tables.lobbyReady(...creds(req), (req.body || {}).ready !== false); res.json({ ok: true }); } catch (e) { next(e); } });
  router.post('/rooms/:code/chat', chatLimiter, (req, res, next) => { try { tables.say(...creds(req), (req.body || {}).text); res.json({ ok: true }); } catch (e) { next(e); } });
  router.post('/rooms/:code/mute', seatLimiter, (req, res, next) => { try { tables.mute(...creds(req), (req.body || {}).seat, !!(req.body || {}).on); res.json({ ok: true }); } catch (e) { next(e); } });
  // Remove Player goes through /api/removals (arcade/removals.js), which asks the host why.

  router.get('/config', (req, res) => res.json({ ...config(), adultRequiresPin: adultPin.status().set, maxPlayers: tables.MAX_PLAYERS }));
  router.post('/unlock', adultPin.tryLimiter(), (req, res) => res.json(adultPin.check(req, res)));

  router.post('/local', limiter, (req, res, next) => {
    try {
      const body = req.body || {};
      assertLevelAllowed(body.level, req);
      const t = tables.createLocal({ names: body.names, level: body.level, drinking: body.drinking, options: body.options });
      res.status(201).json({ token: t.token, ...tables.localSnapshot(t) });
    } catch (e) { next(e); }
  });
  router.get('/local/:id', (req, res, next) => { try { res.json(tables.localSnapshot(tables.local(req.params.id, token(req)))); } catch (e) { next(e); } });
  router.post('/local/:id/act', (req, res, next) => { try { res.json(tables.actLocal(req.params.id, token(req), req.body || {})); } catch (e) { next(e); } });
  router.post('/local/:id/rematch', (req, res, next) => { try { res.json(tables.rematchLocal(req.params.id, token(req))); } catch (e) { next(e); } });

  router.post('/rooms', limiter, async (req, res, next) => {
    try {
      const body = req.body || {};
      assertLevelAllowed(body.level, req);
      const kid = await adultJoin.kidPerson(req);
      const profile = await removals.enter(req, res);
      // screen: a TV hosts the room and shows the table; it doesn't play.
      const { table, player } = tables.createRoom({ name: body.name, level: body.level, drinking: body.drinking, options: body.options, screen: body.screen === true,
        profile, kid, dev: req.arcadeDev });
      res.status(201).json({ code: table.id, playerId: player.id, token: player.token });
    } catch (e) { next(e); }
  });
  // Guests get into an adult room; a device signed in to ARKS ID as a kid or a
  // teen doesn't, and neither does a TV with the family games only.
  router.post('/rooms/:code/join', limiter, async (req, res, next) => {
    try {
      const body = req.body || {};
      // Who this device is gets looked up once. After that nothing waits: the check for a
      // kid's device, the lobby's level and the join happen together, so the lobby can't turn
      // adult in between. An adult's sign-in is kept with the seat, for the day the host does.
      const kid = await adultJoin.kid(req);
      adultJoin.refuse(kid, tables.isAdult(tables.room(req.params.code).level));
      const profile = await removals.enter(req, res);
      const { table, player } = tables.joinRoom(req.params.code, body.name, profile, kid, req.arcadeDev);
      res.status(201).json({ code: table.id, playerId: player.id, token: player.token });
    } catch (e) { next(e); }
  });
  // Your own seat, on this device instead (seats.js).
  router.post('/rooms/:code/seat', limiter, async (req, res, next) => {
    try {
      const profile = await seats.whose(req, res, tables.going(req.params.code), who => tables.hasLeft(req.params.code, who));
      const kid = await adultJoin.kid(req);
      adultJoin.refuse(kid, tables.isAdult(tables.room(req.params.code).level));
      const { table, player } = tables.seatFor(req.params.code, profile, kid, req.arcadeDev);
      res.json({ code: table.id, playerId: player.id, token: player.token });
    } catch (e) { next(e); }
  });
  // Passing one phone around: more players on it, or taking one off again.
  router.post('/rooms/:code/seats', (req, res, next) => { try { res.status(201).json(tables.addSeat(...creds(req), (req.body || {}).name)); } catch (e) { next(e); } });
  router.post('/rooms/:code/seats/remove', (req, res, next) => { try { tables.removeSeat(...creds(req), (req.body || {}).seat); res.json({ ok: true }); } catch (e) { next(e); } });
  router.post('/rooms/:code/settings', (req, res, next) => {
    try {
      const body = req.body || {};
      if (body.level !== undefined) assertLevelAllowed(body.level, req);
      tables.settings(...creds(req), { level: body.level, drinking: body.drinking, options: body.options });
      res.json({ ok: true });
    } catch (e) { next(e); }
  });
  router.post('/rooms/:code/start', (req, res, next) => { try { tables.startRoom(...creds(req)); res.json({ ok: true }); } catch (e) { next(e); } });
  router.post('/rooms/:code/act', (req, res, next) => { try { res.json(tables.actRoom(...creds(req), req.body || {})); } catch (e) { next(e); } });
  router.post('/rooms/:code/leave', (req, res, next) => { try { tables.leaveRoom(...creds(req)); res.json({ ok: true }); } catch (e) { next(e); } });
  router.get('/rooms/:code', (req, res, next) => {
    try {
      const [code, playerId, tok] = creds(req);
      const t = tables.room(code);
      const p = tables.authenticate(t, playerId, tok);
      res.json(tables.roomSnapshot(t, p.id));
    } catch (e) { next(e); }
  });
  router.get('/rooms/:code/events', require('./live-cap').limiter, (req, res, next) => {
    try { tables.subscribe(req.params.code, req.query.playerId, req.query.token, res); } catch (e) { next(e); }
  });

  router.use((err, req, res, next) => {
    res.status(err.status || 500).json(seats.answer(err));
  });
  return router;
}

module.exports = { makeRoutes };
