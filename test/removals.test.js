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

    // (Only Chess adds a screenshot here: a guest's are counted by address too, three a day.)
    const shot = K.game === 'chess';
    r = await ask(host, room, { ...why, ...(shot ? { picture: PNG } : {}) });
    ok('the host removes a player with a reason, a note and a screenshot', r.status === 200 && r.data.id > 0, JSON.stringify(r.data));
    const id = r.data.id;
    const after = (await view()).data;
    ok('the player is out of the lobby', !K.players(after).some(p => p.id === mine.playerId));
    ok('the lobby\'s chat says so', after.chat.some(m => m.system && m.text === 'Sam was removed.'));
    ok('their seat stops working', (await sam.post(`/${K.game}/rooms/${room.code}/chat`, { ...seat(mine), text: 'hello?' })).status === 403);

    const news = (await sam.call('/removals/news')).data.removals;
    const card = news.find(n => n.id === id);
    ok('the removed player is told who, where and why', !!card && card.host === 'Host' && card.lobby === K.title && card.why === 'for swearing' && card.picture === shot,
      JSON.stringify(news));
    ok('…and never the note', !JSON.stringify(news).includes('kept swearing'));
    const log = (await sam.call(`/removals/${id}/chat`)).data;
    ok('they can open the chat log, with times', Array.isArray(log.lines) && log.lines.some(m => m.name === 'Sam' && m.text === 'you all stink' && m.at > 0), JSON.stringify(log).slice(0, 300));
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
    ok('the player gets a plain line for the one that\'s gone', goneShot.status === 404 && goneShot.data.error === 'That screenshot isn\'t kept anymore.', JSON.stringify(goneShot.data));
    ok('…and still opens the rest and the chat log', (await sam.call(`/removals/${bigId}/picture/${shots[1]}`, { raw: true })).status === 200 && (await sam.call(`/removals/${bigId}/chat`)).status === 200);
    ok('deleting it twice says it\'s gone', (await admin.post(routes[0])).status === 404);

    ok('the admin deletes one removal', (await admin.post(`/removals/admin/${done.data.id}/delete`)).status === 200);
    ok('…which leaves the host\'s list', !(await Pat.call('/removals/hosted')).data.removals.some(x => x.id === done.data.id));
    const goneChat = await Lee.call(`/removals/${done.data.id}/chat`);
    ok('…and the player can\'t open it anymore, and is told so plainly', goneChat.status === 404 && goneChat.data.error === 'This removal isn\'t kept anymore.' && (await Lee.call(`/removals/${done.data.id}/picture`, { raw: true })).status === 404, JSON.stringify(goneChat.data));
    ok('…with its screenshots gone too', (await admin.call('/removals/admin/log')).data.removals.length === kept - 1);

    ok('the admin deletes all screenshots', (await admin.post('/removals/admin/pictures/delete-all')).status === 200);
    log = (await admin.call('/removals/admin/log')).data;
    ok('…and every removal stays in the log, without them', log.removals.length === kept - 1 && log.removals.every(x => x.shots.length === 0 && x.picture === false) && log.space.used === 0);
    ok('…with the chat logs still there', (await sam.call(`/removals/${bigId}/chat`)).status === 200 && (await sam.call(`/removals/${bigId}/picture`, { raw: true })).status === 404);

    ok('the admin deletes all removals', (await admin.post('/removals/admin/delete-all')).status === 200);
    log = (await admin.call('/removals/admin/log')).data;
    ok('…and the log is empty', log.removals.length === 0 && (await host.call('/removals/hosted')).data.removals.length === 0 && (await sam.call(`/removals/${bigId}/chat`)).status === 404);
  }

  return { pass, fail };
}

module.exports = { run, PNG };
