'use strict';

// Run by unit.test.js in its own process, with NODE_ENV=test and a database of its own (RAMBLER_DB). A clock that
// waits for How to play or the Points chart (Shuffle Scuffle on your own, a Rambler Marathon run): a word ends the
// wait (and a Marathon hint), the clock then carries on from where it was, and once the time left has run out, words
// and hints are refused. Prints a JSON list of [label, passed, extra] rows.

const solo = require('../scuffle/solo');
const marathon = require('../rambler/marathon');

const rows = [];
const ok = (label, passed, extra = '') => rows.push([label, !!passed, String(extra)]);
const refused = fn => { try { fn(); return false; } catch (e) { return e.status === 409; } };

// ---- Shuffle Scuffle on your own ----
{
  const t0 = Date.now();
  const g = solo.start({ mode: 'free', dictionary: 'kids', rounds: 3, seconds: 60 }, t0);
  const r = solo.next(g.gameId, t0).round;
  const S = 60000;
  ok('scuffle hold: the round starts with its 60 seconds', r.endsAt === t0 + S, r.endsAt - t0);
  solo.hold(g.gameId, true, t0 + 1000);
  // Long past the round's end, but the clock was waiting from 1 second in.
  const late = t0 + S + 10000;
  const held = solo.view(g.gameId, late);
  ok('scuffle hold: a waiting round doesn\'t end, however long it waits', held.phase === 'playing' && held.round.held, held.phase);
  let out = null;
  try { out = solo.word(g.gameId, 'zzzz', late); } catch (e) { out = e; }
  ok('scuffle hold: a word ends the wait, and isn\'t refused', out && out.state && out.state.round.held === false, out && out.message);
  ok('scuffle hold: then the clock carries on from where it was (59 seconds left)', out.state && out.state.round.endsAt - late === S - 1000, out.state && out.state.round.endsAt - late);
  const ends = out.state.round.endsAt;
  ok('scuffle hold: once the time left has run out, words are refused', refused(() => solo.word(g.gameId, 'zzzz', ends + solo.GRACE_MS + 1)));
}

// ---- a Shuffle Scuffle daily picked up again (the page was reloaded with the chart open) ----
{
  const db = require('../db');
  const profiles = require('../arcade/profiles');
  db.db.prepare("INSERT OR IGNORE INTO arcade_profiles (id, name, avatar, status) VALUES ('c10cc0ffee000001', 'Wren', 'emoji:🦉', 'approved')").run();
  const r = db.db.prepare("SELECT * FROM arcade_profiles WHERE id = 'c10cc0ffee000001'").get();
  // A signed-in token the way the test suite makes one (TEST_SIGNIN in arcade/profiles.js).
  const profileToken = profiles.tokenFor(r, 'feedc0de0000000000000000');
  const t0 = Date.now();
  const g = solo.start({ mode: 'daily', dictionary: 'kids', profileToken }, t0);
  solo.next(g.gameId, t0);
  solo.hold(g.gameId, true, t0 + 1000);
  const again = solo.start({ mode: 'daily', dictionary: 'kids', profileToken }, t0 + 5000);
  ok('scuffle hold: picking the daily up again is the same game', again.gameId === g.gameId, again.gameId);
  ok('scuffle hold: and it ends the wait, so the round\'s clock runs again', again.round && again.round.held === false && again.phase === 'playing', JSON.stringify(again.round && { held: again.round.held }));
  ok('scuffle hold: with the time it had left when the wait began', again.round.endsAt - (t0 + 5000) === again.seconds * 1000 - 1000, again.round.endsAt - (t0 + 5000));
}

// ---- Rambler Marathon ----
{
  const run = marathon.create({ profile: 'kids', difficulty: 'normal' });
  const s = marathon.get(run.id);
  const now = Date.now();
  // The run started waiting 5 seconds ago with 2 seconds left, so its end is 3 seconds behind us.
  s.heldAt = now - 5000; s.endsAt = now - 3000;
  const word = marathon.submit(run.id, 'zzzz');
  ok('marathon hold: a word ends the wait, and isn\'t refused', s.heldAt === 0 && word && word.over === false, JSON.stringify({ heldAt: s.heldAt, over: word && word.over }));
  const left = s.endsAt - Date.now();
  ok('marathon hold: then the clock carries on from where it was (about 2 seconds left)', left > 1000 && left <= 2000, left);
  s.endsAt = Date.now() - marathon.GRACE_MS - 100;
  ok('marathon hold: once the time left has run out, words are refused', refused(() => marathon.submit(run.id, 'zzzz')));

  const run2 = marathon.create({ profile: 'kids', difficulty: 'normal' });
  const s2 = marathon.get(run2.id);
  s2.heldAt = Date.now() - 5000; s2.endsAt = Date.now() - 3000;
  try { marathon.hint(run2.id); } catch { /* a board with nothing left to show would still end the wait */ }
  ok('marathon hold: a hint ends the wait too', s2.heldAt === 0 && !s2.over && s2.endsAt > Date.now(), JSON.stringify({ heldAt: s2.heldAt, over: s2.over }));
  s2.endsAt = Date.now() - marathon.GRACE_MS - 100;
  ok('marathon hold: once the time left has run out, hints are refused', refused(() => marathon.hint(run2.id)));
}

console.log(JSON.stringify(rows));
process.exit(0);
