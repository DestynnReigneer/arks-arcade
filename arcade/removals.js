'use strict';

// A host taking a player out of a lobby, for every game that has Remove Player
// (Chess, Know-It-All and the party card games). One place for the rules, so no
// game has its own copy:
//
//   - The host has to say why: one of the reasons below, what happened when the
//     reason is Other, and a note for the admin. A screenshot is optional.
//   - A kid's or a teen's device can't remove anyone (arcade/adult-join.js says
//     whose device it is). Adults and guests can.
//   - Every removal is written down with the lobby's whole chat as it was, and
//     the last line of that log is the removal itself.
//   - The removed player can open the chat log and the screenshot of their own
//     removal. So can the host who made it, and the admin. The note is only ever
//     the admin's.
//   - The admin page lists every removal; a host sees their own.
//
// Who someone is: their profile when they have one (X-Profile-Token), and this
// device, which gets a random key of its own in a cookie the page can't read,
// signed by the arcade so nobody can make one up. A guest has no profile, so a
// guest is their device. A record made for a profile is only ever that profile's:
// being on the same device isn't enough to open it.
//
// A kid's or a teen's lobby stays one: what kind of device made the lobby is kept
// with the host's seat, so the seat's token sent from somewhere else can't remove.
//
// Screenshots: up to five with one removal, 2 MB each after the page has shrunk
// them, kept in a table of their own (removal_pictures) that no list ever reads.
// A guest who hosts adds 15 a day (counted by device and by address), a signed-in
// host 50, and the arcade keeps 200 MB in all. Past that a removal goes in without
// its screenshots, the admin page says so, and the admins are told once each time
// the store fills. The admin can delete one screenshot, one removal, every
// screenshot, or every removal, from the admin page.
//
// Each game registers how to look a seat up and how to take it out:
//   register(game, { title, remove(code, playerId, token, seat, made) })
// made({ host, player, room }) writes the record and gives back { id }.
//
// Records, chat logs and screenshots are kept for 90 days.

