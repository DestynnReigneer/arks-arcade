'use strict';

// The chat in Rambler's and Shuffle Scuffle's lobbies: who can write and when, the family
// filter, Mute, and what a new round or a switch of word list does to it. (What a removal
// keeps of it is in removals.test.js, and a restart in restart.test.js.)

const ADULT = { 'X-Adult-Pin': '246810' };

async function run({ base }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  const post = async (p, body = {}, headers = {}) => {
    const res = await fetch(base + '/api' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  const GAMES = [
    { game: 'rambler', make: { name: 'Host' }, adult: { profile: 'adult' }, family: { profile: 'kids' }, back: 'next' },
    { game: 'scuffle', make: { name: 'Host', settings: {} }, adult: { settings: { dictionary: 'adult' } }, family: { settings: { dictionary: 'kids' } } }
  ];
  for (const G of GAMES) {
    console.log(`\n-- ${G.game}: the lobby's chat --`);
    const room = (await post(`/${G.game}/rooms`, G.make)).data;
    const at = path => `/${G.game}/rooms/${room.code}/${path}`;
    const seat = s => ({ playerId: s.playerId, token: s.token });
    const join = async name => (await post(at('join'), { name })).data;
    const see = async s => (await (await fetch(`${base}/api/${G.game}/rooms/${room.code}?playerId=${s.playerId}&token=${s.token}`)).json());
    const say = (s, text) => post(at('chat'), { ...seat(s), text });
    const sam = await join('Sam'), jo = await join('Jo');

    ok('someone joining is a line in the chat', (await see(room)).chat.some(m => m.system && m.text === 'Sam joined'));
    ok('a player\'s message goes out', (await say(sam, 'hello there')).status === 200);
    const mine = (await see(sam)).chat.at(-1), theirs = (await see(jo)).chat.at(-1);
    ok('everyone reads it, and it\'s theirs only on their own device', mine.text === 'hello there' && mine.mine === true && theirs.text === 'hello there' && theirs.name === 'Sam' && theirs.mine === false, JSON.stringify([mine, theirs]));
    ok('someone who isn\'t in the lobby can\'t write', (await say({ playerId: sam.playerId, token: jo.token }, 'x')).status === 403 && (await say({ playerId: ['x'], token: {} }, 'x')).status === 403);
    ok('an empty message is refused', (await say(sam, '   ')).status === 400);
    await say(sam, 'well shit');
    ok('a family lobby stars out the rude words', (await see(jo)).chat.at(-1).text === 'well s***', JSON.stringify((await see(jo)).chat.at(-1)));

    // Mute
    ok('only the host can mute', (await post(at('mute'), { ...seat(jo), seat: sam.playerId, on: true })).status === 403);
    ok('the host can\'t mute themselves', (await post(at('mute'), { ...seat(room), seat: room.playerId, on: true })).status === 400);
    ok('a seat that isn\'t text is nobody\'s', (await post(at('mute'), { ...seat(room), seat: { id: 1 }, on: true })).status === 400);
    ok('the host mutes a player', (await post(at('mute'), { ...seat(room), seat: sam.playerId, on: true })).status === 200);
    const quiet = await say(sam, 'can you hear me');
    ok('their messages don\'t go out', quiet.status === 403 && quiet.data.error === 'The host muted you, so your messages don\'t go out.', JSON.stringify(quiet));
    const [hostSees, samSees] = [await see(room), await see(sam)];
    ok('the host and the player both see it', hostSees.players.find(p => p.id === sam.playerId).mutedChat === true && samSees.muted === true && hostSees.muted === false);
    await post(at('mute'), { ...seat(room), seat: sam.playerId, on: false });
    ok('…and unmuted, they can write again', (await say(sam, 'back')).status === 200);

    // Too many at once
    let last;
    for (let i = 0; i < 6; i++) last = await say(jo, `spam ${i}`);
    ok('five messages in ten seconds is the most', last.status === 429);

    // The unfiltered words: said as typed, and starred out again once the lobby is a family one.
    ok('the host turns on the unfiltered words', (await post(at('settings'), { ...seat(room), ...G.adult }, ADULT)).status === 200);
    await say(room, 'well shit');
    ok('an adult lobby\'s chat is left alone', (await see(room)).chat.at(-1).text === 'well shit');
    await post(at('settings'), { ...seat(room), ...G.family });
    ok('back on the family words, what was said before is starred out', !JSON.stringify((await see(room)).chat).includes('well shit') && (await see(room)).chat.at(-1).text === 'well s***');

    // The game
    ok('the game starts', (await post(at('start'), seat(room))).status === 200);
    const during = await say(room, 'good luck');
    ok('nobody can write during it', during.status === 409 && during.data.error === 'The game has already started.', JSON.stringify(during));
    ok('…and the game doesn\'t carry the chat', (await see(sam)).chat.length === 0);
    if (G.back) {
      await join('Late');
      await post(at(G.back), seat(room));
      const again = (await see(sam)).chat;
      ok('back in the lobby, the chat is there again', again.some(m => m.text === 'hello there') && again.at(-1).text === 'Late joined the game in progress', JSON.stringify(again.at(-1)));
    }

    // The host leaves: a muted player who takes over the lobby can write.
    const two = (await post(`/${G.game}/rooms`, G.make)).data;
    const kim = (await post(`/${G.game}/rooms/${two.code}/join`, { name: 'Kim' })).data;
    await post(`/${G.game}/rooms/${two.code}/mute`, { ...seat(two), seat: kim.playerId, on: true });
    await post(`/${G.game}/rooms/${two.code}/leave`, seat(two));
    ok('a muted player who becomes the host can write', (await post(`/${G.game}/rooms/${two.code}/chat`, { ...seat(kim), text: 'mine now' })).status === 200);
    await post(`/${G.game}/rooms/${two.code}/leave`, seat(kim));
    for (const s of [jo, sam, room]) await post(at('leave'), seat(s));
  }
  return { pass, fail };
}

module.exports = { run };
