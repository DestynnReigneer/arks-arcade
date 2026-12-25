'use strict';

// Run by unit.test.js in its own process, with NODE_ENV=test and a database of its own (RAMBLER_DB). Every game that
// tells the sign-in service about a new 1st place has to say who took it and who had it until then, so each one saves
// the same round of scores here: a first one, a better one, a tie, a worse one, beating yourself, and a guest.
// (Wordless saves in server.js, so it's in announce.test.js.) Prints a JSON list of [label, passed, extra] rows.

const db = require('../db');
const sql = db.db;
const comm = require('../arcade/comm');
const profiles = require('../arcade/profiles');
const scores = require('../arcade/scores');
const sudoku = require('../sudoku/routes');
const clueless = require('../clueless/routes');
const tumbler = require('../tumbler/routes');
const scuffle = require('../scuffle/solo');
const boards = require('../rambler/boards');

const rows = [];
const ok = (label, passed, extra = '') => rows.push([label, !!passed, typeof extra === 'string' ? extra : JSON.stringify(extra)]);
const sent = [];
comm.setTrophyNotifier(t => { sent.push(t); });

const person = (id, name) => {
  sql.prepare("INSERT OR IGNORE INTO arcade_profiles (id, name, avatar, status) VALUES (?, ?, 'emoji:🦉', 'approved')").run(id, name);
  const r = sql.prepare('SELECT * FROM arcade_profiles WHERE id = ?').get(id);
  profiles.syncRambler(r);
  return { id, name, token: profiles.tokenFor(r, 'feedc0de0000000000000000') };
};
const ana = person('f1257000000000a1', 'Ana'), ben = person('f1257000000000b2', 'Ben');
const guest = { id: null, name: 'Guest 7', token: null };
const as = p => (p.token ? { profileToken: p.token } : { name: p.name, guestId: 'guest7guest7guest7' });
let n = 0;
const id = () => (++n).toString(16).padStart(32, '0');
// The daily games keep one score a day for each person, so every try here is on a day of its own.
const day = () => `2025-01-${String(++n % 28 + 1).padStart(2, '0')}`;

// Each game: save a score as someone. Points go up; the two puzzles and the races are times, so there the score is taken from a big one.
const puzzle = (game, table, level) => (p, points) => {
  const run = id();
  sql.prepare(`INSERT INTO ${table} (id, day, level, profile_id, started_at, finished_at, time_ms) VALUES (?, ?, ?, ?, 0, 1, ?)`).run(run, `20${String(n).padStart(2, '0')}-01-01`, level, p.id, 900000 - points * 1000);
  return game.save(run, as(p));
};
const games = [
  ['Snake', 'Classic', (p, points) => scores.save('snake', { ...as(p), score: points, board: 'classic' }), v => `${v} points`],
  ['ARKS Racer', 'Star Road', (p, points) => scores.save('racer', { ...as(p), score: 80000 - points * 10, board: 'star' }), null],
  ['Sudoku', 'Easy', puzzle(sudoku, 'sudoku_runs', 'easy'), null],
  ['Clueless Crosswords', null, puzzle(clueless, 'clueless_runs', 'mini'), null],
  ['Tumbler Rumble', undefined, (p, points) => {
    const run = id();
    sql.prepare('INSERT INTO tumbler_runs (id, seed, day, profile_id, started_at, finished_at, score, level, pins, best_streak, rules) VALUES (?, 1, ?, ?, 0, 1, ?, 1, ?, 1, ?)').run(run, day(), p.id, points, points, tumbler.RULES_VERSION);
    return tumbler.save(run, as(p));
  }, v => `${v} locks`],
  ['Shuffle Scuffle', 'family words, all time', (p, points) => {
    const g = { id: id(), mode: 'daily', day: `20${String(n).padStart(2, '0')}-01-01`, dictionary: 'kids', seconds: 60, rounds: [], index: -1, current: null, played: [], total: points, finished: true, saved: false, profileId: p.id, touched: Date.now() };
    scuffle._games.set(g.id, g);
    return scuffle.save(g.id, as(p));
  }, v => `${v} points`]
];

function round(label, board, save, shown) {
  const last = () => sent[sent.length - 1];
  const play = (p, points) => { const before = sent.length; save(p, points); return sent.length - before; };
  const now = () => sent.slice(-3);
  ok(`${label}: the first score ever takes it from nobody`, play(ana, 10) === 1 && last().profileId === ana.id && !last().lost && last().game === label, now());
  if (board) ok(`${label}: and says which leaderboard`, last().board === board, last().board);
  if (shown) ok(`${label}: with the score in words`, last().score === shown(10), last().score);
  ok(`${label}: a worse score takes nothing`, play(ben, 9) === 0);
  ok(`${label}: the same score takes nothing either`, play(ben, 10) === 0, now());
  ok(`${label}: a better one says who took it and who lost it`, play(ben, 20) === 1 && last().profileId === ben.id && last().lost === ana.id, now());
  ok(`${label}: a guest has no id, and whoever they beat still lost it`, play(guest, 30) === 1 && !last().profileId && last().name === 'Guest 7' && last().lost === ben.id, now());
  ok(`${label}: beating a guest loses nobody anything`, play(ana, 40) === 1 && last().profileId === ana.id && !last().lost, now());
  // (The sign-in service is only told about somebody else: arcade/push.js leaves out your own id.)
  ok(`${label}: beating your own score is yours from yourself`, play(ana, 50) === 1 && last().profileId === ana.id && (!last().lost || last().lost === ana.id), now());
}

