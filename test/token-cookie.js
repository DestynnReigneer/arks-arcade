'use strict';

// A browser sends a profile token together with the sign-in cookie it got it
// with, and the arcade only counts the token on that device
// (arcade/token-device.js). The suites that sign in through the pretend
// sign-in service make many bare fetches with only the token, so this stands in
// for the browser: it notes which cookies each token was handed out with
// (GET /api/arksid/me) and sends them along whenever that token goes out with
// no cookies of its own.
//
//   const tc = require('./token-cookie').install(base);
//   ... the suite ...
//   tc.restore();
//
// tc.bare is the fetch underneath, for a test that wants a token sent with no
// cookie at all.

const SHAPE = /^[A-Za-z0-9_-]{1,64}\.[0-9a-f]{24}\.[A-Za-z0-9_-]{43}$/;

function install(base) {
  const bare = globalThis.fetch;
  const cookies = new Map();   // profile token -> the Cookie header it was handed out with
  const header = (headers, name) => {
    if (!headers) return undefined;
    if (typeof headers.get === 'function') return headers.get(name) || undefined;
    const k = Object.keys(headers).find(h => h.toLowerCase() === name.toLowerCase());
    return k ? headers[k] : undefined;
  };
  const tokenIn = opts => {
    const h = header(opts.headers, 'X-Profile-Token');
    if (SHAPE.test(String(h || ''))) return h;
    if (typeof opts.body !== 'string') return null;
    let found = null;
    try {
      JSON.parse(opts.body, (k, v) => { if (!found && typeof v === 'string' && SHAPE.test(v)) found = v; return v; });
    } catch { /* not JSON */ }
    return found;
  };
  async function wrapped(url, opts = {}) {
    const target = String(url);
    if (!target.startsWith(base)) return bare(url, opts);
    let sent = header(opts.headers, 'Cookie');
    if (!sent) {
      const token = tokenIn(opts);
      const known = token && cookies.get(token);
      if (known) { opts = { ...opts, headers: { ...(opts.headers || {}), Cookie: known } }; sent = known; }
    }
    const res = await bare(url, opts);
    if (sent && /\/api\/arksid\/me(\?|$)/.test(target)) {
      try {
        const data = await res.clone().json();
        if (data && typeof data.token === 'string') cookies.set(data.token, sent);
      } catch { /* not JSON */ }
    }
    return res;
  }
  globalThis.fetch = wrapped;
  return { bare, restore() { if (globalThis.fetch === wrapped) globalThis.fetch = bare; } };
}

module.exports = { install };
