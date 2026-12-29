'use strict';

// Corpo Run: a shooter over a neon city, 20 levels with a boss at the end of each. This is the game and its page. The
// levels and numbers are in corporun-data.js, the city in corporun-city.js, the ships in corporun-art.js and the music
// in corporun-sound.js.
//
// Everything happens on a field 900 units tall and 440 to 1080 wide (W), whatever the size of the screen.

(() => {
  const { $ } = ArcadeKit;
  const { TAU, H, clamp, lerp, rnd, pick, seeded, LEVELS, bossHP, gunCap, BOSS, PAY } = CorpoData;
  const { ART, buildArt, shade, INK, PINK, TEAL, GOLD, VIO, RED } = CorpoArt;
  const City = CorpoCity, Snd = CorpoSound;
  const MAX_SCORE = 30000000;   // the leaderboard's own limit (arcade/scores.js)

  // ---------- the game ----------
  let W = 640, S = 1, OX = 0, stageW = 640, stageH = 900, cx;
  let mode = 'title', T = 0, lvT = 0, level = 1, waves = [], waveI = 0, waveEnd = 0, boss = null, slow = 0, shake = 0, flash = 0, flashC = '#fff', banner = null, stopT = 0;
  let foes = [], shots = [], es = [], beams = [], drops = [], bits = [], texts = [], rings = [], drains = [];
  const keys = {}, stick = { x: 0, y: 0 }, drag = { x: 0, y: 0 };
  // The two choices on the pause card stay on the device.
  const recall = (k, d) => { try { const v = localStorage.getItem('corporun.' + k); return v === null ? d : v === 'yes'; } catch { return d; } };
  const remember = (k, v) => { try { localStorage.setItem('corporun.' + k, v ? 'yes' : 'no'); } catch { /* private mode */ } };
  const opt = { shake: recall('shake', !matchMedia('(prefers-reduced-motion: reduce)').matches), assist: recall('assist', false) };
  let P = null, run = null;
  const HULL = 3, REGEN_WAIT = 3.2;
  const newShip = () => ({ x: W / 2, y: H + 90, vx: 0, vy: 0, sh: 100, hull: HULL, safe: 2.4, since: 9, inv: 0, gun: 1, fast: 0, wing: 0, fire: 0, emp: 2, empT: 0, lance: 0, salvo: 0, rail: 0, sal: 0, salT: 0, tilt: 0, dead: false, down: false, hits: 0 });
  const newRun = n => ({ start: n, score: 0, save: 0, half: false, saved: null, paid: false, mult: 1, chain: 0, chainT: 0, best: 1, bosses: 0, kills: 0, level: n });

  const FOE = { gnat: { hp: 2, r: 21, cr: .5 }, kite: { hp: 4, r: 21, cr: .7 }, cruiser: { hp: 28, r: 40, cr: 6 }, hauler: { hp: 48, r: 48, cr: 22 }, spindle: { hp: 10, r: 24, cr: 3 }, mine: { hp: 7, r: 23, cr: 1 }, splitter: { hp: 15, r: 33, cr: 2 }, missile: { hp: 2, r: 13, cr: 0 } };
  const K = () => (level - 1) / 19; // 0 at level 1, 1 at level 20

  function spawn(type, x, y, o = {}) {
    const d = FOE[type]; const f = Object.assign({ type, d, x, y, vx: 0, vy: 0, t: 0, hp: d.hp * (1 + .04 * (level - 1)), r: d.r, hit: 0, a: 0, plan: 'weave', fire: rnd(.5, 1.8), dead: false, x0: x }, o); f.max = f.hp; foes.push(f); return f;
  }
  function foeShot(x, y, a, v, art = 'orb', o) { if (es.length < 420) es.push(Object.assign({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, art, r: art === 'orbb' ? 11 : 6.5, t: 0 }, o)); }
  function beam(o) { beams.push(Object.assign({ t: 0, w: 30, rot: 0 }, o)); Snd.play('laser'); }

  // ----- waves -----
  function buildWaves(n) {
    const r = seeded(n * 6151 + 3), L = LEVELS[n - 1], ev = [], k = K(), R = (a, b) => a + r() * (b - a); let t = 1.6;
    const at = (dt, f) => ev.push({ t: t + dt, f }); const has = x => L.foes.includes(x);
    const squad = (type, cnt, side) => { // They swoop in on a curve, take a place in the formation, then peel off and dive
      const cols = Math.min(cnt, Math.max(4, Math.floor(W / 95))), rowY = R(110, 200), looping = r() < .5;
      for (let i = 0; i < cnt; i++) at(i * .13, () => { const c = i % cols, rw = Math.floor(i / cols), n2 = Math.min(cols, cnt - rw * cols); spawn(type, side < 0 ? -40 : W + 40, 0, { plan: 'squad', side, looping, sx: W / 2 + (c - (n2 - 1) / 2) * Math.min(86, (W - 90) / cols), sy: rowY + rw * 66, wait: 2.1 + i * .3 + rnd(.4), laps: n > 6 ? 2 : 1 }); }); };
    const vee = (type, cnt) => { const cxx = R(.28, .72); for (let i = 0; i < cnt; i++) { const o = i - (cnt - 1) / 2; at(Math.abs(o) * .16, () => spawn(type, clamp(W * cxx + o * 62, 26, W - 26), -40, { plan: 'weave', vy: 215 + 70 * k, amp: 34, ph: 0 })); } };
    const snake = (type, cnt) => { const x = R(.22, .78), amp = R(60, 150); for (let i = 0; i < cnt; i++) at(i * .19, () => spawn(type, W * x, -40, { plan: 'weave', vy: 205 + 60 * k, amp: Math.min(amp, W * .2), ph: 0 })); };
    const cross = (type, cnt) => { const s = r() < .5 ? -1 : 1, y = R(90, 330); for (let i = 0; i < cnt; i++) at(i * .2, () => spawn(type, s < 0 ? -40 : W + 40, y + (i % 2) * 46, { plan: 'cross', vx: -s * (270 + 80 * k) })); };
    const rush = cnt => { for (let i = 0; i < cnt; i++) at(i * .3, () => spawn('kite', rnd(40, W - 40), -40, { plan: 'dive' })); };
    const heavy = (type, x) => at(0, () => spawn(type, W * x, -70, { plan: 'hover', hx: W * x, hy: rnd(130, 250) }));
    const total = 13 + Math.round(n * .45), small = has('gnat') ? 'gnat' : 'kite'; let haul = 0;
    for (let i = 0; i < total; i++) {
      const cnt = 5 + Math.round(k * 5 + r() * 2), p = i / total, q = r(); const side = r() < .5 ? -1 : 1;
      if (i === 0) snake(small, 6);
      else if (haul < 2 && p > .32 + haul * .36) { haul++; at(0, () => spawn('hauler', W * R(.3, .7), -80, { plan: 'haul', vy: 74 })); cross(small, 4); }
      else if (q < .3) { squad(small, cnt + 1, side); if (k > .35 && r() < .6) squad('kite', 4, -side); }
      else if (q < .42) vee(has('kite') && r() < .5 ? 'kite' : small, cnt | 1);
      else if (q < .52) snake(small, cnt + 1);
      else if (q < .62) cross(has('kite') ? 'kite' : small, cnt);
      else if (q < .72 && has('cruiser')) { heavy('cruiser', R(.25, .75)); if (k > .45) heavy('cruiser', R(.15, .85)); vee(small, 5); }
      else if (q < .82 && has('spindle')) { heavy('spindle', .16); heavy('spindle', .84); if (k > .6) heavy('spindle', .5); snake(small, 4); }
      else if (q < .9 && has('mine')) { for (let j = 0; j < 4 + 4 * k; j++) at(j * .28, () => spawn('mine', rnd(40, W - 40), -40, { plan: 'fall' })); cross(small, 4); }
      else if (has('splitter')) { heavy('splitter', R(.2, .8)); heavy('splitter', R(.2, .8)); }
      else rush(cnt);
      t += R(3.3, 4.4) - 1.05 * k;
    }
    waveEnd = t; return ev.sort((a, b) => a.t - b.t);
  }

  function startLevel(n, fresh) {
    level = n; if (fresh || !run) run = newRun(n); run.level = n; run.paid = false; run.score = run.save; run.mult = 1; run.chain = 0;
    const old = P; P = newShip(); P.gun = Math.max(gunCap(n) - 1, old && !fresh && !old.dead ? Math.min(old.gun, gunCap(n)) : 1);
    if (old && !fresh && !old.dead) { P.wing = old.wing; P.emp = Math.max(2, old.emp); P.lance = old.lance; P.salvo = old.salvo; }
    foes = []; shots = []; es = []; beams = []; drops = []; bits = []; texts = []; rings = []; drains = []; boss = null; slow = 0; lvT = 0; waveI = 0; run.lk = 0; run.ls = 0; run.modAt = 7; run.scoreAt = run.score;
    City.load(n, stageW / S / 2 + 60); waves = buildWaves(n); run.ls = 0; mode = 'play'; banner = { a: LEVELS[n - 1].tag, b: 'LEVEL ' + n + ' · ' + LEVELS[n - 1].name, t: 0, d: 2.5 }; Snd.song(n);
  }

  // ----- hurting and dying -----
  function hurt(dmg) {
    if (P.dead || P.safe > 0 || P.inv > 0 || mode === 'clear') return; dmg *= 1 + .4 * (level === 20 ? .75 : K()); if (opt.assist) { dmg *= .5; run.half = true; }
    P.since = 0; P.hits++; P.inv = .28; run.chainT = Math.min(run.chainT, 1); shakeIt(9);
    if (P.sh > 0) { P.sh -= dmg; Snd.play('hurt'); ring(P.x, P.y, 62, TEAL, .3); if (P.sh <= 0) { P.sh = 0; P.inv = .9; Snd.play('broke'); say(P.x, P.y - 66, 'SHIELD DOWN', RED, 1); ring(P.x, P.y, 130, '#8ffcff', .5); for (let i = 0; i < 22; i++) spark(P.x, P.y, rnd(TAU), rnd(150, 420), TEAL, .5); } return; }
    P.hull--; P.inv = 1.5; run.mult = Math.max(1, run.mult - 1); flashIt(RED, .4); shakeIt(18); Snd.play('hurt'); Snd.play('boom', 1); boom(P.x, P.y, 34, '#ff7a3c');
    if (P.hull <= 0) die(); else say(P.x, P.y - 66, 'HULL HIT', RED, 1);
  }
  function die() { P.dead = true; P.hull = 0; slow = 1.4; Snd.play('big'); Snd.stop(); for (let i = 0; i < 5; i++) boom(P.x + rnd(-26, 26), P.y + rnd(-30, 30), 60, pick([TEAL, PINK, GOLD])); mode = 'dying'; lvT = 0; }
  function shakeIt(v) { if (opt.shake) shake = Math.max(shake, v); }
  function flashIt(c, v) { flashC = c; flash = Math.max(flash, opt.shake ? v : v * .3); }
  function spark(x, y, a, v, c, life = .45, w = 2) { if (bits.length < 460) bits.push({ k: 0, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c, t: 0, d: life * rnd(.6, 1.2), w }); }
  function ring(x, y, r, c, d = .4, w = 5) { rings.push({ x, y, r, c, d, t: 0, w }); }
  function say(x, y, s, c, big) { if (texts.length < 26) texts.push({ x: clamp(x, 80, W - 80), y: clamp(y, 90, H - 20), s, c, t: 0, big }); }
  function boom(x, y, r, c = '#ff9a3c') {
    bits.push({ k: 1, x, y, r: r * 2.5, c: '#ffffff', t: 0, d: .13, vx: 0, vy: 0 }); const n = Math.min(9, 3 + r / 10);
    for (let i = 0; i < n; i++) { const a = rnd(TAU), v = rnd(20, 90); bits.push({ k: 1, x: x + Math.cos(a) * r * .3, y: y + Math.sin(a) * r * .3, r: r * rnd(.8, 1.6), c: i % 3 ? '#ff7a2e' : c, t: 0, d: rnd(.25, .6), vx: Math.cos(a) * v, vy: Math.sin(a) * v + 40 }); bits.push({ k: 2, x, y, r: r * rnd(.7, 1.2), t: -.06, d: rnd(.6, 1.1), vx: Math.cos(a) * v * .8, vy: Math.sin(a) * v * .8 + 80 }); }
    for (let i = 0; i < 6 + r / 4; i++) spark(x, y, rnd(TAU), rnd(140, 260 + r * 5), i % 2 ? '#ffd9a0' : c, .5);
    for (let i = 0; i < r / 9; i++) { const a = rnd(TAU), v = rnd(70, 240); bits.push({ k: 3, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: rnd(3, 4 + r / 9), a: rnd(TAU), va: rnd(-9, 9), c, t: 0, d: rnd(.5, 1.1) }); }
    ring(x, y, r * 2.1, c, .34, 4);
  }

  // ----- score, creds and mods -----
  function gain(v) { run.score += Math.round(v) * run.mult; }
  function chain() { run.chain++; run.chainT = 4.2; run.kills++; run.lk++; if (run.chain >= run.mult * 6 && run.mult < PAY.maxMult) { run.mult++; run.chain = 0; run.best = Math.max(run.best, run.mult); say(P.x, P.y - 78, 'x' + run.mult + ' CREDS', GOLD, 1); } }
  function dropCreds(x, y, n) { while (n > 0) { const big = n >= 25 ? 25 : n >= 5 && Math.random() < .55 ? 5 : 1; n -= big; const a = rnd(TAU), v = rnd(50, 250); drops.push({ k: 'c', v: big, art: 'cred' + big, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: rnd(1), a: rnd(-.3, .3), life: 0 }); } }
  function dropMod(x, y) { let m; if (P.hull < HULL && Math.random() < .4) m = 'hull'; else { const o = []; if (P.gun < gunCap(level)) o.push('gun', 'gun', 'gun'); if (P.wing <= 0) o.push('wing', 'wing'); if (P.sh < 60) o.push('shield', 'shield'); o.push('fast', 'fast', 'shield'); m = pick(o); } drops.push({ k: 'm', m, art: 'mod_' + m, x: clamp(x, 40, W - 40), y, vx: rnd(-40, 40), vy: -60, t: 0, a: 0, life: 0 }); }
  const MOD = { gun: ['MORE FIREPOWER', TEAL], fast: ['RAPID FIRE', GOLD], wing: ['WINGMEN', PINK], shield: ['SHIELD REFILLED', '#4db4ff'], hull: ['HULL REPAIRED', '#7dff5a'] };
  function take(d) {
    if (d.k === 'c') { gain(PAY.creds[d.v]); run.ls++; Snd.play('cred', run.ls); if (d.v > 1) say(P.x, P.y - 58, '₵' + (PAY.creds[d.v] * run.mult).toLocaleString('en-US'), GOLD); spark(P.x, P.y - 20, rnd(TAU), 160, d.v === 1 ? TEAL : GOLD, .3); return; }
    if (d.m === 'gun') P.gun = Math.min(gunCap(level), P.gun + 1); if (d.m === 'fast') P.fast = 10; if (d.m === 'wing') P.wing = 25; if (d.m === 'shield') { P.sh = 100; } if (d.m === 'hull') P.hull = Math.min(HULL, P.hull + 1);
    gain(PAY.pickup); Snd.play('mod'); say(P.x, P.y - 70, ...MOD[d.m], 1); ring(P.x, P.y, 90, MOD[d.m][1], .45);
  }
  function kill(f, quiet) {
    if (f.dead) return; f.dead = true; if (quiet) return; const big = f.r > 36; chain(); gain(PAY.foes[f.type]);
    boom(f.x, f.y, f.r * (big ? 1.7 : 1.15), { gnat: PINK, kite: GOLD, cruiser: '#ff7a2e', hauler: TEAL, spindle: '#58d6ff', mine: PINK, splitter: '#a5ff4a', missile: '#ff9a3c' }[f.type]); Snd.play('boom', big ? 1.6 : .3); if (big) { shakeIt(9); stopT = .045; }
    const c = f.d.cr; dropCreds(f.x, f.y, c < 1 ? (Math.random() < c ? 1 : 0) : Math.round(c)); if (f.type === 'hauler') dropMod(f.x, f.y);
    if (f.type === 'splitter') for (const s of [-1, 0, 1]) spawn('gnat', f.x + s * 26, f.y, { plan: 'dive', vx: s * 170, vy: 40 });
    if (f.type === 'mine') for (let i = 0; i < 6 + 2 * K(); i++) foeShot(f.x, f.y, i * TAU / Math.floor(6 + 2 * K()) + .5, 165);
    if (!boss && run.lk >= run.modAt) { run.modAt += 13; dropMod(f.x, f.y); }
    charge(1); P.empT += .55;
  }
  function charge(n) { const a = Math.floor(P.lance), b = Math.floor(P.salvo); P.lance = Math.min(2, P.lance + n / 8); P.salvo = Math.min(2, P.salvo + n / 10); if (Math.floor(P.lance + .001) > a || Math.floor(P.salvo + .001) > b) Snd.play('ready'); }
  function hitFoe(f, d) { f.hp -= d; f.hit = .06; if (f.hp <= 0) kill(f); }
  function hitBoss(d) { if (!boss || boss.t < boss.enter || boss.dying) return; boss.hp -= d; boss.hit = .05; run.bd = (run.bd || 0) + d; if (run.bd > 95) { run.bd = 0; charge(1); dropCreds(boss.x + rnd(-60, 60), boss.y + 30, 2); P.empT += .4; }
    if (!boss.low && boss.hp < boss.max / 2) { boss.low = true; dropMod(boss.x, boss.y + 40); say(boss.x, boss.y + 90, 'NOW IT\'S MAD!', RED, 1); shakeIt(14); es = es.filter(e => { spark(e.x, e.y, rnd(TAU), 90, e.art === 'orbg' ? GOLD : PINK, .3); return false; }); }
    if (boss.hp <= 0) { boss.dying = .001; boss.hp = 0; slow = .9; beams = []; for (const e of es) dropCreds(e.x, e.y, 1); es = []; foes.forEach(f => kill(f, true)); Snd.play('big'); Snd.stop(); } }

  // ----- specials -----
  const Special = {
    emp() { if (!live() || P.emp < 1) return; P.emp--; Snd.play('emp'); flashIt('#b57bff', .5); shakeIt(14); drains.push({ x: P.x, y: P.y, r: 0 }); },
    lance() { if (!live() || P.lance < 1 || P.rail > 0) return; P.lance -= 1; P.rail = 1.15; Snd.play('rail'); shakeIt(10); flashIt(TEAL, .35); },
    salvo() { if (!live() || P.salvo < 1) return; P.salvo -= 1; P.sal += 10; Snd.play('salvo'); }
  };
  const live = () => mode === 'play' && P && !P.dead && lvT > .5;

  // ----- one step of time -----
  function step(dt) {
    T += dt; if (stopT > 0) { stopT -= dt; dt *= .12; } if (slow > 0) { slow -= dt; dt *= .3; } if (mode !== 'title') lvT += dt;   // (a paused game waits behind the title)
    City.step(dt, mode === 'title' ? 260 : boss && !boss.dying ? 430 : 620 + 160 * K());
    if (banner && (banner.t += dt) > banner.d) banner = null; shake = Math.max(0, shake - dt * 42); flash = Math.max(0, flash - dt * 1.9);
    if (mode === 'title') return; stepShip(dt); stepShots(dt);
    if (mode === 'play') {
      while (waveI < waves.length && waves[waveI].t <= lvT) waves[waveI++].f();
      if (!boss && waveI >= waves.length && (lvT > waveEnd + 7 || lvT > waveEnd - 1 && !foes.length)) bossIn();
    }
    for (const f of foes) stepFoe(f, dt); if (boss) stepBoss(dt); stepEnemyFire(dt); stepDrops(dt);
    for (const d of drains) { d.r += dt * 1500; es = es.filter(e => { if (Math.hypot(e.x - d.x, e.y - d.y) < d.r) { if (Math.random() < .6) drops.push({ k: 'c', v: 1, art: 'cred1', x: e.x, y: e.y, vx: rnd(-40, 40), vy: rnd(-40, 40), t: 0, a: 0, life: 1 }); spark(e.x, e.y, rnd(TAU), 120, VIO, .3); return false; } return true; }); for (const f of foes) if (!f.dead && f.zap !== d && Math.hypot(f.x - d.x, f.y - d.y) < d.r) { f.zap = d; f.stun = 1.4; hitFoe(f, 16); } if (boss && d.b !== 1 && Math.hypot(boss.x - d.x, boss.y - d.y) < d.r) { d.b = 1; beams = []; hitBoss(55); boss.stun = 1.1; } } drains = drains.filter(d => d.r < 1500);
    for (const b of bits) { b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt; if (b.k === 0) { b.vx *= 1 - 2.4 * dt; b.vy *= 1 - 2.4 * dt; } if (b.k === 3) b.a += b.va * dt; }
    for (const r of rings) r.t += dt; for (const t of texts) { t.t += dt; t.y -= 44 * dt; }
    bits = bits.filter(b => b.t < b.d); rings = rings.filter(r => r.t < r.d); texts = texts.filter(t => t.t < (t.big ? 1.3 : .75)); foes = foes.filter(f => !f.dead);
    if (run.chainT > 0) run.chainT -= dt; else if (run.mult > 1) { run.mult--; run.chainT = 1.6; run.chain = 0; }
    if (mode === 'dying' && lvT > 1.5) { finish(false); }
    if (mode === 'clear' && lvT > 2.6 && !UI.open) UI.clear();
  }
  function stepShip(dt) {
    if (P.dead) return; let ix = (keys.right ? 1 : 0) - (keys.left ? 1 : 0), iy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0); const m = Math.hypot(ix, iy); if (m > 1) { ix /= m; iy /= m; } ix += stick.x; iy += stick.y; const V = 690;
    if (mode === 'clear') { P.vy = lerp(P.vy, lvT > 1.7 ? -1500 : 0, Math.min(1, dt * 4)); P.vx *= 1 - 5 * dt; P.x += P.vx * dt; P.y += P.vy * dt; P.tilt *= .9; }
    else if (lvT < .75) { P.y = lerp(H + 90, H - 170, 1 - (1 - lvT / .75) ** 3); }
    else { const q = Math.min(1, dt * 20); P.vx = lerp(P.vx, clamp(ix, -1, 1) * V, q); P.vy = lerp(P.vy, clamp(iy, -1, 1) * V, q); P.x += P.vx * dt + drag.x; P.y += P.vy * dt + drag.y; P.tilt = lerp(P.tilt, clamp(P.vx / V + drag.x * .12, -1, 1), Math.min(1, dt * 12)); drag.x = drag.y = 0; P.x = clamp(P.x, 30, W - 30); P.y = clamp(P.y, 120, H - 58); }
    P.safe -= dt; P.inv -= dt; P.fast -= dt; P.wing -= dt; P.since += dt;
    if (P.since > REGEN_WAIT && P.sh < 100) { if (!P.down) { P.down = true; Snd.play('full'); } P.sh = Math.min(100, P.sh + dt * 34); } else if (P.since < REGEN_WAIT) P.down = false;
    if (P.emp < 3) { P.empT += dt; if (P.empT >= 10.5) { P.empT = 0; P.emp++; Snd.play('ready'); } } else P.empT = 0;
    if (mode !== 'play' || lvT < .75) return;
    P.fire -= dt; if (P.fire <= 0 && P.rail <= 0) { P.fire = P.fast > 0 ? .048 : .075; Snd.play('shot'); const s = (x, y, a = 0, d = 1, art = 'bolt') => shots.push({ x: P.x + x, y: P.y + y, vx: Math.sin(a) * 1500, vy: -Math.cos(a) * 1500, d, art, a, r: 8 });
      const g = P.gun; if (g === 1) { s(-8, -34); s(8, -34); } if (g === 2) { s(0, -48); s(-14, -26); s(14, -26); } if (g >= 3) { s(0, -50, 0, 1.3); s(-13, -30); s(13, -30); s(-24, -8, -.07); s(24, -8, .07); } if (g >= 4) { s(-30, 2, -.16, .9, 'bolt2'); s(30, 2, .16, .9, 'bolt2'); } if (g >= 5) { s(-6, -44, 0, 1); s(6, -44, 0, 1); }
      if (P.wing > 0) for (const x of [-62, 62]) s(x, -6, 0, .8, 'bolt2'); }
    if (P.rail > 0) { P.rail -= dt; for (const f of foes) if (!f.dead && f.y < P.y && Math.abs(f.x - P.x) < 46 + f.r) hitFoe(f, 95 * dt); if (boss && Math.abs(boss.x - P.x) < 46 + boss.r * .8 && boss.y < P.y) hitBoss(150 * dt); es = es.filter(e => { if (e.y < P.y && Math.abs(e.x - P.x) < 44) { spark(e.x, e.y, rnd(TAU), 120, TEAL, .25); return false; } return true; }); if (Math.random() < .7) spark(P.x + rnd(-30, 30), rnd(0, P.y - 50), -DOWN + rnd(-.5, .5), 400, TEAL, .3); }
    if (P.sal > 0 && (P.salT -= dt) <= 0) { P.salT = .05; P.sal--; const s = P.sal % 2 ? 1 : -1; shots.push({ x: P.x + s * 22, y: P.y, vx: s * rnd(260, 480), vy: rnd(-120, 220), d: 11, art: 'seeker', seek: 1, t: 0, a: 0, r: 12 }); }
  }
  function stepShots(dt) {
    for (const s of shots) {
      if (s.seek) { s.t += dt; let best = null, bd = 1e9; for (const f of foes) { if (f.dead || f.y < -20) continue; const d = Math.hypot(f.x - s.x, f.y - s.y) * (f.aimed > s.t ? 1 : 1); if (d < bd) { bd = d; best = f; } } if (boss && !boss.dying && (!best || Math.random() < .5)) best = boss; const v = Math.min(1150, 420 + s.t * 1500); if (best && s.t > .12) { const a = Math.atan2(best.y - s.y, best.x - s.x), c = Math.atan2(s.vy, s.vx); let d = a - c; d = Math.atan2(Math.sin(d), Math.cos(d)); const n = c + clamp(d, -11 * dt, 11 * dt); s.vx = Math.cos(n) * v; s.vy = Math.sin(n) * v; } s.a = Math.atan2(s.vx, -s.vy); spark(s.x, s.y, Math.atan2(-s.vy, -s.vx) + rnd(-.2, .2), 90, PINK, .22); if (s.t > 2.6) s.dead = 1; }
      s.x += s.vx * dt; s.y += s.vy * dt; if (s.y < -50 || s.x < -60 || s.x > W + 60 || s.y > H + 80) { s.dead = 1; continue; }
      for (const f of foes) if (!f.dead && f.y > -30 && Math.abs(f.x - s.x) < f.r + s.r && Math.abs(f.y - s.y) < f.r + 22) { hitFoe(f, s.d); s.dead = 1; break; }
      if (!s.dead && boss && !boss.dying) { if (boss.sat && boss.sat.some(o => o.hp > 0 && Math.hypot(o.x - s.x, o.y - s.y) < 26 && ((o.hp -= s.d) <= 0 ? (boom(o.x, o.y, 24, VIO), dropCreds(o.x, o.y, 2), true) : (o.hit = .05, true)))) s.dead = 1; else for (const q of bossParts()) if (Math.abs(q.x - s.x) < q.r * .82 && Math.abs(q.y - s.y) < q.r * .72) { hitBoss(s.d); s.dead = 1; break; } }
      if (s.dead) { Snd.play('hit'); for (let i = 0; i < 2; i++) spark(s.x, s.y - 14, DOWN + rnd(-1, 1), rnd(90, 260), s.art === 'bolt' ? TEAL : PINK, .2); if (s.seek) boom(s.x, s.y, 14, PINK); }
    } shots = shots.filter(s => !s.dead);
  }
  function stepFoe(f, dt) {
    if (f.dead) return; f.hit -= dt; if (f.stun > 0) { f.stun -= dt; f.y += 40 * dt; return; } f.t += dt; const k = K(), px = f.x, py = f.y; let face = false;
    switch (f.plan) {
      case 'squad': {
        const d = 1.15; if (f.t < d) { const u = f.t / d, v = 1 - u, sx = f.side < 0 ? -40 : W + 40; const p1 = f.looping ? [W / 2 - f.side * W * .1, H * .78] : [sx, H * .6], p2 = f.looping ? [W / 2 - f.side * W * .55, H * .1] : [W / 2 - f.side * W * .5, H * .62]; f.x = v * v * v * sx + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * f.sx; f.y = v * v * v * 60 + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * f.sy; face = true; }
        else if (f.t < d + f.wait) { f.x = f.sx + Math.sin((T) * 1.7) * 20; f.y = f.sy + Math.sin(T * 2.4) * 6; f.a *= 1 - 10 * dt; }
        else { if (!f.dv) { f.dv = 1; f.vx = (f.sx < W / 2 ? -1 : 1) * 190; f.vy = -110; if (Math.random() < .5 + .5 * k) foeShot(f.x, f.y, aimAt(f.x, f.y), 250 + 60 * k); } f.vx += clamp((P.x - f.x) * 3.4, -520, 520) * dt; f.vx *= 1 - .9 * dt; f.vy = Math.min(410 + 90 * k, f.vy + 900 * dt); f.x += f.vx * dt; f.y += f.vy * dt; face = true; if (f.y > H + 40) { if (--f.laps > 0) { f.t = d; f.wait = 1.2; f.dv = 0; f.y = f.sy; f.x = f.sx; f.fadeIn = f.t; } else f.dead = true; } } break; }
      case 'weave': f.y += f.vy * dt; f.x = f.x0 + Math.sin(f.t * 2.7) * (f.amp || 0); f.a = Math.cos(f.t * 2.7) * -.3; break;
      case 'cross': f.x += f.vx * dt; f.y += Math.sin(f.t * 5) * 60 * dt; face = true; if (f.x < -70 || f.x > W + 70) if (f.t > 1) f.dead = true; break;
      case 'dive': f.vy = Math.min(430 + 110 * k, f.vy + 620 * dt); f.vx = lerp(f.vx, clamp((P.x - f.x) * 1.5, -230, 230), Math.min(1, dt * 2)); f.x += f.vx * dt; f.y += f.vy * dt; face = true; break;
      case 'fall': f.y += (112 + 40 * k) * dt; f.x += Math.sin(f.t * 1.3 + f.x0) * 24 * dt; f.a += dt * 1.1; break;
      case 'haul': f.y += f.vy * dt; f.x = clamp(f.x + Math.sin(f.t) * 40 * dt, 56, W - 56); if (f.hit > 0 && Math.random() < .04) dropCreds(f.x, f.y + 30, 1); break;
      default: if (f.t < 13) { f.x = lerp(f.x, clamp(f.hx + Math.sin(f.t * .8) * 60, 44, W - 44), Math.min(1, dt * 2)); f.y = lerp(f.y, f.hy, Math.min(1, dt * 2)); } else f.y += 260 * dt;
    }
    if (f.type === 'missile') { const a = Math.atan2(P.y - f.y, P.x - f.x), v = 215 + 70 * k; f.vx = lerp(f.vx, Math.cos(a) * v, Math.min(1, dt * 1.7)); f.vy = lerp(f.vy, Math.sin(a) * v, Math.min(1, dt * 1.7)); f.x += f.vx * dt; f.y += f.vy * dt; face = true; if (f.t > 6) kill(f); spark(f.x, f.y, Math.atan2(-f.vy, -f.vx), 60, '#ff9a3c', .3); }
    if (face) { const dx = f.x - px, dy = f.y - py; if (Math.abs(dx) + Math.abs(dy) > .01) { const w = Math.atan2(-dx, dy); let d = w - f.a; d = Math.atan2(Math.sin(d), Math.cos(d)); f.a += d * Math.min(1, dt * 12); } }
    f.fire -= dt; if (f.y > 0 && f.y < P.y - 110 && f.fire <= 0) {
      if (f.type === 'gnat') { f.fire = rnd(2, 4.2) - 1.5 * k; if (Math.random() < .45 + .45 * k) foeShot(f.x, f.y + 14, aimAt(f.x, f.y), 225 + 60 * k); }
      if (f.type === 'kite') { f.fire = rnd(1.7, 3.2) - .9 * k; for (const s of k > .5 ? [-.12, .12] : [0]) foeShot(f.x, f.y + 14, aimAt(f.x, f.y) + s, 275 + 60 * k, 'orbg'); }
      if (f.type === 'cruiser') { f.fire = 1.7 - .5 * k; const n = 3 + Math.round(k * 4); for (let i = 0; i < n; i++) foeShot(f.x, f.y + 44, aimAt(f.x, f.y) + (i - (n - 1) / 2) * .19, 235 + 50 * k); }
      if (f.type === 'spindle') { f.fire = 3.2 - k; beam({ foe: f, a: aimAt(f.x, f.y), w: 16, tele: .85, life: .32 }); }
      if (f.type === 'splitter') { f.fire = 2.3 - .6 * k; for (let i = 0; i < 6; i++) foeShot(f.x, f.y, i * TAU / 6 + f.t, 160 + 40 * k, 'orbv'); }
    }
    if (f.y > H + 90) f.dead = true;
    if (!P.dead && Math.hypot(f.x - P.x, f.y - P.y) < f.r * .8 + 15) { hurt(38); hitFoe(f, 12); }
  }
  function bossIn() {
    const def = BOSS[level]; Snd.play('warn'); Snd.boss(true); banner = { warn: 1, a: 'WARNING', b: def.name, c: def.line, t: 0, d: 2.7 }; es = []; const art = ART['boss' + level];
    boss = { def, art, x: W / 2, y: -170, r: Math.max(art.w, art.h) * .43, hp: bossHP(level), t: 0, enter: 2.5, hit: 0, ai: 0, at: 0, rest: .6, ph: 0, a: 0, trail: [] }; boss.max = boss.hp; boss.scale = Math.min(1, W * .58 / art.w);
    boss.r *= boss.scale; if (def.orbit) boss.sat = Array.from({ length: def.orbit }, (_, i) => ({ i, hp: 26 + level * 3, x: 0, y: -200, hit: 0 })); if (def.twin) boss.twin = { x: W / 2, y: -170 };
  }
  function bossParts() { const o = [{ x: boss.x, y: boss.y, r: boss.r }]; if (boss.twin) o.push({ x: boss.twin.x, y: boss.twin.y, r: boss.r }); if (boss.segs) for (const s of boss.segs) o.push({ x: s.x, y: s.y, r: 27 }); return o; }
  function stepBoss(dt) {
    const b = boss, k = K(), d = b.def; b.t += dt; b.hit -= dt;
    if (b.dying) { b.dying += dt; b.y += 24 * dt; b.a += dt * .07; if (Math.random() < dt * 15) { const p = pick(bossParts()); boom(p.x + rnd(-p.r, p.r), p.y + rnd(-p.r, p.r) * .7, rnd(24, 52), pick([GOLD, PINK, TEAL])); Snd.play('boom', 1); shakeIt(7); }
      if (b.dying > 1.9) { flashIt('#fff', .85); shakeIt(26); for (const p of bossParts()) { boom(p.x, p.y, 105, GOLD); boom(p.x, p.y, 70, PINK); } ring(b.x, b.y, 520, TEAL, .8, 12); ring(b.x, b.y, 380, PINK, .65, 8); Snd.play('big'); dropCreds(b.x, b.y, 90 + level * 6); gain(PAY.boss(level)); run.bosses++; boss = null; mode = 'clear'; lvT = 0; levelDone(); } return; }
    if (b.t < b.enter) { const u = clamp(b.t / b.enter, 0, 1), e = 1 - (1 - u) ** 3; b.y = lerp(-170, 180, e); b.x = W / 2; if (b.twin) { b.x = W / 2 - e * W * .24; b.twin.x = W / 2 + e * W * .24; b.twin.y = b.y; } segs(b); return; }
    if (b.stun > 0) { b.stun -= dt; b.x += Math.sin(T * 60) * 1.4; if (b.sat) sats(b, dt); return; }
    b.ph += dt; const p = b.ph, half = Math.max(30, W / 2 - b.art.w * b.scale * .42), sp = 1 + .35 * k + (b.low ? .25 : 0), px = b.x; let tx = b.x, ty = b.y, f = 3;
    switch (d.move) {
      case 'sway': tx = W / 2 + Math.sin(p * .72 * sp) * half; ty = 180 + Math.sin(p * 1.3) * 34; break;
      case 'strafe': tx = W / 2 + clamp(Math.sin(p * 1.05 * sp) * 1.6, -1, 1) * half; ty = 175 + Math.cos(p * 2.1) * 26; break;
      case 'slam': { const c = p % 7.5; if (c < 5.4) { tx = W / 2 + Math.sin(p * .8 * sp) * half; ty = 175; b.aim = P.x; } else if (c < 6.1) { tx = clamp(b.aim, W / 2 - half, W / 2 + half); ty = 120; b.tele = 1; } else if (c < 6.65) { b.tele = 0; tx = b.x; ty = 560; f = 9; if (!b.did) { b.did = 1; Snd.play('boom', 1); shakeIt(8); } } else { b.did = 0; ty = 175; } break; }
      case 'snake': tx = W / 2 + Math.sin(p * 1.02 * sp) * half * 1.02; ty = 235 + Math.sin(p * 1.63 * sp) * 140; f = 6; break;
      case 'train': { const c = (p * .19 * sp) % 1; tx = W / 2 + Math.sin(p * .55) * half; ty = 150 + (c < .55 ? 0 : Math.sin((c - .55) / .45 * Math.PI) * 290); break; }
      case 'orbit': tx = W / 2 + Math.sin(p * .6 * sp) * half * .9; ty = 215 + Math.sin(p * 1.2 * sp) * 62; break;
      case 'mirror': tx = W - P.x; ty = 185 + Math.sin(p * 1.4) * 50; f = 2.6; break;
    }
    b.x = lerp(b.x, tx, Math.min(1, dt * f)); b.y = lerp(b.y, ty, Math.min(1, dt * f)); if (d.spin) b.a += dt * d.spin; else b.a = clamp((px - b.x) / Math.max(dt, .001) * .0004, -.16, .16);
    if (b.twin) { const q = b.twin; q.x = lerp(q.x, clamp(P.x + Math.sin(p) * 90, 60, W - 60), Math.min(1, dt * 1.7)); q.y = lerp(q.y, 330 + Math.sin(p * 1.1) * 70, Math.min(1, dt * 2)); if (beat(p, dt, 1.5 - .4 * k)) for (const s of [-.14, 0, .14]) foeShot(q.x, q.y + 40, aimAt(q.x, q.y) + s, 290, 'orbg'); }
    segs(b); if (b.sat) sats(b, dt); if (d.pull && b.low === true && !P.dead) P.x += clamp(b.x - P.x, -1, 1) * 75 * dt;
    if (b.rest > 0) b.rest -= dt; else { b.at += dt; ATK[d.atk[b.ai]](b, b.at, dt, k); if (b.low && d.atk.length > 2) { b.at2 = (b.at2 || 0) + dt * .5; if (level > 5) ATK[d.atk[(b.ai + 1) % d.atk.length]](b, b.at2, dt * .5, k * .5); } if (b.at > 5.2) { b.at = 0; b.at2 = 0; b.ai = (b.ai + 1) % d.atk.length; b.rest = .95 - .35 * k + (level === 20 ? .35 : 0); b.flip = !b.flip; } }
    for (const q of bossParts()) if (Math.abs(q.x - P.x) < q.r * .72 + 12 && Math.abs(q.y - P.y) < q.r * .6 + 14) hurt(45);
  }
  function segs(b) { if (!b.def.body) return; b.trail.unshift([b.x, b.y]); const gap = b.def.move === 'train' ? 15 : 7; if (b.trail.length > 400) b.trail.pop(); if (b.def.move === 'train') b.segs = Array.from({ length: b.def.body }, (_, i) => { const q = b.trail[Math.min(b.trail.length - 1, (i + 1) * 5)]; return { x: q[0], y: b.y - b.r - 32 - i * 92 }; }); else b.segs = Array.from({ length: b.def.body }, (_, i) => { const q = b.trail[Math.min(b.trail.length - 1, (i + 1) * gap)]; return { x: q[0], y: q[1] - 12 }; }); }
  function sats(b, dt) { for (const o of b.sat) { o.hit -= dt; const a = b.t * 1.25 + o.i * TAU / b.sat.length, r = b.r + 42; o.x = b.x + Math.cos(a) * r; o.y = b.y + Math.sin(a) * r * .8; if (o.hp > 0 && Math.random() < dt * (.12 + .2 * K())) foeShot(o.x, o.y, aimAt(o.x, o.y), 235, 'orbv'); } }
  function stepEnemyFire(dt) {
    for (const e of es) { e.t += dt; if (e.curve) { const c = Math.cos(e.curve * dt), s = Math.sin(e.curve * dt); [e.vx, e.vy] = [e.vx * c - e.vy * s, e.vx * s + e.vy * c]; } e.x += e.vx * dt; e.y += e.vy * dt;
      if (e.bounce && (e.x < 12 && e.vx < 0 || e.x > W - 12 && e.vx > 0)) { e.vx *= -1; e.bounce--; }
      if (e.fuse && e.t > e.fuse) { e.dead = 1; for (let i = 0; i < e.n; i++) foeShot(e.x, e.y, i * TAU / e.n + e.t, 185, 'orbg'); boom(e.x, e.y, 16, '#ff7a2e'); Snd.play('boom', .2); }
      if (e.y > H + 30 || e.y < -60 || e.x < -40 || e.x > W + 40) e.dead = 1; else if (!P.dead && (e.x - P.x) ** 2 + (e.y - P.y) ** 2 < (e.r + 11) ** 2) { hurt(e.r > 9 ? 40 : 29); e.dead = 1; spark(e.x, e.y, rnd(TAU), 200, PINK, .3); } } es = es.filter(e => !e.dead);
    for (const b of beams) { b.t += dt; if (b.boss) { b.x = b.boss.x + (b.ox || 0); b.y = b.boss.y + 30; if (boss !== b.boss || boss.dying) b.t = 99; } if (b.foe) { b.x = b.foe.x; b.y = b.foe.y + 40; if (b.foe.dead || b.foe.stun > 0) b.t = 99; } if (b.t > b.tele && b.t < b.tele + b.life) { b.a += b.rot * dt; const dx = P.x - b.x, dy = P.y - b.y, along = dx * Math.cos(b.a) + dy * Math.sin(b.a), off = Math.abs(-dx * Math.sin(b.a) + dy * Math.cos(b.a)); if (!P.dead && along > 0 && off < b.w / 2 + 9) hurt(34); } } beams = beams.filter(b => b.t < b.tele + b.life);
  }
  function stepDrops(dt) {
    for (const d of drops) { d.t += dt; d.life += dt; const dx = P.x - d.x, dy = P.y - d.y, q = Math.hypot(dx, dy) || 1, reach = mode === 'clear' ? 3000 : d.k === 'm' ? 270 : 235;
      if (!P.dead && q < reach && d.life > .28) { const v = mode === 'clear' ? 1250 : 520 + (1 - q / reach) * 700; d.vx = lerp(d.vx, dx / q * v, Math.min(1, dt * 11)); d.vy = lerp(d.vy, dy / q * v, Math.min(1, dt * 11)); } else { d.vx *= 1 - 2 * dt; d.vy = lerp(d.vy, d.k === 'm' ? 95 : 140, Math.min(1, dt * 2)); }
      d.x = clamp(d.x + d.vx * dt, 14, W - 14); d.y += d.vy * dt; if (!P.dead && q < (d.k === 'm' ? 52 : 42)) { take(d); d.dead = 1; } if (d.y > H + 40) d.dead = 1; } drops = drops.filter(d => !d.dead);
  }
  function levelDone() { run.save = run.score; unlock(level + 1); saveQuietly(); Snd.play('clear'); banner = { a: 'BOSS DOWN', b: 'LEVEL ' + level + ' CLEAR', t: 0, d: 2.6 }; }

  // ---------- bosses: how each one moves and attacks ----------
  // An attack gets (boss, seconds into it, dt, k) where k goes from 0 at level 1 to 1 at level 20.
  const beat = (t, dt, every, off = 0) => t > off && Math.floor((t - off) / every) !== Math.floor((t - dt - off) / every);
  const aimAt = (x, y) => Math.atan2(P.y - y, P.x - x);
  const DOWN = Math.PI / 2;
  const ATK = {
    fan: (b, t, dt, k) => { if (beat(t, dt, 1.05 - .35 * k)) { const n = 5 + Math.round(k * 5), a = aimAt(b.x, b.y + 40); for (let i = 0; i < n; i++) foeShot(b.x, b.y + 40, a + (i - (n - 1) / 2) * .17, 270 + 60 * k); } },
    ring: (b, t, dt, k) => { if (beat(t, dt, 1.25 - .4 * k)) { const n = 14 + Math.round(k * 12), o = rnd(TAU); for (let i = 0; i < n; i++) foeShot(b.x, b.y, o + i * TAU / n, 185 + 50 * k, 'orbv'); } },
    spiral: (b, t, dt, k) => { if (beat(t, dt, .115 - .03 * k)) for (let i = 0; i < 2 + Math.round(k); i++) foeShot(b.x, b.y, t * 2.1 * (b.flip ? -1 : 1) + i * TAU / (2 + Math.round(k)), 205 + 45 * k, 'orbv'); },
    cross: (b, t, dt, k) => { if (t % 1.5 < 1.05 && beat(t, dt, .1)) for (let i = 0; i < 4; i++) foeShot(b.x, b.y, t * .8 + i * TAU / 4, 260 + 40 * k); },
    rain: (b, t, dt, k) => { if (beat(t, dt, .17 - .07 * k)) foeShot(rnd(20, W - 20), -10, DOWN + rnd(-.09, .09), rnd(210, 330), 'orbg'); },
    wall: (b, t, dt, k) => { if (beat(t, dt, 2.05 - .45 * k)) { const gap = 150 - 34 * k, gx = clamp(P.x + rnd(-190, 190), gap, W - gap); for (let x = 14; x < W; x += 34) if (Math.abs(x - gx) > gap / 2 + 12) foeShot(x, b.y - 10, DOWN, 215 + 30 * k, 'orbg'); } },
    stream: (b, t, dt, k) => { if (t % 1.3 < .7 && beat(t, dt, .1)) { if (t % 1.3 < .12) b.lock = aimAt(b.x, b.y); const g = b.def.guns; for (const x of g) foeShot(b.x + x, b.y + 40, (b.lock || DOWN) + Math.sin(t * 9) * .06, 360 + 60 * k); } },
    columns: (b, t, dt, k) => { if (beat(t, dt, 2.2 - .5 * k)) { const n = 2 + Math.round(k * 1.6); for (let i = 0; i < n; i++) beam({ x: i ? rnd(40, W - 40) : clamp(P.x, 30, W - 30), y: -10, a: DOWN, w: 40, tele: .95, life: .55 }); } },
    sweep: (b, t, dt, k) => { if (beat(t, dt, 3.1, .1)) { const s = Math.random() < .5 ? -1 : 1; beam({ boss: b, a: DOWN + s * 1.05, w: 30, tele: .9, life: 1.7, rot: -s * (1.0 + .2 * k) }); } },
    twinBeam: (b, t, dt) => { if (beat(t, dt, 3.2, .1)) for (const s of [-1, 1]) beam({ boss: b, ox: s * 60, a: DOWN + s * .75, w: 24, tele: 1, life: 1.5, rot: -s * .42 }); },
    missiles: (b, t, dt, k) => { if (beat(t, dt, 1.0 - .35 * k)) for (const s of [-1, 1]) spawn('missile', b.x + s * 70, b.y + 20, { vx: s * 160, vy: 40 }); },
    mines: (b, t, dt) => { if (beat(t, dt, 1.1)) spawn('mine', clamp(b.x + rnd(-190, 190), 40, W - 40), b.y + 30, { plan: 'fall' }); },
    gnats: (b, t, dt, k) => { if (beat(t, dt, 1.7) && foes.length < 12) for (let i = -1; i < 2; i++) spawn(k > .4 && i === 0 ? 'kite' : 'gnat', b.x + i * 60, b.y + 30, { plan: 'dive' }); },
    petals: (b, t, dt, k) => { if (beat(t, dt, .85 - .2 * k)) for (let i = 0; i < 12 + 6 * k; i++) { const a = i * TAU / Math.floor(12 + 6 * k) + t * .4; foeShot(b.x, b.y, a, i % 2 ? 165 : 250 + 30 * k, i % 2 ? 'orbv' : 'orb'); } },
    bounce: (b, t, dt, k) => { if (beat(t, dt, .8 - .2 * k)) for (const s of [-1, 1]) foeShot(b.x + s * 40, b.y + 30, DOWN - s * rnd(.45, 1), 285, 'orbb', { bounce: 2 }); },
    curtain: (b, t, dt, k) => { if (beat(t, dt, .09)) { const a = DOWN + Math.sin(t * 1.9) * 1.1; foeShot(b.x, b.y + 20, a, 250 + 40 * k); if (k > .3) foeShot(b.x, b.y + 20, Math.PI - a, 220 + 40 * k, 'orbv'); } },
    bombs: (b, t, dt, k) => { if (beat(t, dt, .95 - .25 * k)) foeShot(b.x + rnd(-110, 110), b.y + 30, DOWN + rnd(-.35, .35), 175, 'orbb', { fuse: rnd(1.1, 1.9), n: 9 + Math.round(k * 5) }); },
    shotgun: (b, t, dt, k) => { if (beat(t, dt, 1.2 - .3 * k)) { const a = aimAt(b.x, b.y); for (let i = 0; i < 10 + 4 * k; i++) foeShot(b.x, b.y + 40, a + rnd(-.38, .38), rnd(210, 370), 'orbg'); } },
    gears: (b, t, dt, k) => { if (beat(t, dt, 1.5 - .3 * k)) for (const s of [-1, 1]) for (let i = 0; i < 8; i++) foeShot(b.x + s * 80, b.y, i * TAU / 8 + t, 190 + 30 * k, 'orb', { curve: s * .55 }); },
    bits: (b, t, dt, k) => { if (beat(t, dt, .3)) { const lane = W / 9; const i = Math.floor(rnd(9)); for (let j = 0; j < 3; j++) foeShot((i + .5) * lane, -10 - j * 26, DOWN, 330 + 40 * k, j % 2 ? 'orbv' : 'orb'); } }
  };

  // ---------- drawing ----------
  const glowCache = {};
  function glow(c) { if (glowCache[c]) return glowCache[c]; const e = document.createElement('canvas'); e.width = e.height = 96; const g = e.getContext('2d'), l = g.createRadialGradient(48, 48, 0, 48, 48, 48); l.addColorStop(0, '#fff'); l.addColorStop(.16, shade(c, .6)); l.addColorStop(.42, c); l.addColorStop(1, 'transparent'); g.fillStyle = l; g.globalAlpha = .9; g.fillRect(0, 0, 96, 96); return glowCache[c] = e; }
  let smoke;
  function smokeArt() { smoke = document.createElement('canvas'); smoke.width = smoke.height = 96; const g = smoke.getContext('2d'); for (let i = 0; i < 9; i++) { const x = 48 + rnd(-17, 17), y = 48 + rnd(-17, 17), r = rnd(14, 28), l = g.createRadialGradient(x, y, 0, x, y, r); l.addColorStop(0, 'rgba(38,24,48,.55)'); l.addColorStop(1, 'transparent'); g.fillStyle = l; g.fillRect(0, 0, 96, 96); } }
  function put(s, x, y, a = 0, k = 1, hit, sx = 1) { cx.save(); cx.translate(x, y); if (a) cx.rotate(a); cx.scale(k * sx, k); cx.drawImage(s.c, -s.w / 2, -s.h / 2, s.w, s.h); if (hit > 0) { cx.globalAlpha = hit > 1 ? .8 : s.w > 140 ? .1 + .12 * (T * 14 % 1 < .5) : .55; cx.drawImage(s.f, -s.w / 2, -s.h / 2, s.w, s.h); } cx.restore(); }
  function light(x, y, r, c, al = 1) { cx.globalAlpha = al; cx.drawImage(glow(c), x - r, y - r, r * 2, r * 2); cx.globalAlpha = 1; }
  const FD = '"Orbitron","Oxanium",sans-serif', FB = '"Rajdhani","Bahnschrift",sans-serif';
  // (A small screen draws the field small, so a label is never under 10 pixels tall on it.)
  const label = size => Math.max(size * (TvPlay.on ? 1.5 : 1), 10 / S);
  function txt(s, x, y, size, c, o = {}) { cx.font = `${o.w || 800} ${size}px ${o.f || FD}`; cx.textAlign = o.al || 'center'; cx.textBaseline = 'middle'; cx.lineJoin = 'round'; cx.strokeStyle = 'rgba(8,4,16,.85)'; cx.lineWidth = size * .2; cx.strokeText(s, x, y); cx.fillStyle = c; cx.fillText(s, x, y); }
  function fit(s, size, max, w = 900) { cx.font = `${w} ${size}px ${FD}`; const m = cx.measureText(s).width; return m > max ? size * max / m : size; }

  function draw(dpr) {
    const sh = shake > .2 ? shake : 0, jx = sh ? rnd(-sh, sh) : 0, jy = sh ? rnd(-sh, sh) : 0;
    City.draw(stageW, stageH, S, T, mode === 'title' ? .8 : boss ? .74 : .86);
    cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, cx.canvas.width, cx.canvas.height);
    if (!City.ok) { const l = cx.createLinearGradient(0, 0, cx.canvas.width, 0), p = LEVELS[level - 1].pal; l.addColorStop(0, shade(p[0], -.65)); l.addColorStop(.25, p[3]); l.addColorStop(.75, p[3]); l.addColorStop(1, shade(p[1], -.65)); cx.fillStyle = l; cx.fillRect(0, 0, cx.canvas.width, cx.canvas.height); }
    cx.setTransform(S * dpr, 0, 0, S * dpr, (OX + jx * S) * dpr, jy * S * dpr); const V0 = -OX / S - 20, V1 = W + OX / S + 20;
    if (LEVELS[level - 1].rain) { cx.strokeStyle = 'rgba(170,215,255,.2)'; cx.lineWidth = 1.3; cx.beginPath(); for (let i = 0; i < 70; i++) { const v = 1100 + i % 7 * 120, y = (i * 137.5 + T * v) % (H + 80) - 60, x = V0 + (i * 97.3 % (V1 - V0)) + y * .1; cx.moveTo(x, y); cx.lineTo(x + 5, y + 38); } cx.stroke(); }
    if (mode === 'title') { const y = H * .87 + Math.sin(T * 1.3) * 12, x = W / 2 + Math.sin(T * .6) * W * .26; if (!UI.quiet) ship(x, y, Math.cos(T * .6) * .5, 1.25, true); return; }
    // things on the floor of the fight: drops, then ships, then shots
    for (const d of drops) { const s = ART[d.art]; if (d.k === 'm') { cx.globalCompositeOperation = 'lighter'; light(d.x, d.y, 52 + Math.sin(d.t * 7) * 7, MOD[d.m][1], .5); cx.globalCompositeOperation = 'source-over'; put(s, d.x, d.y, Math.sin(d.t * 2) * .12, 1); txt({ gun: 'POWER', fast: 'RAPID', wing: 'WINGMEN', shield: 'SHIELD', hull: 'HULL' }[d.m], d.x, d.y + 30 + label(11) * .7, label(11), '#fff'); } else put(s, d.x, d.y, d.a, 1, 0, .35 + .65 * Math.abs(Math.cos(d.t * 4))); }
    for (const f of foes) { const s = ART[f.type]; if (f.type === 'gnat' || f.type === 'kite') { cx.globalCompositeOperation = 'lighter'; light(f.x + Math.sin(f.a) * 20, f.y - Math.cos(f.a) * 20, 17, f.type === 'gnat' ? PINK : TEAL, .75); cx.globalCompositeOperation = 'source-over'; } put(s, f.x, f.y, f.a, 1, f.hit); if (f.stun > 0) zap(f.x, f.y, f.r); if (f.max > 12 && f.hp < f.max) { cx.fillStyle = 'rgba(8,4,16,.8)'; cx.fillRect(f.x - 27, f.y - f.r - 18, 54, 6); cx.fillStyle = PINK; cx.fillRect(f.x - 26, f.y - f.r - 17, 52 * f.hp / f.max, 4); } }
    if (boss) drawBoss();
    for (const b of beams) drawBeam(b);
    cx.globalCompositeOperation = 'lighter';
    for (const s of shots) put(ART[s.art], s.x, s.y, s.a, 1);
    if (P.rail > 0) { const w = 40 * Math.min(1, P.rail * 6) * (1 + Math.sin(T * 70) * .12), y = P.y - 48; for (const [k, c, a] of [[2.6, '#0fae9f', .3], [1.4, TEAL, .6], [.6, '#eafffd', 1]]) { cx.globalAlpha = a; cx.fillStyle = c; cx.fillRect(P.x - w * k / 2, -20, w * k, y + 20); } cx.globalAlpha = 1; light(P.x, y, 80, TEAL); }
    for (const d of drains) for (const [w, c] of [[26, 'rgba(154,92,255,.35)'], [6, '#e6d4ff']]) { cx.strokeStyle = c; cx.lineWidth = w; cx.beginPath(); cx.arc(d.x, d.y, d.r, 0, TAU); cx.stroke(); }
    cx.globalCompositeOperation = 'source-over'; if (!P.dead) ship(P.x, P.y, P.tilt, 1);
    for (const e of es) { const s = ART[e.art], k = e.fuse ? 1 + .25 * Math.sin(e.t * 18) : 1; cx.drawImage(s.c, e.x - s.w * k / 2, e.y - s.h * k / 2, s.w * k, s.h * k); }
    for (const b of bits) { if (b.t < 0) continue; const u = b.t / b.d, q = 1 - u; if (b.k === 2) { cx.globalAlpha = q * .8; const r = b.r * (.7 + u); cx.drawImage(smoke, b.x - r, b.y - r, r * 2, r * 2); } if (b.k === 3) { cx.globalAlpha = Math.min(1, q * 2); cx.save(); cx.translate(b.x, b.y); cx.rotate(b.a); cx.fillStyle = '#191524'; cx.strokeStyle = b.c; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(-b.r, -b.r * .5); cx.lineTo(b.r, -b.r * .3); cx.lineTo(b.r * .3, b.r * .8); cx.closePath(); cx.fill(); cx.stroke(); cx.restore(); } }
    cx.globalCompositeOperation = 'lighter'; cx.lineCap = 'round';
    for (const b of bits) { const q = 1 - b.t / b.d; if (b.k === 1) light(b.x, b.y, b.r * (.65 + .5 * (1 - q)), b.c, q * .85); if (b.k === 0) { cx.globalAlpha = q; cx.strokeStyle = b.c; cx.lineWidth = b.w; cx.beginPath(); cx.moveTo(b.x, b.y); cx.lineTo(b.x - b.vx * .045, b.y - b.vy * .045); cx.stroke(); } }
    for (const r of rings) { const u = r.t / r.d; cx.globalAlpha = 1 - u; cx.strokeStyle = r.c; cx.lineWidth = r.w * (1 - u) + .5; cx.beginPath(); cx.arc(r.x, r.y, r.r * (1 - (1 - u) ** 3), 0, TAU); cx.stroke(); }
    cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over'; cx.lineCap = 'butt';
    for (const t of texts) { cx.globalAlpha = clamp(3 - t.t * (t.big ? 2.3 : 4), 0, 1); txt(t.s, t.x, t.y, label(t.big ? 20 : 16), t.c); } cx.globalAlpha = 1;
    if (flash > .01) { cx.globalAlpha = Math.min(.6, flash); cx.fillStyle = flashC; cx.fillRect(V0, -40, V1 - V0, H + 80); cx.globalAlpha = 1; }
    if (!P.dead && P.sh <= 0 && mode === 'play') { const l = cx.createRadialGradient(W / 2, H / 2, H * .36, W / 2, H / 2, H * .75); l.addColorStop(0, 'transparent'); l.addColorStop(1, `rgba(255,30,70,${.3 + .16 * Math.sin(T * 9)})`); cx.fillStyle = l; cx.fillRect(V0, -40, V1 - V0, H + 80); }
    if (boss && boss.t > 1.4) bossBar(); if (banner) drawBanner();
  }
  function zap(x, y, r) { cx.strokeStyle = '#d9c2ff'; cx.lineWidth = 1.6; cx.beginPath(); for (let j = 0; j < 3; j++) { let a = rnd(TAU); cx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); for (let i = 0; i < 4; i++) { a += rnd(-.9, .9); cx.lineTo(x + Math.cos(a) * r * rnd(.5, 1.2), y + Math.sin(a) * r * rnd(.5, 1.2)); } } cx.stroke(); }
  function ship(x, y, tilt, k, demo) {
    const fl = .8 + Math.random() * .4, thrust = demo ? 1 : clamp(1 - P.vy / 900, .5, 1.7);
    cx.fillStyle = 'rgba(4,2,10,.35)'; cx.save(); cx.translate(x + 16, y + 34); cx.scale(k * .9, k * .9); cx.beginPath(); cx.moveTo(0, -46); cx.lineTo(32, 34); cx.lineTo(-32, 34); cx.fill(); cx.restore();
    cx.globalCompositeOperation = 'lighter'; for (const s of [-13, 13]) { const l = 34 * fl * thrust * k, ex = x + s * k * (1 - Math.abs(tilt) * .3), ey = y + 43 * k; const g = cx.createLinearGradient(0, ey, 0, ey + l * 1.7); g.addColorStop(0, '#eafffd'); g.addColorStop(.22, TEAL); g.addColorStop(.6, 'rgba(255,47,142,.5)'); g.addColorStop(1, 'transparent'); cx.fillStyle = g; cx.beginPath(); cx.moveTo(ex - 5 * k, ey); cx.quadraticCurveTo(ex, ey + l * 2.4, ex + 5 * k, ey); cx.fill(); light(ex, ey, 15 * k, TEAL, .8); } cx.globalCompositeOperation = 'source-over';
    if (!demo && P.wing > 0) for (const s of [-62, 62]) if (P.wing > 3 || T * 8 % 2 < 1) put(ART.wingman, x + s, y + 14 + Math.sin(T * 4 + s) * 3, tilt * .2);
    const blink = !demo && P.inv > .1 && P.sh <= 0 && T * 16 % 2 < 1; if (!blink) { cx.save(); cx.translate(x, y); cx.transform(k * (1 - Math.abs(tilt) * .26), tilt * .1, 0, k, 0, 0); cx.rotate(tilt * .13); const s = ART.ship; cx.drawImage(s.c, -s.w / 2, -s.h / 2, s.w, s.h); if (tilt) { cx.globalAlpha = Math.abs(tilt) * .3; cx.drawImage(s.f, tilt > 0 ? 0 : s.f.width / 2, 0, s.f.width / 2, s.f.height, tilt > 0 ? -s.w / 2 : 0, -s.h / 2, s.w / 2, s.h); } cx.restore(); }
    if (demo) return; if (P.fast > 0 || P.fire > .05) { cx.globalCompositeOperation = 'lighter'; light(x, y - 46, 13 + rnd(7), P.fast > 0 ? GOLD : TEAL, .7); cx.globalCompositeOperation = 'source-over'; }
    if (P.sh > 0 || P.safe > 0) { const hot = clamp(1 - P.since * 2.2, 0, 1), a = .22 + .5 * hot + (P.safe > 0 ? .25 : 0); cx.save(); cx.translate(x, y); cx.scale(.72, 1); cx.globalCompositeOperation = 'lighter'; const g = cx.createRadialGradient(0, 0, 38, 0, 0, 64); const c = P.sh < 35 && P.safe <= 0 ? '255,60,90' : '30,240,225'; g.addColorStop(0, 'transparent'); g.addColorStop(.85, `rgba(${c},${a * .55})`); g.addColorStop(1, `rgba(${c},${a})`); cx.fillStyle = g; cx.beginPath(); cx.arc(0, 0, 64, 0, TAU); cx.fill(); cx.strokeStyle = `rgba(${c},${.35 + a * .6})`; cx.lineWidth = 2; cx.beginPath(); cx.arc(0, 0, 64, -DOWN, -DOWN + TAU * (P.safe > 0 ? 1 : P.sh / 100)); cx.stroke(); cx.restore(); }
  }
  function drawBoss() {
    const b = boss, k = b.scale, gl = LEVELS[level - 1].pal[0]; if (b.tele) { cx.fillStyle = `rgba(255,36,71,${.12 + .1 * Math.sin(T * 26)})`; cx.fillRect(b.x - b.r * .8, b.y, b.r * 1.6, H); }
    if (b.segs) for (let i = b.segs.length - 1; i >= 0; i--) { const s = b.segs[i]; b.def.move === 'train' ? put(ART.car, s.x, s.y, 0, 1, b.hit) : put(ART.segment, s.x, s.y, T * 1.4 + i, 1 - i * .045, b.hit); }
    cx.globalCompositeOperation = 'lighter'; light(b.x, b.y, b.r * 1.7, gl, .2 + (b.low ? .12 * Math.sin(T * 12) + .1 : 0)); cx.globalCompositeOperation = 'source-over';
    if (b.twin) put(b.art, b.twin.x, b.twin.y, -b.a, k * .8, b.hit); put(b.art, b.x, b.y, b.a, k, b.dying ? (T * 18 % 2 < .6 ? 2 : 0) : b.hit); if (b.stun > 0) zap(b.x, b.y, b.r);
    if (b.sat) for (const o of b.sat) if (o.hp > 0) { cx.globalCompositeOperation = 'lighter'; light(o.x, o.y, 28, VIO, .6); cx.globalCompositeOperation = 'source-over'; put(ART.mine, o.x, o.y, T * 2, .8, o.hit); }
  }
  function drawBeam(b) {
    const L = 1500, on = b.t > b.tele; cx.save(); cx.translate(b.x, b.y); cx.rotate(b.a); if (!on) { const u = b.t / b.tele; cx.fillStyle = `rgba(255,36,90,${.1 + .16 * u})`; cx.fillRect(0, -b.w / 2, L, b.w); cx.fillStyle = `rgba(255,120,150,${.5 + .5 * Math.sin(T * 40)})`; cx.fillRect(0, -1, L, 2); }
    else { const q = Math.min(1, (b.t - b.tele) * 14, (b.tele + b.life - b.t) * 9), w = b.w * q * (1 + Math.sin(T * 60) * .08); cx.globalCompositeOperation = 'lighter'; for (const [m, c, a] of [[2.3, '#ff1f5e', .32], [1.15, '#ff2f6e', .85], [.45, '#fff', 1]]) { cx.globalAlpha = a; cx.fillStyle = c; cx.fillRect(0, -w * m / 2, L, w * m); } } cx.restore(); }
  function bossBar() { const w = Math.min(W - 40, 520), x = (W - w) / 2, y = 16; const z = fit(boss.def.name, label(15), w); txt(boss.def.name.toUpperCase(), W / 2, y + 15 + z * .75, z, '#fff', { w: 700 }); cx.fillStyle = 'rgba(8,4,16,.82)'; cx.fillRect(x, y, w, 11); const q = boss.hp / boss.max, l = cx.createLinearGradient(x, 0, x + w, 0); l.addColorStop(0, GOLD); l.addColorStop(.5, PINK); l.addColorStop(1, VIO); cx.fillStyle = l; cx.fillRect(x + 2, y + 2, (w - 4) * q, 7); cx.fillStyle = INK; cx.fillRect(W / 2 - 1, y, 2, 11); cx.strokeStyle = 'rgba(255,255,255,.35)'; cx.lineWidth = 1; cx.strokeRect(x, y, w, 11); }
  function drawBanner() {
    const b = banner, inn = clamp(b.t * 5, 0, 1), out = clamp((b.d - b.t) * 4, 0, 1), a = inn * out, y = H * .37, hh = b.warn ? 74 : 54, c = b.warn ? RED : TEAL, V0 = -OX / S, V1 = W + OX / S; cx.save(); const big = clamp(label(15) / 15, 1, 2); cx.translate(W / 2, y); cx.scale(big, big); cx.translate(-W / 2, -y); cx.globalAlpha = a; cx.fillStyle = b.warn ? 'rgba(48,2,16,.8)' : 'rgba(10,5,22,.78)'; cx.fillRect(V0, y - hh * inn, V1 - V0, hh * 2 * inn);
    for (const s of [-1, 1]) { cx.fillStyle = c; cx.fillRect(V0, y + s * hh * inn - 1.5, V1 - V0, 3); if (b.warn) { cx.fillStyle = 'rgba(255,36,71,.6)'; for (let x = V0 - 40 + (T * 60 % 32); x < V1; x += 32) { cx.beginPath(); const q = y + s * (hh * inn - 9); cx.moveTo(x, q - 5); cx.lineTo(x + 15, q - 5); cx.lineTo(x + 9, q + 5); cx.lineTo(x - 6, q + 5); cx.fill(); } } }
    const g = b.t < .3 ? rnd(-9, 9) : 0, z = fit(b.b, 42, (W - 44) / big); txt(b.a, W / 2, y - (b.warn ? 38 : 25), 15, b.warn ? '#ff8aa0' : PINK, { w: 700 }); if (g) { cx.globalAlpha = a * .7; txt(b.b, W / 2 + g, y + (b.warn ? -3 : 9), z, TEAL, { w: 900 }); txt(b.b, W / 2 - g, y + (b.warn ? -3 : 9), z, PINK, { w: 900 }); cx.globalAlpha = a; } txt(b.b, W / 2, y + (b.warn ? -3 : 9), z, '#fff', { w: 900 }); if (b.c) txt(b.c, W / 2, y + 37, 22, '#ffd6de', { f: FB, w: 600 }); cx.restore(); cx.globalAlpha = 1;
  }

  // ---------- how far each person got ----------
  // The highest level someone has reached is kept with their profile (arcade/my-settings.js, which never lets it go
  // down), so it's the same on all of their devices. A guest's stays on the device.
  const LEVEL = 'corporun-level';
  const openLevel = () => { const n = ArcadeSettings.value(LEVEL, 1); return Number.isInteger(n) ? clamp(n, 1, 20) : 1; };
  function unlock(n) { if (n <= 20 && n > openLevel()) ArcadeSettings.set(LEVEL, n); }

  // ---------- the leaderboard ----------
  // One run is one row: it's added at the end of its first level and raised as the run goes on (runBoards in
  // arcade/scores.js), so trying a level again never fills the leaderboard with the same run.
  const money = n => '₵ ' + Math.round(n).toLocaleString('en-US');
  const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
  const detail = r => `Level ${r.level}, ${many(r.bosses, 'boss', 'bosses')}${r.half ? ', half damage' : ''}`;
  // leaving: the page is going away, so the browser is asked to send the score all the same.
  let leaving = false;
  function saveRun(r, who) {
    const last = leaving;
    const as = who ? JSON.stringify(who) : ArcadePaused.owner(), score = r.score, line = detail(r);
    const same = () => r.saved && r.saved.as === as;
    const send = () => ArcadeKit.saveScore('corporun', { ...(who || {}), score, board: 'creds', detail: line, ...(same() ? { run: { id: r.saved.id, key: r.saved.key } } : {}) }, last ? { keepalive: true } : {});
    r.saving = (r.saving || Promise.resolve()).catch(() => {}).then(async () => {
      if (same() && r.saved.score >= score) return r.saved;
      let res;
      // (A row that's gone, because the scores were cleared, is saved again as a new one.)
      try { res = await send(); } catch (e) { if (e.status !== 404 || !same()) throw e; r.saved = null; res = await send(); }
      r.saved = { as, id: res.id, key: res.runKey || r.saved.key, score, rank: res.rank };
      // A kept copy made while this was on its way doesn't know the row yet, so it's kept again.
      if (r === run && (holding || mode === 'paused' || UI.open === 'clear')) paused.keep();
      return r.saved;
    });
    return r.saving;
  }

  // ---------- screens ----------
  const app = $('crApp'), ui = $('crUi'), stage = $('crStage');
  const TV = TvPlay.on;
  const touch = () => app.classList.contains('touch');
  let counting = null;    // the 3, 2, 1 before a paused game moves again
  let holding = false;    // a paused game waits behind the title
  // ready | held | playing | counting | paused | over
  const at = () => mode === 'title' ? (holding ? 'held' : 'ready') : mode === 'paused' ? 'paused' : mode === 'over' ? 'over' : counting ? 'counting' : 'playing';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const UI = {
    open: '', quiet: false, bg: 0,
    show(name, html, solid = true) {
      this.open = name; ui.hidden = false; ui.className = 'cr-ui' + (solid ? ' solid' : ''); ui.innerHTML = html; ui.scrollTop = 0;
      document.body.dataset.state = mode === 'title' ? 'home' : name;
      const b = ui.querySelector('.go') || ui.querySelector('button');
      if (b && !touch() && !TV) b.focus({ preventScroll: true });
    },
    close() { this.open = ''; ui.hidden = true; ui.innerHTML = ''; if (app.contains(document.activeElement)) document.activeElement.blur(); document.body.dataset.state = 'playing'; },
    // The title, with a paused game waiting behind it when there is one.
    title() {
      stopCount(); mode = 'title'; this.quiet = false; app.classList.add('home'); size(); Snd.stop(); paintPause();
      const open = openLevel();
      if (!holding) { boss = null; if (this.bg !== open) { level = this.bg = open; City.load(open, stageW / S / 2 + 60); } }
      const go = holding
        ? `<p class="held">${esc(pausedLine())}.</p><button class="btn go" id="continueBtn" data-a="continue">CONTINUE</button><button class="btn" id="newBtn" data-a="new">NEW GAME</button>${paused.more() ? `<p class="held">${esc(ArcadePaused.MORE)}</p>` : ''}`
        : `<p>Fly a stolen corpo ship over a very bad city and shoot everything in your way. There are 20 levels, and each one has its own boss.</p><button class="btn go" data-a="play">${open > 1 ? 'PLAY LEVEL ' + open : 'PLAY'}</button><button class="btn" data-a="levels">LEVELS</button>`;
      this.show('title', `<div class="card title"><div class="logo" role="heading" aria-level="2"><span>CORPO</span><span>RUN</span></div>${go}<div class="row"><button class="btn" data-a="scores">LEADERBOARD</button><button class="btn" data-a="how">HOW TO PLAY</button></div></div>`, false);
    },
    levels() {
      this.quiet = true; const open = openLevel();
      this.show('levels', `<div class="card wide"><div><h2>LEVELS</h2><p class="sub">${open < 20 ? `You've unlocked ${open} of 20. Beat a boss to unlock the next level.` : 'All 20 levels are unlocked.'}</p></div><div class="scroll"><div class="levels">${LEVELS.map((l, i) => `<button class="lv" style="--n:${l.pal[0]}" data-a="start" data-n="${i + 1}" ${i + 1 > open ? (TV ? 'aria-disabled="true"' : 'disabled') : ''}>${i + 1 > open ? '🔒 ' : ''}${String(i + 1).padStart(2, '0')} ${l.name}<small>Boss: ${esc(BOSS[i + 1].name)}</small></button>`).join('')}</div></div><button class="btn" data-a="title">BACK</button></div>`);
    },
    tog(k, l) { return `<button class="btn" data-a="tog" data-k="${k}" aria-pressed="${opt[k]}">${l}: ${opt[k] ? 'ON' : 'OFF'}</button>`; },
    menu() { this.show('pause', `<div class="card"><h2>PAUSED</h2><button class="btn go" data-a="resume">RESUME</button><button class="btn" data-a="restart">RESTART LEVEL ${level}</button><div class="row">${this.tog('shake', 'SCREEN SHAKE')}${this.tog('assist', 'TAKE HALF DAMAGE')}</div></div>`); },
    clear() {
      settle(); const clean = P.hits === 0; if (level === 20) { finish(true); return; }
      this.show('clear', `<div class="card gold"><div><h2>LEVEL ${level} CLEAR</h2><p class="sub">You beat the ${esc(BOSS[level].name)}.${clean ? ` You took no hits, so you earned an extra ${money(PAY.clean)}.` : ''} Next up is ${LEVELS[level].name}.</p></div><dl class="stats"><div><dt>Creds this run</dt><dd class="gold">${money(run.score)}</dd></div><div><dt>Enemies destroyed this level</dt><dd>${run.lk}</dd></div><div><dt>Hits taken this level</dt><dd>${P.hits}</dd></div></dl><button class="btn go" data-a="next">NEXT LEVEL</button><button class="btn" data-a="end">END THE GAME HERE</button></div>`);
      paused.keep();
    },
    act(a, el) {
      Blip.unlock(); Snd.start(); Snd.play('tap'); const n = +el.dataset.n;
      if (a === 'play') newGame(openLevel());
      if (a === 'start') newGame(n);
      if (a === 'levels') this.levels();
      if (a === 'title') this.title();
      if (a === 'scores') shell.openScores();
      if (a === 'how') help.open();
      if (a === 'continue' || a === 'resume') resume();
      if (a === 'new') paused.wantNew();
      // (Going on takes the kept copy away, the same as Resume, so one moment is never played twice.)
      if (a === 'restart' && paused.pickUp()) fly(level);
      if (a === 'next' && paused.pickUp()) fly(level + 1);
      if (a === 'end') { paused.drop(); finish(false); }
      if (a === 'tog') { const k = el.dataset.k; opt[k] = !opt[k]; remember(k, opt[k]); this.menu(); ui.querySelector(`[data-k=${k}]`).focus(); }
    }
  };
  ui.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled && b.getAttribute('aria-disabled') !== 'true') UI.act(b.dataset.a, b); });

  const shell = GameShell.create({ game: 'corporun', boards: { creds: 'Creds' }, format: money });

  // Into a level: a new run, or the one that's going (after a crash, a boss or Restart).
  function newGame(n) { holding = false; paused.began(); if (window.ArcadeStats) ArcadeStats.play(); fly(n, true); }
  function fly(n, fresh) { UI.close(); shell.hideOver(); app.classList.remove('home'); size(); UI.quiet = false; startLevel(n, fresh); hudT = {}; paintPause(); }

  // A boss is beaten: the level's creds are safe, whatever happens on the next one.
  function settle() {
    if (run.paid) return;
    run.paid = true; if (P.hits === 0) run.score += PAY.clean;
    // (Creds still on their way to the ship are the run's too.)
    for (const d of drops) if (d.k === 'c' && !d.dead) gain(PAY.creds[d.v]);
    drops = []; run.save = run.score; saveQuietly();
  }
  function saveQuietly() {
    // (On a TV nobody has said who's playing yet, so its scores are saved on the end card.)
    if (!ArcadeKit.onTvDevice() && ArcadeKit.boardWho()) saveRun(run).catch(() => { /* the end card saves it again */ });
  }
  // The end of a run: a crash, the last boss, or stopping after a level.
  function finish(won) {
    mode = 'over'; UI.close(); paintPause(); Snd.stop();
    const r = run, n = level, b = boss, beat = won || r.paid;
    const line = won ? `You beat the ${BOSS[20].name}, the last of the 20 bosses.` : r.paid ? `You stopped after beating the ${BOSS[n].name} on level ${n}.`
      : b ? `The ${b.def.name} had ${Math.max(1, Math.ceil(b.hp / b.max * 100))}% health left.`
        : `You made it ${Math.min(99, Math.round(waveI / Math.max(1, waves.length) * 100))}% of the way to the boss, the ${BOSS[n].name}.`;
    const already = r.saved && r.saved.score > r.score ? ` Your best score this run, ${money(r.saved.score)}, is already on the leaderboard.` : '';
    shell.over({
      score: r.score, board: 'creds', detail: detail(r), cardDetail: line + already, title: won ? 'You beat the whole city! 🎉' : undefined, lost: beat ? 'Nice flying!' : 'You crashed!',
      saveWith: who => saveRun(r, ArcadeKit.onTvDevice() ? who : null),
      again: () => { if (beat) { newGame(won ? 1 : openLevel()); return; } paused.began(); fly(n); },
      againLabel: beat ? `▶ Play level ${won ? 1 : openLevel()}` : `▶ Try level ${n} again`,
      setup: () => { holding = false; UI.title(); }, setupLabel: '⚙️ Back to the title screen'
    });
  }

  // ---------- a paused game ----------
  // Back, Pause, a hidden page and a closed one all keep the game (paused.js). What's kept is the level, how far into it
  // the ship is, the ship, the boss's health and the run. The enemies and shots on the screen aren't, so a game that's
  // opened again after a reload starts from a clear sky.
  const pausedLine = () => { const next = mode === 'clear'; return `Paused on level ${next ? Math.min(20, level + 1) : level} with ${money(run.score)}`; };
  const SHIP = ['sh', 'hull', 'gun', 'fast', 'wing', 'emp', 'empT', 'lance', 'salvo', 'hits'], RUN = ['start', 'score', 'save', 'mult', 'best', 'bosses', 'kills', 'lk', 'modAt', 'half', 'saved'];
  const some = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k] === undefined ? null : o[k]]));
  function freeze() {
    const next = mode === 'clear'; if (next) settle();
    return { v: 1, level: next ? level + 1 : level, t: next ? 0 : Math.min(600, lvT), boss: !next && boss ? Math.max(1, boss.hp) : 0, low: !next && !!(boss && boss.low), ship: some(P, SHIP), run: some(run, RUN) };
  }
  const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  // What's read back comes from storage, so all of it is checked. False when it can't be a game.
  // same: it's the run this page is playing already, and a score of it could be on its way to the leaderboard.
  function load(d, same = false) {
    if (!d || typeof d !== 'object' || d.v !== 1 || !whole(d.level, 1, 20) || !num(d.t, 0, 600) || !num(d.boss, 0, bossHP(d.level)) || typeof d.low !== 'boolean') return false;
    const s = d.ship, r = d.run;
    if (!s || !r || typeof s !== 'object' || typeof r !== 'object') return false;
    if (!num(s.sh, 0, 100) || !whole(s.hull, 1, HULL) || !whole(s.gun, 1, 5) || !num(s.fast, -1e6, 10) || !num(s.wing, -1e6, 25) || !whole(s.emp, 0, 3) || !num(s.empT, 0, 20) || !num(s.lance, 0, 2) || !num(s.salvo, 0, 2) || !whole(s.hits, 0, 1e5)) return false;
    if (!whole(r.start, 1, d.level) || !whole(r.score, 0, MAX_SCORE) || !whole(r.save || 0, 0, r.score) || !whole(r.mult, 1, PAY.maxMult) || !whole(r.best, 1, PAY.maxMult) || !whole(r.bosses, 0, 1000) || !whole(r.kills, 0, 1e6) || !whole(r.lk, 0, 1e5) || !whole(r.modAt, 0, 1e6)) return false;
    const v = r.saved, saved = v && typeof v === 'object' && whole(v.id, 1, Number.MAX_SAFE_INTEGER) && typeof v.key === 'string' && typeof v.as === 'string' && whole(v.score, 1, MAX_SCORE) ? { id: v.id, key: v.key, as: v.as, score: v.score, rank: v.rank } : null;
    run = Object.assign(same ? run : newRun(r.start), some(r, RUN), { save: r.save || 0, half: !!r.half, saved }); run.level = d.level;
    P = null; startLevel(d.level, false);
    // The start of a level is the ship flying in, as always. Partway through one, it's already there.
    for (const k of SHIP) P[k] = s[k]; P.gun = Math.min(P.gun, gunCap(d.level));
    if (d.t > 2) {
      run.score = r.score; run.mult = r.mult; run.chainT = 4.2; run.lk = r.lk; run.modAt = r.modAt; lvT = d.t; banner = null; P.y = H - 170; P.x = W / 2; P.safe = 2.4;
      while (waveI < waves.length && waves[waveI].t <= lvT) waveI++;
      if (d.boss) { waveI = waves.length; bossIn(); boss.hp = d.boss; boss.low = d.low; }
    } else { P.hits = 0; P.hull = Math.max(P.hull, d.t > 0 ? 1 : HULL); P.sh = 100; }
    return true;
  }
  const paused = ArcadePaused.keeper('corporun', {
    at: () => { const now = at(); return now === 'playing' || now === 'counting' ? 'live' : now; },
    freeze, line: pausedLine, load,
    hold: () => hold(), resume: () => resume(),
    fresh: () => { holding = false; UI.title(); }
  });
  function stopCount() { if (counting) counting.cancel(); counting = null; }
  function pause() {
    // The last few seconds after a boss: the level is over, so it's the card that comes up (or the ending).
    if (mode === 'clear') { if (!UI.open) { stopCount(); calm(); UI.clear(); } return; }
    if (mode !== 'play') return;
    stopCount(); calm(); mode = 'paused'; UI.quiet = true; paintPause(); UI.menu(); paused.keep();
  }
  function resume() {
    if (at() !== 'paused' && at() !== 'held') return;
    if (!paused.pickUp()) return;
    Blip.unlock(); Snd.start(); holding = false; mode = 'play'; UI.close(); UI.quiet = false; app.classList.remove('home'); size(); hudT = {}; paintPause();
    counting = ArcadePaused.count(stage, () => { counting = null; });
  }
  // The title, with the paused game behind it.
  function hold() {
    if (mode === 'clear') load(freeze(), true);
    holding = true; UI.bg = 0; UI.title();
  }
  const paintPause = () => { const b = $('pauseBtn'), waits = mode === 'paused' || holding; b.textContent = waits ? '▶' : '⏸'; b.hidden = !waits && !['play', 'clear'].includes(mode); };

  // ---------- the row above the game, and the special weapons ----------
  let hudT = {}; const setT = (k, v, f) => { if (hudT[k] !== v) { hudT[k] = v; f(v); } };
  const arms = [['lance', 'RAIL LANCE', 'Q', 2], ['salvo', 'SEEKER SALVO', 'E', 2], ['emp', 'EMP PULSE', TV ? 'OK' : 'SPACE', 3]];
  for (const box of ['crArms', 'crKeys']) $(box).innerHTML = arms.map(([k, l, key, n]) => `<button class="arm ${k}" data-s="${k}" tabindex="-1"><span class="fill"></span><span>${box === 'crKeys' && (!TV || k === 'emp') ? `<kbd>${key}</kbd>` : ''}${l}</span><span class="cells">${'<b></b>'.repeat(n)}</span></button>`).join('');
  app.querySelectorAll('.arm').forEach(b => b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (moving()) Special[b.dataset.s](); }));
  function hud() {
    const on = !!P && mode !== 'title'; setT('vis', on, v => { $('crHud').style.visibility = $('crKeys').style.visibility = v ? '' : 'hidden'; }); if (!on) return;
    setT('s', run.score, v => { $('crScore').textContent = v >= 1e6 && app.clientWidth <= 900 && touch() ? `₵ ${(Math.floor(v / 1e4) / 100).toFixed(2)}M` : money(v); }); setT('m', run.mult, v => { $('crMult').firstChild.data = 'x' + v; }); setT('mt', Math.round(clamp(run.chainT / 4.2, 0, 1) * 30), v => { $('crMult').querySelector('i').style.transform = `scaleX(${run.mult > 1 ? v / 30 : 0})`; });
    setT('sh', Math.ceil(P.sh), v => { $('crPct').textContent = v + '%'; $('crShield').querySelector('.bar i').style.transform = `scaleX(${v / 100})`; $('crShield').classList.toggle('low', v < 35); }); setT('h', P.hull, v => [...$('crPips').children].forEach((b, i) => { b.className = i < v ? '' : 'off'; }));
    setT('l', level, v => { $('crNum').textContent = 'L' + String(v).padStart(2, '0'); $('crName').textContent = LEVELS[v - 1].name; }); setT('p', boss || mode === 'clear' ? 60 : Math.round(clamp(lvT / (waveEnd + 4), 0, 1) * 60), v => { $('crProg').querySelector('i').style.transform = `scaleX(${v / 60})`; });
    for (const [k, , , n] of arms) { const v = P[k], w = Math.floor(v + .001), part = v >= n ? 1 : k === 'emp' ? P.empT / 10.5 : v - w; setT(k, w + ':' + Math.round(part * 24), () => app.querySelectorAll('.arm.' + k).forEach(b => { b.classList.toggle('on', w > 0); b.querySelector('.fill').style.transform = `scaleX(${part})`; [...b.querySelector('.cells').children].forEach((c, i) => { c.className = i < w ? 'f' : ''; }); })); }
  }

  // ---------- controls ----------
  const KEY = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down' }, ARM = { KeyQ: 'lance', Digit1: 'lance', KeyE: 'salvo', Digit2: 'salvo', Space: 'emp', ShiftLeft: 'emp', ShiftRight: 'emp', KeyK: 'emp' };
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || help.isOpen || covered() || ArcadeEnd.isOpen) return;
    if (e.code === 'KeyP' || e.code === 'Escape' && !TV) {
      if (e.repeat) return;
      if (at() === 'paused' || at() === 'held' && e.code === 'KeyP') resume(); else if (UI.open === 'levels') UI.title(); else pause();
      return;
    }
    if (!['play', 'clear', 'dying'].includes(mode) || UI.open) return;
    if (KEY[e.code]) { keys[KEY[e.code]] = true; e.preventDefault(); }
    if (ARM[e.code]) { e.preventDefault(); if (!e.repeat && moving()) Special[ARM[e.code]](); }
  });
  document.addEventListener('keyup', e => { if (KEY[e.code]) keys[KEY[e.code]] = false; });
  let joyId = null, dragId = null, jo = null, lastD = null; const joy = $('crJoy'), knob = $('crKnob');
  function calm() { for (const k in keys) keys[k] = false; stick.x = stick.y = drag.x = drag.y = 0; knob.style.transform = ''; joyId = dragId = null; }
  joy.addEventListener('pointerdown', e => { e.preventDefault(); joyId = e.pointerId; try { joy.setPointerCapture(joyId); } catch { /* not every browser */ } const r = joy.getBoundingClientRect(), R = r.width / 2, dx = e.clientX - r.left - R, dy = e.clientY - r.top - R, q = Math.hypot(dx, dy), m = Math.min(1, R * .32 / (q || 1)); jo = { x: r.left + R + dx * m, y: r.top + R + dy * m, R, cx: r.left + R, cy: r.top + R }; moveJoy(e); });
  function moveJoy(e) { const dx = e.clientX - jo.x, dy = e.clientY - jo.y, q = Math.hypot(dx, dy), full = jo.R * .42, dead = jo.R * .05, v = clamp((q - dead) / (full - dead), 0, 1) ** .85; stick.x = q ? dx / q * v : 0; stick.y = q ? dy / q * v : 0; let kx = e.clientX - jo.cx, ky = e.clientY - jo.cy; const kq = Math.hypot(kx, ky), mx = jo.R * .6; if (kq > mx) { kx *= mx / kq; ky *= mx / kq; } knob.style.transform = `translate(${kx}px,${ky}px)`; }
  joy.addEventListener('pointermove', e => { if (e.pointerId === joyId) moveJoy(e); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) joy.addEventListener(t, e => { if (e.pointerId === joyId) { joyId = null; stick.x = stick.y = 0; knob.style.transform = ''; } });
  stage.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; dragId = e.pointerId; lastD = [e.clientX, e.clientY]; try { stage.setPointerCapture(dragId); } catch { /* fine */ } });
  stage.addEventListener('pointermove', e => { if (e.pointerId !== dragId || mode !== 'play' || !moving()) return; drag.x += (e.clientX - lastD[0]) / S * 1.45; drag.y += (e.clientY - lastD[1]) / S * 1.45; lastD = [e.clientX, e.clientY]; });
  for (const t of ['pointerup', 'pointercancel']) stage.addEventListener(t, e => { if (e.pointerId === dragId) dragId = null; });
  app.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('blur', calm);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { calm(); leave(); } });
  window.addEventListener('pagehide', () => leave());
  // (Someone who leaves in the middle of a crash gets the end card, and the score, right away.)
  function leave() {
    leaving = true;
    if (mode === 'dying') { if (!ArcadeKit.onTvDevice() && ArcadeKit.boardWho() && run.score > 0) saveRun(run).catch(() => {}); finish(false); } else pause();
    leaving = false;
  }

  // The top bar's menu, the leaderboard or a question is over the game.
  const showing = el => !!el && el.getClientRects().length > 0;
  const covered = () => showing(document.querySelector('.ah-menu.open')) || showing(document.querySelector('.overlay[role="dialog"]:not(.hidden)')) || !!document.querySelector('.ab-confirm, .tv-overlay');
  const moving = () => !counting && !help.isOpen && !['paused', 'over'].includes(mode) && !(mode === 'clear' && UI.open);

  // ---------- size and the main loop ----------
  const city = $('crCity'), game = $('crGame'); let dpr = 1, cq = 1; cx = game.getContext('2d');
  // The weapons' charge on a computer and a TV: beside the field when there's room, and otherwise in a row under it, so they
  // never cover the ship.
  function placeKeys() { const h = app.clientHeight - 45, w = app.clientWidth; app.classList.toggle('under', TV || (w - Math.min(1080, w / (h / H)) * h / H) / 2 < 272); }
  function size() {
    placeKeys();
    stageW = Math.max(200, stage.clientWidth); stageH = Math.max(160, stage.clientHeight); const oldW = W; S = stageH / H; W = clamp(stageW / S, 440, 1080); if (stageW / S < 440) S = stageW / 440; OX = (stageW - W * S) / 2; dpr = Math.min(2, window.devicePixelRatio || 1);
    game.width = Math.round(stageW * dpr); game.height = Math.round(stageH * dpr); const cd = Math.min(1.5, dpr) * cq; city.width = Math.round(stageW * cd); city.height = Math.round(stageH * cd);
    if (P && oldW !== W) { const k = W / oldW; P.x *= k; for (const l of [foes, es, drops, shots]) for (const o of l) { o.x *= k; if (o.sx) o.sx *= k; if (o.x0) o.x0 *= k; if (o.hx) o.hx *= k; } }
    City.resize(stageW / S / 2 + 60);
  }
  let prev = 0, avg = 16, since = 0, seen = false;
  function frame(t) {
    requestAnimationFrame(frame); const ms = Math.min(100, t - prev || 16); prev = t; if (document.hidden) return;
    if (at() === 'playing' && !UI.open && covered() || at() === 'counting' && covered()) pause();
    // The end card was put away with its ✕: the title is what's under it. (A TV says how to bring the card back instead.)
    if (mode === 'over') { if (ArcadeEnd.isOpen) seen = true; else if (seen && !TV) { holding = false; UI.title(); } } else seen = false;
    if (moving()) {
      let dt = ms / 1000; while (dt > 0) { const q = Math.min(dt, 1 / 60); step(q); dt -= q; }
      if (TV && mode === 'play') fullOnes();
      avg = lerp(avg, ms, .04); since += ms; if (since > 2500 && avg > 22 && cq > .5) { cq = Math.max(.5, cq - .2); since = 0; size(); }
    }
    Snd.follow({ sound: !Blip.muted, music: Blip.musicOn && !Blip.muted, still: !moving() && !['title', 'over'].includes(mode) && !UI.open });
    draw(dpr); hud();
  }
  // A TV remote has one button to spare, and that's the EMP. The other two go off by themselves once they're full.
  function fullOnes() { const busy = boss ? boss.t > boss.enter && !boss.dying : foes.length > 4; if (!busy) return; if (P.lance >= 2) Special.lance(); if (P.salvo >= 2) Special.salvo(); }

  const touchMode = () => { if (!touch() && !TV) { app.classList.add('touch'); size(); } };
  if (window.matchMedia('(pointer:coarse)').matches) touchMode();
  window.addEventListener('touchstart', touchMode, { passive: true, once: true });

  // ---------- how to play ----------
  const pick3 = (onTouch, keys, pad) => (TV ? pad : touch() ? onTouch : keys);
  const help = Tutorial.create('corporun', [
    {
      emoji: '🛩️', title: 'Fly',
      html: `<table>
          ${pick3('<tr><td>📱 Touch screen</td><td>Use the joystick, or drag anywhere on the game.</td></tr>',
            '<tr><td>⌨️ Keyboard</td><td>Use the arrow keys or <b>W</b> <b>A</b> <b>S</b> <b>D</b>, or drag with the mouse. <b>P</b> pauses.</td></tr>',
            '<tr><td>📺 Remote</td><td>Use the arrows.</td></tr>')}
          <tr><td>🎮 Controller</td><td>Use the D-pad or the left stick. <b>Start</b> pauses.</td></tr>
        </table>
        <p>Your guns fire on their own. Each level ends with a boss, and beating it unlocks the next level.</p>`
    },
    {
      emoji: '🛡️', title: 'Stay alive',
      html: `<p>Hits drain your <b>shield</b> first. Stay out of trouble for about 3 seconds and it fills back up. Once your shield is gone, each hit damages your hull, and the third one destroys your ship.</p>
        <p>After a crash you can try the same level again, with the creds you had when it started.</p>
        <p><b>Creds</b> are your score, and they fly to you when you get close. Keep destroying enemies to earn up to 5 times as many.</p>`
    },
    {
      emoji: '⚡', title: 'Special weapons',
      html: `<table>
          <tr><td>Rail Lance${pick3('', '<br><b>Q</b>', '')}</td><td>A huge beam burns through everything above you. It charges as you destroy enemies.</td></tr>
          <tr><td>Seeker Salvo${pick3('', '<br><b>E</b>', '')}</td><td>Ten missiles chase enemies. It charges the same way.</td></tr>
          <tr><td>EMP Pulse${pick3('', '<br><b>Space</b>', '<br><b>OK</b>')}</td><td>It turns enemy shots into creds and stuns every enemy. It recharges by itself.</td></tr>
        </table>
        <p>${pick3('Each one has its own button. ', '', 'With the remote, the Rail Lance and the Seeker Salvo go off by themselves once they\'re full. ')}On a controller, <b>X</b> is the Rail Lance, <b>R1</b> is the Seeker Salvo and <b>A</b> is the EMP Pulse.</p>`
    }
  ]);
  // How to play or the Points chart over a game that was moving: it counts 3, 2, 1 once that closes.
  let coverWait = false;
  Tutorial.watch(open => {
    if (open) { if (!UI.open && ['playing', 'counting'].includes(at())) { stopCount(); calm(); coverWait = true; } return; }
    if (!coverWait) return;
    coverWait = false;
    if (at() === 'playing' && !UI.open) counting = ArcadePaused.count(stage, () => { counting = null; });
  });

  $('helpBtn').addEventListener('click', () => help.open());
  $('scoresBtn').addEventListener('click', () => shell.openScores());
  $('pauseBtn').addEventListener('click', () => { if (['paused', 'held'].includes(at())) resume(); else pause(); });
  $('crPause').addEventListener('click', () => pause());
  Blip.muteButton($('muteBtn'));
  Blip.musicButton($('musicBtn'));

  TvPlay.setup({
    stage: app,
    steering: () => ['play', 'dying', 'clear'].includes(mode) && !UI.open,
    active: () => ['playing', 'counting'].includes(at()) && !UI.open,
    start: () => ui.querySelector('.go') || ui.querySelector('button:not(:disabled)'),
    enter: ' ',
    buttons: { 0: ' ', 2: 'q', 3: 'e', 5: 'e', 7: 'q', 9: 'p' },
    navButtons: { 9: 'p' },
    dirs: true,
    hint: 'The arrows fly your ship, and it shoots by itself. OK sets off the EMP Pulse. The Rail Lance and the Seeker Salvo go off by themselves once they\'re full. On a game controller, X is the Rail Lance, R1 is the Seeker Salvo, A is the EMP Pulse and Start pauses.'
  });

  // Back: a game that's going is kept and waits behind the title. From the title, Back goes to the arcade.
  ArcadeBack.setup({
    atMenu: () => mode === 'title' && UI.open !== 'levels',
    back: () => {
      if (UI.open === 'levels' || mode === 'over') { holding = false; UI.title(); return; }
      if (mode === 'dying') { finish(false); return; }
      pause(); if (mode !== 'over') hold();   // (after the last boss, the ending comes first)
    }
  });

  // How far they got follows whoever is playing.
  const refresh = () => ArcadeSettings.load(LEVEL).then(() => { if (at() === 'ready' && UI.open === 'title') UI.title(); });
  ArcadeProfile.onChange(refresh);

  City.init(city); buildArt(); smokeArt(); size(); new ResizeObserver(size).observe(stage); UI.title();
  if (document.fonts) document.fonts.load('900 20px Orbitron').catch(() => { /* the plain letters are fine */ });
  requestAnimationFrame(frame);
  refresh();
  paused.look();

  // Only for the browser tests.
  if (navigator.webdriver) window.CorpoTest = {
    state: at, freeze, load, fly, newGame, openLevel, special: Special, boss: () => boss, run: () => run, ship: () => P, mode: () => mode, level: () => level, time: () => lvT, field: () => W,
    all: () => ({ foes, es, drops, beams, W, H, T }), stick,
    // Straight to the boss, or to a boss that's nearly beaten.
    toBoss(hp) { foes = []; waveI = waves.length; lvT = waveEnd + 8; if (!boss) bossIn(); if (hp) { boss.t = boss.enter; boss.hp = hp; } },
    crash() { P.safe = P.inv = 0; P.sh = 0; P.hull = 1; hurt(1); }, hurt, run1: dt => step(dt)
  };
})();
