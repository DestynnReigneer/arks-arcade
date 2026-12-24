'use strict';

// The bell, server side. An app's pages ask their own server for the bell (bell.js in the
// browser), and the server asks ARKS ID for the person signed in on that page.
//
// Part of the shared kit: every app has this exact file in kit/bell-server.js. The app passes in
// how it talks to ARKS ID (`call`), and works out whose session it is from its own sign-in,
// never from anything the page sends.
//
// const bell = createBell({ call })
//   call     async (method, path, body) -> { status, data }, where path is what comes after
//            /api/app ('/bell/count?…', '/bell?…', '/bell/seen'). It throws when ARKS ID can't be
//            reached.
//
//   await bell.count(session, { kind, fresh })   -> { status, body: { on, signedIn, new } }
//   await bell.list(session, { kind })           -> { status, body: { on, signedIn, new, upTo, items } }
//   await bell.seen(session, { upTo | tag, kind }) -> { status, body: { on, signedIn, new } }
//   bell.forget(session)                         forgets what it kept for one session
//
// session is the person's session id, or null when nobody is signed in. kind is 'news' for a TV,
// which only ever gets news for everyone, or left out. The app sends `body` as it is, with
// `status` and Cache-Control: no-store.
//
// - Counts are kept for 45 seconds, so ten open pages cost one question. fresh (the page heard a
//   notification just came in) asks again if the kept one is over a second old.
// - An ARKS ID from before the bell answers 404: on is false, and the page has no bell.
// - When ARKS ID can't be reached, the last count stands. If there's never been one, on is null,
//   which tells the page to leave things as they are.

const KEEP_MS = 45 * 1000;
const FRESH_MS = 1000;
const CACHE_MAX = 500;
const LIST_MAX = 500;
const SESSION_RE = /^s_[A-Za-z0-9]{1,64}$/;
const TAG_RE = /^[A-Za-z0-9_-]{1,32}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '');
const count = v => (Number.isSafeInteger(v) && v > 0 ? v : 0);

// A page of this app: from its root, and never another site ('//other', '/\other').
function cleanPath(v) {
  return typeof v === 'string' && v.length <= 500 && /^\/(?![/\\])/.test(v) && !CONTROL_RE.test(v) ? v : null;
}
function cleanHref(v) {
  if (typeof v !== 'string' || v.length > 1000) return null;
  try { const u = new URL(v); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; }
}
function cleanItem(i) {
  if (!i || typeof i !== 'object' || !Number.isSafeInteger(i.id) || !Number.isSafeInteger(i.at)) return null;
  return {
    id: i.id, app: text(i.app, 40), appName: text(i.appName, 40), kind: text(i.kind, 20) || null,
    title: text(i.title, 100), body: text(i.body, 400), at: i.at, isNew: i.isNew === true,
    action: text(i.action, 20) || null, path: cleanPath(i.path), href: cleanHref(i.href)
  };
}

