'use strict';

// Optional: signing in through ARKS ID, a family sign-in service the arcade
// can share with other apps. Off unless ARKS_ID_URL and ARKS_ID_SECRET are set
// in .env; without them the arcade keeps its own profiles, and adult levels are off
// exactly as before (see docs/SETUP.md).
//
// With it on, ARKS ID owns everything about a person:
//   - People sign in on ARKS ID (the arcade never sees a PIN), which sends
//     them back with a one-time code that the arcade's server trades for who
//     they are. Each account is linked to an arcade profile (by name the first
//     time, and the admin can move a link), and the device gets that profile's
//     token, so every game credits scores exactly as before.
//   - Name, role and "name or initials on the boards" come from the account.
//     The arcade's own profile requests switch off.
//   - Adult levels follow the role: a signed-in adult or admin gets a short-
//     lived adult pass, the only thing that unlocks adult levels. Kids, teens
//     and guests can't unlock them.
//   - Guest play is only offered on a device ARKS ID doesn't know, or one an
//     admin owns, so nobody can dodge the adult rules by playing as a guest.
//   - Clips the admin sends go through ARKS ID's clip inbox, so they pop up in
//     whichever app the person opens next.
//   - Feedback goes to ARKS ID's one inbox instead of the Comm Center's, and
//     "My feedback" comes from there (see comm.js).
//   - A TV signs in with a pairing code an admin approves on their phone
//     (contract v26, arcade/tv.js). Its account has the kid role, and it's for
//     adults or for kids (tvFor). An adults' TV counts as an adult. A kids' TV
//     does only while an adult has opened the adult games on it.
//   - A photo or team picture someone picked on ARKS ID shows here too. The
//     arcade's server fetches it from ARKS ID and serves it from the arcade
//     itself (/api/arksid/photo/<profile>), so the browser only ever talks to
//     the arcade. See "Photos" below.

const crypto = require('node:crypto');
const express = require('express');
const db = require('../db');
const adultPin = require('./adult-pin');
const Avatars = require('../public/avatars');
const { photoPath, looksLike, photoAvatar, isPhotoAvatar } = require('./arksid-photo');

const COOKIE = 'arcade_me';
const STATE_COOKIE = 'arcade_state';
const DEVICE_COOKIE = 'arcade_dev';
const COOKIE_MS = 15 * 24 * 60 * 60 * 1000;   // the longest a sign-in lasts; ARKS ID decides sooner
const CHECK_MS = 3 * 60 * 1000;               // re-check with ARKS ID this often
const TV_CHECK_MS = 60 * 1000;                // a TV is asked about more often, so a change to it arrives within a minute
const TV_MISSED_MS = 10 * 1000;               // and after no answer about a TV, not again for this long
const TV_AGAIN_MS = 1000;                     // with adult games open, one missed answer is asked for again after this
const DEVICE_MS = 24 * 60 * 60 * 1000;        // how long "whose device is this?" is remembered
const PASS_MS = 12 * 60 * 60 * 1000;          // how long an adult pass works
// How old a sign-in's last check may be before using its pass asks ARKS ID again (the tests use a short one).
const PASS_CHECK_MS = (process.env.NODE_ENV === 'test' && Number(process.env.TEST_PASS_CHECK_MS)) || CHECK_MS;
const TIMEOUT_MS = 5000;
const PHOTO_MAX = 2 * 1024 * 1024;              // ARKS ID's photos are 256 px, team pictures 512 px
const PHOTO_KEEP_MS = 10 * 60 * 1000;           // a fetched photo is kept in memory this long
const PHOTO_TYPES = ['image/webp', 'image/jpeg', 'image/png'];
const ROLES = ['admin', 'adult', 'teen', 'kid'];
const GROWN_UP = ['admin', 'adult'];

// ---- Settings ----
// ARKS_ID_URL is where people's browsers go to sign in. ARKS_ID_API_URL is
// where the arcade's server reaches it (it can be a home-network address);
// it falls back to ARKS_ID_URL. ARKS_ID_SECRET is the arcade's app secret
// from ARKS ID's settings.
function settings(env = process.env) {
  const url = String(env.ARKS_ID_URL || '').trim().replace(/\/+$/, '');
  const api = String(env.ARKS_ID_API_URL || '').trim().replace(/\/+$/, '') || url;
  const secret = String(env.ARKS_ID_SECRET || '').trim();
  return { url, api, secret, on: !!(url || secret || env.ARKS_ID_API_URL) };
}

