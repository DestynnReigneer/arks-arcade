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
// anyone after that (a second tab, another device) is told it's gone. The stamps that went
// (picked up, ended, or replaced by a later copy of the same game) are remembered, the last 60 of
// them, so a device that still has one of those copies doesn't get to play it again. A game that's kept
// while it's played goes through many copies, so once one is over its id is remembered in a list of its
// own, the last 200 of them: a device that still has any copy of it is told no then too.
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
  corporun: { label: 'Corpo Run', page: 'corporun.html' },
  bigswing: { label: 'Big Swing', page: 'bigswing.html' },
  launcher: { label: 'ARKS Launcher', page: 'launcher.html' },
  train: { label: 'ARKS Train Station', page: 'train.html' },
  // A Tower Defense Campaign between its levels: how far it got, not a level that's paused. Each of the three is kept
  // by itself. (quiet: it's on the game's own setup screen, not in the Continue row.)
  'towers-campaign1': { label: 'Tower Defense', page: 'towers.html', quiet: true },
  'towers-campaign2': { label: 'Tower Defense', page: 'towers.html', quiet: true },
  'towers-campaign3': { label: 'Tower Defense', page: 'towers.html', quiet: true },
  // (Against the computer, or two players on one device. A game on several devices is a room, chess/rooms.js.)
  // (kept: its own address, so it opens this game and not the room the page was in last.)
  'chess-here': { label: 'Chess', page: 'chess.html?kept=1' }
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
// went: the stamps of the last copies to go, newest first (a list; the version before only knows `gone`).
// A row with nothing in state and nothing aside is only there to remember those.
// aside: the older games, newest first, as [{ state, detail, stamp, at, run, far }].
// run, far: only for a game that stays here while it's played (a Tower Defense Campaign): which one it is, on every
// device, and how far along this copy is. There's never more than one copy of the same one.
// done: the runs that are over (won, lost, ended or started over), newest first, each with the copy that ended it.
for (const col of ["stamp TEXT NOT NULL DEFAULT ''", "gone TEXT NOT NULL DEFAULT ''", "aside TEXT NOT NULL DEFAULT '[]'", "went TEXT NOT NULL DEFAULT '[]'", "run TEXT NOT NULL DEFAULT ''", 'far INTEGER NOT NULL DEFAULT 0', "done TEXT NOT NULL DEFAULT '[]'"]) {
  try { db.db.exec(`ALTER TABLE paused_games ADD COLUMN ${col}`); } catch { /* already there */ }
}

const known = game => typeof game === 'string' && Object.hasOwn(GAMES, game);

const ASIDE_MAX = 3;
// Every time a page is hidden and shown again uses one up, so there's room for a long evening of that.
const WENT_MAX = 60;
const DONE_MAX = 400;   // (two for each game)
const rowOf = (profileId, game) => db.db.prepare('SELECT state, detail, stamp, gone, aside, went, run, far, done, updated_at FROM paused_games WHERE profile_id = ? AND game = ?').get(String(profileId), game);

