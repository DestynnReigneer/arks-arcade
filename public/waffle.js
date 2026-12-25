'use strict';

// The waffle: the nine-square button in the top bar, and the menu it opens for everything that
// doesn't need to be on screen all the time.
//
// Part of the shared kit: every app has this exact file in public/waffle.js, with its looks in
// public/waffle.css. A page links the CSS after its own styles; if it doesn't, this file adds the
// link itself. (Nothing here writes a style tag or a style attribute, because some apps' security
// rules don't allow them.) The button's lines are drawn by mist.js.
//
//   <button class="ah-waffle" type="button" title="Menu" aria-label="Menu"><span class="mist-waffle"></span></button>
//
//   const waffle = ArksWaffle.create({
//     button,                          // the button above
//     title: () => 'Brick Breaker',    // optional, the small line on top of the menu
//     items: () => [                   // asked for each time the menu is drawn; null ones are left out
//       { key: 'sound', icon: 'sound', label: 'Sound', note: 'Off', stay: true, run: () => { ... } },
//       ArksWaffle.fullScreen() ],
//     follow: () => [element]          // optional: the menu is drawn again when these change
//   });
//
// An item:
//   label         what it says
//   icon          the name of a drawing below (sound, quiet, full, unfull, bell, back), an emoji or
//                 a letter, or an element of the app's own
//   key           its data-key on the page (the label if there's none)
//   note          a setting's state, in small letters under the label
//   toggle        true: the note is On or Off, and a screen reader hears it as a switch
//   stay          true: the menu stays open after pressing it, so a setting can be flipped and seen
//   first         true: it goes before everything else, in turquoise
//   hot           true: something is waiting in it (a pink edge, and the bell swings)
//   run           what pressing it does. The menu closes, except with `stay`
//   panel         instead of run: a page that opens inside the menu (see below)
//
// All text goes in with textContent, never as HTML.
//
// A panel takes the place of the menu's buttons, with Menu at its top left to go back to them:
//   { title: 'Notifications', draw: box => { ... }, closed: () => { ... } }
//
//   waffle.add(() => item)     another file's item (the bell's), between the `first` ones and the app's own
//   waffle.dot(n, words)       the pink dot on the button, and what a screen reader says for it
//   waffle.whenClosed(fn)      called each time the whole menu goes away, not when a panel goes back to it
//   waffle.settle()            what's in the panel was just drawn (see below)
//   waffle.open(), close(), refresh(), isOpen, panel (the open one, or null)
//
// When a panel takes the place of the buttons, or the other way around, taps and clicks count again after
// half a second: the second tap of a double tap would land on whatever is under the finger now. A panel that
// draws its page later says so with settle(). A keyboard and a TV remote never wait.
//
// Back closes it first. Opening the menu adds a step to the browser's history, and a panel adds
// another, so the device's Back, the browser's and a TV remote's go from the panel to the menu to
// the page. An item runs once those steps are off again and everyone else on the page has heard that
// Back, so whatever it opens can add its own. The
// steps are marked `arksMenu` in history.state (1 for the menu, 2 for a panel), for a page that
// keeps history steps of its own and has to leave these alone.

// The height you can really see, as --app-h on the page. A browser bar that covers
// the bottom of the page without making it shorter (Chrome's row of tabs on a phone)
// leaves 100dvh too tall, so the menu, and anything in an app that fits the screen, uses var(--app-h, 100dvh).
// Where the browser reports the covered part (the visual viewport), this leaves it
// out. While someone has zoomed in with two fingers it stays put, so nothing
// shrinks under their fingers. While someone is typing in a box it doesn't
// shrink either (2026-11-20): the phone's keyboard covers far more than a browser
// bar, and a game that fitted itself above the keyboard squashed its board to
// nothing. The page scrolls to the box the usual way instead.
(() => {
  const vv = window.visualViewport;
  if (!vv) return;
  let last = 0;
  let lastW = 0;
  const typing = () => {
    const el = document.activeElement;
    if (!el) return false;
    if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
    return el.tagName === 'INPUT' && !/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden)$/i.test(el.type);
  };
  const set = () => {
    if (Math.abs(vv.scale - 1) > 0.01) return;
    const h = Math.round(vv.height);
    const w = Math.round(vv.width);
    // Turning the device changes the width, and the old height means nothing then.
    if (w !== lastW) last = 0;
    lastW = w;
    if (last && typing() && h < last - 150) return;
    last = h;
    document.documentElement.style.setProperty('--app-h', `${h}px`);
  };
  vv.addEventListener('resize', set);
  // Once the box loses focus the keyboard goes away; check again when it has.
  document.addEventListener('focusout', () => setTimeout(set, 300));
  // A page fitted to the screen doesn't scroll, so bring the box above the
  // keyboard once it has opened, in case the browser didn't.
  document.addEventListener('focusin', e => {
    if (!typing()) return;
    setTimeout(() => {
      if (document.activeElement !== e.target) return;
      const r = e.target.getBoundingClientRect();
      if (r.bottom > vv.offsetTop + vv.height || r.top < vv.offsetTop) e.target.scrollIntoView({ block: 'nearest' });
    }, 350);
  });
  set();
})();

