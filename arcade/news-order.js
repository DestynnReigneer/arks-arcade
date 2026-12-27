'use strict';

// Which of two pictures of a game is the newer one. A page hears about its game in more than one way: the live
// updates, the answers to its own taps, and in Words with Family a look every few seconds. An answer can arrive after
// news that was sent later, and shown last it would put the page back in time (a host who picked a color as someone
// joined saw an empty seat, and couldn't start).
//
// So each picture carries stamp(): a number one higher than the last one made, whatever game it was for. The page ignores
// a picture with a lower number than the one it shows (older() in public/live.js). A picture is always made from the game
// as it is at that moment, so a higher number is never older news, and a new room, a rematch or a seat that moves to
// another device needs nothing of its own.
//
// Nothing is written down. After a restart the numbers start again with a new `run`, and pictures from two different
// runs aren't compared: the newest to arrive counts, as it does for a picture with no stamp at all.

const run = require('node:crypto').randomBytes(6).toString('hex');
let n = 0;

module.exports = { stamp: () => ({ run, n: ++n }) };
