'use strict';

// Run by unit.test.js in its own process with NODE_ENV=test. Checks what arcade/push.js sends, what it keeps to
// itself and what it writes to the server log, with a stand-in for the database (one profile, p1) and for the
// sign-in service (which records what it was asked and answers what `answer` says).
// Prints a JSON list of [label, passed, details] entries.

const profiles = { prepare: () => ({ get: id => (id === 'p1' ? { arksid_user: 'u_secret_account' } : undefined) }) };
const dbFile = require.resolve('../db');
require.cache[dbFile] = { id: dbFile, filename: dbFile, loaded: true, exports: { db: profiles } };

const calls = [], lines = [];
let answer = () => ({ status: 200, data: { sent: 1, posted: true } });
const arks = { client: { appCall: async (m, p, b) => { calls.push({ p, url: b.url, has: 'url' in b && b.url !== undefined, given: b.urlAsGiven }); return answer(p); } } };
const fresh = () => require('../arcade/push').createPush({ arks });
console.warn = (...a) => lines.push(a.join(' '));

const noName = Object.create(null);                                   // String(noName) throws
const rude = { toString() { throw new Error('no'); } };
const tell = (push, url) => push.tell('p1', { title: 'Chess', body: 'x', url });
const trophy = (push, url) => push.trophy({ game: 'Chess', profileId: 'p1', score: '1', url });
const sent = p => calls.filter(c => c.p === p);
const reset = () => { calls.length = 0; lines.length = 0; };
const noAccount = () => lines.every(l => !/u_secret_account|\bp1\b/.test(l));

