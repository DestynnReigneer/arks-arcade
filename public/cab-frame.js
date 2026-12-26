// The frame every 3D cabinet game runs in: the setup screen with the game's settings, the Start and Pause buttons,
// the score row, the stage with
// its callouts and speech bubbles, the big buttons under it, the input (touch, keyboard, controller, the TV remote),
// the 3-2-1 countdown, and the loop. A game page calls it once:
//
//   CabFrame.run({
//     game: CAB.games[0],          // the game (cab-engine.js and the game's own file)
//     root: $('cab'),              // the frame builds everything inside this
//     muteBtn: $('muteBtn'), musicBtn: $('musicBtn'),   // the top bar's buttons, already wired by blip.js
//     onStart: () => {},           // a run started (stats, closing the game-over panel)
//     onOver: game => {},          // the run ended: game.final() has the score to save
//     onSetup: () => {},           // back on the setup screen (closing the game-over panel)
//   });
//
// A game with settings opens on a setup screen (the settings and a big Start) like the arcade's other games, and the
// settings never show while it's being played. Back, or Back to setup on the game-over panel, returns there.
//
// A game is an object with init, reset, update(dt, live), press and release (or steer for the driving game), hud,
// and over/result once a run ends. See the top of any cab-*.js game for the full list.
//
// A paused game (public/paused.js): a game that has freeze() and thaw(data) is kept whenever it stops partway (its
// own Pause, Back, the page being hidden or closed). freeze() answers the game as plain data at the last moment it
// can be picked up from (between balls), or null while there's nothing to keep yet; thaw(data)
// loads that into the game and answers false for anything that couldn't be one of its games. A kept game waits on
// the game's own stage behind Continue and New game, and carrying on counts 3, 2, 1 in the small ring at the top of
// the game. A game can also have pausedLine(data), the line under the buttons and in the Continue row, and
// undecided() with missLine(data): whether a ball still on its way is about to count as missed in the kept game, and
// what the waiting game says about it.
// A game without freeze() and thaw() can't be kept: Back asks before giving up one that has begun (its begun()).
const CabFrame = (() => {
  'use strict';

  function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } return null; };

  function run({ game: g, root, muteBtn, musicBtn, onStart, onOver, onSetup }) {
    const CAB = window.CAB, S = CAB.sound;

    // ---------- the page parts ----------
    const bar = el('div', 'cab-bar');
    const goBtn = el('button', 'cab-go primary'); goBtn.type = 'button'; goBtn.textContent = 'Start'; goBtn.dataset.tvStart = '';
    const pauseBtn = el('button', 'cab-pause ghost'); pauseBtn.type = 'button'; pauseBtn.textContent = 'Pause'; pauseBtn.hidden = true;
    const hudEl = el('div', 'cab-hud'); hudEl.setAttribute('aria-live', 'off');
    bar.append(goBtn, pauseBtn, hudEl);
    const hasOpts = !!(g.options || []).length;
    const setupEl = el('div', 'cab-setup panel'); setupEl.hidden = true;
    const optsEl = el('div', 'cab-opts');
    setupEl.appendChild(optsEl);
    const wrap = el('div', 'cab-wrap');
    const stage = el('div', 'cab-stage'); stage.id = 'stage'; stage.setAttribute('role', 'application'); stage.setAttribute('aria-label', g.name);
    stage.innerHTML = `
      <div class="cab-over"><div><div class="cab-big"></div><div class="cab-msg">Press Start</div><div class="cab-held" hidden></div></div></div>
      <div class="cab-call" hidden></div>
      <div class="cab-toast" hidden></div>
      <div class="cab-smeter" hidden><span>POWER</span><div><i></i><em></em></div></div>
      <div class="cab-hint l" hidden>◀ HOLD</div>
      <div class="cab-hint r" hidden>HOLD ▶</div>
      <div class="cab-wheelbar" hidden><div class="track"><span class="dz"></span><i class="mid"></i><b class="wheel"><svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true"><circle cx="20" cy="20" r="16" fill="none" stroke="#fff" stroke-width="4"/><circle cx="20" cy="20" r="4" fill="#fff"/><path d="M4 20h12M24 20h12M20 24v12" stroke="#fff" stroke-width="4"/></svg></b></div></div>`;
    // the bots' speech bubbles sit over the game but may reach past its edges, so they don't crowd it
    const bubblesEl = el('div', 'cab-bubbles');
    wrap.append(stage, bubblesEl);
    const padEl = el('div', 'cab-pad');
    root.append(setupEl, bar, wrap, padEl);
    const q = sel => stage.querySelector(sel);
    const bigEl = q('.cab-big'), msgEl = q('.cab-msg'), heldEl = q('.cab-held'), callEl = q('.cab-call'), toastEl = q('.cab-toast');
    const hintL = q('.cab-hint.l'), hintR = q('.cab-hint.r'), smeter = q('.cab-smeter'), wheelbar = q('.cab-wheelbar');

    // ---------- callouts, toasts and speech bubbles ----------
    let toastT = 0, callT = 0;
    CAB.toast = (text, bad) => { toastEl.textContent = text; toastEl.className = 'cab-toast' + (bad ? ' bad' : ''); toastEl.hidden = false; toastT = 1.3; };
    // Take a banner down right away (Big Swing does this when a pitch starts, so nothing covers the ball).
    CAB.clearCall = () => { if (callT > 0) callT = 0.001; };
    CAB.call = (text, kind, sub, secs) => {
      // (a paused game waiting on the stage has nothing to announce, whatever the game that was going had lined up)
      if (phase === 'held') return;
      callEl.className = 'cab-call ' + (kind || ''); callEl.innerHTML = '';
      const b = el('b'); b.textContent = text; callEl.appendChild(b);
      if (sub) { const s = el('small'); s.textContent = sub; callEl.appendChild(s); }
      callEl.hidden = false; void callEl.offsetWidth; callEl.classList.add('show'); callT = secs || 1.6;
    };
    let bubbles = {};
    CAB.say = (id, getPos, who, text, secs) => {
      let b = bubbles[id];
      if (!b) { const e = el('div', 'cab-bubble'); bubblesEl.appendChild(e); b = bubbles[id] = { el: e }; }
      b.el.innerHTML = ''; const w = el('b'); w.textContent = who; b.el.append(w, document.createTextNode(text));
      b.getPos = getPos; b.t = secs || 4.5; b.el.hidden = false;
    };
    const clearBubbles = () => { Object.keys(bubbles).forEach(k => bubbles[k].el.remove()); bubbles = {}; };
    const pv = new CAB.V3();
    function paintBubbles(dt) {
      const w = stage.clientWidth, h = stage.clientHeight;
      Object.keys(bubbles).forEach(k => {
        const b = bubbles[k]; b.t -= dt; if (b.t <= 0) { b.el.hidden = true; return; }
        pv.copy(b.getPos()).project(g.cam);
        // kept on the page, and allowed a little above the game
        const bw = b.el.offsetWidth, bh = b.el.offsetHeight, vw = document.documentElement.clientWidth, sx = stage.getBoundingClientRect().left;
        let bx = (pv.x * 0.5 + 0.5) * w, by = (-pv.y * 0.5 + 0.5) * h;
        bx = Math.max(bw / 2 + 4 - sx, Math.min(vw - sx - bw / 2 - 4, bx)); by = Math.max(bh + 4 - 70, by);
        b.el.style.left = Math.round(bx) + 'px'; b.el.style.top = Math.round(by) + 'px';
      });
    }

    // ---------- settings ----------
    g.opt = {};
    // A choice about touching the screen only counts, and only shows, on a device that has a touch screen.
    const offered = o => !o.touchOnly || navigator.maxTouchPoints > 0;
    (g.options || []).forEach(o => { const v = store(`cab.${g.id}.${o.id}`); g.opt[o.id] = offered(o) && o.choices.some(c => c[0] === v) ? v : o.def; });
    // (how each setting's buttons are made to show what's picked, for a paused game that comes back with its own)
    const optShow = [];
    function seg(o) {
      const box = el('div', 'cab-seg');
      const l = el('span'); l.textContent = o.label; box.appendChild(l);
      const pick = v => {
        g.opt[o.id] = v; store(`cab.${g.id}.${o.id}`, v);
        if (g.setOption) g.setOption(o.id, v);
        CAB.warm(g.scene, g.cam);
        if (phase !== 'idle' && phase !== 'over') stopGame('Settings changed. Press Start to play with them.'); else g.reset();
      };
      // a long list (like the Launcher's 20 levels) is a drop-down, so it doesn't run off the side of a phone
      if (o.choices.length > 6) {
        const sel = el('select', 'cab-pick'); sel.setAttribute('aria-label', o.label);
        o.choices.forEach(c => { const op = el('option'); op.value = c[0]; op.textContent = c[1]; op.selected = c[0] === g.opt[o.id]; sel.appendChild(op); });
        sel.addEventListener('change', () => pick(sel.value));
        optShow.push(() => { sel.value = g.opt[o.id]; });
        box.appendChild(sel); return box;
      }
      const pills = el('div', 'cab-pills'); box.appendChild(pills);
      o.choices.forEach(c => {
        const b = el('button'); b.type = 'button'; b.textContent = c[1]; b.setAttribute('aria-pressed', c[0] === g.opt[o.id] ? 'true' : 'false');
        b.addEventListener('click', () => { Array.prototype.forEach.call(pills.children, x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false')); b.blur(); pick(c[0]); });
        pills.appendChild(b);
      });
      optShow.push(() => Array.prototype.forEach.call(pills.children, (x, i) => x.setAttribute('aria-pressed', o.choices[i][0] === g.opt[o.id] ? 'true' : 'false')));
      return box;
    }
    (g.options || []).filter(offered).forEach(o => optsEl.appendChild(seg(o)));

    // The setup screen and the game take turns on the page. goBtn moves between them: the big Start on the setup
    // screen, Restart in the bar while playing.
    let setupOn = false;
    function showSetup(on) {
      setupOn = hasOpts && on;
      root.classList.toggle('cab-in-setup', setupOn);
      setupEl.hidden = !setupOn;
      if (setupOn) { setupEl.appendChild(goBtn); goBtn.textContent = 'Start'; } else if (goBtn.parentNode !== bar) bar.prepend(goBtn);
    }

    // the top bar's sound and music buttons (blip.js saves them; this follows along)
    const syncSound = () => { S.setSfx(!Blip.muted); S.setMusic(!Blip.muted && Blip.musicOn); };
    [muteBtn, musicBtn].forEach(b => b && b.addEventListener('click', () => setTimeout(syncSound, 0)));

    // ---------- the game ----------
    // A device or browser that can't draw 3D (WebGL turned off, or very old) gets a plain message instead of a broken page.
    try { CAB.attach(stage); } catch (e) {
      goBtn.disabled = true; padEl.hidden = true;
      msgEl.textContent = 'This game needs 3D graphics, and this browser has them turned off. Try another browser, or turn on hardware acceleration in this one\'s settings.';
      return { start() {}, stop() {}, setup() {}, pause() {}, resume() {}, phase: () => 'unsupported', hasSetup: false };
    }
    g.init();
    const size = () => CAB.size([g.cam]);
    if (window.ResizeObserver) new ResizeObserver(size).observe(stage); else window.addEventListener('resize', size);
    g.reset(); size(); CAB.warm(g.scene, g.cam);
    CAB.renderer.shadowMap.enabled = !g.noShadow && !CAB.software;
    g.pad.forEach(p => { const b = el('button'); b.type = 'button'; b.textContent = p[0]; b.dataset.act = p[1]; b.disabled = true; padEl.appendChild(b); });

    // phase 'held': a paused game is waiting on the stage behind Continue and New game.
    let phase = 'idle', count = 0, lastCount = 0, goFlash = 0, held = false, hintT = 0;

    // ---------- a paused game ----------
    const Paused = window.ArcadePaused;
    const canKeep = !!(Paused && g.freeze && g.thaw);
    // kept: the frozen game that's kept right now (null while the game is moving, or there's nothing to keep).
    // ring: the 3, 2, 1 at the top of the game before a paused game moves again.
    let kept = null, ring = null, pausedForBack = false;
    const stopRing = () => { if (ring) { ring.cancel(); ring = null; } };
    // The game as plain data, with the settings it's being played with.
    // (miss: a ball was on its way, and the kept game counts it as missed)
    const frozen = () => {
      const d = g.freeze(); if (!d) return null;
      const f = { opt: Object.assign({}, g.opt), g: d };
      if (g.undecided && g.undecided()) f.miss = true;
      return f;
    };
    // Loads a frozen game into the page. False for anything that isn't one of this game's.
    function load(d) {
      if (!d || typeof d !== 'object' || !d.opt || typeof d.opt !== 'object') return false;
      const was = Object.assign({}, g.opt), opt = {};
      for (const o of g.options || []) {
        const v = d.opt[o.id];
        if (typeof v !== 'string' || !o.choices.some(c => c[0] === v)) return false;
        opt[o.id] = v;
      }
      Object.assign(g.opt, opt);
      let ok = false;
      try { ok = g.thaw(d.g) === true; } catch { ok = false; }
      if (!ok) { Object.assign(g.opt, was); g.reset(); return false; }
      (g.options || []).forEach(o => store(`cab.${g.id}.${o.id}`, g.opt[o.id]));
      optShow.forEach(fn => fn());
      CAB.warm(g.scene, g.cam);
      return true;
    }
    const heldBtns = canKeep ? Paused.buttons(heldEl, { onContinue: () => resume(), onNew: () => keeper.wantNew(), game: g.id }) : null;
    function showHeld(on) {
      stage.classList.toggle('held', on); heldEl.hidden = !on;
      if (heldBtns) heldBtns.show(on);
      goBtn.hidden = on;
    }
    // A kept game that had already ended (its last ball or its third out was on its way when it was kept).
    const finished = d => !!(d && g.ended && g.ended(d.g));
    // Such a game isn't held: it's on the stage, loaded, and it ends there, with the usual end and score. A kept
    // copy is handed out once, so the page first claims it (phase 'ending', with nothing moving): the same game
    // open in two tabs, or on two devices, ends and saves its score in one of them, and the other gets a fresh start.
    function finish() {
      up(); if (g.steer) g.steer(null, false); stopRing();
      if (g.audio) g.audio('stop'); S.stopMusic(0.3);
      kept = null;
      clearBubbles(); callEl.hidden = true; toastEl.hidden = true; toastT = 0;
      showSetup(false); showHeld(false);
      bigEl.textContent = ''; goFlash = 0; msgEl.textContent = ''; goBtn.textContent = 'Restart'; pauseBtn.hidden = true;
      phase = 'ending';
      const mine = ok => {
        // (Restart or Back got there first: the page has moved on)
        if (phase !== 'ending') return;
        if (ok) { phase = 'play'; return; }
        fresh(); keeper.look();
      };
      keeper.claim().then(mine, () => mine(false));
    }
    // The stage with the paused game on it, waiting behind Continue and New game.
    function hold() {
      if (finished(kept)) { finish(); return; }
      up(); if (g.steer) g.steer(null, false); stopRing();
      if (g.audio) g.audio('stop'); S.stopMusic(0.3);
      // (nothing from the game that was going is left over the one that's waiting)
      clearBubbles(); callEl.hidden = true; toastEl.hidden = true; toastT = 0;
      showSetup(false);
      phase = 'held'; bigEl.textContent = ''; goFlash = 0; pauseBtn.hidden = true;
      // (the paused line ends with a period on the stage, as in the other games; the Continue row's has none)
      const line = kept && g.pausedLine && g.pausedLine(kept.g);
      msgEl.textContent = (line ? line + '.' : g.name) + (kept && kept.miss === true && g.missLine ? ' ' + g.missLine(kept.g) : '');
      showHeld(true);
      heldBtns.focus();
    }
    // A new start screen (New game, or the paused game turned out to be someone else's).
    function fresh() {
      stopGame();
      showSetup(true);
      if (onSetup) onSetup();
    }
    const keeper = canKeep ? Paused.keeper(g.id, {
      at: () => (phase === 'held' ? 'held' : phase === 'paused' ? 'paused' : phase === 'over' ? 'over' : phase === 'idle' ? 'ready' : 'live'),
      freeze: () => kept,
      line: () => (kept && g.pausedLine && g.pausedLine(kept.g)) || '',
      load: d => { if (!load(d)) return false; kept = d; return true; },
      hold, fresh,
      resume: () => resume()
    }) : null;
    // Freezes the game and keeps it, when there's something to keep.
    function keep() {
      if (!keeper) return;
      kept = frozen();
      if (kept) keeper.keep();
    }
    const hintText = () => {
      if (g.drag) { const tap = g.opt.touch === 'tap'; hintL.textContent = tap ? '◀ TAP' : '◀ SLIDE'; hintR.textContent = tap ? 'TAP ▶' : 'SLIDE ▶'; }
    };
    hintText();

    // Blur the button so Space plays the game instead of pressing Start again.
    function start() {
      // With a paused game waiting, a new game asks first.
      if (phase === 'held') { keeper.wantNew(); return; }
      // (Restart while paused: the paused game is the one being given up.)
      if (keeper) { if (kept) keeper.drop(); kept = null; keeper.began(); }
      stopRing();
      S.unlock(); Blip.unlock(); syncSound(); clearBubbles(); callEl.hidden = true;
      if (g.audio) g.audio('stop');
      hintText();
      showSetup(false);
      g.reset(); phase = 'count'; count = 3; lastCount = 0; msgEl.textContent = ''; goBtn.textContent = 'Restart'; goBtn.blur();
      pauseBtn.hidden = false; pauseBtn.textContent = 'Pause'; hintT = g.steer ? 5 : 0;
      S.music(typeof g.track === 'function' ? g.track() : g.track);
      if (g.audio) g.audio('start');
      if (window.ArcadeStats) ArcadeStats.play();
      if (onStart) onStart();
    }
    function stopGame(text) {
      stopRing(); kept = null; showHeld(false);
      up(); if (g.steer) g.steer(null, false); if (g.audio) g.audio('stop'); S.stopMusic(0.3);
      phase = 'idle'; g.reset(); goBtn.textContent = 'Start'; pauseBtn.hidden = true; bigEl.textContent = ''; msgEl.textContent = text || 'Press Start';
    }
    // Back to the setup screen (Back, or Back to setup on the game-over panel).
    function setup() {
      if (phase !== 'idle') stopGame();
      showSetup(true);
      if (onSetup) onSetup();
    }
    function pause() {
      if (phase !== 'play' && phase !== 'count') return;
      up(); if (g.steer) g.steer(null, false); stopRing();
      phase = 'paused'; bigEl.textContent = ''; goFlash = 0; msgEl.textContent = 'Paused. Press Resume when you\'re ready.'; pauseBtn.textContent = 'Resume';
      S.pauseMusic(); if (g.audio) g.audio('pause');
      keep();
    }
    // Carries on, from the game's own pause or from a paused game waiting on the stage. The kept copy goes the
    // moment the game is picked up, and nothing moves until the ring has counted 3, 2, 1.
    function resume() {
      if (phase !== 'paused' && phase !== 'held') return;
      // (not this person's game to continue: the keeper has put a new start screen up)
      if (keeper && !keeper.pickUp()) return;
      kept = null;
      S.unlock();
      if (phase === 'held') {
        Blip.unlock(); syncSound(); hintText(); showHeld(false);
        goBtn.textContent = 'Restart'; pauseBtn.hidden = false; hintT = 0;
        S.music(typeof g.track === 'function' ? g.track() : g.track);
        if (g.audio) g.audio('start');
        if (onStart) onStart();
      } else { S.resumeMusic(); if (g.audio) g.audio('resume'); }
      phase = 'count'; msgEl.textContent = ''; pauseBtn.textContent = 'Pause'; pauseBtn.blur();
      if (!Paused) { count = 3; lastCount = 0; return; }
      stopRing();
      ring = Paused.count(stage, () => { ring = null; if (phase === 'count') { phase = 'play'; S.fx.count(true); } });
    }
    goBtn.addEventListener('click', start);
    pauseBtn.addEventListener('click', () => { if (phase === 'paused') resume(); else pause(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
    window.addEventListener('pagehide', pause);
    // The Points chart (points.js) pauses the game the way How to play does; Resume carries on.
    window.addEventListener('arcade:points', e => { if (e.detail && e.detail.open) pause(); });
    // The bell's list over it. A question that list leads to (Leave this game?) carries the game on after Keep playing.
    let pausedForList = false;
    window.addEventListener('arcade:list', e => { pausedForList = !!e.detail.open && (phase === 'play' || phase === 'count'); if (e.detail.open) pause(); });

    // ---------- input ----------
    const canAct = () => phase === 'play';
    function down() { if (canAct()) { held = true; g.press(); } }
    function up() { if (held) { held = false; if (g.release) g.release(); } }

    // The Racer with Touch on Slide: a finger on the game slides left or right to steer, the further the harder, and
    // with the gas on Hold to go, touching is the gas. With Touch on Tap, the halves work like the arrow keys (below).
    const DRAG_PX = 110;
    stage.addEventListener('pointerdown', e => {
      S.unlock();
      if (g.drag && g.opt.touch !== 'tap') {
        if (!canAct()) return; stage._drag = { id: e.pointerId, x: e.clientX }; try { stage.setPointerCapture(e.pointerId); } catch { /* fine */ }
        g.drag(0, true); return;
      }
      if (g.steer) {
        if (!canAct()) return; const r = stage.getBoundingClientRect(); const side = e.clientX - r.left < r.width / 2 ? 'left' : 'right';
        stage._side = side; g.steer(side, true, 'touch'); return;
      }
      down();
    });
    stage.addEventListener('pointermove', e => {
      const d = stage._drag; if (!d || d.id !== e.pointerId || !g.drag) return;
      g.drag(Math.max(-1, Math.min(1, (e.clientX - d.x) / DRAG_PX)), true);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => stage.addEventListener(ev, e => {
      if (stage._drag) { if (e.pointerId !== stage._drag.id) return; stage._drag = null; if (g.drag) g.drag(0, false); return; }
      if (g.steer) { if (stage._side) g.steer(stage._side, false); stage._side = null; return; }
      up();
    }));
    padEl.addEventListener('pointerdown', e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return; e.preventDefault(); S.unlock();
      b.classList.add('held');
      const a = b.dataset.act; if (g.steer) g.steer(a, true); else down();
    });
    ['pointerup', 'pointercancel', 'pointerout'].forEach(ev => padEl.addEventListener(ev, e => {
      const b = e.target.closest('button'); if (!b) return; b.classList.remove('held');
      const a = b.dataset.act; if (g.steer) g.steer(a, false); else up();
    }));
    // driving keys: arrows or WASD steer, and Up is the gas (there's no brake: you let off the gas and coast)
    const DRIVE = { ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', ArrowUp: 'gas', w: 'gas', W: 'gas' };
    const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    document.addEventListener('keydown', e => {
      // the high scores or How to play are open: the keys belong to them
      if (typing(e) || document.querySelector('.overlay:not(.hidden), .tut-overlay:not([hidden])')) return;
      const k = e.key;
      // a paused game waiting: Space, Enter and P continue it (unless a button has the focus, then the key is its)
      if (phase === 'held') { if (heldBtns.continues(e)) { e.preventDefault(); if (!e.repeat) resume(); } return; }
      if (k === 'p' || k === 'P' || k === 'Escape') { if (phase === 'paused') resume(); else if (phase === 'play' || phase === 'count') { pause(); e.preventDefault(); } return; }
      if (g.steer && DRIVE[k]) { if (canAct()) g.steer(DRIVE[k], true); e.preventDefault(); return; }
      if (k === ' ' || (k === 'Enter' && e.target === document.body)) {
        e.preventDefault(); if (e.repeat) return;
        if (phase === 'idle' || phase === 'over') { if (k === ' ') start(); return; }
        if (phase === 'paused') { resume(); return; }
        down();
      }
    });
    document.addEventListener('keyup', e => {
      const k = e.key;
      if (g.steer && DRIVE[k]) g.steer(DRIVE[k], false);
      if ((k === ' ' || k === 'Enter') && !typing(e)) up();
    });

    let hudKey = '';
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    function paintHud() {
      let rows = g.hud(); const key = JSON.stringify(rows);
      if (key === hudKey) return; hudKey = key;
      // a meter marked 'side' stands up inside the game instead of sitting in the score row (the Launcher's)
      const side = rows.filter(r => r[1] === null && r[4] === 'side')[0];
      smeter.hidden = !side;
      if (side) { smeter.querySelector('i').style.height = Math.round(side[2] * 100) + '%'; const em = smeter.querySelector('em'); em.hidden = side[3] == null; em.style.bottom = 'calc(' + Math.round((side[3] || 0) * 100) + '% - 1px)'; }
      // the steering bar: a wheel slides along a bar at the bottom of the game and turns as you steer (the Racer's)
      const wr = rows.filter(r => r[1] === null && r[4] === 'wheel')[0];
      wheelbar.hidden = !wr;
      if (wr) { const wh = wheelbar.querySelector('.wheel'); wh.style.left = (50 + wr[2] * 50) + '%'; wh.style.transform = 'translate(-50%, -50%) rotate(' + Math.round(wr[2] * 120) + 'deg)'; wheelbar.querySelector('.dz').style.width = (wr[3] * 100) + '%'; }
      rows = rows.filter(r => r !== side && r !== wr);
      hudEl.innerHTML = rows.map(r => {
        if (r[1] === null) return '<div><span>' + esc(r[0]) + '</span><div class="cab-meter"><i style="width:' + Math.round(r[2] * 100) + '%"></i>' + (r[3] != null ? '<em style="left:' + Math.round(r[3] * 100) + '%"></em>' : '') + '</div></div>';
        return '<div><b>' + esc(r[1]) + '</b><span>' + esc(r[0]) + '</span></div>';
      }).join('');
    }

    // ---------- the loop ----------
    let last = performance.now(), manual = false;
    // With software 3D (cab-engine.js), about 30 frames a second, so the game doesn't take over the whole processor.
    const minGap = CAB.software ? 1000 / 31 : 0;
    function frame(now) {
      if (now - last >= minGap) {
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        if (!manual) tick(dt);
      }
      requestAnimationFrame(frame);
    }
    // quiet: step the game without drawing it (the browser tests fast-forward this way)
    function tick(dt, quiet) {
      if (phase === 'paused' || phase === 'ending') { if (!quiet) CAB.render(g.scene, g.cam, dt); return; }
      if (phase === 'count' && !ring) {
        count -= dt; const c = Math.ceil(count); bigEl.textContent = c > 0 ? String(c) : '';
        if (c !== lastCount && c > 0) { lastCount = c; S.fx.count(false); }
        if (count <= 0) { phase = 'play'; goFlash = 0.7; S.fx.count(true); }
      }
      if (goFlash > 0) { goFlash -= dt; bigEl.textContent = goFlash > 0 ? 'GO!' : ''; }
      // The games move in small, even steps (at most 1/240 s), so a fast ball can't skip through a wall between frames
      // and the motion looks the same on any screen.
      const n = Math.max(1, Math.ceil(dt * 240 - 1e-6)), h = dt / n;
      for (let i = 0; i < n; i++) g.update(h, phase === 'play');
      if (g.frame) g.frame(dt);
      if (phase === 'play' && g.over) {
        phase = 'over'; held = false; kept = null; bigEl.textContent = ''; msgEl.textContent = g.result; goBtn.textContent = 'Play again'; pauseBtn.hidden = true;
        if (g.steer) g.steer(null, false);
        S.stopMusic(2.5); if (g.audio) g.audio('stop');
        if (onOver) onOver(g);
      }
      const off = !canAct();
      Array.prototype.forEach.call(padEl.children, b => { if (b.disabled !== off) { b.disabled = off; if (off) b.classList.remove('held'); } });
      if (toastT > 0) { toastT -= dt; if (toastT <= 0) toastEl.hidden = true; }
      if (callT > 0) { callT -= dt; if (callT <= 0) { callEl.classList.remove('show'); callEl.classList.add('hide'); setTimeout(() => { if (callT <= 0) callEl.hidden = true; }, 380); } }
      const showHint = !!g.steer && (phase === 'count' || (phase === 'play' && hintT > 0));
      if (phase === 'play' && hintT > 0) hintT -= dt;
      if (hintL.hidden === showHint) { hintL.hidden = hintR.hidden = !showHint; }
      if (quiet || setupOn && !wrap.getClientRects().length) return;
      paintHud(); paintBubbles(dt);
      CAB.render(g.scene, g.cam, dt);
    }
    requestAnimationFrame(frame);

    // ---------- the arcade around it: Back, and the TV ----------
    if (window.ArcadeBack) {
      ArcadeBack.setup({
        atMenu: () => phase === 'held' || (hasOpts ? setupOn : phase === 'idle' || phase === 'over'),
        // A game that can't be paused and kept (Bucket Drop, the Racer) asks before Back gives up a game that has begun: the
        // game waits behind the question, and Keep playing carries on with the ring's 3, 2, 1.
        asks: !canKeep,
        busy: () => (phase === 'play' || phase === 'count' || phase === 'paused') && (!g.begun || g.begun()),
        pause: () => { pausedForBack = phase === 'play' || phase === 'count' || pausedForList; pause(); },
        stay: () => { if (pausedForBack) { pausedForBack = false; resume(); } },
        // Back from a game pauses it and keeps it: it waits on the stage, and Back from there leaves for the arcade.
        // (A game with nothing to keep yet goes back to its setup or its Start, as before.)
        back: () => {
          if (keeper && phase !== 'idle' && phase !== 'over') {
            pause();
            const d = kept;
            if (d && load(d)) { kept = d; hold(); return; }
            if (d) keeper.drop();
          }
          if (hasOpts) setup(); else stopGame();
        }
      });
    }
    if (window.TvPlay) {
      TvPlay.setup({
        stage: wrap,
        steering: () => phase === 'play' || phase === 'count',
        active: () => phase === 'play' || phase === 'count',
        start: () => (phase === 'held' ? heldEl.querySelector('button') : phase === 'paused' ? pauseBtn : goBtn),
        // what OK means while playing: the game's own choice (the Racer's gas), or Space
        enter: g.tvEnter || (g.steer ? undefined : ' '),
        buttons: g.tvButtons || { 2: ' ', 5: ' ', 7: ' ', 9: 'p' },
        navButtons: { 9: 'p' },
        dirs: !!g.steer,
        hint: g.tvHint || 'Press OK to play. On a game controller, A, X, R1 or the right trigger works too, and Start pauses.'
      });
    }

    // Steps the game by hand, for the browser tests.
    window.CabTest = {
      tick: sec => { for (let t = 0; t < sec; t += 1 / 60) tick(1 / 60, true); tick(0, false); },
      // the same without drawing at the end, for loops that step a little at a time
      step: sec => { for (let t = 0; t < sec; t += 1 / 240) tick(1 / 240, true); },
      // the test steps the game itself, so the page's own animation stops
      manual: on => { manual = !!on; },
      state: () => ({ phase, setup: setupOn, hud: g.hud(), over: !!g.over, held: phase === 'held', counting: !!ring }),
      // the game frozen as it would be kept right now, and whether the page takes a frozen game
      freeze: () => frozen(),
      load: d => load(d),
      game: g
    };
    // The 3D is set up while the stage is showing, so it has a size; then the setup screen takes the page.
    showSetup(true);
    // A game paused earlier by whoever is playing, here or on another device, waits on the stage.
    if (keeper) keeper.look();
    return { start, stop: stopGame, setup, pause, resume, phase: () => phase, hasSetup: hasOpts };
  }

  return { run };
})();
window.CabFrame = CabFrame;
