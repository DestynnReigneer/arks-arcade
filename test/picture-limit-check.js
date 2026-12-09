'use strict';

// Run by unit.test.js in its own process with NODE_ENV=test, so loading the removals module opens the test
// database. The day's screenshot limit, as a table over every way a removal can arrive:
//   the lobby's host seat made by a profile, or not
//   the request carrying a profile, or not
//   the request signed in as an adult, on a kid's or a teen's device, or not signed in
//   this device's key sent every time, a fresh one every time, or none
// In every one, twelve removals of five screenshots store at most that kind's limit, no kind's limit is
// higher than a signed-in adult's with a profile, and every saved row is labeled the way it was counted.
// Prints a JSON list of [label, passed].

const R = require('../arcade/removals');
const db = R.db.db;
const PIC = { bytes: Buffer.from('x'), ext: 'png' };
const out = [];
const made = [];
let n = 0, worst = '';
let allOk = true, labels = true, adultOnlyWithProfile = true, combos = 0;

for (const seat of [true, false]) {
  for (const token of [true, false]) {
    for (const signin of ['adult', 'kid', 'none']) {
      for (const device of ['sent', 'fresh', 'none']) {
        n++;
        combos++;
        const name = `seat ${seat ? 'by a profile' : 'by nobody'}, ${token ? 'profile sent' : 'no profile sent'}, ${signin}, device ${device}`;
        const seatProfile = seat ? `tbl-seat-${n}` : null;
        // A host who sends a profile sends their own: the seat's when the seat has one.
        const askProfile = token ? (seatProfile || `tbl-ask-${n}`) : null;
        const fp = `tblfp${String(n).padStart(3, '0')}x`.padEnd(24, '0');
        let stored = 0, limit = 0;
        for (let post = 0; post < 12; post++) {
          // A kid's or a teen's device never gets as far as the count: the removal is refused.
          if (signin === 'kid') break;
          const dev = device === 'sent' ? `${String(n).padStart(4, '0')}`.repeat(8) : device === 'fresh' ? require('node:crypto').randomBytes(16).toString('hex') : null;
          const w = R.pictureWho({ kind: signin === 'adult' ? 'adult' : 'guest', seatProfile, askProfile, dev, fp });
          limit = w.limit;
          if (w.kind === 'adult' && !w.profile) adultOnlyWithProfile = false;
          const pictures = [PIC, PIC, PIC, PIC, PIC];
          try { R._checkPictures(pictures, w); } catch { continue; }
          const r = R.record({ game: 'chess', title: 'Chess', room: 'ZZZZ', host: { name: 'H', profileId: w.profile, dev: w.dev, fp: w.fp, kind: w.kind },
            player: { name: 'P', dev: null }, answers: { reason: 'rude', other: '', note: 'n', pictures } });
          made.push(r.id);
          stored += 5;
          const row = db.prepare('SELECT host_profile, host_dev, host_fp, host_kind FROM removals WHERE id = ?').get(r.id);
          if (row.host_kind !== w.kind || row.host_profile !== w.profile || row.host_dev !== w.dev || row.host_fp !== w.fp) labels = false;
        }
        const want = signin === 'kid' ? 0 : signin === 'adult' && (seat || token) ? 50 : 15;
        const ok = stored <= want && limit <= 50 && (signin === 'kid' || limit === want) && (signin === 'kid' || stored === want);
        if (!ok) { allOk = false; worst = worst || `${name}: stored ${stored}, limit ${limit}, wanted ${want}`; }
      }
    }
  }
}
out.push([`screenshots: all ${combos} ways a removal can arrive store at most their kind's limit (15, or 50 for a signed-in adult with a profile)${worst ? ' — ' + worst : ''}`, allOk && combos === 36]);
out.push(['screenshots: a host only counts as an adult with a profile known', adultOnlyWithProfile]);
out.push(['screenshots: every saved row is labeled the way it was counted', labels]);

// A row counts under every identity it has: an adult's rows at an address count for a guest at that address,
// and the other way round.
{
  const fp = 'tblshared'.padEnd(24, '0');
  const adult = R.pictureWho({ kind: 'adult', seatProfile: 'tbl-shared', dev: null, fp });
  for (let i = 0; i < 3; i++) made.push(R.record({ game: 'chess', title: 'Chess', room: 'ZZZZ', host: { name: 'H', profileId: adult.profile, dev: null, fp, kind: adult.kind },
    player: { name: 'P', dev: null }, answers: { reason: 'rude', other: '', note: 'n', pictures: [PIC, PIC, PIC, PIC, PIC] } }).id);
  const guest = R.pictureWho({ kind: 'guest', dev: null, fp });
  let refused = false;
  try { R._checkPictures([PIC], guest); } catch { refused = true; }
  out.push(['screenshots: a row counts under every identity it has, whatever kind saved it', refused && R.picturesToday(guest) === 15 && R.picturesToday(adult) === 15]);
}

// Signed in through the sign-in service, the account's own profile is the one that counts, whatever the seat
// was made with: nobody adds to their allowance by sitting on a seat another profile made.
{
  const w = R.pictureWho({ kind: 'adult', seatProfile: 'tbl-someone', askProfile: 'tbl-me', signedIn: true, dev: null, fp: null });
  const v = R.pictureWho({ kind: 'guest', seatProfile: 'tbl-someone', askProfile: null, signedIn: true, dev: null, fp: null });
  out.push(['screenshots: signed in, it counts under the signed-in profile, not the seat\'s', w.profile === 'tbl-me' && w.kind === 'adult' && v.profile === 'tbl-someone' && v.kind === 'guest']);
}

for (const id of made) { db.prepare('DELETE FROM removal_pictures WHERE removal_id = ?').run(id); db.prepare('DELETE FROM removals WHERE id = ?').run(id); }
R.sweep();
console.log(JSON.stringify(out));
