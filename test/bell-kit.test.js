'use strict';

// The bell's server file (kit/bell-server.js), against a pretend sign-in service. The arcade doesn't use it yet.

const path = require('node:path');
const { createBell, cleanItem, KEEP_MS, FRESH_MS } = require(path.join(__dirname, '..', 'kit/bell-server.js'));

async function run() {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  const same = (label, got, want) => ok(label, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
  // A pretend service whose answers a check can change, on a clock it can move.
  const setUp = answer => {
    const s = { t: 1e12, calls: [], answer };
    s.bell = createBell({ now: () => s.t, call: async (method, p, body) => { s.calls.push([method, p, body]); return s.answer(method, p, body); } });
    return s;
  };
  const S = 's_abc123';
  const three = () => ({ status: 200, data: { new: 3 } });

  console.log('\n-- the bell\'s server file: counting --');
  {
    const s = setUp(three);
    same('it says how many are new', (await s.bell.count(S)).body, { on: true, signedIn: true, new: 3 });
    same('it asks for that person\'s session', s.calls[0].slice(0, 2), ['GET', '/bell/count?session=s_abc123']);
    await Promise.all(Array.from({ length: 10 }, () => s.bell.count(S)));
    ok('ten open pages cost one question', s.calls.length === 1);
    s.t += KEEP_MS;
    await Promise.all(Array.from({ length: 10 }, () => s.bell.count(S)));
    ok('and one more once it\'s old, however many ask at once', s.calls.length === 2);
    s.t += FRESH_MS - 1;
    await s.bell.count(S, { fresh: true });
    ok('a page that heard something came in doesn\'t ask twice in a second', s.calls.length === 2);
    s.t += 1;
    await s.bell.count(S, { fresh: true });
    ok('but doesn\'t wait for the 45 seconds', s.calls.length === 3);
    await s.bell.count(S, { kind: 'news' });
    same('a TV asks for news only, kept apart', s.calls[3][1], '/bell/count?session=s_abc123&kind=news');
    await s.bell.count('s_other');
    ok('someone else\'s is never handed over', s.calls.length === 5);
  }

  console.log('\n-- the bell\'s server file: nobody signed in, an older service, one that\'s down --');
  {
    const s = setUp(() => ({ status: 401, data: {} }));
    same('nobody signed in still learns there\'s a bell', (await s.bell.count(null)).body, { on: true, signedIn: false, new: 0 });
    same('without a session in the question', s.calls[0][1], '/bell/count');
    await s.bell.count('../../etc?x=1');
    ok('something that isn\'t a session counts as nobody', s.calls.length === 1);
    await s.bell.count(null, { fresh: true });
    ok('and nobody can\'t skip the wait', s.calls.length === 1);
    same('a sign-in that ended is signed out', (await s.bell.count(S)).body, { on: true, signedIn: false, new: 0 });
    same('their list too', (await s.bell.list(S)).body, { on: true, signedIn: false, new: 0, upTo: 0, items: [] });

    const old = setUp(() => ({ status: 404, data: null }));
    same('an older service means no bell', (await old.bell.count(S)).body, { on: false, signedIn: false, new: 0 });
    same('for a guest too', (await old.bell.count(null)).body.on, false);
    same('the list says so as well', (await old.bell.list(S)).body.on, false);

    const down = setUp(() => { throw new Error('no route'); });
    const first = await down.bell.count(S);
    same('down from the start: the page is told nothing', [first.status, first.body.on], [200, null]);
    ok('the list is an error the page can show', (await down.bell.list(S)).status === 502);
    ok('so is marking it seen', (await down.bell.seen(S, { upTo: 4 })).status === 502);
    down.answer = three;
    down.t += KEEP_MS;
    await down.bell.count(S);
    down.answer = () => { throw new Error('no route'); };
    down.t += KEEP_MS;
    same('going down later, the last count stands', (await down.bell.count(S)).body.new, 3);
    down.answer = () => ({ status: 429, data: {} });
    down.t += KEEP_MS;
    same('and when it says slow down', (await down.bell.count(S)).body.new, 3);
  }

  console.log('\n-- the bell\'s server file: the list, and looking at it --');
  {
    const item = { id: 41, app: 'arcade', appName: 'Arcade', kind: 'turn', title: 'Chess', body: '<b>Tobias</b> moved.', at: 5, isNew: true, action: null, path: '/chess.html?room=AB', href: 'https://arcade.example/chess.html' };
    const s = setUp((m, p) => (p.startsWith('/bell/count') ? { status: 200, data: { new: 2 } } : m === 'POST' ? { status: 200, data: { new: 0 } }
      : { status: 200, data: { new: 2, upTo: 41, items: [item, { nope: 1 }, null] } }));
    const l = (await s.bell.list(S)).body;
    same('the list comes through, without what isn\'t an item', [l.new, l.upTo, l.items], [2, 41, [item]]);
    await s.bell.count(S);
    ok('and the count came with it', s.calls.length === 1);
    same('seen says what\'s left', (await s.bell.seen(S, { upTo: 41 })).body, { on: true, signedIn: true, new: 0 });
    same('with the session from the server, not the page', s.calls[1], ['POST', '/bell/seen', { session: S, upTo: 41 }]);
    same('and the dot is off right away', (await s.bell.count(S)).body.new, 0);
    ok('with no other question', s.calls.length === 2);
    await s.bell.seen(S, { tag: 'chess-AB' });
    same('a game marks its own by tag', s.calls[2][2], { session: S, tag: 'chess-AB' });
    for (const bad of [null, {}, { upTo: 1, tag: 'a' }, { upTo: -1 }, { upTo: '4' }, { tag: 'a b' }, { tag: 7 }]) {
      if ((await s.bell.seen(S, bad)).status !== 400) ok(`refused: ${JSON.stringify(bad)}`, false);
    }
    ok('anything else is refused without asking', s.calls.length === 3);
    ok('a guest marking something changes nothing', (await s.bell.seen(null, { upTo: 1 })).body.signedIn === false && s.calls.length === 3);
    await s.bell.count(S, { kind: 'news' });
    await s.bell.seen(S, { upTo: 41, kind: 'news' });
    const n = s.calls.length;
    await s.bell.count(S);
    ok('news read on a TV: the rest is asked for again', s.calls.length === n + 1);
  }
  {
    // A count that left before they looked, and lands after.
    let land;
    const s = setUp((m, p) => (m === 'POST' ? { status: 200, data: { new: 0 } } : new Promise(r => { land = () => r({ status: 200, data: { new: 3 } }); })));
    const slow = s.bell.count(S);
    await s.bell.seen(S, { upTo: 9 });
    land();
    await slow;
    same('a slow count can\'t bring the dot back', (await s.bell.count(S)).body.new, 0);
  }

  console.log('\n-- the bell\'s server file: what comes back is cleaned --');
  {
    const c = x => cleanItem({ id: 1, at: 1, title: 't', ...x });
    for (const p of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', 'chess.html', '/a\nb', 7, null]) ok(`path ${JSON.stringify(p)} goes nowhere`, c({ path: p }).path === null);
    for (const h of ['javascript:alert(1)', 'data:text/html,x', '/chess.html', 7]) ok(`href ${JSON.stringify(h)} goes nowhere`, c({ href: h }).href === null);
    ok('an ordinary address stays', c({ href: 'https://a.example/x?y=1' }).href === 'https://a.example/x?y=1');
    ok('control characters go, long text is cut', c({ title: 'a\u0007b', body: 'x'.repeat(999) }).title === 'a b' && c({ body: 'x'.repeat(999) }).body.length === 400);
  }
  return { pass, fail };
}

module.exports = { run };