(async () => {
  for (const [label, board, save, shown] of games) {
    try { round(label, board, save, shown); } catch (e) { ok(`${label}: the round of scores ran to the end`, false, e.stack); }
  }

  // Rambler saves over the web, from the round the server scored.
  {
    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/r', require('../rambler/routes'));
    const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const play = async (p, points, size = 4) => {
      const before = sent.length;
      const b = boards.stash({ board: ['A'], cols: size, rows: size, profile: 'kids' });
      b.result = { size, profile: 'kids', results: [{ playerId: 'p0', name: 'x', score: points, wordCount: 1 }] };
      const res = await fetch(`http://127.0.0.1:${server.address().port}/r/leaderboard`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(p.token ? { 'X-Profile-Token': p.token } : {}) },
        body: JSON.stringify({ boardId: b.id, playerId: 'p0', mode: 'solo', profileId: p.id, name: p.name }) });
      if (res.status >= 400) throw new Error(`${res.status} ${await res.text()}`);
      return sent.length - before;
    };
    const last = () => sent[sent.length - 1];
    try {
      ok('Rambler: one point is "1 point", and it says who took it', await play(ana, 1) === 1 && last().score === '1 point' && last().profileId === ana.id && !last().lost, last());
      ok('Rambler: a tie takes nothing', await play(ben, 1) === 0);
      ok('Rambler: a better score says who took it and who lost it', await play(ben, 20) === 1 && last().profileId === ben.id && last().lost === ana.id && last().board === '4x4 Classic', last());
      ok('Rambler: each leaderboard has a 1st place of its own', await play(ana, 5, 5) === 1 && !last().lost && last().board === '5x5 Big', last());
      ok('Rambler: a guest has no id, and whoever they beat still lost it', await play(guest, 30) === 1 && !last().profileId && last().name === 'Guest 7' && last().lost === ben.id, last());
    } catch (e) { ok('Rambler: the round of scores ran to the end', false, e.stack); }
    server.close();
  }

  // Tower Defense's Campaign keeps one score going up as it's played.
  {
    const save = (p, points, run) => scores.save('towers', { ...as(p), score: points, board: 'campaign', ...(run ? { run: { id: run.id, key: run.runKey } } : {}) });
    const count = fn => { const before = sent.length; fn(); return sent.length - before; };
    const last = () => sent[sent.length - 1];
    const mine = save(ben, 50);
    save(ana, 100);
    ok('Campaign: catching up with 1st place takes nothing', count(() => save(ben, 100, mine)) === 0, last());
    ok('Campaign: going past it says who lost it', count(() => save(ben, 110, mine)) === 1 && last().profileId === ben.id && last().lost === ana.id, last());
    ok('Campaign: and only once, however far it goes on', count(() => { save(ben, 120, mine); save(ben, 900, mine); }) === 0, last());
  }

  // The home page's posts, and the ones saved in the old words.
  comm.post({ kind: 'highscore', title: 'Ana took #1 on Snake', game: 'snake' });
  comm.post({ kind: 'announcement', title: 'Who took #1 on Friday?' });
  const titles = comm.listPosts(100).map(p => p.title);
  ok('posts say "took 1st place on", older ones too', titles.includes('Ana took 1st place on Snake') && titles.some(t => /^Ben took 1st place on Rambler/.test(t)), titles);
  ok('…and the admin\'s own words stay as they were', titles.includes('Who took #1 on Friday?'), titles);

  ok('nobody hears about the adult leaderboards', (() => {
    const before = sent.length;
    scores.save('trivia', { ...as(ana), score: 100, board: 'adult' });
    scores.save('trivia', { ...as(ben), score: 200, board: 'adult' });
    return sent.length === before;
  })());
  ok('a score of 1 is "1 point"', (() => { scores.save('chess', { ...as(ana), score: 1, board: 'hard' }); return sent[sent.length - 1].score === '1 point'; })(), sent[sent.length - 1]);
  ok('and big ones have a comma', comm.many(1200, 'point') === '1,200 points' && comm.many(1, 'lock') === '1 lock');

  console.log(JSON.stringify(rows));
  process.exit(0);
})();
