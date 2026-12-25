'use strict';

// Shuffle Scuffle on your own: the two daily sets (family and unfiltered)
// and free play.
//
// The server keeps the game. Starting one hands the page a long random game
// id; each round's clock starts on the server when the round does, every
// word is checked here, and the points are added up here. The browser never
// sends a score or a time, and it only sees a round's words once the round is
// over. A game lives in memory, and it's also written down as it changes
// (arcade/room-store.js) and read back when the arcade starts, so a restart
// or a power cut in the middle of a round ends nobody's game. The round gets
// the time it had left when it was last written down.

const crypto = require('node:crypto');
const db = require('../db');
const comm = require('../arcade/comm');
const { today } = require('../rambler/progress');
const game = require('./game');

const GRACE_MS = 1500;               // a word sent as the clock runs out still counts
const KEEP_MS = 3 * 60 * 60 * 1000;  // unfinished games are forgotten after this
const MAX_GAMES = 5000;
const MAX_WORDS = 300;
const { boardWho } = require('../arcade/board-who');
const { firstPlace } = require('../arcade/trophies');
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

db.db.exec(`
  CREATE TABLE IF NOT EXISTS scuffle_scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    who TEXT NOT NULL,
    initials TEXT NOT NULL,
    profile_id TEXT,
    profile_name TEXT,
    profile_avatar TEXT,
    dictionary TEXT NOT NULL DEFAULT 'kids',
    score INTEGER NOT NULL,
    words INTEGER NOT NULL DEFAULT 0,
    full_words INTEGER NOT NULL DEFAULT 0,
    best_word TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (day, dictionary, who)
  );
  CREATE TABLE IF NOT EXISTS scuffle_daily_plays (
    day TEXT NOT NULL,
    dictionary TEXT NOT NULL DEFAULT 'kids',
    profile_id TEXT NOT NULL,
    game_id TEXT NOT NULL,
    PRIMARY KEY (day, dictionary, profile_id)
  );
`);

// Before 2026-11-02 there was one daily for both lists, so a player had one
// score a day (UNIQUE (day, who)) and one play a day. Now the family and the
// unfiltered daily are separate, each with its own board. SQLite can't change
// a UNIQUE or a key in place, so the old tables are copied into new ones
// (same ids, so a removed score can still be put back). Old plays were all on
// the family letters.
function migrate() {
  const sqlOf = name => (db.db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) || {}).sql || '';
  if (/UNIQUE\s*\(\s*day\s*,\s*who\s*\)/i.test(sqlOf('scuffle_scores'))) {
    db.db.exec(`
      BEGIN;
      CREATE TABLE scuffle_scores_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        day TEXT NOT NULL,
        who TEXT NOT NULL,
        initials TEXT NOT NULL,
        profile_id TEXT,
        profile_name TEXT,
        profile_avatar TEXT,
        dictionary TEXT NOT NULL DEFAULT 'kids',
        score INTEGER NOT NULL,
        words INTEGER NOT NULL DEFAULT 0,
        full_words INTEGER NOT NULL DEFAULT 0,
        best_word TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (day, dictionary, who)
      );
      INSERT INTO scuffle_scores_new (id, day, who, initials, profile_id, profile_name, profile_avatar, dictionary, score, words, full_words, best_word, created_at)
        SELECT id, day, who, initials, profile_id, profile_name, profile_avatar, dictionary, score, words, full_words, best_word, created_at FROM scuffle_scores;
      DROP TABLE scuffle_scores;
      ALTER TABLE scuffle_scores_new RENAME TO scuffle_scores;
      COMMIT;
    `);
  }
  if (!db.db.prepare('PRAGMA table_info(scuffle_daily_plays)').all().some(c => c.name === 'dictionary')) {
    db.db.exec(`
      BEGIN;
      CREATE TABLE scuffle_daily_plays_new (
        day TEXT NOT NULL,
        dictionary TEXT NOT NULL DEFAULT 'kids',
        profile_id TEXT NOT NULL,
        game_id TEXT NOT NULL,
        PRIMARY KEY (day, dictionary, profile_id)
      );
      INSERT INTO scuffle_daily_plays_new (day, dictionary, profile_id, game_id) SELECT day, 'kids', profile_id, game_id FROM scuffle_daily_plays;
      DROP TABLE scuffle_daily_plays;
      ALTER TABLE scuffle_daily_plays_new RENAME TO scuffle_daily_plays;
      COMMIT;
    `);
  }
  db.db.exec(`
    CREATE INDEX IF NOT EXISTS scuffle_scores_day ON scuffle_scores (dictionary, day, score);
    CREATE INDEX IF NOT EXISTS scuffle_scores_all ON scuffle_scores (dictionary, score);
  `);
}
migrate();

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const profiles = () => require('../arcade/profiles');
const games = new Map();
const store = require('../arcade/room-store')('scuffle-solo');

