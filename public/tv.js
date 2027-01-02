'use strict';

// The arcade on a TV. Loaded on every page (after tv-core.js); it does
// nothing unless the page is on a TV: the ARKS TV app's user agent, or ?tv=1
// in the address to try the layout on a computer.
//
// On a TV it:
//   - switches on the TV layout (html.tv, styled by tv.css): big text, safe
//     margins, nothing that needs a mouse;
//   - moves a clearly visible highlight between buttons with the remote's
//     arrows, and Enter (OK) presses the highlighted one, on pages that ask
//     for it with <html data-tv-nav>;
//   - with ARKS ID on, sets the TV up the first time ("Set up this TV": a
//     pairing code and a QR code for an admin's phone). The admin says whether
//     it's for adults or for kids. An adults' TV has every game. A kids' TV has
//     the family games, and choosing an adult one shows a code for an adult's
//     device. While the adult games are open there, a small line along the
//     bottom says until when, with a button back to the family games.
//
// Pages use window.ArcadeTV: on, adult() (can this TV play adult games now?),
// adultPass() (opens the adult games first when they're closed, then the pass
// that goes wherever an adult check is made), unlock(), backToFamily(),
// played(), onPad(fn) for a controller's X, Y and shoulder buttons, and
// confirm(text) (a yes-or-no card the remote can answer, because the TV app
// can't show the browser's own confirm box). The 'arcadetv:mode' event on
// document says when adult games open or close; a page answers a close with
// stopAdult(wasPlaying, leave), which looks after what the people on it see.

// Brings what the highlight is on into view, centered, only when some of it can't be seen. Seen means its middle
// and the middle of each edge are on the screen and nothing is on top of them: not the top bar, which stays at the
// top as the page scrolls, not the TV's name tag along the bottom, and not the edge of a list or window that
// scrolls on its own (scrollIntoView scrolls that too). Scrolling when all of it was already there moved the page
// under the top bar for nothing, and the bar then covered what was above.
function tvSeen(e) {
  const r = e.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  // The TV's bar along the bottom (#tvBar, with the name tag): anything beside or behind it sideways has to end
  // above it, even where the points below would miss the tag.
  const foot = document.getElementById('tvBar'), f = foot && !foot.hidden && !foot.contains(e) ? foot.getBoundingClientRect() : null;
  if (f && f.height && f.left < r.right && f.right > r.left && r.bottom > f.top + 1) return false;
  const ix = Math.min(4, r.width / 4), iy = Math.min(4, r.height / 4), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
  return [[cx, cy], [cx, r.top + iy], [cx, r.bottom - iy], [r.left + ix, cy], [r.right - ix, cy]].every(([x, y]) => {
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return false;
    const at = document.elementFromPoint(x, y);
    return !!at && (at === e || e.contains(at));
  });
}
function tvRevealAt(e) {
  if (!e || !e.getBoundingClientRect || tvSeen(e)) return;
  e.scrollIntoView({ block: 'center', inline: 'nearest' });
}

