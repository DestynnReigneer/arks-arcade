'use strict';

// Small helpers shared by the newer games: a toast, who a score goes on the
// board as, and the high-score list backed by /api/scores.

const ArcadeKit = (() => {
  const $ = id => document.getElementById(id);

  let toastTimer = null;
  function toast(text, ms = 2200) {
    let el = $('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast hidden';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
  }

  // How long a line of text should stay up so it can be read at a relaxed
  // pace: a couple of seconds to notice it, plus time for every word.
  const readMs = text => 2500 + 400 * String(text || '').trim().split(/\s+/).filter(Boolean).length;

  // A joke that pops up over the game: the setup, then the punchline, each up
  // long enough to read. Tap to move it along. Jokes queue, never stack.
  let jokeQueue = Promise.resolve();
  function joke(setup, punch) {
    jokeQueue = jokeQueue.then(() => new Promise(resolve => {
      let el = $('jokePop');
      if (!el) {
        el = document.createElement('div');
        el.id = 'jokePop';
        el.className = 'joke-pop';
        el.setAttribute('role', 'status');
        el.innerHTML = '<div class="jp-setup"></div><div class="jp-punch"></div><div class="jp-hint">tap to close</div>';
        document.body.appendChild(el);
      }
      const [setupEl, punchEl] = el.children;
      setupEl.textContent = setup;
      punchEl.textContent = '';
      el.classList.remove('punched');
      el.classList.add('show');
      let timer = null;
      const finish = () => { clearTimeout(timer); el.onclick = null; el.classList.remove('show'); setTimeout(resolve, 400); };
      const reveal = () => {
        clearTimeout(timer);
        punchEl.textContent = punch;
        el.classList.add('punched');
        if (window.Blip) { Blip.tone(150, 0.08, { type: 'sine', volume: 0.1 }); Blip.tone(150, 0.08, { type: 'sine', volume: 0.1, delay: 0.14 }); }
        el.onclick = finish;
        timer = setTimeout(finish, readMs(setup) / 2 + readMs(punch));
      };
      el.onclick = reveal;
      timer = setTimeout(reveal, readMs(setup));
    }));
  }

  // A request the arcade never answered (no connection) says so in the arcade's words. The browser's own error is
  // "Failed to fetch".
  const reach = (path, options) => fetch(path, options).catch(() => { throw new Error('That didn\'t work. Try again in a moment.'); });
  async function api(path, body, headers = {}, more = {}) {
    const res = await reach(path, body === undefined ? { headers } : {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), ...more
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { data, status: res.status });
    return data;
  }

  // Who a finished game's score goes on the board as. Nobody types anything:
  // signed in, it's the profile (the server checks the token, and the board
  // shows the profile's name and avatar); a guest, the name they're playing
  // under. -> the fields to send with the save, or null for nobody (then the
  // score can't go on the board, and NO_NAME says why).
  const NO_NAME = 'Sign in with ARKS ID to put your score on the leaderboard.';
  // A TV is signed in as itself, not as whoever has the remote, so a score is
  // never saved under the TV's name: the end window asks who played (end-window.js).
  const onTvDevice = () => (typeof TvPlay !== 'undefined' && !!TvPlay.on) ||
    document.documentElement.classList.contains('tv') ||
    (typeof ArcadeProfile !== 'undefined' && ArcadeProfile.arksId && !!ArcadeProfile.arksId().tv);
  function boardWho() {
    const P = typeof ArcadeProfile !== 'undefined' ? ArcadeProfile : null;
    if (!P || onTvDevice()) return null;
    const token = P.token() || null;
    const name = P.name() || '';
    if (!token && !name) return null;
    const me = P.get() || {};
    const guestId = !token && P.guestId ? P.guestId() : undefined;
    return { profileToken: token, name, avatar: me.avatar || undefined, guestId };
  }

  // fmt turns a score into text (a game whose score is a time shows it as a time)
  function renderScores(list, rows, highlightId, fmt) {
    list.innerHTML = '';
    if (!rows.length) {
      list.innerHTML = '<li class="empty">No scores yet. Be the first!</li>';
      return;
    }
    rows.forEach((r, i) => {
      const li = document.createElement('li');
      li.className = (i === 0 ? 'top1' : '') + (r.id === highlightId ? ' me' : '');
      li.innerHTML = '<span class="rk"></span><span class="who"></span><span class="det"></span><span class="pts"></span>';
      li.querySelector('.rk').textContent = `#${i + 1}`;
      const who = li.querySelector('.who');
      if (r.profileName && typeof ArcadeProfile !== 'undefined') {
        who.style.cssText = 'display:flex;align-items:center;gap:6px;width:auto;letter-spacing:0;white-space:nowrap';
        who.append(ArcadeProfile.avatarEl(r.profileAvatar, 22), r.profileName);
      } else who.textContent = r.initials;
      li.querySelector('.det').textContent = r.detail || '';
      li.querySelector('.pts').textContent = fmt ? fmt(r.score) : r.score.toLocaleString('en-US');
      list.appendChild(li);
    });
  }

  async function loadScores(game, board, list, highlightId, headers, fmt) {
    try {
      renderScores(list, await api(`/api/scores/${game}?board=${encodeURIComponent(board || '')}&limit=20`, undefined, headers), highlightId, fmt);
    } catch (e) {
      list.innerHTML = `<li class="empty"></li>`;
      list.firstChild.textContent = e.message;
    }
  }

  // A signed-in profile gets the credit (the server checks its token), and a
  // guest's score goes under their name. On a TV the entry carries the TV's own
  // token and who played (playedBy), from the end window.
  // (more: { keepalive: true } from a page that's going away, so the browser sends it all the same.)
  const saveScore = (game, entry, more) => api(`/api/scores/${game}`, { ...(boardWho() || {}), ...entry }, {}, more);

  // A Start button that's on the page before its game has arrived (a slow connection, a quick remote). A press that
  // early is kept, and ready() presses the button again once the game is here. A clock may start with it, so the
  // press is dropped the moment the person does anything else: another press or key, or leaving the page. It's also
  // dropped after 10 seconds, or when something is open over the button by then.
  function earlyStart(btn) {
    let pressed = 0;
    const drop = () => { pressed = 0; };
    const hidden = () => { if (document.hidden) drop(); };
    const spots = [['pointerdown', drop], ['keydown', drop], ['click', drop], ['visibilitychange', hidden]];
    // (A game controller's press is a click with nothing before it.) The press on Start itself drops first and is
    // kept after, because the button's own click handler runs last.
    spots.forEach(([type, fn]) => document.addEventListener(type, fn, true));
    btn.onclick = () => { pressed = Date.now(); };
    return function ready() {
      spots.forEach(([type, fn]) => document.removeEventListener(type, fn, true));
      if (!pressed || document.hidden || Date.now() - pressed > 10000) return;
      const r = btn.getBoundingClientRect();
      const top = r.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (top && btn.contains(top)) btn.click();
    };
  }

  // An answer that hasn't come after ten seconds counts as lost.
  function soon(asked) {
    let timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('No answer in ten seconds.')), 10000); });
    return Promise.race([asked, late]).finally(() => clearTimeout(timer));
  }
  // What a daily game needs before its puzzle can be found (today's date). A lost answer is asked for once more. One cut
  // off part way comes through as nothing at all, so it counts as lost too.
  async function levels(path) {
    const once = async () => {
      const info = await soon(api(path));
      if (!info.day) throw new Error('No date in the answer.');
      return info;
    };
    try { return await once(); } catch { return once(); }
  }
  // A puzzle saved on this device. -> what the server has, or null when it's gone. Only the server saying so means it's
  // gone: a bad connection is an error, and the puzzle is still there. (One the arcade itself trips over three times
  // is given up on, or nobody could start another.)
  const tripped = new Map();
  async function savedRun(path) {
    try {
      const state = await soon(api(path));
      if (!state.runId) throw new Error('Only part of the answer came.');
      return state;
    } catch (e) {
      if (e.status === 404) return null;
      if (e.status === 500) {
        tripped.set(path, (tripped.get(path) || 0) + 1);
        if (tripped.get(path) >= 3) return null;
      }
      throw e;
    }
  }

  return { $, toast, earlyStart, levels, savedRun, readMs, joke, reach, api, boardWho, onTvDevice, NO_NAME, renderScores, loadScores, saveScore };
})();
