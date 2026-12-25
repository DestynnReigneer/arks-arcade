'use strict';

// The party and word games on a TV with ARKS ID, against the pretend ARKS ID
// (fake-arksid.js). Anyone can play an adult game but a kid's or a teen's
// device: the TV hosts one with nothing to unlock, a guest joins with nothing
// to type, and a phone signed in as a kid is turned away in Uh-Oh: Part Deux,
// Dare Devil, Shuffle Scuffle and Rambler. A host turning a family lobby
// adult moves out only the kid.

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
    return { call, jar, post: (p, body = {}, headers = {}) => call(p, { method: 'POST', body, headers }) };
  }

  console.log('\n-- a TV, and a kid\'s phone --');
  const tv = browser();
  const started = (await tv.post('/api/tv/pair')).data;
  fake.approvePair(started.userCode);
  let poll = { status: 'pending' };
  for (let i = 0; i < 12 && poll.status === 'pending'; i++) { await sleep(500); poll = (await tv.call('/api/tv/pair')).data; }
  ok('the TV is set up', poll.status === 'approved');
  const kid = browser();
  fake.next = 'milo';
  const toId = await kid.call('/auth/signin?return=%2F');
  const fromId = await fetch(toId.location, { redirect: 'manual' });
  const back = new URL(fromId.headers.get('location'));
  await kid.call(back.pathname + back.search);
  ok('a kid is signed in on their own phone', (await kid.call('/api/arksid/me')).data.signedIn === true);

  console.log('\n-- a TV hosts adult games, with nothing to unlock --');
  const passKey = (await tv.post('/api/arksid/adult-pass')).data.pass;
  ok('the TV gets its adult pass straight away', typeof passKey === 'string' && passKey.length > 0);
  const pin = { 'X-Adult-Pin': passKey };
  const rooms = {
    partdeux: (await tv.post('/api/partdeux/rooms', { name: 'TV', screen: true, level: 'spicy' }, pin)).data,
    daredevil: (await tv.post('/api/daredevil/rooms', { name: 'TV', screen: true, level: 'spicy' }, pin)).data,
    scuffle: (await tv.post('/api/scuffle/rooms', { name: 'TV', screen: true, settings: { dictionary: 'adult' } }, pin)).data,
    rambler: (await tv.post('/api/rambler/rooms', { name: 'TV', screen: true, profile: 'adult' }, pin)).data
  };
  ok('the TV hosts an adult room in every one of them', Object.values(rooms).every(r => r && /^[A-Z2-9]{4}$/.test(r.code)), JSON.stringify(rooms));
  ok('a kid\'s phone gets no adult pass', (await kid.post('/api/arksid/adult-pass')).status === 403);
  // A guest pass fetched somewhere else (a private window) does nothing on a kid's signed-in device.
  const borrowed = { 'X-Adult-Pin': (await browser().post('/api/arksid/adult-pass')).data.pass };
  const tries = {
    'Uh-Oh room': await kid.post('/api/partdeux/rooms', { name: 'Milo', level: 'spicy' }, borrowed),
    'Uh-Oh on one device': await kid.post('/api/partdeux/local', { names: ['A', 'B'], level: 'spicy' }, borrowed),
    'Dare Devil room': await kid.post('/api/daredevil/rooms', { name: 'Milo', level: 'spicy' }, borrowed),
    'Shuffle Scuffle room': await kid.post('/api/scuffle/rooms', { name: 'Milo', settings: { dictionary: 'adult' } }, borrowed),
    'Rambler room': await kid.post('/api/rambler/rooms', { name: 'Milo', profile: 'adult' }, borrowed),
    'Rambler board': await kid.post('/api/rambler/board', { size: 4, profile: 'adult' }, borrowed),
    'Know-It-All room': await kid.post('/api/trivia/rooms', { name: 'Milo', settings: { level: 'spicy', count: 5 } }, borrowed),
    'Spin & Solve': await kid.post('/api/spinsolve/run/start', { level: 'filthy', names: ['Milo'] }, borrowed),
    'the adult check': await kid.post('/api/adult-check', { pin: borrowed['X-Adult-Pin'] })
  };
  ok("a kid's signed-in device can't use a guest pass from somewhere else, anywhere",
    Object.entries(tries).every(([k, r]) => (k === 'the adult check' ? r.data && r.data.ok === false : r.status === 403)),
    JSON.stringify(Object.fromEntries(Object.entries(tries).map(([k, r]) => [k, r.status]))));
  for (const [game, r] of Object.entries(rooms)) {
    const kidJoin = await kid.post(`/api/${game}/rooms/${r.code}/join`, { name: 'Milo' });
    ok(`${game}: a kid's phone is turned away`, kidJoin.status === 403 && kidJoin.data.error === 'Adult games aren\'t available on a kid\'s account.', JSON.stringify(kidJoin.data));
    const guest = await browser().post(`/api/${game}/rooms/${r.code}/join`, { name: 'Guest' });
    ok(`${game}: a guest gets in with nothing to type`, [200, 201].includes(guest.status), JSON.stringify(guest.data));
  }
  for (const [game, r] of Object.entries(rooms)) await tv.post(`/api/${game}/rooms/${r.code}/leave`, { playerId: r.playerId, token: r.token });

  console.log('\n-- a host turns a family lobby adult --');
  const was = fake.next;
  const signIn = async key => {
    const b = browser();
    fake.next = key;
    const to = await b.call('/auth/signin?return=%2F');
    const from = await fetch(to.location, { redirect: 'manual' });
    const home = new URL(from.headers.get('location'));
    await b.call(home.pathname + home.search);
    return b;
  };
  const kimPhone = await signIn('kim');
  const samPhone = await signIn('sam');
  fake.next = was;
  const profileOf = async b => ({ 'X-Profile-Token': (await b.call('/api/arksid/me')).data.token });
  const seatOf = s => ({ playerId: s.playerId, token: s.token });
  for (const game of ['partdeux', 'daredevil', 'spinsolve']) {
    const fam = (await kimPhone.post(`/api/${game}/rooms`, { name: 'Kim', level: 'kids' }, await profileOf(kimPhone))).data;
    await samPhone.post(`/api/${game}/rooms/${fam.code}/join`, { name: 'Sam' }, await profileOf(samPhone));
    await kid.post(`/api/${game}/rooms/${fam.code}/join`, { name: 'Milo' }, await profileOf(kid));
    const guestPhone = browser();
    await guestPhone.post(`/api/${game}/rooms/${fam.code}/join`, { name: 'Gus' });
    const inLobby = async () => { const d = (await kimPhone.call(`/api/${game}/rooms/${fam.code}?playerId=${fam.playerId}&token=${fam.token}`)).data; return (d.players || d.seats).map(p => p.name).sort().join(); };
    ok(`${game}: an adult, a kid and a guest joined the host's family lobby`, (await inLobby()) === 'Gus,Kim,Milo,Sam', await inLobby());
    const kimPass = { 'X-Adult-Pin': (await kimPhone.post('/api/arksid/adult-pass')).data.pass };
    const turned = await kimPhone.post(`/api/${game}/rooms/${fam.code}/settings`, { ...seatOf(fam), level: 'spicy' }, kimPass);
    ok(`${game}: the host turns it adult`, turned.status === 200, JSON.stringify(turned.data));
    ok(`${game}: the kid is moved out, and the adult and the guest stay`, (await inLobby()) === 'Gus,Kim,Sam', await inLobby());
    ok(`${game}: the kid can't come back`, (await kid.post(`/api/${game}/rooms/${fam.code}/join`, { name: 'Milo' }, await profileOf(kid))).status === 403);
    await kimPhone.post(`/api/${game}/rooms/${fam.code}/leave`, seatOf(fam));
  }

  {
    // An adult who signs out before the switch is a guest now, and guests can play adult games.
    const lobbyOf = async fam => (await kimPhone.call(`/api/partdeux/rooms/${fam.code}?playerId=${fam.playerId}&token=${fam.token}`)).data.players.map(p => p.name).sort().join();
    const turnAdult = async fam => kimPhone.post(`/api/partdeux/rooms/${fam.code}/settings`, { ...seatOf(fam), level: 'spicy' },
      { 'X-Adult-Pin': (await kimPhone.post('/api/arksid/adult-pass')).data.pass });
    const one = (await kimPhone.post('/api/partdeux/rooms', { name: 'Kim', level: 'kids' }, await profileOf(kimPhone))).data;
    await samPhone.post(`/api/partdeux/rooms/${one.code}/join`, { name: 'Sam' }, await profileOf(samPhone));
    await samPhone.post('/auth/signout');
    ok('the host turns the lobby adult after an adult in it signed out', (await turnAdult(one)).status === 200);
    ok('…and that seat stays, as a guest\'s would', (await lobbyOf(one)) === 'Kim,Sam', await lobbyOf(one));
    await kimPhone.post(`/api/partdeux/rooms/${one.code}/leave`, seatOf(one));

    // Rambler keeps coins, a streak and badges for each profile. With sign-in on, who a
    // request is for comes from its profile token, never from an id it names.
    console.log('\n-- Rambler: a profile belongs to whoever is signed in as it --');
    const rb = async (path, method = 'GET', body, headers = {}) => {
      const res = await fetch(`${base}/api/rambler${path}`, {
        method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined
      });
      return { status: res.status, data: await res.json().catch(() => null) };
    };
    const kimIs = await profileOf(kimPhone), samIs = await profileOf(samPhone);
    const kimId = kimIs['X-Profile-Token'].split('.')[0];
    const listed = async h => (await rb('/players', 'GET', null, h)).data;
    ok('a visitor is shown nobody\'s Rambler profile', (await listed()).players.length === 0 && (await listed()).signIn === true);
    ok('someone signed in is shown their own, and only their own',
      (await listed(kimIs)).players.map(q => q.id).join() === kimId && !(await listed(samIs)).players.some(q => q.id === kimId));
    const kimBefore = (await rb(`/players/${kimId}`, 'GET', null, kimIs)).data;
    ok('they can open their own profile, and nobody else can', !!kimBefore && kimBefore.id === kimId &&
      (await rb(`/players/${kimId}`)).status === 404 && (await rb(`/players/${kimId}`, 'GET', null, samIs)).status === 404);
    const tries = [
      await rb(`/players/${kimId}`, 'PATCH', { name: 'Not Kim' }),
      await rb(`/players/${kimId}`, 'PATCH', { name: 'Not Kim' }, samIs),
      await rb(`/players/${kimId}`, 'DELETE'),
      await rb(`/players/${kimId}`, 'DELETE', null, samIs),
      await rb('/players', 'POST', { name: 'Extra' }),
      await rb(`/players/${kimId}`, 'PATCH', { name: 'Kimmy' }, kimIs)
    ];
    const kimAfter = (await rb(`/players/${kimId}`, 'GET', null, kimIs)).data;
    ok('nobody can rename, delete or add a Rambler profile here: profiles come from ARKS ID',
      tries.every(r => r.status === 403) && !!kimAfter && kimAfter.name === kimBefore.name, tries.map(r => r.status).join());
    // A round scored with someone else's profile id is a guest's round.
    const round = async (headers, profileId) => {
      const board = (await rb('/board', 'POST', { size: 4, profile: 'kids' }, headers)).data;
      return (await rb('/score', 'POST', { boardId: board.boardId, players: [{ id: 'p0', name: 'K', words: [] }], profileId }, headers)).data;
    };
    const asVisitor = await round({}, kimId), asSam = await round(samIs, kimId);
    const untouched = (await rb(`/players/${kimId}`, 'GET', null, kimIs)).data;
    ok('a round scored in someone else\'s name counts for nobody', !asVisitor.progress && !asSam.progress && untouched.games === kimBefore.games,
      JSON.stringify([!!asVisitor.progress, !!asSam.progress, untouched.games, kimBefore.games]));
    const asKim = await round(kimIs, kimId);
    ok('…and one scored by the person themselves counts for them', !!asKim.progress && (await rb(`/players/${kimId}`, 'GET', null, kimIs)).data.games === kimBefore.games + 1);
    const hintBoard = (await rb('/board', 'POST', { size: 4, profile: 'kids' })).data;
    const coinsBefore = (await rb(`/players/${kimId}`, 'GET', null, kimIs)).data.coins;
    const spent = await rb('/hint', 'POST', { boardId: hintBoard.boardId, playerId: kimId, found: [] }, samIs);
    ok('nobody can spend someone else\'s coins on a hint', spent.status === 400 && (await rb(`/players/${kimId}`, 'GET', null, kimIs)).data.coins === coinsBefore, JSON.stringify(spent));
  }

  console.log('\n-- a host turns a family word game unfiltered --');
  {
    const samNow = await signIn('sam');
    fake.next = was;
    const kimPass = async () => ({ 'X-Adult-Pin': (await kimPhone.post('/api/arksid/adult-pass')).data.pass });
    const namesOf = snap => (snap.players || []).map(q => q.name).sort().join();

    // Shuffle Scuffle
    const sc = (await kimPhone.post('/api/scuffle/rooms', { name: 'Kim', settings: { dictionary: 'kids' } })).data;
    const scState = async () => (await kimPhone.call(`/api/scuffle/rooms/${sc.code}?playerId=${sc.playerId}&token=${sc.token}`)).data;
    await samNow.post(`/api/scuffle/rooms/${sc.code}/join`, { name: 'Sam' });
    await kid.post(`/api/scuffle/rooms/${sc.code}/join`, { name: 'Milo' });
    const scGuest = browser();
    await scGuest.post(`/api/scuffle/rooms/${sc.code}/join`, { name: 'Gus' });
    ok('Shuffle Scuffle: an adult, a kid and a guest joined the host\'s family lobby', namesOf(await scState()) === 'Gus,Kim,Milo,Sam', namesOf(await scState()));
    const scTurned = await kimPhone.post(`/api/scuffle/rooms/${sc.code}/settings`, { ...seatOf(sc), settings: { dictionary: 'adult' } }, await kimPass());
    ok('Shuffle Scuffle: the host switches to the unfiltered words', scTurned.status === 200, JSON.stringify(scTurned.data));
    const scAfter = await scState();
    ok('Shuffle Scuffle: the kid is moved out, and the adult and the guest stay', namesOf(scAfter) === 'Gus,Kim,Sam', namesOf(scAfter));
    ok('Shuffle Scuffle: everyone still in reads who was removed',
      !!scAfter.notice && scAfter.notice.text === 'Milo was removed, the host switched game mode to adult.', JSON.stringify(scAfter.notice));
    ok('Shuffle Scuffle: the kid can\'t come back', (await kid.post(`/api/scuffle/rooms/${sc.code}/join`, { name: 'Milo' })).status === 403);

    // Rambler (it has no route that only reads a room, so the host asks by saving its settings as they are)
    const rb = (await kimPhone.post('/api/rambler/rooms', { name: 'Kim', size: 4, durationSec: 60 })).data;
    const rbState = async () => (await kimPhone.post(`/api/rambler/rooms/${rb.code}/settings`, seatOf(rb))).data;
    await samNow.post(`/api/rambler/rooms/${rb.code}/join`, { name: 'Sam' });
    await kid.post(`/api/rambler/rooms/${rb.code}/join`, { name: 'Milo' });
    const rbGuest = browser();
    await rbGuest.post(`/api/rambler/rooms/${rb.code}/join`, { name: 'Gus' });
    ok('Rambler: an adult, a kid and a guest joined the host\'s family lobby', namesOf(await rbState()) === 'Gus,Kim,Milo,Sam', namesOf(await rbState()));
    const rbTurned = await kimPhone.post(`/api/rambler/rooms/${rb.code}/settings`, { ...seatOf(rb), profile: 'adult' }, await kimPass());
    ok('Rambler: the host switches to the unfiltered words', rbTurned.status === 200, JSON.stringify(rbTurned.data));
    ok('Rambler: the kid is moved out, and the adult and the guest stay', namesOf(rbTurned.data) === 'Gus,Kim,Sam', namesOf(rbTurned.data));
    ok('Rambler: everyone still in reads who was removed',
      !!rbTurned.data.notice && rbTurned.data.notice.text === 'Milo was removed, the host switched game mode to adult.', JSON.stringify(rbTurned.data.notice));
    ok('Rambler: the kid can\'t come back', (await kid.post(`/api/rambler/rooms/${rb.code}/join`, { name: 'Milo' })).status === 403);
    for (const [game, r] of [['scuffle', sc], ['rambler', rb]]) await kimPhone.post(`/api/${game}/rooms/${r.code}/leave`, seatOf(r));
  }

  console.log('\n-- a kid who hosts can\'t remove anyone --');
  {
    const lobby = (await kid.post('/api/chess/rooms', { name: 'Milo', color: 'white' })).data;
    const guest = browser();
    const sat = (await guest.post(`/api/chess/rooms/${lobby.code}/join`, { name: 'Visitor' })).data;
    ok('a kid hosts a lobby and a guest joins', !!lobby.code && !!sat.playerId, JSON.stringify([lobby, sat]).slice(0, 200));
    ok('the kid\'s page is told it can\'t remove', (await kid.call('/api/removals/me')).data.canRemove === false);
    const tried = await kid.post('/api/removals', { game: 'chess', code: lobby.code, playerId: lobby.playerId, token: lobby.token, seat: sat.playerId, reason: 'rude', note: 'test' });
    ok('the arcade refuses a kid\'s removal', tried.status === 403, JSON.stringify(tried.data));
    const still = (await kid.call(`/api/chess/rooms/${lobby.code}?playerId=${lobby.playerId}&token=${lobby.token}`)).data;
    ok('the guest is still in the lobby', still.seats.some(x => x.id === sat.playerId));
    ok('a guest who hosts can remove', (await guest.call('/api/removals/me')).data.canRemove === true);
    // The kid's host seat, used from a device that isn't signed in as anyone (a guest can remove, a kid's lobby can't).
    const elsewhere = browser();
    const sneaky = await elsewhere.post('/api/removals', { game: 'chess', code: lobby.code, playerId: lobby.playerId, token: lobby.token, seat: sat.playerId, reason: 'rude', note: 'test' });
    ok('a kid\'s host seat can\'t remove from another device either', sneaky.status === 403, JSON.stringify(sneaky.data));
    for (const [game, make] of [['trivia', { name: 'Milo', settings: {} }], ['partdeux', { name: 'Milo', level: 'kids' }], ['daredevil', { name: 'Milo', level: 'kids' }], ['spinsolve', { name: 'Milo', level: 'kids' }], ['rambler', { name: 'Milo' }], ['scuffle', { name: 'Milo', settings: {} }]]) {
      const l = (await kid.post(`/api/${game}/rooms`, make)).data;
      const g = (await guest.post(`/api/${game}/rooms/${l.code}/join`, { name: 'Visitor' })).data;
      const t = await elsewhere.post('/api/removals', { game, code: l.code, playerId: l.playerId, token: l.token, seat: g.playerId, reason: 'rude', note: 'test' });
      const own = await kid.post('/api/removals', { game, code: l.code, playerId: l.playerId, token: l.token, seat: g.playerId, reason: 'rude', note: 'test' });
      ok(`${game}: …or from the kid's own`, own.status === 403, JSON.stringify(own.data));
      ok(`${game}: a kid's host seat can't remove from another device`, !!l.code && !!g.playerId && t.status === 403, JSON.stringify([l, g, t.data]).slice(0, 240));
    }
    // A lobby an adult or a guest made, passed on to a kid when its host leaves: the kid's seat can't remove either.
    for (const [game, make] of [['trivia', { name: 'First', settings: {} }], ['partdeux', { name: 'First', level: 'kids' }], ['daredevil', { name: 'First', level: 'kids' }], ['rambler', { name: 'First' }], ['scuffle', { name: 'First', settings: {} }]]) {
      const first = browser(), third = browser();
      const l = (await first.post(`/api/${game}/rooms`, make)).data;
      const k = (await kid.post(`/api/${game}/rooms/${l.code}/join`, { name: 'Milo' })).data;
      const g = (await third.post(`/api/${game}/rooms/${l.code}/join`, { name: 'Third' })).data;
      await first.post(`/api/${game}/rooms/${l.code}/leave`, { playerId: l.playerId, token: l.token });
      const view = (await kid.call(`/api/${game}/rooms/${l.code}?playerId=${k.playerId}&token=${k.token}`)).data;
      const isHost = view.host === true || view.youAreHost === true;
      const own = await kid.post('/api/removals', { game, code: l.code, playerId: k.playerId, token: k.token, seat: g.playerId, reason: 'rude', note: 'test' });
      const away = await elsewhere.post('/api/removals', { game, code: l.code, playerId: k.playerId, token: k.token, seat: g.playerId, reason: 'rude', note: 'test' });
      ok(`${game}: the lobby passed to the kid`, isHost, JSON.stringify(view).slice(0, 160));
      const offered = await elsewhere.post('/api/removals/before', { game, code: l.code, playerId: k.playerId, token: k.token, seat: g.playerId });
      ok(`${game}: …and the card isn't offered anything either`, offered.status === 403, `${offered.status} ${JSON.stringify(offered.data)}`);
      ok(`${game}: a kid who inherits a lobby can't remove, from their device or another`, own.status === 403 && away.status === 403, `${own.status} ${away.status} ${JSON.stringify(away.data)}`);
      const still = (await kid.call(`/api/${game}/rooms/${l.code}?playerId=${k.playerId}&token=${k.token}`)).data;
      ok(`${game}: …and the other player is still there`, (still.players || still.seats || []).some(x => x.id === g.playerId));
    }
    const after = (await kid.call(`/api/chess/rooms/${lobby.code}?playerId=${lobby.playerId}&token=${lobby.token}`)).data;
    ok('the guest is still there after all of it', after.seats.some(x => x.id === sat.playerId));

    // An admin can't be asked about: an adult host, the admin as the player, twice.
    {
      // (Fresh sign-ins: the ones from earlier in this file have been signed out along the way.)
      const kimPhone = await signIn('kim'), samPhone = await signIn('sam');
      fake.next = was;
      const kimH = await profileOf(kimPhone), samH = await profileOf(samPhone);
      const lob = (await kimPhone.post('/api/daredevil/rooms', { name: 'x', level: 'kids' }, kimH)).data;
      const sit = async () => (await samPhone.post(`/api/daredevil/rooms/${lob.code}/join`, { name: 'x' }, samH)).data;
      const rem = (t, extra = {}) => kimPhone.post('/api/removals', { game: 'daredevil', code: lob.code, playerId: lob.playerId, token: lob.token, seat: t.playerId, reason: 'rude', note: 'test', ...extra }, kimH);
      const firstSeat = await sit();
      ok('an adult host removes the admin once', !!lob.code && !!firstSeat.playerId && (await rem(firstSeat)).status === 200, JSON.stringify([lob, firstSeat]).slice(0, 200));
      const second = await sit();
      const offer = (await kimPhone.post('/api/removals/before', { game: 'daredevil', code: lob.code, playerId: lob.playerId, token: lob.token, seat: second.playerId }, kimH)).data;
      ok('the card doesn\'t offer a ban about an admin', !!offer.again && offer.canAskBan === false, JSON.stringify(offer));
      const tried = await rem(second, { ban: true });
      ok('…and the arcade refuses an ask about one', tried.status === 403 && tried.data.error === 'That player can\'t be banned.', JSON.stringify(tried.data));
      ok('the admin is still in the lobby, and not kept out of anything', (await samPhone.call('/api/removals/banned', { headers: samH })).data.banned === false && (await rem(second)).status === 200);
      // The same host can ask about someone who isn't an admin (so the refusal above was about the admin).
      const guest2 = browser();
      const g1 = (await guest2.post(`/api/daredevil/rooms/${lob.code}/join`, { name: 'Walker' })).data;
      await rem(g1);
      const g2 = (await guest2.post(`/api/daredevil/rooms/${lob.code}/join`, { name: 'Walker' })).data;
      const fine = await rem(g2, { ban: true });
      ok('the same host can ask about a guest', fine.status === 200 && fine.data.asked === true, JSON.stringify(fine.data));
    }

    // Signed in as an adult through the sign-in service: the account is who counts, with or without a profile
    // token beside it, and a token for someone else is not looked at.
    {
      const adult = await signIn('kim'), other = await signIn('sam'), adm = await signIn('sam');
      fake.next = was;
      await adm.call('/api/admin/session');
      const kimH = await profileOf(adult), samH = await profileOf(other);
      const kimId = kimH['X-Profile-Token'].split('.')[0], samId = samH['X-Profile-Token'].split('.')[0];
      const PNG5 = Array(5).fill(require('./removals.test.js').PNG);
      const full = async () => (await adm.call('/api/removals/admin/log')).data.picturesFull;
      const had = new Set((await adm.call('/api/removals/admin/log')).data.removals.map(x => x.id));
      const fresh = list => list.filter(x => !had.has(x.id));
      // The lobby is made with the cookie only, and every removal is sent with Sam's profile token.
      const lob = (await adult.post('/api/daredevil/rooms', { name: 'Kim', level: 'kids' })).data;
      const walker = browser();
      const sent = [], fulls = [await full()];
      for (let i = 0; i < 4; i++) {
        const sat = (await walker.post(`/api/daredevil/rooms/${lob.code}/join`, { name: 'Walker' })).data;
        const r = await adult.post('/api/removals', { game: 'daredevil', code: lob.code, playerId: lob.playerId, token: lob.token, seat: sat.playerId, reason: 'rude', note: 'test', pictures: PNG5 }, samH);
        sent.push(r.status);
        fulls.push(await full());
      }
      ok('signed in as Kim and sending Sam\'s profile token, the removals go through as Kim\'s', sent.join() === '200,200,200,200', sent.join());
      const kims = fresh((await adult.call('/api/removals/hosted')).data.removals);
      const sams = fresh((await other.call('/api/removals/hosted', { headers: samH })).data.removals);
      ok('…they\'re on Kim\'s list, not Sam\'s', kims.length === 4 && sams.length === 0, `${kims.length} ${sams.length}`);
      ok('…with Sam\'s token Kim still reads Kim\'s list, not Sam\'s', fresh((await adult.call('/api/removals/hosted', { headers: samH })).data.removals).length === 4);
      const log = (await adm.call('/api/removals/admin/log')).data;
      log.removals = fresh(log.removals);
      ok('the admin\'s rows for them are four, three with their five screenshots', log.removals.length === 4 && log.removals.filter(x => x.shots.length === 5).length === 3 && log.removals.filter(x => x.shots.length === 0).length === 1,
        JSON.stringify(log.removals.map(x => x.shots.length)));
      // The store here holds fifteen of these screenshots: "full" shows from the removal that lost its
      // screenshots, not before, and goes when the admin makes room.
      ok('the admin page says full only from the removal whose screenshots were dropped', fulls.join() === 'false,false,false,false,true', fulls.join());
      const shot = log.removals.find(x => x.shots.length === 5);
      ok('the admin deletes one screenshot', (await adm.post(`/api/removals/admin/${shot.id}/pictures/${shot.shots[0]}/delete`)).status === 200);
      ok('…and it no longer says full', (await full()) === false);
      // A removal where Sam is the player: Kim, signed in, can't open it by sending Sam's token.
      const lob2 = (await walker.post('/api/daredevil/rooms', { name: 'Walker', level: 'kids' })).data;
      const samSeat = (await other.post(`/api/daredevil/rooms/${lob2.code}/join`, { name: 'x' }, samH)).data;
      const gone = (await walker.post('/api/removals', { game: 'daredevil', code: lob2.code, playerId: lob2.playerId, token: lob2.token, seat: samSeat.playerId, reason: 'rude', note: 'test' })).data;
      ok('Sam opens their own removal\'s chat log', (await other.call(`/api/removals/${gone.id}/chat`, { headers: samH })).status === 200);
      ok('Kim, signed in, can\'t open it with Sam\'s token', (await adult.call(`/api/removals/${gone.id}/chat`, { headers: samH })).status === 404 && (await adult.call('/api/removals/news', { headers: samH })).data.removals.length === 0);
      ok('who they are comes from the sign-in', kimId !== samId);
      // A lobby someone else made, run from Kim's device with its host seat: the card's first question and
      // the removal count the same host, so what the card offers is what the arcade takes.
      const lob3 = (await other.post('/api/daredevil/rooms', { name: 'x', level: 'kids' }, samH)).data;
      const stroller = browser();
      const sit3 = async () => (await stroller.post(`/api/daredevil/rooms/${lob3.code}/join`, { name: 'Stroller' })).data;
      const creds3 = { game: 'daredevil', code: lob3.code, playerId: lob3.playerId, token: lob3.token };
      const s1 = await sit3();
      const b0 = (await adult.post('/api/removals/before', { ...creds3, seat: s1.playerId })).data;
      ok('the first time, the card has nothing to say', b0.again === null && b0.canAskBan === false, JSON.stringify(b0));
      await adult.post('/api/removals', { ...creds3, seat: s1.playerId, reason: 'rude', note: 'test' });
      const s2 = await sit3();
      const b1 = (await adult.post('/api/removals/before', { ...creds3, seat: s2.playerId })).data;
      ok('the second time, the card says so and offers the ban', !!b1.again && b1.canAskBan === true, JSON.stringify(b1));
      const asked3 = await adult.post('/api/removals', { ...creds3, seat: s2.playerId, reason: 'rude', note: 'test', ban: true });
      ok('…which the arcade takes, as the card said it would', asked3.status === 200 && asked3.data.asked === true, JSON.stringify(asked3.data));
      const s3 = await browser().post(`/api/daredevil/rooms/${lob3.code}/join`, { name: 'Other' });
      const b2 = (await adult.post('/api/removals/before', { ...creds3, seat: s3.data.playerId })).data;
      const refused = await adult.post('/api/removals', { ...creds3, seat: s3.data.playerId, reason: 'rude', note: 'test', ban: true });
      ok('and what the card doesn\'t offer, the arcade refuses', b2.canAskBan === false && refused.status === 403, JSON.stringify([b2, refused.data]));
      const w3 = (await adm.call('/api/removals/admin/bans')).data.waiting.find(x => x.id === asked3.data.id);
      if (w3) await adm.post(`/api/removals/admin/bans/${w3.ban}/decide`, { ban: false });
    }

    // A seat is the person signed in on the device, whether or not the page sent their profile token beside it,
    // so a removal is theirs, and a ban keeps them out of every game either way.
    {
      const kim = await signIn('kim'), milo = await signIn('milo'), boss = await signIn('sam');
      fake.next = was;
      await boss.call('/api/admin/session');
      const kimH = await profileOf(kim), miloH = await profileOf(milo);
      const lobbies = {};
      for (const [game, make] of [['chess', { color: 'white' }], ['trivia', { settings: { level: 'kids', count: 5 } }], ['partdeux', { level: 'kids' }],
        ['daredevil', { level: 'kids' }], ['spinsolve', { level: 'kids' }], ['rambler', {}], ['scuffle', { settings: {} }]]) lobbies[game] = (await kim.post(`/api/${game}/rooms`, { name: 'Kim', ...make }, kimH)).data;
      const sit = (game, h) => milo.post(`/api/${game}/rooms/${lobbies[game].code}/join`, { name: 'Someone' }, h);
      const out = (game, seat, more = {}) => kim.post('/api/removals', { game, code: lobbies[game].code, ...seatOf(lobbies[game]), seat, reason: 'rude', note: 'test', ...more }, kimH);
      const games = Object.keys(lobbies);
      for (const game of games) {
        const sat = await sit(game, {});
        const gone = await out(game, sat.data.playerId);
        const news = (await milo.call('/api/removals/news', { headers: miloH })).data.removals;
        ok(`${game}: joining with the sign-in alone, the removal is still theirs`, gone.status === 200 && news.some(n => n.id === gone.data.id), JSON.stringify([sat.data, gone.data]));
      }
      const again = await sit('chess', {});
      const asked = await out('chess', again.data.playerId, { ban: true });
      const tries = [];
      for (const game of games) tries.push((await sit(game, {})).status, (await sit(game, miloH)).status);
      ok('a ban from a seat like that keeps them out of every game, with the token or without it', asked.data.asked === true && tries.every(t => t === 403), JSON.stringify([asked.data, tries]));
      const waiting = (await boss.call('/api/removals/admin/bans')).data.waiting.find(x => x.id === asked.data.id);
      if (waiting) await boss.post(`/api/removals/admin/bans/${waiting.ban}/decide`, { ban: false });
      // A TV that joins as a player is its own profile too, the same way.
      const sitTv = async h => tv.post(`/api/rambler/rooms/${lobbies.rambler.code}/join`, { name: 'Someone' }, h);
      await out('rambler', (await sitTv({})).data.playerId);
      const tvAsked = await out('rambler', (await sitTv({})).data.playerId, { ban: true });
      const tvTries = [(await sitTv({})).status, (await sitTv(await profileOf(tv))).status];
      ok('a ban keeps a TV out the same way', tvAsked.data.asked === true && tvTries.join() === '403,403', JSON.stringify([tvAsked.data, tvTries]));
      const tvWaiting = (await boss.call('/api/removals/admin/bans')).data.waiting.find(x => x.id === tvAsked.data.id);
      if (tvWaiting) await boss.post(`/api/removals/admin/bans/${tvWaiting.ban}/decide`, { ban: false });
      for (const game of games) await kim.post(`/api/${game}/rooms/${lobbies[game].code}/leave`, seatOf(lobbies[game]));
    }

    // This arcade keeps room for fifteen small screenshots (the test's own cap), and they're in: the removal goes in without it, and the admin is told.
    // (A signed-in adult with their profile: this address's guests have had their fifteen for today.)
    const gHost = await signIn('kim');
    fake.next = was;
    const gHostIs = await profileOf(gHost);
    const gl = (await gHost.post('/api/chess/rooms', { name: 'Guest Host', color: 'white' }, gHostIs)).data;
    const gs = (await guest.post(`/api/chess/rooms/${gl.code}/join`, { name: 'Visitor' })).data;
    const PNG = require('./removals.test.js').PNG;
    const went = await gHost.post('/api/removals', { game: 'chess', code: gl.code, playerId: gl.playerId, token: gl.token, seat: gs.playerId, reason: 'rude', note: 'test', pictures: [PNG, PNG] }, gHostIs);
    // The admin signs in with ARKS ID (the password's tries are used up by the suites before this one).
    const boss = browser();
    fake.next = 'sam';
    const bossTo = await boss.call('/auth/signin?return=%2F');
    const bossBack = new URL((await fetch(bossTo.location, { redirect: 'manual' })).headers.get('location'));
    await boss.call(bossBack.pathname + bossBack.search);
    await boss.call('/api/admin/session');
    const adminLog = (await boss.call('/api/removals/admin/log')).data;
    ok('past the cap, a removal goes in without its screenshot', went.status === 200 && ((adminLog.removals || []).find(x => x.id === went.data.id) || {}).picture === false, JSON.stringify([went.data, adminLog]).slice(0, 300));
    ok('…and the admin page is told screenshots aren\'t being kept', adminLog.picturesFull === true, JSON.stringify(adminLog.space));
  }

  return { pass, fail };
}

module.exports = { run };