const ArcadeTV = (() => {
  const Core = window.TvCore;
  let remembered = null;
  try { remembered = sessionStorage.getItem('arcade.tv'); } catch { /* no storage */ }
  const want = Core.wantsTv(navigator.userAgent, location.search, remembered);
  try { if (want.remember) sessionStorage.setItem('arcade.tv', want.remember); } catch { /* no storage */ }
  const inApp = Core.isTvAgent(navigator.userAgent);
  const api = { on: want.on, inApp, state: { on: false, signedIn: false, tv: null, tvFor: null, adultMode: null } };
  if (!want.on) {
    return Object.assign(api, {
      adult: () => false, unlock: async () => false, adultPass: async () => '', backToFamily() {}, played() {}, onPad() {}, stopAdult(playing, leave) { leave(); },
      confirm: async text => window.confirm(text), ready: Promise.resolve(api.state)
    });
  }
  document.documentElement.classList.add('tv');
  // Every TV page is drawn for a screen 1920 wide (tv.css), and many TVs say they're only 960. The TV app shows them
  // zoomed out by itself, and here another browser on such a TV is asked to do the same.
  const view = document.querySelector('meta[name="viewport"]');
  if (view && !inApp && window.innerWidth < 1900 && screen.width < 1900) view.content = 'width=1920';
  // Zoomed out, a page's pixel is smaller than devicePixelRatio says. The games draw as many pixels as it asks for,
  // which would be four times what the TV can show.
  const real = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
  if (real && real.get && window.visualViewport) {
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, enumerable: true, get: () => real.get.call(window) * Math.min(1, window.visualViewport.scale) });
  }
  // Pages loaded without tv.css in their head get it now.
  if (!document.querySelector('link[href="tv.css"]')) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'tv.css';
    document.head.appendChild(css);
  }
  const whenBody = fn => (document.body ? fn() : document.addEventListener('DOMContentLoaded', fn));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---- the highlight and the arrows ------------------------------------------------------

  const FOCUSABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';
  const BARS = '.ah, #tvBar';
  const MODALS ='[role="dialog"], .ah-menu.open, [aria-modal="true"], .overlay, .modal, .apf, .tv-overlay, .tut-overlay';
  const shown = e => {
    if (!e || !e.isConnected) return false;
    if (e.closest('[inert], [hidden], .hidden')) return false;
    if (e.checkVisibility && !e.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true })) return false;
    const r = e.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const usable = e => !e.disabled && e.getAttribute('aria-disabled') !== 'true' && shown(e);
  const focusablesIn = root => [...root.querySelectorAll(FOCUSABLE)].filter(usable);
  // The open dialog on top, if any: the arrows stay inside it.
  function scope() {
    const open = [...document.querySelectorAll(MODALS)].filter(m => shown(m) && focusablesIn(m).length);
    return open.length ? open[open.length - 1] : document.body;
  }
  // Where the highlight starts: a button the page marked (data-tv-start),
  // otherwise the first one outside the bars at the top and bottom.
  function startOf(root) {
    const marked = [...root.querySelectorAll('[data-tv-start]')].find(usable);
    if (marked) return marked;
    const all = focusablesIn(root);
    return all.find(e => !e.closest(`${BARS}, header, [role="banner"]`)) || all[0] || null;
  }
  function focusOn(e) {
    if (!e) return;
    e.focus({ preventScroll: true });
    tvRevealAt(e);
  }
  const textual = e => e && (e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && /^(text|search|email|url|tel|password|number)$/.test(e.type || 'text')));

  function move(dir) {
    const root = scope();
    const cur = document.activeElement;
    if (!cur || cur === document.body || !root.contains(cur) || !usable(cur)) return focusOn(startOf(root));
    // A page can say where an arrow goes from one of its buttons, when the nearest thing isn't what anyone means:
    // data-tv-up="#hintBtn,#helpBtn" is the first of those that can be pressed now (data-tv-down the same).
    const named = (cur.dataset[dir === 'up' ? 'tvUp' : dir === 'down' ? 'tvDown' : ''] || '').split(',').filter(Boolean).map(s => root.querySelector(s)).find(e => e && usable(e));
    if (named) return focusOn(named);
    const list = focusablesIn(root);
    const boxes = list.map(e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, e }; });
    const from = boxes.find(b => b.e === cur);
    if (!from) return focusOn(startOf(root));
    // The bars pinned to the top and bottom of the screen sit over the page,
    // so the page's own buttons come first; the bars are reached past the
    // last row (or the first one).
    const pinned = b => !!b.e.closest(BARS);
    const onPage = pinned(from) ? null : Core.pick(from, boxes.filter(b => !pinned(b)), dir);
    const barOf = sel => boxes.find(b => b.e.closest(sel));
    const next = onPage || Core.pick(from, boxes, dir) ||
      (pinned(from) ? null : dir === 'down' ? barOf('#tvBar') : dir === 'up' ? barOf('.ah') : null);
    if (next) focusOn(next.e);
  }

  // Enter presses what's highlighted. Buttons and links do that on their
  // own; checkboxes, menus and other clickable things need a hand.
  function activate(e) {
    if (!e || e === document.body) return false;
    if (e.tagName === 'SELECT') {
      const n = e.options.length;
      if (n) { e.selectedIndex = (e.selectedIndex + 1) % n; e.dispatchEvent(new Event('change', { bubbles: true })); }
      return true;
    }
    if (e.tagName === 'INPUT' && (e.type === 'checkbox' || e.type === 'radio')) { e.click(); return true; }
    if (e.tagName === 'BUTTON' || e.tagName === 'A' || textual(e) || e.tagName === 'TEXTAREA') return false;
    e.click();
    return true;
  }

  const navOn = () => document.documentElement.hasAttribute('data-tv-nav');
  document.addEventListener('keydown', ev => {
    if (!navOn() || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const t = ev.target;
    const dir = Core.DIRS[ev.key];
    if (dir) {
      // In a text box, left and right move through the words until the end.
      if (textual(t) && (dir === 'left' || dir === 'right')) {
        let atEdge = true;
        try { atEdge = dir === 'left' ? t.selectionStart === 0 && t.selectionEnd === 0 : t.selectionEnd === t.value.length; } catch { atEdge = true; }
        if (!atEdge) return;
      }
      ev.preventDefault();
      move(dir);
    } else if (ev.key === 'Enter') {
      // (OK held down presses once: the highlight may be on the next button by the time it repeats.)
      if (ev.repeat ? !textual(t) : activate(t)) ev.preventDefault();
    }
  }, true);

  // Where the highlight last was, as "the nth button inside #something", so a
  // game that draws its buttons again (a hand of cards, a row of tiles) keeps
  // the highlight in the same place instead of sending it back to the start.
  let lastAt = null;
  function placeOf(e) {
    const steps = [];
    for (let n = e; n && n !== document.body; n = n.parentElement) {
      if (n.id) return { id: n.id, steps };
      const p = n.parentElement;
      if (!p) return null;
      steps.unshift([...p.children].indexOf(n));
    }
    return null;
  }
  function atPlace(at) {
    let n = at && document.getElementById(at.id);
    for (const i of at ? at.steps : []) {
      if (!n || !n.children.length) return null;
      n = n.children[Math.min(i, n.children.length - 1)];
    }
    return n && n.matches(FOCUSABLE) ? n : null;
  }
  document.addEventListener('focusin', e => { if (e.target !== document.body) lastAt = placeOf(e.target); });

  // When the screen changes under the highlight (a dialog opens, a button
  // goes away), it stays where it was if that spot is still there, or moves
  // to the new screen's starting point by itself.
  // The page's own starting point can be a moment away: a card that's still turning over, or a button that's off while
  // the wheel spins. The highlight waits for that (an arrow ends the wait), and when it had to go somewhere else
  // meanwhile, it still goes there once it's ready, unless somebody has moved it or just pressed something. (It used to
  // land on "Leave game" after every card.)
  const WAIT_MS = 1200, WAIT_OFF_MS = 8000, LATE_MS = 8000;
  let lostAt = 0, stray = null;
  // How long to wait for it: 0 when the page has none on the screen.
  const waitFor = root => Math.max(0, ...[...root.querySelectorAll('[data-tv-start]')].filter(e => !e.closest('[inert], [hidden], .hidden')).map(e => (e.disabled ? WAIT_OFF_MS : WAIT_MS)));
  function settle() {
    if (!navOn() || document.hidden) return;
    const root = scope();
    const cur = document.activeElement;
    if (stray && (cur !== stray.e || performance.now() - stray.at > LATE_MS)) stray = null;
    if (stray && root.contains(cur)) {
      const marked = [...root.querySelectorAll('[data-tv-start]')].find(usable);
      if (marked && performance.now() - pressedAt > 400) { const y = stray.y; stray = null; window.scrollTo(0, y); focusOn(marked); return; }
    }
    if (!cur || cur === document.body || !root.contains(cur) || !usable(cur)) {
      const back = atPlace(lastAt);
      const held = back && root.contains(back) && usable(back);
      const s = held ? back : startOf(root);
      const wait = s && !held && !s.matches('[data-tv-start]') ? waitFor(root) : 0;
      if (wait) {
        if (!lostAt) lostAt = performance.now();
        if (performance.now() - lostAt < wait) return;
        stray = { e: s, at: performance.now(), y: window.scrollY };
      }
      if (s) s.focus({ preventScroll: true });
      if (s) tvRevealAt(s);
    }
    lostAt = 0;
  }
  setInterval(settle, 250);
  document.addEventListener('focusout', e => { if (!e.relatedTarget) requestAnimationFrame(settle); });

  // ---- a game controller ----------------------------------------------------------------
  // In the TV app, A is OK and B is Back already, and the D-pad sends arrow
  // keys. In a plain browser (trying ?tv=1), A, B and the D-pad are handled
  // here too. X, Y and the shoulder buttons go to the page (onPad).
  const padListeners = [];
  const PAD_DIRS = { 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
  let padLoop = null;
  const held = new Map();
  function readPads() {
    padLoop = null;
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    for (const pad of pads) {
      pad.buttons.forEach((b, i) => {
        const key = `${pad.index}:${i}`;
        if (!b.pressed) { held.delete(key); return; }
        if (held.has(key)) return;
        held.set(key, true);
        if (!inApp && navOn() && i === 0) { const a = document.activeElement; if (!activate(a) && a && a.click) a.click(); return; }
        if (!inApp && navOn() && PAD_DIRS[i]) { move(PAD_DIRS[i]); return; }
        for (const fn of padListeners) fn({ pad: pad.index, button: i });
      });
    }
    if (pads.length) padLoop = requestAnimationFrame(readPads);
  }
  window.addEventListener('gamepadconnected', () => { if (!padLoop) padLoop = requestAnimationFrame(readPads); });

  // ---- signing the TV in, and the adult games on a kids' TV (with ARKS ID) ----------------

  const state = api.state;
  const getJson = (url, opts) => fetch(url, { cache: 'no-store', ...opts }).then(async r => {
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Something went wrong. Try again in a moment.');
    return data;
  });
  const post = url => getJson(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  // An adults' TV plays them all. A kids' TV does while an adult has them open. (The arcade's server decides;
  // this is only what the page shows.)
  let skew = 0;        // the arcade's clock minus this TV's, which can be set wrong
  let closed = 0;      // the time that was ended with the button here, so a late answer doesn't bring it back
  const isOpen = m => !!(m && m.since !== closed && m.until > Date.now() + skew);
  const adultOn = () => !!(state.on && state.tv && (state.tvFor === 'adults' || isOpen(state.adultMode)));
  let wasOn = null;    // (null: the arcade hasn't said yet, and its first answer isn't news to the page)
  let why = '';        // what closed them: 'hand' (the button here), 'time', or '' (someone's device, or ARKS ID)

  // s: what the arcade just said about this TV, or a part of it.
  function take(s, reason = '') {
    if (s.now) skew = s.now - Date.now();
    for (const k of ['on', 'signedIn', 'tv', 'tvFor', 'adultMode']) if (k in s) state[k] = s[k] || (k === 'on' || k === 'signedIn' ? false : null);
    const on = adultOn();
    renderBar();
    atTheEnd();
    if (on === wasOn) return;
    const first = wasOn === null;
    wasOn = on;
    if (first) return;
    why = on ? '' : reason;
    document.dispatchEvent(new CustomEvent('arcadetv:mode', { detail: { adult: on } }));
  }

  // The adult games closed. playing: is this page in the middle of one? leave(): goes back to the page's menu, on
  // the family games. Results that are up, or a second away (finished), stay until they're closed, so nobody loses a
  // score they just made. -> true when they stayed.
  function stopAdult(playing, leave, finished = false) {
    const end = window.ArcadeEnd;
    if (playing && (finished || (end && (end.has || end.pending)))) {
      if (end) end.noAgain();
      toast('The adult games just closed, but your results are still here.', 6000);
      return true;
    }
    leave();
    if (why === 'hand') toast('This TV is back to the family games.');
    else if (playing) closedCard();
    return false;
  }
  function closedCard() {
    const o = overlay('tv-closed');
    const card = el('div', 'tv-card');
    card.append(el('h2', null, 'The adult games are closed'),
      el('p', 'tv-line', `${why === 'time' ? 'Nobody has played for 4 hours, so this' : 'This'} TV is back to the family games.`));
    const ok = el('button', 'tv-btn', 'OK');
    ok.dataset.tvStart = '';
    ok.onclick = () => o.remove();
    const more = el('button', 'tv-btn', 'Open the adult games');
    more.onclick = () => { o.remove(); unlock(); };
    const btns = el('div', 'tv-btns');
    btns.append(ok, more);
    card.appendChild(btns);
    o.appendChild(card);
    ok.focus({ preventScroll: true });
  }

  // A full-screen card on top of everything.
  function overlay(cls) {
    const o = el('div', `tv-overlay ${cls}`);
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    document.body.appendChild(o);
    return o;
  }
  const hostOf = url => { try { return new URL(url).host; } catch { return url; } };
  // The big code, the QR code, and how to type it in instead. steps: short ones, in order. who: whose device scans it.
  function codeCard(o, { title, line, steps, code, qr, enterUrl, who }) {
    o.replaceChildren();
    const card = el('div', 'tv-card');
    card.append(el('h2', null, title));
    if (line) card.append(el('p', 'tv-line', line));
    if (steps) {
      const list = el('ol', 'tv-steps');
      for (const s of steps) list.append(el('li', null, s));
      card.append(list);
    }
    const row = el('div', 'tv-code-row');
    const img = el('img', 'tv-qr');
    img.src = qr;
    img.alt = `QR code to scan with ${who}`;
    const side = el('div', 'tv-code-side');
    side.append(el('div', 'tv-code', Core.splitCode(code)),
      el('p', 'tv-type', `No camera handy? Go to ${hostOf(enterUrl)}/tv on that device and type ${Core.splitCode(code)}.`));
    row.append(img, side);
    const status = el('p', 'tv-status');
    const btns = el('div', 'tv-btns');
    card.append(row, status, btns);
    o.appendChild(card);
    return { status, btns };
  }

  // "Set up this TV": shown until an admin approves it on their phone.
  async function pairing() {
    const o = overlay('tv-pair');
    let timer = null;
    const again = async () => {
      clearTimeout(timer);
      let started;
      try { started = await post('/api/tv/pair'); } catch (e) {
        o.replaceChildren(el('div', 'tv-card'));
        const card = o.firstChild;
        card.append(el('h2', null, 'Set up this TV'), el('p', 'tv-line', e.message));
        const retry = el('button', 'tv-btn', 'Try again');
        retry.dataset.tvStart = '';
        retry.onclick = again;
        card.appendChild(retry);
        timer = setTimeout(again, 15000);
        return;
      }
      const ui = codeCard(o, {
        title: 'Set up this TV',
        steps: [
          'An admin scans this code with their phone.',
          'On the phone, they name the TV and choose if it\'s for adults or for kids.',
          'Once they approve it, the arcade opens here in a few seconds.'
        ],
        who: 'an admin\'s phone', code: started.userCode, qr: started.qr, enterUrl: started.enterUrl
      });
      ui.status.textContent = 'Waiting for an admin\'s phone…';
      const fresh = el('button', 'tv-btn', 'Get a new code');
      fresh.onclick = again;
      ui.btns.appendChild(fresh);
      const poll = async () => {
        let r = null;
        try { r = await getJson('/api/tv/pair'); } catch { r = { status: 'pending' }; }
        if (r.status === 'approved') {
          ui.status.textContent = `All set. This TV is now ${r.tv && r.tv.name ? r.tv.name : 'signed in'}.`;
          // Back to this same page, by way of ARKS ID, so one setup of this TV is enough (arcade/tv.js).
          setTimeout(trip, 900);
          return;
        }
        if (r.status === 'expired') { again(); return; }
        timer = setTimeout(poll, 2000);
      };
      timer = setTimeout(poll, 2000);
    };
    again();
  }

  // The remote's Back is Cancel on the card with the code. Games have that from topbar.js. The home page doesn't load it, so
  // the card gets a step of its own there for Back to use up, and it goes again when the card closes any other way.
  const STEP = 'tvAsk', on = () => !!(history.state && history.state[STEP]);
  if (on()) history.back();   // (left behind by a reload with the card up)
  function withBack(show, cancel) {
    if (window.ArcadeBack) return window.ArcadeBack.withStep(show);
    try { history.pushState({ ...history.state, [STEP]: 1 }, ''); } catch { return show(); }
    const back = () => { if (!on()) cancel(); };
    window.addEventListener('popstate', back);
    return show().then(async ok => {
      window.removeEventListener('popstate', back);
      if (on()) await new Promise(done => { window.addEventListener('popstate', done, { once: true }); setTimeout(done, 500); history.back(); });
      return ok;
    });
  }

  // The adult games on a kids' TV: a code for an adult's device. Resolves true once they're open.
  let unlocking = null;
  function unlock() {
    if (adultOn()) return Promise.resolve(true);
    if (!state.on || !state.tv) {
      toast(state.on ? 'Set up this TV first.' : 'Adult games aren\'t available on this arcade.');
      return Promise.resolve(false);
    }
    if (unlocking) return unlocking;
    const from = lastAt;   // the highlight goes back to what asked for this
    let cancelIt = () => {};
    const show = () => new Promise(resolve => {
      const o = overlay('tv-unlock');
      let timer = null, done = false;
      const finish = ok => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        lastAt = from;
        o.remove();
        if (ok) toast('The adult games are open.');
        resolve(ok);
      };
      cancelIt = () => finish(false);
      const cancelButton = () => { const b = el('button', 'tv-btn', 'Cancel'); b.dataset.tvStart = ''; b.onclick = cancelIt; return b; };
      // Cancel is there from the first moment, also while the code is still on its way.
      const first = el('div', 'tv-card'), only = el('div', 'tv-btns');
      only.append(cancelButton());
      first.append(el('h2', null, '🔞 Open the adult games'), el('p', 'tv-status', 'Getting a code…'), only);
      o.append(first);
      only.firstChild.focus({ preventScroll: true });
      const start = async () => {
        clearTimeout(timer);
        let u;
        try { u = await post('/api/tv/unlock'); } catch (e) { toast(e.message); finish(false); return; }
        if (done) return;
        // Open already, or this TV is for adults by now.
        if (u.adultMode || u.notNeeded) { take(u); if (adultOn()) { finish(true); return; } }
        if (!u.qr) { finish(false); return; }
        const ui = codeCard(o, {
          title: '🔞 Open the adult games',
          steps: [
            'An adult scans this code with their own device.',
            'They check that both show the same code, then open the adult games there.'
          ],
          line: 'The adult games stay open until nobody has played for 4 hours.',
          who: 'an adult\'s device', code: u.userCode, qr: u.qr, enterUrl: u.enterUrl
        });
        ui.status.textContent = 'Waiting for an adult\'s device…';
        const cancel = cancelButton();
        ui.btns.appendChild(cancel);
        cancel.focus({ preventScroll: true });   // (the one before it just went, and OK has to work the whole time)
        const endsAt = Date.now() + u.expiresIn * 1000;
        const poll = async () => {
          if (done) return;
          if (Date.now() > endsAt) { start(); return; }
          try { take(await getJson('/api/tv/state?waiting=1')); } catch { /* try again */ }
          if (adultOn()) { finish(true); return; }
          timer = setTimeout(poll, 2000);
        };
        timer = setTimeout(poll, 2000);
      };
      start();
    });
    unlocking = withBack(show, () => cancelIt()).finally(() => { unlocking = null; });
    return unlocking;
  }

  // The pass that goes wherever an adult check is made. On a kids' TV an adult opens the adult games first (the
  // code above); then the arcade hands one out. '' if not.
  async function adultPass() {
    await api.ready;
    if (state.tv && !adultOn() && !(await unlock())) return '';
    try {
      return (await post('/api/arksid/adult-pass')).pass || '';
    } catch (e) {
      toast(e.message);
      if (state.tv) check();   // (it was switched to kids a moment ago, say)
      return '';
    }
  }

  // A yes-or-no question the remote can answer. Resolves true for yes.
  function confirmOnTv(text, { yes = 'Yes', no = 'No' } = {}) {
    return new Promise(resolve => {
      const o = overlay('tv-confirm');
      const card = el('div', 'tv-card');
      card.append(el('h2', null, text));
      const btns = el('div', 'tv-btns');
      const done = ok => { o.remove(); resolve(ok); };
      const n = el('button', 'tv-btn', no);
      n.dataset.tvStart = '';
      n.onclick = () => done(false);
      const y = el('button', 'tv-btn', yes);
      y.onclick = () => done(true);
      btns.append(n, y);
      card.appendChild(btns);
      o.appendChild(card);
      // No is highlighted the moment the card is up. A frame later is too late: by then someone may already
      // have moved to Yes, and the highlight would jump back to No under their press.
      n.focus({ preventScroll: true });
      requestAnimationFrame(() => { if (!o.contains(document.activeElement)) n.focus({ preventScroll: true }); });
    });
  }

  // Back to the family games: at once on this TV, and ARKS ID is told.
  function backToFamily() {
    const pressed = performance.now();
    if (state.adultMode) closed = state.adultMode.since;
    take({ adultMode: null }, 'hand');
    // (The page says so itself when it had something adult to leave.)
    setTimeout(() => { if (toastAt < pressed) toast('This TV is back to the family games.'); }, 50);
    post('/api/tv/lock').catch(() => { /* it's the family games here either way */ });
  }

  // A game is being played (a question, a move), so the adult games on a kids' TV stay open 4 hours from now. The
  // server passes it on at most once a minute; this keeps it from even asking more often.
  let playedAt = 0;
  function played() {
    if (!state.tv || state.tvFor === 'adults' || Date.now() - playedAt < 50000) return;
    playedAt = Date.now();
    post('/api/tv/activity').then(r => take({ tvFor: r.tvFor, adultMode: r.adultMode })).catch(() => { /* next time */ });
  }
  // The games call played() themselves. This is for a long stretch of one that doesn't: a game is going (tv-idle.js
  // knows), and somebody pressed something, or took their turn on another device.
  let pressedAt = 0, seenAt = 0, lastTurn = null;
  for (const type of ['keydown', 'pointerdown']) document.addEventListener(type, () => { pressedAt = performance.now(); }, true);
  setInterval(() => {
    const now = window.arksTvIdle ? window.arksTvIdle() : null;
    const waits = /^wait:/.test(now || '');
    if ((now === 'busy' || waits) && !document.querySelector('.tv-overlay') && (pressedAt > seenAt || (waits && lastTurn && now !== lastTurn))) played();
    seenAt = performance.now();
    lastTurn = waits ? now : null;
  }, 20000);

  // ---- the bar at the bottom: this TV, and the adult games on a kids' one -------------------
  let bar = null, swappedAt = -1000;
  const atHome = /\/(index\.html)?$/.test(location.pathname);
  const timeOf = ms => new Date(ms).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function renderBar() {
    if (!document.body) return;
    if (!state.on || !state.tv) { if (bar) bar.hidden = true; return; }
    if (!bar) {
      bar = el('div');
      bar.id = 'tvBar';
      bar.classList.toggle('in-game', !atHome);
      bar.setAttribute('role', 'status');
      document.body.appendChild(bar);
    }
    bar.hidden = false;
    const held = bar.contains(document.activeElement) ? document.activeElement.id : '';
    const before = (bar.querySelector('button') || {}).id;
    bar.replaceChildren();
    const open = state.tvFor !== 'adults' && isOpen(state.adultMode);
    bar.classList.toggle('adult', open);
    const button = (id, text, run) => { const b = el('button', 'tv-btn small', text); b.id = id;
      // (One button takes the other's place when the adult games open or close, and a second quick press was meant for the first.)
      if (before && before !== id) swappedAt = performance.now();
      b.onclick = () => { if (performance.now() - swappedAt > 600) run(); };
      bar.appendChild(b);
      return b;
    };
    if (open) {
      const m = state.adultMode;
      // (In a game it's short, so it covers as little of the page as it can.)
      bar.append(el('span', 'tv-sign', !atHome ? `🔞 Adult games until ${timeOf(m.until)}.`
        : m.by && m.by.name ? `🔞 ${m.by.name} opened the adult games. They're open until ${timeOf(m.until)}.` : `🔞 The adult games are open until ${timeOf(m.until)}.`));
      button('tvFamily', 'Back to the family games', backToFamily);
    } else {
      bar.append(el('span', 'tv-name', `📺 ${state.tv.name}`));
      // On a kids' TV's home page. (In a game, choosing the adult level asks for the same thing.)
      if (state.tvFor !== 'adults' && atHome) button('tvAdults', '🔞 Open the adult games', () => unlock());
    }
    // Drawn again under the highlight (a game moved the time on): it stays on the same button.
    // (On the home page the other button takes its place when the adult games open or close.)
    const same = held && (bar.querySelector(`#${held}`) || bar.querySelector('button'));
    if (same) same.focus({ preventScroll: true });
  }

  let toastAt = 0;
  function toast(text, ms = 3500) {
    toastAt = performance.now();
    whenBody(() => {
      for (const old of document.querySelectorAll('.tv-toast')) old.remove();   // (they'd sit on top of each other)
      const t = el('div', 'tv-toast', text);
      document.body.appendChild(t);
      setTimeout(() => t.remove(), ms);
    });
  }

  // Check in with the arcade's server: right away, then once a minute (more often while a code is showing, above).
  // When the arcade doesn't answer, nothing changes here: it's the one that says no to an adult game.
  async function check() {
    try {
      const s = await getJson('/api/tv/state');
      take(s);
      return s;
    } catch { return null; }
  }
  // The moment the 4 hours run out, without waiting for the next check.
  let endTimer = null;
  function atTheEnd() {
    clearTimeout(endTimer);
    if (!isOpen(state.adultMode)) return;
    endTimer = setTimeout(() => {
      if (isOpen(state.adultMode)) { atTheEnd(); return; }
      take({ adultMode: null }, 'time');
      check();
    }, Math.min(state.adultMode.until - Date.now() - skew + 50, 2 ** 31 - 1));
  }
  // The arcade said no while this page thought the adult games were open (an adult closed them from their device):
  // ask right away instead of at the next minute, so the page can say what happened.
  const fetched = window.fetch.bind(window);
  let askedAt = 0;
  window.fetch = async (...args) => {
    const res = await fetched(...args);
    if (res.status === 403 && state.tvFor && wasOn && Date.now() - askedAt > 3000) { askedAt = Date.now(); check(); }
    return res;
  };
  // Through ARKS ID and back to this page, so one setup of this TV is enough. The arcade's server sends the TV
  // there itself, and straight back when there's nothing to do.
  const trip = () => location.replace(`/auth/tv/open?return=${encodeURIComponent(location.pathname + location.search)}`);
  api.ready = check().then(s => {
    whenBody(() => {
      renderBar();
      if (s && s.on && !s.signedIn) pairing();
      // For a TV that was set up before: only from the home page, where no game is going.
      else if (s && s.tv && s.trip && atHome) trip();
    });
    return state;
  });
  setInterval(() => { if (!document.hidden && state.on) check(); }, 60000);

  return Object.assign(api, {
    adult: adultOn, unlock, adultPass, confirm: confirmOnTv, backToFamily, played, stopAdult,
    onPad: fn => padListeners.push(fn), toast, focusStart: () => focusOn(startOf(scope()))
  });
})();
window.ArcadeTV = ArcadeTV;