function createBell({ call, now = Date.now, keepMs = KEEP_MS, freshMs = FRESH_MS }) {
  const kept = new Map();      // 'session kind' -> { at, answer, asking, round }

  const who = s => (typeof s === 'string' && SESSION_RE.test(s) ? s : '');
  const cleanKind = k => (k === 'news' ? 'news' : '');
  const slot = key => {
    const e = kept.get(key) || { at: 0, answer: null, asking: null, round: 0 };
    kept.delete(key);
    kept.set(key, e);
    while (kept.size > CACHE_MAX) kept.delete(kept.keys().next().value);
    return e;
  };
  const query = (session, kind) => {
    const q = new URLSearchParams();
    if (session) q.set('session', session);
    if (kind) q.set('kind', kind);
    return q.size ? `?${q}` : '';
  };
  // What a status says about the bell itself, or null when it says nothing.
  const word = status => (status === 404 ? { on: false, signedIn: false, new: 0 } : status === 401 ? { on: true, signedIn: false, new: 0 } : null);
  const UNKNOWN = { on: null, signedIn: false, new: 0 };

  // Nobody signed in still asks, now and then: the answer says whether there's a bell at all.
  async function askCount(session, kind) {
    let r;
    try { r = await call('GET', `/bell/count${query(session, kind)}`); } catch { return null; }
    if (r.status === 200 && session && r.data && Number.isSafeInteger(r.data.new)) return { on: true, signedIn: true, new: count(r.data.new) };
    return word(r.status);
  }

  async function getCount(rawSession, { kind: rawKind, fresh = false } = {}) {
    const session = who(rawSession), kind = cleanKind(rawKind);
    const e = slot(`${session} ${kind}`);
    if (!e.at || now() - e.at >= (fresh && session ? freshMs : keepMs)) {
      if (!e.asking) {
        const round = e.round;
        const asking = askCount(session, kind).then(a => {
          // (They looked at the list while this was on its way: that answer is newer.)
          if (e.round === round) { e.at = now(); if (a) e.answer = a; }
        }).finally(() => { if (e.asking === asking) e.asking = null; });
        e.asking = asking;
      }
      await e.asking;
    }
    return { status: 200, body: e.answer || UNKNOWN };
  }

  // A new number for one kind; the other kind's is asked for again.
  function put(session, kind, answer) {
    for (const k of ['', 'news']) {
      const e = kept.get(`${session} ${k}`);
      if (!e && k !== kind) continue;
      const s = e || slot(`${session} ${k}`);
      s.round++;
      s.asking = null;
      if (k === kind) { s.at = now(); s.answer = answer; } else s.at = 0;
    }
  }

  async function getList(rawSession, { kind: rawKind } = {}) {
    const session = who(rawSession), kind = cleanKind(rawKind);
    if (!session) {
      const c = await getCount(null);
      return { status: 200, body: { ...c.body, upTo: 0, items: [] } };
    }
    let r;
    try { r = await call('GET', `/bell${query(session, kind)}`); } catch { r = { status: 0 }; }
    const said = word(r.status);
    if (said) { put(session, kind, said); return { status: 200, body: { ...said, upTo: 0, items: [] } }; }
    if (r.status !== 200 || !r.data || !Array.isArray(r.data.items)) return { status: 502, body: { error: 'The notifications didn\'t load. Wait a moment and try again.' } };
    const answer = { on: true, signedIn: true, new: count(r.data.new) };
    put(session, kind, answer);
    return { status: 200, body: { ...answer, upTo: count(r.data.upTo), items: r.data.items.slice(0, LIST_MAX).map(cleanItem).filter(Boolean) } };
  }

  // upTo comes from a page; tag is the app's own (the person opened the game without the bell).
  async function markSeen(rawSession, body) {
    const session = who(rawSession), b = body && typeof body === 'object' ? body : {}, kind = cleanKind(b.kind);
    const byTag = b.tag !== undefined;
    if (byTag === (b.upTo !== undefined) || (byTag ? typeof b.tag !== 'string' || !TAG_RE.test(b.tag) : !Number.isSafeInteger(b.upTo) || b.upTo < 0)) {
      return { status: 400, body: { error: 'Send upTo (from the list) or tag, one of the two.' } };
    }
    if (!session) return { status: 200, body: { on: true, signedIn: false, new: 0 } };
    let r;
    try { r = await call('POST', '/bell/seen', { session, ...(byTag ? { tag: b.tag } : { upTo: b.upTo }), ...(kind ? { kind } : {}) }); } catch { r = { status: 0 }; }
    const said = r.status === 200 && r.data ? { on: true, signedIn: true, new: count(r.data.new) } : word(r.status);
    if (!said) return { status: 502, body: { error: 'That didn\'t go through. Wait a moment and try again.' } };
    put(session, kind, said);
    return { status: 200, body: said };
  }

  function forget(rawSession) {
    const session = who(rawSession);
    for (const k of ['', 'news']) kept.delete(`${session} ${k}`);
  }

  return { count: getCount, list: getList, seen: markSeen, forget };
}

module.exports = { createBell, cleanItem, KEEP_MS, FRESH_MS };
