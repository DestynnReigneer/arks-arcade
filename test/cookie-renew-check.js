'use strict';

// Run by unit.test.js in its own process, with NODE_ENV=test and a database of its own
// (RAMBLER_DB). It signs someone in through arcade/arksid.js with a clock it moves by
// hand, and checks when a request carrying the device's own profile token gets the
// sign-in cookie sent again (arcade/token-device.js calls arksid.js for that).
// Prints a JSON list of [label, passed, extra] rows.

const crypto = require('node:crypto');
const db = require('../db');
const profiles = require('../arcade/profiles');
const arksid = require('../arcade/arksid');
const TD = require('../arcade/token-device');

const HOUR = 60 * 60 * 1000, DAY = 24 * HOUR;
let t = Date.UTC(2026, 11, 1, 12);
// A sign-in service that can't be reached: a sign-in then keeps going until it would have ended anyway.
const client = { url: 'http://id.invalid', session: async () => { throw new Error('away'); }, appCall: async () => { throw new Error('away'); } };
profiles.setArksMode(true);
const arks = arksid.createArksId({ client, now: () => t, profiles });

const signIn = (id, name, days) => arks.start({ user: { id, name, role: 'adult', boardName: name }, sessionId: 's_' + crypto.randomBytes(8).toString('hex'), expiresAt: t + days * DAY }).token;
const hash = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const keyOf = cookie => db.db.prepare('SELECT key FROM arcade_signins WHERE token_hash = ?').get(hash(cookie)).key;
const profileOf = id => db.db.prepare('SELECT * FROM arcade_profiles WHERE arksid_user = ?').get(id);

const kimCookie = signIn('u_kim0000001', 'Kim', 40);
const kimToken = profiles.tokenFor(profileOf('u_kim0000001'), keyOf(kimCookie));
const samCookie = signIn('u_sam0000001', 'Sam', 40);

// One request through the check: how many times the sign-in cookie was sent again, and for how long.
function request(cookie, token) {
  const sent = [];
  const req = { headers: { cookie: `arcade_me=${cookie}`, 'x-profile-token': token }, body: {}, secure: false };
  const res = { headersSent: false, cookie: (name, value, opts) => { sent.push({ name, value, days: opts.maxAge / DAY, httpOnly: opts.httpOnly }); } };
  const taken = TD.strip(req, res);
  return { sent, taken, kept: req.headers['x-profile-token'] === token };
}
const renewedWith = (r, cookie) => r.sent.length === 1 && r.sent[0].name === 'arcade_me' && r.sent[0].value === cookie && r.sent[0].days === 15 && r.sent[0].httpOnly === true;

const rows = [];
const ok = (label, passed, extra) => rows.push([label, !!passed, extra === undefined ? '' : String(extra)]);

ok('the token is the device\'s own and verifies', !!profiles.verify(kimToken));
const first = request(kimCookie, kimToken);
ok('the first request with the device\'s own token sends the cookie again, for 15 days', first.kept && renewedWith(first, kimCookie), JSON.stringify(first.sent));
const sameDay = request(kimCookie, kimToken);
t += 23 * HOUR;
const stillSameDay = request(kimCookie, kimToken);
ok('…and not again for the rest of that day', sameDay.sent.length === 0 && stillSameDay.sent.length === 0 && stillSameDay.kept);
t += 2 * HOUR;
const nextDay = request(kimCookie, kimToken);
const afterThat = request(kimCookie, kimToken);
ok('a day later it\'s sent once more', renewedWith(nextDay, kimCookie) && afterThat.sent.length === 0, JSON.stringify(nextDay.sent));

// A token that names this sign-in but doesn't verify renews nothing, however many days go by.
const parts = kimToken.split('.');
const forged = `${parts[0]}.${parts[1]}.${'A'.repeat(parts[2].length)}`;
t += 2 * DAY;
const bad = request(kimCookie, forged);
ok('a token with this sign-in\'s key and a wrong signature doesn\'t send the cookie again', !profiles.verify(forged) && bad.sent.length === 0);
const stillDue = request(kimCookie, kimToken);
ok('…and doesn\'t use up the day\'s one renewal either', renewedWith(stillDue, kimCookie));

// Someone else's token on this device is taken off, and renews nothing.
t += 2 * DAY;
const foreign = request(samCookie, kimToken);
ok('a token on a device signed in as someone else is taken off and renews nothing', foreign.taken === 1 && !foreign.kept && foreign.sent.length === 0);

// A sign-in that has ended: the token doesn't verify anymore and the cookie isn't sent again.
const shortCookie = signIn('u_alex000001', 'Alex', 1);
const shortToken = profiles.tokenFor(profileOf('u_alex000001'), keyOf(shortCookie));
const whileGoing = request(shortCookie, shortToken);
t += 3 * DAY;
const ended = request(shortCookie, shortToken);
ok('a sign-in that has ended gets no cookie sent again', renewedWith(whileGoing, shortCookie) && ended.sent.length === 0 && !profiles.verify(shortToken));

console.log(JSON.stringify(rows));
// The sign-in service's stand-in left a retry timer or two behind; nothing else is waited for.
process.exit(0);