const texts = json => { try { const v = JSON.parse(json || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string' && x) : []; } catch { return []; } };
const doneOf = row => texts(row && row.done);
// (Each is there twice, as 'run' and as 'run:stamp': the version before only looks for the plain one, so it still knows
// every game that's over if the arcade goes back to it.)
const isRun = run => x => x === run || x.startsWith(`${run}:`);
// The stamps of the copies that went. The version before this one writes only `gone`, so that one counts too.
function wentOf(row) {
  const list = texts(row && row.went);
  return row && row.gone && !list.includes(row.gone) ? [row.gone, ...list] : list;
}
const also = (list, stamps) => [...stamps.filter((x, i) => x && !list.includes(x) && stamps.indexOf(x) === i), ...list].slice(0, WENT_MAX);

// { paused: the game that opens or null, gone: the stamp of the last one picked up or ended, went: all of those it remembers,
//   waiting: how many more open after it }
// (The version before this one can leave a row with nothing on top and games set aside: the first of those opens.)
function look(profileId, game) {
  const row = rowOf(profileId, game);
  if (!row) return { paused: null, gone: '', went: [], waiting: 0 };
  let paused = null;
  const [top, ...rest] = listOf(row);
  if (top) {
    try { paused = { state: JSON.parse(top.state), detail: top.detail, stamp: top.stamp, at: top.at, ...(top.run ? { run: top.run, far: top.far } : {}) }; } catch { paused = null; }
  }
  return { paused, gone: row.gone, went: wentOf(row), waiting: rest.length };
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
function write(profileId, game, list, went, done) {
  const [top, ...rest] = list;
  db.db.prepare(`
    INSERT INTO paused_games (profile_id, game, state, detail, stamp, gone, aside, went, run, far, done, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (profile_id, game) DO UPDATE SET state = excluded.state, detail = excluded.detail, stamp = excluded.stamp, gone = excluded.gone,
      aside = excluded.aside, went = excluded.went, run = excluded.run, far = excluded.far, done = excluded.done, updated_at = excluded.updated_at
  `).run(String(profileId), game, top ? top.state : '', top ? top.detail : '', top ? top.stamp : '', went[0] || '', JSON.stringify(rest.slice(0, ASIDE_MAX)), JSON.stringify(went), top ? top.run || '' : '', top ? top.far || 0 : 0, JSON.stringify(done), top ? top.at : Date.now());
}
const listOf = row => [...(row && row.state ? [{ state: row.state, detail: row.detail, stamp: row.stamp, at: row.updated_at, run: row.run || '', far: row.far || 0 }] : []), ...asideOf(row)];

// Keeps a frozen game. A copy that was already picked up, ended or replaced isn't taken back.
// replaces: the copies this same game was kept as before, which go. Another game that was waiting is set aside.
// (A page from before this sends none, and its game takes the place of the one before, as it always did.)
// older: this copy is the older of two, so it waits behind the one that's here.
// run, far: the page is playing on from the copy it names in replaces, and that copy stayed here meanwhile (a Tower
// Defense Campaign). Once another device has played on from it, this one is only kept when it's further along, and
// then it takes that one's place. One that was ended or started over isn't taken back. So one game can't become two.
function keep(profileId, game, text, detail, stamp = '', { replaces = null, older = false, run = '', far = 0 } = {}) {
  const row = rowOf(profileId, game), went = wentOf(row), done = doneOf(row);
  if (stamp && went.includes(stamp)) return false;
  if (run && done.some(isRun(run))) return false;
  const had = listOf(row);
  // (It got here before, and the page never heard so.)
  if (run && had.some(x => x.stamp === stamp)) return true;
  const same = run ? had.filter(x => x.run === run) : [];
  if (run && !had.some(x => (replaces || []).includes(x.stamp))) {
    if (same.some(x => x.far >= far)) return false;
    if (!same.length && (replaces || []).some(x => went.includes(x))) return false;
    if (same.length) older = false;
  }
  const rest = (replaces ? had : had.slice(1)).filter(x => x.stamp !== stamp && !(replaces || []).includes(x.stamp) && !same.includes(x));
  const mine = { state: text, detail, stamp, at: Date.now(), run, far };
  if (older && rest.length) { mine.at = rest[0].at - 1; rest.splice(1, 0, mine); } else rest.unshift(mine);
  const before = replaces || (had[0] ? [had[0].stamp] : []);
  write(profileId, game, rest, also(went, [...before, ...same.map(x => x.stamp)].filter(x => x !== stamp)), done);
  return true;
}

// Takes the frozen copy away and says whether there was one. The next one set aside opens after it. With a stamp, only that copy:
// a second ask for the same one, or an ask for one that was replaced, gets a no.
function drop(profileId, game, stamp = '') {
  const row = rowOf(profileId, game);
  const had = listOf(row);
  const it = stamp ? had.find(x => x.stamp === stamp) : had[0];
  if (!it) return false;
  // (The newest to go is first: it's the one the version before this reads.)
  const went = [it.stamp, ...wentOf(row).filter(x => x !== it.stamp)].slice(0, WENT_MAX);
  const done = it.run ? [it.run, `${it.run}:${it.stamp}`, ...doneOf(row).filter(x => !isRun(it.run)(x))].slice(0, DONE_MAX) : doneOf(row);
  write(profileId, game, had.filter(x => x !== it), went, done);
  return true;
}
// Did this copy go already (picked up, ended or replaced)? Not the same as one the arcade never got.
// (run: the game it's a copy of, when that one is kept while it's played. Once that's over, so is every copy of it.)
function isGone(profileId, game, stamp, run = '') {
  const row = rowOf(profileId, game);
  return !!stamp && (wentOf(row).includes(stamp) || (!!run && doneOf(row).some(isRun(run))));
}
// A page that closes the moment its game is won sends the score before it hears whether the game was still its own, so
// the score brings the page's copies along and this decides both at once: the copy goes, and the score counts only if
// nobody else went on with the game. (The page's own word that it's over can have got here first.)
function endedBy(profileId, game, stamps, run) {
  const row = rowOf(profileId, game), it = listOf(row).find(x => stamps.includes(x.stamp));
  if (it) return drop(profileId, game, it.stamp);
  const was = doneOf(row).filter(isRun(run));
  if (was.length) return stamps.some(s => was.includes(`${run}:${s}`));
  return !listOf(row).some(x => x.run === run) && !wentOf(row).includes(stamps[0]);
}
const areStamps = v => Array.isArray(v) && v.length > 0 && v.length <= REPLACES_MAX + 1 && v.every(s => typeof s === 'string' && STAMP.test(s));
const isKept = v => !!v && typeof v === 'object' && areStamps(v.stamps) && typeof v.run === 'string' && STAMP.test(v.run);

// Everything one person has paused, for the home page's Continue row.
function mine(profileId) {
  return db.db.prepare("SELECT game, state, detail, stamp, aside, run, far, updated_at FROM paused_games WHERE profile_id = ? AND (state != '' OR aside != '[]')").all(String(profileId))
    .filter(r => known(r.game) && !GAMES[r.game].quiet && listOf(r).length)
    .map(r => ({ game: r.game, label: GAMES[r.game].label, page: GAMES[r.game].page, detail: listOf(r)[0].detail, updatedAt: listOf(r)[0].at }));
}

const router = express.Router();
// (The browser tests are every device in one house at once.)
const limit = rateLimit({
  windowMs: 10 * 60 * 1000, limit: process.env.NODE_ENV === 'test' ? 6000 : 600, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many tries, wait a few minutes, then try again.' }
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
  const { state, detail, stamp, replaces, older, run, far } = req.body || {};
  if (!state || typeof state !== 'object' || Array.isArray(state)) return res.status(400).json({ error: 'That isn\'t a paused game.' });
  if (stamp !== undefined && !(typeof stamp === 'string' && STAMP.test(stamp))) return res.status(400).json({ error: 'That isn\'t a paused game.' });
  if (replaces !== undefined && !(Array.isArray(replaces) && replaces.length <= REPLACES_MAX && replaces.every(s => typeof s === 'string' && STAMP.test(s)))) return res.status(400).json({ error: 'That isn\'t a paused game.' });
  if (run !== undefined && !(typeof run === 'string' && STAMP.test(run) && Number.isInteger(far) && far >= 0 && far < 1000)) return res.status(400).json({ error: 'That isn\'t a paused game.' });
  let text;
  // (Something nested thousands deep can't be written out again.)
  try { text = JSON.stringify(state); } catch { return res.status(400).json({ error: 'That isn\'t a paused game.' }); }
  if (Buffer.byteLength(text) > MAX_STATE) return res.status(413).json({ error: 'That game is too big to keep.' });
  // The line the Continue row shows under the game's name: plain text, one short line.
  const line = typeof detail === 'string' ? detail.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, MAX_DETAIL) : '';
  // A copy always has a stamp, so the page can always pick it up; one sent without gets one here.
  res.json({ ok: true, kept: keep(req.profile.id, req.params.game, text, line, stamp || crypto.randomBytes(12).toString('hex'),
    { replaces: replaces || null, older: older === true, run: run || '', far: run ? far : 0 }) });
});

// ?stamp= names the copy being picked up, and &run= the game it's a copy of, when that has an id. Without a stamp,
// whatever is kept goes (a new game, or ending it).
router.delete('/:game', (req, res) => {
  const stamp = typeof req.query.stamp === 'string' && STAMP.test(req.query.stamp) ? req.query.stamp : '';
  if (req.query.stamp !== undefined && !stamp) return res.status(400).json({ error: 'That isn\'t a paused game.' });
  // gone: it was here, and someone got to it first. (Neither had nor gone: the arcade never got this copy.)
  const run = typeof req.query.run === 'string' && STAMP.test(req.query.run) ? req.query.run : '';
  const gone = isGone(req.profile.id, req.params.game, stamp, run);
  res.json({ ok: true, had: drop(req.profile.id, req.params.game, stamp), gone });
});

module.exports = { STAMP, router, GAMES, get, look, keep, drop, mine, endedBy, isKept };
