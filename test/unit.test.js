'use strict';

// Pure logic: dice, board shapes, the solver, scoring, and the progress rules.
// No server and no network — these are the things that must never quietly
// change, because every other test trusts them.

const path = require('node:path');
const ROOT = path.join(__dirname, '..');

const dice = require(path.join(ROOT, 'rambler/dice.js'));
const solver = require(path.join(ROOT, 'rambler/solver.js'));
const scoring = require(path.join(ROOT, 'rambler/scoring.js'));
const dictionary = require(path.join(ROOT, 'rambler/dictionary.js'));
const progress = require(path.join(ROOT, 'rambler/progress.js'));
const marathon = require(path.join(ROOT, 'rambler/marathon.js'));

async function run() {
  let pass = 0;
  let fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };

  console.log('\n-- the test-only adult pass stays in the tests --');
  {
    // arcade/adult-pin.js gives the test suite a pass of its own (TEST_ADULT_PASS), and only under NODE_ENV=test.
    // Each check loads it fresh in its own process, with that NODE_ENV.
    const { execFileSync } = require('node:child_process');
    const tryPass = env => execFileSync(process.execPath, ['-e',
      "const p=require('./arcade/adult-pin.js');process.stdout.write(String(p.matches('246810'))+','+String(p.matches('')))"],
      { cwd: require('node:path').join(__dirname, '..'), env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT || '', TEST_ADULT_PASS: '246810', ...env } }).toString();
    ok('in production the test pass unlocks nothing', tryPass({ NODE_ENV: 'production' }) === 'false,false');
    ok('…nor with NODE_ENV unset', tryPass({}) === 'false,false');
    ok('…nor in development', tryPass({ NODE_ENV: 'development' }) === 'false,false');
    ok('only the test suite can use it', tryPass({ NODE_ENV: 'test' }) === 'true,false');
  }

  console.log('\n-- the address a notification opens --');
  {
    const { sitePath } = require(path.join(ROOT, 'arcade/site-path.js'));
    ok('a path that starts with / is kept as it is', sitePath('/chess.html?room=ABCD') === '/chess.html?room=ABCD' && sitePath('/admin.html#bans') === '/admin.html#bans');
    ok('a bare page name gets its /', sitePath('chess.html?room=ABCD') === '/chess.html?room=ABCD' && sitePath('./trivia.html?join=WXYZ') === '/trivia.html?join=WXYZ');
    const refused = ['//elsewhere.example/x', 'https://elsewhere.example/x', 'http://elsewhere.example', 'javascript:alert(1)', 'JavaScript:alert(1)',
      '/\\elsewhere.example', '\\\\elsewhere.example\\x', 'chess.html\\x', '/chess.html?room=AB CD', ' /chess.html', '/chess.html\n', '/a\tb',
      '../admin.html', '/games/../admin.html', './/elsewhere.example', '', null, undefined, 7, {}, Object.create(null), '/' + 'a'.repeat(600)];
    const got = refused.filter(u => sitePath(u) !== null);
    ok('another site, a backslash, a space or a climb up is refused', got.length === 0, JSON.stringify(got));
    const sneaky = ['/a/%2e%2e/b', '/a/%2E%2e/b', '/%2e/x', '/games/.%2E/admin.html', '/.//elsewhere.example', '/a//b', '/chess.html//', 'a//b'];
    const through = sneaky.filter(u => sitePath(u) !== null);
    ok('a dot written as %2e, and a // anywhere in the page\'s path, are refused too', through.length === 0, JSON.stringify(through));
    ok('…but a ?question or #part may hold them', sitePath('/chess.html?back=a//b&v=1%2e2') === '/chess.html?back=a//b&v=1%2e2' && sitePath('/admin.html#a//b') === '/admin.html#a//b');
    // The sign-in service takes 300 characters in all, the / included.
    const long = n => '/' + 'a'.repeat(n - 1);
    ok('a path of 300 characters is kept, and one of 301 is refused', sitePath(long(300)) === long(300) && sitePath(long(301)) === null);
    ok('…counted after a bare name got its /', sitePath('a'.repeat(299)) === long(300) && sitePath('a'.repeat(300)) === null);
    const serviceRule = /^\/(?![/\\])[^\s]{0,299}$/;
    const kept = ['/chess.html?room=ABCD', 'chess.html?room=ABCD', './trivia.html?join=WXYZ', long(300), 'a'.repeat(299), '/'].map(sitePath);
    ok('everything it lets through is something the sign-in service accepts', kept.every(u => typeof u === 'string' && serviceRule.test(u)), JSON.stringify(kept.map(u => String(u).slice(0, 40))));

    // push.js itself: what it sends, what it keeps to itself and what it writes to the server log, checked in its
    // own process with stand-ins for the database and the sign-in service (test/push-address-check.js).
    let checks = [], why = '';
    try {
      const out = require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'test/push-address-check.js')],
        { env: { ...process.env, NODE_ENV: 'test' }, encoding: 'utf8' });
      checks = JSON.parse(out.trim().split('\n').pop());
    } catch (e) { why = String(e.stderr || e.message).slice(0, 400); }
    ok('the checks on what a notification sends ran', checks.length >= 15, why);
    for (const [label, passed, details] of checks) ok(label, passed, details);
  }

  console.log('\n-- a feedback screenshot opens wherever the arcade sits --');
  {
    // Express refuses to send a file when a folder on the way to it starts with a dot. The arcade can sit inside
    // such a folder, so the picture is served here from one, through the same helper the admin page's route uses.
    const os = require('node:os'), fsx = require('node:fs'), http = require('node:http');
    const { sendPicture } = require(path.join(ROOT, 'arcade/feedback.js'));
    const top = fsx.mkdtempSync(path.join(os.tmpdir(), 'arcade-shot-'));
    const dir = path.join(top, '.hidden', 'data', 'feedback');
    fsx.mkdirSync(dir, { recursive: true });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    fsx.writeFileSync(path.join(dir, '7.png'), png);
    fsx.writeFileSync(path.join(dir, '8.jpg'), png);
    const app = require('express')();
    app.get('/picture/:name', (req, res) => sendPicture(res, path.join(dir, req.params.name)));
    const server = http.createServer(app);
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const at = `http://127.0.0.1:${server.address().port}/picture/`;
    const shot = await fetch(at + '7.png'), bytes = Buffer.from(await shot.arrayBuffer());
    ok('a screenshot is sent from a folder whose path has a part that starts with a dot', shot.status === 200 && bytes.equals(png), `status ${shot.status}`);
    ok('…as a picture the browser won\'t guess at', shot.headers.get('content-type') === 'image/png' && shot.headers.get('x-content-type-options') === 'nosniff');
    const jpg = await fetch(at + '8.jpg');
    ok('…and a .jpg one as a JPEG', jpg.status === 200 && jpg.headers.get('content-type') === 'image/jpeg', `status ${jpg.status}`);
    ok('one that isn\'t there is a 404', (await fetch(at + '9.png')).status === 404);
    await new Promise(r => server.close(r));
    try { fsx.rmSync(top, { recursive: true, force: true }); } catch { /* the system clears its temp folder */ }
  }

  console.log('\n-- dice and board shape --');
  ok('4x4 rolls 16 tiles', dice.rollBoard(4).length === 16);
  ok('5x5 rolls 25 tiles', dice.rollBoard(5).length === 25);
  ok('rectangles roll the right count', dice.rollBoard({ cols: 4, rows: 6 }).length === 24);
  ok('a corner has 3 neighbors', dice.neighbors(4)[0].length === 3);
  ok('an interior cell has 8', dice.neighbors(4)[5].length === 8);
  ok('rectangular adjacency is right', dice.neighbors({ cols: 4, rows: 2 })[0].length === 3);
  ok('bad dimensions are rejected', (() => {
    try { dice.dims({ cols: 1, rows: 1 }); return false; } catch { return true; }
  })());

  console.log('\n-- the Qu tile --');
  const qb = ['QU', 'I', 'T', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X'];
  ok('QUIT walks the Qu tile as two letters', !!dice.findPath(qb, 4, 'QUIT'));
  ok('QIT does not', dice.findPath(qb, 4, 'QIT') === null);

  console.log('\n-- growing a board --');
  const base = ['C', 'A', 'T', 'S'];
  const dim = { cols: 2, rows: 2 };
  for (const side of dice.SIDES) {
    const g = dice.growBoard(base, dim, side, () => 0.5);
    ok(`grow ${side} keeps the cell count consistent`, g.board.length === g.cols * g.rows,
      `${g.board.length} vs ${g.cols}x${g.rows}`);
  }
  const topGrown = dice.growBoard(base, dim, 'top', () => 0.5);
  ok('growing upward leaves the original rows intact', topGrown.board.slice(2).join('') === 'CATS');

  console.log('\n-- dictionary profiles --');
  const checks = [
    ['CAT', 'kids', true], ['CAT', 'adult', true],
    ['FUCK', 'kids', false], ['FUCK', 'adult', true],
    ['SHITTING', 'kids', false], ['SHITTING', 'adult', true],
    ['DUMBASS', 'kids', false], ['DUMBASS', 'adult', true],
    // American English only: the US spelling scores, the British one doesn't
    ['COLOR', 'kids', true], ['COLOUR', 'kids', false], ['COLOUR', 'adult', false],
    ['GRAY', 'kids', true], ['GREY', 'kids', false], ['CENTER', 'kids', true], ['CENTRE', 'kids', false],
    ['TRAVELED', 'kids', true], ['TRAVELLED', 'kids', false], ['ORGANIZE', 'kids', true], ['ORGANISE', 'kids', false],
    ['WANKER', 'adult', false],
    // American words the British filter must leave alone
    ['SURPRISE', 'kids', true], ['ADVERTISE', 'kids', true], ['SHOES', 'kids', true], ['SCOURING', 'kids', true],
    ['TIMBRE', 'kids', true], ['FILLED', 'kids', true], ['CONTROLLED', 'kids', true], ['ENROLLED', 'kids', true],
    ['RIZZ', 'kids', false], ['RIZZ', 'adult', true],
    // innocent words the blocklist's inflections used to catch by accident
    ['HEROINES', 'kids', true], ['BONKERS', 'kids', true],
    ['SPUNKY', 'kids', true], ['COCKY', 'kids', true],
    // mild words deliberately left playable for children
    ['NUT', 'kids', true], ['CRACK', 'kids', true], ['WEED', 'kids', true], ['FART', 'kids', true]
  ];
  let bad = 0;
  for (const [w, p, want] of checks) {
    if (dictionary.isWord(w, p) !== want) { bad++; console.log(`        ${w} (${p}) expected ${want}`); }
  }
  ok(`all ${checks.length} dictionary rules hold`, bad === 0, bad ? `${bad} wrong` : '');
  ok('the kids list is not empty', dictionary.stats.kids > 150000);
  ok('the adult list is larger than the kids list', dictionary.stats.adult > dictionary.stats.kids);

  console.log('\n-- scoring --');
  ok('3 and 4 letters score 2', scoring.wordPoints('CAT', 4) === 2 && scoring.wordPoints('CATS', 4) === 2 && scoring.wordPoints('CATS', 5) === 2);
  ok('5 scores 4', scoring.wordPoints('CATER', 4) === 4);
  ok('6 scores 6', scoring.wordPoints('CATERS', 4) === 6);
  ok('7 scores 10', scoring.wordPoints('CATERER', 4) === 10);
  ok('8+ scores 20', scoring.wordPoints('CATERERS', 4) === 20 && scoring.wordPoints('CATERERSS', 4) === 20);
  ok('a 3-letter word scores nothing on 5x5', scoring.wordPoints('CAT', 5) === 0);

  console.log('\n-- duplicate cancellation --');
  const valid = w => ({ valid: ['AAA', 'BBB', 'CCC'].includes(w), reason: null });
  const r = scoring.scoreRound({
    size: 4, min: 3, validator: valid,
    players: [
      { id: 'a', name: 'Ada', words: ['AAA', 'BBB'] },
      { id: 'b', name: 'Bo', words: ['CCC', 'BBB'] },
      { id: 'c', name: 'Cy', words: [] }
    ]
  });
  ok('a word two players found is canceled', r.canceled.includes('BBB'), JSON.stringify(r.canceled));
  ok('both are left on 2 points', r.results[0].score === 2 && r.results[1].score === 2);
  ok('a tie shares rank 1', r.results.filter(p => p.rank === 1).length === 2);
  ok('the player with nothing ranks last', r.results[2].rank === 3);

  console.log('\n-- solver --');
  const known = ['C', 'A', 'T', 'S', 'O', 'R', 'E', 'D', 'N', 'I', 'L', 'P', 'E', 'S', 'T', 'A'];
  const found = solver.solveWords(known, 4, 'kids');
  ok('finds a decent haul on a known board', found.length > 100, String(found.length));
  ok('includes an obvious word', found.includes('CAT'));
  ok('excludes a word not on the board', !found.includes('ZEBRA'));

  console.log('\n-- streaks --');
  const mk = (last, streak) => ({ lastPlayed: last, streak, longestStreak: streak });
  ok('a first game starts at 1', progress.nextStreak(mk(null, 0), '2026-09-12') === 1);
  ok('a second game the same day does not double-count', progress.nextStreak(mk('2026-09-12', 4), '2026-09-12') === 4);
  ok('the next day extends it', progress.nextStreak(mk('2026-09-11', 4), '2026-09-12') === 5);
  ok('a missed day resets it', progress.nextStreak(mk('2026-09-09', 9), '2026-09-12') === 1);
  ok('it survives a month boundary', progress.nextStreak(mk('2026-08-31', 3), '2026-09-01') === 4);

  console.log('\n-- the daily board is reproducible --');
  const d1 = progress.dailyBoard('2026-09-12', 'kids');
  const d2 = progress.dailyBoard('2026-09-12', 'kids');
  const d3 = progress.dailyBoard('2026-09-13', 'kids');
  ok('the same date gives the same board', d1.board.join('') === d2.board.join(''));
  ok('a different date gives a different board', d1.board.join('') !== d3.board.join(''));
  ok('the daily board is worth playing', d1.totalWords >= 35, String(d1.totalWords));

  // The date is the whole seed. Put the dictionary in it and the house is no
  // longer playing the same board, which is the only thing the daily is for.
  const dAdult = progress.dailyBoard('2026-09-12', 'adult');
  ok('the dictionary does not change the letters', d1.board.join('') === dAdult.board.join(''));
  ok('but it does change what is findable', dAdult.totalWords >= d1.totalWords,
    `${dAdult.totalWords} vs ${d1.totalWords}`);

  console.log('\n-- marathon --');
  const session = marathon.create({ profile: 'kids', difficulty: 'normal' });
  const startEnds = session.endsAt;
  let cur = marathon.view(marathon.get(session.id));
  let grew = null;
  for (let i = 0; i < 12; i++) {
    const live = marathon.get(session.id);
    const words = solver.solveWords(live.board, { cols: live.cols, rows: live.rows }, 'kids', { min: live.minLength });
    const have = new Set(live.found.map(f => f.word));
    const next = words.find(w => !have.has(w));
    if (!next) break;
    const res = marathon.submit(session.id, next);
    cur = res;
    if (res.grew) grew = res.grew;
  }
  ok('finding words buys time', cur.endsAt > startEnds, `${cur.endsAt - startEnds}ms`);
  ok('the board grows', !!grew, JSON.stringify(grew));
  ok('growth raises the level', cur.level > 1, String(cur.level));
  ok('tiles still match the shape after growing', cur.board.length === cur.cols * cur.rows);
  const done = marathon.finish(session.id);
  ok('finishing yields a final score', typeof done.finalScore === 'number');
  ok('nothing is accepted after the end', (() => {
    try { marathon.submit(session.id, 'CAT'); return false; } catch (e) { return e.status === 409; }
  })());

  console.log('\n-- wordless hints --');
  const hints = require(path.join(ROOT, 'arcade/wordless-hints.js'));
  const common = dictionary.load().common;
  const leaks = [];
  for (const [themeId, words] of Object.entries(hints.BUILTIN)) {
    for (const [w, [, clue]] of Object.entries(words)) if (clue.toLowerCase().includes(w)) leaks.push(`${themeId}:${w}`);
  }
  ok('no built-in clue contains its own word', leaks.length === 0, leaks.join(', '));
  const classic = { id: 'classic', subject: 'word' };
  const apple = hints.hintsFor(classic, 'apple', common);
  ok('Classic words get a dictionary clue', /fruit/i.test(apple.clue || ''), apple.clue);
  ok('…and a kid-friendly category', apple.category === 'Thing');
  const ends = hints.endsLike('bottle', common);
  ok('ends-like finds a word with the same ending', !!ends && ends.endsWith('TLE') && ends !== 'BOTTLE', ends);
  ok('…that does not share the first letter', ends && ends[0] !== 'B');
  const bart = hints.hintsFor({ id: 'simpsons', subject: 'Simpsons character or thing' }, 'bart', common);
  ok('built-in themes have hand-written clues', bart.category === 'Character' && /skateboard/.test(bart.clue));
  const mine = hints.hintsFor({ id: 'minecraft', subject: 'Minecraft thing', clues: {} }, 'creeper', common);
  ok('custom themes never borrow dictionary clues', mine.clue === null && mine.category === 'Minecraft thing');
  const cleaned = hints.cleanClues({ creeper: 'Green and explodes', zombie: 'Not in the theme', sheep: 'A sheep, baa' }, ['creeper', 'sheep']);
  ok('pasted clues keep only theme words that do not give the word away',
    Object.keys(cleaned).join() === 'creeper', JSON.stringify(cleaned));

  console.log('\n-- chess --');
  const Chess = require(path.join(ROOT, 'public/chess-engine.js'));
  // Known move counts for standard test positions. Any rules bug changes them.
  const perfts = [
    [Chess.START, 3, 8902],
    ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 2, 2039],
    ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 3, 2812],
    ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 3, 9467],
    ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 2, 1486]
  ];
  for (const [fen, depth, want] of perfts) {
    const got = Chess.perft(Chess.fromFen(fen), depth);
    ok(`perft ${depth} = ${want} for ${fen.split(' ')[0].slice(0, 18)}…`, got === want, String(got));
  }
  const fools = Chess.fromFen();
  for (const [from, to] of [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']]) Chess.play(fools, { from, to });
  ok('fool\'s mate is checkmate for Black', Chess.status(fools).reason === 'checkmate' && Chess.status(fools).winner === 'b');
  ok('an illegal move is refused', Chess.play(Chess.fromFen(), { from: 'e2', to: 'e5' }) === null);
  const stale = Chess.fromFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  ok('stalemate is a draw', Chess.status(stale).reason === 'stalemate');
  const mateIn1 = Chess.fromFen('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
  const aiMove = Chess.bestMove(mateIn1, 'medium');
  ok('the computer finds mate in one', Chess.name(aiMove.from) + Chess.name(aiMove.to) === 'h5f7');
  const promo = Chess.fromFen('8/P6k/8/8/8/8/8/K7 w - - 0 1');
  ok('promotion makes the piece you pick', Chess.play(promo, { from: 'a7', to: 'a8', promo: 'n' }).san === 'a8=N');

  console.log('\n-- spin & solve --');
  const puzzles = require(path.join(ROOT, 'spinsolve/kids-puzzles.js'));
  ok('there are plenty of puzzles', puzzles.length >= 150, String(puzzles.length));
  ok('every word fits on the board (12 letters max)',
    puzzles.every(p => p.answer.split(' ').every(w => w.length <= 12)));
  ok('puzzles use only capitals, spaces and simple punctuation', puzzles.every(p => /^[A-Z '&?!-]+$/.test(p.answer)));
  const spinBanks = require(path.join(ROOT, 'spinsolve/puzzles.js'));
  const badBuiltins = Object.entries(spinBanks.BUILTIN)
    .flatMap(([lv, list]) => list.filter(p => spinBanks.checkPuzzle(p).error).map(p => `${lv}: ${p.answer}`));
  ok('every built-in puzzle at every level passes the pack checks', badBuiltins.length === 0, badBuiltins.join(', '));
  ok('each adult level has its own bank', ['cheeky', 'spicy', 'filthy'].every(l => spinBanks.BUILTIN[l].length >= 30));
  // The big banks: plain text files in spinsolve/bank/<level>/, one answer to a line.
  const bankSizes = Object.fromEntries(Object.entries(spinBanks.BUILTIN).map(([lv, list]) => [lv, list.length]));
  ok('there are at least 2,500 family puzzles', bankSizes.kids >= 2500, JSON.stringify(bankSizes));
  ok('…and at least 500 at each adult level', ['cheeky', 'spicy', 'filthy'].every(l => bankSizes[l] >= 500), JSON.stringify(bankSizes));
  ok('…which makes 4,000 or more in all', Object.values(bankSizes).reduce((n, x) => n + x, 0) >= 4000, JSON.stringify(bankSizes));
  const lettersOnly = a => a.replace(/[^A-Z]/g, '');
  const repeats = Object.entries(spinBanks.BUILTIN).flatMap(([lv, list]) => {
    const seen = new Set();
    return list.filter(q => seen.has(lettersOnly(q.answer)) || !seen.add(lettersOnly(q.answer))).map(q => `${lv}: ${q.answer}`);
  });
  ok('no answer comes up twice in a level, even with different spaces or punctuation', repeats.length === 0, repeats.slice(0, 8).join(', '));
  ok('every puzzle has a category that fits its label', Object.values(spinBanks.BUILTIN).every(list => list.every(q => q.category && q.category.length <= 24)));
  const kidsBlocked = new Set(require('node:fs').readFileSync(path.join(ROOT, 'words/blocklist-kids.txt'), 'utf8').split(/\r?\n/).map(w => w.trim().toUpperCase()).filter(w => w && !w.startsWith('#')));
  const rudeForKids = spinBanks.BUILTIN.kids.filter(q => q.answer.split(/[^A-Z]+/).some(w => kidsBlocked.has(w))).map(q => q.answer);
  ok('no family puzzle uses a word from the kids blocklist', rudeForKids.length === 0, rudeForKids.slice(0, 8).join(', '));
  const swears = /\b(FUCK\w*|SHIT\w*|ASSHOLE|BITCH\w*|COCK|PUSSY|BONER|PORN\w*|SEX|SEXY)\b/;
  const swearingForKids = spinBanks.BUILTIN.kids.filter(q => swears.test(q.answer)).map(q => q.answer);
  ok('…or any swearing', swearingForKids.length === 0, swearingForKids.slice(0, 8).join(', '));
  // A line that can't go on the board is left out when the bank is read, not turned into a puzzle.
  const parsed = spinBanks.parseBank(['# Thing', 'red balloon', 'ROUTE 66', 'SUPERCALIFRAGILISTIC', '', '# ', 'ICE CREAM', `${'A'.repeat(60)} ${'B'.repeat(60)}`, 'COLOUR WHEEL'].join('\n'));
  ok('reading a bank keeps the lines that fit, in capitals, under their category',
    parsed.puzzles.map(q => `${q.category}: ${q.answer}`).join(' | ') === 'Thing: RED BALLOON | Phrase: ICE CREAM', JSON.stringify(parsed.puzzles));
  ok('…and counts the ones it left out (a number, a word too long, a British spelling)', parsed.skipped === 4, String(parsed.skipped));
  const bankDir = path.join(ROOT, 'spinsolve/bank');
  const nodeFs = require('node:fs');
  const unfit = nodeFs.readdirSync(bankDir).flatMap(level => nodeFs.readdirSync(path.join(bankDir, level)).filter(f => f.endsWith('.txt')).flatMap(f => {
    let category = 'Phrase';
    return nodeFs.readFileSync(path.join(bankDir, level, f), 'utf8').split(/\r?\n/).map(l => l.trim()).filter(Boolean).flatMap(l => {
      if (l.startsWith('#')) { category = l.slice(1).trim(); return []; }
      const res = spinBanks.checkPuzzle({ category, answer: l });
      return res.error || res.puzzle.answer !== l ? [`${level}/${f}: ${l} (${res.error || 'not in capitals'})`] : [];
    });
  }));
  ok('every line in the bank files is a puzzle that fits, written in capitals', unfit.length === 0, unfit.slice(0, 6).join('; '));
  ok('no puzzle uses a British spelling',
    puzzles.every(p => p.answer.split(' ').every(w => !dictionary.isBritish(w.replace(/[^A-Z]/g, '')))));
  // A game nobody touches is kept for a day, so a page that reloads after a
  // locked screen finds it again; after that it's cleared.
  const spinGame = require(path.join(ROOT, 'spinsolve/game.js'));
  const HOUR = 60 * 60 * 1000;
  const keptGame = spinGame.start({ pool: puzzles.slice(0, 5), names: ['Kim'], rounds: 3, level: 'kids' });
  ok('a game is kept for 24 hours after its last move', spinGame.KEEP_MS === 24 * HOUR);
  spinGame.sweep(Date.now() + 23 * HOUR);
  ok('a game nobody touched for 23 hours is still there', spinGame.games.has(keptGame.id));
  spinGame.sweep(Date.now() + 25 * HOUR);
  ok('…and after a day without a move it is cleared', !spinGame.games.has(keptGame.id));
  const doneGame = spinGame.start({ pool: puzzles.slice(0, 5), names: ['Kim'], rounds: 1, level: 'kids' });
  spinGame.solve(doneGame, doneGame.puzzle.answer);
  spinGame.nextRound(doneGame);
  spinGame.sweep(Date.now() + 5 * 60 * 1000);
  ok('a finished game waits ten minutes for its score to be saved', doneGame.phase === 'over' && spinGame.games.has(doneGame.id));
  spinGame.sweep(Date.now() + 11 * 60 * 1000);
  ok('…and then it is cleared', !spinGame.games.has(doneGame.id));
  // One visitor's share of games is counted the way the rate limiter counts
  // visitors: a whole IPv6 network is one, so changing addresses inside it
  // doesn't get more than an address's share.
  const fewPuzzles = puzzles.slice(0, 5);
  const startFrom = ip => spinGame.start({ pool: fewPuzzles, names: ['Kim'], rounds: 3, level: 'kids', ip });
  spinGame.games.clear();
  const SHARE = spinGame.MAX_PER_ADDRESS;
  for (let i = 1; i <= SHARE + 2; i++) startFrom(`2001:db8:1:2::${i.toString(16)}`);
  ok('many games from one IPv6 network leave it the share it may have', spinGame.games.size === SHARE);
  for (let i = 0; i < SHARE + 2; i++) startFrom('203.0.113.7');
  ok('…and one IPv4 address gets a share of its own', spinGame.games.size === 2 * SHARE);
  startFrom('2001:db8:9:9::1');
  ok('a different IPv6 network is a different visitor', spinGame.games.size === 2 * SHARE + 1);
  // A signed-in player's games are counted by profile and a guest's by address, so a
  // guest at the same address can't push out a game that's kept for a person.
  spinGame.games.clear();
  const startAs = (profileId, ip) => spinGame.start({ pool: fewPuzzles, names: ['Kim'], rounds: 3, level: 'kids', profileId, ip });
  const kimsGame = startAs('p1', '203.0.113.7');
  spinGame.solve(kimsGame, 'NOT THE ANSWER');
  kimsGame.touched -= 60 * 1000;
  for (let i = 0; i < SHARE + 2; i++) startFrom('203.0.113.7');
  ok('many guest games from a person\'s own address leave that person\'s game alone',
    spinGame.games.has(kimsGame.id) && spinGame.games.size === SHARE + 1);
  for (let i = 0; i < 12; i++) startAs('p1', `198.51.100.${i}`);
  ok('a profile gets its ten wherever it plays, and a game with no move in it goes before one that was played',
    spinGame.games.has(kimsGame.id) && [...spinGame.games.values()].filter(g => g.profileId === 'p1').length === spinGame.MAX_PER_OWNER);
  // A house whose guests have a full share of games from earlier: the one somebody just started isn't the one that goes
  // when the next person starts, though nobody has made a move in it yet. One left alone for a while is.
  spinGame.games.clear();
  const fromEarlier = Array.from({ length: SHARE - 1 }, (_, i) => {
    const g = startFrom('203.0.113.7');
    spinGame.solve(g, 'NOT THE ANSWER');
    g.touched -= 20 * HOUR - i;
    return g;
  });
  const justStarted = startFrom('203.0.113.7');
  startFrom('203.0.113.7');
  ok('a game somebody just started stays when the next person starts one', spinGame.games.has(justStarted.id) && !spinGame.games.has(fromEarlier[0].id));
  justStarted.touched -= 11 * 60 * 1000;
  startFrom('203.0.113.7');
  ok('…and one nobody made a move in for ten minutes goes before a played one', !spinGame.games.has(justStarted.id) && spinGame.games.has(fromEarlier[1].id));
  spinGame.games.clear();
  const overGame = spinGame.start({ pool: fewPuzzles, names: ['Kim'], rounds: 1, level: 'kids', ip: '203.0.113.7' });
  spinGame.solve(overGame, overGame.puzzle.answer);
  spinGame.nextRound(overGame);
  const going = Array.from({ length: SHARE - 1 }, () => startFrom('203.0.113.7'));
  startFrom('203.0.113.7');
  ok('a game that\'s over makes room before one that\'s going', !spinGame.games.has(overGame.id) && going.every(g => spinGame.games.has(g.id)));
  // A full arcade makes room by dropping the game that has sat untouched the
  // longest, instead of turning the new player away.
  spinGame.games.clear();
  const sat = startFrom('10.0.0.1');
  sat.touched -= 60 * 1000;
  for (let i = 1; i < spinGame.MAX_GAMES; i++) startFrom(`10.${1 + (i >> 16)}.${(i >> 8) & 255}.${i & 255}`);
  ok('the arcade can hold its full number of games', spinGame.games.size === spinGame.MAX_GAMES && spinGame.games.has(sat.id));
  const oneMore = startFrom('10.200.0.1');
  ok('one more still gets in, and the longest-idle game makes room for it',
    spinGame.games.size === spinGame.MAX_GAMES && spinGame.games.has(oneMore.id) && !spinGame.games.has(sat.id));
  const longKept = [...spinGame.games.values()][5];
  Object.assign(longKept, { profileId: 'p9', moved: true, touched: longKept.touched - 60 * 60 * 1000 });
  const another = startFrom('10.200.0.2');
  ok('…but a game kept for a person stays, however quiet, while there are games nobody played',
    spinGame.games.size === spinGame.MAX_GAMES && spinGame.games.has(another.id) && spinGame.games.has(longKept.id));
  ok('every game uses the one list of puzzles it was handed, not a copy', [...spinGame.games.values()].every(g => g.pool === fewPuzzles));
  spinGame.games.clear();
  // A game is written down after every move and read back when the arcade starts,
  // so a restart ends nobody's game. Here the "database" is a Map.
  const kept = new Map();
  spinGame.useStore({ save: (id, state) => kept.set(id, state), remove: id => kept.delete(id), all: () => [...kept].map(([id, state]) => ({ id, state })) });
  const savedGame = spinGame.start({ pool: fewPuzzles, poolKey: 'level:kids', names: ['Kim'], rounds: 3, level: 'kids', profileId: 'p1', ip: '203.0.113.9' });
  ok('a new game is written down', kept.has(savedGame.id));
  ok('…without its list of puzzles, and without the visitor\'s address',
    !('pool' in JSON.parse(kept.get(savedGame.id))) && !kept.get(savedGame.id).includes('203.0.113.9'));
  ok('a game nobody has made a move in isn\'t in the Continue list', spinGame.mine('p1').length === 0);
  spinGame.solve(savedGame, 'NOT THE ANSWER');
  ok('every move is written down as it happens', JSON.parse(kept.get(savedGame.id)).strikes === 1 && JSON.parse(kept.get(savedGame.id)).moved === true);
  const viewBefore = JSON.stringify(spinGame.view(savedGame));
  spinGame.games.clear();   // the arcade stops: memory is gone, the database isn't
  const kidsList = { level: 'kids', adult: false, pool: fewPuzzles };
  const cameBack = spinGame.restore(key => (key === 'level:kids' ? kidsList : null));
  const again = spinGame.games.get(savedGame.id);
  ok('after a restart the game comes back as it was', cameBack === 1 && !!again && again !== savedGame && JSON.stringify(spinGame.view(again)) === viewBefore);
  ok('…on the same shared list of puzzles, with its letters as sets again', again.pool === fewPuzzles && again.revealed instanceof Set && again.used instanceof Set);
  ok('a profile\'s game that was played is in their Continue list, and nobody else\'s',
    spinGame.mine('p1').length === 1 && spinGame.mine('p1')[0].id === savedGame.id && spinGame.mine('p2').length === 0 && spinGame.mine(null).length === 0);
  ok('…and it can be played on', spinGame.solve(again, again.puzzle.answer).correct === true && JSON.parse(kept.get(savedGame.id)).phase === 'roundover');
  spinGame.sweep(Date.now() + 29 * 24 * HOUR);
  ok('a profile\'s game that was played is kept for 30 quiet days', spinGame.KEEP_PLAYED_MS === 30 * 24 * HOUR && spinGame.games.has(savedGame.id) && kept.has(savedGame.id));
  spinGame.sweep(Date.now() + 31 * 24 * HOUR);
  ok('…and then it is cleared, from the database too', !spinGame.games.has(savedGame.id) && !kept.has(savedGame.id));
  const guestGame = spinGame.start({ pool: fewPuzzles, poolKey: 'level:kids', names: ['Gus'], rounds: 3, level: 'kids' });
  spinGame.solve(guestGame, 'NOT THE ANSWER');
  const untouchedGame = spinGame.start({ pool: fewPuzzles, poolKey: 'level:kids', names: ['Kim'], rounds: 3, level: 'kids', profileId: 'p1' });
  spinGame.sweep(Date.now() + 25 * HOUR);
  ok('a guest\'s game, and a profile\'s game with no move in it, are still cleared after a quiet day',
    !spinGame.games.has(guestGame.id) && !spinGame.games.has(untouchedGame.id) && kept.size === 0);
  // A game whose pack was deleted while the arcade was down carries on with the puzzle it's on.
  const orphan = spinGame.start({ pool: fewPuzzles, poolKey: 'pack:99', names: ['Kim'], rounds: 3, level: 'kids' });
  spinGame.games.clear();
  spinGame.restore(() => null);
  ok('a game whose list of puzzles is gone carries on with the puzzle it has',
    spinGame.games.has(orphan.id) && spinGame.games.get(orphan.id).pool.length === 1 && spinGame.games.get(orphan.id).pool[0].answer === orphan.puzzle.answer);
  // A game only gets its list back when the list is still the level the game was started on.
  spinGame.games.clear();
  spinGame.restore(() => ({ level: 'filthy', adult: true, pool: [{ category: 'Phrase', answer: 'NOT FOR KIDS' }] }));
  ok('a family game never comes back holding an adult level\'s puzzles',
    spinGame.games.has(orphan.id) && spinGame.games.get(orphan.id).pool.length === 1 && spinGame.games.get(orphan.id).pool[0].answer === orphan.puzzle.answer);
  // Rows that aren't games are left out and cleared away instead of stopping the arcade from starting.
  kept.set('junk', '{not json');
  kept.set('empty', '{"id":"x","players":[]}');
  kept.set('nothing', 'null');
  const whole = JSON.parse(kept.get(orphan.id));
  const broken = { revealed: 5, used: {}, usedPuzzles: true, players: [null], cur: 4, phase: 'paused', rounds: 2, puzzle: null, adult: 'no', level: 7 };
  Object.entries(broken).forEach(([field, value], i) => {
    const id = i.toString(16).repeat(32);
    kept.set(id, JSON.stringify({ ...whole, id, [field]: value }));
  });
  kept.set('f'.repeat(32), JSON.stringify({ ...whole, id: 'e'.repeat(32) }));   // a row filed under another game's name
  spinGame.games.clear();
  let cameBackSound = -1;
  const quiet = console.error;
  console.error = () => {};
  try { cameBackSound = spinGame.restore(() => kidsList); } catch { /* the check below says so */ } finally { console.error = quiet; }
  ok('fourteen rows that aren\'t games are left out, and the one that is comes back', cameBackSound === 1 && spinGame.games.size === 1 && spinGame.games.has(orphan.id));
  ok('…and they are cleared out of the database', kept.size === 1 && kept.has(orphan.id), [...kept.keys()].join());
  ok('saving a game\'s score takes it out of the database', (spinGame.drop(orphan.id), !kept.has(orphan.id) && !spinGame.games.has(orphan.id)));
  spinGame.useStore(null);
  spinGame.games.clear();
  // A room's clock closes its room when what it runs fails, and the arcade carries on.
  const roomClock = require(path.join(ROOT, 'arcade/room-clock.js'));
  const clockSaw = { ran: 0, closed: 0 };
  const hush = console.error;
  console.error = () => {};
  roomClock(5, () => { clockSaw.ran++; }, () => { clockSaw.closed++; });
  roomClock(5, () => { clockSaw.ran++; throw new Error('this room is wrong inside'); }, () => { clockSaw.closed++; });
  roomClock(5, () => { throw new Error('wrong inside'); }, () => { throw new Error('and it won\'t close'); });
  const stopped = roomClock(5, () => { clockSaw.ran += 10; }, () => {});
  clearTimeout(stopped);
  await new Promise(r => setTimeout(r, 60));
  console.error = hush;
  ok('a room\'s clock runs what it was given, and one that fails closes its room instead of stopping the arcade',
    clockSaw.ran === 2 && clockSaw.closed === 1, JSON.stringify(clockSaw));
  ok('a level is only ever one of the real ones', spinBanks.levelOf('constructor') === 'kids' && spinBanks.levelOf('__proto__') === 'kids' &&
    spinBanks.levelOf('spicy') === 'spicy' && spinBanks.levelOf(undefined) === 'kids' &&
    spinBanks.levelOf({ toString: 1 }) === 'kids' && spinBanks.levelOf(['spicy']) === 'kids');

  console.log('\n-- know-it-all --');
  const tbank = require(path.join(ROOT, 'trivia/bank.js'));
  const tstore = require(path.join(ROOT, 'trivia/store.js'));
  const TR = require(path.join(ROOT, 'public/trivia-rules.js'));
  const badQs = Object.values(tbank.QUESTIONS).flat().filter(q => tstore.checkQuestion(q).error)
    .map(q => `${q.question} (${tstore.checkQuestion(q).error})`);
  ok('every built-in question passes the pack checks', badQs.length === 0, badQs.join('; '));
  ok('every level has its own questions', ['kids', 'cheeky', 'spicy', 'filthy'].every(l => tbank.QUESTIONS[l].length >= 20));
  // The adult banks (trivia/questions/<level>.txt): big enough for many nights, with real choice in the genres.
  const adultLevels = ['cheeky', 'spicy', 'filthy'];
  const adultSizes = Object.fromEntries(adultLevels.map(l => [l, tbank.QUESTIONS[l].length]));
  ok('each adult level has at least 250 questions', adultLevels.every(l => adultSizes[l] >= 250), JSON.stringify(adultSizes));
  const thinGenres = adultLevels.flatMap(l => {
    const c = {};
    for (const q of tbank.QUESTIONS[l]) c[q.genre] = (c[q.genre] || 0) + 1;
    return Object.entries(c).filter(([, n]) => n < 20).map(([g, n]) => `${l}/${g}: ${n}`);
  });
  ok('every adult genre has at least 20 questions', thinGenres.length === 0, thinGenres.join('; '));
  ok('each adult level has at least 10 genres', adultLevels.every(l => new Set(tbank.QUESTIONS[l].map(q => q.genre)).size >= 10));
  const allQs = Object.values(tbank.QUESTIONS).flat();
  const askKey = q => `${q.picture || ''}|${q.question.toLowerCase().replace(/\s+/g, ' ').trim()}`;
  const dupQs = [];
  for (const l of Object.keys(tbank.QUESTIONS)) {
    const seenQ = new Set();
    for (const q of tbank.QUESTIONS[l]) { if (seenQ.has(askKey(q))) dupQs.push(`${l}: ${q.question}`); seenQ.add(askKey(q)); }
  }
  ok('no question is asked twice in a level', dupQs.length === 0, dupQs.slice(0, 5).join('; '));
  ok('every built-in question has its own id', new Set(allQs.map(q => q.id)).size === allQs.length);
  ok('the right answer is never among the wrong ones', allQs.every(q => !q.wrong.some(w => w.toLowerCase() === q.correct.toLowerCase())));
  const tf = allQs.filter(q => /^True or false:/.test(q.question));
  ok('true or false questions answer True or False only', tf.length >= 60 && tf.every(q => q.wrong.length === 1 &&
    [q.correct, q.wrong[0]].sort().join() === 'False,True'), String(tf.length));
  const pics = allQs.filter(q => q.picture);
  ok('picture questions carry their emojis apart from the question', pics.length >= 60 &&
    pics.every(q => !/[[\]]/.test(q.picture + q.question) && !/[A-Za-z]{2}/.test(q.picture)), String(pics.length));
  ok('the text files never say "grown-up"', !allQs.some(q => /grown-?up/i.test([q.question, q.correct, ...q.wrong].join(' '))));
  // Not repeating questions: pick() leaves out what was seen, then brings back the oldest first.
  const fq = tbank.QUESTIONS.filthy;
  const seenMap = new Map(fq.slice(0, fq.length - 5).map((q, i) => [q.id, i + 1]));
  const picked = tstore.pick({ level: 'filthy', count: 10, seen: seenMap });
  const freshIds = new Set(fq.slice(-5).map(q => q.id));
  ok('pick() takes every question not seen yet first', fq.slice(-5).every(q => picked.some(p => p.id === q.id)));
  ok('…and fills up with the ones seen longest ago', picked.filter(p => !freshIds.has(p.id)).every(p => seenMap.get(p.id) <= 5) && picked.length === 10);
  ok('memory keys need a real device key', tstore.memoryKeys({ device: 'x' }).length === 0 &&
    tstore.memoryKeys({ profileId: 7, device: 'a'.repeat(32) }).join() === `p:7,d:${'a'.repeat(32)}`);
  const memWho = [`d:${'9'.repeat(32)}`];
  tstore.remember(memWho, ['b-filthy-0', 'b-filthy-1'], 1000);
  tstore.remember(memWho, ['b-filthy-1'], 2000);
  const mem = tstore.seenBy(memWho);
  ok('remember() keeps the latest time a question was asked', mem.get('b-filthy-0') === 1000 && mem.get('b-filthy-1') === 2000);
  ok('faster right answers score more', TR.points('hard', true, 9000, 10000) > TR.points('hard', true, 1000, 10000));
  ok('wrong answers score nothing', TR.points('hard', false, 9000, 10000) === 0);
  const calls = TR.afterQuestion([{ id: 'a', name: 'A', correct: false, streak: 0 }, { id: 'b', name: 'B', correct: true, streak: 3 }],
    { drinking: true, couples: true, drinks: tbank.DRINKS.spicy, dares: tbank.DARES.spicy, rand: () => 0 });
  ok('drinking: the wrong one drinks and a streak gives drinks', calls.some(c => c.kind === 'drink' && c.who === 'a') && calls.some(c => c.kind === 'drink' && c.who === 'b'));
  ok('couples: someone who missed gets a dare', calls.some(c => c.kind === 'dare' && c.who === 'a'));
  ok('no drinking, no dares when they are off', TR.afterQuestion([{ id: 'a', correct: false, streak: 0 }], { drinks: tbank.DRINKS.spicy, dares: tbank.DARES.spicy }).length === 0);

  console.log('\n-- uh-oh: part deux --');
  const PD = require(path.join(ROOT, 'partdeux/engine.js'));
  let pdDone = 0, pdProblem = '';
  for (let n = 0; n < 200 && !pdProblem; n++) {
    const g = PD.createGame({ players: Array.from({ length: 2 + n % 5 }, (_, i) => ({ id: 'p' + i, name: 'P' + i })), level: ['kids', 'cheeky', 'spicy', 'filthy'][n % 4], drinking: true });
    try {
      for (let guard = 0; g.phase !== 'over' && guard < 5000; guard++) {
        const me = g.players[g.turn];
        if (me.hand.length === 2 && guard % 3) PD.callUhOh(g, me.id);
        const s = PD.snapshot(g, me.id);
        // Gifts need another card to give away; with none left, draw instead.
        const pick = s.playable.find(c => g.cards[c].kind !== 'gift' || me.hand.length > 1) || null;
        if (pick) {
          const card = g.cards[pick];
          const opts = card.kind === 'wild' || card.kind === 'wild4' ? { color: PD.COLORS[guard % 4] }
            : card.kind === 'gift' ? { giftCardId: me.hand.find(c => c !== pick), target: g.players.find(p => p.id !== me.id).id } : {};
          PD.play(g, me.id, pick, opts);
          if (g.vulnerable) PD.catchUhOh(g, g.players.find(p => p.id !== g.vulnerable).id, g.vulnerable);
        } else { PD.draw(g, me.id); if (g.drew) PD.pass(g, me.id); }
        const total = g.deck.length + g.discard.length + g.players.reduce((a, p) => a + p.hand.length, 0);
        if (total !== 116) throw new Error('lost or duplicated a card: ' + total);
      }
      if (g.phase === 'over') pdDone++; else pdProblem = 'game ' + n + ' never ended';
    } catch (e) { pdProblem = 'game ' + n + ': ' + e.message; }
  }
  ok('200 random games all end with a winner and no lost cards', pdDone === 200, pdProblem);
  // A drawn card that fits can be played or kept, and the page has to be told which card it is: that puts
  // Keep it on the screen, takes Draw off and lights only that card. A game on one device asks as nobody
  // (it gets every hand), and used to be told nothing.
  {
    let g = null, who = null;
    for (let n = 0; n < 500 && !(g && g.drew); n++) {
      g = PD.createGame({ players: [{ id: 'p0', name: 'P0' }, { id: 'p1', name: 'P1' }] });
      who = g.players[g.turn].id;
      PD.draw(g, who);
    }
    const other = g.players.find(p => p.id !== who).id;
    ok('a drawn card that fits is told to a game on one device', !!g.drew && PD.snapshot(g, null, { allHands: true }).drew === g.drew);
    ok('…and to the player who drew it, but not to another player or a TV',
      PD.snapshot(g, who).drew === g.drew && PD.snapshot(g, other).drew === null && PD.snapshot(g, null).drew === null);
  }
  // A table is written to the database as text after every move and read back after a
  // restart, so a game has to survive that at any moment: here, after every single move.
  let pdKept = 0, pdKeptProblem = '';
  for (let n = 0; n < 40 && !pdKeptProblem; n++) {
    let g = PD.createGame({ players: Array.from({ length: 2 + n % 5 }, (_, i) => ({ id: 'p' + i, name: 'P' + i })), level: ['kids', 'cheeky', 'spicy', 'filthy'][n % 4], drinking: true });
    try {
      for (let guard = 0; g.phase !== 'over' && guard < 5000; guard++) {
        g = JSON.parse(JSON.stringify(g));
        const me = g.players[g.turn];
        if (me.hand.length === 2 && guard % 3) PD.callUhOh(g, me.id);
        const view = PD.snapshot(g, me.id);
        const pick = view.playable.find(c => g.cards[c].kind !== 'gift' || me.hand.length > 1) || null;
        if (pick) {
          const card = g.cards[pick];
          const opts = card.kind === 'wild' || card.kind === 'wild4' ? { color: PD.COLORS[guard % 4] }
            : card.kind === 'gift' ? { giftCardId: me.hand.find(c => c !== pick), target: g.players.find(q => q.id !== me.id).id } : {};
          PD.play(g, me.id, pick, opts);
          if (g.vulnerable) PD.catchUhOh(g, g.players.find(q => q.id !== g.vulnerable).id, g.vulnerable);
        } else { PD.draw(g, me.id); if (g.drew) PD.pass(g, me.id); }
        const total = g.deck.length + g.discard.length + g.players.reduce((a, q) => a + q.hand.length, 0);
        if (total !== 116) throw new Error('lost or duplicated a card: ' + total);
      }
      if (g.phase === 'over') pdKept++; else pdKeptProblem = 'game ' + n + ' never ended';
    } catch (e) { pdKeptProblem = 'game ' + n + ': ' + e.message; }
  }
  ok('40 games written down and read back after every move still end with a winner and no lost cards', pdKept === 40, pdKeptProblem);
  const pd = PD.createGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] });
  const notMine = pd.players[1].hand[0];
  ok('you can only play your own cards on your turn', (() => { try { PD.play(pd, 'b', notMine); return false; } catch (e) { return e.status === 409; } })());
  ok('action cards wear funny names', PD.view({ kind: 'wild4', color: null, variant: 0 }, 'filthy').name.length > 3);
  {
    const g = PD.createGame({ players: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bob' }], drinking: true, level: 'adult' });
    const gift = Object.keys(g.cards).find(c => g.cards[c].kind === 'gift' && g.cards[c].color === g.color);
    const other = Object.keys(g.cards).find(c => c !== gift);
    for (const pile of [g.deck, g.discard, ...g.players.map(p => p.hand)]) if (pile.length > 1 && pile.includes(gift)) pile.splice(pile.indexOf(gift), 1);
    g.players[0].hand = [gift, other];
    ok('Uh-Oh: a Gift is lit when there\'s another card to give', PD.snapshot(g, 'a').playable.includes(gift));
    g.players[0].hand = [gift];
    ok('Uh-Oh: a Gift isn\'t lit as the last card in a hand', !PD.snapshot(g, 'a').playable.includes(gift));
    let said = '';
    try { PD.play(g, 'a', gift, { target: 'b' }); } catch (e) { said = e.message; }
    ok('Uh-Oh: and playing it says why', said === 'You don\'t have another card to give, so draw one.', said);
    PD.removePlayer(g, 'b');
    ok('Uh-Oh: the last one there wins because everyone else left', g.winner === 'a' && g.log.at(-1) === 'Everyone else left, so Ann wins! 🏆' && !g.callouts.some(c => /Everyone else drinks/.test(c.text)), g.log.at(-1));
  }

  const PDC = require(path.join(ROOT, 'partdeux/cards.js'));
  const pdKinds = ['skip', 'draw2', 'reverse', 'nope', 'gift', 'wild', 'wild4'];
  ok('every action card has names at every level', Object.keys(PDC.LEVELS).every(lv => pdKinds.every(k => PDC.FLAVOR[lv][k] && PDC.FLAVOR[lv][k].length >= 3)));
  ok('the kids deck has nothing rude in it', !/fuck|shit|ass|sex|drunk|booty|bomb/i.test(JSON.stringify(PDC.FLAVOR.kids)));
  const PDB = require(path.join(ROOT, 'partdeux/banter.js'));
  ok('the kids table only hears clean jokes', PDB.jokesFor('kids').every(j => PDB.JOKES.kids.includes(j)));
  ok('adult tables still hear some clean jokes', PDB.jokesFor('filthy').some(j => PDB.JOKES.kids.includes(j)));
  // A short game can end before a joke is due, so play up to five and look for one.
  let jokes = 0, closest = Infinity;
  for (let gameNo = 0; gameNo < 5 && !jokes; gameNo++) {
    const jg = PD.createGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }], level: 'kids' });
    let moves = 0, lastJoke = 0;
    while (jg.phase !== 'over' && moves < 3000) {
      const me = jg.players[jg.turn];
      const pick = PD.snapshot(jg, me.id).playable.find(id => jg.cards[id].kind !== 'gift');
      if (pick) PD.play(jg, me.id, pick, jg.cards[pick].kind.startsWith('wild') ? { color: 'red' } : {});
      else { PD.draw(jg, me.id); if (jg.drew) PD.pass(jg, me.id); }
      moves++;
      if (jg.jokeSeq > lastJoke) { if (lastJoke) closest = Math.min(closest, moves - jg._lastJokeAt); jg._lastJokeAt = moves; lastJoke = jg.jokeSeq; }
    }
    jokes = jg.jokeSeq;
  }
  ok('jokes pop up during a game', jokes > 0);
  ok('…but never closer than six moves apart', closest >= 6, String(closest));
  const rv = PD.createGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }] });
  const rvCard = Object.values(rv.cards).find(c => c.kind === 'reverse');
  rv.players[0].hand.push(rvCard.id);
  rv.color = rvCard.color;
  PD.play(rv, 'a', rvCard.id);
  ok('a Reverse tells every phone to beep like a truck', rv.fx && rv.fx.kind === 'reverse' && PD.snapshot(rv, 'b').fx.kind === 'reverse');

  console.log('\n-- dare devil --');
  const DD = require(path.join(ROOT, 'daredevil/engine.js'));
  const DDC = require(path.join(ROOT, 'daredevil/cards.js'));
  for (const lv of ['kids', 'cheeky', 'spicy', 'filthy']) {
    const g = DD.createGame({ players: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }, { id: 'c', name: 'Cy' }], level: lv, drinking: true, length: 'quick' });
    let leftover = false;
    for (let i = 0; g.phase !== 'over' && i < 100; i++) {
      const pid = g.players[g.turn].id;
      DD.draw(g, pid);
      if (/\{other\}/.test(g.card.text) || g.card.text.includes(g.players[g.turn].name + ' ') && g.card.other === pid) leftover = true;
      if (i % 4) DD.done(g, pid); else DD.chicken(g, pid);
    }
    ok(`${lv}: a quick game plays to a winner, names filled in`, g.phase === 'over' && !!g.winner && !leftover);
  }
  // Dare Devil, written down and read back after every move (what a restart does to a table).
  let ddKept = 0;
  for (const lv of ['kids', 'cheeky', 'spicy', 'filthy']) {
    let g = DD.createGame({ players: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }, { id: 'c', name: 'Cy' }], level: lv, drinking: true, length: 'quick' });
    for (let i = 0; g.phase !== 'over' && i < 100; i++) {
      g = JSON.parse(JSON.stringify(g));
      const pid = g.players[g.turn].id;
      DD.draw(g, pid);
      g = JSON.parse(JSON.stringify(g));
      if (i % 4) DD.done(g, pid); else DD.chicken(g, pid);
    }
    if (g.phase === 'over' && g.winner) ddKept++;
  }
  ok('a game written down and read back after every move still plays to a winner, at every level', ddKept === 4, String(ddKept));
  const kidsTexts = DDC.pool('kids').map(c => c.text).join(' ');
  ok('the family deck has nothing rude in it', !/sex|naked|strip|kiss|drink|clothing|orgasm|fuck|shit/i.test(kidsTexts));
  ok('every card type is known', Object.values(DDC.DECK).flat().every(([type]) => DDC.TYPES[type]));

  console.log('\n-- snake --');
  const SN = require(path.join(ROOT, 'public/snake-engine.js'));
  const sg = SN.create({ cols: 10, rows: 10, rand: () => 0 });
  const head0 = { ...sg.snake[0] };
  SN.step(sg);
  ok('the snake moves one square each tick', sg.snake[0].x === head0.x + 1 && sg.snake.length === 3);
  ok('it cannot reverse into itself', SN.turn(sg, 'left') === false);
  ok('a turn is queued', SN.turn(sg, 'down') && SN.turn(sg, 'left') && sg.queue.join() === 'down,left');
  SN.step(sg); SN.step(sg);
  ok('quick double turns both happen', sg.dir === 'left');
  const eat = SN.create({ cols: 10, rows: 10 });
  eat.food = { x: eat.snake[0].x + 1, y: eat.snake[0].y };
  SN.step(eat);
  // The next apple appears at random, sometimes right in front of the snake,
  // which made this check fail now and then. Put it out of the way.
  eat.food = { x: 0, y: 9 };
  SN.step(eat);
  ok('eating an apple scores and grows the snake', eat.apples === 1 && eat.score === 20 && eat.snake.length === 4 && !!eat.food);
  const wall = SN.create({ cols: 10, rows: 10 });
  wall.food = { x: 0, y: 0 };
  for (let i = 0; i < 10 && !wall.over; i++) SN.step(wall);
  ok('classic: hitting a wall ends the game', wall.over && wall.events.includes('wall'));
  const wrap = SN.create({ cols: 10, rows: 10, mode: 'wrap' });
  wrap.food = { x: 0, y: 0 };
  for (let i = 0; i < 6; i++) SN.step(wrap);
  ok('wrap-around: walls take you to the other side', !wrap.over && wrap.snake[0].x === 1);
  const coil = SN.create({ cols: 10, rows: 10 });
  coil.food = { x: 0, y: 9 };
  coil.grow = 3;
  SN.step(coil);
  for (const d of ['down', 'left', 'up']) { SN.turn(coil, d); SN.step(coil); }
  ok('running into your own body ends the game', coil.over && coil.events.includes('self'));
  const chase = SN.create({ cols: 10, rows: 10 });
  chase.food = { x: 0, y: 9 };
  for (const d of ['down', 'left', 'up']) { SN.turn(chase, d); SN.step(chase); }
  ok('…but chasing your own tail is fine (it moves out of the way)', !chase.over);
  const gold = SN.create({ cols: 10, rows: 10 });
  gold.apples = 4;
  gold.food = { x: gold.snake[0].x + 1, y: gold.snake[0].y };
  SN.step(gold);
  ok('every 5th apple brings a golden star', !!gold.gold && gold.events.includes('gold-appears'));
  for (let i = 0; i < SN.GOLD_TICKS + 2 && gold.gold; i++) { gold.mode = 'wrap'; SN.step(gold); if (gold.over) break; }
  ok('…which disappears if you are too slow', !gold.gold);
  const fast = SN.create({ speed: 'fast' }), slow = SN.create({ speed: 'chill' });
  ok('faster speeds tick faster', SN.interval(fast) < SN.interval(slow));
  let filled = 0;
  for (let n = 0; n < 50; n++) {
    const r = SN.create({ cols: 12, rows: 12, mode: n % 2 ? 'wrap' : 'classic' });
    for (let i = 0; i < 3000 && !r.over; i++) {
      if (Math.random() < 0.3) SN.turn(r, ['up', 'down', 'left', 'right'][Math.floor(Math.random() * 4)]);
      SN.step(r);
    }
    const cells = new Set(r.snake.map(p => p.x + ',' + p.y));
    if (cells.size === r.snake.length && r.snake.every(p => p.x >= 0 && p.y >= 0 && p.x < 12 && p.y < 12)) filled++;
  }
  ok('50 random games never overlap the snake or leave the board', filled === 50);

  console.log('\n-- space sharks --');
  {
  const SH = require(path.join(ROOT, 'public/sharks-engine.js'));
  ok('every formation is 9 wide with a hammerhead in it', SH.FORMATIONS.every(f => f.rows.every(r => r.length === SH.COLS && /^[.HTR]+$/.test(r)) && f.rows.join('').includes('H')));
  ok('stages 5, 15, 25 are the wreck, and the formations take turns around them', SH.isBonus(5) && SH.isBonus(15) && SH.isBonus(25) && !SH.isBonus(10) && !SH.isBonus(4) && SH.stageName(1) === SH.FORMATIONS[0].name && SH.stageName(6) === SH.FORMATIONS[4].name && SH.stageName(5) === 'The wreck');
  ok('stages 10, 20, 30 are the boss, and no other stage is', [10, 20, 30, 40, 300].every(SH.isBoss) && ![5, 9, 11, 15, 25].some(SH.isBoss) && SH.stageName(10) === SH.BOSS_NAME && SH.stageName(11) === SH.FORMATIONS[(11 - 1 - 1 - 1) % SH.FORMATIONS.length].name);
  ok('the stages stop getting harder at 30 and never run out', JSON.stringify(SH.tune(30)) === JSON.stringify(SH.tune(3000)) && SH.tune(1).swim < SH.tune(30).swim);
  // The way through the wreck: the next pearl, kept clear of the wall beside the ship.
  const wreckTo = g => {
    const q = SH.wreckPearls(g).find(p => !p.got && p.y < SH.SHIP_Y + 4), w = SH.wreckWalls(g).find(k => !k.hit && k.y > SH.SHIP_Y - 75 && k.y < SH.SHIP_Y + 24);
    const x = q ? q.x : SH.W / 2;
    return w ? Math.max(w.x - w.half + 16, Math.min(w.x + w.half - 16, x)) : x;
  };
  // A simple player: follows the nearest shark (or the pearls) and shoots all the time.
  const sharkBot = (g, secs, opts = {}) => {
    const seen = {};
    for (let t = 0; t < secs && g.phase !== 'over' && !(opts.until && seen[opts.until]); t += 1 / 60) {
      const live = SH.alive(g).filter(e => e.state !== 'wait');
      const tx = g.wreck && !opts.quiet ? wreckTo(g) : live.length ? live.reduce((a, b) => (Math.abs(a.x - g.player.x) < Math.abs(b.x - g.player.x) ? a : b)).x : g.boss ? g.boss.x : SH.W / 2;
      SH.step(g, 1 / 60, { move: opts.still || Math.abs(tx - g.player.x) < 3 ? 0 : Math.sign(tx - g.player.x), hold: !opts.quiet });
      for (const ev of g.events) seen[ev.t] = (seen[ev.t] || 0) + 1;
    }
    return seen;
  };
  const sameA = SH.create({ seed: 7 }), sameB = SH.create({ seed: 7 });
  sharkBot(sameA, 40); sharkBot(sameB, 40);
  ok('the same seed and the same moves play the same game', sameA.score === sameB.score && sameA.score > 0 && sameA.shots === sameB.shots && sameA.stage === sameB.stage);
  const lineUp = SH.create({ seed: 3 });
  lineUp.player.inv = 999;
  sharkBot(lineUp, 30, { quiet: true, still: true });
  const school = SH.alive(lineUp);
  ok('with nobody shooting, every shark of stage 1 swims in', school.length === SH.FORMATIONS[0].rows.join('').replace(/\./g, '').length && lineUp.phase === 'attack');
  ok('and none of them is ever off the sides', school.every(e => e.x > 0 && e.x < SH.W));
  const clearIt = SH.create({ seed: 11 });
  clearIt.player.inv = 9999;
  const cleared = sharkBot(clearIt, 240, { until: 'cleared' });
  ok('shooting them all clears the stage', cleared.cleared === 1 && clearIt.kills === school.length && SH.hitRate(clearIt) > 0 && SH.hitRate(clearIt) <= 100);
  sharkBot(clearIt, 3, { quiet: true });
  ok('and the next stage starts', clearIt.stage === 2);
  // one shark, placed by hand
  // (One step is never longer than a tenth of a second, so time passes in a loop.)
  const pass = (g, secs, input = {}) => { for (let t = 0; t < secs - 1e-9; t += 0.05) SH.step(g, 0.05, input); };
  const lone = (kind, stage = 1, withReef = false) => {
    const g = SH.create({ seed: 5, stage });
    pass(g, 0.2);
    const e = g.enemies.find(x => x.kind === kind), reef = g.enemies.find(x => x.kind === 'reef' && x !== e);
    g.enemies = withReef ? [e, reef] : [e];
    g.phase = 'attack'; g.attackAt = g.time; g.bullets = []; g.pshots = []; g.diveT = 9999; g.whirlT = 9999;
    for (const x of g.enemies) x.state = 'slot';
    SH.step(g, 0.001, {});
    return { g, e };
  };
  const fast = lone('reef');
  fast.g.player.x = fast.e.x;
  SH.step(fast.g, 0.001, { move: 0, fire: true });
  for (let i = 0; i < 12 && fast.e.state !== 'dead'; i++) SH.step(fast.g, 0.1, {});
  ok('a shot cannot pass through a shark, even in big steps', fast.e.state === 'dead' && fast.g.score === SH.KINDS.reef.slot && fast.g.hits === 1 && fast.g.shots === 1);
  const tough = lone('hammer');
  tough.g.pshots.push({ x: tough.e.x, y: tough.e.y });
  SH.step(tough.g, 0.001, {});
  const afterOne = tough.e.state;
  tough.g.pshots.push({ x: tough.e.x, y: tough.e.y });
  SH.step(tough.g, 0.001, {});
  ok('every kind is worth double on the move', Object.values(SH.KINDS).every(k => k.moving === k.slot * 2));
  ok('a hammerhead takes two hits', afterOne === 'slot' && tough.e.hp === 0 && tough.e.state === 'dead');
  const extra = lone('reef');
  extra.g.score = SH.FIRST_EXTRA - 10;
  extra.g.pshots.push({ x: extra.e.x, y: extra.e.y });
  SH.step(extra.g, 0.001, {});
  ok('10,000 points is an extra ship, and the next one is 20,000 later', SH.FIRST_EXTRA === 10000 && SH.NEXT_EXTRA === 20000 && extra.g.ships === 4 && extra.g.nextExtra === 30000);
  const nine = lone('reef');
  Object.assign(nine.g, { score: 29990, nextExtra: 30000, ships: 9 });
  nine.g.pshots.push({ x: nine.e.x, y: nine.e.y });
  SH.step(nine.g, 0.001, {});
  ok('nine ships is the most you can hold, and the next one still moves on', nine.g.ships === 9 && nine.g.nextExtra === 50000);
  ok('the next extra ship for any score: 10,000, 30,000, 50,000 and on', [[0, 10000], [9999, 10000], [10000, 30000], [29999, 30000], [30000, 50000], [1234567, 1250000]].every(([s, at]) => SH.nextExtraAt(s) === at));
  // A stage with every shark sitting in its place, nobody diving, the ship safe unless a test says otherwise.
  // (A battery or a comet in the lineup is taken off unless the test asks for it, so one shot is one shark.)
  const parked = (stage, seed = 5, keep = false) => {
    const g = SH.create({ seed, stage });
    pass(g, 0.2);
    g.phase = 'attack'; g.attackAt = g.time; g.bullets = []; g.pshots = []; g.diveT = 9999; g.whirlT = 9999;
    for (const x of g.enemies) { x.state = 'slot'; if (!keep) x.carry = null; }
    SH.step(g, 0.001, {});
    return g;
  };
  const shotAt = (g, e) => { g.pshots.push({ x: e.x, y: e.y, vx: 0, vy: 540, vol: g.nextVol++ }); SH.step(g, 0.001, {}); };
  // the whirlpool
  // A whirlpool over (x), its hammerhead spinning above it, and nobody else about. t: how long it's been there.
  const spun = (x = 180, t = SH.POOL_WARM + 0.4, more = {}) => {
    const { g, e } = lone('hammer', 2);
    Object.assign(e, { x, y: SH.WHIRL_Y, state: 'whirl' });
    g.bubbleT = 9999;
    g.pool = { id: e.id, x, y: SH.WHIRL_Y + SH.POOL_DROP, t, fed: 0, warn: 0, spit: 0, next: 0, ring: 0, ...more };
    return { g, e };
  };
  const events = (g, secs, input = {}) => { const seen = {}; for (let t = 0; t < secs - 1e-9; t += 0.02) { SH.step(g, 0.02, input); for (const ev of g.events) seen[ev.t] = (seen[ev.t] || 0) + 1; } return seen; };
  const sent = [];
  for (let seed = 1; seed <= 30; seed++) {
    const g = SH.create({ seed, stage: 2 });
    pass(g, 0.2);
    g.enemies = g.enemies.filter(e => e.kind === 'hammer').slice(0, 2);
    for (const e of g.enemies) e.state = 'slot';
    g.phase = 'attack'; g.attackAt = g.time; g.diveT = 0; g.player.inv = 9999; g.player.x = seed % 2 ? 60 : 300;
    let most = 0;
    const from = g.player.x;
    for (let i = 0; i < 400 && !g.pool; i++) { SH.step(g, 0.02, { x: from }); most = Math.max(most, g.enemies.filter(e => e.state === 'seek' || e.state === 'whirl').length); }
    if (!g.pool) continue;
    const one = { off: Math.abs(g.pool.x - from), room: from < 180 ? g.pool.x > from : g.pool.x < from, t: g.pool.t };
    // The other one is sent too while this whirlpool is open.
    for (let i = 0; i < 150 && g.pool; i++) { g.diveT = Math.min(g.diveT, 0.05); SH.step(g, 0.02, { x: from }); most = Math.max(most, g.enemies.filter(e => e.state === 'seek' || e.state === 'whirl').length); }
    sent.push({ ...one, most });
  }
  ok('a hammerhead opens a whirlpool off to one side of the ship, on the side with more room, one at a time',
    sent.length > 10 && sent.every(s => s.off >= 90 && s.off <= 140 && s.room && s.most === 1 && s.t < 0.05), JSON.stringify(sent.slice(0, 4)));
  ok('stage 1 has no whirlpools', SH.tune(1).whirl === 0 && SH.tune(2).whirl > 0);
  const opening = spun(260, 0);
  opening.g.player.x = 180;
  pass(opening.g, SH.POOL_WARM - 0.1);
  const waited = opening.g.player.x;
  pass(opening.g, 0.6);
  ok('it takes a second to open and drags nothing until then, then drags the ship toward it', SH.POOL_WARM > 1 && waited === 180 && opening.g.player.x > 195 && opening.g.player.x < 260);
  const leftOf = spun(100);
  leftOf.g.player.x = 200;
  pass(leftOf.g, 0.3);
  ok('…from either side', leftOf.g.player.x < 180);
  const away = [1, 1.25, 1.5].map(speed => { const s = spun(180); s.g.speed = speed; s.g.player.x = 170; pass(s.g, 0.5, { move: -1 }); return s.g.player.x; });
  ok('steering away gets the ship out from under it, at every speed', away.every(x => x < 180 - SH.POOL_UNDER - 15), JSON.stringify(away));
  const near = spun(180), farOff = spun(300);
  near.g.player.x = 100; farOff.g.player.x = 30;
  ok('it drags less from far off', SH.poolDrag(near.g) > SH.poolDrag(farOff.g) + 50 && SH.poolDrag(farOff.g) > 0);
  // A finger or a mouse held still: the ship is pulled off it a little, and a calm one stays right on it.
  const held = spun(260);
  held.g.player.x = 180;
  pass(held.g, 1, { x: 180 });
  const free = lone('hammer', 2);
  free.g.player.x = 100;
  pass(free.g, 1, { x: 180 });
  ok('it drags the ship away from a finger or a mouse too, without taking it', held.g.player.x > 190 && held.g.player.x < 215 && Math.abs(free.g.player.x - 180) < 0.01, held.g.player.x);
  // Shots: one flying past is bent around to the other side at the speed it had; one far off flies straight; one
  // that comes close is swallowed.
  const flown = off => {
    const { g, e } = spun(180);
    e.hp = 2; e.x = 330;       // (its hammerhead is out of the way)
    g.player.x = 20; g.player.inv = 9999; g.chain = 12;
    g.pshots = [{ x: 180 + off, y: 480, vx: 0, vy: 540, vol: 0, ok: false }]; g.nextVol = 1;
    const shot = g.pshots[0];
    let slowest = 540, fastest = 540;
    for (let i = 0; i < 200 && g.pshots.length; i++) { SH.step(g, 0.01, {}); const v = Math.hypot(shot.vx, shot.vy); slowest = Math.min(slowest, v); fastest = Math.max(fastest, v); }
    return { x: shot.x, y: shot.y, fed: g.pool ? g.pool.fed : -1, chain: g.chain, even: Math.abs(slowest - 540) < 0.01 && Math.abs(fastest - 540) < 0.01 };
  };
  const bentL = flown(-70), bentR = flown(70), straight = flown(-155), eaten = flown(-10);
  ok('shots bend around it to the other side, at the speed they had', bentL.x > 240 && bentR.x < 120 && bentL.even && bentR.even && bentL.fed === 0, JSON.stringify([bentL, bentR]));
  ok('a shot far from it flies straight', straight.x === 25 && straight.y <= 0);
  ok('a shot that gets close is swallowed', eaten.fed === 1);
  ok('neither one costs the combo, and a miss anywhere else still does', bentL.chain === 12 && eaten.chain === 12 && straight.chain === 0);
  // Underneath: a warning, then every shot it swallowed comes back.
  const under = spun(180);
  under.g.player.x = 180; under.g.pool.fed = 3;
  const warned = events(under.g, SH.POOL_WARN - 0.06), noneYet = under.g.bullets.length;
  const spat = events(under.g, 1.2);
  ok('dragged underneath, there is a warning first, then it spits every shot it swallowed', warned.under === 1 && noneYet === 0 && !warned.died && spat.spit === 1 && under.g.pool.spit === 0 && under.g.pool.fed === 0 && spat.died === 1 && under.g.ships === 2);
  const counted = spun(180);
  counted.g.player.x = 180; counted.g.pool.fed = 5; counted.g.player.inv = 0;
  events(counted.g, 0.04);
  counted.g.player.x = 300;
  let most = 0;
  for (let i = 0; i < 70; i++) { SH.step(counted.g, 0.02, { move: 1 }); most = Math.max(most, counted.g.bullets.length); }
  ok('as many as it swallowed, straight down, and a ship that got away is fine', most === 5 && counted.g.bullets.every(b => b.vx === 0) && counted.g.player.alive && counted.g.ships === 3, most);
  const hungry = spun(180), beside = spun(180);
  hungry.g.player.x = 180; beside.g.player.x = 180 + SH.POOL_UNDER + 12; beside.g.pool.fed = 4;
  ok('with nothing swallowed, or beside it instead of underneath, nothing comes back', !events(hungry.g, 1).under && !events(beside.g, 0.6, { move: 1 }).under && beside.g.pool.fed === 4);
  const stuffed = spun(180);
  stuffed.g.player.inv = 9999;
  stuffed.g.pshots = Array.from({ length: 30 }, (_, i) => ({ x: 180, y: 310, vx: 0, vy: 540, vol: i, ok: false })); stuffed.g.nextVol = 30;
  SH.step(stuffed.g, 0.01, {});
  ok('it holds so many shots and no more', stuffed.g.pool.fed === SH.POOL_HOLD && stuffed.g.pshots.length === 0);
  const guarded = spun(180);
  guarded.g.player.x = 180; guarded.g.pool.fed = 8; guarded.g.gains = ['rapid'];
  events(guarded.g, 2.4);
  ok('a power-up takes what it spits, like any other shot, and the ship stays', guarded.g.gains.length === 0 && guarded.g.ships === 3 && guarded.g.player.alive);
  // It closes when its hammerhead is taken out, and by itself after a while.
  const shutBy = spun(180);
  shutBy.e.hp = 1; shutBy.g.player.x = 60; shutBy.g.pool.fed = 6; shutBy.g.enemies.push({ ...shutBy.e, id: 999, state: 'slot', x: 20, y: 80 });
  shutBy.g.pshots.push({ x: shutBy.e.x, y: shutBy.e.y, vx: 0, vy: 540, vol: 0, ok: false });
  SH.step(shutBy.g, 0.001, {});
  const shutNow = !shutBy.g.pool && shutBy.g.events.some(e => e.t === 'poolShut');
  events(shutBy.g, 1);
  ok('shooting the hammerhead closes the whirlpool, shots and all', shutNow && shutBy.g.score === SH.KINDS.hammer.moving && shutBy.g.bullets.length === 0);
  const timed = spun(180, 0);
  timed.g.player.x = 40; timed.g.player.inv = 9999;
  const openFor = events(timed.g, SH.POOL_WARM + SH.POOL_OPEN - 0.1, { move: -1 }), stillThere = !!timed.g.pool;
  events(timed.g, 0.3, { move: -1 });
  ok('left alone it closes by itself, and the hammerhead dives', !openFor.poolShut && stillThere && !timed.g.pool && timed.e.state === 'dive');
  const icy = spun(180);
  icy.e.frozen = 3; icy.g.player.x = 120;
  const icyT = icy.g.pool.t;
  pass(icy.g, 1);
  ok('while its hammerhead is frozen it stands still and drags nothing', icy.g.pool.t === icyT && icy.g.player.x === 120 && SH.poolForce(icy.g) === 0);
  // Now and then a hammerhead is sent on purpose, so whirlpools turn up in a big school too.
  let sentOut = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const g = SH.create({ seed, stage: 2 });
    pass(g, 0.2);
    for (const e of g.enemies) e.state = 'slot';
    g.phase = 'attack'; g.attackAt = g.time; g.diveT = 0;
    SH.step(g, 0.001, {});
    if (g.enemies.find(e => e.kind === 'hammer' && e.state !== 'slot')) sentOut++;
  }
  ok('a hammerhead goes more often than its share of the school', sentOut >= 10 && sentOut < 40, sentOut);
  // …and from stage 3 one is due, so nobody has to be lucky to meet it.
  const due = (stage, keep) => {
    const g = parked(stage, 5);
    g.enemies = g.enemies.filter(keep); g.whirlT = 0; g.player.inv = 9999; g.player.x = 60;
    return g;
  };
  const first3 = due(3, () => true), sentAt = {};
  for (let i = 0; i < 250 && !first3.pool; i++) { SH.step(first3, 0.02, {}); for (const ev of first3.events) sentAt[ev.t] = (sentAt[ev.t] || 0) + 1; }
  ok('one opens as soon as stage 3 is under way, whatever the dives do', sentAt.whirl === 1 && sentAt.dive === 1 && first3.pool && first3.late === 0);
  const stillDue = first3.whirlT;
  for (let i = 0; i < 100 && first3.pool.t <= SH.POOL_WARM; i++) SH.step(first3, 0.02, {});
  ok('and once it is open the next one is due after about 30 seconds more of fighting', SH.WHIRL_NEXT === 30 && stillDue === 0 && first3.whirlT >= 23.9 && first3.whirlT <= 36);
  const bold = spun(180, 0), icedOpen = spun(180, 0.5);
  bold.g.player.x = 300; bold.g.player.inv = 9;
  let bounced = 0;
  for (let i = 0; i < 6; i++) { bold.g.pshots.push({ x: 180, y: SH.WHIRL_Y, vx: 0, vy: 540, vol: bold.g.nextVol++, ok: false }); SH.step(bold.g, 0.01, { move: 1 }); bounced += bold.g.events.filter(e => e.t === 'tink' && e.spin).length; }
  bold.g.pool.t = SH.POOL_WARM + SH.POOL_EASE - 0.05;
  bold.g.pshots.push({ x: 180, y: SH.WHIRL_Y, vx: 0, vy: 540, vol: bold.g.nextVol++, ok: false }); SH.step(bold.g, 0.001, {});
  const whole2 = bold.e.hp;
  bold.g.pool.t = SH.POOL_WARM + SH.POOL_EASE + 0.05;
  for (let i = 0; i < 2; i++) { bold.g.pool.ring = 0; bold.g.pshots.push({ x: 180, y: SH.WHIRL_Y, vx: 0, vy: 540, vol: bold.g.nextVol++, ok: false }); SH.step(bold.g, 0.001, {}); }
  icedOpen.e.frozen = 2; icedOpen.g.pshots.push({ x: 180, y: SH.WHIRL_Y, vx: 0, vy: 540, vol: 0, ok: false }); SH.step(icedOpen.g, 0.001, {});
  ok('shots bounce off its hammerhead while it opens, and count after that (one is enough when it is frozen)', bounced === 6 && whole2 === 2 && bold.e.state === 'dead' && !bold.g.pool && icedOpen.e.state === 'dead');
  // It takes three hits while it spins, and shots bounce off for a moment after each one, so the whirlpool is open for a while.
  const began = due(3, () => true);
  began.enemies.find(e => e.kind === 'hammer').hp = 1;      // (hit once before it left)
  for (let i = 0; i < 250 && !began.pool; i++) SH.step(began, 0.02, {});
  ok('a hammerhead that starts to spin takes three hits, whatever it had left', SH.WHIRL_HP === 3 && !!began.pool && began.enemies.find(e => e.id === began.pool.id).hp === 3);
  const hitting = (more, each) => {      // shot at all the time, with `more` caught
    const { g, e } = spun(180, SH.POOL_WARM + SH.POOL_EASE);
    e.hp = 3; Object.assign(g, more); g.player.x = 60; g.player.inv = 99;
    const got = { hurt: [], tink: 0, chain: 0, t: 0 };
    for (; got.t < 3 && e.state === 'whirl'; got.t += 0.01) {
      each(g, e);
      SH.step(g, 0.01, { move: -1 });
      for (const ev of g.events) { if (ev.t === 'hurt') got.hurt.push([ev.spin, SH.bounces(g, e)].join()); if (ev.t === 'tink' && ev.spin) got.tink++; }
    }
    return { ...got, dead: e.state === 'dead', chain: g.chain, shut: !g.pool };
  };
  const shoot3 = (g, e) => g.pshots.push({ x: e.x, y: e.y, vx: 0, vy: 540, vol: g.nextVol++, ok: false });
  const rain = hitting({}, shoot3);
  ok('three hits take it out and close the whirlpool, each one shown, and shots bounce off in between', rain.dead && rain.shut && rain.hurt.join(' ') === 'true,true true,true' && rain.tink > 50 && rain.t > 2 * SH.WHIRL_RING && rain.t < 2 * SH.WHIRL_RING + 0.1, JSON.stringify(rain));
  ok('…a shot that bounces off still counts for the combo', rain.chain === rain.tink + 3);
  const strong = hitting({ gains: ['blast'], blast: 9 }, (g, e) => { shoot3(g, e); g.spikes.push({ x: e.x, y: e.y, vx: 320, vy: 0 }); if (!g.zaps.length) g.zaps.push({ x: e.x, y: e.y - 5, n: 0, wait: 0, hit: [], boss: false }); });
  ok('…and nothing the ship can catch or set off closes it at once', strong.dead && strong.t > SH.WHIRL_RING, JSON.stringify(strong));
  const once = spun(180, SH.POOL_WARM + SH.POOL_EASE + 0.1);
  once.e.hp = 3; once.g.player.x = 60; once.g.player.inv = 99;
  shoot3(once.g, once.e); SH.step(once.g, 0.001, {});
  const ringOn = SH.bounces(once.g, once.e), ringAt = once.g.pool.ring;
  once.e.frozen = 2;
  const icyRing = SH.bounces(once.g, once.e);
  once.e.frozen = 0; pass(once.g, SH.WHIRL_RING + 0.02, { move: -1 });
  ok('…the moment ends, and ice ends it too', ringOn && ringAt === SH.WHIRL_RING && !icyRing && !SH.bounces(once.g, once.e) && once.e.hp === 2);
  const outlived = spun(180, SH.POOL_WARM + SH.POOL_OPEN - 0.05);
  outlived.e.hp = 3; outlived.g.player.x = 40; outlived.g.player.inv = 99; events(outlived.g, 0.2, { move: -1 });
  ok('one that nobody closed dives with the two hits any hammerhead takes', !outlived.g.pool && outlived.e.state === 'dive' && outlived.e.hp === 2);
  const wait3 = parked(3); wait3.whirlT = 5; wait3.player.inv = 9999;
  const early3 = events(wait3, 4.5);
  ok('not before it is due', !early3.whirl && !early3.dive && events(wait3, 4).whirl === 1);
  const swimmingIn = SH.create({ seed: 5, stage: 3 });
  swimmingIn.whirlT = 20; pass(swimmingIn, 1.7);
  const beganAt = swimmingIn.whirlT;
  pass(swimmingIn, 2);
  ok('its wait counts while the sharks swim in too', swimmingIn.phase === 'enter' && beganAt > 19 && Math.abs(beganAt - swimmingIn.whirlT - 2) < 0.02);
  const second2 = due(2, () => true);
  ok('stage 2 has none due', !events(second2, 4).whirl && second2.enemies.every(e => e.state === 'slot'));
  const noHammers = due(4, e => e.kind !== 'hammer');
  let cameFrom = 0;
  for (let i = 0; i < 5 && !cameFrom; i++) { SH.step(noHammers, 0.02, {}); const h = noHammers.enemies.find(e => e.kind === 'hammer'); if (h) cameFrom = h.x; }
  ok('with every hammerhead gone, one more swims in from the side the ship is not on', cameFrom > SH.W && noHammers.late === 1 && events(noHammers, 3).whirl === 1 && noHammers.pool.x > 60);
  const oneAway = due(4, e => e.kind !== 'hammer' || e.col === 4);
  const lone4 = oneAway.enemies.filter(e => e.kind === 'hammer');
  Object.assign(lone4[0], { state: 'home', x: 180, y: 520 });     // (still about, on its way back to its place)
  let extras = 0;
  for (let i = 0; i < 40; i++) { lone4[0].y = 520; SH.step(oneAway, 0.02, {}); extras = Math.max(extras, oneAway.late, oneAway.enemies.filter(e => e.kind === 'hammer').length - 1); }
  ok('…but not while one is still about: it is waited for', lone4.length === 1 && extras === 0 && oneAway.whirlT === 0 && !oneAway.pool);
  const bossWait = SH.create({ seed: 5, stage: 10 });
  bossWait.whirlT = 6; bossWait.player.inv = 9999; pass(bossWait, 8);
  ok('its wait stands still during a boss, and no hammerhead comes', bossWait.phase === 'attack' && !!bossWait.boss && bossWait.whirlT === 6 && bossWait.late === 0 && !bossWait.enemies.some(e => e.kind === 'hammer'));
  const picky = due(4, e => e.kind === 'reef'), gone = [];
  picky.enemies = picky.enemies.slice(0, 1);
  shotAt(picky, picky.enemies[0]);
  for (let i = 0; i < 100 && picky.phase === 'attack'; i++) { SH.step(picky, 0.02, {}); const h = picky.enemies.find(e => e.kind === 'hammer' && e.state === 'seek'); if (h) { gone.push(h.id); h.hp = 1; h.carry = null; picky.pshots.push({ x: h.x, y: h.y, vx: 0, vy: 540, vol: picky.nextVol++ }); } }
  ok('a stage waits for it, twice at the most, and then it is over', new Set(gone).size === 2 && SH.WHIRL_LATE === 2 && picky.phase === 'cleared' && picky.whirlT === 0);
  for (let i = 0; i < 60 && picky.stage === 4; i++) SH.step(picky, 0.05, {});
  ok('…and the next stage has its own two again', picky.stage === 5 && picky.late === 0);
  const met = [];
  for (let seed = 1; seed <= 20; seed++) { const g = SH.create({ seed, stage: 3 }); g.player.inv = 9999; let on = 99; for (let i = 0; i < 90 && on === 99; i++) { sharkBot(g, 0.5); if (g.stage < 9 && g.whirlT > 0) on = g.stage; } met.push(on); }
  ok('so everyone who gets through stage 4 has seen one open', met.every(n => n <= 4), met.join());
  // Its hammerhead can be hit from a wide band on either side, with a single shot that bends.
  const reached = [];
  for (const side of [-1, 1]) for (let off = 40; off <= 100; off += 5) {
    const { g, e } = spun(180);
    e.hp = 3;
    for (let i = 0; i < 175 && e.state !== 'dead'; i++) { g.player.x = 180 + side * off; g.player.inv = 9; SH.step(g, 1 / 60, { hold: true }); }
    if (e.state !== 'dead') reached.push(side * off);
  }
  ok('a single shot takes out the hammerhead from anywhere 40 to 100 units to either side', reached.length === 0, reached.join());
  const tight = lone('hammer', 2), wide = spun(180);
  tight.g.pshots.push({ x: tight.e.x + 25, y: tight.e.y, vx: 0, vy: 540, vol: 0, ok: false }); SH.step(tight.g, 0.001, {});
  wide.g.pshots.push({ x: 205, y: SH.WHIRL_Y, vx: 0, vy: 540, vol: 0, ok: false }); SH.step(wide.g, 0.001, {});
  ok('…because it is a bigger target while it spins, and only then', tight.e.hp === 2 && wide.e.hp === 1);
  // The warning, in real seconds.
  const warnedFor = [1, 1.25, 1.5].map(speed => {
    const { g } = spun(180);
    g.speed = speed; g.pool.fed = 3; g.player.inv = 0;
    let said = null;
    for (let t = 0; t < 4; t += 0.005) { g.player.x = 180; SH.step(g, 0.005, {}); if (g.events.some(e => e.t === 'under')) said = t; if (g.events.some(e => e.t === 'died')) return t - said; }
    return -1;
  });
  ok('"Look out!" gives the same real seconds before the first shot lands at every speed, more than one', warnedFor.every(s => s > 1.1 && Math.abs(s - warnedFor[0]) < 0.03), JSON.stringify(warnedFor));
  const bystander = spun(180);
  bystander.g.enemies.push({ ...bystander.e, id: 9999, kind: 'reef', hp: 1, r: 10, state: 'slot', x: 60, y: 120 });
  bystander.g.pshots.push({ x: 88, y: SH.slotOf(bystander.g, bystander.g.enemies[1]).y, vx: 0, vy: 540, vol: 0, ok: false });
  Object.assign(bystander.g.pshots[0], { x: SH.slotOf(bystander.g, bystander.g.enemies[1]).x + 20 }); SH.step(bystander.g, 0.001, {});
  ok('…and only the one spinning, not the sharks around it', bystander.g.enemies[1].state === 'slot' && bystander.g.enemies[1].hp === 1);
  const lostShip = spun(180), safeShip = spun(180);
  lostShip.g.player.x = 180; lostShip.g.pool.fed = 3; Object.assign(lostShip.g.player, { alive: false, dead: 9, inv: 0 });
  safeShip.g.player.x = 180; safeShip.g.pool.fed = 3; safeShip.g.player.inv = 9;
  ok('a ship that is gone, or safe, gets no warning and nothing spat at it', [lostShip, safeShip].every(s => { const seen = events(s.g, 1); return !seen.under && !seen.spit && s.g.pool.fed === 3; }));
  const sinking = spun(180);
  sinking.g.player.x = 30; sinking.g.player.inv = 9; sinking.g.pool.x = 330; sinking.g.chain = 7;
  sinking.g.pshots.push({ x: 30, y: 500, vx: 0, vy: -540, vol: 0, ok: true }); sinking.g.nextVol = 1;
  events(sinking.g, 0.2);
  ok('a shot bent downward leaves at the bottom', sinking.g.pshots.length === 0 && sinking.g.chain === 7);
  const busyWith = state => {
    const { g, e } = spun(180), reef = { ...e, id: 9999, kind: 'reef', hp: 1, r: 10, state: 'slot', row: 3, col: 1 };
    g.enemies.push(reef); g.T = { ...g.T, divers: 1 }; g.diveT = 0; g.player.x = 60; g.player.inv = 9;
    if (state === 'slot') { e.state = 'dead'; g.pool = null; }
    events(g, 0.3);
    return reef.state;
  };
  ok('a spinning hammerhead counts as one of the sharks diving', busyWith('whirl') === 'slot' && busyWith('slot') === 'dive');

  // the pilot fish
  const alone = (stage = 2) => { const { g } = lone('reef', stage); g.bubbleT = 9999; g.player.x = 180; return g; };
  const floats = stage => { const g = alone(stage); g.bubbleT = 0.05; const seen = events(g, 0.2); return { g, seen }; };
  ok('a bubble floats by from stage 2 on, coming in from a side', !floats(1).g.bubble && [2, 3, 11].every(s => { const { g, seen } = floats(s); return seen.bubble === 1 && g.bubble && (g.bubble.x < 0 || g.bubble.x > SH.W); }));
  const drift = floats(2).g;
  drift.player.x = 16;
  const wasX = drift.bubble.x;
  let steps = 0;
  for (; steps < 2000 && drift.bubble; steps++) SH.step(drift, 0.02, {});
  ok('it drifts across and out the other side, and another one comes 20 seconds later at the most', !drift.bubble && steps * 0.02 > 7 && steps * 0.02 < 14 && drift.bubbleT > 10 && drift.bubbleT <= SH.BUBBLE_AGAIN && SH.BUBBLE_AGAIN === 20 && (wasX < 0 || wasX > SH.W) && !drift.pilot);
  const inComing = SH.create({ seed: 5, stage: 2 });
  pass(inComing, 1.7);
  const cameIn = events(inComing, SH.BUBBLE_FIRST);
  ok('its wait counts while the sharks swim in, so the first one is there by the time they line up', cameIn.bubble === 1 && inComing.phase === 'enter');
  const shipGone = alone();
  Object.assign(shipGone.player, { alive: false, dead: 9 }); shipGone.bubbleT = 0.05;
  ok('none comes while the ship is gone', !events(shipGone, 0.5).bubble && shipGone.bubbleT === 0.05);
  const popper = alone();
  popper.bubble = { x: 180, y: 250, dir: 1 }; popper.chain = 3;
  popper.pshots.push({ x: 180, y: 262, vx: 0, vy: 540, vol: popper.nextVol++, ok: false });
  SH.step(popper, 0.001, {});
  ok('shooting the bubble lets the pilot fish out, and counts as a hit', !popper.bubble && !!popper.pilot && popper.chain === 4 && popper.pshots.length === 0 && popper.score === 0 && popper.pilot.rest === SH.PILOT_REST / 2);
  events(popper, 1.5, { x: 90 });
  ok('it swims with the ship, wherever the ship goes', Math.hypot(popper.pilot.x - popper.player.x, popper.pilot.y - SH.SHIP_Y) < 50 && popper.player.x < 100);
  popper.bubbleT = 0;
  ok('no other bubble comes while it is there', !events(popper, 1).bubble && !popper.bubble);
  const fishy = (chew = 0) => { const g = alone(); g.pilot = { x: 200, y: SH.SHIP_Y - 10, ang: 0, chew, rest: 0 }; return g; };
  const drop = (g, x, y = SH.SHIP_Y - 160, vx = 0) => g.bullets.push({ x, y, vx, vy: 230 });
  const eater = fishy();
  drop(eater, 182);
  const ate = events(eater, 1);
  ok('it eats a shot that is about to hit the ship', ate.yum === 1 && !ate.died && eater.ships === 3 && eater.bullets.length === 0);
  const twoShots = fishy();
  twoShots.time = 0;
  drop(twoShots, 182); drop(twoShots, 180, SH.SHIP_Y - 260);
  const second = events(twoShots, 1.6);
  ok('one at a time: while it chews, the next shot hits', second.yum === 1 && second.died === 1);
  const chewed = fishy(0.3);
  drop(chewed, 182, SH.SHIP_Y - 220);
  ok('once it has chewed it eats again', SH.PILOT_CHEW > 1 && events(chewed, 1.2).yum === 1);
  const passing = fishy();
  drop(passing, 230);
  ok('it leaves a shot that will miss', !events(passing, 1).yum && passing.pilot.chew === 0);
  const safeFish = fishy();
  safeFish.player.inv = 5; drop(safeFish, 180);
  ok('and one that can\'t hurt a ship that is safe', !events(safeFish, 0.9).yum);
  const solidFish = [1, 1.25, 1.5].every(speed => { let all = true; for (let y = 100; y <= 300; y += 20) for (const vx of [-60, 0, 60]) { const g = fishy(); g.speed = speed; const t = (SH.SHIP_Y - y) / 230; drop(g, 180 - vx * t, y, vx); g.pilot.x = 180 + (y % 40 ? 34 : -34); const s = events(g, 2.2); if (s.yum !== 1 || s.died) all = false; } return all; });
  ok('from any side and at every speed, it gets there in time', solidFish);
  const fetcher = fishy();
  fetcher.capsules.push({ x: 40, y: 372, kind: 'shield', held: false });
  let brought = false;
  for (let i = 0; i < 200 && !fetcher.shield; i++) { SH.step(fetcher, 0.02, {}); if (fetcher.capsules.some(c => c.held)) brought = true; }
  ok('it swims out for a capsule the ship can\'t get to, and carries it back', brought && fetcher.shield && fetcher.capsules.length === 0 && fetcher.player.x === 180);
  fetcher.capsules.push({ x: 40, y: 372, kind: 'rapid', held: false });
  events(fetcher, 3);
  ok('only now and then: the next one it lets fall', fetcher.capsules.length === 0 && fetcher.gains.length === 0 && SH.PILOT_REST > 20);
  const nobody = fishy();
  Object.assign(nobody.player, { alive: false, dead: 9 }); nobody.capsules.push({ x: 40, y: 372, kind: 'shield', held: false });
  events(nobody, 1.2);
  ok('it fetches nothing for a ship that is gone', nobody.capsules.length === 1 && !nobody.capsules[0].held && nobody.pilot.rest === 0);
  const nearby = fishy();
  nearby.capsules.push({ x: 150, y: 372, kind: 'shield', held: false }); nearby.capsules.push({ x: 40, y: 100, kind: 'rapid', held: false });
  events(nearby, 1.4);
  ok('one falling near the ship, or still high up, is left for the ship', nearby.capsules.length === 2 && !nearby.capsules.some(c => c.held));
  const faithful = fishy(5);
  faithful.gains = ['rapid']; faithful.bubbleT = 3;
  drop(faithful, 180, SH.SHIP_Y - 5);
  events(faithful, 0.1);
  const stayedOn = !!faithful.pilot && faithful.gains.length === 0;
  faithful.player.inv = 0;
  faithful.capsules.push({ x: 40, y: 300, kind: 'shield', held: true });
  drop(faithful, 180, SH.SHIP_Y - 5);
  const left = events(faithful, 0.1);
  ok('it stays when a power-up takes the hit, and swims off when the ship is lost, letting go of its capsule', stayedOn && left.died === 1 && left.pilotOff === 1 && !faithful.pilot && !faithful.capsules[0].held);
  ok('…and the next bubble comes 75 seconds after that', SH.BUBBLE_NEXT === 75 && Math.abs(faithful.bubbleT - 75) < 0.001, faithful.bubbleT);

  // the wreck
  const wr = SH.create({ seed: 9, stage: 5 });
  const start = SH.wreckPearls(wr), walls = SH.wreckWalls(wr);
  ok('the wreck has 36 pearls, 10 walls, and no sharks', wr.bonus && wr.enemies.length === 0 && start.length === 36 && SH.BONUS_COUNT === 36 && walls.length === 10 && start.every(p => p.y < 140) && walls.every(w => w.y < 60));
  const went = [5, 15, 25, 35].map(stage => { const g = SH.create({ seed: 9, stage }); pass(g, 1.7); const from = g.wreck.d; pass(g, 1); return Math.round(g.wreck.d - from); });
  ok('it goes by faster at stage 15 and again at 25, and no faster after that', went.join() === '150,165,180,180', went.join());
  const grazes = [5, 15, 25].map(stage => { const g = SH.create({ seed: 9, stage }); pass(g, 1.7); g.wreck.d = SH.WRECK_AHEAD + 90 - 40; g.player.x = SH.wreckWalls(g)[0].x + 29.5; return !!events(g, 0.5).bump; });
  ok('and its gaps are narrower there', [5, 15, 25].map(stage => SH.wreckWalls(SH.create({ seed: 9, stage }))[0].half).join() === '42,39,36' && grazes.join() === 'false,false,true', grazes.join());
  let lanes = true;
  for (const stage of [5, 15, 25, 95]) {
    for (let seed = 1; seed <= 40; seed++) {
      const g = SH.create({ seed, stage });
      const ps = SH.wreckPearls(g), ws = SH.wreckWalls(g);
      if (!ws.every(w => w.x - w.half > 16 && w.x + w.half < SH.W - 16)) lanes = false;
      for (const w of ws) for (const p of ps) if (Math.abs(p.y - w.y) < SH.WALL_H && Math.abs(p.x - w.x) > w.half - 8) lanes = false;
    }
  }
  ok('every gap is wide enough for the ship, and no pearl is inside a wall', lanes);
  const quiet = sharkBot(wr, 60, { still: true, until: 'tally' });
  ok('nothing shoots in there, not even the ship, and nothing can take it', quiet.tally === 1 && !quiet.shot && !quiet.bullet && wr.shots === 0 && wr.ships === 3 && wr.player.alive && quiet.bump > 0);
  let perfectRuns = 0, fastRuns = 0;
  for (let seed = 1; seed <= 12; seed++) for (const speed of [1, 1.5]) {
    const g = SH.create({ seed, stage: seed % 2 ? 5 : 25, speed });
    const seen = sharkBot(g, 60, { until: 'tally' });
    if (g.bonusHits === 36 && g.score === SH.PERFECT && g.perfects === 1 && g.pearls === 36 && !seen.bump) (speed === 1 ? perfectRuns++ : fastRuns++);
  }
  ok('all 36 can be collected, at normal speed and at Fastest, and pay 7,500', SH.PERFECT === 7500 && perfectRuns >= 11 && fastRuns >= 11, `${perfectRuns} ${fastRuns}`);
  const some = SH.create({ seed: 9, stage: 5 });
  some.chain = 25;
  sharkBot(some, 8);
  const got = some.bonusHits;
  sharkBot(some, 30, { still: true, until: 'tally' });
  ok('otherwise each pearl kept pays 100, flat, whatever the combo is', got > 5 && some.bonusHits < 36 && some.lastBonus === some.bonusHits * 100 && some.score === some.lastBonus && some.pearls === some.bonusHits);
  // Bumping a wall.
  const bumper = pearls => {
    const g = SH.create({ seed: 9, stage: 5 });
    pass(g, 1.7);
    g.wreck.d = SH.WRECK_AHEAD + 90 - 40; g.wreck.got = g.wreck.got.map((_, i) => i < 5); g.bonusHits = pearls; g.chain = 15;
    const w = SH.wreckWalls(g)[0];
    g.player.x = w.x + w.half + 20;
    const seen = {};
    for (let i = 0; i < 30; i++) { SH.step(g, 0.02, {}); for (const ev of g.events) seen[ev.t] = (seen[ev.t] || 0) + 1; }
    return { g, seen };
  };
  const bump5 = bumper(5), bump1 = bumper(1), bump0 = bumper(0);
  ok('bumping a wall drops 3 pearls, once a wall, and never the ship or the combo', SH.DROPPED === 3 && bump5.seen.bump === 1 && bump5.g.bonusHits === 2 && bump5.g.wreck.hit[0] === 1 && bump5.g.player.alive && bump5.g.ships === 3 && bump5.g.chain === 15);
  ok('and never more than you have', bump1.g.bonusHits === 0 && bump0.g.bonusHits === 0 && bump0.seen.bump === 1);
  const through = SH.create({ seed: 9, stage: 5 });
  pass(through, 1.7);
  through.wreck.d = SH.WRECK_AHEAD + 90 - 40;
  through.player.x = SH.wreckWalls(through)[0].x - 25;
  ok('the gap itself is clear, near its edge too', !events(through, 0.5).bump);
  sharkBot(wr, 4, { quiet: true });
  ok('and after it the next stage starts', wr.stage === 6 && wr.wreck === null && wr.enemies.length > 0);
  const along = SH.create({ seed: 9, stage: 4 });
  along.pilot = { x: 100, y: 400, ang: 0, chew: 0, rest: 0 }; along.bubble = null;
  SH.loadStage(along, 5);
  const poolIn = spun(180).g;
  poolIn.bubble = { x: 50, y: 250, dir: 1 };
  SH.loadStage(poolIn, 5);
  ok('the pilot fish comes along into the wreck; a bubble or a whirlpool does not', !!along.pilot && !poolIn.bubble && !poolIn.pool);

  // the end
  const last = lone('reef');
  last.g.ships = 1;
  last.g.bullets.push({ x: last.g.player.x, y: SH.SHIP_Y, vx: 0, vy: 1 });
  const ended = {};
  for (let i = 0; i < 40 && last.g.phase !== 'over'; i++) { SH.step(last.g, 0.1, {}); for (const ev of last.g.events) ended[ev.t] = 1; }
  const scoreAtEnd = last.g.score;
  pass(last.g, 1, { fire: true, hold: true });
  ok('losing the last ship ends the game, and nothing moves after that', ended.died && ended.over && last.g.phase === 'over' && last.g.ships === 0 && last.g.score === scoreAtEnd && !last.g.events.length);
  const far = SH.create({ seed: 4, stage: 298 });
  far.player.inv = 9999;
  const farSeen = sharkBot(far, 400);
  ok('stage 298 plays on into the 300s', far.stage >= 300 && farSeen.cleared >= 2 && farSeen.tally >= 1);
  // A paused game: frozen to plain data at awkward moments (sharks diving, a whirlpool open, the wreck going by), sent
  // through JSON, thawed, and played on beside the game that never stopped. Both must stay the same game.
  const sameGame = (x, y) => x.score === y.score && x.stage === y.stage && x.ships === y.ships && x.shots === y.shots && x.kills === y.kills &&
    x.phase === y.phase && x.player.x === y.player.x && x.bullets.length === y.bullets.length &&
    JSON.stringify(SH.alive(x).map(e => [e.id, e.state, e.x, e.y])) === JSON.stringify(SH.alive(y).map(e => [e.id, e.state, e.x, e.y]));
  let frozenBytes = 0, thawedSame = true;
  for (const [seed, stage, secs] of [[7, 1, 6], [7, 1, 25], [3, 4, 40], [9, 5, 8], [5, 12, 55], [2, 31, 30], [4, 10, 12], [6, 20, 25]]) {
    const live = SH.create({ seed, stage });
    live.player.inv = 9999;
    sharkBot(live, secs);
    const text = JSON.stringify(SH.freeze(live));
    frozenBytes = Math.max(frozenBytes, text.length);
    const back = SH.thaw(JSON.parse(text));
    if (!back) { thawedSame = false; break; }
    back.player.inv = live.player.inv;
    sharkBot(live, 30); sharkBot(back, 30);
    if (!sameGame(live, back) || live.score === 0) thawedSame = false;
  }
  ok('a frozen game thaws into the same game and plays on the same way', thawedSame);
  ok('a frozen game is small enough to send in one go (under 40,000 characters)', frozenBytes > 0 && frozenBytes < 40000);
  // The new parts, frozen in the middle: a whirlpool holding shots, one spitting, the fish carrying a capsule, a bubble, the wreck.
  const partway = (() => {
    const list = [];
    const p0 = spun(180, SH.POOL_WARM + SH.POOL_EASE); p0.e.hp = 3; p0.g.player.x = 60; shotAt(p0.g, p0.e); list.push(['ring', p0.g]);
    const p1 = spun(180); p1.g.pool.fed = 4; p1.g.player.x = 100; list.push(['fed', p1.g]);
    const p2 = spun(180); p2.g.pool.fed = 6; p2.g.player.x = 180; p2.g.player.inv = 0; events(p2.g, 0.3); list.push(['warn', p2.g]);
    const pf = spun(180); pf.g.speed = 1.5; pf.g.pool.fed = 6; pf.g.player.x = 180; pf.g.player.inv = 0; events(pf.g, 0.02); list.push(['fastWarn', pf.g]);
    const p3 = spun(180); p3.g.pool.fed = 6; p3.g.player.x = 180; events(p3.g, 0.9, { move: 1 }); list.push(['spit', p3.g]);
    const f1 = fishy(4); f1.rest = 0; f1.capsules.push({ x: 40, y: 372, kind: 'shield', held: false }); f1.pilot.rest = 0; for (let i = 0; i < 100 && !f1.capsules[0].held; i++) SH.step(f1, 0.02, {}); list.push(['held', f1]);
    const b1 = floats(3).g; list.push(['bubble', b1]);
    const w1 = SH.create({ seed: 4, stage: 15 }); sharkBot(w1, 7); events(w1, 1.5, { move: 1 }); list.push(['wreck', w1]);
    return list;
  })();
  const wantOf = { ring: g => g.pool && g.pool.ring > 0 && g.enemies[0].hp === 2, fed: g => g.pool && g.pool.fed === 4, warn: g => g.pool && g.pool.warn > 0, fastWarn: g => g.pool && g.pool.warn > SH.POOL_WARN, spit: g => g.pool && g.pool.spit > 0 && g.bullets.some(b => b.spat), held: g => g.pilot && g.pilot.chew > 0 && g.pilot.rest > 0 && g.capsules[0].held, bubble: g => !!g.bubble, wreck: g => g.wreck && g.bonusHits > 0 && g.wreck.hit.some(Boolean) };
  const partwayBad = partway.filter(([name, g]) => {
    const back = SH.thaw(JSON.parse(JSON.stringify(SH.freeze(g))));
    if (!wantOf[name](g) || !back || !wantOf[name](back)) return true;
    const left = x => JSON.stringify([x.pool, x.pilot, x.bubble, x.wreck, x.capsules, x.bullets, x.bonusHits, x.bubbleT, x.pearls]);
    if (left(back) !== left(g)) return true;
    for (let i = 0; i < 400; i++) { SH.step(g, 0.02, { move: i % 3 - 1, hold: true }); SH.step(back, 0.02, { move: i % 3 - 1, hold: true }); }
    return !sameGame(g, back) || left(back) !== left(g);
  }).map(q => q[0]);
  ok('a whirlpool, the pilot fish, its bubble and the wreck come back just as they were, and play on the same way', partwayBad.length === 0, partwayBad.join());
  const good = SH.freeze(SH.create({ seed: 1 }));
  const apart = SH.thaw({ ...good, score: 25000, nextExtra: 60000 });
  ok('a game kept from when extra ships came further apart is still taken, and gets its next one at 30,000', !!apart && apart.nextExtra === 30000);
  const spoiled = [null, 'x', {}, { ...good, v: 99 }, { ...good, score: -5 }, { ...good, score: 1.5 }, { ...good, ships: 400 }, { ...good, phase: 'nonsense' }, { ...good, phase: 'over' },
    { ...good, player: null }, { ...good, enemies: 'many' }, { ...good, enemies: [{ kind: 'whale' }] }, { ...good, enemies: good.enemies.map(e => ({ ...e, path: [[1, 'a']] })) },
    { ...good, seed: 'abc' },
    // numbers no real game holds: they would set how long a loop runs or how far a path reaches
    { ...good, score: 1e300 }, { ...good, score: 5000000, nextExtra: 25000 }, { ...good, nextExtra: 1e9 }, { ...good, stage: 1e12 }, { ...good, time: 1e300 },
    { ...good, enemies: good.enemies.map(e => ({ ...e, path: [[0, 0], [30000000, 0]] })) }, { ...good, enemies: good.enemies.map(e => ({ ...e, path: [[-1e308, 0], [1e308, 0]] })) },
    { ...good, enemies: good.enemies.map(e => ({ ...e, x: 1e9 })) }, { ...good, bullets: [{ x: 1e300, y: 0, vx: 0, vy: 1 }] },
    ...['constructor', '__proto__', 'toString', 'hasOwnProperty'].map(kind => ({ ...good, enemies: good.enemies.map(e => ({ ...e, kind })) })),
    // a place in the formation far off the field would make a dive millions of points long
    { ...good, enemies: good.enemies.map(e => ({ ...e, row: 1e6 })) }, { ...good, enemies: good.enemies.map(e => ({ ...e, col: -1e6 })) },
    { ...good, enemies: good.enemies.map(e => ({ ...e, shots: 1e5 })) }, { ...good, enemies: good.enemies.map(e => ({ ...e, delay: 1e6 })) },
    { ...good, player: { ...good.player, inv: 1e6 } }, { ...good, bullets: [{ x: 10, y: 10, vx: 1e6, vy: 1 }] }, { ...good, attackAt: 'soon' }];
  ok('anything that is not a frozen game thaws to nothing instead of a broken one', !!SH.thaw(good) && spoiled.every(d => SH.thaw(d) === null));

  // ---- power-ups, the boss, the new sharks and the combo (2026-12-13) ----
  // capsules
  const caps = parked(1);
  caps.player.x = 20;
  const first14 = SH.alive(caps).filter(e => e.kind !== 'hammer').slice(0, 15);
  first14.slice(0, 14).forEach(e => shotAt(caps, e));
  const none = caps.capsules.length;
  shotAt(caps, first14[14]);
  ok('a capsule drops every 15 sharks, from the 15th', SH.CAPSULE_EVERY === 15 && none === 0 && caps.capsules.length === 1 && Math.abs(caps.capsules[0].x - first14[14].x) < 1 && caps.toCapsule === 15);
  const fallY = caps.capsules[0].y;
  pass(caps, 1);
  const fell = caps.capsules.length && caps.capsules[0].y > fallY + 50;
  pass(caps, 12);
  ok('it floats down, and falls off the bottom when the ship misses it', fell && caps.capsules.length === 0 && caps.gains.length === 0 && caps.blast === 0 && !caps.shield);
  const pickG = SH.create({ seed: 21 });
  const picks = {};
  for (let i = 0; i < 400; i++) { const k = SH.pickCapsule(pickG); picks[k] = (picks[k] || 0) + 1; }
  ok('an empty ship can get any of the four, and there is no bomb anymore', ['spread', 'rapid', 'shield', 'blast'].every(k => picks[k] > 30) && !picks.bomb && !('bomb' in SH.CAPSULE_WEIGHTS));
  Object.assign(pickG, { shield: true, blast: 4 });
  const usefulOnly = Array.from({ length: 300 }, () => SH.pickCapsule(pickG));
  ok('no shield capsule while a shield is up, and no blast shots while they are on', usefulOnly.every(k => k === 'spread' || k === 'rapid'));
  Object.assign(pickG, { gains: ['spread', 'spread', 'rapid'] });
  ok('with everything full, no capsule at all', SH.pickCapsule(pickG) === null);
  pickG.capsules = []; pickG.gains = ['spread']; pickG.shield = false; pickG.blast = 0;
  pickG.capsules = [{ x: 9, y: 9, kind: 'spread' }];
  ok('a capsule still falling counts too (one spread level left, already on its way)', Array.from({ length: 200 }, () => SH.pickCapsule(pickG)).every(k => k !== 'spread'));
  const catcher = parked(1);
  catcher.capsules.push({ x: catcher.player.x, y: SH.SHIP_Y - 30, kind: 'shield' });
  const caught = {};
  for (let i = 0; i < 20; i++) { SH.step(catcher, 0.05, {}); for (const ev of catcher.events) caught[ev.t] = ev; }
  ok('the ship catches a capsule by touching it', catcher.shield && caught.power && caught.power.kind === 'shield' && catcher.capsules.length === 0);
  // spread shot and rapid fire
  const volley = gains => {
    const g = parked(1);
    g.enemies = []; g.gains = gains.slice(); g.player.x = 100;
    SH.step(g, 0.001, { fire: true });
    return g;
  };
  const one = volley([]), three = volley(['spread']), five = volley(['spread', 'spread']);
  ok('spread shot: one shot, then three ways, then five', one.pshots.length === 1 && three.pshots.length === 3 && five.pshots.length === 5 &&
    three.pshots.some(s => s.vx < 0) && three.pshots.some(s => s.vx > 0) && SH.spreadOf(five) === 2);
  const rate = gains => {
    const g = parked(1);
    const e = SH.alive(g)[0];
    g.enemies = [e]; e.x = 10; g.player.x = 330; g.player.inv = 999; g.gains = gains;
    for (let t = 0; t < 2; t += 1 / 60) SH.step(g, 1 / 60, { hold: true });
    return g.shots;
  };
  const slow = rate([]), quick = rate(['rapid']);
  const coolG = volley(['rapid']);
  ok('rapid fire: shots come twice as often', Math.abs(coolG.player.cool - SH.SHOT_GAP / 2) < 1e-9 && quick >= slow * 1.6);
  // the shield and dropping a level
  const shielded = parked(1);
  Object.assign(shielded, { shield: true, gains: ['spread', 'rapid'], chain: 14 });
  shielded.bullets.push({ x: shielded.player.x, y: SH.SHIP_Y, vx: 0, vy: 1 });
  SH.step(shielded, 0.001, {});
  ok('a shield takes one hit instead of the ship, then pops, and nothing else is lost', !shielded.shield && shielded.player.alive && shielded.ships === 3 && shielded.gains.length === 2 && shielded.chain === 14 && shielded.player.inv > 2.99 && shielded.player.invFor === 3);
  const shieldSafe = SH.create({ seed: 5, safe: 2 });
  shieldSafe.shield = true;
  shieldSafe.bullets.push({ x: shieldSafe.player.x, y: SH.SHIP_Y, vx: 0, vy: 1 });
  SH.step(shieldSafe, 0.001, {});
  ok('…and keeps the ship safe for the game\'s safe time, like any other hit', !shieldSafe.shield && shieldSafe.player.inv > 1.99 && shieldSafe.player.inv <= 2 && shieldSafe.player.invFor === 2);
  // Power-ups take a hit instead of the ship, newest first, one step at a time.
  const shoot = (g, at = g.player.x) => { g.player.inv = 0; g.bullets.push({ x: at, y: SH.SHIP_Y, vx: 0, vy: 1 }); SH.step(g, 0.001, {}); return g.events.find(e => e.t === 'down'); };
  const knocked = parked(1);
  Object.assign(knocked, { gains: ['spread', 'rapid', 'spread', 'blast'], blast: 7, chain: 25 });
  const seen = [];
  for (let i = 0; i < 4; i++) { const d = shoot(knocked); seen.push(`${d && d.lost}:${knocked.gains.join('+')}`); }
  ok('each hit takes only the newest power-up, one step, and never the ship',
    seen.join(' ') === 'blast:spread+rapid+spread spread:spread+rapid rapid:spread spread:' && knocked.ships === 3 && knocked.player.alive && knocked.blast === 0, seen.join(' '));
  ok('and the combo is kept, as with a shield', knocked.chain === 25);
  shoot(knocked);
  ok('with none left, the hit takes the ship and starts the combo over', !knocked.player.alive && knocked.ships === 2 && knocked.chain === 0);
  // Every mix of power-ups, in every order: one hit takes the last one caught.
  const hitMixes = [];
  const grow = (list) => {
    if (list.length) hitMixes.push(list);
    if (list.filter(k => k === 'spread').length < 2) grow([...list, 'spread']);
    for (const k of ['rapid', 'blast']) if (!list.includes(k)) grow([...list, k]);
  };
  grow([]);
  let hitMixOk = hitMixes.length > 20;
  for (const list of hitMixes) {
    for (const shield of [false, true]) {
      const g = parked(1);
      Object.assign(g, { gains: list.slice(), blast: list.includes('blast') ? 5 : 0, shield, chain: 12 });
      const d = shoot(g);
      const want = shield ? list.join() : list.slice(0, -1).join();
      if (g.gains.join() !== want || !g.player.alive || g.ships !== 3 || g.chain !== 12) hitMixOk = false;
      if (shield ? (d || g.shield) : (!d || d.lost !== list[list.length - 1])) hitMixOk = false;
      if ((g.blast > 0) !== g.gains.includes('blast')) hitMixOk = false;
    }
  }
  ok(`every mix of power-ups (${hitMixes.length}), with and without a shield: the shield pops first and keeps them all, or the newest one goes`, hitMixOk);
  // The safe time: the ship can't be hit for exactly that long after.
  const safeFor = safe => {
    const g = SH.create({ seed: 5, stage: 1, safe });
    pass(g, 0.2);
    g.phase = 'attack'; g.attackAt = g.time; g.bullets = []; g.pshots = []; g.diveT = 9999; g.whirlT = 9999;
    for (const x of g.enemies) { x.state = 'slot'; x.carry = null; }
    g.gains = ['spread', 'rapid'];
    shoot(g);
    let t = 0;
    while (t < 6 && g.gains.length === 1) { g.bullets.push({ x: g.player.x, y: SH.SHIP_Y, vx: 0, vy: 1 }); SH.step(g, 0.05, {}); t += 0.05; }
    return { t, safe: g.safe };
  };
  const safes = [1, 2, 3].map(safeFor), plain = safeFor(undefined), odd = safeFor(7);
  ok('the ship is safe for 1, 2 or 3 seconds after a power-up takes a hit, 3 unless the game was started with another',
    safes.every((r, i) => r.safe === i + 1 && Math.abs(r.t - (i + 1)) < 0.1) && plain.safe === 3 && odd.safe === 3, JSON.stringify(safes));
  // A shark diving into a ship with a power-up: the shark is taken out, and the power-up goes.
  const rammed = parked(1);
  rammed.gains = ['spread'];
  rammed.diveT = 0;
  let ramEvents = [];
  for (let i = 0; i < 1200 && !ramEvents.some(e => e.t === 'down'); i++) {
    const diver = SH.alive(rammed).find(e => e.state === 'dive');
    rammed.bullets = [];
    SH.step(rammed, 1 / 60, diver ? { x: diver.x } : {});
    ramEvents = rammed.events;
  }
  const rammer = ramEvents.find(e => e.t === 'kill');
  ok('a shark that rams a ship with a power-up is taken out, and only the power-up is lost', !!rammer && rammed.player.alive && rammed.ships === 3 && rammed.gains.length === 0 && rammed.player.inv > 2.9);
  // Blast shots running out leave the order.
  const runOut = parked(1);
  Object.assign(runOut, { gains: ['blast', 'rapid'], blast: 0.2 });
  runOut.player.inv = 999;
  pass(runOut, 0.5);
  ok('blast shots that run out leave the order of power-ups', runOut.blast === 0 && runOut.gains.join() === 'rapid');
  const again = parked(1);
  Object.assign(again, { gains: ['blast', 'rapid'], blast: 4 });
  again.capsules.push({ x: again.player.x, y: SH.SHIP_Y, kind: 'blast' });
  again.player.inv = 999;
  SH.step(again, 0.001, {});
  ok('blast shots caught again are the newest', again.gains.join() === 'rapid,blast' && again.blast === SH.BLAST_TIME);
  // Game speed: everything moves that much faster, and what's given in seconds stays real seconds.
  const atSpeed = speed => {
    const g = parked(4);
    g.speed = speed;
    const [fz] = SH.alive(g);
    fz.frozen = 3;
    Object.assign(g, { gains: ['blast'], blast: 6 });
    g.inks.push({ x: 300, y: 60, t: 4 });
    g.player.inv = 2;
    const t0 = g.time, x0 = g.player.x;
    for (let i = 0; i < 20; i++) SH.step(g, 0.05, { move: i < 6 ? -1 : 0 });   // one real second (steering for 0.3)
    return { game: g.time - t0, moved: x0 - g.player.x, blast: g.blast, inv: g.player.inv, frozen: fz.frozen, ink: g.inks[0] && g.inks[0].t };
  };
  const sp = [1, 1.25, 1.5].map(atSpeed);
  ok('at each speed a real second moves the game on 1, 1.25 or 1.5 seconds, and the ship that much farther',
    sp.every((r, i) => Math.abs(r.game - [1, 1.25, 1.5][i]) < 1e-6) && Math.abs(sp[2].moved / sp[0].moved - 1.5) < 0.02 && Math.abs(sp[1].moved / sp[0].moved - 1.25) < 0.02, JSON.stringify(sp.map(r => [r.game, r.moved])));
  ok('…while blast shots, the safe time, a frozen shark and an ink cloud count real seconds at every speed',
    sp.every(r => Math.abs(r.blast - 5) < 1e-6 && Math.abs(r.inv - 1) < 1e-6 && Math.abs(r.frozen - 2) < 1e-6 && Math.abs(r.ink - 3) < 1e-6), JSON.stringify(sp));
  // The whole game the same, only faster: a fast game stepped a real 1/60 of a second at a time plays exactly like a
  // normal one stepped 1.25/60 or 1.5/60 (the shots, how often they're fired, the sharks, the score).
  const evenly = speed => {
    const quick = SH.create({ seed: 21, speed }), slow = SH.create({ seed: 21 });
    for (const g of [quick, slow]) g.player.inv = 9999;
    for (let i = 0; i < 60 * 40; i++) {
      for (const [g, dt] of [[quick, 1 / 60], [slow, speed / 60]]) {
        const live = SH.alive(g).filter(e => e.state !== 'wait');
        const tx = live.length ? live.reduce((a, b) => (Math.abs(a.x - g.player.x) < Math.abs(b.x - g.player.x) ? a : b)).x : SH.W / 2;
        SH.step(g, dt, { move: Math.abs(tx - g.player.x) < 3 ? 0 : Math.sign(tx - g.player.x), hold: true });
      }
    }
    return sameGame(quick, slow) && quick.shots === slow.shots && quick.shots > 50 && Math.abs(quick.time - slow.time) < 1e-6;
  };
  ok('and everything speeds up evenly, the shooting included: a fast game is a normal one played faster', evenly(1.25) && evenly(1.5));
  // Nothing passes through anything at any speed: a shot fired at a shark at any distance hits it, a shot at the
  // ship hits it, and a shark diving through the ship's row rams it.
  let solid = true;
  for (const speed of [1, 1.25, 1.5]) {
    for (let d = 20; d <= 400; d += 7) {
      const g = parked(1);
      g.speed = speed;
      const e = SH.alive(g)[0], hp = e.hp;
      g.enemies = [e];
      g.pshots.push({ x: e.x, y: e.y + d, vx: 0, vy: 540, vol: g.nextVol++ });
      for (let i = 0; i < 60 && e.hp === hp; i++) SH.step(g, 1 / 30, {});
      if (e.hp === hp) solid = false;
      const s = parked(1);
      s.speed = speed;
      s.bullets.push({ x: s.player.x, y: SH.SHIP_Y - d, vx: 0, vy: 420 });
      for (let i = 0; i < 90 && s.ships === 3; i++) SH.step(s, 1 / 30, {});
      if (s.ships !== 2) solid = false;
    }
  }
  ok('nothing passes through anything at any speed: shots always reach the shark or the ship in their way', solid);
  const plainSpeed = SH.create({ seed: 9 }), normal = SH.create({ seed: 9, speed: 1 }), oddSpeed = SH.create({ seed: 9, speed: 3 });
  sharkBot(plainSpeed, 30); sharkBot(normal, 30);
  ok('normal is the speed a game always had, and anything else starts at normal', plainSpeed.speed === 1 && sameGame(plainSpeed, normal) && oddSpeed.speed === 1);
  const fastG = SH.create({ seed: 9, speed: 1.5, safe: 1 });
  sharkBot(fastG, 8);
  const fastBack = SH.thaw(JSON.parse(JSON.stringify(SH.freeze(fastG))));
  ok('a paused game keeps the speed and safe time it was started with', !!fastBack && fastBack.speed === 1.5 && fastBack.safe === 1 && !SH.thaw({ ...SH.freeze(fastG), speed: 2 }) && !SH.thaw({ ...SH.freeze(fastG), speed: 'fast' }));
  const noSpeed = SH.freeze(fastG);
  delete noSpeed.speed;
  ok('…and one paused before there were speeds plays at normal', SH.thaw(noSpeed).speed === 1);
  // blast shots
  const at = (g, row, col) => SH.alive(g).find(e => e.row === row && e.col === col);
  const blastG = parked(1);
  blastG.player.x = 20;
  blastG.capsules.push({ x: blastG.player.x, y: SH.SHIP_Y, kind: 'blast' });
  SH.step(blastG, 0.001, {});
  const gotBlast = blastG.blast === SH.BLAST_TIME;
  const mid = at(blastG, 4, 4), sides = [at(blastG, 4, 3), at(blastG, 4, 5), at(blastG, 3, 4)], corners = [at(blastG, 3, 3), at(blastG, 3, 5)];
  shotAt(blastG, mid);
  const blastKills = blastG.events.filter(ev => ev.t === 'kill');
  ok('blast shots: the shark hit and the sharks right next to it go, the ones on the corners stay', gotBlast && SH.BLAST_TIME === 10 && mid.state === 'dead' && sides.every(e => e.state === 'dead') && corners.every(e => e.state === 'slot') &&
    blastKills.filter(ev => ev.splash).length === 3 && blastKills.filter(ev => !ev.splash).length === 1);
  ok('the sharks the burst took out pay as normal, but only the shot that hit adds to the combo', blastG.score === 4 * SH.KINDS.reef.slot && blastG.chain === 1 && blastG.kills === 4 && blastG.hits === 1);
  const blastEnd = {};
  for (let t = 0; t < 9.9; t += 0.05) { SH.step(blastG, 0.05, {}); for (const ev of blastG.events) blastEnd[ev.t] = 1; }
  const stillOn = blastG.blast > 0;
  for (let t = 0; t < 0.2; t += 0.05) { SH.step(blastG, 0.05, {}); for (const ev of blastG.events) blastEnd[ev.t] = 1; }
  const plainShot = at(blastG, 4, 7), plainSide = at(blastG, 4, 8);
  shotAt(blastG, plainShot);
  ok('they last 10 seconds, then the shots are plain again', stillOn && blastG.blast === 0 && !blastEnd.blastEnd && plainShot.state === 'dead' && plainSide.state === 'slot');
  const blastWreck = SH.create({ seed: 9, stage: 5 });
  blastWreck.blast = SH.BLAST_TIME;
  sharkBot(blastWreck, 60, { until: 'tally' });
  ok('their 10 seconds wait while the ship is in the wreck', blastWreck.blast === SH.BLAST_TIME && !SH.blastRunning(blastWreck));
  const midWreck = SH.create({ seed: 9, stage: 5 });
  midWreck.blast = 6.5; midWreck.gains = ['blast'];
  sharkBot(midWreck, 6);
  const wreckBack = SH.thaw(JSON.parse(JSON.stringify(SH.freeze(midWreck))));
  ok('a game paused in the wreck loads with the same time left on them', midWreck.phase === 'bonus' && !!wreckBack && wreckBack.bonus && wreckBack.blast === 6.5);
  wreckBack.player.inv = 9999;
  for (let t = 0; t < 60 && !(wreckBack.stage === 6 && SH.blastRunning(wreckBack)); t += 0.05) SH.step(wreckBack, 0.05, {});
  const heldTo = wreckBack.blast;
  for (let t = 0; t < 1; t += 0.05) SH.step(wreckBack, 0.05, {});
  ok('and it counts down again once stage 6 is under way', wreckBack.stage === 6 && heldTo > 6.4 && wreckBack.blast < heldTo - 0.9, `${heldTo} ${wreckBack.blast}`);
  // the boss
  const bossAt = (stage, seed = 8) => {
    const g = SH.create({ seed, stage });
    g.player.inv = 9999;
    for (let i = 0; i < 200 && (!g.boss || g.boss.mode === 'enter'); i++) SH.step(g, 0.05, {});
    return g;
  };
  const b10 = bossAt(10), b20 = bossAt(20), b30 = bossAt(30), b40 = bossAt(40);
  ok('the boss stage is the boss alone, and it gets tougher at 20 and 30, then stops', b10.boss && b10.enemies.length === 0 && b10.boss.max < b20.boss.max && b20.boss.max < b30.boss.max && b30.boss.max === b40.boss.max && b10.boss.finMax < b30.boss.finMax);
  const mouth = g => ({ x: g.boss.x, y: g.boss.y + SH.BOSS.mouthDY });
  const jawShut = bossAt(10);
  jawShut.boss.mode = 'fan'; jawShut.boss.mt = 0; jawShut.boss.jaw = 0;
  jawShut.pshots.push({ x: mouth(jawShut).x, y: mouth(jawShut).y + 6, vx: 0, vy: 540, vol: jawShut.nextVol++ });
  SH.step(jawShut, 0.001, {});
  const shutHp = jawShut.boss.hp;
  jawShut.boss.mode = 'roar'; jawShut.boss.mt = 0; jawShut.boss.jaw = 1;
  jawShut.pshots.push({ x: mouth(jawShut).x, y: mouth(jawShut).y + 6, vx: 0, vy: 540, vol: jawShut.nextVol++ });
  SH.step(jawShut, 0.001, {});
  ok('its mouth only takes damage while the jaws are open', shutHp === jawShut.boss.max && jawShut.boss.hp === jawShut.boss.max - 1 && jawShut.hits === 2);
  const finG = bossAt(10);
  finG.boss.fins[0] = 1;
  finG.boss.mode = 'rest'; finG.boss.cd = 99;
  const finScore = finG.score;
  finG.pshots.push({ x: finG.boss.x - SH.BOSS.finDX, y: finG.boss.y + SH.BOSS.finDY, vx: 0, vy: 540, vol: finG.nextVol++ });
  SH.step(finG, 0.001, {});
  ok('a fin can be shot off, for big points', finG.boss.fins[0] === 0 && finG.score - finScore === SH.FIN_POINTS);
  const fight = bossAt(10);
  const fightSeen = sharkBot(fight, 240, { until: 'cleared' });
  ok('it shoots aimed bursts and fans, and calls in small sharks', fightSeen.bullet > 5 && fightSeen.call >= 1);
  ok('beating the boss pays big and clears the stage', fightSeen.bossDown === 1 && fightSeen.cleared === 1 && !fight.boss && fight.bosses === 1 && fight.score >= SH.BOSS_POINTS);
  sharkBot(fight, 3, { quiet: true });
  ok('and the next stage starts', fight.stage === 11);
  // the new sharks
  const kindsOf = stage => SH.rowsFor(stage).join('');
  const count = (stage, ch) => (kindsOf(stage).match(new RegExp(ch, 'g')) || []).length;
  ok('splitters come in from stage 3 and armored sharks from stage 6, more of them later, not on stage 1', !/[AS]/.test(kindsOf(1) + kindsOf(2)) && /S/.test(kindsOf(3)) && !/A/.test(kindsOf(3)) && /A/.test(kindsOf(6)) &&
    count(30, 'S') > count(3, 'S') && count(30, 'A') > count(6, 'A') && count(130, 'S') === count(30, 'S'));
  ok('every kind is worth double on the move, the new ones too', ['armor', 'split', 'pup'].every(k => SH.KINDS[k].moving === SH.KINDS[k].slot * 2));
  const armored = parked(6);
  const plate = SH.alive(armored).find(e => e.kind === 'armor');
  shotAt(armored, plate); shotAt(armored, plate);
  const after2 = plate.state;
  shotAt(armored, plate);
  ok('an armored shark takes three hits', SH.KINDS.armor.hp === 3 && after2 === 'slot' && plate.state === 'dead' && armored.score === SH.KINDS.armor.slot);
  const splitG = parked(3);
  const splitter = SH.alive(splitG).find(e => e.kind === 'split');
  splitG.player.x = 20;
  shotAt(splitG, splitter);
  const pups = splitG.enemies.filter(e => e.kind === 'pup');
  ok('a splitter splits into two small sharks when shot', splitter.state === 'dead' && pups.length === 2 && pups.every(e => e.state === 'dive' && e.r < SH.KINDS.reef.r));
  splitG.player.inv = 9999;
  pass(splitG, 4);
  ok('they dive fast and leave out the bottom, worth nothing if missed', splitG.enemies.filter(e => e.kind === 'pup').length === 0 && splitG.score === SH.KINDS.split.slot);
  // the combo
  ok('the combo goes x2 at 10 hits in a row, x3 at 20, x4 at 30, and no higher', [0, 9, 10, 19, 20, 30, 99].map(SH.comboOf).join() === '1,1,2,2,3,4,4');
  const comboG = parked(1);
  comboG.chain = 9;
  const reef = SH.alive(comboG).find(e => e.kind === 'reef');
  shotAt(comboG, reef);
  ok('points are multiplied once the combo is up', comboG.chain === 10 && comboG.score === SH.KINDS.reef.slot * 2);
  comboG.enemies = [];
  comboG.phase = 'attack';
  comboG.pshots.push({ x: 200, y: 20, vx: 0, vy: 540, vol: comboG.nextVol++ });
  SH.step(comboG, 0.1, {});
  ok('a shot that leaves the top without hitting starts it over', comboG.chain === 0);
  const fanG = parked(1);
  fanG.gains = ['spread', 'spread']; fanG.chain = 5;
  const target = SH.alive(fanG).find(e => e.row === 4 && e.col === 4);
  fanG.player.x = target.x;
  SH.step(fanG, 0.001, { fire: true });
  for (let i = 0; i < 30 && fanG.pshots.length; i++) SH.step(fanG, 0.05, {});
  ok('with a spread shot, one hit in the fan keeps the combo going', fanG.chain >= 6);
  // freeze and thaw with all of it
  const full = SH.create({ seed: 12, stage: 10 });
  full.player.inv = 9999;
  sharkBot(full, 14);
  Object.assign(full, { gains: ['rapid', 'blast', 'spread'], shield: true, blast: 6, chain: 17, safe: 1 });
  full.capsules.push({ x: 100, y: 200, kind: 'blast', held: false });
  const back = SH.thaw(JSON.parse(JSON.stringify(SH.freeze(full))));
  const keptAll = !!back && back.gains.join() === 'rapid,blast,spread' && back.safe === 1 && back.shield && back.blast === 6 && back.chain === 17 && back.capsules.length === full.capsules.length &&
    !!back.boss && back.boss.hp === full.boss.hp && back.boss.mode === full.boss.mode && back.toCapsule === full.toCapsule;
  back.player.inv = full.player.inv;
  sharkBot(full, 20); sharkBot(back, 20);
  ok('a frozen game keeps its power-ups, combo, capsules and boss, and plays on the same way', keptAll && sameGame(full, back) && full.chain === back.chain && JSON.stringify(full.boss) === JSON.stringify(back.boss) && full.blast === back.blast);
  const gb = SH.freeze(full);
  const gbb = SH.freeze(bossAt(10));
  const v3 = SH.thaw({ ...gb, v: 3, gains: ['spread', 'rapid'], blast: 6, safe: undefined });
  const v3plain = SH.thaw({ ...gb, v: 3, gains: ['rapid'], blast: 0, safe: undefined });
  const noInvFor = SH.freeze(full);
  noInvFor.player = { ...noInvFor.player, inv: 1.5 };
  delete noInvFor.player.invFor;
  const longSafe = SH.freeze(full);
  longSafe.player = { ...longSafe.player, inv: 9999, invFor: 9999 };
  const capped = SH.thaw(longSafe);
  ok('a saved ship is never safe for longer than a game can make it', SH.MOST_SAFE === 3 && capped.player.inv === 3 && capped.player.invFor === 3);
  ok('a game saved before the safe time was shown loads with what is left taken as all of it', SH.thaw(noInvFor).player.invFor === 1.5 && SH.thaw({ ...gb, player: { ...gb.player, inv: 2, invFor: 3 } }).player.invFor === 3);
  ok('a game paused before power-ups took hits still loads: its blast shots count as the newest, with the usual safe time',
    !!v3 && v3.gains.join() === 'spread,rapid,blast' && v3.safe === 3 && !!v3plain && v3plain.gains.join() === 'rapid' && v3plain.safe === 3);
  const fixedUp = SH.thaw({ ...gb, gains: ['blast', 'rapid'], blast: 0 });
  ok('blast shots without time left are left out of the order when a game loads', !!fixedUp && fixedUp.gains.join() === 'rapid');
  const badNew = [{ ...gb, v: 1 }, { ...gb, v: 6 }, { ...gb, safe: 4 }, { ...gb, safe: '3' }, { ...gb, gains: ['blast', 'blast', 'rapid'], blast: 6 }, { ...gb, gains: ['blast', 'spread', 'spread', 'rapid', 'spread'], blast: 6 }, { ...gb, blast: 99 }, { ...gb, blast: -1 }, { ...gb, blast: 'on' }, { ...gb, gains: ['laser'] }, { ...gb, gains: ['spread', 'spread', 'spread'] }, { ...gb, shield: 'yes' },
    { ...gb, capsules: [{ x: 1, y: 1, kind: 'gold' }] }, { ...gb, toCapsule: 0 }, { ...gb, chain: -1 },
    { ...gb, stage: 11, boss: { ...SH.create({ seed: 1, stage: 10 }).boss } }, { ...gb, boss: { ...(gb.boss || {}), hp: 1e9 } }, { ...gb, boss: { ...(gb.boss || {}), mode: 'dance' } },
    { ...gb, pshots: [{ x: 1, y: 1, vx: 0, vy: 1, vol: 1e12 }] },
    // a boss with more health or bigger fins than its level has, or health and fins in pieces
    { ...gbb, boss: { ...gbb.boss, max: gbb.boss.max + 50, hp: gbb.boss.max + 50 } }, { ...gbb, boss: { ...gbb.boss, finMax: 999, fins: [999, 999] } },
    { ...gbb, boss: { ...gbb.boss, hp: 3.5 } }, { ...gbb, boss: { ...gbb.boss, fins: [1.5, 2] } },
    // a kind that isn't a string, and a reef shark with an armored shark's health
    { ...gb, stage: 11, boss: null, enemies: [{ ...SH.freeze(parked(3)).enemies.find(e => e.kind === 'split'), kind: ['split'] }] },
    { ...gb, stage: 11, boss: null, enemies: [{ ...SH.freeze(parked(3)).enemies.find(e => e.kind === 'reef'), hp: 3 }] },
    { ...gb, capsules: Array.from({ length: SH.MAX_SPREAD + 4 }, () => ({ x: 1, y: 1, kind: 'shield' })) }, { ...gb, capsules: [{ x: 1, y: 1, kind: 'bomb' }] }];
  ok('the good copies of those two still thaw (the test checks the right thing)', !!SH.thaw({ ...gb, stage: 11, boss: null, enemies: [SH.freeze(parked(3)).enemies.find(e => e.kind === 'split')] }) &&
    !!SH.thaw({ ...gb, stage: 11, boss: null, enemies: [SH.freeze(parked(3)).enemies.find(e => e.kind === 'reef')] }));
  ok('and thaws to nothing when any of that is not something a game could hold', !!SH.thaw(gb) && !!SH.thaw(gbb) && badNew.every(d => SH.thaw(d) === null));
  // A real game, ships lost and all, frozen and thawed after every step: every copy is taken back.
  {
    // (Seed 32 has a ship that waits a long time to come back out, which once made the frozen copy unreadable.)
    let g = SH.create({ seed: 32 }), refused = 0, steps = 0, lost = 0, waited = 0;
    for (let t = 0; t < 120 && g.phase !== 'over'; t += 1 / 30, steps++) {
      const live = SH.alive(g).filter(e => e.state !== 'wait');
      const tx = live.length ? live[steps % live.length].x : SH.W / 2;
      SH.step(g, 1 / 30, { move: Math.sign(tx - g.player.x), hold: true });
      for (const ev of g.events) if (ev.t === 'died') lost++;
      if (g.phase === 'over') break;
      if (!g.player.alive && g.player.dead <= -1) waited++;
      const back = SH.thaw(JSON.parse(JSON.stringify(SH.freeze(g))));
      if (!back) { refused++; continue; }
      g = back;
    }
    ok('a game that loses ships is taken back after every single step, with nothing refused', lost >= 1 && waited > 3 && steps > 100 && refused === 0, `lost ${lost}, steps ${steps}, refused ${refused}`);
  }
  // The boss and the combo: fins and the open mouth build it, the body neither builds nor breaks it.
  const bodyG = bossAt(10);
  Object.assign(bodyG.boss, { mode: 'rest', cd: 99, jaw: 0 });
  bodyG.chain = 7;
  bodyG.pshots.push({ x: bodyG.boss.x, y: bodyG.boss.y, vx: 0, vy: 540, vol: bodyG.nextVol });
  bodyG.pshots.push({ x: 4, y: 0, vx: 0, vy: 540, vol: bodyG.nextVol++ });   // its volley's other shot, flying off the top
  for (let i = 0; i < 5; i++) SH.step(bodyG, 0.02, {});
  const afterBody = bodyG.chain;
  bodyG.pshots.push({ x: bodyG.boss.x + SH.BOSS.finDX, y: bodyG.boss.y + SH.BOSS.finDY, vx: 0, vy: 540, vol: bodyG.nextVol++ });
  SH.step(bodyG, 0.001, {});
  ok("a shot stopped by the boss's body neither builds the combo nor breaks it; a fin builds it", afterBody === 7 && bodyG.chain === 8 && bodyG.pshots.length === 0);
  const entry = SH.create({ seed: 8, stage: 10 });
  entry.chain = 12; entry.player.inv = 9999;
  for (let i = 0; i < 400 && entry.boss.mode === 'enter'; i++) SH.step(entry, 0.02, { hold: true, x: SH.W / 2 });
  ok("shots fired while the boss swims in don't break the combo", entry.boss.mode !== 'enter' && entry.chain === 12 && entry.shots > 0);
  // ---- the specials (2026-12-14) ----
  // The pacing: each comes in by itself first, then one or two of them a stage, none in the wreck or a boss's lineup.
  const fixed = s => SH.specialsFor(s, () => 0.3).join();
  let mixOk = true;
  const mixSeen = new Set();
  for (let s = 9; s <= 80; s++) {
    let seed = s * 7;
    const rng = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    const got = SH.specialsFor(s, rng);
    if (SH.isBonus(s) || SH.isBoss(s)) { if (got.length) mixOk = false; continue; }
    if (got.length < 1 || got.length > 2 || new Set(got).size !== got.length || !got.every(k => SH.SPECIALS.includes(k))) mixOk = false;
    got.forEach(k => mixSeen.add(k));
  }
  ok('the specials come in one at a time: battery at 2, puffer at 4, comet at 6, squid at 8', fixed(1) === '' && fixed(2) === 'battery' && fixed(3) === 'battery' && fixed(4) === 'puffer' && fixed(6) === 'comet' && fixed(7) === 'battery,puffer' && fixed(8) === 'squid');
  ok('then one or two of the four a stage, and never in the wreck or a boss stage', mixOk && mixSeen.size === 4 && [5, 15, 25, 10, 20, 30].every(s => fixed(s) === ''));
  const lineup = s => SH.create({ seed: 5, stage: s }).enemies;
  const carriers2 = lineup(2).filter(e => e.carry);
  ok('a stage-2 lineup has one shark with a battery (never a hammerhead), stage 4 has a puffer in it, stage 1 has nothing', carriers2.length === 1 && carriers2[0].carry === 'battery' && carriers2[0].kind !== 'hammer' &&
    lineup(4).filter(e => e.kind === 'puffer').length === 1 && !lineup(1).some(e => e.carry || e.kind === 'puffer' || e.kind === 'squid') && !lineup(5).some(e => e.carry || e.kind === 'puffer' || e.kind === 'squid'));
  ok('the squid and the puffer pay 50 in line, 100 on the move, and never shoot', SH.KINDS.squid.slot === 50 && SH.KINDS.puffer.slot === 50 && SH.KINDS.squid.moving === 100 && SH.CRITTER_POINTS === 50);

  // The Tesla Battery: a row of nine, the carrier on the left end, eight of one kind beside it.
  const chainRow = kind => {
    const g = parked(1);
    const row = SH.alive(g).filter(e => e.row === 3).sort((a, b) => a.col - b.col);
    g.enemies = row;
    row.forEach((e, i) => { if (i) Object.assign(e, { kind, hp: SH.KINDS[kind].hp, r: SH.KINDS[kind].r }); });
    row[0].carry = 'battery';
    return { g, row };
  };
  const runChain = g => {
    const zaps = [];
    for (let t = 0; t < 1.5; t += 0.01) { SH.step(g, 0.01, {}); for (const ev of g.events) if (ev.t === 'zap') zaps.push({ ...ev, at: g.time }); }
    return zaps;
  };
  const hammers = chainRow('hammer');
  shotAt(hammers.g, hammers.row[0]);
  const firstStep = hammers.g.zaps.length === 1 && hammers.row.slice(1).every(e => e.hp === 2);
  const hz = runChain(hammers.g);
  ok('the battery bursts when its shark is shot, and the lightning jumps 8 times, one after another', firstStep && hz.length === 8 && hz.every((z, i) => !i || z.at - hz[i - 1].at >= SH.ZAP_GAP - 0.011) && hz.every((z, i) => !i || (z.x1 === hz[i - 1].x2 && z.y1 === hz[i - 1].y2)));
  ok('each jump is weaker: 100, 85, 70, 60, 50, 40, 30, 20%', hz.map(z => z.power).join() === '100,85,70,60,50,40,30,20');
  ok('hammerheads die on jumps 1 to 3 and are cracked after', hammers.row.slice(1, 4).every(e => e.state === 'dead') && hammers.row.slice(4).every(e => e.state === 'slot' && e.hp === 1));
  ok('the chain pays for what it takes out, and only the shot on the carrier builds the combo', hammers.g.score === SH.KINDS.reef.slot + 3 * SH.KINDS.hammer.slot && hammers.g.chain === 1 && hammers.g.hits === 1);
  const plates = chainRow('armor');
  shotAt(plates.g, plates.row[0]); runChain(plates.g);
  ok('armored sharks lose 2 on the strong jumps, 1 after', plates.row.slice(1, 4).every(e => e.hp === 1) && plates.row.slice(4).every(e => e.hp === 2));
  const reefs = chainRow('split');
  shotAt(reefs.g, reefs.row[0]); runChain(reefs.g);
  ok('reef sharks, tigers and splitters die on any jump, and a splitter taken out by lightning does not split', reefs.row.every(e => e.state === 'dead') && !reefs.g.enemies.some(e => e.kind === 'pup'));
  // A chain frozen and thawed partway through jumps on the same way.
  const mid1 = chainRow('hammer');
  shotAt(mid1.g, mid1.row[0]);
  for (let i = 0; i < 15; i++) SH.step(mid1.g, 0.01, {});
  const midThaw = SH.thaw(JSON.parse(JSON.stringify(SH.freeze(mid1.g))));
  const inFlight = !!midThaw && midThaw.zaps.length === 1 && midThaw.zaps[0].n > 0 && midThaw.zaps[0].n < 8;
  runChain(mid1.g); runChain(midThaw);
  ok('a chain frozen in the middle of its jumps finishes the same way after a thaw', inFlight && JSON.stringify(mid1.g.enemies.map(e => [e.id, e.hp, e.state])) === JSON.stringify(midThaw.enemies.map(e => [e.id, e.hp, e.state])) && mid1.g.score === midThaw.score);
  // Old Ironjaw takes one hit to a fin from a chain, never the mouth, and only once.
  const bz = bossAt(10);
  Object.assign(bz.boss, { mode: 'rest', cd: 99, jaw: 0 });
  const escorts = SH.alive(parked(1)).filter(e => e.row === 3 && e.col >= 2 && e.col <= 6).sort((a, b) => a.col - b.col);
  escorts.forEach(e => { e.id = bz.nextId++; });
  escorts[2].carry = 'battery';
  bz.enemies = escorts;
  SH.step(bz, 0.001, {});   // (so they take their places in this game's formation first)
  const finsBefore = bz.boss.fins[0] + bz.boss.fins[1];
  shotAt(bz, escorts[2]);
  const bzZaps = runChain(bz);
  const finJumps = bzZaps.filter(z => !escorts.some(e => e.x === z.x2 && e.y === z.y2));
  ok("the lightning hits one of Old Ironjaw's fins once, for 1, and never its mouth", !!bz.boss && bz.boss.fins[0] + bz.boss.fins[1] === finsBefore - 1 && bz.boss.hp === bz.boss.max && finJumps.length === 1 && bzZaps.length === 5);
  // On a boss stage, the first pup it calls in carries a battery, and no other.
  const bossPups = bossAt(10), carried = new Set();
  let called = 0;
  for (let t = 0; t < 60; t += 0.05) {
    SH.step(bossPups, 0.05, {});
    for (const ev of bossPups.events) if (ev.t === 'call') called++;
    for (const e of bossPups.enemies) if (e.carry === 'battery') carried.add(e.id);
    if (!bossPups.boss) break;
  }
  ok("Old Ironjaw's first called pup carries a battery, and only that one", called >= 2 && carried.size === 1 && bossPups.boss && bossPups.boss.battery === true);

  // The frozen comet.
  const comet = parked(6, 5, true);
  const ice = SH.alive(comet).find(e => e.carry === 'comet');
  ice.hp = 1;
  const nearIce = SH.alive(comet).filter(e => e !== ice && Math.hypot(e.x - ice.x, e.y - ice.y) < SH.FREEZE_R);
  const farIce = SH.alive(comet).filter(e => e !== ice && Math.hypot(e.x - ice.x, e.y - ice.y) >= SH.FREEZE_R + 2);
  shotAt(comet, ice);
  ok('the comet freezes the sharks around it for 4 seconds, and only those', SH.FREEZE_TIME === 4 && nearIce.length >= 2 && nearIce.every(e => e.frozen === SH.FREEZE_TIME) && farIce.length > 0 && farIce.every(e => !e.frozen));
  const brittle = parked(6);
  const plateE = SH.alive(brittle).find(e => e.kind === 'armor'), hammerE = SH.alive(brittle).find(e => e.kind === 'hammer');
  plateE.frozen = 3; hammerE.frozen = 3;
  shotAt(brittle, plateE); shotAt(brittle, hammerE);
  ok('one shot breaks a frozen shark, armored and hammerhead too', plateE.state === 'dead' && hammerE.state === 'dead' && brittle.score === SH.KINDS.armor.slot + SH.KINDS.hammer.slot && brittle.chain === 2);
  const still = parked(2);
  still.player.inv = 9999;
  for (const e of still.enemies) e.frozen = SH.FREEZE_TIME;
  const spots = JSON.stringify(SH.alive(still).map(e => [e.x, e.y]));
  still.diveT = 0;
  pass(still, 3);
  const stayed = JSON.stringify(SH.alive(still).map(e => [e.x, e.y])) === spots && SH.alive(still).every(e => e.state === 'slot') && still.bullets.length === 0;
  pass(still, 4);
  ok('frozen sharks in line stay put, and nobody dives while they are all frozen; after the ice melts they move again', stayed && SH.alive(still).some(e => e.state !== 'slot'));
  // A diving shark frozen mid-dive stops where it is and doesn't shoot.
  const diver = (frozen, inkIt) => {
    const g = parked(2);
    g.player.inv = 9999; g.diveT = 0;
    for (let i = 0; i < 200 && !g.enemies.some(e => e.state === 'dive'); i++) SH.step(g, 0.01, {});
    g.diveT = 9999;
    const e = g.enemies.find(x => x.state === 'dive');
    for (const o of g.enemies) if (o !== e) o.state = 'dead';
    Object.assign(e, { shots: 3, nextShotY: 0, frozen });
    g.bullets = [];
    if (inkIt) g.inks.push({ x: e.x, y: e.y, t: SH.INK_TIME });
    const was = [e.x, e.y];
    pass(g, 0.1);
    return { g, e, was };
  };
  const coldDiver = diver(2, false), warmDiver = diver(0, false);
  ok('a frozen diving shark stops where it is and shoots nothing (one that is not frozen shoots)', coldDiver.e.x === coldDiver.was[0] && coldDiver.e.y === coldDiver.was[1] && coldDiver.g.bullets.length === 0 && warmDiver.g.bullets.length >= 1);

  // The ink squid.
  const squidG = parked(8, 5, true);
  const squid = SH.alive(squidG).find(e => e.kind === 'squid');
  shotAt(squidG, squid);
  ok('shooting the squid leaves an ink cloud where it was, for 5 seconds, and pays 50', squidG.inks.length === 1 && squidG.inks[0].t === SH.INK_TIME && Math.abs(squidG.inks[0].x - squid.x) < 1 && squidG.score === SH.CRITTER_POINTS && squidG.chain === 1);
  const inkDiver = diver(0, true);
  ok('a shark in the ink cloud shoots nothing', inkDiver.g.bullets.length === 0);
  const inkLine = parked(2);
  const inkE = SH.alive(inkLine).find(e => e.kind === 'reef');
  inkLine.enemies = [inkE];
  inkLine.inks.push({ x: inkE.x, y: inkE.y, t: SH.INK_TIME });
  inkLine.diveT = 0; inkLine.player.inv = 9999;
  pass(inkLine, 4.5);
  const keptIn = inkE.state === 'slot';
  pass(inkLine, 3);
  ok("a shark in the ink cloud can't dive, and dives again once the cloud is gone", keptIn && inkLine.inks.length === 0 && inkE.state !== 'slot');

  // The spiny puffer.
  const puffG = parked(4, 5, true);
  const puffer = SH.alive(puffG).find(e => e.kind === 'puffer');
  puffG.enemies = [puffer];
  shotAt(puffG, puffer);
  const dirs = new Set(puffG.spikes.map(k => ((Math.round(Math.atan2(k.vy, k.vx) / (Math.PI / 4)) % 8) + 8) % 8));
  const from = { x: puffer.x, y: puffer.y };
  SH.step(puffG, 0.05, {});
  const radial = puffG.spikes.length === 8 && puffG.spikes.every(k => Math.abs(Math.hypot(k.x - from.x, k.y - from.y) - SH.SPIKE_SPEED * 0.05) < 4);
  ok('shooting the puffer sends 8 spikes out in 8 directions, and pays 50', dirs.size === 8 && puffG.spikes.every(k => Math.abs(Math.hypot(k.vx, k.vy) - SH.SPIKE_SPEED) < 1e-6) && radial && puffG.score === SH.CRITTER_POINTS);
  const spikeRow = parked(1);
  const sr = SH.alive(spikeRow).filter(e => e.row === 3 && e.col >= 2 && e.col <= 4).sort((a, b) => a.col - b.col);
  Object.assign(sr[0], { kind: 'puffer', hp: 1, r: SH.KINDS.puffer.r });
  spikeRow.enemies = sr;
  shotAt(spikeRow, sr[0]);
  pass(spikeRow, 2);
  ok('each spike hits the first shark it reaches, and no more', sr[1].state === 'dead' && sr[2].state === 'slot' && spikeRow.spikes.length === 0 && spikeRow.score === SH.CRITTER_POINTS + SH.KINDS.reef.slot && spikeRow.chain === 1);

  // Freeze and thaw with the specials going off.
  const busy = parked(4, 5, true);
  const [b1, b2] = SH.alive(busy);
  b1.frozen = 2.5; b2.carry = 'comet';
  busy.zaps.push({ x: 100, y: 100, n: 2, wait: 0.03, hit: [b1.id], boss: false });
  busy.inks.push({ x: 120, y: 140, t: 3 });
  busy.spikes.push({ x: 100, y: 300, vx: SH.SPIKE_SPEED, vy: 0 });
  const fb = JSON.parse(JSON.stringify(SH.freeze(busy)));
  const busyBack = SH.thaw(fb);
  ok('a frozen game keeps frozen timers, what sharks carry, lightning in progress, ink clouds and spikes in flight', !!busyBack && fb.v === 5 && busyBack.zaps[0].n === 2 && busyBack.inks[0].t === 3 && busyBack.spikes.length === 1 &&
    busyBack.enemies.find(e => e.id === b1.id).frozen === 2.5 && busyBack.enemies.find(e => e.id === b2.id).carry === 'comet');
  const zp = fb.zaps[0];
  const withEnemy = patch => ({ ...fb, enemies: fb.enemies.map((e, j) => (j === 0 ? { ...e, ...patch } : e)) });
  const badSpecial = [
    { ...fb, zaps: 'x' }, { ...fb, zaps: Array.from({ length: 5 }, () => zp) }, { ...fb, zaps: [{ ...zp, n: 8 }] }, { ...fb, zaps: [{ ...zp, n: 1.5 }] }, { ...fb, zaps: [{ ...zp, wait: 5 }] },
    { ...fb, zaps: [{ ...zp, hit: 'x' }] }, { ...fb, zaps: [{ ...zp, hit: [fb.nextId + 5] }] }, { ...fb, zaps: [{ ...zp, hit: Array.from({ length: 20 }, () => 1) }] }, { ...fb, zaps: [{ ...zp, boss: 'no' }] }, { ...fb, zaps: [{ ...zp, x: 1e9 }] },
    { ...fb, inks: [{ x: 1, y: 1, t: 99 }] }, { ...fb, inks: [{ x: null, y: 1, t: 1 }] }, { ...fb, inks: Array.from({ length: 9 }, () => ({ x: 1, y: 1, t: 1 })) },
    { ...fb, zaps: [{ ...zp, wait: -0.5 }] }, { ...fb, zaps: [{ ...zp, wait: SH.ZAP_GAP + 0.01 }] }, { ...fb, zaps: [{ ...zp, hit: [] }] },
    { ...fb, inks: [{ x: 1, y: 1, t: -0.5 }] }, { ...fb, spikes: [{ x: 1, y: 1, vx: 0, vy: 0 }] }, { ...fb, spikes: [{ x: 1, y: 1, vx: 100, vy: 0 }] },
    { ...fb, spikes: [{ x: 1, y: 1, vx: 5000, vy: 0 }] }, { ...fb, spikes: [{ x: 1, y: 1e7, vx: 0, vy: 0 }] }, { ...fb, spikes: Array.from({ length: 65 }, () => ({ x: 1, y: 1, vx: 0, vy: 0 })) },
    withEnemy({ frozen: 99 }), withEnemy({ frozen: -1 }), withEnemy({ frozen: 'ice' }), withEnemy({ carry: 'bomb' }), withEnemy({ carry: 7 }), withEnemy({ carry: '__proto__' }),
    { ...gbb, boss: { ...gbb.boss, battery: 'yes' } }, { ...gbb, boss: (({ battery, ...rest }) => rest)(gbb.boss) }, { ...fb, blast: undefined }];
  ok('and thaws to nothing when any of those is not something a game could hold', badSpecial.every(d => SH.thaw(d) === null) && !!SH.thaw(gbb));

  // A game saved before the bomb went (version 2) still loads, with its bombs left behind.
  const old = parked(2, 5, true);
  old.chain = 4; old.gains = ['spread'];
  old.capsules.push({ x: 50, y: 60, kind: 'shield', held: false });
  const f3 = JSON.parse(JSON.stringify(SH.freeze(old)));
  const v2 = { ...f3, v: 2, bombs: 2, bombWait: true, capsules: [...f3.capsules, { x: 80, y: 90, kind: 'bomb' }], enemies: f3.enemies.map(({ carry, frozen, ...e }) => e) };
  delete v2.blast; delete v2.zaps; delete v2.inks; delete v2.spikes;
  const fromOld = SH.thaw(v2);
  const oldOk = !!fromOld && !('bombs' in fromOld) && !('bombWait' in fromOld) && fromOld.blast === 0 && fromOld.capsules.map(c => c.kind).join() === 'shield' &&
    fromOld.enemies.every(e => e.carry === null && e.frozen === 0) && fromOld.score === old.score && fromOld.chain === 4 && fromOld.gains.join() === 'spread';
  fromOld && (fromOld.player.inv = 9999);
  const oldSeen = fromOld ? sharkBot(fromOld, 20) : {};
  ok('a version 2 game (with bombs) loads into the current version without its bombs and plays on', oldOk && oldSeen.shot > 0 && SH.freeze(fromOld).v === 5);
  const v2Boss = { ...gbb, v: 2, bombs: 3, bombWait: false, boss: (({ battery, ...rest }) => rest)(gbb.boss), enemies: [] };
  delete v2Boss.blast; delete v2Boss.zaps; delete v2Boss.inks; delete v2Boss.spikes;
  const oldBoss = SH.thaw(v2Boss);
  ok("a version 2 boss fight loads too, and its first called pup will still carry a battery", !!oldBoss && oldBoss.boss.battery === false && !SH.thaw({ ...v2Boss, v: 1 }));

  // A game from before the whirlpool, the pilot fish and the wreck (version 4 and older), the way it was saved then.
  const v4 = (g, more = {}, player = {}) => {
    const f = JSON.parse(JSON.stringify(SH.freeze(g)));
    for (const k of ['pool', 'pilot', 'bubble', 'bubbleT', 'whirlT', 'late', 'wreck', 'pearls']) delete f[k];
    f.capsules = f.capsules.map(({ held, ...c }) => c);
    f.enemies = f.enemies.map(e => ({ ...e, through: false, captive: false }));
    return { ...f, v: 4, captive: null, haul: null, rescue: null, ...more, player: { ...f.player, twin: false, ...player } };
  };
  const mid4 = parked(4);
  Object.assign(mid4, { score: 4321, gains: ['rapid', 'spread'], shield: true, chain: 11 });
  mid4.capsules.push({ x: 90, y: 200, kind: 'spread' });
  const plain4 = SH.thaw(v4(mid4));
  ok('a game paused before this still opens, with its stage, score, power-ups and combo', !!plain4 && plain4.stage === 4 && plain4.score === 4321 && plain4.gains.join() === 'rapid,spread' && plain4.shield && plain4.chain === 11 &&
    plain4.ships === 3 && plain4.capsules.length === 1 && SH.alive(plain4).length === SH.alive(mid4).length && !('captive' in plain4) && !('haul' in plain4) && !('rescue' in plain4) && !('twin' in plain4.player) && !('captive' in plain4.enemies[0]) && !('through' in plain4.enemies[0]));
  plain4.player.inv = 9999;
  ok('…and plays on', sharkBot(plain4, 30).shot > 0 && plain4.score > 4321 && SH.freeze(plain4).v === 5);
  const hammerAs = state => { const g = parked(4), e = SH.alive(g).find(x => x.kind === 'hammer'); const f = v4(g); const h = f.enemies.find(x => x.id === e.id); Object.assign(h, { state, x: 180, y: 300, path: [[100, 100], [180, 300]] }); return { f, h }; };
  const two = SH.thaw(v4(parked(4), {}, { twin: true })), full9 = SH.thaw(v4(parked(4), { ships: 9 }, { twin: true }));
  ok('a second ship goes to the spare ships, up to 9', two.ships === 4 && full9.ships === 9);
  const capt = hammerAs('home');
  capt.h.captive = true;
  const gone4 = SH.thaw({ ...capt.f, captive: capt.h.id, ships: 2 });
  const haul = hammerAs('haul');
  const hauled = SH.thaw({ ...haul.f, ships: 2, haul: { id: haul.h.id, x: 180, t: 0.5, dur: 1.3 }, player: { ...haul.f.player, alive: false, dead: 0 } });
  const freed = SH.thaw({ ...v4(parked(4)), ships: 2, rescue: { x: 100, y: 200, t: 0.2, dur: 1.6 } });
  ok('so does a ship a hammerhead had, was carrying off, or had just let go', gone4.ships === 3 && hauled.ships === 3 && freed.ships === 3);
  events(hauled, 1);
  ok('…and the next ship comes out', hauled.player.alive);
  const lastOne = SH.thaw({ ...capt.f, captive: capt.h.id, ships: 0, phase: 'ending', phaseT: 1, player: { ...capt.f.player, alive: false, dead: 0 } });
  events(lastOne, 1.5);
  ok('…even when it was the last one', lastOne.ships === 1 && lastOne.phase === 'attack' && lastOne.player.alive);
  // (That ship can have been lost while the sharks swam in, before any attack began.)
  const soonOver = SH.thaw({ ...capt.f, captive: capt.h.id, ships: 0, phase: 'ending', phaseT: 1, attackAt: undefined, player: { ...capt.f.player, alive: false, dead: 0 } });
  if (soonOver) events(soonOver, 1.5);
  ok('…and when it was lost before the first attack', !!soonOver && soonOver.player.alive && Number.isFinite(soonOver.spread) && soonOver.enemies.every(e => Number.isFinite(e.x)));
  const calmed = ['tow', 'beam', 'haul'].map(state => { const q = hammerAs(state), g = SH.thaw(q.f), e = g && g.enemies.find(x => x.id === q.h.id); if (!e || e.state !== 'home') return false; g.diveT = 9999; g.player.inv = 9999; events(g, 3); return e.state === 'slot'; });
  ok('a hammerhead in the middle of its beam swims back to its place', calmed.every(Boolean));
  const bonus4 = phase => ({ ...v4(parked(4)), stage: 5, bonus: true, phase, phaseT: phase === 'tally' ? 1 : 0, bonusHits: 7, lastBonus: phase === 'tally' ? 700 : 0, score: 5000, enemies: [{ junk: 1 }] });
  const restarted = SH.thaw(bonus4('bonus')), early = SH.thaw(bonus4('intro')), paid = SH.thaw(bonus4('tally'));
  ok('a bonus stage paused before this starts over, in the wreck', [restarted, early].every(g => g && g.stage === 5 && g.phase === 'intro' && g.bonusHits === 0 && g.score === 5000 && !!g.wreck && g.enemies.length === 0), JSON.stringify([restarted, early].map(g => g && [g.stage, g.phase, g.bonusHits, g.score, !!g.wreck])));
  const paidOn = !!paid && paid.phase === 'tally' && paid.score === 5000;
  events(paid, 1.5);
  ok('…unless it was already paid for: then the next stage comes, and it pays nothing twice', paidOn && paid.stage === 6 && paid.score === 5000);
  const v3old = SH.thaw({ ...v4(parked(4), {}, { twin: true }), v: 3, safe: undefined });
  ok('the older versions that still load get the same', !!v3old && v3old.ships === 4 && !v3old.player.twin);

  // Every new field is checked.
  const fz = g => JSON.parse(JSON.stringify(SH.freeze(g)));
  const poolF = fz((() => { const q = spun(180); q.g.pool.fed = 3; return q.g; })()), fishF = fz(fishy(2)), bubF = fz(floats(3).g), wrF = fz((() => { const g = SH.create({ seed: 4, stage: 5 }); sharkBot(g, 7); return g; })());
  const bad5 = [];
  // (Two hammerheads at once, one on its way or spinning, and something else doing it.)
  const more = state => ({ ...poolF, enemies: [...poolF.enemies, { ...poolF.enemies[0], id: 0, state }] }), waiting = fz(spun(180).g);
  Object.assign(waiting, { pool: null, enemies: [1, 2].map(id => ({ ...waiting.enemies[0], id, state: 'seek' })) });
  bad5.push(['one spins and one is on its way', more('seek')], ['two spin', more('whirl')], ['two on their way', waiting], ['a reef shark spins', { ...poolF, enemies: poolF.enemies.map(e => ({ ...e, kind: 'reef', hp: 1 })) }]);
  bad5.push(['whirlT', { ...poolF, whirlT: 'soon' }], ['late', { ...poolF, late: 1.5 }], ['late', { ...poolF, late: undefined }], ['attack that never began', { ...poolF, attackAt: undefined }]);
  ok('one hammerhead on its way is a real game', !!SH.thaw({ ...waiting, enemies: waiting.enemies.slice(0, 1) }) && !!SH.thaw({ ...more('slot') }));
  // One kept with this whirlpool open before its hammerhead took three hits: it opens, and plays on.
  const { ring, ...bare } = poolF.pool, was5 = SH.thaw({ ...poolF, pool: bare });
  if (was5) { was5.player.inv = 99; shotAt(was5, SH.alive(was5)[0]); }
  ok('a game kept before a spinning hammerhead took three hits opens, and plays on', ring === 0 && !!was5 && was5.pool.ring === SH.WHIRL_RING && SH.alive(was5)[0].hp === 1);
  const threeHits = { ...poolF, enemies: poolF.enemies.map(e => ({ ...e, hp: 3 })) };
  ok('…and three hits are only for one that spins', !!SH.thaw(threeHits) && !SH.thaw({ ...threeHits, pool: null, enemies: threeHits.enemies.map(e => ({ ...e, state: 'slot' })) }) && !SH.thaw({ ...poolF, enemies: poolF.enemies.map(e => ({ ...e, hp: 4 })) }));
  const badly = (f, key, patches) => patches.forEach(q => bad5.push([key + ' ' + JSON.stringify(q), { ...f, [key]: q && typeof q === 'object' && !Array.isArray(q) ? { ...f[key], ...q } : q }]));
  badly(poolF, 'pool', [null, 'x', 5, { id: 9999 }, { x: 1e9 }, { y: 'a' }, { t: -1 }, { t: 1e6 }, { fed: 1.5 }, { fed: -1 }, { fed: SH.POOL_HOLD + 1 }, { spit: 99 }, { spit: '2' }, { warn: 5 }, { warn: -1 }, { next: 9 }, { next: null }, { ring: 9 }, { ring: -1 }, { ring: 'on' }]);
  badly(fishF, 'pilot', [7, 'fish', { x: null }, { y: 1e9 }, { ang: 'up' }, { chew: 99 }, { chew: -1 }, { rest: 1e4 }, { rest: 'no' }]);
  badly(bubF, 'bubble', [3, { x: 'left' }, { y: 1e9 }, { dir: 0 }, { dir: 5 }]);
  badly(wrF, 'wreck', [null, 'x', { d: -1 }, { d: 1e9 }, { way: 'x' }, { way: wrF.wreck.way.slice(1) }, { way: wrF.wreck.way.map(() => 1e9) }, { way: wrF.wreck.way.map((x, i) => (i % 2 ? 60 : 300)) }, { hit: [1] }, { hit: wrF.wreck.hit.map(() => 2) }, { got: [] }, { got: wrF.wreck.got.map(() => 1) }]);
  bad5.push(['pearls', { ...wrF, bonusHits: 36 }], ['dropped', { ...wrF, bonusHits: 0 }], ['sharks in the wreck', { ...wrF, enemies: poolF.enemies }], ['wrong phase', { ...wrF, phase: 'attack' }], ['wreck elsewhere', { ...poolF, wreck: wrF.wreck }], ['tally elsewhere', { ...poolF, phase: 'tally' }],
    ['bubbleT', { ...poolF, bubbleT: 'soon' }], ['pearls kept', { ...poolF, pearls: -1 }], ['pearls kept', { ...poolF, pearls: undefined }], ['held', { ...poolF, capsules: [{ x: 1, y: 1, kind: 'shield' }] }], ['held by nobody', { ...poolF, capsules: [{ x: 1, y: 1, kind: 'shield', held: true }] }],
    ['two held', { ...fishF, capsules: [{ x: 1, y: 1, kind: 'shield', held: true }, { x: 1, y: 1, kind: 'rapid', held: true }] }], ['fish and bubble', { ...fishF, bubble: bubF.bubble }], ['bubble in the wreck', { ...wrF, bubble: bubF.bubble }], ['old state', { ...poolF, pool: null, enemies: poolF.enemies.map(e => ({ ...e, state: 'beam' })) }]);
  const taken5 = bad5.filter(([, d]) => SH.thaw(d) !== null).map(q => q[0]);
  ok(`and thaws to nothing when any of the new parts is not something a game could hold (${bad5.length} ways)`, [poolF, fishF, bubF, wrF].every(f => !!SH.thaw(f)) && taken5.length === 0, taken5.join(' | '));
  }

  console.log('\n-- brick breaker --');
  const BR = require(path.join(ROOT, 'public/bricks-engine.js'));
  ok('every level is 12 bricks wide and has something to break', BR.LEVELS.every((l, i) => BR.bricksFor(i).some(b => !b.steel)));
  const serveG = BR.create({ rand: () => 0.5 });
  BR.step(serveG, 0.1, { x: 100 });
  ok('the ball rides on the paddle until launched', serveG.balls[0].stuck && Math.abs(serveG.balls[0].x - 100) < 0.01);
  BR.step(serveG, 0.01, { x: 100, launch: true });
  ok('launching sends it up', serveG.phase === 'play' && serveG.balls[0].vy < 0);
  const edge = BR.create();
  edge.phase = 'play';
  edge.paddle.x = 180;
  edge.balls = [{ x: 180 + 30, y: edge.paddle.y - 12, vx: 0, vy: 200, r: 5 }];
  BR.step(edge, 0.02, { x: 180 });
  ok('hitting the end of the paddle sends the ball off at an angle', edge.balls[0].vy < 0 && edge.balls[0].vx > 100);
  const drop = BR.create();
  drop.phase = 'play';
  drop.balls = [{ x: 20, y: BR.H - 10, vx: 0, vy: 300, r: 5 }];
  drop.paddle.x = 300;
  BR.step(drop, 0.1, { x: 300 });
  ok('missing the ball costs a life and serves again', drop.lives === 2 && drop.phase === 'serve');
  drop.lives = 1;
  drop.phase = 'play';
  drop.balls = [{ x: 20, y: BR.H - 10, vx: 0, vy: 300, r: 5 }];
  BR.step(drop, 0.1, { x: 300 });
  ok('…and the last life ends the game', drop.phase === 'over');
  const rocket = BR.create();
  rocket.phase = 'play';
  const bricksBefore = rocket.bricks.length;
  rocket.balls = [{ x: 100, y: 400, vx: 0, vy: -4000, r: 5 }];
  BR.step(rocket, 0.1, { x: 100 });
  ok('even a very fast ball cannot pass through a brick', rocket.bricks.length === bricksBefore - 1 && rocket.balls[0].vy > 0);
  const split = BR.create();
  split.phase = 'play';
  split.balls = [{ x: 180, y: 300, vx: 50, vy: -200, r: 5 }];
  BR.applyPower(split, 'multi');
  ok('the three-ball power-up splits the ball', split.balls.length === 3);
  let clearedLevels = 0, problem = '';
  for (let L = 0; L < BR.LEVELS.length; L++) {
    let seed = L + 1;
    const g = BR.create({ level: L, rand: () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; } });
    for (let t = 0; t < 600 && g.phase !== 'cleared' && g.phase !== 'over'; t += 1 / 120) {
      const ball = g.balls.reduce((a, b) => (!a || b.y > a.y ? b : a), null);
      BR.step(g, 1 / 120, { x: ball ? ball.x + Math.sin(t * 1.7) * 20 : 180, launch: true });
      if (g.balls.some(b => !(b.x >= 0 && b.x <= BR.W) || Number.isNaN(b.y))) { problem = 'a ball left the field on level ' + (L + 1); break; }
    }
    if (g.phase === 'cleared') clearedLevels++;
    else if (!problem) problem = `level ${L + 1} not cleared (${BR.breakable(g)} left)`;
  }
  ok('an autopilot paddle can clear every level, and the ball never escapes', clearedLevels === BR.LEVELS.length, problem);

  console.log('\n-- block drop --');
  const BD = require(path.join(ROOT, 'public/blocks-engine.js'));
  const key = cells => cells.map(c => c.join(',')).sort().join(' ');
  ok('every piece has four squares in every turn', BD.TYPES.every(t => BD.ROTATIONS[t].every(st => st.length === 4)));
  ok('four turns bring a piece back to where it started', BD.TYPES.every(t => {
    const r = BD.ROTATIONS[t];
    return key(r[0].map(([x, y]) => [BD.SHAPES[t].size - 1 - y, x]).map(([x, y]) => [BD.SHAPES[t].size - 1 - y, x]).map(([x, y]) => [BD.SHAPES[t].size - 1 - y, x]).map(([x, y]) => [BD.SHAPES[t].size - 1 - y, x])) === key(r[0]);
  }));
  const bagG = BD.create({ rand: Math.random });
  const firstSeven = [bagG.piece.type, ...bagG.queue.slice(0, 6)];
  ok('pieces come from a bag of all seven', new Set(firstSeven).size === 7);
  const kick = BD.create();
  kick.piece = { type: 'I', rot: 1, x: -2, y: 5 };
  ok('a standing long piece fits against the left wall', BD.fits(kick, kick.piece));
  ok('…and still turns there (wall kick)', BD.rotate(kick, 1) && BD.cellsOf(kick.piece).every(([x]) => x >= 0));
  const clear = BD.create({ rand: () => 0 });
  for (let x = 0; x < 9; x++) for (const y of [18, 19, 20, 21]) clear.board[y][x] = 'Z';
  clear.piece = { type: 'I', rot: 1, x: 7, y: 0 };
  const dropped = BD.hardDrop(clear);
  ok('a hard drop scores 2 per row fallen', clear.score >= dropped * 2 && dropped > 10);
  ok('four rows at once clears them all', clear.lines === 4 && clear.board.slice(18).every(r => r.every(c => !c)));
  ok('…and scores the big bonus (800 x level, plus the perfect clear)', clear.score === dropped * 2 + 800 + 2000);
  const lockG = BD.create({ rand: () => 0.3 });
  const firstPiece = lockG.piece.type;
  for (let i = 0; i < 400 && lockG.piece.type === firstPiece && lockG.lines === 0; i++) BD.update(lockG, 0.05);
  ok('a piece that lands locks after a short delay and the next appears', lockG.board.some(r => r.some(Boolean)));
  const holdG = BD.create({ rand: () => 0.6 });
  const was = holdG.piece.type, nextUp = holdG.queue[0];
  BD.hold(holdG);
  ok('hold keeps the piece and brings out the next', holdG.hold === was && holdG.piece.type === nextUp);
  ok('…but only once per piece', BD.hold(holdG) === false);
  const top = BD.create({ rand: () => 0.1 });
  for (let y = 2; y < BD.ROWS; y++) for (let x = 0; x < BD.COLS; x++) if (x !== y % BD.COLS) top.board[y][x] = 'J';
  BD.hardDrop(top);
  for (let i = 0; i < 5 && !top.over; i++) BD.hardDrop(top);
  ok('filling up to the top ends the game', top.over);
  const rush = BD.create({ mode: 'rush' });
  for (let i = 0; i < 300 && !rush.over; i++) { BD.update(rush, 0.5); if (!rush.over && i % 3 === 0) BD.hardDrop(rush); }
  ok('the rush ends at two minutes (or a top-out)', rush.over && (rush.timeUp || rush.time < BD.RUSH_SECONDS));
  ok('pieces fall faster at higher levels', BD.fallSeconds(10) < BD.fallSeconds(1) / 5);
  let sane = 0;
  for (let n = 0; n < 40; n++) {
    const g = BD.create();
    for (let i = 0; i < 2000 && !g.over; i++) {
      const r = Math.random();
      if (r < 0.2) BD.move(g, -1); else if (r < 0.4) BD.move(g, 1); else if (r < 0.55) BD.rotate(g, 1);
      else if (r < 0.6) BD.rotate(g, -1); else if (r < 0.62) BD.hold(g); else if (r < 0.7) BD.hardDrop(g);
      BD.update(g, 0.05, { soft: r > 0.95 });
      if (!g.over && !BD.fits(g, g.piece)) break;
    }
    if (Number.isFinite(g.score) && (g.over || BD.fits(g, g.piece))) sane++;
  }
  ok('40 random games never leave a piece overlapping the stack', sane === 40);

  ok('snake speeds give you time to think (Normal is 150ms+ a step)', SN.interval(SN.create()) >= 150 && SN.interval(SN.create({ speed: 'chill' })) >= 200);
  const wallHit = BR.create();
  wallHit.phase = 'play';
  wallHit.balls = [{ x: BR.SIDE + 8, y: 400, vx: -300, vy: -10, r: 5 }];
  BR.step(wallHit, 0.05, { x: 180 });
  ok('brick breaker: the ball bounces off the side wall, not the screen edge', wallHit.balls[0].vx > 0 && wallHit.balls[0].x >= BR.SIDE + 5);
  BR.step(wallHit, 0.01, { x: -50 });
  ok('…and the paddle stays inside the walls', wallHit.paddle.x - wallHit.paddle.w / 2 >= BR.SIDE - 0.01);
  const nudge = BD.create({ rand: () => 0.5 });
  const y0 = nudge.piece.y;
  ok('block drop: pressing down moves the piece one row and scores 1', BD.softStep(nudge) && nudge.piece.y === y0 + 1 && nudge.score === 1);
  ok('…and holding down speeds it up without being instant', BD.SOFT_SECONDS >= 0.05 && BD.SOFT_SECONDS < BD.fallSeconds(1) / 5);

  console.log('\n-- tower defense --');
  const TD = require(path.join(ROOT, 'public/towers-engine.js'));
  const mapIds = Object.keys(TD.MAPS);
  ok('there are eighteen maps, every one 18 by 10', mapIds.length === 18 && mapIds.every(id => { const m = TD.parseMap(id); return m.cols === 18 && m.rows === 10 && m.tiles.length === 10; }));
  ok('the Campaign plays each map once, from Easy to Hard', TD.CAMPAIGN.length === 6 && new Set(TD.CAMPAIGN.map(c => c[0])).size === 6
    && TD.CAMPAIGN[0].join() === 'snail,easy' && TD.CAMPAIGN[5][1] === 'hard');
  let roadsOk = true, roadProblem = '';
  for (const id of mapIds) {
    const m = TD.parseMap(id);
    for (const r of m.routes) {
      // The line monsters walk never jumps, and every corner is rounded (no turn sharper than a few degrees per step).
      for (let i = 1; i < r.pts.length; i++) if (Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]) > 18) { roadsOk = false; roadProblem = id + ' jumps'; }
      for (let i = 2; i < r.pts.length; i++) {
        const a1 = Math.atan2(r.pts[i - 1][1] - r.pts[i - 2][1], r.pts[i - 1][0] - r.pts[i - 2][0]), a2 = Math.atan2(r.pts[i][1] - r.pts[i - 1][1], r.pts[i][0] - r.pts[i - 1][0]);
        let turn = Math.abs(a2 - a1); if (turn > Math.PI) turn = 2 * Math.PI - turn;
        if (turn > 0.25) { roadsOk = false; roadProblem = `${id} has a sharp corner`; }
      }
      const end = r.pts[r.pts.length - 1];
      if (Math.floor(end[0]) !== m.end[0] && end[0] > 0 && end[0] < 18) { roadsOk = false; roadProblem = id + ' road ends somewhere else'; }
    }
  }
  ok('every map\'s roads are drawn on its picture, with rounded corners all the way to the castle', roadsOk, roadProblem);
  ok('Snail Shell Garden\'s road ends in the middle of the map', TD.parseMap('snail').end.join() === '5,6');
  ok('the long road has the most waves', TD.MAPS.snail.waves === 30 && TD.parseMap('snail').routes[0].total > Math.max(...mapIds.filter(id => id !== 'snail').map(id => TD.parseMap(id).routes[0].total)));
  ok('every map has raised ground or rooftops to build on', mapIds.every(id => /[\^P]/.test(TD.MAPS[id].ground.join(''))));
  ok('three campaigns of six levels, every map in exactly one, each from Easy to Hard',
    TD.CAMPAIGNS.length === 3 && TD.CAMPAIGNS.every(c => c.length === 6 && c[0][1] === 'easy' && c[5][1] === 'hard')
      && new Set(TD.CAMPAIGNS.flat().map(l => l[0])).size === 18 && TD.CAMPAIGNS.flat().every(l => mapIds.includes(l[0])) && TD.CAMPAIGN === TD.CAMPAIGNS[0]);
  ok('no new map takes the name of a retired leaderboard', ['meadow', 'lake', 'canyon', 'swamp', 'castle', 'volcano', 'all'].every(id => !mapIds.includes(id)));
  ok('every campaign fits under its leaderboard limit', TD.CAMPAIGNS.every(c => c.reduce((n, [id, lv]) => n + TD.maxScore(id, lv), 0) <= 1000000));
  {
    // Fishhook Harbor: a dock over the water can be built on, the water beside it can't.
    const g = TD.create({ map: 'harbor' });
    ok('a dock can be built on, and the water around it cannot', TD.tileAt(g, 5, 3) === 'D' && TD.canBuild(g, 5, 3) && TD.tileAt(g, 4, 3) === '~' && !TD.canBuild(g, 4, 3));
    const dock = TD.build(g, 'archer', 5, 3);
    ok('a tower on a dock reaches as far as one on the ground', !dock.high && TD.reach(dock) === TD.stats(dock).range);
  }
  {
    // Chimney Street: rooftops are high, and a footbridge over the road takes a tower.
    const g = TD.create({ map: 'town' });
    const roof = TD.build(g, 'archer', 3, 1);
    ok('a tower on a rooftop reaches farther', TD.tileAt(g, 3, 1) === 'P' && roof.high && TD.reach(roof) === TD.stats(roof).range + TD.HIGH_REACH);
    ok('a footbridge over the road can be built on, the road beside it cannot', TD.tileAt(g, 6, 5) === '#' && TD.canBuild(g, 6, 5) && !TD.canBuild(g, 6, 4));
    TD.build(g, 'archer', 6, 5);
    ok('and only once', !TD.canBuild(g, 6, 5));
  }
  {
    // Tunnel Mountain: nothing reaches a monster inside the tunnel, a bat included, and it's hit again once it's out.
    const g = TD.create({ map: 'mine' });
    const h = g.map.routes[0].hidden;
    ok('the road through the mountain has one tunnel', h.length === 1 && h[0][1] - h[0][0] > 3.5 && h[0][1] - h[0][0] < 4.5);
    // One of each tower on the ledges right above and below the tunnel.
    TD.setGold ? TD.setGold(g, 5000) : (g.gold = 5000);
    TD.build(g, 'archer', 7, 1); TD.build(g, 'cannon', 8, 1); TD.build(g, 'frost', 9, 3); TD.build(g, 'tesla', 8, 3);
    ok('the tunnel is as long as its four squares', Math.abs((h[0][1] - h[0][0]) - 4) < 0.2);
    g.wave = 1; g.phase = 'wave'; g.spawnQueue = ['slime']; g.spawnTimer = 99;
    const inside = TD.pointAt(g, (h[0][0] + h[0][1]) / 2);
    for (const type of ['slime', 'bat']) g.enemies.push({ id: 900 + g.enemies.length, type, hp: 500, maxHp: 500, d: (h[0][0] + h[0][1]) / 2, road: 0, face: 1, slowFor: 99, slow: 1, under: false, x: inside.x, y: inside.y });
    for (let i = 0; i < 40; i++) TD.step(g, 0.05);
    ok('nothing in the tunnel is hit or slowed by any of the four towers, flying or not', g.enemies.filter(e => e.id >= 900).length === 2 && g.enemies.filter(e => e.id >= 900).every(e => e.hp === 500 && e.under));
    // The squares can be listed in any order: the stretch inside is the same.
    const back = TD.MAPS.mine.tunnel.slice().reverse();
    const fresh = Object.assign({}, TD.MAPS.mine, { tunnel: back });
    TD.MAPS.mineBack = fresh;
    const hb = TD.parseMap('mineBack').routes[0].hidden;
    delete TD.MAPS.mineBack;
    ok('a tunnel listed back to front hides the same stretch', hb.length === 1 && Math.abs(hb[0][0] - h[0][0]) < 0.01 && Math.abs(hb[0][1] - h[0][1]) < 0.01);
  }
  {
    // Tall Timber Trail: the trees over the road are only looks.
    const g = TD.create({ map: 'forest' });
    ok('a road behind a tree is still in reach', g.map.covers.length > 0 && g.map.routes[0].hidden.length === 0 && g.map.routes[0].under.length === 0);
  }
  ok('scenery can\'t be built on', (() => { const g = TD.create({ map: 'loop' }); return !TD.canBuild(g, 0, 0) && !TD.canBuild(g, 5, 4) && TD.canBuild(g, 3, 0); })());
  {
    const g = TD.create({ map: 'loop' });
    const hi = TD.build(g, 'archer', 3, 0), lo = TD.build(g, 'archer', 0, 2);
    ok('a tower on raised ground reaches farther', hi.high && !lo.high && TD.reach(hi) === TD.stats(hi).range + TD.HIGH_REACH && TD.reach(lo) === TD.stats(lo).range);
  }
  {
    // Figure-Eight Fair: the first pass goes under the bridge. A tower right beside it can't hit anyone there.
    const g = TD.create({ map: 'fair' });
    const u = g.map.routes[0].under;
    ok('the fair\'s road goes under its bridge once', u.length === 1 && u[0][0] > 4 && u[0][1] < 8);
    TD.build(g, 'archer', 4, 4);
    g.wave = 1; g.phase = 'wave';
    g.enemies.push({ id: 999, type: 'slime', hp: 30, maxHp: 30, d: (u[0][0] + u[0][1]) / 2, road: 0, face: 1, slowFor: 0, slow: 0, under: false, x: 5.5, y: 5.5 });
    g.spawnQueue = ['slime'];
    g.spawnTimer = 99;
    TD.step(g, 1 / 60);
    ok('…so a monster under the bridge is safe for a moment', g.enemies[0].under && g.shots.length === 0 && g.enemies[0].hp === 30);
    const bat = { id: 998, type: 'bat', hp: 26, maxHp: 26, d: g.enemies[0].d, road: 0, face: 1, slowFor: 0, slow: 0, under: false, x: 5.5, y: 5.5 };
    g.enemies = [bat];
    TD.step(g, 1 / 60);
    ok('…but a bat flies over it', !bat.under && g.shots.length === 1);
  }
  {
    // Frosty Fork: each wave takes one way, shown before it starts, and it's random.
    let k = 7;
    const rand = () => ((k = (k * 1103515245 + 12345) % 2147483648) / 2147483648);
    const g = TD.create({ map: 'fork', rand });
    const seen = new Set();
    let same = true;
    for (let w = 0; w < 12; w++) {
      const shown = g.nextRoute;
      TD.startWave(g);
      if (g.waveRoute !== shown) same = false;
      seen.add(g.waveRoute);
      for (let i = 0; i < 300; i++) TD.step(g, 1 / 30);
      if (new Set(g.enemies.map(e => e.road)).size > 1) same = false;
      g.enemies = []; g.spawnQueue = []; g.phase = 'build';
    }
    ok('on Frosty Fork each wave takes the way it was shown, the whole wave together, and both ways come up', same && seen.size === 2);
    const sides = g.map.routes.map(r => r.side);
    ok('…and each way has its own part between the split and the join', sides.every(sd => sd && sd[0] > 3 && sd[1] > sd[0] + 8));
  }
  {
    // A side that rushes: monsters there walk faster, and it changes during the game.
    const g = TD.create({ map: 'lava', rand: Math.random });
    TD.startWave(g);
    const rushes = new Set();
    for (let i = 0; i < 30 * 120; i++) { TD.step(g, 1 / 30); rushes.add(g.rush); g.lives = 20; g.spawnQueue.length || (g.spawnQueue = ['slime']); }
    ok('on Lava Run the rushing side changes during a game', rushes.has(0) && rushes.has(1));
    g.rush = 0; g.rushClock = 99;
    const e = { id: 1, type: 'slime', hp: 999, maxHp: 999, d: 1, road: 0, face: 1, slowFor: 0, slow: 0, x: 0, y: 0 };
    const e2 = { ...e, id: 2, road: 1 };
    g.enemies = [e, e2]; g.spawnQueue = []; g.towers = [];
    TD.step(g, 0.5);
    ok('…and monsters on the rushing side walk faster', Math.abs((e.d - 1) - 0.5 * TD.RUSH) < 1e-6 && Math.abs((e2.d - 1) - 0.5) < 1e-6 && e.rush && !e2.rush);
  }
  {
    const easy = TD.create({ map: 'creek', level: 'easy' }), hard = TD.create({ map: 'creek', level: 'hard' });
    ok('Easy gives more lives and gold than Hard', easy.lives === 30 && hard.lives === 15 && easy.gold > hard.gold);
    ok('the most a map can give is under its board\'s limit (250,000), and the Campaign under 1,000,000',
      mapIds.every(id => TD.maxScore(id, 'hard') <= 250000) && TD.CAMPAIGN.reduce((n, [id, lv]) => n + TD.maxScore(id, lv), 0) <= 1000000);
  }
  const tg = TD.create({ map: 'snail' });
  for (let i = 0; i < 30 * 60; i++) TD.step(tg, 1 / 30);
  ok('the first wave waits until you build something', tg.wave === 0 && tg.countdown == null);
  TD.build(tg, 'archer', 4, 2);
  ok('…then its clock starts', tg.countdown === TD.FIRST_BREAK);
  for (let i = 0; i < 30 * TD.FIRST_BREAK + 2; i++) TD.step(tg, 1 / 30);
  ok('…and wave 1 comes by itself when the clock runs out', tg.wave === 1 && tg.phase === 'wave');
  ok('a wave can\'t be called while it\'s still marching out', TD.canCall(tg) === false && TD.startWave(tg) === false);
  for (let i = 0; i < 30 * 120 && tg.phase === 'wave'; i++) { if (tg.enemies[0]) tg.enemies[0].hp = 0; TD.step(tg, 1 / 30); }
  ok('after a wave is cleared there\'s a break with a clock', tg.phase === 'build' && tg.countdown > TD.BREAK - 1);
  const fullBonus = TD.earlyBonus(tg);
  for (let i = 0; i < 30 * (TD.BREAK - 3); i++) TD.step(tg, 1 / 30);
  ok('calling the next wave early pays more the earlier you call', fullBonus > TD.earlyBonus(tg) && TD.earlyBonus(tg) > 0);
  const goldBefore = tg.gold, bonusNow = TD.earlyBonus(tg);
  ok('…and calling it starts it right away with the bonus', TD.startWave(tg) && tg.wave === 2 && tg.gold === goldBefore + bonusNow);
  const auto = TD.create({ map: 'creek' });
  TD.armFirstWave(auto);
  for (let i = 0; i < 30 * 400 && auto.phase !== 'lost'; i++) TD.step(auto, 1 / 30);
  ok('with no towers at all, the waves keep coming until the castle falls', auto.phase === 'lost' && auto.wave >= 2);
  // A decent player (the same simple bot on every map) should win every map on Medium.
  const coverage = (g, x, y) => g.map.squares.reduce((n, p) => n + p.filter(([px, py]) => Math.hypot(px - x, py - y) <= 2.4 + (TD.isHigh(g, x, y) ? TD.HIGH_REACH : 0)).length, 0);
  const results = mapIds.map(id => {
    let k0 = 11;
    const g = TD.create({ map: id, level: 'medium', rand: () => ((k0 = (k0 * 1103515245 + 12345) % 2147483648) / 2147483648) });
    const plan = ['archer', 'archer', 'frost', 'cannon', 'archer', 'tesla', 'cannon', 'frost', 'tesla'];
    const spots = [];
    for (let y = 0; y < g.map.rows; y++) for (let x = 0; x < g.map.cols; x++) if (TD.canBuild(g, x, y)) spots.push({ x, y, c: coverage(g, x, y) });
    spots.sort((a, b) => b.c - a.c);
    let k = 0;
    for (let i = 0; i < 30 * 5000 && g.phase !== 'won' && g.phase !== 'lost'; i++) {
      if (i % 30 === 0) for (let guard = 0; guard < 20; guard++) {
        if (g.towers.length >= 6) {
          const up = g.towers.filter(t => TD.upgradeCost(t) != null).sort((a, b) => TD.upgradeCost(a) - TD.upgradeCost(b))[0];
          if (up && g.gold >= TD.upgradeCost(up) && (g.towers.length >= 10 || k % 2)) { TD.upgrade(g, up.id); continue; }
        }
        const type = plan[k % plan.length], spot = spots.find(p => TD.canBuild(g, p.x, p.y));
        if (!spot || g.gold < TD.TOWERS[type].levels[0].cost) break;
        TD.build(g, type, spot.x, spot.y); k++;
      }
      TD.step(g, 1 / 30);
    }
    return id + ':' + g.phase;
  });
  ok('a sensible player can win every map on Medium', results.every(r => r.endsWith(':won')), results.join(' '));

  console.log('\n-- tower defense: the eight newer towers --');
  {
    // Wiggle Creek Meadow with a wave that never ends, monsters that stand still where they're put, and gold for anything.
    const arena = () => { const g = TD.create({ map: 'creek' }); g.gold = 99999; g.wave = 1; g.phase = 'wave'; g.spawnQueue = ['slime']; g.spawnTimer = 99999; return g; };
    const put = (g, type, d, hp = 500) => { const p = TD.pointAt(g, d); const e = { id: 900 + g.enemies.length, type, hp, maxHp: hp, d, road: 0, face: 1, slowFor: 99999, slow: 1, under: false, x: p.x, y: p.y }; g.enemies.push(e); return e; };
    const run = (g, seconds, each) => { for (let i = 0; i < Math.round(seconds * 40); i++) { TD.step(g, 1 / 40); if (each) each(g); } };
    const first = ['archer', 'cannon', 'frost', 'tesla'];
    ok('twelve towers, the first four first, each with three levels and a price', Object.keys(TD.TOWERS).length === 12 && Object.keys(TD.TOWERS).slice(0, 4).join() === first.join()
      && Object.values(TD.TOWERS).every(t => t.levels.length === 3 && t.levels.every(l => l.cost > 0) && t.label && t.emoji && t.blurb));
    // The Tesla's speed went up at levels 2 and 3 on 2026-12-19, so each upgrade shows on its card as faster.
    ok('the first four towers have the numbers they were given', JSON.stringify(first.map(t => TD.TOWERS[t].levels)) ===
      '[[{"cost":50,"range":2.6,"damage":9,"rate":1.6},{"cost":60,"range":2.9,"damage":15,"rate":1.8},{"cost":110,"range":3.2,"damage":26,"rate":2.1}],'
      + '[{"cost":80,"range":2.3,"damage":24,"rate":0.6,"splash":0.9},{"cost":90,"range":2.5,"damage":40,"rate":0.65,"splash":1},{"cost":160,"range":2.7,"damage":72,"rate":0.7,"splash":1.15}],'
      + '[{"cost":65,"range":2.2,"damage":3,"rate":1,"slow":0.4},{"cost":70,"range":2.4,"damage":5,"rate":1,"slow":0.5},{"cost":120,"range":2.7,"damage":8,"rate":1,"slow":0.6}],'
      + '[{"cost":120,"range":2.4,"damage":20,"rate":0.9,"chain":3},{"cost":120,"range":2.6,"damage":32,"rate":1,"chain":4},{"cost":200,"range":2.8,"damage":50,"rate":1.2,"chain":5}]]');

    // Sniper: one big hit on the monster with the most health, a long way off, flying or not.
    {
      const g = arena(), s = TD.TOWERS.sniper.levels[0];
      TD.build(g, 'sniper', 2, 1);
      const weak = put(g, 'slime', 2, 100), strong = put(g, 'knight', 5.5, 500);
      TD.step(g, 0.05);
      ok('the Sniper hits the monster with the most health, armor and all', strong.hp === 500 - (s.damage - TD.ENEMIES.knight.armor) && weak.hp === 100, `${strong.hp} ${weak.hp}`);
      run(g, 1);
      ok('…and is slow to reload', strong.hp === 500 - (s.damage - TD.ENEMIES.knight.armor) && weak.hp === 100);
      const g2 = arena();
      TD.build(g2, 'sniper', 2, 1);
      const bat = put(g2, 'bat', 5.5, 300), far = put(g2, 'slime', 12, 300);
      TD.step(g2, 0.05);
      ok('…hits a flying monster, and nothing past its reach', bat.hp === 300 - s.damage && far.hp === 300);
    }
    // Poison: one monster at a time, and the poison goes on after the monster is out of reach.
    {
      const g = arena(), s = TD.TOWERS.poison.levels[0];
      const t = TD.build(g, 'poison', 2, 1);
      const a = put(g, 'knight', 2, 5000), b = put(g, 'bat', 2.6, 5000);
      run(g, 0.5);
      ok('Poison poisons one monster with a shot', (a.poisonFor > 0) !== (b.poisonFor > 0));
      run(g, 1.2);
      ok('…then one that isn\'t poisoned yet, a flying one too', a.poisonFor > 0 && b.poisonFor > 0 && a.poison === s.poison);
      TD.sell(g, t.id);
      const before = a.hp, left = a.poisonFor;
      run(g, 1);
      ok('…and the poison keeps hurting after the tower can\'t reach, armor or not', Math.abs((before - a.hp) - s.poison * Math.min(1, left)) < 0.01, String(before - a.hp));
      run(g, s.lasts + 1);
      const after = a.hp;
      run(g, 1);
      ok('…until it wears off', a.poisonFor === 0 && a.hp === after);
      const g2 = arena();
      TD.build(g2, 'poison', 2, 1); TD.build(g2, 'poison', 1, 1); TD.build(g2, 'poison', 1, 3);
      const one = put(g2, 'slime', 2, 100000);
      run(g2, 3);
      const h = one.hp;
      run(g2, 1);
      ok('three Poison towers on one monster poison it no harder than one (their shots still land)', one.poison === s.poison && h - one.hp < s.poison + 3 * 1.2 * s.damage + 0.01, String(h - one.hp));
      const g3 = arena();
      const killer = TD.build(g3, 'poison', 2, 1);
      put(g3, 'slime', 2, 20);
      const gold = g3.gold;
      run(g3, 4);
      ok('a monster the poison finishes pays its gold and counts for that tower', g3.enemies.length === 0 && g3.gold === gold + TD.ENEMIES.slime.reward && killer.kills === 1 && g3.kills === 1);
    }
    // Flame: everything walking near it burns, all the time; armor takes a share; flying monsters don't burn.
    {
      const g = arena(), s = TD.TOWERS.flame.levels[0];
      TD.build(g, 'flame', 2, 1);
      const slime = put(g, 'slime', 2.4, 5000), slime2 = put(g, 'slime', 3, 5000), knight = put(g, 'knight', 2.7, 5000), bat = put(g, 'bat', 2.5, 5000), far = put(g, 'slime', 6, 5000);
      run(g, 2);
      ok('the Flame burns every walking monster near it', Math.abs((5000 - slime.hp) - s.burn * 2) < 0.01 && Math.abs((5000 - slime2.hp) - s.burn * 2) < 0.01, String(5000 - slime.hp));
      ok('…a knight\'s armor takes some of it', 5000 - knight.hp < s.burn * 2 && 5000 - knight.hp >= s.burn * 2 * 0.25);
      ok('…and it can\'t hit a flying monster, or one out of reach', bat.hp === 5000 && far.hp === 5000);
    }
    // Rocket: far away only, a blast, never a flying monster.
    {
      const g = arena(), s = TD.TOWERS.rocket.levels[0];
      const t = TD.build(g, 'rocket', 2, 4);
      // The road's first stretch runs along row 2, and then comes down column 3, right beside the tower.
      const c = { x: 2.5, y: 4.5 };
      const close = put(g, 'slime', 6.2, 500);
      const farA = put(g, 'slime', 1.2, 500), farB = put(g, 'slime', 1.9, 500), bat = put(g, 'bat', 1.5, 500);
      const dist = e => Math.hypot(e.x - c.x, e.y - c.y);
      close.d = [...Array(200)].map((_, i) => i * 0.1).find(d => { const p = TD.pointAt(g, d); return Math.hypot(p.x - c.x, p.y - c.y) < s.near - 0.2; });
      Object.assign(close, TD.pointAt(g, close.d));
      run(g, 2.5);
      ok('the Rocket\'s blast hits a group far across the map', dist(farA) > s.near && dist(farA) <= TD.reach(t) && farA.hp < 500 && farB.hp < 500, `${farA.hp} ${farB.hp}`);
      ok('…but nothing close to it, and no flying monster', dist(close) < s.near && close.hp === 500 && bat.hp === 500);
      const g2 = arena();
      TD.build(g2, 'rocket', 2, 4);
      const only = put(g2, 'slime', close.d, 500);
      run(g2, 5);
      ok('a Rocket with only a close monster in sight never fires', only.hp === 500 && g2.shots.length === 0);
    }
    // Gold Mine: pays when a wave is cleared, and reaches nothing.
    {
      const g = arena();
      const m = TD.build(g, 'goldmine', 0, 8), m2 = TD.build(g, 'goldmine', 7, 0);
      put(g, 'slime', 2, 500);
      run(g, 2);
      ok('a Gold Mine doesn\'t shoot and has no reach, on higher ground too', g.enemies[0].hp === 500 && TD.reach(m) === 0 && m2.high && TD.reach(m2) === 0);
      g.enemies = []; g.spawnQueue = [];
      const gold = g.gold;
      TD.step(g, 0.05);
      const pays = TD.TOWERS.goldmine.levels[0].pays;
      ok('each Gold Mine pays when the wave is cleared', g.gold === gold + (20 + g.wave * 3) + pays * 2 && g.events.includes('mines:' + pays * 2), String(g.gold - gold));
      {
        // Calling the next wave while monsters are still on the road pays the mines for the wave cut short.
        const g2 = arena();
        TD.build(g2, 'goldmine', 0, 8);
        put(g2, 'slime', 2, 500);
        g2.phase = 'wave'; g2.wave = Math.max(1, g2.wave); g2.spawnQueue = [];
        const before = g2.gold, early = TD.earlyBonus(g2);
        g2.events = [];
        const called = TD.startWave(g2);
        ok('a Gold Mine pays for a wave that is cut short by calling the next one', called && g2.gold === before + early + pays && g2.events.includes('mines:' + pays), `${g2.gold - before} of ${early + pays}`);
      }
      TD.upgrade(g, m.id);
      TD.startWave(g); g.spawnQueue = []; g.enemies = [];
      const gold2 = g.gold;
      TD.step(g, 0.05);
      ok('…and more once it\'s upgraded', g.gold === gold2 + (20 + g.wave * 3) + pays + TD.TOWERS.goldmine.levels[1].pays);
      const price = TD.TOWERS.goldmine.levels[0].cost;
      ok('a Gold Mine takes at least six waves to earn back what it cost', price / pays >= 6 && price / pays <= 9);
    }
    // Rally Flag: the towers near it shoot faster; two flags don't add up.
    {
      const shots = flags => {
        const g = arena();
        const a = TD.build(g, 'archer', 2, 1);
        for (const [x, y, ups] of flags) { const f = TD.build(g, 'flag', x, y); for (let i = 0; i < ups; i++) TD.upgrade(g, f.id); }
        put(g, 'slime', 2, 1e9);
        let n = 0;
        run(g, 20, g => { n += g.events.filter(e => e === 'arrow').length; });
        return { n, boost: a.boost, g };
      };
      const plain = shots([]), one = shots([[1, 1, 0]]), two = shots([[1, 1, 0], [2, 0, 0]]), better = shots([[1, 1, 0], [2, 0, 1]]), away = shots([[9, 9, 0]]);
      const b = TD.TOWERS.flag.levels;
      ok('a tower near a Rally Flag shoots faster', plain.boost === 0 && one.boost === b[0].boost && Math.abs(one.n / plain.n - (1 + b[0].boost)) < 0.05, `${plain.n} ${one.n}`);
      ok('two Rally Flags over one tower count as one, the better one', two.boost === b[0].boost && two.n === one.n && better.boost === b[1].boost);
      ok('a Rally Flag far away does nothing', away.boost === 0 && away.n === plain.n);
      ok('a Rally Flag doesn\'t shoot, and gives nothing to another flag or a Gold Mine', two.g.towers.filter(t => t.type === 'flag').every(t => t.boost === 0 && t.kills === 0)
        && (() => { const g = arena(); const m = TD.build(g, 'goldmine', 2, 1); TD.build(g, 'flag', 1, 1); TD.step(g, 0.05); return m.boost === 0; })());
      const burn = n => { const g = arena(); TD.build(g, 'flame', 2, 1); if (n) TD.build(g, 'flag', 1, 1); const e = put(g, 'slime', 2.4, 5000); run(g, 2); return 5000 - e.hp; };
      ok('…and it makes a Flame burn harder', Math.abs(burn(1) / burn(0) - (1 + b[0].boost)) < 0.001);
    }
    // Net: pulls a flying monster down for good, so every tower can hit it.
    {
      const g = arena();
      TD.build(g, 'cannon', 2, 1);
      const bat = put(g, 'bat', 2, 5000), slime = put(g, 'slime', 30, 500);
      run(g, 3);
      ok('a Cannon can\'t hit a flying monster', bat.hp === 5000 && TD.flies(bat));
      const net = TD.build(g, 'net', 1, 1);
      run(g, 3);
      ok('a Net pulls it down to the road, and then the Cannon can', bat.grounded === true && !TD.flies(bat) && bat.hp < 5000);
      TD.sell(g, net.id);
      run(g, 30);
      ok('…and it stays down', bat.grounded === true && slime.hp === 500);
      const g2 = arena();
      const n2 = TD.build(g2, 'net', 1, 1);
      put(g2, 'slime', 2, 500);
      run(g2, 3);
      ok('a Net leaves walking monsters alone', g2.enemies[0].hp === 500 && !g2.enemies[0].grounded && n2.kills === 0);
      // A pulled-down monster walks, slower than it flew.
      const g3 = arena();
      TD.build(g3, 'net', 1, 1);
      const down = put(g3, 'bat', 2, 5000), up = put(g3, 'bat', 30, 5000);
      down.slow = 0; down.slowFor = 0; up.slow = 0; up.slowFor = 0;
      const d0 = down.d, u0 = up.d;
      run(g3, 2);
      ok('a monster in a net walks slower than it flew', down.grounded && !up.grounded && (down.d - d0) < (up.d - u0) * 0.75);
    }
    // A bat netted while it's over a bridge lands on the bridge; one netted before it walks under like the rest.
    {
      const fair = () => { const g = TD.create({ map: 'fair' }); g.gold = 99999; g.wave = 1; g.phase = 'wave'; g.spawnQueue = ['slime']; g.spawnTimer = 99999; return g; };
      const g = fair(), span = g.map.routes[0].under[0], mid = (span[0] + span[1]) / 2;
      const at = TD.pointAt(g, mid);
      const spot = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]].map(([dx, dy]) => [Math.floor(at.x) + dx, Math.floor(at.y) + dy]).find(([x, y]) => TD.canBuild(g, x, y));
      TD.build(g, 'net', spot[0], spot[1]);
      TD.build(g, 'archer', ...[[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]].map(([dx, dy]) => [Math.floor(at.x) + dx, Math.floor(at.y) + dy]).find(([x, y]) => TD.canBuild(g, x, y)));
      const bat = { id: 950, type: 'bat', hp: 5000, maxHp: 5000, d: mid, road: 0, face: 1, slowFor: 99999, slow: 1, under: false, x: at.x, y: at.y };
      const walker = { ...bat, id: 951, type: 'slime' };
      g.enemies.push(bat, walker);
      run(g, 4);
      ok('a bat netted over a bridge lands on top of it, where towers still hit it', bat.grounded && bat.over === true && bat.under === false && bat.hp < 5000, `${bat.over} ${bat.under} ${bat.hp}`);
      ok('…while a walking monster under the same bridge is safe', walker.under === true && walker.hp === 5000);
      // Once it's off the bridge it's an ordinary walking monster again.
      bat.slow = 0; bat.slowFor = 0;
      run(g, 3);
      ok('…and it is an ordinary walking monster once it is off the bridge', bat.d > span[1] && bat.over === false && bat.under === false);
      const g2 = fair();
      const early = { ...bat, id: 952, hp: 5000, grounded: true, over: false, slow: 0, slowFor: 0, d: span[0] - 0.3 };
      Object.assign(early, TD.pointAt(g2, early.d));
      g2.enemies.push(early);
      let hid = false;
      run(g2, 1.2, () => { if (early.under) hid = true; });
      ok('a bat netted before the bridge walks under it like the rest', hid);
    }
    // A rocket's blast leaves alone what is too close to its own tower.
    {
      const g = arena(), s = TD.TOWERS.rocket.levels[0];
      TD.build(g, 'rocket', 2, 4);
      const c = { x: 2.5, y: 4.5 };
      // Two monsters side by side on the road down column 3: one just outside the ring, one just inside it.
      // (Past the tower, where the road is still going straight down.)
      const ds = [...Array(400)].map((_, i) => i * 0.05).map(d => [d, TD.pointAt(g, d)]).filter(([, p]) => Math.abs(p.x - 3.5) < 0.01 && p.y > c.y).map(([d, p]) => [d, Math.hypot(p.x - c.x, p.y - c.y)]);
      const inD = ds.find(([, far]) => far >= s.near - 0.2 && far <= s.near - 0.05)[0];
      const outD = ds.find(([, far]) => far >= s.near + 0.05 && far <= s.near + 0.2)[0];
      const outside = put(g, 'slime', outD, 500), inside = put(g, 'slime', inD, 500);
      const gap = Math.hypot(outside.x - inside.x, outside.y - inside.y);
      run(g, 2.5);
      ok('a rocket\'s blast hits the monster it was aimed at', gap < s.splash && outside.hp < 500, `${gap} ${outside.hp}`);
      ok('…and leaves the one beside it that is too close to the Rocket', inside.hp === 500);
    }
    // A Rally Flag's help shows at once, before any wave is going.
    {
      const g = TD.create({ map: 'creek' });
      g.gold = 99999;
      const a = TD.build(g, 'archer', 2, 1), f = TD.build(g, 'flag', 1, 1);
      ok('a tower is marked as helped the moment a Rally Flag is built beside it', a.boost === TD.TOWERS.flag.levels[0].boost);
      TD.upgrade(g, f.id);
      ok('…the mark follows the flag\'s upgrade', a.boost === TD.TOWERS.flag.levels[1].boost);
      TD.sell(g, f.id);
      ok('…and goes when the flag is sold', a.boost === 0);
    }
    // Laser: stays on one monster and hurts more the longer it does.
    {
      const g = arena(), s = TD.TOWERS.laser.levels[0];
      const t = TD.build(g, 'laser', 2, 1);
      const e = put(g, 'bat', 2, 1e6);
      run(g, 1);
      const first = 1e6 - e.hp;
      run(g, TD.LASER_WARM);
      const mid = e.hp;
      run(g, 1);
      const later = mid - e.hp;
      ok('the Laser hurts more the longer it stays on one monster, a flying one too', first > s.beam && first < (s.beam + s.peak) / 2 && Math.abs(later - s.peak) < 0.01, `${first} ${later}`);
      const other = put(g, 'slime', 2.5, 1e6);
      run(g, 1);
      ok('…and stays on that one', other.hp === 1e6 && t.lock === e.id);
      e.hp = 0.001;
      run(g, 0.5);
      const start = 1e6 - other.hp;
      ok('…and starts over on the next', t.lock === other.id && start > 0 && start < s.peak * 0.5 * 0.6, String(start));
    }
    // The upgrade ring: every tower that reaches reaches farther at the next level.
    ok('every tower with a reach reaches farther after each upgrade', Object.keys(TD.TOWERS).every(type => type === 'goldmine' || [0, 1].every(l => TD.reachAt(type, l + 1, false) > TD.reachAt(type, l, false))));
    ok('higher ground adds to a level\'s reach', TD.reachAt('sniper', 1, true) === TD.TOWERS.sniper.levels[1].range + TD.HIGH_REACH);

    // With any one of the newer towers in a sensible player's mix, the same simple bot still wins six maps on Medium
    // (maps it wins with room to spare; on the tightest ones it only just wins with the first four).
    const cover = (g, type, x, y) => {
      const s = TD.TOWERS[type].levels[0], r = (s.range || 2.4) + (TD.isHigh(g, x, y) ? TD.HIGH_REACH : 0);
      return g.map.squares.reduce((n, p) => n + p.filter(([px, py]) => { const d = Math.hypot(px - x, py - y); return d <= r && d >= (s.near || 0); }).length, 0);
    };
    const play = (map, plan) => {
      let k0 = 11;
      const g = TD.create({ map, level: 'medium', rand: () => ((k0 = (k0 * 1103515245 + 12345) % 2147483648) / 2147483648) });
      const sorted = {};
      const spotFor = type => {
        if (!sorted[type]) {
          const all = [];
          for (let y = 0; y < g.map.rows; y++) for (let x = 0; x < g.map.cols; x++) if (TD.canBuild(g, x, y)) all.push({ x, y, c: cover(g, type === 'goldmine' || type === 'flag' ? 'archer' : type, x, y) });
          sorted[type] = all.sort((a, b) => (type === 'goldmine' ? a.c - b.c : b.c - a.c));
        }
        return sorted[type].find(p => TD.canBuild(g, p.x, p.y));
      };
      let k = 0;
      for (let i = 0; i < 15 * 5000 && g.phase !== 'won' && g.phase !== 'lost'; i++) {
        if (i % 15 === 0) for (let guard = 0; guard < 20; guard++) {
          if (g.towers.length >= 6) {
            const up = g.towers.filter(t => TD.upgradeCost(t) != null).sort((a, b) => TD.upgradeCost(a) - TD.upgradeCost(b))[0];
            if (up && g.gold >= TD.upgradeCost(up) && (g.towers.length >= 10 || k % 2)) { TD.upgrade(g, up.id); continue; }
          }
          const type = plan[k % plan.length], spot = spotFor(type);
          if (!spot || g.gold < TD.TOWERS[type].levels[0].cost) break;
          TD.build(g, type, spot.x, spot.y); k++;
        }
        TD.step(g, 1 / 15);
      }
      return g.phase;
    };
    const six = ['snail', 'creek', 'fair', 'lava', 'harbor', 'town'];
    const mixes = {
      sniper: ['archer', 'sniper', 'frost', 'cannon', 'sniper', 'tesla', 'cannon', 'frost', 'sniper'],
      poison: ['archer', 'poison', 'frost', 'cannon', 'poison', 'tesla', 'cannon', 'frost', 'poison'],
      flame: ['archer', 'flame', 'frost', 'cannon', 'flame', 'tesla', 'cannon', 'frost', 'flame'],
      rocket: ['archer', 'rocket', 'frost', 'cannon', 'rocket', 'tesla', 'cannon', 'frost', 'rocket'],
      laser: ['archer', 'laser', 'frost', 'cannon', 'laser', 'tesla', 'cannon', 'frost', 'laser'],
      goldmine: ['archer', 'goldmine', 'archer', 'frost', 'cannon', 'archer', 'tesla', 'cannon', 'frost', 'tesla'],
      flag: ['archer', 'archer', 'frost', 'cannon', 'flag', 'archer', 'tesla', 'cannon', 'frost', 'tesla'],
      net: ['archer', 'archer', 'frost', 'cannon', 'net', 'archer', 'tesla', 'cannon', 'frost', 'tesla']
    };
    const lost = [];
    for (const [name, plan] of Object.entries(mixes)) for (const map of six) if (play(map, plan) !== 'won') lost.push(`${name}:${map}`);
    ok('with any one of the newer towers in the mix, a sensible player still wins on Medium', lost.length === 0, lost.join(' '));
    const ground = six.map(map => play(map, ['cannon', 'rocket', 'cannon', 'flame']));
    const netted = six.map(map => play(map, ['cannon', 'rocket', 'net', 'cannon', 'flame', 'cannon', 'rocket', 'cannon', 'flame']));
    ok('towers that can\'t hit flying monsters lose to them, and win with a Net', ground.every(r => r === 'lost') && netted.filter(r => r === 'won').length >= 5, `${ground.join()} / ${netted.join()}`);
    const mines = six.map(map => play(map, ['goldmine']));
    ok('Gold Mines alone defend nothing', mines.every(r => r === 'lost'));
  }

  console.log('\n-- feedback limit --');
  {
    const { createBurstLimit } = require('../kit/burst-limit');
    let t = 0;
    const lim = createBurstLimit({ now: () => t });
    let okCount = 0;
    for (let k = 0; k < 31; k++) if (lim.take(['ip:a']).ok) okCount++;
    ok('30 feedback in 3 minutes go through, the 31st waits', okCount === 30);
    t += 2 * 60 * 1000;
    ok('still waiting after 2 minutes', !lim.take(['ip:a']).ok);
    t += 61 * 1000;
    ok('the wait is over after 3 minutes', lim.take(['ip:a']).ok);

    // Without a profile: 5 in a rolling hour.
    const L = require('../kit/burst-limit');
    t = 0;
    const guests = createBurstLimit({ now: () => t, max: L.GUEST_MAX, windowMs: L.GUEST_WINDOW_MS, waitMs: 0 });
    for (let k = 0; k < 5; k++) { guests.take(['ip:g']); t += 60 * 1000; }
    const sixth = guests.take(['ip:g']);
    ok('a 6th note in an hour without a profile waits until the oldest is an hour old', !sixth.ok && sixth.waitSeconds === 55 * 60, String(sixth.waitSeconds));
    t = 60 * 60 * 1000;
    ok('…then one more can go', guests.take(['ip:g']).ok && !guests.take(['ip:g']).ok);
    ok('the wait message says how long, in plain words', /Try again in 2 minutes/.test(L.guestWaitMessage(90)));
  }

  console.log('\n-- ARKS ID photos --');
  {
    const a = require('../arcade/arksid-photo');
    const base = 'https://id.example.com';
    ok('a photo from ARKS ID\'s own avatars folder is fetched', a.photoPath(base + '/avatars/u_abc123.webp?v=3', base) === '/avatars/u_abc123.webp?v=3');
    ok('…and so is a team picture', a.photoPath(base + '/avatars/teams/faithful.png', base) === '/avatars/teams/faithful.png');
    ok('anything on another site is not', a.photoPath('https://elsewhere.example.com/avatars/u_abc123.webp', base) === null);
    ok('…nor any other path on ARKS ID', [base + '/api/me', base + '/avatars/../api/me', base + '/avatars/u_abc.webp?v=1&x=2', 'not a url']
      .every(u => a.photoPath(u, base) === null));
    const id = a.photoAvatar('abcdefabcdef0001', base + '/avatars/u_abc123.webp?v=3', 'arks:cat:teal');
    ok('a photo avatar keeps the icon to fall back on', /^photo:abcdefabcdef0001:[0-9a-f]{8}:arks:cat:teal$/.test(id) && a.isPhotoAvatar(id), id);
    ok('…and changes with each new picture', id !== a.photoAvatar('abcdefabcdef0001', base + '/avatars/u_abc123.webp?v=4', 'arks:cat:teal'));
  }

  console.log('\n-- every page asks who\'s playing and draws photos --');
  {
    const fs = require('node:fs');
    const path = require('node:path');
    const dir = path.join(__dirname, '..', 'public');
    for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.html'))) {
      const html = fs.readFileSync(path.join(dir, f), 'utf8');
      if (!html.includes('src="avatars.js"')) continue;
      ok(`${f} draws ARKS ID photos (avatar-photo.js right after avatars.js)`, /<script src="avatars\.js"><\/script>\s*<script src="avatar-photo\.js"><\/script>/.test(html));
      if (f !== 'index.html' && f !== 'admin.html') {
        ok(`${f} runs the Who's playing? check (topbar.js and profile.js)`, html.includes('src="topbar.js"') && html.includes('src="profile.js"'));
      }
    }
  }

  // The browser scripts aren't run by the other tests, so at least make sure
  // each one parses: a stray line break inside a string once stopped a whole
  // admin script from loading, and nothing else noticed.
  console.log('\n-- browser scripts load --');
  const fs = require('node:fs');
  const vm = require('node:vm');
  for (const f of fs.readdirSync(path.join(ROOT, 'public')).filter(n => n.endsWith('.js')).sort()) {
    let error = '';
    try { new vm.Script(fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'), { filename: f }); } catch (e) { error = e.message; }
    ok(`public/${f} parses`, !error, error);
  }

  console.log('\n-- the home page\'s game order moves slowly --');
  {
    const GO = require(path.join(ROOT, 'arcade/game-order.js'));
    const DAY = GO.DAY;
    const now = Date.UTC(2026, 10, 2, 18);
    const play = (game, daysAgo, ms = 60000) => ({ game, started_at: now - daysAgo * DAY, active_ms: ms });
    // Ten plays of chess over the last ten days, then snake played once today.
    const tenChess = Array.from({ length: 10 }, (_, k) => play('chess', k + 0.5));
    const once = GO.playScores([...tenChess, play('snake', 0)], { now });
    ok('one play of a game does not jump past a game played 10 times', GO.dampedOrder(['chess', 'snake'], once).join() === 'chess,snake');
    ok('one play does not even jump past a game nobody has played', GO.dampedOrder(['dino', 'snake'], GO.playScores([play('snake', 0)], { now })).join() === 'dino,snake');
    const oldTen = Array.from({ length: 10 }, (_, k) => play('chess', 40 + k));
    ok('one play does not jump past ten plays from over a month ago either',
      GO.dampedOrder(['chess', 'snake'], GO.playScores([...oldTen, play('snake', 0)], { now })).join() === 'chess,snake');
    // Steady play: snake once a day from today on, chess's ten plays left behind.
    let passedOn = null;
    for (let day = 0; day <= 30 && passedOn === null; day++) {
      const visits = [...tenChess];
      for (let k = 0; k <= day; k++) visits.push({ game: 'snake', started_at: now + k * DAY, active_ms: 60000 });
      if (GO.dampedOrder(['chess', 'snake'], GO.playScores(visits, { now: now + day * DAY }))[0] === 'snake') passedOn = day;
    }
    ok('steady play moves a game up over time, but not in the first few days', passedOn !== null && passedOn >= 4 && passedOn <= 21, String(passedOn));
    const binge = GO.playScores(Array.from({ length: 10 }, () => play('dino', 0.1)), { now });
    ok('only three plays of one game count on one day', Math.abs(binge.get('dino') - 3) < 0.05, String(binge.get('dino')));
    ok('a visit shorter than 20 seconds is not a play', !GO.playScores([play('dino', 0, 5000)], { now }).has('dino'));
    ok('a play from two weeks ago counts half', Math.abs(GO.playScores([play('dino', 14)], { now }).get('dino') - 0.5) < 0.001);
    const close = new Map([['chess', 5], ['snake', 6]]);
    ok('games that are close keep the order they had, either way round',
      GO.dampedOrder(['chess', 'snake'], close).join() === 'chess,snake' && GO.dampedOrder(['snake', 'chess'], close).join() === 'snake,chess');
    ok('a game played far more climbs past several at once',
      GO.dampedOrder(['a', 'b', 'c', 'd'], new Map([['a', 2], ['b', 1], ['d', 12]])).join() === 'd,a,b,c');
    ok('the order the page sent is cleaned up, and missing games go on the end',
      GO.cleanPrevious(['snake', 'nope', 'snake', 3, 'chess'], ['chess', 'dino', 'snake']).join() === 'snake,chess,dino');
    ok('nothing usable from the page means no previous order', GO.cleanPrevious('snake', ['snake']) === null && GO.cleanPrevious(['x'], ['snake']) === null);
  }

  console.log('\n-- which build is running --');
  const { version } = require(path.join(ROOT, 'kit/version.js'));
  const pkgVersion = require(path.join(ROOT, 'package.json')).version;
  const sha = '0123456789abcdef0123456789abcdef01234567';
  const ci = version({ GIT_SHA: sha, BUILD_DATE: '2026-11-01T12:00:00Z' });
  ok('the version comes from package.json', ci.version === pkgVersion);
  ok('the commit is the first 7 characters', ci.commit === '0123456', ci.commit);
  ok('the full commit is kept for the link', ci.commitFull === sha);
  ok('the build date is passed through', ci.built === '2026-11-01T12:00:00Z');
  ok('the Node version is the running one', ci.node === process.versions.node);
  const local = version({});
  ok('a local build says dev', local.commit === 'dev' && local.commitFull === null && local.built === null, JSON.stringify(local));
  ok('the old default "dev" counts as a local build', version({ GIT_SHA: 'dev' }).commit === 'dev');
  ok('a nonsense date is dropped', version({ GIT_SHA: sha, BUILD_DATE: 'soon' }).built === null);
  ok('version() with no argument has every field',
    ['version', 'commit', 'commitFull', 'built', 'node'].every(k => k in version()));
  const feedbackApp = require(path.join(ROOT, 'arcade/feedback.js')).appVersion({ GIT_SHA: sha });
  ok('feedback still says the app, version and commit',
    feedbackApp.name === 'Arcade' && feedbackApp.version === pkgVersion && feedbackApp.commit === '0123456', JSON.stringify(feedbackApp));


  // A guest's hidden id on the daily boards (arcade/board-who.js), checked in its own
  // process so the helper opens the test database.
  {
    const out = require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'test/guest-id-check.js')],
      { env: { ...process.env, NODE_ENV: 'test' }, encoding: 'utf8' });
    for (const [label, passed] of JSON.parse(out.trim().split('\n').pop())) ok(label, passed);
  }
  console.log('\n-- a profile token only counts on its own device --');
  {
    // arcade/token-device.js takes a profile token off a request unless it names the sign-in this request's
    // cookie belongs to. Checked here with made-up requests; test/token-device.test.js sends real ones.
    const TD = require(path.join(ROOT, 'arcade/token-device.js'));
    // profiles.verify() reads a token with this file's parse(), so there is one answer to "is this a token".
    const verifySource = require('node:fs').readFileSync(path.join(ROOT, 'arcade/profiles.js'), 'utf8');
    ok('reading a token and checking its device share one parser', verifySource.includes("require('./token-device').parse(token)") && !/split\('\.'\)/.test(verifySource));
    const mine = 'ab'.repeat(12), other = 'cd'.repeat(12), sig = 'S'.repeat(43);
    const tok = key => `0123456789abcdef.${key}.${sig}`;
    const seatToken = 'f'.repeat(48);
    const req = (key, extra = {}) => ({ headers: { 'x-profile-token': tok(key), cookie: 'arcade_me=x' }, body: { token: tok(key), profileToken: tok(key), playerId: 'p1', deep: { list: [tok(key), 'hello', { again: tok(key) }] }, ...extra } });
    TD.use(null);
    const off = req(other);
    ok('without the sign-in service nothing is taken off a request', TD.strip(off) === 0 && off.headers['x-profile-token'] === tok(other) && off.body.token === tok(other));
    TD.use(() => mine);
    const own = req(mine);
    ok('a token that names this device\'s sign-in is left where it is, header and body', TD.strip(own) === 0 && own.headers['x-profile-token'] === tok(mine) &&
      own.body.token === tok(mine) && own.body.profileToken === tok(mine) && own.body.deep.list[2].again === tok(mine));
    const copied = req(other);
    ok('one that names another sign-in is taken off, wherever it sits', TD.strip(copied) === 5 && !('x-profile-token' in copied.headers) && !('token' in copied.body) &&
      !('profileToken' in copied.body) && copied.body.deep.list[0] === '' && !('again' in copied.body.deep.list[2]), JSON.stringify(copied));
    ok('…and the rest of the request stays', copied.body.playerId === 'p1' && copied.body.deep.list[1] === 'hello' && copied.headers.cookie === 'arcade_me=x');
    TD.use(() => null);
    const signedOut = req(mine);
    ok('with no sign-in cookie every profile token is taken off', TD.strip(signedOut) === 5 && !('token' in signedOut.body));
    const seat = { headers: {}, body: { playerId: 'p1', token: seatToken, name: 'a.b.c', word: `x.${mine}` } };
    ok('a seat\'s token and other text are never touched', TD.strip(seat) === 0 && seat.body.token === seatToken && seat.body.name === 'a.b.c' && seat.body.word === `x.${mine}`);
    let asked = 0;
    TD.use(() => { asked++; return mine; });
    TD.strip({ headers: {}, body: { name: 'Sam', score: 3 } });
    TD.strip(req(mine));
    ok('the sign-in is only looked up for a request that carries a token, and once', asked === 1);
    TD.use(() => { throw new Error('no database'); });
    const broken = req(mine);
    ok('if the sign-in can\'t be looked up, the token doesn\'t count', TD.strip(broken) === 5);
    let deep = { token: tok(other) };
    for (let i = 0; i < 20000; i++) deep = { in: deep };
    TD.use(() => mine);
    ok('a very deep body is walked without running out of stack', TD.strip({ headers: {}, body: deep }) === 1);
    ok('text that isn\'t a token has no sign-in key', [null, 7, '', 'a.b', `a.${mine}`, `a.${mine.toUpperCase()}.${sig}`, `a.${mine}.`, `.${mine}.${sig}`, `a.${mine}.${sig}.x`, 'x'.repeat(300)].every(v => TD.keyIn(v) === null) && TD.keyIn(tok(mine)) === mine);
    // Anything with three parts and a sign-in's key in the middle is taken for a token, whatever the other parts hold.
    const odd = [`a b.${other}.x`, `id/with+signs.${other}.${'s'.repeat(300)}`, `é.${other}.=`];
    ok('a token is known by its three parts and its key, whatever else it holds', odd.every(v => TD.keyIn(v) === other && TD.parse(v).key === other));
    const hidden = { headers: {}, body: { a: [[odd[0]]], b: { c: odd[1] }, d: odd[2] } };
    ok('…and every one of them is taken off a request it doesn\'t belong on', TD.strip(hidden) === 3 && hidden.body.a[0][0] === '' && !('c' in hidden.body.b) && !('d' in hidden.body));
    const said = [];
    TD.use(() => mine, (q, r, token) => { said.push(token); });
    TD.strip(req(mine), {}); TD.strip(req(other), {}); TD.strip({ headers: {}, body: {} }, {});
    ok('a request with this device\'s own token says so once, with the token, and no other request does', said.length === 1 && said[0] === tok(mine));
    TD.use(null);
    // The sign-in cookie's 15 days starting again, with the clock moved by hand (its own process and database).
    {
      const out = require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'test/cookie-renew-check.js')],
        { env: { ...process.env, NODE_ENV: 'test', RAMBLER_DB: 'test-renew.db' }, encoding: 'utf8' });
      for (const [label, passed, extra] of JSON.parse(out.trim().split('\n').pop())) ok(label, passed, extra || '');
    }
    TD.use(null);
  }
  // A clock that waits for the chart: a word ends the wait (scuffle/solo.js, rambler/marathon.js), in its own process.
  {
    const out = require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'test/clock-hold-check.js')],
      { env: { ...process.env, NODE_ENV: 'test', RAMBLER_DB: 'test-hold.db' }, encoding: 'utf8' });
    for (const [label, passed, extra] of JSON.parse(out.trim().split('\n').pop())) ok(label, passed, extra || '');
  }
  // Where Bucket Drop's jackpot stops growing (arcade/cab-jackpot.js), in its own process and database too.
  {
    const out = require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'test/jackpot-cap-check.js')],
      { env: { ...process.env, NODE_ENV: 'test', RAMBLER_DB: 'test-jackpot.db' }, encoding: 'utf8' });
    for (const [label, passed, extra] of JSON.parse(out.trim().split('\n').pop())) ok(label, passed, extra || '');
  }
  // Who was in 1st place until now, for every game that sends a trophy, in its own process and database too.
  {
    const out = require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'test/first-place-check.js')],
      { env: { ...process.env, NODE_ENV: 'test', RAMBLER_DB: 'test-first.db' }, encoding: 'utf8' });
    for (const [label, passed, extra] of JSON.parse(out.trim().split('\n').pop())) ok('1st place: ' + label, passed, extra || '');
  }
  // How long a ban lasts and how much is left, in words (arcade/removals.js), in its own process too.
  {
    const out = require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'test/ban-times-check.js')],
      { env: { ...process.env, NODE_ENV: 'test' }, encoding: 'utf8' });
    for (const [label, passed] of JSON.parse(out.trim().split('\n').pop())) ok('bans: ' + label, passed);
  }
  // Bans in every game's rooms, and at the door, in its own process and database too.
  {
    const out = require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'test/ban-rooms-check.js')],
      { env: { ...process.env, NODE_ENV: 'test', RAMBLER_DB: 'test-ban-rooms.db' }, encoding: 'utf8' });
    for (const [label, passed, extra] of JSON.parse(out.trim().split('\n').pop())) ok('bans: ' + label, passed, extra || '');
  }
  // Being away from a game, over minutes and hours, with a clock the test moves by hand (test/away-rules-check.js).
  {
    const out = require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'test/away-rules-check.js')],
      { env: { ...process.env, NODE_ENV: 'test', RAMBLER_DB: 'test-rules.db' }, encoding: 'utf8' });
    for (const [label, passed, extra] of JSON.parse(out.trim().split('\n').pop())) ok('away: ' + label, passed, extra || '');
  }
  // A script that says something with ArcadeKit runs only on pages that load it. (Without it the message is an error in
  // the log and nothing on the screen.) `typeof ArcadeKit` or a try around it is fine too.
  {
    const wrong = [];
    for (const page of fs.readdirSync(path.join(ROOT, 'public')).filter(f => f.endsWith('.html'))) {
      const loads = [...fs.readFileSync(path.join(ROOT, 'public', page), 'utf8').matchAll(/<script src="([\w-]+\.js)"/g)].map(m => m[1]);
      if (loads.includes('arcade-kit.js')) continue;
      for (const f of loads) {
        fs.readFileSync(path.join(ROOT, 'public', f), 'utf8').split('\n').forEach((line, i) => {
          if (/\bArcadeKit\./.test(line.replace(/\/\/.*$/, '')) && !/typeof ArcadeKit|try \{ ArcadeKit/.test(line)) wrong.push(`${page}: ${f}:${i + 1}`);
        });
      }
    }
    ok('no page uses ArcadeKit without loading it', wrong.length === 0, wrong.join(', '));
  }
  // The check CI runs on every commit of a pull request.
  for (const [label, passed] of require('./check-commits-check')) ok('commit check: ' + label, passed);
  // Every time people read is 24-hour time, like 14:05, never AM or PM.
  {
    const wrong = [];
    for (const dir of ['public', 'arcade']) {
      for (const f of fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map(String).filter(n => /\.(js|html)$/.test(n))) {
        fs.readFileSync(path.join(ROOT, dir, f), 'utf8').split('\n').forEach((line, i) => {
          if (/\d ?[AP]M\b|['"` ][AP]M['"`]/.test(line) || (/hour: ?'(numeric|2-digit)'/.test(line) && !line.includes("hourCycle: 'h23'"))) wrong.push(`${dir}/${f}:${i + 1}`);
        });
      }
    }
    ok('times are 24-hour, everywhere', wrong.length === 0, wrong.join(', '));
  }
  // Removals' screenshots store (arcade/removals.js): old rows, and telling the admins when it fills, in its own process too.
  {
    const out = require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'test/removal-store-check.js')],
      { env: { ...process.env, NODE_ENV: 'test' }, encoding: 'utf8' });
    for (const [label, passed] of JSON.parse(out.trim().split('\n').pop())) ok('removals: ' + label, passed);
  }
  // Paused games after going back a version and forward again (test/paused-versions-check.js).
  {
    const out = require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'test/paused-versions-check.js')],
      { env: { ...process.env, NODE_ENV: 'test' }, encoding: 'utf8' });
    for (const [label, passed] of JSON.parse(out.trim().split('\n').pop())) ok('paused games: ' + label, passed);
  }
  // The day's screenshot limit, over every way a removal can arrive (test/picture-limit-check.js).
  {
    const out = require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'test/picture-limit-check.js')],
      { env: { ...process.env, NODE_ENV: 'test' }, encoding: 'utf8' });
    for (const [label, passed] of JSON.parse(out.trim().split('\n').pop())) ok(label, passed);
  }
  console.log('\n-- the 3D ball games: a kept game is taken back --');
  // A bot plays Big Swing, ARKS Launcher and ARKS Train Station and has every kept moment taken back
  // (test/cab-keep-check.js, in its own process: it loads three.js).
  {
    // (what it writes to its error stream is noise from three.js while it passes, and is shown when it fails)
    const run = require('node:child_process').spawnSync(process.execPath, [path.join(ROOT, 'test/cab-keep-check.js')],
      { env: { ...process.env, NODE_ENV: 'test' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });
    let checks = null;
    try { checks = run.status === 0 ? JSON.parse(run.stdout.trim().split('\n').pop()) : null; } catch { checks = null; }
    if (!checks) { console.error(run.stderr || String(run.error || '')); ok('the 3D ball games: test/cab-keep-check.js ran to the end', false); }
    else for (const [label, passed] of checks) ok(label, passed);
  }
  console.log('\n-- tower defense: a level stopped partway --');
  {
    // The engine freezes a level to plain data and thaws it again (public/paused.js keeps the copy). A thawed
    // level is the level that was frozen, it plays on the same as the one that never stopped, and anything that
    // isn't a level in progress thaws to nothing.
    const T = require(path.join(ROOT, 'public/towers-engine.js'));
    const seeded = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const round = v => JSON.parse(JSON.stringify(v));
    const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
    const TYPES = ['archer', 'poison', 'archer', 'laser', 'net', 'cannon', 'frost', 'tesla', 'sniper', 'flame', 'rocket', 'goldmine', 'flag'];
    // A player who only looks at the game in front of them: builds the next kind of tower on the free square
    // nearest the road when there's gold for it, upgrades now and then, and calls a wave early sometimes.
    const spots = g => {
      const out = [];
      for (let y = 0; y < T.ROWS; y++) for (let x = 0; x < T.COLS; x++) if (T.canBuild(g, x, y)) {
        let near = 99;
        for (const sq of g.map.squares.flat()) near = Math.min(near, Math.abs(sq[0] - x) + Math.abs(sq[1] - y));
        out.push({ x, y, near });
      }
      return out.sort((p, q) => p.near - q.near || p.y - q.y || p.x - q.x);
    };
    const act = (g, tick) => {
      if (g.phase === 'won' || g.phase === 'lost') return;
      if (tick % 15 === 0) {
        const type = TYPES[g.towers.length % TYPES.length], spot = spots(g)[0];
        if (spot && g.gold >= T.TOWERS[type].levels[0].cost) T.build(g, type, spot.x, spot.y);
        const up = g.towers.find(t => T.upgradeCost(t) != null && g.gold >= T.upgradeCost(t) + 150);
        if (up) T.upgrade(g, up.id);
      }
      if (tick % 200 === 199 && T.canCall(g)) T.startWave(g);
    };
    const play = (g, from, n) => { for (let i = from; i < from + n; i++) { act(g, i); T.step(g, 1 / 30); } };
    let allSame = true, allOn = true, seen = { shots: 0, enemies: 0, build: 0, queue: 0, poison: 0, heat: 0, grounded: 0 }, why = '';
    for (const [map, level, stops] of [['snail', 'easy', [600, 1500, 3900, 4200, 'break']], ['fork', 'easy', [900, 1200, 2700]], ['lava', 'easy', [1200, 2100]], ['fair', 'easy', [2700, 4200]], ['mine', 'easy', [3000, 4500]]]) {
      for (let stop of stops) {
        const g = T.create({ map, level, rand: seeded(11) });
        // ('break' stops in the break after wave 3, between waves.)
        if (stop === 'break') { stop = 0; while (stop < 3000 && !(g.phase === 'build' && g.wave === 3)) { act(g, stop); T.step(g, 1 / 30); stop++; } } else play(g, 0, stop);
        if (g.phase === 'won' || g.phase === 'lost') { why += ` ${map}@${stop} ended`; allOn = false; continue; }
        const frozen = round(T.freeze(g));
        const t = T.thaw(frozen, { rand: seeded(77) });
        g.rand = seeded(77);
        // (Making a level asks for a random number or two, so both carry on from the same place.)
        if (t) t.rand = seeded(77);
        if (!t || !same(T.freeze(t), frozen)) { allSame = false; why += ` ${map}@${stop} thawed differently`; continue; }
        seen.shots += frozen.shots.length; seen.enemies += frozen.enemies.length; seen.queue += frozen.spawnQueue.length; seen.build += frozen.phase === 'build' ? 1 : 0;
        seen.poison += frozen.enemies.filter(e => e[13] > 0).length; seen.heat += frozen.towers.filter(x => x[8] > 0).length; seen.grounded += frozen.enemies.filter(e => e[9]).length;
        // (What a step works out for itself came back too: where each monster stands, what each tower cost, its flag.)
        const derived = x => JSON.stringify([x.towers.map(w => [w.spent, w.high, w.boost]), x.enemies.map(e => [e.x, e.y, !!e.inside])]);
        if (derived(t) !== derived(g)) { allSame = false; why += ` ${map}@${stop} derived`; }
        play(g, stop, 900); play(t, stop, 900);
        if (!same(T.freeze(t), T.freeze(g)) || t.phase !== g.phase || t.lives !== g.lives) { allSame = false; why += ` ${map}@${stop} played on differently`; }
        if (!(t.time > frozen.time)) { allSame = false; why += ` ${map}@${stop} stood still`; }
      }
    }
    ok('towers: a thawed level is the level that was frozen, and plays on the same as the one that never stopped', allSame && allOn, why);
    ok('towers: …with shots in the air, monsters on the road and still to come, poison, a warm laser, a netted bat, and a break between waves',
      Object.values(seen).every(n => n > 0), JSON.stringify(seen));

    const g = T.create({ map: 'snail', level: 'easy', rand: seeded(11) });
    play(g, 0, 2700);
    const fz = round(T.freeze(g));
    const not = d => T.thaw(d) === null;
    const put = (list, i, j, v) => list.map((row, n) => (n === i ? row.map((x, m) => (m === j ? v : x)) : row));
    ok('towers: the level used for the next checks is in the middle of a wave', fz.phase === 'wave' && fz.enemies.length > 0 && fz.towers.length > 3 && T.thaw(fz) !== null && fz.score > 0);
    ok('towers: what isn\'t a level thaws to nothing', [null, 'hello', [], {}, { ...fz, v: 2 }, { ...fz, map: 'constructor' }, { ...fz, map: ['snail'] }, { ...fz, level: '__proto__' },
      { ...fz, level: 'impossible' }, { ...fz, phase: 'won' }, { ...fz, phase: 'lost' }, { ...fz, wave: 99 }, { ...fz, wave: 1.5 }, { ...fz, lives: 0 }, { ...fz, lives: 999 },
      { ...fz, towers: 'many' }, { ...fz, enemies: null }, { ...fz, shots: {} }, { ...fz, spawnQueue: 'ogre' }, { ...fz, time: 1e300 }, { ...fz, countdown: 5 }, { ...fz, rush: 1 }, { ...fz, nextRoute: 1 }].every(not));
    ok('towers: a score the waves so far couldn\'t have given thaws to nothing', not({ ...fz, score: T.scoreBy('snail', 'easy', fz.wave, false) + 1 }) && not({ ...fz, score: T.maxScore('snail', 'easy') }) &&
      not({ ...fz, score: -5 }) && not({ ...fz, score: 12.5 }) && not({ ...fz, kills: 100000 }) && T.thaw({ ...fz, score: T.scoreBy('snail', 'easy', fz.wave, false) }) !== null);
    ok('towers: the ceiling at each wave is under the map\'s own, which the leaderboard holds scores to', (() => {
      for (const id of Object.keys(T.MAPS)) for (const lv of Object.keys(T.DIFFICULTY)) {
        const waves = T.MAPS[id].waves;
        for (let n = 0; n <= waves; n++) if (T.scoreBy(id, lv, n, true) >= T.maxScore(id, lv) || T.scoreBy(id, lv, n, false) > T.scoreBy(id, lv, n, true)) return false;
        if (T.maxScore(id, lv) > 250000) return false;
      }
      return true;
    })());
    ok('towers: a Campaign\'s score from the levels before is counted in, and only that much', T.thaw({ ...fz, score: fz.score + 4000 }, { carry: 4000 }) !== null &&
      not({ ...fz, score: fz.score + 4000 }) && T.thaw(fz, { carry: fz.score + 1 }) === null && T.thaw(fz, { carry: -1 }) === null && T.thaw(fz, { carry: 'lots' }) === null);
    ok('towers: more gold than the level has handed out thaws to nothing', not({ ...fz, gold: 1e6 }) && not({ ...fz, gold: -1 }) && not({ ...fz, gold: '500' }));
    ok('towers: towers that couldn\'t stand there thaw to nothing', not({ ...fz, towers: put(fz.towers, 0, 1, 'deathray') }) && not({ ...fz, towers: put(fz.towers, 0, 1, 'constructor') }) &&
      not({ ...fz, towers: put(fz.towers, 0, 4, 7) }) && not({ ...fz, towers: put(put(fz.towers, 0, 2, g.map.squares[0][3][0]), 0, 3, g.map.squares[0][3][1]) }) &&
      not({ ...fz, towers: put(put(fz.towers, 1, 2, fz.towers[0][2]), 1, 3, fz.towers[0][3]) }) && not({ ...fz, towers: put(fz.towers, 1, 0, fz.towers[0][0]) }) &&
      not({ ...fz, towers: put(fz.towers, 0, 2, 40) }) && not({ ...fz, towers: [...fz.towers, [1, 2, 3]] }) && not({ ...fz, towers: put(fz.towers, 0, 5, 900) }));
    ok('towers: monsters that couldn\'t be on the road thaw to nothing', not({ ...fz, enemies: put(fz.enemies, 0, 1, 'dragon') }) && not({ ...fz, enemies: put(fz.enemies, 0, 2, 1e9) }) &&
      not({ ...fz, enemies: put(fz.enemies, 0, 3, 1e9) }) && not({ ...fz, enemies: put(fz.enemies, 0, 2, 0) }) && not({ ...fz, enemies: put(fz.enemies, 0, 4, 9999) }) &&
      not({ ...fz, enemies: put(fz.enemies, 0, 5, 3) }) && not({ ...fz, enemies: put(fz.enemies, 0, 8, 5) }) && not({ ...fz, enemies: Array.from({ length: 5000 }, () => fz.enemies[0]) }) &&
      not({ ...fz, spawnQueue: ['ogre', 'ogre', 'ogre'] }) && not({ ...fz, spawnQueue: Array.from({ length: 500 }, () => 'slime') }) && not({ ...fz, phase: 'build', countdown: 3 }) && T.thaw({ ...fz, phase: 'build', countdown: 3, enemies: [], spawnQueue: [] }) !== null);
    ok('towers: a shot nothing could have fired thaws to nothing', not({ ...fz, shots: [['arrow', 1, 1, 1, 1, 1, 1, 1e6, 0, 0]] }) && not({ ...fz, shots: [['beam', 1, 1, 1, 1, 1, 1, 5, 0, 0]] }) &&
      not({ ...fz, shots: [['ball', 1, 1, 1, 1, 1, 1, 5, 1, 1, 40, 0]] }) && not({ ...fz, shots: [['arrow', 1, 1, 1e9, 1, 1, 1, 5, 0, 0]] }) && not({ ...fz, shots: [['arrow']] }) && not({ ...fz, shots: ['arrow'] }));
    const fresh = T.create({ map: 'fork', level: 'hard', rand: seeded(4) });
    T.build(fresh, 'archer', spots(fresh)[0].x, spots(fresh)[0].y);
    const early = round(T.freeze(fresh));
    ok('towers: a level with one tower and its first wave still counting down thaws too', (() => { const t = T.thaw(early); return !!t && t.wave === 0 && t.countdown === T.FIRST_BREAK && t.towers.length === 1 && same(T.freeze(t), early); })());
  }

  console.log('\n-- a paused game in Snake, Block Drop and Brick Breaker --');
  {
    // Each engine freezes a game to plain data and thaws it again (public/paused.js keeps the copy). A thawed
    // game is the game that was frozen, and anything that isn't one thaws to nothing.
    const SN = require(path.join(ROOT, 'public/snake-engine.js'));
    const BD = require(path.join(ROOT, 'public/blocks-engine.js'));
    const BR = require(path.join(ROOT, 'public/bricks-engine.js'));
    const seeded = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const round = v => JSON.parse(JSON.stringify(v));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    // Snake: frozen partway, then both the original and the thawed copy play the same turns.
    {
      const rand = seeded(5), g = SN.create({ cols: 24, rows: 24, mode: 'wrap', speed: 'fast', rand });
      const toward = game => { const h = game.snake[0], f = game.gold || game.food; return f.x > h.x ? 'right' : f.x < h.x ? 'left' : f.y > h.y ? 'down' : 'up'; };
      for (let i = 0; i < 400 && g.apples < 12; i++) { SN.turn(g, toward(g)); SN.step(g); }
      const frozen = round(SN.freeze(g)), t = SN.thaw(frozen, { cols: 24, rows: 24, rand: seeded(9) });
      g.rand = seeded(9);
      ok('snake: a thawed game is the game that was frozen', !!t && g.apples >= 10 && same(SN.freeze(t), frozen) && !t.over);
      for (let i = 0; i < 300; i++) { for (const game of [g, t]) { SN.turn(game, toward(game)); SN.step(game); } }
      ok('snake: …and plays on the same as the one that never stopped', same(SN.freeze(t), SN.freeze(g)) && t.score > frozen.score);
      const bad = [null, 'hello', [], {}, { ...frozen, v: 2 }, { ...frozen, cols: 20 }, { ...frozen, mode: 'constructor' }, { ...frozen, speed: '__proto__' },
        { ...frozen, dir: 'toString' }, { ...frozen, mode: ['wrap'] }, { ...frozen, speed: ['fast'] }, { ...frozen, dir: [frozen.dir] }, { ...frozen, score: frozen.score + 10 }, { ...frozen, apples: frozen.apples + 1 }, { ...frozen, golds: 99 },
        { ...frozen, snake: frozen.snake.slice(0, 2) }, { ...frozen, snake: frozen.snake.map(() => frozen.snake[0]) }, { ...frozen, snake: [[0, 0], [5, 5], [9, 9]] },
        { ...frozen, snake: frozen.snake.map(c => [c[0] + 1e6, c[1]]) }, { ...frozen, food: frozen.snake[0] }, { ...frozen, food: [1.5, 2] }, { ...frozen, food: null, gold: null },
        { ...frozen, gold: [0, 0, 9999] }, { ...frozen, queue: ['up', 'down', 'up', 'down'] }, { ...frozen, queue: ['sideways'] }, { ...frozen, grow: -1 }, { ...frozen, ticks: 1e300 }];
      ok('snake: what isn\'t a game thaws to nothing', bad.every(b => SN.thaw(b, { cols: 24, rows: 24 }) === null) && SN.thaw(frozen) === null);
    }

    // Block Drop: the same moves on the original and on the thawed copy.
    {
      const g = BD.create({ mode: 'marathon', rand: seeded(3) });
      const play = (game, rand, n) => {
        for (let i = 0; i < n && !game.over; i++) {
          const r = rand();
          if (r < 0.15) BD.move(game, -1); else if (r < 0.3) BD.move(game, 1); else if (r < 0.4) BD.rotate(game, 1); else if (r < 0.45) BD.hardDrop(game); else if (r < 0.47) BD.hold(game);
          if (!game.over) BD.update(game, 0.03, { soft: r > 0.8 });
        }
      };
      play(g, seeded(21), 250);
      const frozen = round(BD.freeze(g)), t = BD.thaw(frozen, { rand: seeded(8) });
      g.rand = seeded(8);
      ok('block drop: a thawed game is the game that was frozen', !!t && !g.over && g.score > 0 && same(BD.freeze(t), frozen));
      play(g, seeded(33), 60); play(t, seeded(33), 60);
      ok('block drop: …and plays on the same as the one that never stopped', same(BD.freeze(t), BD.freeze(g)));
      const full = frozen.board.slice(0, -1).concat('IIIIIIIIII');
      const bad = [null, 7, {}, { ...frozen, v: 0 }, { ...frozen, mode: 'hasOwnProperty' }, { ...frozen, board: frozen.board.slice(1) }, { ...frozen, board: frozen.board.map(r => r + '.') },
        { ...frozen, board: frozen.board.map(r => r.replace('.', 'Q')) }, { ...frozen, board: full }, { ...frozen, queue: 'IIQ' }, { ...frozen, queue: '' }, { ...frozen, bag: 'II' },
        { ...frozen, hold: 'W' }, { ...frozen, piece: ['I', 0, 500, 0] }, { ...frozen, piece: ['I', 9, 3, 0] }, { ...frozen, piece: [frozen.piece[0], frozen.piece[1], frozen.piece[2], 21] },
        { ...frozen, level: 40 }, { ...frozen, startLevel: 15 }, { ...frozen, score: 1e12 }, { ...frozen, score: 1.5 }, { ...frozen, tetrises: 1e6 }, { ...frozen, gravity: 1e9 },
        { ...frozen, lockTimer: -1 }, { ...frozen, time: 'soon' }, { ...frozen, mode: 'rush', time: BD.RUSH_SECONDS + 1 }, { ...frozen, canHold: 'yes' }];
      ok('block drop: what isn\'t a game thaws to nothing', bad.every(b => BD.thaw(b) === null));
      let never = true;
      for (let level = 2; level <= 3000; level++) if (!(BD.fallSeconds(level) <= BD.fallSeconds(level - 1)) || !(BD.fallSeconds(level) > 0)) never = false;
      ok('block drop: pieces never fall slower at a later level', never && BD.fallSeconds(100001) === 0.012);
    }

    // Brick Breaker: with a ball in the air, with one waiting on the paddle, and with power-ups going.
    {
      const follow = (game, n) => { for (let i = 0; i < n && game.phase !== 'over'; i++) { if (game.phase === 'cleared') BR.nextLevel(game); else BR.step(game, 1 / 120, { x: game.balls[0] ? game.balls[0].x + 3 : 180, launch: true }); } };
      const g = BR.create({ rand: seeded(4), level: 3 });
      ok('brick breaker: a ball waiting on the paddle thaws waiting', (() => { const t = BR.thaw(round(BR.freeze(g))); return !!t && t.phase === 'serve' && t.balls.length === 1 && t.balls[0].stuck; })());
      follow(g, 1500);
      BR.applyPower(g, 'multi'); BR.applyPower(g, 'fire'); BR.applyPower(g, 'wide');
      follow(g, 200);
      const frozen = round(BR.freeze(g)), t = BR.thaw(frozen, { rand: seeded(6) });
      g.rand = seeded(6);
      ok('brick breaker: a thawed game is the game that was frozen', !!t && g.phase === 'play' && g.score > 0 && g.balls.length > 1 && same(BR.freeze(t), frozen));
      follow(g, 2500); follow(t, 2500);
      ok('brick breaker: …and plays on the same as the one that never stopped', same(BR.freeze(t), BR.freeze(g)) && g.score > frozen.score);
      const ball = frozen.balls[0];
      const bad = [null, 'x', {}, { ...frozen, v: 3 }, { ...frozen, phase: 'cleared' }, { ...frozen, phase: 'over' }, { ...frozen, level: -1 }, { ...frozen, level: 1e9 }, { ...frozen, lives: 0 },
        { ...frozen, lives: 99 }, { ...frozen, score: 1e9 }, { ...frozen, cleared: frozen.level + 1 }, { ...frozen, paddle: [1e6, 64] }, { ...frozen, paddle: [180, 5000] },
        { ...frozen, bricks: frozen.bricks + '1' }, { ...frozen, bricks: frozen.bricks.replace(/[1-3]/g, '0') }, { ...frozen, bricks: frozen.bricks.replace(/[0-3]/, '9') },
        { ...frozen, bricks: frozen.bricks.replace(/[0-3]/, '#') }, { ...frozen, balls: [] }, { ...frozen, balls: [[ball[0], ball[1], 0, 0]] }, { ...frozen, balls: [[ball[0], ball[1], 300, 0]] },
        { ...frozen, balls: [[ball[0], ball[1], 1e6, -1e6]] }, { ...frozen, balls: [[-5000, 100, 200, -200]] }, { ...frozen, balls: Array.from({ length: 5000 }, () => ball) },
        { ...frozen, drops: [[10, 10, 'constructor']] }, { ...frozen, drops: [[10, 1e9, 'wide']] }, { ...frozen, effects: [1e6, 0, 0] }, { ...frozen, effects: 'none' }, { ...frozen, time: -1 }];
      ok('brick breaker: what isn\'t a game thaws to nothing', bad.every(b => BR.thaw(b) === null));
      // Every moment of real play thaws, Three balls included (a split ball can be going almost sideways).
      let moments = 0, refused = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const rand = seeded(seed * 97), game = BR.create({ rand, level: seed });
        for (let i = 0; i < 6000 && game.phase !== 'over'; i++) {
          if (game.phase === 'cleared') { BR.nextLevel(game); continue; }
          BR.step(game, 1 / 120, { x: game.balls[0] ? game.balls[0].x + (rand() - 0.5) * 40 : 180, launch: true });
          if (i % 400 === 399 && game.phase === 'play' && game.balls.length < 60) BR.applyPower(game, 'multi');
          if (game.phase !== 'serve' && game.phase !== 'play') continue;
          moments++;
          const f = round(BR.freeze(game)), back = BR.thaw(f);
          if (!back || !same(BR.freeze(back), f)) refused++;
        }
      }
      ok('brick breaker: every moment of a played game thaws', moments > 20000 && refused === 0, `${refused} of ${moments}`);
    }
  }

  console.log(`\n  ${pass} passed, ${fail} failed`);
  return { pass, fail };
}

module.exports = { run };
