'use strict';

// The height you can really see, as --app-h on the page. A browser bar that covers
// the bottom of the page without making it shorter (Chrome's row of tabs on a phone)
// leaves 100dvh too tall, so the games that fit the screen use var(--app-h, 100dvh).
// Where the browser reports the covered part (the visual viewport), this leaves it
// out. While someone has zoomed in with two fingers it stays put, so the game
// doesn't shrink under their fingers. While someone is typing in a box it doesn't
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

// The top bar on every game page (2026-10-29), the same bar as the home page
// and as the maintainer's other apps: a way back to the arcade on the left,
// the arcade's name (or the owner's logo lockup) in the middle, and How to
// play and Admin on the right. It shrinks once the page scrolls. The game's
// own header stays under it, minus its back arrow, which the bar replaces.
(() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  // On a TV (the ARKS TV app, or ?tv=1), every page gets the TV's sign-in and
  // its adults' night sign (tv.js). Know-It-All and the home page load it
  // themselves; the other games get it here.
  const tvWanted = () => {
    if (/(^|\s)ARKS-TV\//.test(navigator.userAgent)) return true;
    try {
      const q = new URLSearchParams(location.search).get('tv');
      return q === '1' || (q !== '0' && sessionStorage.getItem('arcade.tv') === '1');
    } catch { return false; }
  };
  if (!window.ArcadeTV && tvWanted()) {
    const core = document.createElement('script');
    core.src = 'tv-core.js';
    core.onload = () => { const tv = document.createElement('script'); tv.src = 'tv.js'; document.head.appendChild(tv); };
    document.head.appendChild(core);
  }
  const fonts = document.createElement('link');
  fonts.rel = 'stylesheet';
  fonts.href = 'https://fonts.googleapis.com/css2?family=Orbitron:wght@800&family=Rajdhani:wght@700&display=swap';
  document.head.appendChild(fonts);

  // The mist (mist.js): slow clouds of the three colors behind the page, through the
  // logo and the waffle. A page can pick another strength with data-mist on <body>.
  if (!document.body.dataset.mist) document.body.dataset.mist = 'whisper-medium';
  // The Points chart (points.js): Points in the menu below, on the games that have one.
  if (!document.querySelector('script[src="points.js"]')) {
    const points = document.createElement('script');
    points.src = 'points.js';
    document.head.appendChild(points);
  }
  if (!document.querySelector('script[src="mist.js"]')) {
    const mist = document.createElement('script');
    mist.src = 'mist.js';
    document.head.appendChild(mist);
  }

  // A div, not a <header>: some games style every <header> on their page.
  const bar = document.createElement('div');
  bar.setAttribute('role', 'banner');
  bar.className = 'ah ah-fixed';
  bar.innerHTML =
    '<div class="ah-bar">' +
      '<div class="ah-side"><a class="ah-back" href="/" title="Back to the arcade"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg><span>Arcade</span></a>' +
        '<a class="ah-ib ah-trophy" href="trophies.html" title="Trophy Room" aria-label="Trophy Room"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<path d="M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4.5a2.5 2.5 0 0 0 2.6 4.2"/><path d="M17 6h2.5a2.5 2.5 0 0 1-2.6 4.2"/><path d="M12 14v3.5"/><path d="M8.5 21h7l-.8-3.5H9.3L8.5 21Z"/></svg></a></div>' +
      '<a class="ah-brand" href="/" aria-label="The arcade, home"><span class="ah-plain">ARCADE</span></a>' +
      '<div class="ah-side r"><button class="ah-ib help" type="button" title="How to play" aria-label="How to play">?</button>' +
        '<button class="ah-ib ah-waffle" type="button" title="Menu" aria-label="Menu" aria-haspopup="true" aria-expanded="false"><span class="mist-waffle"></span></button>' +
        '<a class="ah-lock" href="admin.html" title="Admin"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg><span>Admin</span></a></div>' +
    '</div>';
  const spacer = document.createElement('div');
  spacer.className = 'ah-spacer';
  document.body.prepend(bar, spacer);
  // The trophy page doesn't need a trophy pointing at itself.
  if (/trophies\.html$/.test(location.pathname)) bar.querySelector('.ah-trophy').remove();

  // Once the game's own header is on the page: the bar's back arrow replaces
  // the header's, and ? opens the game's own How to play.
  const help = bar.querySelector('.help');
  const hookUp = () => {
    document.querySelectorAll('header a[href="/"], #backToArcade').forEach(a => { a.hidden = true; a.style.display = 'none'; });
    const gameHelp = document.getElementById('helpBtn');
    if (gameHelp) help.addEventListener('click', () => gameHelp.click()); else help.hidden = true;
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hookUp); else hookUp();

  // Who's playing? (profile.js, loaded further down the page): with ARKS ID
  // on, a game opened straight from its address or a bookmark asks first, the
  // same as the home page, before the game can be used.
  // (ArcadeProfile is a top-level const, so it isn't on window: check by name.)
  const ask = () => { if (typeof ArcadeProfile !== 'undefined') ArcadeProfile.askIfNobody(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ask); else ask();

  // The owner's logos, from the server's brand folder, as on the home page.
  fetch('/api/custom').then(r => (r.ok ? r.json() : null)).then(c => {
    const brand = c && c.brand;
    if (!brand || !brand.avatar || !brand.wide) return;
    const box = bar.querySelector('.ah-brand');
    // The helm keeps its drawing, with the mist washed over its colors; the logo is
    // its own shape filled with the mist (mist.js).
    const helm = document.createElement('span');
    helm.className = 'helm mist-tint';
    helm.style.setProperty('--mist-src', `url("${brand.avatar}")`);
    const helmImg = document.createElement('img');
    helmImg.src = brand.avatar; helmImg.alt = '';
    helm.appendChild(helmImg);
    const wide = document.createElement('span');
    wide.className = 'wide mist-mask';
    wide.style.setProperty('--mist-src', `url("${brand.wide}")`);
    const word = document.createElementNS(SVG_NS, 'svg');
    word.setAttribute('class', 'word');
    word.setAttribute('viewBox', '0 0 900 445');
    word.setAttribute('aria-hidden', 'true');
    word.innerHTML = '<defs><linearGradient id="topbarBlend" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff2ec4"/>' +
      '<stop offset=".5" stop-color="#8a3ffc"/><stop offset="1" stop-color="#00ffc2"/></linearGradient></defs>' +
      '<text x="0" y="308.6" fill="none" stroke="url(#topbarBlend)" stroke-width="1.3" vector-effect="non-scaling-stroke">ARCADE</text>';
    box.replaceChildren(helm, wide, word);
    // The name's capitals line up with the logo's letters (136.5 to 308.6 of 445).
    const fit = () => {
      const t = word.querySelector('text'), ctx = document.createElement('canvas').getContext('2d');
      ctx.font = '800 1000px Orbitron';
      const m = ctx.measureText('ARCADE');
      const size = (308.6 - 136.5) / ((m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / 1000);
      t.setAttribute('font-size', size.toFixed(1));
      t.setAttribute('y', (308.6 - m.actualBoundingBoxDescent * size / 1000).toFixed(1));
      const b = t.getBBox();
      word.setAttribute('viewBox', `${b.x} 0 ${b.width} 445`);
      // Once trimmed, the outline fills with the mist too.
      word.classList.add('mist-stroke');
      if (window.Mist) window.Mist.refresh();
    };
    document.fonts.load('800 20px Orbitron').then(fit, fit);
  }).catch(() => { /* the plain name is fine */ });

  // ---- The waffle's menu --------------------------------------------------------
  // Everything that doesn't need to be on screen all the time: sound, full screen,
  // the game's own extras (pause, high scores...), and How to play on a phone, where
  // the bar's ? is hidden. The game's own buttons stay on the page, hidden, and the
  // menu presses them, so every game keeps working exactly as before.
  const waffle = bar.querySelector('.ah-waffle');
  const ICON = {
    sound: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18.5 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
    quiet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="m16 9.5 5 5"/><path d="m21 9.5-5 5"/></svg>',
    full: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/></svg>',
    unfull: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4"/><path d="M15 4v5h5"/><path d="M9 20v-5H4"/><path d="M15 20v-5h5"/></svg>',
  };
  const phone = () => window.matchMedia('(max-width: 640px)').matches;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // The game's buttons the menu takes over (not on the TV, where they stay on screen).
  const gameButtons = () => (document.documentElement.classList.contains('tv') ? []
    : [...document.querySelectorAll('body > header.top .btns button')]);
  const isMuted = b => /🔇/.test(b.textContent) || /off/i.test(b.title || '');
  const musicOn = b => b.getAttribute('aria-pressed') !== 'false' && !b.classList.contains('off');

  function items() {
    const list = [];
    // After a game ends and its results are put away (end-window.js), they come back from here.
    const end = window.ArcadeEnd;
    if (end && end.has && !end.isOpen) list.push({ icon: '🏁', label: 'Last game\'s results', first: true, run: () => end.reopen() });
    const btns = gameButtons();
    const mute = btns.find(b => b.id === 'muteBtn'), music = btns.find(b => b.id === 'musicBtn');
    // Sound and music are one item: each press moves to the next setting.
    if (mute) {
      const on = !isMuted(mute), tune = music && musicOn(music);
      list.push({ key: 'sound', icon: on ? ICON.sound : ICON.quiet, label: 'Sound',
        note: !on ? 'Off' : music ? (tune ? 'Music on' : 'Sound only') : 'On', stay: true,
        run: () => {
          if (!isMuted(mute) && music && musicOn(music)) music.click();
          else if (!isMuted(mute)) mute.click();
          else { mute.click(); if (music && !musicOn(music)) music.click(); }
        } });
    }
    if (document.fullscreenEnabled) {
      const fs = !!document.fullscreenElement;
      list.push({ key: 'full', icon: fs ? ICON.unfull : ICON.full, label: fs ? 'Leave full screen' : 'Full screen',
        run: () => (fs ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}) });
    }
    const gameHelp = document.getElementById('helpBtn');
    if (phone() && gameHelp) list.push({ icon: '?', label: 'How to play', run: () => gameHelp.click() });
    // How scoring works in this game, as a chart (points.js), on every game that has one.
    if (window.ArcadePoints && window.ArcadePoints.has()) list.push({ icon: '💯', label: 'Points', run: () => window.ArcadePoints.open() });
    for (const b of btns) {
      if (b === mute || b === music || b.id === 'helpBtn' || b.hidden || b.style.display === 'none') continue;
      // A game can keep an item for phones and small tablets only (data-menu="phone",
      // under 900px wide or turned sideways, where games use the whole screen), or only while a
      // part of the page is showing (data-when="#game").
      if (b.dataset.menu === 'phone' && !window.matchMedia('(max-width: 899px), (orientation: landscape) and (max-height: 600px) and (pointer: coarse)').matches) continue;
      if (b.dataset.when) { const part = document.querySelector(b.dataset.when); if (!part || part.classList.contains('hidden') || part.hidden) continue; }
      let label = (b.getAttribute('aria-label') || b.title || '').replace(/\s*\(.*?\)\s*$/, '').trim() || b.textContent.trim();
      // The pause button turns into ▶ in a paused game. Some games name it then (Sudoku's Keep going, Dino Dash's Keep
      // running); in the others it still said Pause.
      if (b.id === 'pauseBtn' && b.textContent.trim() === '▶' && label === 'Pause') label = 'Keep going';
      // data-note shows a setting's state under its name, and data-stay keeps the menu
      // open after pressing it, so an on/off setting can be flipped and seen.
      list.push({ key: b.id, icon: esc(b.textContent.trim()), label: esc(label), note: b.dataset.note ? esc(b.dataset.note) : '',
        toggle: /^(On|Off)$/.test(b.dataset.note || ''), stay: 'stay' in b.dataset, run: () => b.click() });
    }
    // When a game hides the bug-report button to make room, it's here instead.
    const tip = document.querySelector('.fb-corner .fb-tip');
    const corner = document.querySelector('.fb-corner');
    if (tip && corner && getComputedStyle(corner).display === 'none') {
      list.push({ icon: '🐞', label: 'Report a problem', run: () => tip.click() });
    }
    return list;
  }

  let menu = null, back = null;
  // A game that pauses itself when the menu opens (Space Sharks) changes its pause button a moment later, and the
  // menu follows it.
  const pauseWatch = new MutationObserver(() => { if (menu) fill(); });
  function closeMenu() {
    if (!menu) return;
    const m = menu, bk = back; menu = back = null;
    pauseWatch.disconnect();
    m.classList.remove('open'); bk.classList.remove('open');
    waffle.setAttribute('aria-expanded', 'false');
    setTimeout(() => { m.remove(); bk.remove(); }, 250);
  }
  function fill() {
    const title = (document.querySelector('body > header.top h1, header h1') || {}).textContent || document.title;
    const list = items();
    // The items are made again each time, so the one the keyboard is on gets it back.
    const at = menu.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    menu.innerHTML = '<div class="grab"></div><h3>' + esc(title.replace(/\s+/g, ' ').trim()) + '</h3><div class="grid">' +
      list.map((it, i) => `<button type="button" data-i="${i}" data-key="${it.key || it.label}"${it.first ? ' class="ah-first"' : ''}${it.toggle ? ` aria-pressed="${it.note === 'On'}"` : ''}><span class="ic">${it.icon}</span><span>${it.label}` +
        // (A switch says whether it's on through aria-pressed, so a screen reader doesn't hear it twice.)
        `${it.note ? `<small${it.note === 'Off' ? ' class="off"' : ''}${it.toggle ? ' aria-hidden="true"' : ''}>${it.note}</small>` : ''}</span></button>`).join('') +
      '</div>';
    menu.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      const it = list[+b.dataset.i];
      it.run();
      if (it.stay) setTimeout(() => { if (menu) fill(); }, 60); else closeMenu();
    }));
    if (at != null) {
      const same = [...menu.querySelectorAll('button')].find(b => b.dataset.key === at) || menu.querySelector('button');
      if (same) same.focus({ preventScroll: true });
    }
  }
  function openMenu() {
    back = document.createElement('div'); back.className = 'ah-menu-back';
    menu = document.createElement('div'); menu.className = 'ah-menu'; menu.setAttribute('role', 'menu');
    fill();
    document.body.append(back, menu);
    const r = waffle.getBoundingClientRect();
    menu.style.top = Math.round(r.bottom + 10) + 'px';
    menu.style.left = Math.round(Math.max(10, Math.min(window.innerWidth - menu.offsetWidth - 10, r.right - menu.offsetWidth + 8))) + 'px';
    back.addEventListener('click', closeMenu);
    const pauseBtn = gameButtons().find(b => b.id === 'pauseBtn');
    if (pauseBtn) pauseWatch.observe(pauseBtn, { childList: true, characterData: true, subtree: true });
    waffle.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => { if (menu) { menu.classList.add('open'); back.classList.add('open'); } });
    const first = menu.querySelector('button'); if (first) first.focus({ preventScroll: true });
  }
  waffle.addEventListener('click', () => (menu ? closeMenu() : openMenu()));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && menu) { e.stopPropagation(); closeMenu(); waffle.focus(); } }, true);
  document.addEventListener('fullscreenchange', () => { if (menu) fill(); });

  // Shrinks once the page scrolls a little.
  let queued = false;
  const frame = () => { queued = false; bar.classList.toggle('docked', window.scrollY > 24); };
  window.addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(frame); } }, { passive: true });
  frame();
})();

