'use strict';

// The bell's server file (kit/bell-server.js), against a pretend sign-in service. arcade/bell.js uses it, and
// bell.test.js checks the arcade's own part.

const path = require('node:path');
const { createBell, cleanItem, KEEP_MS, FRESH_MS, A_MINUTE } = require(path.join(__dirname, '..', 'kit/bell-server.js'));

async function run() {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  const same = (label, got, want) => ok(label, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
  // A pretend service whose answers a check can change, on a clock it can move.
  const setUp = answer => {
    const s = { t: 1e12, calls: [], answer, log: [], refused: [] };
    s.bell = createBell({ now: () => s.t, log: m => s.log.push(m), refused: x => s.refused.push(x), call: async (method, p, body) => { s.calls.push([method, p, body]); return s.answer(method, p, body); } });
    return s;
  };
  const SID = 's_abc123', S = { session: SID, person: 'u_sam' };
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
    await s.bell.count({ session: 's_other', person: 'u_kim' });
    ok('someone else\'s is never handed over', s.calls.length === 5);
  }

  console.log('\n-- the bell\'s server file: nobody signed in, an older service, one that\'s down --');
  {
    const s = setUp(() => ({ status: 401, data: {} }));
    same('nobody signed in still learns there\'s a bell', (await s.bell.count(null)).body, { on: true, signedIn: false, new: 0 });
    same('without a session in the question', s.calls[0][1], '/bell/count');
    await s.bell.count({ session: '../../etc?x=1' });
    ok('something that isn\'t a session counts as nobody', s.calls.length === 1);
    await s.bell.count(null, { fresh: true });
    ok('and nobody can\'t skip the wait', s.calls.length === 1);
    // The service says no to a session the arcade still has: the arcade is the one who knows who's signed in.
    same('a session the service turns down tells the page nothing', (await s.bell.count(S)).body.on, null);
    ok('their list is an error, not a sign-in', (await s.bell.list(S)).status === 502 && (await s.bell.seen(S, { upTo: 1 })).status === 502);
    ok('it\'s logged once, without the session', s.log.length === 1 && !s.log[0].includes(SID));
    ok('and the arcade is told to look again, each time', s.refused.length === 3 && s.refused[0] === SID);
    s.answer = three; s.t += KEEP_MS;
    await s.bell.count(S);
    s.answer = () => ({ status: 401, data: {} }); s.t += KEEP_MS;
    same('later on, the last count stands', (await s.bell.count(S)).body.new, 3);
    ok('and that\'s a new line in the log', s.log.length === 2);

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
    same('with the session from the server, not the page', s.calls[1], ['POST', '/bell/seen', { session: SID, upTo: 41 }]);
    same('and the dot is off right away', (await s.bell.count(S)).body.new, 0);
    ok('with no other question', s.calls.length === 2);
    await s.bell.seen(S, { tag: 'chess-AB' });
    same('a game marks its own by tag', s.calls[2][2], { session: SID, tag: 'chess-AB' });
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

  {
    // The same with a list: it left with three new ones, they looked on another page, and it lands.
    const hold = [];
    const s = setUp((m, p) => (m === 'POST' ? { status: 200, data: { new: 0 } } : p.startsWith('/bell/count') ? { status: 200, data: { new: 0 } }
      : new Promise(r => { hold.push(() => r({ status: 200, data: { new: 3, upTo: 9, items: [] } })); })));
    const slow = [s.bell.list(S), s.bell.list(S), s.bell.list(S)];
    await new Promise(r => setImmediate(r));
    ok('three pages asking for the list at once share one question', s.calls.length === 1);
    await s.bell.seen(S, { upTo: 9 });
    const later = s.bell.list(S);
    await new Promise(r => setImmediate(r));
    ok('one that asks after they looked gets its own', s.calls.length === 3);
    hold[0]();
    ok('all three get the list', (await Promise.all(slow)).every(l => l.status === 200 && l.body.upTo === 9));
    same('and a slow list can\'t bring the dot back', (await s.bell.count(S)).body.new, 0);
    hold[1]();
    await later;
  }

  console.log('\n-- the bell\'s server file: one person can\'t use it all up --');
  {
    const s = setUp((m, p) => ({ status: 200, data: p.startsWith('/bell?') ? { new: 1, upTo: 1, items: [] } : { new: 1 } }));
    const phone = S, tablet = { session: 's_tablet', person: 'u_sam' };
    let last;
    for (let i = 0; i < 50; i++) last = [await s.bell.list(phone), await s.bell.seen(tablet, { upTo: 1 }), await s.bell.count(phone, { fresh: true })];
    ok(`${A_MINUTE} questions a minute, on all their devices together`, s.calls.length === A_MINUTE, String(s.calls.length));
    same('then the list and marking say to wait', [last[0].status, last[1].status], [429, 429]);
    ok('and the count stands', last[2].status === 200 && last[2].body.new === 1);
    const n = s.calls.length;
    await s.bell.list({ session: 's_kim', person: 'u_kim' });
    ok('someone else isn\'t held up', s.calls.length === n + 1);
    s.t += 60 * 1000;
    ok('a minute later they can again', (await s.bell.list(phone)).status === 200);
    s.bell.forget(SID);
    await s.bell.count(phone);
    ok('nothing kept is left once a session is forgotten', s.calls.length === n + 3);
  }

  console.log('\n-- the bell\'s server file: what comes back is cleaned --');
  {
    const c = x => cleanItem({ id: 1, at: 1, title: 't', ...x });
    for (const p of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', 'chess.html', '/a\nb', 7, null]) ok(`path ${JSON.stringify(p)} goes nowhere`, c({ path: p }).path === null);
    for (const h of ['javascript:alert(1)', 'data:text/html,x', '/chess.html', 7]) ok(`href ${JSON.stringify(h)} goes nowhere`, c({ href: h }).href === null);
    ok('an ordinary address stays', c({ href: 'https://a.example/x?y=1' }).href === 'https://a.example/x?y=1');
    for (const h of ['https://bank.example@evil.example/', 'https://user:pass@a.example/']) ok(`an address with a name in front of it goes nowhere: ${h}`, c({ href: h }).href === null);
    ok('marks that flip the reading direction go', c({ title: 'a\u202egnp.exe\u2066b' }).title === 'agnp.exeb');
    ok('an emoji is never cut in half', c({ title: '🦈'.repeat(150) }).title === '🦈'.repeat(100) && c({ title: 'x\ud83e' }).title === 'x');
    ok('control characters go, long text is cut', c({ title: 'a\u0007\nb', body: 'x'.repeat(999) }).title === 'a b' && c({ body: 'x'.repeat(999) }).body.length === 400);
  }
  return { pass, fail };
}

module.exports = { run };
