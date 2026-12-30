'use strict';

// Clueless Crosswords: the page. The server (clueless/routes.js) makes the day's
// crosswords (and free play's random ones), keeps the letters, runs the clock,
// decides the time and says which clues to cross off; this
// page draws the grid and the clues, takes taps and keys, and remembers your
// progress on this device. It never has the answers until you've finished
// (or until it asks the server to reveal a square, which costs time).
//
// On a TV (tv.js), the remote's arrows move the highlight from square to
// square, OK picks the square it's on (OK again switches between across and
// down), and the keyboard on the screen types into the picked square.
// Arrowing back up from the keyboard lands on the picked square.

(() => {
  const { $, toast, api } = ArcadeKit;
  const TV = !!(window.ArcadeTV && ArcadeTV.on);
  // [id, name, the shorter name a phone shows]
  const LEVELS = [['mini', 'Mini · 5×5', '👪 Mini 5×5'], ['big', 'Big · 7×7', '🧠 Big 7×7']];
  const MODES = [['daily', '📅 Daily', '📅 Daily'], ['free', '🎲 Free play', '🎲 Free play']];
  const LABEL = { mini: 'Mini', big: 'Big' };
  // The daily's screen title names the level without "Family".
  const DAILY_LABEL = { mini: 'Mini', big: 'Big' };
  const store = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } };
  const recall = (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } };
  const token = () => (typeof ArcadeProfile !== 'undefined' ? ArcadeProfile.token() : null);

  // The home page's Continue row links straight to today's puzzle on a level
  // (clueless.html?level=big).
  const asked = new URLSearchParams(location.search).get('level');
  let level = LABEL[asked] ? asked : LABEL[recall('clueless.level')] ? recall('clueless.level') : 'mini';
  let mode = !LABEL[asked] && recall('clueless.mode') === 'free' ? 'free' : 'daily';
  let today = null;               // the server's date, from /levels
  let penalties = null;           // what help costs, from /levels
  let run = null;                 // what the server said about this puzzle (see view() in routes.js)
  let syncedAt = 0;               // when `run` arrived, for the ticking clock
  let P = null;                   // the puzzle: size, blocks, numbers, across, down
  let letters = [];               // what's typed in each square ('' for empty)
  let pencil = [];                // true where a letter was typed in pencil
  let marks = {};                 // index -> 'wrong' | 'right' | 'revealed'
  let solved = new Set();         // clues the server said to cross off, like '3across'
  let words = [];                 // every clue: { dir, num, cells, clue, el }
  let wordAt = { across: [], down: [] };   // square -> index into words
  let sel = -1;
  let dir = 'across';
  let pencilMode = false;
  let busy = false;
  let pausedForHelp = false;
  let lastTried = '';             // the full grid last sent to Finish, so a wrong one isn't sent twice

  // ---- drawing -------------------------------------------------------------------------
  const cells = [];
  function build() {
    const grid = $('grid');
    grid.replaceChildren();
    cells.length = 0;
    const n = P ? P.size : 5;
    grid.style.setProperty('--n', n);
    $('wrap').style.setProperty('--n', n);
    for (let i = 0; i < n * n; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'gridcell');
      const block = !P || P.blocks[i] === '#';
      b.className = 'cl-cell' + (block && P ? ' block' : '');
      if (P && !block) {
        if (P.numbers[i]) { const s = document.createElement('span'); s.className = 'num'; s.textContent = P.numbers[i]; b.appendChild(s); }
        const t = document.createElement('span'); t.className = 'ltr'; b.appendChild(t);
        b.addEventListener('click', () => tapSquare(i));
        // Coming back to the grid from the keyboard or the tools: back to your square.
        if (TV) b.addEventListener('focus', e => {
          if (!playing() || i === sel || sel < 0) return;
          if (!(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('#grid'))) cells[sel].focus();
        });
      } else {
        b.disabled = true;
        b.tabIndex = -1;
      }
      grid.appendChild(b);
      cells.push(b);
    }
    // The clue lists.
    words = [];
    wordAt = { across: [], down: [] };
    for (const d of ['across', 'down']) {
      const list = $(`${d}List`);
      list.replaceChildren();
      for (const w of (P ? P[d] : [])) {
        const li = document.createElement('li');
        li.innerHTML = '<b></b><span></span>';
        li.firstChild.textContent = w.num;
        li.lastChild.textContent = w.clue;
        const k = words.push({ dir: d, num: w.num, cells: w.cells, clue: w.clue, el: li }) - 1;
        for (const c of w.cells) wordAt[d][c] = k;
        li.addEventListener('click', () => { if (playing()) { dir = d; sel = firstEmpty(words[k]); paint(); } });
        list.appendChild(li);
      }
    }
  }

  const white = i => !!P && i >= 0 && i < P.size * P.size && P.blocks[i] !== '#';
  const current = () => (sel >= 0 ? words[wordAt[dir][sel]] : null);
  const firstEmpty = w => w.cells.find(c => !letters[c]) ?? w.cells[0];

  function paint() {
    const w = current();
    const inWord = new Set(w ? w.cells : []);
    for (let i = 0; i < cells.length; i++) {
      if (!white(i)) continue;
      const c = cells[i];
      c.className = 'cl-cell' + (inWord.has(i) ? ' word' : '') + (i === sel ? ' sel' : '') +
        (pencil[i] && letters[i] ? ' pencil' : '') + (marks[i] ? ` ${marks[i]}` : '');
      c.querySelector('.ltr').textContent = letters[i] || '';
      const where = `${P.numbers[i] ? `${P.numbers[i]}, ` : ''}row ${Math.floor(i / P.size) + 1}, column ${i % P.size + 1}`;
      c.setAttribute('aria-label', `${where}: ${letters[i] || 'empty'}${marks[i] === 'wrong' ? ', wrong' : marks[i] === 'revealed' ? ', revealed' : ''}`);
    }
    // The clue bar and the lists.
    const other = sel >= 0 ? words[wordAt[dir === 'across' ? 'down' : 'across'][sel]] : null;
    for (const x of words) {
      x.el.classList.toggle('on', x === w);
      x.el.classList.toggle('cross', x === other);
      x.el.classList.toggle('done', x.cells.every(c => letters[c]));
      const crossed = solved.has(x.num + x.dir);
      x.el.classList.toggle('solved', crossed);
      x.el.lastChild.setAttribute('aria-label', crossed ? `${x.clue} (solved)` : x.clue);
    }
    document.body.dataset.dir = dir;
    // New board is offered in free play until the first letter goes in.
    $('freeBar').classList.toggle('hidden', !(run && run.free && !run.finished && untouched()));
    if (w) {
      $('clueTag').textContent = `${w.num}${w.dir === 'across' ? 'A' : 'D'}`;
      $('clueText').textContent = w.clue;
      if (playing()) {
        const box = w.el.parentElement;
        // Keep the clue in view in its list without scrolling the page.
        if (box.scrollHeight > box.clientHeight) box.scrollTop = w.el.offsetTop - box.offsetTop - 20;
      }
    } else if (P) {
      $('clueTag').textContent = '';
      $('clueText').textContent = 'Tap a square to see its clue.';
    }
    $('dirBtn').querySelector('small').textContent = dir === 'across' ? 'Across' : 'Down';
    $('dirBtn').querySelector('span').textContent = dir === 'across' ? '→' : '↓';
  }

  // ---- moving around -------------------------------------------------------------------
  function select(i, d = dir) {
    if (!white(i)) return;
    if (wordAt[d][i] === undefined) d = d === 'across' ? 'down' : 'across';
    sel = i; dir = d;
    paint();
  }
  function tapSquare(i) {
    if (!playing()) return;
    closeMenus();
    // Tapping the square you're on switches between across and down.
    if (i === sel) {
      const flip = dir === 'across' ? 'down' : 'across';
      if (wordAt[flip][i] !== undefined) dir = flip;
      paint();
      return;
    }
    select(i);
  }
  function toggleDir() {
    if (!playing() || sel < 0) return;
    const flip = dir === 'across' ? 'down' : 'across';
    if (wordAt[flip][sel] !== undefined) { dir = flip; paint(); }
  }
  // The next (or previous) clue, in the order of the lists: all across, then all down.
  function stepClue(by) {
    if (!playing() || !words.length) return;
    const w = current();
    let k = w ? words.indexOf(w) : -1;
    for (let tries = 0; tries < words.length; tries++) {
      k = (k + by + words.length) % words.length;
      const next = words[k];
      // Skip finished words when there's anything left to fill.
      if (next.cells.some(c => !letters[c]) || letters.every((l, i) => !white(i) || l)) {
        dir = next.dir; sel = firstEmpty(next); paint(); return;
      }
    }
  }
  function move(dr, dc) {
    if (!playing()) return;
    const want = dc ? 'across' : 'down';
    if (sel < 0) { select(words.length ? words[0].cells[0] : -1, want); return; }
    if (dir !== want && wordAt[want][sel] !== undefined) { dir = want; paint(); return; }
    let r = Math.floor(sel / P.size), c = sel % P.size;
    for (;;) {
      r += dr; c += dc;
      if (r < 0 || c < 0 || r >= P.size || c >= P.size) return;
      if (white(r * P.size + c)) { select(r * P.size + c, want); return; }
    }
  }

  // ---- typing ----------------------------------------------------------------------------
  function type(ch) {
    if (!playing() || sel < 0) return;
    Blip.unlock();
    if (marks[sel] !== 'revealed') {
      letters[sel] = ch;
      pencil[sel] = pencilMode;
      delete marks[sel];
      Blip.tone(pencilMode ? 440 : 600, 0.03, { type: 'triangle', volume: 0.04 });
    }
    // On to the next empty square in this word, or the next word that needs filling.
    const w = current();
    const at = w.cells.indexOf(sel);
    const after = w.cells.slice(at + 1).find(c => !letters[c]);
    const before = w.cells.slice(0, at).find(c => !letters[c]);
    if (after !== undefined) sel = after;
    else if (at + 1 < w.cells.length && before === undefined) sel = w.cells[at + 1];
    else if (before !== undefined) sel = before;
    else stepClue(1);
    changed();
  }
  function erase() {
    if (!playing() || sel < 0) return;
    const w = current();
    let i = sel;
    if (!letters[i] || marks[i] === 'revealed') {
      const at = w.cells.indexOf(i);
      if (at > 0) i = w.cells[at - 1];
      sel = i;
    }
    if (marks[i] !== 'revealed') { letters[i] = ''; pencil[i] = false; delete marks[i]; }
    changed();
  }

  const untouched = () => letters.every(l => !l) && !Object.keys(marks).length;

  function changed() {
    // A clue with an empty square can't be solved, so it comes off at once;
    // anything else waits for the server's word.
    for (const x of words) if (x.cells.some(c => !letters[c])) solved.delete(x.num + x.dir);
    save();
    paint();
    askSolved();
    const full = letters.every((l, i) => !white(i) || l);
    const g = gridText();
    if (full && g !== lastTried) finish();
  }
  const gridText = () => letters.map((l, i) => (white(i) ? l || '.' : '#')).join('');

  // ---- this device's copy of your progress --------------------------------------------------
  const progressKey = id => `clueless.progress.${id}`;
  const currentKey = (day, lv) => `clueless.current.${day}.${lv}`;
  const freeKey = lv => `clueless.current.free.${lv}`;
  // Playing a daily crossword as a profile, the letters also go to the arcade (a
  // moment after the last one typed, and when you leave), so they follow you to
  // another device. `unsent` in this device's copy means the arcade hasn't got the
  // latest yet; that copy wins next time, so letters typed with no signal aren't lost.
  const SYNC_AFTER_MS = 1500;
  let version = 0, sentVersion = 0, sendTimer = 0;
  const unsent = () => version !== sentVersion;
  const keepHere = () => store(progressKey(run.runId), JSON.stringify({ letters, pencil, marks, solved: [...solved], unsent: !!run.syncs && unsent() }));
  function save() {
    if (!run) return;
    if (run.syncs) { version++; clearTimeout(sendTimer); sendTimer = setTimeout(send, SYNC_AFTER_MS); }
    keepHere();
  }
  const progressBody = () => ({ letters, pencil, profileToken: token() });
  async function send() {
    if (!run || !run.syncs || run.finished || !unsent() || !token()) return;
    const id = run.runId, v = version;
    try {
      await api(`/api/clueless/run/${id}/progress`, progressBody());
      if (run && run.runId === id) { sentVersion = v; keepHere(); }
    } catch { /* tries again with the next letter, or when you leave */ }
  }
  function load(state) {
    P = state.puzzle;
    const n = P.size * P.size;
    letters = new Array(n).fill('');
    pencil = new Array(n).fill(false);
    marks = {};
    solved = new Set();
    version = 0; sentVersion = 0; clearTimeout(sendTimer);
    let local = null;
    try { local = JSON.parse(recall(progressKey(state.runId), 'null')); } catch { /* start clean */ }
    if (!(local && Array.isArray(local.letters) && local.letters.length === n)) local = null;
    // The arcade's copy (another device may have moved on), unless this device has
    // letters the arcade never got.
    const server = state.syncs && state.progress && Array.isArray(state.progress.letters) && state.progress.letters.length === n ? state.progress : null;
    const useLocal = !!local && (!server || !!local.unsent);
    const from = useLocal ? local : server;
    if (from) {
      letters = from.letters.map((l, i) => (white(i) && /^[A-Z]$/.test(l) ? l : ''));
      if (Array.isArray(from.pencil)) pencil = from.pencil.map(Boolean);
      if (useLocal && local.marks && typeof local.marks === 'object') marks = local.marks;
      if (useLocal && Array.isArray(local.solved)) solved = new Set(local.solved.map(String));
    }
    if (useLocal && local.unsent && state.syncs) { version = 1; sendTimer = setTimeout(send, 300); }
    applyRevealed(state.revealed);
    // Clear out older days' saved progress so it doesn't pile up.
    try {
      for (let k = localStorage.length - 1; k >= 0; k--) {
        const key = localStorage.key(k) || '';
        const m = /^clueless\.current\.(\d{4}-\d{2}-\d{2})\./.exec(key);
        if (m && m[1] < state.day) { store(progressKey(recall(key)), null); store(key, null); }
      }
    } catch { /* unavailable */ }
    store(state.free ? freeKey(state.level) : currentKey(state.day, state.level), state.runId);
    lastTried = '';
    build();
    sel = -1;
    dir = 'across';
    if (words.length) select(firstEmpty(words[0]), 'across');
  }
  function applyRevealed(map) {
    for (const [i, l] of Object.entries(map || {})) { letters[i] = l; pencil[i] = false; marks[i] = 'revealed'; }
  }

  // ---- crossing off solved clues ------------------------------------------------------------
  // The page doesn't know the answers, so it asks the server which clues are
  // solved whenever a word (or, on the adults' crossword, a whole row or
  // column) is full. It waits a moment so typing fast doesn't ask every time.
  let solvedTimer = 0;
  function askSolved() {
    clearTimeout(solvedTimer);
    if (!playing()) return;
    const full = words.some(x => x.cells.every(c => letters[c]));
    if (!full) { if (solved.size) { solved.clear(); save(); paint(); } return; }
    const id = run.runId;
    solvedTimer = setTimeout(async () => {
      if (!run || run.runId !== id || !playing()) return;
      const sent = gridText();
      try {
        const r = await runApi('/solved', { grid: sent });
        if (!run || run.runId !== id || gridText() !== sent) return;
        const now = new Set([...r.across.map(n => n + 'across'), ...r.down.map(n => n + 'down')]);
        const fresh = [...now].some(k => !solved.has(k));
        solved = now;
        if (fresh) Blip.tone(880, 0.06, { type: 'triangle', volume: 0.04 });
        save();
        paint();
      } catch { /* the lists just stay as they were */ }
    }, 350);
  }

  // ---- talking to the server ----------------------------------------------------------------
  const runApi = (path, body = {}) => api(`/api/clueless/run/${run.runId}${path}`, body);
  function took(state) {
    run = state;
    syncedAt = Date.now();
    tick();
    return state;
  }
  const playing = () => !!run && !run.paused && !run.finished && !busy;

  let opening = 0;
  let here = false;               // the levels have answered, or been given up on
  let looked = false;             // a puzzle already under way on this device has been looked for
  async function openLevel(lv, md = mode) {
    const ticket = ++opening;
    level = lv; mode = md;
    store('clueless.level', lv);
    store('clueless.mode', md);
    paintLevels();
    // Until the levels answer, today's date isn't known, so a puzzle already under way can't be found: starting now
    // would put a new one over it. The choice is kept, and this runs again once they're here.
    if (!here) return;
    ArcadeEnd.clear();
    document.body.dataset.state = 'ready';
    run = null; P = null; letters = []; marks = {}; solved = new Set(); sel = -1;
    build();
    paint();
    $('freeBar').classList.add('hidden');
    $('clueTag').textContent = '';
    $('clueText').textContent = 'Tap Start to see the first clue.';
    tick();
    // Picking up where you left off on this device: today's puzzle if it was
    // started today, or the free play crossword you were on.
    const key = md === 'free' ? freeKey(lv) : today && currentKey(today, lv);
    const had = key && recall(key);
    looked = !!key && !had;
    if (had) {
      try {
        const state = await ArcadeKit.savedRun(`/api/clueless/run/${had}`);
        if (ticket !== opening) return;
        looked = true;
        if (!state) throw new Error('gone');
        if (!(md === 'free' && state.finished)) {
          load(state);
          took(state);
          showState();
          return;
        }
      } catch { /* gone: start fresh */ }
      if (ticket === opening && looked) store(key, null);
    }
    if (ticket !== opening) return;
    if (md === 'free') {
      cover(`Free play: ${LABEL[lv]}`, 'You get a random crossword at this level, just for fun. Your time won\'t go on the leaderboard, because everyone gets a different one.', 'Start', begin, { html: true });
      return;
    }
    const blurb = lv === 'mini'
      ? 'A quick 5 by 5 crossword with family-friendly clues. Everyone gets the same one today, so you can race each other.'
      : 'A bigger 7 by 7 crossword with trickier clues. Everyone gets the same one today, so you can race each other.';
    cover(`📅 Daily challenge: ${DAILY_LABEL[lv]}`, `${blurb} The clock starts when you tap Start. Want a different one? Pick Free play.`, 'Start', begin);
  }

  // Free play's New board: drop the crossword you haven't touched yet and
  // start another at the same level.
  async function newBoard() {
    if (!run || !run.free || run.finished || !untouched() || busy) return;
    const old = run.runId;
    await begin();
    if (run && run.runId !== old) {
      store(progressKey(old), null);
      toast('Here\'s a new one.', 1500);
    }
  }
  $('newBoardBtn').addEventListener('click', newBoard);

  const NOT_HERE = 'Your puzzle didn\'t load. Check your connection, then try again.';
  async function begin() {
    if (busy) return;
    busy = true;
    let ticket = opening;
    try {
      // A puzzle already under way couldn't be looked for (today's date never came, or the connection dropped). It is
      // now, before a new one could be put over it.
      if (!looked) {
        $('coverBtn').textContent = 'Loading…';
        if (!today) learn(await ArcadeKit.levels('/api/clueless/levels').catch(() => { throw new Error(NOT_HERE); }));
        if (ticket !== opening) return;
        await openLevel(level);
        if (ticket + 1 !== opening) return;
        if (!looked) throw new Error(NOT_HERE);
        ticket = opening;
        if (run) { busy = false; if (run.paused) await setPaused(false); else if (!run.finished) showState(); return; }
      }
      const state = await api('/api/clueless/start', mode === 'free' ? { level, free: true } : { level, profileToken: token() });
      if (state.level !== level || ticket !== opening) return;
      today = state.day;
      load(state);
      took(state);
      busy = false;
      if (state.paused) await setPaused(false);
      showState();
      if (window.ArcadeStats) ArcadeStats.play();
      Blip.unlock();
    } catch (e) {
      toast(e.message, 4000);
      if ($('coverBtn').textContent === 'Loading…') $('coverBtn').textContent = 'Start';
    } finally { busy = false; }
  }

  function showState() {
    paint();
    if (run.finished) { $('cover').classList.add('hidden'); showOver(); return; }
    if (run.paused) {
      cover('Paused', 'The time is paused. Game board will remain hidden until you\'re back.', 'Keep going', () => setPaused(false));
    } else {
      $('cover').classList.add('hidden');
      document.body.dataset.state = 'playing';
      askSolved();
      // On a TV the highlight starts on your square, and a puzzle counts as a game being played.
      if (TV) {
        ArcadeTV.played();
        if (sel < 0 && words.length) select(firstEmpty(words[0]));
        if (sel >= 0) requestAnimationFrame(() => cells[sel].focus());
      }
    }
    paintPause();
  }

  // { html: true } is only for our own fixed text with a <b> in it, never for anything a player typed.
  function cover(title, text, button, onTap, { html = false } = {}) {
    $('coverTitle').textContent = title;
    if (html) $('coverText').innerHTML = text; else $('coverText').textContent = text;
    $('coverBtn').textContent = button;
    $('coverBtn').onclick = onTap;
    $('cover').classList.remove('hidden');
  }

  async function setPaused(on, { quiet = false } = {}) {
    if (!run || run.finished || !!run.paused === on) return;
    try {
      took(await runApi(on ? '/pause' : '/resume'));
      if (!quiet) showState();
    } catch (e) { if (!quiet) toast(e.message); }
  }
  function paintPause() {
    $('pauseBtn').textContent = run && run.paused ? '▶' : '⏸';
    $('pauseBtn').title = run && run.paused ? 'Keep going' : 'Pause';
  }

  const secs = ms => `${Math.round(ms / 1000)} seconds`;
  async function checkIt(scope) {
    closeMenus();
    if (!playing()) return;
    if (scope !== 'puzzle' && sel < 0) { toast('Tap a square first.'); return; }
    busy = true;
    try {
      const r = await runApi('/check', { scope, index: sel, dir, grid: gridText() });
      took(r);
      const wrong = new Set(r.wrong);
      for (const i of r.checked) {
        if (marks[i] === 'revealed') continue;
        if (wrong.has(i)) marks[i] = 'wrong';
        else if (letters[i]) marks[i] = 'right';
      }
      const empty = scope === 'square' && !r.cost;      // no letter there, so there was nothing to check
      const what = scope === 'puzzle' ? 'the puzzle' : scope === 'word' ? 'this word' : 'this square';
      toast(empty ? 'There\'s no letter in that square yet, so nothing was added.' : r.wrong.length
        ? `${scope === 'square' ? 'That letter is wrong' : `${r.wrong.length} letter${r.wrong.length === 1 ? ' is' : 's are'} wrong in ${what}`}, marked in red with a slash. That added ${secs(r.cost)}.`
        : `${scope !== 'square' ? `Everything you've filled in so far in ${what} is right` : 'That letter is right'}. That added ${secs(r.cost)}.`, 3500);
      if (r.wrong.length) Blip.tone(180, 0.12, { type: 'square', volume: 0.04 });
    } catch (e) { toast(e.message); }
    busy = false;
    save();
    paint();
  }

  async function revealIt(scope) {
    closeMenus();
    if (!playing()) return;
    if (sel < 0) { toast('Tap a square first.'); return; }
    busy = true;
    try {
      const r = await runApi('/reveal', { scope, index: sel, dir });
      took(r);
      applyRevealed(r.letters);
      toast(r.cost ? `Revealed. That added ${secs(r.cost)}.` : 'That was already revealed, so nothing was added.', 3000);
    } catch (e) { toast(e.message); }
    busy = false;
    changed();
  }

  async function finish() {
    if (!run || run.finished || busy) return;
    busy = true;
    const g = gridText();
    lastTried = g;
    try {
      const r = await runApi('/finish', { grid: g });
      took(r);
      busy = false;
      if (r.answers) letters = letters.map((l, i) => (white(i) ? r.answers[i] : ''));
      solved = new Set(words.map(x => x.num + x.dir));
      pencil = pencil.map(() => false);
      Blip.tune([[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.25]], { type: 'triangle', volume: 0.06 });
      if (window.Fx) { Fx.burst({ count: 160, coins: 20 }); Fx.banner('Solved!', clock(r.timeMs)); }
      showState();
    } catch (e) {
      busy = false;
      toast(e.message, 4500);
    }
  }

  // ---- the clock ---------------------------------------------------------------------------------
  const clock = ms => {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
  };
  function tick() {
    let play = 0, pen = 0;
    if (run) {
      play = run.finished ? run.timeMs - run.penaltyMs : run.playMs + (run.paused ? 0 : Date.now() - syncedAt);
      pen = run.penaltyMs;
    }
    $('clock').textContent = clock(play + pen);
    $('penalty').textContent = pen ? `+${clock(pen)}` : '0:00';
    $('dayLabel').textContent = run && run.free ? 'Free play' : run ? new Date(`${run.day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      : mode === 'free' ? 'Free play' : 'Today';
    $('funLine').classList.toggle('hidden', !(run && run.unscored));
    Blip.musicPlaying(!!run && !run.paused && !run.finished);
  }
  setInterval(tick, 500);

  // ---- solved ----------------------------------------------------------------------------------
  function helpLine(r) {
    const bits = [];
    if (r.checks) bits.push(`${r.checks} check${r.checks === 1 ? '' : 's'}`);
    if (r.reveals) bits.push(`${r.reveals} letter${r.reveals === 1 ? '' : 's'} revealed`);
    return bits.join(', ');
  }
  // The shared end window (end-window.js): the time saves by itself, under the profile or the
  // guest's name (on a TV, whoever is picked under "Who played?").
  function showOver() {
    document.body.dataset.state = 'over';
    sel = -1;
    marks = Object.fromEntries(Object.entries(marks).filter(([, m]) => m === 'revealed'));
    paint();
    const help = helpLine(run);
    const id = run.runId, lv = run.level, free = !!run.free;
    const other = async () => {
      if (free) {
        store(freeKey(level), null);
        await openLevel(level, 'free');
        begin();
      } else openLevel(level === 'mini' ? 'big' : 'mini');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    ArcadeEnd.show({
      title: `${free ? 'Free play ' : ''}${LABEL[lv]} solved! 🎉`,
      score: clock(run.timeMs),
      detail: help ? `You solved it in ${clock(run.timeMs - run.penaltyMs)}, and help added ${clock(run.penaltyMs)} (${help}).` : 'No help used. That\'s a clean solve!',
      save: run.saved || free || run.unscored ? null : async who => {
        const r = await api(`/api/clueless/run/${id}/save`, who);
        if (run && run.runId === id) run.saved = true;
        return { rank: r.dayRank, where: `in ${LABEL[lv]} for today`, id: r.id };
      },
      noSave: run.saved ? 'Your time is on the leaderboard.'
        : free ? 'Only the daily challenge goes on the leaderboard, because everyone gets the same crossword.'
        : "Just for fun, this try won't be scored",
      scores: timesBoard(lv),
      // Free play goes again with a new crossword; the daily one is once a day, so the other level is the way on.
      again: free ? other : null,
      extra: free ? null : { label: 'Try the other one', run: other }
    });
  }
  // Today's and every day's fastest times on one crossword, for the end window.
  function timesBoard(lv) {
    return {
      tabs: [{ id: 'day', label: 'Today' }, { id: 'all', label: 'Overall' }], tab: 'day',
      load: async scope => (await api(`/api/clueless/board?level=${lv}&scope=${scope}&limit=20`)).map(r => ({
        id: r.id, name: r.profileName || r.initials, avatar: r.profileAvatar, score: clock(r.timeMs),
        detail: scope === 'all' ? niceDay(r.day) : helpLine(r) || 'no help'
      }))
    };
  }

  // ---- fastest times -------------------------------------------------------------------------
  let boardLevel = level, boardScope = 'day';
  function tabs(box, items, now, onPick) {
    box.innerHTML = '';
    for (const [id, label, short] of items) {
      const b = document.createElement('button');
      if (short) {
        const l = document.createElement('span'), s = document.createElement('span');
        l.className = 'long'; l.textContent = label;
        s.className = 'short'; s.textContent = short;
        b.append(l, s);
        b.setAttribute('aria-label', label);
      } else b.textContent = label;
      b.setAttribute('aria-pressed', String(id === now));
      b.onclick = () => onPick(id);
      box.appendChild(b);
    }
  }
  async function openScores(lv = level, scope = boardScope, highlightId) {
    boardLevel = lv; boardScope = scope;
    tabs($('scoreLevels'), Object.entries(LABEL), lv, id => openScores(id, boardScope));
    tabs($('scoreScope'), [['day', 'Today'], ['all', 'All time']], scope, id => openScores(boardLevel, id));
    $('scoreNote').textContent = scope === 'day'
      ? 'Today\'s crossword is the same for everyone. Only your first finish of the day counts, and a new one arrives at midnight.'
      : 'The fastest times on this crossword from every day so far.';
    $('scores').classList.remove('hidden');
    const list = $('scoreList');
    list.innerHTML = '<li class="empty">Loading…</li>';
    try {
      const rows = await api(`/api/clueless/board?level=${lv}&scope=${scope}&limit=20`);
      ArcadeKit.renderScores(list, rows.map(r => ({ ...r, score: 0, detail: scope === 'all' ? niceDay(r.day) : helpLine(r) || 'no help' })), highlightId);
      list.querySelectorAll('li .pts').forEach((el, k) => { el.textContent = clock(rows[k].timeMs); });
      if (!rows.length) list.firstChild.textContent = scope === 'day' ? 'Nobody has finished this one today. Be the first!' : 'No times yet. Be the first!';
    } catch (e) {
      list.innerHTML = '<li class="empty"></li>';
      list.firstChild.textContent = e.message;
    }
  }
  const niceDay = d => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  $('scoresBtn').addEventListener('click', () => openScores(level, 'day'));
  $('scoresClose').addEventListener('click', () => $('scores').classList.add('hidden'));
  $('scores').addEventListener('click', e => { if (e.target === $('scores')) $('scores').classList.add('hidden'); });

  // ---- levels, tools and the keyboard ------------------------------------------------------------
  function paintLevels() {
    tabs($('levelSeg'), LEVELS, level, id => { if (id !== level) openLevel(id, mode); });
    tabs($('modeSeg'), MODES, mode, id => { if (id !== mode) openLevel(level, id); });
  }
  function setPencil(on) {
    pencilMode = on;
    $('pencilBtn').setAttribute('aria-pressed', String(on));
    $('pencilBtn').querySelector('small').textContent = on ? 'Pencil on' : 'Pencil off';
  }
  function closeMenus() {
    for (const [btn, menu] of [['checkBtn', 'checkMenu'], ['revealBtn', 'revealMenu']]) {
      $(menu).classList.add('hidden');
      $(btn).setAttribute('aria-expanded', 'false');
    }
  }
  function toggleMenu(btn, menu) {
    const open = $(menu).classList.contains('hidden');
    closeMenus();
    if (!open || !playing()) return;
    $(menu).classList.remove('hidden');
    $(btn).setAttribute('aria-expanded', 'true');
  }
  $('checkBtn').addEventListener('click', e => { e.stopPropagation(); toggleMenu('checkBtn', 'checkMenu'); });
  $('revealBtn').addEventListener('click', e => { e.stopPropagation(); toggleMenu('revealBtn', 'revealMenu'); });
  document.querySelectorAll('[data-check]').forEach(b => b.addEventListener('click', () => checkIt(b.dataset.check)));
  document.querySelectorAll('[data-reveal]').forEach(b => b.addEventListener('click', () => revealIt(b.dataset.reveal)));
  document.addEventListener('click', e => { if (!e.target.closest('.cl-menu-wrap')) closeMenus(); });
  $('pencilBtn').addEventListener('click', () => setPencil(!pencilMode));
  $('dirBtn').addEventListener('click', toggleDir);
  $('currentClue').addEventListener('click', toggleDir);
  $('prevClue').addEventListener('click', () => stepClue(-1));
  $('nextClue').addEventListener('click', () => stepClue(1));
  $('pauseBtn').addEventListener('click', () => { if (run && !run.finished) setPaused(!run.paused); });

  // The keyboard on the page, for phones.
  for (const row of ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM⌫']) {
    const r = document.createElement('div');
    r.className = 'row';
    for (const k of row) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cl-key' + (k === '⌫' ? ' wide' : '');
      b.textContent = k;
      b.setAttribute('aria-label', k === '⌫' ? 'Erase' : k);
      b.dataset.key = k;
      b.addEventListener('click', () => (k === '⌫' ? erase() : type(k)));
      r.appendChild(b);
    }
    $('keys').appendChild(r);
  }

  // A laptop's keyboard.
  window.addEventListener('keydown', e => {
    if ((e.target.closest && e.target.closest('input, textarea, select')) || help.isOpen) return;
    if (!$('scores').classList.contains('hidden')) { if (e.key === 'Escape') $('scores').classList.add('hidden'); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === 'Escape') { closeMenus(); return; }
    if (!playing()) return;
    // On a TV the arrows move the highlight (which picks the square), and OK
    // presses what it's on: a square, a key on the screen, a tool.
    if (TV && ['Enter', ' ', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k) && e.target.closest && e.target.closest('button, a')) return;
    if (/^[a-zA-Z]$/.test(k)) { e.preventDefault(); type(k.toUpperCase()); return; }
    if (k === 'Backspace' || k === 'Delete') { e.preventDefault(); erase(); return; }
    if (k === ' ') { e.preventDefault(); toggleDir(); return; }
    if (k === 'Tab' || k === 'Enter') { e.preventDefault(); stepClue(e.shiftKey ? -1 : 1); return; }
    const arrow = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
    if (arrow) { e.preventDefault(); move(...arrow); }
  });

  // Leaving the page (another app, another tab, closing it) pauses the clock.
  function away() {
    if (!run || run.paused || run.finished) return;
    if (run.syncs && unsent() && token()) {
      clearTimeout(sendTimer);
      try {
        fetch(`/api/clueless/run/${run.runId}/progress`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(progressBody()) });
        sentVersion = version;
      } catch { /* the device copy stays marked unsent */ }
    }
    run.paused = true;
    try { fetch(`/api/clueless/run/${run.runId}/pause`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: '{}' }); } catch { /* best effort */ }
    showState();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
  window.addEventListener('pagehide', away);
  Blip.muteButton($('muteBtn'));
  Blip.musicButton($('musicBtn'));
  Blip.music('clueless');

  // ---- how to play ------------------------------------------------------------------------------------
  const help = Tutorial.create('clueless', [
    {
      emoji: '📰', title: 'A crossword a day',
      html: `<p>Every day there are two small crosswords, and they're the <b>same for everyone</b>, so the family can race each other. New ones arrive at midnight.</p>
        <table>
          <tr><td>👪 Mini</td><td>A 5 by 5 crossword with easy clues that kids can solve too.</td></tr>
          <tr><td>🧠 Big</td><td>A 7 by 7 crossword with longer words and some trickier clues.</td></tr>
        </table>
        <p>Want more? <b>🎲 Free play</b> gives you a different one every time. Those times don't go on the leaderboard.</p>`
    },
    {
      emoji: '👆', title: 'Filling it in',
      html: `<p>Tap a square and type. <b>Tap the same square again</b> to switch between across and down.</p>
        <p>The ‹ and › arrows beside the clue go to the previous or next one, or you can tap any clue in the lists. On a phone, the lists are under <b>📋 All the clues</b> in the menu.</p>
        <p>Not sure about a word? Turn on <b>Pencil</b> and your letters go in gray, as a reminder to come back to them.</p>
        <table>
          <tr><td>⌨️ Keyboard</td><td><b>Arrows</b> move, <b>Space</b> switches direction, <b>Tab</b> goes to the next clue and <b>Backspace</b> erases.</td></tr>
        </table>`
    },
    {
      emoji: '✅', title: 'Crossing off clues',
      html: `<p>Clues you've solved are crossed off for you.</p>
        <table>
          <tr><td>👪 Mini</td><td>A clue is crossed off as soon as its word is right.</td></tr>
          <tr><td>🧠 Big</td><td>A clue waits until its <b>whole line</b> is right. That's every square in the row for an across clue, and every square in the column for a down clue.</td></tr>
        </table>`
    },
    {
      emoji: '⏱️', title: 'The clock and the leaderboard',
      html: `<p>The clock starts when you tap <b>Start</b>. <b>Pause</b>, or leaving the page, stops it and hides the grid until you're back.</p>
        <p>Once every square is right, you're done. Only your <b>first finish of the day</b> counts for the 🏆 leaderboard.</p>`
    },
    {
      emoji: '💡', title: 'Getting help costs time',
      html: `<table>
          <tr><td>✔️ Check</td><td>Marks wrong letters in red.</td></tr>
          <tr><td>👁️ Reveal</td><td>Fills in the right letters for you.</td></tr>
        </table>
        <p>Both add seconds to your time. Tap one to see how many.</p>`
    }
  ], { onClose: () => { if (pausedForHelp) { pausedForHelp = false; setPaused(false); } } });
  $('helpBtn').addEventListener('click', () => {
    if (run && !run.paused && !run.finished) { pausedForHelp = true; setPaused(true); }
    help.open();
  });

  // Back: the puzzle being worked on is paused (the clock stops and your
  // progress is kept, so nothing needs asking), and from the paused puzzle,
  // or one that's done, Back goes to the arcade.
  ArcadeBack.setup({ atMenu: () => !run || !!run.paused || !!run.finished, back: () => setPaused(true) });
  // For the TV's screen saver (tv-idle.js): the clock stops while How to play is up, so that's only a page to read.
  TvIdle.page(() => playing() && !Tutorial.open);
  TvIdle.waits(() => (playing() ? 'crossword' : null));

  // ---- the page's shape --------------------------------------------------------------------------------
  // Off the TV, the grid and everything you play with are grouped into two columns
  // (clueless.css lays them out: side by side on a computer, stacked on a phone). The
  // grid sits in a box that takes the free space; the grid stays square inside it, so
  // its letters keep sizing themselves from the grid's own width. The TV arranges the
  // page its own way, so it's left alone there.
  if (!TV) {
    const stage = document.createElement('div'); stage.className = 'cl-stage';
    const fit = document.createElement('div'); fit.className = 'cl-fit';
    const side = document.createElement('div'); side.className = 'cl-side';
    const wrap = $('wrap');
    wrap.before(stage);
    fit.appendChild(wrap);
    side.append(...[document.querySelector('.cl-picks'), document.querySelector('body > .hud'), $('clueBar'), $('freeBar'),
      document.querySelector('.cl-legend'), $('tools'), $('keys'), ...document.querySelectorAll('body > .keys-hint'), $('lists')].filter(Boolean));
    stage.append(fit, side);
    // The clue lists, in the top bar's menu on a phone, open over the game.
    const showClues = on => document.body.classList.toggle('cl-clues-open', on);
    $('cluesMenuBtn').onclick = () => showClues(true);
    $('cluesClose').onclick = () => showClues(false);
    // Picking a clue goes to it on the grid, so the list gets out of the way.
    $('lists').addEventListener('click', e => { if (e.target.closest('li')) showClues(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('cl-clues-open')) showClues(false); });
  }

  // ---- start -----------------------------------------------------------------------------------------
  const ready = ArcadeKit.earlyStart($('coverBtn'));   // Start pressed before the puzzle is here
  setPencil(false);
  paintLevels();
  build();
  function learn(info) {
    today = info.day;
    penalties = info.penalties;
    const s = ms => `+${Math.round(ms / 1000)}s`;
    $('costCheckSquare').textContent = s(penalties.checkSquare);
    $('costCheckWord').textContent = s(penalties.checkWord);
    $('costCheckPuzzle').textContent = s(penalties.checkPuzzle);
    document.querySelectorAll('.cost-reveal').forEach((el, k) => { el.textContent = k ? `${s(penalties.reveal)} a letter` : s(penalties.reveal); });
  }
  ArcadeKit.levels('/api/clueless/levels').then(learn).catch(() => {}).finally(() => { here = true; return openLevel(level); }).then(ready);
})();
