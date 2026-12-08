'use strict';

// A host removing a player from a lobby (arcade/removals.js): the reason and the
// note are required, the lobby's chat is kept with the record, and only the
// removed player, the host who did it and the admin can open it. The same rules
// in every game that has Remove Player.

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function run({ base }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  // A browser that keeps this arcade's cookies, so a guest is the same device each time.
  function browser(headers0 = {}) {
    const jar = new Map();
    async function call(p, { method = 'GET', body, headers = {}, raw = false } = {}) {
      const h = { ...headers0, ...headers };
      if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
      if (body !== undefined) h['Content-Type'] = 'application/json';
      const res = await fetch(base + '/api' + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
      for (const c of res.headers.getSetCookie()) { const [pair] = c.split(';'); const i = pair.indexOf('='); jar.set(pair.slice(0, i), pair.slice(i + 1)); }
      if (raw) return { status: res.status, type: res.headers.get('content-type'), bytes: Buffer.from(await res.arrayBuffer()) };
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = text; }
      return { status: res.status, data };
    }
    return { call, jar, post: (p, body = {}) => call(p, { method: 'POST', body }), headers0 };
  }
  const ADMIN = { 'X-Admin-Token': 'test-admin-token' };
  async function person(name) {
    const asked = await browser().post('/profiles/test/signin', { name, avatar: 'shiba:1' });
    return Object.assign(browser({ 'X-Profile-Token': asked.data.token }), { id: asked.data.id, name });
  }
  const seat = t => ({ playerId: t.playerId, token: t.token });
  const why = { reason: 'swearing', note: 'kept swearing at Jo' };

  const KINDS = [
    { game: 'chess', title: 'Chess', make: { name: 'Host', color: 'white' }, players: s => s.seats },
    { game: 'trivia', title: 'Know-It-All', make: { name: 'Host', settings: {} }, players: s => s.players },
    { game: 'partdeux', title: 'Uh-Oh: Part Deux', make: { name: 'Host', level: 'kids' }, players: s => s.players },
    { game: 'daredevil', title: 'Dare Devil', make: { name: 'Host', level: 'kids' }, players: s => s.players }
  ];

  for (const K of KINDS) {
    console.log(`\n-- ${K.game}: removing a player, with a reason --`);
    const host = browser(), sam = browser(), jo = browser();
    const room = (await host.post(`/${K.game}/rooms`, K.make)).data;
    const mine = (await sam.post(`/${K.game}/rooms/${room.code}/join`, { name: 'Sam' })).data;
    const view = () => host.call(`/${K.game}/rooms/${room.code}?playerId=${room.playerId}&token=${room.token}`);
    ok('a guest joined', !!mine.playerId, JSON.stringify(mine).slice(0, 200));
    await sam.post(`/${K.game}/rooms/${room.code}/chat`, { ...seat(mine), text: 'you all stink' });
    const ask = (who, s, extra) => who.post('/removals', { game: K.game, code: room.code, ...seat(s), seat: mine.playerId, ...extra });

    ok('the old way without a reason is gone', (await host.post(`/${K.game}/rooms/${room.code}/remove`, { ...seat(room), seat: mine.playerId })).status === 404);
    let r = await ask(host, room, { note: 'x' });
    ok('no reason is refused', r.status === 400 && r.data.error === 'Choose a reason first.', JSON.stringify(r.data));
    r = await ask(host, room, { reason: 'nonsense', note: 'x' });
    ok('a made-up reason is refused', r.status === 400 && r.data.error === 'Choose a reason first.');
    r = await ask(host, room, { reason: ['swearing'], note: 'x' });
    ok('a reason that isn\'t text is refused', r.status === 400);
    r = await ask(host, room, { reason: 'other', other: '   ', note: 'x' });
    ok('Other with nothing said is refused', r.status === 400 && r.data.error === 'Say what happened first.');
    r = await ask(host, room, { reason: 'swearing', note: '  ' });
    ok('no note for the admin is refused', r.status === 400 && r.data.error === 'Add a note for the admin first.');
    r = await ask(host, room, { ...why, picture: 'data:image/png;base64,aGVsbG8=' });
    ok('a screenshot that isn\'t a picture is refused', r.status === 400, JSON.stringify(r.data));
    r = await ask(sam, mine, why);
    ok('someone who isn\'t the host is refused', r.status === 403);
    ok('nobody was removed by any of those', K.players((await view()).data).some(p => p.id === mine.playerId));

    r = await ask(host, room, { ...why, picture: PNG });
    ok('the host removes a player with a reason, a note and a screenshot', r.status === 200 && r.data.id > 0, JSON.stringify(r.data));
    const id = r.data.id;
    const after = (await view()).data;
    ok('the player is out of the lobby', !K.players(after).some(p => p.id === mine.playerId));
    ok('the lobby\'s chat says so', after.chat.some(m => m.system && m.text === 'Sam was removed.'));
    ok('their seat stops working', (await sam.post(`/${K.game}/rooms/${room.code}/chat`, { ...seat(mine), text: 'hello?' })).status === 403);

    const news = (await sam.call('/removals/news')).data.removals;
    const card = news.find(n => n.id === id);
    ok('the removed player is told who, where and why', !!card && card.host === 'Host' && card.lobby === K.title && card.why === 'for swearing' && card.picture === true,
      JSON.stringify(news));
    ok('…and never the note', !JSON.stringify(news).includes('kept swearing'));
    const log = (await sam.call(`/removals/${id}/chat`)).data;
    ok('they can open the chat log, with times', Array.isArray(log.lines) && log.lines.some(m => m.name === 'Sam' && m.text === 'you all stink' && m.at > 0), JSON.stringify(log).slice(0, 300));
    const last = log.lines[log.lines.length - 1];
    ok('the log ends with the removal', last.system && last.text === 'Host removed Sam for swearing.', JSON.stringify(last));
    const pic = await sam.call(`/removals/${id}/picture`, { raw: true });
    ok('they can open the screenshot', pic.status === 200 && pic.type === 'image/png' && pic.bytes.length > 50);
    ok('someone else can\'t open the chat log', (await jo.call(`/removals/${id}/chat`)).status === 404);
    ok('…or the screenshot', (await jo.call(`/removals/${id}/picture`, { raw: true })).status === 404);
    ok('…and has no news', (await jo.call('/removals/news')).data.removals.length === 0);
    ok('the host can open both', (await host.call(`/removals/${id}/chat`)).status === 200 && (await host.call(`/removals/${id}/picture`, { raw: true })).status === 200);
    ok('the admin can open both', (await browser(ADMIN).call(`/removals/${id}/chat`)).status === 200 && (await browser(ADMIN).call(`/removals/${id}/picture`, { raw: true })).status === 200);

    const hosted = (await host.call('/removals/hosted')).data.removals;
    ok('the host\'s own list has it, without the note', hosted.some(x => x.id === id && x.player === 'Sam' && x.lobby === K.title) && !JSON.stringify(hosted).includes('kept swearing'));
    ok('nobody else\'s list has it', !(await jo.call('/removals/hosted')).data.removals.some(x => x.id === id) && !(await sam.call('/removals/hosted')).data.removals.some(x => x.id === id));
    ok('the admin\'s log is only for the admin', (await jo.call('/removals/admin/log')).status === 401 || (await jo.call('/removals/admin/log')).status === 403);
    const adminLog = (await browser(ADMIN).call('/removals/admin/log')).data.removals;
    ok('the admin\'s log has who, whom, where, why and the note', adminLog.some(x => x.id === id && x.host === 'Host' && x.player === 'Sam' && x.lobby === K.title && x.why === 'for swearing' && x.note === 'kept swearing at Jo'),
      JSON.stringify(adminLog[0]));

    await sam.post(`/removals/${id}/seen`);
    ok('once seen, it isn\'t news anymore', !(await sam.call('/removals/news')).data.removals.some(n => n.id === id));
    ok('someone else marking it seen does nothing', (await jo.post(`/removals/${id}/seen`)).status === 200);
    const again = (await sam.post(`/${K.game}/rooms/${room.code}/join`, { name: 'Sam' }));
    ok('the removed player can join again', again.status < 300 && !!again.data.playerId, JSON.stringify(again.data).slice(0, 200));
  }

  console.log('\n-- removals: profiles, and the reasons with no "for" --');
  {
    const Dee = await person('Rem Dee'), Sal = await person('Rem Sal'), Other = await person('Rem Other');
    const room = (await Dee.post('/chess/rooms', { name: 'x', color: 'white' })).data;
    const mine = (await Sal.post(`/chess/rooms/${room.code}/join`, { name: 'x' })).data;
    const r = await Dee.post('/removals', { game: 'chess', code: room.code, ...seat(room), seat: mine.playerId, reason: 'room', note: 'my cousin wants in' });
    ok('a signed-in host removes a signed-in player', r.status === 200);
    // The same person on another device: no cookie in common, only the profile.
    const salElsewhere = browser(Sal.headers0);
    const card = (await salElsewhere.call('/removals/news')).data.removals.find(n => n.id === r.data.id);
    ok('the player is told on any device they\'re signed in on', !!card && card.host === 'Rem Dee');
    ok('"Making room for someone" stops at the lobby', !!card && card.why === '' && card.picture === false);
    const log = (await salElsewhere.call(`/removals/${r.data.id}/chat`)).data;
    ok('…and the log\'s last line has no reason either', log.lines[log.lines.length - 1].text === 'Rem Dee removed Rem Sal.');
    ok('no screenshot was added, so there\'s none to open', (await salElsewhere.call(`/removals/${r.data.id}/picture`, { raw: true })).status === 404);
    ok('another profile can\'t open it', (await Other.call(`/removals/${r.data.id}/chat`)).status === 404);
    ok('the host sees it from another device too', (await browser(Dee.headers0).call('/removals/hosted')).data.removals.some(x => x.id === r.data.id));
    const me = (await Dee.call('/removals/me')).data;
    ok('the card\'s eleven reasons come from the arcade', me.canRemove === true && me.reasons.length === 11 && me.reasons[10].label === 'Other');
    ok('a game with no lobby is refused', (await Dee.post('/removals', { game: 'snake', code: 'ABCD', reason: 'rude', note: 'x' })).status === 404);
    ok('a record that doesn\'t exist is refused', (await Dee.call('/removals/999999/chat')).status === 404 && (await Dee.call('/removals/abc/chat')).status === 404);
  }

  console.log('\n-- bans: asking the admin, the wait, and the answer --');
  {
    const admin = browser(ADMIN);
    const Dee = await person('Ban Dee');
    const sam = browser(), guestHost = browser(), bystander = browser();
    const again = async (hostB, s, room, playerB, name) => (await playerB.post(`/daredevil/rooms/${room.code}/join`, { name })).data;
    const remove = (hostB, room, target, extra = {}) => hostB.post('/removals', { game: 'daredevil', code: room.code, ...seat(room), seat: target.playerId, ...why, ...extra });
    const before = (hostB, room, target) => hostB.post('/removals/before', { game: 'daredevil', code: room.code, ...seat(room), seat: target.playerId });

    const room = (await Dee.post('/daredevil/rooms', { name: 'x', level: 'kids' })).data;
    let seatSam = await again(Dee, null, room, sam, 'Sam');
    let b = (await before(Dee, room, seatSam)).data;
    ok('the first time, the card is the plain one', b.again === null && b.canAskBan === false, JSON.stringify(b));
    ok('asking for a ban on the first removal is refused, even straight to the arcade', (await remove(Dee, room, seatSam, { ban: true })).status === 403);
    ok('…and nobody was removed by it', (await before(Dee, room, seatSam)).status === 200);
    ok('the first removal goes through', (await remove(Dee, room, seatSam)).status === 200);
    ok('a removed player isn\'t banned', (await sam.call('/removals/banned')).data.banned === false);
    seatSam = await again(Dee, null, room, sam, 'Sam');
    b = (await before(Dee, room, seatSam)).data;
    ok('the second time, the host is reminded and can ask for a ban', !!b.again && b.again.ago === 'a moment ago' && b.again.why === 'for swearing' && b.canAskBan === true, JSON.stringify(b));
    ok('someone who isn\'t the host can\'t ask about a seat', (await before(sam, { code: room.code, ...seatSam }, seatSam)).status === 403);

    // A guest who hosts removes the same player twice and still can't ask.
    const gRoom = (await guestHost.post('/daredevil/rooms', { name: 'Guest Host', level: 'kids' })).data;
    const walk = browser();
    let gSeat = await again(guestHost, null, gRoom, walk, 'Walker');
    await remove(guestHost, gRoom, gSeat);
    gSeat = await again(guestHost, null, gRoom, walk, 'Walker');
    b = (await before(guestHost, gRoom, gSeat)).data;
    ok('a guest who hosts is reminded but can\'t ask for a ban', !!b.again && b.canAskBan === false && (await guestHost.call('/removals/me')).data.canAskBan === false);
    ok('…and the arcade refuses a guest host who asks anyway', (await remove(guestHost, gRoom, gSeat, { ban: true })).status === 403);
    ok('…while the player stays in the lobby', (await before(guestHost, gRoom, gSeat)).status === 200);

    // Dee asks.
    const asked = await remove(Dee, room, seatSam, { ban: true, note: 'still swearing at Jo' });
    ok('the second removal can ask the admin for a ban', asked.status === 200 && asked.data.asked === true, JSON.stringify(asked.data));
    const card = (await sam.call('/removals/news')).data.removals.find(n => n.id === asked.data.id);
    ok('the player\'s card says a ban was asked for', !!card && card.asked === true);
    const waitLine = 'You\'re banned from every lobby until the admin reviews the ban.';
    ok('the player is told they\'re kept out', (await sam.call('/removals/banned')).data.line === waitLine);

    // Every kind of lobby, joining and hosting.
    const other = browser();
    const makes = {
      chess: { name: 'O', color: 'white' }, trivia: { name: 'O', settings: {} }, partdeux: { name: 'O', level: 'kids' }, daredevil: { name: 'O', level: 'kids' },
      scuffle: { name: 'O', settings: {} }, rambler: { name: 'O' }
    };
    for (const [game, make] of Object.entries(makes)) {
      // (Late in the whole suite one address may have used up a game's share of new lobbies; the refusal
      // comes before any of that, so it's checked either way.)
      const made = await other.post(`/${game}/rooms`, make);
      const code = made.status < 300 ? made.data.code || (made.data.room && made.data.room.code) : null;
      ok(`${game}: someone else can host a lobby`, !!code || made.status === 429, JSON.stringify(made.data).slice(0, 160));
      const j = await sam.post(`/${game}/rooms/${code || 'ZZZZ'}/join`, { name: 'Sam' });
      ok(`${game}: the waiting player can't join a lobby`, j.status === 403 && j.data.error === waitLine && j.data.banned === true, JSON.stringify(j.data).slice(0, 160));
      const h = await sam.post(`/${game}/rooms`, make);
      ok(`${game}: …or host one`, h.status === 403 && h.data.error === waitLine);
      if (code) ok(`${game}: someone on another device still can`, (await bystander.post(`/${game}/rooms/${code}/join`, { name: 'By' })).status < 300);
    }
    ok('a game on one device is still theirs to play', (await sam.post('/partdeux/local', { names: ['Sam', 'Pat'], level: 'kids' })).status === 201);
    ok('…and Words with Family on this device', (await sam.post('/crisscross/games', { kind: 'local', players: [{ name: 'Sam' }, { name: 'Bot', bot: true }] })).status === 201);

    // Only the admin sees and answers it.
    for (const who of [sam, Dee, bystander]) {
      ok('the bans are only for the admin', [401, 403].includes((await who.call('/removals/admin/bans')).status));
    }
    let bans = (await admin.call('/removals/admin/bans')).data;
    const w = bans.waiting.find(x => x.id === asked.data.id);
    ok('the admin sees it waiting, with how often today and the note', !!w && w.times === 2 && w.host === 'Ban Dee' && w.player === 'Sam' && w.note === 'still swearing at Jo' && w.lobby === 'Dare Devil',
      JSON.stringify(bans.waiting));
    ok('5 minutes is the first length, then the others', bans.lengths.map(l => l.label).join(' / ') === '5 minutes / 1 hour / The rest of today / 1 week / Until I end it');
    ok('a host can\'t answer it', [401, 403].includes((await Dee.post(`/removals/admin/bans/${w.ban}/decide`, { ban: false })).status));
    ok('…or the player', [401, 403].includes((await sam.post(`/removals/admin/bans/${w.ban}/decide`, { ban: false })).status));
    ok('a ban needs a length', (await admin.post(`/removals/admin/bans/${w.ban}/decide`, { ban: true, length: 'forever' })).status === 400);
    ok('the host\'s list says the admin hasn\'t answered', (await Dee.call('/removals/hosted')).data.removals.find(x => x.id === asked.data.id).answer.state === 'waiting');
    ok('the admin bans for 1 hour', (await admin.post(`/removals/admin/bans/${w.ban}/decide`, { ban: true, length: '1h' })).status === 200);
    ok('it can\'t be answered twice', (await admin.post(`/removals/admin/bans/${w.ban}/decide`, { ban: false })).status === 409);

    const line = (await sam.call('/removals/banned')).data.line;
    ok('the player reads how long is left', /^You're banned from every lobby for (60|59) more minutes\.$/.test(line), line);
    ok('…and still can\'t join', (await sam.post(`/daredevil/rooms/${room.code}/join`, { name: 'Sam' })).data.error === line);
    let news = (await sam.call('/removals/news')).data;
    ok('the player is told the admin\'s answer', news.answers.length === 1 && news.answers[0].banned === true && news.answers[0].how === 'for 1 hour' && news.answers[0].why === 'for swearing', JSON.stringify(news.answers));
    ok('someone else isn\'t', (await bystander.call('/removals/news')).data.answers.length === 0);
    await bystander.post(`/removals/bans/${w.ban}/told`);
    ok('someone else can\'t mark it as told', (await sam.call('/removals/news')).data.answers.length === 1);
    await sam.post(`/removals/bans/${w.ban}/told`);
    ok('told once', (await sam.call('/removals/news')).data.answers.length === 0);
    bans = (await admin.call('/removals/admin/bans')).data;
    const act = bans.active.find(x => x.ban === w.ban);
    ok('it moved to the active bans', !bans.waiting.length && !!act && act.player === 'Sam' && act.label === 'Swearing' && /^In (60|59) minutes$/.test(act.ends), JSON.stringify(bans));
    const hostedRow = (await Dee.call('/removals/hosted')).data.removals.find(x => x.id === asked.data.id);
    ok('the host\'s list has the answer', hostedRow.asked === true && hostedRow.answer.state === 'banned' && hostedRow.answer.how === 'for 1 hour');
    const log = (await admin.call('/removals/admin/log')).data;
    ok('the log has the removal that asked, and the answer', log.removals.some(x => x.id === asked.data.id && x.asked) && log.answers.some(a => a.ban === w.ban && a.banned && a.how === 'for 1 hour' && a.host === 'Ban Dee'));

    ok('only the admin ends a ban', [401, 403].includes((await sam.post(`/removals/admin/bans/${w.ban}/end`)).status) && [401, 403].includes((await Dee.post(`/removals/admin/bans/${w.ban}/end`)).status));
    ok('the admin ends it early', (await admin.post(`/removals/admin/bans/${w.ban}/end`)).status === 200);
    ok('…once', (await admin.post(`/removals/admin/bans/${w.ban}/end`)).status === 409);
    ok('the player can join again', (await sam.post(`/daredevil/rooms/${room.code}/join`, { name: 'Sam' })).status < 300);
    news = (await sam.call('/removals/news')).data;
    ok('…and is told so once', news.over.length === 1 && news.over[0].id === w.ban);
    await sam.post(`/removals/bans/${w.ban}/told`, { over: true });
    ok('…only once', (await sam.call('/removals/news')).data.over.length === 0);
    ok('no active bans are left', !(await admin.call('/removals/admin/bans')).data.active.length);
  }

  console.log('\n-- bans: a signed-in player, and the admin saying no --');
  {
    const admin = browser(ADMIN);
    const Dee = await person('Ban Host'), Sal = await person('Ban Sal'), Kim = await person('Ban Kim');
    const room = (await Dee.post('/trivia/rooms', { name: 'x', settings: {} })).data;
    const remove = (target, extra = {}) => Dee.post('/removals', { game: 'trivia', code: room.code, ...seat(room), seat: target.playerId, reason: 'away', note: 'never answers', ...extra });
    let s = (await Sal.post(`/trivia/rooms/${room.code}/join`, { name: 'x' })).data;
    await remove(s);
    s = (await Sal.post(`/trivia/rooms/${room.code}/join`, { name: 'x' })).data;
    const asked = await remove(s, { ban: true });
    ok('a signed-in player is kept out too', asked.data.asked === true);
    // The same person on a device that has never been here: the ban follows the profile.
    const elsewhere = browser(Sal.headers0);
    ok('…on any device they sign in on', (await elsewhere.post(`/trivia/rooms/${room.code}/join`, { name: 'x' })).status === 403);
    ok('…in Words with Family\'s lobbies', (await elsewhere.post('/crisscross/games', { seats: 2 })).status === 403);
    const lobby = (await Kim.post('/crisscross/games', { seats: 2 })).data;
    ok('someone else can make a Words with Family lobby', !!lobby.id, JSON.stringify(lobby).slice(0, 160));
    const code = lobby.game && (lobby.game.code || lobby.game.lobby);
    if (code) ok('…which the waiting player can\'t join', (await elsewhere.post(`/crisscross/lobby/${code}/join`)).status === 403);
    const card = (await elsewhere.call('/removals/news')).data.removals.find(n => n.id === asked.data.id);
    ok('"Away or not playing" has no reason on the card', !!card && card.asked === true && card.why === '');
    const w = (await admin.call('/removals/admin/bans')).data.waiting.find(x => x.id === asked.data.id);
    ok('the admin says no', (await admin.post(`/removals/admin/bans/${w.ban}/decide`, { ban: false })).status === 200);
    ok('the player can join lobbies again', (await elsewhere.post(`/trivia/rooms/${room.code}/join`, { name: 'x' })).status < 300);
    const news = (await elsewhere.call('/removals/news')).data;
    ok('…and is told the admin decided not to', news.answers.length === 1 && news.answers[0].banned === false && news.over.length === 0);
    await elsewhere.post(`/removals/bans/${w.ban}/told`);
    const after = (await Sal.call('/removals/news')).data;
    ok('told once, on every device', after.answers.length === 0 && after.over.length === 0);
    ok('the host\'s list says the admin didn\'t ban', (await Dee.call('/removals/hosted')).data.removals.find(x => x.id === asked.data.id).answer.state === 'denied');
    ok('the log has the answer', (await admin.call('/removals/admin/log')).data.answers.some(a => a.ban === w.ban && a.banned === false));

    // The other lengths.
    for (const [length, how] of [['5m', 'for 5 minutes'], ['today', 'for the rest of today'], ['1w', 'for 1 week'], ['open', 'until the admin ends it']]) {
      s = (await Sal.post(`/trivia/rooms/${room.code}/join`, { name: 'x' })).data;
      const a = await remove(s, { ban: true });
      const ww = (await admin.call('/removals/admin/bans')).data.waiting.find(x => x.id === a.data.id);
      await admin.post(`/removals/admin/bans/${ww.ban}/decide`, { ban: true, length });
      const ans = (await Sal.call('/removals/news')).data.answers.find(x => x.id === ww.ban);
      const line = (await Sal.call('/removals/banned')).data.line;
      const want = { '5m': /for [45] more minutes\.$/, today: /(for \d+ more minutes|until tomorrow)\.$/, '1w': /until [A-Z][a-z]+ \d+\.$/, open: /until the admin ends it\.$/ }[length];
      ok(`a ban ${how} reads right to the player`, !!ans && ans.how === how && want.test(line), `${JSON.stringify(ans)} ${line}`);
      await Sal.post(`/removals/bans/${ww.ban}/told`);
      await admin.post(`/removals/admin/bans/${ww.ban}/end`);
      await Sal.post(`/removals/bans/${ww.ban}/told`, { over: true });
    }
  }

  return { pass, fail };
}

module.exports = { run, PNG };
