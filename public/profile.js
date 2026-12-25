'use strict';

// "Who's playing?" for the whole arcade. The choice lives on this device
// (localStorage) and every game reads it: names fill themselves in, and
// scores are credited to the profile with its signed token. A profile comes
// only from signing in with ARKS ID; without ARKS ID there are no profiles
// (the maintainer, 2026-11-28) and everyone plays as a guest, who just gets a
// name and an avatar. Needs avatars.js loaded first. Brings its own styles.

const ArcadeProfile = (() => {
  // Back after signing out shouldn't show a saved copy of a signed-in page:
  // a page the browser kept in memory is loaded fresh instead.
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  const KEY = 'arcade.profile';
  const API = '/api/profiles';
  const listeners = [];

  function get() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
  }
  function set(p) {
    try { if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY); } catch { /* private mode */ }
    // Rambler used to remember a profile picked from its own list; nothing reads it now.
    try { localStorage.removeItem('rambler.playerId'); } catch { /* unavailable */ }
    for (const fn of listeners) fn(p);
  }
  const name = () => (get() || {}).name || '';
  const token = () => (get() || {}).token || null;
  // The initials this profile chose, or the first three letters of its name.
  const initials = () => (get() || {}).initials || name().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
  const onChange = fn => listeners.push(fn);

  // ---- ARKS ID (optional, see arcade/arksid.js) ----------------------------------------
  // When this arcade signs in through ARKS ID, "who's playing" comes from it:
  // a signed-in person gets their linked profile and its token, and guest
  // play is only offered on a device no family member owns.
  const Id = { on: false, me: null };
  // On a TV (the ARKS TV app, or ?tv=1 to try it), nobody signs in as a
  // person: the TV sets itself up with a pairing code instead (tv.js). So no
  // quick stops at ARKS ID, and no "Who's playing?" picker.
  const onTv = (() => {
    if (/(^|\s)ARKS-TV\//.test(navigator.userAgent)) return true;
    try {
      const q = new URLSearchParams(location.search).get('tv');
      return q === '1' || (q !== '0' && sessionStorage.getItem('arcade.tv') === '1');
    } catch { return false; }
  })();
  Id.tv = onTv;
  // The Movement switch on someone's ARKS ID account: avatars that move stay still for them (avatars.js looks for
  // this class). The last answer is kept, so the first avatars drawn on the next page already follow it.
  const stillNow = on => { document.documentElement.classList.toggle('avatars-still', on); try { localStorage.setItem('arcade.avatarsStill', on ? '1' : '0'); } catch { /* private mode */ } };
  try { if (localStorage.getItem('arcade.avatarsStill') === '1') document.documentElement.classList.add('avatars-still'); } catch { /* private mode */ }
  Id.ready = fetch('/api/arksid/me', { cache: 'no-store' }).then(r => (r.ok ? r.json().then(me => ({ ...me, answered: true })) : { on: false }))
    .catch(() => ({ on: false })).then(me => {
    Id.on = !!me.on; Id.me = me;
    if (me.answered) stillNow(!!(me.signedIn && me.still));
    if (!Id.on) {
      // No ARKS ID here, so no profiles: a profile picked on this device before
      // (from the old list) becomes a guest with the same name and avatar. Only
      // when the arcade really said so, not when it couldn't be reached.
      const cur = get();
      if (me.answered && cur && !cur.guest) set({ guest: true, name: cur.name || '', avatar: cur.avatar || 'emoji:👾' });
      return Id;
    }
    // After the rest of this has run, so a quick stop at ARKS ID that's about to happen comes first.
    setTimeout(() => dropDeadUnlocks(me), 0);
    const cur = get();
    if (me.signedIn) {
      try { localStorage.removeItem('arksid.signedOut'); } catch { /* no storage */ }
      set({ id: me.profile.id, name: me.profile.name, avatar: me.profile.avatar, token: me.token,
        boardShow: me.profile.boardShow, initials: me.profile.initials, arksid: true, role: me.role, adult: me.adult });
      if (!onTv && !me.tv) watchSignIn(me.profile);
    } else {
      if (cur && (!cur.guest || (me.deviceChecked && !me.guestAllowed))) set(null);
      if (onTv) return Id;
      // At most once an hour: a quiet stop at ARKS ID (silent sign-in). If this
      // device is signed in there, say from the family's other app, it comes
      // back signed in here too, with no tap. If not, it comes straight back.
      let silentAt = 0;
      try { silentAt = Number(localStorage.getItem('arksid.silentAt')) || 0; } catch { silentAt = Date.now(); }
      // Someone who tapped Sign out here stays out until they tap Sign in.
      let signedOut = false;
      try { signedOut = localStorage.getItem('arksid.signedOut') === '1'; } catch { /* no storage */ }
      if (!signedOut && Date.now() - silentAt > 60 * 60 * 1000) {
        try { localStorage.setItem('arksid.silentAt', String(Date.now())); } catch { /* no storage: don't loop */ }
        Id.leaving = true;
        location.replace('/auth/signin?silent=1&return=' + encodeURIComponent(location.pathname + location.search + location.hash));
        return Id;
      }
      // Once per visit: a quick stop at ARKS ID to learn whose device this is,
      // so guest play can be offered (or not). It comes straight back.
      let tried = false;
      try { tried = sessionStorage.getItem('arksid.deviceTried') === '1'; sessionStorage.setItem('arksid.deviceTried', '1'); } catch { tried = true; }
      if (!me.deviceChecked && !tried) Id.leaving = true;
      if (Id.leaving) location.replace('/auth/device?return=' + encodeURIComponent(location.pathname + location.search + location.hash));
    }
    return Id;
  });
  const here = () => encodeURIComponent(location.pathname + location.search + location.hash);
  // The ARKS ID account page in a small window. It closes itself after Save,
  // and then this page asks for the fresh account and reloads, so a new avatar
  // or name shows straight away. If the window can't open (a popup blocker),
  // the page goes there instead.
  function openAccount() {
    const url = Id.me.accountUrl + '?popup=1';
    const w = window.open(url, 'arksid', 'popup,width=560,height=820');
    if (!w) { location.href = Id.me.accountUrl; return; }
    const watch = setInterval(() => {
      if (!w.closed) return;
      clearInterval(watch);
      fetch('/api/arksid/me?fresh=1', { cache: 'no-store' }).catch(() => null).then(() => location.reload());
    }, 500);
  }
  // What unlocked the adult levels in this tab goes with the sign-in, and so
  // does the seat this tab was holding in a game room, so the next person to
  // use it starts with the levels locked and isn't put back in someone else's
  // seat. (The server stops taking the pass too; this keeps the pages from
  // showing the levels as open.)
  function forgetAdultUnlocks({ seats = true } = {}) {
    const which = seats ? /\.(adult|adultOk|adultPin|pin|room)$/ : /\.(adult|adultOk|adultPin|pin)$/;
    try {
      for (const key of Object.keys(sessionStorage)) {
        if (which.test(key)) sessionStorage.removeItem(key);
      }
    } catch { /* storage is off */ }
  }
  // A tab can still be holding an unlock after its sign-in ended somewhere else
  // (another tab signed out, say), and the games read it as they start. So once
  // the page knows who's signed in, an unlock that's no good anymore is
  // forgotten and the page loads once more, clean, with the levels locked.
  async function dropDeadUnlocks(me) {
    if (onTv || Id.leaving) return;
    let held = [];
    try { held = Object.keys(sessionStorage).filter(k => /\.(adult|adultOk|adultPin|pin)$/.test(k) && sessionStorage.getItem(k)); } catch { return; }
    if (!held.length) return;
    let dead = !me.signedIn;
    if (!dead) {
      const passes = [...new Set(held.map(k => sessionStorage.getItem(k)))].filter(v => /^ap\./.test(v));
      for (const pass of passes) {
        try {
          const res = await fetch('/api/adult-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: pass }) });
          if (res.ok && (await res.json()).ok === false) { dead = true; break; }
        } catch { /* offline: leave things as they are */ }
      }
    }
    if (!dead) return;
    // With nobody signed in, the seat this tab held goes too; a signed-in person keeps theirs.
    forgetAdultUnlocks({ seats: !me.signedIn });
    location.reload();
  }
  // A page can stay open after its sign-in ended (another tab signed out, someone else signed in, or it ran out). It
  // still shows that person's name, but its scores don't count for them anymore. So it asks when someone comes back to
  // it, and every two minutes while it's on the screen, and says so in a line under the top bar. The line waits while a
  // game is going or a window is open, and nothing else on the page changes by itself.
  const ASK_EVERY = 2 * 60 * 1000, ASK_GAP = 5000;
  // What the line says, for the card at the end of a game (end-window.js), which has it too: someone who only presses
  // Play again never gets to the menu where the line shows. '' while all is well.
  let ended = '', askSignIn = () => {};
  const setEnded = text => { if (text === ended) return; ended = text; window.dispatchEvent(new CustomEvent('arcade:signin')); };
  function watchSignIn(mine) {
    let askedAt = Date.now(), asking = false, told = '';
    async function ask() {
      if (asking || Id.leaving || document.hidden || Date.now() - askedAt < ASK_GAP) return;
      asking = true; askedAt = Date.now();
      try {
        const quick = await fetch('/api/arksid/still?as=' + encodeURIComponent(mine.id), { cache: 'no-store' });
        const still = quick.ok ? await quick.json() : null;
        if (!still || still.on !== true) return;
        if (still.same === true) { told = ''; setEnded(''); hideLine(); return; }
        // The glance can be behind. This answer decides, and neither counts as anyone using the arcade.
        const res = await fetch('/api/arksid/now', { cache: 'no-store' });
        const answer = res.ok ? await res.json() : null;
        if (!answer || answer.on !== true || answer.who === undefined || Id.leaving) return;
        const now = answer.who;
        if (now && now.id === mine.id) { told = ''; setEnded(''); hideLine(); return; }
        const news = now ? now.id : 'nobody';
        if (told === news) return;
        told = news;
        const says = now ? `${now.name} is signed in on this device now, so scores here won't count for ${mine.name}.`
          : `You're signed out, so your scores won't count for ${mine.name}.`;
        setEnded(says);
        showLine(now, says);
      } catch { /* offline: ask again later */ } finally { asking = false; }
    }
    askSignIn = ask;
    document.addEventListener('visibilitychange', ask);
    window.addEventListener('focus', ask);
    // Another tab signed out, or someone else signed in there.
    window.addEventListener('storage', e => { if (e.key === KEY && (get() || {}).id !== mine.id) { askedAt = 0; setTimeout(ask, 300); } });
    setInterval(ask, ASK_EVERY);
  }
  let line = null, lineTimer = null, shownAt = 0;
  const hideLine = () => { clearInterval(lineTimer); if (line) { line.remove(); line = null; } };
  const WINDOWS = '[role="dialog"], [aria-modal="true"], .overlay, .modal, .ah-menu.open';
  const onScreen = el => el.getClientRects().length > 0 && (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : getComputedStyle(el).visibility !== 'hidden');
  const inTheWay = () => (!!window.ArcadeBack && (ArcadeBack.inside || ArcadeBack.wouldLose)) || [...document.querySelectorAll(WINDOWS)].some(onScreen);
  // Shows the line when nothing's in the way, right under the top bar (which can move, like when a phone is turned).
  function placeLine() {
    if (!line) return;
    const wait = inTheWay();
    if (!wait) {
      // (On a phone held sideways a game's header can have no box of its own, only the bar in it.)
      const under = Math.max(0, ...[...document.querySelectorAll('header, .ah-bar')].map(b => b.getBoundingClientRect().bottom));
      line.style.top = Math.round(under + 8) + 'px';
      if (line.style.display === 'none') shownAt = performance.now();
    }
    line.style.display = wait ? 'none' : 'flex';
  }
  function showLine(now, says) {
    hideLine();
    line = document.createElement('div');
    line.className = 'signin-line';
    line.setAttribute('role', 'status');
    line.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);z-index:45;box-sizing:border-box;width:min(440px,calc(100vw - 24px));display:none;align-items:center;gap:10px;padding:10px 8px 10px 14px;border-radius:14px;border:1px solid #ffd23f;background:#1c1033;color:#fff;font:600 15px/1.35 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.5)';
    // It can come up where a tap was about to land, so for half a second taps on it don't count.
    line.addEventListener('click', e => { if (e.detail > 0 && performance.now() - shownAt < 500) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    const text = document.createElement('span');
    text.style.cssText = 'flex:1;min-width:0;overflow-wrap:anywhere';
    text.textContent = says;
    const btn = (label, css) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.style.cssText = 'min-height:44px;border-radius:10px;font:inherit;cursor:pointer;' + css; return b; };
    const go = btn(now ? `Play as ${now.name}` : 'Sign in', 'max-width:40%;padding:6px 12px;border:0;background:#ffd23f;color:#1c1033;font-weight:800;overflow-wrap:anywhere');
    const shut = btn('✕', 'min-width:44px;padding:0;border:0;background:transparent;color:inherit');
    shut.setAttribute('aria-label', 'Close');
    shut.onclick = hideLine;
    go.onclick = async () => {
      // A game that would be lost asks first.
      if (window.ArcadeBack && ArcadeBack.leave && !(await ArcadeBack.leave())) return;
      Id.leaving = true;
      if (now) location.reload(); else location.href = '/auth/signin?return=' + here();
    };
    line.append(text, go, shut);
    document.body.appendChild(line);
    placeLine();
    lineTimer = setInterval(placeLine, 400);
  }

  async function signOut() {
    let next = '/';
    Id.leaving = true;
    // Noted first, so leaving the page before the answer comes back still counts.
    try { localStorage.setItem('arksid.signedOut', '1'); } catch { /* no storage */ }
    try { next = (await (await fetch('/auth/signout', { method: 'POST' })).json()).next || '/'; } catch { /* go home */ }
    // The sign-in service stays signed in after this (contract v19), so it can't be relied on to
    // drop this device's notifications. The browser cuts its own subscription off, whatever it says.
    try {
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      const sub = reg && reg.pushManager && await reg.pushManager.getSubscription();
      if (sub) await sub.unsubscribe();
    } catch { /* no notifications here */ }
    forgetAdultUnlocks();
    set(null);
    location.href = next;
  }

  async function api(path, body) {
    const res = await fetch(API + path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  }

  // A small avatar element.
  function avatarEl(id, size = 36) {
    const el = document.createElement('span');
    el.style.cssText = `display:inline-block;width:${size}px;height:${size}px;border-radius:50%;overflow:hidden;flex:none;vertical-align:middle`;
    Avatars.put(el, id || Avatars.DEFAULT);
    return el;
  }

  // ---- the picker ---------------------------------------------------------------------
  let root = null;
  const CSS = `
    .apf{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:14px;background:rgba(16,6,32,.85);backdrop-filter:blur(3px);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f5eaff}
    .apf-card{width:100%;max-width:440px;max-height:92vh;overflow-y:auto;background:#22103f;border:1px solid #3d2a63;border-radius:18px;padding:18px}
    .apf h2{margin:0 0 4px;font-size:20px;text-align:center}.apf p{margin:4px 0 12px;font-size:13px;color:#c9a8dd;text-align:center;line-height:1.45}
    .apf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:10px;margin:10px 0}
    .apf-tile{display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px 6px;border-radius:14px;border:2px solid transparent;background:#2c1350;color:inherit;cursor:pointer;font:inherit;font-size:13px;font-weight:700}
    .apf-tile:hover,.apf-tile.on{border-color:#ffc72c}
    .apf-row{display:flex;gap:8px;margin-top:10px}.apf-row>*{flex:1}
    .apf-notify{position:relative;width:100%;box-sizing:border-box;margin-top:10px;display:flex;align-items:center;gap:12px;padding:11px 12px;border-radius:10px;border:1px solid #3d2a63;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
    .apf-notify[disabled]{cursor:default}
    .apf-notify .t{flex:1;min-width:0}.apf-notify b{display:block;font-size:15px}.apf-notify small{display:block;font-size:12.5px;color:#c9a8dd;line-height:1.35}.apf-notify small:empty{display:none}
    .apf-notify.on{border-color:color-mix(in srgb,#00ffc2 55%,#3d2a63)}
    .apf-sw{flex:none;width:46px;height:26px;border-radius:999px;background:#3d2a63;position:relative;transition:background .2s}
    .apf-sw::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#c9a8dd;transition:left .2s,background .2s}
    .apf-notify.on .apf-sw{background:color-mix(in srgb,#00ffc2 70%,#22103f)}.apf-notify.on .apf-sw::after{left:23px;background:#fff}
    .apf-notify .apf-dot{position:absolute;top:-4px;right:-4px;width:12px;height:12px;border-radius:50%;background:#ff2ec4;box-shadow:0 0 8px #ff2ec4}
    .apf-steps{margin:0 0 12px;padding-left:20px;font-size:14px;display:grid;gap:6px;text-align:left}.apf-steps b{color:#00ffc2}
    .apf .apf-btn{padding:11px;border-radius:10px;border:1px solid #3d2a63;background:transparent;color:inherit;font:inherit;font-weight:700;cursor:pointer;text-align:center;text-decoration:none}
    .apf button.apf-main{background:#ffc72c;color:#1a0f05;border-color:#ffc72c}
    .apf input{width:100%;box-sizing:border-box;padding:11px;border-radius:10px;border:1px solid #3d2a63;background:#0a0416;color:#fff;font:inherit;font-size:15px;margin:6px 0}
    .apf-msg{min-height:18px;color:#ff7a7a;font-size:13px;text-align:center;margin:6px 0}
    .apf-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}.apf-tabs button{padding:5px 10px;border-radius:999px;border:1px solid #3d2a63;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer}
    .apf-tabs button.on{border-color:#ffc72c;color:#ffc72c}
    .apf-fbl{display:grid;gap:8px;margin:8px 0}
    .apf-fb{display:grid;gap:4px;text-align:left;padding:10px 12px;border-radius:12px;border:1px solid #3d2a63;background:#2c1350;color:inherit;font:inherit;font-size:14px;cursor:pointer;white-space:pre-wrap;overflow-wrap:anywhere}
    .apf-fb .apf-sub{text-align:left;margin:0}
    .apf-fbtext{padding:10px 12px;border-radius:12px;background:#2c1350;white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px}
    .apf-rep{padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.04);border-left:3px solid #ff2ec4;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px}
    .apf-rep.admin{border-left-color:#00ffc2}
    .apf-ta{width:100%;box-sizing:border-box;padding:10px;border-radius:10px;border:1px solid #3d2a63;background:#0a0416;color:#fff;font:inherit;font-size:15px;margin-top:6px}
    .apf-av{display:grid;grid-template-columns:repeat(auto-fill,minmax(52px,1fr));gap:8px;margin:6px 0 10px}
    .apf-av button{padding:3px;border-radius:50%;border:3px solid transparent;background:none;cursor:pointer;aspect-ratio:1}.apf-av button.on{border-color:#ffc72c}
    .apf label{display:block;font-size:12px;color:#c9a8dd;margin-top:8px}
    .apf label.apf-pick{display:flex;align-items:center;gap:8px;font-size:14px;color:#f5eaff;margin-top:6px}
    .apf label.apf-pick input[type=radio]{width:auto;margin:0}.apf label.apf-pick input[data-ini]{width:70px;margin:0;text-transform:uppercase;letter-spacing:.2em;text-align:center}.apf-sub{font-size:12px;color:#9483ae;text-align:center;margin-top:10px}
  `;

  function ensure() {
    if (root) return;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    root = document.createElement('div');
    root.className = 'apf';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.innerHTML = '<div class="apf-card"></div>';
    // Tapping outside the card closes it, but only once someone is playing.
    root.addEventListener('click', e => { if (e.target === root && canClose()) close(); });
    // Keys typed in the card stay in the card, so a game's own keys (arrows,
    // space, Enter) don't play it behind the card.
    for (const type of ['keydown', 'keyup', 'keypress']) root.addEventListener(type, e => e.stopPropagation());
    document.body.appendChild(root);
  }
  const card = () => root.querySelector('.apf-card');
  // Nobody picked yet (no profile, no guest, not signed in): the card stays
  // until they pick, so nobody plays as no one (found by the maintainer,
  // 2026-11-01: Close let them straight into the arcade).
  const canClose = () => !!get();
  const closeRow = () => (canClose() ? '<div class="apf-row"><button class="apf-btn" data-close>Close</button></div>' : '');
  const wireClose = c => { const b = c.querySelector('[data-close]'); if (b) b.onclick = () => close(get()); };
  let resolveOpen = null;

  // While the card is open, the page behind it is out of reach: everything
  // else is marked inert (no clicks, no keyboard focus, hidden from screen
  // readers), Tab cycles inside the card, and when it closes, focus goes back
  // to whatever had it before. Without this, Tab and Enter could start a game
  // behind the card (found in review, 2026-11-01).
  let isOpen = false, returnFocus = null, inerted = [];
  const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';
  const focusables = () => [...root.querySelectorAll(FOCUSABLE)].filter(el => !el.hidden && el.offsetParent !== null);
  function shutOutPage() {
    for (const el of document.body.children) {
      if (el === root || el.inert || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
      el.inert = true;
      inerted.push(el);
    }
  }
  function letPageBack() {
    for (const el of inerted) el.inert = false;
    inerted = [];
  }
  function focusCard() {
    if (!isOpen || root.contains(document.activeElement)) return;
    const first = focusables()[0];
    if (first) first.focus(); else { card().tabIndex = -1; card().focus(); }
  }
  function trapKeys(e) {
    if (!isOpen) return;
    // Escape never closes it: someone has to pick who's playing first.
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return; }
    if (e.key !== 'Tab') return;
    const list = focusables();
    if (!list.length) { e.preventDefault(); return; }
    const i = list.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); list[list.length - 1].focus(); }
    else if (!e.shiftKey && (i === -1 || i === list.length - 1)) { e.preventDefault(); list[0].focus(); }
  }
  document.addEventListener('keydown', trapKeys, true);
  // Anything that still grabs focus outside the card (something added to the
  // page after it opened) sends it straight back.
  document.addEventListener('focusin', e => { if (isOpen && !root.contains(e.target)) focusCard(); }, true);
  // The card's contents change from screen to screen; keep focus in it.
  let watching = null;

  function close(result = null) {
    if (root) { root.style.display = 'none'; root.classList.remove('open'); }
    if (isOpen) {
      isOpen = false;
      letPageBack();
      if (watching) { watching.disconnect(); watching = null; }
      const back = returnFocus;
      returnFocus = null;
      if (back && back.isConnected && typeof back.focus === 'function') back.focus();
    }
    if (resolveOpen) { resolveOpen(result); resolveOpen = null; }
  }

  // Opens the picker. Resolves with the chosen profile, or null.
  function open() {
    ensure();
    if (!isOpen) {
      returnFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
      isOpen = true;
      shutOutPage();
      watching = new MutationObserver(() => { shutOutPage(); requestAnimationFrame(focusCard); });
      watching.observe(document.body, { childList: true });
      new MutationObserver((list, obs) => { if (!isOpen) return obs.disconnect(); requestAnimationFrame(focusCard); })
        .observe(card(), { childList: true });
    }
    root.style.display = 'flex';
    root.classList.add('open');   // pages can tell the card is showing (it stays in the page when closed)
    showList();
    requestAnimationFrame(focusCard);
    return new Promise(r => { resolveOpen = r; });
  }

  // The same check on every page (2026-11-01): if nobody is playing yet (no
  // profile, no guest), ask before anything can be used. The home page always
  // asks; a game page asks when this arcade signs in through ARKS ID, so
  // opening a game's address directly or from a bookmark doesn't skip it.
  // It waits until ARKS ID has said who's signed in, so someone just back from
  // signing in isn't asked again.
  function askIfNobody({ always = false, delay = 0 } = {}) {
    return Id.ready.then(() => {
      if (Id.leaving || Id.tv || get() || (!always && !Id.on)) return;
      setTimeout(() => { if (!get() && !Id.leaving) open(); }, delay);
    });
  }

  async function showList() {
    await Id.ready;
    if (Id.on) return showArksId();
    // Without ARKS ID there are no profiles to pick: straight to the guest card.
    showGuest();
  }

  // "Who's playing?" when this arcade signs in through ARKS ID.
  function showArksId() {
    const c = card(), me = Id.me, cur = get();
    if (me.signedIn && cur && cur.arksid) {
      c.innerHTML = '<h2>Who&#39;s playing?</h2><div class="apf-grid"></div><p data-who></p>' +
        '<div class="apf-row"><a class="apf-btn" data-account>⚙️ Change my avatar</a><button class="apf-btn" data-out>Sign out</button></div>' +
        '<div class="apf-row"><button class="apf-btn" data-myfb>📬 My feedback</button>' + (window.ArcadeRemoval ? '<button class="apf-btn" data-removed>🚪 Players you removed</button>' : '') + '</div>' +
        '<div data-notify></div>' +
        closeRow();
      const tile = document.createElement('div');
      tile.className = 'apf-tile on';
      tile.style.gridColumn = '1/-1';
      tile.appendChild(avatarEl(cur.avatar, 56));
      const n = document.createElement('span');
      n.textContent = cur.name;
      tile.appendChild(n);
      c.querySelector('.apf-grid').appendChild(tile);
      c.querySelector('[data-who]').textContent = `You're signed in with ARKS ID as ${cur.name}. Your name, your avatar and how you show on the high-score boards are set on your ARKS ID account page.`;
      c.querySelector('[data-account]').href = me.accountUrl;
      c.querySelector('[data-account]').onclick = e => { e.preventDefault(); openAccount(); };
      c.querySelector('[data-out]').onclick = signOut;
      c.querySelector('[data-myfb]').onclick = () => showMyFeedback('open');
      if (c.querySelector('[data-removed]')) c.querySelector('[data-removed]').onclick = () => { close(get()); ArcadeRemoval.hosted(); };
      notifySwitch(c.querySelector('[data-notify]'));
      wireClose(c);
      return;
    }
    const guest = me.guestAllowed;
    c.innerHTML = '<h2>Who&#39;s playing?</h2><p data-lead></p><div class="apf-msg"></div>' +
      '<div class="apf-row"><button class="apf-btn apf-main" data-in>Sign in with ARKS ID</button></div>' +
      (guest ? '<div class="apf-row"><button class="apf-btn" data-guest>👤 Play as a guest</button><button class="apf-btn" data-join>✨ Make an account</button></div>' : '') +
      closeRow();
    c.querySelector('[data-lead]').textContent = guest
      ? 'Sign in with your ARKS ID to keep your scores, or play as a guest. If you don\'t have an account, consider creating one.'
      : 'Sign in with your ARKS ID to play. This device belongs to an ARKS ID account, playing as a guest is turned off here.';
    c.querySelector('[data-in]').onclick = () => { location.href = '/auth/signin?return=' + here(); };
    if (guest) {
      c.querySelector('[data-guest]').onclick = showGuest;
      // A guest who already picked a name and avatar keeps them.
      c.querySelector('[data-join]').onclick = () => makeAccount(cur && cur.guest ? cur : {}, c);
    }
    wireClose(c);
  }

  // ---- Notifications on this device (2026-11-13) ----
  // One switch for every game, for whoever is signed in, on this device
  // (push-optin.js does the work; it's loaded the first time it's needed). A
  // pink dot sits on it until it has been turned on or off once on this device.
  const NUDGE_KEY = 'arcade.notifySeen';
  const CHECK_KEY = 'arcade.notifyChecked';
  const remember = (k) => { try { localStorage.setItem(k, '1'); } catch { /* storage off */ } };
  const remembered = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return true; } };
  let pushLoad = null;
  const loadPush = () => pushLoad || (pushLoad = window.ArcadePush ? Promise.resolve(window.ArcadePush) : new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'push-optin.js';
    s.onload = () => resolve(window.ArcadePush);
    s.onerror = () => { pushLoad = null; reject(new Error('push-optin.js')); };
    document.head.appendChild(s);
  }));
  async function notifySwitch(box) {
    if (!box) return;
    let P, st;
    try { P = await loadPush(); st = await P.status(); } catch { return; }
    if (!box.isConnected || st.state === 'none') return;
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'apf-notify';
    row.innerHTML = '<span class="t"><b>🔔 Notifications</b><small></small></span><span class="apf-sw" aria-hidden="true"></span>';
    const small = row.querySelector('small');
    const msg = document.createElement('div');
    msg.className = 'apf-msg';
    msg.setAttribute('aria-live', 'polite');
    box.replaceChildren(row, msg);
    const paint = () => {
      const on = st.state === 'on';
      row.classList.toggle('on', on);
      row.setAttribute('role', 'switch');
      row.setAttribute('aria-checked', String(on));
      row.disabled = st.state === 'tip' || st.state === 'blocked';
      row.querySelector('.apf-sw').style.display = row.disabled ? 'none' : '';
      // On or off, nothing is written under the title: the switch speaks for itself.
      small.textContent = on ? ''
        : P.help(st.state, 'card');
      const dot = row.querySelector('.apf-dot');
      if (!remembered(NUDGE_KEY) && !row.disabled) { if (!dot) row.insertAdjacentHTML('beforeend', '<span class="apf-dot" aria-hidden="true"></span>'); }
      else if (dot) dot.remove();
    };
    paint();
    row.onclick = async () => {
      if (row.disabled) return;
      msg.textContent = '';
      row.disabled = true;
      try {
        if (st.state === 'on') {
          await P.turnOff(st.sub);
          st = { state: 'off', wanted: st.wanted };
        } else {
          // The phone asks "Allow notifications?" here.
          const sub = await P.turnOn(st.wanted);
          st = { state: 'on', sub, wanted: st.wanted };
          if (firstTime()) { paint(); row.disabled = false; return showChromeCheck(); }
        }
        remember(NUDGE_KEY);
      } catch (e) {
        if (e && e.blocked) { st = { state: 'blocked' }; remember(NUDGE_KEY); } else msg.textContent = e.message;
      }
      row.disabled = false;
      paint();
    };
  }
  // (Only an Android device has the extra step.)
  const firstTime = () => { const first = !remembered(CHECK_KEY); remember(CHECK_KEY); remember(NUDGE_KEY); return first && window.ArcadePush.android(); };
  // They were turned on somewhere else on the page (the bell's list, arcade-bell.js).
  function notifyTurnedOn() {
    if (!firstTime()) return;
    open();
    Id.ready.then(() => showChromeCheck(() => close(get())));   // (in place of the card open() has just drawn)
  }
  // Shown once, right after notifications are first turned on on this device.
  function showChromeCheck(then = showArksId) {
    const c = card();
    c.innerHTML = '<h2>One more step in Chrome</h2><p>So notifications pop up on your screen and buzz:</p>' +
      '<ol class="apf-steps"><li>Open your phone\'s <b>Settings</b>, then <b>Apps</b>, then <b>Chrome</b>, then <b>Notifications</b>.</li>' +
      '<li>Tap the Arcade\'s address, then turn on <b>Pop on screen</b>, <b>Sound</b> and <b>Vibrate</b>.</li></ol>' +
      '<div class="apf-row"><button class="apf-btn apf-main" data-ok>Got it</button></div>';
    c.querySelector('[data-ok]').onclick = () => then();
  }

  // ---- My feedback (2026-11-01) ----
  // What this profile sent with the bug, as threads with the admin: how far
  // along each one is, the replies, and fixing or deleting your own copy.
  // The profile's token goes in the body, never in an address.
  const FB_STATUS = { new: '🆕 New', pending: '👀 Seen', 'in-progress': '🔧 Pending', completed: '✅ Fixed', canceled: '🚫 Won\'t fix' };
  const mineCall = (path, body = {}) => fetch('/api/comm/mine' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: token(), ...body }) }).then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'That didn\'t work.'); return d; });
  async function showMyFeedback(view) {
    const c = card();
    c.innerHTML = '<h2>My feedback</h2><p>What you sent with the little bug, and how far along it is. Fixed ones move to the Archive.</p>' +
      '<div class="apf-tabs"><button data-v="open">Open</button><button data-v="archive">Archive</button></div><div class="apf-msg"></div><div class="apf-fbl"></div>' +
      '<div class="apf-row"><button class="apf-btn" data-back>Back</button></div>';
    c.querySelectorAll('[data-v]').forEach(b => { b.classList.toggle('on', b.dataset.v === view); b.onclick = () => showMyFeedback(b.dataset.v); });
    c.querySelector('[data-back]').onclick = showList;
    const list = c.querySelector('.apf-fbl');
    try {
      const { items } = await mineCall('', { view });
      if (!items.length) list.innerHTML = '<div class="apf-sub">' + (view === 'archive' ? 'Nothing is fixed yet.' : 'You don\'t have any open feedback. Tap the little bug in the corner to send some.') + '</div>';
      for (const f of items) {
        const b = document.createElement('button');
        b.className = 'apf-fb';
        const top = document.createElement('span'); top.className = 'apf-sub'; top.textContent = `${FB_STATUS[f.status] || f.status} · #${f.id}${f.replyCount ? ` · ${f.replyCount} ${f.replyCount === 1 ? 'reply' : 'replies'}` : ''}`;
        const tx = document.createElement('span'); tx.textContent = f.message;
        b.append(top, tx);
        b.onclick = () => showMyThread(f.id, view);
        list.appendChild(b);
      }
    } catch (e) { c.querySelector('.apf-msg').textContent = e.message; }
  }
  async function showMyThread(id, view) {
    const c = card();
    c.innerHTML = '<h2>Feedback #' + id + '</h2><p data-status></p><div class="apf-fbtext"></div><div class="apf-fbl" data-reps></div>' +
      '<textarea class="apf-ta" maxlength="5000" rows="3" placeholder="Reply to the admin"></textarea><div class="apf-msg"></div>' +
      '<div class="apf-row"><button class="apf-btn apf-main" data-send>Send reply</button></div>' +
      '<div class="apf-row"><button class="apf-btn" data-edit>✏️ Edit what I wrote</button><button class="apf-btn" data-del>🗑️ Delete my copy</button></div>' +
      '<div class="apf-row"><button class="apf-btn" data-back>Back</button></div>';
    c.querySelector('[data-back]').onclick = () => showMyFeedback(view);
    const msg = c.querySelector('.apf-msg'), ta = c.querySelector('.apf-ta');
    let t;
    try { t = (await mineCall('/' + id)).thread; } catch (e) { msg.textContent = e.message; return; }
    c.querySelector('[data-status]').textContent = FB_STATUS[t.status] || t.status;
    c.querySelector('.apf-fbtext').textContent = t.message;
    const reps = c.querySelector('[data-reps]');
    if (!t.replies.length) reps.innerHTML = '<div class="apf-sub">No replies yet.</div>';
    for (const r of t.replies) {
      const d = document.createElement('div'); d.className = 'apf-rep' + (r.fromAdmin ? ' admin' : '');
      d.textContent = `${r.fromAdmin ? 'Admin' : 'You'}: ${r.body}`;
      reps.appendChild(d);
    }
    c.querySelector('[data-send]').onclick = async () => {
      if (!ta.value.trim()) return (msg.textContent = 'Write your reply first.');
      try { await mineCall(`/${id}/reply`, { body: ta.value }); showMyThread(id, view); } catch (e) { msg.textContent = e.message; }
    };
    const edit = c.querySelector('[data-edit]');
    if (['completed', 'canceled'].includes(t.status)) edit.remove();
    else edit.onclick = async () => {
      if (edit.dataset.on !== '1') { edit.dataset.on = '1'; ta.value = t.message; ta.placeholder = 'What you wrote'; edit.textContent = '💾 Save what I wrote'; c.querySelector('[data-send]').hidden = true; return; }
      try { await mineCall(`/${id}/edit`, { message: ta.value }); showMyThread(id, view); } catch (e) { msg.textContent = e.message; }
    };
    const del = c.querySelector('[data-del]');
    del.onclick = async () => {
      if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = 'Tap again to delete it for you'; return; }
      try { await mineCall(`/${id}/delete`); showMyFeedback(view); } catch (e) { msg.textContent = e.message; }
    };
  }

  // To ARKS ID's Create an account form, with this guest's name and avatar
  // already filled in (the arcade's server hands them over).
  async function makeAccount(g, c) {
    const msg = c.querySelector('.apf-msg');
    if (msg) msg.textContent = '';
    try {
      const res = await fetch('/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: g.name || '', avatar: g.avatar || '', return: location.pathname + location.search + location.hash }) });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error);
      location.href = data.url;
    } catch (e) {
      if (msg) msg.textContent = (e && e.message) || 'The sign-up page didn\'t open. Try again in a moment.';
    }
  }

  function showGuest() {
    const c = card();
    const was = get();
    const chosen = { value: was && was.guest && was.avatar ? was.avatar : 'emoji:👾' };
    // With ARKS ID, Back goes to the sign-in card. Without it there's no card
    // before this one, so Back just closes it, once someone is playing (nobody
    // plays as no one).
    const back = Id.on || canClose() ? '<button class="apf-btn" data-back>Back</button>' : '';
    c.innerHTML = '<h2>Playing as a guest</h2><p>Type a name, or leave it blank to be "Guest" with a number. Then pick an avatar for fun.</p><input maxlength="16" placeholder="Your name (optional)"><label>Avatar</label><div data-av></div><div class="apf-msg"></div>' +
      '<div class="apf-row">' + back + '<button class="apf-btn apf-main" data-ok>Play</button></div>' +
      (Id.on ? '<p class="apf-sub" data-join-note></p><div class="apf-row"><button class="apf-btn" data-join>✨ Make an account with these</button></div>' : '') +
      // A guest who hosts can remove players too, so their list is here.
      (window.ArcadeRemoval && was && was.guest ? '<div class="apf-row"><button class="apf-btn" data-removed>🚪 Players you removed</button></div>' : '');
    if (c.querySelector('[data-removed]')) c.querySelector('[data-removed]').onclick = () => { close(get()); ArcadeRemoval.hosted(); };
    const input = c.querySelector('input');
    if (was && was.guest && !/^Guest\b/.test(was.name)) input.value = was.name;
    avatarPicker(c.querySelector('[data-av]'), chosen);
    if (Id.on) {
      c.querySelector('[data-join-note]').textContent = 'With an ARKS ID account your scores count and follow you to the other family apps. Your name and avatar come along to the sign-up page.';
      c.querySelector('[data-join]').onclick = () => makeAccount({ name: input.value.trim(), avatar: chosen.value }, c);
    }
    const go = async () => {
      let n = input.value.trim().replace(/\s+/g, ' ').slice(0, 16);
      if (!n) { try { n = (await api('/guest', {})).name; } catch { n = 'Guest'; } }
      const g = { guest: true, name: n, avatar: chosen.value };
      set(g);
      close(g);
    };
    c.querySelector('[data-ok]').onclick = go;
    input.onkeydown = e => { if (e.key === 'Enter') go(); };
    if (c.querySelector('[data-back]')) c.querySelector('[data-back]').onclick = Id.on ? showList : () => close(get());
    setTimeout(() => input.focus(), 30);
  }

  // The guest card's avatar picker.
  function avatarPicker(box, chosenRef) {
    box.innerHTML = '<div class="apf-tabs"></div><div class="apf-av"></div>';
    const tabs = box.querySelector('.apf-tabs');
    const grid = box.querySelector('.apf-av');
    const showSet = set => {
      for (const t of tabs.children) t.classList.toggle('on', t.dataset.id === set.id);
      grid.innerHTML = '';
      for (const item of set.items) {
        const b = document.createElement('button');
        b.type = 'button';
        b.title = item.name;
        b.className = item.id === chosenRef.value ? 'on' : '';
        Avatars.put(b, item.id);
        b.onclick = () => { chosenRef.value = item.id; for (const x of grid.children) x.classList.remove('on'); b.classList.add('on'); };
        grid.appendChild(b);
      }
    };
    for (const set of Avatars.SETS) {
      const t = document.createElement('button');
      t.type = 'button';
      t.dataset.id = set.id;
      t.textContent = set.label;
      t.onclick = () => showSet(set);
      tabs.appendChild(t);
    }
    const start = Avatars.SETS.find(s => s.items.some(i => i.id === chosenRef.value)) || Avatars.SETS[0];
    showSet(start);
  }

  // Fill the usual name boxes on a game page with the player's name.
  function fillNames(ids = ['hostName', 'joinName', 'nameInput']) {
    const n = name();
    if (!n) return;
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el && !el.value) el.value = n;
    }
  }
  document.addEventListener('DOMContentLoaded', () => fillNames());

  // A guest's hidden id, made up once and kept in this browser. Daily boards keep one row
  // per guest by name plus this, so two guests who both call themselves Sam get a row each.
  // Nobody sees it. A private window or cleared storage makes a new one.
  // getRandomValues, not randomUUID: randomUUID only exists on https and localhost, so
  // an arcade opened by its plain-http address would make a new guest on every reload.
  let memGuestId = null;
  const newGuestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  function guestId() {
    try {
      let id = localStorage.getItem('arcade.guestId');
      if (!/^[A-Za-z0-9]{16,40}$/.test(id || '')) {
        id = memGuestId || newGuestId();
        localStorage.setItem('arcade.guestId', id);
      }
      return id;
    } catch {
      // Storage is blocked: keep one for as long as the page is open.
      if (!memGuestId) memGuestId = newGuestId();
      return memGuestId;
    }
  }

  return { get, set, name, token, initials, guestId, onChange, open, askIfNobody, avatarEl, fillNames, openAccount, notifyTurnedOn, arksId: () => Id, signInEnded: () => ended, askSignIn: () => askSignIn() };
})();
