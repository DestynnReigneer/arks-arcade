'use strict';

// Run by unit.test.js in its own process with NODE_ENV=test, so loading the module opens the test database.
// What going back a version and forward again leaves behind in the paused games: the version before knows one
// game a person and the last stamp that went, and none of the games set aside or the list of stamps.
// Prints a JSON list of [label, passed].

const db = require('../db').db;
const P = require('../arcade/paused');

const who = 'versions-check', other = 'versions-check-2', game = 'snake';
const clean = () => db.prepare('DELETE FROM paused_games WHERE profile_id IN (?, ?)').run(who, other);
clean();
const out = [];
const keep = (stamp, n, more = {}) => P.keep(who, game, JSON.stringify({ v: 1, n }), `Game ${n}`, stamp, { replaces: [], ...more });
const top = () => { const { paused } = P.look(who, game); return paused && paused.stamp; };
// The version before, as it wrote: ending a game empties the row, and keeping one writes over it.
const oldDrop = stamp => db.prepare("UPDATE paused_games SET state = '', detail = '', stamp = '', gone = ? WHERE profile_id = ? AND game = ?").run(stamp, who, game);
const oldKeep = (stamp, n) => db.prepare('UPDATE paused_games SET state = ?, detail = ?, stamp = ?, updated_at = ? WHERE profile_id = ? AND game = ?')
  .run(JSON.stringify({ v: 1, n }), `Game ${n}`, stamp, Date.now(), who, game);

// Old: one game. New: a second one goes in front of it. Old: that one is played. New: the first is still there.
db.prepare("INSERT INTO paused_games (profile_id, game, state, detail, stamp, updated_at) VALUES (?, ?, '{\"v\":1,\"n\":1}', 'Game 1', 'first1', ?)").run(who, game, Date.now());
out.push(['a game kept by the version before opens', top() === 'first1']);
keep('second2', 2);
out.push(['a second one goes in front of it', top() === 'second2']);
oldDrop('second2');
out.push(['with the one in front played by the version before, the one behind it opens', top() === 'first1']);
out.push(['…and it\'s in the Continue row', P.mine(who).length === 1 && P.mine(who)[0].detail === 'Game 1']);
out.push(['the one that was played isn\'t taken back', keep('second2', 2) === false && top() === 'first1']);
out.push(['it can be picked up, once', P.drop(who, game, 'first1') === true && P.drop(who, game, 'first1') === false && P.mine(who).length === 0]);
oldKeep('third3', 3);
out.push(['and the version before can keep one again', top() === 'third3' && P.mine(who)[0].detail === 'Game 3']);
P.drop(who, game, 'third3');
out.push(['every copy that went is remembered', ['first1', 'second2', 'third3'].every(s => keep(s, 9) === false) && top() === null]);

// A long evening of leaving the page and coming back: each time is a copy of its own.
P.keep(other, game, '{"v":1}', '', 'night0x', { replaces: [] });
let last = 'night0x';
for (let i = 1; i <= 25; i++) { P.drop(other, game, last); P.keep(other, game, '{"v":1}', '', `night${i}x`, { replaces: [last] }); last = `night${i}x`; }
out.push(['the first copy of 25 still isn\'t taken back', P.keep(other, game, '{"v":1}', '', 'night0x', { replaces: [] }) === false && P.look(other, game).paused.stamp === last]);
// A game that's over by its id: the version before looks for the plain id in the list, so it's there as well.
P.keep(other, game, '{"v":1}', '', 'over1x', { replaces: [], run: 'runover1' });
P.drop(other, game, 'over1x');
const doneNow = () => JSON.parse(db.prepare('SELECT done FROM paused_games WHERE profile_id = ? AND game = ?').get(other, game).done);
out.push(['the version before still knows a game that\'s over', doneNow().includes('runover1')]);
out.push(['…and this one still knows which copy ended it', P.endedBy(other, game, ['over1x'], 'runover1') === true && P.endedBy(other, game, ['other9x'], 'runover1') === false]);
// …and one the version before wrote down.
db.prepare('UPDATE paused_games SET done = ? WHERE profile_id = ? AND game = ?').run(JSON.stringify(['runold1', ...doneNow()]), other, game);
out.push(['a game the version before ended isn\'t taken back', P.keep(other, game, '{"v":1}', '', 'over2x', { replaces: [], run: 'runold1' }) === false]);
clean();
console.log(JSON.stringify(out));
