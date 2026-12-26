'use strict';

// A seat in a room follows the person sitting in it. Signed in as the same
// person on another device, they get their own seat back there, and the device
// that had it is told so. Every game with rooms uses this:
//
//   await whose(req, res, going, left)   who is asking for their seat, or a 401.
//                       going: the game is being played. Taking your seat back in
//                       a lobby is a way in, like joining, so a ban counts there
//                       (removals.enter). In a game that's going, someone who never
//                       left it only carries on with it. left(person): did they leave it
//                       (Back)? Then coming back is a way in too.
//   move(clients, p)    the seat p goes to the device that's asking: it gets a new
//                       token, so the old one can't play or see a thing anymore,
//                       and every page that had the seat open is told ('taken') and
//                       closed. clients: the room's live connections.
//   hangUp(clients, p)  closes the pages that have the seat open (they were left from
//                       the Continue row, so the seat is gone)
//   check(p, token)     throws unless the token is the seat's own. A token the seat
//                       had before is told apart from a wrong one (err.moved), so a
//                       device that was asleep can say what happened.
//   answer(err)         what a route sends for an error: { error, moved? }
//
// Only a signed-in person's seat moves. A guest is their device, so nobody else
// can ask for a guest's seat.
//
// The tokens a seat had before are kept as fingerprints (p.was), with the seat,
// so a device that was off during a restart still gets the right answer.

const crypto = require('node:crypto');
const { sameSecret } = require('./security');
const adultJoin = require('./adult-join');

const WAS_MAX = 6;
const MOVED = 'This game was picked up somewhere else.';
const makeToken = () => crypto.randomBytes(24).toString('hex');
const print = token => crypto.createHash('sha256').update(`seat:${token}`).digest('hex').slice(0, 32);
const fail = (message, status, more = {}) => Object.assign(new Error(message), { status }, more);

async function whose(req, res, going = false, left = () => false) {
  const removals = require('./removals');
  let person;
  if (going) {
    removals.seat(req, res);   // this device's key, which is kept with the seat
    const me = await adultJoin.me(req);
    person = me ? me.profile : require('./profiles').verify(req.get('X-Profile-Token'));
  } else person = await removals.enter(req, res);
  if (!person) throw fail('Sign in to find your seat.', 401);
  // Coming back to a game they left is a way in, like joining.
  if (going && left({ id: person.id })) await removals.enter(req, res);
  return { id: person.id, name: person.name };
}

function move(clients, p) {
  p.was = [...(p.was || []), print(p.token)].slice(-WAS_MAX);
  p.token = makeToken();
  for (const c of [...clients]) {
    if (c.playerId !== p.id) continue;
    clients.delete(c);
    p.clients = Math.max(0, p.clients - 1);
    try { c.res.write('event: taken\ndata: {}\n\n'); c.res.end(); } catch { /* gone */ }
  }
}

// Leaving from another device (the Continue row): the pages that still have the seat open find out it's gone.
function hangUp(clients, p) {
  for (const c of [...clients]) {
    if (c.playerId !== p.id) continue;
    try { c.res.end(); } catch { /* gone */ }
  }
}

function check(p, token, message = 'You are not in this game.') {
  const text = typeof token === 'string' ? token : '';
  if (p && p.token && text && sameSecret(text, p.token)) return p;
  if (p && text && Array.isArray(p.was) && p.was.includes(print(text))) throw fail(MOVED, 403, { moved: true });
  throw fail(message, 403);
}

// The fingerprints read back from a saved room.
const readWas = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && /^[a-f0-9]{32}$/.test(x)).slice(-WAS_MAX) : []);
const answer = err => (err && err.moved ? { error: err.message, moved: true } : { error: err.message });

module.exports = { whose, move, hangUp, check, readWas, answer, MOVED };
