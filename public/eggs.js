'use strict';

// The home page's easter eggs: this small part decides when one shows up. What they look like is in eggs-show.js, and
// what they share with the crab on the end card is in egg-kit.js. Both are only loaded once something is about to
// show, so an ordinary visit loads this file and nothing else, and nothing runs in the background but one timer.
//
//   - a bottle with a hint in it (about 1 visit in 30) or a ship (about 1 in 20), never both on the same visit
//   - the lighthouse, by the device's own clock, while the top of the page is on the screen
//   - the friends' tower, when all of the pixel friends are pressed quickly
//   - the big wave, when the logo at the bottom is held and let go
//
// Nothing comes by itself while a card, a menu or a question is open.

(function (root, factory) {
  const rules = factory();
  if (typeof module === 'object' && module.exports) module.exports = rules;
  else root.ArcadeEggs = Object.assign(rules, rules.start());
})(typeof self !== 'undefined' ? self : this, function () {
  const BOTTLE = 30, SHIP = 20;      // one visit in this many
  const HOLD_MS = 3000;              // how long the logo is held
  // (A 12-hour clock says 11:11 at 23:11 too.)
  const LIGHTS = [[0, 0], [11, 11], [22, 22], [23, 11]];
  // A card, a menu, a question, or the games being put in order: whatever is open right now has the screen.
  const OPEN = '.modal, .apf, .lp-card, .tv-overlay, .ah-menu.open, .fb-veil, .arm-back, .games.reorder, [role="dialog"], [aria-modal="true"]';

  const lightAt = d => LIGHTS.some(([h, m]) => d.getHours() === h && d.getMinutes() === m);
  // Milliseconds until the next one starts, after `now`.
  function untilLight(now) {
    const next = [0, 1].flatMap(day => LIGHTS.map(([h, m]) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, h, m).getTime()));
    return Math.min(...next.filter(t => t > now.getTime())) - now.getTime();
  }

  // How long there is to press all of the friends: 5 seconds for up to four, and a second more for each one after
  // that. Where they're spread out (down the sides of a computer's page, or on a TV with a remote) it starts at 8.
  const pressTime = (n, spread) => (spread ? 8000 : 5000) + Math.max(0, n - 4) * 1000;
  // presses: a Map of friend -> when it was last pressed.
  const allPressed = (presses, n, ms, now) => n >= 2 && presses.size === n && [...presses.values()].every(t => now - t <= ms);

  function start() {
    const $ = id => document.getElementById(id);
    const tv = document.documentElement.classList.contains('tv');
    const wait = ms => new Promise(done => setTimeout(done, ms));

    const scripts = new Map();
    function script(src) {
      if (!scripts.has(src)) {
        scripts.set(src, new Promise((done, fail) => {
          const s = document.createElement('script');
          s.src = src;
          s.onload = done;
          s.onerror = () => { scripts.delete(src); s.remove(); fail(new Error(src)); };
          document.head.appendChild(s);
        }));
      }
      return scripts.get(src);
    }
    const stage = () => script('egg-kit.js').then(() => script('eggs-show.js')).then(() => window.EggKit.ready).then(() => window.EggShow);

    const busy = () => [...document.querySelectorAll(OPEN)].some(e => (e.checkVisibility ? e.checkVisibility({ visibilityProperty: true }) : e.getClientRects().length > 0));
    const atTop = () => window.scrollY < 60;
    // Waits for a quiet moment. Gives up (false) when `over` says it's too late.
    async function quiet(also = () => true, over = () => false) {
      while (document.hidden || busy() || !also()) {
        if (over()) return false;
        await wait(700);
      }
      return !over();
    }

    // The page's first quick trip to the sign-in service is over, and it isn't about to leave for another one. (Before
    // that nobody knows who's here, and what they find would be kept for a guest.)
    const staying = async () => { const id = await ArcadeProfile.arksId().ready.catch(() => null); return !(id && id.leaving); };

    // One at a time at the top of the page: the ship and the lighthouse use the same spot.
    let top = null;
    async function atTheTop(show) {
      if (top) return;
      top = show();
      try { await top; } catch { /* it didn't load: nothing shows */ } finally { top = null; }
    }

    // ---- once a visit: a bottle or a ship ------------------------------------------------------
    async function visit() {
      await ArcadeMedia.ready;
      if (!await staying()) return;
      const chance = Math.random();
      if (chance < 1 / BOTTLE) { await wait(1500); await quiet(); (await stage()).bottle(); return; }
      if (Math.random() >= 1 / SHIP) return;
      await wait(2500);
      await quiet(() => atTop() && !top);
      atTheTop(async () => (await stage()).ship());
    }
    visit().catch(() => { /* no egg this time */ });

    // ---- the lighthouse ------------------------------------------------------------------------
    let clock = null;
    async function light() {
      const over = () => !lightAt(new Date());
      if (!await staying()) return;
      if (!ArcadeProfile.get()) await wait(900);   // "Who's playing?" is about to come up
      // (It stands at the top of the page. Someone further down only gets it if they come up before the minute is over.)
      if (await quiet(() => !top && atTop(), over)) atTheTop(async () => (await stage()).light(over));
    }
    let asked = false;
    function watchClock() {
      clearTimeout(clock);
      const now = new Date();
      if (lightAt(now) && !document.hidden && !asked) { asked = true; light().finally(() => setTimeout(() => { asked = false; }, 61000)); }
      clock = setTimeout(watchClock, untilLight(now) + 40);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) watchClock(); });
    watchClock();

    // ---- the friends' tower --------------------------------------------------------------------
    const presses = new Map();
    let tower = false;
    const friends = () => [...document.querySelectorAll('.pal')].filter(p => p.getClientRects().length);
    document.addEventListener('click', e => {
      const p = e.target.closest && e.target.closest('.pal');
      if (!p || tower) return;
      const all = friends(), now = Date.now();
      presses.set(p.dataset.friend, now);
      if (!allPressed(presses, all.length, pressTime(all.length, tv || !!p.closest('.wall')), now)) return;
      presses.clear();
      tower = true;
      document.dispatchEvent(new CustomEvent('arcade:tower'));
      stage().then(s => s.tower(all, p)).catch(() => {}).then(() => { tower = false; });
    });

    // ---- the big wave --------------------------------------------------------------------------
    function holdLogo() {
      const logo = $('footLogo'), img = logo && logo.querySelector('img');
      if (!img) return;
      logo.classList.add('holdable');
      logo.tabIndex = 0;
      logo.setAttribute('role', 'button');
      logo.setAttribute('aria-label', 'ARKS');
      img.draggable = false;
      let since = 0, from = null, windup = null, waving = false;
      const speed = r => img.getAnimations().forEach(a => { a.playbackRate = r; });
      function press() {
        if (since || waving || busy()) return;
        since = performance.now();
        stage().catch(() => {});
        logo.classList.add('winding');
        windup = setInterval(() => {
          const k = Math.min(1, (performance.now() - since) / HOLD_MS);
          speed(1 + k * 4);
          logo.classList.toggle('wound', k >= 1);
        }, 100);
      }
      function letGo(go) {
        if (!since) return;
        const held = performance.now() - since;
        since = 0;
        from = null;
        clearInterval(windup);
        speed(1);
        logo.classList.remove('winding', 'wound');
        if (!go || held < HOLD_MS || busy()) return;
        waving = true;
        // On a slow connection it may only be here later. By then something else can be open, and a wave out of nowhere
        // would be in the way, so it comes within a second or not at all.
        const free = performance.now();
        stage().then(s => (performance.now() - free > 1000 || document.hidden || busy() ? null : s.wave())).catch(() => {}).then(() => { waving = false; });
      }
      logo.addEventListener('pointerdown', e => {
        if (!e.isPrimary || e.button) return;
        from = { x: e.clientX, y: e.clientY };
        try { logo.setPointerCapture(e.pointerId); } catch { /* it still works without */ }
        press();
      });
      logo.addEventListener('pointermove', e => { if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 44) letGo(false); });
      logo.addEventListener('pointerup', () => letGo(true));
      logo.addEventListener('pointercancel', () => letGo(false));
      // A quick swipe that starts on the logo still scrolls. Once it's being held, a finger that drifts doesn't.
      logo.addEventListener('touchmove', e => { if (since && performance.now() - since > 350 && e.cancelable) e.preventDefault(); }, { passive: false });
      logo.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        if (!e.repeat) press();
      });
      logo.addEventListener('keyup', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); letGo(true); } });
      logo.addEventListener('blur', () => letGo(false));
      document.addEventListener('visibilitychange', () => { if (document.hidden) letGo(false); });
      // Holding a picture opens the browser's own menu (save, share, drag), which would end the hold.
      for (const type of ['contextmenu', 'dragstart', 'selectstart']) logo.addEventListener(type, e => e.preventDefault());
    }
    ArcadeMedia.ready.then(() => {
      // A TV has no slogan or INSERT COIN, so its friends stand in a row under the games, beside the logo.
      if (tv) $('chin').prepend($('spriteRow'));
      holdLogo();
    });

    return { busy, stage };
  }

  return { BOTTLE, SHIP, HOLD_MS, OPEN, lightAt, untilLight, pressTime, allPressed, start };
});