// ---- kept between restarts ---------------------------------------------------------
// A game as plain data. Each round's found words are a Map, written as a list.
const pack = g => ({ ...g, current: undefined, played: g.played.map(r => ({ ...r, found: [...r.found] })) });
const keep = g => { if (games.has(g.id)) store.saveSoon(g.id, () => pack(g)); };
const drop = id => { games.delete(id); store.remove(id); };

// Brings the games back when the arcade starts. A round that was going gets the
// time it had left when it was last written down: the clock stood still while
// the arcade was away. A row that isn't a game is left out and removed
// (room-store.js). -> how many came back.
function restore(now = Date.now()) {
  return store.restoreEach(({ code, data, savedAt }) => {
    const good = /^[0-9a-f]{32}$/.test(code) && data.id === code && !games.has(code) && ['daily', 'free'].includes(data.mode) &&
      Array.isArray(data.rounds) && data.rounds.length > 0 && data.rounds.every(d => d && d.letters && Array.isArray(d.words)) &&
      Number.isInteger(data.index) && data.index >= -1 && data.index < data.rounds.length &&
      Array.isArray(data.played) && data.played.length === data.index + 1;
    const touched = Number(data.touched) || savedAt;
    if (!good || now - touched > KEEP_MS) return false;
    const g = {
      id: code, mode: data.mode, day: String(data.day), dictionary: game.profileOf(data.dictionary), seconds: Number(data.seconds) || game.DAILY.seconds,
      rounds: data.rounds, index: data.index, current: null,
      played: data.played.map(r => ({
        startedAt: Number(r.startedAt) || 0, endsAt: Number(r.endsAt) || 0, score: Number(r.score) || 0, ended: !!r.ended,
        found: new Map((Array.isArray(r.found) ? r.found : []).map(([word, points]) => [String(word), Number(points) || 0]))
      })),
      total: Number(data.total) || 0, finished: !!data.finished, saved: !!data.saved, profileId: data.profileId || null, touched
    };
    g.current = g.index >= 0 ? g.played[g.index] : null;
    if (g.current && !g.current.ended) g.current.endsAt = now + Math.min(g.seconds * 1000, Math.max(1000, g.current.endsAt - savedAt));
    games.set(code, g);
    return true;
  });
}

function sweep(now = Date.now()) {
  for (const [id, g] of games) if (now - g.touched > KEEP_MS) drop(id);
  db.db.prepare('DELETE FROM scuffle_daily_plays WHERE day < ?').run(today(new Date(now - 2 * 24 * 3600 * 1000)));
}
const sweeper = setInterval(sweep, 10 * 60 * 1000);
if (typeof sweeper.unref === 'function') sweeper.unref();

function need(id) {
  const g = games.get(String(id || ''));
  if (!g) throw fail('That game has ended. Start a new one from the menu.', 404);
  g.touched = Date.now();
  return g;
}

// Ends the round if its time is up. Called before anything reads a game, so
// there's no timer to keep for each one.
function settle(g, now = Date.now()) {
  const r = g.current;
  if (r && !r.ended && (r.heldAt || now) > r.endsAt + GRACE_MS) endRound(g);
}

