'use strict';

// Who can't play an adult game: a kid's or a teen's device (the maintainer,
// 2026-11-15), and a TV that's for kids, until an adult opens the adult games
// on it (ARKS ID contract v26). Everyone else can, guests included, and nobody
// types a password. A device is a kid's when it's signed in to a kid's or a
// teen's ARKS ID account, or when nobody is signed in and ARKS ID says the
// device belongs to a kid or a teen (a kid's own device can't play as a guest,
// so this is mostly the signed-in case). The TV app before its TV is set up has
// the family games only, too.
//
//   use(whoIs, deviceOf, glance) whoIs(req, { quiet }) -> { account, tv, adultOpen } or null; deviceOf(req) -> { known, ownerRole } or null;
//                               glance(req) -> { tv } or null, from what the arcade already knows
//   await kid(req)               false, or who can't play: 'kid' (a kid's or a teen's device) 'tv' (a TV with the family games only)
//                               or 'new-tv' (the TV app, before its TV is set up)
//   await kidPerson(req)         the same without the TVs: a TV that hosts a lobby isn't a kid's device (arcade/removals.js)
//   await familyTv(req, { quiet }) is it a TV with the family games only? Asked on nearly every request of an adult game, so anyone
//                               who isn't a TV is answered without asking the sign-in service. quiet: a page left open is
//                               asking, so it doesn't count as anyone using the arcade
//   await tvLine(req)            what such a TV is told
//   refuse(isKid, adult)         throws a 403 when adult is true and kid() said the device can't
//   await refuseKids(req, adult) kid() and refuse() together
//
// Without ARKS ID nobody can be told apart, so nobody counts as a kid here;
// adult levels are off on such an arcade anyway (arcade/adult-pin.js).

const ADULTS = ['admin', 'adult'];
const KID_LINE = 'Adult games aren\'t available on a kid\'s account.';
const TV_LINE = 'This TV is for kids, so an adult has to open the adult games on it first.';
const NEW_TV_LINE = 'Set up this TV first. Then you can choose the adult games on it.';
const TV_APP = /(^|\s)ARKS-TV\//;
let whoIs = null;
let deviceOf = null;
let glance = null;
function use(fn, dev, look) {
  whoIs = typeof fn === 'function' ? fn : null;
  deviceOf = typeof dev === 'function' ? dev : null;
  glance = typeof look === 'function' ? look : null;
}

async function kid(req) {
  const who = await me(req);
  const tv = isFamilyTv(req, who);
  if (tv) return tv;
  return isKidPerson(req, who) ? 'kid' : false;
}
const kidPerson = async req => isKidPerson(req, await me(req));
const familyTv = async (req, { quiet = false } = {}) => !isPerson(req) && !!isFamilyTv(req, await me(req, { quiet }));
const tvLine = async req => (isFamilyTv(req, await me(req)) === 'new-tv' ? NEW_TV_LINE : TV_LINE);

// Signed in here as a person, as far as the arcade already knows. (A TV never turns into a person.)
function isPerson(req) {
  try { const here = glance && glance(req); return !!here && !here.tv; } catch { return false; }
}
function isFamilyTv(req, who) {
  if (!whoIs) return false;
  if (who) return who.tv && !who.adultOpen ? 'tv' : false;
  return TV_APP.test(req.get('User-Agent') || '') ? 'new-tv' : false;
}
function isKidPerson(req, who) {
  if (!whoIs) return false;
  if (who) return !who.tv && !ADULTS.includes(who.account && who.account.role);
  let d = null;
  try { d = deviceOf ? deviceOf(req) : null; } catch { d = null; }
  return !!(d && d.known && d.ownerRole && !ADULTS.includes(d.ownerRole));
}

// Signed in on this device as an adult or the admin (never a TV, never a guest).
// profile: without ARKS ID nobody is signed in, so nobody is an adult here; the
// tests' own profiles (NODE_ENV=test, arcade/profiles.js) count as adults.
async function adult(req, profile = null) {
  if (!whoIs) return process.env.NODE_ENV === 'test' && !!profile;
  let me = null;
  try { me = await whoIs(req); } catch { me = null; }
  return !!(me && !me.tv && ADULTS.includes(me.account && me.account.role));
}

// Who is signed in on this device through the sign-in service: { account, profile, tv } or null.
async function me(req, { quiet = false } = {}) {
  if (!whoIs) return null;
  try { return (await whoIs(req, { quiet })) || null; } catch { return null; }
}

function refuse(isKid, adult) {
  if (adult && isKid) throw Object.assign(new Error(isKid === 'tv' ? TV_LINE : isKid === 'new-tv' ? NEW_TV_LINE : KID_LINE), { status: 403 });
}

async function refuseKids(req, adult) {
  if (!adult) return;
  refuse(await kid(req), adult);
}

module.exports = { use, kid, kidPerson, familyTv, tvLine, adult, me, refuse, refuseKids, KID_LINE, TV_LINE };
