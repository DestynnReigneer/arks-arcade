'use strict';

// A jackpot the whole arcade plays for, for the 3D cabinet games that have one (Bucket Drop so far). It grows a little
// after every game and goes back to its starting amount when someone wins it. It's kept in the settings table, so it
// survives a restart.
//
// These games send their own score (the deliberate exception to "the server decides every score"), so the jackpot is
// also how the board checks a jackpot score: it must be exactly the game's best normal score plus a jackpot that was
// really won here, a short time ago, and each win can be saved once.

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const db = require('../db');

// start: what it goes back to; step: what each game adds; base: the best score a game can make without the jackpot;
// max: where it stops growing, so a win is always a score the board can take (its max minus base).
const JACKPOTS = {
  // 50 balls at 10 points, plus 25 for every 5 in a row: catching all 50 means a perfect streak, so exactly 750.
  // It stops at 999,250, so the winner's 750 + 999,250 is the board's 1,000,000 (the owner's call, 2026-12-22).
  bucketdrop: { start: 1000, step: 250, base: 750, max: 999250 }
};
const CLAIM_MS = 15 * 60 * 1000;

const key = game => `cab_jackpot_${game}`;
function state(game) {
  const j = JACKPOTS[game];
  const s = db.getSetting(key(game), null) || {};
  return { amount: Number.isFinite(s.amount) && s.amount >= j.start ? Math.min(s.amount, j.max) : j.start, won: Array.isArray(s.won) ? s.won : [] };
}
function put(game, s) { db.setSetting(key(game), s); }

// A game just ended. A win records the amount (so it can be saved) and starts the jackpot over; anything else adds to it.
// The answer says what the jackpot is now and, after a win, how much was won: the page adds that amount to the score,
// never the one it was showing, which can be out of date when someone else finished a game in the meantime.
function played(game, won) {
  const j = JACKPOTS[game], s = state(game), now = Date.now();
  s.won = s.won.filter(w => now - w.at < CLAIM_MS);
  let prize = 0;
  if (won) { prize = s.amount; s.won.push({ amount: prize, at: now }); s.amount = j.start; } else s.amount = Math.min(j.max, s.amount + j.step);
  put(game, s);
  return won ? { amount: s.amount, won: prize } : { amount: s.amount };
}

// The board's check for a score from one of these games: up to `base` is a normal game; above it, it must be `base`
// plus a jackpot won in the last 15 minutes, and that win is used up.
function check(game, points) {
  const j = JACKPOTS[game];
  if (points <= j.base) return true;
  const s = state(game), now = Date.now();
  const i = s.won.findIndex(w => now - w.at < CLAIM_MS && j.base + w.amount === points);
  if (i < 0) return false;
  s.won.splice(i, 1); put(game, s);
  return true;
}

const router = express.Router();
const playedLimiter = rateLimit({
  windowMs: 60 * 1000, limit: 12, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many games at once, wait a minute, then try again.' }
});
const known = (req, res, next) => (Object.hasOwn(JACKPOTS, req.params.game) ? next() : res.status(404).json({ error: 'That game has no jackpot.' }));
router.get('/:game', known, (req, res) => res.json({ amount: state(req.params.game).amount }));
router.post('/:game/played', known, playedLimiter, (req, res) => res.json(played(req.params.game, !!(req.body && req.body.won))));

module.exports = { router, check, played, state, JACKPOTS };
