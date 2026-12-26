'use strict';

// Run by unit.test.js in its own process, with NODE_ENV=test, a database of its own (RAMBLER_DB) and a clock the test
// moves by hand. The rules about people who are away that take minutes or hours to show (arcade/away.js, the two card
// games, and Know-It-All after a restart). Prints a JSON list of [label, passed, extra] rows.

const { mock } = require('node:test');
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
const MINUTE = 60 * 1000, HOUR = 60 * MINUTE;
const tick = ms => { for (let left = ms; left > 0; left -= 500) mock.timers.tick(Math.min(500, left)); };

const rows = [];
const ok = (label, passed, extra = '') => rows.push([label, !!passed, String(extra)]);

const makeAway = require('../arcade/away');
const seat = (id, more = {}) => ({ id, clients: 1, seenAt: Date.now(), profileId: null, ...more });
// A game of the simplest kind: a list of seats, and whose turn it is.
function table() {
  const rooms = new Map(), closed = [];
  const away = makeAway('awaycheck', {
    rooms, code: r => r.code, devices: r => r.seats, going: r => r.going, turn: r => r.seats[r.turn] || null,
    settle: r => {
      const p = r.seats[r.turn];
      if (!p || !away.out(p) || r.seats.filter(x => !away.out(x)).length < 2) return false;
      r.turn = (r.turn + 1) % r.seats.length;
      away.watch(r);
      return true;
    },
    hosting: () => {}, changed: r => away.watch(r), close: r => { closed.push(r.code); rooms.delete(r.code); }
  });
  const open = (code, seats, more = {}) => {
    const r = { code, seats, hostId: seats[0].id, turn: 0, going: true, clients: new Set(seats.filter(s => s.clients).map(s => ({ playerId: s.id, res: { write() {}, end() {} } }))), lastActivity: Date.now(), ...more };
    rooms.set(code, r);
    return r;
  };
  return { rooms, closed, away, open };
}

// ---- who gets the hosting ----
{
  const { away, open } = table();
  const r = open('HOST', [seat('host', { profileId: 'p1' }), seat('kid', { kid: true }), seat('adult')]);
  away.leave(r, r.seats[0]);
  ok('the hosting goes to an adult\'s device before a kid\'s, whatever order they sit in', r.hostId === 'adult', r.hostId);
  const k = open('KIDS', [seat('host', { profileId: 'p1' }), seat('gone', { clients: 0 }), seat('kid', { kid: true })]);
  away.leave(k, k.seats[0]);
  ok('…and to a kid\'s when that\'s the only one there', k.hostId === 'kid', k.hostId);
  const m = open('MINS', [seat('host'), seat('kid', { kid: true }), seat('adult')]);
  m.seats[0].clients = 0;
  away.watch(m);
  tick(61 * 1000);
  ok('…the same when the host\'s device is only gone for a minute', m.hostId === 'adult', m.hostId);
}

// ---- how long a game is kept, and which one makes place ----
{
  const { away, open, closed, rooms } = table();
  const usual = 6 * HOUR;
  ok('a game that\'s going with someone signed in in it is kept for a quiet day', away.ttl(open('KEPT', [seat('a', { profileId: 'p1' }), seat('b')]), usual) === 24 * HOUR);
  ok('…one with only guests in it as long as any other room', away.ttl(open('GSTS', [seat('a'), seat('b')]), usual) === usual);
  ok('…and so is one that\'s over', away.ttl(open('OVER', [seat('a', { profileId: 'p1' })], { going: false }), usual) === usual);
  rooms.clear();
  const empty = (code, minutes, more = {}) => open(code, [seat('a', { clients: 0, profileId: more.kept ? 'p1' : null })], { lastActivity: Date.now() - minutes * MINUTE });
  empty('SOON', 14);
  open('BUSY', [seat('a')], { lastActivity: Date.now() - 60 * MINUTE });
  away.makeRoom();
  ok('a full arcade doesn\'t close a room that\'s been empty for less than 15 minutes, or one with someone in it', closed.length === 0, closed.join());
  empty('KEEP', 90, { kept: true });
  empty('LONG', 16);
  away.makeRoom();
  ok('…it closes one that\'s been empty for longer, and one nobody can come back to first', closed.join() === 'LONG', closed.join());
}

// ---- a turn that comes to someone who's away ----
{
  const { away, open } = table();
  const r = open('TURN', [seat('a'), seat('b'), seat('c')]);
  const [a, b] = r.seats;
  b.clients = 0;
  b.seenAt = Date.now();
  away.watch(r);
  tick(10 * 1000);
  r.turn = 1;
  away.watch(r);
  tick(25 * 1000);
  ok('someone gone for 10 seconds when their turn comes gets 30 from there', r.turn === 1);
  tick(6 * 1000);
  ok('…and is skipped after that', r.turn === 2 && b.asleep === true);
  away.seen(b);
  a.clients = 0;
  a.seenAt = Date.now();
  away.watch(r);
  tick(31 * 1000);
  r.turn = 0;
  b.clients = 1;
  away.watch(r);
  ok('someone who was already gone for 30 seconds is skipped at once', r.turn === 1 && a.asleep === true, String(r.turn));
}

