'use strict';

// Someone who's away from a game on several devices: Know-It-All, the card games, Rambler and Shuffle
// Scuffle use this, and it follows what Spin & Solve does (spinsolve/rooms.js).
//
// Two ways to be away:
//   - left: they pressed Back in the middle of the game. Someone signed in keeps their seat, their
//     cards and their score, and the game goes on without them from that moment. The home page's
//     Continue row is the way back to it. (Leaving for good is ending it from that row.)
//   - their device isn't connected (the page was closed, or the phone fell asleep). For a short while
//     that's nothing: a phone that locks its screen comes right back. After AWAY_MS the game stops
//     waiting for them. When their turn comes meanwhile, they get that long from the start of the turn;
//     someone who was gone for that long before it came is skipped at once. After that their turns are
//     skipped at once (asleep) until the device is back.
//
// The host's device being away passes the hosting on to someone who's there, at once when they left
// and after HOST_GONE_MS when it's only not connected. The old host doesn't get it back by coming back.
//
//   const away = require('../arcade/away')('trivia', {
//     rooms,                 the game's Map of rooms
//     code: r => r.code,
//     devices: r => [...],   the seats that are a device (not the players it's passed around to)
//     going: r => boolean,   the game is being played (a lobby and the results aren't)
//     turn: r => seat,       the device the game is waiting on right now, or null (nobody, or everybody)
//     settle: r => boolean,  what the game does about whoever is away: skip a turn, end a round everyone
//                            who's there is done with. True when that changed something (and it was sent).
//     hosting: (r, p, old) => {},  p is the host from now on: tell everyone. Sent afterward by changed.
//     changed: r => {}, close: r => {}
//   });
//   away.watch(r)            after every change to a room, once it was sent
//   away.seen(p)             p's device just asked for something
//   away.isAway(p)           not here, for the game
//   away.out(p)              left, or asleep: their turn is skipped at once

const clock = require('./room-clock');
const AWAY_MS = 30 * 1000;
const HOST_GONE_MS = 60 * 1000;
// A game that's going and that someone signed in has a seat in is kept for a quiet day, as in Spin & Solve.
const KEPT_MS = 24 * 60 * 60 * 1000;
// Nobody has been there this long: when the arcade is full, such a room makes place for a new one.
const ABANDONED_MS = 15 * 60 * 1000;

const games = new Map();

