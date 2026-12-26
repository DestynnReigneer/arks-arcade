'use strict';

// What a page tells the TV app before its screen saver comes on (public/tv-idle.js): the rules on their own, and
// that every page a TV can open has the file. test/browser/tv-idle.spec.js asks the real pages.

const path = require('node:path');
const fs = require('node:fs');

async function run({ root }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  const { decide, mark } = require(path.join(root, 'public', 'tv-idle.js'));
  const at = s => decide({ setup: false, media: false, lobby: null, page: null, play: null, back: null, waits: null, ended: false, reading: false, clips: 0, ...s });

  console.log('\n-- the TV\'s screen saver: what a page answers --');
  ok('a page that never said where it is gives no answer', at({}) === null);
  ok('a page to look at stands still', at({ page: { busy: false } }) === 'still:0');
  ok('…and one that\'s being used is busy', at({ page: { busy: true } }) === 'busy');
  ok('a game being played on the TV is busy', at({ play: { active: true } }) === 'busy');
  ok('…paused, over or not started, it stands still', at({ play: { active: false } }) === 'still:0');
  ok('…and while How to play has stopped it', at({ play: { active: true }, reading: true }) === 'still:0');
  ok('How to play doesn\'t stop a game people play on their own devices', at({ back: { menu: false, busy: true }, reading: true }) === 'busy');
  ok('a game\'s menu stands still', at({ back: { menu: true, busy: false } }) === 'still:0' && at({ back: { menu: true } }) === 'still:0');
  ok('a game that\'s going is busy', at({ back: { menu: false, busy: true } }) === 'busy');
  ok('…and so is one that never says whether it\'s going', at({ back: { menu: false } }) === 'busy');
  ok('…a list of lobbies isn\'t a game', at({ back: { menu: false, busy: false } }) === 'still:0');
  ok('the card at the end of a game stands still', at({ back: { menu: false }, ended: true }) === 'still:0');
  ok('a video that\'s playing is busy, even on a menu', at({ media: true, back: { menu: true } }) === 'busy');
  ok('…and over a paused game', at({ media: true, play: { active: false } }) === 'busy');
  ok('setting the TV up is busy, whatever is under it', at({ setup: true, page: { busy: false } }) === 'busy' && at({ setup: true, lobby: 'Kim' }) === 'busy');
  ok('a game that waits for somebody says so', /^wait:\d+$/.test(at({ play: { active: true }, waits: 'e4' })) && /^wait:\d+$/.test(at({ back: { menu: false, busy: true }, waits: 'e4' })));
  ok('…also where nothing counts as being played yet', /^wait:/.test(at({ play: { active: false }, waits: 'launch' })));
  ok('…with another number once somebody has moved', at({ play: { active: true }, waits: 'e4' }) !== at({ play: { active: true }, waits: 'e5' }));
  ok('…but not while How to play is over it', at({ play: { active: true }, waits: 'e4', reading: true }) === 'still:0');
  ok('…nor while a clip plays, the TV is set up, or it\'s still a lobby', at({ media: true, waits: 'e4' }) === 'busy' && at({ setup: true, waits: 'e4' }) === 'busy' && at({ lobby: 'Kim', waits: 'e4' }).startsWith('lobby:'));
  ok('a lobby says it\'s a lobby', /^lobby:\d+$/.test(at({ lobby: 'Kim 1 of 8', back: { menu: false } })));
  ok('…with another number once someone joins', at({ lobby: 'Kim 1 of 8' }) !== at({ lobby: 'Kim Sam 2 of 8' }));
  ok('…and the same number while nothing changes', at({ lobby: 'Kim 1 of 8' }) === at({ lobby: 'Kim 1 of 8' }));
  ok('a clip that turns up changes the number', at({ page: { busy: false }, clips: 1 }) === 'still:1' && at({ lobby: 'Kim', clips: 1 }) !== at({ lobby: 'Kim' }));
  ok('every answer is one the app can read', [at({ lobby: 'é✨'.repeat(4000) }), at({ page: { busy: false }, clips: 123456 }), at({ waits: 'é'.repeat(4000) })].every(a => /^(still|lobby|wait):\d{1,4}$/.test(a)) && mark('', 0) === 0);

  const pages = fs.readdirSync(path.join(root, 'public')).filter(f => f.endsWith('.html') && f !== 'admin.html');
  const without = pages.filter(f => !fs.readFileSync(path.join(root, 'public', f), 'utf8').includes('<script src="tv-idle.js"'));
  ok('every page a TV can open has it', pages.length > 20 && without.length === 0, without.join(', '));

  return { pass, fail };
}

module.exports = { run };
