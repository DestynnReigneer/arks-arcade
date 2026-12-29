'use strict';

// A person's own settings (arcade/my-settings.js): kept with their profile, and nobody else's to read or change.

async function run({ base, root }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  async function api(p, method = 'GET', body, headers = {}) {
    const res = await fetch(base + p, {
      method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    return { status: res.status, data: await res.json().catch(() => null), cache: res.headers.get('cache-control') };
  }
  console.log('\n-- your own settings --');
  const AUTO = '/api/my-settings/sharks-auto-shoot';
  const as = {};
  for (const name of ['Ana', 'Ben']) {
    const { data } = await api('/api/profiles/test/signin', 'POST', { name: `MS ${name}`, avatar: 'shiba:1' });
    as[name] = { id: data.id, h: { 'X-Profile-Token': data.token } };
  }
  const read = async who => (await api(AUTO, 'GET', undefined, as[who].h)).data.value;

  const first = await api(AUTO, 'GET', undefined, as.Ana.h);
  ok('someone who never chose has nothing saved', first.status === 200 && first.data.value === null && first.cache === 'no-store', JSON.stringify(first));
  const on = await api(AUTO, 'PUT', { value: true }, as.Ana.h);
  ok('turning it on is saved with the profile', on.status === 200 && on.data.value === true && await read('Ana') === true);
  ok('…and nobody else has it on', await read('Ben') === null);
  await api(AUTO, 'PUT', { value: false }, as.Ben.h);
  ok('…and someone else turning theirs off changes only theirs', await read('Ana') === true && await read('Ben') === false);
  await api(AUTO, 'PUT', { value: false }, as.Ana.h);
  ok('it can be turned off again', await read('Ana') === false);

  // Naming someone else changes nothing: whose setting it is comes from the token alone.
  await api(`${AUTO}?profile=${as.Ana.id}&profileId=${as.Ana.id}`, 'PUT', { value: true, profileId: as.Ana.id, id: as.Ana.id }, as.Ben.h);
  ok('asking with someone else\'s id only ever reaches your own', await read('Ana') === false && await read('Ben') === true);
  for (const [what, h] of [['nobody', {}], ['a made-up token', { 'X-Profile-Token': 'x.y.z' }], ['a spoiled token', { 'X-Profile-Token': as.Ana.h['X-Profile-Token'].slice(0, -3) + 'zzz' }]]) {
    const r = await api(AUTO, 'GET', undefined, h), w = await api(AUTO, 'PUT', { value: true }, h);
    ok(`${what} can't read or change a setting`, r.status === 401 && w.status === 401 && !('value' in (r.data || {})), `${r.status} ${w.status}`);
  }
  ok('…and nothing was changed by trying', await read('Ana') === false);

  // A choice sent late says how long ago it was made, and never takes a newer one's place.
  await api(AUTO, 'PUT', { value: false }, as.Ana.h);
  const late = await api(AUTO, 'PUT', { value: true, ago: 60000 }, as.Ana.h);
  ok('a choice made before the one that is saved is left out, and the answer says what is saved', late.status === 200 && late.data.value === false && await read('Ana') === false);
  const { data: cy } = await api('/api/profiles/test/signin', 'POST', { name: 'MS Cy', avatar: 'shiba:1' });
  as.Cy = { id: cy.id, h: { 'X-Profile-Token': cy.token } };
  ok('a late choice is saved when nothing newer is', (await api(AUTO, 'PUT', { value: true, ago: 3600000 }, as.Cy.h)).data.value === true && await read('Cy') === true);
  ok('…and a choice made after it still counts', (await api(AUTO, 'PUT', { value: false, ago: 1000 }, as.Cy.h)).data.value === false);
  let odd = true;
  for (const ago of [-60000, '5', null, { a: 1 }]) if ((await api(AUTO, 'PUT', { value: true, ago }, as.Ana.h)).status !== 400) odd = false;
  ok('a choice can\'t come from the future', odd && await read('Ana') === false);
  await api(AUTO, 'PUT', { value: true, at: Date.now() + 1e12, updated_at: Date.now() + 1e12 }, as.Ana.h);
  ok('…and a time the device names is not read, so the next choice counts', (await api(AUTO, 'PUT', { value: false }, as.Ana.h)).data.value === false);

  let refused = true;
  for (const body of [{}, { value: 'on' }, { value: 1 }, { value: null }, { value: { a: 1 } }, []]) if ((await api(AUTO, 'PUT', body, as.Ana.h)).status !== 400) refused = false;
  ok('only on or off can be saved', refused && await read('Ana') === false);
  let unknown = true;
  for (const name of ['nothing', '__proto__', 'constructor']) if ((await api(`/api/my-settings/${name}`, 'PUT', { value: true }, as.Ana.h)).status !== 404) unknown = false;
  ok('and only for a setting that exists', unknown);

  // Corpo Run's highest level only goes up, however late or old a device's answer is.
  {
    const LV = '/api/my-settings/corporun-level';
    const put = (value, more = {}) => api(LV, 'PUT', { value, ...more }, as.Ana.h), now = async () => (await api(LV, 'GET', undefined, as.Ana.h)).data.value;
    await put(4); await put(7);
    ok('a level reached is saved', await now() === 7);
    ok('…and a lower one never takes its place', (await put(3)).data.value === 7 && await now() === 7);
    ok('…but a higher one counts, even when it was reached before the last one was sent', (await put(9, { ago: 3600000 })).data.value === 9 && await now() === 9);
    const { DatabaseSync } = require('node:sqlite'), db = new DatabaseSync(require('node:path').join(root, 'data', 'test.db'), { timeout: 5000 });
    db.prepare('UPDATE profile_settings SET updated_at = ? WHERE profile_id = ? AND name = ?').run(Date.now() + 30 * 864e5, String(as.Ana.id), 'corporun-level');
    db.close();
    ok('…and a clock that was ahead once keeps no level out', (await put(10)).data.value === 10 && await now() === 10);
    ok('only a level the game has can be saved', (await put(21)).status === 400 && (await put(0)).status === 400 && (await put('5')).status === 400 && await now() === 10);
  }

  // Space Sharks' safe time and game speed: one of their own choices, kept per person like Auto shoot.
  const SAFE = '/api/my-settings/sharks-safe-time', SPEED = '/api/my-settings/sharks-speed';
  const readIt = async (p, who) => (await api(p, 'GET', undefined, as[who].h)).data.value;
  ok('nobody has a safe time or a speed saved to begin with', await readIt(SAFE, 'Ana') === null && await readIt(SPEED, 'Ana') === null);
  let kept = true;
  for (const v of [1, 2, 3]) if ((await api(SAFE, 'PUT', { value: v }, as.Ana.h)).data.value !== v || await readIt(SAFE, 'Ana') !== v) kept = false;
  for (const v of ['fastest', 'fast', 'normal', 'fast']) if ((await api(SPEED, 'PUT', { value: v }, as.Ana.h)).data.value !== v || await readIt(SPEED, 'Ana') !== v) kept = false;
  ok('a safe time of 1, 2 or 3 seconds and a speed of normal, fast or fastest are kept', kept && await readIt(SAFE, 'Ana') === 3 && await readIt(SPEED, 'Ana') === 'fast');
  await api(SAFE, 'PUT', { value: 1 }, as.Ben.h);
  await api(SPEED, 'PUT', { value: 'fastest' }, as.Ben.h);
  ok('…each person their own', await readIt(SAFE, 'Ana') === 3 && await readIt(SPEED, 'Ana') === 'fast' && await readIt(SAFE, 'Ben') === 1 && await readIt(SPEED, 'Ben') === 'fastest' && await readIt(SPEED, 'Cy') === null);
  let badChoice = true;
  for (const value of [0, 4, 2.5, '2', true, null, -1, 1e9]) if ((await api(SAFE, 'PUT', { value }, as.Ana.h)).status !== 400) badChoice = false;
  for (const value of ['slow', 'Fast', 1.25, 2, true, '', '__proto__', ['fast']]) if ((await api(SPEED, 'PUT', { value }, as.Ana.h)).status !== 400) badChoice = false;
  const badAnswer = await api(SPEED, 'PUT', { value: 'ludicrous' }, as.Ana.h);
  ok('anything else is refused, and the saved choice stays', badChoice && await readIt(SAFE, 'Ana') === 3 && await readIt(SPEED, 'Ana') === 'fast' && /choices/.test(badAnswer.data.error));
  ok('…and the wrong kind of choice for one setting is refused there too', (await api(AUTO, 'PUT', { value: 'fast' }, as.Ana.h)).status === 400 && (await api(SPEED, 'PUT', { value: true }, as.Ana.h)).status === 400);
  // A row kept from when every setting was on or off (1 or 0) still reads as on or off.
  // (Written straight into the test arcade's database, the one the server it started uses.)
  const { DatabaseSync } = require('node:sqlite');
  const file = new DatabaseSync(require('node:path').join(root, 'data', 'test.db'), { timeout: 5000 });
  file.prepare('INSERT OR REPLACE INTO profile_settings (profile_id, name, value, updated_at) VALUES (?, ?, ?, ?)').run(String(as.Cy.id), 'sharks-auto-shoot', 1, Date.now());
  ok('an older on-or-off row still reads as on', await read('Cy') === true);

  // Deleting a profile takes what only that person could use with it, and nobody else's.
  const OWN = [['profile_settings', 'profile_id'], ['paused_games', 'profile_id'], ['home_arrangement', 'profile_id'], ['rambler_players', 'id'], ['rambler_milestones', 'player_id'], ['trivia_seen', 'who', 'p:']];
  for (const who of ['Ana', 'Ben']) {
    file.prepare('INSERT INTO paused_games (profile_id, game, state, detail, stamp, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(as[who].id, 'snake', '{}', '', 'x', Date.now());
    file.prepare('INSERT INTO home_arrangement (profile_id, updated_at) VALUES (?, ?)').run(as[who].id, Date.now());
    file.prepare('INSERT OR IGNORE INTO rambler_players (id, name) VALUES (?, ?)').run(as[who].id, `MS ${who}`);
    file.prepare('INSERT INTO rambler_milestones (player_id, code) VALUES (?, ?)').run(as[who].id, 'test');
    file.prepare('INSERT INTO trivia_seen (who, qid, seen_at) VALUES (?, ?, ?)').run(`p:${as[who].id}`, 'q', Date.now());
  }
  const left = who => OWN.map(([t, col, before = '']) => file.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${col} = ?`).get(before + as[who].id).n > 0);
  const daily = () => file.prepare('SELECT player_name FROM rambler_daily WHERE player_id = ?').get(as.Ana.id);
  file.prepare('INSERT INTO rambler_daily (day, player_id, score, words, player_name) VALUES (?, ?, ?, ?, ?)').run('2001-01-01', as.Ana.id, 12, 3, 'MS Ana');
  const before = left('Ana').every(Boolean) && left('Ben').every(Boolean);
  const gone = await api(`/api/profiles/admin/${as.Ana.id}`, 'DELETE', undefined, { 'X-Admin-Token': 'test-admin-token' });
  ok('deleting a profile deletes what only that person could use', before && gone.status === 200 && !left('Ana').some(Boolean), JSON.stringify(left('Ana')));
  ok('…and nobody else\'s', left('Ben').every(Boolean));
  ok('…and their scores stay, with their name', !!daily() && daily().player_name === 'MS Ana');
  file.close();

  return { pass, fail };
}

module.exports = { run };
