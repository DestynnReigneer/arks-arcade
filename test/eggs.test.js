'use strict';

// The easter eggs' own rules (public/eggs.js, eggs-show.js), without a page: the lighthouse's clock, how long there is to
// press the friends, which hint a bottle may bring, the jokes, and that finds are kept with a person's settings. What
// shows on the page is checked in test/browser/eggs.spec.js.

const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const E = require(path.join(ROOT, 'public/eggs.js'));
const S = require(path.join(ROOT, 'public/eggs-show.js'));

async function run({ base }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  console.log('\n-- easter eggs --');

  // The lighthouse.
  const at = (h, m, s = 0) => new Date(2026, 5, 10, h, m, s);
  const lit = [];
  for (let h = 0; h < 24; h++) for (let m = 0; m < 60; m++) if (E.lightAt(at(h, m, 30))) lit.push(`${h}:${m}`);
  ok('the lighthouse is lit for four minutes of the day: 00:00, 11:11, 22:22 and 23:11 (which is 11:11 too)', lit.join(' ') === '0:0 11:11 22:22 23:11', lit.join(' '));
  ok('it waits for the next one, past midnight too', E.untilLight(at(11, 10, 30)) === 30000 && E.untilLight(at(11, 11, 0)) === (11 * 60 + 11) * 60000 && E.untilLight(at(22, 22, 59)) === (48 * 60 + 1) * 1000 && E.untilLight(at(23, 11, 59)) === (48 * 60 + 1) * 1000);

  // The friends.
  const pressed = (...ago) => new Map(ago.map((a, i) => [i, 100000 - a]));
  ok('there are 5 seconds to press four friends, a second more for each one after that', E.pressTime(4, false) === 5000 && E.pressTime(2, false) === 5000 && E.pressTime(6, false) === 7000);
  ok('…and 8 where they stand far apart', E.pressTime(4, true) === 8000 && E.pressTime(6, true) === 10000);
  ok('all of them in time counts, in any order', E.allPressed(pressed(0, 4900, 2000, 3000), 4, 5000, 100000));
  ok('…one pressed too long ago doesn\'t', !E.allPressed(pressed(0, 5100, 2000, 3000), 4, 5000, 100000));
  ok('…nor one missing, nor a friend on their own', !E.allPressed(pressed(0, 1, 2), 4, 5000, 100000) && !E.allPressed(pressed(0), 1, 5000, 100000));

  // The hints.
  const all = Object.keys(S.HINTS);
  let never = true, every = new Set();
  for (let bits = 0; bits < 1 << all.length; bits++) {
    const found = all.filter((_, i) => bits >> i & 1);
    for (let r = 0; r < 1; r += 0.07) {
      const h = S.pickHint(all, found, () => r);
      if (found.length === all.length ? h !== null : !h || found.includes(h)) never = false;
      if (h) every.add(h);
    }
  }
  ok('a hint is never for an egg that was found, and there\'s none once all of them were', never && every.size === all.length);
  ok('a hint is never for an egg this page doesn\'t have', S.pickHint(['ship'], ['ship']) === null && S.pickHint(['ship', 'nothing'], [], () => 0.99) === 'ship');
  const { CHOICES } = require(path.join(ROOT, 'arcade/my-settings.js'));
  ok('every egg with a hint can be kept as found', all.every(n => Array.isArray(CHOICES[`egg-${n}`])), all.join());

  // The jokes.
  const words = S.JOKES.flat();
  ok('there are at least 25 jokes, all different, each a question and an answer', S.JOKES.length >= 25 && new Set(words).size === words.length && S.JOKES.every(([q, a]) => /\?$/.test(q) && /[.!]$/.test(a)));
  ok('jokes and hints are short enough for a small screen', words.every(w => w.length <= 60) && Object.values(S.HINTS).every(w => w.length <= 64));
  const rude = new Set(fs.readFileSync(path.join(ROOT, 'words/blocklist-kids.txt'), 'utf8').split(/\r?\n/).map(w => w.trim().toLowerCase()).filter(w => w && !w.startsWith('#')));
  const bad = [...words, ...Object.values(S.HINTS)].flatMap(w => w.toLowerCase().match(/[a-z]+/g)).filter(w => rude.has(w));
  ok('…and hold no word that\'s kept off the kids\' list', !bad.length, bad.join());
  let seen = [], heard = [], twice = false;
  for (let i = 0; i < S.JOKES.length * 3; i++) {
    const j = S.nextJoke(seen);
    if (heard.at(-1) === j.n) twice = true;
    heard.push(j.n);
    seen = j.seen;
  }
  ok('no joke comes back before all of them were told, and never twice in a row', new Set(heard.slice(0, S.JOKES.length)).size === S.JOKES.length && !twice);
  // (With everything told, the one told last is the only one that can't come. The dice pick the first one left.)
  const told = S.JOKES.map((_, n) => n), after = last => S.nextJoke([...told.filter(n => n !== last), last], () => 0).n;
  ok('…the round after the last one starts with another joke, whatever the dice say', after(0) === 1 && after(5) === 0);
  ok('a list that got spoiled starts over', [null, 'x', [99, -1, 'a', 1.5]].every(s => S.nextJoke(s).seen.length === 1));

  // An ordinary visit to the home page loads the small part only, and a game's page none of it.
  const home = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  ok('the home page asks for eggs.js and nothing else of theirs', (home.match(/["'/](egg[\w-]*\.(?:js|css))/g) || []).join() === '"eggs.js', (home.match(/["'/](egg[\w-]*\.(?:js|css))/g) || []).join());
  const games = fs.readdirSync(path.join(ROOT, 'public')).filter(f => f.endsWith('.html') && f !== 'index.html');
  ok('no other page asks for any of it', games.every(f => !/egg[\w-]*\.(js|css)/.test(fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'))));

  // Kept per person, like their other settings.
  const who = {};
  for (const name of ['Ana', 'Ben']) {
    const r = await fetch(`${base}/api/profiles/test/signin`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: `Egg ${name}`, avatar: 'shiba:1' }) });
    who[name] = { 'X-Profile-Token': (await r.json()).token, 'Content-Type': 'application/json' };
  }
  const read = async name => (await (await fetch(`${base}/api/my-settings/egg-ship`, { headers: who[name] })).json()).value;
  await fetch(`${base}/api/my-settings/egg-ship`, { method: 'PUT', headers: who.Ana, body: '{"value":true}' });
  ok('an egg someone found is kept with their profile, and nobody else\'s', await read('Ana') === true && await read('Ben') === null);

  return { pass, fail };
}

module.exports = { run };
