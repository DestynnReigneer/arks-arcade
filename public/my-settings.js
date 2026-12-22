'use strict';

// A person's own settings in the games, like Space Sharks' Auto shoot, safe time and game speed.
//
// Someone signed in has theirs kept with their profile on the arcade (arcade/my-settings.js), so it's the same on
// every device they use, and this device remembers the last answer so the game starts with it right away. A
// guest's choice stays on the device.
//
//   ArcadeSettings.get('sharks-auto-shoot')         // true or false, for whoever is playing right now
//   ArcadeSettings.value('sharks-speed', 'normal')  // the choice, or what's given when there isn't one
//   await ArcadeSettings.load('sharks-auto-shoot')  // the same, after asking the arcade
//   ArcadeSettings.set('sharks-speed', 'fast')
// (Which choices a setting has is the arcade's to say: one it refuses isn't kept for that person.)

window.ArcadeSettings = (() => {
  // (ArcadeProfile is a const of its own script, not a property of window.)
  const token = () => { try { return ArcadeProfile.token() || ''; } catch { return ''; } };
  const who = () => { try { const p = ArcadeProfile.get(); return p && p.id != null && token() ? `p:${p.id}` : 'guest'; } catch { return 'guest'; } };
  const keyFor = (name, owner) => `setting.${name}.${owner}`;
  // Storage can be off (a private window): the choice then lasts as long as the page.
  const spare = new Map();
  const read = k => {
    if (spare.has(k)) return spare.get(k);
    try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; }
  };
  const write = (k, rec) => {
    try {
      if (rec) localStorage.setItem(k, JSON.stringify(rec)); else localStorage.removeItem(k);
      spare.delete(k);   // (storage works again: what it holds is the choice from here on)
    } catch { spare.set(k, rec); }
  };
  // How many times each one was changed on this page, so an answer that was on its way can tell it's an old one.
  const changes = new Map();
  const count = k => changes.get(k) || 0;
  const url = name => `/api/my-settings/${encodeURIComponent(name)}`;

  // Requests go one after another, so two quick taps arrive in the order they were made.
  let line = Promise.resolve();
  const inLine = fn => { const p = line.then(fn, fn); line = p.catch(() => {}); return p; };

  // sent: the arcade has this choice. One it never got (the connection dropped) is sent again at the next load, with
  // how long ago it was made (`ago`, in milliseconds by this device's own clock, so a clock that's set wrong doesn't
  // matter as long as it stays just as wrong): if another device chose after that, the newer choice stays, and the
  // arcade's answer says what it is. One the arcade refuses (400 or 404: not one of the choices, or a setting it doesn't
  // have) is dropped, so it isn't sent again forever, and the answer is 'refused'. Anything else (signed out, too many
  // requests, the arcade down) keeps it for next time.
  function send(name, k, value, t, ago) {
    const at = count(k);
    return inLine(() => fetch(url(name), {
      method: 'PUT', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Profile-Token': t }, body: JSON.stringify(ago === undefined ? { value } : { value, ago })
    }).then(async r => {
      if (r.status === 400 || r.status === 404) {
        if (count(k) === at) write(k, null);
        return 'refused';
      }
      if (!r.ok) return;
      const now = (await r.json()).value;
      if (count(k) === at) write(k, now === null || now === undefined ? null : { value: now, sent: true });
    })).catch(() => { /* sent again later */ });
  }

  function value(name, fallback) {
    const rec = read(keyFor(name, who()));
    return rec && rec.value !== null && rec.value !== undefined ? rec.value : fallback;
  }
  const get = name => value(name, false) === true;

  function set(name, value) {
    const owner = who(), k = keyFor(name, owner);
    changes.set(k, count(k) + 1);
    write(k, { value, sent: false, at: Date.now() });
    if (owner !== 'guest') send(name, k, value, token());
  }

  async function load(name) {
    const owner = who();
    if (owner === 'guest') return get(name);
    const k = keyFor(name, owner), t = token(), before = read(k), at = count(k);
    if (before && before.sent === false) {
      const sent = await send(name, k, before.value, t, Number.isFinite(before.at) ? Math.max(0, Date.now() - before.at) : 0);
      // (Refused: what the arcade has is asked for below, as if nothing had been waiting.)
      if (sent !== 'refused') return get(name);
    }
    try {
      const r = await inLine(() => fetch(url(name), { headers: { 'X-Profile-Token': t }, cache: 'no-store' }));
      if (r.ok) {
        const { value } = await r.json();
        // (Changed here while the arcade was answering: the newer choice stays.)
        if (count(k) === at) write(k, value === null || value === undefined ? null : { value, sent: true });
      }
    } catch { /* what this device remembers stands */ }
    return get(name);
  }

  return { get, value, set, load };
})();
