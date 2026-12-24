'use strict';

// Run by unit.test.js in its own process, with NODE_ENV=test and a database of its own (RAMBLER_DB). It checks
// where Bucket Drop's jackpot stops growing (arcade/cab-jackpot.js): at 999,250, so the winner's 750 + 999,250 is
// exactly the board's 1,000,000. Prints a JSON list of [label, passed, extra] rows.

const db = require('../db');
const jackpot = require('../arcade/cab-jackpot');
const scores = require('../arcade/scores');

const rows = [];
const ok = (label, passed, extra = '') => rows.push([label, !!passed, String(extra)]);
const J = jackpot.JACKPOTS.bucketdrop;
const key = 'cab_jackpot_bucketdrop';

ok('jackpot cap: base plus the most it can grow to is the board\'s own max', J.base + J.max === scores.GAMES.bucketdrop.max, `${J.base} + ${J.max}`);

db.setSetting(key, { amount: 1234567, won: [] });
ok('jackpot cap: an amount stored above the cap reads 999,250', jackpot.state('bucketdrop').amount === 999250, jackpot.state('bucketdrop').amount);

db.setSetting(key, { amount: 999000, won: [] });
ok('jackpot cap: a game just under the cap grows only up to it', jackpot.played('bucketdrop', false).amount === 999250);
ok('jackpot cap: a game played at the cap stays there', jackpot.played('bucketdrop', false).amount === 999250);

const win = jackpot.played('bucketdrop', true);
ok('jackpot cap: winning it pays 999,250 and starts it over', win.won === 999250 && win.amount === J.start, JSON.stringify(win));
ok('jackpot cap: the winner\'s 1,000,000 can be saved', jackpot.check('bucketdrop', 1000000) === true);
ok('jackpot cap: and only once', jackpot.check('bucketdrop', 1000000) === false);

db.setSetting(key, { amount: J.start, won: [] });
console.log(JSON.stringify(rows));
