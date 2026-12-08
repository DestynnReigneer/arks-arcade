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

window.ArcadePaused = (() => {
  // (ArcadeProfile is a const of its own script, not a property of window; a page without it plays as a guest.)
  const profile = () => { try { return ArcadeProfile.get() || null; } catch { return null; } };
  const token = () => { try { return ArcadeProfile.token() || ''; } catch { return ''; } };
  const guestName = () => { try { return String(ArcadeProfile.name() || '').trim().toLowerCase().slice(0, 40); } catch { return ''; } };
  const owner = () => { const p = profile(); return p && p.id != null && token() ? `p${p.id}` : `g:${guestName()}`; };
  const keyFor = (game, who) => `paused.${game}.${who}`;
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
  const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: the arcade's copy still works */ } };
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

  function send(game, k, rec, t) {
    return inLine(() => fetch(url(game), {
      method: 'PUT', keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-Profile-Token': t },
      body: JSON.stringify({ state: rec.state, detail: rec.detail, stamp: rec.stamp })
    }).then(r => {
      if (!r.ok) return;
      const now = read(k);
      if (now && now.stamp === rec.stamp) write(k, { ...now, sent: true });
    })).catch(() => { /* kept on this device; sent again the next time it's looked for */ });
  }

  // deviceOnly: kept on this device and not handed to the arcade yet (the game does that while it's still
  // waiting to hear whether the game it picked up was its to take).
  function keep(game, state, detail = '', who = owner(), { deviceOnly = false } = {}) {
    const k = keyFor(game, who), t = deviceOnly ? '' : online(who);
    const rec = { state, detail: String(detail), at: Date.now(), stamp: newStamp(), sent: false };
    write(k, rec);
    if (t) send(game, k, rec, t);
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
    if (!t) return local;
    try {
      const r = await inLine(() => fetch(url(game), { headers: { 'X-Profile-Token': t }, cache: 'no-store' }));
      if (!r.ok) return local;
      const { paused, gone } = await r.json();
      const theirs = paused && paused.state && paused.stamp ? { state: paused.state, detail: paused.detail || '', at: paused.at || 0, stamp: paused.stamp, sent: true } : null;
      const take = rec => { write(k, rec); return rec; };
      if (!local) return theirs ? take(theirs) : null;
      // This device's copy was picked up or ended somewhere else.
      if (local.stamp === gone) return take(theirs);
      if (theirs && theirs.stamp === local.stamp) return take({ ...local, sent: true });
      // One this device froze and never got to hand over: the newer of the two is the game.
      if (!local.sent && !(theirs && theirs.at > local.at)) { send(game, k, local, t); return local; }
      return take(theirs);
    } catch { return local; }
  }

  // Picks a paused game up: true when it was still there to take. The copy goes either way.
  async function take(game, stamp, who = owner()) {
    const k = keyFor(game, who), local = read(k);
    // Another tab on this device got to it first.
    if (!local || local.stamp !== stamp) return false;
    write(k, null);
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

  // Throws the paused game away, wherever it's kept.
  function clear(game, who = owner()) {
    const t = online(who);
    write(keyFor(game, who), null);
    if (t) inLine(() => fetch(url(game), { method: 'DELETE', keepalive: true, headers: { 'X-Profile-Token': t } })).catch(() => { /* gone from this device at least */ });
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
      const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done('cancel'); } };
      const done = answer => { root.remove(); document.removeEventListener('keydown', key, true); resolve(answer); };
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

  return { owner, keep, find, take, forget, clear, askNew };
})();
