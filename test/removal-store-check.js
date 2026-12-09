'use strict';

// Run by unit.test.js in its own process with NODE_ENV=test, so loading the removals module opens the test
// database. Checks what the tests over the web can't reach: a removal saved when there was one screenshot
// kept in its own row, and the admins being told once each time the screenshots store fills.
// Prints a JSON list of [label, passed].

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const R0 = require('../arcade/removals');
const db = R0.db.db;
const before = R0.picturesTotal();
// Room for two more screenshots, and not a third.
process.env.REMOVAL_PICTURES_MAX_BYTES = String(before + Math.floor(PNG.length * 2.5));
delete require.cache[require.resolve('../arcade/removals')];
const R = require('../arcade/removals');

const made = [];
const add = () => {
  const r = R.record({ game: 'chess', title: 'Chess', room: 'ZZZZ', host: { name: 'H', dev: 'c1'.repeat(16) }, player: { name: 'P', dev: 'c2'.repeat(16) },
    answers: { reason: 'rude', other: '', note: 'n', pictures: [{ bytes: PNG, ext: 'png' }] } });
  made.push(r.id);
  return db.prepare('SELECT COUNT(*) AS n FROM removal_pictures WHERE removal_id = ?').get(r.id).n;
};
const out = [];
const told = [];
R.setNotifier(n => told.push(n));

// A row from before the screenshots had a table of their own.
const old = Number(db.prepare("INSERT INTO removals (at, game, title, room, host_name, player_name, reason, note, picture, picture_type) VALUES (?, 'chess', 'Chess', 'ZZZZ', 'H', 'P', 'rude', 'n', ?, 'png')")
  .run(Date.now(), Buffer.from('old')).lastInsertRowid);
made.push(old);
R.moveOldPictures();
const moved = db.prepare('SELECT type, LENGTH(picture) AS n FROM removal_pictures WHERE removal_id = ?').all(old);
out.push(['an old removal\'s one screenshot moves to the table, once', moved.length === 1 && moved[0].type === 'png' && moved[0].n === 3 &&
  db.prepare('SELECT picture FROM removals WHERE id = ?').get(old).picture === null && (R.moveOldPictures(), db.prepare('SELECT COUNT(*) AS n FROM removal_pictures WHERE removal_id = ?').get(old).n === 1)]);
db.prepare('DELETE FROM removal_pictures WHERE removal_id = ?').run(old);

out.push(['two screenshots fit, and nobody is told', add() === 1 && add() === 1 && told.length === 0]);
out.push(['the third doesn\'t: the removal goes in without it and the admins are told', add() === 0 && told.length === 1 &&
  told[0].body === 'The arcade screenshots storage is full (200 MB). New removals arrive without their screenshots until some are deleted.' && told[0].url === '/admin.html#removals']);
out.push(['…once, however many more arrive', add() === 0 && add() === 0 && told.length === 1]);
// Room again (a cleanout), then full again: that's news again.
for (const id of made) db.prepare('DELETE FROM removal_pictures WHERE removal_id = ?').run(id);
R.sweep();
out.push(['after it has had room and fills again, they\'re told again', add() === 1 && add() === 1 && told.length === 1 && add() === 0 && told.length === 2]);

for (const id of made) { db.prepare('DELETE FROM removal_pictures WHERE removal_id = ?').run(id); db.prepare('DELETE FROM removals WHERE id = ?').run(id); }
R.sweep();   // and the store is marked as having room again
console.log(JSON.stringify(out));
