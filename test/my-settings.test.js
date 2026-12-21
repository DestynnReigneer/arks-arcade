'use strict';

// A person's own settings (arcade/my-settings.js): kept with their profile, and nobody else's to read or change.

async function run({ base }) {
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

  return { pass, fail };
}

module.exports = { run };
