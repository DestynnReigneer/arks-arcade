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
//   parse(token)   { id, key, sig } for text shaped like a profile token, or
//                  null. The one place that says what a token looks like:
//                  profiles.verify() reads a token with it too, so anything
//                  verify could accept is something this file recognizes.
//   use(keyOf, onMine)
//                  keyOf(req) -> the key of the sign-in this request's cookie
//                  belongs to, or null (arcade/arksid.js). onMine(req, res,
//                  token) is called when a request carries a token that names
//                  this device's own sign-in (it isn't checked any further here).
//   strip(req, res) takes every profile token that isn't this device's off the
//                  request's header and body; returns how many it took
//   middleware     strip() as an Express middleware (server.js runs it on /api,
//                  after the body is read)
//
// Without the sign-in service nothing is registered and nothing is taken:
// there are no sign-in cookies to compare with (and the test suite's pretend
// profiles work as before).

// "<profile id>.<sign-in key>.<signature>" (tokenFor in arcade/profiles.js):
// three parts with dots between, the middle one a sign-in's 24-character key.
// A seat's token in a room is a different thing with a different shape, and is
// never touched.
const KEY = /^[0-9a-f]{24}$/;
const HEADER = 'x-profile-token';

function parse(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [id, key, sig] = parts;
  if (!id || !sig || !KEY.test(key)) return null;
  return { id, key, sig };
}

let keyOf = null;
let onMine = null;
function use(fn, mine) {
  keyOf = typeof fn === 'function' ? fn : null;
  onMine = keyOf && typeof mine === 'function' ? mine : null;
}

// The sign-in key a profile token names, or null when the text isn't one.
function keyIn(value) {
  if (typeof value !== 'string') return null;
  const t = parse(value);
  return t ? t.key : null;
}

function strip(req, res) {
  if (!keyOf || !req) return 0;
  // Asked once, and only when the request carries a token at all.
  let mine;
  let own = null;
  const foreign = value => {
    const key = keyIn(value);
    if (!key) return false;
    if (mine === undefined) { try { mine = keyOf(req) || null; } catch { mine = null; } }
    if (key === mine && own === null) own = value;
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
  if (own !== null && onMine && res) { try { onMine(req, res, own); } catch { /* the request goes on as it is */ } }
  return taken;
}

function middleware(req, res, next) {
  strip(req, res);
  next();
}

module.exports = { parse, use, strip, middleware, keyIn };