function endRound(g) {
  const r = g.current;
  if (!r || r.ended) return;
  r.ended = true;
  g.total += r.score;
  if (g.index === g.rounds.length - 1) g.finished = true;
  keep(g);
}

function view(g, now = Date.now()) {
  settle(g, now);
  const r = g.current;
  const def = r ? g.rounds[g.index] : null;
  const phase = !r ? 'ready' : g.finished ? 'over' : r.ended ? 'reveal' : 'playing';
  return {
    gameId: g.id, mode: g.mode, day: g.day, dictionary: g.dictionary, seconds: g.seconds,
    totalRounds: g.rounds.length, index: g.index, phase, total: g.total, saved: g.saved,
    serverNow: now,
    round: r ? {
      letters: def.letters, length: def.letters.length, wordCount: def.words.length,
      endsAt: r.endsAt, score: r.score, held: !!r.heldAt,
      found: [...r.found].map(([word, points]) => ({ word, points })),
      gotFull: [...r.found.keys()].some(w => w.length === def.letters.length)
    } : null,
    // Only once the round is over: the full word and everything that was there.
    reveal: r && r.ended ? { word: def.word, full: def.full, words: def.words } : null,
    // How each finished round went, for the end screen.
    past: g.played.filter(x => x.ended).map((x, i) => summary(g, i))
  };
}

function start({ mode, dictionary, rounds, seconds, profileToken }, now = Date.now()) {
  if (games.size >= MAX_GAMES) sweep(now);
  if (games.size >= MAX_GAMES) throw fail('The arcade is very busy right now. Try again in a minute.', 503);
  const daily = mode === 'daily';
  const dict = game.profileOf(dictionary);
  const day = today(new Date(now));
  const profile = profileToken ? profiles().verify(profileToken) : null;
  if (daily && profile) {
    // A profile gets one go at each of the day's sets: the letters are the
    // same all day, so a second go would always score better.
    const had = db.db.prepare('SELECT game_id FROM scuffle_daily_plays WHERE day = ? AND dictionary = ? AND profile_id = ?').get(day, dict, profile.id);
    if (had) {
      const g = games.get(had.game_id);
      // Picked up again: a clock left waiting (the page closed with the chart open) carries on.
      if (g) { g.touched = now; return hold(g.id, false, now); }
      throw fail(`You've already played today's ${LIST_NAME[dict]} daily. Come back tomorrow for a new one; free play is open any time.`, 409);
    }
  }
  const g = {
    id: crypto.randomBytes(16).toString('hex'),
    mode: daily ? 'daily' : 'free', day, dictionary: dict,
    seconds: daily ? game.DAILY.seconds : game.secondsOf(seconds),
    rounds: daily ? game.dailyRounds(day, dict) : game.makeRounds({ count: game.roundsOf(rounds), profile: dict }),
    index: -1, current: null, played: [], total: 0, finished: false, saved: false,
    profileId: profile ? profile.id : null, touched: now
  };
  games.set(g.id, g);
  // Written at once: a daily is the one go a profile gets, so it has to be there to come back to.
  store.saveNow(g.id, pack(g));
  if (daily && profile) db.db.prepare('INSERT INTO scuffle_daily_plays (day, dictionary, profile_id, game_id) VALUES (?, ?, ?, ?)').run(day, dict, profile.id, g.id);
  return view(g, now);
}

const LIST_NAME = { kids: 'family', adult: 'unfiltered' };

