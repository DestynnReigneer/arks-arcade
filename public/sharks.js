'use strict';

// Space Sharks: the page. The rules are in sharks-engine.js; this steers the
// ship with a finger, mouse, keys, the TV remote or a controller, draws, and
// makes noise.

(() => {
  const { $ } = ArcadeKit;
  const E = SharksEngine;
  const COLORS = { reef: '#2de2e6', tiger: '#ff9f2c', hammer: '#c86bff', armor: '#9fb4d6', split: '#b6ff4a', pup: '#b6ff4a', squid: '#ff7a8a', puffer: '#14d968' };
  // Each capsule's color, and the label that floats up when the ship catches it.
  const CAPSULE_COLORS = { spread: '#ffd23f', rapid: '#3ddc84', shield: '#9ff6ff', blast: '#ff4d2e' };
  // The specials: each one's color, and the label that floats up when it goes off.
  // (Each its own color, and none a shark has: electric blue, white ice, coral and emerald green.)
  const SPECIAL_COLORS = { battery: '#8fdcff', comet: '#ffffff', squid: '#ff7a8a', puffer: '#14d968' };
  const COMET_TAIL = '#8c9dff';   // the comet's periwinkle tail and glow
  const SPECIAL_SAYS = { battery: 'Chain lightning!', comet: 'Frozen solid!', squid: 'Ink cloud!', puffer: 'Spikes!' };
  const fmt = n => n.toLocaleString('en-US');

  let g = null;
  const MOUSE = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const START = TvPlay.on ? 'Press OK to start' : MOUSE ? 'Click or press Space to start' : 'Tap to start';
  const KEEP_GOING = TvPlay.on ? 'Press OK to keep going.' : MOUSE ? 'Click or press P to keep going.' : 'Tap to keep going.';
  const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;
  // ready: the start screen. held: the start screen with a paused game waiting on it. counting: the 3, 2, 1
  // before a paused game moves again. playing | paused | over.
  let state = 'ready';
  let count = 0;           // seconds of the 3, 2, 1 still to go
  let turnPaused = false;  // paused because the phone was turned sideways
  let coverPaused = false; // paused because the top bar's menu opened over it
  const COUNT_EACH = 0.8;
  const live = () => state === 'playing' || state === 'counting';
  let lastMouse = null;    // where the mouse was when it slid off the game, for as long as nothing else steers
  let pointerX = null;     // where a finger or mouse wants the ship (world units)
  let keys = { left: false, right: false };
  let fireQueued = false, fireHeld = false, touching = false, finger = null;
  let auto = false;        // Auto shoot is on: the ship shoots as if the button were held down
  let counted = false;
  let bolts = [], rings = [];   // lightning jumping between sharks, and rings spreading from a burst or a comet
  let crumbs = [], crumbAt = 0; // what falls out of the pilot fish's mouth while it chews
  let leaving = [];             // pilot fish swimming off after their ship was lost
  const now = () => performance.now() / 1000;
  const mult = () => E.comboOf(g.chain);
  // How much bigger words are drawn on a small screen (as in draw()).
  const bigNow = () => Math.min(1.8, Math.max(1, 0.85 / scale()));
  // Floating words: their font, and the highest a word's middle can be. Above that is the band at the top (the
  // combo at its biggest pulse with its bar, the boss's name and bar, the wreck's pearls).
  const floatFont = () => `700 ${11 * bigNow()}px system-ui, sans-serif`;
  const floatTop = () => { const b = bigNow(); return 18 + 22.5 * b; };
  // A label floating up. One that would land on another moves up above it, or down when that would reach the band.
  function float(f) {
    // (Measured at the size it's drawn, so a long label and a short one are judged by their real width.)
    const b = bigNow(), step = 13 * b, top = floatTop();
    view.ctx.font = floatFont();
    f.w = view.ctx.measureText(f.text).width + 4 * b;
    f.x = Math.max(f.w / 2 + 2, Math.min(E.W - f.w / 2 - 2, f.x));
    const clash = y => floats.some(o => Math.abs(o.x - f.x) < (o.w + f.w) / 2 && Math.abs(o.y - y) < step);
    const from = Math.max(top, f.y);
    let y = from;
    // Up first; a word never goes above the band at the top (the combo and the boss's bar), so it moves down instead.
    for (let i = 1; i <= 6 && clash(y); i++) y = from - i * step;
    if (y < top || clash(y)) { y = from; for (let i = 1; i <= 10 && clash(y); i++) y = from + i * step; }
    f.y = y;
    floats.push(f);
  }
  let last = performance.now(), particles = [], floats = [], flash = 0, shake = 0, banner = null, scroll = 0, bump = 0, tinkAt = 0;

  const shell = GameShell.create({ game: 'sharks', boards: { classic: 'Classic' }, mount: $('stage'), onAgain: () => newGame(), onSetup: () => newGame() });
  // As tall as the room under the score row allows (fitCanvas measures what's below and what the browser's bars cover).
  const view = GameShell.fitCanvas($('canvas'), { aspect: E.W / E.H });
  // Things above the game settle after it was first sized (the top bar's spacer, the title, the score row), which
  // moves it without changing its size, so it's sized again whenever one of them changes height or the fonts arrive.
  {
    const above = new ResizeObserver(() => view.resize());
    for (const n of document.body.children) if (n.compareDocumentPosition($('stage')) & Node.DOCUMENT_POSITION_FOLLOWING) above.observe(n);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => view.resize());
  }
  const scale = () => view.size.w / E.W;

  function newGame() {
    g = E.create(chosen());
    state = 'ready'; coverPaused = false;
    showOptions();
    counted = false;
    particles = []; floats = []; flash = 0; banner = null; bump = 0; bolts = []; rings = []; leaving = []; crumbs = [];
    fireQueued = false; touching = false; finger = null; lastMouse = null;
    $('pauseBtn').textContent = '⏸';
    shell.hideOver();
    document.body.dataset.state = 'ready';
    message('Space Sharks', START);
    hud();
  }

  function message(title, text, held = false) {
    $('stageMsg').classList.toggle('hidden', !title);
    $('heldBtns').hidden = !held;
    if (title) { $('stageMsg').querySelector('b').textContent = title; $('stageMsg').querySelector('span').textContent = text || ''; }
  }

  // ---- a paused game ----------------------------------------------------------------------
  // Whenever the game stops partway (its own pause, Back, the page closing), it's frozen and kept (paused.js).
  // The kept copy goes the moment the game is picked up again, so the same moment is never played twice.
  // A game belongs to whoever started it (`mine`), and so does its kept copy: someone else picked on this device
  // meanwhile isn't handed it. `stamp` names the kept copy; picking the game up asks for that one, and whoever
  // asks second (another tab, another device) is told it's gone.
  let mine = ArcadePaused.owner(), stamp = '', taking = false;
  const pausedLine = () => `Paused on stage ${fmt(g.stage)} with ${plural(g.score, 'point')}`;
  // (While a pickup is still being answered, the copy stays on this device: the arcade's row may be someone
  // else's newer game.)
  function freeze() { stamp = ArcadePaused.keep('sharks', E.freeze(g), pausedLine(), mine, { deviceOnly: taking }); }
  // The start screen with the paused game behind it: Continue, or New game.
  function hold() {
    state = 'held';
    document.body.dataset.state = 'held';
    banner = null; touching = false; finger = null; fireHeld = false;
    $('pauseBtn').textContent = '▶';
    message('Space Sharks', `${pausedLine()}.`, true);
    $('heldMore').textContent = ArcadePaused.MORE;
    $('heldMore').hidden = !ArcadePaused.more('sharks');
    hud();
    if (MOUSE && !TvPlay.on) $('continueBtn').focus({ preventScroll: true });
  }
  // A game paused earlier by whoever is playing now, here or on another device, waits on the start screen.
  function lookForPaused() {
    const asked = ArcadePaused.owner();
    ArcadePaused.find('sharks').then(kept => {
      if (!kept || state !== 'ready' || counted || ArcadePaused.owner() !== asked) return;
      const thawed = E.thaw(kept.state);
      if (!thawed) { ArcadePaused.clear('sharks', asked, kept.stamp); return; }
      g = thawed; mine = asked; stamp = kept.stamp;
      ArcadePaused.own('sharks', stamp, mine);
      hold();
    });
  }
  // 3, 2, 1, and the game moves again.
  function resume() {
    if (state !== 'paused' && state !== 'held') return;
    // Someone else was picked while it waited: it isn't theirs to continue.
    if (state === 'held' && ArcadePaused.owner() !== mine) { newGame(); lookForPaused(); return; }
    Blip.unlock();
    counted = true;
    turnPaused = false; coverPaused = false;
    state = 'counting';
    count = COUNT_EACH * 3;
    document.body.dataset.state = 'playing';
    $('pauseBtn').textContent = '⏸';
    message(null);
    last = performance.now();
    if (!stamp) return;
    const asked = stamp;
    stamp = ''; taking = true;
    ArcadePaused.take('sharks', asked, mine).then(ok => {
      taking = false;
      // It was this game's to take: a copy kept on the device meanwhile goes to the arcade now.
      if (ok) { if (stamp && (state === 'paused' || state === 'held')) freeze(); return; }
      // It was picked up in another tab or on another device first.
      if (stamp) { ArcadePaused.forget('sharks', mine); stamp = ''; }
      if (state === 'over' || state === 'ready') return;
      ArcadeKit.toast('This game was picked up somewhere else.', 3200);
      newGame();
      lookForPaused();
    });
  }
  async function wantNew() {
    const answer = await ArcadePaused.askNew();
    if (state !== 'held') return;
    if (answer === 'continue') resume();
    else if (answer === 'new') { ArcadePaused.clear('sharks', mine); stamp = ''; newGame(); }
  }
  // A number too long for its box (a 7-digit score) gets a smaller font until it fits.
  function fitIn(el, text) {
    if (el.textContent === text) return;
    el.textContent = text;
    el.style.fontSize = '';
    const room = el.parentElement.clientWidth - 20, w = el.getBoundingClientRect().width;
    if (room > 0 && w > room) el.style.fontSize = `${parseFloat(getComputedStyle(el).fontSize) * room / w}px`;
  }
  function hud() {
    fitIn($('score'), fmt(g.score));
    $('stageNo').textContent = g.stage;
    $('ships').textContent = g.ships > 0 ? `🚀×${g.ships}` : '–';
    fitIn($('best'), fmt(shell.best('classic')));
  }
  const bannerShown = () => !!banner && live();
  function say(title, text, secs = 1.6) { banner = { title, text, t: secs, dur: secs }; }
  function sayStage() {
    if (g.boss) say(`Stage ${g.stage}: ${E.BOSS_NAME}`, 'Shoot off its fins, and hit its mouth when the jaws open!', 2.6);
    else if (g.bonus) say(`Stage ${g.stage}: The wreck`, `Nothing can hurt you, collect all ${E.BONUS_COUNT} pearls!`, 2.8);
    else say(`Stage ${g.stage}`, E.stageName(g.stage));
  }

  function wantStart() {
    if (state === 'paused') { pause(false); return; }
    if (state !== 'ready') return;
    Blip.unlock();
    mine = ArcadePaused.owner(); stamp = '';
    ArcadePaused.began('sharks', mine);
    state = 'playing';
    takeChoices();
    document.body.dataset.state = 'playing';
    message(null);
    if (!counted) { counted = true; if (window.ArcadeStats) ArcadeStats.play(); }
    say(`Stage ${g.stage}`, E.stageName(g.stage));
    last = performance.now();
  }
  function pause(on = live()) {
    if (on && live()) {
      state = 'paused'; coverPaused = false;
      message('Paused', KEEP_GOING);
      freeze();
    } else if (!on && state === 'paused') { resume(); return; }
    else return;
    document.body.dataset.state = state;
    $('pauseBtn').textContent = state === 'paused' ? '▶' : '⏸';
  }

  // The Points chart (points.js) or How to play, opened from the top bar: the game waits under it (help.isOpen is
  // true while it's open), and a game that was going counts 3, 2, 1 when it closes, the way it does after Pause. Opening the
  // menu already paused it, so that pause is the one the chart closes back out of.
  let coverWait = false;
  Tutorial.watch(open => {
    if (open) { coverWait = live() || (state === 'paused' && coverPaused); return; }
    if (!coverWait) return;
    coverWait = false;
    if (state === 'paused') resume();
    else if (live()) { state = 'counting'; count = COUNT_EACH * 3; last = performance.now(); }
  });

  // ---- loop -------------------------------------------------------------------------------
  // The top bar's menu or the High scores window is open over the game.
  const showing = el => !!el && el.getClientRects().length > 0;
  // (A menu on its way out, still fading, doesn't count: its Keep going button carries the game on.)
  const covered = () => showing(document.querySelector('.ah-menu.open')) || showing(document.querySelector('.overlay[role="dialog"]:not(.hidden)'));

  // A phone turned sideways shows this tall game as a narrow strip, so it waits for the phone to be upright.
  // (At least 560 wide, so an upright phone in split screen, or with its keyboard up, isn't taken for a sideways one.)
  const SIDEWAYS = window.matchMedia ? window.matchMedia('(orientation: landscape) and (min-width: 560px) and (max-height: 500px) and (pointer: coarse)') : null;
  const turned = () => !!SIDEWAYS && SIDEWAYS.matches && !TvPlay.on;

  function frame(now) {
    const side = turned();
    document.body.classList.toggle('sharks-turned', side);
    if (side && live()) { pause(true); turnPaused = true; }
    else if (!side && turnPaused && state === 'paused' && !covered() && !help.isOpen) pause(false);
    if (live() && covered()) { pause(true); coverPaused = true; }
    // The menu went away and nothing else opened from it: this is a pause like any other now.
    else if (coverPaused && !covered() && !help.isOpen) coverPaused = false;
    Blip.musicPlaying(state === 'playing');
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (state === 'counting' && !help.isOpen) {
      // Nothing moves during the count but your own ship, so you can get it where you want it.
      const p = g.player, edge = E.SHIP_R;
      if (p.alive) {
        if (pointerX != null) p.x += Math.max(-E.DRAG_SPEED * dt, Math.min(E.DRAG_SPEED * dt, pointerX - p.x));
        else p.x += ((keys.right ? 1 : 0) - (keys.left ? 1 : 0)) * E.SHIP_SPEED * dt;
        p.x = Math.max(edge, Math.min(E.W - edge, p.x));
      }
      const was = Math.ceil(count / COUNT_EACH);
      count -= dt;
      if (count <= 0) { state = 'playing'; takeChoices(); if (g.phase === 'intro') sayStage(); Blip.tone(880, 0.16, { type: 'square', volume: 0.04 }); }
      else if (Math.ceil(count / COUNT_EACH) !== was) Blip.tone(440, 0.08, { type: 'square', volume: 0.035 });
    }
    if (state === 'playing' && !help.isOpen) {
      const input = { fire: fireQueued, hold: fireHeld || touching || auto || (TvPlay.on && tvPlaying) };
      fireQueued = false;
      // (A mouse that slid off the game keeps the ship where it left while a whirlpool is open, or the whirlpool would
      // take a ship nobody is steering.)
      const to = pointerX != null ? pointerX : g.pool ? lastMouse : null;
      if (to != null) input.x = to;
      else input.move = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      E.step(g, dt, input);
      react();
      // The wreck rushes by, so the stars do too (not on a device that asks for less motion).
      scroll += dt * (g.phase === 'bonus' && !calmly() ? 4 : 1);
    }
    if (state === 'playing' && g.pilot && g.pilot.chew > 0 && !calmly() && (crumbAt -= dt) <= 0) {
      crumbAt = 0.3;
      const k = fishSize(), a = g.pilot.ang;
      crumbs.push({ x: g.pilot.x + Math.cos(a) * 10 * k, y: g.pilot.y + Math.sin(a) * 10 * k + 2, vx: (Math.random() - 0.5) * 24, life: 0.7 });
    }
    for (const q of crumbs) { q.x += q.vx * dt; q.y += 38 * dt; q.life -= dt; }
    crumbs = crumbs.filter(q => q.life > 0);
    for (const f of leaving) { f.life -= dt; f.x += f.side * 70 * dt; f.y -= 150 * dt; }
    leaving = leaving.filter(f => f.life > 0);
    for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    particles = particles.filter(p => p.life > 0);
    // Words drift up until the band at the top, and one that drifts into a word stopped above it stops under it.
    const fTop = floatTop(), fStep = 13 * bigNow();
    floats.sort((a, b) => a.y - b.y);
    floats.forEach((f, i) => {
      let y = Math.max(fTop, f.y - 22 * dt);
      for (let j = 0; j < i; j++) { const o = floats[j]; if (Math.abs(o.x - f.x) < (o.w + f.w) / 2 && o.y < f.y) y = Math.max(y, Math.min(f.y, o.y + fStep)); }
      f.y = y; f.life -= dt;
    });
    floats = floats.filter(f => f.life > 0);
    if (banner && state === 'playing') { banner.t -= dt; if (banner.t <= 0) banner = null; }
    flash = Math.max(0, flash - dt * 2);
    bump = Math.max(0, bump - dt * 2.5);
    for (const b of bolts) b.life -= dt;
    bolts = bolts.filter(b => b.life > 0);
    for (const r of rings) r.life -= dt;
    rings = rings.filter(r => r.life > 0);
    shake = Math.max(0, shake - dt * 40);
    draw();
    requestAnimationFrame(frame);
  }

  function react() {
    for (const ev of g.events) {
      if (ev.t === 'shot') Blip.tone([1250, 620], 0.07, { type: 'square', volume: 0.03 });
      else if (ev.t === 'bullet') Blip.tone([420, 300], 0.06, { type: 'triangle', volume: 0.025 });
      else if (ev.t === 'hurt') { Blip.tone(ev.kind === 'armor' ? [900, 600] : 300, 0.06, { type: 'square', volume: 0.05 }); burst(ev.x, ev.y, '#ffffff', 6); if (ev.spin) burst(ev.x, ev.y, '#ff4f7a', 16); }
      else if (ev.t === 'split') { Blip.tone([500, 900], 0.12, { type: 'triangle', volume: 0.04 }); burst(ev.x, ev.y, COLORS.split, 10); }
      else if (ev.t === 'capsule') Blip.tune([[660, 0.06], [880, 0.1]], { type: 'triangle', volume: 0.04 });
      else if (ev.t === 'power') {
        Blip.tune([[523, 0.07], [784, 0.07], [1047, 0.07], [1568, 0.18]], { type: 'square', volume: 0.06 });
        const text = ev.kind === 'spread' ? (ev.spread >= 2 ? 'Five-way spread!' : 'Spread shot!') : ev.kind === 'rapid' ? 'Rapid fire!' : ev.kind === 'shield' ? 'Shield up!' : 'Blast shots!';
        float({ x: Math.max(60, Math.min(E.W - 60, ev.x)), y: E.SHIP_Y - 34, text, life: 1.4, color: CAPSULE_COLORS[ev.kind] });
        burst(ev.x, ev.y, CAPSULE_COLORS[ev.kind], 14);
      } else if (ev.t === 'down') {
        // A power-up took the hit: it sounds like powering down, and breaks apart in its own color around the ship.
        const text = ev.lost === 'rapid' ? 'Rapid fire lost' : ev.lost === 'blast' ? 'Blast shots lost' : ev.spread ? 'Back to three-way' : 'Spread shot lost';
        Blip.tune([[880, 0.07], [659, 0.07], [494, 0.07], [330, 0.2]], { type: 'square', volume: 0.06 });
        shake = Math.max(shake, 6);
        rings.push({ x: g.player.x, y: E.SHIP_Y, r: 30, life: 0.45, dur: 0.45, color: '255,143,181' });
        burst(g.player.x, E.SHIP_Y, CAPSULE_COLORS[ev.lost], 22);
        burst(g.player.x, E.SHIP_Y, '#ffffff', 10);
        float({ x: Math.max(60, Math.min(E.W - 60, g.player.x)), y: E.SHIP_Y - 40, text, life: 1.4, color: '#ff8fb5' });
      } else if (ev.t === 'shieldPop') {
        Blip.tone([700, 200], 0.25, { type: 'triangle', volume: 0.06 });
        burst(ev.x, ev.y, CAPSULE_COLORS.shield, 24);
        float({ x: Math.max(60, Math.min(E.W - 60, ev.x)), y: E.SHIP_Y - 34, text: 'Shield popped!', life: 1.2, color: CAPSULE_COLORS.shield });
      } else if (ev.t === 'blast') {
        // a blast shot bursting where it hit
        rings.push({ x: ev.x, y: ev.y, r: E.BLAST_R, life: 0.28, dur: 0.28, color: '255,77,46' });
        burst(ev.x, ev.y, CAPSULE_COLORS.blast, 8);
        if (now() - tinkAt > 0.05) { tinkAt = now(); Blip.noise(0.08, 0.06); }
      } else if (ev.t === 'special') {
        const color = SPECIAL_COLORS[ev.kind];
        float({ x: Math.max(60, Math.min(E.W - 60, ev.x)), y: ev.y - 16, text: SPECIAL_SAYS[ev.kind], life: 1.4, color });
        burst(ev.x, ev.y, color, 20);
        if (ev.kind === 'battery') { shake = 5; Blip.tone([1800, 600], 0.18, { type: 'sawtooth', volume: 0.05 }); }
        else if (ev.kind === 'comet') { rings.push({ x: ev.x, y: ev.y, r: E.FREEZE_R, life: 0.5, dur: 0.5, color: '191,243,255' }); Blip.tune([[1568, 0.05], [2093, 0.05], [2637, 0.12]], { type: 'triangle', volume: 0.05 }); }
        else if (ev.kind === 'squid') { for (let i = 0; i < 3; i++) burst(ev.x, ev.y, '#2a1a44', 14); Blip.tone([300, 120], 0.3, { type: 'triangle', volume: 0.05 }); }
        else { shake = 4; Blip.tone([900, 300], 0.15, { type: 'square', volume: 0.05 }); }
      } else if (ev.t === 'zap') {
        bolts.push({ x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2, life: 0.32, power: ev.power });
        Blip.tone([1400 - ev.n * 90, 500], 0.06, { type: 'sawtooth', volume: 0.03 + ev.power / 3000 });
        burst(ev.x2, ev.y2, '#e8fbff', 6);
      } else if (ev.t === 'combo') { bump = 1; Blip.tune([[784, 0.06], [1175, 0.12]], { type: 'square', volume: 0.05 }); }
      else if (ev.t === 'tink') { if (ev.spin) burst(ev.x, ev.y + 12, '#ffffff', 4); if (now() - tinkAt > 0.07) { tinkAt = now(); Blip.tone(1400, 0.03, { type: 'square', volume: 0.02 }); } }
      else if (ev.t === 'bossHurt') { Blip.tone([500, 250], 0.08, { type: 'sawtooth', volume: 0.05 }); burst(ev.x, ev.y, '#ff4f7a', 8); }
      else if (ev.t === 'finOff') {
        shake = 8; Blip.noise(0.3, 0.14); burst(ev.x, ev.y, '#ffd23f', 30); burst(ev.x, ev.y, '#ffffff', 14);
        float({ x: ev.x, y: ev.y, text: `+${fmt(ev.points)}`, life: 1.2, color: '#ffd23f' });
      } else if (ev.t === 'roar') Blip.tone([140, 70], 0.9, { type: 'sawtooth', volume: 0.06 });
      else if (ev.t === 'call') Blip.tone([300, 700], 0.3, { type: 'triangle', volume: 0.04 });
      else if (ev.t === 'bossDown') {
        shake = 18; flash = 0;
        Blip.noise(0.9, 0.24);
        Blip.tune([[392, 0.1], [523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.35]], { type: 'square', volume: 0.07 });
        for (const c of ['#ffffff', '#ff4f7a', '#ffd23f', '#2de2e6']) { burst(ev.x, ev.y, c, 30); burst(ev.x - 30, ev.y + 10, c, 10); burst(ev.x + 30, ev.y + 10, c, 10); }
        say(`${E.BOSS_NAME} is down!`, `+${fmt(ev.points)}`, 2.6);
      }
      else if (ev.t === 'kill') {
        Blip.tone(ev.kind === 'hammer' ? [520, 130] : [760, 240], ev.kind === 'hammer' ? 0.22 : 0.1, { type: 'sawtooth', volume: 0.05 });
        burst(ev.x, ev.y, COLORS[ev.kind], ev.kind === 'hammer' ? 26 : 14);
        if (ev.frozen) { burst(ev.x, ev.y, '#ffffff', 12); burst(ev.x, ev.y, SPECIAL_COLORS.comet, 12); Blip.tone([2400, 1200], 0.08, { type: 'triangle', volume: 0.04 }); }
        if ((ev.moving || mult() > 1) && ev.points) float({ x: ev.x, y: ev.y, text: `+${fmt(ev.points)}`, life: 0.9, color: COLORS[ev.kind] });
      } else if (ev.t === 'dive') Blip.tone([900, 380], 0.28, { type: 'triangle', volume: 0.025 });
      else if (ev.t === 'whirl') Blip.tone([180, 520], 0.8, { type: 'sawtooth', volume: 0.04 });
      else if (ev.t === 'gulp') { if (now() - tinkAt > 0.07) { tinkAt = now(); Blip.tone([340, 150], 0.08, { type: 'triangle', volume: 0.04 }); } }
      else if (ev.t === 'under') {
        Blip.tune([[880, 0.08], [660, 0.08], [880, 0.08], [660, 0.08]], { type: 'square', volume: 0.05 });
        float({ x: g.player.x, y: E.SHIP_Y - 36, text: 'Look out!', life: 0.9, color: '#ffffff', pool: true });
      } else if (ev.t === 'spit') { Blip.noise(0.3, 0.1); if (!calmly()) shake = Math.max(shake, 4); }
      else if (ev.t === 'poolShut') { floats = floats.filter(f => !f.pool); rings.push({ x: ev.x, y: ev.y, r: 46, life: 0.35, dur: 0.35, color: '45,226,230' }); burst(ev.x, ev.y, '#c86bff', 12); }
      else if (ev.t === 'bubble') Blip.tune([[523, 0.06], [784, 0.08]], { type: 'triangle', volume: 0.025 });
      else if (ev.t === 'pilot') {
        Blip.tune([[784, 0.06], [988, 0.06], [1319, 0.06], [1568, 0.16]], { type: 'triangle', volume: 0.06 });
        burst(ev.x, ev.y, '#9ff6ff', 22);
        float({ x: ev.x, y: ev.y - 28, text: 'Pilot fish!', life: 1.4, color: PILOT });
      } else if (ev.t === 'yum') {
        Blip.tune([[500, 0.04], [700, 0.06]], { type: 'square', volume: 0.045 });
        burst(ev.x, ev.y, '#ff8fb5', 8);
        float({ x: ev.x, y: ev.y - 20, text: 'Yum!', life: 0.8, color: PILOT });
      } else if (ev.t === 'pilotOff') leaving.push({ x: ev.x, y: ev.y, side: ev.x < E.W / 2 ? 1 : -1, life: 1.6 });
      else if (ev.t === 'pearl') { Blip.tone(620 + ev.n * 18, 0.07, { type: 'triangle', volume: 0.045 }); burst(ev.x, ev.y, '#ffffff', 5); }
      else if (ev.t === 'bump') {
        Blip.noise(0.2, 0.12); Blip.tone([200, 90], 0.2, { type: 'sawtooth', volume: 0.05 });
        if (!calmly()) shake = Math.max(shake, 7);
        burst(ev.x, ev.y - 6, '#a9b8da', 18); burst(ev.x, ev.y, '#ffd6f0', ev.lost * 4);
        float({ x: ev.x, y: E.SHIP_Y - 34, text: ev.lost ? `−${plural(ev.lost, 'pearl')}` : 'Bump!', life: 1.2, color: '#ff8fb5' });
      }
      else if (ev.t === 'died') {
        flash = 1; shake = 10;
        Blip.noise(0.35, 0.16);
        burst(ev.x, ev.y, '#ffffff', 30);
        burst(ev.x, ev.y, '#ff4f7a', 18);
      } else if (ev.t === 'extra') { Blip.tune([[784, 0.07], [988, 0.07], [1319, 0.2]], { type: 'square', volume: 0.06 }); float({ x: Math.max(60, Math.min(E.W - 60, g.player.x)), y: E.SHIP_Y - 34, text: '🚀 Extra ship!', life: 1.4, color: '#2de2e6' }); }
      else if (ev.t === 'stage') sayStage();
      else if (ev.t === 'cleared') Blip.tune([[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.25]], { type: 'square', volume: 0.06 });
      else if (ev.t === 'tally') {
        Blip.tune(ev.perfect ? [[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.1], [1319, 0.3]] : [[523, 0.1], [659, 0.2]], { type: 'square', volume: 0.06 });
        say(ev.perfect ? `Perfect! All ${ev.total} pearls!` : `You got ${ev.hits} of ${ev.total} pearls`, `+${fmt(ev.bonus)} bonus`, 3);
      } else if (ev.t === 'over') {
        state = 'over';
        document.body.dataset.state = 'over';
        banner = null;
        shell.over({
          score: g.score, board: 'classic',
          detail: `Cleared ${plural(g.stage - 1, 'stage')}${g.pearls ? ',' : ' and'} took out ${plural(g.kills, 'shark')}${g.pearls ? ` and collected ${plural(g.pearls, 'pearl')}` : ''}. ${E.hitRate(g)}% of your shots hit.`,
          lost: 'The sharks got your last ship!', delay: 500
        });
      }
    }
    if (g.events.length) hud();
  }

  function burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 40 + Math.random() * 170;
      particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.3 + Math.random() * 0.4, color });
    }
  }

  // ---- drawing -----------------------------------------------------------------------------
  // Stars in three layers that drift down at different speeds, the same every time.
  const STARS = (() => {
    let s = 11;
    const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    return Array.from({ length: 90 }, (_, i) => ({ x: r() * E.W, y: r() * E.H, r: 0.4 + r() * 1.1, tw: r() * 6, v: 8 + (i % 3) * 14, c: ['#ffffff', '#9ff6ff', '#ffb3e6'][i % 3] }));
  })();
  const TINTS = ['#0b1030', '#1a0d33', '#06202b', '#200c26', '#0c1a36', '#190f2c'];

  // A shark seen from above, nose toward +x, about 2.6 r long.
  function shark(ctx, e, now) {
    const r = e.r, color = e.kind === 'hammer' && e.hp < 2 ? '#ff4f7a' : COLORS[e.kind];
    const swish = Math.sin(now * (e.state === 'slot' ? 5 : 11) + e.id) * 0.35;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate(e.ang);
    // tail
    ctx.save();
    ctx.translate(-r * 0.85, 0);
    ctx.rotate(swish);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(-r * 0.85, -r * 0.62); ctx.lineTo(-r * 0.5, 0); ctx.lineTo(-r * 0.85, r * 0.62);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    // side fins
    ctx.fillStyle = color;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.3, s * r * 0.4); ctx.lineTo(-r * 0.45, s * r * 1.05); ctx.lineTo(-r * 0.2, s * r * 0.4);
      ctx.closePath(); ctx.fill();
    }
    // body
    const body = ctx.createLinearGradient(0, -r * 0.6, 0, r * 0.6);
    body.addColorStop(0, '#0a0a16'); body.addColorStop(0.5, color); body.addColorStop(1, '#0a0a16');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(r * 1.3, 0);
    ctx.quadraticCurveTo(r * 0.5, -r * 0.72, -r * 0.9, 0);
    ctx.quadraticCurveTo(r * 0.5, r * 0.72, r * 1.3, 0);
    ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 1.2; ctx.stroke();
    if (e.kind === 'tiger') {
      ctx.strokeStyle = 'rgba(10,10,22,0.75)'; ctx.lineWidth = 1.6;
      for (const x of [0.35, 0, -0.35]) { ctx.beginPath(); ctx.moveTo(r * x, -r * 0.34); ctx.lineTo(r * (x - 0.12), r * 0.34); ctx.stroke(); }
    }
    if (e.kind === 'armor') {
      // plates across the back, and cracks that grow with each hit
      ctx.strokeStyle = 'rgba(20,24,40,0.85)'; ctx.lineWidth = 1.4;
      for (const x of [0.55, 0.15, -0.25]) { ctx.beginPath(); ctx.moveTo(r * x, -r * 0.45); ctx.quadraticCurveTo(r * (x + 0.12), 0, r * x, r * 0.45); ctx.stroke(); }
      const cracks = E.KINDS.armor.hp - e.hp;
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.1;
      if (cracks >= 1) { ctx.beginPath(); ctx.moveTo(r * 0.7, -r * 0.3); ctx.lineTo(r * 0.4, -r * 0.05); ctx.lineTo(r * 0.55, r * 0.1); ctx.lineTo(r * 0.2, r * 0.32); ctx.stroke(); }
      if (cracks >= 2) { ctx.beginPath(); ctx.moveTo(-r * 0.1, r * 0.4); ctx.lineTo(-r * 0.25, r * 0.1); ctx.lineTo(-r * 0.05, -r * 0.1); ctx.lineTo(-r * 0.4, -r * 0.35); ctx.stroke(); }
    }
    if (e.kind === 'split' || e.kind === 'pup') {
      // a seam down the middle, where a splitter comes apart
      ctx.strokeStyle = 'rgba(10,10,22,0.8)'; ctx.lineWidth = 1.2; ctx.setLineDash([2.5, 2]);
      ctx.beginPath(); ctx.moveTo(r * 1.1, 0); ctx.lineTo(-r * 0.8, 0); ctx.stroke(); ctx.setLineDash([]);
    }
    if (e.kind === 'hammer') {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(r * 0.95, -r * 0.95); ctx.quadraticCurveTo(r * 1.5, 0, r * 0.95, r * 0.95);
      ctx.lineTo(r * 0.72, r * 0.95); ctx.quadraticCurveTo(r * 1.05, 0, r * 0.72, -r * 0.95);
      ctx.closePath(); ctx.fill();
    }
    // back fin and eyes
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.moveTo(r * 0.25, 0); ctx.lineTo(-r * 0.35, -r * 0.12); ctx.lineTo(-r * 0.35, r * 0.12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    const ex = e.kind === 'hammer' ? r * 0.92 : r * 0.82, ey = e.kind === 'hammer' ? r * 0.86 : r * 0.26;
    ctx.fillRect(ex - 1.2, -ey - 1.2, 2.4, 2.4); ctx.fillRect(ex - 1.2, ey - 1.2, 2.4, 2.4);
    ctx.restore();
  }
  // What a shark carries is drawn after every shark, so the comet's tail shows over the shark behind it.
  function carriedOn(ctx, e, now) {
    ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.ang); carried(ctx, e.carry, e.r, now); ctx.restore();
  }

  // What a shark carries, strapped across its back (drawn in the shark's own turned space, nose toward +x).
  function carried(ctx, kind, r, now) {
    const pulse = 0.5 + Math.sin(now * 9) * 0.5;
    if (kind === 'battery') {
      // a fat electric-blue cell with a terminal at the front and a bolt on it
      const w = r * 1.15, h = r * 0.78;
      ctx.fillStyle = '#1a1a2a';
      ctx.fillRect(-w * 0.55 - 1, -h / 2 - 1, w + 2, h + 2);
      ctx.fillStyle = SPECIAL_COLORS.battery;
      ctx.fillRect(-w * 0.55, -h / 2, w, h);
      ctx.fillRect(w * 0.45, -h * 0.2, r * 0.18, h * 0.4);
      ctx.fillStyle = '#1a1a2a';
      ctx.beginPath(); ctx.moveTo(w * 0.18, -h * 0.4); ctx.lineTo(-w * 0.08, h * 0.04); ctx.lineTo(w * 0.06, h * 0.04); ctx.lineTo(-w * 0.2, h * 0.42); ctx.lineTo(w * 0.04, -h * 0.02); ctx.lineTo(-w * 0.1, -h * 0.02); ctx.closePath(); ctx.fill();
      // sparks jumping off the terminal
      if (Math.floor(now * 14) % 3 === 0) { ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(w * 0.62, 0); ctx.lineTo(w * 0.85, -r * 0.25 * pulse); ctx.lineTo(w * 0.95, r * 0.1); ctx.stroke(); }
    } else {
      // a frozen comet: a big white ice ball with a long periwinkle tail streaming back past the shark's tail
      const R = r * 0.9;
      for (const [w, len, rgb] of [[1.1, 3.4, '140,157,255'], [0.75, 2.9, '184,196,255'], [0.38, 2.4, '255,255,255']]) {
        const tail = ctx.createLinearGradient(r * 0.2, 0, -r * len, 0);
        tail.addColorStop(0, `rgba(${rgb},1)`); tail.addColorStop(0.6, `rgba(${rgb},0.6)`); tail.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = tail;
        ctx.beginPath(); ctx.moveTo(r * 0.2, -R * w); ctx.quadraticCurveTo(-r * len * 0.4, -R * w * 0.7, -r * len, Math.sin(now * 7) * r * 0.15); ctx.quadraticCurveTo(-r * len * 0.4, R * w * 0.7, r * 0.2, R * w); ctx.closePath(); ctx.fill();
      }
      const ball = ctx.createRadialGradient(r * 0.1, -R * 0.3, 0, r * 0.2, 0, R);
      ball.addColorStop(0, '#ffffff'); ball.addColorStop(0.55, '#e4f0ff'); ball.addColorStop(1, COMET_TAIL);
      ctx.fillStyle = ball;
      ctx.beginPath(); ctx.arc(r * 0.2, 0, R * (1 + pulse * 0.06), 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#1a1a2a'; ctx.lineWidth = 1.2; ctx.stroke();
      // frost cracks on it, so it reads as ice and not a light
      ctx.strokeStyle = 'rgba(80,96,200,0.8)'; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(r * 0.2 - R * 0.5, -R * 0.1); ctx.lineTo(r * 0.2, R * 0.15); ctx.lineTo(r * 0.2 + R * 0.45, -R * 0.35); ctx.moveTo(r * 0.2, R * 0.15); ctx.lineTo(r * 0.2 + R * 0.1, R * 0.6); ctx.stroke();
    }
  }

  // A glow around a shark carrying something, so it stands out in the line even on a small screen.
  function carryGlow(ctx, e, now) {
    const pulse = 0.5 + Math.sin(now * 6 + e.id) * 0.5, rgb = e.carry === 'battery' ? '143,220,255' : '140,157,255';
    const glow = ctx.createRadialGradient(e.x, e.y, e.r * 0.4, e.x, e.y, e.r * 2.1);
    glow.addColorStop(0, `rgba(${rgb},${0.28 + pulse * 0.22})`); glow.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r * 2.1, 0, Math.PI * 2); ctx.fill();
  }

  // A frozen shark: a block of ice over it, with a shine.
  function iceBlock(ctx, e, now) {
    const s = e.r * 1.45, fade = Math.min(1, e.frozen * 2);
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.globalAlpha = fade;
    ctx.fillStyle = 'rgba(190,240,255,0.5)';
    ctx.strokeStyle = '#eaffff'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.3; ctx.lineTo(Math.cos(a) * s, Math.sin(a) * s); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-s * 0.5, -s * 0.2); ctx.lineTo(-s * 0.15, -s * 0.55); ctx.moveTo(-s * 0.35, s * 0.05); ctx.lineTo(0, -s * 0.3); ctx.stroke();
    // it starts to crack and flicker as it melts
    if (e.frozen < 1 && Math.floor(now * 10) % 2) { ctx.strokeStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(s * 0.5, -s * 0.4); ctx.lineTo(s * 0.1, 0); ctx.lineTo(s * 0.4, s * 0.45); ctx.stroke(); }
    ctx.restore();
  }

  // A shark in an ink cloud: see-through ink over it, so it looks inked for as long as it can't shoot or dive, with
  // drips of ink on its back. Its shape still shows through.
  function inkedOver(ctx, e) {
    const R = e.r * 1.75;
    ctx.save();
    ctx.translate(e.x, e.y);
    const ink = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    ink.addColorStop(0, 'rgba(50,28,90,0.46)'); ink.addColorStop(0.7, 'rgba(58,34,102,0.42)'); ink.addColorStop(1, 'rgba(84,58,128,0)');
    ctx.fillStyle = ink;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(e.ang);
    ctx.fillStyle = 'rgba(20,8,40,0.8)';
    for (const [x, y, s] of [[0.35, 0.1, 0.2], [-0.15, -0.2, 0.26], [-0.55, 0.15, 0.17]]) { ctx.beginPath(); ctx.arc(x * e.r, y * e.r, s * e.r, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  // An ink squid, head toward +x: a long purple mantle with fins at the tip, big eyes, and arms trailing behind.
  function squid(ctx, e, now) {
    const r = e.r, color = COLORS.squid;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate(e.ang);
    ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const y0 = (i - 2) * r * 0.2, wob = Math.sin(now * 8 + i * 1.3 + e.id) * r * 0.25;
      ctx.beginPath(); ctx.moveTo(-r * 0.3, y0); ctx.quadraticCurveTo(-r * 0.9, y0 + wob, -r * 1.45, y0 * 1.6 - wob); ctx.stroke();
    }
    ctx.lineCap = 'butt';
    const body = ctx.createLinearGradient(0, -r * 0.5, 0, r * 0.5);
    body.addColorStop(0, '#5a1a26'); body.addColorStop(0.5, color); body.addColorStop(1, '#5a1a26');
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.moveTo(r * 1.35, 0); ctx.quadraticCurveTo(r * 0.4, -r * 0.62, -r * 0.4, -r * 0.42); ctx.lineTo(-r * 0.4, r * 0.42); ctx.quadraticCurveTo(r * 0.4, r * 0.62, r * 1.35, 0); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(r * 1.35, 0); ctx.lineTo(r * 0.8, -r * 0.7); ctx.lineTo(r * 0.7, 0); ctx.lineTo(r * 0.8, r * 0.7); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(-r * 0.15, s * r * 0.3, r * 0.17, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#10101e';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(-r * 0.12, s * r * 0.3, r * 0.08, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  // A spiny puffer: a round green fish covered in spines, with a little tail, facing +x.
  function puffer(ctx, e, now) {
    const r = e.r * 0.85, puff = 1 + Math.sin(now * 4 + e.id) * 0.06;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate(e.ang);
    ctx.scale(puff, puff);
    ctx.fillStyle = COLORS.puffer;
    ctx.beginPath(); ctx.moveTo(-r * 0.9, 0); ctx.lineTo(-r * 1.45, -r * 0.5); ctx.lineTo(-r * 1.45, r * 0.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff3c4';
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      ctx.beginPath(); ctx.moveTo(Math.cos(a - 0.18) * r * 0.9, Math.sin(a - 0.18) * r * 0.9); ctx.lineTo(Math.cos(a) * r * 1.4, Math.sin(a) * r * 1.4); ctx.lineTo(Math.cos(a + 0.18) * r * 0.9, Math.sin(a + 0.18) * r * 0.9); ctx.closePath(); ctx.fill();
    }
    const body = ctx.createRadialGradient(r * 0.2, -r * 0.3, r * 0.1, 0, 0, r);
    body.addColorStop(0, '#c9ffdf'); body.addColorStop(0.55, COLORS.puffer); body.addColorStop(1, '#078a41');
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(0,70,35,0.5)';
    for (const [x, y] of [[-0.3, -0.4], [-0.45, 0.2], [0, 0.45], [0.05, -0.1]]) { ctx.beginPath(); ctx.arc(x * r, y * r, r * 0.12, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#ffffff';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(r * 0.45, s * r * 0.4, r * 0.24, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#10101e';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(r * 0.52, s * r * 0.4, r * 0.12, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  // Lightning from one shark to the next: a jagged bolt that flickers, a wide glow under a bright core.
  function bolt(ctx, b, big) {
    const n = 7, dx = b.x2 - b.x1, dy = b.y2 - b.y1, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
    const pts = [[b.x1, b.y1]];
    for (let i = 1; i < n; i++) { const k = i / n, off = (Math.random() - 0.5) * Math.min(18, len * 0.25); pts.push([b.x1 + dx * k + nx * off, b.y1 + dy * k + ny * off]); }
    pts.push([b.x2, b.y2]);
    const a = Math.min(1, b.life / 0.2), strong = 0.5 + b.power / 200;
    for (const [w, color] of [[6 * big * strong, `rgba(110,210,255,${0.45 * a})`], [2 * big, `rgba(255,255,255,${a})`]]) {
      ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineJoin = 'round';
      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    }
  }

  // The ship, nose up. tint: its glow color.
  function ship(ctx, x, y, now, tint = '#2de2e6', spin = 0, flame = true) {
    ctx.save();
    ctx.translate(x, y);
    if (spin) ctx.rotate(spin);
    if (flame) {
      const f = 5 + Math.sin(now * 40) * 2;
      ctx.fillStyle = '#ffb347';
      ctx.beginPath(); ctx.moveTo(-3.5, 9); ctx.lineTo(0, 9 + f); ctx.lineTo(3.5, 9); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#ff2ec4';
    ctx.beginPath(); ctx.moveTo(-4, 2); ctx.lineTo(-11, 10); ctx.lineTo(-4, 8); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(4, 2); ctx.lineTo(11, 10); ctx.lineTo(4, 8); ctx.closePath(); ctx.fill();
    const hull = ctx.createLinearGradient(-6, 0, 6, 0);
    hull.addColorStop(0, '#8d97ad'); hull.addColorStop(0.5, '#ffffff'); hull.addColorStop(1, '#8d97ad');
    ctx.fillStyle = hull;
    ctx.beginPath();
    ctx.moveTo(0, -13); ctx.quadraticCurveTo(7, -3, 5, 9); ctx.lineTo(-5, 9); ctx.quadraticCurveTo(-7, -3, 0, -13);
    ctx.fill();
    ctx.fillStyle = tint;
    ctx.beginPath(); ctx.ellipse(0, -2.5, 2.6, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // How big the pilot fish is drawn: bigger on a small screen, so what it's doing can be seen on a phone.
  const fishSize = () => Math.min(1.8, Math.max(1.25, 1.6 / scale()));
  // While it chews, it's a little see-through, crumbs fall from its mouth, and a ring around it runs down with the time
  // until it can eat again.
  function chewing(ctx, f, k) {
    const left = f.chew / E.PILOT_CHEW, r = 15 * k, top = -Math.PI / 2;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(6,6,16,0.7)';
    ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = PILOT; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(f.x, f.y, r, top, top + Math.PI * 2 * left); ctx.stroke();
  }
  // The pilot fish, nose toward +x: yellow with dark bands. full: its cheeks are stuffed while it chews.
  const PILOT = '#ffd23f';
  function pilotFish(ctx, f, now, k = 1, full = false) {
    ctx.save();
    ctx.translate(f.x, f.y);
    // (It never swims upside down: facing left, it's the mirror image.)
    ctx.rotate(f.ang);
    if (Math.cos(f.ang) < 0) ctx.scale(1, -1);
    ctx.scale(k, k);
    const wag = Math.sin(now * (calmly() ? 5 : 16)) * 2;
    ctx.fillStyle = PILOT; ctx.strokeStyle = '#1b2247'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(-14, -5 + wag); ctx.lineTo(-12, wag * 0.5); ctx.lineTo(-14, 5 + wag); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-3, -4); ctx.lineTo(1, -8); ctx.lineTo(4, -4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, 0, 9, 5.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (full) { const chew = calmly() ? 0 : Math.sin(now * 14) * 0.6; ctx.beginPath(); ctx.ellipse(5, 1, 5.2, 5.8 + chew, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.fillStyle = '#1b2247';
    for (const x of [-4.5, -0.5]) ctx.fillRect(x - 1.1, -4.6, 2.2, 9.2);
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(5.6, -1.6, 1.9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#10101e'; ctx.beginPath(); ctx.arc(6.1, -1.6, 0.9, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // The bubble it's stuck in.
  function bubble(ctx, b, now) {
    const y = b.y + Math.sin(now * 2) * (calmly() ? 0 : 3);
    pilotFish(ctx, { x: b.x, y, ang: b.dir > 0 ? 0 : Math.PI }, now, 1.3);
    const shine = ctx.createRadialGradient(b.x - 6, y - 7, 1, b.x, y, E.BUBBLE_R);
    shine.addColorStop(0, 'rgba(255,255,255,0.45)'); shine.addColorStop(0.5, 'rgba(159,246,255,0.12)'); shine.addColorStop(1, 'rgba(159,246,255,0.3)');
    ctx.fillStyle = shine; ctx.strokeStyle = '#9ff6ff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(b.x, y, E.BUBBLE_R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(b.x, y, 14, 3.6, 4.5); ctx.stroke();
  }

  // The whirlpool: it grows while it opens, and holds the shots it swallowed where you can count them. Underneath, a
  // dashed lane shows where not to be; it turns red, and so does the middle, when those shots are about to come back.
  function whirlpool(ctx, now, big) {
    const o = g.pool, calm = calmly();
    const e = g.enemies.find(x => x.id === o.id), cold = !!e && e.frozen > 0;
    const grow = Math.min(1, o.t / E.POOL_WARM), force = E.poolForce(g), size = o.t <= E.POOL_WARM ? 0.25 + 0.75 * grow * grow * (3 - 2 * grow) : 0.6 + 0.4 * force;
    const red = o.warn > 0 || o.spit > 0, spin = cold ? 0 : now * (calm ? 1.2 : 5);
    const top = o.y + 40 * size, bottom = E.SHIP_Y + 16;
    if (!cold) {
      const pulse = calm ? 0.8 : 0.6 + Math.sin(now * 14) * 0.4;
      ctx.save();
      if (red) {
        const lane = ctx.createLinearGradient(0, top, 0, bottom);
        lane.addColorStop(0, `rgba(255,56,96,${0.5 * pulse})`); lane.addColorStop(1, `rgba(255,56,96,${0.28 * pulse})`);
        ctx.fillStyle = lane; ctx.fillRect(o.x - E.POOL_UNDER, top, E.POOL_UNDER * 2, bottom - top);
      }
      ctx.setLineDash([7, 7]); ctx.lineDashOffset = calm ? 0 : now * 30;
      ctx.lineWidth = 1.8 * big; ctx.strokeStyle = red ? '#ff8fb5' : `rgba(159,246,255,${0.25 + 0.4 * grow})`;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(o.x + s * E.POOL_UNDER, top); ctx.lineTo(o.x + s * E.POOL_UNDER, bottom); ctx.stroke(); }
      ctx.restore();
    }
    ctx.save();
    ctx.translate(o.x, o.y); ctx.scale(size, size);
    if (cold) ctx.globalAlpha = 0.4;
    const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 62);
    glow.addColorStop(0, '#000000'); glow.addColorStop(0.3, red ? 'rgba(130,16,50,0.9)' : 'rgba(60,20,120,0.9)'); glow.addColorStop(1, 'rgba(45,226,230,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, 62, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = red ? (i % 2 ? '#ff8fb5' : '#ff3860') : i % 2 ? '#2de2e6' : '#c86bff';
      ctx.beginPath();
      for (let k = 0; k <= 26; k++) { const a = spin + i * Math.PI / 2 + k * 0.13, r = 12 + k * 1.7; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      ctx.stroke();
    }
    ctx.fillStyle = '#05050b'; ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff36b'; ctx.lineWidth = 3;
    const n = o.fed + o.spit;
    for (let i = 0; i < n; i++) { const a = spin * 0.7 + i * Math.PI * 2 / n; ctx.beginPath(); ctx.arc(0, 0, 9, a, a + 0.42); ctx.stroke(); }
    ctx.restore();
    // Streaks beside the ship, flying the way it's being dragged.
    const drag = g.player.alive ? E.poolDrag(g) : 0, way = Math.sign(drag);
    if (Math.abs(drag) > 20) {
      ctx.strokeStyle = '#2de2e6'; ctx.lineWidth = 2 * big; ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const k = calm ? 0.25 + i * 0.12 : (now * 1.6 + i / 4) % 1, x = g.player.x + way * (16 + k * 40), y = E.SHIP_Y - 10 + i * 6;
        ctx.globalAlpha = 0.8 * (1 - k); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + way * 11, y); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    ctx.lineCap = 'butt';
  }

  // The wreck: the sunken ship's ribs going by behind, its walls with portholes and a torn edge at each side of the
  // gap (and a hole where your ship went through one), and the pearls.
  function wreck(ctx, now) {
    ctx.strokeStyle = 'rgba(116,134,173,0.16)'; ctx.lineWidth = 9;
    for (let y = (g.wreck.d * 0.5) % 110 - 110; y < E.H + 60; y += 110) { ctx.beginPath(); ctx.moveTo(-6, y - 34); ctx.quadraticCurveTo(E.W / 2, y + 60, E.W + 6, y - 34); ctx.stroke(); }
    const h = E.WALL_H;
    E.wreckWalls(g).forEach((w, i) => {
      if (w.y < -h - 4 || w.y > E.H + h + 4) return;
      for (const side of [-1, 1]) {
        const out = side < 0 ? -4 : E.W + 4, inn = w.x + side * w.half + (w.hit === side ? side * 30 : 0);
        if (side < 0 ? inn < out + 6 : inn > out - 6) continue;
        const steel = ctx.createLinearGradient(0, w.y - h, 0, w.y + h);
        steel.addColorStop(0, '#8a9cc4'); steel.addColorStop(0.5, '#55658c'); steel.addColorStop(1, '#263250');
        ctx.fillStyle = steel; ctx.strokeStyle = w.hit === side ? '#ff8fb5' : '#c4d0ec'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(out, w.y - h);
        for (const [dx, dy] of [[6, -1], [0, -0.5], [9, -0.1], [1, 0.4], [10, 1]]) ctx.lineTo(inn + side * dx, w.y + dy * h);
        ctx.lineTo(out, w.y + h); ctx.closePath(); ctx.fill(); ctx.stroke();
        for (let k = 0, x = inn + side * 28; side < 0 ? x > 6 : x < E.W - 6; x += side * 38, k++) {
          ctx.fillStyle = (i + k) % 3 ? '#0a1022' : '#ffd98a'; ctx.strokeStyle = '#c4d0ec'; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(x, w.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }
    });
    for (const q of E.wreckPearls(g)) {
      if (q.got || q.y < -10 || q.y > E.H + 10) continue;
      const shine = ctx.createRadialGradient(q.x - 2.5, q.y - 2.5, 0, q.x, q.y, 7.5);
      shine.addColorStop(0, '#ffffff'); shine.addColorStop(0.6, '#ffd6f0'); shine.addColorStop(1, '#c86bff');
      ctx.fillStyle = shine; ctx.beginPath(); ctx.arc(q.x, q.y, 7, 0, Math.PI * 2); ctx.fill();
    }
  }

  // A power-up's picture, about 14 units across, centered on (0, 0): a fan of shots, two arrows up, a ring, a burst.
  function powerIcon(ctx, kind, color, level = 1) {
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    if (kind === 'spread') {
      // shots flying out from the ship in a fan that opens upward: a small dot, then a big one at each tip
      const n = level >= 2 ? 5 : 3;
      ctx.beginPath(); ctx.arc(0, 6, 1.4, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < n; i++) {
        const a = (i / (n - 1) - 0.5) * 1.6, dx = Math.sin(a), dy = -Math.cos(a);
        ctx.beginPath(); ctx.arc(dx * 5, 6 + dy * 5, 1.2, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(dx * 10, 6 + dy * 10, 2, 0, Math.PI * 2); ctx.fill();
      }
    } else if (kind === 'rapid') {
      for (const y of [-1, 4]) { ctx.beginPath(); ctx.moveTo(-5, y + 2); ctx.lineTo(0, y - 3); ctx.lineTo(5, y + 2); ctx.stroke(); }
    } else if (kind === 'shield') {
      ctx.beginPath(); ctx.arc(0, 0, 5.5, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(-1.5, -1.5, 1.6, 0, Math.PI * 2); ctx.fill();
    } else {
      // a burst: a dot with eight rays
      ctx.beginPath(); ctx.arc(0, 0, 2.6, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4, o = i % 2 ? 5 : 6.5;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * 3.8, Math.sin(a) * 3.8); ctx.lineTo(Math.cos(a) * o, Math.sin(a) * o); ctx.stroke();
      }
    }
    ctx.lineCap = 'butt';
  }

  // A capsule floating down: a glowing pill in its power-up's color with its picture on it.
  function capsule(ctx, c, t) {
    const color = CAPSULE_COLORS[c.kind];
    ctx.save();
    ctx.translate(c.x, c.y + Math.sin(t * 5 + c.x) * 1.5);
    ctx.shadowColor = color; ctx.shadowBlur = 10;
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-11, -9, 22, 18, 9); else ctx.ellipse(0, 0, 11, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4; ctx.stroke();
    powerIcon(ctx, c.kind, '#10101e', 2);
    ctx.restore();
  }

  // Old Ironjaw, from above, nose down toward the ship: a huge dark shark with an iron jaw in two plates that swing
  // open to show its glowing mouth (the only place it can be hurt), and two big fins that can be shot off.
  function boss(ctx, b, t) {
    const B = E.BOSS, hurt = b.hurt > 0;
    ctx.save();
    ctx.translate(b.x, b.y);
    // tail, swishing at the top
    ctx.save();
    ctx.translate(0, -50);
    ctx.rotate(Math.sin(t * 3) * 0.25);
    ctx.fillStyle = '#3b2a7a';
    ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(-26, -30); ctx.lineTo(0, -16); ctx.lineTo(26, -30); ctx.closePath(); ctx.fill();
    ctx.restore();
    // the fins: whole, or a stub with sparks
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, left = b.fins[i] / b.finMax;
      ctx.save();
      ctx.scale(side, 1);
      if (left > 0) {
        ctx.fillStyle = left > 0.5 ? '#6a4cff' : left > 0.25 ? '#b04cff' : '#ff4f7a';
        ctx.beginPath(); ctx.moveTo(28, -22); ctx.lineTo(B.finDX + 18, B.finDY + 16); ctx.lineTo(32, 8); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1.2; ctx.stroke();
      } else {
        ctx.fillStyle = '#2a1d55';
        ctx.beginPath(); ctx.moveTo(30, -14); ctx.lineTo(42, -2); ctx.lineTo(32, 4); ctx.closePath(); ctx.fill();
        if (Math.floor(t * 10) % 2) { ctx.fillStyle = '#ffd23f'; ctx.fillRect(40 + Math.sin(t * 31) * 3, -4 + Math.cos(t * 23) * 3, 2.5, 2.5); }
      }
      ctx.restore();
    }
    // body
    const body = ctx.createLinearGradient(-42, 0, 42, 0);
    body.addColorStop(0, '#120c2c'); body.addColorStop(0.5, '#4a33a8'); body.addColorStop(1, '#120c2c');
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(0, -6, 40, 54, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8f7bff'; ctx.lineWidth = 1.5; ctx.stroke();
    // gill slits and a stripe of scars down the back
    ctx.strokeStyle = 'rgba(10,8,24,0.8)'; ctx.lineWidth = 1.6;
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(s * (24 + k * 3), -2 + k * 7); ctx.lineTo(s * (30 + k * 3), 2 + k * 7); ctx.stroke(); }
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.moveTo(0, -46); ctx.lineTo(-5, -10); ctx.lineTo(0, 2); ctx.lineTo(5, -10); ctx.closePath(); ctx.fill();
    // the mouth, behind the jaw: glowing more as it opens, with the soft spot in the middle
    const open = b.jaw;
    if (open > 0.05) {
      ctx.fillStyle = '#2a0010';
      ctx.beginPath(); ctx.ellipse(0, B.mouthDY - 2, 22, 6 + 12 * open, 0, 0, Math.PI * 2); ctx.fill();
      const pulse = 0.6 + Math.sin(t * 14) * 0.4;
      ctx.fillStyle = `rgba(255,46,140,${0.35 + 0.55 * open * pulse})`;
      ctx.beginPath(); ctx.arc(0, B.mouthDY, 6 + 6 * open, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffd1ea';
      ctx.beginPath(); ctx.arc(0, B.mouthDY, 2.5 + 2.5 * open, 0, Math.PI * 2); ctx.fill();
    }
    // the iron jaw: two riveted plates with teeth on their inner edge, swinging out from hinges at the cheeks
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * 24, 14);
      ctx.scale(side, 1);
      ctx.rotate(-open * 0.85);
      const plate = ctx.createLinearGradient(0, 0, -24, 30);
      plate.addColorStop(0, '#d9e0ea'); plate.addColorStop(1, '#6d7890');
      ctx.fillStyle = plate;
      ctx.beginPath(); ctx.moveTo(4, -2); ctx.lineTo(-24, 2); ctx.lineTo(-24, 30); ctx.lineTo(-6, 34); ctx.quadraticCurveTo(6, 18, 4, -2); ctx.fill();
      ctx.strokeStyle = '#3a4258'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#ffffff';
      for (let k = 0; k < 4; k++) { const y = 6 + k * 7; ctx.beginPath(); ctx.moveTo(-24, y); ctx.lineTo(-18, y + 2.5); ctx.lineTo(-24, y + 5); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = '#3a4258';
      for (const [x, y] of [[-4, 4], [-14, 6], [-8, 22], [-16, 26]]) { ctx.beginPath(); ctx.arc(x, y, 1.4, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    // eyes, angrier while its jaws are open
    ctx.fillStyle = open > 0.5 ? '#ff4f7a' : '#ffd23f';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 19, 4, 4, 2.4, s * 0.4, 0, Math.PI * 2); ctx.fill(); }
    if (hurt) { ctx.globalAlpha = 0.45; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(0, -6, 40, 54, 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
    ctx.restore();
  }

  // Blast shots' timer, or null while they're off. In its last 5 seconds it blinks, a bit over once a second, and
  // then it's gone, with no words about it. On a device that asks for less motion it turns white and stays steady.
  // (It doesn't blink while the time isn't counting: a paused game, and between stages. In the wreck nothing shoots
  // and the time waits, so the timer does too, out of sight until the next stage.)
  const BLINK_FROM = 5, BLINK_EACH = 0.8;
  const CALM = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const calmly = () => !!CALM && CALM.matches;
  // The ship while it's safe: how much of its safe time is left (0 to 1), and how see-through it's drawn.
  function safeLook(p, now) {
    if (!(p.inv > 0) || !p.alive || state === 'over') return null;
    const left = Math.max(0, Math.min(1, p.inv / Math.max(p.invFor || 0, p.inv)));
    const calm = calmly(), still = calm || state !== 'playing';
    return { left, alpha: still || Math.floor(now * 6) % 2 ? 0.35 : 1 };
  }
  function blastTimer() {
    if (!(g.blast > 0) || g.bonus) return null;
    const ending = g.blast <= BLINK_FROM, calm = calmly();
    return {
      left: g.blast / E.BLAST_TIME, ending,
      dim: ending && !calm && state === 'playing' && E.blastRunning(g) && g.blast % BLINK_EACH < BLINK_EACH / 2,
      color: ending && calm ? '#ffffff' : CAPSULE_COLORS.blast
    };
  }

  function draw() {
    const { ctx } = view;
    const k = scale();
    const now = performance.now() / 1000;
    // On a small screen (a phone turned sideways) the words and the sharks' teeth are drawn bigger, so they can be read.
    const big = Math.min(1.8, Math.max(1, 0.85 / k));
    const fit = (text, px, weight) => {
      ctx.font = `${weight} ${px}px system-ui, sans-serif`;
      const w = ctx.measureText(text).width;
      if (w > E.W - 16) ctx.font = `${weight} ${px * (E.W - 16) / w}px system-ui, sans-serif`;
    };
    ctx.save();
    ctx.scale(k, k);
    if (shake) ctx.translate((Math.random() - 0.5) * shake / k, (Math.random() - 0.5) * shake / k);
    const bg = ctx.createLinearGradient(0, 0, 0, E.H);
    bg.addColorStop(0, TINTS[(g.stage - 1) % TINTS.length]); bg.addColorStop(1, '#05050b');
    ctx.fillStyle = bg;
    ctx.fillRect(-10, -10, E.W + 20, E.H + 20);
    for (const s of STARS) {
      ctx.globalAlpha = 0.35 + Math.sin(now * 1.5 + s.tw) * 0.25;
      ctx.fillStyle = s.c;
      const y = (s.y + scroll * s.v) % E.H;
      ctx.fillRect(s.x, y, s.r * 1.4, s.r * 1.4);
    }
    ctx.globalAlpha = 1;

    // ink clouds: soft-edged violet blots, light enough to stand out from space, with a dotted edge so you can see
    // where they end
    for (const c of g.inks) {
      const a = Math.min(1, c.t / 0.8), R = E.INK_R;
      ctx.save();
      ctx.globalAlpha = 0.6 * a;
      for (const [ox, oy, k] of [[0, 0, 0.8], [-0.35, -0.2, 0.55], [0.4, -0.15, 0.55], [-0.2, 0.35, 0.55], [0.3, 0.35, 0.5]]) {
        const blob = ctx.createRadialGradient(c.x + ox * R, c.y + oy * R, 0, c.x + ox * R, c.y + oy * R, R * k);
        blob.addColorStop(0, '#6a4a9c'); blob.addColorStop(0.7, '#543a80'); blob.addColorStop(1, 'rgba(84,58,128,0)');
        ctx.fillStyle = blob;
        ctx.beginPath(); ctx.arc(c.x + ox * R, c.y + oy * R, R * k, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 0.8 * a;
      ctx.setLineDash([3, 5]); ctx.strokeStyle = COLORS.squid; ctx.lineWidth = 1.5 * big;
      ctx.beginPath(); ctx.arc(c.x, c.y, R, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      ctx.restore();
    }

    // the wreck, and the whirlpool under its spinning hammerhead
    if (g.wreck) wreck(ctx, now);
    if (g.pool) whirlpool(ctx, now, big);

    // sharks
    for (const e of g.enemies) {
      if (e.state === 'dead' || e.state === 'wait') continue;
      if (e.carry) carryGlow(ctx, e, now);
      if (e.kind === 'squid') squid(ctx, e, now);
      else if (e.kind === 'puffer') puffer(ctx, e, now);
      else if (e.state === 'whirl') {
        // Drawn as big as the circle a shot can hit it in while it spins.
        const spin = ctx.createRadialGradient(e.x, e.y, E.WHIRL_R * 0.3, e.x, e.y, E.WHIRL_R);
        spin.addColorStop(0, 'rgba(200,107,255,0.1)'); spin.addColorStop(0.85, 'rgba(200,107,255,0.34)'); spin.addColorStop(1, 'rgba(200,107,255,0)');
        ctx.fillStyle = spin; ctx.beginPath(); ctx.arc(e.x, e.y, E.WHIRL_R, 0, Math.PI * 2); ctx.fill();
        // The ring around it is in as many parts as it has hits left, and one breaks off with each hit. It's white while
        // shots bounce off, and pink when they count. (Three hits: How to play says so too.)
        const safe = E.bounces(g, e), part = Math.PI * 2 / E.WHIRL_HP, gap = 0.16;
        ctx.strokeStyle = safe ? '#ffffff' : '#ff4f7a'; ctx.lineWidth = (safe ? 3.4 : 2.6) * Math.min(big, 1.3);
        for (let i = 0; i < e.hp; i++) { const a = i * part - Math.PI / 2; ctx.beginPath(); ctx.arc(e.x, e.y, E.WHIRL_R - 4, a + gap, a + part - gap); ctx.stroke(); }
        shark(ctx, { ...e, r: e.r * 1.6, ang: !e.frozen && !calmly() ? now * 13 : e.ang }, now);
      } else shark(ctx, e, now);
      if (e.frozen > 0) iceBlock(ctx, e, now);
      if (E.inked(g, e)) inkedOver(ctx, e);
    }
    for (const e of g.enemies) if (e.carry && e.state !== 'dead' && e.state !== 'wait') carriedOn(ctx, e, now);
    // a puffer's spikes, pointing the way they fly
    ctx.fillStyle = '#f2fff7'; ctx.strokeStyle = COLORS.puffer; ctx.lineWidth = 1.4;
    for (const k of g.spikes) {
      ctx.save(); ctx.translate(k.x, k.y); ctx.rotate(Math.atan2(k.vy, k.vx)); ctx.scale(big, big);
      ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-5, -2.5); ctx.lineTo(-5, 2.5); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    // lightning, and the rings from a burst or a comet
    for (const b of bolts) bolt(ctx, b, big);
    for (const r of rings) {
      const k = 1 - r.life / r.dur;
      ctx.strokeStyle = `rgba(${r.color},${r.life / r.dur})`; ctx.lineWidth = 3 * big * (1 - k) + 1;
      ctx.beginPath(); ctx.arc(r.x, r.y, 6 + (r.r - 6) * k, 0, Math.PI * 2); ctx.stroke();
    }
    if (g.bubble) bubble(ctx, g.bubble, now);
    if (g.boss) boss(ctx, g.boss, now);
    for (const c of g.capsules) capsule(ctx, c, now);

    // the ship's shots (orange and fatter while they're blast shots)
    // (One a whirlpool bent points the way it flies.)
    const hot = g.blast > 0, bent = E.poolForce(g) > 0;
    for (const s of g.pshots) {
      ctx.save(); ctx.translate(s.x, s.y);
      if (bent) ctx.rotate(Math.atan2(s.vx, s.vy));
      ctx.fillStyle = hot ? '#ffb15c' : '#fff36b'; ctx.fillRect(hot ? -2 : -1.5, -7, hot ? 4 : 3, 12);
      ctx.fillStyle = hot ? 'rgba(255,77,46,0.45)' : 'rgba(255,243,107,0.35)'; ctx.fillRect(hot ? -4 : -3, -5, hot ? 8 : 6, 12);
      ctx.restore();
    }

    // the pilot fish beside the ship, or swimming off without it (under the ship and the sharks' shots, so it never hides
    // either)
    if (g.pilot) {
      const full = g.pilot.chew > 0;
      ctx.globalAlpha = full ? 0.75 : 1; pilotFish(ctx, g.pilot, now, fishSize(), full); ctx.globalAlpha = 1;
      if (full) chewing(ctx, g.pilot, fishSize());
    }
    ctx.fillStyle = '#ff8fb5';
    for (const q of crumbs) { ctx.globalAlpha = Math.max(0, Math.min(1, q.life * 2.5)); ctx.beginPath(); ctx.arc(q.x, q.y, 1.7, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    for (const f of leaving) { ctx.globalAlpha = Math.min(1, f.life * 2); pilotFish(ctx, { ...f, ang: Math.atan2(-150, f.side * 70) }, now, fishSize()); }
    ctx.globalAlpha = 1;

    // the ship
    const p = g.player;
    if (p.alive) {
      // While nothing can hit it, the ship flickers between full and faded (steady and faded on a device that asks
      // for less motion), and a ring around it runs down with the time left, so you can see when it ends.
      const safe = safeLook(p, now);
      ctx.globalAlpha = safe ? safe.alpha : 1;
      ship(ctx, p.x, E.SHIP_Y, now);
      ctx.globalAlpha = 1;
      if (safe) {
        const rx = 21, top = -Math.PI / 2;
        ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(p.x, E.SHIP_Y - 1, rx, 21, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(p.x, E.SHIP_Y - 1, rx, 21, 0, top, top + Math.PI * 2 * safe.left); ctx.stroke();
      }
    }
    // the shield: a bubble around the ship
    if (p.alive && g.shield) {
      const pulse = 0.5 + Math.sin(now * 6) * 0.5;
      ctx.strokeStyle = `rgba(159,246,255,${0.55 + pulse * 0.4})`; ctx.lineWidth = 2;
      ctx.fillStyle = `rgba(159,246,255,${0.08 + pulse * 0.06})`;
      ctx.beginPath(); ctx.ellipse(p.x, E.SHIP_Y - 1, 18, 18, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // shark bullets: little teeth (and your own shots, spat back out by a whirlpool)
    for (const b of g.bullets) {
      if (b.spat) {
        ctx.fillStyle = 'rgba(255,56,96,0.55)'; ctx.fillRect(b.x - 4 * big, b.y - 8 * big, 8 * big, 16 * big);
        ctx.fillStyle = '#fff36b'; ctx.fillRect(b.x - 1.8 * big, b.y - 6 * big, 3.6 * big, 12 * big);
        continue;
      }
      // (With a dark edge, so one shows over the yellow fish too.)
      ctx.fillStyle = '#ff8fb5'; ctx.strokeStyle = 'rgba(6,6,16,0.9)'; ctx.lineWidth = 1.6 * big;
      ctx.beginPath(); ctx.moveTo(b.x - 3 * big, b.y - 5 * big); ctx.lineTo(b.x + 3 * big, b.y - 5 * big); ctx.lineTo(b.x, b.y + 5 * big); ctx.closePath(); ctx.stroke(); ctx.fill();
    }
    for (const q of particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, q.life * 2.5));
      ctx.fillStyle = q.color;
      ctx.fillRect(q.x - 1.5, q.y - 1.5, 3, 3);
    }
    ctx.globalAlpha = 1;
    ctx.font = `700 ${11 * big}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // Each word with a dark outline, so it reads over anything: ice, a shark of its own color, the stars.
    ctx.font = floatFont(); ctx.lineJoin = 'round'; ctx.lineWidth = 3.2 * big; ctx.strokeStyle = 'rgba(6,6,16,0.92)';
    for (const f of floats) { ctx.globalAlpha = Math.min(1, f.life * 2); ctx.strokeText(f.text, f.x, f.y); ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y); }
    ctx.globalAlpha = 1;

    // ships waiting their turn, bottom left; the wreck's pearls, top right
    for (let i = 0; i < Math.min(g.ships - (p.alive ? 1 : 0), 6); i++) {
      ctx.save(); ctx.translate(14 + i * 15, E.H - 12); ctx.scale(0.5, 0.5); ship(ctx, 0, 0, now, '#2de2e6', 0, false); ctx.restore();
    }
    // bottom right: blast shots' timer (its name and a ring showing the time left), and the weapon's power-ups
    // beside it
    let bx = E.W - 12;
    const timer = blastTimer();
    if (timer) {
      const R = 9 * big * 0.8;
      ctx.save(); ctx.globalAlpha = timer.dim ? 0.2 : 1; ctx.translate(bx - 2, E.H - 12);
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = timer.color;
      ctx.beginPath(); ctx.arc(0, 0, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * timer.left); ctx.stroke();
      ctx.textAlign = 'right'; ctx.font = `700 ${11 * big}px system-ui, sans-serif`;
      ctx.lineWidth = 3 * big; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(6,6,16,0.92)'; ctx.fillStyle = timer.color;
      ctx.strokeText('Blast shots', -R - 5, 0.5); ctx.fillText('Blast shots', -R - 5, 0.5);
      const wide = ctx.measureText('Blast shots').width;
      ctx.scale(big * 0.55, big * 0.55); powerIcon(ctx, 'blast', timer.color);
      ctx.restore();
      bx -= 2 + R + 5 + wide + 14 * big * 0.8;
    }
    for (const k of ['rapid', 'spread']) {
      if (k === 'rapid' ? !E.rapidOf(g) : !E.spreadOf(g)) continue;
      ctx.save(); ctx.translate(bx, E.H - 12); ctx.scale(big * 0.8, big * 0.8); powerIcon(ctx, k, CAPSULE_COLORS[k], E.spreadOf(g)); ctx.restore();
      bx -= 18 * big * 0.8;
    }
    // top left: the combo, once it's x2 or more, with a bar filling toward the next one
    const m = mult();
    let comboEnd = 0;
    if (m > 1) {
      ctx.font = `800 ${12 * big}px system-ui, sans-serif`;
      comboEnd = 10 + Math.max(ctx.measureText(`COMBO ×${m}`).width, 52 * big) * 1.35;
      ctx.save();
      ctx.translate(10, 12 + 6 * big);
      ctx.scale(1 + bump * 0.35, 1 + bump * 0.35);
      ctx.textAlign = 'left'; ctx.fillStyle = m >= 4 ? '#ff4f7a' : '#ffd23f'; ctx.font = `800 ${12 * big}px system-ui, sans-serif`;
      ctx.fillText(`COMBO ×${m}`, 0, 0);
      if (m < E.COMBO_MAX) {
        ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(0, 7 * big, 52 * big, 2.5);
        ctx.fillStyle = '#ffd23f'; ctx.fillRect(0, 7 * big, 52 * big * (g.chain % E.COMBO_STEP) / E.COMBO_STEP, 2.5);
      }
      ctx.restore();
    }
    // the boss's health, across the top
    if (g.boss && g.boss.mode !== 'enter') {
      // (It starts after the combo, at its biggest pulse, so the two never touch.)
      const b = g.boss, x0 = Math.max(90, comboEnd + 10), w = Math.max(90, E.W - 70 - x0), y0 = 20 + 4 * big;
      ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'; ctx.font = `800 ${10 * big}px system-ui, sans-serif`;
      ctx.fillText(E.BOSS_NAME.toUpperCase(), x0 + w / 2, y0 - 7 * big);
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(x0, y0, w, 6);
      const bar = ctx.createLinearGradient(x0, 0, x0 + w, 0);
      bar.addColorStop(0, '#ff4f7a'); bar.addColorStop(1, '#ffd23f');
      ctx.fillStyle = bar; ctx.fillRect(x0, y0, w * b.hp / b.max, 6);
      ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1; ctx.strokeRect(x0, y0, w, 6);
    }
    if (g.bonus && g.phase === 'bonus') {
      ctx.textAlign = 'right'; ctx.fillStyle = '#ffd23f'; ctx.font = `700 ${12 * big}px system-ui, sans-serif`;
      ctx.lineWidth = 4 * big; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(6,6,16,0.92)';
      ctx.strokeText(`${g.bonusHits} of ${E.BONUS_COUNT}`, E.W - 10, 10 + 6 * big);
      ctx.fillText(`${g.bonusHits} of ${E.BONUS_COUNT}`, E.W - 10, 10 + 6 * big);
    }

    // (Not while the game is paused: "Paused" is written in the same place. They're back when it goes on.)
    if (bannerShown()) {
      const a = Math.min(1, banner.t * 3, (banner.dur - banner.t) * 5 + 0.2);
      ctx.globalAlpha = Math.max(0, a);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff'; fit(banner.title, 22 * big, 800);
      ctx.fillText(banner.title, E.W / 2, E.H * 0.44);
      if (banner.text) { ctx.fillStyle = '#9ff6ff'; fit(banner.text, 13 * big, 600); ctx.fillText(banner.text, E.W / 2, E.H * 0.44 + 16 + 8 * big); }
      ctx.globalAlpha = 1;
    }
    // The 3, 2, 1 before a paused game moves again: small and up top, clear of the ship and the sharks coming down.
    if (state === 'counting') {
      const n = Math.max(1, Math.ceil(count / COUNT_EACH)), part = (count / COUNT_EACH) % 1 || 1;
      const cx = E.W / 2, cy = 38 * big, r = 22 * big;
      ctx.fillStyle = 'rgba(8,8,15,0.6)';
      ctx.beginPath(); ctx.arc(cx, cy, r + 3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#2de2e6'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * part); ctx.stroke();
      ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'; ctx.font = `800 ${26 * big}px system-ui, sans-serif`;
      ctx.fillText(String(n), cx, cy + 1);
    }
    ctx.textAlign = 'left';
    if (flash) { ctx.fillStyle = `rgba(255,60,60,${flash * 0.3})`; ctx.fillRect(0, 0, E.W, E.H); }
    ctx.restore();
  }

  // ---- controls -------------------------------------------------------------------------------
  const stage = $('stage');
  function toWorld(e) {
    const r = $('canvas').getBoundingClientRect();
    return ((e.clientX - r.left) / r.width) * E.W;
  }
  // A mouse steers over the game just by moving, and shoots while its button is held.
  stage.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse') return;
    touching = true; pointerX = toWorld(e); fireQueued = true;
    wantStart();
  });
  stage.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') pointerX = toWorld(e); });
  stage.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { if (pointerX != null) lastMouse = pointerX; pointerX = null; touching = false; } });
  window.addEventListener('pointerup', e => { if (e.pointerType === 'mouse') touching = false; });
  // A finger steers from anywhere on the game, the score row or the empty page around them, so it needn't cover
  // the ship. The first finger down is the one that steers; a second one changes nothing.
  const playArea = t => !!t && !!t.closest && (t === document.body || t === document.documentElement || !!t.closest('.stage, .hud, .keys-hint'));
  window.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || finger != null || !playArea(e.target) || help.isOpen || covered()) return;
    if (state !== 'ready' && !live() && state !== 'paused') return;
    finger = e.pointerId; touching = true; lastMouse = null; pointerX = toWorld(e); fireQueued = true;
    wantStart();
  });
  window.addEventListener('pointermove', e => { if (e.pointerId === finger) pointerX = toWorld(e); });
  const lift = e => { if (e.pointerId === finger) { finger = null; touching = false; pointerX = null; } };
  window.addEventListener('pointerup', lift);
  window.addEventListener('pointercancel', lift);

  window.addEventListener('keydown', e => {
    if (help.isOpen || covered()) return;
    // A phone turned sideways is waiting to be turned back.
    if (turned()) return;
    // On the start screen with a paused game, the keys belong to its two buttons; with neither picked, Space,
    // Enter and P continue.
    // A setting above Play on a TV with the keyboard on it: Space and Enter press it, and don't start the game.
    if ((e.key === ' ' || e.key === 'Enter') && document.activeElement && document.activeElement.closest && document.activeElement.closest('#options')) return;
    if (state === 'held' && !TvPlay.on) {
      // (P continues unless New game has the focus, since the focus starts on Continue.)
      const at = document.activeElement, onButton = at && at.tagName === 'BUTTON';
      const p = e.key === 'p' || e.key === 'P';
      if (p ? at !== $('newBtn') : !onButton && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); resume(); }
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { keys.left = true; pointerX = lastMouse = null; e.preventDefault(); }
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { keys.right = true; pointerX = lastMouse = null; e.preventDefault(); }
    else if (e.key === ' ' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!e.repeat) fireQueued = true;
      fireHeld = true;
      // (On a TV, OK arrives as Space: it starts the game and carries on from a pause, and the ship already shoots.)
      wantStart();
    } else if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') { e.preventDefault(); pause(); }
  });
  window.addEventListener('keyup', e => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = false;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = false;
    if (e.key === ' ' || e.key === 'ArrowUp') fireHeld = false;
  });
  window.addEventListener('blur', () => { keys = { left: false, right: false }; fireHeld = false; touching = false; finger = null; });
  $('pauseBtn').addEventListener('click', () => (state === 'held' ? resume() : pause()));
  $('scoresBtn').addEventListener('click', () => shell.openScores('classic'));
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
  window.addEventListener('pagehide', () => pause(true));
  $('continueBtn').addEventListener('click', () => resume());
  $('newBtn').addEventListener('click', () => wantNew());
  // Auto shoot, in the top bar's menu: a person's own choice, on again the next time they open the game
  // (my-settings.js). It holds the shoot button down for you and nothing more, so the shots, the points and the
  // leaderboard are the same. A TV always shoots by itself, so the choice isn't there.
  const AUTO = 'sharks-auto-shoot';
  function showAuto() {
    auto = !TvPlay.on && ArcadeSettings.get(AUTO);
    $('autoBtn').dataset.note = auto ? 'On' : 'Off';
    $('autoBtn').setAttribute('aria-pressed', String(auto));
  }
  function lookForAuto() { showAuto(); if (!TvPlay.on) ArcadeSettings.load(AUTO).then(showAuto); }
  $('autoBtn').addEventListener('click', () => { ArcadeSettings.set(AUTO, !auto); showAuto(); });
  lookForAuto();

  // The two settings, in the top bar's menu beside Auto shoot (above Play on a TV, where the remote's arrows reach
  // them; a TV's menu holds no game settings): the safe time after a power-up takes a hit, and the game speed. Each
  // person's own, kept like Auto shoot. Neither changes the points or the leaderboard. A change counts right away:
  // the menu pauses the game, and when the 3, 2, 1 ends the game takes it (takeChoices), as does a paused game that's
  // picked up again. A safe time already running keeps the length it started with.
  const SAFE = 'sharks-safe-time', SPEED = 'sharks-speed';
  // (Each choice: its name, and how long, if it says.)
  const SAFE_CHOICES = [[3, 'Easy', '3 seconds'], [2, 'Normal', '2 seconds'], [1, 'Hard', '1 second']];
  const SPEED_CHOICES = [['normal', 'Normal'], ['fast', 'Fast'], ['fastest', 'Fastest']];
  function chosen() {
    const safe = ArcadeSettings.value(SAFE, E.SAFE_TIME), speed = ArcadeSettings.value(SPEED, 'normal');
    return { safe: E.SAFE_TIMES.includes(safe) ? safe : E.SAFE_TIME, speed: E.SPEEDS[Object.hasOwn(E.SPEEDS, speed) ? speed : 'normal'] };
  }
  function takeChoices() { if (g) Object.assign(g, chosen()); }
  // In the menu, each press moves to the next choice, the way Sound does, and the menu stays open on it.
  const next = (list, current) => list[(list.findIndex(c => c[0] === current) + 1) % list.length][0];
  const speedNow = () => Object.keys(E.SPEEDS).find(k => E.SPEEDS[k] === chosen().speed);
  $('safeBtn').addEventListener('click', () => { ArcadeSettings.set(SAFE, next(SAFE_CHOICES, chosen().safe)); showOptions(); });
  $('speedBtn').addEventListener('click', () => { ArcadeSettings.set(SPEED, next(SPEED_CHOICES, speedNow())); showOptions(); });
  function showOptions() {
    const now = chosen(), speedKey = speedNow();
    const safeOne = SAFE_CHOICES.find(c => c[0] === now.safe), speedOne = SPEED_CHOICES.find(c => c[0] === speedKey);
    $('safeBtn').dataset.note = `${safeOne[1]} (${safeOne[2]})`;
    $('speedBtn').dataset.note = speedOne[1];
    const paint = (box, list, current, name) => {
      if (!box.children.length) {
        for (const [id, label, more] of list) {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = label;
          if (more) {
            const small = document.createElement('small');
            small.textContent = more;
            b.append(small);
            b.setAttribute('aria-label', `${label}, ${more}`);
          }
          b.addEventListener('click', () => { ArcadeSettings.set(name, id); showOptions(); });
          box.appendChild(b);
        }
      }
      [...box.children].forEach((b, i) => b.setAttribute('aria-pressed', String(list[i][0] === current)));
    };
    paint($('safeSeg'), SAFE_CHOICES, now.safe, SAFE);
    paint($('speedSeg'), SPEED_CHOICES, speedKey, SPEED);
    // The game on the start screen hasn't begun, so it takes the change now.
    if (state === 'ready') takeChoices();
  }
  function lookForOptions() {
    showOptions();
    Promise.all([ArcadeSettings.load(SAFE), ArcadeSettings.load(SPEED)]).then(showOptions);
  }
  lookForOptions();
  Blip.muteButton($('muteBtn'));
  Blip.musicButton($('musicBtn'));
  Blip.music('sharks');

  const help = Tutorial.create('sharks', [
    {
      emoji: '🦈', title: 'Clear the sharks',
      html: `<p>Sharks swim in, line up at the top, then dive at your ship and shoot. Take them all out to go to the next stage.</p>
        <p>You start with 3 ships. The stages have no time limits, see how far you can get.</p>`
    },
    {
      emoji: '👆', title: 'Moving and shooting',
      html: `<table>
          <tr><td>📱 Touch screen</td><td>Slide your finger anywhere on the screen. Your ship shoots while you slide.</td></tr>
          <tr><td>🖱️ Computer</td><td>Move the mouse and hold the button to shoot, or use <b>← →</b> and <b>Space</b>.</td></tr>
        </table>
        <div class="tut-tip">A shark is worth double when you shoot it on the move, instead of it sitting in line.</div>`
    },
    {
      emoji: '🔨', title: 'Hammerheads',
      html: `<div class="sh-snug"><p>A purple <b>hammerhead</b> takes two hits. Sometimes it stops and spins open a whirlpool that drags your ship toward it. Keep steering away.</p>
        <p>Your shots bend around the whirlpool and hit sharks off to the side. If it drags you underneath, it spits every shot it swallowed back at you.</p>
        <div class="tut-tip">Three hits on the hammerhead close the whirlpool. While the ring around it is white, your shots bounce off. Shots the whirlpool bends or swallows don't break your combo.</div></div>`
    },
    {
      emoji: '🐟', title: 'The pilot fish',
      html: `<div class="sh-snug"><p>From stage 2, look for a <b>bubble</b> floating by. Shoot it to let out a pilot fish, the little striped fish that swim along with sharks.</p>
        <p>It eats shots that are about to hit you, one at a time, and needs a while to chew. Now and then it fetches a capsule you couldn't get to.</p>
        <div class="tut-tip">It swims off when you lose a ship. Another one will come along.</div></div>`
    },
    {
      emoji: '🦈', title: 'Tougher sharks',
      html: `<p>Gray <b>armored sharks</b> take three hits, and crack a little more with each one.</p>
        <p>Green <b>splitters</b> break into two small, fast sharks when you shoot them, and those dive straight at you.</p>`
    },
    {
      emoji: '🎁', title: 'Power-ups',
      html: `<div class="sh-snug"><p>Every ${E.CAPSULE_EVERY} sharks you take out, a capsule drops. Fly into it to catch it.</p>
        <table>
          <tr><td style="color:${CAPSULE_COLORS.spread}">● Spread shot</td><td>Shoots three ways at once. Catch another for five.</td></tr>
          <tr><td style="color:${CAPSULE_COLORS.rapid}">● Rapid fire</td><td>Your shots come twice as fast.</td></tr>
          <tr><td style="color:${CAPSULE_COLORS.shield}">● Shield</td><td>A bubble that takes one hit for you.</td></tr>
          <tr><td style="color:${CAPSULE_COLORS.blast}">● Blast shots</td><td>For ${E.BLAST_TIME} seconds your shots explode on impact with a shark, causing damage to other sharks in the area.</td></tr>
        </table>
        <div class="tut-tip">Get hit and you lose the newest power-up you caught, not your ship. No power-ups left? Then the hit takes your ship. A shield pops first, and you keep your power-ups.</div></div>`
    },
    {
      emoji: '⚡', title: 'Specials',
      html: `<div class="sh-snug"><p>Starting Stage 2, special items line up with the sharks. Shoot them to cause more damage or slow them down.</p>
        <table>
          <tr><td style="color:${SPECIAL_COLORS.battery}">● Tesla Battery</td><td>Sends lightning from shark to shark, up to 8 times.</td></tr>
          <tr><td style="color:${SPECIAL_COLORS.comet}">● Frozen comet</td><td>Freezes the sharks around it for a few seconds, one shot breaks any frozen shark.</td></tr>
          <tr><td style="color:${SPECIAL_COLORS.squid}">● Ink squid</td><td>Sharks in the ink can't shoot or dive for a few seconds.</td></tr>
          <tr><td style="color:${SPECIAL_COLORS.puffer}">● Spiny puffer</td><td>It blows up and fires 8 spikes in all directions.</td></tr>
        </table>
        <div class="tut-tip">Points are earned by sharks taken out by the lightning, spikes or a blast shot, but only shots from your ship build your combo.</div></div>`
    },
    {
      emoji: '🔥', title: 'Combos',
      html: `<p>Hit something with every shot to build a combo. Every ${E.COMBO_STEP} hits in a row raises it, up to ×${E.COMBO_MAX}, and everything you shoot down is worth that many times its points.</p>
        <p>Let a shot fly off the screen without hitting anything, or lose a ship, and it starts over. With a spread shot, one hit in the fan is enough.</p>
        <div class="tut-tip">On ${E.BOSS_NAME}, only hits on its fins and its open mouth count.</div>`
    },
    {
      emoji: '⚓', title: 'The wreck',
      html: `<p>On stages 5, 15, 25 and so on, you race through a wrecked ship. You don't shoot here, and nothing can take your ship.</p>
        <p>Steer through the gaps and collect the pearls. Each pearl pays ${E.BONUS_EACH}. Get all ${E.BONUS_COUNT} and you get ${fmt(E.PERFECT)} instead. Bump a wall and you drop ${E.DROPPED} pearls.</p>
        <div class="tut-tip">You get an extra ship at ${fmt(E.FIRST_EXTRA)} points, and another every ${fmt(E.NEXT_EXTRA)} after that.</div>`
    },
    {
      emoji: '🦷', title: E.BOSS_NAME,
      html: `<p>Every tenth stage, <b>${E.BOSS_NAME}</b> shows up. It's a giant shark with an iron jaw, and the bar at the top shows how much fight it has left.</p>
        <p>Your shots only hurt it in the mouth, while its jaws are open. Shoot off its fins to stop the fans of shots they fire.</p>
        <div class="tut-tip">It comes back tougher at stages 20 and 30. The first small shark it calls in carries a Tesla Battery, shoot it and the lightning can hit critical parts, like the fins.</div>`
    }
  ]);
  $('helpBtn').addEventListener('click', () => help.open());

  // ---- on the TV ----------------------------------------------------------------------------
  // Play hands the remote to the game: left and right move the ship, and it
  // shoots by itself (a remote can't hold an arrow and OK at once), so a
  // controller's buttons aren't needed to shoot there. Start pauses.
  let tvPlaying = false;
  TvPlay.setup({
    stage: $('stage'),
    steering: () => tvPlaying && (state !== 'over' || !shell.isOver),
    active: () => live(),
    begin: () => { tvPlaying = true; if (state === 'held') resume(); else wantStart(); },
    ready: () => !tvPlaying,
    // OK carries on from a pause (as Space); the ship shoots by itself anyway.
    enter: ' ',
    buttons: { 0: ' ', 2: ' ', 3: ' ', 4: ' ', 5: ' ', 7: ' ', 9: 'p' },
    dirs: true,
    hint: 'Press OK to Play, the arrows on the remote move your ship while it shoots by itself. On a game controller, the D-pad or left stick moves your ship, and Start pauses.'
  });

  // Back: a game that's going is paused and kept, and waits on the start screen. From the start screen, Back
  // goes to the arcade. After a game has ended, Back goes to a fresh start screen.
  ArcadeBack.setup({
    atMenu: () => state === 'ready' || state === 'held',
    back: () => {
      tvPlaying = false;
      if (live()) pause(true);
      if (state === 'paused') hold();
      else { shell.hideOver(); newGame(); }
    }
  });

  if (navigator.webdriver) window.SharksTest = { chosen, newGame, game: () => g, state: () => state, engine: E, blastTimer, safeLook: () => safeLook(g.player, now()), floats: () => floats, banner: () => banner, bannerShown, fishSize, crumbs: () => crumbs, leaving: () => leaving };

  newGame();
  requestAnimationFrame(frame);
  lookForPaused();
  // Someone else is picked while a paused game waits: it goes back to waiting for its own person, and the start
  // screen shows whatever the new person has paused.
  ArcadeProfile.onChange(() => {
    lookForAuto();
    lookForOptions();
    if (state === 'held' && ArcadePaused.owner() !== mine) newGame();
    if (state === 'ready') lookForPaused();
  });
})();
