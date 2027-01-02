'use strict';

// A TV that's for kids, and the adult games on it (ARKS ID contract v26).
//
// Each TV is for adults or for kids. On an adults' TV every game is open. A kids' TV has the family games,
// and the adult ones only while an adult has opened them from their own device (arcade/arksid.js keeps track,
// arcade/adult-join.js answers "is this a TV with the family games only?").
//
// Starting something adult is checked where it starts, with the adult pass. This file looks after what was
// already going when the adult games closed:
//
//   guard({ adult, over, keeps })   for a game's routes: a kids' TV can't go on with an adult game, or with an
//                                   adult lobby it's showing. What's in `keeps` still works, so a game that's
//                                   finished can be saved, and a lobby can be left. A finished lobby game
//                                   (over) can still be looked at, so the results stay on the screen.
//   rooms(fn)                       fn() lists a game's rooms, each one as { adult, over, screen, players, clients,
//                                   out(seat), close(), save() }. Every game with lobbies has one.
//   closed(profileId, isClosed)     the adult games on this TV just closed (or its sign-in ended):
//     - where the TV joined as a player, its seat counts as a kid's device from now on, so it leaves if the host
//       turns the lobby adult. In a game that's adult already the seat goes at once, and its live updates end
//       with `moved`, whether the game is going or over;
//     - the adult lobbies the TV is showing close, unless their game is over. Its page hears about it at the same
//       moment and leaves by itself, so that waits a little, in case the page is gone.

const adultJoin = require('./adult-join');

const LEAVE_MS = (process.env.NODE_ENV === 'test' && Number(process.env.TEST_TV_LEAVE_MS)) || 10 * 1000;
const games = [];
const rooms = fn => { games.push(fn); };
// Every room of every game. A list of its own, since rooms close and seats go while it's read.
function* all() {
  for (const fn of games) { let list = []; try { list = [...fn()]; } catch (e) { console.warn('Could not read a game\'s lobbies:', e.message); } yield* list; }
}
const safely = fn => { try { fn(); } catch (e) { console.warn('Could not take a TV out of a lobby:', e.message); } };

function guard({ adult, over = () => false, keeps = [] }) {
  return async (req, res, next) => {
    try {
      // (Something that isn't there is for the route itself to answer.)
      if (keeps.includes(req.path) || !adult(req) || (req.method === 'GET' && over(req))) return next();
      if (!(await adultJoin.familyTv(req))) return next();
    } catch { return next(); }
    res.status(403).json({ error: await adultJoin.tvLine(req) });
  };
}

const closing = new Map();   // profile id -> its timer
// A TV's own seat in someone else's game.
function leaveSeats(profileId) {
  for (const r of all()) safely(() => {
    for (const p of [...r.players].filter(x => x.profileId === profileId)) {
      p.kid = true;
      if (!r.adult) { r.save(); continue; }
      for (const c of [...r.clients]) {
        if (c.playerId !== p.id) continue;
        r.clients.delete(c);
        try { c.res.write('event: moved\ndata: {"why":"tv"}\n\n'); c.res.end(); } catch { /* gone */ }
      }
      r.out(p);
    }
  });
}
function closed(profileId, isClosed) {
  leaveSeats(profileId);
  clearTimeout(closing.get(profileId));
  const t = setTimeout(() => {
    closing.delete(profileId);
    if (!isClosed()) return;
    for (const r of all()) if (r.screen && r.screen.profileId === profileId && r.adult && !r.over) safely(r.close);
  }, LEAVE_MS);
  if (typeof t.unref === 'function') t.unref();
  closing.set(profileId, t);
}

module.exports = { guard, rooms, closed };
