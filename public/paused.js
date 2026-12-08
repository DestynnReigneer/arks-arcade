'use strict';

// A paused game: the one game you were in the middle of, frozen where it stopped.
//
// A game hands its frozen self to keep() whenever it stops (Back, the page closing,
// its own pause), asks find() for it when its page opens, and calls clear() the moment
// it's picked up again or thrown away, so the same moment is never played twice.
// There is one per person per game.
//
// Where it's kept: on this device, under whoever is playing (so someone else on the
// same device isn't handed it), and for someone signed in also with their profile on
// the arcade, so it can be picked up on another device (arcade/paused.js). A guest's
// stays on the device.
//
//   ArcadePaused.keep('sharks', frozen, 'Paused on stage 6 with 41,200 points');
//   const kept = await ArcadePaused.find('sharks');   // { state, detail } or null
//   ArcadePaused.clear('sharks');
//   const answer = await ArcadePaused.askNew();        // 'continue' | 'new' | 'cancel'

window.ArcadePaused = (() => {
  // (ArcadeProfile is a const of its own script, not a property of window; a page without it plays as a guest.)
  const profile = () => { try { return ArcadeProfile.get() || null; } catch { return null; } };
  const token = () => { try { return ArcadeProfile.token() || ''; } catch { return ''; } };
  const who = () => { const p = profile(); return p && p.id != null && token() ? `p${p.id}` : 'guest'; };
  const keyFor = game => `paused.${game}.${who()}`;
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
  const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: the arcade's copy still works */ } };
  const url = game => `/api/paused/${encodeURIComponent(game)}`;

  // keepalive lets the request finish while the page is on its way out.
  function send(game, k, rec, t) {
    return fetch(url(game), {
      method: 'PUT', keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-Profile-Token': t },
      body: JSON.stringify({ state: rec.state, detail: rec.detail })
    }).then(r => {
      if (!r.ok) return;
      const now = read(k);
      if (now && now.at === rec.at) write(k, { ...now, sent: true });
    }).catch(() => { /* kept on this device; sent again the next time it's looked for */ });
  }

  function keep(game, state, detail = '') {
    const k = keyFor(game), t = token();
    const rec = { state, detail: String(detail), at: Date.now(), sent: false };
    write(k, rec);
    if (t) send(game, k, rec, t);
  }

  async function find(game) {
    const k = keyFor(game), t = token(), here = read(k);
    const local = here && here.state ? here : null;
    if (!t) return local;
    try {
      const r = await fetch(url(game), { headers: { 'X-Profile-Token': t }, cache: 'no-store' });
      if (!r.ok) return local;
      const { paused } = await r.json();
      // One this device froze and never got to hand over is the newest there is.
      if (local && !local.sent) { send(game, k, local, t); return local; }
      if (paused && paused.state) return paused;
      // The arcade has none: it was picked up or ended somewhere else.
      if (local) write(k, null);
      return null;
    } catch { return local; }
  }

  function clear(game) {
    const t = token();
    write(keyFor(game), null);
    if (t) fetch(url(game), { method: 'DELETE', keepalive: true, headers: { 'X-Profile-Token': t } }).catch(() => { /* gone from this device at least */ });
  }

  // Before a new game takes a paused one's place. On a TV, the TV's own card (two
  // answers; the remote's Back is Cancel).
  function askNew() {
    const text = 'You have a paused game. Starting a new game erases it.';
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

  return { keep, find, clear, askNew };
})();