// Which of today's dailies a profile has finished, so the page can fade them.
// 'done' once the game is over (or gone from memory, or on the board),
// 'playing' while a started one can still be carried on, 'open' otherwise.
// Guests have no profile, so their page keeps track on the device instead.
function dailyStatus({ profileToken } = {}, now = Date.now()) {
  const day = today(new Date(now));
  const out = { day, kids: 'open', adult: 'open' };
  const profile = profileToken ? profiles().verify(profileToken) : null;
  if (!profile) return out;
  for (const dict of ['kids', 'adult']) {
    const had = db.db.prepare('SELECT game_id FROM scuffle_daily_plays WHERE day = ? AND dictionary = ? AND profile_id = ?').get(day, dict, profile.id);
    const saved = db.db.prepare('SELECT 1 FROM scuffle_scores WHERE day = ? AND dictionary = ? AND who = ?').get(day, dict, `p:${profile.id}`);
    if (saved) { out[dict] = 'done'; continue; }
    if (!had) continue;
    const g = games.get(had.game_id);
    if (g) settle(g, now);
    out[dict] = g && !g.finished ? 'playing' : 'done';
  }
  return out;
}

// Starts the next round; its clock starts now, on the server.
function next(id, now = Date.now()) {
  const g = need(id);
  settle(g, now);
  if (g.finished) throw fail('That was the last round.', 409);
  if (g.current && !g.current.ended) return view(g, now);
  g.index++;
  g.current = { startedAt: now, endsAt: now + g.seconds * 1000, found: new Map(), score: 0, ended: false };
  g.played.push(g.current);
  keep(g);
  return view(g, now);
}

function summary(g, i) {
  const def = g.rounds[i], r = g.played[i];
  return { letters: def.letters, word: def.word, full: def.full, score: r.score, found: r.found.size, words: def.words.length };
}

function word(id, raw, now = Date.now()) {
  // A word ends the wait: the clock carries on from where it was, even if the page's own release never arrived.
  hold(id, false, now);
  const g = need(id);
  settle(g, now);
  const r = g.current;
  if (!r || r.ended) throw fail('Time\'s up for this round.', 409);
  if (r.found.size >= MAX_WORDS) throw fail('That\'s every word this round can hold.', 409);
  const def = g.rounds[g.index];
  const verdict = game.checkWord(def, raw, r.found);
  if (verdict.ok) {
    verdict.points = game.pointsFor(verdict.word, def.letters.length);
    r.found.set(verdict.word, verdict.points);
    r.score += verdict.points;
    keep(g);
    // Every word found: no reason to make them watch the clock.
    if (r.found.size === def.words.length) endRound(g);
  }
  return { ...verdict, state: view(g, now) };
}

// The round's clock waits while the page has How to play or the Points chart over the game, and carries on from
// where it was when they close: the time they were open is added to the round's end. A word, or picking the daily
// up again, ends the wait too.
function hold(id, on, now = Date.now()) {
  const g = need(id);
  settle(g, now);
  const r = g.current;
  if (r && !r.ended) {
    if (on && !r.heldAt) r.heldAt = now;
    else if (!on && r.heldAt) { r.endsAt += Math.max(0, now - r.heldAt); r.heldAt = 0; keep(g); }
  }
  return view(g, now);
}

function stop(id, now = Date.now()) {
  const g = need(id);
  settle(g, now);
  endRound(g);
  return view(g, now);
}

// ---- the daily board ----------------------------------------------------------------