// ---- the card games ----
{
  const PD = require('../partdeux/engine'), DD = require('../daredevil/engine');
  const three = [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Milo' }, { id: 'c', name: 'Cy' }];
  const g = PD.createGame({ players: three });
  const gift = Object.values(g.cards).find(c => c.kind === 'gift').id;
  for (const p of g.players) p.hand = p.hand.filter(c => c !== gift);
  g.players[0].hand.push(gift);
  g.color = g.cards[gift].color;
  const other = g.players[0].hand[0];
  const give = target => { try { PD.play(g, 'a', gift, { giftCardId: other, target }); return true; } catch (e) { return e.message; } };
  PD.setOut(g, 'b', true);
  ok('Uh-Oh: a Gift can\'t go to someone who\'s away', give('b') === 'Pick someone to give a card to.' && !g.players[1].hand.includes(other), give('b'));
  ok('…and it goes to someone who\'s there', give('c') === true && g.players[2].hand.includes(other));

  for (const [name, E, move] of [['Uh-Oh', PD, x => { PD.draw(x, x.players[x.turn].id); if (x.drew) PD.pass(x, x.players[x.turn].id); }], ['Dare Devil', DD, x => { const id = x.players[x.turn].id; DD.draw(x, id); DD.done(x, id); }]]) {
    const x = E.createGame({ players: three, length: 'long' });
    const line = 'Milo is away, so their turn was skipped';
    const said = () => x.log.filter(l => l === line).length;
    move(x);
    E.setOut(x, 'b', true);
    ok(`${name}: a skipped turn is in the game's log`, E.skipAway(x) === true && said() === 1 && x.turn === 2, x.log.slice(-2).join(' | '));
    // Cy goes away as well, so the game waits for Milo, and Cy is back before Milo is: skipped again, in the same absence.
    move(x);
    E.setOut(x, 'c', true);
    move(x);
    const waited = x.turn === 1 && E.skipAway(x) === false;
    E.setOut(x, 'c', false);
    ok(`${name}: …once, not every time around`, waited && E.skipAway(x) === true && said() === 1, String(said()));
    E.setOut(x, 'b', false);
    while (x.turn !== 1) move(x);
    E.setOut(x, 'b', true);
    E.skipAway(x);
    ok(`${name}: …and again the next time they go away`, said() === 2, String(said()));
  }
  const d = DD.createGame({ players: three.slice(0, 2) });
  DD.draw(d, 'a');
  DD.removePlayer(d, 'b');
  ok('Dare Devil: a game that ends with a card on the table puts the card away', d.phase === 'over' && DD.snapshot(d).card === null);
}

// ---- Know-It-All after a restart ----
{
  const db = require('../db').db;
  const store = require('../arcade/room-store')('trivia');
  const question = n => ({ id: `t:${n}`, question: `Question ${n}?`, answers: ['A', 'B', 'C', 'D'], correctIndex: 0, genre: 'Test', difficulty: 'easy' });
  const room = (code, more) => ({
    code, hostId: 'h1', players: [{ id: 'h1', token: 'x'.repeat(48), name: 'Ana', score: 0, streak: 0, profileId: 'p1', ready: true }, { id: 'h2', token: 'y'.repeat(48), name: 'Milo', score: 0, streak: 0, ready: true }],
    screen: null, settings: { level: 'kids', count: 5, seconds: 10 }, qIndex: 1, questions: [1, 2, 3, 4, 5].map(question), turnId: null, reveal: null, finale: null, lastActivity: Date.now(), muted: [], ...more
  });
  const reveal = { correctIndex: 0, results: [], callouts: [] };
  store.saveNow('AWQA', room('AWQA', { phase: 'question' }));
  store.saveNow('AWQB', room('AWQB', { phase: 'reveal', reveal }));
  store.saveNow('AWQC', room('AWQC', { phase: 'reveal', reveal, held: true }));
  const trivia = require('../trivia/rooms');
  const at = code => { const r = trivia._rooms.get(code); return r && `${r.phase} ${r.qIndex}`; };
  tick(5 * MINUTE);
  ok('after a restart a question waits while nobody is there: the one that was being answered', at('AWQA') === 'question 1', at('AWQA'));
  ok('…the one after an answer that was showing', at('AWQB') === 'reveal 1', at('AWQB'));
  ok('…and one that was already waiting', at('AWQC') === 'reveal 1', at('AWQC'));
  const res = { writeHead() {}, write() {}, end() {}, on() {} };
  for (const code of ['AWQA', 'AWQB', 'AWQC']) trivia.subscribe(code, 'h1', 'x'.repeat(48), res);
  const a = trivia._rooms.get('AWQA');
  ok('once someone is back it starts over with a full clock', a.phase === 'question' && a.qEndsAt - Date.now() === 10000, String(a.qEndsAt - Date.now()));
  ok('…and the ones that waited come up', at('AWQB') === 'question 2' && at('AWQC') === 'question 2', `${at('AWQB')}, ${at('AWQC')}`);
  tick(11 * 1000);
  ok('…and run out as usual', at('AWQA') === 'reveal 1' && at('AWQB') === 'reveal 2', `${at('AWQA')}, ${at('AWQB')}`);
  db.prepare("DELETE FROM saved_rooms WHERE game = 'trivia' AND code LIKE 'AWQ%'").run();
}

console.log(JSON.stringify(rows));
process.exit(0);