const crypto = require('node:crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const adultJoin = require('./adult-join');

const KEEP_MS = 90 * 24 * 60 * 60 * 1000;
const NOTE_MAX = 500;
const OTHER_MAX = 200;
const PICTURES_MAX = process.env.NODE_ENV === 'test' && Number(process.env.REMOVAL_PICTURES_MAX_BYTES) > 0
  ? Number(process.env.REMOVAL_PICTURES_MAX_BYTES)   // the tests try a tiny cap
  : 200 * 1024 * 1024;                    // all the screenshots together
const ONE_PICTURE = 2 * 1024 * 1024;      // one screenshot, after the page has shrunk it
const PICTURES_EACH = 5;                  // with one removal
const BODY_LIMIT = '15mb';                // five of them as text, and the rest of the card
const PICTURES_A_DAY = { adult: 50, guest: 15 };
const FULL_FLAG = 'removals_pictures_full';          // the admins were told; re-armed at nine tenths
const DROPPED_FLAG = 'removals_pictures_dropped';    // a removal lost its screenshots for lack of room: how big the store was then
// Every column but the two big ones (the screenshot and the chat log), which only their own routes read.
const COLS = 'id, at, game, title, room, host_name, host_profile, host_dev, player_name, player_profile, player_dev, reason, other, note, picture_type, seen, (SELECT GROUP_CONCAT(p.id) FROM removal_pictures p WHERE p.removal_id = removals.id) AS shots';
const DEV_COOKIE = 'arcade_seat';
const DEV_MS = 365 * 24 * 60 * 60 * 1000;

// The reasons, in the order the card lists them. `why` finishes "Dest removed
// Sam ...", and `you` finishes "Dest removed you from the lobby ..." where that
// reads differently (the maintainer's words for the two that blame nobody).
// Other has neither, since the host said it in their own words, and the
// sentence stops before it.
const REASONS = [
  ['rude', 'Being rude', 'for being rude'],
  ['swearing', 'Swearing', 'for swearing'],
  ['cheating', 'Cheating', 'for cheating'],
  ['stalling', 'Stalling', 'for stalling'],
  ['spam', 'Spamming the chat', 'for spamming the chat'],
  ['ruining', 'Ruining the game', 'for ruining the game'],
  ['name', 'Using a rude name or picture', 'for using a rude name or picture'],
  ['pretending', 'Pretending to be someone else', 'for pretending to be someone else'],
  ['away', 'Away or not playing', 'because they were away or not playing', 'because you were away or not playing'],
  ['room', 'Making room for someone', 'to make room for someone'],
  ['other', 'Other', '']
].map(([id, label, why, you]) => ({ id, label, why, you: you || why }));
const reasonOf = id => REASONS.find(r => r.id === id) || null;
const whyOf = id => (reasonOf(id) || { why: '' }).why;
const whyYouOf = id => (reasonOf(id) || { you: '' }).you;

db.db.exec(`
  CREATE TABLE IF NOT EXISTS removals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    game TEXT NOT NULL,
    title TEXT NOT NULL,
    room TEXT NOT NULL,
    host_name TEXT NOT NULL,
    host_profile TEXT,
    host_dev TEXT,
    player_name TEXT NOT NULL,
    player_profile TEXT,
    player_dev TEXT,
    reason TEXT NOT NULL,
    other TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL,
    picture BLOB,
    picture_type TEXT,
    host_fp TEXT,
    host_kind TEXT,
    chat TEXT NOT NULL DEFAULT '[]',
    seen INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS removals_player ON removals (player_profile, player_dev);
  CREATE INDEX IF NOT EXISTS removals_host ON removals (host_profile, host_dev);
`);

db.db.exec(`
  CREATE TABLE IF NOT EXISTS removal_pictures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    removal_id INTEGER NOT NULL,
    picture BLOB NOT NULL,
    type TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS removal_pictures_removal ON removal_pictures (removal_id);
`);
// A removal saved when there was one screenshot, kept in its own row: it moves to the table.
// Both steps or neither: a stop between them would copy the same screenshot again at the next start.
function moveOldPictures() {
  db.db.exec('BEGIN');
  try {
    db.db.exec(`INSERT INTO removal_pictures (removal_id, picture, type) SELECT id, picture, COALESCE(picture_type, 'jpg') FROM removals WHERE picture IS NOT NULL;
      UPDATE removals SET picture = NULL WHERE picture IS NOT NULL;`);
    db.db.exec('COMMIT');
  } catch (e) {
    try { db.db.exec('ROLLBACK'); } catch { /* nothing was open */ }
    throw e;
  }
}
moveOldPictures();
// (A database from before host_fp was added gets the column.)
try { db.db.exec('ALTER TABLE removals ADD COLUMN host_fp TEXT'); } catch { /* it's there */ }
try { db.db.exec('ALTER TABLE removals ADD COLUMN host_kind TEXT'); } catch { /* it's there */ }

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}
const KID_LINE = 'Removing players isn\'t available on a kid\'s account.';
const clean = (raw, max) => String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// ---- who is asking ----------------------------------------------------------------------------------
function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return rest.join('=');
  }
  return '';
}
const DEV_RE = /^[a-f0-9]{32}$/;
// The cookie is the key and the arcade's signature on it, so a key somebody made up isn't taken.
const signDev = dev => crypto.createHmac('sha256', require('./profiles').secret()).update(`seat:${dev}`).digest('base64url');
function readDev(req) {
  const [dev, sig] = readCookie(req, DEV_COOKIE).split('.');
  if (!DEV_RE.test(dev || '') || !sig) return null;
  const a = Buffer.from(sig), b = Buffer.from(signDev(dev));
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? dev : null;
}
// Reads this device's key on every request to the arcade's API. It doesn't hand one out:
// seat() does, when a device makes or joins a lobby or asks about removals.
function deviceKey(req, res, next) {
  req.arcadeDev = readDev(req);
  next();
}
// This device's key, made now if it has none. Every lobby's create and join call it.
function seat(req, res) {
  if (req.arcadeDev) return req.arcadeDev;
  const dev = crypto.randomBytes(16).toString('hex');
  res.cookie(DEV_COOKIE, `${dev}.${signDev(dev)}`, { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/', maxAge: DEV_MS });
  req.arcadeDev = dev;
  return dev;
}
const profileOf = req => require('./profiles').verify(req.get('X-Profile-Token')) || null;
// Who is asking, for everything here: the limit, whose removal it is, the host's list, reading a record.
// A device signed in through the sign-in service is that person and nobody else: a profile token sent
// beside the sign-in is not looked at, so someone signed in can't act as a profile whose token they hold.
// (req.arcadeMe is set by signedIn(), which every route here runs first.) Not signed in, the token says who.
const who = req => {
  const me = req.arcadeMe || null;
  const p = me ? (me.profile || null) : profileOf(req);
  return { profileId: p ? p.id : null, dev: DEV_RE.test(req.arcadeDev || '') ? req.arcadeDev : null, signedIn: !!me };
};
async function signedIn(req) {
  if (req.arcadeMe === undefined) req.arcadeMe = await adultJoin.me(req);
  return req.arcadeMe;
}

// What kind of host this is: 'kid' (a kid's or a teen's device, who can't remove
// anyone), 'adult' (signed in as an adult or the admin) or 'guest' (everyone else).
async function hostKind(req) {
  if (await adultJoin.kid(req)) return 'kid';
  return (await adultJoin.adult(req, profileOf(req))) ? 'adult' : 'guest';
}

// ---- the games --------------------------------------------------------------------------------------
const games = new Map();
function register(game, { title, remove }) {
  games.set(game, { title, remove });
}

// ---- the card's answers -----------------------------------------------------------------------------
// The same three lines the card shows in red, in the order it checks them.
function cleanAnswers(body = {}) {
  const reason = reasonOf(typeof body.reason === 'string' ? body.reason : '');
  if (!reason) throw fail('Choose a reason first.');
  const other = reason.id === 'other' ? clean(body.other, OTHER_MAX) : '';
  if (reason.id === 'other' && !other) throw fail('Say what happened first.');
  const note = clean(body.note, NOTE_MAX);
  if (!note) throw fail('Add a note for the admin first.');
  // Up to five screenshots (a page from before sends one, as `picture`).
  const sent = Array.isArray(body.pictures) ? body.pictures : body.picture ? [body.picture] : [];
  if (sent.length > PICTURES_EACH) throw fail(`Up to ${PICTURES_EACH} screenshots go with one removal.`);
  return { reason: reason.id, other, note, pictures: sent.map(readPicture) };
}

// Only a PNG or JPEG data URL, checked by its first bytes, not its label (the same check a feedback
// screenshot gets), and 2 MB at most.
function readPicture(dataUrl) {
  const m = typeof dataUrl === 'string' ? /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl) : null;
  if (!m) throw fail('The screenshot has to be a PNG or JPEG picture.');
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.length > ONE_PICTURE) throw fail('That screenshot is too big to send. Try a smaller one.', 413);
  const png = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!png && !jpg) throw fail('The screenshot has to be a PNG or JPEG picture.');
  return { bytes, ext: png ? 'png' : 'jpg' };
}
const picturesTotal = () => Number(db.db.prepare('SELECT COALESCE(SUM(LENGTH(picture)), 0) AS n FROM removal_pictures').get().n) || 0;
// Tells the admins something (set by server.js when notifications are on).
let notifier = null;
function setNotifier(fn) { notifier = typeof fn === 'function' ? fn : null; }
// The store just got room again (a cleanout, or the 90 days): the next time it fills is news again.
// Only real room counts (under nine tenths, after a delete or the sweep): a small screenshot squeezing in beside
// a full store doesn't, or the admins would be told again with every other removal.
function roomAgain() {
  const total = picturesTotal();
  if (db.getSetting(FULL_FLAG, false) && total < PICTURES_MAX * 0.9) db.setSetting(FULL_FLAG, false);
  // The admin page's line: from the moment a removal's screenshots were dropped until the store is
  // smaller than it was then (a delete, or the sweep taking old ones).
  const at = db.getSetting(DROPPED_FLAG, false);
  if (at !== false && at !== null && total < Number(at)) db.setSetting(DROPPED_FLAG, false);
}
const dayStart = (now = Date.now()) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); };
// ---- whose screenshots these are ---------------------------------------------------------------------
// The one place that says, for a removal, which kind of host it counts as for the day's limit and every
// identity it counts under. The same answer checks the limit and labels the saved row, so the two can
// never disagree (they did, three different ways, when each was worked out by itself).
//   kind         what the request is: 'adult' (signed in as an adult or the admin) or anything else
//   seatProfile  the profile the lobby's host seat was made with, if any
//   askProfile   the profile the request itself carries, if any
//   dev, fp      this device's key, and a fingerprint of the address (the way the rate limits count a visitor)
// A host counts as an adult only when the request is signed in as one AND a profile is known, from the
// seat or from the request. Signed in with no profile anywhere, or not signed in on a seat a profile made,
// is the guest's allowance, so no mix of the four gets more than a signed-in adult with a profile does.
// signedIn: the request is signed in through the sign-in service, so askProfile is that account's own:
// it counts under that, whatever profile the seat was made with.
function pictureWho({ kind, seatProfile = null, askProfile = null, signedIn = false, dev = null, fp = null }) {
  const profile = (signedIn ? askProfile : null) || seatProfile || askProfile || null;
  const adult = kind === 'adult' && !!profile;
  return { kind: adult ? 'adult' : 'guest', limit: PICTURES_A_DAY[adult ? 'adult' : 'guest'], profile, dev: dev || null, fp: fp || null };
}
// Today's screenshots under any identity this removal has: its profile, its device, its address. A saved
// row counts under every identity it carries, whatever kind it was saved as.
function picturesToday(w, now = Date.now()) {
  return db.db.prepare(`SELECT r.host_profile, r.host_dev, r.host_fp FROM removal_pictures p JOIN removals r ON r.id = p.removal_id WHERE r.at >= ?`).all(dayStart(now))
    .filter(r => (!!w.profile && r.host_profile === w.profile) || (!!w.dev && r.host_dev === w.dev) || (!!w.fp && r.host_fp === w.fp)).length;
}
function checkPictures(pictures, w) {
  if (!pictures.length) return;
  if (picturesToday(w) + pictures.length > w.limit) throw fail('That\'s the most screenshots you can add in a day. Take them off, then try again.', 429);
}

