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
    { game: 'daredevil', title: 'Dare Devil', make: { name: 'Host', level: 'kids' }, players: s => s.players },
    { game: 'spinsolve', title: 'Spin & Solve', make: { name: 'Host', level: 'kids' }, players: s => s.seats },
    // The word games' lobbies have no chat, so the log is the removal's own line.
    // stale: what a removed player's page could still send.
    { game: 'rambler', title: 'Rambler', make: { name: 'Host' }, players: s => s.players, noChat: true,
      stale: [['settings', { size: 5 }], ['start', {}], ['words', { words: ['CAT'] }], ['ready', {}], ['next', {}], ['leave', {}]] },
    { game: 'scuffle', title: 'Shuffle Scuffle', make: { name: 'Host', settings: {} }, players: s => s.players, noChat: true,
      stale: [['settings', { settings: { rounds: 3 } }], ['start', {}], ['word', { word: 'cat' }], ['done', {}], ['next', {}], ['leave', {}]] }
  ];

  for (const K of KINDS) {
    console.log(`\n-- ${K.game}: removing a player, with a reason --`);
    const host = browser(), sam = browser(), jo = browser();
    const room = (await host.post(`/${K.game}/rooms`, K.make)).data;
    const mine = (await sam.post(`/${K.game}/rooms/${room.code}/join`, { name: 'Sam' })).data;
    const view = () => host.call(`/${K.game}/rooms/${room.code}?playerId=${room.playerId}&token=${room.token}`);
    ok('a guest joined', !!mine.playerId, JSON.stringify(mine).slice(0, 200));
    if (!K.noChat) await sam.post(`/${K.game}/rooms/${room.code}/chat`, { ...seat(mine), text: 'you all stink' });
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
    r = await ask({ post: host.post }, { playerId: room.playerId, token: mine.token }, why);
    ok('the host\'s seat with someone else\'s token is refused', r.status === 403);
    r = await host.post('/removals', { game: K.game, code: room.code, ...seat(room), seat: room.playerId, ...why });
    ok('the host can\'t remove themselves', r.status === 400 && r.data.error === 'Choose someone else in the game.', JSON.stringify(r.data));
    r = await host.post('/removals', { game: K.game, code: room.code, ...seat(room), seat: { id: mine.playerId }, ...why });
    ok('a seat that isn\'t text is nobody\'s', r.status === 400, JSON.stringify(r.data));
    ok('nobody was removed by any of those', K.players((await view()).data).some(p => p.id === mine.playerId));

    // (Only Chess adds a screenshot here: a guest's are counted by address too, three a day.)
    const shot = K.game === 'chess';
    r = await ask(host, room, { ...why, ...(shot ? { picture: PNG } : {}) });
    ok('the host removes a player with a reason, a note and a screenshot', r.status === 200 && r.data.id > 0, JSON.stringify(r.data));
    const id = r.data.id;
    const after = (await view()).data;
    ok('the player is out of the lobby', !K.players(after).some(p => p.id === mine.playerId));
    if (K.noChat) ok('everyone still in the lobby reads who was removed', !!after.notice && after.notice.text === 'Sam was removed.', JSON.stringify(after.notice));
    else ok('the lobby\'s chat says so', after.chat.some(m => m.system && m.text === 'Sam was removed.'));
    if (K.noChat) {
      const tried = [];
      for (const [path, more] of K.stale) tried.push([path, (await sam.post(`/${K.game}/rooms/${room.code}/${path}`, { ...seat(mine), ...more })).status]);
      const q = `playerId=${mine.playerId}&token=${mine.token}`;
      tried.push(['the room', (await sam.call(`/${K.game}/rooms/${room.code}?${q}`)).status], ['live updates', (await sam.call(`/${K.game}/rooms/${room.code}/events?${q}`)).status]);
      ok('their seat stops working, for everything', tried.every(t => t[1] === 403), JSON.stringify(tried));
      ok('…and changed nothing', JSON.stringify((await view()).data.settings) === JSON.stringify(after.settings) && K.players((await view()).data).length === 1);
    } else ok('their seat stops working', (await sam.post(`/${K.game}/rooms/${room.code}/chat`, { ...seat(mine), text: 'hello?' })).status === 403);

    r = await ask(host, room, why);
    ok('removing someone who already left says so', r.status === 400 && r.data.error === 'That player already left.', JSON.stringify(r.data));

    const news = (await sam.call('/removals/news')).data.removals;
    const card = news.find(n => n.id === id);
    ok('the removed player is told who, where and why', !!card && card.host === 'Host' && card.lobby === K.title && card.why === 'for swearing' && card.picture === shot,
      JSON.stringify(news));
    ok('…and never the note', !JSON.stringify(news).includes('kept swearing'));
    ok('…and whether the lobby had a chat', !!card && card.hasChat === !K.noChat);
    const log = (await sam.call(`/removals/${id}/chat`)).data;
    ok('they can open the chat log, with times', Array.isArray(log.lines) && (K.noChat ? log.lines.length === 1 && log.lines[0].at > 0 : log.lines.some(m => m.name === 'Sam' && m.text === 'you all stink' && m.at > 0)), JSON.stringify(log).slice(0, 300));
    const last = log.lines[log.lines.length - 1];
    ok('the log ends with the removal', last.system && last.text === 'Host removed Sam for swearing.', JSON.stringify(last));
    const pic = await sam.call(`/removals/${id}/picture`, { raw: true });
    ok(shot ? 'they can open the screenshot' : 'there\'s no screenshot to open', shot ? pic.status === 200 && pic.type === 'image/png' && pic.bytes.length > 50 : pic.status === 404);
    ok('someone else can\'t open the chat log', (await jo.call(`/removals/${id}/chat`)).status === 404);
    ok('…or the screenshot', (await jo.call(`/removals/${id}/picture`, { raw: true })).status === 404);
    ok('…and has no news', (await jo.call('/removals/news')).data.removals.length === 0);
    const picOk = shot ? 200 : 404;
    ok('the host can open both', (await host.call(`/removals/${id}/chat`)).status === 200 && (await host.call(`/removals/${id}/picture`, { raw: true })).status === picOk);
    ok('the admin can open both', (await browser(ADMIN).call(`/removals/${id}/chat`)).status === 200 && (await browser(ADMIN).call(`/removals/${id}/picture`, { raw: true })).status === picOk);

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

  console.log('\n-- the word games: a profile is removed, asked about, and a game that has started --');
  for (const [game, title, make] of [['rambler', 'Rambler', { name: 'x' }], ['scuffle', 'Shuffle Scuffle', { name: 'x', settings: {} }]]) {
    const Dee = await person(`Word Dee ${game}`), Sal = await person(`Word Sal ${game}`);
    const room = (await Dee.post(`/${game}/rooms`, make)).data;
    const sit = async () => (await Sal.post(`/${game}/rooms/${room.code}/join`, { name: 'Sal' })).data;
    const remove = (s, extra = {}) => Dee.post('/removals', { game, code: room.code, ...seat(room), seat: s.playerId, reason: 'away', note: 'never answers', ...extra });
    const first = await sit();
    const r = await remove(first);
    ok(`${game}: a signed-in host removes a signed-in player`, r.status === 200, JSON.stringify([room, first, r.data]).slice(0, 300));
    const news = (await browser(Sal.headers0).call('/removals/news')).data.removals.find(n => n.id === r.data.id);
    ok(`${game}: the player is told on any device they're signed in on`, !!news && news.lobby === title && news.why === 'because you were away or not playing', JSON.stringify(news));
    const guestThere = browser();
    for (const [k, v] of Sal.jar) guestThere.jar.set(k, v);
    ok(`${game}: a guest on that person's device isn't shown it`, !(await guestThere.call('/removals/news')).data.removals.length);
    ok(`${game}: the host finds it on their list from another device`, (await browser(Dee.headers0).call('/removals/hosted')).data.removals.some(x => x.id === r.data.id && x.lobby === title));
    const second = await sit();
    const before = (await Dee.post('/removals/before', { game, code: room.code, ...seat(room), seat: second.playerId })).data;
    ok(`${game}: the second time, the host is reminded and can ask for a ban`, !!before.again && before.canAskBan === true, JSON.stringify(before));
    // Remove Player is the lobby's: once the game starts, the arcade says so, and nobody goes anywhere.
    const started = await Dee.post(`/${game}/rooms/${room.code}/start`, seat(room));
    const late = await remove(second);
    ok(`${game}: once the game has started, nobody is removed`, started.status === 200 && late.status === 409 && late.data.error === 'The game has already started.', JSON.stringify([started.status, late.data]));
    ok(`${game}: …and the player still has their seat`, (await Sal.call(`/${game}/rooms/${room.code}?playerId=${second.playerId}&token=${second.token}`)).status === 200);
    for (const [who, s] of [[Sal, second], [Dee, room]]) await who.post(`/${game}/rooms/${room.code}/leave`, seat(s));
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
    ok('"Making room for someone" says so on the card', !!card && card.why === 'to make room for someone' && card.picture === false);
    const log = (await salElsewhere.call(`/removals/${r.data.id}/chat`)).data;
    ok('…and in the log\'s last line', log.lines[log.lines.length - 1].text === 'Rem Dee removed Rem Sal to make room for someone.');
    // Away or not playing reads one way to the player and another about them; Other stops at the lobby.
    for (const [reason, you, them, extra] of [['away', 'because you were away or not playing', 'because they were away or not playing', {}], ['other', '', '', { other: 'left twice' }]]) {
      const again = (await Sal.post(`/chess/rooms/${room.code}/join`, { name: 'x' })).data;
      const rr = await Dee.post('/removals', { game: 'chess', code: room.code, ...seat(room), seat: again.playerId, reason, note: 'n', ...extra });
      const c2 = (await Sal.call('/removals/news')).data.removals.find(n => n.id === rr.data.id);
      const l2 = (await Sal.call(`/removals/${rr.data.id}/chat`)).data.lines;
      ok(`"${reason}" reads right to the player and in the log`, !!c2 && c2.why === you && l2[l2.length - 1].text === `Rem Dee removed Rem Sal${them ? ' ' + them : ''}.`, JSON.stringify([c2, l2[l2.length - 1]]));
      ok(`…and on the host's list`, (await Dee.call('/removals/hosted')).data.removals.find(x => x.id === rr.data.id).why === them);
    }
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
      scuffle: { name: 'O', settings: {} }, rambler: { name: 'O' }, spinsolve: { name: 'O', level: 'kids' }
    };
    for (const [game, make] of Object.entries(makes)) {
      // (Late in the whole suite one address may have used up a game's share of new lobbies; the refusal
      // comes before any of that, so it's checked either way.)
      const made = await other.post(`/${game}/rooms`, make);
      const code = made.status < 300 ? made.data.code || (made.data.room && made.data.room.code) : null;
      ok(`${game}: someone else can host a lobby`, !!code || made.status === 429, JSON.stringify(made.data).slice(0, 160));
      const j = await sam.post(`/${game}/rooms/${code || 'ZZZZ'}/join`, { name: 'Sam' });
      ok(`${game}: the waiting player can't join a lobby`, j.status === 429 || (j.status === 403 && j.data.error === waitLine), JSON.stringify(j.data).slice(0, 160));
      // The same addresses spelled another way (a slash on the end, a capital letter) are the same lobby routes.
      const Game = game[0].toUpperCase() + game.slice(1);
      // (A game that has had its share of new lobbies from this address answers 429 first, which lets nobody in either.)
      const kept = v => v.status === 429 || (v.status === 403 && v.data.error === waitLine);
      for (const p of [`/${game}/rooms/`, `/${Game}/ROOMS`]) {
        const v = await sam.post(p, make);
        ok(`${game}: …or host one at ${p}`, kept(v), `${v.status} ${JSON.stringify(v.data).slice(0, 120)}`);
      }
      for (const p of [`/${Game}/Rooms/${code || 'ZZZZ'}/JOIN/`]) {
        const v = await sam.post(p, { name: 'Sam' });
        ok(`${game}: …or join at ${p}`, kept(v), `${v.status} ${JSON.stringify(v.data).slice(0, 120)}`);
      }
      const h = await sam.post(`/${game}/rooms`, make);
      ok(`${game}: …or host one`, h.status === 429 || (h.status === 403 && h.data.error === waitLine));
      if (code) { const by = await bystander.post(`/${game}/rooms/${code}/join`, { name: 'By' }); ok(`${game}: someone on another device still can`, by.status < 300 || by.status === 429, JSON.stringify(by.data).slice(0, 120)); }
    }
    // The admin is never kept out, even on a device whose guest is.
    const adminHere = browser(ADMIN);
    for (const [k, v] of sam.jar) adminHere.jar.set(k, v);
    ok('the admin on that same device still gets in', (await adminHere.post('/daredevil/rooms', { name: 'Admin', level: 'kids' })).status === 201 && (await adminHere.call('/removals/banned')).data.banned === false);
    // Someone signed in on the guest's device isn't the guest.
    const Vic = await person('Ban Vic');
    for (const [k, v] of sam.jar) Vic.jar.set(k, v);
    ok('a profile signed in on a banned guest\'s device isn\'t banned', (await Vic.call('/removals/banned')).data.banned === false && (await Vic.post('/daredevil/rooms', { name: 'x', level: 'kids' })).status === 201);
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
    ok('ending it early is a line in the log', (await admin.call('/removals/admin/log')).data.answers.some(a => a.ban === w.ban && a.ended === true && a.player === 'Sam'));
    ok('…and on the host\'s list', (await Dee.call('/removals/hosted')).data.removals.find(x => x.id === asked.data.id).answer.early === true);
    // One ask a day about one player, whatever the answer was.
    seatSam = await again(Dee, null, room, sam, 'Sam');
    const b2 = (await before(Dee, room, seatSam)).data;
    ok('the host isn\'t offered a second ask the same day, and is told why', !!b2.again && b2.canAskBan === false && b2.already === null && b2.asked === 'you', JSON.stringify(b2));
    const second = await remove(Dee, room, seatSam, { ban: true });
    ok('…and the arcade refuses one', second.status === 403 && second.data.error === 'You already asked the admin about this player today.', JSON.stringify(second.data));
    ok('…with nobody removed or kept out by it', (await before(Dee, room, seatSam)).status === 200 && (await sam.call('/removals/banned')).data.banned === false);
    ok('a plain removal still goes through', (await remove(Dee, room, seatSam)).status === 200);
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
    const room = (await Dee.post('/partdeux/rooms', { name: 'x', level: 'kids' })).data;
    const remove = (target, extra = {}) => Dee.post('/removals', { game: 'partdeux', code: room.code, ...seat(room), seat: target.playerId, reason: 'away', note: 'never answers', ...extra });
    let s = (await Sal.post(`/partdeux/rooms/${room.code}/join`, { name: 'x' })).data;
    // Two Spin & Solve games Sal is in: one they left, one they're still in.
    const spin = async leaves => {
      const r = (await Kim.post('/spinsolve/rooms', { level: 'kids' })).data;
      const p = (await Sal.post(`/spinsolve/rooms/${r.code}/join`, {})).data;
      await Sal.post(`/spinsolve/rooms/${r.code}/ready`, { ...seat(p), ready: true });
      await Kim.post(`/spinsolve/rooms/${r.code}/start`, seat(r));
      if (leaves) await Sal.post(`/spinsolve/rooms/${r.code}/leave`, seat(p));
      return r.code;
    };
    const leftGame = await spin(true), inGame = await spin(false);
    await remove(s);
    s = (await Sal.post(`/partdeux/rooms/${room.code}/join`, { name: 'x' })).data;
    const asked = await remove(s, { ban: true });
    const backIn = await Sal.post(`/spinsolve/rooms/${leftGame}/seat`);
    ok('coming back to a Spin & Solve game they left is refused', backIn.status === 403 && backIn.data.error === 'You\'re banned from every lobby until the admin reviews the ban.', JSON.stringify(backIn.data));
    ok('…and a game they never left still opens', (await Sal.post(`/spinsolve/rooms/${inGame}/seat`)).status === 200);
    ok('a signed-in player is kept out too', asked.data.asked === true);
    // The same person on a device that has never been here: the ban follows the profile.
    const elsewhere = browser(Sal.headers0);
    ok('…on any device they sign in on', (await elsewhere.post(`/partdeux/rooms/${room.code}/join`, { name: 'x' })).status === 403);
    ok('…in Words with Family\'s lobbies', (await elsewhere.post('/crisscross/games', { seats: 2 })).status === 403);
    for (const p of ['/crisscross/games/', '/Crisscross/Games', '/CRISSCROSS/GAMES']) {
      ok(`…spelled ${p} too`, (await elsewhere.post(p, { seats: 2 })).status === 403);
    }
    // Someone signed out on that person's device is a guest, not them. (What signing out does is in bans.test.js.)
    const guestThere = browser();
    for (const [k, v] of Sal.jar) guestThere.jar.set(k, v);
    ok('…and isn\'t shown that person\'s card', (await guestThere.call('/removals/news')).data.removals.length === 0);
    const lobby = (await Kim.post('/crisscross/games', { seats: 2 })).data;
    ok('someone else can make a Words with Family lobby', !!lobby.id, JSON.stringify(lobby).slice(0, 160));
    const code = lobby.game && (lobby.game.code || lobby.game.lobby);
    if (code) ok('…which the waiting player can\'t join', (await elsewhere.post(`/crisscross/lobby/${code}/join`)).status === 403);
    const card = (await elsewhere.call('/removals/news')).data.removals.find(n => n.id === asked.data.id);
    ok('"Away or not playing" reads right on the card', !!card && card.asked === true && card.why === 'because you were away or not playing');
    const w = (await admin.call('/removals/admin/bans')).data.waiting.find(x => x.id === asked.data.id);
    ok('the ban carries who, where and why itself', w.host === 'Ban Host' && w.lobby === 'Uh-Oh: Part Deux' && w.label === 'Away or not playing');
    ok('the admin says no', (await admin.post(`/removals/admin/bans/${w.ban}/decide`, { ban: false })).status === 200);
    // "Don't ban" isn't an invitation to ask again.
    s = (await Sal.post(`/partdeux/rooms/${room.code}/join`, { name: 'x' })).data;
    for (let i = 0; i < 3; i++) {
      const more = await remove(s, { ban: true });
      ok(`after a no, asking again the same day is refused (${i + 1})`, more.status === 403 && (await Sal.call('/removals/banned')).data.banned === false, JSON.stringify(more.data));
    }
    ok('the player can join lobbies again', (await elsewhere.post(`/partdeux/rooms/${room.code}/join`, { name: 'x' })).status < 300);
    ok('…and come back to the game they left', (await Sal.post(`/spinsolve/rooms/${leftGame}/seat`)).status === 200);
    for (const ref of [leftGame, inGame]) for (const who of [Sal, Kim]) await who.post('/continue/leave', { game: 'spinsolve', ref });
    const news = (await elsewhere.call('/removals/news')).data;
    ok('…and is told the admin decided not to', news.answers.length === 1 && news.answers[0].banned === false && news.over.length === 0);
    await elsewhere.post(`/removals/bans/${w.ban}/told`);
    const after = (await Sal.call('/removals/news')).data;
    ok('told once, on every device', after.answers.length === 0 && after.over.length === 0);
    ok('the host\'s list says the admin didn\'t ban', (await Dee.call('/removals/hosted')).data.removals.find(x => x.id === asked.data.id).answer.state === 'denied');
    ok('the log has the answer', (await admin.call('/removals/admin/log')).data.answers.some(a => a.ban === w.ban && a.banned === false));

    // The other lengths, each with a player of their own (a host asks once a day about one player).
    for (const [length, how] of [['5m', 'for 5 minutes'], ['today', 'for the rest of today'], ['1w', 'for 1 week'], ['open', 'until the admin ends it']]) {
      const p = browser();
      const sit = async () => (await p.post(`/partdeux/rooms/${room.code}/join`, { name: `P${length}` })).data;
      await remove(await sit(), { reason: 'other', other: 'kept leaving' });
      const a = await remove(await sit(), { ban: true, reason: 'other', other: 'kept leaving' });
      const ww = (await admin.call('/removals/admin/bans')).data.waiting.find(x => x.id === a.data.id);
      if (!ww) { ok(`a ban ${how} is waiting for the admin`, false, JSON.stringify(a.data)); continue; }
      await admin.post(`/removals/admin/bans/${ww.ban}/decide`, { ban: true, length });
      const ans = (await p.call('/removals/news')).data.answers.find(x => x.id === ww.ban);
      const line = (await p.call('/removals/banned')).data.line;
      const want = { '5m': /for [45] more minutes\.$/, today: /(for \d+ more minutes?|until midnight)\.$/, '1w': /until [A-Z][a-z]+ \d+\.$/, open: /until the admin ends it\.$/ }[length];
      const said = { '5m': 'for 5 minutes', today: 'until midnight', '1w': 'for 1 week', open: 'until the admin ends it' }[length];
      ok(`…and so does the card (${length})`, !!ans && ans.line === `The admin banned you from every lobby ${said}.`, ans && ans.line);
      ok(`a ban ${how} reads right to the player`, !!ans && ans.how === how && ans.why === '' && want.test(line), `${JSON.stringify(ans)} ${line}`);
      const act = (await admin.call('/removals/admin/bans')).data.active.find(x => x.ban === ww.ban);
      ok(`…and the admin's table keeps what the host typed for Other (${length})`, !!act && act.reason === 'other' && act.other === 'kept leaving' && act.host === 'Ban Host');
      await admin.post(`/removals/admin/bans/${ww.ban}/end`);
    }

    // The wait ends by itself after 24 hours.
    const late = async label => {
      const p = browser();
      const sit = async () => (await p.post(`/partdeux/rooms/${room.code}/join`, { name: label })).data;
      await remove(await sit());
      const a = await remove(await sit(), { ban: true });
      const ww = (await admin.call('/removals/admin/bans')).data.waiting.find(x => x.id === a.data.id);
      return { p, sit, ban: ww.ban, id: a.data.id };
    };
    const waitingOf = async id => (await admin.call('/removals/admin/bans')).data.waiting.find(x => x.id === id);
    {
      const L = await late('Late1');
      ok('a waiting player is kept out', (await L.p.call('/removals/banned')).data.banned === true && (await L.sit().catch(() => ({}))).playerId === undefined);
      ok('…and has no news yet', (await L.p.call('/removals/news')).data.over.length === 0);
      await L.p.post(`/removals/bans/${L.ban}/told`, { over: true });
      ok('…and can\'t mark the wait as over themselves', (await L.p.call('/removals/banned')).data.banned === true);
      await admin.post(`/removals/test/age/${L.ban}`);
      ok('after 24 hours the player isn\'t kept out', (await L.p.call('/removals/banned')).data.banned === false && !!(await L.sit()).playerId);
      let news = (await L.p.call('/removals/news')).data;
      ok('…and is told they can join lobbies again', news.over.length === 1 && news.over[0].id === L.ban && news.answers.length === 0, JSON.stringify(news));
      await L.p.post(`/removals/bans/${L.ban}/told`, { over: true });
      ok('…once', (await L.p.call('/removals/news')).data.over.length === 0);
      const w1 = await waitingOf(L.id);
      ok('the request is still on the admin\'s page, marked as past its wait', !!w1 && w1.lapsed === true);
      ok('the host\'s list still says the admin hasn\'t answered', (await Dee.call('/removals/hosted')).data.removals.find(x => x.id === L.id).answer.state === 'waiting');
      // A ban given late starts at that moment, and the player is told.
      const t0 = Date.now();
      ok('the admin bans late', (await admin.post(`/removals/admin/bans/${L.ban}/decide`, { ban: true, length: '1h' })).status === 200);
      const line = (await L.p.call('/removals/banned')).data.line || '';
      ok('the ban runs from the answer, not from the ask', /for (60|59) more minutes\.$/.test(line) && Date.now() - t0 < 60000, line);
      news = (await L.p.call('/removals/news')).data;
      ok('the player is told about the ban', news.answers.length === 1 && news.answers[0].banned === true && news.over.length === 0, JSON.stringify(news));
      await admin.post(`/removals/admin/bans/${L.ban}/end`);
    }
    {
      // A late "Don't ban", after the player was already told they can join again: nothing more is shown.
      const L = await late('Late2');
      await admin.post(`/removals/test/age/${L.ban}`);
      await L.p.call('/removals/news');
      await L.p.post(`/removals/bans/${L.ban}/told`, { over: true });
      ok('the admin says no late', (await admin.post(`/removals/admin/bans/${L.ban}/decide`, { ban: false })).status === 200);
      const news = (await L.p.call('/removals/news')).data;
      ok('the player, already told they can join again, is shown nothing more', news.answers.length === 0 && news.over.length === 0, JSON.stringify(news));
      ok('…and can join', (await L.p.call('/removals/banned')).data.banned === false);
      ok('the host\'s list has the answer', (await Dee.call('/removals/hosted')).data.removals.find(x => x.id === L.id).answer.state === 'denied');
    }
    {
      // A late "Don't ban" before the player looked: one card, the admin's answer.
      const L = await late('Late3');
      await admin.post(`/removals/test/age/${L.ban}`);
      await admin.post(`/removals/admin/bans/${L.ban}/decide`, { ban: false });
      const news = (await L.p.call('/removals/news')).data;
      ok('a player who hadn\'t looked yet gets the admin\'s answer, and only that', news.answers.length === 1 && news.answers[0].banned === false && news.over.length === 0, JSON.stringify(news));
    }

    {
      // After a wait ended by itself, a new ask about that player takes the same request up again.
      const L = await late('Late4');
      await admin.post(`/removals/test/age/${L.ban}`);
      const Three = await person('Ban Three');
      const roomC = (await Three.post('/trivia/rooms', { name: 'x', settings: {} })).data;
      const sitC = async () => (await L.p.post(`/trivia/rooms/${roomC.code}/join`, { name: 'Late4' })).data;
      const removeC = (t, extra = {}) => Three.post('/removals', { game: 'trivia', code: roomC.code, ...seat(roomC), seat: t.playerId, ...why, ...extra });
      await removeC(await sitC());
      const again = await removeC(await sitC(), { ban: true });
      ok('a second host asks about a player whose wait ended', again.status === 200 && again.data.asked === true, JSON.stringify(again.data));
      const rows = (await admin.call('/removals/admin/bans')).data.waiting.filter(x => x.player === 'Late4');
      ok('…and the admin has one request for that player, the new one', rows.length === 1 && rows[0].ban === L.ban && rows[0].id === again.data.id && rows[0].host === 'Ban Three' && rows[0].lapsed === false, JSON.stringify(rows));
      ok('…with the player kept out again', (await L.p.call('/removals/banned')).data.banned === true);
      await admin.post(`/removals/admin/bans/${L.ban}/decide`, { ban: false });
    }

    // A second host, with a player who is already waiting on the admin: no second ask on top.
    const Two = await person('Ban Two');
    const pal = browser();
    const roomB = (await Two.post('/trivia/rooms', { name: 'x', settings: {} })).data;
    // In the middle of a Spin & Solve game when the ban is asked for, which a ban leaves alone. (A lobby, it takes them out of.)
    const spinB = (await Two.post('/spinsolve/rooms', { level: 'kids' })).data;
    const sitB = async () => (await pal.post(`/spinsolve/rooms/${spinB.code}/join`, { name: 'Pal' })).data;
    const removeB = (t, extra = {}) => Two.post('/removals', { game: 'spinsolve', code: spinB.code, ...seat(spinB), seat: t.playerId, ...why, ...extra });
    await removeB(await sitB());
    const inB = await sitB();
    await pal.post(`/spinsolve/rooms/${spinB.code}/ready`, { ...seat(inB), ready: true });
    await Two.post(`/spinsolve/rooms/${spinB.code}/start`, seat(spinB));
    const sitA = async () => (await pal.post(`/partdeux/rooms/${room.code}/join`, { name: 'Pal' })).data;
    await remove(await sitA());
    ok('the first host asks', (await remove(await sitA(), { ban: true })).data.asked === true);
    const bB = (await Two.post('/removals/before', { game: 'spinsolve', code: spinB.code, ...seat(spinB), seat: inB.playerId })).data;
    ok('the second host is told the player is already waiting', bB.canAskBan === false && bB.already === 'waiting', JSON.stringify(bB));
    const onTop = await removeB(inB, { ban: true });
    ok('…and an ask on top is refused: the admin is asked once a day about one player', onTop.status === 403 && onTop.data.error === 'Another host already asked the admin about this player today.', JSON.stringify(onTop.data));
    ok('…while the second host can still remove the player', (await removeB(inB)).status === 200);
    // The same after the admin said no: Sal was asked about by the first host today, and refused.
    const salB1 = (await Sal.post(`/trivia/rooms/${roomB.code}/join`, { name: 'x' })).data;
    await Two.post('/removals', { game: 'trivia', code: roomB.code, ...seat(roomB), seat: salB1.playerId, ...why });
    const salB2 = (await Sal.post(`/trivia/rooms/${roomB.code}/join`, { name: 'x' })).data;
    const bSal = (await Two.post('/removals/before', { game: 'trivia', code: roomB.code, ...seat(roomB), seat: salB2.playerId })).data;
    ok('after a "Don\'t ban", another host isn\'t offered an ask about that player today', !!bSal.again && bSal.canAskBan === false && bSal.asked === 'other' && bSal.already === null, JSON.stringify(bSal));
    const salAsk = await Two.post('/removals', { game: 'trivia', code: roomB.code, ...seat(roomB), seat: salB2.playerId, ...why, ban: true });
    ok('…and the arcade refuses one', salAsk.status === 403 && salAsk.data.error === 'Another host already asked the admin about this player today.', JSON.stringify(salAsk.data));
    ok('…with the player not kept out', (await Sal.call('/removals/banned')).data.banned === false);
    ok('…and still removable', (await Two.post('/removals', { game: 'trivia', code: roomB.code, ...seat(roomB), seat: salB2.playerId, ...why })).status === 200);
    ok('…so one ban is waiting for that player, not two', (await admin.call('/removals/admin/bans')).data.waiting.filter(x => x.player === 'Pal').length === 1);
  }

  console.log('\n-- removals: a device\'s key, shared devices, and screenshots --');
  {
    const host = browser(), sam = browser();
    const room = (await host.post('/daredevil/rooms', { name: 'Host', level: 'kids' })).data;
    const join = async () => (await sam.post(`/daredevil/rooms/${room.code}/join`, { name: 'Sam' })).data;
    const remove = (s, extra = {}) => host.post('/removals', { game: 'daredevil', code: room.code, ...seat(room), seat: s.playerId, ...why, ...extra });
    let s = await join();
    const first = await remove(s);
    ok('a guest is removed', first.status === 200);
    const cookie = sam.jar.get('arcade_seat') || '';
    ok('the device\'s key is signed', /^[a-f0-9]{32}\.[A-Za-z0-9_-]{43}$/.test(cookie), cookie);
    // Somebody who learned the key but not its signature is nobody.
    for (const [label, forged] of [['no signature', cookie.split('.')[0]], ['a wrong signature', cookie.split('.')[0] + '.' + 'A'.repeat(43)], ['a signature for another key', 'ab'.repeat(16) + '.' + cookie.split('.')[1]]]) {
      const thief = browser();
      thief.jar.set('arcade_seat', forged);
      ok(`a key with ${label} opens nothing`, (await thief.call(`/removals/${first.data.id}/chat`)).status === 404 && (await thief.call('/removals/news')).data.removals.length === 0);
    }
    ok('the real device still opens its own', (await sam.call(`/removals/${first.data.id}/chat`)).status === 200);

    // The lists never carry the pictures or the chat logs themselves.
    await remove(await join());
    const lists = [(await host.call('/removals/hosted')).data, (await sam.call('/removals/news')).data, (await browser(ADMIN).call('/removals/admin/log')).data];
    ok('a list says whether there\'s a screenshot, and never sends one', lists.every(l => l.removals.every(x => typeof x.picture === 'boolean' && !('chat' in x))) && JSON.stringify(lists).length < 200000);

    // Screenshots: five with one removal, 2 MB each, and a guest host adds 15 a day (by device and by address).
    const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const sized = kb => 'data:image/png;base64,' + Buffer.concat([SIG, Buffer.alloc(kb * 1024)]).toString('base64');
    const big = sized(1900), five = [PNG, PNG, PNG, PNG, PNG];
    s = await join();
    let r = await remove(s, { pictures: [...five, PNG] });
    ok('a sixth screenshot with one removal is refused', r.status === 400 && r.data.error === 'Up to 5 screenshots go with one removal.', JSON.stringify(r.data));
    r = await remove(s, { pictures: [sized(2100)] });
    ok('a screenshot over 2 MB is refused', r.status === 413 && r.data.error === 'That screenshot is too big to send. Try a smaller one.', JSON.stringify(r.data));
    r = await remove(s, { pictures: ['data:image/png;base64,aGVsbG8='] });
    ok('one that isn\'t a picture is refused', r.status === 400);
    r = await remove(s, { pictures: [big, PNG, PNG, PNG, PNG] });
    ok('five go with one removal, a 1.9 MB one from a guest among them', r.status === 200, JSON.stringify(r.data));
    const bigId = r.data.id;
    const got = (await sam.call('/removals/news')).data.removals.find(n => n.id === bigId);
    ok('the player\'s card lists all five, and no picture itself', !!got && got.picture === true && got.shots.length === 5 && got.shots.every(Number.isInteger), JSON.stringify(got));
    const opened = [];
    for (const shot of got.shots) opened.push(await sam.call(`/removals/${bigId}/picture/${shot}`, { raw: true }));
    ok('each one opens', opened.every(o => o.status === 200 && o.type === 'image/png') && opened[0].bytes.length > 1900 * 1024);
    ok('the old address still gives the first', (await sam.call(`/removals/${bigId}/picture`, { raw: true })).bytes.length === opened[0].bytes.length);
    ok('someone else can\'t open any', (await browser().call(`/removals/${bigId}/picture/${got.shots[2]}`, { raw: true })).status === 404);
    ok('a screenshot can\'t be opened through another removal', (await sam.call(`/removals/${first.data.id}/picture/${got.shots[0]}`, { raw: true })).status === 404);
    ok('ten more today go in', (await remove(await join(), { pictures: five })).status === 200 && (await remove(await join(), { pictures: [PNG, PNG, PNG, PNG] })).status === 200);
    s = await join();
    r = await remove(s, { pictures: [PNG] });
    ok('a sixteenth today is refused', r.status === 429 && r.data.error === 'That\'s the most screenshots you can add in a day. Take them off, then try again.', JSON.stringify(r.data));
    ok('…and the removal goes through without it', (await remove(s)).status === 200);
    // The seat's token sent with no cookie gets a new device key every time: the count is by address too.
    const fresh = [];
    for (let i = 0; i < 3; i++) {
      const again = await join();
      const bare = browser();   // no cookie at all
      fresh.push((await bare.post('/removals', { game: 'daredevil', code: room.code, ...seat(room), seat: again.playerId, ...why, pictures: [PNG] })).status);
      await remove(again);
    }
    ok('a guest host can\'t get more by leaving the cookie off', fresh.every(st => st === 429), fresh.join());
    const otherGuest = browser();
    const room3 = (await otherGuest.post('/daredevil/rooms', { name: 'Other', level: 'kids' })).data;
    const seat3 = (await sam.post(`/daredevil/rooms/${room3.code}/join`, { name: 'Sam' })).data;
    ok('…or by being another guest at the same address', (await otherGuest.post('/removals', { game: 'daredevil', code: room3.code, ...seat(room3), seat: seat3.playerId, ...why, pictures: [PNG] })).status === 429);
    const meGuest = (await host.call('/removals/me')).data;
    ok('the page is told the allowance: 2 MB each, five with one removal', meGuest.pictureMax === 2 * 1024 * 1024 && meGuest.picturesEach === 5);

    const Pat = await person('Rem Pat'), Lee = await person('Rem Lee');
    const room2 = (await Pat.post('/daredevil/rooms', { name: 'x', level: 'kids' })).data;
    const seat2 = (await Lee.post(`/daredevil/rooms/${room2.code}/join`, { name: 'x' })).data;
    ok('a signed-in host is told the same allowance', (await Pat.call('/removals/me')).data.pictureMax === 2 * 1024 * 1024);
    const done = await Pat.post('/removals', { game: 'daredevil', code: room2.code, ...seat(room2), seat: seat2.playerId, ...why, picture: big });
    ok('a signed-in host\'s screenshots count by themselves, not with the address\'s guests (and a page from before still sends one)', done.status === 200, JSON.stringify(done.data));
    // A lobby made while signed in, then its host seat used with no sign-in and no cookie at all: the request
    // counts as a guest's, and the screenshots still count against someone (the seat's profile, and the address).
    const stored = [];
    for (let i = 0; i < 4; i++) {
      const again = (await Lee.post(`/daredevil/rooms/${room2.code}/join`, { name: 'x' })).data;
      const bare = browser();
      const sent = await bare.post('/removals', { game: 'daredevil', code: room2.code, ...seat(room2), seat: again.playerId, ...why, pictures: [PNG, PNG, PNG, PNG, PNG] });
      stored.push(sent.status);
      if (sent.status !== 200) await Pat.post('/removals', { game: 'daredevil', code: room2.code, ...seat(room2), seat: again.playerId, ...why });
    }
    const patShots = (await Pat.call('/removals/hosted')).data.removals.reduce((n, x) => n + x.shots.length, 0);
    ok('a signed-in host\'s seat used with no sign-in doesn\'t get past the day\'s limit', stored.filter(st => st === 200).length * 5 + 1 <= 15 && patShots <= 15, `${stored.join()} ${patShots}`);

    // A shared device: someone signed out on the same device isn't the profile that was removed, or the one that hosted.
    const visitor = browser(), visitor2 = browser();
    for (const [k, v] of Lee.jar) visitor.jar.set(k, v);
    for (const [k, v] of Pat.jar) visitor2.jar.set(k, v);
    ok('the player\'s device, signed out, can\'t open the player\'s record', (await visitor.call(`/removals/${done.data.id}/chat`)).status === 404 && (await visitor.call(`/removals/${done.data.id}/picture`, { raw: true })).status === 404);
    ok('…and isn\'t shown their card', (await visitor.call('/removals/news')).data.removals.length === 0);
    ok('the host\'s device, signed out, doesn\'t list the host\'s removals', (await visitor2.call('/removals/hosted')).data.removals.length === 0 && (await visitor2.call(`/removals/${done.data.id}/chat`)).status === 404);
    ok('the profiles themselves still can', (await Lee.call(`/removals/${done.data.id}/chat`)).status === 200 && (await Pat.call('/removals/hosted')).data.removals.some(x => x.id === done.data.id));

    // A ban request whose removal the cleanout will delete: the request has to keep working.
    const seatLee = (await Lee.post(`/daredevil/rooms/${room2.code}/join`, { name: 'x' })).data;
    const askLee = await Pat.post('/removals', { game: 'daredevil', code: room2.code, ...seat(room2), seat: seatLee.playerId, ...why, ban: true });
    ok('a host asks for a ban, to be there during the cleanout', askLee.status === 200 && askLee.data.asked === true, JSON.stringify(askLee.data));

    // ---- the admin's cleanout ----
    const admin = browser(ADMIN);
    let log = (await admin.call('/removals/admin/log')).data;
    ok('the admin is told how much room screenshots take', log.space.used > 3800 * 1024 && log.space.max === 200 * 1024 * 1024 && log.picturesFull === false, JSON.stringify(log.space));
    const kept = log.removals.length;
    const shots = log.removals.find(x => x.id === bigId).shots;
    const routes = [`/removals/admin/${bigId}/pictures/${shots[0]}/delete`, `/removals/admin/${bigId}/delete`, '/removals/admin/pictures/delete-all', '/removals/admin/delete-all'];
    for (const who of [host, sam, Pat, browser()]) {
      const tries = [];
      for (const path of routes) tries.push((await who.post(path)).status);
      ok('nobody but the admin can delete anything', tries.every(st => st === 401 || st === 403), tries.join());
    }
    ok('…and nothing went', (await admin.call('/removals/admin/log')).data.removals.length === kept && (await sam.call(`/removals/${bigId}/picture/${shots[0]}`, { raw: true })).status === 200);

    ok('the admin deletes one screenshot', (await admin.post(routes[0])).status === 200);
    log = (await admin.call('/removals/admin/log')).data;
    ok('…and the removal stays, with the other four', log.removals.length === kept && log.removals.find(x => x.id === bigId).shots.length === 4 && log.space.used < 1900 * 1024 * 2);
    const goneShot = await sam.call(`/removals/${bigId}/picture/${shots[0]}`);
    ok('the player gets a plain line for the one that\'s gone', goneShot.status === 404 && goneShot.data.error === 'That screenshot no longer exists.', JSON.stringify(goneShot.data));
    ok('…and still opens the rest and the chat log', (await sam.call(`/removals/${bigId}/picture/${shots[1]}`, { raw: true })).status === 200 && (await sam.call(`/removals/${bigId}/chat`)).status === 200);
    ok('deleting it twice says it\'s gone', (await admin.post(routes[0])).status === 404);

    ok('the admin deletes one removal', (await admin.post(`/removals/admin/${done.data.id}/delete`)).status === 200);
    ok('…which leaves the host\'s list', !(await Pat.call('/removals/hosted')).data.removals.some(x => x.id === done.data.id));
    const goneChat = await Lee.call(`/removals/${done.data.id}/chat`);
    ok('…and the player can\'t open it anymore, and is told so plainly', goneChat.status === 404 && goneChat.data.error === 'This removal no longer exists.' && (await Lee.call(`/removals/${done.data.id}/picture`, { raw: true })).status === 404, JSON.stringify(goneChat.data));
    ok('…with its screenshots gone too', (await admin.call('/removals/admin/log')).data.removals.length === kept - 1);

    ok('the admin deletes all screenshots', (await admin.post('/removals/admin/pictures/delete-all')).status === 200);
    log = (await admin.call('/removals/admin/log')).data;
    ok('…and every removal stays in the log, without them', log.removals.length === kept - 1 && log.removals.every(x => x.shots.length === 0 && x.picture === false) && log.space.used === 0);
    ok('…with the chat logs still there', (await sam.call(`/removals/${bigId}/chat`)).status === 200 && (await sam.call(`/removals/${bigId}/picture`, { raw: true })).status === 404);

    // Deleting the removal a waiting request came from: the request keeps working, and says who, where and why itself.
    ok('the admin deletes the removal a ban request came from', (await admin.post(`/removals/admin/${askLee.data.id}/delete`)).status === 200);
    let waits = (await admin.call('/removals/admin/bans')).data.waiting.filter(x => x.player === 'Rem Lee');
    ok('…and the request still waits, with its host, lobby and reason, and no note or screenshots', waits.length === 1 && waits[0].gone === true && waits[0].host === 'Rem Pat' && waits[0].lobby === 'Dare Devil' &&
      waits[0].label === 'Swearing' && waits[0].note === '' && waits[0].shots.length === 0, JSON.stringify(waits));
    ok('…with the player still kept out', (await Lee.call('/removals/banned')).data.banned === true);
    let patRow = (await Pat.call('/removals/hosted')).data.removals.find(x => x.ban === waits[0].ban);
    ok('the host\'s list keeps a line for it, from the ban itself', !!patRow && patRow.gone === true && patRow.id === null && patRow.player === 'Rem Lee' && patRow.lobby === 'Dare Devil' &&
      patRow.asked === true && patRow.answer.state === 'waiting' && patRow.why === 'for swearing', JSON.stringify(patRow));
    ok('…and nobody else\'s list has it', !(await Lee.call('/removals/hosted')).data.removals.some(x => x.ban === waits[0].ban) && !(await browser().call('/removals/hosted')).data.removals.some(x => x.gone));

    ok('the admin deletes all removals', (await admin.post('/removals/admin/delete-all')).status === 200);
    waits = (await admin.call('/removals/admin/bans')).data.waiting.filter(x => x.player === 'Rem Lee');
    ok('deleting every removal ends no request', waits.length === 1 && (await Lee.call('/removals/banned')).data.banned === true);
    ok('…and the admin can still answer it', (await admin.post(`/removals/admin/bans/${waits[0].ban}/decide`, { ban: true, length: '5m' })).status === 200 &&
      (await admin.call('/removals/admin/bans')).data.active.some(x => x.ban === waits[0].ban && x.host === 'Rem Pat' && x.label === 'Swearing'));
    const leeNews = (await Lee.call('/removals/news')).data;
    ok('…and the player is told, with the reason the ban kept', leeNews.answers.some(a => a.banned && a.why === 'for swearing'), JSON.stringify(leeNews.answers));
    patRow = (await Pat.call('/removals/hosted')).data.removals.find(x => x.ban === waits[0].ban);
    ok('the host\'s list has the admin\'s answer though every removal is gone', !!patRow && patRow.answer.state === 'banned' && patRow.answer.how === 'for 5 minutes');
    await admin.post(`/removals/admin/bans/${waits[0].ban}/end`);
    log = (await admin.call('/removals/admin/log')).data;
    ok('…and the log is empty', log.removals.length === 0 && (await host.call('/removals/hosted')).data.removals.length === 0 && (await sam.call(`/removals/${bigId}/chat`)).status === 404);
  }

  return { pass, fail };
}

module.exports = { run, PNG };
