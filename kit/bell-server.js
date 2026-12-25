'use strict';

// The bell, server side. An app's pages ask their own server for the bell (bell.js in the
// browser), and the server asks ARKS ID for the person signed in on that page.
//
// Part of the shared kit: every app has this exact file in kit/bell-server.js. The app passes in
// how it talks to ARKS ID (`call`), and works out whose session it is from its own sign-in,
// never from anything the page sends.
//
// const bell = createBell({ call, refused, log })
//   call     async (method, path, body) -> { status, data }, where path is what comes after
//            /api/app ('/bell/count?…', '/bell?…', '/bell/seen'). It throws when ARKS ID can't be
//            reached.
//   refused  optional, (session) => { ... }: ARKS ID turned down a session the app still counts as
//            signed in. Usually it has ended there and the app hasn't heard yet, so the app looks again
//   aMinute  optional: how many questions one person gets a minute (below). For an app's tests, which do in
//            seconds what a person does in a day
//
//   await bell.count(who, { kind, fresh })     -> { status, body: { on, signedIn, new } }
//   await bell.list(who, { kind })             -> { status, body: { on, signedIn, new, upTo, items } }
//   await bell.seen(who, { upTo | tag, kind }) -> { status, body: { on, signedIn, new } }
//   bell.forget(session)                       forgets what it kept for one session: call it at sign-out
//
// who is { session, person }: the session id, and any id that stays the same for that person on all
// their devices. null when nobody is signed in. kind is 'news' for a TV,
// which only ever gets news for everyone, or left out. The app sends `body` as it is, with
// `status` and Cache-Control: no-store.
//
// - Counts are kept for 45 seconds, so ten open pages cost one question. fresh (the page heard a
//   notification just came in) asks again if the kept one is over a second old.
// - An ARKS ID from before the bell answers 404: on is false, and the page has no bell.
// - One person gets 40 questions to ARKS ID a minute, whatever they ask and on however many devices, so
//   nobody can use up what the whole app is allowed. After that the last count stands, and the list
//   says to wait. Pages asking for the same list at the same time share one question.
// - A session ARKS ID turns down isn't shown as signed out: the app is the one that knows that. It's
//   logged once.
// - When ARKS ID can't be reached, the last count stands. If there's never been one, on is null,
//   which tells the page to leave things as they are.

const KEEP_MS = 45 * 1000;
const FRESH_MS = 1000;
const CACHE_MAX = 500;
const LIST_MAX = 500;
const A_MINUTE = 40;
const SESSION_RE = /^s_[A-Za-z0-9]{1,64}$/;
const TAG_RE = /^[A-Za-z0-9_-]{1,32}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

// One line, no control characters, nothing that flips the reading direction of the text around it, and
// cut between characters, never through an emoji. Text with nothing to see in it comes back empty.
function text(v, max) {
  if (typeof v !== 'string') return '';
  const s = v.replace(/\r\n|[\t\n\v\f\r\u0085\u2028\u2029]/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]|\p{Cs}/gu, '').trim();
  return /[^\s\p{Cf}]/u.test(s) ? [...s].slice(0, max).join('').trim() : '';
}
const count = v => (Number.isSafeInteger(v) && v > 0 ? v : 0);

// A page of this app: from its root, and never another site ('//other', '/\other').
function cleanPath(v) {
  return typeof v === 'string' && v.length <= 500 && /^\/(?![/\\])/.test(v) && !CONTROL_RE.test(v) ? v : null;
}
function cleanHref(v) {
  if (typeof v !== 'string' || v.length > 1000) return null;
  try {
    const u = new URL(v);
    // (A name and password in front of the address can make it look like another site.)
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? u.href : null;
  } catch { return null; }
}
function cleanItem(i) {
  if (!i || typeof i !== 'object' || !Number.isSafeInteger(i.id) || !Number.isSafeInteger(i.at)) return null;
  return {
    id: i.id, app: text(i.app, 40), appName: text(i.appName, 40), kind: text(i.kind, 20) || null,
    title: text(i.title, 100), body: text(i.body, 400), at: i.at, isNew: i.isNew === true,
    action: text(i.action, 20) || null, path: cleanPath(i.path), href: cleanHref(i.href)
  };
}

