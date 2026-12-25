'use strict';

// The bell's routes (arcade/bell.js): whose notifications a request gets, what a TV gets, and what happens at a
// sign-out, with the sign-in service away, and with one from before the bell. Plain fetch, so each request carries
// exactly the cookies and tokens the test gives it. The kit's part (what's kept, the limits) is in bell-kit.test.js.

async function run({ base, fake, fetch: bare }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  const wait = ms => new Promise(r => setTimeout(r, ms));

  function device(agent) {
    const jar = new Map();
    async function go(url, { method = 'GET', body, headers = {} } = {}) {
      let target = url.startsWith('http') ? url : base + url;
      for (let hop = 0; hop < 8; hop++) {
        const host = new URL(target).host;
        const cookie = [...jar].filter(([k]) => k.startsWith(host + ' ')).map(([k, v]) => `${k.split(' ')[1]}=${v}`).join('; ');
        const res = await bare(target, { method, redirect: 'manual', body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
          headers: { ...(cookie ? { Cookie: cookie } : {}), ...(agent ? { 'User-Agent': agent } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers } });
        for (const c of res.headers.getSetCookie()) {
          const [pair] = c.split(';'), i = pair.indexOf('='), k = `${host} ${pair.slice(0, i)}`, v = pair.slice(i + 1);
          if (!v || /Expires=Thu, 01 Jan 1970/i.test(c)) jar.delete(k); else jar.set(k, v);
        }
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { target = new URL(res.headers.get('location'), target).href; method = 'GET'; body = undefined; continue; }
        return { status: res.status, store: res.headers.get('cache-control'), set: res.headers.getSetCookie(), data: await res.json().catch(() => null) };
      }
      throw new Error('too many redirects');
    }
    return { go, count: async (q = '') => (await go(`/api/bell/count${q}`)).data, list: async (q = '') => (await go(`/api/bell${q}`)).data,
      seen: (body, headers) => go('/api/bell/seen', { method: 'POST', body, headers }),
      async signIn(as) { fake.next = as; await go('/auth/signin?return=%2F'); this.me = (await go('/api/arksid/me')).data; return this; } };
  }
  const show = x => JSON.stringify(x);
  const clear = () => { fake.bell = []; fake.bellCalls = []; };

  console.log('\n-- the bell: two people, each their own --');
  clear();
  const kim = await device().signIn('kim'), sam = await device().signIn('sam');
  fake.ring('kim', { title: 'Chess', body: 'For Kim', tag: 'chess-AB' });
  fake.ring('sam', { title: 'Admin', body: 'For Sam', kind: 'admin' });
  fake.ring('sam', { title: 'Chat', body: 'Also Sam', app: 'other', appName: 'Another app' });
  let k = await kim.list(), s = await sam.list();
  ok('Kim gets hers and Sam his', show(k.items.map(i => i.body)) === '["For Kim"]' && show(s.items.map(i => i.body)) === '["Also Sam","For Sam"]', show([k, s]));
  ok('with how many are new', k.new === 1 && s.new === 2 && (await kim.count()).new === 1);
  ok('the arcade\'s own has a path to open, another app\'s its whole address', s.items[1].path === '/chess.html' && s.items[0].path === null && /^https:/.test(s.items[0].href));
  ok('nothing about it is ever kept by the browser', (await kim.go('/api/bell/count')).store === 'no-store' && (await kim.go('/api/bell')).store === 'no-store' && (await kim.seen({ upTo: 0 })).store === 'no-store');
  const visitor = device();
  ok('nobody signed in is told there\'s a bell, and nothing in it', show(await visitor.count()) === show({ on: true, signedIn: false, new: 0 }) && show((await visitor.list()).items) === '[]');

  console.log('\n-- the bell: a copied profile token opens nothing --');
  fake.bellCalls = [];
  const stolen = { 'X-Profile-Token': kim.me.token };
  const thief = [await visitor.go('/api/bell', { headers: stolen }), await visitor.go(`/api/bell?token=${encodeURIComponent(kim.me.token)}`), await visitor.go('/api/bell?session=s_abc'),
    await visitor.seen({ upTo: 999, token: kim.me.token, profileToken: kim.me.token, session: 's_abc' }, stolen)];
  ok('without the cookie it\'s a visitor', thief.every(r => r.data.signedIn === false && !(r.data.items || []).length), show(thief.map(r => r.data)));
  ok('and nobody\'s sign-in was asked about', fake.bellCalls.every(c => c.session === undefined), show(fake.bellCalls));
  const samWithKims = await sam.go('/api/bell', { headers: stolen });
  ok('someone else holding it still gets their own', samWithKims.data.items.every(i => i.body !== 'For Kim') && samWithKims.data.items.length === 2);
  ok('and Kim\'s is still new', fake.bell.find(i => i.body === 'For Kim').seen === false);

  console.log('\n-- the bell: they\'ve looked --');
  ok('another site can\'t say so', (await kim.seen({ upTo: 99 }, { Origin: 'https://evil.example' })).status === 403);
  ok('and it has to be JSON', (await kim.seen('upTo=99', { 'Content-Type': 'text/plain' })).status === 415);
  ok('or make sense', (await kim.seen({ upTo: 'all' })).status === 400 && (await kim.seen({})).status === 400);
  ok('none of that marked anything', fake.bell.every(i => !i.seen));
  k = await kim.list();
  ok('Kim looks, and it\'s seen', (await kim.seen({ upTo: k.upTo })).data.new === 0 && fake.bell.find(i => i.body === 'For Kim').seen);
  ok('Sam\'s is untouched', fake.bell.filter(i => i.user === fake.users.sam.id).every(i => !i.seen));
  fake.ring('kim', { body: 'Your move', tag: 'chess-CD' }); fake.ring('kim', { body: 'Another game', tag: 'ww-1' });
  ok('a game on the screen marks only its own', (await kim.seen({ tag: 'chess-CD' })).data.new === 1 && fake.bell.find(i => i.tag === 'ww-1').seen === false);

  console.log('\n-- the bell: a page someone else left open --');
  {
    clear();
    fake.ring('kim', { body: 'Your move', tag: 'chess-CD' });
    const samsPage = sam.me.profile.id, kims = kim.me.profile.id;
    fake.bellCalls = [];
    const r = [await kim.seen({ tag: 'chess-CD', as: samsPage }), await kim.seen({ upTo: 99999, as: samsPage }), await kim.seen({ tag: 'chess-CD', as: '' }), await kim.seen({ tag: 'chess-CD', as: 7 })];
    ok('opened as Sam, with Kim signed in now: nothing of hers is marked', !fake.bell[0].seen && !fake.bellCalls.some(c => c.method === 'POST'), show(fake.bellCalls));
    ok('and the page still hears her own count', r.every(x => x.status === 200 && x.data.new === 1), show(r.map(x => x.data)));
    const l = (await sam.list()).items;
    await sam.seen({ tag: 'chess-CD', as: kims });
    ok('saying you\'re someone gets nothing of theirs', !l.some(i => i.body === 'Your move') && !fake.bell[0].seen);
    ok('opened as Kim, it is marked', (await kim.seen({ tag: 'chess-CD', as: kims })).data.new === 0 && fake.bell[0].seen);
  }

  console.log('\n-- the bell: asking doesn\'t keep anyone signed in --');
  {
    const before = { checks: fake.sessionChecks, touches: fake.sessionTouches };
    let set = 0;
    for (let i = 0; i < 8; i++) { set += (await kim.go('/api/bell/count?fresh=1')).set.length; set += (await kim.go('/api/bell')).set.length; await wait(150); }
    ok('no question about it extends the sign-in', fake.sessionTouches === before.touches && fake.sessionChecks === before.checks, show([before, fake.sessionChecks, fake.sessionTouches]));
    ok('or gives its cookie more days', set === 0);
  }

  console.log('\n-- the bell: a TV gets news for everyone --');
  {
    clear();
    const TV = 'Mozilla/5.0 (Linux; Android 11; wv) Chrome/130.0.0.0 Safari/537.36 ARKS-TV/1.0.0';
    fake.ring('sam', { body: 'Sam\'s turn' }); fake.ring('sam', { body: 'A new game', kind: 'news' });
    const onTv = await device(TV).signIn('sam');
    const l = await onTv.list();
    ok('an adult signed in on the TV app sees only news, whatever the page asks for', show(l.items.map(i => i.body)) === '["A new game"]' && show((await onTv.list('?kind=')).items.map(i => i.body)) === '["A new game"]', show(l));
    await onTv.seen({ upTo: 999999 });
    ok('and looking there leaves their own new', fake.bell.find(i => i.body === 'Sam\'s turn').seen === false && fake.bell.find(i => i.body === 'A new game').seen);
    const page = await device().signIn('sam');
    ok('a page can ask for only the news too', show((await page.list('?kind=news')).items.map(i => i.body)) === '["A new game"]');
    fake.bellCalls = [];
    const tv = await device().signIn('tv');
    await tv.list(); await tv.count();
    ok('a TV\'s own account always asks for news', fake.bellCalls.length > 0 && fake.bellCalls.every(c => c.kind === 'news'), show(fake.bellCalls));
  }

  console.log('\n-- the bell: signing out --');
  {
    clear();
    fake.ring('kim', { body: 'Before' });
    const tab = await device().signIn('kim');
    ok('one new', (await tab.count()).new === 1);
    await tab.go('/auth/signout', { method: 'POST', body: {} });
    ok('signed out here, nothing kept is handed over', show(await tab.count()) === show({ on: true, signedIn: false, new: 0 }) && !(await tab.list()).items.length);
    // Signed out at the service itself: the arcade only finds out by asking.
    const other = await device().signIn('milo');
    fake.ring('milo', { body: 'For Milo' });
    ok('Milo has one', (await other.count()).new === 1);
    for (const x of fake.sessions.values()) if (x.key === 'milo') x.valid = false;
    const l = await other.go('/api/bell');
    ok('ended at the service: no list', l.status === 502 && !JSON.stringify(l.data).includes('For Milo'), show(l));
    let last;
    for (let i = 0; i < 20; i++) { last = await other.count(); if (last.signedIn === false && last.on) break; await wait(100); }
    ok('and the arcade notices, without waiting for its next check', last.on === true && last.signedIn === false, show(last));
  }

  console.log('\n-- the bell: the service is down, or from before the bell --');
  {
    clear();
    const p = await device().signIn('alex');
    fake.bellDown = true;
    ok('down from the start: the page is told to leave things as they are', (await p.count()).on === null);
    const errors = async () => (await (await bare(base + '/api/stats/admin/errors', { headers: { 'X-Admin-Token': 'test-admin-token' } })).json());
    const before = show(await errors());
    const no = await p.go('/api/bell');
    ok('the list says it didn\'t load', no.status === 502 && no.data.code === undefined, show(no.data));
    ok('and the arcade\'s error log doesn\'t fill up with it', show(await errors()) === before && !/admin only|"error":/.test(before.slice(0, 12)), before.slice(0, 200));
    fake.bellDown = false;
    fake.ring('alex', { body: 'One' });
    const q = await device().signIn('alex');
    ok('back up, it works', (await q.list()).new === 1);
    fake.bellDown = true;
    await wait(1100);
    ok('down later: the last count stands', (await q.count('?fresh=1')).new === 1);
    fake.bellDown = false; fake.bellOld = true;
    const o = await device().signIn('kim');
    const old = [await o.go('/api/bell/count'), await o.go('/api/bell')];
    ok('an older service: no bell, and no error', old.every(r => r.status === 200 && r.data.on === false), show(old));
    fake.bellOld = false;
  }
  console.log('\n-- the bell: what the service worker tells open pages --');
  {
    const heard = [], shown = [], on = {};
    const client = { postMessage: m => heard.push(m) };
    const self = { addEventListener: (k, fn) => { on[k] = fn; }, location: { origin: base }, registration: { scope: base + '/', showNotification: async (t, o) => { shown.push([t, o]); } },
      clients: { matchAll: async () => [client, client] } };
    require('node:vm').runInNewContext(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'sw.js'), 'utf8'), { self, URL, Promise, String });
    let done;
    on.push({ data: { json: () => ({ title: 'Chess', body: 'Tobias moved. Your move!', url: '/chess.html?room=AB', tag: 'chess-AB' }) }, waitUntil: p => { done = p; } });
    await done;
    ok('only that something came in, to each of them', show(heard) === '[{"bell":true},{"bell":true}]', show(heard));
    ok('and the notification still shows', shown.length === 1 && shown[0][0] === 'Chess' && shown[0][1].tag === 'chess-AB');
  }
  clear();
  return { pass, fail };
}

module.exports = { run };