// -> a sentence saying what's wrong, or null.
function problem(env = process.env) {
  const s = settings(env);
  if (!s.on) return null;
  if (!s.url || !s.secret) return 'ARKS_ID_URL and ARKS_ID_SECRET go together. Set both to sign in through ARKS ID, or leave both blank.';
  for (const [name, value] of [['ARKS_ID_URL', s.url], ['ARKS_ID_API_URL', s.api]]) {
    let u;
    try { u = new URL(value); } catch { return `${name} has to be an address like https://id.example.com, not "${value}".`; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return `${name} has to start with https:// or http://.`;
  }
  if (s.secret.length < 32) return 'ARKS_ID_SECRET has to be the arcade\'s secret from ARKS ID, 32 or more characters.';
  return null;
}

// ---- Talking to ARKS ID (server to server, never the browser) ----
function createClient(s = settings(), fetchImpl = fetch) {
  if (!s.on || problem({ ARKS_ID_URL: s.url, ARKS_ID_API_URL: s.api, ARKS_ID_SECRET: s.secret })) return null;
  const auth = { Authorization: `Bearer ${s.secret}` };
  const call = (path, init = {}) => fetchImpl(s.api + path, { ...init, headers: { ...auth, ...init.headers }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' });
  const post = (path, body) => call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return {
    url: s.url,
    async token(code) {
      const res = await post('/api/token', { code });
      if (res.status === 400) return null;
      if (!res.ok) throw new Error(`ARKS ID answered ${res.status}`);
      return res.json();
    },
    async session(id, touch) {
      const res = await call(`/api/session/${encodeURIComponent(id)}${touch ? '?touch=1' : ''}`);
      if (!res.ok) throw new Error(`ARKS ID answered ${res.status}`);
      return res.json();
    },
    // A guest's name and avatar, for the Create an account form (v7) -> a token.
    async prefill(name, art) {
      const res = await post('/api/prefill', { name, art });
      if (!res.ok) throw new Error(`ARKS ID answered ${res.status}`);
      const body = await res.json();
      return typeof body.prefill === 'string' && /^[A-Za-z0-9_-]{20,64}$/.test(body.prefill) ? body.prefill : null;
    },
    async device(code) {
      const res = await post('/api/device', { code });
      if (res.status === 400) return null;
      if (!res.ok) throw new Error(`ARKS ID answered ${res.status}`);
      return res.json();
    },
    async sendClip(to, clip) {
      const res = await post('/api/clips', { to, clip });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return { sent: Number(body.sent) || 0 };
      if (res.status === 400 || res.status === 429) return { error: String(body.error || 'ARKS ID didn\'t take that clip.') };
      throw new Error(`ARKS ID answered ${res.status}`);
    },
    async nextClip(sessionId) {
      const res = await call(`/api/clips/${encodeURIComponent(sessionId)}`);
      if (!res.ok) throw new Error(`ARKS ID answered ${res.status}`);
      const body = await res.json();
      return typeof body.clip === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(body.clip) ? body.clip : null;
    },
    // ARKS ID's one feedback inbox (its contract v10): everything under
    // /api/app/feedback, for the shared kit's feedback-relay.js.
    // -> { status, data }. Throws when ARKS ID can't be reached.
    async appFeedback(method, path, body) {
      const init = body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
      const res = await call('/api/app/feedback' + path, init);
      return { status: res.status, data: await res.json().catch(() => ({})) };
    },
    // Status reports for ARKS ID's admin console (its contract v12): path is
    // '/status' or '/event', for the shared kit's status-report.js.
    // -> { status, data }. Throws when ARKS ID can't be reached.
    async appReport(path, body) {
      const res = await post('/api/app' + path, body);
      return { status: res.status, data: await res.json().catch(() => ({})) };
    },
    // Switches and the banner from ARKS ID's admin console (its contract
    // v13): everything under /api/app that the shared kit's switches.js asks
    // for. -> { status, data }. Throws when ARKS ID can't be reached.
    async appCall(method, path, body) {
      const init = body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
      const res = await call('/api/app' + path, init);
      return { status: res.status, data: await res.json().catch(() => ({})) };
    },
    // TVs (its contract v14, and v26): the pairing code sign-in, adult games on a
    // kids' TV, and the trip that makes one setup of a TV enough.
    // The pollToken only ever lives on this server.
    async tvPair() {
      const res = await post('/api/tv/pair', {});
      if (!res.ok) throw new Error(`ARKS ID answered ${res.status}`);
      return res.json();
    },
    async tvPoll(pollToken) {
      const res = await post('/api/tv/pair/poll', { pollToken });
      if (!res.ok) throw new Error(`ARKS ID answered ${res.status}`);
      return res.json();
    },
    // /api/tv/unlock and /api/app/tv/activity, /lock and /open, all with the
    // TV's session -> { status, data }. Throws when ARKS ID can't be reached.
    async tvCall(path, session) {
      const res = await post(path, { session });
      return { status: res.status, data: await res.json().catch(() => ({})) };
    },
    // A photo or team picture, fetched by the arcade's server. Only ARKS ID's
    // own /avatars/ addresses, and only real pictures -> { type, body } or null.
    async photo(image) {
      const p = photoPath(image, s.url);
      if (!p) return null;
      const res = await call(p);
      const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!res.ok || !PHOTO_TYPES.includes(type)) return null;
      const body = Buffer.from(await res.arrayBuffer());
      return body.length && body.length <= PHOTO_MAX && looksLike(type, body) ? { type, body } : null;
    }
  };
}

// Only what the arcade uses from ARKS ID's user, checked and cut to size.
function cleanUser(u) {
  if (!u || typeof u.id !== 'string' || !/^u_[A-Za-z0-9]{1,40}$/.test(u.id)) return null;
  const name = String(u.name || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 16);
  if (!name || !ROLES.includes(u.role)) return null;
  const board = String(u.boardName || '').trim();
  return {
    id: u.id, name, role: u.role, kind: u.kind === 'tv' ? 'tv' : 'person',
    // Who a TV is for (contract v26). Anything but "adults" is kids, and so is a service from before v26.
    tvFor: u.kind === 'tv' ? (u.tvFor === 'adults' ? 'adults' : 'kids') : null,
    initials: /^[A-Z]{1,3}$/.test(board) && board !== name.toUpperCase() ? board : null,
    // The avatar comes from the account too (contract v7): the character they
    // picked there, or their icon in their color. null: leave the profile's own.
    avatar: u.avatar && typeof u.avatar === 'object' ? Avatars.fromAccount(u.avatar) : null,
    // A photo or team picture, if they picked one. It's checked again
    // (photoPath) before the arcade ever fetches it.
    image: u.avatar && typeof u.avatar.image === 'string' && u.avatar.image.length < 300 ? u.avatar.image : null,
    // The Movement switch on their account (contract v20): true = keep avatars that move still.
    still: !!(u.avatar && u.avatar.still === true)
  };
}

const hash = s => crypto.createHash('sha256').update(String(s)).digest('hex');
function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; }
    }
  }
  return null;
}