// Back, one screen at a time (2026-11-02). Inside a game, the top bar's back
// arrow and the phone's or browser's own Back (and the TV remote's Back, which
// the TV app turns into the browser's Back) go one screen back: from a game
// being played to that game's menu, and from the menu to the arcade. Leaving
// a game that's still going asks first.
//
// Each game says where it is once its script has loaded:
//
//   ArcadeBack.setup({
//     atMenu: () => true while on the game's first screen (its menu or setup),
//     back:   () => go one screen back (usually to the menu),
//     busy:   () => true if going back would end a game in progress,
//     pause:  () => optional, called before asking, so the game waits,
//     question: 'Leave this game?'   // optional, what to ask (or a function)
//     asks: true,   // optional: this game can't be kept, so Back asks first while it's busy
//     stay:   () => optional, called when the answer is to keep playing,
//   });
//
// How it works: whenever the game isn't on its menu, there's one extra entry
// in the browser's history for this page. Back uses that entry up, and this
// takes the game one screen back. If it's still not on the menu after that,
// the entry is put back, so the next Back works the same way. When the game
// goes back to its menu by itself (a "Back to setup" button), the entry is
// taken away again, so Back from the menu leaves for the arcade.
window.ArcadeBack = (() => {
  let cfg = null;
  let pushed = false;     // our extra history entry is there
  let skipPops = 0;       // history.back() calls we made ourselves
  let asking = false;
  const MARK = 'arcadeBack';
  const ours = s => !!(s && s[MARK]);
  // The steps that something laid over the page adds for itself (the Points chart, How to play, the big QR code, the hold
  // menu). While one of those is on top, our entry is left alone: pushing ours on top of it, or taking a step
  // back, would leave the two out of order, and its Back would then use up ours. The check every 400 ms catches
  // up once it has closed. Our own entry never carries their marks either.
  const POPUPS = ['arcadePoints', 'tutOpen', 'qrBig', 'lpMenu'];
  const popupUp = () => { const s = history.state; return !!s && POPUPS.some(k => s[k]); };
  const plain = s => { const o = { ...(s || {}) }; for (const k of POPUPS) delete o[k]; return o; };
  const atMenu = () => { try { return !cfg || !!cfg.atMenu(); } catch { return true; } };
  // What Back asks in a game that can't be kept (`asks`), unless the game has a question of its own. The two
  // answers are the question card's own: Keep playing and Leave (`ask` below). (The maintainer's wording, 2026-12-19.)
  const LEAVE_QUESTION = 'Leave this game? You\'ll lose your progress.';

  function label() {
    const link = document.querySelector('.ah-back');
    if (!link) return;
    const inside = cfg && !atMenu();
    const span = link.querySelector('span');
    const text = inside ? 'Back' : 'Arcade';
    if (span && span.textContent !== text) span.textContent = text;
    const title = inside ? 'Back to this game\'s menu' : 'Back to the arcade';
    if (link.title !== title) { link.title = title; link.setAttribute('aria-label', title); }
  }

  // Keeps the extra history entry in step with the screen.
  function sync() {
    if (!cfg) return;
    if (popupUp() || skipPops) { label(); return; }
    const menu = atMenu();
    // Our entry, found under a popup's step that a reload left behind (see below): it's ours again, or it goes.
    if (!pushed && ours(history.state)) {
      if (menu) { skipPops++; history.back(); return; }
      pushed = true;
    }
    if (!menu && !pushed) {
      history.pushState({ ...plain(history.state), [MARK]: 1 }, '');
      pushed = true;
    } else if (menu && pushed && !asking) {
      pushed = false;
      if (ours(history.state)) { skipPops++; history.back(); }
    }
    label();
  }

  // A yes-or-no question on the page itself. On a TV, the TV's own card
  // (the remote can answer it); elsewhere a card in the arcade's colors. Games use
  // it too (ArcadeBack.ask) instead of the browser's own confirm box; `no` is the
  // safe answer and gets the focus.
  const TV_KEYS = { ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, Enter: 1, Tab: 1, GoBack: 1, BrowserBack: 1 };
  function ask(text, { yes = 'Leave', no = 'Keep playing' } = {}) {
    if (window.ArcadeTV && window.ArcadeTV.on) {
      // The TV's card moves its highlight with the arrows and OK (tv.js). Every other key stops here while the
      // card is up, so a controller's button can't reach the game under it.
      const quiet = e => { if (!TV_KEYS[e.key]) e.stopPropagation(); };
      document.addEventListener('keydown', quiet, true);
      document.addEventListener('keyup', quiet, true);
      const off = () => { document.removeEventListener('keydown', quiet, true); document.removeEventListener('keyup', quiet, true); };
      return window.ArcadeTV.confirm(text, { yes, no }).then(ok => { off(); return ok; }, err => { off(); throw err; });
    }
    return new Promise(resolve => {
      const root = document.createElement('div');
      root.className = 'ab-confirm';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(5,4,10,.78);backdrop-filter:blur(3px)';
      root.innerHTML = `
        <div style="width:100%;max-width:360px;background:#1e0e39;color:#f5eaff;border:2px solid #ff2ec4;border-radius:16px;padding:20px;box-shadow:0 0 30px rgba(255,46,196,.3);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;text-align:center">
          <h2 data-q style="margin:0 0 14px;font-size:18px;line-height:1.35"></h2>
          <button data-stay style="display:block;width:100%;padding:12px;border:0;border-radius:10px;background:#00ffc2;color:#14082b;font-weight:800;font-size:15px;cursor:pointer">Keep playing</button>
          <button data-leave style="display:block;width:100%;margin-top:8px;padding:11px;border:1px solid #ff2ec4;border-radius:10px;background:transparent;color:#f5eaff;font-size:14px;font-weight:700;cursor:pointer">Leave</button>
        </div>`;
      root.querySelector('[data-q]').textContent = text;
      root.querySelector('[data-stay]').textContent = no;
      root.querySelector('[data-leave]').textContent = yes;
      // While the card is up, every key is the card's: none reaches the game under it (P or Space used to carry
      // the game on behind the card). Enter and Space still press the button that has the focus, and the arrows
      // and Tab move between the two.
      const stay = root.querySelector('[data-stay]'), leave = root.querySelector('[data-leave]');
      const key = e => {
        e.stopPropagation();
        // (the browser's own keys stay the browser's: a reload, Back with Alt, the function keys)
        const k = String(e.key || '');
        if (e.ctrlKey || e.altKey || e.metaKey || /^F\d+$/.test(k)) return;
        if (k === 'Escape') { e.preventDefault(); done(false); return; }
        const at = document.activeElement, inside = at === stay || at === leave;
        if (k === 'Tab' || k.startsWith('Arrow')) { e.preventDefault(); (at === stay ? leave : stay).focus(); return; }
        // (a key that would press something outside the card, or scroll the page under it, does nothing)
        if (!inside) e.preventDefault();
      };
      const quiet = e => e.stopPropagation();
      const done = ok => { root.remove(); document.removeEventListener('keydown', key, true); document.removeEventListener('keyup', quiet, true); resolve(ok); };
      root.querySelector('[data-stay]').onclick = () => done(false);
      // The second click of a double click on whatever opened this card can land on this button (the card is
      // centered, so the two can line up): only a click of its own says yes.
      root.querySelector('[data-leave]').onclick = e => { if (e.detail > 1) return; done(true); };
      root.addEventListener('click', e => { if (e.target === root) done(false); });
      document.addEventListener('keydown', key, true);
      document.addEventListener('keyup', quiet, true);
      document.body.appendChild(root);
      stay.focus();
    });
  }

  // One screen back. Our history entry has already been used up by now.
  async function stepBack() {
    if (asking || !cfg) return;
    // A card about removing a player (removal.js) closes first, and the game stays where it is.
    if (window.ArcadeRemoval && window.ArcadeRemoval.closeTop && window.ArcadeRemoval.closeTop()) { sync(); return; }
    // Back means back (the maintainer, 2026-11-15): nothing asks whether you're sure.
    // A game in progress is kept by the server where the game saves, and leaving is the answer.
    // The exception (the maintainer, 2026-12-19) is a game that can't be paused and kept (Tumbler Rumble,
    // Bucket Drop): it says so with `asks`, and Back asks before the game in progress is lost.
    let busy = false;
    try { busy = !!cfg.asks && !!cfg.busy && !!cfg.busy(); } catch { busy = false; }
    if (busy) {
      // Stay put while asking: the entry goes back, so a second Back while
      // the question is up doesn't leave the page.
      if (!pushed) { history.pushState({ ...plain(history.state), [MARK]: 1 }, ''); pushed = true; }
      asking = true;
      try { if (cfg.pause) cfg.pause(); } catch { /* the question still comes up */ }
      let ok = false;
      const q = typeof cfg.question === 'function' ? cfg.question() : cfg.question;
      try { ok = await ask(q || LEAVE_QUESTION); } finally { asking = false; }
      if (!ok) { try { if (cfg.stay) cfg.stay(); } catch (e) { console.error(e); } label(); return; }
    }
    // The last game's results go with the screen they belonged to (end-window.js).
    if (window.ArcadeEnd) window.ArcadeEnd.clear();
    try { cfg.back(); } catch (e) { console.error(e); }
    // The screen may change a moment later (a fade, a server reply).
    sync();
    setTimeout(sync, 60);
  }

  // Back from here: use our history entry up if it's there (popstate then
  // calls stepBack), otherwise go back a screen straight away.
  function back() {
    // (Something laid over the page has the top step: Back closes that.)
    if (popupUp()) { history.back(); return; }
    if (!cfg || atMenu()) { location.href = '/'; return; }
    if (pushed && ours(history.state)) history.back();
    else stepBack();
  }

  window.addEventListener('popstate', () => {
    if (skipPops) { skipPops--; return; }
    if (!cfg || !pushed) return;
    // Back only closed something laid over the page (a hold menu, a big QR code) that
    // added its own step on top of ours: ours is still there, so the screen stays.
    if (ours(history.state)) return;
    pushed = false;
    // A Back while the question is up just answers it "keep playing".
    if (asking) { const stay = document.querySelector('.ab-confirm [data-stay], .tv-confirm .tv-btn'); if (stay) stay.click(); return; }
    stepBack();
  });

  // The top bar's back arrow: one screen back inside a game, the arcade from
  // its menu (the link's own address).
  document.addEventListener('click', e => {
    const link = e.target.closest && e.target.closest('.ah-back');
    if (!link || !cfg || atMenu() || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    back();
  });

  // A remote or keyboard Back key that reaches the page. Escape counts only
  // on a TV, and only when the game didn't use it (to pause) and no dialog is up.
  window.addEventListener('keydown', e => {
    if (!cfg || e.defaultPrevented || e.repeat) return;
    const tv = document.documentElement.classList.contains('tv');
    if (!(e.key === 'GoBack' || e.key === 'BrowserBack' || (tv && e.key === 'Escape'))) return;
    if (document.querySelector('.ab-confirm, .tv-overlay') || atMenu()) return;
    e.preventDefault();
    back();
  });

  function setup(options) {
    cfg = options;
    // A reload while in a game leaves our old entry behind; step off it so a
    // single Back from the menu still leaves for the arcade.
    if (ours(history.state)) {
      if (atMenu()) { skipPops++; history.back(); } else pushed = true;
    }
    sync();
    // Screens change in many ways (buttons, timers, a friend's move), so
    // check after anything on the page changes, and now and then. (Checking
    // is cheap: a few class names. The history only changes when the screen does.)
    new MutationObserver(() => sync()).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden', 'data-state'] });
    setInterval(sync, 400);
  }

  // A reload while a popup was open (the Points chart, the big QR code, the hold menu) leaves the browser on that
  // popup's step, with nothing open, so the first Back would do nothing. Step off it right away.
  if (popupUp()) { skipPops++; history.back(); }

  return { setup, sync, back, ask, get inside() { return !!cfg && !atMenu(); } };
})();

// The home page's quick menu (press and hold a game card) opens a game at one spot:
// ?go=help opens How to play, ?go=create the Create a game lobby choice, and
// ?go=list List Hosted Games (each game marks its own with data-go). It happens
// once: the address goes back to plain, so a reload starts the game as usual.
(() => {
  let go = '';
  try { go = new URLSearchParams(location.search).get('go') || ''; } catch { return; }
  if (!/^(help|create|list)$/.test(go)) return;
  const url = new URL(location.href);
  url.searchParams.delete('go');
  window.addEventListener('load', () => setTimeout(() => {
    try { history.replaceState(history.state, '', url.pathname + url.search + url.hash); } catch { /* keep it */ }
    const el = document.querySelector(go === 'help' ? '#helpBtn' : `[data-go="${go}"]`);
    if (!el) return;
    if (el.tagName === 'BUTTON') {
      if (el.disabled) return;
      el.click();
      // What the click opened, when it opens further down the page (data-go-show).
      const show = el.dataset.goShow && document.querySelector(el.dataset.goShow);
      if (show) setTimeout(() => show.scrollIntoView({ block: 'center', behavior: 'smooth' }), 150);
    } else el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, 250));
})();
