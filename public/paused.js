'use strict';

// A paused game: the one game you were in the middle of, frozen where it stopped.
//
// A game hands its frozen self to keep() whenever it stops (Back, the page closing,
// its own pause), asks find() for it when its page opens, and calls take() the moment
// it's picked up again, so the same moment is never played twice. There is one per
// person per game.
//
// Where it's kept: on this device, under whoever was playing (a profile, or a guest by
// name), so someone else on the same device isn't handed it. For someone signed in it's
// also kept with their profile on the arcade, so it can be picked up on another device
// (arcade/paused.js). A guest's stays on the device, for 30 days: after that it's cleared away the next
// time any game looks for a paused one (the maintainer, 2026-12-07).
//
// When two devices each have a game paused, the newest opens and the arcade sets the other aside: it opens once
// the newest is picked up or ended, so nothing is erased without asking.
//
// Each frozen copy gets a stamp. Picking a game up names the stamp: the first to ask
// gets it, and a second tab or another device is told it's gone.
//
//   const me = ArcadePaused.owner();                    // who is playing right now
//   const stamp = ArcadePaused.keep('sharks', frozen, 'Paused on stage 6 with 41,200 points', me);
//   const kept = await ArcadePaused.find('sharks');     // { state, detail, stamp } or null, for whoever is playing
//   const mine = await ArcadePaused.take('sharks', stamp, me);   // false: someone else picked it up
//   ArcadePaused.clear('sharks', me);                   // thrown away (a new game)
//   ArcadePaused.keep(..., me, { deviceOnly: true });   // while a take is still being answered
//   ArcadePaused.forget('sharks', me);                  // drops only this device's copy
//   const answer = await ArcadePaused.askNew();         // 'continue' | 'new' | 'cancel'
//
// A game's page mostly uses the three helpers at the bottom instead of those calls: keeper() (whose game it
// is, which copy is kept, picking it up once), buttons() (Continue and New game on the start screen) and
// count() (the 3, 2, 1 before a paused game moves again).

