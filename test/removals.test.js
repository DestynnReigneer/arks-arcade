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

  return { pass, fail };
}

module.exports = { run, PNG };
