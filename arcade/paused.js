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
//
// A frozen game is handed out once. The page gives each one a stamp when it freezes it,
// and picking it up names that stamp: the first to ask gets a yes and the copy goes, and
// anyone after that (a second tab, another device) is told it's gone. The last stamp to
// go is remembered, so a device still holding that copy knows not to offer it again.

const crypto = require('node:crypto');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const db = require('../db');

const profiles = () => require('./profiles');

// The games that can be paused this way, and the page each one opens on.
const GAMES = {
  sharks: { label: 'Space Sharks', page: 'sharks.html' },
  snake: { label: 'Snake', page: 'snake.html' },
  blocks: { label: 'Block Drop', page: 'blocks.html' },
  bricks: { label: 'Brick Breaker', page: 'bricks.html' },
  dino: { label: 'Dino Dash', page: 'dino.html' },
  towers: { label: 'Tower Defense', page: 'towers.html' },
  bigswing: { label: 'Big Swing', page: 'bigswing.html' },
  launcher: { label: 'ARKS Launcher', page: 'launcher.html' },
  train: { label: 'ARKS Train Station', page: 'train.html' },
  // (Against the computer, or two players on one device. A game on several devices is a room, chess/rooms.js.)
  'chess-here': { label: 'Chess', page: 'chess.html' }
};
// A frozen game is about ten thousand characters; this is far more than any of them needs (counted in bytes).
const MAX_STATE = 48000;
const MAX_DETAIL = 80;
const STAMP = /^[a-z0-9]{6,40}$/;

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
// stamp: which frozen copy this is. gone: the stamp of the last copy that was picked up or ended.
// A row with nothing in state is only there to remember `gone`.
for (const col of ["stamp TEXT NOT NULL DEFAULT ''", "gone TEXT NOT NULL DEFAULT ''"]) {
  try { db.db.exec(`ALTER TABLE paused_games ADD COLUMN ${col}`); } catch { /* already there */ }
}

const known = game => typeof game === 'string' && Object.hasOwn(GAMES, game);

const rowOf = (profileId, game) => db.db.prepare('SELECT state, detail, stamp, gone, updated_at FROM paused_games WHERE profile_id = ? AND game = ?').get(String(profileId), game);

// { paused: the frozen game or null, gone: the stamp of the last one picked up or ended }
function look(profileId, game) {
  const row = rowOf(profileId, game);
  if (!row) return { paused: null, gone: '' };
  let paused = null;
  if (row.state) {
    try { paused = { state: JSON.parse(row.state), detail: row.detail, stamp: row.stamp, at: row.updated_at }; } catch { paused = null; }
  }
  return { paused, gone: row.gone };
}
const get = (profileId, game) => look(profileId, game).paused;

// Keeps a frozen game, in place of the one before. A copy that was already picked up or ended isn't taken back.
function keep(profileId, game, text, detail, stamp = '') {
  const row = rowOf(profileId, game);
  if (stamp && row && row.gone === stamp) return false;
  db.db.prepare(`
    INSERT INTO paused_games (profile_id, game, state, detail, stamp, updated_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (profile_id, game) DO UPDATE SET state = excluded.state, detail = excluded.detail, stamp = excluded.stamp, updated_at = excluded.updated_at
  `).run(String(profileId), game, text, detail, stamp, Date.now());
  return true;
}

// Takes the frozen copy away and says whether there was one. With a stamp, only that copy:
// a second ask for the same one, or an ask for one that was replaced, gets a no.
function drop(profileId, game, stamp = '') {
  const row = rowOf(profileId, game);
  if (!row || !row.state || (stamp && row.stamp !== stamp)) return false;
  db.db.prepare("UPDATE paused_games SET state = '', detail = '', gone = stamp, stamp = '', updated_at = ? WHERE profile_id = ? AND game = ?").run(Date.now(), String(profileId), game);
  return true;
}

// Everything one person has paused, for the home page's Continue row.
function mine(profileId) {
  return db.db.prepare("SELECT game, detail, updated_at FROM paused_games WHERE profile_id = ? AND state != ''").all(String(profileId))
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
  res.json(look(req.profile.id, req.params.game));
});

router.put('/:game', (req, res) => {
  const { state, detail, stamp } = req.body || {};
  if (!state || typeof state !== 'object' || Array.isArray(state)) return res.status(400).json({ error: 'That isn\'t a paused game.' });
  if (stamp !== undefined && !(typeof stamp === 'string' && STAMP.test(stamp))) return res.status(400).json({ error: 'That isn\'t a paused game.' });
  let text;
  // (Something nested thousands deep can't be written out again.)
  try { text = JSON.stringify(state); } catch { return res.status(400).json({ error: 'That isn\'t a paused game.' }); }
  if (Buffer.byteLength(text) > MAX_STATE) return res.status(413).json({ error: 'That game is too big to keep.' });
  // The line the Continue row shows under the game's name: plain text, one short line.
  const line = typeof detail === 'string' ? detail.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, MAX_DETAIL) : '';
  // A copy always has a stamp, so the page can always pick it up; one sent without gets one here.
  res.json({ ok: true, kept: keep(req.profile.id, req.params.game, text, line, stamp || crypto.randomBytes(12).toString('hex')) });
});

// ?stamp= names the copy being picked up; without it, whatever is kept goes (a new game, or ending it).
router.delete('/:game', (req, res) => {
  const stamp = typeof req.query.stamp === 'string' && STAMP.test(req.query.stamp) ? req.query.stamp : '';
  if (req.query.stamp !== undefined && !stamp) return res.status(400).json({ error: 'That isn\'t a paused game.' });
  res.json({ ok: true, had: drop(req.profile.id, req.params.game, stamp) });
});

module.exports = { router, GAMES, get, look, keep, drop, mine };
