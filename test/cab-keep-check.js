'use strict';

// The three ball games of the 3D cabinet (Big Swing, ARKS Launcher, ARKS Train Station) keep a paused game as
// plain data (freeze) and take it back only if a real game could have got there (thaw). This plays real games
// with a bot, outside a browser, and at every moment along the way asks a second copy of the game to take what
// the first one would keep. A real moment that's refused would mean Back or a reload loses that game.
// The moments a bot rarely reaches are set up directly: a level cleared, the last ball on its way, the third
// out, and a ball dropped while All Aboard is still showing.
//
// It runs in its own process (test/unit.test.js starts it) and prints its checks as one line of JSON.
// The game scripts run with the real three.js math; everything drawn or heard is a stand-in.

const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
const PUB = path.join(__dirname, '..', 'public');

// Something that can be called, read and built without ever failing (a renderer, a sound, a canvas).
function standIn() {
  const f = function () {};
  const p = new Proxy(f, {
    get(t, k) { if (k === Symbol.toPrimitive) return () => 0; if (k === 'then' || k === Symbol.iterator) return undefined; if (k === 'length') return 0; return p; },
    set() { return true; }, apply() { return p; }, construct() { return p; }
  });
  return p;
}
// One copy of a game, with its own seeded random numbers.
function make(files, seed) {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const M = Object.create(Math); M.random = rnd;
  const timers = [];
  const ctx = { console, Math: M, setTimeout: fn => { timers.push(fn); return 0; }, clearTimeout() {}, performance: { now: () => 0 }, navigator: {},
    Float32Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float64Array, Uint8ClampedArray, ArrayBuffer, DataView,
    requestAnimationFrame() {}, addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1, innerWidth: 800, innerHeight: 600 };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  const node = () => ({ width: 0, height: 0, style: {}, getContext: () => standIn(), addEventListener() {}, appendChild() {}, classList: standIn(), setAttribute() {} });
  ctx.document = { createElement: node, createElementNS: node, addEventListener() {}, body: node(), documentElement: node(), querySelector: () => null };
  vm.createContext(ctx);
  const run = f => vm.runInContext(fs.readFileSync(path.join(PUB, f), 'utf8'), ctx, { filename: f });
  run('vendor/three/three.min.js');
  run('vendor/three/RoundedBoxGeometry.js');
  for (const k of ['WebGLRenderer', 'EffectComposer', 'RenderPass', 'UnrealBloomPass', 'ShaderPass', 'PMREMGenerator', 'WebGLCubeRenderTarget', 'CubeCamera']) ctx.THREE[k] = standIn();
  const base = {};
  ctx.CAB = new Proxy(base, { get(t, k) { if (k in t) return t[k]; if (typeof k === 'symbol') return undefined; return standIn(); } });
  run('cab-engine.js');
  base.software = false; base.renderer = standIn(); base.sound = standIn();
  for (const k of ['call', 'toast', 'clearCall', 'bubble', 'say', 'tint', 'shake', 'flash', 'render', 'size', 'warm']) base[k] = () => {};
  try { ctx.CAB.attach({ appendChild() {}, clientWidth: 800, clientHeight: 600, getBoundingClientRect: () => ({ width: 800, height: 600 }) }); } catch { /* drawn nowhere */ }
  for (const f of files) run(f);
  const g = base.games[base.games.length - 1];
  g.opt = {};
  (g.options || []).forEach(o => { g.opt[o.id] = o.def; });
  g.init();
  g.reset();
  return { g, rnd, flush: () => { timers.splice(0).forEach(fn => { try { fn(); } catch { /* a sound or a banner */ } }); } };
}

