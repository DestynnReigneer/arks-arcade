'use strict';

// Run by unit.test.js in its own process with NODE_ENV=test, so loading Tumbler Rumble's routes opens the test
// database. Checks how long the arcade keeps a run: one that hasn't ended may be a paused game, so it's kept
// 30 days (and only the newest of them); one that ended and was never saved goes after a day.
// Prints a JSON list of [label, passed].

const T = require('../tumbler/routes');
const db = require('../db').db;

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();
const made = [];
const add = (label, ago, finished, profile = null) => {
  const id = (label + 'f'.repeat(32)).slice(0, 32);
  db.prepare('DELETE FROM tumbler_runs WHERE id = ?').run(id);
  db.prepare('INSERT INTO tumbler_runs (id, seed, day, profile_id, started_at, finished_at, rules) VALUES (?, 1, ?, ?, ?, ?, ?)')
    .run(id, '2026-01-01', profile, now - ago, finished ? now - ago + 1000 : null, T.RULES_VERSION);
  made.push(id);
  return id;
};
const has = id => !!db.prepare('SELECT id FROM tumbler_runs WHERE id = ?').get(id);
const out = [];

const open2 = add('a0', 2 * DAY, false), open29 = add('a1', 29 * DAY, false), open31 = add('a2', 31 * DAY, false);
const done2 = add('a3', 2 * DAY, true), doneNew = add('a4', 1000, true);
// A run paused for two days and finished a moment ago: started long ago, ended just now, not saved yet.
const late = add('a5', 2 * DAY, false);
db.prepare('UPDATE tumbler_runs SET finished_at = ?, taps = ?, score = 3, level = 1, pins = 3, bullseyes = 0, best_streak = 0 WHERE id = ?').run(now - 500, '[]', late);
T.sweep(now);
out.push(['a run that hasn\'t ended is kept for 30 days, since it may be a paused game', has(open2) && has(open29) && !has(open31)]);
out.push(['a run that ended and was never saved still goes after a day', !has(done2) && has(doneNew)]);
out.push(['30 days is what the page keeps a guest\'s paused game for', T.KEEP_OPEN_MS === 30 * DAY]);
// (It used to go by when the run started, so the next run anyone started erased it before its score was saved.)
let savedLate = false;
try { const r = T.save(late, { name: 'Pat' }); savedLate = r && r.score === 3; } catch { savedLate = false; }
out.push(['a run paused for two days and then finished is still there to save: a day counts from when it ended', has(late) && savedLate]);
db.prepare('DELETE FROM tumbler_scores WHERE run_id = ?').run(late);
db.prepare('UPDATE tumbler_runs SET saved = 0, finished_at = ? WHERE id = ?').run(now - 2 * DAY, late);
T.sweep(now);
out.push(['…and it goes a day after it ended', !has(late)]);
// Only so many are kept: past that, the oldest go first.
const open = db.prepare('SELECT COUNT(*) AS c FROM tumbler_runs WHERE finished_at IS NULL').get().c;
T.sweep(now, open);
const stays = has(open29) && has(open2);
T.sweep(now, open - 1);
out.push(['past the most it keeps, the oldest run that hasn\'t ended goes first', stays && !has(open29) && has(open2)]);
// A guest's run goes before a profile's, however old the profile's is: a flood of guest runs can't push out
// someone's paused game. (These three guests are older than any other run in the test database.)
const hers = add('b0', 28 * DAY, false, 'someone'), flood = [add('b1', 27 * DAY, false), add('b2', 26 * DAY, false), add('b3', 25 * DAY, false)];
const count = () => db.prepare('SELECT COUNT(*) AS c FROM tumbler_runs WHERE finished_at IS NULL').get().c;
T.sweep(now, count() - 3);
out.push(['over the most it keeps, guests\' runs go before a profile\'s older one', has(hers) && flood.every(id => !has(id))]);

for (const id of made) db.prepare('DELETE FROM tumbler_runs WHERE id = ?').run(id);
console.log(JSON.stringify(out));
