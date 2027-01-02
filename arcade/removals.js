'use strict';

// A host taking a player out of a lobby, for every game that has Remove Player
// (Chess, Know-It-All, the party card games, Spin & Solve, Rambler and Shuffle
// Scuffle). One place for the rules, so no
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
//   register(game, { title, find(code, playerId, token, seat), remove(code, playerId, token, seat, made) })
// find gives { host, player } for the host asking; made({ host, player, room, inGame })
// writes the record and gives back { id }. inGame: the game had started (Spin & Solve's
// host can remove someone then), so the player is told "from the game", not the lobby.
//
// Asking for a ban. The second time in a day that the same host removes the
// same player, a host signed in as an adult can ask the admin to ban them (a
// guest who hosts can't). From that moment the player is kept out of every
// lobby in the arcade, joining and hosting, until the admin answers: Ban, for a
// length the admin picks, or Don't ban. Games played alone are never part of
// it. A ban follows the player's profile, and a guest's follows their device:
// a ban made for a profile never keeps out someone else on the same device, and
// a guest's ban never keeps out someone signed in there. An admin is never kept out, and can't be asked about. The admin is
// asked once a day about one player, whichever host asks first; other hosts
// can still remove that player. Only the admin decides or ends a ban.
//
// The wait ends by itself after 24 hours (the maintainer, 2026-12-08): the
// player can join lobbies again and is told so, and the request stays with the
// admin. A ban the admin gives later starts at that moment, and the player is
// told. A "Don't ban" that comes after the wait already ended tells the player
// nothing more, because they were already told they can join again. A new ask
// about a player whose wait ended takes that same request up again, so the
// admin's page has one request per player.
//
// For a while after a banned person was last signed in on a device, a guest there
// has to sign in to use a lobby. Nobody is told a ban is why, since the guest can be
// someone else. Anyone else signing in there ends it at once, and it never goes by
// the address, so other devices there aren't touched.
//
// A ban also takes the player out of any other lobby they're sitting in, in every
// game, when the ban is asked for and when it's given. A game that's being played
// is left alone until it's over: they're out before the next one starts (tidy()).
//
// Every lobby's create and join call enter(req, res) themselves, so there is no
// address to spell differently and slip past.
//
// Records, chat logs, screenshots and bans are kept for 90 days.

const crypto = require('node:crypto');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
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
const COLS = 'id, at, game, title, room, host_name, host_profile, host_dev, player_name, player_profile, player_dev, reason, other, note, picture_type, seen, in_game, (SELECT GROUP_CONCAT(p.id) FROM removal_pictures p WHERE p.removal_id = removals.id) AS shots';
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
  CREATE TABLE IF NOT EXISTS lobby_bans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    removal_id INTEGER NOT NULL,
    asked_at INTEGER NOT NULL,
    player_name TEXT NOT NULL,
    player_profile TEXT,
    player_dev TEXT,
    times INTEGER NOT NULL DEFAULT 2,
    host_name TEXT NOT NULL DEFAULT '',
    host_profile TEXT,
    host_dev TEXT,
    lobby TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT '',
    other TEXT NOT NULL DEFAULT '',
    early INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'waiting',
    length TEXT,
    decided_at INTEGER,
    ends_at INTEGER,
    ended_at INTEGER,
    told INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS lobby_bans_player ON lobby_bans (player_profile, player_dev);
`);

// The devices a banned person was last signed in on: the device's key, whose ban, and when they were last there.
db.db.exec(`
  CREATE TABLE IF NOT EXISTS lobby_ban_devices (
    dev TEXT PRIMARY KEY,
    profile TEXT NOT NULL,
    at INTEGER NOT NULL
  );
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
try { db.db.exec('ALTER TABLE removals ADD COLUMN in_game INTEGER NOT NULL DEFAULT 0'); } catch { /* it's there */ }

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
  if (await adultJoin.kidPerson(req)) return 'kid';
  return (await adultJoin.adult(req, profileOf(req))) ? 'adult' : 'guest';
}

// ---- the games --------------------------------------------------------------------------------------
const games = new Map();
// chat: false for a game whose lobby has no chat, so its cards don't talk about one.
function register(game, { title, find, remove, chat = true }) {
  games.set(game, { title, find, remove, chat });
}

// The seats a ban can take someone out of: in a lobby, or on the last game's scores. seats() answers a list of
// { code, id, profileId, dev, clients, leave }: clients are the room's live updates, and leave() is what the game
// does when that player leaves by themselves (the next player becomes the host, or the lobby closes).
const waitingSeats = new Map();
function waiting(game, seats) { waitingSeats.set(game, seats); }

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
  if (sent.length > PICTURES_EACH) throw fail(`You can only add up to ${PICTURES_EACH} screenshots.`);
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
// Tells the admins something (set by server.js when notifications are on), or one person with `to`, their profile.
let notifier = null;
function setNotifier(fn) { notifier = typeof fn === 'function' ? fn : null; }
// What the admin decided about someone's ban, in the words the card uses (public/removal.js). A guest has no
// account to tell, and sees the card.
function tellBan(b, body) {
  if (!notifier || !b.player_profile) return;
  try { notifier({ to: b.player_profile, body, url: '/', tag: `ban-${b.id}` }); } catch { /* the answer stands either way */ }
}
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

