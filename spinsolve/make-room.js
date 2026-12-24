'use strict';

// Which game goes when the arcade is full of Spin & Solve games: one nobody has been in for a while, from the address
// that holds the most, so nobody can push out other people's games by opening many. Between that address's own, a lobby
// or a finished game goes before one that's still going, and then the one left the longest ago.
function makesRoom(rooms, abandoned) {
  const held = new Map();
  for (const r of rooms) held.set(r.ip, (held.get(r.ip) || 0) + 1);
  const order = (a, b) => (held.get(b.ip) - held.get(a.ip))
    || ((a.phase === 'playing') - (b.phase === 'playing')) || (a.seenAt - b.seenAt);
  return rooms.filter(r => abandoned(r)).sort(order)[0] || null;
}

module.exports = { makesRoom };