const H = 1 / 240;
const copy = d => JSON.parse(JSON.stringify(d));
// The same data, with a number's last digits of rounding left out (the train's place on the track is wrapped
// around the loop when it's kept).
const same = d => JSON.stringify(d, (k, v) => (typeof v === 'number' ? +v.toFixed(9) : v));
const out = [];
const ok = (label, passed) => out.push([label, !!passed]);
// Runs the game until it's over (or for at most this many seconds of the game's own time).
const toEnd = (g, secs) => { for (let i = 0; i < 240 * secs && !g.over; i++) g.update(H, true); return !!g.over; };

const GAMES = {
  'big swing': {
    files: ['cab-swing.js'], games: 3,
    act(g, r, st) { if (st.hold > 0) { st.hold -= H; if (st.hold <= 0) g.release(); } else if (g.phase === 'pitch' && !g.swingV && !g.holding && r() < 0.02) { g.press(); st.hold = 0.2 + r() * 0.7; } },
    score: g => g.runs
  },
  launcher: {
    files: ['cab-launcher.js'], games: 3,
    act(g, r, st) { if (st.hold > 0) { st.hold -= H; if (st.hold <= 0) g.release(); } else if (g.st === 'ready' && !g.holding && r() < 0.01) { g.press(); st.hold = 0.2 + r() * 1.2; } },
    score: g => g.score
  },
  'train station': {
    files: ['cab-cast.js', 'cab-train.js'], games: 2,
    act(g, r) { if (r() < 0.004) g.press(); },
    // (the train never stops moving, so its place alone isn't a new moment: a ball dropped, landed or missed is)
    moment: d => JSON.stringify([d.ups, d.left, d.score, d.lit]),
    score: g => g.score
  }
};

for (const [name, def] of Object.entries(GAMES)) {
  const B = make(def.files, 999).g;
  let checked = 0, refused = 0, changed = 0, ended = 0, first = '';
  for (let n = 0; n < def.games; n++) {
    const A = make(def.files, 1000 + n * 7919), g = A.g, st = { hold: 0 };
    let lastKey = '';
    for (let i = 0; i < 240 * 60 * 30 && !g.over; i++) {
      def.act(g, A.rnd, st);
      g.update(H, true);
      if (i % 240 === 0) A.flush();
      if (i % 8) continue;
      const d = g.freeze();
      if (!d) continue;
      const key = JSON.stringify(d), moment = def.moment ? def.moment(d) : key;
      if (moment === lastKey) continue;
      lastKey = moment; checked++;
      let took = false;
      try { took = B.thaw(copy(d)) === true; } catch { took = false; }
      if (!took) { refused++; if (!first) first = key; continue; }
      // What was taken is the same game: kept again straight away, it's the same data (a game that had already
      // ended has nothing more to keep once it's over).
      const again = B.freeze();
      if (same(again) !== same(d)) { changed++; if (!first) first = key + ' came back as ' + JSON.stringify(again); }
    }
    if (g.over) ended++;
  }
  ok(`${name}: the bot's games all ended (${ended} of ${def.games})`, ended === def.games);
  ok(`${name}: every kept moment of a real game is taken back (${checked} moments, ${refused} refused${first ? ', the first: ' + first : ''})`, checked >= 20 && refused === 0);
  ok(`${name}: a moment taken back is the same game (${changed} changed)`, changed === 0);
}

// ---- the rare moments, set up directly ----

