'use strict';

// The bell: the first thing in the waffle's menu, and the list of notifications it opens.
//
// Part of the shared kit: every app has this exact file in public/bell.js, with its looks in
// public/bell.css (which this file adds itself if the page doesn't link it). It needs waffle.js.
//
//   ArksBell.attach(waffle, {
//     url: '/api/bell',             // the app's own addresses: <url>, <url>/count and <url>/seen
//     headers: () => ({}),          // extra headers for them, if the app wants any
//     tv: false,                    // a TV: only news for everyone, never one person's own
//     signIn: { label: 'Sign in with ARKS ID', run: () => { ... } },   // for someone who isn't
//     notify: {                     // optional: whether notifications pop up on this device
//       state: async () => 'on',    // 'on', 'off', 'blocked' (only the browser can turn them on
//                                   // again) or 'none' (this app or device doesn't have them)
//       turnOn: async () => { ... },// throws an Error whose message can be shown as it is
//       help: '...'                 // what to do when they're blocked
//     },
//     looking: () => ['game-12'],   // optional: the tags of what's on the screen right now. Its own
//                                   // notifications are marked seen instead of lighting the dot
//     covering: on => { ... },      // optional: true when the list opens, false once the whole menu is gone,
//                                   // for a game that waits behind it. Opening one holds it too, while `go`
//                                   // asks something and while the next page is on its way, so calls can
//                                   // overlap: count them
//     openedAs: () => 'p12',        // optional: who the page was opened as, any id the app's server knows.
//                                   // It goes along with "seen" as `as`, so a page left open by one person
//                                   // never marks another's
//     go: (url, item) => { ... }    // optional: opens one. A game that can't be kept asks here. true when the
//                                   // page is really leaving, anything else when it stays
//   }) -> { check, isOn, fresh }        fresh is how many are new, as far as this page knows
//
// The app's server answers (bell-server.js makes these):
//   GET  <url>/count   { on, signedIn, new }     on: false hides the bell, null changes nothing
//   GET  <url>         { on, signedIn, new, upTo, items: [{ id, app, appName, kind, title, body, at,
//                        isNew, action, path, href }] }
//   POST <url>/seen    { upTo } or { tag }, and { as } with openedAs -> { new }
//
// The pink dot. It's asked for when the page opens, when someone comes back to it, and once a
// minute while it's showing. A service worker can also say a notification just came in, with
// client.postMessage({ bell: true }), and the page asks again a second later. If the server can't
// be reached the dot stays as it was. It goes away when the list opens, not when the menu does,
// and `upTo` keeps something that comes in while they're reading new.

