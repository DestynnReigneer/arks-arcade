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
const add = (label, ago, finished) => {
  const id = (label + 'f'.repeat(32)).slice(0, 32);
  db.prepare('DELETE FROM tumbler_runs WHERE id = ?').run(id);
  db.prepare('INSERT INTO tumbler_runs (id, seed, day, started_at, finished_at, rules) VALUES (?, 1, ?, ?, ?, ?)')
    .run(id, '2026-01-01', now - ago, finished ? now - ago + 1000 : null, T.RULES_VERSION);
  made.push(id);
  return id;
};
const has = id => !!db.prepare('SELECT id FROM tumbler_runs WHERE id = ?').get(id);
const out = [];

const open2 = add('a0', 2 * DAY, false), open29 = add('a1', 29 * DAY, false), open31 = add('a2', 31 * DAY, false);
const done2 = add('a3', 2 * DAY, true), doneNew = add('a4', 1000, true);
T.sweep(now);
out.push(['a run that hasn\'t ended is kept for 30 days, since it may be a paused game', has(open2) && has(open29) && !has(open31)]);
out.push(['a run that ended and was never saved still goes after a day', !has(done2) && has(doneNew)]);
out.push(['30 days is what the page keeps a guest\'s paused game for', T.KEEP_OPEN_MS === 30 * DAY]);
// Only so many are kept: past that, the oldest go first.
const open = db.prepare('SELECT COUNT(*) AS c FROM tumbler_runs WHERE finished_at IS NULL').get().c;
T.sweep(now, open);
const stays = has(open29) && has(open2);
T.sweep(now, open - 1);
out.push(['past the most it keeps, the oldest run that hasn\'t ended goes first', stays && !has(open29) && has(open2)]);

for (const id of made) db.prepare('DELETE FROM tumbler_runs WHERE id = ?').run(id);
console.log(JSON.stringify(out));