// Big Swing: two outs, two strikes and the pitch on its way. Kept there, the pitch counts as missed: the third out.
{
  const def = GAMES['big swing'], A = make(def.files, 31), g = A.g, B = make(def.files, 32).g;
  for (let i = 0; i < 240 * 30 && g.phase !== 'pitch'; i++) g.update(H, true);
  g.runs = 1; g.on = [0, 1, 0]; g.pitches = 9; g.outs = 2; g.strikes = 2;
  const d = g.freeze();
  ok('big swing: the third strike of the third out on its way is kept as three outs and no strikes', !!d && d.outs === 3 && d.strikes === 0 && d.runs === 1);
  ok('big swing: that game is one that has already ended', !!d && g.ended(d) === true && g.ended({ outs: 2 }) === false);
  ok('big swing: it is taken back', !!d && B.thaw(copy(d)) === true);
  ok('big swing: and ends at once with its runs', toEnd(B, 5) && B.final().score === 1);
  // What the waiting game says: a strike, or strike three and an out, and nothing between pitches.
  g.outs = 0;
  ok('big swing: strike three on its way says so', g.undecided() && g.missLine(g.freeze()) === 'Your last pitch was strike three, so that\'s an out.');
  g.strikes = 1;
  ok('big swing: a pitch on its way says it counted as a strike', g.missLine(g.freeze()) === 'Your last pitch counted as a strike.');
  g.phase = 'wait';
  ok('big swing: between pitches nothing counted as missed', g.undecided() === false);
  // A hit ball still rolling is kept as a strike (the maintainer's choice).
  const C = make(def.files, 33).g;
  for (let i = 0; i < 240 * 30 && C.phase !== 'pitch'; i++) C.update(H, true);
  C.phase = 'roll';
  const r = C.freeze();
  ok('big swing: a hit ball still rolling is kept as a strike', !!r && r.strikes === 1 && r.outs === 0);
}

// ARKS Launcher: a Super Bonus (the next level, with its refill), and the last ball rolling.
{
  const def = GAMES.launcher, A = make(def.files, 41), g = A.g, B = make(def.files, 42).g;
  g.press(); for (let i = 0; i < 100; i++) g.update(H, true); g.release();
  g.passed = g.JI; g.s = g.gateObjs[g.JI].s + 0.44; g.v = 0; g.settle();
  const up = g.freeze();
  ok('launcher: a ball that has stopped did not count as missed', g.undecided() === false);
  ok('launcher: a ball stopped on the Super Bonus is kept as the next level with its refill', !!up && up.ups === 1 && up.jackpot === 200 && up.score === 200 && up.left > 0);
  ok('launcher: that game is taken back, on the next level', !!up && B.thaw(copy(up)) === true && B.level === 2 && B.left === up.left && g.ended(up) === false);
  // The last ball: every ball before it won nothing (each adds at least 25 to the jackpot).
  const L = make(def.files, 43).g;
  const balls = L.left;
  L.jackpot = 200 + 30 * (balls - 1); L.left = 1;
  L.press(); for (let i = 0; i < 100; i++) L.update(H, true); L.release(); L.update(H, true);
  const last = L.freeze();
  ok('launcher: the last ball rolling is kept as no balls left and nothing scored', L.st === 'roll' && L.undecided() && !!last && last.left === 0 && last.score === 0);
  ok('launcher: that game is one that has already ended, and it is taken back', !!last && L.ended(last) === true && B.thaw(copy(last)) === true);
  ok('launcher: and ends at once with its score', toEnd(B, 10) && B.final().score === 0);
  // A game kept before the jackpot grew faster (by 5 to 8 a ball) can still be picked up, with the jackpot it had.
  const old = { v: 1, ups: 0, left: balls - 2, score: 20, jackpot: 200 + 5 + 8, zt: 0 };
  ok('launcher: a game kept when the jackpot grew by 5 to 8 is taken back as it was', B.thaw(copy(old)) === true && B.jackpot === 213 && B.left === balls - 2);
  // What a ball that misses really adds: 25 to 40, or that and a boost of 75 to 100.
  const G = make(def.files, 44).g, grew = [];
  for (let i = 0; i < 400; i++) { const was = G.jackpot; G.passed = 0; G.settle(); grew.push(G.jackpot - was); }
  ok('launcher: a miss adds 25 to 40, and a boost 75 to 100 more', grew.every(n => (n >= 25 && n <= 40) || (n >= 100 && n <= 140)) && grew.some(n => n <= 40) && grew.some(n => n >= 100), `${Math.min(...grew)} to ${Math.max(...grew)}`);
}

