'use strict';

// The arcade on a kids' TV with ARKS ID (contract v26), against the pretend ARKS
// ID (fake-arksid.js): setting the TV up with a pairing code, the family games by
// default, the adult games opened from an adult's phone, back to the family
// games, games reported while they're played, and adult games still turning a
// kid's phone away. Every game and every rule about it: tv-family.test.js.

async function run({ base, fake }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // A browser that keeps this arcade's cookies (and doesn't follow redirects).
  function browser() {
    const jar = new Map();
    async function call(p, { method = 'GET', body, headers = {} } = {}) {
      const h = { ...headers };
      if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
      if (body !== undefined) h['Content-Type'] = 'application/json';
      const res = await fetch(base + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        const k = pair.slice(0, i), v = pair.slice(i + 1);
        if (!v || /Expires=Thu, 01 Jan 1970/i.test(c)) jar.delete(k); else jar.set(k, v);
      }
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = text; }
      return { status: res.status, data, location: res.headers.get('location') };
    }
    return { call, jar, post: (p, body = {}) => call(p, { method: 'POST', body }) };
  }

  console.log('\n-- setting up a TV --');
  const tv = browser();
  let st = (await tv.call('/api/tv/state')).data;
  ok('a new TV is not signed in yet', st.on === true && st.signedIn === false && st.tv === null);
  const started = await tv.post('/api/tv/pair');
  ok('it gets a 6-letter code and a QR code of the address to scan', started.status === 200 && /^[A-Z]{6}$/.test(started.data.userCode) &&
    started.data.pairUrl === `${fake.base}/tv/${started.data.userCode}` && started.data.qr.startsWith('data:image/svg+xml;base64,'));
  ok('the poll token stays on the arcade\'s server', !JSON.stringify(started.data).includes('pollToken') && !!tv.jar.get('arcade_tvpair'));
  let poll = (await tv.call('/api/tv/pair')).data;
  ok('nobody has answered yet', poll.status === 'pending');
  const polls = fake.tvCalls.filter(c => c === 'poll').length;
  for (let i = 0; i < 3; i++) await tv.call('/api/tv/pair');
  ok('the page asking often doesn\'t make the arcade ask ARKS ID sooner than it may', fake.tvCalls.filter(c => c === 'poll').length === polls);
  ok('another device can\'t pick up this TV\'s pairing', (await browser().call('/api/tv/pair')).data.status === 'expired');
  ok('an admin approves it on their phone, for kids', fake.approvePair(started.data.userCode, 'nursery'));
  for (let i = 0; i < 12 && poll.status === 'pending'; i++) { await sleep(500); poll = (await tv.call('/api/tv/pair')).data; }
  ok('the TV is signed in as its own account', poll.status === 'approved' && poll.tv.name === 'Nursery TV', JSON.stringify(poll));
  st = (await tv.call('/api/tv/state')).data;
  ok('…with the family games', st.signedIn && st.tv.name === 'Nursery TV' && st.tvFor === 'kids' && st.adultMode === null);
  ok('the trip through ARKS ID is off', st.trip === false);
  let me = (await tv.call('/api/arksid/me')).data;
  ok('the arcade sees a TV with the kid role, not an adult', me.signedIn && me.tv === true && me.role === 'kid' && me.adult === false);
  ok('the pairing can\'t be picked up twice', (await tv.call('/api/tv/pair')).data.status === 'expired');
  ok('a code nobody answers runs out and starts again', (await (async () => {
    const b = browser();
    await b.post('/api/tv/pair');
    const pending = [...fake.pairs.values()].pop();
    pending.status = 'done';
    await sleep(2100);
    return (await b.call('/api/tv/pair')).data.status;
  })()) === 'expired');

  console.log('\n-- the family games, and opening the adult ones --');
  const tvPass = await tv.post('/api/arksid/adult-pass');
  ok('a kids\' TV gets no adult pass until an adult opens the adult games', tvPass.status === 403 && /an adult has to open/.test(tvPass.data.error), JSON.stringify(tvPass.data));
  ok('a game can be reported while they\'re closed too', (await tv.post('/api/tv/activity')).status === 200);
  const unlock = await tv.post('/api/tv/unlock');
  ok('the TV shows a code and QR code for an adult\'s phone', unlock.status === 200 && /^[A-Z]{6}$/.test(unlock.data.userCode) &&
    unlock.data.unlockUrl === `${fake.base}/tv/${unlock.data.userCode}` && unlock.data.qr.startsWith('data:image/svg') && unlock.data.adultMode === null);
  ok('a kid\'s phone can\'t open them', !fake.approveUnlock(unlock.data.userCode, 'milo'));
  st = (await tv.call('/api/tv/state?waiting=1')).data;
  ok('…and the TV stays family', st.adultMode === null);
  ok('an adult\'s phone can', fake.approveUnlock(unlock.data.userCode, 'kim'));
  await sleep(1600);
  st = (await tv.call('/api/tv/state?waiting=1')).data;
  ok('the TV sees it within a couple of seconds, and who opened them', !!st.adultMode && st.adultMode.by.name === 'Kim' && st.adultMode.until > Date.now(), JSON.stringify(st));
  me = (await tv.call('/api/arksid/me')).data;
  ok('the TV now counts as an adult for adult levels', me.adult === true && !!me.adultMode);
  const adultPass = (await tv.post('/api/arksid/adult-pass')).data.pass;
  ok('it gets an adult pass', typeof adultPass === 'string' && adultPass.startsWith('ap.'));
  ok('…which opens the adult questions', (await tv.call('/api/trivia/questions?level=spicy&count=5', { headers: { 'X-Adult-Pin': adultPass } })).status === 200);
  const adultRoom = await tv.post('/api/trivia/rooms', { name: 'Living room TV', screen: true, settings: { level: 'spicy', count: 5, style: 'together' }, adultPin: adultPass });
  ok('the TV hosts an adult game, with no lobby password', adultRoom.status === 201, JSON.stringify(adultRoom.data));

  console.log('\n-- joining an adult game on the TV --');
  const kidPhone = browser();
  fake.next = 'milo';
  // The trip to the pretend ARKS ID and back, by hand.
  const toId = await kidPhone.call('/auth/signin?return=%2F');
  const fromId = await fetch(toId.location, { redirect: 'manual' });
  const back = new URL(fromId.headers.get('location'));
  await kidPhone.call(back.pathname + back.search);
  const kidSignedIn = (await kidPhone.call('/api/arksid/me')).data.signedIn;
  ok('a kid signs in on their own phone', kidSignedIn);
  const kidJoin = await kidPhone.post(`/api/trivia/rooms/${adultRoom.data.code}/join`, { name: 'Milo' });
  ok('a kid\'s phone is turned away from the adult game', kidJoin.status === 403, JSON.stringify(kidJoin.data));
  const guest = await browser().post(`/api/trivia/rooms/${adultRoom.data.code}/join`, { name: 'Guest' });
  ok('a guest gets in with nothing to type', guest.status === 200);

  console.log('\n-- games keep the adult games open --');
  const before = fake.tvCalls.filter(c => c === '/api/app/tv/activity').length;
  const a1 = (await tv.post('/api/tv/activity')).data;
  const a2 = (await tv.post('/api/tv/activity')).data;
  const sent = fake.tvCalls.filter(c => c === '/api/app/tv/activity').length - before;
  ok('a game being played is reported to ARKS ID, at most once a minute', a1.adultMode && sent <= 1 && a2.sent === false, JSON.stringify({ a1, a2, sent }));

  console.log('\n-- back to the family games --');
  const lock = await tv.post('/api/tv/lock');
  ok('the button ends it at once', lock.status === 200 && lock.data.adultMode === null && fake.tvCalls.includes('/api/app/tv/lock'));
  ok('the pass from before doesn\'t open anything now, and there\'s no new one', (await tv.call('/api/trivia/questions?level=spicy&count=5', { headers: { 'X-Adult-Pin': adultPass } })).status === 403 &&
    (await tv.post('/api/arksid/adult-pass')).status === 403);
  st = (await tv.call('/api/tv/state?waiting=1')).data;
  ok('ARKS ID agrees: the family games', st.adultMode === null);

  console.log('\n-- ARKS ID ends it from the adult\'s phone --');
  const again = (await tv.post('/api/tv/unlock')).data;
  fake.approveUnlock(again.userCode, 'sam');
  await sleep(1600);
  ok('opened again', !!(await tv.call('/api/tv/state?waiting=1')).data.adultMode);
  for (const id of fake.adult.keys()) fake.adult.delete(id);
  await sleep(1600);
  ok('ended from a phone: the TV goes back to the family games on its next check', (await tv.call('/api/tv/state?waiting=1')).data.adultMode === null);

  console.log('\n-- a TV that is paired again --');
  {
    // The adult games open, and a pass from then.
    const night = (await tv.post('/api/tv/unlock')).data;
    fake.approveUnlock(night.userCode, 'kim');
    await sleep(1600);
    await tv.call('/api/tv/state?waiting=1');
    const earlier = (await tv.post('/api/arksid/adult-pass')).data.pass;
    const opens = key => tv.call('/api/trivia/questions?level=spicy&count=5', { headers: { 'X-Adult-Pin': key } }).then(r => r.status === 200);
    ok('a pass from while they\'re open works', typeof earlier === 'string' && await opens(earlier));
    // The TV is paired again without signing out first, then an adult opens them again.
    const pairing = (await tv.post('/api/tv/pair')).data;
    fake.approvePair(pairing.userCode, 'nursery');
    let state = { status: 'pending' };
    for (let i = 0; i < 12 && state.status === 'pending'; i++) { await sleep(500); state = (await tv.call('/api/tv/pair')).data; }
    ok('the TV is paired again', state.status === 'approved', JSON.stringify(state));
    const nightAgain = (await tv.post('/api/tv/unlock')).data;
    fake.approveUnlock(nightAgain.userCode, 'kim');
    await sleep(1600);
    ok('the adult games are open again', !!(await tv.call('/api/tv/state?waiting=1')).data.adultMode);
    ok('the pass from before the new pairing stays refused', !(await opens(earlier)));
    const newer = (await tv.post('/api/arksid/adult-pass')).data.pass;
    ok('…and a new one works', typeof newer === 'string' && await opens(newer));
    await tv.post('/api/tv/lock');
  }

  console.log('\n-- "Who played?": a TV saves a score under the person picked --');
  {
    const tvMe = (await tv.call('/api/arksid/me')).data;
    const kidMe = (await kidPhone.call('/api/arksid/me')).data;
    const players = await tv.call('/api/tv/players');
    const list = (players.data && players.data.players) || [];
    ok('the TV gets the family\'s approved profiles to pick from', players.status === 200 && list.some(p => p.name === 'Milo'), JSON.stringify(players.data));
    ok('…with no TV among them', !list.some(p => p.id === tvMe.profile.id) && !list.some(p => /TV$/.test(p.name)));
    ok('a person\'s device doesn\'t get the list', (await kidPhone.call('/api/tv/players')).status === 403);
    ok('nor does a device that isn\'t signed in', (await browser().call('/api/tv/players')).status === 403);
    const milo = list.find(p => p.name === 'Milo');
    const saved = await tv.post('/api/scores/snake', { score: 37, board: 'classic', detail: 'tv', profileToken: tvMe.token, playedBy: milo.id });
    const board = (await tv.call('/api/scores/snake?board=classic&limit=100')).data;
    ok('the TV saves a score under the person it names', saved.status === 201 && board.some(r => r.id === saved.data.id && (r.profileName === 'MIL' || r.profileName === 'Milo')), JSON.stringify(saved.data));
    const asKid = await kidPhone.post('/api/scores/snake', { score: 38, board: 'classic', profileToken: kidMe.token, playedBy: tvMe.profile.id });
    ok('a person\'s device can\'t save a score under someone else', asKid.status === 403, JSON.stringify(asKid.data));
    const noToken = await browser().post('/api/scores/snake', { score: 39, board: 'classic', name: 'Sneaky', playedBy: milo.id });
    ok('…and neither can a guest', noToken.status === 403);
    const asTv = await tv.post('/api/scores/snake', { score: 40, board: 'classic', profileToken: tvMe.token, playedBy: tvMe.profile.id });
    ok('a TV can\'t name a TV', asTv.status === 400);
    // A profile that isn't approved (written straight into the test database).
    const { DatabaseSync } = require('node:sqlite');
    const file = require('node:path').join(__dirname, '..', 'data', 'test-arksid.db');
    const raw = new DatabaseSync(file, { timeout: 5000 });
    raw.prepare("INSERT OR REPLACE INTO arcade_profiles (id, name, avatar, status) VALUES ('pend0000000000ab', 'Pending Pat', 'cat', 'pending')").run();
    const pending = await tv.post('/api/scores/snake', { score: 41, board: 'classic', profileToken: tvMe.token, playedBy: 'pend0000000000ab' });
    ok('a TV can\'t name a profile that isn\'t approved', pending.status === 400, JSON.stringify(pending.data));
    raw.prepare("INSERT OR REPLACE INTO arcade_profiles (id, name, avatar, status) VALUES ('rejc0000000000ab', 'Rejected Ray', 'cat', 'rejected')").run();
    ok('…or one that was turned down', (await tv.post('/api/scores/snake', { score: 41, board: 'classic', profileToken: tvMe.token, playedBy: 'rejc0000000000ab' })).status === 400);
    raw.prepare("DELETE FROM arcade_profiles WHERE id = 'rejc0000000000ab'").run();
    ok('…or one that isn\'t there', (await tv.post('/api/scores/snake', { score: 42, board: 'classic', profileToken: tvMe.token, playedBy: 'nobody' })).status === 400);
    ok('…and the waiting profile isn\'t on the TV\'s list', !((await tv.call('/api/tv/players')).data.players || []).some(p => p.id === 'pend0000000000ab'));
    raw.prepare("DELETE FROM arcade_profiles WHERE id = 'pend0000000000ab'").run();
    raw.close();
    ok('the server still decides the score: a score past the board\'s limit is refused', (await tv.post('/api/scores/snake', { score: 99999999, board: 'classic', profileToken: tvMe.token, playedBy: milo.id })).status === 400);
  }

  console.log('\n-- only TVs --');
  ok('a person\'s phone can\'t ask for the adult games', (await kidPhone.post('/api/tv/unlock')).status === 403);
  ok('the button from a person\'s phone does nothing', (await kidPhone.post('/api/tv/lock')).data.adultMode === null);
  ok('a person\'s sign-in has none of it', (await kidPhone.call('/api/arksid/me')).data.tv === undefined);
  fake.next = 'milo';

  return { pass, fail };
}

module.exports = { run };