function away(game, { rooms, code, devices, going, turn = () => null, settle, hosting, changed, close }) {
  const seen = p => { p.seenAt = Date.now(); p.asleep = false; };
  const there = p => !p.left && p.clients > 0;
  const out = p => !!(p.left || p.asleep);
  const isAway = (p, now = Date.now()) => out(p) || (!(p.clients > 0) && now - (p.seenAt || 0) >= AWAY_MS);
  const open = r => rooms.get(code(r)) === r;

  // Who can take the hosting over: someone who can remove players first (not a kid's or a teen's device).
  function nextHost(r) {
    const can = devices(r).filter(p => p.id !== r.hostId);
    return can.find(p => there(p) && !p.kid) || can.find(there) || null;
  }
  function pass(r, next) {
    const old = devices(r).find(p => p.id === r.hostId) || null;
    r.hostId = next.id;
    next.lostHost = false;
    if (old) { old.lostHost = true; old.ready = false; }
    hosting(r, next, old);
  }

  // What's due now. True when something changed: whatever did has sent the room, and this has run again for it.
  function due(r, now) {
    const w = turn(r);
    const key = w ? w.id : null;
    if (r.waitKey !== key) {
      r.waitKey = key;
      r.waitFrom = now;
      // (Their device was gone long before the turn came.)
      if (w && isAway(w, now)) w.asleep = !w.left;
    }
    if (w && !out(w) && !(w.clients > 0) && now >= Math.max(w.seenAt || 0, r.waitFrom) + AWAY_MS) w.asleep = true;
    if (settle(r)) return true;
    const h = devices(r).find(p => p.id === r.hostId);
    if (h && !(h.clients > 0) && (h.left || now >= (h.seenAt || 0) + HOST_GONE_MS)) {
      const next = nextHost(r);
      if (next) { pass(r, next); changed(r); return true; }
    }
    return false;
  }
  function watch(r) {
    clearTimeout(r.awayTimer);
    r.awayTimer = null;
    if (!open(r)) return;
    const now = Date.now();
    if (due(r, now) || !open(r)) return;
    // The next moment someone who isn't connected counts as away, or loses the hosting.
    const times = [];
    for (const p of devices(r)) {
      if (p.clients > 0 || p.left) continue;
      const since = p.seenAt || 0;
      times.push(since + AWAY_MS);
      if (r.waitKey === p.id && !p.asleep) times.push(Math.max(since, r.waitFrom) + AWAY_MS);
      if (p.id === r.hostId && nextHost(r)) times.push(since + HOST_GONE_MS);
    }
    const next = Math.min(...times.filter(t => t > now));
    if (!Number.isFinite(next)) return;
    r.awayTimer = clock(next - now + 20, () => watch(r), () => close(r));
    if (typeof r.awayTimer.unref === 'function') r.awayTimer.unref();
  }

  // Back in the middle of a game, by someone signed in: the seat waits for them. Every page that has it open is told.
  function leave(r, p) {
    p.left = true;
    p.asleep = false;
    for (const c of [...r.clients]) {
      if (c.playerId !== p.id) continue;
      r.clients.delete(c);
      try { c.res.write('event: left\ndata: {}\n\n'); c.res.end(); } catch { /* gone */ }
    }
    p.clients = 0;
    if (p.id === r.hostId) {
      const next = nextHost(r) || devices(r).find(x => x.id !== p.id && !isAway(x));
      if (next) pass(r, next);
    }
  }
  // …and they're back in it. When nobody was there, whoever comes back first is the host. -> true if they had left.
  function back(r, p) {
    const had = !!p.left;
    p.left = false;
    seen(p);
    const h = devices(r).find(x => x.id === r.hostId);
    if (h && h.left && h !== p) pass(r, p);
    return had;
  }
  // A game that's over, or back in the lobby, has nothing to come back to: who left it, for good this time.
  const gone = r => devices(r).filter(p => p.left);
  // Whether anyone is still in a room (nobody can come back to a game that's over).
  const empty = r => !r.screen && !devices(r).some(p => !p.left);
  // Has this person left the game their seat is in? Coming back to it is a way in, like joining, so a ban counts.
  const hasLeft = (r, person) => !!person && devices(r).some(p => p.profileId && p.profileId === person.id && p.left);

  const kept = r => going(r) && devices(r).some(p => p.profileId);
  const ttl = (r, usual) => (kept(r) ? Math.max(KEPT_MS, usual) : usual);
  // The arcade is full: a room nobody has been in for a while goes, one nobody can come back to first.
  function makeRoom(now = Date.now()) {
    const idle = [...rooms.values()].filter(r => r.clients && !r.clients.size && now - r.lastActivity >= ABANDONED_MS);
    const [first] = idle.sort((a, b) => (kept(a) - kept(b)) || (a.lastActivity - b.lastActivity));
    if (first) close(first);
  }
  // A room nobody is in at the moment isn't one to offer in a list. (A TV that shows it is somebody.)
  const deserted = r => going(r) && !(r.screen && !isAway(r.screen)) && devices(r).every(p => isAway(p));

  const api = { watch, seen, isAway, out, leave, back, gone, empty, hasLeft, ttl, makeRoom, deserted };
  games.set(game, {
    // Only for the test suite: everyone who isn't connected has been gone for a long time now.
    hurry(id) {
      const r = rooms.get(id);
      if (!r) return { ok: false };
      for (const p of devices(r)) if (!(p.clients > 0)) p.seenAt = Date.now() - 10 * HOST_GONE_MS;
      if (r.waitFrom) r.waitFrom -= 10 * HOST_GONE_MS;
      watch(r);
      return { ok: true };
    }
  });
  return api;
}

// (server.js only opens this to the tests.)
away.hurry = (game, id) => (games.has(game) ? games.get(game).hurry(String(id || '').toUpperCase()) : { ok: false });
away.AWAY_MS = AWAY_MS;
away.HOST_GONE_MS = HOST_GONE_MS;
away.KEPT_MS = KEPT_MS;
module.exports = away;