// ARKS Train Station: All Aboard, the last ball on its way, and a ball dropped while All Aboard is still showing.
{
  const def = GAMES['train station'], A = make(def.files, 77), g = A.g, B = make(def.files, 999).g;
  const all = g.carObjs.reduce((a, c) => a + c.v, 0);
  const aboard = () => { g.reset(); g.carObjs.forEach(c => { c.lit = true; }); g.score = all + 250; g.left = 7; g.bonus = true; g.levelUpT = 3.6; };
  aboard();
  const up = g.freeze();
  ok('train station: All Aboard is kept as the next level, 15 balls and no car lit', !!up && up.ups === 1 && up.left === 15 && up.lit.every(b => b === 0) && up.score === all + 250);
  ok('train station: that game is taken back, on the next level', !!up && B.thaw(copy(up)) === true && B.level === 2 && B.left === 15 && g.ended(up) === false);

  // A ball dropped while All Aboard is still showing comes down on the next level. When it lights a car there,
  // the game has one car lit and all 15 balls: a real game, which has to be taken back.
  let tries = 0, landed = 0, refused = 0, freeSaid = 0, example = '';
  while (tries < 60 && landed < 3) {
    tries++;
    g.reset();
    for (let w = Math.floor(A.rnd() * 240 * 6); w > 0; w--) g.update(H, true);
    g.carObjs.forEach(c => { c.lit = true; }); g.score = all + 250; g.left = 7; g.bonus = true; g.levelUpT = 3.6;
    for (let w = Math.floor(A.rnd() * 240 * 3.4); w > 0; w--) g.update(H, true);
    if (!(g.levelUpT > 0)) continue;
    g.press();
    // (asked all the way down: the next level starts while the ball is still falling)
    if (g.undecided()) freeSaid++;
    for (let i = 0; i < 240 * 7; i++) { g.update(H, true); if (g.undecided()) freeSaid++; }
    if (g.ups !== 1 || g.ballSt || !g.carObjs.some(c => c.lit)) continue;
    landed++;
    const d = g.freeze();
    if (!d || d.left !== 15 || B.thaw(copy(d)) !== true) { refused++; example = JSON.stringify(d); }
  }
  ok(`train station: a ball dropped during All Aboard that lights a car on the next level is a game that's taken back (${landed} such games in ${tries} tries, ${refused} refused${example ? ': ' + example : ''})`, landed > 0 && refused === 0);
  ok('train station: a ball dropped during All Aboard is free, so it never counts as missed', freeSaid === 0);
  // (two cars lit with all 15 balls is still nobody's real game)
  ok('train station: two cars lit with all 15 balls is refused', B.thaw({ v: 1, ups: 1, left: 15, score: all + 250 + 80, lit: g.carObjs.map((c, i) => (i < 2 ? 1 : 0)), head: 1 }) === false);
  ok('train station: one car lit with all 15 balls on the first level is refused', B.thaw({ v: 1, ups: 0, left: 15, score: 40, lit: g.carObjs.map((c, i) => (i < 1 ? 1 : 0)), head: 1 }) === false);

  // The last ball on its way: no balls left and nothing more lit, a game that has already ended.
  g.reset();
  g.left = 1; g.press();
  for (let i = 0; i < 60; i++) g.update(H, true);
  const last = g.freeze();
  ok('train station: a ball on its way counts as missed, and one already seen missing is not said again', g.undecided() === true && (() => { const s = g.ballSt.st; g.ballSt.st = 'miss'; const u = g.undecided(); g.ballSt.st = s; return u === false; })());
  ok('train station: the last ball on its way is kept as no balls left and nothing scored', !!g.ballSt && !!last && last.left === 0 && last.score === 0 && last.lit.every(b => b === 0));
  ok('train station: that game is one that has already ended, and it is taken back', !!last && g.ended(last) === true && B.thaw(copy(last)) === true);
  ok('train station: and ends at once with its score', toEnd(B, 10) && B.final().score === 0);
}

console.log(JSON.stringify(out));