function save(id, { initials, name, avatar, profileToken, playedBy, guestId }) {
  const g = need(id);
  settle(g);
  if (g.mode !== 'daily') throw fail('Only the daily set goes on the board.', 400);
  if (!g.finished) throw fail('Finish every round first.', 409);
  if (g.saved) throw fail('This score is already on the board.', 409);
  // Signed in, the profile; a guest, their name; a TV, the person picked on its end card.
  const as = boardWho({ profileToken, name, avatar, initials, playedBy, guestId });
  const { profile } = as;
  const ini = as.initials;
  const who = as.key;
  if (db.db.prepare('SELECT 1 FROM scuffle_scores WHERE day = ? AND dictionary = ? AND who = ?').get(g.day, g.dictionary, who)) {
    throw fail(`You already have a score on today's ${LIST_NAME[g.dictionary]} board. Only your first go counts, because the letters stay the same all day.`, 409);
  }
  // Counted from what the server recorded for each round.
  let words = 0, fulls = 0, best = '';
  g.played.forEach((r, i) => {
    const length = g.rounds[i].letters.length;
    for (const w of r.found.keys()) {
      words++;
      if (w.length === length) fulls++;
      if (w.length > best.length) best = w;
    }
  });
  const first = firstPlace('scuffle', g.dictionary);
  const info = db.db.prepare(`INSERT INTO scuffle_scores (day, who, initials, profile_id, profile_name, profile_avatar, dictionary, score, words, full_words, best_word)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(g.day, who, ini, profile ? profile.id : null, as.name,
    as.avatar, g.dictionary, g.total, words, fulls, best || null);
  g.saved = true;
  const scoreId = Number(info.lastInsertRowid);
  const dayRank = db.db.prepare('SELECT COUNT(*) AS c FROM scuffle_scores WHERE day = ? AND dictionary = ? AND (score > ? OR (score = ? AND id < ?))')
    .get(g.day, g.dictionary, g.total, g.total, scoreId).c + 1;
  const allRank = db.db.prepare('SELECT COUNT(*) AS c FROM scuffle_scores WHERE dictionary = ? AND (score > ? OR (score = ? AND id < ?))')
    .get(g.dictionary, g.total, g.total, scoreId).c + 1;
  if (allRank === 1 && g.total > 0) {
    const shout = profile ? (profiles().boardName(profile.id) || {}).label || profile.name : as.name || ini;
    comm.safePost({
      trophy: { game: 'Shuffle Scuffle', profileId: profile ? profile.id : null, name: shout, score: comm.many(g.total, 'point'), board: `${LIST_NAME[g.dictionary]} words, all time`, lost: first && first.profileId, url: '/scuffle.html' },
      kind: 'highscore', emoji: '🔀', game: 'scuffle',
      title: `${shout} set the best Shuffle Scuffle ${LIST_NAME[g.dictionary]} daily score ever`,
      body: `${shout} scored ${g.total.toLocaleString('en-US')} on the ${LIST_NAME[g.dictionary]} daily set, the highest anyone has managed. Today's letters are waiting if you want a go.`
    });
  }
  keep(g);
  return { id: scoreId, dayRank, allRank, score: g.total };
}

// Each daily has its own board. Anyone can look at the unfiltered board, so
// a best word that isn't on the kids list is left off; the score still counts.
// (Scores from before the two dailies are on the board of the list they were
// played with.)
const dictionary = require('../rambler/dictionary');
function board({ scope = 'day', day, limit = 20, dictionary: list }) {
  const cap = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const dict = game.profileOf(list);
  const rows = scope === 'all'
    ? db.db.prepare('SELECT * FROM scuffle_scores WHERE dictionary = ? ORDER BY score DESC, id ASC LIMIT ?').all(dict, cap)
    : db.db.prepare('SELECT * FROM scuffle_scores WHERE dictionary = ? AND day = ? ORDER BY score DESC, id ASC LIMIT ?')
      .all(dict, DAY_RE.test(String(day || '')) ? day : today(), cap);
  return rows.map(r => {
    const now = r.profile_id ? profiles().boardName(r.profile_id) : null;
    return {
      id: r.id, day: r.day, initials: r.initials, score: r.score, words: r.words, fullWords: r.full_words,
      bestWord: r.best_word && dictionary.isWord(r.best_word, 'kids') ? r.best_word : '',
      dictionary: r.dictionary,
      profileName: now ? now.label : r.profile_name || null, profileAvatar: now ? now.avatar : r.profile_avatar || null
    };
  });
}

const cameBack = restore();
if (cameBack) console.log(`Shuffle Scuffle picked ${cameBack} solo game${cameBack === 1 ? '' : 's'} back up.`);

module.exports = { start, next, word, hold, stop, save, board, dailyStatus, view: id => view(need(id)), GRACE_MS, _games: games };
