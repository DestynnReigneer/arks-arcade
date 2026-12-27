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
//   ArcadePaused.clear('sharks', me);                   // thrown away: the copy of the game this page has
//   ArcadePaused.own('sharks', stamp, me);              // the page opened this copy: it's its own game now
//   ArcadePaused.began('sharks', me);                   // a new game starts: no copy anywhere is of this one yet
//   ArcadePaused.keep(..., me, { run, lost });          // a game that's kept while it's played: see below
//   ArcadePaused.finish('wordless', me);                // it ended: false when another device had taken it
//   await ArcadePaused.still('wordless', me);           // false: this game is being played somewhere else now
//
// Wordless, Chess on one device and the Tower Defense Campaigns are kept while they're played, after every guess, move
// or level, so a page left open on one device doesn't keep the game from another. The copy is never taken away while
// the game goes on. Playing on puts the next copy in the place of the one before in one step, so whoever opens it
// elsewhere has it from then on, and the page that had it hears so at its next move (lost). run is the game's id.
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
  // (Storage that can't be used, in some private windows, never has a copy to compare with.)
  const works = (() => { try { localStorage.setItem('paused.try', '1'); localStorage.removeItem('paused.try'); return true; } catch { return false; } })();
  const newRun = () => `run${newStamp()}`;
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
  const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: the arcade's copy still works */ } };
  // The stamps of the copies this page's game was kept as before (and of the kept copy it's showing), so the arcade
  // can tell this game frozen again from another one.
  const kept = new Map();
  const wasKept = k => kept.get(k) || [];
  // A copy is this page's own only from the moment the page opens it. One that was only found is another game: it may
  // still be waiting when a new one starts here.
  // (A copy the arcade never got brings the ones it was before along: the arcade can still have one of those.)
  const own = (game, stamp, who = owner()) => {
    const k = keyFor(game, who), rec = read(k);
    ours.add(stamp);
    if (rec && rec.stamp === stamp && !rec.sent) {
      for (const s of rec.replaces || []) ours.add(s);
      arcadeHas.set(k, rec.has || '');
      nowKept(k, rec);
      return;
    }
    arcadeHas.set(k, stamp);
    kept.set(k, [stamp]);
  };
  const stampHere = (game, who = owner()) => (read(keyFor(game, who)) || {}).stamp || '';
  const began = (game, who = owner()) => { kept.delete(keyFor(game, who)); arcadeHas.delete(keyFor(game, who)); };
  // The copies the arcade is known to have got, from this page.
  const arrived = new Set();
  // …and the last one it said it has, of the game this page is in. A game can go on for a long time while the arcade
  // can't be reached, and that's the copy the next one to arrive takes the place of, so it's always named.
  const arcadeHas = new Map();
  // Every copy of its games this page kept or opened. The arcade can have got one without the page hearing so.
  const ours = new Set();
  const NAMED = 12;   // (as many as the arcade takes: REPLACES_MAX in arcade/paused.js)
  function nowKept(k, rec) {
    const all = [...new Set([rec.stamp, ...(rec.replaces || [])])], has = arcadeHas.get(k), list = all.slice(0, NAMED);
    if (has && all.includes(has) && !list.includes(has)) list[NAMED - 1] = has;
    kept.set(k, list);
  }
  const url = game => `/api/paused/${encodeURIComponent(game)}`;
  const newStamp = () => {
    const a = new Uint8Array(12);
    try { crypto.getRandomValues(a); } catch { for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); }
    return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
  };
  // A guest's paused game waits 30 days on the device. Guests come and go under names nobody picks twice,
  // so every guest's old copy is cleared, not only the one for whoever is playing now.
  // (Tower Defense keeps a guest's Campaign on the device too, towers.js, and that's cleared the same way. One from
  // before it was written down when it was kept starts its 30 days now.)
  const GUEST_DAYS = 30;
  function sweepGuests(now = Date.now()) {
    try {
      const old = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const campaign = /^towers\.campaign\d*(:g:|$)/.test(k);
        if (!campaign && !/^paused\.[^.]+\.g:/.test(k)) continue;
        const rec = read(k);
        if (campaign && rec && !String(rec.who).startsWith('g:')) continue;
        if (campaign && rec && !rec.at) { write(k, { ...rec, at: now }); continue; }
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
  // rec.run and rec.far: this game stays with the arcade while it's played (arcade/paused.js): which one it is, and
  // how far along.
  // lost(): it wasn't taken, because this game went on somewhere else.
  // -> false when it wasn't taken, true when it was, undefined when the arcade didn't answer.
  function send(game, k, rec, t, { older = false, lost = null } = {}) {
    const put = replaces => fetch(url(game), {
      method: 'PUT', keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-Profile-Token': t },
      body: JSON.stringify({ state: rec.state, detail: rec.detail, stamp: rec.stamp, replaces, ...(older ? { older: true } : {}), ...(rec.run ? { run: rec.run, far: rec.far } : {}) })
    });
    return inLine(() => put(rec.replaces || []).then(async r => {
      if (!r.ok) return;
      let took = (await r.json()).kept !== false;
      // Not taken, but the one the arcade has is an old copy of this page's own: nobody else went on with the game, and
      // this copy goes in its place. (That one got there with its answer lost, and too long ago to be named.)
      if (!took && rec.run) {
        const there = await fetch(url(game), { headers: { 'X-Profile-Token': t }, cache: 'no-store' }).then(x => (x.ok ? x.json() : {})).catch(() => ({}));
        if (there.paused && there.paused.run === rec.run && ours.has(there.paused.stamp)) {
          const again = await put([there.paused.stamp, ...(rec.replaces || []).filter(s => s !== there.paused.stamp).slice(0, NAMED - 1)]);
          if (!again.ok) return;
          took = (await again.json()).kept !== false;
        }
      }
      const now = read(k), same = !!now && now.stamp === rec.stamp;
      if (took) {
        arrived.add(rec.stamp);
        if (wasKept(k).includes(rec.stamp)) arcadeHas.set(k, rec.stamp);
        if (same) write(k, { ...now, sent: true });
        // (Kept again while this one was on its way.)
        else if (now && (now.replaces || []).includes(rec.stamp)) write(k, { ...now, has: rec.stamp });
        return true;
      }
      if (same) write(k, null);
      if (lost) lost();
      return false;
    })).catch(() => { /* kept on this device; sent again the next time it's looked for */ });
  }

  // A copy that was picked up, ended or thrown away has to go on the arcade too. When the arcade doesn't answer, this
  // device remembers it and says so again the next time a paused game is looked for: a word that was solved would open,
  // and score, once more otherwise. Each one is { stamps: its copies, newest first, run }.
  const OVER_MAX = 20;
  const overKey = (game, who) => `pausedover.${game}.${who}`;
  const overOf = k => { const v = read(k); return Array.isArray(v) ? v.filter(o => o && Array.isArray(o.stamps) && o.stamps.length) : []; };
  // -> the arcade's answer about the newest copy, or about an older one that was still there. Throws without an answer.
  async function sayOver(game, k, it, t) {
    let first = null;
    for (const stamp of it.stamps) {
      const r = await fetch(`${url(game)}?stamp=${encodeURIComponent(stamp)}${it.run ? `&run=${encodeURIComponent(it.run)}` : ''}`, { method: 'DELETE', keepalive: true, headers: { 'X-Profile-Token': t } });
      if (!r.ok) throw new Error('not told');
      const a = await r.json();
      first = first || a;
      if (a.had) { first = a; break; }
      if (first.gone) break;
    }
    const left = overOf(k).filter(o => o.stamps[0] !== it.stamps[0]);
    write(k, left.length ? left : null);
    return first;
  }
  // Only one tab says so at a time: the answer tells the tab that ended the game whether the game was still its own, and
  // a second tab that asked first would get that answer instead, and the first would lose its score.
  // -> undefined when another tab is on it (only asked for with elsewhere: false).
  const saying = (stamp, fn, elsewhere = true) => {
    if (!navigator.locks || !navigator.locks.request) return fn();
    // (A browser can have locks and still refuse the request, in some private windows. It's said without one then.)
    let began = false;
    const go = () => { began = true; return fn(); };
    try {
      return navigator.locks.request(`arcade.over.${stamp}`, elsewhere ? {} : { ifAvailable: true }, lock => (lock ? go() : undefined))
        .catch(e => { if (began) throw e; return go(); });
    } catch { return go(); }
  };
  function over(game, who, t, stamps, run = '') {
    const k = overKey(game, who), it = { stamps, run };
    write(k, [it, ...overOf(k).filter(o => o.stamps[0] !== stamps[0])].slice(0, OVER_MAX));
    return inLine(() => saying(stamps[0], () => sayOver(game, k, it, t)));
  }

  // deviceOnly: kept on this device and not handed to the arcade yet (the game does that while it's still
  // waiting to hear whether the game it picked up was its to take).
  // older: a game from before the one the arcade has, which stays the one that opens.
  function keep(game, state, detail = '', who = owner(), { deviceOnly = false, older = false, run = '', far = 0, lost = null } = {}) {
    const k = keyFor(game, who), t = deviceOnly ? '' : online(who), before = read(k);
    // Another tab on this device has the game now (or ended it).
    if (run && works && wasKept(k).length && (!before || (before.run === run && !wasKept(k).includes(before.stamp)))) {
      if (lost) setTimeout(lost, 0);
      return '';
    }
    // A game that was waiting on this device and never got to the arcade is another one: the arcade gets it first.
    if (t && before && before.state && before.stamp && !before.sent && !wasKept(k).includes(before.stamp)) send(game, k, before, t);
    const rec = { state, detail: String(detail), at: Date.now(), stamp: newStamp(), sent: false, replaces: older ? [] : wasKept(k), has: older ? '' : arcadeHas.get(k) || '', ...(run ? { run, far } : {}) };
    ours.add(rec.stamp);
    if (!older) nowKept(k, rec);
    write(k, rec);
    if (t) send(game, k, rec, t, { older, lost });
    return rec.stamp;
  }

  // Drops this device's copy and leaves the arcade's alone.
  function forget(game, who = owner()) { write(keyFor(game, who), null); }

  // How many more games wait behind the one that opens.
  const others = new Map();
  const more = game => others.get(game) || 0;
  const MORE = 'Your other paused game opens after this one.';

  // The paused game of whoever is playing now, or null.
  async function find(game) {
    sweepGuests();
    const who = owner(), k = keyFor(game, who), t = online(who), here = read(k);
    const local = here && here.state && here.stamp ? here : null;
    if (!local && here) write(k, null);
    if (!t) return local;
    try {
      const ends = overKey(game, who);
      const r = await inLine(async () => {
        for (const it of overOf(ends)) {
          const left = () => overOf(ends).some(o => o.stamps[0] === it.stamps[0]);
          try { await saying(it.stamps[0], () => (left() ? sayOver(game, ends, it, t) : null), false); } catch { break; }
        }
        return fetch(url(game), { headers: { 'X-Profile-Token': t }, cache: 'no-store' });
      });
      if (!r.ok) return local;
      const { paused, gone, went = [], waiting: rest } = await r.json();
      // A game started, and was kept, while this was being asked: what waited goes on waiting with the arcade.
      const still = read(k);
      // (Anything else that changed meanwhile, like a second look that was asked at the same time: it looks once more.)
      if ((still ? still.stamp : '') !== (local ? local.stamp : '')) return still && wasKept(k).includes(still.stamp) ? null : find(game);
      // (One that's over, and the arcade still couldn't be told.)
      const isOver = !!paused && overOf(ends).some(o => o.stamps.includes(paused.stamp) || (!!o.run && o.run === paused.run));
      const theirs = paused && paused.state && paused.stamp && !isOver ? { state: paused.state, detail: paused.detail || '', at: paused.at || 0, stamp: paused.stamp, sent: true, ...(paused.run ? { run: paused.run, far: paused.far || 0 } : {}) } : null;
      others.set(game, rest || 0);
      const take = rec => { write(k, rec); return rec; };
      if (!local) return theirs ? take(theirs) : null;
      // This device's copy was picked up, ended or replaced somewhere else.
      if (local.stamp === gone || went.includes(local.stamp)) return take(theirs);
      if (theirs && theirs.stamp === local.stamp) return take({ ...local, sent: true });
      // One this device froze and never got to hand over: the newer of the two opens, and the arcade keeps the other.
      if (!still.sent) {
        const older = !!theirs && theirs.at > local.at;
        const sent = send(game, k, local, t, { older });
        // (A game that stays with the arcade can turn out to be further along on another device.)
        if (local.run && (await sent) !== undefined) return find(game);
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
    if (works && (!local || local.stamp !== stamp)) return false;
    if (local) nowKept(k, local);
    const copies = wasKept(k);
    write(k, null);
    // (or is getting to it right now)
    if (!(await only(stamp))) return false;
    const t = online(who), run = (local && local.run) || '';
    if (!t) return true;
    // A game that's kept while it's played, whose last copy never got there: the arcade gets it now, and says whether
    // the game is still this device's. (Taken without that, the copy from before would stay behind and open again.)
    if (run && !local.sent) {
      await inLine(async () => {});   // (it can still be on its way)
      if (!arrived.has(stamp) && (await send(game, k, local, t)) === false) return false;
    }
    try {
      const { had, gone } = await over(game, who, t, run ? [...new Set([stamp, ...copies])] : [stamp], run);
      if (had) return true;
      // Someone got to it first. (The arcade can have it without this page having heard so: its answer got lost, or
      // the page was closing when it was kept.)
      if (gone) return false;
      // A copy the arcade never got (frozen with no connection) is still this device's to play. Whether it did is
      // asked now, after the wait: the answer to the keep can have come in meanwhile.
      return !((local && local.sent) || arrived.has(stamp));
    } catch { return true; }
  }

  // A game that was kept while it was played is over: its copy goes. False when it had gone on somewhere else, so
  // the end of it, and its score, are that device's.
  // For a page that closes before that's answered, the promise also says what's known already: here, whether this
  // device's own copy was still this page's, and names, what the arcade needs to decide it with the score
  // ({ stamps, run }, or null for a game it never had).
  function finish(game, who = owner()) {
    const k = keyFor(game, who), stamps = [...wasKept(k)], local = read(k);
    began(game, who);
    const here = !stamps.length || !works || (!!local && local.stamp === stamps[0]);
    const names = stamps.length && local && local.run && online(who) ? { stamps, run: local.run } : null;
    return Object.assign(stamps.length ? take(game, stamps[0], who) : Promise.resolve(true), { here, names });
  }

  // Is the game that's being played here still this device's? Asked now and then by a game that's only kept once in a
  // while. (With no answer it is: the next copy it keeps says so.)
  async function still(game, who = owner()) {
    const k = keyFor(game, who), t = online(who), has = arcadeHas.get(k);
    if (!t || !has) return true;
    try {
      const r = await inLine(() => fetch(url(game), { headers: { 'X-Profile-Token': t }, cache: 'no-store' }));
      if (!r.ok) return true;
      const { paused, went = [] } = await r.json();
      if (paused && wasKept(k).includes(paused.stamp)) return true;
      const { run } = read(k) || {};
      return !(run && paused && paused.run === run) && !went.includes(has);
    } catch { return true; }
  }

  // Throws the paused game away, wherever it's kept: the one this page has, never one it hasn't shown.
  // (stamp: a copy that was found and can't be opened.)
  function clear(game, who = owner(), stamp = '') {
    const t = online(who), k = keyFor(game, who), here = read(k);
    if (!stamp) [stamp] = wasKept(k);
    const run = (here && here.run) || '', copies = run && wasKept(k)[0] === stamp ? wasKept(k) : [stamp];
    if (wasKept(k).includes(stamp)) kept.delete(k);
    if (here && (here.stamp === stamp || here.sent)) write(k, null);
    if (t && stamp) over(game, who, t, copies, run).catch(() => { /* gone from this device at least */ });
  }

  // The device's Back with the card up is Cancel (topbar.js).
  const withBack = show => (window.ArcadeBack ? window.ArcadeBack.withStep(show) : show());
  // Before a new game takes a paused one's place. On a TV, the TV's own card, which has two answers.
  function askNew() {
    const text = 'You have a paused game. Starting a new game will erase it.';
    const labels = { continue: 'Continue paused game', new: 'Start a new game anyway', cancel: 'Cancel' };
    if (window.ArcadeTV && window.ArcadeTV.on) {
      return withBack(() => window.ArcadeTV.confirm(text, { yes: labels.new, no: labels.cancel })).then(ok => (ok ? 'new' : 'cancel'));
    }
    return withBack(() => new Promise(resolve => {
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
        // (A card over this one has the keys: topbar.js.)
        const all = document.querySelectorAll('.ab-confirm');
        if (all[all.length - 1] !== root) return;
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
    }));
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
  //   page.stays       true for a game that's kept while it's played (at the top of this file). It calls keep() after
  //                    each move too, and finish() at the end.
  function keeper(game, page) {
    let mine = owner(), stamp = '', taking = false, run = '';
    // It was picked up in another tab or on another device first.
    function gone() {
      stamp = ''; run = '';
      if (page.at() === 'over' || page.at() === 'ready') return;
      try { ArcadeKit.toast('This game was picked up somewhere else.', 3200); } catch { /* no toast on this page */ }
      page.fresh();
      // (A game that's kept while it's played is being played over there: the page doesn't offer it right back.)
      if (!page.stays) api.look();
    }
    const stopped = () => page.at() === 'paused' || page.at() === 'held';
    const api = {
      // A new game starts: it belongs to whoever is playing now.
      began() { mine = owner(); stamp = ''; run = ''; began(game, mine); },
      // (While a pickup is still being answered, the copy stays on this device: the arcade's row may be
      // someone else's newer game.)
      keep() {
        if (!page.stays) { stamp = keep(game, page.freeze(), page.line(), mine, { deviceOnly: taking }); return; }
        run = run || newRun();
        const now = run;
        stamp = keep(game, page.freeze(), page.line(), mine, { run, lost: () => { if (run === now) gone(); } });
      },
      more: () => more(game),
      // The game a page that stays was playing is over.
      finish() { stamp = ''; run = ''; return finish(game, mine); },
      // A game paused earlier by whoever is playing now, here or on another device, waits on the start screen.
      look() {
        const asked = owner();
        return find(game).then(kept => {
          if (!kept || page.at() !== 'ready' || owner() !== asked) return;
          if (!page.load(kept.state)) { clear(game, asked, kept.stamp); return; }
          mine = asked; stamp = kept.stamp; run = kept.run || '';
          own(game, stamp, mine);
          page.hold();
        });
      },
      // The game is being picked up. False when it isn't this person's to continue (the page starts fresh).
      pickUp() {
        if (page.at() === 'held' && owner() !== mine) { page.fresh(); api.look(); return false; }
        // (A game that's kept while it's played: the page keeps it again now, and that says whether it's this page's.)
        if (!stamp || page.stays) return true;
        const asked = stamp;
        stamp = ''; taking = true;
        take(game, asked, mine).then(ok => {
          taking = false;
          // It was this game's to take: a copy kept on the device meanwhile goes to the arcade now.
          if (ok) { if (stamp && stopped()) api.keep(); return; }
          if (stamp) forget(game, mine);
          gone();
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
      drop() { clear(game, mine); stamp = ''; run = ''; },
      // New game, with a paused one waiting: asks first.
      async wantNew() {
        const answer = await askNew();
        if (page.at() !== 'held') return;
        if (answer === 'continue') page.resume();
        else if (answer === 'new') { clear(game, mine); stamp = ''; run = ''; page.fresh(); }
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
  function buttons(msg, { onContinue, onNew, game = '' }) {
    const box = document.createElement('div');
    box.className = 'held-btns';
    box.hidden = true;
    const go = document.createElement('button'), fresh = document.createElement('button');
    go.className = 'primary'; go.id = 'continueBtn'; go.textContent = '▶ Continue';
    const rest = document.createElement('div');
    rest.className = 'held-more'; rest.hidden = true; rest.textContent = MORE;
    fresh.className = 'ghost'; fresh.id = 'newBtn'; fresh.textContent = 'New game';
    go.addEventListener('click', () => onContinue());
    fresh.addEventListener('click', () => onNew());
    // (A tap on a button isn't also a tap or a swipe on the game under it.)
    for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown']) box.addEventListener(type, e => e.stopPropagation());
    box.append(go, fresh, rest);
    msg.appendChild(box);
    return {
      show(on) { box.hidden = !on; rest.hidden = !(on && game && more(game)); },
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

  return { sweep: sweepGuests, owner, own, began, finish, still, newRun, more, MORE, stampHere, keep, find, take, forget, clear, askNew, keeper, buttons, count };
})();
