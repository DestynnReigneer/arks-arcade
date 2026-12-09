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
// Screenshots: a guest's can be 600 KB and three a day, a signed-in host's 1.5 MB
// and ten a day, and 200 MB in all. Past that last one a removal goes in without
// its screenshot, and the admin page says so.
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
const feedback = require('./feedback');

const KEEP_MS = 90 * 24 * 60 * 60 * 1000;
const NOTE_MAX = 500;
const OTHER_MAX = 200;
const PICTURES_MAX = process.env.NODE_ENV === 'test' && Number(process.env.REMOVAL_PICTURES_MAX_BYTES) > 0
  ? Number(process.env.REMOVAL_PICTURES_MAX_BYTES)   // the tests try a tiny cap
  : 200 * 1024 * 1024;                    // all the screenshots together
const GUEST_PICTURE = 600 * 1024;         // one screenshot from a guest who hosts
const PICTURES_A_DAY = { adult: 10, guest: 3 };
const FULL_FLAG = 'removals_pictures_full';
// Every column but the two big ones (the screenshot and the chat log), which only their own routes read.
const COLS = 'id, at, game, title, room, host_name, host_profile, host_dev, player_name, player_profile, player_dev, reason, other, note, picture_type, seen';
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
    chat TEXT NOT NULL DEFAULT '[]',
    seen INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS removals_player ON removals (player_profile, player_dev);
  CREATE INDEX IF NOT EXISTS removals_host ON removals (host_profile, host_dev);
`);

// (A database from before host_fp was added gets the column.)
try { db.db.exec('ALTER TABLE removals ADD COLUMN host_fp TEXT'); } catch { /* it's there */ }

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
const who = req => { const p = profileOf(req); return { profileId: p ? p.id : null, dev: DEV_RE.test(req.arcadeDev || '') ? req.arcadeDev : null }; };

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
  const picture = body.picture ? feedback.readPicture(body.picture) : null;
  return { reason: reason.id, other, note, picture };
}

const picturesTotal = () => Number(db.db.prepare('SELECT COALESCE(SUM(LENGTH(picture)), 0) AS n FROM removals').get().n) || 0;
const dayStart = (now = Date.now()) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); };
// A guest's screenshot is smaller, and each host adds only so many a day. A signed-in host is counted by
// their profile. A guest is counted by their device and by their address too (a fingerprint of it, the way
// the rate limits count a visitor), because a device's key is new whenever its cookie isn't sent.
function checkPicture(picture, kind, host) {
  if (!picture) return;
  const adult = kind === 'adult' && !!host.profileId;
  if (!adult && picture.bytes.length > GUEST_PICTURE) throw fail('That screenshot is too big to send. Try a smaller one.', 413);
  const today = db.db.prepare('SELECT host_profile, host_dev, host_fp FROM removals WHERE at >= ? AND picture_type IS NOT NULL').all(dayStart())
    .filter(r => (adult ? r.host_profile === host.profileId : !r.host_profile && ((!!host.dev && r.host_dev === host.dev) || (!!host.fp && r.host_fp === host.fp)))).length;
  if (today >= PICTURES_A_DAY[adult ? 'adult' : 'guest']) throw fail('That\'s the most screenshots you can add in a day. Take it off, then try again.', 429);
}

// "Dest removed Sam for swearing.", and "Dest removed Sam." when the reason is Other.
const sentence = (host, player, reason) => `${host} removed ${player}${whyOf(reason) ? ' ' + whyOf(reason) : ''}.`;

function record({ game, title, room, host, player, answers, now = Date.now() }) {
  const chat = require('./room-chat').log(game, room);
  chat.push({ at: now, name: '', text: sentence(host.name, player.name, answers.reason), system: true });
  // No room left for screenshots: the removal still goes in, without it.
  const picture = answers.picture && picturesTotal() + answers.picture.bytes.length <= PICTURES_MAX ? answers.picture : null;
  // The admin page says when screenshots stopped being kept, until one is kept again.
  if (answers.picture && !picture) db.setSetting(FULL_FLAG, true);
  else if (picture && db.getSetting(FULL_FLAG, false)) db.setSetting(FULL_FLAG, false);
  const info = db.db.prepare(`INSERT INTO removals (at, game, title, room, host_name, host_profile, host_dev, host_fp, player_name, player_profile, player_dev,
      reason, other, note, picture, picture_type, chat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(now, game, title, String(room), host.name, host.profileId || null, host.dev || null, host.fp || null, player.name, player.profileId || null, player.dev || null,
      answers.reason, answers.other, answers.note, picture ? picture.bytes : null, picture ? picture.ext : null, JSON.stringify(chat));
  return { id: Number(info.lastInsertRowid) };
}