window.ArcadePaused = (() => {
  // (ArcadeProfile is a const of its own script, not a property of window; a page without it plays as a guest.)
  const profile = () => { try { return ArcadeProfile.get() || null; } catch { return null; } };
  const token = () => { try { return ArcadeProfile.token() || ''; } catch { return ''; } };
  const guestName = () => { try { return String(ArcadeProfile.name() || '').trim().toLowerCase().slice(0, 40); } catch { return ''; } };
  const owner = () => { const p = profile(); return p && p.id != null && token() ? `p${p.id}` : `g:${guestName()}`; };
  const keyFor = (game, who) => `paused.${game}.${who}`;
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
  const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: the arcade's copy still works */ } };
  // The stamps of the copies this page's game was kept as before (and of the kept copy it's showing), so the arcade
  // can tell this game frozen again from another one.
  const kept = new Map();
  const wasKept = k => kept.get(k) || [];
  const nowKept = (k, rec) => kept.set(k, [...new Set([rec.stamp, ...(rec.replaces || [])])].slice(0, 12));
  const url = game => `/api/paused/${encodeURIComponent(game)}`;
  const newStamp = () => {
    const a = new Uint8Array(12);
    try { crypto.getRandomValues(a); } catch { for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); }
    return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
  };
  // A guest's paused game waits 30 days on the device. Guests come and go under names nobody picks twice,
  // so every guest's old copy is cleared, not only the one for whoever is playing now.
  const GUEST_DAYS = 30;
  function sweepGuests(now = Date.now()) {
    try {
      const old = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!/^paused\.[^.]+\.g:/.test(k)) continue;
        const rec = read(k);
        if (!rec || !(now - rec.at < GUEST_DAYS * 864e5)) old.push(k);
      }
      for (const k of old) localStorage.removeItem(k);
    } catch { /* storage that can't be read has nothing to clear */ }
  }

  // Only someone signed in, keeping their own game, has a copy on the arcade.
  const online = who => (who === owner() && who[0] === 'p' ? token() : '');

  // Requests go one after another, so a keep and the take right after it arrive in that order.
  // (keepalive lets one finish while the page is on its way out.)
  let line = Promise.resolve(), waiting = 0;
  function inLine(fn) {
    const run = () => fn().finally(() => { waiting--; });
    waiting++;
    const p = waiting === 1 ? run() : line.then(run, run);
    line = p.catch(() => {});
    return p;
  }

  // older: the arcade already has a newer one, so this one waits behind it.
  function send(game, k, rec, t, older = false) {
    return inLine(() => fetch(url(game), {
      method: 'PUT', keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-Profile-Token': t },
      body: JSON.stringify({ state: rec.state, detail: rec.detail, stamp: rec.stamp, replaces: rec.replaces || [], ...(older ? { older: true } : {}) })
    }).then(r => {
      if (!r.ok) return;
      const now = read(k);
      if (now && now.stamp === rec.stamp) write(k, { ...now, sent: true });
    })).catch(() => { /* kept on this device; sent again the next time it's looked for */ });
  }

  // deviceOnly: kept on this device and not handed to the arcade yet (the game does that while it's still
  // waiting to hear whether the game it picked up was its to take).
  // older: a game from before the one the arcade has, which stays the one that opens.
  function keep(game, state, detail = '', who = owner(), { deviceOnly = false, older = false } = {}) {
    const k = keyFor(game, who), t = deviceOnly ? '' : online(who);
    const rec = { state, detail: String(detail), at: Date.now(), stamp: newStamp(), sent: false, replaces: older ? [] : wasKept(k) };
    nowKept(k, rec);
    write(k, rec);
    if (t) send(game, k, rec, t, older);
    return rec.stamp;
  }

  // Drops this device's copy and leaves the arcade's alone.
  function forget(game, who = owner()) { write(keyFor(game, who), null); }

  // The paused game of whoever is playing now, or null.
  async function find(game) {
    sweepGuests();
    const who = owner(), k = keyFor(game, who), t = online(who), here = read(k);
    const local = here && here.state && here.stamp ? here : null;
    if (!local && here) write(k, null);
    if (local) nowKept(k, local);
    if (!t) return local;
    try {
      const r = await inLine(() => fetch(url(game), { headers: { 'X-Profile-Token': t }, cache: 'no-store' }));
      if (!r.ok) return local;
      const { paused, gone } = await r.json();
      const theirs = paused && paused.state && paused.stamp ? { state: paused.state, detail: paused.detail || '', at: paused.at || 0, stamp: paused.stamp, sent: true } : null;
      const take = rec => { write(k, rec); if (rec) nowKept(k, rec); return rec; };
      if (!local) return theirs ? take(theirs) : null;
      // This device's copy was picked up or ended somewhere else.
      if (local.stamp === gone) return take(theirs);
      if (theirs && theirs.stamp === local.stamp) return take({ ...local, sent: true });
      // One this device froze and never got to hand over: the newer of the two opens, and the arcade keeps the other.
      if (!local.sent) {
        const older = !!theirs && theirs.at > local.at;
        send(game, k, local, t, older);
        if (!older) return local;
      }
      return take(theirs);
    } catch { return local; }
  }

  // Two tabs opened at the same moment can both still see the kept copy: a tab hears of another tab's change to
  // the device's storage a moment late. So a pickup also takes the browser's lock named after the copy's stamp
  // and holds it for as long as the page lives; only one tab can. True when this tab is the one.
  function only(stamp) {
    return new Promise(resolve => {
      try {
        if (!navigator.locks || !navigator.locks.request) { resolve(true); return; }
        navigator.locks.request(`arcade.paused.${stamp}`, { ifAvailable: true }, lock => {
          resolve(!!lock);
          return lock ? new Promise(() => {}) : undefined;
        }).catch(() => resolve(true));
      } catch { resolve(true); }
    });
  }

  // Picks a paused game up: true when it was still there to take. The copy goes either way.
  async function take(game, stamp, who = owner()) {
    const k = keyFor(game, who), local = read(k);
    // Another tab on this device got to it first.
    if (!local || local.stamp !== stamp) return false;
    nowKept(k, local);
    write(k, null);
    // (or is getting to it right now)
    if (!(await only(stamp))) return false;
    const t = online(who);
    if (!t) return true;
    try {
      const r = await inLine(() => fetch(`${url(game)}?stamp=${encodeURIComponent(stamp)}`, { method: 'DELETE', keepalive: true, headers: { 'X-Profile-Token': t } }));
      if (!r.ok) return true;
      const { had } = await r.json();
      // A copy the arcade never got (frozen with no connection) is still this device's to play.
      return had || !local.sent;
    } catch { return true; }
  }

  // Throws the paused game away, wherever it's kept: the one this page has, never one it hasn't shown.
  function clear(game, who = owner()) {
    const t = online(who), k = keyFor(game, who);
    const [stamp] = wasKept(k);
    write(k, null);
    if (t && stamp) inLine(() => fetch(`${url(game)}?stamp=${encodeURIComponent(stamp)}`, { method: 'DELETE', keepalive: true, headers: { 'X-Profile-Token': t } })).catch(() => { /* gone from this device at least */ });
  }

  // Before a new game takes a paused one's place. On a TV, the TV's own card, which has two answers.
  function askNew() {
    const text = 'You have a paused game. Starting a new game will erase it.';
    const labels = { continue: 'Continue paused game', new: 'Start a new game anyway', cancel: 'Cancel' };
    if (window.ArcadeTV && window.ArcadeTV.on) {
      return window.ArcadeTV.confirm(text, { yes: labels.new, no: labels.cancel }).then(ok => (ok ? 'new' : 'cancel'));
    }
    return new Promise(resolve => {
      const root = document.createElement('div');
      root.className = 'ab-confirm';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(5,4,10,.78);backdrop-filter:blur(3px)';
      const solid = 'display:block;width:100%;padding:12px;border:0;border-radius:10px;background:#00ffc2;color:#14082b;font-weight:800;font-size:15px;cursor:pointer';
      const outline = 'display:block;width:100%;margin-top:8px;padding:11px;border:1px solid #ff2ec4;border-radius:10px;background:transparent;color:#f5eaff;font-size:14px;font-weight:700;cursor:pointer';
      root.innerHTML = `
        <div style="width:100%;max-width:360px;background:#1e0e39;color:#f5eaff;border:2px solid #ff2ec4;border-radius:16px;padding:20px;box-shadow:0 0 30px rgba(255,46,196,.3);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;text-align:center">
          <h2 data-q style="margin:0 0 14px;font-size:18px;line-height:1.35"></h2>
          <button data-a="continue" style="${solid}"></button>
          <button data-a="new" style="${outline}"></button>
          <button data-a="cancel" style="${outline}"></button>
        </div>`;
      root.querySelector('[data-q]').textContent = text;
      // While the card is up, every key is the card's: none reaches the game under it (Enter on Cancel used to
      // continue the game behind the card). Enter and Space still press the card's own buttons.
      const key = e => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); done('cancel'); }
      };
      const before = document.activeElement;
      const done = answer => {
        root.remove(); document.removeEventListener('keydown', key, true); document.removeEventListener('keyup', quiet, true);
        // Cancel goes back to the button that opened the card.
        if (answer === 'cancel' && before && before.isConnected) { try { before.focus({ preventScroll: true }); } catch { /* not focusable anymore */ } }
        resolve(answer);
      };
      const quiet = e => e.stopPropagation();
      document.addEventListener('keyup', quiet, true);
      for (const b of root.querySelectorAll('[data-a]')) {
        b.textContent = labels[b.dataset.a];
        // The second click of a double click on whatever opened this card doesn't answer it.
        b.onclick = e => { if (e.detail > 1) return; done(b.dataset.a); };
      }
      root.addEventListener('click', e => { if (e.target === root) done('cancel'); });
      document.addEventListener('keydown', key, true);
      document.body.appendChild(root);
      root.querySelector('[data-a="continue"]').focus();
    });
  }

  // ---- for a game's page ------------------------------------------------------------------
  // keeper(game, page): the paused game of one page. The page says where it is and how to freeze and load
  // itself, and the keeper looks after whose game it is and which kept copy is its own.
  //   page.at()        'ready' (a fresh start screen) | 'held' (the start screen with a paused game waiting)
  //                    | 'paused' | 'live' | 'over'
  //   page.freeze()    the game as plain data;  page.line()  "Paused with 240 points"
  //   page.load(data)  loads a frozen game into the page; false when it can't be read
  //   page.hold()      shows the start screen with Continue and New game
  //   page.fresh()     a new start screen;  page.resume()  the page's own "continue"
  function keeper(game, page) {
    let mine = owner(), stamp = '', taking = false;
    const stopped = () => page.at() === 'paused' || page.at() === 'held';
    const api = {
      // A new game starts: it belongs to whoever is playing now.
      began() { mine = owner(); stamp = ''; },
      // (While a pickup is still being answered, the copy stays on this device: the arcade's row may be
      // someone else's newer game.)
      keep() { stamp = keep(game, page.freeze(), page.line(), mine, { deviceOnly: taking }); },
      // A game paused earlier by whoever is playing now, here or on another device, waits on the start screen.
      look() {
        const asked = owner();
        return find(game).then(kept => {
          if (!kept || page.at() !== 'ready' || owner() !== asked) return;
          if (!page.load(kept.state)) { clear(game, asked); return; }
          mine = asked; stamp = kept.stamp;
          page.hold();
        });
      },
      // The game is being picked up. False when it isn't this person's to continue (the page starts fresh).
      pickUp() {
        if (page.at() === 'held' && owner() !== mine) { page.fresh(); api.look(); return false; }
        if (!stamp) return true;
        const asked = stamp;
        stamp = ''; taking = true;
        take(game, asked, mine).then(ok => {
          taking = false;
          // It was this game's to take: a copy kept on the device meanwhile goes to the arcade now.
          if (ok) { if (stamp && stopped()) api.keep(); return; }
          // It was picked up in another tab or on another device first.
          if (stamp) { forget(game, mine); stamp = ''; }
          if (page.at() === 'over' || page.at() === 'ready') return;
          try { ArcadeKit.toast('This game was picked up somewhere else.', 3200); } catch { /* no toast on this page */ }
          page.fresh();
          api.look();
        });
        return true;
      },
      // Claims the kept copy for this page, by its stamp, and answers whether it was this page's to take: a copy
      // is handed out once, so another tab or another device that got to it first makes this false. (For a
      // kept game that had already ended: only the page that gets it shows the end and saves the score.)
      claim() {
        const asked = stamp;
        stamp = '';
        return asked ? take(game, asked, mine) : Promise.resolve(false);
      },
      // The kept copy is given up without asking (Restart while paused, or a kept game that can't be read back).
      // It's the copy of the person the game belongs to, whoever is picked now.
      drop() { clear(game, mine); stamp = ''; },
      // New game, with a paused one waiting: asks first.
      async wantNew() {
        const answer = await askNew();
        if (page.at() !== 'held') return;
        if (answer === 'continue') page.resume();
        else if (answer === 'new') { clear(game, mine); stamp = ''; page.fresh(); }
      }
    };
    // Someone else is picked while a paused game waits: it goes back to waiting for its own person, and the
    // start screen shows whatever the new person has paused.
    try {
      ArcadeProfile.onChange(() => {
        if (page.at() === 'held' && owner() !== mine) page.fresh();
        if (page.at() === 'ready') api.look();
      });
    } catch { /* a page without profiles */ }
    return api;
  }

  // The two buttons a paused game waits behind, inside the game's start message (styled in game-shell.css).
  function buttons(msg, { onContinue, onNew }) {
    const box = document.createElement('div');
    box.className = 'held-btns';
    box.hidden = true;
    const go = document.createElement('button'), fresh = document.createElement('button');
    go.className = 'primary'; go.id = 'continueBtn'; go.textContent = '▶ Continue';
    fresh.className = 'ghost'; fresh.id = 'newBtn'; fresh.textContent = 'New game';
    go.addEventListener('click', () => onContinue());
    fresh.addEventListener('click', () => onNew());
    // (A tap on a button isn't also a tap or a swipe on the game under it.)
    for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown']) box.addEventListener(type, e => e.stopPropagation());
    box.append(go, fresh);
    msg.appendChild(box);
    return {
      show(on) { box.hidden = !on; },
      focus() { try { go.focus({ preventScroll: true }); } catch { /* not focusable yet */ } },
      // Does this key continue the paused game? Space and Enter do unless one of the two buttons has the focus
      // (then the key is that button's). P does unless New game has it, since the focus starts on Continue.
      continues(e) {
        const at = document.activeElement;
        if (e.key === 'p' || e.key === 'P') return at !== fresh;
        return (e.key === ' ' || e.key === 'Enter') && !box.contains(at);
      }
    };
  }

  // 3, 2, 1 before a paused game moves again: a small ring at the top of the game, so the field stays in
  // view. done() runs when it reaches the end; cancel() takes it away without that (paused again meanwhile).
  // at: { left, top } in the stage, the middle of the ring's top edge, for a game that has something up there.
  const COUNT_EACH = 800;
  function count(stage, done, at = null) {
    const ring = document.createElement('div');
    ring.className = 'paused-count';
    ring.setAttribute('aria-hidden', 'true');
    if (at) { ring.style.left = `${at.left}px`; ring.style.top = `${at.top}px`; }
    stage.appendChild(ring);
    let n = 3, timer = 0;
    const show = () => { ring.textContent = String(n); ring.classList.remove('tick'); void ring.offsetWidth; ring.classList.add('tick'); };
    const next = () => {
      n--;
      if (n > 0) { show(); timer = setTimeout(next, COUNT_EACH); return; }
      ring.remove(); timer = 0;
      done();
    };
    show();
    timer = setTimeout(next, COUNT_EACH);
    return { cancel() { if (timer) clearTimeout(timer); timer = 0; ring.remove(); } };
  }

  return { owner, keep, find, take, forget, clear, askNew, keeper, buttons, count };
})();
