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
//
// Two devices can each have a game paused (one of them was offline, or both were in the
// middle of one). The newest is the one that opens. The others are set aside, and each
// opens once the one ahead of it is picked up or ended, so none is erased without asking.
// A page says which copies its own game was in before (replaces), so freezing the same
// game again never leaves two of it.

const crypto = require('node:crypto');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const db = require('../db');

const profiles = () => require('./profiles');

// The games that can be paused this way, and the page each one opens on.
const GAMES = {
  wordless: { label: 'Wordless', page: 'wordless.html' },
  sharks: { label: 'Space Sharks', page: 'sharks.html' },
  snake: { label: 'Snake', page: 'snake.html' },
  blocks: { label: 'Block Drop', page: 'blocks.html' },
  bricks: { label: 'Brick Breaker', page: 'bricks.html' },
  dino: { label: 'Dino Dash', page: 'dino.html' },
  towers: { label: 'Tower Defense', page: 'towers.html' },
  bigswing: { label: 'Big Swing', page: 'bigswing.html' },
  launcher: { label: 'ARKS Launcher', page: 'launcher.html' },
  train: { label: 'ARKS Train Station', page: 'train.html' },
  // A Tower Defense Campaign between its levels: how far it got, not a level that's paused. Each of the three is kept
  // by itself. (quiet: it's on the game's own setup screen, not in the Continue row.)
  'towers-campaign1': { label: 'Tower Defense', page: 'towers.html', quiet: true },
  'towers-campaign2': { label: 'Tower Defense', page: 'towers.html', quiet: true },
  'towers-campaign3': { label: 'Tower Defense', page: 'towers.html', quiet: true },
  // (Against the computer, or two players on one device. A game on several devices is a room, chess/rooms.js.)
  'chess-here': { label: 'Chess', page: 'chess.html' }
};
// A frozen game is about ten thousand characters; this is far more than any of them needs (counted in bytes).
const MAX_STATE = 48000;
const MAX_DETAIL = 80;
const STAMP = /^[a-z0-9]{6,40}$/;
const REPLACES_MAX = 12;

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
// aside: the older games, newest first, as [{ state, detail, stamp, at }].
for (const col of ["stamp TEXT NOT NULL DEFAULT ''", "gone TEXT NOT NULL DEFAULT ''", "aside TEXT NOT NULL DEFAULT '[]'"]) {
  try { db.db.exec(`ALTER TABLE paused_games ADD COLUMN ${col}`); } catch { /* already there */ }
}

const known = game => typeof game === 'string' && Object.hasOwn(GAMES, game);

const ASIDE_MAX = 3;
const rowOf = (profileId, game) => db.db.prepare('SELECT state, detail, stamp, gone, aside, updated_at FROM paused_games WHERE profile_id = ? AND game = ?').get(String(profileId), game);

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

// The games a person has set aside in this game, newest first.
function asideOf(row) {
  try {
    const list = JSON.parse((row && row.aside) || '[]');
    return Array.isArray(list) ? list.filter(x => x && typeof x.state === 'string' && x.state && typeof x.stamp === 'string') : [];
  } catch { return []; }
}
// Writes the row down: the first of the games is the one that opens, and the rest wait behind it.
function write(profileId, game, list, gone) {
  const [top, ...rest] = list;
  db.db.prepare(`
    INSERT INTO paused_games (profile_id, game, state, detail, stamp, gone, aside, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (profile_id, game) DO UPDATE SET state = excluded.state, detail = excluded.detail, stamp = excluded.stamp, gone = excluded.gone,
      aside = excluded.aside, updated_at = excluded.updated_at
  `).run(String(profileId), game, top ? top.state : '', top ? top.detail : '', top ? top.stamp : '', gone, JSON.stringify(rest.slice(0, ASIDE_MAX)), top ? top.at : Date.now());
}
const listOf = row => [...(row && row.state ? [{ state: row.state, detail: row.detail, stamp: row.stamp, at: row.updated_at }] : []), ...asideOf(row)];

// Keeps a frozen game. A copy that was already picked up or ended isn't taken back.
// replaces: the copies this same game was kept as before, which go. Another game that was waiting is set aside.
// (A page from before this sends none, and its game takes the place of the one before, as it always did.)
// older: this copy is the older of two, so it waits behind the one that's here.
function keep(profileId, game, text, detail, stamp = '', { replaces = null, older = false } = {}) {
  const row = rowOf(profileId, game);
  if (stamp && row && row.gone === stamp) return false;
  const had = listOf(row);
  const rest = (replaces ? had : had.slice(1)).filter(x => x.stamp !== stamp && !(replaces || []).includes(x.stamp));
  const mine = { state: text, detail, stamp, at: Date.now() };
  if (older && rest.length) { mine.at = rest[0].at - 1; rest.splice(1, 0, mine); } else rest.unshift(mine);
  write(profileId, game, rest, row ? row.gone : '');
  return true;
}

// Takes the frozen copy away and says whether there was one. The next one set aside opens after it. With a stamp, only that copy:
// a second ask for the same one, or an ask for one that was replaced, gets a no.
function drop(profileId, game, stamp = '') {
  const row = rowOf(profileId, game);
  const had = listOf(row);
  const gone = stamp ? had.find(x => x.stamp === stamp) : had[0];
  if (!gone) return false;
  write(profileId, game, had.filter(x => x !== gone), gone.stamp);
  return true;
}

// Everything one person has paused, for the home page's Continue row.
function mine(profileId) {
  return db.db.prepare("SELECT game, detail, updated_at FROM paused_games WHERE profile_id = ? AND state != ''").all(String(profileId))
    .filter(r => known(r.game) && !GAMES[r.game].quiet)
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
  const { state, detail, stamp, replaces, older } = req.body || {};
  if (!state || typeof state !== 'object' || Array.isArray(state)) return res.status(400).json({ error: 'That isn\'t a paused game.' });
  if (stamp !== undefined && !(typeof stamp === 'string' && STAMP.test(stamp))) return res.status(400).json({ error: 'That isn\'t a paused game.' });
  if (replaces !== undefined && !(Array.isArray(replaces) && replaces.length <= REPLACES_MAX && replaces.every(s => typeof s === 'string' && STAMP.test(s)))) return res.status(400).json({ error: 'That isn\'t a paused game.' });
  let text;
  // (Something nested thousands deep can't be written out again.)
  try { text = JSON.stringify(state); } catch { return res.status(400).json({ error: 'That isn\'t a paused game.' }); }
  if (Buffer.byteLength(text) > MAX_STATE) return res.status(413).json({ error: 'That game is too big to keep.' });
  // The line the Continue row shows under the game's name: plain text, one short line.
  const line = typeof detail === 'string' ? detail.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, MAX_DETAIL) : '';
  // A copy always has a stamp, so the page can always pick it up; one sent without gets one here.
  res.json({ ok: true, kept: keep(req.profile.id, req.params.game, text, line, stamp || crypto.randomBytes(12).toString('hex'),
    { replaces: replaces || null, older: older === true }) });
});

// ?stamp= names the copy being picked up; without it, whatever is kept goes (a new game, or ending it).
router.delete('/:game', (req, res) => {
  const stamp = typeof req.query.stamp === 'string' && STAMP.test(req.query.stamp) ? req.query.stamp : '';
  if (req.query.stamp !== undefined && !stamp) return res.status(400).json({ error: 'That isn\'t a paused game.' });
  res.json({ ok: true, had: drop(req.profile.id, req.params.game, stamp) });
});

module.exports = { router, GAMES, get, look, keep, drop, mine };
