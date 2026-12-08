'use strict';

// A paused game: the one game someone was in the middle of, frozen where it stopped.
//
// Going back, closing the page or pausing freezes the game; picking it up again thaws it
// and takes the frozen copy away, so the same moment can't be played twice. There is one
// per person per game. This is the copy kept with a profile, so it can be picked up on
// another device; a guest's copy stays on their own device (public/paused.js).
//
// It only ever answers for the person asking. Who that is comes from their own profile
// token, never from an id in the address. The server keeps the frozen game as it was
// handed over and never reads into it: the game's own page checks it before playing on
// (thaw, in the game's engine).

const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../db');

const profiles = () => require('./profiles');

// The games that can be paused this way, and the page each one opens on.
const GAMES = {
  sharks: { label: 'Space Sharks', page: 'sharks.html' }
};
// A frozen game is a few thousand characters; this is far more than any of them needs.
const MAX_STATE = 48000;
const MAX_DETAIL = 80;

db.db.exec(`
  CREATE TABLE IF NOT EXISTS paused_games (
    profile_id TEXT NOT NULL,
    game TEXT NOT NULL,
    state TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (profile_id, game)
  );
`);

const known = game => typeof game === 'string' && Object.hasOwn(GAMES, game);

function get(profileId, game) {
  const row = db.db.prepare('SELECT state, detail, updated_at FROM paused_games WHERE profile_id = ? AND game = ?').get(String(profileId), game);
  if (!row) return null;
  try { return { state: JSON.parse(row.state), detail: row.detail, at: row.updated_at }; } catch { return null; }
}

function keep(profileId, game, state, detail) {
  const text = JSON.stringify(state);
  const at = Date.now();
  db.db.prepare(`
    INSERT INTO paused_games (profile_id, game, state, detail, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (profile_id, game) DO UPDATE SET state = excluded.state, detail = excluded.detail, updated_at = excluded.updated_at
  `).run(String(profileId), game, text, detail, at);
  return at;
}

// Takes the frozen copy away. Says whether there was one.
function drop(profileId, game) {
  return db.db.prepare('DELETE FROM paused_games WHERE profile_id = ? AND game = ?').run(String(profileId), game).changes > 0;
}

// Everything one person has paused, for the home page's Continue row.
function mine(profileId) {
  return db.db.prepare('SELECT game, detail, updated_at FROM paused_games WHERE profile_id = ?').all(String(profileId))
    .filter(r => known(r.game))
    .map(r => ({ game: r.game, label: GAMES[r.game].label, page: GAMES[r.game].page, detail: r.detail, updatedAt: r.updated_at }));
}

const router = express.Router();
const limit = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false,
  message: { error: 'That\'s a lot of taps in a short time. Take a breather and try again in a few minutes.' }
});

// Everything here is for the person asking, and for a game that can be paused.
router.use('/:game', limit, (req, res, next) => {
  if (!known(req.params.game)) return res.status(404).json({ error: 'Unknown game.' });
  const profile = profiles().verify(req.get('X-Profile-Token'));
  if (!profile) return res.status(401).json({ error: 'Pick your profile first.' });
  req.profile = profile;
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/:game', (req, res) => {
  res.json({ paused: get(req.profile.id, req.params.game) });
});

router.put('/:game', (req, res) => {
  const { state, detail } = req.body || {};
  if (!state || typeof state !== 'object' || Array.isArray(state)) return res.status(400).json({ error: 'That isn\'t a game.' });
  if (JSON.stringify(state).length > MAX_STATE) return res.status(413).json({ error: 'That game is too big to keep.' });
  // The line the Continue row shows under the game's name: plain text, one short line.
  const line = typeof detail === 'string' ? detail.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_DETAIL) : '';
  res.json({ ok: true, at: keep(req.profile.id, req.params.game, state, line) });
});

router.delete('/:game', (req, res) => {
  res.json({ ok: true, had: drop(req.profile.id, req.params.game) });
});

module.exports = { router, GAMES, get, keep, drop, mine };
