'use strict';

// The Points chart (2026-12-14): a short table of how scoring works in a game, like the payout chart on a slot
// machine. It opens from Points in the top bar's menu (topbar.js loads this file and adds the item only on a page
// that has a chart), scrolls inside itself, and closes with its ✕, Esc, a tap outside it, or Back (the device's
// or browser's Back, and the TV remote's, which the TV app turns into the browser's Back). Back only closes the
// chart: opening it adds one step to the browser's history, the way the big QR code (arcade-qr.js) and the hold
// menu (longpress.js) do, and Back uses that step up. The step carries none of ArcadeBack's mark (topbar.js), so
// ArcadeBack never mistakes it for its own and never takes the game a screen back for it.
//
// While it's open the game waits the way it does for How to play: Tutorial.cover() makes every game's
// help.isOpen true, and the 'arcade:points' event says when it opens and closes. Exactly what waits (2026-12-22):
//   - Snake, Block Drop, Brick Breaker and Tower Defense stop moving, and a game that was moving counts 3, 2, 1 after
//     the chart closes (ArcadePaused.count), the same as carrying on from Pause. Space Sharks does the same with its
//     own countdown, and since opening the menu pauses it, it carries on from that pause when the chart closes.
//   - The 3D cabinet games pause (cab-frame.js), and close it to the same Paused screen their Pause button gives.
//   - Clocks that are this device's own wait and carry on from where they were: Wordless's speed bonus, Rambler on
//     your own, passing one device around, and a Marathon run (the server's clock waits too), Shuffle Scuffle on your
//     own (the server's too), Know-It-All on this device, and Spin & Solve's turn clock.
//   - A lobby's clock is everyone's, so in a lobby (Rambler, Shuffle Scuffle, Know-It-All) it keeps going for the others.
//   - Words with Family and Chess have no clock to stop.
//
// Every number comes from the game itself wherever it can: the engines' own constants (SnakeEngine.APPLE_POINTS,
// TowersEngine.SCORE...), the game object of a cabinet game, or the game's /config on the server. The few that
// can't be read are in TYPED below, and test/points.test.js checks them against the game.
//
// Adding a game: a builder in CHARTS under the page's name (sharks for sharks.html), returning
//   { title, head?: ['', 'Easy', 'Hard'], rows: [[label, value...] | { group: 'A heading row', cols?: true }], tip? }
// (a row with only a label takes the whole width, a row shorter than the columns has its last value take the rest of
// the width, { note: '...' } is a line under the row before it, and cols says the
// column names again beside a heading that's far from the top; labelWidth is the first column's share, 55 unless set)
// or a promise of one. A page whose chart has columns can say which one it's playing right now with
// window.arcadePointsColumn = () => 'Hard' (a name from head, or null): that column lights up and the others dim. `env` holds what the page has: the engines, the cabinet game (`cab`), Wordless's scoring,
// Rambler's pointsFor, and fetchJson for a /config.

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ArcadePoints = api.browser();
})(typeof self !== 'undefined' ? self : this, function () {
  const fmt = n => (typeof n === 'number' ? n.toLocaleString('en-US') : String(n));
  const plus = n => `+${fmt(n)}`;
  const minus = n => `−${fmt(n)}`;
  const pts = n => `${fmt(n)} ${n === 1 ? 'point' : 'points'}`;
  const money = n => `$${fmt(n)}`;

  // The numbers no page can read, each checked against the game by test/points.test.js.
  const TYPED = {
    ramblerTheme: 2,          // rambler/scoring.js THEME_MULTIPLIER (the page doubles a themed word by hand)
    bucketJackpotStep: 250    // arcade/cab-jackpot.js JACKPOTS.bucketdrop.step (the jackpot lives on the server)
  };

  const CHARTS = {
    wordless(env) {
      const S = env.WordlessScoring;
      if (!S) return null;
      return {
        title: 'Wordless points',
        rows: [
          ['🏁 Guess the word', fmt(S.BASE)],
          ['🔁 Each additional guess, you lose', minus(S.GUESS_PENALTY)],
          ['💡 Each hint you use', minus(S.HINT_PENALTY)],
          ['⚡ Speed bonus', `up to ${plus(S.SPEED_BONUS_MAX)}`]
        ],
        tip: `The speed bonus drops ${S.SPEED_BONUS_PER_SEC} points/sec.`
      };
    },

    rambler(env) {
      const pf = env.pointsFor;
      if (typeof pf !== 'function') return null;
      // Words of each length, with lengths worth the same put together ("3 or 4 letters").
      const rows = [];
      for (let n = 3; n <= 8; n++) {
        const p = pf('A'.repeat(n));
        const last = rows[rows.length - 1];
        if (last && last.p === p) last.to = n; else rows.push({ from: n, to: n, p });
      }
      return {
        title: 'Rambler points',
        rows: rows.map((r, i) => [
          (i === rows.length - 1 ? `${r.from} letters or more` : r.from === r.to ? `${r.from} letters` : `${r.from} or ${r.to} letters`),
          pts(r.p)
        ]),
        tip: `A theme pack's words score ${TYPED.ramblerTheme === 2 ? 'double' : `${TYPED.ramblerTheme} times as much`}. Playing with others? If two of you find the same word, neither of you gets points for it.`
      };
    },

    async crisscross(env) {
      const c = await env.fetchJson('/api/crisscross/config');
      if (!c || !c.values) return null;
      const by = new Map();
      for (const [ch, v] of Object.entries(c.values)) {
        if (ch === '?') continue;
        if (!by.has(v)) by.set(v, []);
        by.get(v).push(ch);
      }
      const letters = [...by.entries()].sort((a, b) => a[0] - b[0]).map(([v, chs]) => [chs.sort().join(' - '), fmt(v)]);
      return {
        title: 'Words with Family points',
        labelWidth: 68,
        rows: [
          { group: 'Letters' },
          ...letters,
          ['Blank tile', fmt(c.values['?'] || 0)],
          { group: 'Bonus squares' },
          ['2L', 'letter × 2'],
          ['3L', 'letter × 3'],
          ['2W and ★', 'word × 2'],
          ['3W', 'word × 3'],
          { group: 'Bonus' },
          ['🎉 All seven tiles in one turn', plus(c.allTilesBonus)]
        ],
        tip: 'L is letter and W is word, so 2L doubles that letter and 3W triples the whole word. The ★ is the starting square and doubles the first word.'
      };
    },

    async scuffle(env) {
      const c = await env.fetchJson('/api/scuffle/config');
      if (!c || !c.points) return null;
      const lens = Object.keys(c.points).map(Number).sort((a, b) => a - b);
      return {
        title: 'Shuffle Scuffle points',
        rows: [
          ...lens.map(n => [`${n} letters`, fmt(c.points[n])]),
          ['★ The full word, using every letter', plus(c.fullBonus)],
          ['🥇 First to find the full word in a lobby', plus(c.firstBonus)]
        ]
      };
    },

    async spinsolve(env) {
      const c = await env.fetchJson('/api/spinsolve/config');
      const s = c && c.scoring;
      if (!s || !Array.isArray(s.wedges)) return null;
      const cash = s.wedges.filter(w => typeof w === 'number');
      return {
        title: 'Spin & Solve money',
        labelWidth: 42,
        rows: [
          ["🎡 The wheel's range", `${money(Math.min(...cash))} to ${money(Math.max(...cash))}`],
          ['🔤 Consonant value', 'Value presented on wheel after spin'],
          ['🅰️ Cost to buy each vowel', `−${money(s.vowelCost)}`],
          ['✅ Solve the puzzle', `Money earned for round at time of solve, ${money(s.solveMin)} minimum.`],
          ['💸 Bankrupt', "Lose this round's money and your turn"],
          ['🙅 Lose a turn', 'Your turn ends, money stays']
        ],
        tip: `Whoever solves keeps their money, the rest go to $0 for that round. Playing solo? You'll get ${s.maxStrikes} strikes a round, the ${ordinal(s.maxStrikes)} will cost you your round's money.`
      };
    },

    trivia(env) {
      const R = env.TriviaRules;
      if (!R) return null;
      const row = (label, d) => [label, `${fmt(R.points(d, true, 0, 1))} to ${fmt(R.points(d, true, 1, 1))}`];
      return {
        title: 'Know-It-All points',
        rows: [row('🟢 Easy question', 'easy'), row('🟡 Medium question', 'medium'), row('🔴 Hard question', 'hard'),
          ['❌ No/Wrong answer', fmt(R.points('medium', false, 1, 1))]],
        tip: 'The faster you answer, the bigger the bonus.'
      };
    },

    snake(env) {
      const E = env.SnakeEngine;
      if (!E || !E.APPLE_POINTS) return null;
      const speeds = Object.values(E.SPEEDS);
      return {
        title: 'Snake points',
        head: ['', ...speeds.map(s => s.label)],
        rows: [
          ['🍎 Apple', ...speeds.map(s => fmt(E.APPLE_POINTS * s.mult))],
          ['⭐ Golden star', ...speeds.map(s => fmt(E.STAR_POINTS * s.mult))]
        ],
        tip: `A golden star shows up with every ${ordinal(E.STAR_EVERY)} apple, so grab it before its ring times out.`
      };
    },

    blocks(env) {
      const E = env.BlocksEngine;
      if (!E || !E.LINE_POINTS) return null;
      const rows = n => `${n} ${n === 1 ? 'row' : 'rows'}`;
      return {
        title: 'Block Drop points',
        rows: [
          ...[1, 2, 3, 4].map(n => [`Clear ${rows(n)}`, fmt(E.LINE_POINTS[n])]),
          ["🌀 A T-spin (the T piece's last move is a turn into a tight spot)", fmt(E.TSPIN_POINTS[0])],
          ['🌀 A T-spin that clears 1, 2 or 3 rows', `${fmt(E.TSPIN_POINTS[1])}, ${fmt(E.TSPIN_POINTS[2])} or ${fmt(E.TSPIN_POINTS[3])}`],
          ['🔗 A combo, clearing rows subsequently', `${[1, 2, 3].map(k => plus(E.COMBO_POINTS * k)).join(', ')} and up`],
          ['🔁 Back-to-back: 4 rows or a T-spin, twice in a row', `× ${E.B2B}`],
          ['✨ Perfect clear, an empty well', plus(E.PERFECT_POINTS)],
          ['⏬ Dropping a piece all the way', `${fmt(E.HARD_DROP_POINTS)} for each row it falls`],
          ['⬇️ Speeding a piece down', `${fmt(E.SOFT_DROP_POINTS)} for each row it falls`]
        ],
        tip: 'Everything but the drops is multiplied by your level.'
      };
    },

    bricks(env) {
      const E = env.BricksEngine;
      if (!E || !E.POINTS) return null;
      const P = E.POINTS;
      // A brick that takes h hits pays a crack for every hit but the last, then perHit for each hit it took.
      const brick = h => fmt((h - 1) * P.crack + P.perHit * h);
      return {
        title: 'Brick Breaker points',
        rows: [
          ['Plain brick', brick(1)],
          ['Outlined brick (2 hits)', brick(2)],
          ['Gray metal brick (3 hits)', brick(3)],
          ['Gold bricks never break'],
          ['🎁 Catching a power-up', fmt(P.power)],
          ['🏁 Clearing a level bonus', `${fmt(P.clear)}, plus ${fmt(P.perLife)} for each life left`]
        ]
      };
    },

    towers(env) {
      const E = env.TowersEngine;
      if (!E || !E.SCORE) return null;
      const levels = Object.values(E.DIFFICULTY);
      const each = f => levels.map(d => fmt(Math.round(f * d.points)));
      return {
        title: 'Tower Defense points',
        head: ['', ...levels.map(d => d.label)],
        rows: [
          { group: 'Each monster defeated' },
          ...Object.values(E.ENEMIES).map(m => [`${m.emoji} ${m.label}`, ...each(m.reward * E.SCORE.perGold)]),
          { group: 'Waves and winning', cols: true },
          ["🌊 Each wave you clear, times the wave's number", ...each(E.SCORE.perWave)],
          { note: `Clearing wave 5 on ${levels[0].label} pays ${fmt(E.SCORE.perWave * levels[0].points)} × 5 = ${fmt(E.SCORE.perWave * levels[0].points * 5)}.` },
          ['🏰 Win the map', ...each(E.SCORE.win)],
          ['❤️ Bonus for each life left when you win', ...each(E.SCORE.perLife)]
        ],
        tip: "Gold only buys towers. It isn't part of your score."
      };
    },

    chess(env) {
      const E = env.ChessEngine;
      if (!E || !E.WIN_POINTS) return null;
      const W = E.WIN_POINTS, lv = Object.keys(W.base);
      const name = l => l.charAt(0).toUpperCase() + l.slice(1);
      return {
        title: 'Chess points',
        head: ['', ...lv.map(name)],
        rows: [
          ['🏆 Beat the computer', ...lv.map(l => fmt(W.base[l]))],
          [`⚡ Win in under ${W.quick} moves, for each move you saved`, ...lv.map(l => plus(W.perMove * W.mult[l]))],
          ['💡 Each time you press Suggest', ...lv.map(l => minus(W.suggestion * W.mult[l]))]
        ],
        tip: `Only a win against the computer scores, and it's always worth at least ${fmt(W.least)}.`
      };
    },

    async daredevil(env) {
      const c = await env.fetchJson('/api/daredevil/config');
      if (!c || !c.types) return null;
      return {
        title: 'Dare Devil points',
        rows: [
          ...Object.values(c.types).map(t => [`${t.emoji} ${t.label}`, plus(t.points)]),
          ['🐔 Chicken out', `${minus(c.chickenCost)}, or ${c.chickenSips} sips in Drinking mode`]
        ],
        tip: 'Most points when the deck runs out wins.'
      };
    },

    bucketdrop(env) {
      const s = env.cab && env.cab.scoring;
      if (!s || !s.per) return null;
      return {
        title: 'Bucket Drop points',
        rows: [
          ['🪣 Each ball you catch', fmt(s.per)],
          [`🔥 Every ${s.every} in a row`, plus(s.streak)],
          [`💰 Catch all ${s.balls}`, 'the jackpot']
        ],
        tip: `The jackpot starts at ${fmt(s.jackpotStart)} and grows by ${fmt(TYPED.bucketJackpotStep)} every game until somebody wins it.`
      };
    },

    train(env) {
      const g = env.cab;
      if (!g || !g.sizes || !g.allAboard) return null;
      return {
        title: 'ARKS Train Station points',
        rows: [
          ['🚃 Long car, the easy one', fmt(g.sizes.easy[1])],
          ['🚃 Medium car', fmt(g.sizes.med[1])],
          ['🚃 Short car, the hard one', fmt(g.sizes.hard[1])],
          ['🎉 All Aboard, every car lit', plus(g.allAboard)]
        ],
        tip: 'Landing in a car that\'s already lit still pays.'
      };
    },

    launcher(env) {
      const s = env.cab && env.cab.scoring;
      if (!s || !s.levels) return null;
      const values = s.levels.flatMap(l => l.gates.map(gate => gate[1])).filter(v => typeof v === 'number');
      return {
        title: 'ARKS Launcher points',
        rows: [
          ['🚦 The last gate your ball passes', `${fmt(Math.min(...values))} to ${fmt(Math.max(...values))}`],
          ['🟢 The Super Bonus gate', `the jackpot, starting at ${fmt(s.jackpotStart)}`],
          ['📈 Each ball that misses it', `jackpot ${plus(s.grow[0])} to ${fmt(s.grow[1])}`],
          ['🍀 A surprise jackpot boost, now and then', `${plus(s.boost[0])} to ${fmt(s.boost[1])}`]
        ],
        tip: "A ball that doesn't reach the first gate doesn't score."
      };
    },

    sharks(env) {
      const E = env.SharksEngine;
      if (!E || !E.KINDS || !E.FIRST_EXTRA) return null;
      const K = E.KINDS;
      const pair = k => [fmt(K[k].slot), fmt(K[k].moving)];
      const hits = k => (K[k].hp > 1 ? ` (${K[k].hp} hits)` : '');
      // Old Ironjaw gets tougher each time he comes back, up to his last level (bossLevel), and pays more each time.
      const stages = [], levels = [];
      for (let k = 1; k <= 10; k++) {
        const lvl = E.bossLevel(k * E.BOSS_EVERY);
        if (levels.includes(lvl)) break;
        levels.push(lvl); stages.push(fmt(k * E.BOSS_EVERY));
      }
      const each = n => levels.map(l => fmt(n * l)).join(' / ');
      const last = stages.pop();
      const steps = [];
      for (let m = 2; m <= E.COMBO_MAX; m++) steps.push(m);
      return {
        title: 'Space Sharks points',
        head: ['', 'In line', 'Diving'],
        rows: [
          ['Reef shark', ...pair('reef')],
          ['Tiger shark', ...pair('tiger')],
          ['Splitter (breaks into 2 small sharks)', ...pair('split')],
          ['Small shark', ...pair('pup')],
          [`Armored shark${hits('armor')}`, ...pair('armor')],
          [`Hammerhead${hits('hammer')}`, ...pair('hammer')],
          ['🦑 Ink squid', ...pair('squid')],
          ['🐡 Spiny puffer', ...pair('puffer')],
          { group: E.BOSS_NAME },
          ['Each fin', each(E.FIN_POINTS)],
          ['Beating him', each(E.BOSS_POINTS)],
          { note: `At stages ${stages.join(', ')}, then ${last} and after` },
          { group: 'The wreck' },
          ['Each pearl', fmt(E.BONUS_EACH)],
          [`All ${fmt(E.BONUS_COUNT)} pearls`, fmt(E.PERFECT)],
          ['Bumping a wall', `−${fmt(E.DROPPED)} pearls`],
          { group: 'Combo' },
          [`${steps.map(m => fmt((m - 1) * E.COMBO_STEP)).join(' / ')} hits in a row`, steps.map(m => `×${m}`).join(' / ')],
          { group: 'Extra ships' },
          [`At ${fmt(E.FIRST_EXTRA)}, then every ${fmt(E.NEXT_EXTRA)}`, '+1 🚀']
        ],
        tip: "Lightning, spike and burst points are multiplied by your combo but don't count toward building your combo. The pearls in the wreck are never multiplied."
      };
    },

    corporun(env) {
      const d = env.CorpoData;
      if (!d || !d.PAY) return null;
      const P = d.PAY, last = d.LEVELS.length;
      return {
        title: 'Corpo Run creds',
        rows: [
          { group: 'Enemies' },
          ['Drone', fmt(P.foes.gnat)],
          ['Kite', fmt(P.foes.kite)],
          ['Mine', fmt(P.foes.mine)],
          ['Splitter (breaks into 3 drones)', fmt(P.foes.splitter)],
          ['Laser spindle', fmt(P.foes.spindle)],
          ['Cruiser', fmt(P.foes.cruiser)],
          ['Hauler (always drops a power-up)', fmt(P.foes.hauler)],
          ['Missile', fmt(P.foes.missile)],
          { group: 'Things to pick up' },
          ['Creds: small, medium and large', Object.values(P.creds).map(fmt).join(' / ')],
          ['A power-up', fmt(P.pickup)],
          { group: 'Bosses' },
          [`Level 1 to level ${last}`, `${fmt(P.boss(1))} to ${fmt(P.boss(last))}`],
          ['Beating a level without getting hit', plus(P.clean)]
        ],
        tip: `Keep destroying enemies and everything here pays up to ${P.maxMult} times as much. Only the bonus for not getting hit stays the same.`
      };
    },

    bigswing(env) {
      const s = env.cab && env.cab.scoring;
      if (!s || !s.bases) return null;
      const moves = n => `You and every runner move ${n} ${n === 1 ? 'base' : 'bases'}`;
      return {
        title: 'Big Swing runs',
        labelWidth: 42,
        rows: [
          ['Single', moves(s.bases['1B'])],
          ['Double', moves(s.bases['2B'])],
          ['Triple', `${moves(s.bases['3B'])}. Bases loaded? That's 3 runs!`],
          ['💥 Home run', s.bases.HR >= 4 ? 'Every player crosses home plate and scores!' : moves(s.bases.HR)],
          ['🏃 Every runner who gets home', '1 run'],
          [`❌ An out, or ${s.strikes} strikes`, '1 out'],
          [`🏆 Get to ${s.bigWin} runs`, 'the Big Win']
        ],
        tip: `${s.outs === 3 ? 'Three' : fmt(s.outs)} outs and it's Game over.`
      };
    }
  };

  function ordinal(n) {
    const words = { 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', 6: 'sixth', 7: 'seventh', 8: 'eighth', 9: 'ninth', 10: 'tenth' };
    return words[n] || `${n}th`;
  }

  // ---- the popup, in the browser ---------------------------------------------------------------------------
  function browser() {
    const page = () => (location.pathname.split('/').pop() || '').replace(/\.html$/i, '');
    const has = () => Object.hasOwn(CHARTS, page());
    // What the page has, read by name: engines are top-level consts in their own scripts, not on window.
    /* global SnakeEngine, BlocksEngine, BricksEngine, TowersEngine, ChessEngine, SharksEngine, TriviaRules, pointsFor, Tutorial, CorpoData */
    const env = () => ({
      WordlessScoring: window.WordlessScoring,
      pointsFor: typeof pointsFor === 'function' ? pointsFor : null,
      TriviaRules: typeof TriviaRules !== 'undefined' ? TriviaRules : window.TriviaRules,
      SnakeEngine: typeof SnakeEngine !== 'undefined' ? SnakeEngine : null,
      BlocksEngine: typeof BlocksEngine !== 'undefined' ? BlocksEngine : null,
      BricksEngine: typeof BricksEngine !== 'undefined' ? BricksEngine : null,
      TowersEngine: typeof TowersEngine !== 'undefined' ? TowersEngine : null,
      ChessEngine: typeof ChessEngine !== 'undefined' ? ChessEngine : null,
      SharksEngine: typeof SharksEngine !== 'undefined' ? SharksEngine : null,
      CorpoData: window.CorpoData || null,
      cab: window.CAB && window.CAB.games && window.CAB.games[0],
      fetchJson: url => fetch(url, { headers: { Accept: 'application/json' } }).then(r => (r.ok ? r.json() : null))
    });

    if (!document.getElementById('points-css')) {
      const l = document.createElement('link');
      l.id = 'points-css'; l.rel = 'stylesheet'; l.href = 'points.css';
      document.head.appendChild(l);
    }

    let open = null;   // { root, body, key, pop, entry, back }
    const MARK = 'arcadePoints';
    const ownStep = s => !!s && s[MARK] === 1 && Object.keys(s).length === 1;
    const tellGame = on => {
      try { if (typeof Tutorial !== 'undefined' && Tutorial.cover) Tutorial.cover(on); } catch { /* the chart still works */ }
      window.dispatchEvent(new CustomEvent('arcade:points', { detail: { open: on } }));
    };

    function fade(body) {
      const top = body.scrollTop > 2;
      const more = body.scrollTop + body.clientHeight < body.scrollHeight - 2;
      body.classList.toggle('pc-more-top', top);
      body.classList.toggle('pc-more-bottom', more);
    }

    // The column the game is playing right now (Tower Defense's difficulty, Snake's speed, Chess's level), if it says.
    const playingColumn = () => {
      try { return typeof window.arcadePointsColumn === 'function' ? window.arcadePointsColumn() || null : null; } catch { return null; }
    };

    function render(body, chart) {
      body.replaceChildren();
      if (!chart) {
        const p = document.createElement('p');
        p.className = 'pc-msg';
        p.textContent = 'The points chart didn\'t load. Close it and try again in a moment.';
        body.appendChild(p);
        return;
      }
      const table = document.createElement('table');
      table.className = 'pc-table' + (chart.head && chart.head.length > 2 ? ' pc-wide' : '');
      if (chart.labelWidth) table.style.setProperty('--pc-label', chart.labelWidth + '%');
      const cols = chart.head ? chart.head.length : 2;
      // The one being played lights up and the other columns dim; a name that isn't one of the columns changes nothing.
      const on = chart.head && chart.head.length > 2 ? chart.head.indexOf(playingColumn()) : -1;
      if (on > 0) table.classList.add('pc-picked');
      const mark = (cell, i) => { if (on > 0 && i === on) cell.classList.add('pc-on'); };
      if (chart.head) {
        const tr = table.createTHead().insertRow();
        chart.head.forEach((h, i) => { const th = document.createElement('th'); th.textContent = h; if (i) th.className = 'pc-v'; mark(th, i); tr.appendChild(th); });
      }
      const tb = table.createTBody();
      for (const r of chart.rows) {
        const tr = tb.insertRow();
        if (!Array.isArray(r)) {
          tr.className = 'pc-group';
          if (r.note) tr.className = 'pc-note';
          const td = tr.insertCell(); td.textContent = r.note || r.group;
          if (r.cols && chart.head) chart.head.slice(1).forEach((h, i) => { const c = tr.insertCell(); c.className = 'pc-v'; c.textContent = h; mark(c, i + 1); });
          else td.colSpan = cols;
          continue;
        }
        if (r.length === 1) { tr.className = 'pc-full'; const td = tr.insertCell(); td.colSpan = cols; td.textContent = r[0]; continue; }
        // A row shorter than the columns has one value for all of them: its last cell takes the rest of the width.
        r.forEach((cell, i) => {
          const td = tr.insertCell(); td.textContent = cell;
          if (i) td.className = 'pc-v';
          if (i === r.length - 1 && r.length < cols) { td.colSpan = cols - i; td.classList.add('pc-span'); } else mark(td, i);
        });
      }
      body.appendChild(table);
      body.classList.toggle('pc-has-head', !!chart.head);
      if (chart.tip) {
        const p = document.createElement('p');
        p.className = 'pc-tip';
        p.textContent = chart.tip;
        body.appendChild(p);
      }
    }

    function close(fromBack) {
      if (!open) return;
      const o = open; open = null;
      window.removeEventListener('keydown', o.key, true);
      window.removeEventListener('popstate', o.pop);
      window.removeEventListener('resize', o.resize);
      if (o.watch) o.watch.disconnect();
      o.root.classList.remove('pc-in');
      document.documentElement.classList.remove('pc-lock');
      setTimeout(() => o.root.remove(), 180);
      // Its history step goes too, unless Back already took it, and only when the step on top is exactly its own.
      if (o.entry && !fromBack && ownStep(history.state)) history.back();
      tellGame(false);
      if (o.back && o.back.isConnected) o.back.focus({ preventScroll: true });
      else if (o.root.contains(document.activeElement)) document.activeElement.blur();
    }

    function show() {
      if (open || !has()) return;
      const root = document.createElement('div');
      root.className = 'pc-layer';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.innerHTML = '<div class="pc-card"><div class="pc-top"><h2 class="pc-title"></h2>' +
        '<button type="button" class="pc-x" aria-label="Close">✕</button></div><div class="pc-body" tabindex="-1"></div></div>';
      const body = root.querySelector('.pc-body');
      const title = root.querySelector('.pc-title');
      root.setAttribute('aria-label', 'Points');
      title.textContent = 'Points';

      let entry = false;
      try { history.pushState({ [MARK]: 1 }, ''); entry = true; } catch { /* Back just leaves */ }
      // The focus goes back to the menu button on closing only for someone using the keyboard or a remote (the menu's
      // Points had the focus ring, and always on a TV): after a tap or a click it doesn't, so the game's next Enter
      // doesn't open the menu.
      const from = document.activeElement;
      const keys = document.documentElement.classList.contains('tv') || (!!from && from !== document.body && from.matches(':focus-visible'));
      const o = { root, body, entry, back: keys ? document.querySelector('.ah-waffle') : null };
      // Back took our step off: close, and leave the history alone.
      o.pop = () => { if (open === o) { o.entry = false; close(true); } };
      // The keys belong to the chart while it's open: none of them reach the game. Esc and a remote's Back close
      // it, the arrows and Page Up/Down scroll it, and Enter or OK presses the ✕ (which has the focus).
      o.key = e => {
        const k = e.key;
        if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack') { e.preventDefault(); e.stopPropagation(); close(); return; }
        const step = { ArrowDown: 60, ArrowUp: -60, PageDown: body.clientHeight * 0.85, PageUp: -body.clientHeight * 0.85, ' ': body.clientHeight * 0.85 }[k];
        if (step !== undefined && !(k === ' ' && document.activeElement && document.activeElement.tagName === 'BUTTON')) {
          e.preventDefault(); e.stopPropagation(); body.scrollBy({ top: step }); return;
        }
        if (k === 'Home' || k === 'End') { e.preventDefault(); e.stopPropagation(); body.scrollTop = k === 'Home' ? 0 : body.scrollHeight; return; }
        if (k === 'Tab') { e.preventDefault(); e.stopPropagation(); root.querySelector('.pc-x').focus(); return; }
        e.stopPropagation();
      };
      o.resize = () => fade(body);
      open = o;
      // The second tap of a double tap on Points lands here a moment later: it closes nothing. (A key or the remote's
      // OK pressing ✕ is a click with no taps counted, and always closes it.)
      const opened = performance.now();
      const settled = e => e.detail === 0 || (e.detail === 1 && performance.now() - opened > 400);
      root.querySelector('.pc-x').addEventListener('click', e => { if (settled(e)) close(); });
      root.addEventListener('click', e => { if (e.target === root && settled(e)) close(); });
      body.addEventListener('scroll', () => fade(body), { passive: true });
      window.addEventListener('keydown', o.key, true);
      window.addEventListener('popstate', o.pop);
      window.addEventListener('resize', o.resize);
      // Turning a phone changes the card's height without always firing resize at the right moment: the fade is
      // worked out again whenever the scrolling part itself changes size.
      if (typeof ResizeObserver === 'function') { o.watch = new ResizeObserver(() => { if (open === o) fade(body); }); o.watch.observe(body); }
      document.documentElement.classList.add('pc-lock');
      document.body.appendChild(root);
      tellGame(true);
      requestAnimationFrame(() => root.classList.add('pc-in'));
      root.querySelector('.pc-x').focus({ preventScroll: true });

      Promise.resolve().then(() => CHARTS[page()](env())).catch(() => null).then(chart => {
        if (open !== o) return;
        if (chart && chart.title) { title.textContent = chart.title; root.setAttribute('aria-label', chart.title); }
        render(body, chart);
        body.scrollTop = 0;
        fade(body);
      });
    }

    return { has, open: show, close: () => close(), get isOpen() { return !!open; } };
  }

  return { CHARTS, TYPED, browser };
});
