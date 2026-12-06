'use strict';

// Live updates (the event stream a page in a room keeps open) have two limits,
// shared by every game with rooms:
//
//   capStreams(clients, playerId)   one seat keeps MAX connections; a new one
//                                   past that closes the oldest. A couple of
//                                   tabs and a reconnect on its way fit; a
//                                   page opening them without end doesn't.
//   limiter                         how often one visitor may open a stream.
//                                   A page that lost its connection tries
//                                   again every two seconds, so this leaves
//                                   room for several tabs doing that at once.
//   fingerprint(ip, salt)           a visitor the way the rate limiter counts
//                                   one (a whole IPv6 network is one visitor),
//                                   as a short hash: what a room keeps to
//                                   count its host's rooms, in place of the
//                                   address itself. (It's a label, not a
//                                   secret: the address could be worked back
//                                   out by trying them all.)

const crypto = require('node:crypto');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = rateLimit;

const MAX = 4;

// clients: the room's set of { playerId, res }, oldest first (a Set keeps the order things were added in).
function capStreams(clients, playerId, max = MAX) {
  const mine = [...clients].filter(c => c.playerId === playerId);
  while (mine.length >= max) {
    try { mine.shift().res.end(); } catch { /* it was already gone */ }
  }
}

const limiter = rateLimit({
  windowMs: 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Slow down a little, then try again.' }
});

const fingerprint = (ip, salt = 'room') => (ip ? crypto.createHash('sha256').update(`${salt}:${ipKeyGenerator(String(ip))}`).digest('hex').slice(0, 24) : '');
// A value kept from before fingerprints: an address has a dot or a colon in it, a fingerprint never does.
const isAddress = v => typeof v === 'string' && /[.:]/.test(v);

module.exports = { capStreams, limiter, fingerprint, isAddress, MAX };
