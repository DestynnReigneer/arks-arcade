'use strict';

// A profile token only counts on the device that is signed in as that person.
//
// The arcade hands a profile token to the page that asks who's signed in
// (GET /api/arksid/me), and that page holds the sign-in cookie. The token names
// that sign-in (arcade/profiles.js). Every later request from the same browser
// carries both, so a token that arrives without the cookie of its own sign-in
// didn't come from that browser, and it's taken off the request here, before
// any game looks at it. What's left is a request with no profile: a guest's,
// or one the route turns away because it needs a profile.
//
//   use(keyOf)     keyOf(req) -> the key of the sign-in this request's cookie
//                  belongs to, or null (arcade/arksid.js)
//   strip(req)     takes every profile token that isn't this device's off the
//                  request's header and body; returns how many it took
//   middleware     strip() as an Express middleware (server.js runs it on /api,
//                  after the body is read)
//
// Without the sign-in service nothing is registered and nothing is taken:
// there are no sign-in cookies to compare with (and the test suite's pretend
// profiles work as before).

// "<profile id>.<sign-in key>.<signature>" (tokenFor in arcade/profiles.js).
// A seat's token in a room is a different thing with a different shape, and is
// never touched.
const SHAPE = /^[A-Za-z0-9_-]{1,64}\.([0-9a-f]{24})\.[A-Za-z0-9_-]{43}$/;
const HEADER = 'x-profile-token';

let keyOf = null;
function use(fn) { keyOf = typeof fn === 'function' ? fn : null; }

// The sign-in key a profile token names, or null when the text isn't one.
function keyIn(value) {
  if (typeof value !== 'string' || value.length > 200) return null;
  const m = SHAPE.exec(value);
  return m ? m[1] : null;
}

function strip(req) {
  if (!keyOf || !req) return 0;
  // Asked once, and only when the request carries a token at all.
  let mine;
  const foreign = value => {
    const key = keyIn(value);
    if (!key) return false;
    if (mine === undefined) { try { mine = keyOf(req) || null; } catch { mine = null; } }
    return key !== mine;
  };
  let taken = 0;
  if (req.headers && foreign(req.headers[HEADER])) { delete req.headers[HEADER]; taken++; }
  // The body, wherever a token sits in it (token, profileToken, or anything a
  // later route adds). Walked without recursion, so a deep body can't overflow.
  const body = req.body;
  if (body && typeof body === 'object') {
    const todo = [body];
    while (todo.length) {
      const at = todo.pop();
      for (const k of Object.keys(at)) {
        const v = at[k];
        if (v && typeof v === 'object') todo.push(v);
        else if (foreign(v)) { if (Array.isArray(at)) at[k] = ''; else delete at[k]; taken++; }
      }
    }
  }
  return taken;
}

function middleware(req, res, next) {
  strip(req);
  next();
}

module.exports = { use, strip, middleware, keyIn };
