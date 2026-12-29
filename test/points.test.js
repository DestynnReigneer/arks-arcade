'use strict';

// The Points chart (public/points.js): every chart is built here from the games' own numbers, the way the page
// builds it, and the few numbers the chart has to carry itself (TYPED) are checked against the games. If a game's
// scoring changes, these fail until the chart says the same thing.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const P = require(path.join(ROOT, 'public/points.js'));
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// A cabinet game's object, from its own file, without THREE or a page (the file only needs window.CAB at load).
function cabGame(file) {
  const CAB = { V3: function () {}, sound: { fx: {} }, games: [] };
  const sandbox = { window: { CAB }, Math, console };
  vm.runInNewContext(read(file), sandbox, { filename: file });
  return CAB.games[0];
}
// An object literal written in a file, read as data (for files that can't be required without side effects).
function literal(text, re) {
  const m = text.match(re);
  if (!m) return null;
  return vm.runInNewContext(`(${m[1]})`);
}

async function run({ base } = {}) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  const cell = (chart, label, col = 1) => {
    const row = chart.rows.find(r => Array.isArray(r) && r[0] === label);
    return row ? row[col] : undefined;
  };

  const SN = require(path.join(ROOT, 'public/snake-engine.js'));
  const BD = require(path.join(ROOT, 'public/blocks-engine.js'));
  const BR = require(path.join(ROOT, 'public/bricks-engine.js'));
  const TD = require(path.join(ROOT, 'public/towers-engine.js'));
  const CH = require(path.join(ROOT, 'public/chess-engine.js'));
  const TR = require(path.join(ROOT, 'public/trivia-rules.js'));
  const CC = require(path.join(ROOT, 'crisscross/engine.js'));
  const SG = require(path.join(ROOT, 'scuffle/game.js'));
  const SS = require(path.join(ROOT, 'spinsolve/game.js'));
  const DDcards = require(path.join(ROOT, 'daredevil/cards.js'));
  const DD = require(path.join(ROOT, 'daredevil/engine.js'));
  const rambler = require(path.join(ROOT, 'rambler/scoring.js'));
  const SH = require(path.join(ROOT, 'public/sharks-engine.js'));
  const CR = require(path.join(ROOT, 'public/corporun-data.js'));

  // What the server's /config routes send, made from the same modules the routes use.
  const configs = {
    '/api/crisscross/config': { values: CC.VALUES, allTilesBonus: CC.ALL_TILES_BONUS },
    '/api/scuffle/config': { points: SG.POINTS, fullBonus: SG.FULL_BONUS, firstBonus: SG.FIRST_BONUS },
    '/api/spinsolve/config': { scoring: { wedges: SS.WEDGES, vowelCost: SS.VOWEL_COST, solveMin: SS.SOLVE_MIN, maxStrikes: SS.MAX_STRIKES } },
    '/api/daredevil/config': { types: DDcards.TYPES, chickenCost: DD.CHICKEN_COST, chickenSips: DD.CHICKEN_SIPS }
  };
  const fetchJson = async url => configs[url] || null;

  // Rambler's page works out points with its own pointsFor (public/rambler.js); read it as the page has it.
  const pageSrc = read('public/rambler.js');
  const pfText = pageSrc.match(/function pointsFor\(word, min = 3\) \{[\s\S]*?\n\}/);
  const pagePointsFor = pfText ? vm.runInNewContext(`(${pfText[0]})`) : null;

  // Wordless keeps its numbers in the page and on the server; both must say the same.
  const SCORE_RE = /const SCORING = (\{[\s\S]*?\});/;
  const wordlessPage = literal(read('public/app.js'), SCORE_RE);
  const wordlessServer = literal(read('db.js'), SCORE_RE);

  const env = {
    SnakeEngine: SN, BlocksEngine: BD, BricksEngine: BR, TowersEngine: TD, ChessEngine: CH, SharksEngine: SH, TriviaRules: TR, CorpoData: CR,
    WordlessScoring: wordlessPage, pointsFor: pagePointsFor, fetchJson
  };
  const cabs = {
    bucketdrop: cabGame('public/cab-bucket.js'), train: cabGame('public/cab-train.js'),
    launcher: cabGame('public/cab-launcher.js'), bigswing: cabGame('public/cab-swing.js')
  };
  const charts = {};
  for (const [game, build] of Object.entries(P.CHARTS)) charts[game] = await build({ ...env, cab: cabs[game] });

  console.log('\n-- every chart builds, for a game that exists --');
  for (const [game, chart] of Object.entries(charts)) {
    ok(`${game}: has a page`, fs.existsSync(path.join(ROOT, 'public', `${game}.html`)));
    ok(`${game}: builds a title and rows`, !!chart && typeof chart.title === 'string' && Array.isArray(chart.rows) && chart.rows.length > 0);
    const cols = chart && chart.head ? chart.head.length : 2;
    // A row is a label alone (the whole width), or a label and a value for each column; a shorter one's last value
    // takes the rest of the width (Space Sharks' Old Ironjaw rows).
    ok(`${game}: every row fills every column`, !!chart && chart.rows.every(r => !Array.isArray(r) || (r.length >= 1 && r.length <= cols && r.every(c => typeof c === 'string' && c.length && !/undefined|NaN/.test(c)))));
  }
  ok('there are 18 charts', Object.keys(P.CHARTS).length === 18, Object.keys(P.CHARTS).join(' '));
  for (const game of ['racer', 'sudoku', 'clueless', 'partdeux', 'tumbler', 'dino']) ok(`${game} has no chart (no points to chart)`, !Object.hasOwn(P.CHARTS, game));

  console.log('\n-- the words follow the house rules --');
  const words = Object.entries(charts).flatMap(([g, c]) => [c.title, c.tip || '', ...(c.head || []), ...c.rows.flatMap(r => (Array.isArray(r) ? r : [r.group || r.note]))].map(t => [g, t]));
  for (const [g, t] of words) {
    if (/grown.?up/i.test(t)) ok(`${g}: says adult, never grown-up`, false, t);
    if (/\bboard\b/i.test(t)) ok(`${g}: no bare "board"`, false, t);
    if (/\bphone\b/i.test(t)) ok(`${g}: says device, not phone`, false, t);
    if (/colour|favour|honour|centre|cancelled|metre/i.test(t)) ok(`${g}: American spelling`, false, t);
  }
  ok('no chart says grown-up, board, phone or a British spelling', words.every(([, t]) => !/grown.?up|\bboard\b|\bphone\b|colour|favour|honour|centre|cancelled|metre/i.test(t)));

  console.log('\n-- the numbers are the games\' own --');
  // Wordless
  ok('wordless: the page and the server score the same', JSON.stringify(wordlessPage) === JSON.stringify(wordlessServer));
  ok('wordless: solving is worth the base', cell(charts.wordless, '🏁 Guess the word') === wordlessServer.BASE.toLocaleString('en-US'));
  ok('wordless: a hint costs what the server takes', cell(charts.wordless, '💡 Each hint you use') === `−${wordlessServer.HINT_PENALTY}`);
  // Rambler
  ok('rambler: the page\'s pointsFor was found', typeof pagePointsFor === 'function');
  ok('rambler: the page scores every length the way the server does', [3, 4].every(min => [4, 5].every(size => [3, 4, 5, 6, 7, 8, 9, 10].every(n => pagePointsFor('A'.repeat(n), min) === rambler.wordPoints('A'.repeat(n), size, min)))));
  ok('rambler: theme words are worth what the server multiplies by', P.TYPED.ramblerTheme === rambler.THEME_MULTIPLIER);
  ok('rambler: 8 letters or more is 20 points', cell(charts.rambler, '8 letters or more') === '20 points' && cell(charts.rambler, '8 letters or more') === `${rambler.wordPoints('AAAAAAAA', 4)} points`);
  ok('rambler: 3 or 4 letters is 2 points', cell(charts.rambler, '3 or 4 letters') === '2 points');
  // Words with Family
  ok('words with family: Q and Z are worth 10', cell(charts.crisscross, 'Q - Z') === String(CC.VALUES.Q));
  ok('words with family: every letter is listed once', charts.crisscross.rows.filter(Array.isArray).map(r => r[0]).join(' ').split(/\s+/).filter(x => /^[A-Z]$/.test(x)).length === Object.keys(CC.VALUES).filter(k => k !== '?').length);
  ok('words with family: all seven tiles', cell(charts.crisscross, '🎉 All seven tiles in one turn') === `+${CC.ALL_TILES_BONUS}`);
  ok('words with family: the labels match the squares on the game', /tw: '3W', dw: '2W', tl: '3L', dl: '2L'/.test(read('public/crisscross.js')));
  // Shuffle Scuffle
  ok('shuffle scuffle: 7 letters', cell(charts.scuffle, '7 letters') === String(SG.POINTS[7]));
  ok('shuffle scuffle: the full word', cell(charts.scuffle, '★ The full word, using every letter') === `+${SG.FULL_BONUS}`);
  // Spin & Solve
  ok('spin & solve: a vowel', cell(charts.spinsolve, '🅰️ Cost to buy each vowel') === `−$${SS.VOWEL_COST}`);
  ok('spin & solve: the wheel', cell(charts.spinsolve, "🎡 The wheel's range") === '$300 to $1,000');
  ok('spin & solve: solving pays at least SOLVE_MIN', cell(charts.spinsolve, '✅ Solve the puzzle').endsWith(`$${SS.SOLVE_MIN.toLocaleString('en-US')} minimum.`));
  {
    // Solving with less than the minimum pays the minimum, and the others lose this round's money and nothing else.
    const g = SS.start({ pool: [{ category: 'THING', answer: 'A TEST' }], names: ['Kim', 'Sam'], rounds: 2, level: 'kids' });
    g.players[0].round = 400; g.players[1].round = 900; g.players[1].total = 2000;
    const paid = SS.solve(g, g.puzzle.answer);
    ok('spin & solve: solving with $400 pays the minimum', paid.won === SS.SOLVE_MIN && g.players[0].total === SS.SOLVE_MIN);
    ok('spin & solve: the others keep the money from earlier rounds', g.players[1].round === 0 && g.players[1].total === 2000);
    SS.games.delete(g.id);
  }
  // Know-It-All
  ok('know-it-all: a hard question', cell(charts.trivia, '🔴 Hard question') === `${TR.BASE.hard} to ${TR.points('hard', true, 1, 1)}`);
  // Snake: play it and compare.
  {
    const g = SN.create({ speed: 'fast', rand: () => 0.5 });
    const before = g.score;
    g.food = { x: g.snake[0].x + 1, y: g.snake[0].y };
    g.dir = 'right'; g.queue = [];
    SN.step(g);
    ok('snake: a Fast apple pays what the chart says', String(g.score - before) === cell(charts.snake, '🍎 Apple', 3), `${g.score - before}`);
    ok('snake: a Fast star', cell(charts.snake, '⭐ Golden star', 3) === String(SN.STAR_POINTS * SN.SPEEDS.fast.mult));
  }
  // Block Drop
  ok('block drop: 4 rows', cell(charts.blocks, 'Clear 4 rows') === '800');
  ok('block drop: a perfect clear', cell(charts.blocks, '✨ Perfect clear, an empty well') === `+${BD.PERFECT_POINTS.toLocaleString('en-US')}`);
  // Brick Breaker: break a 2-hit brick for real.
  {
    const g = BR.create({ rand: () => 0.99, level: 1 });
    const b = g.bricks.find(x => x.max === 2 && !x.steel);
    ok('brick breaker: level 2 has a 2-hit brick', !!b);
    if (b) {
      // Only this brick and one far away from it, so the ball can't hit anything else, and the level isn't cleared.
      const far = g.bricks.filter(x => x !== b && !x.steel).sort((p, q) => Math.abs(q.x - b.x) - Math.abs(p.x - b.x))[0];
      g.bricks = [b, far];
      const s0 = g.score;
      // hitBrick isn't exported; land a ball on the brick twice.
      for (let k = 0; k < 2; k++) {
        g.phase = 'play';
        g.balls = [{ x: b.x + b.w / 2, y: b.y + b.h + 6, vx: 0, vy: -300, r: BR.BALL_R, stuck: false }];
        for (let i = 0; i < 20 && g.bricks.includes(b) && b.hits === 2 - k; i++) BR.step(g, 1 / 120, { x: 180 });
      }
      ok('brick breaker: an outlined brick pays what the chart says', String(g.score - s0) === cell(charts.bricks, 'Outlined brick (2 hits)'), `${g.score - s0}`);
    }
  }
  // Tower Defense
  ok('tower defense: an ogre on Hard', cell(charts.towers, '👹 Ogre', 3) === Math.round(TD.ENEMIES.ogre.reward * TD.SCORE.perGold * TD.DIFFICULTY.hard.points).toLocaleString('en-US'));
  ok('tower defense: winning on Medium', cell(charts.towers, '🏰 Win the map', 2) === (TD.SCORE.win * 1.5).toLocaleString('en-US'));
  ok('tower defense: the worked example is the engine\'s own number', charts.towers.rows.some(r => r.note === 'Clearing wave 5 on Easy pays 100 × 5 = 500.') && TD.SCORE.perWave * TD.DIFFICULTY.easy.points * 5 === 500);
  // Block Drop's back-to-back: 4 rows after a T-spin, or after another 4 rows, is worth half again.
  {
    const four = b2b => {
      const g = BD.create({ rand: () => 0.5 });
      g.board = g.board.map((row, y) => row.map((c, x) => (y >= g.board.length - 4 && x < 9 ? 'I' : y === g.board.length - 5 && x < 3 ? 'I' : c)));
      g.piece = { type: 'I', x: 7, y: g.board.length - 4, rot: 1 };
      g.b2b = b2b; g.combo = -1;
      const s0 = g.score; BD.hardDrop(g);
      return { points: g.lastPoints, b2b: g.b2b, gained: g.score - s0 };
    };
    const first = four(false), second = four(first.b2b);
    ok('block drop: 4 rows twice in a row is back-to-back', first.points === 800 && first.b2b === true && second.points === 1200, JSON.stringify([first, second]));
  }
  // Chess: the engine's winPoints and the chart agree.
  ok('chess: a slow win on Hard is the base', CH.winPoints('hard', 200, 0) === Number(cell(charts.chess, '🏆 Beat the computer', 3)));
  ok('chess: one quick move more', CH.winPoints('medium', 79, 0) - CH.winPoints('medium', 80, 0) === Number(cell(charts.chess, '⚡ Win in under 80 moves, for each move you saved', 2).slice(1)));
  ok('chess: a Suggest on Easy', CH.winPoints('easy', 80, 0) - CH.winPoints('easy', 80, 1) === Number(cell(charts.chess, '💡 Each time you press Suggest', 1).slice(1)));
  ok('chess: never less than 10', CH.winPoints('easy', 300, 99) === 10);
  // Dare Devil
  ok('dare devil: a dare', cell(charts.daredevil, '😈 Dare') === `+${DDcards.TYPES.dare.points}`);
  ok('dare devil: chickening out', cell(charts.daredevil, '🐔 Chicken out') === `−${DD.CHICKEN_COST}, or ${DD.CHICKEN_SIPS} sips in Drinking mode`);
  // The cabinet games
  const jack = literal(read('arcade/cab-jackpot.js'), /bucketdrop: (\{[^}]*\})/);
  ok('bucket drop: the jackpot grows by what the server adds', !!jack && P.TYPED.bucketJackpotStep === jack.step);
  ok('bucket drop: the jackpot starts where the server starts it', !!jack && cabs.bucketdrop.scoring.jackpotStart === jack.start);
  ok('bucket drop: the best score without the jackpot is the server\'s', !!jack && (() => {
    const s = cabs.bucketdrop.scoring;
    return s.balls * s.per + Math.floor(s.balls / s.every) * s.streak === jack.base;
  })());
  ok('train: a short car', cell(charts.train, '🚃 Short car, the hard one') === '40');
  ok('launcher: gates from 5 to 50', cell(charts.launcher, '🚦 The last gate your ball passes') === '5 to 50');
  ok('big swing: a home run is four bases', cell(charts.bigswing, '💥 Home run') === 'Every player crosses home plate and scores!' && cell(charts.bigswing, 'Double') === 'You and every runner move 2 bases');
  ok('big swing: the triple row says a triple with the bases loaded scores 3', cell(charts.bigswing, 'Triple') === "You and every runner move 3 bases. Bases loaded? That's 3 runs!");

  // Corpo Run: every enemy that pays is on the chart, and the page pays from the same numbers.
  {
    const c = charts.corporun, page = read('public/corporun.js');
    ok('corpo run: a drone, a hauler and a boss', cell(c, 'Drone') === '100' && cell(c, 'Hauler (always drops a power-up)') === '1,500' && cell(c, 'Level 1 to level 20') === '6,500 to 35,000');
    ok('corpo run: the page pays what the chart says', ['gain(PAY.foes[f.type])', 'gain(PAY.creds[d.v])', 'gain(PAY.pickup)', 'gain(PAY.boss(level))', 'run.score += PAY.clean'].every(x => page.includes(x)));
    ok('corpo run: twenty levels, each with a boss of its own', CR.LEVELS.length === 20 && new Set(CR.BOSS.slice(1).map(b => b.name)).size === 20 && new Set(CR.LEVELS.map(l => l.name)).size === 20);
    ok('corpo run: every enemy a level sends is one that pays', CR.LEVELS.every(l => l.foes.every(f => CR.PAY.foes[f] > 0)));
    ok('corpo run: bosses only get tougher', CR.LEVELS.every((l, i) => i === 0 || CR.bossHP(i + 1) > CR.bossHP(i)));
  }

  // Space Sharks: the engine's own numbers.
  {
    const c = charts.sharks;
    const kinds = { reef: 'Reef shark', tiger: 'Tiger shark', split: 'Splitter (breaks into 2 small sharks)', pup: 'Small shark',
      armor: 'Armored shark (3 hits)', hammer: 'Hammerhead (2 hits)', squid: '🦑 Ink squid', puffer: '🐡 Spiny puffer' };
    ok('space sharks: every kind of shark is on the chart', Object.keys(kinds).sort().join() === Object.keys(SH.KINDS).sort().join());
    ok('space sharks: each one pays what the engine pays, in line and diving', Object.entries(kinds).every(([k, label]) =>
      cell(c, label, 1) === SH.KINDS[k].slot.toLocaleString('en-US') && cell(c, label, 2) === SH.KINDS[k].moving.toLocaleString('en-US')));
    ok('space sharks: the hits a shark takes', SH.KINDS.armor.hp === 3 && SH.KINDS.hammer.hp === 2);
    ok('space sharks: a splitter breaks into 2 small sharks', /pup\(g, e\.x, e\.y, -1[^;]*; pup\(g, e\.x, e\.y, 1/.test(read('public/sharks-engine.js')));
    ok('space sharks: Old Ironjaw gets tougher at 10, 20, then 30 and after', [10, 20, 30, 40, 60].map(SH.bossLevel).join() === '1,2,3,3,3' && SH.BOSS_EVERY === 10);
    ok('space sharks: each fin', cell(c, 'Each fin') === '1,000 / 2,000 / 3,000');
    ok('space sharks: beating him', cell(c, 'Beating him') === '5,000 / 10,000 / 15,000');
    ok('space sharks: the stages line', c.rows.some(r => r.note === 'At stages 10, 20, then 30 and after'));
    ok('space sharks: the wreck', cell(c, 'Each pearl') === '100' && cell(c, 'All 36 pearls') === '7,500' && cell(c, 'Bumping a wall') === '−3 pearls');
    ok('space sharks: the combo', cell(c, '10 / 20 / 30 hits in a row') === '×2 / ×3 / ×4' &&
      [9, 10, 19, 20, 29, 30, 99].map(SH.comboOf).join() === '1,2,2,3,3,4,4');
    ok('space sharks: an extra ship at 10,000, then every 20,000', cell(c, 'At 10,000, then every 20,000') === '+1 🚀' &&
      SH.nextExtraAt(0) === 10000 && SH.nextExtraAt(10000) === 30000 && SH.nextExtraAt(30000) === 50000);
    ok('space sharks: the tip', c.tip === "Lightning, spike and burst points are multiplied by your combo but don't count toward building your combo. The pearls in the wreck are never multiplied.");
    // The tip, against the engine: every shark taken out pays its points times the combo, whatever took it out (the
    // wreck's pearls pay a flat amount when it's over); only your own shots that land add to it.
    const src = read('public/sharks-engine.js');
    ok('space sharks: anything that takes a shark out pays times the combo', /const points = KINDS\[e\.kind\]\[moving \? 'moving' : 'slot'\] \* mult\(g\);/.test(src));
    ok('space sharks: only a shot that lands builds the combo', (src.match(/g\.chain\+\+/g) || []).length === 1 && /function landed\(g, s\) \{[^}]*g\.chain\+\+/.test(src));
    ok('space sharks: the wreck pays flat', /g\.lastBonus = perfect \? PERFECT : g\.bonusHits \* BONUS_EACH;/.test(src));
  }

  console.log('\n-- the live configs carry what the chart reads --');
  if (base) {
    for (const url of Object.keys(configs)) {
      const live = await fetch(base + url).then(r => r.json());
      const chart = await P.CHARTS[url.split('/')[2]]({ fetchJson: async u => (u === url ? live : null) });
      ok(`${url}: builds the same chart from the server`, JSON.stringify(chart) === JSON.stringify(charts[url.split('/')[2]]));
    }
  }

  console.log(`\n  ${pass} passed, ${fail} failed`);
  return { pass, fail };
}

module.exports = { run };