// "Dest removed Sam for swearing.", and "Dest removed Sam." when the reason is Other.
const sentence = (host, player, reason) => `${host} removed ${player}${whyOf(reason) ? ' ' + whyOf(reason) : ''}.`;

function record({ game, title, room, host, player, answers, now = Date.now() }) {
  const chat = require('./room-chat').log(game, room);
  chat.push({ at: now, name: '', text: sentence(host.name, player.name, answers.reason), system: true });
  // No room left for screenshots: the removal still goes in, without them.
  const asked = answers.pictures || [];
  const fits = picturesTotal() + asked.reduce((n, x) => n + x.bytes.length, 0) <= PICTURES_MAX;
  const pictures = fits ? asked : [];
  // The admin page says when screenshots stopped being kept, and the admins are told the first time
  // the store fills, not again until it has had room and fills again.
  if (asked.length && !fits) {
    db.setSetting(DROPPED_FLAG, picturesTotal());
    if (!db.getSetting(FULL_FLAG, false)) {
      db.setSetting(FULL_FLAG, true);
      if (notifier) {
        try { notifier({ body: 'The arcade screenshots storage is full (200 MB). New removals arrive without their screenshots until some are deleted.', url: '/admin.html#removals', tag: 'removal-screenshots-full' }); }
        catch { /* a notification never stops a removal */ }
      }
    }
  }
  const info = db.db.prepare(`INSERT INTO removals (at, game, title, room, host_name, host_profile, host_dev, host_fp, host_kind, player_name, player_profile, player_dev,
      reason, other, note, picture, picture_type, chat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(now, game, title, String(room), host.name, host.profileId || null, host.dev || null, host.fp || null, host.kind === 'adult' ? 'adult' : 'guest', player.name, player.profileId || null, player.dev || null,
      answers.reason, answers.other, answers.note, null, pictures.length ? pictures[0].ext : null, JSON.stringify(chat));
  for (const x of pictures) db.db.prepare('INSERT INTO removal_pictures (removal_id, picture, type) VALUES (?, ?, ?)').run(Number(info.lastInsertRowid), x.bytes, x.ext);
  return { id: Number(info.lastInsertRowid) };
}

// ---- reading them back ------------------------------------------------------------------------------
// more: ', chat' for the one route that reads it.
// The ids of a removal's screenshots, oldest first (GROUP_CONCAT in COLS).
const shotsOf = r => String(r.shots || '').split(',').filter(Boolean).map(Number).sort((a, b) => a - b);
const row = (id, more = '') => (/^\d{1,12}$/.test(String(id)) ? db.db.prepare(`SELECT ${COLS}${more} FROM removals WHERE id = ?`).get(Number(id)) : null);
const same = (a, b) => !!a && !!b && a === b;
// A profile's record is the profile's alone; a guest's is their device's.
const isPlayer = (r, w) => same(r.player_profile, w.profileId) || (!r.player_profile && same(r.player_dev, w.dev));
const isHost = (r, w) => same(r.host_profile, w.profileId) || (!r.host_profile && same(r.host_dev, w.dev));

// What the removed player is shown. Never the note.
const forPlayer = r => ({ id: r.id, at: r.at, host: r.host_name, lobby: r.title, why: whyYouOf(r.reason), picture: shotsOf(r).length > 0, shots: shotsOf(r) });
// A line of the host's own list.
const forHost = r => ({ id: r.id, at: r.at, player: r.player_name, lobby: r.title, reason: r.reason, label: (reasonOf(r.reason) || {}).label || '',
  why: whyOf(r.reason), other: r.other, picture: shotsOf(r).length > 0, shots: shotsOf(r) });
// A line of the admin's log, note and all.
const forAdmin = r => ({ ...forHost(r), host: r.host_name, note: r.note });

function sweep(now = Date.now()) {
  db.db.prepare('DELETE FROM removals WHERE at < ?').run(now - KEEP_MS);
  db.db.prepare('DELETE FROM removal_pictures WHERE removal_id NOT IN (SELECT id FROM removals)').run();
  roomAgain();
}

// ---- the routes -------------------------------------------------------------------------------------
function routes({ requireAdmin, isAdminNow }) {
  const router = express.Router();
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  // Who is signed in on this device, looked up once for every route here (who() reads it).
  router.use(async (req, res, next) => { try { await signedIn(req); } catch { req.arcadeMe = null; } next(); });
  const readLimiter = rateLimit({ windowMs: 60 * 1000, limit: process.env.NODE_ENV === 'test' ? 2000 : 120, standardHeaders: true, legacyHeaders: false, message: { error: 'Slow down a little, then try again.' } });
  // (The tests remove far more people from one address than a host ever would.)
  const removeLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: process.env.NODE_ENV === 'test' ? 400 : 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Slow down a little, then try again.' } });
  const wrap = fn => async (req, res, next) => { try { res.json(await fn(req, res)); } catch (e) { next(e); } };

  // Can this device's host remove players at all? The pages hide the button when not.
  router.get('/me', readLimiter, wrap(async req => {
    const kind = await hostKind(req);
    return { canRemove: kind !== 'kid', pictureMax: ONE_PICTURE, picturesEach: PICTURES_EACH, reasons: REASONS.map(({ id, label }) => ({ id, label })), noteMax: NOTE_MAX, otherMax: OTHER_MAX };
  }));

  // The host's Remove Player, for every game. It can carry a screenshot, so it
  // reads a bigger body than the rest of the arcade (see server.js).
  router.post('/', removeLimiter, express.json({ limit: BODY_LIMIT }), wrap(async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const mod = games.get(typeof body.game === 'string' ? body.game : '');
    if (!mod) throw fail('That game has no lobby to remove someone from.', 404);
    const kind = await hostKind(req);
    if (kind === 'kid') throw fail(KID_LINE, 403);
    const answers = cleanAnswers(body);
    seat(req, res);
    const asking = who(req);
    let made = null;
    mod.remove(String(body.code || ''), body.playerId, body.token, body.seat, ({ host, player, room }) => {
      // The lobby was made on a kid's or a teen's device: its host seat can't remove, wherever the request comes from.
      if (host.kid) throw fail(KID_LINE, 403);
      const fp = require('./live-cap').fingerprint(req.ip, 'removals');
      // One answer for the limit and for the row's labels (pictureWho).
      const w = pictureWho({ kind, seatProfile: host.profileId, askProfile: asking.profileId, signedIn: asking.signedIn, dev: asking.dev, fp });
      checkPictures(answers.pictures, w);
      made = record({ game: body.game, title: mod.title, room, answers,
        host: { name: host.name, profileId: w.profile, dev: w.dev, fp: w.fp, kind: w.kind },
        player: { name: player.name, profileId: player.profileId || null, dev: player.dev || null } });
      return made;
    });
    return { ok: true, id: made ? made.id : null };
  }));

  // What this player hasn't been shown yet: their own removals, oldest first.
  router.get('/news', readLimiter, wrap((req, res) => {
    seat(req, res);
    const w = who(req);
    const rows = db.db.prepare(`SELECT ${COLS} FROM removals WHERE seen = 0 AND at > ? AND (player_profile = ? OR player_dev = ?) ORDER BY id`)
      .all(Date.now() - KEEP_MS, w.profileId || '-', w.dev || '-').filter(r => isPlayer(r, w));
    return { removals: rows.map(forPlayer) };
  }));
  router.post('/:id/seen', readLimiter, wrap(req => {
    const r = row(req.params.id);
    if (r && isPlayer(r, who(req))) db.db.prepare('UPDATE removals SET seen = 1 WHERE id = ?').run(r.id);
    return { ok: true };
  }));

  // The chat log and the screenshot of one removal: the removed player, the
  // host who made it and the admin, nobody else.
  // (An admin password sent here and wrong is counted like on every admin route, so this can't be used to guess it.)
  const adminNow = async req => {
    if (await isAdminNow(req)) return true;
    require('./admin-session').wrongHeader(req);
    return false;
  };
  const allowed = async (req, more) => {
    const r = row(req.params.id, more);
    const w = who(req);
    // One answer for a removal that was deleted, never was, or is someone else's.
    if (!r || !(isPlayer(r, w) || isHost(r, w) || await adminNow(req))) throw fail('This removal isn\'t kept anymore.', 404);
    return r;
  };
  router.get('/:id/chat', readLimiter, wrap(async req => {
    const r = await allowed(req, ', chat');
    let lines = [];
    try { lines = JSON.parse(r.chat); } catch { lines = []; }
    return { lobby: r.title, at: r.at, lines };
  }));
  router.get(['/:id/picture', '/:id/picture/:shot'], readLimiter, async (req, res, next) => {
    try {
      const r = await allowed(req);
      const shot = req.params.shot === undefined ? shotsOf(r)[0] : Number(req.params.shot);
      const x = shotsOf(r).includes(shot) ? db.db.prepare('SELECT picture, type FROM removal_pictures WHERE id = ? AND removal_id = ?').get(shot, r.id) : null;
      if (!x) throw fail('That screenshot isn\'t kept anymore.', 404);
      res.type(x.type === 'png' ? 'image/png' : 'image/jpeg').set('X-Content-Type-Options', 'nosniff').send(Buffer.from(x.picture));
    } catch (e) { next(e); }
  });

  // Players you removed: the host's own list, newest first.
  router.get('/hosted', readLimiter, wrap(req => {
    const w = who(req);
    const rows = db.db.prepare(`SELECT ${COLS} FROM removals WHERE at > ? AND (host_profile = ? OR host_dev = ?) ORDER BY id DESC LIMIT 100`)
      .all(Date.now() - KEEP_MS, w.profileId || '-', w.dev || '-').filter(r => isHost(r, w));
    return { removals: rows.map(forHost) };
  }));

  // The admin page's log.
  router.get('/admin/log', requireAdmin, wrap(() => ({
    removals: db.db.prepare(`SELECT ${COLS} FROM removals WHERE at > ? ORDER BY id DESC LIMIT 300`).all(Date.now() - KEEP_MS).map(forAdmin),
    // Screenshots have reached the most the arcade keeps, so the newest removals arrived without theirs.
    // "Full" from the moment a removal's screenshots were dropped for lack of room until room is made.
    picturesFull: ![false, null].includes(db.getSetting(DROPPED_FLAG, false)),
    space: { used: picturesTotal(), max: PICTURES_MAX }
  })));

  // The admin's cleanout. Each of these is asked about on the page first; none can be undone.
  // One screenshot: the removal stays in the log.
  router.post('/admin/:id/pictures/:shot/delete', requireAdmin, wrap(req => {
    const r = row(req.params.id);
    const done = r ? db.db.prepare('DELETE FROM removal_pictures WHERE id = ? AND removal_id = ?').run(Number(req.params.shot) || 0, r.id).changes : 0;
    if (!done) throw fail('That screenshot isn\'t kept anymore.', 404);
    roomAgain();
    return { ok: true };
  }));
  // One removal, with its screenshots and its chat log.
  router.post('/admin/:id/delete', requireAdmin, wrap(req => {
    const r = row(req.params.id);
    if (!r) throw fail('This removal isn\'t kept anymore.', 404);
    db.db.prepare('DELETE FROM removal_pictures WHERE removal_id = ?').run(r.id);
    db.db.prepare('DELETE FROM removals WHERE id = ?').run(r.id);
    roomAgain();
    return { ok: true };
  }));
  // Every screenshot: the removals stay in the log.
  router.post('/admin/pictures/delete-all', requireAdmin, wrap(() => {
    const n = db.db.prepare('DELETE FROM removal_pictures').run().changes;
    roomAgain();
    return { ok: true, deleted: Number(n) };
  }));
  // Every removal, with its screenshots and chat log.
  router.post('/admin/delete-all', requireAdmin, wrap(() => {
    db.db.prepare('DELETE FROM removal_pictures').run();
    const n = db.db.prepare('DELETE FROM removals').run().changes;
    roomAgain();
    return { ok: true, deleted: Number(n) };
  }));

  router.use((err, req, res, next) => {   // eslint-disable-line no-unused-vars
    res.status(err.status || (err.type === 'entity.too.large' ? 413 : 500)).json({ error: err.status || err.type ? err.message : 'That didn\'t work.' });
  });
  return router;
}

function start() {
  sweep();
  setInterval(sweep, 6 * 60 * 60 * 1000).unref();
}

module.exports = { _checkPictures: checkPictures, pictureWho, picturesToday, register, routes, deviceKey, seat, setNotifier, moveOldPictures, picturesTotal, PICTURES_MAX, PICTURES_EACH, start, sweep, record, cleanAnswers, hostKind, who, sentence, whyOf, whyYouOf, REASONS, KEEP_MS, DEV_COOKIE,
  _row: row, _isPlayer: isPlayer, _isHost: isHost, forPlayer, forHost, forAdmin, fail, db };
