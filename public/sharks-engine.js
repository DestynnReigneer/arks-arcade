'use strict';

// Space Sharks' rules, separate from the drawing so the tests can play it.
// The world is 360 x 540 units; the page scales it to fit.
//
// A stage: sharks swim in along curving paths, a squad at a time, and settle
// into a formation at the top. Then they peel off and dive at the ship,
// shooting on the way down, and come back in from the top if they miss. A
// hammerhead takes two hits, and now and then stops over the ship and opens a
// tow beam: a ship caught in it is carried off, and shooting that hammerhead
// frees it to fly next to the ship you have (two ships, two shots).
// Every fifth stage is a swim-by: nothing shoots, nothing can hurt the ship,
// and hitting all thirty-six pays a big bonus. The stages never end; they stop
// getting faster around stage 30.
//
// Everything random comes from a seeded generator kept in the game, so the
// same seed and the same input always play the same game.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SharksEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const W = 360, H = 540;
  const SHIP_Y = H - 46, SHIP_R = 9, TWIN = 13, SHIP_SPEED = 250, DRAG_SPEED = 620;
  const COLS = 9, CELL_X = 32, CELL_Y = 27, TOP = 78;
  const SHOT_SPEED = 540, SHOT_GAP = 0.2, TAP_GAP = 0.07;
  const SUB = 0.0125;            // the longest step taken at once, so a shot can't pass through a shark
  const FEW = 4;                 // this many sharks left and they stop going back to the formation
  const BONUS_EVERY = 5, BONUS_SQUAD = 6, BONUS_COUNT = 36, BONUS_EACH = 100, PERFECT = 7500, MAX_SHIPS = 9;
  const FIRST_EXTRA = 20000, NEXT_EXTRA = 40000;

  const KINDS = {
    // slot: shot while it sits in the formation. moving: shot anywhere else, always double.
    reef: { hp: 1, r: 10, slot: 40, moving: 80 },
    tiger: { hp: 1, r: 11, slot: 60, moving: 120 },
    hammer: { hp: 2, r: 13, slot: 150, moving: 300 }
  };

  // Each formation is rows of 9: H hammerhead, T tiger shark, R reef shark.
  const FORMATIONS = [
    { name: 'The School', rows: ['...HHH...', '.TTTTTTT.', '.TTTTTTT.', 'RRRRRRRRR', 'RRRRRRRRR'] },
    { name: 'The Wedge', rows: ['....H....', '...HTH...', '..TTTTT..', '.RRRRRRR.', 'RRRRRRRRR'] },
    { name: 'Two Schools', rows: ['.H.....H.', 'TTT...TTT', 'TTT...TTT', 'RRRR.RRRR', 'RRRR.RRRR'] },
    { name: 'The Diamond', rows: ['....H....', '..HTTTH..', '.TTRRRTT.', '..RRRRR..', '...RRR...'] },
    { name: 'The Wall', rows: ['H.H.H.H.H', 'TTTTTTTTT', 'R.R.R.R.R', 'RRRRRRRRR', '.R.R.R.R.'] },
    { name: 'The Jaws', rows: ['HH.....HH', 'TTT...TTT', '.TTT.TTT.', '..RRRRR..', 'RRR...RRR'] }
  ];

  // Ways in, as points a squad swims through before heading for its place. Each has a mirror image.
  const WAYS_IN = [
    [[0.42 * W, -24], [0.42 * W, 90], [0.14 * W, 220], [0.24 * W, 335], [0.47 * W, 320], [0.5 * W, 235]],
    [[-24, 430], [95, 405], [185, 325], [140, 240], [72, 290], [135, 345], [200, 280]],
    [[0.2 * W, -24], [0.2 * W, 150], [0.5 * W, 300], [0.8 * W, 200], [0.6 * W, 140]],
    [[-24, 300], [70, 320], [150, 380], [230, 330], [200, 240], [140, 250]]
  ];
  // Ways through, for a swim-by: in one side and out another.
  const WAYS_THROUGH = [
    [[0.4 * W, -24], [0.4 * W, 150], [0.2 * W, 300], [0.5 * W, 385], [0.8 * W, 300], [0.6 * W, 150], [0.6 * W, -30]],
    [[-24, 300], [110, 265], [180, 165], [250, 260], [180, 345], [112, 262], [240, 125], [W + 30, 85]],
    [[0.25 * W, -24], [0.3 * W, 200], [0.7 * W, 330], [0.75 * W, 200], [0.5 * W, 120], [0.25 * W, 220], [0.2 * W, 400], [-30, 430]],
    [[-24, 120], [120, 140], [250, 220], [270, 330], [180, 380], [90, 330], [110, 220], [240, 140], [W + 30, 120]],
    [[0.5 * W, -24], [0.5 * W, 120], [0.15 * W, 250], [0.5 * W, 390], [0.85 * W, 250], [0.5 * W, 120], [0.5 * W, -30]]
  ];

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const isBonus = stage => stage % BONUS_EVERY === 0;
  // The number of fighting stages before this one, which picks the formation.
  const fights = stage => stage - 1 - Math.floor((stage - 1) / BONUS_EVERY);
  const formationOf = stage => FORMATIONS[fights(stage) % FORMATIONS.length];
  const stageName = stage => (isBonus(stage) ? 'Swim-by' : formationOf(stage).name);

  // How hard a stage is. Everything levels off, so stage 300 is stage 30 with a bigger number.
  function tune(stage) {
    const s = Math.min(Math.max(1, stage), 30);
    return {
      swim: 185 + s * 5,                              // along a path
      dive: 165 + s * 4.5,
      bullet: 185 + s * 4.5,
      every: Math.max(0.5, 2.3 - s * 0.075),          // seconds between dives
      divers: Math.min(2 + Math.floor(s / 3), 7),     // diving at once
      shots: s < 5 ? 1 : s < 12 ? 2 : 3,              // bullets a diver has
      entryShots: s < 4 ? 0 : Math.min(0.05 + s * 0.012, 0.35),   // the chance one shoots on the way in
      beam: s < 2 ? 0 : 0.45                          // the chance a hammerhead opens its beam when it could
    };
  }

  function mulberry(seed) {
    let a = seed >>> 0;
    const next = () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    // Where the generator is: mulberry(next.at()) carries on with the same numbers.
    next.at = () => a;
    return next;
  }

  // A smooth curve through the points, kept as short straight pieces with the distance along it.
  function spline(points, step = 6) {
    const pts = points.map(p => (Array.isArray(p) ? { x: p[0], y: p[1] } : p));
    const P = i => pts[clamp(i, 0, pts.length - 1)];
    const out = [];
    let len = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
      const n = Math.max(4, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / step));
      for (let s = i === 0 ? 0 : 1; s <= n; s++) {
        const t = s / n, t2 = t * t, t3 = t2 * t;
        const f = (a, b, c, d) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
        const x = f(p0.x, p1.x, p2.x, p3.x), y = f(p0.y, p1.y, p2.y, p3.y);
        if (out.length) len += Math.hypot(x - out[out.length - 1].x, y - out[out.length - 1].y);
        out.push({ x, y, d: len });
      }
    }
    return { pts: out, len, from: pts.map(p => [p.x, p.y]) };
  }
  const mirror = points => points.map(p => [W - p[0], p[1]]);

  // Where a swimmer is, d units along its path. The swimmer remembers where it was (pi), so this only looks ahead.
  function along(e, d) {
    const a = e.path.pts;
    let i = e.pi || 0;
    while (i < a.length - 2 && a[i + 1].d < d) i++;
    e.pi = i;
    const p = a[i], q = a[i + 1], span = q.d - p.d || 1, t = clamp((d - p.d) / span, 0, 1);
    return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
  }

  function slotOf(g, e) {
    return { x: W / 2 + (e.col - (COLS - 1) / 2) * CELL_X * g.spread + g.sway, y: TOP + e.row * CELL_Y };
  }

  function create(opts = {}) {
    const g = {
      rng: mulberry(opts.seed == null ? (Date.now() ^ (Math.random() * 0x7fffffff)) : opts.seed),
      stage: 0, score: 0, ships: 3, nextExtra: FIRST_EXTRA,
      shots: 0, hits: 0, kills: 0, perfects: 0,
      player: { x: W / 2, alive: true, twin: false, inv: 0, dead: 0, cool: 0 },
      enemies: [], pshots: [], bullets: [],
      captive: null, haul: null, rescue: null,
      sway: 0, spread: 1, time: 0, diveT: 0, phase: 'intro', phaseT: 0,
      bonus: false, bonusHits: 0, lastBonus: 0, nextId: 1, events: []
    };
    loadStage(g, opts.stage || 1);
    return g;
  }

  function loadStage(g, stage) {
    g.stage = stage;
    g.bonus = isBonus(stage);
    g.T = tune(stage);
    g.enemies = []; g.bullets = []; g.pshots = [];
    g.bonusHits = 0; g.captive = null; g.haul = null;
    g.phase = 'intro'; g.phaseT = 1.6;
    g.diveT = 1.2;
    const T = g.T;
    const gap = 24 / T.swim;
    if (g.bonus) {
      for (let s = 0; s < BONUS_COUNT / BONUS_SQUAD; s++) {
        const way = WAYS_THROUGH[(s + Math.floor(stage / BONUS_EVERY)) % WAYS_THROUGH.length];
        const paths = [spline(way), spline(mirror(way))];
        const split = s % 2 === 1;      // every other squad comes in from both sides at once
        for (let j = 0; j < BONUS_SQUAD; j++) {
          const kind = s === 5 ? 'hammer' : s % 2 ? 'tiger' : 'reef';
          g.enemies.push(swimmer(g, kind, 0, 0, split ? paths[j % 2] : paths[0], s * (3.1 * 190 / T.swim + 0.5) + (split ? Math.floor(j / 2) : j) * gap, true));
        }
      }
    } else {
      const rows = formationOf(stage).rows;
      const all = [];
      rows.forEach((row, r) => [...row].forEach((ch, c) => {
        const kind = ch === 'H' ? 'hammer' : ch === 'T' ? 'tiger' : ch === 'R' ? 'reef' : null;
        if (kind) all.push({ kind, row: r, col: c });
      }));
      const size = 8;
      for (let s = 0; s * size < all.length; s++) {
        const way = WAYS_IN[(s + stage) % WAYS_IN.length];
        const flip = (s + stage) % 2 === 1;
        const paths = [spline(flip ? mirror(way) : way), spline(flip ? way : mirror(way))];
        const split = (s + stage) % 3 === 0;
        all.slice(s * size, s * size + size).forEach((a, j) => {
          const e = swimmer(g, a.kind, a.row, a.col, split ? paths[j % 2] : paths[0], s * (2.1 * 190 / T.swim + 0.35) + (split ? Math.floor(j / 2) : j) * gap, false);
          e.entryShot = g.rng() < T.entryShots;
          g.enemies.push(e);
        });
      }
    }
    g.events.push({ t: 'stage', stage, bonus: g.bonus, name: stageName(stage) });
  }

  function swimmer(g, kind, row, col, path, delay, through) {
    const p = path.pts[0];
    return {
      id: g.nextId++, kind, row, col, hp: KINDS[kind].hp, r: KINDS[kind].r,
      state: 'wait', delay, path, pi: 0, d: 0, x: p.x, y: p.y, ang: Math.PI / 2,
      through, captive: false, shots: 0, nextShotY: 0, t: 0, entryShot: false
    };
  }

  const alive = g => g.enemies.filter(e => e.state !== 'dead');
  const fleet = g => (g.player.twin ? [g.player.x - TWIN, g.player.x + TWIN] : [g.player.x]);

  // ---- one step -----------------------------------------------------------------------------
  // input: { move: -1 | 0 | 1, x: where a finger wants the ship, fire: pressed just now, hold: held down }
  function step(g, dt, input = {}) {
    g.events = [];
    if (g.phase === 'over') return g;
    let left = Math.min(dt, 0.1), first = true;
    while (left > 1e-9) {
      const h = Math.min(SUB, left);
      left -= h;
      tick(g, h, first ? input : { ...input, fire: false });
      first = false;
      if (g.phase === 'over') break;
    }
    return g;
  }

  function tick(g, dt, input) {
    const p = g.player, T = g.T;
    g.time += dt;
    g.sway = Math.sin(g.time * 0.9) * 16;
    g.spread = g.phase === 'attack' ? 1 + 0.07 * (0.5 - 0.5 * Math.cos((g.time - g.attackAt) * 1.3)) : 1;

    // phases
    if (g.phase === 'intro') {
      g.phaseT -= dt;
      if (g.phaseT <= 0) g.phase = g.bonus ? 'bonus' : 'enter';
    } else if (g.phase === 'cleared' || g.phase === 'tally') {
      g.phaseT -= dt;
      if (g.phaseT <= 0) loadStage(g, g.stage + 1);
    } else if (g.phase === 'ending') {
      g.phaseT -= dt;
      if (g.phaseT <= 0) { g.phase = 'over'; g.events.push({ t: 'over' }); return; }
    }

    // the ship
    if (p.alive) {
      const lo = 16 + (p.twin ? TWIN : 0), hi = W - lo;
      if (input.x != null) p.x += clamp(input.x - p.x, -DRAG_SPEED * dt, DRAG_SPEED * dt);
      else if (input.move) p.x += input.move * SHIP_SPEED * dt;
      p.x = clamp(p.x, lo, hi);
      p.inv = Math.max(0, p.inv - dt);
      p.cool = Math.max(0, p.cool - dt);
      const room = g.pshots.length < (p.twin ? 4 : 2);
      const canFire = g.phase !== 'intro' && g.phase !== 'cleared' && g.phase !== 'tally' && g.phase !== 'ending';
      if (canFire && room && ((input.fire && p.cool <= SHOT_GAP - TAP_GAP) || (input.hold && p.cool <= 0))) {
        for (const x of fleet(g)) { g.pshots.push({ x, y: SHIP_Y - 12 }); g.shots++; }
        p.cool = SHOT_GAP;
        g.events.push({ t: 'shot' });
      }
    } else if (g.phase !== 'ending' && !g.haul) {
      p.dead -= dt;
      if (p.dead <= 0 && g.ships > 0 && !g.enemies.some(e => e.state === 'dive' && e.y > 300)) {
        p.alive = true; p.twin = false; p.x = W / 2; p.inv = 2.5; p.cool = 0;
        g.diveT = Math.max(g.diveT, 1.4);      // nobody dives at a ship that only just came out
        g.events.push({ t: 'ready' });
      }
    }

    // a ship being carried up to a hammerhead
    if (g.haul) {
      const e = g.enemies.find(x => x.id === g.haul.id);
      g.haul.t += dt;
      if (!e || e.state === 'dead') {
        // The hammerhead was shot while it was still pulling: the ship drops straight back.
        const k = clamp(g.haul.t / g.haul.dur, 0, 1);
        g.rescue = { x: g.haul.x, y: SHIP_Y - (SHIP_Y - 330) * k, t: 0, dur: 1.2 };
        g.haul = null;
      } else if (g.haul.t >= g.haul.dur) {
        e.captive = true; g.captive = e.id; e.state = 'home';
        g.haul = null;
        if (g.ships <= 0) { g.phase = 'ending'; g.phaseT = 1.2; } else p.dead = 0.9;
      }
    }
    // a freed ship coming down to join
    if (g.rescue) {
      const r = g.rescue;
      r.t += dt;
      const k = clamp(r.t / r.dur, 0, 1), goal = p.alive ? p.x + TWIN : W / 2;
      r.x += (goal - r.x) * Math.min(1, dt * 5);
      r.y += (SHIP_Y - r.y) * Math.min(1, dt * (2 + 6 * k));
      if (p.alive) p.inv = Math.max(p.inv, 0.6);
      if (r.t >= r.dur) {
        g.rescue = null;
        if (p.alive && !p.twin) { p.twin = true; p.x = clamp(p.x, 16 + TWIN, W - 16 - TWIN); g.events.push({ t: 'twin' }); }
        else { g.ships = Math.min(MAX_SHIPS, g.ships + 1); g.events.push({ t: 'extra' }); }
        if (g.phase === 'ending') g.phase = 'attack';     // it came back in time: the game goes on
      }
    }

    // the ship's shots
    for (const s of g.pshots) s.y -= SHOT_SPEED * dt;
    g.pshots = g.pshots.filter(s => s.y > -10);

    // the sharks
    const calm = !p.alive || !!g.haul || !!g.rescue;
    const living = alive(g);
    const few = !g.bonus && g.phase === 'attack' && living.length <= FEW;
    for (const e of living) moveShark(g, e, dt, few && !calm);

    if (g.phase === 'enter' && living.every(e => e.state === 'slot')) { g.phase = 'attack'; g.attackAt = g.time; g.diveT = 0.8; }
    if (g.phase === 'attack' && !calm) {
      g.diveT -= dt;
      const diving = living.filter(e => e.state === 'dive' || e.state === 'tow' || e.state === 'beam').length;
      if (g.diveT <= 0 && diving < T.divers) {
        g.diveT = T.every * (0.7 + g.rng() * 0.6);
        const ready = living.filter(e => e.state === 'slot');
        if (ready.length) launch(g, ready[Math.floor(g.rng() * ready.length)]);
      }
    }

    // bullets
    for (const b of g.bullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
    g.bullets = g.bullets.filter(b => b.y < H + 10 && b.x > -10 && b.x < W + 10);

    // shots against sharks
    for (const s of g.pshots) {
      for (const e of living) {
        if (e.state === 'dead' || e.state === 'wait' || s.gone) continue;
        if (Math.abs(s.x - e.x) < e.r && Math.abs(s.y - e.y) < e.r + 5) { s.gone = true; g.hits++; hit(g, e); }
      }
    }
    g.pshots = g.pshots.filter(s => !s.gone);

    // things against the ship
    if (p.alive && p.inv <= 0 && !g.bonus) {
      const xs = fleet(g);
      let struck = -1;
      for (const b of g.bullets) {
        const i = xs.findIndex(x => Math.abs(b.x - x) < SHIP_R && Math.abs(b.y - SHIP_Y) < SHIP_R + 2);
        if (i >= 0) { struck = i; b.y = H + 99; break; }
      }
      if (struck < 0) {
        for (const e of living) {
          if (e.state !== 'dive' && e.state !== 'path' && e.state !== 'home') continue;
          const i = xs.findIndex(x => Math.hypot(e.x - x, e.y - SHIP_Y) < e.r + SHIP_R - 3);
          if (i >= 0) { struck = i; hit(g, e, true); break; }
        }
      }
      if (struck >= 0) lose(g, struck);
      // a tow beam that's open
      if (p.alive && !p.twin && !g.haul && g.captive == null) {
        const e = living.find(x => x.state === 'beam' && x.t > BEAM_WARM && x.t < BEAM_WARM + BEAM_OPEN);
        if (e && Math.abs(p.x - e.x) < BEAM_HALF) {
          p.alive = false; g.ships--;
          e.state = 'haul';
          g.haul = { id: e.id, x: p.x, t: 0, dur: 1.3 };
          g.bullets = [];
          g.events.push({ t: 'captured' });
        }
      }
    }

    // the stage is done
    if (g.phase === 'attack' && !alive(g).length) {
      g.phase = 'cleared'; g.phaseT = 1.8; g.bullets = [];
      g.events.push({ t: 'cleared', stage: g.stage });
    } else if (g.phase === 'bonus' && !alive(g).length) {
      const perfect = g.bonusHits === BONUS_COUNT;
      g.lastBonus = perfect ? PERFECT : g.bonusHits * BONUS_EACH;
      if (perfect) g.perfects++;
      g.phase = 'tally'; g.phaseT = 3.2;
      g.events.push({ t: 'tally', hits: g.bonusHits, total: BONUS_COUNT, bonus: g.lastBonus, perfect });
      add(g, g.lastBonus);
    }
  }

  const BEAM_Y = 300, BEAM_WARM = 0.9, BEAM_OPEN = 2.4, BEAM_HALF = 34;

  function moveShark(g, e, dt, restless) {
    const T = g.T, p = g.player, was = { x: e.x, y: e.y };
    if (e.state === 'wait') {
      if (g.phase === 'intro') return;
      e.delay -= dt;
      if (e.delay <= 0) e.state = 'path';
      return;
    }
    if (e.state === 'path') {
      e.d += T.swim * dt;
      Object.assign(e, along(e, e.d));
      if (e.entryShot && e.y > 170 && e.y < 300) { e.entryShot = false; shoot(g, e); }
      if (e.d >= e.path.len) {
        if (e.through) { e.state = 'dead'; return; }
        e.state = 'home';
      }
    } else if (e.state === 'home') {
      const s = slotOf(g, e), dx = s.x - e.x, dy = s.y - e.y, dist = Math.hypot(dx, dy), go = T.swim * dt;
      if (dist <= go + 0.5) { e.x = s.x; e.y = s.y; e.state = 'slot'; }
      else { e.x += dx / dist * go; e.y += dy / dist * go; }
    } else if (e.state === 'slot') {
      Object.assign(e, slotOf(g, e));
      e.ang += (Math.PI / 2 - e.ang) * Math.min(1, dt * 8);
      return;
    } else if (e.state === 'dive' || e.state === 'tow') {
      e.d += T.dive * dt;
      Object.assign(e, along(e, e.d));
      if (e.state === 'dive' && e.shots > 0 && e.y >= e.nextShotY && e.y < 350 && p.alive) { e.shots--; e.nextShotY = e.y + 55; shoot(g, e); }
      if (e.d >= e.path.len) {
        if (e.state === 'tow') { e.state = 'beam'; e.t = 0; g.events.push({ t: 'beam', id: e.id }); }
        else {
          // out the bottom, back in at the top
          const s = slotOf(g, e);
          e.x = s.x; e.y = -24;
          if (restless) dive(g, e); else e.state = 'home';
        }
      }
    } else if (e.state === 'beam') {
      e.t += dt;
      e.ang = Math.PI / 2;
      if (e.t >= BEAM_WARM + BEAM_OPEN + 0.3) {
        e.path = spline([[e.x, e.y], [e.x + (e.x < W / 2 ? 30 : -30), e.y + 90], [e.x, H + 30]]);
        e.pi = 0; e.d = 0; e.shots = 0; e.state = 'dive';
      }
      return;
    } else if (e.state === 'haul') {
      e.ang = Math.PI / 2;
      return;
    }
    if (e.x !== was.x || e.y !== was.y) e.ang = Math.atan2(e.y - was.y, e.x - was.x);
  }

  // A shark leaves the formation. A hammerhead may go for the ship with its beam, or take a tiger or two along.
  function launch(g, e) {
    const p = g.player, T = g.T;
    if (e.kind === 'hammer') {
      const beamBusy = g.enemies.some(x => x.state === 'tow' || x.state === 'beam' || x.state === 'haul');
      if (!e.captive && g.captive == null && !p.twin && !beamBusy && g.rng() < T.beam) {
        const bx = clamp(p.x + (g.rng() - 0.5) * 40, 40, W - 40), side = e.x < bx ? -1 : 1;
        e.path = spline([[e.x, e.y], [e.x + side * 24, e.y - 20], [e.x + side * 50, e.y + 30], [bx + side * 30, BEAM_Y - 70], [bx, BEAM_Y]]);
        e.pi = 0; e.d = 0; e.state = 'tow';
        g.events.push({ t: 'dive', kind: e.kind });
        return;
      }
      const mates = g.enemies.filter(x => x.state === 'slot' && x.kind === 'tiger' && x.row === e.row + 1 && Math.abs(x.col - e.col) <= 1).slice(0, 2);
      mates.forEach((m, i) => dive(g, m, (i ? 1 : -1) * 22, 16));
    }
    dive(g, e);
  }

  function dive(g, e, offX = 0, offY = 0) {
    const T = g.T, px = g.player.x + offX;
    const side = e.x < W / 2 ? -1 : 1;
    const cx = v => clamp(v, 18, W - 18);
    const pts = [[e.x, e.y], [e.x + side * 26, e.y - 22 - offY], [cx(e.x + side * 54), e.y + 18]];
    if (e.kind === 'reef') pts.push([cx(px + side * 70), 250], [cx(px - side * 10), 400], [cx(px - side * 60), H + 30]);
    else if (e.kind === 'tiger') pts.push([cx(px - side * 60), 220], [cx(px + side * 50), 330], [cx(px - side * 30), 430], [cx(px), H + 30]);
    else pts.push([cx(px + side * 30), 260], [cx(px), 400], [cx(px - side * 20), H + 30]);
    e.path = spline(pts);
    e.pi = 0; e.d = 0; e.state = 'dive';
    e.shots = T.shots; e.nextShotY = 135 + g.rng() * 40;
    g.events.push({ t: 'dive', kind: e.kind });
  }

  function shoot(g, e) {
    const T = g.T, time = Math.max(0.4, (SHIP_Y - e.y) / T.bullet);
    g.bullets.push({ x: e.x, y: e.y + e.r, vx: clamp((g.player.x - e.x) / time * 0.85, -95, 95), vy: T.bullet });
    g.events.push({ t: 'bullet' });
  }

  function add(g, points) {
    g.score += points;
    while (g.score >= g.nextExtra) {
      g.nextExtra += NEXT_EXTRA;
      if (g.ships < MAX_SHIPS) { g.ships++; g.events.push({ t: 'extra' }); }
    }
  }

  // A shark is hit by a shot, or rammed by the ship (which always finishes it).
  function hit(g, e, rammed) {
    e.hp = rammed ? 0 : e.hp - 1;
    if (e.hp > 0) { g.events.push({ t: 'hurt', x: e.x, y: e.y }); return; }
    const moving = e.state !== 'slot';
    // In a swim-by the sharks are counted, and paid for when it's over.
    const points = g.bonus ? 0 : KINDS[e.kind][moving ? 'moving' : 'slot'];
    const wasHauling = e.state === 'haul';
    e.state = 'dead';
    g.kills++;
    if (g.bonus) g.bonusHits++;
    g.events.push({ t: 'kill', kind: e.kind, x: e.x, y: e.y, points, moving });
    add(g, points);
    if (e.captive) {
      e.captive = false; g.captive = null;
      g.rescue = { x: e.x, y: e.y - 18, t: 0, dur: 1.6 };
      g.events.push({ t: 'rescue' });
    } else if (wasHauling) g.events.push({ t: 'rescue' });
  }

  // The ship (or one of the two) is hit.
  function lose(g, which) {
    const p = g.player, xs = fleet(g);
    g.events.push({ t: 'died', x: xs[which], y: SHIP_Y, twin: p.twin });
    if (p.twin) {
      p.twin = false; p.x = xs[1 - which]; p.inv = 1;
      return;
    }
    p.alive = false; g.ships--;
    g.bullets = [];
    if (g.ships <= 0 && !g.rescue) { g.phase = 'ending'; g.phaseT = 1.4; } else p.dead = 1.8;
  }

  const hitRate = g => (g.shots ? Math.round(g.hits / g.shots * 100) : 0);

  // ---- a paused game ---------------------------------------------------------------------
  // freeze(g) is the whole game as plain data (it goes through JSON), and thaw(data) is that game again, playing
  // on exactly as it would have. A path is kept as the points it curves through and drawn again; the stage's
  // speeds are worked out again from the stage number. thaw answers null for anything that isn't a game this
  // version froze, since what it reads has been sitting in storage.
  const FROZEN = 1;
  const STATES = ['wait', 'path', 'home', 'slot', 'dive', 'tow', 'beam', 'haul', 'dead'];
  const PHASES = ['intro', 'enter', 'attack', 'cleared', 'bonus', 'tally', 'ending', 'over'];
  // A number is only taken within a range: what's read here sets how long loops run and how far paths reach.
  const num = (v, lo = -1e6, hi = 1e6) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  const onField = v => num(v, -600, 1200);

  function freeze(g) {
    const { rng, T, events, enemies, ...rest } = g;
    return {
      v: FROZEN, seed: rng.at(), ...rest,
      enemies: enemies.map(({ path, ...e }) => ({ ...e, path: e.state === 'dead' ? null : path.from }))
    };
  }

  function thaw(data) {
    try {
      const d = JSON.parse(JSON.stringify(data));
      if (!d || d.v !== FROZEN || !num(d.seed, 0, 0xFFFFFFFF)) return null;
      const { v, seed, ...g } = d;
      const whole = ['stage', 'score', 'ships', 'nextExtra', 'shots', 'hits', 'kills', 'perfects', 'bonusHits', 'lastBonus', 'nextId'];
      const real = ['sway', 'spread', 'time', 'diveT', 'phaseT'];
      if (!whole.every(k => Number.isInteger(g[k]) && g[k] >= 0 && g[k] <= 1e9) || !real.every(k => num(g[k]))) return null;
      if (g.stage < 1 || g.stage > 1e6 || g.ships > MAX_SHIPS || !PHASES.includes(g.phase) || g.phase === 'over') return null;
      // The next extra ship is always ahead of the score, by no more than the gap between two of them.
      if (g.nextExtra <= g.score || g.nextExtra > g.score + NEXT_EXTRA + FIRST_EXTRA) return null;
      const p = g.player;
      if (!p || !onField(p.x) || !['inv', 'dead', 'cool'].every(k => num(p[k], -1, 1e4))) return null;
      if (g.attackAt !== undefined && !num(g.attackAt)) return null;
      p.x = clamp(p.x, SHIP_R, W - SHIP_R); p.alive = !!p.alive; p.twin = !!p.twin;
      if (!Array.isArray(g.enemies) || g.enemies.length > 80 || !Array.isArray(g.pshots) || g.pshots.length > 40 || !Array.isArray(g.bullets) || g.bullets.length > 200) return null;
      if (![...g.pshots, ...g.bullets].every(b => b && onField(b.x) && onField(b.y))) return null;
      if (!g.bullets.every(b => num(b.vx, -2000, 2000) && num(b.vy, -2000, 2000))) return null;
      for (const e of g.enemies) {
        if (!e || !Object.hasOwn(KINDS, e.kind) || !STATES.includes(e.state) || !['id', 'd', 'ang'].every(k => num(e[k]))) return null;
        // Where it sits in the formation, and its small counters: each within what a game can hold.
        if (!num(e.row, 0, 9) || !num(e.col, 0, COLS - 1) || !num(e.hp, 0, 3) || !num(e.shots, 0, 5) || !num(e.t, -5, 600) || !num(e.delay, -5, 600) || !onField(e.nextShotY)) return null;
        if (!onField(e.x) || !onField(e.y) || e.d < 0 || e.d > 20000) return null;
        e.r = KINDS[e.kind].r;
        if (e.state === 'dead') { e.path = { pts: [{ x: e.x, y: e.y, d: 0 }, { x: e.x, y: e.y, d: 0 }], len: 0, from: [] }; continue; }
        if (!Array.isArray(e.path) || e.path.length < 2 || e.path.length > 12 || !e.path.every(q => Array.isArray(q) && onField(q[0]) && onField(q[1]))) return null;
        e.path = spline(e.path);
        e.pi = 0;
      }
      const ids = g.enemies.map(e => e.id);
      if (g.haul && !(ids.includes(g.haul.id) && onField(g.haul.x) && num(g.haul.t) && num(g.haul.dur))) return null;
      if (g.rescue && !(onField(g.rescue.x) && onField(g.rescue.y) && num(g.rescue.t) && num(g.rescue.dur))) return null;
      if (g.captive != null && !ids.includes(g.captive)) return null;
      g.bonus = isBonus(g.stage);
      g.T = tune(g.stage);
      g.rng = mulberry(seed);
      g.events = [];
      return g;
    } catch { return null; }
  }

  return {
    W, H, SHIP_Y, SHIP_R, SHIP_SPEED, DRAG_SPEED, TWIN, COLS, KINDS, FORMATIONS, WAYS_IN, WAYS_THROUGH, BONUS_EVERY, BONUS_COUNT, BONUS_EACH, PERFECT, FIRST_EXTRA, NEXT_EXTRA,
    BEAM_Y, BEAM_WARM, BEAM_OPEN, BEAM_HALF,
    create, step, tune, isBonus, stageName, formationOf, slotOf, fleet, alive, hitRate, spline, loadStage, freeze, thaw
  };
});