db.db.exec(`
  CREATE TABLE IF NOT EXISTS arcade_id_accounts (
    user_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    seen_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS arcade_signins (
    token_hash TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    checked_at INTEGER NOT NULL,
    used_at INTEGER NOT NULL
  );
`);
{
  // key: what an adult pass and a profile token name (contract v19). It belongs to the
  // arcade's own sign-in: signing out here and back in gets a new one, even though
  // ARKS ID itself stayed signed in, so an old pass doesn't come back to life.
  const scols = db.db.prepare('PRAGMA table_info(arcade_signins)').all().map(c => c.name);
  if (!scols.includes('key')) {
    db.db.exec('ALTER TABLE arcade_signins ADD COLUMN key TEXT');
    const old = db.db.prepare('SELECT token_hash, session_id FROM arcade_signins').all();
    const setKey = db.db.prepare('UPDATE arcade_signins SET key = ? WHERE token_hash = ?');
    for (const r of old) setKey.run(crypto.createHash('sha256').update(`ap:${r.session_id}`).digest('hex').slice(0, 24), r.token_hash);
  }
  const cols = db.db.prepare('PRAGMA table_info(arcade_profiles)').all().map(c => c.name);
  if (!cols.includes('arksid_user')) db.db.exec('ALTER TABLE arcade_profiles ADD COLUMN arksid_user TEXT');
  const acols = db.db.prepare('PRAGMA table_info(arcade_id_accounts)').all().map(c => c.name);
  if (!acols.includes('image')) db.db.exec('ALTER TABLE arcade_id_accounts ADD COLUMN image TEXT');
  // 'tv' for a TV's own account (contract v14), 'person' for everyone else.
  if (!acols.includes('kind')) db.db.exec("ALTER TABLE arcade_id_accounts ADD COLUMN kind TEXT NOT NULL DEFAULT 'person'");
  // Contract v26: who a TV is for, 'adults' or 'kids'. Empty counts as kids.
  if (!acols.includes('tv_for')) db.db.exec('ALTER TABLE arcade_id_accounts ADD COLUMN tv_for TEXT');
  // Contract v20: the account's Movement switch, so the pages keep avatars still for someone who asked.
  if (!acols.includes('still')) db.db.exec('ALTER TABLE arcade_id_accounts ADD COLUMN still INTEGER NOT NULL DEFAULT 0');
}