window.ArksWaffle = (() => {
  const SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  const ICONS = {
    sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
    quiet: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="m16 9.5 5 5"/><path d="m21 9.5-5 5"/>',
    full: '<path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/>',
    unfull: '<path d="M9 4v5H4"/><path d="M15 4v5h5"/><path d="M9 20v-5H4"/><path d="M15 20v-5h5"/>',
    bell: '<g class="ah-bell"><path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2H5l1.5-2Z"/><path d="M12 3.5v2"/><path class="ah-clap" d="M10.2 21a1.9 1.9 0 0 0 3.6 0"/></g>',
    back: '<path d="m15 6-6 6 6 6"/>',
    down: '<path d="m6 10 6 6 6-6"/>'
  };
  // A drawing as an element, or null when the name isn't one.
  function drawing(name) {
    if (!Object.prototype.hasOwnProperty.call(ICONS, name)) return null;
    const box = document.createElement('template');
    box.innerHTML = SVG + ICONS[name] + '</svg>';
    return box.content.firstChild;
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  const me = document.currentScript && document.currentScript.src;
  function style(file) {
    if ([...document.querySelectorAll('link[rel="stylesheet"]')].some(l => new RegExp(`(^|/)${file}\\.css(\\?|$)`).test(l.getAttribute('href') || ''))) return;
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = me ? me.replace(/[^/]*$/, `${file}.css`) : `/${file}.css`;
    document.head.appendChild(l);
  }
  style('waffle');

  // ---- the history steps ------------------------------------------------------------------
  const SETTLE_MS = 500;
  const STEP = 'arksMenu';
  const stepNow = () => { const s = history.state; return s && s[STEP] > 0 ? s[STEP] : 0; };
  let want = 0;        // how many steps there should be
  let going = null;    // while the browser is on its way back: { promise, arrived }
  let onBack = null;   // Back took a step off: what's open catches up

  // Makes it n steps. Adding them is done when this returns; taking them off takes the browser a
  // moment, and the promise says when it's done.
  function steps(n) {
    want = n;
    if (going) return going.promise.then(() => steps(want));
    const at = stepNow();
    if (at < n) {
      try { for (let i = at + 1; i <= n; i++) history.pushState({ [STEP]: i }, ''); } catch { /* Back just leaves */ }
    }
    if (at <= n) return Promise.resolve();
    let arrived;
    const promise = new Promise(res => { arrived = res; });
    // One task later: the page's own listeners hear this Back first, with everything as it was.
    const mine = going = { promise, arrived: () => setTimeout(() => { if (going === mine) going = null; arrived(); }, 0) };
    setTimeout(mine.arrived, 1500);   // (never seen; nothing may hang on it)
    history.go(n - at);
    return promise;
  }
  window.addEventListener('popstate', () => {
    const at = stepNow();
    if (going) { if (at <= want) going.arrived(); return; }
    if (at > want) { steps(want); return; }   // Forward, onto a step whose menu is long closed
    if (at < want) { want = at; if (onBack) onBack(at); }
  });
  // A reload with the menu open leaves its steps behind, with nothing open for Back to close.
  if (stepNow()) steps(0);

  // ---- the menu ---------------------------------------------------------------------------
  function create({ button, title = () => '', items = () => [], follow = () => [] }) {
    const added = [], closers = [];
    let menu = null, veil = null, panel = null, picked = false;
    const watch = new MutationObserver(() => refresh());
    button.setAttribute('aria-haspopup', 'true');
    button.setAttribute('aria-expanded', 'false');

    function list() {
      const own = items().filter(Boolean), more = added.map(f => f()).filter(Boolean);
      return [...own.filter(i => i.first), ...more, ...own.filter(i => !i.first)];
    }

    // A menu on its way out is still on the screen for a moment, and nothing in it counts anymore.
    const live = node => !!menu && menu.contains(node);

    let settled = 0;
    function settle() {
      if (!menu) return;
      const m = menu;
      m.classList.add('ah-settling');
      clearTimeout(settled);
      settled = setTimeout(() => m.classList.remove('ah-settling'), SETTLE_MS);
    }
    // (A key or a remote pressing a button is a click with no taps counted.)
    const early = e => e.detail > 0 && !!menu && menu.classList.contains('ah-settling');

    function tile(it) {
      const b = el('button', [it.first && 'ah-first', it.hot && 'ah-hot'].filter(Boolean).join(' '));
      b.type = 'button';
      b.dataset.key = it.key || it.label;
      if (it.toggle) b.setAttribute('aria-pressed', String(it.note === 'On'));
      const ic = el('span', 'ic');
      ic.append(it.icon instanceof Node ? it.icon : drawing(it.icon) || String(it.icon || ''));
      const words = el('span', '', it.label);
      if (it.note) {
        const small = el('small', it.note === 'Off' ? 'off' : '', it.note);
        // (A switch says whether it's on through aria-pressed, so a screen reader doesn't hear it twice.)
        if (it.toggle) small.setAttribute('aria-hidden', 'true');
        words.append(small);
      }
      b.append(ic, words);
      b.addEventListener('click', () => { if (live(b)) pick(it); });
      return b;
    }

    function pick(it) {
      if (picked) return;
      if (it.panel) { openPanel(it.panel, it.key || it.label); return; }
      if (it.stay) { it.run(); setTimeout(refresh, 60); return; }
      // The menu stays until the item has run: a game that waits while the menu is open can tell
      // that what comes next came from here.
      picked = true;
      const m = menu;
      steps(0).then(() => {
        picked = false;
        try { it.run(); } finally { if (menu === m) close(); }
      });
    }

    // The menu's own page: the small line on top, and the buttons.
    function draw() {
      // The buttons are made again each time, so the one the keyboard is on gets it back.
      const at = menu.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      const grid = el('div', 'grid');
      grid.append(...list().map(tile));
      const line = String(title() || '').replace(/\s+/g, ' ').trim();
      menu.replaceChildren(el('div', 'grab'), ...(line ? [el('h3', '', line)] : []), grid);
      if (at != null) focusOn(at);
    }
    function focusOn(key) {
      const all = [...menu.querySelectorAll('.grid button')];
      const b = all.find(x => x.dataset.key === key) || all[0];
      if (b) b.focus({ preventScroll: true });
    }
    function refresh() { if (menu && !panel) draw(); }

    function openPanel(p, key) {
      panel = { ...p, key };
      steps(2);
      menu.classList.add('ah-panel');
      menu.setAttribute('role', 'dialog');
      menu.setAttribute('aria-modal', 'true');
      menu.setAttribute('aria-label', p.title);
      const head = el('div', 'ah-head');
      const back = el('button', 'ah-up');
      back.type = 'button';
      back.append(drawing('back'), 'Menu');
      back.addEventListener('click', () => { if (live(back)) { showMenu(); steps(1); } });
      head.append(back, el('h3', '', p.title));
      const box = el('div', 'ah-box');
      menu.replaceChildren(el('div', 'grab'), head, box);
      menu.scrollTop = 0;
      back.focus({ preventScroll: true });
      settle();
      p.draw(box);
    }
    function leavePanel() {
      const p = panel;
      panel = null;
      if (p && p.closed) p.closed();
      return p;
    }
    // From a panel back to the buttons, with the highlight where it was.
    function showMenu() {
      const p = leavePanel();
      if (!p) return;
      menu.classList.remove('ah-panel');
      menu.setAttribute('role', 'menu');
      menu.removeAttribute('aria-modal');
      menu.removeAttribute('aria-label');
      draw();
      focusOn(p.key);
      settle();
    }

    function place() {
      const r = button.getBoundingClientRect();
      // A page drawn bigger (a TV's) measures the screen in the screen's own pixels, and places
      // things in its bigger ones.
      const z = document.body.currentCSSZoom || 1;
      const top = Math.round(r.bottom / z + 10);
      menu.style.top = top + 'px';
      menu.style.left = Math.round(Math.max(10, Math.min(window.innerWidth / z - menu.offsetWidth - 10, r.right / z - menu.offsetWidth + 8))) + 'px';
      menu.style.setProperty('--ah-top', top + 'px');
      if (z !== 1) menu.style.setProperty('--ah-h', Math.round(window.innerHeight / z) + 'px');
    }

    function open() {
      if (menu) return;
      veil = el('div', 'ah-menu-back');
      menu = el('div', 'ah-menu');
      menu.setAttribute('role', 'menu');
      draw();
      document.body.append(veil, menu);
      place();
      menu.addEventListener('click', e => { if (early(e)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
      veil.addEventListener('click', e => { if (!early(e)) close(); });
      for (const n of follow().filter(Boolean)) watch.observe(n, { childList: true, characterData: true, subtree: true });
      button.setAttribute('aria-expanded', 'true');
      const m = menu, v = veil;
      requestAnimationFrame(() => { if (menu === m) { m.classList.add('open'); v.classList.add('open'); } });
      const first = menu.querySelector('button');
      if (first) first.focus({ preventScroll: true });
      steps(1);
    }

    // back: true gives the button the focus again. -> when the history steps are off too
    function close({ back = false } = {}) {
      if (!menu) return steps(0);
      leavePanel();
      const m = menu, v = veil;
      menu = veil = null;
      watch.disconnect();
      m.classList.remove('open'); v.classList.remove('open');
      button.setAttribute('aria-expanded', 'false');
      setTimeout(() => { m.remove(); v.remove(); }, 250);
      if (back) button.focus();
      for (const fn of closers) fn();
      return steps(0);
    }

    // The device's Back: from a panel to the menu, and from the menu to the page. The button gets
    // the focus only for someone with a keyboard or a remote; after a tap it would take the page's
    // next Enter.
    onBack = at => {
      if (at && panel) { showMenu(); return; }
      if (at) return;
      const a = document.activeElement;
      close({ back: document.documentElement.classList.contains('tv') || (!!menu && menu.contains(a) && a.matches(':focus-visible')) });
    };

    button.addEventListener('click', () => (menu ? close() : open()));
    // Tab goes around inside the menu, the way it does in any window on top of a page.
    function tab(e) {
      const all = [...menu.querySelectorAll('a[href], button:not(:disabled)')].filter(x => x.getClientRects().length);
      if (!all.length) return;
      const at = all.indexOf(document.activeElement), end = e.shiftKey ? 0 : all.length - 1;
      if (at >= 0 && at !== end) return;
      e.preventDefault();
      all[e.shiftKey ? all.length - 1 : 0].focus();
    }
    document.addEventListener('keydown', e => {
      if (menu && e.key === 'Tab') { tab(e); return; }
      if (e.key !== 'Escape' || !menu) return;
      e.stopPropagation();
      if (panel) { showMenu(); steps(1); } else close({ back: true });
    }, true);
    document.addEventListener('fullscreenchange', refresh);
    window.addEventListener('resize', () => { if (menu) place(); });

    let dotted = null;
    function dot(n, words) {
      if (n > 0 && !dotted) { dotted = el('span', 'ah-dot'); button.append(dotted); }
      if (!(n > 0) && dotted) { dotted.remove(); dotted = null; }
      button.classList.toggle('ah-dotted', n > 0);
      button.setAttribute('aria-label', n > 0 && words ? `Menu, ${words}` : 'Menu');
    }

    return {
      open, close, refresh, dot, settle,
      add: f => { added.push(f); },
      whenClosed: f => { closers.push(f); },
      get isOpen() { return !!menu; },
      get panel() { return panel; }
    };
  }

  // The item every app has. Null where the browser can't (an iPhone).
  function fullScreen() {
    if (!document.fullscreenEnabled) return null;
    const on = !!document.fullscreenElement;
    return { key: 'full', icon: on ? 'unfull' : 'full', label: on ? 'Leave full screen' : 'Full screen',
      run: () => (on ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}) };
  }

  return { create, fullScreen, drawing, style };
})();