function record({ game, title, room, host, player, answers, inGame = false, now = Date.now() }) {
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
        try { notifier({ body: 'The arcade screenshot storage is full (200 MB). New removals arrive without their screenshots until some are deleted.', url: '/admin.html#removals', tag: 'removal-screenshots-full' }); }
        catch { /* a notification never stops a removal */ }
      }
    }
  }
  const info = db.db.prepare(`INSERT INTO removals (at, game, title, room, host_name, host_profile, host_dev, host_fp, host_kind, player_name, player_profile, player_dev,
      reason, other, note, picture, picture_type, chat, in_game) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(now, game, title, String(room), host.name, host.profileId || null, host.dev || null, host.fp || null, host.kind === 'adult' ? 'adult' : 'guest', player.name, player.profileId || null, player.dev || null,
      answers.reason, answers.other, answers.note, null, pictures.length ? pictures[0].ext : null, JSON.stringify(chat), inGame ? 1 : 0);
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

// ---- bans --------------------------------------------------------------------------------------------
// The lengths the admin picks from. 5 minutes is the one already picked.
const WAIT_MS = 24 * 60 * 60 * 1000;   // how long a player is kept out waiting for the admin
const LENGTHS = [['5m', '5 minutes', 5 * 60 * 1000], ['1h', '1 hour', 60 * 60 * 1000], ['today', 'the rest of today', 0], ['1w', '1 week', 7 * 24 * 60 * 60 * 1000], ['open', '', 0]];
const lengthOf = id => LENGTHS.find(l => l[0] === id) || null;
// The arcade's own day, the way the daily games count it: this server's local date.
const nextMidnight = (now = Date.now()) => { const d = new Date(now); d.setHours(24, 0, 0, 0); return d.getTime(); };
const endsFor = (length, now) => (length === 'open' ? null : length === 'today' ? nextMidnight(now) : now + lengthOf(length)[2]);
// "for 1 hour", "for the rest of today", and for a ban with no end "until the admin ends it" ("until you end it" to the admin).
const howLong = (length, toAdmin = false) => (length === 'open' ? (toAdmin ? 'until you end it' : 'until the admin ends it') : `for ${lengthOf(length)[1]}`);
// The whole sentence to the player, with why ("for being rude", or nothing) where it reads best.
const banLine = (length, why) => `The admin banned you from every lobby${length === 'open' ? `${why ? ` ${why},` : ''} until the admin ends it`
  : ` ${length === 'today' ? 'until midnight' : howLong(length)}${why ? `, ${why}` : ''}`}.`;
// What someone hears when a ban is over, or turned down, while another one still keeps them out.
const STILL = 'You\'re still banned from every lobby, because of another ban.';
const dateWords = at => new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
const clockWords = at => new Date(at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
// Which day a ban ends on, seen from now: later today, at midnight tonight, tomorrow, or a later date.
function endDay(ends, now) {
  const tonight = nextMidnight(now);
  if (ends < tonight) return 'today';
  if (ends === tonight) return 'midnight';
  return ends <= nextMidnight(tonight + 1000) ? 'tomorrow' : 'later';
}
// How much of a ban is left: "for 52 more minutes", "until 17:00", "until midnight", "until tomorrow",
// "until December 15", "until the admin ends it".
function left(ends, now = Date.now()) {
  if (ends == null) return 'until the admin ends it';
  const mins = Math.max(1, Math.ceil((ends - now) / 60000));
  if (mins <= 60) return mins === 1 ? 'for 1 more minute' : `for ${mins} more minutes`;
  return { today: `until ${clockWords(ends)}`, midnight: 'until midnight', tomorrow: 'until tomorrow', later: `until ${dateWords(ends)}` }[endDay(ends, now)];
}
// The same for the admin's table: "In 52 minutes", "Today at 17:00", "At midnight", "Tomorrow", "December 15", "When you end it".
function endsWords(ends, now = Date.now()) {
  if (ends == null) return 'When you end it';
  const mins = Math.max(1, Math.ceil((ends - now) / 60000));
  if (mins <= 60) return mins === 1 ? 'In 1 minute' : `In ${mins} minutes`;
  return { today: `Today at ${clockWords(ends)}`, midnight: 'At midnight', tomorrow: 'Tomorrow', later: dateWords(ends) }[endDay(ends, now)];
}
// "20 minutes ago", for the host's second card.
function ago(at, now = Date.now()) {
  const mins = Math.floor((now - at) / 60000);
  if (mins < 1) return 'a moment ago';
  if (mins < 60) return mins === 1 ? '1 minute ago' : `${mins} minutes ago`;
  const hours = Math.floor(mins / 60);
  return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
}

const banRow = id => (/^\d{1,12}$/.test(String(id)) ? db.db.prepare('SELECT * FROM lobby_bans WHERE id = ?').get(Number(id)) : null);
const banOfRemoval = id => db.db.prepare('SELECT * FROM lobby_bans WHERE removal_id = ?').get(id) || null;
// A profile's ban is the profile's, wherever they sign in, and nobody else's on that device. A guest's
// ban is the device's, for as long as nobody is signed in there.
const isBanned = (b, w) => (b.player_profile ? same(b.player_profile, w.profileId) : !w.profileId && same(b.player_dev, w.dev));
// The same person the news is for: the answer to a ban is shown to whoever the ban was for.
// Is this profile an admin's? (Only known with the sign-in service on.)
function isAdminProfile(profileId) {
  if (!profileId) return false;
  try {
    const r = db.db.prepare(`SELECT a.role FROM arcade_profiles p JOIN arcade_id_accounts a ON a.user_id = p.arksid_user WHERE p.id = ?`).get(profileId);
    return !!r && r.role === 'admin';
  } catch { return false; }   // no accounts table: no sign-in service
}
// Keeping the player out right now: waiting on the admin (for a day at most), or banned and not over.
const lapsed = (b, now = Date.now()) => b.state === 'waiting' && b.asked_at + WAIT_MS <= now;
const running = (b, now = Date.now()) => (b.state === 'waiting' ? !lapsed(b, now) : b.state === 'banned' && !b.ended_at && (b.ends_at == null || b.ends_at > now));
// The ban keeping this person out of lobbies right now, if any.
function banFor(w, now = Date.now()) {
  if (!w.profileId && !w.dev) return null;
  return db.db.prepare("SELECT * FROM lobby_bans WHERE state IN ('waiting', 'banned') AND ended_at IS NULL AND (player_profile = ? OR player_dev = ?) ORDER BY id DESC")
    .all(w.profileId || '-', w.dev || '-').find(b => isBanned(b, w) && running(b, now)) || null;
}
// ---- signing out, and lobbies they're already in ------------------------------------------------------
const SIGNED_OUT_MS = 60 * 60 * 1000;
// Someone signed in was seen on this device: a banned person is written down with it, anyone else clears it.
function sawHere(w, now = Date.now()) {
  if (!w.dev || !w.profileId) return;
  if (banFor(w, now)) db.db.prepare('INSERT INTO lobby_ban_devices (dev, profile, at) VALUES (?, ?, ?) ON CONFLICT (dev) DO UPDATE SET profile = excluded.profile, at = excluded.at').run(w.dev, w.profileId, now);
  else db.db.prepare('DELETE FROM lobby_ban_devices WHERE dev = ?').run(w.dev);
}
// Until when a guest on this device has to sign in to use a lobby, or null.
function guestsWait(w, now = Date.now()) {
  if (!w.dev || w.profileId || w.signedIn) return null;
  const r = db.db.prepare('SELECT profile, at FROM lobby_ban_devices WHERE dev = ?').get(w.dev);
  const b = r && banFor({ profileId: r.profile }, now);
  if (!b) return null;
  const over = b.state === 'waiting' ? b.asked_at + WAIT_MS : b.ends_at;
  const until = Math.min(r.at + SIGNED_OUT_MS, over == null ? Infinity : over);
  return until > now ? until : null;
}
const guestsLine = (until, now = Date.now()) => `Guests can't join or create lobbies on this device ${left(until, now)}. Sign in to use one now, or play on your own.`;
// Someone is signing out of the arcade on this device (arcade/arksid.js), so the hour starts now.
function signingOut(req, res, profileId) {
  if (!profileId || !banFor({ profileId })) return;
  req.arcadeDev = readDev(req);
  sawHere({ profileId, dev: seat(req, res) });
}

// An admin is let in whatever ban they or their device have, so their seat is left alone too.
const letIn = new Set();
const seatKey = s => (s.profileId ? `p:${s.profileId}` : `d:${s.dev}`);
function takeOut(s) {
  for (const c of [...(s.clients || [])]) {
    if (c.playerId !== s.id) continue;
    try { c.res.write('event: removed\ndata: {"banned":true}\n\n'); c.res.end(); } catch { /* gone */ }
  }
  try { s.leave(); } catch { /* they left, or the lobby closed, in the meantime */ }
}
const mayStay = s => letIn.has(seatKey(s)) || isAdminProfile(s.profileId);
// The ban that was just asked for or given: out of every lobby they're sitting in.
function clearOut(b) {
  if (!b || !running(b)) return;
  for (const [game, seats] of waitingSeats) {
    try { for (const s of seats()) if (isBanned(b, s) && !mayStay(s)) takeOut(s); }
    catch (e) { console.error(`A ban couldn't be checked in the ${game} lobbies: ${e.message}`); }   // the ban itself stands
  }
}
// Before a room's next game: whoever was banned during the last one is out. Every game that can play again in
// the same room calls it.
function tidy(game, code) {
  const seats = waitingSeats.get(game);
  if (!seats) return;
  for (const s of seats()) if (s.code === String(code || '').toUpperCase() && !mayStay(s) && banFor(s)) takeOut(s);
}

// The line for someone sitting in a finished game who can't play another, or ''. Chess asks it before a rematch,
// because the two seats there stay as they are.
function keptOut(s) {
  const b = mayStay(s) ? null : banFor({ profileId: s.profileId || null, dev: s.dev || null });
  return b ? bannedLine(b) : '';
}

// Is the person a ban was for kept out by another one right now?
const stillOut = b => !!banFor({ profileId: b.player_profile, dev: b.player_dev });
const bannedLine = (b, now = Date.now()) => (b.state === 'waiting' ? 'You\'re banned from every lobby until the admin reviews the ban.'
  : `You\'re banned from every lobby ${left(b.ends_at, now)}.`);
// Has the admin already been asked about this player today? One ask a day about one player, by any host
// and whatever the answer was (the maintainer, 2026-12-08). Answers 'you' when it was this host, 'other'
// when it was another, and null when nobody has.
function askedToday(host, player, now = Date.now()) {
  const rows = db.db.prepare('SELECT host_profile, host_dev, player_profile, player_dev FROM lobby_bans WHERE asked_at >= ?').all(dayStart(now))
    .filter(b => (player.profileId ? same(b.player_profile, player.profileId) : !b.player_profile && same(b.player_dev, player.dev)));
  if (!rows.length) return null;
  return rows.some(b => (host.profileId ? same(b.host_profile, host.profileId) : !b.host_profile && same(b.host_dev, host.dev))) ? 'you' : 'other';
}
// How many times today this host removed this player before now (by profile, or by device for a guest).
function removedToday(host, player, now = Date.now()) {
  if ((!host.profileId && !host.dev) || (!player.profileId && !player.dev)) return [];
  return db.db.prepare(`SELECT ${COLS} FROM removals WHERE at >= ? ORDER BY id`).all(dayStart(now)).filter(r =>
    (host.profileId ? same(r.host_profile, host.profileId) : !r.host_profile && same(r.host_dev, host.dev)) &&
    (player.profileId ? same(r.player_profile, player.profileId) : !r.player_profile && same(r.player_dev, player.dev)));
}

// Every lobby, in every game: making one and joining one call this first. It hands the device its
// key, and turns away someone waiting on the admin or banned. A game on one device, against the
// computer or by yourself never calls it. An admin is never turned away.
// Answers whose seat it is, { id, name } or null for a guest, and every game keeps that with the seat. It's
// the same person the ban check just looked at, so a removal or a ban always follows them.
async function enter(req, res) {
  seat(req, res);
  await signedIn(req);   // so who() knows the account behind a sign-in, and no token beside it speaks for someone else
  const w = who(req);
  sawHere(w);
  const b = banFor(w);
  const until = b ? null : guestsWait(w);
  // (Nothing to be let in past: a note that an admin was is over, so the next ban here counts.)
  if (!b && !until) { letIn.delete(seatKey(w)); return seatProfile(req); }
  let admin = false;
  try { admin = await require('./admin-session').isAdminNow(req); } catch { admin = false; }
  if (admin) { letIn.add(seatKey(w)); return seatProfile(req); }
  letIn.delete(seatKey(w));
  throw Object.assign(fail(b ? bannedLine(b) : guestsLine(until), 403), { banned: true });
}
// The same answer as who(): a signed-in device is its own profile, whatever the page sent beside the
// sign-in, and a device that isn't signed in is who the profile token says.
function seatProfile(req) {
  const me = req.arcadeMe || null;
  const p = me ? me.profile : profileOf(req);
  return p ? { id: p.id, name: p.name } : null;
}


// What the removed player is shown. Never the note.
const hasChat = r => (games.get(r.game) || { chat: true }).chat;
const forPlayer = r => ({ id: r.id, hasChat: hasChat(r), at: r.at, host: r.host_name, lobby: r.title, why: whyYouOf(r.reason), picture: shotsOf(r).length > 0, shots: shotsOf(r), asked: !!banOfRemoval(r.id), inGame: !!r.in_game });
// What became of the ban a removal asked for: { state, how, early } or null when none was asked.
function answerOf(r, toAdmin = false) {
  const b = banOfRemoval(r.id);
  return b ? { state: b.state, how: b.state === 'banned' ? howLong(b.length, toAdmin) : '', early: !!b.early } : null;
}
// A line of the host's own list.
const forHost = r => ({ id: r.id, hasChat: hasChat(r), at: r.at, player: r.player_name, lobby: r.title, reason: r.reason, label: (reasonOf(r.reason) || {}).label || '',
  why: whyOf(r.reason), other: r.other, picture: shotsOf(r).length > 0, shots: shotsOf(r), asked: !!banOfRemoval(r.id), answer: answerOf(r) });
// A line of the admin's log, note and all.
const forAdmin = r => ({ ...forHost(r), host: r.host_name, note: r.note });

function sweep(now = Date.now()) {
  // The bans first, so a removal whose ban just went can go in the same pass.
  // A ban is kept 90 days from the admin's answer, and one that's still running is never swept, however old:
  // not one with no end, and not a long one whose ask was long ago.
  db.db.prepare(`DELETE FROM lobby_bans WHERE COALESCE(decided_at, asked_at) < ? AND state != 'waiting'
    AND NOT (state = 'banned' AND ended_at IS NULL AND (ends_at IS NULL OR ends_at > ?))`).run(now - KEEP_MS, now);
  // A request the admin never answered goes 90 days after its wait ended (the player has been back in the
  // lobbies since then), and its removal and screenshot with it.
  db.db.prepare("DELETE FROM lobby_bans WHERE state = 'waiting' AND asked_at < ?").run(now - WAIT_MS - KEEP_MS);
  // A removal that a waiting or running ban points at stays, however old: the admin still has to read it.
  db.db.prepare(`DELETE FROM removals WHERE at < ? AND id NOT IN (SELECT removal_id FROM lobby_bans
    WHERE state = 'waiting' OR (state = 'banned' AND ended_at IS NULL AND (ends_at IS NULL OR ends_at > ?)))`).run(now - KEEP_MS, now);
  db.db.prepare('DELETE FROM lobby_ban_devices WHERE at < ?').run(now - SIGNED_OUT_MS);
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
    return { canRemove: kind !== 'kid', canAskBan: kind === 'adult', pictureMax: ONE_PICTURE, picturesEach: PICTURES_EACH, reasons: REASONS.map(({ id, label }) => ({ id, label })), noteMax: NOTE_MAX, otherMax: OTHER_MAX };
  }));

  // The host's Remove Player, for every game. It can carry a screenshot, so it
  // reads a bigger body than the rest of the arcade (see server.js).
  router.post('/', removeLimiter, express.json({ limit: BODY_LIMIT }), wrap(async (req, res) => {
    // This route read its own body, so the check server.js runs for the rest happens here.
    require('./token-device').strip(req, res);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const mod = games.get(typeof body.game === 'string' ? body.game : '');
    if (!mod) throw fail('That game has no lobby to remove someone from.', 404);
    const kind = await hostKind(req);
    if (kind === 'kid') throw fail(KID_LINE, 403);
    const answers = cleanAnswers(body);
    seat(req, res);
    const asking = who(req);
    const wantsBan = body.ban === true;
    if (wantsBan && kind !== 'adult') throw fail('Only an adult who is signed in can ask for a ban.', 403);
    let made = null, asked = false, already = null;
    mod.remove(String(body.code || ''), body.playerId, body.token, body.seat, ({ host, player, room, inGame }) => {
      // The lobby was made on a kid's or a teen's device: its host seat can't remove, wherever the request comes from.
      if (host.kid) throw fail(KID_LINE, 403);
      // One answer for the limit and for the row's labels (pictureWho).
      const w = pictureWho({ kind, seatProfile: host.profileId, askProfile: asking.profileId, signedIn: asking.signedIn, dev: asking.dev, fp: require('./live-cap').fingerprint(req.ip, 'removals') });
      const h = { name: host.name, profileId: w.profile, dev: w.dev, fp: w.fp, kind: w.kind };
      const p = { name: player.name, profileId: player.profileId || null, dev: player.dev || null };
      checkPictures(answers.pictures, w);
      // A ban can only be asked for the second time, once a day about one player, and never about an
      // admin. All of it is checked here, not on the page.
      const before = removedToday(h, p);
      if (wantsBan && !before.length) throw fail('You can ask for a ban the second time you remove the same player.', 403);
      const askedBy = wantsBan ? askedToday(h, p) : null;
      if (askedBy) throw fail(askedBy === 'you' ? 'You already asked the admin about this player today.' : 'Another host already asked the admin about this player today.', 403);
      if (wantsBan && isAdminProfile(p.profileId)) throw fail('That player can\'t be banned.', 403);
      made = record({ game: body.game, title: mod.title, room, answers, host: h, player: p, inGame });
      if (wantsBan) {
        // Someone already waiting on the admin, or banned, isn't given a second ban on top: the host is told which.
        const running = banFor({ profileId: p.profileId, dev: p.dev });
        if (running) already = running.state;
        else {
          // One request per player on the admin's page: a wait that ended by itself is taken up again, not doubled.
          const old = db.db.prepare("SELECT * FROM lobby_bans WHERE state = 'waiting' AND (player_profile = ? OR player_dev = ?) ORDER BY id").all(p.profileId || '-', p.dev || '-')
            .find(b => isBanned(b, { profileId: p.profileId, dev: p.dev }) && lapsed(b));
          if (old) {
            db.db.prepare(`UPDATE lobby_bans SET removal_id = ?, asked_at = ?, player_name = ?, times = ?, host_name = ?, host_profile = ?, host_dev = ?, lobby = ?, reason = ?, other = ?, told = 0
              WHERE id = ?`).run(made.id, Date.now(), p.name, before.length + 1, h.name, h.profileId || null, h.dev || null, mod.title, answers.reason, answers.other, old.id);
          } else {
            db.db.prepare(`INSERT INTO lobby_bans (removal_id, asked_at, player_name, player_profile, player_dev, times, host_name, host_profile, host_dev, lobby, reason, other)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
              .run(made.id, Date.now(), p.name, p.profileId, p.dev, before.length + 1, h.name, h.profileId || null, h.dev || null, mod.title, answers.reason, answers.other);
          }
          asked = true;
          if (notifier) {
            try {
              notifier({ body: `${h.name} asked to ban ${p.name} from the ${mod.title} lobby. ${p.name} stays out of every lobby until you decide.`,
                url: '/admin.html#bans', tag: `ban-${made.id}` });
            } catch { /* a notification never stops a removal */ }
          }
        }
      }
      return made;
    });
    // Out of any other lobby they're sitting in too, and their device is remembered in case they sign out.
    if (asked) {
      const b = banOfRemoval(made.id);
      if (b && b.player_dev) sawHere({ profileId: b.player_profile, dev: b.player_dev });
      clearOut(b);
    }
    // already: the player was waiting on the admin or banned, so no new ask was recorded.
    return { ok: true, id: made ? made.id : null, asked, already };
  }));

  // Before the card opens: has this host removed this player today, and can they ask for a ban?
  router.post('/before', readLimiter, wrap(async req => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const mod = games.get(typeof body.game === 'string' ? body.game : '');
    if (!mod) throw fail('That game has no lobby to remove someone from.', 404);
    const kind = await hostKind(req);
    const asking = who(req);
    const { host, player } = mod.find(String(body.code || ''), body.playerId, body.token, body.seat);
    // The same refusals the removal itself gives, so the card never offers what the arcade won't do.
    if (kind === 'kid' || host.kid) throw fail(KID_LINE, 403);
    // The same answer the removal itself uses for who the host is (pictureWho), so the card and the arcade agree.
    const w = pictureWho({ kind, seatProfile: host.profileId, askProfile: asking.profileId, signedIn: asking.signedIn, dev: asking.dev });
    const h = { profileId: w.profile, dev: w.dev };
    const before = removedToday(h, player);
    const last = before[before.length - 1];
    const running = banFor({ profileId: player.profileId, dev: player.dev });
    const askedAlready = askedToday(h, player);
    const may = kind === 'adult' && !!last && !running && !askedAlready && !isAdminProfile(player.profileId);
    // already: the player is waiting on the admin or banned. asked: the admin was asked about them today,
    // by this host ('you') or another ('other'). The card says either in place of the question.
    return { hasChat: mod.chat, again: last ? { ago: ago(last.at), why: whyOf(last.reason) } : null, canAskBan: may,
      already: kind === 'adult' && last && running ? running.state : null, asked: kind === 'adult' && !!last && !running && askedAlready ? askedAlready : false };
  }));

  // What this player hasn't been shown yet: their own removals, oldest first.
  router.get('/news', readLimiter, wrap((req, res) => {
    seat(req, res);
    const w = who(req);
    sawHere(w);
    const rows = db.db.prepare(`SELECT ${COLS} FROM removals WHERE seen = 0 AND at > ? AND (player_profile = ? OR player_dev = ?) ORDER BY id`)
      .all(Date.now() - KEEP_MS, w.profileId || '-', w.dev || '-').filter(r => isPlayer(r, w));
    // The admin's answer to a ban, and a ban that's over, each shown once.
    const mine = db.db.prepare('SELECT * FROM lobby_bans WHERE told < 2 AND (player_profile = ? OR player_dev = ?) ORDER BY id')
      .all(w.profileId || '-', w.dev || '-').filter(b => isBanned(b, w));
    const whyOfBan = b => whyYouOf(b.reason);
    const now = Date.now();
    const answers = [], over = [], out = !!banFor(w, now);
    for (const b of mine) {
      // Still waiting: nothing new. The wait ended by itself: they can join again.
      // The words are made here, so the card (public/removal.js) and the notification say the same thing.
      if (b.state === 'waiting') { if (lapsed(b, now)) over.push({ id: b.id, line: out ? STILL : 'You can join lobbies again.' }); continue; }
      if (b.state === 'denied') { if (b.told < 1) answers.push({ id: b.id, banned: false, line: 'The admin decided not to ban you.', under: out ? STILL : 'You can join lobbies again.' }); }
      else if (!running(b, now)) over.push({ id: b.id, line: out ? 'That ban is over.' : 'Your ban is over, you can join lobbies again.', under: out ? STILL : '' });
      else if (b.told < 1) answers.push({ id: b.id, banned: true, how: howLong(b.length), why: whyOfBan(b), line: banLine(b.length, whyOfBan(b)), under: 'You can still play on your own.' });
    }
    return { removals: rows.map(forPlayer), answers, over };
  }));
  // The player has been shown an answer (level 1) or that the ban is over (level 2).
  router.post('/bans/:id/told', readLimiter, wrap(req => {
    const b = banRow(req.params.id);
    const level = (req.body || {}).over === true || (b && b.state === 'denied') ? 2 : 1;
    if (b && (b.state !== 'waiting' || lapsed(b)) && isBanned(b, who(req))) db.db.prepare('UPDATE lobby_bans SET told = MAX(told, ?) WHERE id = ?').run(b.state === 'waiting' ? 2 : level, b.id);
    return { ok: true };
  }));
  // For the tests only: makes a waiting ban a day old, since no test can wait that long.
  if (process.env.NODE_ENV === 'test') {
    router.post('/test/age/:id', wrap(req => {
      db.db.prepare("UPDATE lobby_bans SET asked_at = asked_at - ? WHERE id = ? AND state = 'waiting'").run(WAIT_MS + 60000, Number(req.params.id) || 0);
      return { ok: true };
    }));
    // The same for the hour after a banned person signed out.
    router.post('/test/age-devices', wrap(() => { db.db.prepare('UPDATE lobby_ban_devices SET at = at - ?').run(SIGNED_OUT_MS); return { ok: true }; }));
  }
  // Is this person kept out of lobbies right now? (The pages ask before offering a lobby.)
  router.get('/banned', readLimiter, wrap(async req => {
    const w = who(req);
    sawHere(w);
    const b = banFor(w);
    const until = b ? null : guestsWait(w);
    if ((!b && !until) || await isAdminNow(req)) return { banned: false };
    // signIn: signing in is what gets a guest in, so the card has a button for it.
    return { banned: true, line: b ? bannedLine(b) : guestsLine(until), ...(b ? {} : { signIn: true }) };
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
    if (!r || !(isPlayer(r, w) || isHost(r, w) || await adminNow(req))) throw fail('This removal no longer exists.', 404);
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
      if (!x) throw fail('That screenshot no longer exists.', 404);
      res.type(x.type === 'png' ? 'image/png' : 'image/jpeg').set('X-Content-Type-Options', 'nosniff').send(Buffer.from(x.picture));
    } catch (e) { next(e); }
  });

  // Players you removed: the host's own list, newest first.
  router.get('/hosted', readLimiter, wrap(req => {
    const w = who(req);
    const rows = db.db.prepare(`SELECT ${COLS} FROM removals WHERE at > ? AND (host_profile = ? OR host_dev = ?) ORDER BY id DESC LIMIT 100`)
      .all(Date.now() - KEEP_MS, w.profileId || '-', w.dev || '-').filter(r => isHost(r, w));
    // A ban this host asked for whose removal was deleted since: the list keeps a line for it, from the ban's
    // own row, because the host was told the answer would be here.
    const kept = db.db.prepare('SELECT * FROM lobby_bans WHERE asked_at > ? AND (host_profile = ? OR host_dev = ?) AND removal_id NOT IN (SELECT id FROM removals) ORDER BY id DESC LIMIT 100')
      .all(Date.now() - KEEP_MS, w.profileId || '-', w.dev || '-')
      .filter(b => (b.host_profile ? same(b.host_profile, w.profileId) : same(b.host_dev, w.dev)))
      .map(b => ({ id: null, ban: b.id, at: b.asked_at, player: b.player_name, lobby: b.lobby, reason: b.reason, label: (reasonOf(b.reason) || {}).label || '', why: whyOf(b.reason),
        other: b.other, picture: false, shots: [], asked: true, gone: true, answer: { state: b.state, how: b.state === 'banned' ? howLong(b.length) : '', early: !!b.early } }));
    return { removals: [...rows.map(forHost), ...kept].sort((a, b) => b.at - a.at) };
  }));

  // The admin page's log.
  router.get('/admin/log', requireAdmin, wrap(() => ({
    removals: db.db.prepare(`SELECT ${COLS} FROM removals WHERE at > ? ORDER BY id DESC LIMIT 300`).all(Date.now() - KEEP_MS).map(forAdmin),
    // The admin's answers are lines of the log too, at the time they were given, and so is ending a ban early.
    answers: db.db.prepare("SELECT * FROM lobby_bans WHERE state != 'waiting' AND decided_at > ? ORDER BY id DESC LIMIT 300").all(Date.now() - KEEP_MS).flatMap(b => [
      { ban: b.id, at: b.decided_at, player: b.player_name, host: b.host_name, banned: b.state === 'banned', how: b.state === 'banned' ? howLong(b.length, true) : '' },
      ...(b.early ? [{ ban: b.id, at: b.ended_at, player: b.player_name, ended: true }] : [])
    ]),
    // Screenshots have reached the most the arcade keeps, so the newest removals arrived without theirs.
    // "Full" from the moment a removal's screenshots were dropped for lack of room until room is made.
    picturesFull: ![false, null].includes(db.getSetting(DROPPED_FLAG, false)),
    space: { used: picturesTotal(), max: PICTURES_MAX }
  })));

  // The bans waiting for the admin, and the ones running now.
  router.get('/admin/bans', requireAdmin, wrap(() => {
    const now = Date.now();
    const all = db.db.prepare("SELECT * FROM lobby_bans WHERE state IN ('waiting', 'banned') AND ended_at IS NULL ORDER BY id").all().filter(b => b.state === 'waiting' || running(b, now));
    // A ban carries who, where and why itself, so it reads the same if its removal is ever gone;
    // the note, the chat log and the screenshot come from the removal.
    const own = b => ({ id: null, at: b.asked_at, player: b.player_name, host: b.host_name, lobby: b.lobby, reason: b.reason,
      label: (reasonOf(b.reason) || {}).label || '', why: whyOf(b.reason), other: b.other, note: '', picture: false, shots: [], gone: true });
    return {
      lengths: LENGTHS.map(([id, words]) => ({ id, label: id === 'open' ? 'Until I end it' : words.charAt(0).toUpperCase() + words.slice(1) })),
      waiting: all.filter(b => b.state === 'waiting').map(b => { const r = row(b.removal_id); return { ...(r ? forAdmin(r) : own(b)), ban: b.id, times: b.times, lapsed: lapsed(b, now) }; }),
      active: all.filter(b => b.state === 'banned').map(b => ({ ban: b.id, player: b.player_name, host: b.host_name,
        label: (reasonOf(b.reason) || {}).label || '', other: b.other, reason: b.reason, askedAt: b.asked_at, ends: endsWords(b.ends_at, now) }))
    };
  }));
  // Ban, for the length picked, counted from now; or Don't ban.
  router.post('/admin/bans/:id/decide', requireAdmin, wrap(req => {
    const b = banRow(req.params.id);
    if (!b || b.state !== 'waiting') throw fail('That one has been answered already.', 409);
    const body = req.body || {};
    const now = Date.now();
    if (body.ban !== true) {
      db.db.prepare("UPDATE lobby_bans SET state = 'denied', decided_at = ? WHERE id = ? AND state = 'waiting'").run(now, b.id);
      tellBan(b, `The admin decided not to ban you. ${stillOut(b) ? STILL : 'You can join lobbies again.'}`);
      return { ok: true };
    }
    const length = typeof body.length === 'string' ? lengthOf(body.length) : null;
    if (!length) throw fail('Choose how long first.');
    // told goes back to 0: someone already told "you can join again" when the wait ended is told about the ban too.
    db.db.prepare("UPDATE lobby_bans SET state = 'banned', length = ?, decided_at = ?, ends_at = ?, told = 0 WHERE id = ? AND state = 'waiting'").run(length[0], now, endsFor(length[0], now), b.id);
    tellBan(b, `${banLine(length[0], whyYouOf(b.reason))} You can still play on your own.`);
    // (The day's wait can have ended before the answer, so they may be in a lobby again.)
    clearOut(banRow(b.id));
    return { ok: true };
  }));
  router.post('/admin/bans/:id/end', requireAdmin, wrap(req => {
    const b = banRow(req.params.id);
    if (!b || b.state !== 'banned' || !running(b)) throw fail('That ban is over already.', 409);
    db.db.prepare('UPDATE lobby_bans SET ended_at = ?, early = 1 WHERE id = ?').run(Date.now(), b.id);
    tellBan(b, stillOut(b) ? `That ban is over. ${STILL}` : 'Your ban is over, you can join lobbies again.');
    return { ok: true };
  }));

  // The admin's cleanout. Each of these is asked about on the page first; none can be undone.
  // One screenshot: the removal stays in the log.
  router.post('/admin/:id/pictures/:shot/delete', requireAdmin, wrap(req => {
    const r = row(req.params.id);
    const done = r ? db.db.prepare('DELETE FROM removal_pictures WHERE id = ? AND removal_id = ?').run(Number(req.params.shot) || 0, r.id).changes : 0;
    if (!done) throw fail('That screenshot no longer exists.', 404);
    roomAgain();
    return { ok: true };
  }));
  // One removal, with its screenshots and its chat log.
  router.post('/admin/:id/delete', requireAdmin, wrap(req => {
    const r = row(req.params.id);
    if (!r) throw fail('This removal no longer exists.', 404);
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

module.exports = { _checkPictures: checkPictures, pictureWho, picturesToday, WAIT_MS, register, waiting, tidy, keptOut, signingOut, routes, deviceKey, seat, enter, setNotifier, moveOldPictures, picturesTotal, PICTURES_MAX, PICTURES_EACH, banFor, left, endsWords, ago, howLong, banLine, endsFor, LENGTHS, start, sweep, record, cleanAnswers, hostKind, who, sentence, whyOf, whyYouOf, REASONS, KEEP_MS, DEV_COOKIE,
  _row: row, _isPlayer: isPlayer, _isHost: isHost, forPlayer, forHost, forAdmin, fail, db };