window.ArksBell = (() => {
  const EVERY_MS = 60 * 1000;
  const DAY = 24 * 60 * 60 * 1000;
  const GO = { turn: 'Open game', started: 'Open game', chat: 'Open chat', news: 'Take a look', admin: 'Review', ban: 'Open Arcade' };
  ArksWaffle.style('bell');

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  const midnight = t => new Date(t).setHours(0, 0, 0, 0);
  // 14:14 today, Thu in the last six days, Dec 13 before that. The one place that says how times look.
  function when(at, now) {
    const d = new Date(at), days = Math.round((midnight(now) - midnight(at)) / DAY);
    if (days <= 0) return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    return d.toLocaleDateString('en-US', days < 7 ? { weekday: 'short' } : { month: 'short', day: 'numeric' });
  }
  // Where tapping one goes: a page of this app, or a whole address in another one. Nothing else.
  function linkOf(it) {
    try {
      if (typeof it.path === 'string' && it.path) {
        const u = new URL(it.path, location.origin);
        return it.path[0] === '/' && u.origin === location.origin ? u.href : null;
      }
      if (typeof it.href !== 'string' || !it.href) return null;
      const u = new URL(it.href);
      if (u.username || u.password) return null;
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
    } catch { return null; }
  }

  // The page is leaving, and the next one can take its time. Whatever waits goes on waiting, unless the page turns
  // out to stay: Back brought it back as it was, the trip was called off (someone pressed Stop), or nothing has
  // come of it for ten seconds and someone presses something here. (A browser doesn't say when a server answers
  // with no page at all, and an app on a Home Screen has no Stop.)
  const GIVE_UP_MS = 10 * 1000;
  function ifItStays(done) {
    const nav = window.navigation, from = performance.now();
    const back = e => { if (e.persisted) end(); };
    const press = () => { if (performance.now() - from >= GIVE_UP_MS) end(); };
    const presses = ['pointerdown', 'keydown'];
    function end() {
      window.removeEventListener('pageshow', back);
      if (nav) nav.removeEventListener('navigateerror', end);
      for (const e of presses) window.removeEventListener(e, press, true);
      done();
    }
    window.addEventListener('pageshow', back);
    if (nav) nav.addEventListener('navigateerror', end);
    for (const e of presses) window.addEventListener(e, press, true);
  }

  function attach(waffle, { url = '/api/bell', headers = () => ({}), tv = false, signIn = null, notify = null, looking = () => [], covering = () => {}, openedAs = null, go = null } = {}) {
    let on = false, signedIn = false, fresh = 0;
    let turn = 0;            // only the latest answer about the dot counts
    const kind = tv ? 'news' : '';

    async function ask(path, { body, query = {} } = {}) {
      const q = new URLSearchParams({ ...(kind && !body ? { kind } : {}), ...query }).toString();
      const r = await fetch(url + path + (q ? `?${q}` : ''), {
        method: body ? 'POST' : 'GET', cache: 'no-store',
        headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers() },
        ...(body ? { body: JSON.stringify({ ...body, ...(kind ? { kind } : {}) }) } : {})
      });
      if (r.status === 404) return { on: false };
      if (r.status === 401) return { on: true, signedIn: false };
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      return { on: true, signedIn: true, ...d };
    }

    function take(d) {
      if (d.on === null) return;
      const was = on, before = `${on} ${signedIn} ${fresh}`;
      on = d.on !== false;
      signedIn = on && d.signedIn !== false;
      fresh = signedIn && d.new > 0 ? d.new : 0;
      if (before === `${on} ${signedIn} ${fresh}`) return;
      waffle.dot(fresh, `${fresh} new ${fresh === 1 ? 'notification' : 'notifications'}`);
      // (A bell that turns up while the menu is open waits for the next time, so nothing moves
      // under a finger.)
      if (was) waffle.refresh();
    }
    // While the server is being told they've looked, a count would only say what it said before that, and
    // it would take the place of the answer. So it waits (but never on a request that hangs).
    let telling = null;
    async function check({ now = false } = {}) {
      if (document.hidden) return;
      if (telling) await Promise.race([telling, new Promise(r => setTimeout(r, 10000))]);
      const mine = ++turn;
      try {
        let d = await ask('/count', now ? { query: { fresh: '1' } } : {});
        if (mine === turn && d.new > 0) d = await watched(d);
        if (mine === turn) take(d);
      } catch { /* the dot stays as it was */ }
    }

    // What came in for the thing on the screen isn't news: they're looking at it. d is the count that said
    // something is new. Asked again only when that number moves.
    let settled = '';
    const seen = body => ask('/seen', { body: { ...body, ...(openedAs && typeof openedAs() === 'string' ? { as: openedAs() } : {}) } });
    async function watched(d) {
      const tags = looking();
      if (!tags.length || settled === `${tags} ${d.new}`) return d;
      for (const tag of tags) {
        const left = await seen({ tag });
        if (left.on !== null) d = left;
      }
      settled = `${tags} ${d.new}`;
      return d;
    }

    // ---- the list -------------------------------------------------------------------------
    let shown = 0;           // which opening of the list this is, so a slow answer to an old one is dropped
    let sized = null;

    function button(text, run) {
      const b = el('button', 'nc-btn', text);
      b.type = 'button';
      b.addEventListener('click', run);
      return b;
    }
    function message(box, text, ...more) {
      const m = el('div', 'nc-msg');
      const bell = el('span', 'nc-big');
      bell.append(ArksWaffle.drawing('bell'));
      m.append(bell, el('p', '', text), ...more);
      box.replaceChildren(m);
    }

    // Closes the menu and does something that may leave the page: act says whether it does.
    async function leave(act) {
      covering(true);
      let leaving = false;
      try {
        await waffle.close();
        leaving = await act() === true;
      } finally { if (!leaving) covering(false); }
      if (leaving) ifItStays(() => covering(false));
    }

    function row(it, now) {
      const to = linkOf(it);
      const r = el(to ? 'a' : 'div', 'nc-item' + (it.isNew ? ' new' : ''));
      const top = el('span', 'nc-top');
      top.append(el('span', 'nc-app', String(it.appName || '').replace(/^ARKS (?!ID$)/, '')), el('span', 'nc-when', when(it.at, now)));
      const title = el('span', 'nc-title');
      title.append(el('span', '', it.title));
      r.append(top, title);
      if (it.body) r.append(el('span', 'nc-body', it.body));
      if (to) {
        title.append(el('span', 'nc-go', `${it.action || GO[it.kind] || 'Open'} ›`));
        r.href = to;
        r.addEventListener('click', e => {
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          // The menu's history steps come off first, so Back from there lands on this page.
          leave(() => {
            if (go) return go(to, it);
            // (An address that only moves within this page doesn't leave it.)
            const stays = to.includes('#') && to.split('#')[0] === location.href.split('#')[0];
            location.assign(to);
            return !stays;
          });
        });
      }
      return r;
    }

    // Notifications are off on this device: say why it was quiet, and offer to turn them on.
    function offNote(state) {
      const n = el('div', 'nc-note');
      const line = el('p', '', 'Notifications are off on this device.');
      n.append(line);
      if (state === 'blocked') { if (notify.help) n.append(el('p', '', notify.help)); return n; }
      const b = button('Turn on', async () => {
        b.disabled = true;
        try { await notify.turnOn(); n.remove(); } catch (e) { line.textContent = e.message; b.disabled = false; }
      });
      n.append(b);
      return n;
    }

    async function draw(box) {
      const mine = ++shown;
      const here = () => mine === shown && box.isConnected;
      if (on && !signedIn) { guest(box); return; }
      const slow = setTimeout(() => { if (here()) box.replaceChildren(el('p', 'nc-foot', 'Loading…')); }, 400);
      let d, state = '';
      try {
        if (fresh) await watched({ new: fresh }).catch(() => {});
        [d, state] = await Promise.all([ask(''), notify && !tv ? Promise.resolve().then(notify.state).catch(() => '') : '']);
      } catch { d = null; }
      clearTimeout(slow);
      if (!here()) return;
      // (Whatever comes next lands under a finger that may still be tapping.)
      waffle.settle();
      if (!d || d.on === null || (d.on && d.signedIn && !Array.isArray(d.items))) {
        message(box, 'Your notifications didn\'t load.', button('Try again', () => { box.replaceChildren(); draw(box); }));
        return;
      }
      if (d.on === false || !d.signedIn) {
        turn++; take(d);
        if (d.on === false) waffle.close(); else guest(box);
        return;
      }
      const note = state === 'off' || state === 'blocked' ? offNote(state) : null;
      if (!d.items.length) {
        message(box, tv ? 'There\'s no news right now.'
          : 'You don\'t have any notifications right now. I\'ll let you know here when it\'s your turn or someone sends a chat message.');
        if (note) box.prepend(note);
      } else list(box, d.items, note);
      looked(d.upTo);
    }

    function list(box, items, note) {
      const now = Date.now(), today = midnight(now);
      const wrap = el('div', 'nc-wrap'), scroll = el('div', 'nc-list');
      const groups = [['New', i => i.isNew], ['Today', i => !i.isNew && i.at >= today], ['Earlier', i => !i.isNew && i.at < today]];
      if (note) scroll.append(note);
      for (const [name, has] of groups) {
        const some = items.filter(has);
        if (some.length) scroll.append(el('div', 'nc-group', name), ...some.map(i => row(i, now)));
      }
      const hint = el('div', 'nc-hint', 'There\'s more below.');
      hint.prepend(ArksWaffle.drawing('down'));
      wrap.append(scroll, hint);
      box.replaceChildren(wrap, el('p', 'nc-foot', tv ? 'Press OK to open one.' : 'I keep these for 30 days.'));
      // No scroll bar: the end of the list fades while there's more under it.
      const more = () => wrap.classList.toggle('nc-more', scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight - 4);
      scroll.addEventListener('scroll', more, { passive: true });
      if (sized) sized.disconnect();
      sized = new ResizeObserver(more);
      sized.observe(scroll);
      more();
      // On a TV the highlight starts on the newest one.
      const first = tv && scroll.querySelector('a');
      if (first) first.focus({ preventScroll: true });
    }

    function guest(box) {
      message(box, 'Sign in to see what you missed.', ...(signIn ? [button(signIn.label, () => leave(() => { signIn.run(); return true; }))] : []));
    }

    // They've looked: the dot goes away here at once, and everywhere else once the server knows.
    async function looked(upTo) {
      const mine = ++turn;
      take({ new: 0 });
      if (!(upTo > 0)) return;
      const told = telling = seen({ upTo }).then(d => { if (mine === turn) take(d); }, () => { /* the next check says what's still new */ })
        .then(() => { if (telling === told) telling = null; });
      await told;
    }

    let covered = false;
    const cover = on => { if (covered !== on) { covered = on; covering(on); } };
    waffle.whenClosed(() => cover(false));
    const panel = { title: 'Notifications', draw: box => { cover(true); draw(box); }, closed: () => { shown++; if (sized) { sized.disconnect(); sized = null; } } };
    waffle.add(() => {
      // (A TV nobody set up has no one to sign in.)
      if (!on || (tv && !signedIn)) return null;
      return { key: 'bell', icon: 'bell', label: 'Notifications', note: fresh ? `${fresh} new` : '', hot: fresh > 0, panel };
    });

    check();
    setInterval(check, EVERY_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    window.addEventListener('pageshow', e => { if (e.persisted) check(); });
    if (navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.bell) setTimeout(() => check({ now: true }), 1000); });
    }
    return { check, get isOn() { return on; }, get fresh() { return fresh; } };
  }

  return { attach, when, linkOf };
})();
