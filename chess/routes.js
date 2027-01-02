'use strict';

// /api/chess: games on two phones. Playing the computer and pass-and-play
// happen entirely in the browser and never touch the server.
//
// A seat is proven with its playerId and token. Whose it is comes from the sign-in when a lobby is
// made or joined (arcade/removals.js). For the list and for finding your seat on another device it
// comes from the X-Profile-Token header, never the address.

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const rooms = require('./rooms');

const router = express.Router();
const profiles = () => require('../arcade/profiles');
const profileOf = req => profiles().verify(req.get('X-Profile-Token')) || null;

const createLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 40, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many new games at once. Try again in a few minutes.' }
});
// The lobby list is checked every 5 seconds while it's on screen.
const listLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Slow down a little, then try again.' }
});
// Ready, the color, mute, remove and start: each one saves the room and tells everyone in it.
const seatLimiter = rateLimit({
  windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Slow down a little, then try again.' }
});
const chatLimiter = rateLimit({
  windowMs: 60 * 1000, limit: 40, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Slow down a little, then try again.' }
});

const removals = require('../arcade/removals');
const seats = require('../arcade/seats');
const b = req => req.body || {};
const auth = req => [req.params.code, b(req).playerId, b(req).token];
const wrap = fn => (req, res, next) => { try { res.json(fn(req, res)); } catch (e) { next(e); } };

router.post('/rooms', createLimiter, async (req, res, next) => {
  try {
    const kid = await require('../arcade/adult-join').kidPerson(req);
    const profile = await removals.enter(req, res);
    res.status(201).json(rooms.create({ name: b(req).name, color: b(req).color, profile, ip: req.ip, kid, dev: req.arcadeDev }));
  } catch (e) { next(e); }
});

router.post('/rooms/:code/join', createLimiter, async (req, res, next) => {
  try {
    const kid = await require('../arcade/adult-join').kidPerson(req);
    const profile = await removals.enter(req, res);
    res.json(rooms.join(req.params.code, b(req).name, profile, req.arcadeDev, kid));
  } catch (e) { next(e); }
});

// List Hosted Games: the lobbies this person can see and join.
router.get('/lobbies', listLimiter, wrap(req => ({ lobbies: rooms.lobbies(profileOf(req)) })));

// Your seat, on this device instead (arcade/seats.js).
router.post('/rooms/:code/seat', createLimiter, async (req, res, next) => {
  try {
    const profile = await seats.whose(req, res, rooms.going(req.params.code));
    const kid = await require('../arcade/adult-join').kidPerson(req);
    res.json(rooms.seatFor(req.params.code, profile, req.arcadeDev, kid));
  } catch (e) { next(e); }
});

router.post('/rooms/:code/settings', seatLimiter, wrap(req => rooms.setSettings(...auth(req), { color: b(req).color })));
router.post('/rooms/:code/ready', seatLimiter, wrap(req => rooms.ready(...auth(req), b(req).ready !== false)));
router.post('/rooms/:code/start', seatLimiter, wrap(req => rooms.start(...auth(req))));
router.post('/rooms/:code/chat', chatLimiter, wrap(req => rooms.say(...auth(req), b(req).text)));
router.post('/rooms/:code/mute', seatLimiter, wrap(req => rooms.mute(...auth(req), b(req).seat, !!b(req).on)));
// Remove Player goes through /api/removals (arcade/removals.js), which asks the host why.
router.post('/rooms/:code/leave', wrap(req => rooms.leave(...auth(req))));

router.post('/rooms/:code/move', wrap(req => {
  const { from, to, promo } = b(req);
  return rooms.move(...auth(req), { from, to, promo });
}));

router.post('/rooms/:code/act', wrap(req => rooms.act(...auth(req), b(req).action)));

router.get('/rooms/:code', wrap(req => {
  const r = rooms.room(req.params.code);
  const p = rooms.authenticate(r, req.query.playerId, req.query.token);
  return rooms.snapshot(r, p.id);
}));

router.get('/rooms/:code/events', require('../arcade/live-cap').limiter, (req, res, next) => {
  try { rooms.subscribe(req.params.code, req.query.playerId, req.query.token, res); } catch (e) { next(e); }
});

router.use((err, req, res, next) => {
  res.status(err.status || 500).json(seats.answer(err));
});

module.exports = router;