function createBell({ call, refused = null, log = msg => console.warn(msg), now = Date.now, keepMs = KEEP_MS, freshMs = FRESH_MS, aMinute = A_MINUTE }) {
  const kept = new Map();      // 'session kind' -> { at, answer, asking, listing, round }
  const spent = new Map();     // person -> { since, n }

  const cleanWho = w => (w && typeof w.session === 'string' && SESSION_RE.test(w.session)
    ? { session: w.session, person: String(w.person || w.session) } : { session: '', person: '' });
  const cleanKind = k => (k === 'news' ? 'news' : '');
  const slot = key => {
    const e = kept.get(key) || { at: 0, answer: null, asking: null, listing: null, round: 0 };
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
  const NO_BELL = { on: false, signedIn: false, new: 0 };
  const GUEST = { on: true, signedIn: false, new: 0 };
  const UNKNOWN = { on: null, signedIn: false, new: 0 };
  const TOO_MANY = { status: 429, body: { error: 'Too many tries, wait a minute, then try again.' } };

  function mayAsk(person) {
    if (!person) return true;      // (nobody signed in: one kept answer for everyone, and nothing to read)
    let s = spent.get(person);
    if (!s || now() - s.since >= 60 * 1000) {
      if (spent.size >= CACHE_MAX) for (const [k, v] of spent) if (now() - v.since >= 60 * 1000) spent.delete(k);
      spent.set(person, s = { since: now(), n: 0 });
    }
    return ++s.n <= aMinute;
  }

  // One question. -> { status, data }, with status 0 when ARKS ID can't be reached.
  let told = false;
  async function ask(session, method, path, body) {
    let r;
    try { r = await call(method, path, body); } catch { r = null; }
    const status = r && Number(r.status) || 0;
    if (session && status === 200) told = false;
    if (session && status === 401) {
      if (!told) { told = true; log('The bell: ARKS ID turned down a sign-in this app still has. It has ended there, or the app\'s secret is wrong.'); }
      if (refused) try { refused(session); } catch { /* the bell carries on */ }
    }
    return { status, data: r && r.data };
  }

  // Nobody signed in still asks, now and then: the answer says whether there's a bell at all.
  async function askCount(session, kind) {
    const r = await ask(session, 'GET', `/bell/count${query(session, kind)}`);
    if (r.status === 200 && session && r.data && Number.isSafeInteger(r.data.new)) return { on: true, signedIn: true, new: count(r.data.new) };
    return r.status === 404 ? NO_BELL : r.status === 401 && !session ? GUEST : null;
  }

  async function getCount(rawWho, { kind: rawKind, fresh = false } = {}) {
    const { session, person } = cleanWho(rawWho), kind = cleanKind(rawKind);
    const e = slot(`${session} ${kind}`);
    if (!e.at || now() - e.at >= (fresh && session ? freshMs : keepMs)) {
      if (!e.asking && mayAsk(person)) {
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
      const e = k === kind ? slot(`${session} ${k}`) : kept.get(`${session} ${k}`);
      if (!e) continue;
      e.round++;
      e.asking = e.listing = null;
      if (k === kind) { e.at = now(); e.answer = answer; } else e.at = 0;
    }
  }

  async function getList(rawWho, { kind: rawKind } = {}) {
    const { session, person } = cleanWho(rawWho), kind = cleanKind(rawKind);
    if (!session) return { status: 200, body: { ...(await getCount(null)).body, upTo: 0, items: [] } };
    const e = slot(`${session} ${kind}`);
    if (!e.listing) {
      if (!mayAsk(person)) return TOO_MANY;
      const round = e.round;
      const listing = askList(session, kind).then(({ answer, ...out }) => {
        // (The same as with a count: if they looked while this was on its way, its number is old.)
        if (answer && e.round === round) put(session, kind, answer);
        return out;
      }).finally(() => { if (e.listing === listing) e.listing = null; });
      e.listing = listing;
    }
    return e.listing;
  }
  async function askList(session, kind) {
    const r = await ask(session, 'GET', `/bell${query(session, kind)}`);
    if (r.status === 404) return { status: 200, body: { ...NO_BELL, upTo: 0, items: [] }, answer: NO_BELL };
    if (r.status !== 200 || !r.data || !Array.isArray(r.data.items)) return { status: 502, body: { error: 'The notifications didn\'t load. Wait a moment and try again.' } };
    const answer = { on: true, signedIn: true, new: count(r.data.new) };
    return { status: 200, body: { ...answer, upTo: count(r.data.upTo), items: r.data.items.slice(0, LIST_MAX).map(cleanItem).filter(Boolean) }, answer };
  }

  // upTo comes from the list; tag is the app's own (the person opened the game without the bell).
  async function markSeen(rawWho, body) {
    const { session, person } = cleanWho(rawWho), b = body && typeof body === 'object' ? body : {}, kind = cleanKind(b.kind);
    const byTag = b.tag !== undefined;
    if (byTag === (b.upTo !== undefined) || (byTag ? typeof b.tag !== 'string' || !TAG_RE.test(b.tag) : !Number.isSafeInteger(b.upTo) || b.upTo < 0)) {
      return { status: 400, body: { error: 'Send upTo (from the list) or tag, one of the two.' } };
    }
    if (!session) return { status: 200, body: GUEST };
    if (!mayAsk(person)) return TOO_MANY;
    const r = await ask(session, 'POST', '/bell/seen', { session, ...(byTag ? { tag: b.tag } : { upTo: b.upTo }), ...(kind ? { kind } : {}) });
    const said = r.status === 200 && r.data ? { on: true, signedIn: true, new: count(r.data.new) } : r.status === 404 ? NO_BELL : null;
    if (!said) return { status: 502, body: { error: 'That didn\'t go through. Wait a moment and try again.' } };
    put(session, kind, said);
    return { status: 200, body: said };
  }

  function forget(session) {
    for (const k of ['', 'news']) kept.delete(`${session} ${k}`);
  }

  return { count: getCount, list: getList, seen: markSeen, forget };
}

module.exports = { createBell, cleanItem, KEEP_MS, FRESH_MS, A_MINUTE };