function createArksId({ client, now = Date.now, profiles }) {
  // A secret for signing adult passes and the device cookie, made once.
  function secret() {
    let s = db.getSetting('arksid_secret', null);
    if (!s) { s = crypto.randomBytes(32).toString('hex'); db.setSetting('arksid_secret', s); }
    return s;
  }
  const sign = text => crypto.createHmac('sha256', secret()).update(text).digest('base64url');
  const sameSig = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

  // Keeps the account's latest name and role, and its arcade profile in step.
  // -> the arcade profile row.
  function remember(user) {
    const t = now();
    // A picture the arcade would never fetch (another site, an odd path) counts as none.
    const image = user.avatar && user.image && client && photoPath(user.image, client.url) ? user.image : null;
    db.db.prepare(`INSERT INTO arcade_id_accounts (user_id, name, role, seen_at, image, kind, still, tv_for) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET name = excluded.name, role = excluded.role, seen_at = excluded.seen_at, image = excluded.image, kind = excluded.kind, still = excluded.still, tv_for = excluded.tv_for`)
      .run(user.id, user.name, user.role, t, image, user.kind || 'person', user.still ? 1 : 0, user.tvFor || null);
    let p = db.db.prepare('SELECT * FROM arcade_profiles WHERE arksid_user = ?').get(user.id);
    if (!p) {
      // First sign-in: the approved profile with the same name that isn't
      // linked yet, so its scores come along. No match: a new profile.
      p = db.db.prepare("SELECT * FROM arcade_profiles WHERE arksid_user IS NULL AND status = 'approved' AND lower(name) = lower(?) ORDER BY created_at LIMIT 1").get(user.name);
      if (p) db.db.prepare('UPDATE arcade_profiles SET arksid_user = ? WHERE id = ?').run(user.id, p.id);
      else {
        const id = crypto.randomBytes(8).toString('hex');
        db.db.prepare("INSERT INTO arcade_profiles (id, name, avatar, status, arksid_user) VALUES (?, ?, ?, 'approved', ?)").run(id, user.name, user.avatar || profiles.DEFAULT_AVATAR, user.id);
        p = db.db.prepare('SELECT * FROM arcade_profiles WHERE id = ?').get(id);
      }
    }
    // The name, the avatar and the board choice belong to ARKS ID now. A photo or team picture wins over
    // the icon, which stays inside the avatar as what to show if it can't load.
    const avatar = image ? photoAvatar(p.id, image, user.avatar) : user.avatar || p.avatar;
    db.db.prepare(`UPDATE arcade_profiles SET name = ?, avatar = ?, board_show = ?, initials = ?,
      updated_at = datetime('now') WHERE id = ?`)
      .run(user.name, avatar, user.initials ? 'initials' : 'name', user.initials, p.id);
    p = db.db.prepare('SELECT * FROM arcade_profiles WHERE id = ?').get(p.id);
    profiles.syncRambler(p);
    return p;
  }

  // ---- Adult games on a TV (contract v26) ----
  // A TV's account always has the kid role. A TV for adults counts as an adult
  // for adult levels. A TV for kids does while ARKS ID says its session has
  // adultMode set: an adult opened the adult games from their own device, and
  // they close 4 hours after the last game. That's kept in memory only, from
  // the latest session check, so losing touch with ARKS ID means the family
  // games, the safe direction. After a restart the first check asks at once.
  const tvClosed = new Map();   // TV account id -> the `since` of the time someone on the TV closed: it's over here, whatever arrives late
  const tvAsked = new Set();    // TVs asked about since the arcade started
  const tvMissed = new Map();   // TV account id -> when ARKS ID last didn't answer about it
  const tvOpened = new Set();   // TVs whose adult games were open the last time anyone looked
  const tvKnown = new Set();    // TVs ARKS ID has said something about since the arcade started
  const onFamily = [];          // told (profile id, isClosed) when they close
  const rowOf = userId => db.db.prepare('SELECT user_id, kind, tv_for FROM arcade_id_accounts WHERE user_id = ?').get(userId);
  // Can this TV play adult games right now?
  const tvOpen = row => !!row && row.kind === 'tv' && (row.tv_for === 'adults' || !!adultModeOf(row.user_id));
  const tvSignedIn = userId => !!db.db.prepare('SELECT 1 FROM arcade_signins WHERE user_id = ? AND expires_at > ?').get(userId, now());
  // over: its sign-in just ended, so nothing adult is open on it, whoever it was for.
  function look(userId, over = false) {
    const open = !over && tvOpen(rowOf(userId));
    if (open) tvOpened.add(userId); else if (tvOpened.delete(userId)) tellClosed(userId);
    return open;
  }
  function tellClosed(userId) {
    const p = db.db.prepare('SELECT id FROM arcade_profiles WHERE arksid_user = ?').get(userId);
    if (p) for (const fn of onFamily) fn(p.id, () => !tvSignedIn(userId) || !tvOpen(rowOf(userId)));
  }
  // (The 4 hours can run out with nobody asking.)
  const looker = setInterval(() => { for (const id of [...tvOpened]) look(id); }, 15 * 1000);
  if (typeof looker.unref === 'function') looker.unref();
  // What ARKS ID just said about a TV. (Who it's for came in with remember().)
  function heard(user, adultMode) {
    if (user.kind !== 'tv') return;
    tvAsked.add(user.id);
    tvMissed.delete(user.id);
    // The lobbies come back after a restart, and what was open on a TV doesn't. So a first answer that says the adult
    // games aren't open counts as them closing.
    const first = !tvKnown.has(user.id);
    tvKnown.add(user.id);
    noteAdultMode(user.id, adultMode);
    if (first && !tvOpen(rowOf(user.id))) tellClosed(user.id);
  }
  // Its sign-in ended.
  function tvOver(userId) {
    tvAdult.delete(userId);
    const first = !tvKnown.has(userId);
    tvKnown.add(userId);
    look(userId, true);
    if (first) tellClosed(userId);
  }
  const tvAdult = new Map();   // TV account id -> { until, since, by }
  function cleanAdultMode(m) {
    if (!m || typeof m !== 'object' || !(Number(m.until) > now())) return null;
    const by = m.by && typeof m.by === 'object' ? String(m.by.name || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 20) : '';
    return { until: Number(m.until), since: Number(m.since) || now(), by: by ? { name: by } : null };
  }
  function noteAdultMode(userId, m) {
    let clean = cleanAdultMode(m);
    if (clean && tvClosed.get(userId) === clean.since) clean = null;
    if (clean) tvAdult.set(userId, clean); else tvAdult.delete(userId);
    look(userId);
    return clean;
  }
  function adultModeOf(userId) {
    const m = tvAdult.get(userId);
    if (m && m.until > now()) return m;
    tvAdult.delete(userId);
    return null;
  }

  // Back to the family games, on the TV itself. It counts here at once, and an answer that was already on its way
  // (or ARKS ID not hearing about it) doesn't open them again. An adult opening them again does.
  function closeAdult(userId) {
    const m = adultModeOf(userId);
    if (m) tvClosed.set(userId, m.since);
    noteAdultMode(userId, null);
  }

  // ARKS ID says who a TV is for outside a session check (asking for a code on an adults' TV).
  function noteTvFor(userId, tvFor) {
    db.db.prepare("UPDATE arcade_id_accounts SET tv_for = ? WHERE user_id = ? AND kind = 'tv'").run(tvFor === 'adults' ? 'adults' : 'kids', userId);
    return look(userId);
  }

  function start(traded) {
    const user = cleanUser(traded && traded.user);
    if (!user || typeof traded.sessionId !== 'string' || !/^s_[A-Za-z0-9]{1,64}$/.test(traded.sessionId)) return null;
    // Set up again somewhere else: the sign-in it had is over, and so is what was open with it.
    if (user.kind === 'tv' && db.db.prepare('SELECT 1 FROM arcade_signins WHERE user_id = ? AND session_id != ?').get(user.id, traded.sessionId)) tvOver(user.id);
    remember(user);
    heard(user, traded.adultMode);
    const token = crypto.randomBytes(32).toString('base64url');
    db.db.prepare('DELETE FROM arcade_signins WHERE expires_at < ?').run(now() - DEVICE_MS);
    // A second record of the same sign-in (the page signed in again by itself) keeps
    // its key, so passes made a moment ago still work. After a sign-out here, a new one.
    const prev = db.db.prepare('SELECT key FROM arcade_signins WHERE session_id = ? AND key IS NOT NULL LIMIT 1').get(traded.sessionId);
    // A TV is one device, so signing it in again leaves no earlier record of it behind.
    if (user.kind === 'tv') db.db.prepare('DELETE FROM arcade_signins WHERE user_id = ?').run(user.id);
    const key = prev ? prev.key : crypto.randomBytes(12).toString('hex');
    db.db.prepare('INSERT INTO arcade_signins (token_hash, session_id, user_id, expires_at, checked_at, used_at, key) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(hash(token), traded.sessionId, user.id, Number(traded.expiresAt) || now() + CHECK_MS, now(), now(), key);
    return { token };
  }

  // Who this device is signed in as: { account, profile, sessionId } or null.
  // Checks with ARKS ID every few minutes, so a sign-out, rename or role
  // change there reaches the arcade quickly. If ARKS ID can't be reached, a
  // sign-in keeps working until it would have ended anyway.
  // within: how old the last check may be, in milliseconds (a TV showing an
  // unlock code asks every couple of seconds).
  // quiet: a page left open is asking, so it doesn't count as anyone using the arcade.
  async function current(req, { fresh = false, within = CHECK_MS, quiet = false } = {}) {
    const token = readCookie(req, COOKIE);
    if (!token || token.length > 100) return null;
    const row = db.db.prepare('SELECT * FROM arcade_signins WHERE token_hash = ?').get(hash(token));
    if (!row) return null;
    if (!quiet) db.db.prepare('UPDATE arcade_signins SET used_at = ? WHERE token_hash = ?').run(now(), row.token_hash);
    // fresh: the person just changed something on their ARKS ID account page,
    // so ask now instead of waiting for the next check (at most every 5 seconds).
    const known = rowOf(row.user_id), isTv = !!known && known.kind === 'tv';
    const age = now() - row.checked_at;
    const due = isTv ? (age > Math.min(within, TV_CHECK_MS) || !tvAsked.has(row.user_id)) && now() - (tvMissed.get(row.user_id) || 0) > TV_MISSED_MS
      : age > Math.min(within, CHECK_MS) || (fresh && age > 5000);
    if (client && (due || now() >= row.expires_at)) {
      let s = null;
      const ask = async () => { try { s = await client.session(row.session_id, !quiet); } catch { /* unreachable */ } };
      await ask();
      // One lost answer shouldn't end a game people are in the middle of.
      if (!s && isTv && tvAdult.has(row.user_id)) { await new Promise(r => setTimeout(r, TV_AGAIN_MS)); await ask(); }
      const user = s && s.valid ? cleanUser(s.user) : null;
      if (s && (!s.valid || !user || user.id !== row.user_id)) { endSession(row.session_id); end(token); return null; }
      // Losing touch with ARKS ID puts a kids' TV back on the family games.
      if (!s && isTv) { tvAdult.delete(row.user_id); tvAsked.add(row.user_id); tvMissed.set(row.user_id, now()); }
      if (user) {
        remember(user);
        heard(user, s.adultMode);
        row.expires_at = Number(s.expiresAt) || row.expires_at;
        db.db.prepare('UPDATE arcade_signins SET expires_at = ?, checked_at = ? WHERE token_hash = ?').run(row.expires_at, now(), row.token_hash);
      }
    }
    if (now() >= row.expires_at) { end(token); if (isTv) tvOver(row.user_id); return null; }
    const account = db.db.prepare('SELECT * FROM arcade_id_accounts WHERE user_id = ?').get(row.user_id);
    const profile = db.db.prepare("SELECT * FROM arcade_profiles WHERE arksid_user = ? AND status = 'approved'").get(row.user_id);
    if (!account || !profile) { end(token); return null; }
    const tv = account.kind === 'tv';
    return { account, profile, sessionId: row.session_id, key: row.key, tv,
      ...(tv ? { tvFor: account.tv_for === 'adults' ? 'adults' : 'kids', adultMode: adultModeOf(account.user_id), adultOpen: look(account.user_id) } : { adultMode: null }) };
  }
  // Who's signed in as far as the arcade already knows, without asking and without counting as use, so a page
  // left open that asks something every minute (the bell) doesn't keep anyone signed in.
  function glance(req) {
    const token = readCookie(req, COOKIE);
    if (!token || token.length > 100) return null;
    const row = db.db.prepare(`SELECT s.session_id, a.user_id, a.kind, p.id AS profile_id FROM arcade_signins s JOIN arcade_id_accounts a ON a.user_id = s.user_id
      JOIN arcade_profiles p ON p.arksid_user = s.user_id AND p.status = 'approved'
      WHERE s.token_hash = ? AND s.expires_at > ?`).get(hash(token), now());
    return row ? { userId: row.user_id, profileId: row.profile_id, sessionId: row.session_id, tv: row.kind === 'tv' } : null;
  }
  function end(token) {
    if (token) db.db.prepare('DELETE FROM arcade_signins WHERE token_hash = ?').run(hash(token));
  }
  // One sign-in can have more than one record here: the cookie ran out and the
  // page signed in again by itself, or someone followed Sign in twice. When the
  // sign-in ends, all of its records go together, so nothing of it is left to
  // keep an adult pass working.
  const onEnd = [];   // told when a sign-in ends, to forget what was kept for it
  function endSession(sessionId) {
    if (!sessionId) return;
    const tvs = db.db.prepare("SELECT DISTINCT s.user_id FROM arcade_signins s JOIN arcade_id_accounts a ON a.user_id = s.user_id WHERE s.session_id = ? AND a.kind = 'tv'").all(sessionId);
    db.db.prepare('DELETE FROM arcade_signins WHERE session_id = ?').run(sessionId);
    for (const tv of tvs) tvOver(tv.user_id);
    for (const fn of onEnd) fn(sessionId);
  }

  // ---- The adult pass ----
  // "ap.<profile id>.<expires>.<sign-in>.<signature>". It's checked against the
  // linked account's role every time, so a role change takes effect at once.
  // It also names the sign-in it was made for, and only works while that
  // sign-in is still going: signing out ends the pass, in that tab and
  // anywhere else it was copied to.
  // key: the sign-in's own key (arcade_signins.key), from current().
  function passFor(profile, key) {
    const exp = now() + PASS_MS;
    const body = `ap.${profile.id}.${exp}.${key}`;
    return `${body}.${sign(body)}`;
  }
  // A pass can be used from a page that never asks who's signed in (a game left
  // open in a tab), so a sign-in that ended at ARKS ID would go unnoticed there.
  // Using a pass is therefore also a moment to ask ARKS ID about its sign-in,
  // when nobody has for a few minutes. That happens in the background: this
  // request is answered as things stand, and a sign-in that turns out to be
  // over is gone before the next one.
  // What ARKS ID answers is taken in the same way current() takes it: a sign-in
  // that's over (or isn't this person's anymore) ends, and otherwise the
  // person's latest role and name are kept, so a role change arrives this way
  // too. If ARKS ID can't be reached, it isn't asked again for half a minute.
  const checking = new Set();
  let askAgainAt = 0;
  function checkSoon(sessionId, checkedAt, wait = PASS_CHECK_MS) {
    if (!client || now() - checkedAt <= wait || now() < askAgainAt || checking.has(sessionId)) return;
    checking.add(sessionId);
    client.session(sessionId, false).then(s => {
      const held = db.db.prepare('SELECT user_id FROM arcade_signins WHERE session_id = ? LIMIT 1').get(sessionId);
      if (!s || !held) return;
      const user = s.valid ? cleanUser(s.user) : null;
      if (!user || user.id !== held.user_id) { endSession(sessionId); return; }
      remember(user);
      heard(user, s.adultMode);
      db.db.prepare('UPDATE arcade_signins SET expires_at = COALESCE(?, expires_at), checked_at = ? WHERE session_id = ?')
        .run(Number(s.expiresAt) || null, now(), sessionId);
    }).catch(() => { askAgainAt = now() + 30 * 1000; /* ARKS ID is away: the sign-in keeps working until it would have ended anyway */ })
      .finally(() => checking.delete(sessionId));
  }
  // A profile token only counts on the device that is signed in as that person
  // (arcade/token-device.js): this says which sign-in a request's cookie belongs to.
  // A sign-in lasts 15 days since it was last used, so the cookie's own 15 days start
  // again while it's in use: when a page asks who's signed in, and at most once a day
  // when a request carries this device's token. A page left open and still used keeps
  // its sign-in, the way the sign-in service keeps the session going. (How long the
  // sign-in itself lasts is still the service's answer, asked as before.)
  const renewed = new Map();   // the cookie's fingerprint -> when its 15 days last started again
  const RENEW_MS = 24 * 60 * 60 * 1000;
  // always: the page just asked who's signed in and was told (current() said so).
  // profileToken: the token the request carried; the cookie is only sent again for one
  // that really is this sign-in's (it verifies), and for a sign-in that hasn't ended.
  function renewCookie(req, res, { always = false, profileToken = null } = {}) {
    const token = readCookie(req, COOKIE);
    if (!token || token.length > 100 || res.headersSent) return;
    const h = hash(token);
    if (!always) {
      if (now() - (renewed.get(h) || 0) < RENEW_MS) return;
      if (!db.db.prepare('SELECT 1 FROM arcade_signins WHERE token_hash = ? AND expires_at > ?').get(h, now())) return;
      if (!profiles.verify(profileToken)) return;
    }
    if (renewed.size > 5000) renewed.clear();
    renewed.set(h, now());
    res.cookie(COOKIE, token, cookieOpts(req, { maxAge: COOKIE_MS }));
  }
  require('./token-device').use(req => {
    const token = readCookie(req, COOKIE);
    if (!token || token.length > 100) return null;
    const row = db.db.prepare('SELECT key FROM arcade_signins WHERE token_hash = ?').get(hash(token));
    return row && row.key ? row.key : null;
  }, (req, res, profileToken) => renewCookie(req, res, { profileToken }));
  // A profile token names its sign-in (arcade/profiles.js); it works while that sign-in does.
  // Using one also asks ARKS ID about that sign-in in the background (checkSoon), like
  // the adult pass, so a sign-in that ended there ends the token soon after.
  require('./profiles').useSignins((profile, key) => {
    if (!profile.arksid_user) return false;
    const s = db.db.prepare('SELECT session_id, checked_at, key FROM arcade_signins WHERE user_id = ? AND expires_at > ?').all(profile.arksid_user, now())
      .find(x => x.key === key);
    if (!s) return false;
    checkSoon(s.session_id, s.checked_at);
    return true;
  });
  // A guest's pass: "ag.<expires>.<signature>". A guest is anyone who isn't signed
  // in on a device that isn't a kid's or a teen's (checked when it's handed out).
  function guestPass() {
    const body = `ag.${now() + PASS_MS}`;
    return `${body}.${sign(body)}`;
  }
  function passOk(pass) {
    const g = /^(ag\.(\d{10,16}))\.([A-Za-z0-9_-]{43})$/.exec(String(pass || ''));
    if (g) return Number(g[2]) >= now() && sameSig(g[3], sign(g[1]));
    const m = /^(ap\.([0-9a-f]{16})\.(\d{10,16})\.([0-9a-f]{24}))\.([A-Za-z0-9_-]{43})$/.exec(String(pass || ''));
    if (!m || Number(m[3]) < now() || !sameSig(m[5], sign(m[1]))) return false;
    const row = db.db.prepare(`SELECT a.role, a.kind, a.user_id, a.tv_for FROM arcade_profiles p JOIN arcade_id_accounts a ON a.user_id = p.arksid_user
      WHERE p.id = ? AND p.status = 'approved'`).get(m[2]);
    if (!row) return false;
    const signins = db.db.prepare('SELECT session_id, checked_at, key FROM arcade_signins WHERE user_id = ? AND expires_at > ?').all(row.user_id, now())
      .filter(s => s.key === m[4]);
    if (!signins.length) return false;
    checkSoon(signins[0].session_id, Math.max(...signins.map(s => s.checked_at)), row.kind === 'tv' ? Math.min(PASS_CHECK_MS, TV_CHECK_MS) : PASS_CHECK_MS);
    // A TV for adults, or a kids' TV while an adult has the adult games open: a pass handed
    // out earlier stops working the moment that's over.
    if (row.kind === 'tv') return tvOpen(row);
    return GROWN_UP.includes(row.role);
  }

  // Is this sign-in still on record here, and is its account still an adult's
  // (never a TV)? Asked for a seat in a lobby its host is turning adult.
  function adultSignin(sessionId) {
    const row = db.db.prepare(`SELECT a.role, a.kind FROM arcade_signins s JOIN arcade_id_accounts a ON a.user_id = s.user_id
      WHERE s.session_id = ? AND s.expires_at > ? LIMIT 1`).get(String(sessionId || ''), now());
    return !!row && row.kind !== 'tv' && GROWN_UP.includes(row.role);
  }

  // ---- Whose device is this? (for guest play) ----
  // Remembered in a signed cookie for a day: known, and the owner's role.
  function deviceCookie(result) {
    const v = `${result.known ? 1 : 0}.${result.known && ROLES.includes(result.owner && result.owner.role) ? result.owner.role : '-'}.${now() + DEVICE_MS}`;
    return `${v}.${sign('dev.' + v)}`;
  }
  function deviceFrom(req) {
    const m = /^(([01])\.([a-z-]+)\.(\d+))\.([A-Za-z0-9_-]{43})$/.exec(readCookie(req, DEVICE_COOKIE) || '');
    if (!m || Number(m[4]) < now() || !sameSig(m[5], sign('dev.' + m[1]))) return null;
    return { known: m[2] === '1', ownerRole: m[3] === '-' ? null : m[3] };
  }

  // ---- Routes ----
  const cookieOpts = (req, extra) => ({ httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/', ...extra });
  // The sign-in cookie's name and options, for the TV's pairing (arcade/tv.js).
  const signinCookie = req => [COOKIE, cookieOpts(req, { maxAge: COOKIE_MS })];
  // A path on this site to come back to; anything else becomes the home page.
  const cleanReturn = v => {
    const s = String(v || '/');
    return /^\/(?![/\\])[A-Za-z0-9._~\-/?=&%#]{0,300}$/.test(s) ? s : '/';
  };
  function newState(req, res, start = '') {
    const state = start + crypto.randomBytes(24).toString('base64url');
    res.cookie(STATE_COOKIE, state, cookieOpts(req, { maxAge: 10 * 60 * 1000, path: '/auth' }));
    return state;
  }
  // A TV's trip through ARKS ID (contract v26, arcade/tv.js), which makes one setup of it enough. It comes
  // back through the callback like any sign-in, with TV_TRIP in front of its state.
  const TV_TRIP = 'tvtrip_';
  const tripUrl = (req, res, openUrl, ret) => `${openUrl}&return=${encodeURIComponent(cleanReturn(ret))}&state=${newState(req, res, TV_TRIP)}`;
  let onTrip = null;   // told (req, res, sessionId) when a trip worked
  function arksIdUrl(req, res, page, ret, extra = '') {
    const state = newState(req, res);
    return `${client.url}/${page}?app=arcade&return=${encodeURIComponent(cleanReturn(ret))}&state=${state}${extra}`;
  }
  // silent=1 (contract v8): someone already signed in to ARKS ID comes back
  // signed in here with no tap; anyone else comes straight back, no page.
  function toArksId(req, res, page) {
    res.set('Cache-Control', 'no-store');
    if (!client) return res.redirect(303, '/');
    res.redirect(303, arksIdUrl(req, res, page, req.query.return, page === 'signin' && req.query.silent === '1' ? '&silent=1' : ''));
  }

  function routes() {
    const router = express.Router();
    router.get('/auth/signin', (req, res) => toArksId(req, res, 'signin'));
    router.get('/auth/device', (req, res) => toArksId(req, res, 'device'));
    // A guest making an account: { name, avatar, return } -> { url }. The name
    // and avatar they played with are handed to ARKS ID server to server, so
    // the sign-up form starts with them and they never ride in a web address.
    // If that fails, the plain sign-in page is fine.
    router.post('/auth/signup', express.json({ limit: '2kb' }), async (req, res) => {
      res.set('Cache-Control', 'no-store');
      if (!client) return res.status(404).json({ error: 'Signing in isn\'t set up on this arcade.' });
      const b = req.body || {};
      const name = String(b.name || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 16);
      const art = typeof b.avatar === 'string' && Avatars.valid(b.avatar) && !b.avatar.startsWith('arks:') ? b.avatar : null;
      let token = null;
      if (name || art) { try { token = await client.prefill(name, art); } catch { /* unreachable: no prefill */ } }
      res.json({ url: arksIdUrl(req, res, 'signin', b.return, token ? `&prefill=${token}` : '') });
    });

    // Back from ARKS ID with a sign-in code, or a "whose device" code.
    router.get('/auth/callback', async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const state = readCookie(req, STATE_COOKIE);
      res.clearCookie(STATE_COOKIE, { path: '/auth' });
      const back = cleanReturn(req.query.return);
      const code = String(req.query.code || req.query.device || '');
      const ok = client && state && req.query.state === state && /^[A-Za-z0-9_-]{20,100}$/.test(code);
      if (req.query.device !== undefined) {
        let result = null;
        if (ok) { try { result = await client.device(code); } catch { /* unreachable */ } }
        // Not sure whose device it is: treat it as a family member's, so guest
        // play stays off rather than on by mistake.
        res.cookie(DEVICE_COOKIE, deviceCookie(result || { known: true, owner: null }), cookieOpts(req, { maxAge: DEVICE_MS }));
        return res.redirect(303, back);
      }
      // A silent try for someone who isn't signed in to ARKS ID: back where they were.
      if (client && state && req.query.state === state && req.query.error === 'signin_needed') return res.redirect(303, back);
      // A TV is signed in here already, so a trip that didn't work out changes nothing: it carries on.
      // (Known by the state that came back too, when this browser's cookie is gone. That only decides where it lands.)
      const trip = !!state && state.startsWith(TV_TRIP), landed = trip || String(req.query.state || '').startsWith(TV_TRIP);
      if (!ok) return res.redirect(303, landed ? back : '/?signin=failed');
      let traded = null;
      try { traded = await client.token(code); } catch { return res.redirect(303, trip ? back : '/?signin=unreachable'); }
      if (trip) {
        const here = glance(req);
        if (!here || !here.tv || !traded || !traded.user || traded.user.id !== here.userId || traded.sessionId !== here.sessionId) return res.redirect(303, back);
      }
      const started = traded && start(traded);
      if (trip && started && onTrip) onTrip(req, res, traded.sessionId);
      if (!started) return res.redirect(303, trip ? back : '/?signin=failed');
      // This browser's new sign-in takes the place of the one its cookie pointed to. If
      // that was a different sign-in at ARKS ID, nothing of the old one is kept here.
      const before = readCookie(req, COOKIE);
      if (before && before.length <= 100) {
        const old = db.db.prepare('SELECT session_id FROM arcade_signins WHERE token_hash = ?').get(hash(before));
        if (old && old.session_id !== traded.sessionId) endSession(old.session_id);
        end(before);
      }
      res.cookie(COOKIE, started.token, cookieOpts(req, { maxAge: COOKIE_MS }));
      res.redirect(303, back);
    });

    // Signing out of the arcade signs out of ARKS ID too, and this phone stops
    // getting that person's notifications (arcade/push.js), first, while the
    // sign-in still counts.
    router.post('/auth/signout', async (req, res) => {
      const token = readCookie(req, COOKIE);
      const row = token && token.length <= 100 ? db.db.prepare('SELECT session_id FROM arcade_signins WHERE token_hash = ?').get(hash(token)) : null;
      // Someone banned from the lobbies doesn't come straight back as a guest (arcade/removals.js).
      try { const me = glance(req); require('./removals').signingOut(req, res, me && me.profileId); } catch { /* signing out goes on */ }
      if (client && row) {
        try { await client.appCall('POST', '/push/unsubscribe', { session: row.session_id }); } catch { /* ARKS ID away: the page also unsubscribes the browser itself (public/profile.js) */ }
      }
      if (row) endSession(row.session_id);
      end(token);
      // The admin page's cookie goes with the sign-in.
      require('./admin-session').end(req, res);
      res.clearCookie(COOKIE, { path: '/' }).set('Cache-Control', 'no-store')
        // The arcade only, on this device (ARKS ID contract v19): ARKS ID and the
        // other apps stay signed in, so Sign in brings you back in one tap.
        .json({ next: '/' });
    });

    // Who's playing on this device, for every page (public/profile.js).
    router.get('/api/arksid/me', async (req, res) => {
      res.set('Cache-Control', 'no-store');
      if (!client) return res.json({ on: false });
      const me = await current(req, { fresh: req.query.fresh === '1' });
      const dev = deviceFrom(req);
      const out = {
        on: true, accountUrl: `${client.url}/`, deviceChecked: !!dev,
        // Guests only on a device no family member owns, or an admin's.
        guestAllowed: !!dev && (!dev.known || dev.ownerRole === 'admin'),
        signedIn: !!me
      };
      if (me) {
        renewCookie(req, res, { always: true });
        const p = profiles.pub(me.profile);
        Object.assign(out, { profile: p, token: profiles.tokenFor(me.profile, me.key), role: me.account.role, adult: GROWN_UP.includes(me.account.role), still: !!me.account.still });
        // A TV (contract v26) counts as an adult when it's for adults, or while an adult has the adult games open.
        if (me.tv) Object.assign(out, { tv: true, adult: me.adultOpen, tvFor: me.tvFor, adultMode: me.adultMode });
      }
      res.json(out);
    });

    // For a page left open, which asks now and then whether the person it was opened as is still the one signed in.
    // Neither question keeps anyone signed in, whoever that is by now. The first is only a glance at what the arcade
    // already knows. When it says no, the second makes sure, and says who's signed in instead.
    router.get('/api/arksid/still', (req, res) => {
      const me = client ? glance(req) : null;
      res.set('Cache-Control', 'no-store').json({ on: !!client, same: !!me && me.profileId === String(req.query.as || '') });
    });
    router.get('/api/arksid/now', async (req, res) => {
      const me = client ? await current(req, { quiet: true }) : null;
      res.set('Cache-Control', 'no-store').json({ on: !!client, who: me ? { id: me.profile.id, name: profiles.pub(me.profile).name } : null });
    });

    // A person's photo or team picture, fetched from ARKS ID server to server
    // and served from here, so the page never loads anything from another
    // site. Only for someone signed in with ARKS ID or the admin: guests see
    // the person's icon instead, so family photos aren't shown to visitors.
    const photos = new Map();   // image address -> { type, body, at }
    router.get('/api/arksid/photo/:profileId', async (req, res) => {
      const nope = () => res.status(404).set('Cache-Control', 'no-store').end();
      if (!client || !/^[A-Za-z0-9]{1,40}$/.test(req.params.profileId)) return nope();
      if (!(await current(req)) && !(await require('./admin-session').isAdminNow(req))) return nope();
      const row = db.db.prepare(`SELECT a.image FROM arcade_profiles p JOIN arcade_id_accounts a ON a.user_id = p.arksid_user
        WHERE p.id = ? AND p.status = 'approved'`).get(req.params.profileId);
      if (!row || !row.image) return nope();
      let pic = photos.get(row.image);
      if (!pic || now() - pic.at > PHOTO_KEEP_MS) {
        photos.delete(row.image);
        let got = null;
        try { got = await client.photo(row.image); } catch { got = null; }
        if (!got) return nope();
        pic = { ...got, at: now() };
        if (photos.size >= 100) photos.delete(photos.keys().next().value);
        photos.set(row.image, pic);
      }
      // The address changes with each new picture (?v=), so the browser can keep it a while.
      res.set({ 'Content-Type': pic.type, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' }).send(pic.body);
    });

    // The adult pass, which goes where the PIN used to. Everyone gets one but a
    // kid's or a teen's device (the maintainer, 2026-11-15), and a kids' TV until an adult
    // opens the adult games on it: adults, adults' TVs and guests.
    router.post('/api/arksid/adult-pass', async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const { KID_LINE, tvLine, familyTv } = require('./adult-join');
      const KID = { error: KID_LINE };
      const me = client ? await current(req) : null;
      if (client && await familyTv(req)) return res.status(403).json({ error: await tvLine(req) });
      if (me) {
        if (!me.tv && !GROWN_UP.includes(me.account.role)) return res.status(403).json(KID);
        return res.json({ pass: passFor(me.profile, me.key) });
      }
      const dev = deviceFrom(req);
      if (dev && dev.known && dev.ownerRole && !GROWN_UP.includes(dev.ownerRole)) return res.status(403).json(KID);
      res.json({ pass: guestPass() });
    });
    return router;
  }

  return { routes, current, glance, whenEnded: fn => { onEnd.push(fn); }, whenFamily: fn => { onFamily.push(fn); }, whenTrip: fn => { onTrip = fn; }, recheck: sessionId => checkSoon(sessionId, 0), remember, start, end, passOk, passFor, adultSignin, deviceFrom, client, noteAdultMode, closeAdult, noteTvFor, tripUrl, cleanReturn, signinCookie };
}

module.exports = { settings, problem, createClient, createArksId, cleanUser, photoPath, photoAvatar, isPhotoAvatar, COOKIE, DEVICE_COOKIE, GROWN_UP };