(async () => {
  const out = [];
  const check = (label, cond) => out.push([label, !!cond, JSON.stringify({ calls, lines }).slice(0, 600)]);
  let push = fresh();

  let got = await tell(push, 'chess.html?room=ABCD');
  check('a notification with a bare page name goes out with its /', got === 1 && calls.length === 1 && calls[0].p === '/push/send' && calls[0].url === '/chess.html?room=ABCD');
  check('…and while the tests run, the address as the game gave it goes along', calls[0].given === 'chess.html?room=ABCD');
  check('…with nothing in the log about it', lines.length === 0);
  reset();
  process.env.NODE_ENV = 'production';
  await tell(push, 'chess.html?room=ABCD'); await trophy(push, 'chess.html');
  process.env.NODE_ENV = 'test';
  check('…and outside the tests only the address itself is sent', calls.length === 2 && calls.every(c => c.given === undefined && c.url.startsWith('/chess.html')));

  reset();
  got = [await tell(push, '//elsewhere.example/x'), await tell(push, 'https://elsewhere.example/x')];
  check('one for another site is not sent at all', got[0] === 0 && got[1] === 0 && calls.length === 0);
  check('…and each leaves one line in the server log, without the person\'s account', lines.length === 2 && lines.every(l => /was not sent/.test(l)) && /elsewhere\.example/.test(lines[0]) && noAccount());

  reset();
  got = [await tell(push, undefined), await tell(push, null), await tell(push, '')];
  check('one with no address, or an empty one, goes out without an address', got.every(n => n === 1) && calls.length === 3 && calls.every(c => !c.has) && lines.length === 0);

  reset();
  got = [await trophy(push, 'chess.html'), await trophy(push, 'a\\b')];
  check('a trophy post gets the same care', got[0] === true && got[1] === false && sent('/discord/trophy').length === 1 && calls[0].url === '/chess.html' && lines.length === 1);

  reset();
  let threw = '';
  try { got = [await tell(push, noName), await tell(push, rude), await trophy(push, noName), await trophy(push, rude), await tell(push, 7)]; } catch (e) { threw = String(e); }
  check('an address that isn\'t text, even one that can\'t be turned into text, never throws and is not sent', !threw && got.join() === '0,0,false,false,0' && calls.length === 0);
  check('…and the log says what kind of thing it was, once for each', lines.length === 3 && lines.filter(l => /a value of type object/.test(l)).length === 2 && lines.some(l => /a value of type number/.test(l)));

  reset();
  await tell(push, '/chess.html\u0007\u001b[31m\u00e9?room=A B');
  check('odd characters in a refused address are written as ? in the log', lines.length === 1 && /"\/chess\.html\?\?\[31m\?\?room=A B"/.test(lines[0]) && !/[^\x20-\x7e]/.test(lines[0]));

  reset();
  for (let i = 0; i < 5; i++) await tell(push, '//again.example/x');
  check('the same wrong address is logged once, however often it comes', lines.length === 1 && calls.length === 0);

  reset();
  push = fresh();
  for (let i = 0; i < 80; i++) await tell(push, `//flood.example/${i}`);
  check('…and many different wrong addresses stop at 50 lines', lines.length === 50 && calls.length === 0);

  reset();
  push = fresh();
  answer = p => ({ status: p === '/push/send' ? 400 : 404, data: { error: 'no' } });
  got = [await tell(push, '/chess.html'), await tell(push, '/chess.html'), await trophy(push, '/chess.html'), await trophy(push, '/chess.html')];
  check('when the sign-in service turns one down, nobody was told and the log says so once per answer',
    got.join() === '0,0,false,false' && calls.length === 4 && lines.length === 2 && /\/push\/send answered 400/.test(lines[0]) && /\/discord\/trophy answered 404/.test(lines[1]) && noAccount());
  answer = () => ({ status: 429, data: {} });
  await tell(push, '/chess.html');
  check('…a different answer gets its own line', lines.length === 3 && /\/push\/send answered 429/.test(lines[2]));

  // A newer kind the service doesn't know goes out once more without it. Any other 400 is a no.
  reset();
  push = fresh();
  const kinds = [];
  arks.client.appCall = async (m, p, b) => { kinds.push(b.kind); return answer(p, b); };
  answer = (p, b) => (b.kind === 'admin' ? { status: 400, data: { error: 'kind is one of turn, started, chat or trophy.' } } : { status: 200, data: { sent: 1 } });
  got = [await push.tell('p1', { title: 'x', body: 'x', url: '/admin.html', kind: 'admin' })];
  check('an older sign-in service still gets the admins their notice, without the kind it doesn\'t know', got[0] === 1 && kinds.length === 2 && kinds[0] === 'admin' && kinds[1] === undefined && lines.length === 0);
  kinds.length = 0;
  answer = () => ({ status: 400, data: { error: 'admin notifications only go to someone with the admin role.' } });
  got = [await push.tell('p1', { title: 'x', body: 'x', url: '/admin.html', kind: 'admin' })];
  check('…and someone who isn\'t an admin anymore is not told another way', got[0] === 0 && kinds.length === 1);
  kinds.length = 0;
  answer = () => ({ status: 400, data: { error: 'kind is one of nothing.' } });
  await push.tell('p1', { title: 'x', body: 'x', url: '/', kind: 'turn' });
  await push.tell('p1', { title: 'x', body: 'x', url: '/', kind: 'ban' });
  check('…it is tried once more at most, and only for the newer kinds', kinds.join() === 'turn,ban,');
  arks.client.appCall = async (m, p, b) => { calls.push({ p, url: b.url, has: 'url' in b && b.url !== undefined, given: b.urlAsGiven }); return answer(p); };

  reset();
  push = fresh();
  answer = () => ({ status: 500, data: {} });
  got = [await tell(push, '/chess.html')];
  answer = () => { throw new Error('unreachable'); };
  got.push(await tell(push, '/chess.html'), await trophy(push, '/chess.html'));
  answer = () => undefined;
  got.push(await tell(push, '/chess.html'), await trophy(push, '/chess.html'));
  check('the service being down or out of reach is still quiet, and never throws', got.join() === '0,0,false,0,false' && lines.length === 0);

  console.log(JSON.stringify(out));
})();