// ---- reading them back ------------------------------------------------------------------------------
// more: ', chat' or ', picture' for the one route that reads it.
const row = (id, more = '') => (/^\d{1,12}$/.test(String(id)) ? db.db.prepare(`SELECT ${COLS}${more} FROM removals WHERE id = ?`).get(Number(id)) : null);
const same = (a, b) => !!a && !!b && a === b;
// A profile's record is the profile's alone; a guest's is their device's.
const isPlayer = (r, w) => same(r.player_profile, w.profileId) || (!r.player_profile && same(r.player_dev, w.dev));
const isHost = (r, w) => same(r.host_profile, w.profileId) || (!r.host_profile && same(r.host_dev, w.dev));

// What the removed player is shown. Never the note.
const forPlayer = r => ({ id: r.id, at: r.at, host: r.host_name, lobby: r.title, why: whyYouOf(r.reason), picture: !!r.picture_type });
// A line of the host's own list.
const forHost = r => ({ id: r.id, at: r.at, player: r.player_name, lobby: r.title, reason: r.reason, label: (reasonOf(r.reason) || {}).label || '',
  why: whyOf(r.reason), other: r.other, picture: !!r.picture_type });
// A line of the admin's log, note and all.
const forAdmin = r => ({ ...forHost(r), host: r.host_name, note: r.note });

function sweep(now = Date.now()) {
  db.db.prepare('DELETE FROM removals WHERE at < ?').run(now - KEEP_MS);
}

// ---- the routes -------------------------------------------------------------------------------------
function routes({ requireAdmin, isAdminNow }) {
  const router = express.Router();
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  const readLimiter = rateLimit({ windowMs: 60 * 1000, limit: process.env.NODE_ENV === 'test' ? 2000 : 120, standardHeaders: true, legacyHeaders: false, message: { error: 'Slow down a little, then try again.' } });
  // (The tests remove far more people from one address than a host ever would.)
  const removeLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: process.env.NODE_ENV === 'test' ? 400 : 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Slow down a little, then try again.' } });
  const wrap = fn => async (req, res, next) => { try { res.json(await fn(req, res)); } catch (e) { next(e); } };

  // Can this device's host remove players at all? The pages hide the button when not.
  router.get('/me', readLimiter, wrap(async req => {
    const kind = await hostKind(req);
    return { canRemove: kind !== 'kid', pictureMax: kind === 'adult' ? feedback.MAX_PICTURE : GUEST_PICTURE, reasons: REASONS.map(({ id, label }) => ({ id, label })), noteMax: NOTE_MAX, otherMax: OTHER_MAX };
  }));

  // The host's Remove Player, for every game. It can carry a screenshot, so it
  // reads a bigger body than the rest of the arcade (see server.js).
  router.post('/', removeLimiter, express.json({ limit: feedback.BODY_LIMIT }), wrap(async (req, res) => {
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
      checkPicture(answers.picture, kind, { profileId: host.profileId || asking.profileId, dev: asking.dev, fp });
      made = record({ game: body.game, title: mod.title, room, answers,
        host: { name: host.name, profileId: host.profileId || asking.profileId, dev: asking.dev, fp },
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
    if (!r || !(isPlayer(r, w) || isHost(r, w) || await adminNow(req))) throw fail('That isn\'t yours to open.', 404);
    return r;
  };
  router.get('/:id/chat', readLimiter, wrap(async req => {
    const r = await allowed(req, ', chat');
    let lines = [];
    try { lines = JSON.parse(r.chat); } catch { lines = []; }
    return { lobby: r.title, at: r.at, lines };
  }));
  router.get('/:id/picture', readLimiter, async (req, res, next) => {
    try {
      const r = await allowed(req, ', picture');
      if (!r.picture || !r.picture_type) throw fail('No screenshot was added.', 404);
      res.type(r.picture_type === 'png' ? 'image/png' : 'image/jpeg').set('X-Content-Type-Options', 'nosniff').send(Buffer.from(r.picture));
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
    picturesFull: !!db.getSetting(FULL_FLAG, false)
  })));

  router.use((err, req, res, next) => {   // eslint-disable-line no-unused-vars
    res.status(err.status || (err.type === 'entity.too.large' ? 413 : 500)).json({ error: err.status || err.type ? err.message : 'That didn\'t work.' });
  });
  return router;
}

function start() {
  sweep();
  setInterval(sweep, 6 * 60 * 60 * 1000).unref();
}

module.exports = { register, routes, deviceKey, seat, start, sweep, record, cleanAnswers, hostKind, who, sentence, whyOf, whyYouOf, REASONS, KEEP_MS, DEV_COOKIE,
  _row: row, _isPlayer: isPlayer, _isHost: isHost, forPlayer, forHost, forAdmin, fail, db };
