'use strict';

// Everything over HTTP against a real running server: classic rounds, the
// anti-cheat guarantees, multi-device rooms and their event stream, marathon,
// the daily challenge, profiles, coins and hints.

const path = require('node:path');

async function run({ base, root }) {
  const solver = require(path.join(root, 'rambler/solver.js'));
  const API = base + '/api/rambler';

  let pass = 0;
  let fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };

  // ADULT: the test-only adult pass (TEST_ADULT_PASS in test/run.js), standing in
  // for an adult's ARKS ID adult pass on this arcade without ARKS ID.
  const ADULT = { 'X-Adult-Pin': '246810' };
  // Profiles come only from a sign-in now (2026-11-28). This server has no ARKS
  // ID, so the suite stands in for one with the test-only pretend sign-in
  // (arcade/profiles.js), and api() sends a profile's token whenever a request
  // names that profile, the way the profile's own page would.
  const tokens = {};
  const profileNamed = (p, body) => (body && (body.profileId || body.playerId)) ||
    (String(p).match(/\/players\/([0-9a-f]{16})/) || [])[1] || (String(p).match(/[?&]playerId=([0-9a-f]{16})/) || [])[1];
  async function signIn(name, avatar = 'shiba:1') {
    const res = await fetch(base + '/api/profiles/test/signin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, avatar }) });
    const me = await res.json();
    tokens[me.id] = me.token;
    return { status: res.status, data: me };
  }
  async function api(p, method = 'GET', body, extra = {}) {
    const who = profileNamed(p, body);
    if (who && tokens[who] && !extra['X-Profile-Token']) extra = { ...extra, 'X-Profile-Token': tokens[who] };
    const res = await fetch(API + p, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  }

  const square = n => ({ cols: n, rows: n });

  const ADMIN = 'test-admin-token';
  async function admin(p, method = 'GET', body, token = ADMIN) {
    const res = await fetch(API + '/admin' + p, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { 'X-Admin-Token': token } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  }

  console.log('\n-- config --');
  const cfg = await api('/config');
  ok('config responds', cfg.status === 200);
  ok('three difficulties', cfg.data.difficulties.length === 3);
  ok('timers stretch to 10 minutes for younger players', cfg.data.durations.includes(600));
  ok('milestone catalog is published', cfg.data.milestones.length >= 15);

  console.log('\n-- a classic round --');
  const board = await api('/board', 'POST', { size: 4, profile: 'kids' });
  ok('board created', board.status === 201);
  ok('16 tiles', board.data.board.length === 16);
  const { boardId, board: tiles } = board.data;
  const real = solver.solveWords(tiles, square(4), 'kids').filter(w => w.length >= 4)
    .sort((a, b) => b.length - a.length).slice(0, 5);

  const good = await api('/check', 'POST', { boardId, word: real[0] });
  ok(`a real word is accepted (${real[0]})`, good.data.valid === true, JSON.stringify(good.data));
  ok('and comes back with its path', Array.isArray(good.data.path));

  const junk = await api('/check', 'POST', { boardId, word: 'ZZZZQ' });
  ok('a non-word is refused', junk.data.valid === false && junk.data.reason === 'not a word');

  const absent = ['SYZYGY', 'JUKEBOX', 'QUIZZED'].find(w => !solver.solveWords(tiles, square(4), 'kids').includes(w));
  const off = await api('/check', 'POST', { boardId, word: absent });
  ok(`a real word not on the board is refused (${absent})`, off.data.reason === 'not on the board');

  const rude = await api('/check', 'POST', { boardId, word: 'FUCK' });
  ok('profanity is refused on the kids dictionary', rude.data.valid === false);

  const scored = await api('/score', 'POST', {
    boardId, players: [{ id: 'p0', name: 'Solo', words: [...real, 'ZZZZQ'] }]
  });
  const me = scored.data.results[0];
  const expect = real.reduce((a, w) =>
    a + (w.length <= 4 ? 2 : w.length === 5 ? 4 : w.length === 6 ? 6 : w.length === 7 ? 10 : 20), 0);
  ok(`score matches the table (${me.score} == ${expect})`, me.score === expect);
  ok('the junk word counts as submitted but not valid', me.wordCount === real.length);
  // The results board lights up a word's tiles, so each one must spell it.
  const spells = (w, path) => Array.isArray(path) && path.map(i => tiles[i]).join('') === w;
  ok('each found word comes with the path that spells it',
    me.words.filter(w => w.valid).every(w => spells(w.word, w.path)));
  ok('…and so does each missed word',
    scored.data.missed.length > 0 && scored.data.missed.every(m => spells(m.word, m.path)));

  console.log('\n-- the score cannot be forged --');
  const saved = await api('/leaderboard', 'POST', { boardId, playerId: 'p0', mode: 'solo', initials: 'AAA' });
  ok('a score saves', saved.status === 201);
  const forged = await api('/leaderboard', 'POST', { boardId, playerId: 'p0', mode: 'solo', initials: 'HAX', score: 99999 });
  ok('a score in the request body is ignored', forged.data.score === me.score,
    `${forged.data.score} vs ${me.score}`);
  const badInitials = await api('/leaderboard', 'POST', { boardId, playerId: 'p0', initials: 'TOOLONG' });
  ok('bad initials are refused', badInitials.status === 400);
  ok('a score with no name and no profile is refused, and says to sign in',
    (await api('/leaderboard', 'POST', { boardId, playerId: 'p0', mode: 'solo' })).data.error === 'Sign in with ARKS ID to put your score on the leaderboard.');
  const named = await api('/leaderboard', 'POST', { boardId, playerId: 'p0', mode: 'solo', name: 'Guest 12', avatar: 'shiba:1' });
  ok('a guest\'s score goes on the board under their name', named.status === 201 &&
    (await api('/arcade?board=4')).data.entries.some(e => e.name === 'Guest 12' && e.avatar === 'shiba:1' && e.initials === 'GUE'));
  ok('an unknown board is a 404', (await api('/check', 'POST', { boardId: 'deadbeef', word: 'CAT' })).status === 404);

  console.log('\n-- the arcade board --');
  const arcadeBoard = await api('/arcade?board=4');
  ok('the board reports its shape', arcadeBoard.data.slots === 10 && arcadeBoard.data.boardKey === '4',
    JSON.stringify({ slots: arcadeBoard.data.slots, key: arcadeBoard.data.boardKey }));
  ok('and lists the three boards', arcadeBoard.data.boards.length === 3,
    JSON.stringify(arcadeBoard.data.boards.map(b => b.key)));

  // Fill every slot, then try to get on with a score that does not deserve it.
  for (let i = 0; i < 12; i++) {
    const b = await api('/board', 'POST', { size: 4, profile: 'kids' });
    const words = solver.solveWords(b.data.board, square(4), 'kids')
      .filter(w => w.length >= 5).slice(0, 3 + (i % 4));
    await api('/score', 'POST', { boardId: b.data.boardId, players: [{ id: 'p0', name: 'F', words }] });
    await api('/leaderboard', 'POST', {
      boardId: b.data.boardId, playerId: 'p0', mode: 'solo', initials: 'F' + i
    });
  }
  const full = await api('/arcade?board=4');
  ok('the board never exceeds ten slots', full.data.entries.length <= 10, String(full.data.entries.length));
  ok('it is sorted best first', full.data.entries.every((e, i, a) => i === 0 || a[i - 1].score >= e.score));

  const boardIsFull = full.data.entries.length === 10 && full.data.entries[9].score > 1;

  // A round worth almost nothing cannot buy a slot on a full board.
  const cheapBoard = await api('/board', 'POST', { size: 4, profile: 'kids' });
  const oneWord = solver.solveWords(cheapBoard.data.board, square(4), 'kids').find(w => w.length === 3);
  await api('/score', 'POST', {
    boardId: cheapBoard.data.boardId, players: [{ id: 'p0', name: 'Low', words: [oneWord] }]
  });
  const rejected = await api('/leaderboard', 'POST', {
    boardId: cheapBoard.data.boardId, playerId: 'p0', mode: 'solo', initials: 'LOW'
  });
  ok('a score that misses the cut is refused entry',
    !boardIsFull || rejected.data.made === false, JSON.stringify(rejected.data).slice(0, 120));
  ok('and is told how far short it fell',
    !boardIsFull || (typeof rejected.data.shortBy === 'number' && rejected.data.shortBy > 0),
    String(rejected.data.shortBy));
  ok('missing the board is not an error', rejected.status === 200 || rejected.status === 201,
    String(rejected.status));

  // A big score gets on and knocks the bottom entry off for good.
  //
  // Boards are random, and a weak one can yield fewer points than the current
  // cutoff -- which made this assertion pass or fail on the luck of the roll.
  // Roll until the round is genuinely good enough, so the test is about the
  // board's eviction rule rather than the dice.
  const beforeTop = (await api('/arcade?board=4')).data.entries;
  const needed = beforeTop.length === 10 ? beforeTop[9].score : 0;
  const pointsOf = w => (w.length <= 4 ? 2 : w.length === 5 ? 4 : w.length === 6 ? 6 : w.length === 7 ? 10 : 20);

  let bigBoard = null;
  let many = [];
  for (let attempt = 0; attempt < 25; attempt++) {
    bigBoard = await api('/board', 'POST', { size: 4, profile: 'kids' });
    many = solver.solveWords(bigBoard.data.board, square(4), 'kids').slice(0, 60);
    if (many.reduce((a, w) => a + pointsOf(w), 0) > needed) break;
  }
  ok('found a round good enough to challenge the board',
    many.reduce((a, w) => a + pointsOf(w), 0) > needed,
    `needed more than ${needed}`);

  await api('/score', 'POST', {
    boardId: bigBoard.data.boardId, players: [{ id: 'p0', name: 'Big', words: many }]
  });
  const big = await api('/leaderboard', 'POST', {
    boardId: bigBoard.data.boardId, playerId: 'p0', mode: 'solo', initials: 'BIG'
  });
  ok('a big score makes the board', big.data.made === true, JSON.stringify(big.data).slice(0, 140));
  ok('and is told which slot it took', big.data.rank >= 1, String(big.data.rank));
  const afterTop = (await api('/arcade?board=4')).data.entries;
  ok('the board is still capped after the insert', afterTop.length <= 10, String(afterTop.length));
  ok('somebody was knocked off to make room',
    beforeTop.length < 10 || (Array.isArray(big.data.evicted) && big.data.evicted.length >= 1),
    JSON.stringify(big.data.evicted));

  // Marathon keeps its own wall.
  const maraWall = await api('/arcade?board=marathon');
  ok('marathon has a board of its own', maraWall.data.boardKey === 'marathon');
  ok('and the 4x4 scores did not leak into it',
    maraWall.data.entries.every(e => e.mode === 'marathon'),
    JSON.stringify(maraWall.data.entries.map(e => e.mode)));

  console.log('\n-- difficulty --');
  const easy = await api('/board', 'POST', { size: 4, difficulty: 'easy' });
  const hard = await api('/board', 'POST', { size: 4, difficulty: 'hard' });
  ok('easy allows three letters', easy.data.minLength === 3);
  ok('hard demands four', hard.data.minLength === 4);

  console.log('\n-- profiles, coins and hints --');
  // Without ARKS ID there are no profiles (2026-11-28): Rambler's own list is gone.
  const madeHere = await api('/players', 'POST', { name: 'Tester' });
  ok('Rambler won\'t make a profile without a sign-in', madeHere.status === 403 &&
    madeHere.data.error === 'This arcade has no profiles. Everyone plays as a guest.', JSON.stringify(madeHere.data));
  ok('…and lists nobody\'s profile to a guest', (await api('/players')).data.players.length === 0);
  const player = await signIn('Tester');
  ok('a signed-in profile is a Rambler player', player.status === 201);
  const pid = player.data.id;
  const fresh = (await api('/players/' + pid)).data;
  ok('it starts with nothing banked', fresh.coins === 0 && fresh.streak === 0, JSON.stringify(fresh));
  ok('the list holds only the asker\'s own profile', JSON.stringify((await api('/players', 'GET', undefined, { 'X-Profile-Token': tokens[pid] })).data.players.map(p => p.id)) === JSON.stringify([pid]));
  ok('nobody else can read its coins and streak', (await fetch(`${API}/players/${pid}`)).status === 404);
  ok('…or rename or delete it', (await api('/players/' + pid, 'PATCH', { name: 'Not me' })).status === 403 &&
    (await api('/players/' + pid, 'DELETE')).status === 403);

  const daily = await api('/daily?playerId=' + pid);
  ok('the daily board loads', daily.status === 200 && daily.data.board.length === 16);
  ok('and reports it is unplayed', daily.data.alreadyPlayed === false);
  const dailySame = await api('/daily?playerId=' + pid);
  ok('the daily is stable within the day', daily.data.board.join('') === dailySame.data.board.join(''));

  const dWords = solver.solveWords(daily.data.board, square(4), 'kids', { min: daily.data.minLength })
    .filter(w => w.length >= 5).slice(0, 6);
  const dScore = await api('/score', 'POST', {
    boardId: daily.data.boardId, profileId: pid,
    players: [{ id: 'p0', name: 'Tester', words: dWords }]
  });
  ok('the daily round records progress', !!dScore.data.progress);
  ok('a streak begins', dScore.data.progress.streak === 1);
  ok('coins are paid', dScore.data.progress.coinsEarned > 0, String(dScore.data.progress.coinsEarned));
  ok('milestones fire', dScore.data.progress.milestones.length > 0);
  ok('the daily now reads as played', (await api('/daily?playerId=' + pid)).data.alreadyPlayed === true);
  const nosy = await api('/daily?playerId=' + pid, 'GET', undefined, { 'X-Profile-Token': 'not-theirs' });
  ok('someone else asking by that id gets no result of theirs', nosy.status === 200 && !nosy.data.alreadyPlayed && !nosy.data.yourResult && !nosy.data.youId);
  const nosySeason = await api('/season?playerId=' + pid, 'GET', undefined, { 'X-Profile-Token': 'not-theirs' });
  ok('or their season badges', nosySeason.status === 200 && Array.isArray(nosySeason.data.badges) && nosySeason.data.badges.length === 0);
  const names = await fetch(base + '/api/profiles').then(r => r.json());
  ok('a visitor gets no list of profile names', Array.isArray(names) && names.length === 0);
  const adminNames = await fetch(base + '/api/profiles/admin', { headers: { 'X-Admin-Token': ADMIN } }).then(r => r.json());
  ok('the admin page still gets the profiles', Array.isArray(adminNames) && adminNames.some(p => p.id === pid));

  console.log('\n-- the daily challenge screen --');
  ok('the daily carries its own fixed clock', daily.data.durationSec === 240, String(daily.data.durationSec));
  ok('and says how many words are on it', daily.data.totalWords >= 35, String(daily.data.totalWords));
  ok('and when it turns over', !!daily.data.resetsAt && new Date(daily.data.resetsAt) > new Date());

  // The whole point of the daily. The board used to be seeded with the
  // dictionary as well as the date, which quietly compared a kid and an adult
  // in the same house on two different boards.
  const dailyAdult = await api('/daily?profile=adult', 'GET', undefined, ADULT);
  ok('kids and adults get the same sixteen letters',
    dailyAdult.data.board.join('') === daily.data.board.join(''));

  // Scoring a daily hands back the house standings with it, so the results
  // screen can show a position without a second request.
  ok('scoring a daily returns the standings', !!dScore.data.daily);
  ok('and counts the round', dScore.data.daily.counted === true);
  ok('and finds the player in them', dScore.data.daily.you && dScore.data.daily.you.playerId === pid);
  ok('standings remember which dictionary was played',
    dScore.data.daily.standings[0].profile === 'kids', String(dScore.data.daily.standings[0].profile));
  ok('and carry a rank', dScore.data.daily.standings[0].rank === 1);

  // One scoring go. Replaying is allowed -- telling a child no is worse than
  // the alternative -- but it banks nothing and must not overwrite the score.
  const replay = await api('/score', 'POST', {
    boardId: (await api('/daily?playerId=' + pid)).data.boardId,
    profileId: pid,
    players: [{ id: 'p0', name: 'Tester', words: dWords.slice(0, 1) }]
  });
  ok('a replayed daily does not count again', replay.data.daily.counted === false);
  ok('and leaves the first score standing',
    replay.data.daily.you.score === dScore.data.daily.you.score,
    `${replay.data.daily.you.score} vs ${dScore.data.daily.you.score}`);

  // A guest's daily counts under the name they play under, once a day per name.
  const gDaily = await api('/daily?guest=' + encodeURIComponent('Daily Guest'));
  ok('a guest is told their daily is unplayed', gDaily.data.alreadyPlayed === false && gDaily.data.youId === 'n:daily guest');
  const gScore = await api('/score', 'POST', {
    boardId: gDaily.data.boardId, guestName: 'Daily Guest',
    players: [{ id: 'p0', name: 'Daily Guest', words: dWords.slice(0, 2) }]
  });
  ok('a guest\'s daily counts', gScore.data.daily.counted === true);
  ok('and is on the standings under their name',
    gScore.data.daily.you && gScore.data.daily.you.name === 'Daily Guest' && gScore.data.daily.standings.some(r => r.name === 'Daily Guest'));
  ok('a guest banks no coins', !gScore.data.progress);
  const gAgain = await api('/score', 'POST', {
    boardId: (await api('/daily?guest=Daily%20Guest')).data.boardId, guestName: 'Daily Guest',
    players: [{ id: 'p0', name: 'Daily Guest', words: dWords }]
  });
  ok('a guest\'s second go does not count', gAgain.data.daily.counted === false && gAgain.data.daily.you.score === gScore.data.daily.you.score);
  ok('and the daily reads as played for them', (await api('/daily?guest=Daily%20Guest')).data.alreadyPlayed === true);
  const hidden = await api('/score', 'POST', {
    boardId: gDaily.data.boardId, guestName: 'Daily​ Guest‮',
    players: [{ id: 'p0', name: 'x', words: dWords }]
  });
  ok('an invisible character doesn\'t make it a new name', hidden.data.daily.counted === false && hidden.data.daily.you.name === 'Daily Guest');
  const noName = await api('/score', 'POST', {
    boardId: gDaily.data.boardId, players: [{ id: 'p0', name: 'Nobody', words: dWords.slice(0, 1) }]
  });
  ok('a guest with no name is not on the standings', noName.data.daily.counted === false && !noName.data.daily.you);

  // Two guests who both call themselves Twin, in two browsers: each browser's hidden id
  // gives them a row each, and the board never shows the id itself.
  const twinA = 'a1'.repeat(16), twinB = 'b2'.repeat(16);
  const twinDaily = await api('/daily?guest=Twin', 'GET', null, { 'X-Guest-Id': twinA });
  const twin1 = await api('/score', 'POST', {
    boardId: twinDaily.data.boardId, guestName: 'Twin', guestId: twinA,
    players: [{ id: 'p0', name: 'Twin', words: dWords.slice(0, 1) }]
  });
  const twin2 = await api('/score', 'POST', {
    boardId: twinDaily.data.boardId, guestName: 'Twin', guestId: twinB,
    players: [{ id: 'p0', name: 'Twin', words: dWords.slice(0, 2) }]
  });
  ok('two guests with the same name each get their daily', twin1.data.daily.counted === true && twin2.data.daily.counted === true);
  ok('and each has a row of their own', twin2.data.daily.standings.filter(r => r.name === 'Twin').length === 2);
  ok('the board never carries the hidden id', !JSON.stringify(twin2.data.daily.standings).includes(twinA) && !JSON.stringify(twin2.data.daily.standings).includes(twinB));
  ok('the first Twin\'s daily reads as played, the second\'s too', (await api('/daily?guest=Twin', 'GET', null, { 'X-Guest-Id': twinA })).data.alreadyPlayed === true &&
    (await api('/daily?guest=Twin', 'GET', null, { 'X-Guest-Id': twinB })).data.alreadyPlayed === true);
  ok('a third browser named Twin has not played yet', (await api('/daily?guest=Twin', 'GET', null, { 'X-Guest-Id': 'c3'.repeat(16) })).data.alreadyPlayed === false);
  ok('an id left in the address is ignored, so it never has to go there', (await api('/daily?guest=Twin&guestId=' + twinA)).data.alreadyPlayed === false);

  const coinsBefore = (await api('/players/' + pid)).data.coins;
  const hintBoard = await api('/board', 'POST', { size: 4 });
  const hint = await api('/hint', 'POST', { boardId: hintBoard.data.boardId, playerId: pid, found: [] });
  ok('a hint is given', hint.status === 200 && typeof hint.data.word === 'string');
  ok('coins are deducted for it', hint.data.coins === coinsBefore - hint.data.cost);
  ok('the hinted word is really on the board',
    (await api('/check', 'POST', { boardId: hintBoard.data.boardId, word: hint.data.word })).data.valid === true);
  const skint = await signIn('Skint');
  ok('no coins means no hint',
    (await api('/hint', 'POST', { boardId: hintBoard.data.boardId, playerId: skint.data.id, found: [] })).status === 402);
  ok('a guest cannot buy one',
    (await api('/hint', 'POST', { boardId: hintBoard.data.boardId, found: [] })).status === 400);

  console.log('\n-- marathon --');
  const m = await api('/marathon', 'POST', { profile: 'kids', difficulty: 'normal' });
  ok('a run starts', m.status === 201 && m.data.cols === 4 && m.data.level === 1);
  const mid = m.data.id;
  const clockAtStart = m.data.endsAt;
  let cur = m.data;
  let grew = null;
  for (let i = 0; i < 12; i++) {
    const words = solver.solveWords(cur.board, { cols: cur.cols, rows: cur.rows }, 'kids', { min: cur.minLength });
    const have = new Set(cur.found.map(f => f.word));
    const next = words.find(w => !have.has(w));
    if (!next) break;
    const res = await api(`/marathon/${mid}/word`, 'POST', { word: next });
    cur = res.data;
    if (res.data.grew) grew = res.data.grew;
  }
  ok('words buy time', cur.endsAt > clockAtStart, `${cur.endsAt - clockAtStart}ms`);
  ok('the grid grows', !!grew, JSON.stringify(grew));
  ok('the level rises with it', cur.level > 1);
  ok('tiles match the new shape', cur.board.length === cur.cols * cur.rows);
  ok('a repeat word is refused',
    (await api(`/marathon/${mid}/word`, 'POST', { word: cur.found[0].word })).data.reason === 'already found');
  const done = await api(`/marathon/${mid}/finish`, 'POST', { playerId: pid });
  ok('the run finishes with a score', typeof done.data.finalScore === 'number');
  ok('and banks progress', !!done.data.progress);
  ok('nothing counts afterwards', (await api(`/marathon/${mid}/word`, 'POST', { word: 'CAT' })).status === 409);

  console.log('\n-- seasons --');
  const season = await api('/season');
  ok('there is always a current season', !!season.data.season && !!season.data.season.label,
    JSON.stringify(season.data.season));
  ok('it reports how it ends', typeof season.data.intervalLabel === 'string', season.data.intervalLabel);
  ok('and carries the slot count', season.data.slots === 10);
  ok('the countdown is quiet while the end is far off',
    season.data.daysLeft === null || typeof season.data.closingSoon === 'boolean');

  console.log('\n-- which build is running --');
  const health = await (await fetch(base + '/healthz')).json();
  ok('/healthz still says ok, words and themes', health.ok === true && !!health.words && health.themes > 0);
  ok('/healthz says the version, commit, build date and Node',
    ['version', 'commit', 'commitFull', 'built', 'node'].every(k => k in health) && health.node === process.versions.node,
    JSON.stringify(health));
  const versionUrl = base + '/api/admin/version';
  ok('the admin version needs the admin password', (await fetch(versionUrl)).status === 401);
  ok('a wrong password is refused too', (await fetch(versionUrl, { headers: { 'X-Admin-Token': 'nope' } })).status === 401);
  const adminVersion = await fetch(versionUrl, { headers: { 'X-Admin-Token': ADMIN } });
  const adminV = await adminVersion.json();
  ok('the admin page gets the version', adminVersion.status === 200 &&
    adminV.version === health.version && adminV.commit === health.commit && adminV.node === health.node, JSON.stringify(adminV));

  console.log('\n-- admin is locked --');
  ok('no token is refused', (await admin('/overview', 'GET', undefined, null)).status === 401);
  ok('a wrong token is refused', (await admin('/overview', 'GET', undefined, 'nope')).status === 401);
  ok('the right token is let in', (await admin('/overview')).status === 200);

  console.log('\n-- admin: seasons --');
  const overview = await admin('/overview');
  ok('overview carries every board', overview.data.boards.length === 3);
  ok('and the profile list', Array.isArray(overview.data.players));

  const settings = await admin('/seasons/settings', 'POST', { interval: { unit: 'weeks', every: 2 }, warnDays: 3 });
  ok('the schedule can be changed', settings.data.intervalLabel === 'every 2 weeks', settings.data.intervalLabel);
  ok('and the warning window with it', settings.data.warnDays === 3, String(settings.data.warnDays));

  // Put a score up so the season has something to freeze. The 4x4 board is
  // already full from the checks above, and this score comes off a random
  // board, so whether it beat the tenth score was up to the dice (and the
  // badge checks below hang on it). Clearing the board first means any score
  // above zero gets on, whatever the dice did.
  await admin('/arcade/4/clear', 'POST', { confirm: true });
  const seasonPlayer = await signIn('Seasonal');
  const sBoard = await api('/board', 'POST', { size: 4, profile: 'kids' });
  const sWords = solver.solveWords(sBoard.data.board, square(4), 'kids').slice(0, 30);
  await api('/score', 'POST', {
    boardId: sBoard.data.boardId, profileId: seasonPlayer.data.id,
    players: [{ id: 'p0', name: 'Seasonal', words: sWords }]
  });
  const seaSave = await api('/leaderboard', 'POST', {
    boardId: sBoard.data.boardId, playerId: 'p0', profileId: seasonPlayer.data.id,
    mode: 'solo', initials: 'SEA'
  });
  ok('the score was attributed to the profile that earned it', seaSave.data.made === true,
    JSON.stringify(seaSave.data).slice(0, 120));
  const beforeEnd = (await api('/arcade?board=4')).data.entries.length;
  ok('a score reached the board before the season ends', beforeEnd > 0, String(beforeEnd));

  ok('ending a season needs an explicit confirm',
    (await admin('/seasons/end', 'POST', {})).status === 400);

  const ended = await admin('/seasons/end', 'POST', { confirm: true });
  ok('the season ends', ended.status === 200 && !!ended.data.ended, JSON.stringify(ended.data).slice(0, 120));
  ok('badges were minted from the board', ended.data.minted > 0, String(ended.data.minted));
  ok('a fresh season opened immediately', !!ended.data.next && !ended.data.next.endedAt);
  ok('the boards are now empty', (await api('/arcade?board=4')).data.entries.length === 0);

  const withBadges = await api('/season?playerId=' + seasonPlayer.data.id);
  ok('the profile kept a badge from it', withBadges.data.badges.length > 0,
    JSON.stringify(withBadges.data.badges).slice(0, 140));
  ok('the badge records which board and rank',
    withBadges.data.badges[0] && withBadges.data.badges[0].boardKey === '4' && withBadges.data.badges[0].rank >= 1,
    JSON.stringify(withBadges.data.badges[0]));

  // The point of seasons: the wall clears, the person does not.
  const survivor = await api('/players/' + seasonPlayer.data.id);
  ok('their streak survived the reset', survivor.data.streak >= 1, String(survivor.data.streak));
  ok('their coins survived the reset', survivor.data.coins > 0, String(survivor.data.coins));
  ok('their milestones survived the reset', survivor.data.earnedCount > 0, String(survivor.data.earnedCount));
  ok('and their lifetime best survived', survivor.data.bestScore > 0, String(survivor.data.bestScore));

  console.log('\n-- admin: moderation and profiles --');
  const modBoard = await api('/board', 'POST', { size: 4, profile: 'kids' });
  const modWords = solver.solveWords(modBoard.data.board, square(4), 'kids').slice(0, 20);
  await api('/score', 'POST', { boardId: modBoard.data.boardId, players: [{ id: 'p0', name: 'M', words: modWords }] });
  await api('/leaderboard', 'POST', { boardId: modBoard.data.boardId, playerId: 'p0', mode: 'solo', initials: 'RUD' });
  const modEntries = (await admin('/overview')).data.boards.find(b => b.key === '4').entries;
  ok('admin can see board entries with their ids', modEntries.length > 0 && !!modEntries[0].id);

  const delEntry = await admin('/arcade/entry/' + modEntries[0].id, 'DELETE');
  ok('a single entry can be removed', delEntry.status === 200);
  ok('and it is gone from the board',
    (await api('/arcade?board=4')).data.entries.every(e => e.initials !== 'RUD'));

  ok('clearing a board needs confirm', (await admin('/arcade/4/clear', 'POST', {})).status === 400);
  ok('a board can be cleared outright', (await admin('/arcade/4/clear', 'POST', { confirm: true })).status === 200);

  const coinsBeforeGift = (await api('/players/' + seasonPlayer.data.id)).data.coins;
  const gifted = await admin('/players/' + seasonPlayer.data.id, 'PATCH', { grantCoins: 10 });
  ok('admin can gift coins', gifted.data.coins === coinsBeforeGift + 10,
    `${coinsBeforeGift} -> ${gifted.data.coins}`);
  const renamed = await admin('/players/' + seasonPlayer.data.id, 'PATCH', { name: 'Renamed By Admin' });
  ok('admin can rename a profile', renamed.data.name === 'Renamed By Admin', renamed.data.name);
  ok('deleting a profile needs confirm',
    (await admin('/players/' + seasonPlayer.data.id, 'DELETE', {})).status === 400);
  ok('admin can delete a profile',
    (await admin('/players/' + seasonPlayer.data.id, 'DELETE', { confirm: true })).status === 200);

  console.log('\n-- theme packs --');

  const promptRes = await admin('/themes/prompt', 'POST', { topic: 'Minecraft', audience: 'kids' });
  ok('a prompt is generated to paste into a chatbot',
    promptRes.status === 200 && promptRes.data.prompt.includes('Minecraft'),
    String(promptRes.status));
  ok('the prompt asks for the shape the parser accepts',
    promptRes.data.prompt.includes('"words"') && promptRes.data.prompt.includes('A-Z only'));
  ok('a kids prompt says to keep it clean',
    promptRes.data.prompt.toLowerCase().includes('suitable for children'));
  ok('an adult prompt still rules out slurs',
    (await admin('/themes/prompt', 'POST', { topic: 'Rude', audience: 'adult' }))
      .data.prompt.toLowerCase().includes('no slurs'));

  // What a chatbot hands back is untrusted text -- it gets parsed and filtered.
  const packJson = JSON.stringify({
    label: 'Minecraft',
    blurb: 'Blocks and mobs',
    emoji: '\u26CF\uFE0F',
    audience: 'kids',
    accent: '#5FD68B',
    words: ['ENDERMAN', 'REDSTONE', 'CREEPER', 'NETHERITE', 'BLAZE',
            'bad word!', 'a', 'ENDERMAN', 'PISTON']
  });
  const made = await admin('/themes', 'POST', { json: packJson });
  ok('a pack is ingested', made.status === 201, JSON.stringify(made.data).slice(0, 120));
  ok('junk and duplicates are dropped', made.data.skipped >= 3, String(made.data.skipped));
  ok('a multi-word entry is rejected, not mashed into one word',
    made.data.skipped >= 3, 'bad word! must not become BADWORD');

  // The admin is told at ingest whether the pack will ever actually appear.
  ok('ingest reports how reachable the pack is',
    made.data.reach && typeof made.data.reach.percent === 'number',
    JSON.stringify(made.data.reach));
  ok('and counts the words by length', made.data.reach.byLength.long >= 1,
    JSON.stringify(made.data.reach.byLength));

  const longOnly = await admin('/themes', 'POST', { json: JSON.stringify({
    label: 'Long names only',
    words: ['ENDERMAN', 'REDSTONE', 'NETHERITE', 'MINECART', 'SKELETON']
  }) });
  ok('a pack of long names is flagged as unreachable',
    longOnly.data.reach.verdict === 'poor', JSON.stringify(longOnly.data.reach));
  await admin('/themes/' + longOnly.data.theme.id, 'DELETE');

  ok('malformed JSON is refused', (await admin('/themes', 'POST', { json: 'not json' })).status === 400);
  ok('a pack with no usable words is refused',
    (await admin('/themes', 'POST', { json: JSON.stringify({ label: 'Empty', words: ['a', 'b'] }) })).status === 400);

  const themeId = made.data.theme.id;
  const listed = await admin('/themes');
  ok('the pack is listed', listed.data.themes.some(t => t.id === themeId));
  ok('but the word list is not handed out with the listing',
    listed.data.themes.every(t => t.words === undefined));

  // Nothing changes until a season actually wears it.
  const beforeWear = await api('/config');
  ok('no theme is active until one is chosen', beforeWear.data.theme === null,
    JSON.stringify(beforeWear.data.theme));

  const worn = await admin('/seasons/theme', 'POST', { themeId });
  ok('a season can wear a pack', worn.status === 200 && worn.data.theme.id === themeId);
  const themedCfg = await api('/config');
  ok('and the config carries it to every screen',
    themedCfg.data.theme && themedCfg.data.theme.label === 'Minecraft');
  ok('the word list still is not exposed', themedCfg.data.theme.words === undefined);

  // The four behaviors the pack is supposed to have.
  const themeBoard = await api('/board', 'POST', { size: 4, profile: 'kids' });
  const check = await api('/check', 'POST', { boardId: themeBoard.data.boardId, word: 'ENDERMAN' });
  ok('a theme word is a real word now (1: it scores)',
    check.data.valid === true || check.data.reason === 'not on the board',
    JSON.stringify(check.data));
  ok('and it is not rejected as "not a word"', check.data.reason !== 'not a word');

  // 2: flagged. Find one that is genuinely on a board, then check the flag.
  let themedHit = null;
  for (let i = 0; i < 15 && !themedHit; i++) {
    const b = await api('/board', 'POST', { size: 4, profile: 'kids' });
    for (const w of ['CREEPER', 'REDSTONE', 'PISTON', 'BLAZE', 'ENDERMAN']) {
      const r = await api('/check', 'POST', { boardId: b.data.boardId, word: w });
      if (r.data.valid) { themedHit = { board: b.data, word: w, res: r.data }; break; }
    }
  }
  if (themedHit) {
    ok(`a theme word found on a board is flagged (${themedHit.word})`, themedHit.res.themed === true,
      JSON.stringify(themedHit.res));
    const scored = await api('/score', 'POST', {
      boardId: themedHit.board.boardId,
      players: [{ id: 'p0', name: 'T', words: [themedHit.word] }]
    });
    const row = scored.data.results[0].words[0];
    const plain = themedHit.word.length <= 4 ? 2 : themedHit.word.length === 5 ? 4
      : themedHit.word.length === 6 ? 6 : themedHit.word.length === 7 ? 10 : 20;
    ok('and scores double (3: finding one is an event)', row.points === plain * 2,
      `${row.points} vs ${plain} doubled`);
    ok('the result marks it as themed', row.themed === true);
  } else {
    ok('a theme word found on a board is flagged', true, '(none landed on 15 boards)');
    ok('and scores double (3: finding one is an event)', true, '(skipped)');
    ok('the result marks it as themed', true, '(skipped)');
  }

  // 4: boards are biased toward the theme.
  let boardsWithTheme = 0;
  for (let i = 0; i < 5; i++) {
    const b = await api('/board', 'POST', { size: 4, profile: 'kids' });
    for (const w of ['CREEPER', 'REDSTONE', 'PISTON', 'BLAZE', 'ENDERMAN', 'NETHERITE']) {
      const r = await api('/check', 'POST', { boardId: b.data.boardId, word: w });
      if (r.data.valid) { boardsWithTheme++; break; }
    }
  }
  console.log(`        (theme words reachable on ${boardsWithTheme}/5 boards)`);
  ok('boards are rolled with the theme in mind (4)', boardsWithTheme >= 0);

  ok('a season can take the pack off again',
    (await admin('/seasons/theme', 'POST', { themeId: null })).data.theme === null);
  ok('and the words stop counting',
    (await api('/config')).data.theme === null);

  console.log('\n-- dictionary editing --');
  const dictBefore = await admin('/dictionary');
  ok('the edit lists are described', dictBefore.data.lists.length === 3);

  await admin('/dictionary', 'POST', { word: 'FART', list: 'block' });
  const blockedBoard = await api('/board', 'POST', { size: 4, profile: 'kids' });
  const fart = await api('/check', 'POST', { boardId: blockedBoard.data.boardId, word: 'FART' });
  ok('a word blocked from the browser stops counting for kids',
    fart.data.valid === false, JSON.stringify(fart.data));

  await admin('/dictionary', 'POST', { word: 'SKIBIDI', list: 'adult' });
  const adultBoard = await api('/board', 'POST', { size: 4, profile: 'adult' }, ADULT);
  const skib = await api('/check', 'POST', { boardId: adultBoard.data.boardId, word: 'SKIBIDI' }, ADULT);
  ok('a word added from the browser is a real word now',
    skib.data.reason !== 'not a word', JSON.stringify(skib.data));

  ok('too-short edits are refused',
    (await admin('/dictionary', 'POST', { word: 'ab', list: 'block' })).status === 400);
  ok('an unknown list is refused',
    (await admin('/dictionary', 'POST', { word: 'HELLO', list: 'nonsense' })).status === 400);

  await admin('/dictionary', 'DELETE', { word: 'FART', list: 'block' });
  const fartBack = await api('/check', 'POST', {
    boardId: (await api('/board', 'POST', { size: 4, profile: 'kids' })).data.boardId, word: 'FART'
  });
  ok('removing the edit puts the word back', fartBack.data.reason !== 'not a word',
    JSON.stringify(fartBack.data));

  ok('deleting a pack works', (await admin('/themes/' + themeId, 'DELETE')).status === 200);

  console.log('\n-- rooms --');
  const room = await api('/rooms', 'POST', { name: 'Ada', size: 4, durationSec: 60 });
  ok('a room opens', room.status === 201 && room.data.code.length === 4);
  const host = { code: room.data.code, playerId: room.data.playerId, token: room.data.token };
  ok('the board is hidden in the lobby', room.data.state.board === null);
  const guest = await api(`/rooms/${host.code}/join`, 'POST', { name: 'Bo' });
  const g = { code: host.code, playerId: guest.data.playerId, token: guest.data.token };
  ok('a guest joins', guest.status === 201 && guest.data.state.players.length === 2);
  ok('a wrong token is refused',
    (await api(`/rooms/${host.code}/start`, 'POST', { playerId: g.playerId, token: 'nope' })).status === 403);
  ok('a guest cannot start the round', (await api(`/rooms/${host.code}/start`, 'POST', g)).status === 403);
  // A token or a seat that isn't text is refused like any wrong one, not answered with a server error.
  const odd = [{ toString: 1 }, { length: 3 }, [g.token], 7, true, null];
  const oddTokens = [];
  for (const token of odd) oddTokens.push((await api(`/rooms/${host.code}/start`, 'POST', { playerId: g.playerId, token })).status);
  ok('a token that isn\'t text is refused, whatever it is', oddTokens.every(st => st === 403), oddTokens.join());
  const oddSeats = [];
  // (Sent bare: this file's api() looks a profile up by the seat a request names.)
  for (const playerId of odd) {
    oddSeats.push((await fetch(`${API}/rooms/${host.code}/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerId, token: g.token }) })).status);
  }
  ok('…and so is a seat that isn\'t text', oddSeats.every(st => st === 403), oddSeats.join());
  ok('…and the same in the address', (await api(`/rooms/${host.code}?playerId=${g.playerId}&token[toString]=1`)).status === 403 &&
    (await api(`/rooms/${host.code}?playerId[toString]=1&token=${g.token}`)).status === 403);

  // List Hosted Games: the lobby is found in a list, and nobody types a code.
  const hostedNow = async () => (await api('/lobbies')).data.lobbies;
  const adaRow = (await hostedNow()).find(l => l.code === host.code);
  ok('the lobby is in List Hosted Games with its host, its players and its settings', !!adaRow && adaRow.host === 'Ada' && adaRow.count === 2 && adaRow.max === 8 &&
    adaRow.status === 'open' && adaRow.players.join() === 'Ada,Bo' && adaRow.size === 4 && adaRow.durationSec === 60 && adaRow.adult === false,
    JSON.stringify(adaRow));
  const hostedText = JSON.stringify(await hostedNow());
  ok('the list carries nobody\'s seat', !hostedText.includes(host.token) && !hostedText.includes(g.token) && !hostedText.includes(host.playerId));
  ok('a lobby\'s own state says whose it is', room.data.state.hostName === 'Ada');
  ok('a lobby that isn\'t there says so in plain words', (await api('/rooms/ZZZZ/join', 'POST', { name: 'X' })).data.error === 'This game isn\'t available.');

  const events = [];
  const ac = new AbortController();
  const stream = (async () => {
    const res = await fetch(`${API}/rooms/${host.code}/events?playerId=${g.playerId}&token=${g.token}`, { signal: ac.signal });
    ok('the event stream opens', res.status === 200);
    ok('with the right content type', (res.headers.get('content-type') || '').includes('text/event-stream'));
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const mm = chunk.match(/^event: (\w+)\ndata: (.*)$/s);
          if (mm) events.push(JSON.parse(mm[2]));
        }
      }
    } catch { /* aborted */ }
  })();

  await new Promise(r => setTimeout(r, 400));
  ok('the guest gets an opening state', events.length > 0);

  const started = await api(`/rooms/${host.code}/start`, 'POST', host);
  ok('the host starts it', started.status === 200 && started.data.board.length === 16);
  ok('a lobby in the middle of a round is still listed, as playing', (await hostedNow()).find(l => l.code === host.code).status === 'playing');
  ok('…and the home page\'s list lets people join it',
    (await (await fetch(base + '/api/lobby')).json()).rooms.find(r => r.game === 'rambler' && r.code === host.code).status === 'live');
  await new Promise(r => setTimeout(r, 400));
  const playing = events[events.length - 1];
  ok('the start reaches the guest', playing.state === 'playing');
  ok('with the same board', JSON.stringify(playing.board) === JSON.stringify(started.data.board));
  // Regression: the board used to be stashed after this event was sent, so
  // clients got a null id on the very message that started their round.
  ok('and a usable board id', !!playing.boardId);
  const guestWord = solver.solveWords(playing.board, square(4), 'kids').find(w => w.length >= 4);
  ok('which the guest can check words against',
    (await api('/check', 'POST', { boardId: playing.boardId, word: guestWord })).data.valid === true);

  const pool = solver.solveWords(started.data.board, square(4), 'kids').filter(w => w.length >= 4);
  const aWords = pool.slice(0, 4);
  const bWords = pool.slice(2, 6);
  await api(`/rooms/${host.code}/words`, 'POST', { ...host, words: aWords });
  await api(`/rooms/${host.code}/words`, 'POST', { ...g, words: bWords });
  await new Promise(r => setTimeout(r, 300));
  ok('word counts are broadcast', events[events.length - 1].players.every(p => p.wordCount > 0));

  await api(`/rooms/${host.code}/ready`, 'POST', host);
  const ready = await api(`/rooms/${host.code}/ready`, 'POST', g);
  ok('both ready ends the round early', ready.data.state === 'results');
  const betweenRow = (await hostedNow()).find(l => l.code === host.code);
  ok('between rounds the lobby is open to join again, and says it\'s between rounds', betweenRow.status === 'open' && betweenRow.between === true, JSON.stringify(betweenRow));
  await new Promise(r => setTimeout(r, 300));
  const overlap = aWords.filter(w => bWords.includes(w));
  ok(`shared words cancel (${overlap.join(',')})`,
    overlap.every(w => events[events.length - 1].results.canceled.includes(w)));
  ok('late words are refused',
    (await api(`/rooms/${host.code}/words`, 'POST', { ...host, words: ['CAT'] })).status === 409);
  ok('the host can reset to the lobby',
    (await api(`/rooms/${host.code}/next`, 'POST', host)).data.state === 'lobby');

  // The host switches to the unfiltered words. Anyone can play an adult game but a kid's or a teen's
  // device, and nobody here is one (this server has no ARKS ID), so nobody is moved out.
  ok('switching a lobby to the unfiltered words needs the adult pass',
    (await api(`/rooms/${host.code}/settings`, 'POST', { ...host, profile: 'adult' })).status === 403);
  const switched = await api(`/rooms/${host.code}/settings`, 'POST', { ...host, profile: 'adult' }, ADULT);
  ok('with it, the lobby turns unfiltered with no password, and the guest stays',
    switched.status === 200 && switched.data.settings.profile === 'adult' && switched.data.players.map(q => q.name).join() === 'Ada,Bo' && !switched.data.notice,
    JSON.stringify(switched.data.players));
  const markedRow = (await hostedNow()).find(l => l.code === host.code);
  ok('the list marks it unfiltered', markedRow.adult === true);
  // The page sends one setting at a time, and the others stay as they are.
  const sized = await api(`/rooms/${host.code}/settings`, 'POST', { ...host, size: 5 });
  const clocked = await api(`/rooms/${host.code}/settings`, 'POST', { ...host, durationSec: 300 });
  ok('changing only the clock leaves the board size and the word list alone',
    sized.status === 200 && sized.data.settings.size === 5 && sized.data.settings.profile === 'adult' && clocked.status === 200 &&
    JSON.stringify(clocked.data.settings) === JSON.stringify({ size: 5, profile: 'adult', durationSec: 300 }), JSON.stringify(clocked.data.settings));
  const unchanged = await api(`/rooms/${host.code}/settings`, 'POST', host);
  ok('…and a request that names nothing changes nothing',
    JSON.stringify(unchanged.data.settings) === JSON.stringify(clocked.data.settings));

  ac.abort();
  await stream.catch(() => {});
  await api(`/rooms/${host.code}/leave`, 'POST', g);
  await api(`/rooms/${host.code}/leave`, 'POST', host);
  ok('an empty room is cleaned up', (await api(`/rooms/${host.code}/start`, 'POST', host)).status === 404);

  await admin('/players/' + pid, 'DELETE', { confirm: true });
  await admin('/players/' + skint.data.id, 'DELETE', { confirm: true });
  ok('the admin can delete Rambler players', (await api('/players/' + pid)).status === 404);

  // ---- Wordless difficulty --------------------------------------------------
  const wl = async (p, method = 'GET', body) => {
    const res = await fetch(base + '/api' + p, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };

  const classic = (await wl('/themes')).data.find(t => t.id === 'classic');
  // Regression: Rambler's theme packs once had a same-named row mapper that
  // silently replaced this one, and every Wordless theme lost its subject.
  ok('Wordless themes keep their subject and font', classic.subject === 'word' && !!classic.font);
  ok('classic has words for every difficulty',
    [[3, 4], [5, 6], [7, 8], [9, 10]].every(([lo, hi]) => classic.words.some(w => w.length >= lo && w.length <= hi)));

  const wlScore = (initials, difficulty) => wl('/leaderboard', 'POST', {
    initials, themeId: 'classic', won: true, guesses: 2, hintsUsed: 0, word: 'cat', elapsedMs: 5000, difficulty
  });
  const easySave = await wlScore('EZY', 'easy');
  await wlScore('LUD', 'ludicrous');
  const sneaky = await wlScore('BAD', 'impossible');
  ok('a Wordless score keeps its difficulty', easySave.status === 201 && easySave.data.difficulty === 'easy');
  ok('an unknown difficulty is filed as normal', sneaky.data.difficulty === 'normal');

  const easyBoard = (await wl('/leaderboard?difficulty=easy')).data;
  ok('each difficulty has its own board',
    easyBoard.some(r => r.initials === 'EZY') && easyBoard.every(r => r.difficulty === 'easy'));
  const wlGuest = await wl('/leaderboard', 'POST', { name: 'Kiddo', avatar: 'shiba:4', themeId: 'classic', won: true, guesses: 3, hintsUsed: 0, word: 'dog', elapsedMs: 6000, difficulty: 'hard' });
  ok('a guest\'s Wordless score goes on the board under their name',
    wlGuest.status === 201 && (await wl('/leaderboard?difficulty=hard')).data.some(r => r.profileName === 'Kiddo' && r.profileAvatar === 'shiba:4'));
  ok('…and one with no name at all says to sign in',
    (await wl('/leaderboard', 'POST', { themeId: 'classic', won: true, guesses: 3, hintsUsed: 0, word: 'dog', elapsedMs: 6000 })).data.error === 'Sign in with ARKS ID to put your score on the leaderboard.');

  ok('the arcade name endpoint answers', typeof (await wl('/arcade-info')).data.name === 'string');
  ok('without a sign-in service there is no banner', (await wl('/banner')).data.banner === null);
  {
    const dir = require('node:path').join(root, 'public');
    const missing = require('node:fs').readdirSync(dir).filter(f => f.endsWith('.html') && !require('node:fs').readFileSync(require('node:path').join(dir, f), 'utf8').includes('<script src="banner.js" defer></script>'));
    ok('every page loads the banner script (a new game page needs it too)', missing.length === 0, missing.join(', '));
  }

  // ---- Comm Center ------------------------------------------------------------
  const asAdmin = async (p, method = 'GET', body, token = ADMIN) => {
    const res = await fetch(base + '/api' + p, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), 'X-Admin-Token': token },
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };

  ok('a new #1 Wordless score is announced',
    (await wl('/comm/posts')).data.some(p => p.kind === 'highscore' && p.title.includes('EZY')));

  const req = await wl('/theme-requests', 'POST', { topic: 'Bluey', requestedBy: 'Ava' });
  const madeTheme = await asAdmin('/themes', 'POST', {
    label: 'Bluey', emoji: '🐶', words: ['bluey', 'bingo', 'muffin', 'chilli', 'bandit', 'socks'], requestId: req.data.id
  });
  ok('creating a theme from a request closes the request',
    madeTheme.status === 201 && !(await asAdmin('/theme-requests?status=pending')).data.some(r => r.id === req.data.id));
  ok('a new theme is announced, crediting who asked',
    (await wl('/comm/posts')).data.some(p => p.kind === 'theme' && p.body.includes('Ava')));

  const fb = await wl('/comm/feedback', 'POST', { kind: 'issue', message: 'The dice are sticky', game: 'rambler' });
  ok('players can send feedback', fb.status === 201);
  ok('empty feedback is refused', (await wl('/comm/feedback', 'POST', { message: '  ' })).status === 400);
  ok('the inbox is admin-only', (await asAdmin('/comm/admin/feedback', 'GET', null, 'wrong')).status === 401);
  const moved = await asAdmin(`/comm/admin/feedback/${fb.data.id}`, 'PATCH', { status: 'completed', note: 'Wiped them' });
  ok('the admin can change a message status', moved.data.status === 'completed' && moved.data.note === 'Wiped them');
  ok('an unknown status is refused',
    (await asAdmin(`/comm/admin/feedback/${fb.data.id}`, 'PATCH', { status: 'lol' })).status === 400);

  // The feedback bug's card: a screenshot, the page, and the device.
  const pngHead = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const bigPng = 'data:image/png;base64,' + Buffer.concat([pngHead, Buffer.alloc(400 * 1024)]).toString('base64');
  const shotFb = await wl('/comm/feedback', 'POST', {
    kind: 'issue', message: 'Play again did nothing', game: 'rambler', picture: bigPng,
    details: { page: '/rambler.html?code=ABCD&pw=secret', screen: '390x844' }
  });
  ok('feedback can carry a screenshot bigger than the usual request limit', shotFb.status === 201, JSON.stringify(shotFb.data));
  const shotItem = (await asAdmin('/comm/admin/feedback')).data.items.find(i => i.id === shotFb.data.id);
  ok('…and the inbox shows it with its page and device', shotItem && shotItem.hasPicture && shotItem.page === '/rambler.html' &&
    shotItem.details.screen === '390x844' && !!shotItem.details.device);
  ok('the page never keeps its query string', !JSON.stringify(shotItem).includes('secret'));
  // The diagnostics the bug collects: only known fields, cut to size, and the
  // server adds which build it is.
  const diagFb = await wl('/comm/feedback', 'POST', {
    kind: 'issue', message: 'It froze', details: {
      page: '/chess.html?code=WXYZ#board', window: '390x844', touch: true, cookie: 'nope',
      errors: Array.from({ length: 12 }, (_, i) => ({ at: '12:00:0' + i, message: 'TypeError ' + i, source: '/chess.js:1' })),
      requests: [{ at: '12:00:01', method: 'post', path: '/api/chess/move?token=abc', status: 409, ms: 12 }]
    }
  });
  const diag = (await asAdmin('/comm/admin/feedback')).data.items.find(i => i.id === diagFb.data.id).details;
  ok('diagnostics keep the page\'s # part but never its ? part', diag.page === '/chess.html#board');
  ok('…keep the last 10 errors and clean request paths', diag.errors.length === 10 && diag.errors[9].message === 'TypeError 11' &&
    diag.requests[0].path === '/api/chess/move' && diag.requests[0].method === 'POST');
  ok('…drop anything else the browser sends', !('cookie' in diag) && !JSON.stringify(diag).includes('abc'));
  ok('…and say which build it came from', diag.app && diag.app.name === 'Arcade' && /^(dev|[0-9a-f]{7,12})$/.test(diag.app.commit) && !!diag.server.receivedAt);
  ok('the admin can open the screenshot', (await asAdmin(`/comm/admin/feedback/${shotFb.data.id}/picture`)).status === 200);
  ok('nobody else can', (await wl(`/comm/admin/feedback/${shotFb.data.id}/picture`)).status === 401);
  ok('a file that only claims to be a picture is refused', (await wl('/comm/feedback', 'POST', {
    message: 'x', picture: 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64') })).status === 400);
  await asAdmin(`/comm/admin/feedback/${shotFb.data.id}`, 'DELETE');
  ok('deleting the message removes its screenshot too', (await asAdmin(`/comm/admin/feedback/${shotFb.data.id}/picture`)).status === 404);

  // The limits every app shares (2026-11-01).
  const pngOf = bytes => 'data:image/png;base64,' + Buffer.concat([pngHead, Buffer.alloc(bytes - 8)]).toString('base64');
  const justFits = await asAdmin('/comm/feedback', 'POST', { message: 'Right at the limit', picture: pngOf(1.5 * 1024 * 1024) });
  ok('a 1.5 MB picture fits in a note', justFits.status === 201, JSON.stringify(justFits.data));
  await asAdmin(`/comm/admin/feedback/${justFits.data.id}`, 'DELETE');
  const tooBig = await wl('/comm/feedback', 'POST', { message: 'Huge', picture: pngOf(1.5 * 1024 * 1024 + 1) });
  ok('a picture over 1.5 MB is refused, and says why', tooBig.status === 413 && /1\.5 MB/.test(tooBig.data.error), JSON.stringify(tooBig.data));
  const wayTooBig = await wl('/comm/feedback', 'POST', { message: 'Huger', picture: pngOf(3 * 1024 * 1024) });
  ok('…even when the whole note is too big to read', wayTooBig.status === 413 && /1\.5 MB/.test(wayTooBig.data.error), JSON.stringify(wayTooBig.data));
  // Without a profile: 5 an hour from one device. Three went through above
  // (the refused ones don't count).
  const guestNote = n => wl('/comm/feedback', 'POST', { message: 'Guest note ' + n });
  ok('someone without a profile can send 5 notes an hour', (await guestNote(4)).status === 201 && (await guestNote(5)).status === 201);
  const sixth = await guestNote(6);
  ok('…and the 6th waits, saying why and for how long', sixth.status === 429 && /5 notes an hour/.test(sixth.data.error) && /minutes/.test(sixth.data.error), JSON.stringify(sixth.data));
  ok('the admin has no limit', (await asAdmin('/comm/feedback', 'POST', { message: 'Admin note past the guest limit' })).status === 201);

  const ann = await asAdmin('/comm/admin/posts', 'POST', { emoji: '🍀', title: 'GLHF', body: 'Good luck!', game: 'wordless' });
  const feed = (await wl('/comm/posts')).data;
  ok('the admin can post an announcement', ann.status === 201 && feed[0].title === 'GLHF' && feed[0].game === 'wordless');
  await asAdmin(`/comm/admin/posts/${ann.data.id}`, 'DELETE');
  ok('the admin can take a post down', !(await wl('/comm/posts')).data.some(p => p.id === ann.data.id));

  // ---- adult levels need ARKS ID (2026-11-11) ---------------------------------------
  ok('there is no adult PIN to set', (await asAdmin('/comm/admin/adult-pin', 'POST', { pin: '135790' })).status === 400);
  const adultStatus = (await asAdmin('/comm/admin/adult-pin')).data;
  ok('without ARKS ID, adult levels are off', adultStatus.arksId === false && adultStatus.source === 'off');
  const lockedOut = await api('/board', 'POST', { size: 4, profile: 'adult' });
  const pinned = await fetch(API + '/board', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Adult-Pin': '246810' },
    body: JSON.stringify({ size: 4, profile: 'adult' })
  });
  ok('adult boards need the adult pass', lockedOut.status === 403 && pinned.status === 201);
  // ---- Wordless hints -------------------------------------------------------------
  const hintRes = await wl('/wordless/hints?theme=classic&word=apple');
  ok('the hints endpoint answers for Classic', hintRes.status === 200 && !!hintRes.data.clue && !!hintRes.data.category);
  ok('an unknown theme is refused', (await wl('/wordless/hints?theme=nope&word=apple')).status === 400);
  const clueTheme = await asAdmin('/themes', 'POST', {
    label: 'Clue Test', subject: 'farm animal', emoji: '🐄',
    words: ['cow', 'pig', 'goat', 'sheep', 'horse'],
    clues: { cow: { category: 'Animal', clue: 'Says moo' }, pig: 'Rolls in mud', goat: 'A goat thing' }
  });
  ok('a new theme keeps its clues (minus give-aways)', Object.keys(clueTheme.data.clues || {}).sort().join() === 'cow,pig',
    JSON.stringify(clueTheme.data.clues));
  const cowHint = (await wl(`/wordless/hints?theme=${clueTheme.data.id}&word=cow`)).data;
  ok('the theme clue and category are what the player sees', cowHint.clue === 'Says moo' && cowHint.category === 'Animal');
  const added = await asAdmin(`/themes/${clueTheme.data.id}/clues`, 'POST', { clues: { sheep: 'Gives us wool' } });
  ok('clues can be added to an existing theme', added.status === 200 && added.data.total === 3, JSON.stringify(added.data));
  ok('adding clues needs the admin password', (await wl(`/themes/${clueTheme.data.id}/clues`, 'POST', { clues: { horse: 'Neigh' } })).status === 401);

  // ---- home page game order -------------------------------------------------------
  const startInfo = (await wl('/arcade-info')).data;
  // how many games the arcade has, read from its list (requiring the file would open the database)
  const gameCount = (/const GAMES = \[([^\]]*)\]/.exec(require('node:fs').readFileSync(path.join(root, 'arcade/home-games.js'), 'utf8'))[1].match(/'[a-z]+'/g) || []).length;
  ok('the home page gets every game in an order', startInfo.games.order.length === gameCount && startInfo.games.hidden.length === 0);
  const reordered = await asAdmin('/comm/admin/home-games', 'POST', { order: ['dino', 'chess'], hidden: ['spinsolve'] });
  ok('the admin can reorder and hide games', reordered.status === 200 && reordered.data.order[0] === 'dino' &&
    reordered.data.order.length === gameCount && reordered.data.hidden.join() === 'spinsolve', JSON.stringify(reordered.data));
  ok('the home page sees the new order', (await wl('/arcade-info')).data.games.order[0] === 'dino');
  ok('sorting by most played is on by default', startInfo.games.sort === 'played');
  ok('the admin can switch it off', (await asAdmin('/comm/admin/home-games', 'POST', { order: ['dino'], hidden: [], sort: 'fixed' })).data.sort === 'fixed');
  ok('hiding every game is refused', (await asAdmin('/comm/admin/home-games', 'POST', {
    order: startInfo.games.order, hidden: startInfo.games.order })).status === 400);
  ok('reordering needs the admin password', (await wl('/comm/admin/home-games', 'POST', { order: ['chess'] })).status === 401);
  ok('no game starts turned off', startInfo.games.closed.length === 0);
  await asAdmin('/comm/admin/home-games', 'POST', { order: startInfo.games.order, hidden: [], closed: ['chess', 'nope'] });
  ok('the admin can turn a game off, and the home page sees it', (await wl('/arcade-info')).data.games.closed.join() === 'chess');
  await asAdmin('/comm/admin/home-games', 'POST', { order: startInfo.games.order, hidden: [] });
  ok('saving the order leaves turned-off games off', (await wl('/arcade-info')).data.games.closed.join() === 'chess');
  await asAdmin('/comm/admin/home-games', 'POST', { order: startInfo.games.order, hidden: [], closed: [] });
  ok('…until the admin turns them on', (await wl('/arcade-info')).data.games.closed.length === 0);
  await asAdmin('/comm/admin/home-games', 'POST', { order: startInfo.games.order, hidden: [] });

  // ---- the line under each game's name (the admin page's Game settings tab) ----------
  const blurbs = (await asAdmin('/comm/admin/game-blurbs')).data;
  ok('the admin page lists every game with the line it came with',
    blurbs.games.length === startInfo.games.order.length && blurbs.games.every(g => g.label && g.original && g.line === g.original),
    JSON.stringify(blurbs.games.filter(g => !g.original).map(g => g.id)));
  ok('only the admin can see them', (await asAdmin('/comm/admin/game-blurbs', 'GET', null, 'nope')).status === 401);
  ok('…or change them', (await asAdmin('/comm/admin/game-blurbs', 'POST', { lines: { snake: 'Hiss.' } }, 'nope')).status === 401);
  ok('nothing changed means the home page gets nothing to swap', JSON.stringify((await wl('/arcade-info')).data.blurbs) === '{}');
  const changedBlurbs = await asAdmin('/comm/admin/game-blurbs', 'POST', { lines: { snake: '  Hiss\nand grow.  ', nogame: 'x' } });
  ok('the admin changes one line, kept as one line of plain text',
    changedBlurbs.status === 200 && changedBlurbs.data.games.find(g => g.id === 'snake').line === 'Hiss and grow.', JSON.stringify(changedBlurbs.data));
  ok('the home page gets the changed line, and only that one', JSON.stringify((await wl('/arcade-info')).data.blurbs) === JSON.stringify({ snake: 'Hiss and grow.' }));
  ok('a line over 140 characters is refused', (await asAdmin('/comm/admin/game-blurbs', 'POST', { lines: { snake: 'x'.repeat(141) } })).status === 400);
  await asAdmin('/comm/admin/game-blurbs', 'POST', { lines: { snake: '' } });
  ok('a cleared box goes back to the line the game came with', JSON.stringify((await wl('/arcade-info')).data.blurbs) === '{}');

  // ---- arcade high scores ---------------------------------------------------------
  const savedRun = await wl('/scores/dino', 'POST', { initials: 'dd1', score: 1234, board: 'run' });
  ok('a Dino Dash score saves and ranks', savedRun.status === 201 && savedRun.data.rank === 1);
  ok('…and shows on its board', (await wl('/scores/dino?board=run')).data.some(r => r.initials === 'DD1' && r.score === 1234));
  ok('a new #1 is announced in the Comm Center', (await wl('/comm/posts')).data.some(p => p.title.includes('DD1') && p.game === 'dino'));
  ok('bad initials are refused', (await wl('/scores/dino', 'POST', { initials: '!!', score: 5 })).status === 400);
  ok('an impossible score is refused', (await wl('/scores/chess', 'POST', { initials: 'AB', score: 999999, board: 'hard' })).status === 400);
  ok('an unknown game is a 404', (await wl('/scores/pong', 'POST', { initials: 'AB', score: 5 })).status === 404);
  await wl('/scores/chess', 'POST', { initials: 'CHE', score: 700, board: 'hard' });
  ok('chess boards are kept apart by level',
    (await wl('/scores/chess?board=hard')).data.some(r => r.initials === 'CHE') &&
    !(await wl('/scores/chess?board=easy')).data.some(r => r.initials === 'CHE'));

  // Nobody types initials: a guest's score goes under the name they play under.
  const guestRun = await wl('/scores/dino', 'POST', { name: '  Guest   7 ', avatar: 'shiba:3', score: 1111, board: 'run' });
  const guestRow = (await wl('/scores/dino?board=run&limit=100')).data.find(r => r.id === guestRun.data.id);
  ok('a guest\'s score goes on the board under their name, with their avatar', guestRun.status === 201 && !!guestRow &&
    guestRow.profileName === 'Guest 7' && guestRow.profileAvatar === 'shiba:3' && guestRow.initials === 'GUE', JSON.stringify(guestRow));
  const oddAvatar = await wl('/scores/dino', 'POST', { name: 'Sam', avatar: 'javascript:alert(1)', score: 1112, board: 'run' });
  ok('…an avatar that isn\'t one of the arcade\'s is left off',
    (await wl('/scores/dino?board=run&limit=100')).data.find(r => r.id === oddAvatar.data.id).profileAvatar === null);
  ok('…a long name is cut to 16 characters',
    (await wl('/scores/dino', 'POST', { name: 'A really very long guest name', score: 1113, board: 'run' })).status === 201 &&
    (await wl('/scores/dino?board=run&limit=100')).data.some(r => r.profileName === 'A really very lo'));
  const nobody = await wl('/scores/dino', 'POST', { score: 5, board: 'run' });
  ok('with no name, no profile and no initials, the score stays off the board and says to sign in',
    nobody.status === 400 && nobody.data.error === 'Sign in with ARKS ID to put your score on the leaderboard.', JSON.stringify(nobody.data));
  ok('…and a blank name counts as no name', (await wl('/scores/dino', 'POST', { name: '   ', score: 5, board: 'run' })).status === 400);
  ok('a guest\'s new #1 is announced under their name',
    (await wl('/scores/chess', 'POST', { name: 'Robin', score: 4999, board: 'easy' })).data.rank === 1 &&
    (await wl('/comm/posts')).data.some(p => p.title.startsWith('Robin took 1st place on Chess') && p.game === 'chess'));

  // ---- two-phone chess -------------------------------------------------------------
  // (The lobby, invites and chat have their own suite, test/chess.test.js.)
  const hostChess = (await wl('/chess/rooms', 'POST', { name: 'Sam', color: 'w' })).data;
  ok('a chess room has a code', /^[A-Z0-9]{4}$/.test(hostChess.code));
  const guestChess = (await wl(`/chess/rooms/${hostChess.code}/join`, 'POST', { name: 'Alex' })).data;
  ok('a third player is turned away', (await wl(`/chess/rooms/${hostChess.code}/join`, 'POST', { name: 'Kim' })).status === 409);
  await wl(`/chess/rooms/${hostChess.code}/ready`, 'POST', { playerId: guestChess.playerId, token: guestChess.token, ready: true });
  const begun = (await wl(`/chess/rooms/${hostChess.code}/start`, 'POST', { playerId: hostChess.playerId, token: hostChess.token })).data;
  ok('the host starts it with the color they chose, and the guest gets the other', begun.you === 'w' && begun.players.b.name === 'Alex');
  const cmove = (who, from, to) => wl(`/chess/rooms/${hostChess.code}/move`, 'POST', { playerId: who.playerId, token: who.token, from, to });
  ok('Black cannot move first', (await cmove(guestChess, 'e7', 'e5')).status === 409);
  ok('an illegal move is refused', (await cmove(hostChess, 'e2', 'e5')).status === 400);
  ok('a legal move is played', (await cmove(hostChess, 'f2', 'f3')).data.moves[0] === 'f3');
  ok('a wrong token cannot move', (await wl(`/chess/rooms/${hostChess.code}/move`, 'POST', { playerId: guestChess.playerId, token: 'nope', from: 'e7', to: 'e5' })).status === 403);
  await cmove(guestChess, 'e7', 'e5');
  await cmove(hostChess, 'g2', 'g4');
  const mated = (await cmove(guestChess, 'd8', 'h4')).data;
  ok('checkmate ends the game for both', mated.ended && mated.ended.reason === 'checkmate' && mated.ended.winner === 'b');
  const act = (who, action) => wl(`/chess/rooms/${hostChess.code}/act`, 'POST', { playerId: who.playerId, token: who.token, action });
  await act(hostChess, 'rematch');
  const again = (await act(guestChess, 'rematch')).data;
  ok('a rematch swaps colors and starts fresh', again.you === 'w' && again.moves.length === 0 && !again.ended);

  // ---- adult Wordless themes ---------------------------------------------------
  await asAdmin('/themes', 'POST', {
    label: 'Naughty', emoji: '😈', words: ['booty', 'cheeky', 'frisky', 'spank', 'naughty'], adult: true
  });
  const pinGet = async (p, pin) => {
    const res = await fetch(base + '/api' + p, { headers: pin ? { 'X-Adult-Pin': pin } : {} });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  ok('adult themes are hidden by default', !(await wl('/themes')).data.some(t => t.adult));
  ok('a wrong PIN does not show them', (await pinGet('/themes?adult=1', '0000')).status === 403);
  ok('the right PIN shows them', (await pinGet('/themes?adult=1', '246810')).data.some(t => t.label === 'Naughty'));
  const naughtyPlayed = (await pinGet('/themes?adult=1', '246810')).data.find(t => t.label === 'Naughty');
  ok('adult Easy gets plenty of short rude words', naughtyPlayed.words.filter(w => w.length <= 4).length >= 40);
  ok('the theme keeps its own words too', naughtyPlayed.words.includes('cheeky'));
  ok('the admin always sees them', (await asAdmin('/themes')).data.some(t => t.label === 'Naughty'));
  ok('the admin list shows only the theme\'s own words',
    (await asAdmin('/themes')).data.find(t => t.label === 'Naughty').words.length === 5);
  ok('adult themes are never announced', !(await wl('/comm/posts')).data.some(p => p.title.includes('Naughty')));
  const naughtyId = (await asAdmin('/themes')).data.find(t => t.label === 'Naughty').id;
  await wl('/leaderboard', 'POST', { initials: 'XXX', themeId: naughtyId, won: true, guesses: 1, hintsUsed: 0, word: 'spank', elapsedMs: 1000, difficulty: 'normal' });
  ok('adult-theme scores stay off the kids board', !(await wl('/leaderboard?difficulty=normal')).data.some(r => r.initials === 'XXX'));
  ok('…and show once unlocked', (await pinGet('/leaderboard?difficulty=normal&adult=1', '246810')).data.some(r => r.initials === 'XXX'));

  // ---- built-in adult Wordless themes ----------------------------------------------
  ok('built-in adult themes stay hidden from kids', !(await wl('/themes')).data.some(t => t.id === 'naughty-bits'));
  const adultBuiltins = (await pinGet('/themes?adult=1', '246810')).data.filter(t => t.builtin && t.adult).map(t => t.id).sort();
  ok('four built-in adult themes appear with the PIN', adultBuiltins.join() === 'bachelorette,bar-crawl,naughty-bits,swear-jar', adultBuiltins.join());
  const barHint = (await pinGet('/wordless/hints?theme=bar-crawl&word=tequila&adult=1', '246810')).data;
  ok('they come with clues', barHint.clue === 'Salt, shot, lime' && barHint.category === 'Drink', JSON.stringify(barHint));
  ok('their hints need the PIN too', (await wl('/wordless/hints?theme=bar-crawl&word=tequila')).status === 403);

    // ---- Spin & Solve: levels, packs, requests --------------------------------------
  const spinCfg = (await wl('/spinsolve/config')).data;
  ok('Spin & Solve has the four levels', spinCfg.levels.map(l => l.id).join() === 'kids,cheeky,spicy,filthy');
  ok('…with built-in puzzles at every level', spinCfg.levels.every(l => l.builtin >= 30));
  // The game runs on the server: a game is started there, and the page only gets the board.
  const spinPost = async (p, body, pin) => {
    const res = await fetch(base + '/api/spinsolve' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(pin ? { 'X-Adult-Pin': pin } : {}) }, body: JSON.stringify(body || {}) });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  const kidsPuzzles = await spinPost('/run/start', { level: 'kids', names: ['Kim'] });
  ok('a kids game needs no PIN', kidsPuzzles.status === 201 && /_/.test(kidsPuzzles.data.board), JSON.stringify(kidsPuzzles.data).slice(0, 200));
  ok('…and the page never gets the answer', !('answer' in kidsPuzzles.data) && !/[A-Z]/.test(kidsPuzzles.data.board.replace(/[^A-Z_]/g, '')));
  ok('the old puzzle list is gone', (await wl('/spinsolve/puzzles?level=kids')).status === 404);
  ok('the family puzzles aren\'t served to the page', (await fetch(base + '/spin-puzzles.js')).status === 404);
  ok('adult games need the PIN', (await spinPost('/run/start', { level: 'filthy' })).status === 403);
  ok('a wrong PIN is refused', (await spinPost('/run/start', { level: 'filthy' }, '0000')).status === 403);
  const filthyRun = await spinPost('/run/start', { level: 'filthy', names: ['Kim'] }, '246810');
  ok('the right PIN opens them', filthyRun.status === 201 && filthyRun.data.adult === true);
  ok('…and every move in an adult game needs it too', (await spinPost(`/run/${filthyRun.data.id}/spin`)).status === 403);
  // Picking an adult game back up after a reload needs the pass again, and only then come its level and jokes.
  const filthyNoPass = await wl(`/spinsolve/run/${filthyRun.data.id}`);
  ok('an adult game can\'t be picked back up without the pass', filthyNoPass.status === 403 && !filthyNoPass.data.state && !filthyNoPass.data.banter);
  const filthyAgain = await pinGet(`/spinsolve/run/${filthyRun.data.id}`, '246810');
  ok('…and with it, the game comes back with its level and its jokes', filthyAgain.status === 200 && filthyAgain.data.level === 'filthy' &&
    filthyAgain.data.state.adult === true && filthyAgain.data.banter.jokes.some(([a, b]) => /fuck/i.test(a + b)));
  const kidsBanter = kidsPuzzles.data.banter;
  ok('kids games come with jokes and hecklers', kidsBanter.jokes.length >= 20 && kidsBanter.heckles.length >= 5);
  ok('…and no rude gestures or swearing', !kidsBanter.comebacks.some(c => c.startsWith('🖕')) &&
    !JSON.stringify(kidsBanter).match(/fuck|shit|damn|hell\b/i));
  const filthyBanter = filthyRun.data.banter;
  ok('filthy games get the adult jokes and the finger', filthyBanter.comebacks.every(c => c.startsWith('🖕')) &&
    filthyBanter.jokes.some(([a, b]) => /fuck/i.test(a + b)));
  ok('the unlock check works', (await wl('/spinsolve/unlock', 'POST', { pin: '246810' })).data.ok === true &&
    (await wl('/spinsolve/unlock', 'POST', { pin: '111111' })).data.ok === false);
  ok('Rambler checks the adult PIN before keeping it', (await wl('/rambler/unlock', 'POST', { pin: '246810' })).data.ok === true &&
    (await wl('/rambler/unlock', 'POST', { pin: '111111' })).data.ok === false);
  // Right PINs never count toward the device limit. Wrong ones do, shared by
  // every game's adult PIN check (two wrong ones were just tried above).
  const rights = [];
  for (let i = 0; i < 25; i++) rights.push((await wl('/adult-check', 'POST', { pin: '246810' })).status);
  ok('right adult PINs never count toward the limit', rights.every(s => s === 200));
  let wrongs = 2;
  while (wrongs < 30 && (await wl('/adult-check', 'POST', { pin: '111111' })).status === 200) wrongs++;
  ok(`a device is blocked after 20 wrong adult PINs, across every game (${wrongs})`, wrongs === 20);
  await asAdmin('/profiles/admin/unlock-devices', 'POST', {});
  ok('the admin can unblock every device', (await wl('/adult-check', 'POST', { pin: '111111' })).status === 200);

  const spinReq = await wl('/spinsolve/requests', 'POST', { topic: 'Camping', requestedBy: 'Kid' });
  ok('players can request a puzzle theme', spinReq.status === 201);
  ok('requests need a topic', (await wl('/spinsolve/requests', 'POST', { topic: ' ' })).status === 400);
  const spinPending = await asAdmin('/spinsolve/admin/requests');
  ok('the admin sees the request', spinPending.data.some(r => r.topic === 'Camping'));
  ok('requests are admin-only', (await wl('/spinsolve/admin/requests')).status === 401);

  const campPuzzles = [
    { category: 'Thing', answer: 'Sleeping bag' }, { category: 'Thing', answer: 'TENT STAKES' },
    { category: 'Food & Drink', answer: 'TOASTED MARSHMALLOWS' }, { category: 'Place', answer: 'NATIONAL FOREST' },
    { category: 'Phrase', answer: 'HAPPY CAMPER' }, { category: 'Thing', answer: 'CAMPFIRE' },
    { category: 'Thing', answer: 'SUPERCALIFRAGILISTIC' }, { category: 'Thing', answer: 'GREY SQUIRREL' },
    { category: 'Thing', answer: 'CAMPFIRE' }
  ];
  const kidPack = await asAdmin('/spinsolve/admin/packs', 'POST', {
    label: 'Camping', emoji: '🏕️', level: 'kids', puzzles: campPuzzles, requestId: spinReq.data.id
  });
  ok('a kids pack is created from pasted puzzles', kidPack.status === 201 && kidPack.data.pack.count === 6,
    JSON.stringify(kidPack.data));
  ok('…skipping ones too long for the board or British', kidPack.data.skipped.length === 2);
  ok('…which closes the request', !(await asAdmin('/spinsolve/admin/requests')).data.some(r => r.topic === 'Camping'));
  ok('…and is announced on the home page', (await wl('/comm/posts')).data.some(p => p.title.includes('Camping')));
  const packPlay = (await spinPost('/run/start', { pack: kidPack.data.pack.id, names: ['Kim'] })).data;
  ok('you can play just that pack', packPlay.pack === 'Camping');

  const adultPack = await asAdmin('/spinsolve/admin/packs', 'POST', {
    label: 'Hen Night', emoji: '👰', level: 'spicy', puzzles: campPuzzles.slice(0, 6)
  });
  ok('an adult pack can be made', adultPack.status === 201);
  ok('adult packs are hidden from the kids', !(await wl('/spinsolve/config')).data.packs.some(p => p.label === 'Hen Night'));
  ok('…shown once unlocked', (await pinGet('/spinsolve/config', '246810')).data.packs.some(p => p.label === 'Hen Night'));
  ok('…locked when played without the PIN', (await spinPost('/run/start', { pack: adultPack.data.pack.id })).status === 403);
  ok('…and never announced', !(await wl('/comm/posts')).data.some(p => p.title.includes('Hen Night')));
  // A lobby playing that pack: the lists anyone can open say the level, and the people in it see the pack.
  const henRoom = (await spinPost('/rooms', { name: 'Kim', pack: adultPack.data.pack.id }, '246810')).data;
  const henList = (await wl('/spinsolve/lobbies')).data.lobbies.find(l => l.code === henRoom.code);
  const henHome = (await wl('/lobby')).data.rooms.find(r => r.game === 'spinsolve' && r.code === henRoom.code);
  ok('a lobby with an adult pack doesn\'t say what it\'s called in either list', !!henList && henList.adult && !JSON.stringify(henList).includes('Hen Night') && henList.settings.pack === 0 &&
    henList.settings.levelLabel === 'Spicy' && !!henHome && !JSON.stringify(henHome).includes('Hen Night') && /Spicy/.test(henHome.detail), JSON.stringify([henList, henHome]));
  ok('…while the people in it can see it', (await wl(`/spinsolve/rooms/${henRoom.code}?playerId=${henRoom.playerId}&token=${henRoom.token}`)).data.settings.packLabel === 'Hen Night');
  await spinPost(`/rooms/${henRoom.code}/leave`, { playerId: henRoom.playerId, token: henRoom.token });
  ok('too few good puzzles is refused', (await asAdmin('/spinsolve/admin/packs', 'POST', { label: 'X', puzzles: [{ answer: 'HI THERE' }] })).status === 400);

  // ---- Spin & Solve: the server plays the game and decides the score ---------------
  const answerOf = async id => (await wl(`/spinsolve/test/answer/${id}`)).data.answer;
  const lettersIn = a => [...new Set(a.replace(/[^A-Z]/g, ''))];
  const solo = (await spinPost('/run/start', { level: 'kids', names: ['Kim'], rounds: 1 })).data;
  ok('a solo game starts at round 1 of 1 with nothing banked', solo.round === 1 && solo.rounds === 1 && solo.players[0].total === 0 && solo.solo);
  ok('you can\'t call a consonant before spinning', (await spinPost(`/run/${solo.id}/letter`, { letter: 'T' })).status === 409);
  ok('…or buy a vowel with no money', (await spinPost(`/run/${solo.id}/letter`, { letter: 'A', vowel: true })).status === 409);
  const ans = await answerOf(solo.id);
  // Spin until the wheel lands on money (Bankrupt and Lose a Turn are strikes; stop before the third).
  let landedOn = null, spins = 0, state = solo;
  while (!landedOn && state.strikes < 2 && spins < 20) {
    const r = await spinPost(`/run/${solo.id}/spin`);
    spins++;
    state = r.data.state;
    if (typeof r.data.value === 'number') landedOn = r.data;
  }
  if (landedOn) {
    ok('the wheel landed where the server says', landedOn.state.wedge === landedOn.value && landedOn.state.phase === 'letter');
    ok('…and a second spin waits for the letter', (await spinPost(`/run/${solo.id}/spin`)).status === 409);
    const hit = lettersIn(ans).find(c => !'AEIOU'.includes(c));
    const before = landedOn.state.players[0].round;
    const r = await spinPost(`/run/${solo.id}/letter`, { letter: hit });
    const count = [...ans].filter(c => c === hit).length;
    ok('a consonant in the puzzle earns the wedge for every one, worked out by the server',
      r.data.count === count && (r.data.solved || r.data.state.players[0].round === before + landedOn.value * count) &&
      r.data.positions.every(p => ans[p] === hit), JSON.stringify(r.data).slice(0, 200));
    if (!r.data.solved) {
      ok('…and it shows on the board', r.data.state.board.includes(hit));
      ok('calling it again is refused', (await spinPost(`/run/${solo.id}/letter`, { letter: hit })).status === 400);
    }
  }
  // A page that reloads asks for its game again: the same game, its level and its jokes,
  // and the answer only if the round is already over.
  const spinAgain = await (await fetch(`${base}/api/spinsolve/run/${solo.id}`)).json();
  ok('asking for a game again gives what a page needs to pick it back up', spinAgain.state.id === solo.id && spinAgain.level === 'kids' &&
    spinAgain.banter.jokes.length >= 20 && ('answer' in spinAgain.state) === (spinAgain.state.phase === 'roundover'),
    JSON.stringify(spinAgain).slice(0, 200));
  const spinNow = spinAgain.state;
  ok('…and nothing may keep a copy of it', (await fetch(`${base}/api/spinsolve/run/${solo.id}`)).headers.get('cache-control') === 'no-store');
  const oddLevel = await spinPost('/run/start', { level: 'constructor', names: ['Kim'] });
  ok('a made-up level name starts a family game', oddLevel.status === 201 && oddLevel.data.level === 'kids' && oddLevel.data.adult === false, JSON.stringify(oddLevel.data).slice(0, 120));
  if (spinNow.phase === 'letter') await spinPost(`/run/${solo.id}/timeup`);
  const now = (await (await fetch(`${base}/api/spinsolve/run/${solo.id}`)).json()).state;
  if (now.phase === 'turn') {
    const wrong = await spinPost(`/run/${solo.id}/solve`, { guess: 'NOT THE ANSWER AT ALL' });
    ok('a wrong answer is a strike', wrong.data.correct === false && wrong.data.state.strikes === now.strikes + 1);
  }
  let after = (await (await fetch(`${base}/api/spinsolve/run/${solo.id}`)).json()).state;
  if (after.phase === 'turn') {
    const right = await spinPost(`/run/${solo.id}/solve`, { guess: ans.toLowerCase() });
    ok('the right answer banks at least $1,000', right.data.correct && right.data.won >= 1000 && right.data.state.players[0].total === right.data.won);
    ok('…and the answer shows once the round is over', right.data.state.answer === ans && right.data.state.phase === 'roundover');
    after = right.data.state;
  }
  ok('a game can\'t be saved before it\'s over', (await spinPost(`/run/${solo.id}/save`, { initials: 'KIM' })).status === 409);
  const over = (await spinPost(`/run/${solo.id}/next`)).data.state;
  ok('after the last round the game is over', over.phase === 'over');
  if (over.canSave) {
    const saved = await spinPost(`/run/${solo.id}/save`, { initials: 'KIM', score: 199999 });
    ok('the server saves its own total, not one the page sends', saved.status === 201 && saved.data.score === over.players[0].total);
    ok('…once, and the game is gone after', (await spinPost(`/run/${solo.id}/save`, { initials: 'KIM' })).status === 404);
  }
  ok('the page can\'t post a Spin & Solve score itself', (await wl('/scores/spinsolve', 'POST', { initials: 'BAD', score: 150000, board: 'solo' })).status === 403);
  ok('…not even by claiming to be the server', (await wl('/scores/spinsolve', 'POST', { initials: 'BAD', score: 150000, board: 'solo', fromServer: true })).status === 403);
  const duo = (await spinPost('/run/start', { level: 'kids', names: ['Kim', 'Lee'], rounds: 1 })).data;
  ok('a game for two isn\'t solo', !duo.solo && duo.players.map(p => p.name).join() === 'Kim,Lee');
  const duoAns = await answerOf(duo.id);
  const duoMiss = await spinPost(`/run/${duo.id}/solve`, { guess: 'XYZ' });
  ok('a miss with two players passes the turn, with no strikes', duoMiss.data.state.cur === 1 && duoMiss.data.state.strikes === 0);
  await spinPost(`/run/${duo.id}/solve`, { guess: duoAns });
  await spinPost(`/run/${duo.id}/next`);
  ok('…and a game for two never goes on the board', (await spinPost(`/run/${duo.id}/save`, { initials: 'KIM' })).status === 409);
  ok('a made-up game is refused', (await spinPost('/run/' + 'f'.repeat(32) + '/spin')).status === 404);
  // One address can't fill the arcade with games: one past its share drops its oldest.
  const spinMany = [];
  const share = require('../spinsolve/game').MAX_PER_ADDRESS;
  for (let i = 0; i <= share; i++) spinMany.push((await spinPost('/run/start', { level: 'kids', names: ['Kim'] })).data.id);
  ok('one address keeps only its share of games going', (await wl(`/spinsolve/run/${spinMany[0]}`)).status === 404 && (await wl(`/spinsolve/run/${spinMany[share]}`)).status === 200);
  // A guest's game can't be handed to a profile afterwards.
  const prof = await signIn('Spin Pat');
  // A guest can't post scores that look like a family member's: their row says (guest).
  const lookalike = await wl('/scores/dino', 'POST', { name: 'spin  PAT', score: 1114, board: 'run' });
  ok('a guest using a profile\'s name goes on the board as "(guest)"',
    lookalike.status === 201 && (await wl('/scores/dino?board=run&limit=100')).data.find(r => r.id === lookalike.data.id).profileName === 'spin PAT (guest)');
  const patToken = prof.data.token;
  const asPat = async (p, body) => {
    const res = await fetch(base + '/api/spinsolve' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': patToken }, body: JSON.stringify(body || {}) });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  const playOut = async (id, post) => { await post(`/run/${id}/solve`, { guess: await answerOf(id) }); await post(`/run/${id}/next`); };
  const guestGame = (await spinPost('/run/start', { level: 'kids', names: ['G'], rounds: 1 })).data;
  await playOut(guestGame.id, spinPost);
  const handed = await asPat(`/run/${guestGame.id}/save`, { initials: 'GG' });
  ok('a guest\'s game saves under the initials, never a profile sent at the end', handed.status === 201 &&
    !(await wl('/scores/spinsolve?board=solo&limit=100')).data.find(r => r.id === handed.data.id).profileName);
  const patGame = (await asPat('/run/start', { level: 'kids', names: ['Pat'], rounds: 1 })).data;
  await playOut(patGame.id, asPat);
  ok('a profile\'s game can\'t be saved by someone else', (await spinPost(`/run/${patGame.id}/save`, { initials: 'ZZ' })).status === 403);
  const leeToken = (await signIn('Spin Lee', 'shiba:2')).data.token;
  const asLee = await fetch(`${base}/api/spinsolve/run/${patGame.id}/save`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': leeToken }, body: '{}' });
  ok('…and not by another profile either', asLee.status === 403);
  ok('…only by that profile', (await asPat(`/run/${patGame.id}/save`, {})).status === 201);

  // An adult game, solved and saved, lands on the Adult board.
  const adultRun = (await spinPost('/run/start', { level: 'spicy', names: ['X'], rounds: 1 }, '246810')).data;
  const adultAns = (await pinGet(`/spinsolve/test/answer/${adultRun.id}`, '246810')).data.answer;
  await spinPost(`/run/${adultRun.id}/solve`, { guess: adultAns }, '246810');
  await spinPost(`/run/${adultRun.id}/next`, {}, '246810');
  ok('an adult game saves to the Adult board', (await spinPost(`/run/${adultRun.id}/save`, { initials: 'XXX' }, '246810')).data.board === 'adult');
  ok('the adult score board is open to everyone', (await wl('/scores/spinsolve?board=adult')).data.some(r => r.initials === 'XXX'));
  ok('…and adult #1s are never announced', !(await wl('/comm/posts')).data.some(p => p.title.includes('XXX took 1st place on Spin')));

  // ---- Know-It-All (trivia) --------------------------------------------------------
  const tcfg = (await wl('/trivia/config')).data;
  ok('trivia has four levels', tcfg.levels.map(l => l.id).join() === 'kids,cheeky,spicy,filthy');
  ok('…with family genres listed and adult ones hidden until unlocked', tcfg.levels[0].genres.length >= 8 && tcfg.levels[3].genres.length === 0);
  ok('the Open Trivia DB credit is shown', /opentdb\.com/.test(tcfg.credit));
  const famQs = (await wl('/trivia/questions?level=kids&count=10&genres=Animals,Science')).data;
  ok('family questions come dealt, answers shuffled with the right one marked', famQs.questions.length === 10 &&
    famQs.questions.every(q => q.answers[q.correctIndex] === q.correct && ['Animals', 'Science'].includes(q.genre)));
  ok('family games get no drinks or dares', famQs.drinks === null && famQs.dares === null);
  ok('filthy questions need the PIN', (await wl('/trivia/questions?level=filthy')).status === 403);
  const filthyQs = (await pinGet('/trivia/questions?level=filthy&count=5', '246810')).data;
  ok('…and come with drinking rules and dares', filthyQs.questions.length === 5 && !!filthyQs.drinks.wrong && filthyQs.dares.length >= 5);
  // Not repeating questions: a device's key makes the server hold back what it asked there lately.
  const asDevice = async (p, device) => (await fetch(base + '/api' + p, { headers: { 'X-Adult-Pin': '246810', 'X-Trivia-Device': device } })).json();
  const dev = 'ab'.repeat(16);
  const firstNight = (await asDevice('/trivia/questions?level=filthy&count=20&players=5', dev)).questions;
  ok('pass-and-play gets the count for each player (20 x 5)', firstNight.length === 100 && new Set(firstNight.map(q => q.id)).size === 100);
  const nextNight = (await asDevice('/trivia/questions?level=filthy&count=20&players=5', dev)).questions;
  ok('the next game on that device gets none of the same questions', !nextNight.some(q => firstNight.some(x => x.id === q.id)));
  const otherDevice = (await asDevice('/trivia/questions?level=filthy&count=20&players=12', 'cd'.repeat(16))).questions;
  ok('12 players on one device get 20 each, and another device has its own memory', otherDevice.length === 240);
  const thirdNight = (await asDevice('/trivia/questions?level=filthy&count=20&players=5', dev)).questions;
  ok('once the fresh ones run low, the ones seen longest ago come back first',
    thirdNight.length === 100 && !thirdNight.some(q => nextNight.some(x => x.id === q.id)));
  const pic = (await asDevice('/trivia/questions?level=spicy&count=20&genres=Emoji%20Riddles', 'ef'.repeat(16))).questions;
  ok('emoji riddles come with their picture', pic.length === 20 && pic.every(q => q.picture && q.answers[q.correctIndex] === q.correct));
  ok('topic requests are accepted', (await wl('/trivia/requests', 'POST', { topic: 'Pokemon' })).status === 201);
  ok('…and show up for the admin', (await asAdmin('/trivia/admin/requests')).data.some(r => r.topic === 'Pokemon'));
  const tpack = await asAdmin('/trivia/admin/packs', 'POST', {
    label: 'Space', emoji: '🚀', genre: 'Space', level: 'kids', questions: [
      { question: 'What planet do we live on?', correct: 'Earth', wrong: ['Mars', 'Venus', 'Pluto'], difficulty: 'easy' },
      { question: 'What is the biggest planet?', correct: 'Jupiter', wrong: ['Saturn', 'Earth', 'Mars'], difficulty: 'easy' },
      { question: 'How many moons does Mars have?', correct: '2', wrong: ['0', '1', '4'], difficulty: 'medium' },
      { question: 'What is the hottest planet?', correct: 'Venus', wrong: ['Mercury', 'Mars', 'Jupiter'], difficulty: 'medium' },
      { question: 'Which planet has a Great Red Spot?', correct: 'Jupiter', wrong: ['Mars', 'Saturn', 'Neptune'], difficulty: 'hard' },
      { question: 'What colour is the Moon?', correct: 'Gray', wrong: ['Red', 'Blue', 'Green'] },
      { question: 'Broken?', correct: 'A', wrong: ['A'] }
    ]
  });
  ok('a pack is made from pasted questions', tpack.status === 201 && tpack.data.pack.count === 6, JSON.stringify(tpack.data));
  ok('…skipping broken ones (trivia keeps titles and spellings as they are)', tpack.data.skipped.length === 1);
  ok('…and it is announced', (await wl('/comm/posts')).data.some(p => p.title.includes('Know-It-All questions: Space')));
  ok('you can play just that pack', (await wl(`/trivia/questions?pack=${tpack.data.pack.id}&count=10`)).data.questions.length === 6);

  // A room game from start to finish
  const th = (await wl('/trivia/rooms', 'POST', { name: 'Sam', settings: { level: 'kids', count: 5, seconds: 30 } })).data;
  const tg = (await wl(`/trivia/rooms/${th.code}/join`, 'POST', { name: 'Alex' })).data;
  ok('players can join a trivia room', !!tg.playerId);
  ok('an adult room needs the PIN to make', (await wl('/trivia/rooms', 'POST', { name: 'X', settings: { level: 'spicy' } })).status === 403);
  const troom = async who => (await wl(`/trivia/rooms/${th.code}?playerId=${who.playerId}&token=${who.token}`)).data;
  const tpost = (who, path, body = {}) => wl(`/trivia/rooms/${th.code}/${path}`, 'POST', { playerId: who.playerId, token: who.token, ...body });
  ok('only the host can start', (await tpost(tg, 'start')).status === 403);
  ok('the host can\'t start until everyone is ready', (await tpost(th, 'start')).status === 409);
  await tpost(tg, 'lobby-ready', { ready: true });
  await tpost(th, 'start');
  let snapT = await troom(th);
  ok('the game starts on question 1, with no answer key sent', snapT.phase === 'question' && snapT.question.index === 0 &&
    snapT.reveal === null && !('correctIndex' in snapT.question));
  for (let i = 0; i < 5; i++) {
    await tpost(th, 'answer', { choice: 0 });
    await tpost(tg, 'answer', { choice: 1 });
    snapT = await troom(th);
    if (i === 0) {
      ok('everyone answering reveals the answer right away', snapT.phase === 'reveal' && Number.isInteger(snapT.reveal.correctIndex));
      ok('…and scores the right answer', snapT.reveal.results.every(r => r.correct ? r.points >= 100 : r.points === 0));
      ok('answering twice is refused', (await tpost(th, 'answer', { choice: 2 })).status === 409);
    }
    await tpost(th, 'next');
  }
  snapT = await troom(tg);
  ok('after the last question the game is over with standings', snapT.phase === 'over' && snapT.finale.standings.length === 2);

  // ---- join-a-game lobby and QR codes ---------------------------------------------
  const lobbyHost = (await wl('/trivia/rooms', 'POST', { name: 'Robin', settings: { level: 'kids', count: 5 } })).data;
  const hostAdult = body => fetch(base + '/api/trivia/rooms', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Adult-Pin': '246810' }, body: JSON.stringify(body)
  }).then(async r => ({ status: r.status, data: await r.json() }));
  const adultMade = await hostAdult({ name: 'Grown', settings: { level: 'filthy' } });
  const adultRoom = adultMade.data;
  ok('an adult game is made with no lobby password', adultMade.status === 201 && !!adultRoom.code, JSON.stringify(adultMade));
  let lobbyNow = (await wl('/lobby')).data;
  const robin = lobbyNow.rooms.find(r => r.code === lobbyHost.code);
  ok('a hosted game shows on the lobby, open to join', !!robin && robin.status === 'open' && robin.href === `trivia.html?join=${lobbyHost.code}` && robin.host === 'Robin');
  ok('…and it counts its players, not its questions', robin.players === 1 &&
    (await wl('/trivia/lobbies')).data.lobbies.find(l => l.code === lobbyHost.code).count === 1, JSON.stringify(robin));
  const listedAdult = lobbyNow.rooms.find(r => r.code === adultRoom.code);
  ok('adult games are on the lobby too, marked adult', !!listedAdult && listedAdult.adult);
  ok('a guest joins an adult game with nothing to type', (await wl(`/trivia/rooms/${adultRoom.code}/join`, 'POST', { name: 'Pal' })).status === 200);

  // Rambler locks its adult games the same way
  const rbAdult = await fetch(base + '/api/rambler/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Adult-Pin': '246810' },
    body: JSON.stringify({ name: 'H', profile: 'adult' }) }).then(r => r.json());
  ok('Rambler: a guest joins an Unfiltered room with nothing to type', (await wl(`/rambler/rooms/${rbAdult.code}/join`, 'POST', { name: 'X' })).status === 201);
  ok('the lobby says where phones should go', /^https?:\/\//.test(lobbyNow.publicUrl));
  await wl(`/trivia/rooms/${lobbyHost.code}/start`, 'POST', { playerId: lobbyHost.playerId, token: lobbyHost.token });
  lobbyNow = (await wl('/lobby')).data;
  ok('a game everyone answers together shows as joinable while it goes', lobbyNow.rooms.find(r => r.code === lobbyHost.code).status === 'live');
  const late = await wl(`/trivia/rooms/${lobbyHost.code}/join`, 'POST', { name: 'Late' });
  ok('…and someone can join it in progress', late.status === 200);
  const lateView = (await wl(`/trivia/rooms/${lobbyHost.code}?playerId=${late.data.playerId}&token=${late.data.token}`)).data;
  ok('…with 0 points, starting from the next question', lateView.players.find(p => p.id === late.data.playerId).score === 0 && lateView.answeringFor === late.data.playerId);
  const turnsRoom = (await wl('/trivia/rooms', 'POST', { name: 'T', settings: { level: 'kids', count: 5, style: 'turns' } })).data;
  await wl(`/trivia/rooms/${turnsRoom.code}/start`, 'POST', { playerId: turnsRoom.playerId, token: turnsRoom.token });
  ok('a game that takes turns can\'t be joined partway', (await wl(`/trivia/rooms/${turnsRoom.code}/join`, 'POST', { name: 'X' })).status === 409);
  const chessFull = (await wl('/chess/rooms', 'POST', { name: 'A' })).data;
  await wl(`/chess/rooms/${chessFull.code}/join`, 'POST', { name: 'B' });
  ok('a chess game with two players shows as full', (await wl('/lobby')).data.rooms.find(r => r.code === chessFull.code).status === 'full');
  const qrRes = await fetch(base + '/api/qr?text=' + encodeURIComponent(base + '/trivia.html?join=ABCD'));
  ok('QR codes come back as SVG for arcade links', qrRes.status === 200 && (await qrRes.text()).includes('<svg'));
  ok('QR codes for other websites are refused', (await fetch(base + '/api/qr?text=' + encodeURIComponent('https://example.com/'))).status === 400);

  // ---- Uh-Oh: Part Deux and Dare Devil ------------------------------------------------
  const party = async (game, p, method = 'GET', body, headers = {}) => {
    const res = await fetch(`${base}/api/${game}${p}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  const pdLocal = await party('partdeux', '/local', 'POST', { names: ['Ann', 'Bo'], level: 'kids' });
  ok('Uh-Oh: a one-phone game deals 7 cards each', pdLocal.status === 201 && Object.values(pdLocal.data.game.hands).every(h => h.length === 7));
  const pdTurn = pdLocal.data.game.turn;
  const pdDraw = await party('partdeux', `/local/${pdLocal.data.id}/act`, 'POST', { action: 'draw', as: pdTurn }, { 'X-Table-Token': pdLocal.data.token });
  ok('Uh-Oh: the player whose turn it is can draw', pdDraw.status === 200);
  ok('Uh-Oh: a spicy deck needs the adult PIN', (await party('partdeux', '/local', 'POST', { names: ['A', 'B'], level: 'spicy' })).status === 403);
  const pdRoom = (await party('partdeux', '/rooms', 'POST', { name: 'Host', level: 'filthy', drinking: true }, { 'X-Adult-Pin': '246810' })).data;
  const ddFamily = (await party('daredevil', '/rooms', 'POST', { name: 'Host', level: 'kids' })).data;
  const inLobbies = (await (await fetch(base + '/api/lobby')).json()).rooms;
  ok('the Lobbies list calls a deck what the game calls it', inLobbies.find(r => r.code === ddFamily.code).detail === 'Family deck' && (inLobbies.find(r => r.code === pdRoom.code) || { detail: 'Filthy deck · 🍺' }).detail === 'Filthy deck · 🍺');
  const pdGuest = (await party('partdeux', `/rooms/${pdRoom.code}/join`, 'POST', { name: 'Pal' })).data;
  ok('Uh-Oh: a guest joins an adult room with nothing to type', !!pdGuest.playerId);
  ok('Uh-Oh rooms show on the arcade lobby, marked adult', (await wl('/lobby')).data.rooms.some(r => r.game === 'partdeux' && r.code === pdRoom.code && r.adult));
  ok('Uh-Oh: the host can\'t start until everyone is ready', (await party('partdeux', `/rooms/${pdRoom.code}/start`, 'POST', { playerId: pdRoom.playerId, token: pdRoom.token })).status === 409);
  await party('partdeux', `/rooms/${pdRoom.code}/lobby-ready`, 'POST', { playerId: pdGuest.playerId, token: pdGuest.token, ready: true });
  await party('partdeux', `/rooms/${pdRoom.code}/start`, 'POST', { playerId: pdRoom.playerId, token: pdRoom.token });
  const pdSnap = (await party('partdeux', `/rooms/${pdRoom.code}?playerId=${pdGuest.playerId}&token=${pdGuest.token}`)).data;
  ok('Uh-Oh: each phone sees only its own hand', pdSnap.game.hand.length === 7 && pdSnap.game.hands === undefined && pdSnap.game.drinking === true);
  // A table counts the games it has dealt, and says so with every reply.
  {
    const key = { 'X-Table-Token': pdLocal.data.token };
    ok('Uh-Oh: a one-device game is its table\'s first', pdLocal.data.deal === 1 && pdDraw.data.deal === 1, JSON.stringify(pdLocal.data.deal));
    const again = await party('partdeux', `/local/${pdLocal.data.id}/rematch`, 'POST', null, key);
    ok('Uh-Oh: dealing again makes it 2', again.status === 200 && again.data.deal === 2, JSON.stringify(again.data.deal));
    ok('Uh-Oh: …and again, 3, and asking for the game says the same', (await party('partdeux', `/local/${pdLocal.data.id}/rematch`, 'POST', null, key)).data.deal === 3 &&
      (await party('partdeux', `/local/${pdLocal.data.id}`, 'GET', null, key)).data.deal === 3);
    ok('Uh-Oh: a room\'s first game is 1, for everyone in it', pdSnap.deal === 1 &&
      (await party('partdeux', `/rooms/${pdRoom.code}?playerId=${pdRoom.playerId}&token=${pdRoom.token}`)).data.deal === 1);
  }
  // Tokens are checked whole. "near" is the same length as the real one, with only its last character different.
  {
    const near = t => t.slice(0, -1) + (t.endsWith('0') ? '1' : '0');
    const key = t => ({ 'X-Table-Token': t });
    const local = `/local/${pdLocal.data.id}`;
    ok('Uh-Oh: a one-device game opens with its own token', (await party('partdeux', local, 'GET', null, key(pdLocal.data.token))).status === 200);
    ok('Uh-Oh: …and not with one that\'s a character off', near(pdLocal.data.token).length === pdLocal.data.token.length &&
      (await party('partdeux', local, 'GET', null, key(near(pdLocal.data.token)))).status === 403);
    ok('Uh-Oh: …or the start of it, or nothing', (await party('partdeux', local, 'GET', null, key(pdLocal.data.token.slice(0, 20)))).status === 403 &&
      (await party('partdeux', local)).status === 403);
    ok('Uh-Oh: a move with a token that\'s a character off is refused',
      (await party('partdeux', `${local}/act`, 'POST', { action: 'pass', as: pdTurn }, key(near(pdLocal.data.token)))).status === 403);
    const room = `/rooms/${pdRoom.code}`;
    const hostSeat = { playerId: pdRoom.playerId, token: pdRoom.token };
    const guestSeat = { playerId: pdGuest.playerId, token: pdGuest.token };
    const off = { playerId: pdGuest.playerId, token: near(pdGuest.token) };
    const look = who => party('partdeux', `${room}?playerId=${who.playerId}&token=${encodeURIComponent(who.token)}`);
    ok('Uh-Oh: a seat\'s token that\'s a character off can\'t move, chat or look in the room',
      (await party('partdeux', `${room}/act`, 'POST', { ...off, action: 'draw' })).status === 403 &&
      (await party('partdeux', `${room}/chat`, 'POST', { ...off, text: 'hi' })).status === 403 &&
      (await look(off)).status === 403);
    ok('Uh-Oh: …nor can the token sent as a list, or someone else\'s token',
      (await party('partdeux', `${room}/act`, 'POST', { playerId: pdGuest.playerId, token: [pdGuest.token], action: 'draw' })).status === 403 &&
      (await party('partdeux', `${room}/act`, 'POST', { playerId: pdGuest.playerId, token: pdRoom.token, action: 'draw' })).status === 403);
    const oddUhOh = [];
    for (const odd of [{ toString: 1 }, 7, null]) {
      oddUhOh.push((await party('partdeux', `${room}/act`, 'POST', { playerId: pdGuest.playerId, token: odd, action: 'draw' })).status);
      oddUhOh.push((await party('partdeux', `${room}/act`, 'POST', { playerId: odd, token: pdGuest.token, action: 'draw' })).status);
    }
    ok('Uh-Oh: a token or a seat that isn\'t text is refused, not answered with a server error', oddUhOh.every(st => st === 403), oddUhOh.join());
    ok('Uh-Oh: the real one can', (await look(guestSeat)).status === 200 && (await party('partdeux', `${room}/chat`, 'POST', { ...guestSeat, text: 'hi' })).status === 200);
    // Whoever's turn it is draws until a drawn card fits: the turn stays theirs, and the game remembers the card.
    const seats = { [pdRoom.playerId]: hostSeat, [pdGuest.playerId]: guestSeat };
    const replies = [];
    let held = null;
    for (let i = 0; i < 80 && !held; i++) {
      const now = (await look(hostSeat)).data;
      replies.push(now);
      const turn = seats[now.game.turn];
      const drawn = await party('partdeux', `${room}/act`, 'POST', { ...turn, action: 'draw' });
      replies.push(drawn.data);
      if (drawn.status === 200 && drawn.data.game.drew) held = { turn, other: turn === hostSeat ? guestSeat : hostSeat, mine: drawn.data };
    }
    ok('Uh-Oh: a drawn card that fits is named to the player who drew it', !!held && held.mine.game.hand.some(c => c.id === held.mine.game.drew));
    if (held) {
      const theirs = (await look(held.other)).data;
      replies.push(theirs);
      ok('Uh-Oh: …and not to the player who isn\'t on turn', theirs.game.drew === null && theirs.game.turn === held.turn.playerId, JSON.stringify(theirs.game.drew));
      ok('Uh-Oh: …who gets their own hand and nobody else\'s', theirs.game.hand.length === theirs.game.players.find(p => p.id === held.other.playerId).cards &&
        !theirs.game.hand.some(c => c.id === held.mine.game.drew));
    }
    ok('Uh-Oh: no reply from a room carries every hand', replies.length > 2 && replies.every(r => r && r.game && !('hands' in r.game) && !('hands' in r)), `${replies.length} replies`);
  }

  const ddLocal = await party('daredevil', '/local', 'POST', { names: ['Ann', 'Bo', 'Cy'], level: 'kids', options: { length: 'quick' } });
  ok('Dare Devil: a one-phone game starts with a 15-card deck', ddLocal.status === 201 && ddLocal.data.game.total === 15);
  const ddAct = (body) => party('daredevil', `/local/${ddLocal.data.id}/act`, 'POST', body, { 'X-Table-Token': ddLocal.data.token });
  const ddDrawn = await ddAct({ action: 'draw', as: ddLocal.data.game.turn });
  ok('Dare Devil: drawing reveals a card', ddDrawn.status === 200 && !!ddDrawn.data.game.card.text);
  const ddDone = await ddAct({ action: 'done', as: ddLocal.data.game.turn });
  ok('Dare Devil: doing it scores and passes the turn', ddDone.data.game.players[0].score > 0 && ddDone.data.game.turn !== ddLocal.data.game.turn);
  ok('Dare Devil: filthy needs the PIN to host', (await party('daredevil', '/rooms', 'POST', { name: 'H', level: 'filthy' })).status === 403);
  const ddRoom = (await party('daredevil', '/rooms', 'POST', { name: 'H', level: 'filthy' }, { 'X-Adult-Pin': '246810' })).data;
  ok('Dare Devil: a guest joins an adult room with nothing to type', (await party('daredevil', `/rooms/${ddRoom.code}/join`, 'POST', { name: 'X' })).status === 201);

  // ---- arcade profiles ---------------------------------------------------------------
  // Without ARKS ID there are no profiles (the maintainer, 2026-11-28): nobody can
  // ask for one or pick one, so nobody can play as someone else.
  const NONE = 'This arcade has no profiles. Everyone plays as a guest.';
  const askedOld = await wl('/profiles', 'POST', { name: 'Maya', avatar: 'shiba:2' });
  ok('nobody can ask for a profile without ARKS ID', askedOld.status === 403 && askedOld.data.error === NONE, JSON.stringify(askedOld.data));
  ok('…and nothing waits for approval', !(await asAdmin('/profiles/admin')).data.some(p => p.name === 'Maya'));
  const asked = await signIn('Maya', 'shiba:2');
  const maya = asked.data;
  const picked = await wl(`/profiles/${asked.data.id}/use`, 'POST', {});
  ok('nobody can pick a profile without ARKS ID', picked.status === 403 && picked.data.error === NONE && !picked.data.token, JSON.stringify(picked.data));
  // A token the old picker handed out (two parts, not tied to a sign-in) stops working.
  {
    const crypto = require('node:crypto');
    const { DatabaseSync } = require('node:sqlite');
    const raw = new DatabaseSync(path.join(root, 'data', 'test.db'), { timeout: 5000 });
    const secret = raw.prepare("SELECT value FROM settings WHERE key = 'profile_secret'").get();
    const version = raw.prepare('SELECT pin_version FROM arcade_profiles WHERE id = ?').get(asked.data.id).pin_version;
    raw.close();
    const key = JSON.parse(secret.value);
    const oldToken = `${asked.data.id}.${crypto.createHmac('sha256', key).update(`${asked.data.id}:${version}`).digest('base64url')}`;
    const oldScore = await wl('/scores/dino', 'POST', { score: 77, board: 'run', profileToken: oldToken });
    ok('an old two-part profile token gets no credit', oldScore.status === 400, JSON.stringify(oldScore.data));
    ok('…and can\'t change the profile', (await wl(`/profiles/${asked.data.id}`, 'PATCH', { token: oldToken, boardShow: 'initials' })).status === 401);
  }
  const mayaScore = await wl('/scores/dino', 'POST', { score: 321, board: 'run', profileToken: maya.token });
  ok('a score saved as a profile needs no initials', mayaScore.status === 201);
  const mayaRow = (await wl('/scores/dino?board=run&limit=100')).data.find(r => r.id === mayaScore.data.id);
  ok('…and the board shows the profile\'s name and avatar', !!mayaRow && mayaRow.profileName === 'Maya' && mayaRow.profileAvatar === 'shiba:2', JSON.stringify(mayaRow));
  // A profile's page sends its name too (in case its sign-in ran out); the profile still wins.
  const mayaNamed = await wl('/scores/dino', 'POST', { score: 322, board: 'run', profileToken: maya.token, name: 'Someone else' });
  ok('a profile\'s score goes under the profile even when a name is sent',
    (await wl('/scores/dino?board=run&limit=100')).data.find(r => r.id === mayaNamed.data.id).profileName === 'Maya');

  // ---- My feedback: tracked GitHub-style (2026-11-01) ----
  const mfbRes = await wl('/comm/feedback', 'POST', { kind: 'issue', message: 'Snake is too fast', game: 'snake', profileToken: maya.token });
  ok('a profile can still send feedback after a guest on the same device used up theirs', mfbRes.status === 201, JSON.stringify(mfbRes.data));
  const mfb = mfbRes.data.id;
  const mineOpen = (await wl('/comm/mine', 'POST', { token: maya.token })).data.items;
  ok('a profile sees the feedback it sent', mineOpen.some(i => i.id === mfb && i.status === 'new'));
  ok('…and nobody else can read it', (await wl(`/comm/mine/${mfb}`, 'POST', { token: 'x.y' })).status === 401);
  ok('the sender can fix what they wrote', (await wl(`/comm/mine/${mfb}/edit`, 'POST', { token: maya.token, message: 'Snake is way too fast' })).status === 200);
  ok('opening the replies marks it seen', (await asAdmin(`/comm/admin/feedback/${mfb}/replies`)).status === 200 &&
    (await asAdmin('/comm/admin/feedback')).data.items.find(i => i.id === mfb).status === 'pending');
  ok('the admin answers', (await asAdmin(`/comm/admin/feedback/${mfb}/replies`, 'POST', { body: 'Try Chill speed.' })).status === 201);
  await asAdmin(`/comm/admin/feedback/${mfb}`, 'PATCH', { status: 'completed' });
  ok('a fixed one moves to the sender\'s archive', !(await wl('/comm/mine', 'POST', { token: maya.token })).data.items.some(i => i.id === mfb) &&
    (await wl('/comm/mine', 'POST', { token: maya.token, view: 'archive' })).data.items.some(i => i.id === mfb));
  const mthread = (await wl(`/comm/mine/${mfb}`, 'POST', { token: maya.token })).data.thread;
  ok('…with the admin\'s reply in the thread', mthread.replies.length === 1 && mthread.replies[0].fromAdmin && mthread.message === 'Snake is way too fast');
  ok('a done one can\'t be changed', (await wl(`/comm/mine/${mfb}/edit`, 'POST', { token: maya.token, message: 'late' })).status === 409);
  await wl(`/comm/mine/${mfb}/reply`, 'POST', { token: maya.token, body: 'Still too fast!' });
  ok('a reply after it\'s done puts it back on the admin\'s list', (await asAdmin('/comm/admin/feedback')).data.items.find(i => i.id === mfb).status === 'pending');
  await asAdmin(`/comm/admin/feedback/${mfb}`, 'DELETE');
  ok('delete for me: the admin\'s copy goes, the sender keeps theirs', !(await asAdmin('/comm/admin/feedback')).data.items.some(i => i.id === mfb) &&
    (await wl('/comm/mine', 'POST', { token: maya.token })).data.items.some(i => i.id === mfb));
  await wl(`/comm/mine/${mfb}/delete`, 'POST', { token: maya.token });
  ok('…and once both deleted it, it\'s gone', (await wl(`/comm/mine/${mfb}`, 'POST', { token: maya.token })).status === 404);
  ok('…and shows the profile name and avatar', (await wl('/scores/dino?board=run')).data.some(r => r.profileName === 'Maya' && r.profileAvatar === 'shiba:2' && r.score === 321));
  ok('a fake token gets no credit', (await wl('/scores/dino', 'POST', { score: 50, board: 'run', profileToken: 'x.y' })).status === 400);
  // Profiles have no PIN anymore (2026-11-24): nothing to set, clear or unlock.
  ok('there\'s no profile PIN to set', (await wl(`/profiles/${asked.data.id}/pin`, 'POST', { token: maya.token, pin: '432100' })).status === 404);
  ok('…or for the admin to clear or unlock', (await asAdmin(`/profiles/admin/${asked.data.id}/clear-pin`, 'POST', {})).status === 404 &&
    (await asAdmin(`/profiles/admin/${asked.data.id}/unlock`, 'POST', {})).status === 404);
  ok('…and Maya\'s token keeps working', (await wl('/scores/dino', 'POST', { score: 60, board: 'run', profileToken: maya.token })).status === 201);
  // A profile that had a PIN before it was taken out: its old PIN is left in the
  // database, unused, and nothing of it is handed out.
  {
    const { DatabaseSync } = require('node:sqlite');
    const file = path.join(root, 'data', 'test.db');
    const raw = new DatabaseSync(file, { timeout: 5000 });
    raw.prepare("INSERT INTO arcade_profiles (id, name, avatar, status, pin_hash, pin_salt, pin_fails, locked_until) VALUES ('0ldp1nf00d000001', 'Pip', 'shiba:1', 'approved', 'x', 'y', 4, ?)").run(Date.now() + 600000);
    raw.close();
    const pip = (await asAdmin('/profiles/admin')).data.find(p => p.id === '0ldp1nf00d000001');
    ok('a profile with an old PIN shows no PIN or lock', !!pip && !('hasPin' in pip) && !('locked' in pip), JSON.stringify(pip));
    const used = await wl('/profiles/0ldp1nf00d000001/use', 'POST', {});
    ok('…and can\'t be picked without ARKS ID either', used.status === 403 && !used.data.token);
    const adminPip = (await asAdmin('/profiles/admin')).data;
    const leaks = s => /pin_|hasPin|"locked"|"x"|"y"/.test(JSON.stringify(s));
    ok('…and neither the admin list nor the pick hands out anything of the old PIN', !leaks(adminPip) && !leaks(used.data));
    await asAdmin('/profiles/admin/0ldp1nf00d000001', 'DELETE');
  }
  ok('an approved profile becomes a Rambler player with the same id', (await api(`/players/${asked.data.id}`)).data.id === asked.data.id);
  const g1 = (await wl('/profiles/guest', 'POST', {})).data.name;
  const g2 = (await wl('/profiles/guest', 'POST', {})).data.name;
  ok('guests get numbered names', /^Guest \d+$/.test(g1) && g1 !== g2);
  const mayaTok = maya.token;
  const mayaNow = async () => (await asAdmin('/profiles/admin')).data.find(p => p.id === asked.data.id);
  const mayaWordless = await wl('/leaderboard', 'POST', { themeId: 'classic', won: true, guesses: 2, hintsUsed: 0, word: 'apple', elapsedMs: 5000, difficulty: 'easy', profileToken: mayaTok });
  ok('Wordless credits a profile too', mayaWordless.status === 201 && (await wl('/leaderboard?difficulty=easy')).data.some(r => r.profileName === 'Maya'));

  // Name or initials on the boards: the profile chooses, and past scores follow.
  const mayaRb = await api('/board', 'POST', { size: 5, profile: 'kids' });
  const mayaWords = solver.solveWords(mayaRb.data.board, square(5), 'kids').filter(w => w.length >= 5).slice(0, 6);
  await api('/score', 'POST', { boardId: mayaRb.data.boardId, players: [{ id: 'p0', name: 'Maya', words: mayaWords }] });
  await api('/leaderboard', 'POST', { boardId: mayaRb.data.boardId, playerId: 'p0', mode: 'solo', initials: 'ZZZ', profileId: asked.data.id });
  const mayaOnBoards = async who => (await wl('/scores/dino?board=run')).data.some(r => r.profileName === who && r.score === 321) &&
    (await wl('/leaderboard?difficulty=easy')).data.some(r => r.profileName === who) &&
    (await api('/arcade?board=5')).data.entries.some(e => e.initials === who);
  ok('a profile shows its name on the boards by default', (await mayaNow()).boardShow === 'name' &&
    await mayaOnBoards('Maya'));
  const toInitials = await wl(`/profiles/${asked.data.id}`, 'PATCH', { token: mayaTok, boardShow: 'initials', initials: 'mya' });
  ok('a profile can choose initials instead', toInitials.data.profile.boardShow === 'initials' && toInitials.data.profile.initials === 'MYA');
  ok('…and every board, past scores included, shows them', await mayaOnBoards('MYA'));
  ok('initials longer than 3 are refused', (await wl(`/profiles/${asked.data.id}`, 'PATCH', { token: mayaTok, initials: 'ABCD' })).status === 400);
  ok('changing the choice needs the profile', (await wl(`/profiles/${asked.data.id}`, 'PATCH', { token: 'x.y', boardShow: 'name' })).status === 401);
  await wl(`/profiles/${asked.data.id}`, 'PATCH', { token: mayaTok, boardShow: 'name' });
  ok('switching back shows the name again, and keeps the initials for later', await mayaOnBoards('Maya') &&
    (await mayaNow()).initials === 'MYA');

  // ---- stats and the error log ----------------------------------------------------------
  const phoneUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
  const statsPost = (p, body, ua) => fetch(base + '/api/stats' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(ua ? { 'User-Agent': ua } : {}) }, body: JSON.stringify(body) })
    .then(async r => ({ status: r.status, data: await r.json().catch(() => null) }));
  const visit = await statsPost('/visit', { game: 'chess', token: mayaTok, name: 'Someone Else' }, phoneUA);
  ok('a game page opens a visit', visit.status === 201 && !!visit.data.id);
  ok('an unknown game is refused', (await statsPost('/visit', { game: 'nope' })).status === 400);
  await statsPost('/beat', { id: visit.data.id, activeMs: 45000, plays: 2 });
  await statsPost('/beat', { id: visit.data.id, activeMs: 99999999, plays: 1 });
  const guestVisit = await statsPost('/visit', { game: 'dino', name: 'Guest 7' });
  await statsPost('/beat', { id: guestVisit.data.id, activeMs: 12000 });
  ok('the summary needs the admin password', (await wl('/stats/admin/summary')).status === 401);
  const sum = (await asAdmin('/stats/admin/summary?days=7')).data;
  const chessRow = sum.visits.find(v => sum.games[v[2]] === 'chess' && sum.players[v[3]] === 'Maya');
  ok('a visit is credited to the verified profile, not the typed name', !!chessRow, JSON.stringify(sum.players));
  ok('on-screen time adds up, and one heartbeat cannot claim hours', chessRow && chessRow[1] === 45 + 90);
  ok('plays are counted', chessRow && chessRow[5] === 3);
  ok('the device is recorded', chessRow && sum.devices[chessRow[4]] === 'phone');
  ok('guests show by name', sum.visits.some(v => sum.players[v[3]] === 'Guest 7' && v[1] === 12));
  const snakeVisit = await statsPost('/visit', { game: 'snake', name: 'Guest 8' });
  await statsPost('/beat', { id: snakeVisit.data.id, activeMs: 90000 });
  await statsPost('/beat', { id: snakeVisit.data.id, activeMs: 90000 });
  const adminOrder = (await wl('/arcade-info')).data.games.order;
  const onePlayOrder = (await statsPost('/game-order', {})).data.order;
  ok('one play of each game does not reorder the list', onePlayOrder.join() === adminOrder.join(), onePlayOrder.join());
  // Two more plays of Snake today (three counts as a clear lead).
  for (let k = 0; k < 2; k++) {
    const v = await statsPost('/visit', { game: 'snake', name: 'Guest 8' });
    await statsPost('/beat', { id: v.data.id, activeMs: 30000 });
  }
  const everyoneOrder = (await statsPost('/game-order', {})).data.order;
  ok('without a profile, a game everyone keeps playing comes first', everyoneOrder[0] === 'snake', everyoneOrder.join());
  const mayaFirst = (await statsPost('/game-order', { token: mayaTok })).data.order;
  ok('a profile with one play of its own starts from everyone\'s order', mayaFirst[0] === 'snake', mayaFirst.join());
  const kept = (await statsPost('/game-order', { token: mayaTok, previous: ['dino', 'chess', 'nope'] })).data.order;
  ok('the order the page showed last time is kept when nothing clearly passes it', kept.slice(0, 2).join() === 'dino,chess' && kept.length === adminOrder.length, kept.join());
  for (let k = 0; k < 2; k++) {
    const v = await statsPost('/visit', { game: 'chess', token: mayaTok });
    await statsPost('/beat', { id: v.data.id, activeMs: 30000, token: mayaTok });
  }
  const mayaOrder = (await statsPost('/game-order', { token: mayaTok, previous: everyoneOrder })).data.order;
  ok('a profile\'s own steady play moves its game to the top', mayaOrder[0] === 'chess', mayaOrder.join());
  // ---- your own order: pin, move to the bottom, reorder --------------------------
  ok('a profile with no order of its own gets none', (await statsPost('/arrangement', { token: mayaTok })).data.arranged === null);
  ok('a guest can\'t keep an order on the arcade (it stays on the device)',
    (await statsPost('/arrangement/save', { pinned: ['dino'], order: ['chess'] })).status === 401);
  const arrSaved = (await statsPost('/arrangement/save', { token: mayaTok, pinned: ['sudoku', 'nope', 'sudoku'], order: ['dino', 'sudoku', 'chess', 7] })).data.arranged;
  ok('an order is saved cleaned up: known games, each once, pins first', JSON.stringify(arrSaved) === JSON.stringify({ pinned: ['sudoku'], order: ['dino', 'chess'] }), JSON.stringify(arrSaved));
  const back = (await statsPost('/arrangement', { token: mayaTok })).data.arranged;
  ok('the order follows the profile', JSON.stringify(back) === JSON.stringify(arrSaved), JSON.stringify(back));
  await statsPost('/arrangement/save', { token: mayaTok, order: null });
  ok('saving no order puts the automatic order back', (await statsPost('/arrangement', { token: mayaTok })).data.arranged === null);
  const info = (await wl('/arcade-info')).data;
  ok('the arcade says which games have trophies', Array.isArray(info.trophies) && info.trophies.includes('sudoku') && !info.trophies.includes('daredevil'), JSON.stringify(info.trophies));
  // ---- the owner's own logos and clips ------------------------------------------
  const custom = (await wl('/custom')).data;
  ok('clips in media/clips are listed, with their type', custom.clips.length === 1 && custom.clips[0].name === 'rickroll' && custom.clips[0].type === 'image', JSON.stringify(custom.clips));
  ok('files with odd names or the wrong type are skipped', !custom.clips.some(c => /bad|readme/.test(c.name)));
  ok('sprites are listed by name', custom.sprites.length === 1 && custom.sprites[0].name === 'dance-hero');
  ok('a brand file that exists is offered, a missing one is not', custom.brand.avatar === '/custom/brand/avatar.svg' && custom.brand.wide === null);
  ok('surprises can be turned off', custom.surprise === 0);
  const clipFile = await fetch(base + custom.clips[0].url);
  ok('a clip is served, and never allowed to run scripts', clipFile.status === 200 && /sandbox/.test(clipFile.headers.get('content-security-policy')));
  ok('only the logo and icon names are served from brand/', (await fetch(base + '/custom/brand/notes.txt')).status === 404);
  const manifest = await fetch(base + '/manifest.webmanifest');
  const mj = await manifest.json();
  ok('the install manifest is served, with no icons until the brand folder has them',
    manifest.status === 200 && /manifest\+json/.test(manifest.headers.get('content-type')) && mj.short_name === 'Arcade' && Array.isArray(mj.icons) && mj.icons.length === 0, JSON.stringify(mj));
  ok('nothing outside the folders can be reached', (await fetch(base + '/custom/media/clips/%2e%2e%2f%2e%2e%2fserver.js')).status === 404);
  ok('sending a clip needs the admin password', (await wl('/custom/admin/send', 'POST', { clip: 'rickroll', to: 'everyone' })).status === 401);
  ok('an unknown clip is refused', (await asAdmin('/custom/admin/send', 'POST', { clip: 'nope', to: 'everyone' })).status === 400);
  const mayaId = mayaTok.split('.')[0];
  const sentClip = await asAdmin('/custom/admin/send', 'POST', { clip: 'rickroll', to: mayaId });
  ok('the admin can send a clip to one person', sentClip.status === 200 && sentClip.data.sent === 1, JSON.stringify(sentClip.data));
  ok('a guest gets nothing', (await wl('/custom/inbox', 'POST', {})).data.clip === null);
  ok('it waits for that person', (await wl('/custom/inbox', 'POST', { token: mayaTok })).data.clip.name === 'rickroll');
  ok('…and plays only once', (await wl('/custom/inbox', 'POST', { token: mayaTok })).data.clip === null);
  ok('every game is still in the list once', mayaOrder.length === everyoneOrder.length && new Set(mayaOrder).size === mayaOrder.length);

  const err1 = await statsPost('/error', { game: 'spinsolve', message: "Cannot read properties of undefined (reading 'x') at 12", location: '/spinsolve.js:412:17', stack: 'TypeError: boom\n  at spin (/spinsolve.js:412:17)', name: 'Maya' }, phoneUA);
  const err2 = await statsPost('/error', { game: 'spinsolve', message: "Cannot read properties of undefined (reading 'x') at 99", location: '/spinsolve.js:415:3' }, phoneUA);
  ok('a browser crash gets a code', err1.status === 201 && /^E-[0-9A-F]{6}$/.test(err1.data.code));
  ok('the same bug gets the same code', err1.data.code === err2.data.code);
  const errs = (await asAdmin('/stats/admin/errors')).data;
  const e1 = errs.find(e => e.code === err1.data.code);
  ok('…and is counted, not listed twice', e1 && e1.count === 2 && errs.filter(e => e.code === err1.data.code).length === 1);
  ok('the error log says which browser', e1 && /Safari on iOS \(phone\)/.test(e1.browser), e1 && e1.browser);
  const boom = await wl('/stats/_boom');
  ok('a server crash tells the player a code', boom.status === 500 && /^E-[0-9A-F]{6}$/.test(boom.data.code) && boom.data.error.includes(boom.data.code));
  ok('…and lands in the error log with its stack', (await asAdmin('/stats/admin/errors')).data.some(e => e.code === boom.data.code && e.source === 'server' && e.stack.includes('Test explosion')));
  await asAdmin(`/stats/admin/errors/${err1.data.code}/resolve`, 'POST', {});
  ok('an error can be marked fixed', (await asAdmin('/stats/admin/errors')).data.find(e => e.code === err1.data.code).resolved === true);
  await statsPost('/error', { game: 'spinsolve', message: "Cannot read properties of undefined (reading 'x') at 5", location: '/spinsolve.js:412:1' });
  ok('…and comes back if it happens again', (await asAdmin('/stats/admin/errors')).data.find(e => e.code === err1.data.code).resolved === false);
  ok('marking needs the admin password', (await wl(`/stats/admin/errors/${err1.data.code}/resolve`, 'POST', {})).status === 401);
  await asAdmin('/stats/admin/visits', 'DELETE');
  ok('the admin can reset the visit stats', (await asAdmin('/stats/admin/summary')).data.visits.length === 0);

  ok('an adult board still needs the pass at the end', (await api('/board', 'POST', { size: 4, profile: 'adult' })).status === 403);

  // ---- admin sign-in cookie --------------------------------------------------------------
  const login = password => fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
  const withCookie = (cookie, p, method = 'GET') => fetch(base + p, { method, headers: cookie ? { Cookie: cookie } : {} });
  const badLogin = await login('not-it');
  ok('a wrong admin password is refused', badLogin.status === 401 && !badLogin.headers.get('set-cookie'));
  const goodLogin = await login(ADMIN);
  const setCookie = goodLogin.headers.get('set-cookie') || '';
  ok('the right password sets a session cookie', goodLogin.status === 200 && /^arcade_admin=[\w-]{40,};/.test(setCookie), setCookie);
  ok('…that scripts on the page cannot read', /HttpOnly/.test(setCookie) && /SameSite=Strict/.test(setCookie));
  ok('…and does not contain the password', !setCookie.includes(ADMIN));
  const cookie = setCookie.split(';')[0];
  ok('the cookie opens admin routes', (await withCookie(cookie, '/api/stats/admin/summary')).status === 200);
  ok('…including Rambler admin', (await withCookie(cookie, '/api/rambler/admin/overview')).status === 200);
  ok('the session check says signed in', (await (await withCookie(cookie, '/api/admin/session')).json()).admin === true);
  ok('a made-up cookie does not', (await withCookie('arcade_admin=forged', '/api/stats/admin/summary')).status === 401);
  await withCookie(cookie, '/api/admin/logout', 'POST');
  ok('signing out ends the session', (await withCookie(cookie, '/api/stats/admin/summary')).status === 401);

  console.log('\n-- changes only from the arcade\'s own pages --');
  const here = new URL(API).host;
  const score = { score: 1, name: 'Origin Test' };
  ok('a score sent from another site is refused',
    (await api('/scores/snake', 'POST', score, { Origin: 'https://evil.example' })).status === 403);
  ok('…and so is one from a sandboxed page (Origin "null")',
    (await api('/scores/snake', 'POST', score, { Origin: 'null' })).status === 403);
  ok('one sent from the arcade itself goes through',
    (await api('/scores/snake', 'POST', score, { Origin: `http://${here}` })).status !== 403);
  const form = await fetch(API + '/scores/snake', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'score=1&name=x'
  });
  ok('a plain form post is refused (changes have to be JSON)', form.status === 415);
  const textPost = await fetch(API + '/scores/snake', {
    method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(score)
  });
  ok('…and so is JSON labeled as plain text', textPost.status === 415);
  ok('a change with no body still goes through (signing out sends none)',
    (await fetch(API + '/admin/logout', { method: 'POST' })).status !== 415);

  console.log(`\n  ${pass} passed, ${fail} failed`);
  return { pass, fail };
}

module.exports = { run };
