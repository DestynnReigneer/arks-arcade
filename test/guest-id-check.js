'use strict';

// Run by unit.test.js in its own process with NODE_ENV=test, so loading the board helper
// (which reads the profiles table) opens the test database, never the arcade's own.
// Prints a JSON list of [label, passed] pairs.

const { boardWho } = require('../arcade/board-who');

const id1 = 'a1'.repeat(16), id2 = 'b2'.repeat(16);
const k = guestId => boardWho({ profile: null, name: 'Sam', guestId }).key;
const bad = [id1.slice(0, 15), 'a'.repeat(41), id1.slice(0, 20) + '-' + id1.slice(21), id1 + '\n', [id1, id2], { id: id1 }, 12345678901234567890];

console.log(JSON.stringify([
  ['two guests named Sam with their own ids get two keys', k(id1) !== k(id2) && k(id1).startsWith('n:sam#')],
  ['the same id always gives the same key', k(id1) === k(id1)],
  ['the key never holds the id itself', !k(id1).includes(id1)],
  ['no id keeps the old name-only key', k(undefined) === 'n:sam'],
  ['a bad id (short, long, a dash, a newline, an array, an object, a number) falls back to the name-only key', bad.every(b => k(b) === 'n:sam')],
  ['a profile ignores a guest id', boardWho({ profile: { id: 'abc', name: 'Sam' }, name: 'Sam', guestId: id1 }).key === 'p:abc'],
]));
