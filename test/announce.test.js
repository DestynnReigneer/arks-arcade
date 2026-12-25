'use strict';

// Announcing a new game from the admin page (arcade/announce.js), and telling the sign-in service who lost 1st place
// (arcade/push.js), against the pretend sign-in service.

async function run({ base, offBase, fake, fetch: bare, admin }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  const show = x => JSON.stringify(x);
  async function go(path, { body, key = admin, at = base, headers = {} } = {}) {
    const res = await bare(at + path, { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body),
      headers: { ...(key ? { 'X-Admin-Token': key } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers } });
    return { status: res.status, data: await res.json().catch(() => null) };
  }
  const api = '/api/admin/announce';
  const send = (body, o) => go(api, { body: { game: 'sharks', what: 'new', where: 'both', ...body }, ...o });
  const fresh = () => { fake.news = []; fake.announced.clear(); fake.set = {}; fake.newsChannel = true; fake.newsOld = false; fake.newsAnswer = 0; fake.pushDown = false; fake.bellOld = false; fake.switchesFail = null; };

  console.log('\n-- announcing: who can, and when --');
  fresh();
  ok('only an admin gets in', (await go(api, { key: null })).status === 401 && (await go(`${api}/sharks`, { key: null })).status === 401 && (await send({}, { key: null })).status === 401 && fake.news.length === 0);
  const off = await go(api, { at: offBase });
  ok('without ARKS ID there is nothing to announce with', off.status === 200 && show(off.data) === '{"on":false}', show(off));
  let r = await go(api);
  ok('with it, every game is there under its name', r.data.on && r.data.ready && r.data.games.some(g => g.id === 'crisscross' && g.name === 'Words with Family') && r.data.games.length === 23, show(r.data));
  ok('looking at it sends nothing', fake.news.length === 0 && fake.bell.every(i => i.kind !== 'news'));
  ok('what is missing is said', (await send({ game: 'nope' })).status === 400 && (await send({ where: 'here' })).status === 400 && (await send({ what: 'x' })).status === 400 &&
    (await send({ what: 'update', text: ' \n ' })).data.error === 'Write what\'s new first.' && (await send({ what: 'update', text: 'x'.repeat(201) })).status === 400 && fake.news.length === 0);

  console.log('\n-- announcing a new game --');
  r = await send({});
  const n = fake.news[0] || {};
  ok('it goes to everyone who can open the game', r.data.sent && fake.news.length === 1 && n.to === 'everyone' && n.kind === 'news' && n.feature === 'game.sharks' && n.where === 'both' && n.url === '/sharks.html' && n.tag === 'news-sharks', show(fake.news));
  ok('in the approved words', n.title === 'Just added' && n.body === 'Space Sharks just landed in the Arcade. Come try it!' && n.game === 'Space Sharks' && r.data.message === 'Announced! It\'s on its way to devices and Discord.', show([n, r.data]));
  r = await send({ where: 'devices' });
  ok('a second time within 30 days, the admin hears nothing was sent', r.status === 200 && r.data.sent === false && r.data.message === 'Nothing was sent. Space Sharks was already announced in the last 30 days.', show(r));
  fresh();
  for (const [where, words] of [['devices', 'devices'], ['discord', 'Discord']]) {
    fake.announced.clear();
    r = await send({ where });
    ok(`${where} only goes there`, r.data.sent && fake.news[fake.news.length - 1].where === where && r.data.message === `Announced! It's on its way to ${words}.`, show(r));
  }
  fresh();
  fake.newsChannel = false;
  r = await send({});
  ok('with no channel for news, it says it only went to devices', r.data.sent && /on its way to devices\. It didn't go to Discord/.test(r.data.message), show(r));
  fresh();
  fake.newsChannel = false;
  r = await send({ where: 'discord' });
  ok('…and Discord by itself sends nothing', r.data.sent === false && /none of your Discord channels get News/.test(r.data.message) && !fake.announced.size, show(r));

  console.log('\n-- announcing something new in a game --');
  fresh();
  const words = 'Space Sharks has\nboss fights now.';
  r = await send({ what: 'update', text: words });
  const u1 = fake.news[0] || {};
  ok('it goes out in the admin\'s own words, on one line', r.data.sent && u1.body === 'Space Sharks has boss fights now.' && /^news-sharks-[0-9a-f]{8}$/.test(u1.tag) && u1.feature === 'game.sharks', show(u1));
  r = await send({ what: 'update', text: words });
  ok('the same words again send nothing', r.data.sent === false && r.data.message === 'Nothing was sent. You already announced this in the last 30 days.', show(r));
  ok('other words, or the game itself, still can', (await send({ what: 'update', text: 'And a new ship.' })).data.sent && (await send({})).data.sent);

  console.log('\n-- announcing: a game that isn\'t open to everyone --');
  fresh();
  ok('a game everyone can open says so', (await go(`${api}/sharks`)).data.everyone === true);
  fake.set = { 'game.sharks': { roles: { guest: false, kid: false, teen: false, adult: false } } };
  ok('one only admins can open doesn\'t', (await go(`${api}/sharks`)).data.everyone === false && (await go(`${api}/chess`)).data.everyone === true);
  r = await send({});
  ok('…and isn\'t announced yet, so it can be later', r.data.sent === false && /^Nothing was sent\. Only admins can open Space Sharks so far/.test(r.data.message) && !fake.announced.size, show(r));
  // Milo is a kid who's signed in here, and kids can't open it while guests can.
  let jar = '';
  {
    const cookies = new Map();
    fake.next = 'milo';
    let to = `${base}/auth/signin?return=%2F`;
    for (let hop = 0; hop < 8 && to; hop++) {
      const res = await bare(to, { redirect: 'manual', headers: { Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
      for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split(/=(.*)/s); cookies.set(k, v); }
      to = res.headers.get('location') ? new URL(res.headers.get('location'), to).href : null;
    }
    jar = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  fake.set = { 'game.sharks': { roles: { kid: false } } };
  ok('one kids can\'t open starts on devices only', (await go(`${api}/sharks`)).data.everyone === false);
  fake.set = {};
  ok('…and the answer is always the one from right now', (await go(`${api}/sharks`)).data.everyone === true);
  const asked = async () => show((await go(`${api}/sharks`)).data);
  fake.switchesFail = () => true;
  ok('when ARKS ID can\'t be asked who can open it, that isn\'t everyone', await asked() === '{"everyone":false,"unknown":true}', await asked());
  fake.switchesFail = session => session !== '';
  ok('…and one question without an answer is enough', await asked() === '{"everyone":false,"unknown":true}', await asked());
  fake.set = { 'game.sharks': { roles: { guest: false } } };
  ok('…unless another one already says no', await asked() === '{"everyone":false,"unknown":false}', await asked());
  fake.set = {}; fake.switchesFail = null;
  ok('…and once it answers again, it\'s everyone', await asked() === '{"everyone":true,"unknown":false}', await asked());
  ok('a game that isn\'t in the arcade is a 404', (await go(`${api}/nope`)).status === 404);
  const home = (await go('/api/comm/admin/home-games')).data;
  const closed = list => go('/api/comm/admin/home-games', { body: { order: home.order, hidden: home.hidden, closed: list, sort: home.sort } });
  await closed([...home.closed, 'dino']);
  r = await send({ game: 'dino' });
  ok('a game that\'s turned off isn\'t announced, and says why', r.data.sent === false && r.data.message === 'Nothing was sent. Dino Dash is turned off right now, so announce it once it\'s back on.', show(r));
  await closed(home.closed);

  console.log('\n-- announcing: ARKS ID older, or away --');
  fresh();
  fake.newsOld = true;
  r = await go(api);
  ok('one from before v22 needs its update first', r.data.on && r.data.ready === false && /^ARKS ID needs its update first/.test(r.data.message), show(r.data));
  r = await send({ where: 'discord' });
  ok('…and nothing goes out, because it would skip over where it goes', r.status === 409 && fake.news.length === 0, show(r));
  fresh();
  fake.bellOld = true;
  ok('one from before the bell says the same', /needs its update/.test((await go(api)).data.message) && (await send({})).status === 409 && fake.news.length === 0);
  fresh();
  fake.pushDown = true;
  ok('when it\'s away the page says so', /can't be reached right now/.test((await go(api)).data.message));
  r = await send({});
  ok('…and nothing was sent', r.status === 503 && r.data.error === 'ARKS ID can\'t be reached right now, so nothing was sent. Try again in a few minutes.' && fake.news.length === 0, show(r));
  fresh();
  for (const [status, answer, line] of [[503, 503, /nobody was told/], [429, 429, /a lot of announcements/], [500, 503, /I don't know if it was sent/], [400, 503, /nothing was sent/]]) {
    fake.newsAnswer = status;
    r = await send({});
    ok(`its answer ${status} is said plainly`, r.status === answer && line.test(r.data.error), show(r));
  }
  fresh();

  console.log('\n-- who lost 1st place (contract v22) --');
  const settle = () => new Promise(done => setTimeout(done, 200));
  const me = JSON.parse(show((await go('/api/arksid/me', { key: null, headers: { Cookie: jar } })).data));
  const save = async (path, body, signed) => { fake.trophies = []; const res = await go(path, { key: null, body: { ...body, ...(signed ? { profileToken: me.token } : {}) }, headers: signed ? { Cookie: jar } : {} }); await settle(); return res; };
  const t = () => (fake.trophies || [])[0] || {};
  const milo = fake.users.milo.id;
  await save('/api/scores/bricks', { score: 1000, board: 'classic' }, true);
  ok('taking an empty 1st place loses nobody anything', t().who === milo && !('lost' in t()), show(fake.trophies));
  await save('/api/scores/bricks', { score: 1001, board: 'classic' }, true);
  ok('beating your own score doesn\'t either', fake.trophies.length === 1 && t().who === milo && !('lost' in t()), show(fake.trophies));
  await save('/api/scores/bricks', { score: 1001, board: 'classic', name: 'Guest 5' });
  ok('a tie takes nothing', fake.trophies.length === 0, show(fake.trophies));
  await save('/api/scores/bricks', { score: 2000, board: 'classic', name: 'Guest 5' });
  ok('a guest who beats it goes by name, and whoever lost it is told', t().name === 'Guest 5' && !('who' in t()) && t().lost === milo, show(fake.trophies));
  await save('/api/scores/bricks', { score: 3000, board: 'classic' }, true);
  ok('a guest who loses it has nobody to tell', t().who === milo && !('lost' in t()), show(fake.trophies));

  const theme = (await go('/api/themes', { key: null })).data.find(x => !x.adult).id;
  const word = (guesses, signed) => save('/api/leaderboard', { themeId: theme, won: true, guesses, hintsUsed: 0, elapsedMs: 60000, difficulty: 'ludicrous', word: 'x', name: 'Guest 5' }, signed);
  await word(6, true);
  ok('Wordless: the first score takes it from nobody', t().game === 'Wordless' && t().who === milo && !('lost' in t()) && /^[\d,]+ points$/.test(t().score), show(fake.trophies));
  await word(6);
  ok('Wordless: a tie takes nothing', fake.trophies.length === 0, show(fake.trophies));
  await word(1);
  ok('Wordless: a better one says who lost it', t().name === 'Guest 5' && t().lost === milo, show(fake.trophies));

  console.log(`\n  ${pass} passed, ${fail} failed`);
  return { pass, fail };
}

module.exports = { run };
