'use strict';

// The Continue row on the home page: each person's unfinished games, and
// nobody else's.

async function run({ base }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  async function api(p, method = 'GET', body, headers = {}) {
    const res = await fetch(base + p, {
      method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, text };
  }
  const mine = async who => (await api('/api/continue', 'GET', null, who ? who.h : {})).data.games;

  console.log('\n-- continue: your games in progress --');
  const ADMIN = { 'X-Admin-Token': 'test-admin-token' };
  const people = {};
  for (const name of ['Ana', 'Ben', 'Cy']) {
    const asked = await api('/api/profiles/test/signin', 'POST', { name: `CT ${name}`, avatar: 'shiba:1' });
    const used = asked;
    people[name] = { id: asked.data.id, token: used.data.token, h: { 'X-Profile-Token': used.data.token } };
  }
  const { Ana, Ben, Cy } = people;

  const nobody = await api('/api/continue');
  ok('without a profile there is nothing to continue', nobody.status === 200 && Array.isArray(nobody.data.games) && nobody.data.games.length === 0);
  ok('a made-up token gets nothing either', (await api('/api/continue', 'GET', null, { 'X-Profile-Token': 'x.y' })).data.games.length === 0);
  ok('someone with no games gets an empty list', (await mine(Ana)).length === 0);

  // A Words with Family game between Ana and Ben. Ana hosts, so she's first.
  const game = await api('/api/crisscross/games', 'POST', { kind: 'online', seats: 2 }, Ana.h);
  const gid = game.data.id;
  const waitingRow = await mine(Ana);
  ok('the host\'s own lobby is in their Continue row while it waits for players', waitingRow.length === 1 && waitingRow[0].detail === 'Waiting for players' && !waitingRow[0].yourTurn,
    JSON.stringify(waitingRow));
  ok('…and it isn\'t in anyone else\'s', (await mine(Ben)).length === 0);
  await api(`/api/crisscross/lobby/${game.data.game.joinCode}/join`, 'POST', {}, Ben.h);
  const ana = await mine(Ana), ben = await mine(Ben);
  ok('a Words with Family game shows for the one whose move it is', ana.length === 1 && ana[0].game === 'crisscross' && ana[0].yourTurn && ana[0].detail === 'Your move',
    JSON.stringify(ana));
  ok('…named after who it\'s with', ana[0].title === 'Words with Family with CT Ben' && ben[0].title === 'Words with Family with CT Ana');
  ok('…and it opens that game', ana[0].href === `crisscross.html?game=${gid}`);
  ok('the other player sees it too, waiting on the first', ben.length === 1 && !ben[0].yourTurn && ben[0].detail === 'CT Ana\'s move', JSON.stringify(ben));
  ok('someone who isn\'t in the game doesn\'t see it', (await mine(Cy)).length === 0);

  // Today's Sudoku, started by Ben.
  const sudoku = await api('/api/sudoku/start', 'POST', { level: 'easy', profileToken: Ben.token });
  const benNow = await mine(Ben);
  const row = benNow.find(g => g.game === 'sudoku');
  ok('a Sudoku that was started shows up', sudoku.status === 200 && !!row && row.title === 'Sudoku, today\'s Easy Challenge' && row.href === 'sudoku.html?level=easy',
    JSON.stringify(benNow));
  ok('…with the time played so far', !!row && /^\d+:\d\d played so far$/.test(row.detail));
  ok('…only for the one who started it', !(await mine(Ana)).some(g => g.game === 'sudoku') && (await mine(Cy)).length === 0);
  // A guest's Sudoku belongs to no profile, so it's in nobody's list.
  await api('/api/sudoku/start', 'POST', { level: 'hard' });
  ok('a guest\'s puzzle is in nobody\'s list', !(await mine(Ben)).some(g => g.href === 'sudoku.html?level=hard'));

  // Today's crossword, started by Cy. A free board has no owner.
  const cross = await api('/api/clueless/start', 'POST', { level: 'mini', profileToken: Cy.token });
  await api('/api/clueless/start', 'POST', { level: 'mini', free: true });
  const cy = await mine(Cy);
  ok('a daily crossword that was started shows up', cross.status === 200 && cy.length === 1 && cy[0].game === 'clueless' && cy[0].href === 'clueless.html?level=mini',
    JSON.stringify(cy));

  ok('games waiting on you come first', (await mine(Ana))[0].yourTurn === true);
  const swap = await api(`/api/crisscross/games/${gid}`, 'GET', null, Ana.h);
  await api(`/api/crisscross/games/${gid}/swap`, 'POST', { tiles: swap.data.rack.slice(0, 1) }, Ana.h);
  const benTurn = await mine(Ben);
  ok('after a move it\'s the other player\'s turn in both lists', benTurn[0].game === 'crisscross' && benTurn[0].yourTurn && (await mine(Ana))[0].detail === 'CT Ben\'s move',
    JSON.stringify(benTurn));

  // A finished game leaves the row.
  await api(`/api/crisscross/games/${gid}/resign`, 'POST', {}, Ben.h);
  ok('a finished game leaves the row', !(await mine(Ana)).some(g => g.game === 'crisscross') && !(await mine(Ben)).some(g => g.game === 'crisscross'));

  // ---- leaving from the row (press and hold it) ----------------------------------------
  console.log('\n-- continue: leaving a game from the row --');
  const leave = (who, game, ref) => api('/api/continue/leave', 'POST', { game, ref }, who ? who.h : {});
  const ww = h => api('/api/crisscross/games', 'POST', { kind: 'online', seats: 2 }, h);
  ok('leaving needs a profile', (await leave(null, 'sudoku', 'easy')).status === 401);
  ok('…and a game it knows', (await leave(Ana, 'tumbler', 'x')).status === 400 && (await leave(Ana, '__proto__', 'x')).status === 400);

  // Ana's own lobby that nobody joined closes.
  const lobby = (await ww(Ana.h)).data;
  const lobbyRow = (await mine(Ana)).find(g => g.ref === lobby.id);
  ok('a host\'s waiting lobby says leaving closes it', lobbyRow && lobbyRow.leave === 'close', JSON.stringify(lobbyRow));
  ok('…and says when it was opened, so two lobbies can be told apart', lobbyRow && Number.isFinite(lobbyRow.openedAt) && Math.abs(Date.now() - lobbyRow.openedAt) < 60000, JSON.stringify(lobbyRow));
  const closed = await leave(Ana, 'crisscross', lobby.id);
  ok('…and leaving closes it', closed.status === 200 && !closed.data.games.some(g => g.ref === lobby.id) &&
    (await api(`/api/crisscross/games/${lobby.id}`, 'GET', null, Ana.h)).status === 404);

  // Someone else's lobby: Ben joins Cy's three-seat lobby, then leaves it.
  const three = (await api('/api/crisscross/games', 'POST', { kind: 'online', seats: 3 }, Cy.h)).data;
  await api(`/api/crisscross/lobby/${three.game.joinCode}/join`, 'POST', {}, Ben.h);
  const benLobby = (await mine(Ben)).find(g => g.ref === three.id);
  ok('a lobby someone joined says leaving just leaves it', benLobby && benLobby.leave === 'lobby', JSON.stringify(benLobby));
  await leave(Ben, 'crisscross', three.id);
  ok('…and it stays open for its host', !(await mine(Ben)).some(g => g.ref === three.id) && (await mine(Cy)).some(g => g.ref === three.id));
  ok('nobody can leave a game they aren\'t in', (await leave(Ana, 'crisscross', three.id)).status === 403 && (await mine(Cy)).some(g => g.ref === three.id));
  await leave(Cy, 'crisscross', three.id);

  // A game of two ends, and the other player wins.
  const two = (await ww(Ana.h)).data;
  await api(`/api/crisscross/lobby/${two.game.joinCode}/join`, 'POST', {}, Ben.h);
  const twoRow = (await mine(Ben)).find(g => g.ref === two.id);
  ok('a game of two says leaving ends it, and who it is with', twoRow.leave === 'ends' && twoRow.others.join() === 'CT Ana', JSON.stringify(twoRow));
  await leave(Ben, 'crisscross', two.id);
  const ended = (await api(`/api/crisscross/games/${two.id}`, 'GET', null, Ana.h)).data;
  ok('…and leaving ends it, with the other player winning', ended.over && !(await mine(Ana)).some(g => g.ref === two.id), JSON.stringify(ended.over));
  ok('leaving a game that\'s already over is fine', (await leave(Ana, 'crisscross', two.id)).status === 200);

  // A game of three goes on without whoever leaves.
  const trio = (await api('/api/crisscross/games', 'POST', { kind: 'online', seats: 3 }, Ana.h)).data;
  await api(`/api/crisscross/lobby/${trio.game.joinCode}/join`, 'POST', {}, Ben.h);
  await api(`/api/crisscross/lobby/${trio.game.joinCode}/join`, 'POST', {}, Cy.h);
  ok('a game of three says the others keep playing', (await mine(Cy)).find(g => g.ref === trio.id).leave === 'continues');
  await leave(Cy, 'crisscross', trio.id);
  ok('…and they do', (await mine(Ana)).some(g => g.ref === trio.id) && (await mine(Ben)).some(g => g.ref === trio.id));
  await leave(Ana, 'crisscross', trio.id);

  // Giving up today's Sudoku starts it over.
  const before = (await mine(Ben)).find(g => g.game === 'sudoku');
  ok('a daily puzzle says leaving gives it up', before && before.leave === 'give-up' && before.ref === 'easy');
  ok('…nobody else can give it up for them', (await leave(Ana, 'sudoku', 'easy')).status === 200 && (await mine(Ben)).some(g => g.game === 'sudoku'));
  await leave(Ben, 'sudoku', 'easy');
  ok('…giving it up takes it off the row', !(await mine(Ben)).some(g => g.game === 'sudoku'));
  const again = await api('/api/sudoku/start', 'POST', { level: 'easy', profileToken: Ben.token });
  ok('…and starting again is a new run', again.status === 200 && again.data.runId !== sudoku.data.runId, JSON.stringify(again.data).slice(0, 120));
  await leave(Cy, 'clueless', 'mini');
  ok('giving up today\'s crossword works the same', !(await mine(Cy)).some(g => g.game === 'clueless'));

  // The give-up rule for daily puzzles: before a minute, the next try starts the
  // clock over (once); after a minute, it picks the clock up where it stopped; after
  // a second give-up, every try is just for fun. The suite's "minute" is 1.5 seconds.
  {
    const path = require('node:path');
    const gen = require(path.join(__dirname, '..', 'sudoku', 'generator.js'));
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const asked = await api('/api/profiles/test/signin', 'POST', { name: 'CT Dee', avatar: 'shiba:1' });
    const used = asked;
    const Dee = { token: used.data.token, h: { 'X-Profile-Token': used.data.token } };
    const startHard = async () => (await api('/api/sudoku/start', 'POST', { level: 'hard', profileToken: Dee.token })).data;
    const row = async () => (await mine(Dee)).find(g => g.game === 'sudoku' && g.ref === 'hard');

    const first = await startHard();
    ok('give-up rule: a quick first give-up offers a fresh clock', (await row()).giveUp === 'fresh', JSON.stringify(await row()));
    await leave(Dee, 'sudoku', 'hard');
    ok('…the old try can\'t be opened again', (await api(`/api/sudoku/run/${first.runId}`)).status === 404);
    await wait(300);
    const second = await startHard();
    ok('…the second try starts at 0:00', second.runId !== first.runId && second.playMs < 1000 && !second.unscored, JSON.stringify(second).slice(0, 160));
    ok('…and giving that up is the last scored try', (await row()).giveUp === 'last');
    await leave(Dee, 'sudoku', 'hard');
    const third = await startHard();
    ok('…the third try is just for fun', third.unscored === true && (await row()).giveUp === 'unscored');
    // Past the too-fast guard (20 ms a square in the suite).
    await wait(1500);
    const answer = gen.solve(third.puzzle.split('').map(Number)).join('');
    const done = await api(`/api/sudoku/run/${third.runId}/finish`, 'POST', { grid: answer });
    const saved = await api(`/api/sudoku/run/${third.runId}/save`, 'POST', { profileToken: Dee.token });
    ok('…it can still be solved, but the time won\'t go on the board', done.status === 200 && done.data.finished && saved.status === 409 && /Just for fun/.test(saved.data.error),
      `${done.status} ${saved.status} ${saved.text}`);

    // Playing as a guest doesn't get around it: a guest's time can't be saved as a profile.
    const asGuest = (await api('/api/sudoku/start', 'POST', { level: 'hard' })).data;
    await wait(1500);
    await api(`/api/sudoku/run/${asGuest.runId}/finish`, 'POST', { grid: gen.solve(asGuest.puzzle.split('').map(Number)).join('') });
    ok('a guest\'s solve can\'t be saved under a profile', (await api(`/api/sudoku/run/${asGuest.runId}/save`, 'POST', { profileToken: Dee.token })).status === 403);
    const deeFamily = (await api('/api/sudoku/start', 'POST', { level: 'family', profileToken: Dee.token })).data;
    await wait(1500);
    await api(`/api/sudoku/run/${deeFamily.runId}/finish`, 'POST', { grid: gen.solve(deeFamily.puzzle.split('').map(Number)).join('') });
    ok('…nor under someone else\'s profile', (await api(`/api/sudoku/run/${deeFamily.runId}/save`, 'POST', { profileToken: Ana.token })).status === 403);
    ok('…but it can go on under initials, like any guest', (await api(`/api/sudoku/run/${asGuest.runId}/save`, 'POST', { initials: 'GST' })).status === 201);

    // A first try given up after "a minute" carries its clock into the next try.
    const long = (await api('/api/sudoku/start', 'POST', { level: 'medium', profileToken: Dee.token })).data;
    await wait(1700);
    ok('a first give-up after a minute says the clock carries on', (await mine(Dee)).find(g => g.ref === 'medium').giveUp === 'carry');
    await leave(Dee, 'sudoku', 'medium');
    const carried = (await api('/api/sudoku/start', 'POST', { level: 'medium', profileToken: Dee.token })).data;
    ok('…the next try picks the clock up where it stopped', carried.runId !== long.runId && carried.playMs >= 1600 && carried.playMs < 3500 && !carried.unscored,
      String(carried.playMs));

    // Clueless follows the same rule.
    const c1 = (await api('/api/clueless/start', 'POST', { level: 'mini', profileToken: Dee.token })).data;
    await leave(Dee, 'clueless', 'mini');
    const c2 = (await api('/api/clueless/start', 'POST', { level: 'mini', profileToken: Dee.token })).data;
    await leave(Dee, 'clueless', 'mini');
    const c3 = (await api('/api/clueless/start', 'POST', { level: 'mini', profileToken: Dee.token })).data;
    ok('Clueless: two give-ups make the next crossword just for fun', c1.runId !== c2.runId && !c2.unscored && c3.unscored === true);
  }

  // Chess: resigning counts as a loss.
  const room = (await api('/api/chess/rooms', 'POST', {}, Ana.h)).data;
  const guest = (await api(`/api/chess/rooms/${room.code}/join`, 'POST', {}, Cy.h)).data;
  const seat = t => ({ playerId: t.playerId, token: t.token });
  await api(`/api/chess/rooms/${room.code}/ready`, 'POST', { ...seat(guest), ready: true });
  await api(`/api/chess/rooms/${room.code}/start`, 'POST', seat(room));
  const chessRow = (await mine(Cy)).find(g => g.game === 'chess');
  ok('a Chess game says leaving resigns', chessRow && chessRow.leave === 'resign' && chessRow.ref === room.code, JSON.stringify(chessRow));
  await leave(Cy, 'chess', room.code);
  const after = (await api(`/api/chess/rooms/${room.code}?playerId=${room.playerId}&token=${room.token}`)).data;
  ok('…and resigning ends it', after.ended && after.ended.reason === 'resignation' && !(await mine(Ana)).some(g => g.game === 'chess'),
    JSON.stringify(after.ended));

  // Spin & Solve: ending it throws the game away.
  const spinStart = (await api('/api/spinsolve/run/start', 'POST', { level: 'kids', names: ['Ana'], rounds: 3 }, Ana.h)).data;
  await api(`/api/spinsolve/run/${spinStart.id}/solve`, 'POST', { guess: 'NOT THE ANSWER' }, Ana.h);
  ok('a Spin & Solve game says leaving ends it', (await mine(Ana)).find(g => g.game === 'spinsolve').leave === 'end');
  ok('…nobody else can end it', (await leave(Ben, 'spinsolve', spinStart.id)).status === 200 && (await mine(Ana)).some(g => g.game === 'spinsolve'));
  await leave(Ana, 'spinsolve', spinStart.id);
  ok('…and ending it throws it away', !(await mine(Ana)).some(g => g.game === 'spinsolve') &&
    (await api(`/api/spinsolve/run/${spinStart.id}`, 'GET', null, Ana.h)).status === 404);

  // Spin & Solve on several devices: the game stays in the row while its player is away, and leaving it there gives up the seat.
  const sr = (p, body, headers) => api(`/api/spinsolve/rooms${p}`, 'POST', body || {}, headers);
  const spinRoom = (await sr('', { level: 'kids', rounds: 3, turnSecs: 0 }, Ana.h)).data;
  const spinGuest = (await sr(`/${spinRoom.code}/join`, {}, Ben.h)).data;
  ok('a Spin & Solve lobby isn\'t a game to continue yet', !(await mine(Ana)).some(g => g.game === 'spinsolve'));
  await sr(`/${spinRoom.code}/ready`, { ...seat(spinGuest), ready: true });
  await sr(`/${spinRoom.code}/start`, seat(spinRoom));
  const spinRow = (await mine(Ana)).find(g => g.game === 'spinsolve');
  ok('a Spin & Solve game on several devices is in the row, with whose turn it is', spinRow && spinRow.ref === spinRoom.code && spinRow.leave === 'continues' && spinRow.yourTurn === true
    && spinRow.detail === 'Your move' && spinRow.href === `spinsolve.html?room=${spinRoom.code}` && /^Spin & Solve with /.test(spinRow.title), JSON.stringify(spinRow));
  await sr(`/${spinRoom.code}/leave`, seat(spinRoom));
  const spinAway = (await mine(Ana)).find(g => g.game === 'spinsolve');
  ok('…and still is after they left it', spinAway && spinAway.yourTurn === false && spinAway.detail === 'Round 1 of 3' && (await mine(Ben)).find(g => g.game === 'spinsolve').yourTurn === true, JSON.stringify(spinAway));
  await leave(Cy, 'spinsolve', spinRoom.code);
  ok('…someone who isn\'t in it can\'t leave it', (await mine(Ana)).some(g => g.game === 'spinsolve'));
  await leave(Ana, 'spinsolve', spinRoom.code);
  ok('…and leaving it there gives up the seat, while the game goes on', !(await mine(Ana)).some(g => g.game === 'spinsolve') && (await mine(Ben)).some(g => g.game === 'spinsolve')
    && (await sr(`/${spinRoom.code}/seat`, {}, Ana.h)).status === 404);
  await leave(Ben, 'spinsolve', spinRoom.code);
  ok('…until the last one leaves', (await sr(`/${spinRoom.code}/seat`, {}, Ben.h)).status === 404 && !(await mine(Ben)).some(g => g.game === 'spinsolve'));

  // A paused game (arcade/paused.js): one per person per game, kept with their profile.
  console.log('\n-- paused games --');
  const frozen = { v: 1, stage: 6, score: 41200, enemies: [{ id: 1, kind: 'reef' }] };
  ok('a paused game needs a profile', (await api('/api/paused/sharks')).status === 401 &&
    (await api('/api/paused/sharks', 'PUT', { state: frozen })).status === 401 && (await api('/api/paused/sharks', 'DELETE')).status === 401);
  ok('…and a game that can be paused', (await api('/api/paused/nonsense', 'GET', null, Ana.h)).status === 404 &&
    (await api('/api/paused/__proto__', 'PUT', { state: frozen }, Ana.h)).status === 404);
  ok('nothing is paused to begin with', (await api('/api/paused/sharks', 'GET', null, Ana.h)).data.paused === null);
  const kept = await api('/api/paused/sharks', 'PUT', { state: frozen, detail: 'Paused on stage 6 with 41,200 points' }, Ana.h);
  const got = (await api('/api/paused/sharks', 'GET', null, Ana.h)).data.paused;
  ok('a paused game always has a stamp to pick it up by', /^[a-f0-9]{24}$/.test(got.stamp));
  ok('a paused game comes back as it was kept', kept.status === 200 && got && JSON.stringify(got.state) === JSON.stringify(frozen) && got.detail === 'Paused on stage 6 with 41,200 points');
  ok('…only for the person who paused it', (await api('/api/paused/sharks', 'GET', null, Ben.h)).data.paused === null);
  const pausedRow = (await mine(Ana)).find(g => g.game === 'sharks');
  ok('it is in their Continue row, and nobody else\'s', pausedRow && pausedRow.title === 'Space Sharks' && pausedRow.detail === 'Paused on stage 6 with 41,200 points' &&
    pausedRow.href === 'sharks.html' && pausedRow.leave === 'end' && !(await mine(Ben)).some(g => g.game === 'sharks'), JSON.stringify(pausedRow));
  await api('/api/paused/sharks', 'PUT', { state: { ...frozen, stage: 7 }, detail: 'x'.repeat(300) + '\n<b>' }, Ana.h);
  const pausedAgain = (await api('/api/paused/sharks', 'GET', null, Ana.h)).data.paused;
  ok('pausing again takes the place of the one before, and the line under it stays short', pausedAgain.state.stage === 7 && pausedAgain.detail.length === 80 &&
    (await mine(Ana)).filter(g => g.game === 'sharks').length === 1);
  ok('something that is not a game is refused', (await api('/api/paused/sharks', 'PUT', { state: 'hello' }, Ana.h)).status === 400 &&
    (await api('/api/paused/sharks', 'PUT', { state: [1, 2] }, Ana.h)).status === 400 && (await api('/api/paused/sharks', 'PUT', {}, Ana.h)).status === 400);
  ok('…and so is one far too big', (await api('/api/paused/sharks', 'PUT', { state: { junk: 'x'.repeat(60000) } }, Ana.h)).status === 413 &&
    (await api('/api/paused/sharks', 'GET', null, Ana.h)).data.paused.state.stage === 7);
  ok('someone else can\'t take it away', (await api('/api/paused/sharks', 'DELETE', null, Ben.h)).data.had === false &&
    (await leave(Ben, 'sharks', 'sharks')).status === 200 && (await api('/api/paused/sharks', 'GET', null, Ana.h)).data.paused !== null);
  const took = await api('/api/paused/sharks', 'DELETE', null, Ana.h);
  ok('taking it away works once', took.data.had === true && (await api('/api/paused/sharks', 'DELETE', null, Ana.h)).data.had === false &&
    (await api('/api/paused/sharks', 'GET', null, Ana.h)).data.paused === null && !(await mine(Ana)).some(g => g.game === 'sharks'));
  await api('/api/paused/sharks', 'PUT', { state: frozen, detail: 'Paused on stage 6' }, Ana.h);
  await leave(Ana, 'sharks', 'sharks');
  ok('ending it from the Continue row takes it away too', (await api('/api/paused/sharks', 'GET', null, Ana.h)).data.paused === null);

  // The other games that pause are kept the same way, each in its own row.
  const ALSO = [['wordless', 'Wordless', 'wordless.html'], ['snake', 'Snake', 'snake.html'], ['blocks', 'Block Drop', 'blocks.html'], ['bricks', 'Brick Breaker', 'bricks.html'], ['dino', 'Dino Dash', 'dino.html'], ['towers', 'Tower Defense', 'towers.html'], ['corporun', 'Corpo Run', 'corporun.html'], ['bigswing', 'Big Swing', 'bigswing.html'], ['launcher', 'ARKS Launcher', 'launcher.html'], ['train', 'ARKS Train Station', 'train.html']];
  for (const [game, label, page] of ALSO) {
    await api(`/api/paused/${game}`, 'PUT', { state: { v: 1, of: game }, detail: `Paused in ${label}` }, Ana.h);
    const row = (await mine(Ana)).find(g => g.game === game);
    ok(`${label} can be paused, and is in the Continue row`, !!row && row.href === page && row.title === label && row.detail === `Paused in ${label}` &&
      (await api(`/api/paused/${game}`, 'GET', null, Ana.h)).data.paused.state.of === game && (await api(`/api/paused/${game}`, 'GET', null, Ben.h)).data.paused === null, JSON.stringify(row));
    await api(`/api/paused/${game}`, 'DELETE', null, Ana.h);
  }
  ok('a game that doesn\'t pause this way is refused', (await api('/api/paused/chess', 'GET', null, Ana.h)).status === 404 || (await api('/api/paused/chess', 'GET', null, Ana.h)).status === 400);

  // (A game on several devices is a room, so it isn't kept this way. One on this device is.)
  await api('/api/paused/chess-here', 'PUT', { state: { v: 1, moves: [] }, detail: 'Paused after 2 moves' }, Ana.h);
  const hereRow = (await mine(Ana)).find(g => g.game === 'chess-here');
  ok('a chess game on one device is in the Continue row too, and only for its owner', !!hereRow && hereRow.title === 'Chess' && hereRow.href === 'chess.html?kept=1' &&
    hereRow.detail === 'Paused after 2 moves' && !(await mine(Ben)).some(g => g.game === 'chess-here'));
  await api('/api/paused/chess-here', 'DELETE', null, Ana.h);

  // A frozen game is handed out once: picking it up names its stamp.
  await api('/api/paused/sharks', 'PUT', { state: frozen, detail: 'one', stamp: 'stampone1' }, Ana.h);
  ok('a paused game carries the stamp it was kept with', (await api('/api/paused/sharks', 'GET', null, Ana.h)).data.paused.stamp === 'stampone1');
  ok('asking for a copy that isn\'t the one kept gets a no, and nothing goes', (await api('/api/paused/sharks?stamp=someother1', 'DELETE', null, Ana.h)).data.had === false &&
    (await api('/api/paused/sharks', 'GET', null, Ana.h)).data.paused !== null);
  const first = await api('/api/paused/sharks?stamp=stampone1', 'DELETE', null, Ana.h);
  const second = await api('/api/paused/sharks?stamp=stampone1', 'DELETE', null, Ana.h);
  ok('the first to pick it up gets it, and the second is told it\'s gone', first.data.had === true && second.data.had === false);
  const goneNow = (await api('/api/paused/sharks', 'GET', null, Ana.h)).data;
  ok('the arcade remembers which copy went', goneNow.paused === null && goneNow.gone === 'stampone1' && !(await mine(Ana)).some(g => g.game === 'sharks'));
  const late = await api('/api/paused/sharks', 'PUT', { state: frozen, detail: 'one', stamp: 'stampone1' }, Ana.h);
  ok('a copy that was already picked up can\'t be kept again', late.status === 200 && late.data.kept === false && (await api('/api/paused/sharks', 'GET', null, Ana.h)).data.paused === null);
  const fresh = await api('/api/paused/sharks', 'PUT', { state: frozen, detail: 'two', stamp: 'stamptwo22' }, Ana.h);
  ok('…but the next pause is kept as usual', fresh.data.kept === true && (await api('/api/paused/sharks', 'GET', null, Ana.h)).data.paused.stamp === 'stamptwo22');
  ok('a stamp that isn\'t one is refused', (await api('/api/paused/sharks', 'PUT', { state: frozen, stamp: '<b>' }, Ana.h)).status === 400 &&
    (await api('/api/paused/sharks?stamp=a%20b', 'DELETE', null, Ana.h)).status === 400);
  const nested = await fetch(base + '/api/paused/sharks', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...Ana.h }, body: '{"state":' + '{"d":'.repeat(10000) + '1' + '}'.repeat(10000) + '}' });
  ok('something nested thousands deep is refused, not an error', nested.status === 400 || nested.status === 413, String(nested.status));
  ok('the size limit counts bytes', (await api('/api/paused/sharks', 'PUT', { state: { junk: '\u20ac'.repeat(20000) } }, Ana.h)).status === 413);
  await api('/api/paused/sharks', 'DELETE', null, Ana.h);

  // A Tower Defense Campaign between its levels is kept too, but it's on the game's setup screen and not in the row.
  await api('/api/paused/towers-campaign2', 'PUT', { state: { step: 3, score: 900 }, stamp: 'campaign1', replaces: [] }, Ana.h);
  ok('a Campaign is kept for its owner, and isn\'t in the Continue row', (await api('/api/paused/towers-campaign2', 'GET', null, Ana.h)).data.paused.state.step === 3 &&
    (await api('/api/paused/towers-campaign2', 'GET', null, Ben.h)).data.paused === null && !(await mine(Ana)).some(g => g.game.startsWith('towers')));
  await api('/api/paused/towers-campaign2', 'DELETE', null, Ana.h);

  // Two devices, each with a game of their own paused: the newest opens, and the other waits behind it.
  const pauseOn = (stamp, stage, more = {}) => api('/api/paused/snake', 'PUT', { state: { v: 1, stage }, detail: `Game ${stage}`, stamp, replaces: [], ...more }, Cy.h);
  const waits = async () => (await api('/api/paused/snake', 'GET', null, Cy.h)).data.paused;
  const pick = async stamp => (await api(`/api/paused/snake?stamp=${stamp}`, 'DELETE', null, Cy.h)).data.had;
  await pauseOn('phone1', 1);
  await pauseOn('laptop1', 2);
  ok('the newest of two paused games is the one that opens', (await waits()).stamp === 'laptop1' && (await mine(Cy)).filter(g => g.game === 'snake').length === 1 &&
    (await mine(Cy)).find(g => g.game === 'snake').detail === 'Game 2');
  ok('picking it up opens the way to the other, which was never erased', await pick('laptop1') && (await waits()).stamp === 'phone1' && (await waits()).state.stage === 1);
  await pauseOn('laptop2', 2, { replaces: ['laptop1'] });
  ok('pausing it again leaves both as they were', (await waits()).stamp === 'laptop2');
  await pauseOn('laptop3', 2, { replaces: ['laptop2', 'laptop1'] });
  ok('the same game kept again is still one game', await pick('laptop3') && (await waits()).stamp === 'phone1' && await pick('phone1') && (await waits()) === null);
  await pauseOn('phone2', 3);
  await pauseOn('laptop4', 4, { older: true });
  ok('a game that turns out to be the older of two waits behind the newer one', (await waits()).stamp === 'phone2' && await pick('phone2') && (await waits()).stamp === 'laptop4');
  ok('a copy that waited can be picked up only once too', await pick('laptop4') && !(await pick('laptop4')) && (await waits()) === null);
  for (let i = 1; i <= 8; i++) await pauseOn(`pile${i}x`, i);
  let pile = 0;
  while (await waits()) { await pick((await waits()).stamp); if (++pile > 20) break; }
  ok('games can\'t pile up without end', pile === 4, String(pile));
  await pauseOn('oldpage1', 5, { replaces: undefined });
  await pauseOn('oldpage2', 6, { replaces: undefined });
  ok('a page from before keeps one game, as it always did', await pick('oldpage2') && (await waits()) === null);
  {
    // One game that's kept over and over on two devices: every copy that went is remembered, not only the last one.
    await pauseOn('closed1', 8);
    const taken = await api('/api/paused/snake?stamp=closed1', 'DELETE', null, Cy.h);
    await pauseOn('other2', 8, { replaces: ['closed1'] });
    await pick('other2');
    await pauseOn('other3', 8, { replaces: ['other2', 'closed1'] });
    const old = await pauseOn('closed1', 8, { older: true });
    ok('a device that closed on a game doesn\'t get it back once it went on somewhere else, twice over', taken.data.had === true && old.data.kept === false && await pick('other3') && (await waits()) === null);
    await pauseOn('mine1x', 9);
    await pauseOn('mine2x', 9, { replaces: ['mine1x'] });
    ok('…or a copy that a later one of the same game took the place of', (await pauseOn('mine1x', 9)).data.kept === false && (await waits()).stamp === 'mine2x');
    const went = (await api('/api/paused/snake?stamp=mine1x', 'DELETE', null, Cy.h)).data, never = (await api('/api/paused/snake?stamp=never1x', 'DELETE', null, Cy.h)).data;
    ok('asking for a copy that went isn\'t the same answer as for one the arcade never got', went.had === false && went.gone === true && never.had === false && never.gone === false, JSON.stringify([went, never]));
    ok('…and the page is told which ones went', (await api('/api/paused/snake', 'GET', null, Cy.h)).data.went.includes('mine1x'));
    await pick('mine2x');

    // A Campaign stays with the arcade while it's played: whoever plays on from a copy first has it, and of two that are
    // the same one, the one further along is kept.
    const camp = (stamp, step, replaces, run = 'runaaa1', more = {}) => api('/api/paused/towers-campaign3', 'PUT', { state: { step }, stamp, replaces, run, far: step, ...more }, Cy.h);
    const has = async () => (await api('/api/paused/towers-campaign3', 'GET', null, Cy.h)).data.paused;
    const end = stamp => api(`/api/paused/towers-campaign3?stamp=${stamp}`, 'DELETE', null, Cy.h);
    await camp('level2a', 1, []);
    const a1 = await camp('level3a', 2, ['level2a']), b1 = await camp('level3b', 2, ['level2a']);
    ok('two devices play on from one Campaign: only the first has it', a1.data.kept === true && b1.data.kept === false && (await has()).stamp === 'level3a');
    await camp('level5a', 4, ['level3a', 'level2a']);
    ok('an old copy of it doesn\'t come back in front of the one that\'s further along', (await camp('level3c', 2, [])).data.kept === false && (await camp('level4b', 3, ['level2a'])).data.kept === false && (await has()).stamp === 'level5a');
    ok('…and one that got further takes its place, instead of waiting behind it', (await camp('level6b', 5, ['level2a'], 'runaaa1', { older: true })).data.kept === true && (await has()).stamp === 'level6b');
    await camp('other2x', 1, [], 'runbbb2', { older: true });
    await end('level6b');
    ok('started over once, it\'s gone, and a different one that waited is next', (await has()).stamp === 'other2x');
    ok('…and no old copy brings it back', (await camp('level9a', 5, ['level5a'])).data.kept === false && (await camp('level9b', 5, [])).data.kept === false && (await has()).stamp === 'other2x');
    await end('other2x');
    ok('that was all of them', (await has()) === null);
  }
  {
    // A word goes through a copy with every guess, so after a dozen more words none of the finished one's stamps is
    // remembered. The word itself is.
    const word = (stamp, replaces, run) => api('/api/paused/wordless', 'PUT', { state: { v: 1, run }, stamp, replaces, run, far: 0 }, Cy.h);
    const take = (stamp, run = '') => api(`/api/paused/wordless?stamp=${stamp}${run ? `&run=${run}` : ''}`, 'DELETE', null, Cy.h);
    const play = async (n, guesses) => {
      let last = [];
      for (let i = 0; i < guesses; i++) { await word(`word${n}x${i}`, last, `runword${n}`); last = [`word${n}x${i}`]; }
      return last[0];
    };
    await take(await play(0, 5));
    for (let n = 1; n <= 12; n++) await take(await play(n, 6));
    const { went, paused } = (await api('/api/paused/wordless', 'GET', null, Cy.h)).data;
    ok('a dozen words later the stamps of the first one are forgotten', paused === null && !went.some(s => s.startsWith('word0x')), String(went.length));
    ok('…and the finished word still can\'t come back', (await word('word0x2', [], 'runword0')).data.kept === false && (await word('word0y', ['word0x4'], 'runword0')).data.kept === false &&
      (await api('/api/paused/wordless', 'GET', null, Cy.h)).data.paused === null);
    const late = (await take('word0x4', 'runword0')).data;
    ok('…or be finished a second time', late.had === false && late.gone === true, JSON.stringify(late));
    // A page that closed as its word was solved: the score names the page's copies, and counts if nobody else went on.
    const win = (stamps, run) => api('/api/leaderboard', 'POST', { profileToken: Cy.h['X-Profile-Token'], themeId: 'classic', won: true, guesses: 2, hintsUsed: 0, word: 'plant', elapsedMs: 9000, difficulty: 'normal', kept: { stamps, run } });
    const there = async () => (await api('/api/paused/wordless', 'GET', null, Cy.h)).data.paused;
    await word('closea1', [], 'runclose1');
    ok('a score that names its kept word ends that word', (await win(['closea2', 'closea1'], 'runclose1')).status === 201 && (await there()) === null);
    await word('closeb1', [], 'runclose2');
    await take('closeb1', 'runclose2');
    ok('…and counts when the page\'s word that it was over got there first', (await win(['closeb1'], 'runclose2')).status === 201);
    await word('closec1', [], 'runclose3');
    await word('closec2', ['closec1'], 'runclose3');
    ok('…but not when another device went on with it', (await win(['closec1'], 'runclose3')).status === 409 && (await there()).stamp === 'closec2');
    await take('closec2', 'runclose3');
    ok('…or finished it', (await win(['closec1'], 'runclose3')).status === 409 && (await word('closec3', [], 'runclose3')).data.kept === false);
    // The score is remembered with the word: sent again, it's the same score and not a second one.
    const score = (run, more = {}) => api('/api/leaderboard', 'POST', { profileToken: Cy.h['X-Profile-Token'], themeId: 'classic', won: true, guesses: 2, hintsUsed: 0, word: 'crane', elapsedMs: 9000, difficulty: 'normal', run, ...more });
    const rows = async () => (await api('/api/leaderboard?theme=all&difficulty=normal&limit=100')).data.filter(r => r.word === 'crane').length;
    await word('closee1', [], 'runclose5');
    const had = await rows(), one = await score('runclose5', { kept: { stamps: ['closee1'], run: 'runclose5' } }), two = await score('runclose5', { kept: { stamps: ['closee1'], run: 'runclose5' } });
    ok('a word\'s score that\'s sent again counts once, with the same answer', one.status === 201 && two.status === 200 && two.data.id === one.data.id && two.data.score === one.data.score && (await rows()) === had + 1, JSON.stringify([one.data, two.data]));
    const g = { profileToken: undefined, name: 'Wren' };
    ok('…a guest\'s too, and another word\'s is its own', (await score('runguest1', g)).status === 201 && (await score('runguest1', g)).status === 200 && (await score('runguest2', g)).status === 201 && (await rows()) === had + 3);
    ok('…and one the arcade never got counts', (await win(['closed1'], 'runclose4')).status === 201);
    await word('fresh0', [], 'runfresh');
    ok('a copy that gets there twice is taken twice', (await word('fresh0', [], 'runfresh')).data.kept === true && (await take('fresh0')).data.had === true);
  }
  {
    // Two games with the same person say which is which: when each was last played.
    const seat = d => ({ playerId: d.playerId, token: d.token }), codes = [];
    const milo = async code => { const g = (await api(`/api/spinsolve/rooms/${code}/join`, 'POST', { name: 'Milo' })).data; await api(`/api/spinsolve/rooms/${code}/ready`, 'POST', { ...seat(g), ready: true }); };
    const rows = async () => (await mine(Cy)).filter(g => g.game === 'spinsolve');
    for (let i = 0; i < 2; i++) {
      const r = (await api('/api/spinsolve/rooms', 'POST', { level: 'kids' }, Cy.h)).data;
      await milo(r.code);
      await api(`/api/spinsolve/rooms/${r.code}/start`, 'POST', seat(r));
      codes.push(r.code);
      const now = await rows();
      ok(i ? 'two games with the same person are marked as two that read the same' : 'one game with someone needs nothing more', now.length === i + 1 && now.every(g => !!g.twin === !!i && g.title === 'Spin & Solve with Milo' && g.updatedAt > 0), JSON.stringify(now));
    }
    // (One address has ten rooms at once, so these make place for the suites after this one.)
    for (const ref of codes) await api(`/api/spinsolve/test/hurry/${ref}`, 'POST', { what: 'close' });
  }
  ok('a list of copies that isn\'t one is refused', (await pauseOn('badlist1', 7, { replaces: 'laptop1' })).status === 400 && (await pauseOn('badlist1', 7, { replaces: ['<b>'] })).status === 400 && (await waits()) === null);

  return { pass, fail };
}

module.exports = { run };
