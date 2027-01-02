'use strict';

// Spin & Solve: spin the wheel, call a consonant, buy vowels, solve the
// phrase. Solo plays for the high-score board; 2-4 players share a device, or
// each play from their own (a lobby, further down).
//
// The game runs on the server (spinsolve/game.js), which spins the wheel,
// keeps the answer and decides every score. This page draws what it says:
// hidden letters come as _ on the board until the round is over.
//
// On a TV (tv.js), the game shows big and the remote is passed around: the
// arrows move between Spin, Buy a vowel and Solve and across the letters, OK
// presses, and solving uses a keyboard on the screen. On a kids' TV
// an adult opens the adult puzzles from their own device.

(() => {
  const { $, toast } = ArcadeKit;
  // A request the arcade never answered says so in words a person knows (the browser's own is "Failed to fetch").
  const api = (...args) => ArcadeKit.api(...args).catch(e => {
    throw e.status ? e : new Error('That didn\'t work. Try again in a moment.');
  });
  const TV = !!(window.ArcadeTV && ArcadeTV.on);
  const VOWELS = 'AEIOU';
  const VOWEL_COST = 250;
  const MAX_STRIKES = 3;      // solo: three misses and the round is lost
  const COLS = 12;

  // Each wedge's label letters, so they can be turned the right way up.
  const wheelLabels = [];
  // A wedge in the bottom half of the wheel (where it sits now) would show its
  // letters upside down, so they're turned around and stacked the other way,
  // reading top to bottom from the middle out. Called when the wheel stops.
  function orientLabels() {
    for (const set of wheelLabels) {
      const at = ((set.mid + S.rotation) % 360 + 360) % 360;
      const flip = at > 90 && at < 270;
      for (const { el, k } of set.texts) {
        const y = -88 + (flip ? set.n - 1 - k : k) * set.step;
        el.setAttribute('y', String(y));
        if (flip) el.setAttribute('transform', `rotate(180 0 ${y})`);
        else el.removeAttribute('transform');
      }
    }
  }

  // 24 wedges, clockwise from the top.
  const WEDGES = [500, 900, 300, 650, 'BANKRUPT', 400, 700, 350, 550, 800, 'LOSE A TURN', 450,
    600, 1000, 300, 500, 750, 400, 850, 350, 500, 600, 450, 700];
  // Each wedge color is a gradient from a bright core to a deep edge.
  const WEDGE_COLORS = [
    ['#ff8fc8', '#ff2e8c', '#8a0f4a'], ['#ffe27a', '#ffb800', '#8a5a00'], ['#7cc4ff', '#1f7bff', '#0b2f7a'],
    ['#7dffc0', '#14d27a', '#06603a'], ['#c9a6ff', '#8a4dff', '#3b1680'], ['#ffb27a', '#ff6a1f', '#7a2a05']
  ];
  const LED_COUNT = 36;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = ms => new Promise(r => setTimeout(r, reducedMotion ? Math.min(ms, 60) : ms));
  const SLICE = 360 / WEDGES.length;

  const S = {
    mode: 'solo', names: [typeof ArcadeProfile !== 'undefined' && !TV ? ArcadeProfile.name() : '', ''], rounds: 3, players: [], cur: 0, round: 0, puzzle: null,
    used: new Set(), strikes: 0, wedge: null, busy: false, rotation: 0, run: null, state: null,
    config: null, level: 'kids', pack: 'all', banter: null,
    room: null, snap: null, clk: null, ownMove: null, hostWas: '', line: '', endFor: '', seq: 0, moves: [], showing: false, playing: false, acting: 0, nonce: '', own: null, es: null, findTimer: null, detailsCode: '', lobbyChat: null,
    turnSecs: 45, timeLeft: 0, clock: null, idleSince: 0, jokedThisTurn: false, heckledThisRound: false, heckling: false,
    pin: TV ? '' : (() => { try { return sessionStorage.getItem('spin.adultPin') || ''; } catch { return ''; } })(),
    adultOk: !TV && (() => { try { return sessionStorage.getItem('spin.adultOk') === 'yes'; } catch { return false; } })()
  };
  const pinHeaders = () => (S.pin ? { 'X-Adult-Pin': S.pin } : {});
  const levelInfo = id => (S.config ? S.config.levels.find(l => l.id === id) : null) || { id: 'kids', label: 'Family', adult: false, builtin: 0 };
  const isAdult = () => levelInfo(S.level).adult;
  // On a TV, adult puzzles need the TV's adult pass, and a kids' TV needs an adult to open them first.
  const unlocked = () => (TV ? ArcadeTV.adult() && !!S.pin : S.config && S.config.adultRequiresPin ? !!S.pin : S.adultOk);
  const solo = () => S.players.length === 1;
  const money = n => '$' + n.toLocaleString('en-US');
  const letters = s => s.replace(/[^A-Z]/g, '');

  // ---- setup --------------------------------------------------------------------

  // Game mode: Solo plays the first name alone; Multiplayer-Shared device shows
  // the names list, with 2 to 4 players taking turns on this device.
  // Create a game lobby uses the same choices (puzzles, rounds, timer) for a game
  // on several devices; List Hosted Games is a screen of its own.
  function setMode(mode) {
    if (mode === 'find') return openFind();
    S.mode = ['local', 'host'].includes(mode) ? mode : 'solo';
    for (const b of $('modeSeg').querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode));
    if (S.mode === 'local') while (S.names.length < 2) S.names.push('');
    $('soloSetup').classList.toggle('hidden', S.mode !== 'solo');
    $('localSetup').classList.toggle('hidden', S.mode !== 'local');
    $('hostSetup').classList.toggle('hidden', S.mode !== 'host');
    // With a profile, your name comes from it.
    $('hostNameRow').classList.toggle('hidden', !!profileHeaders()['X-Profile-Token']);
    if (S.mode === 'host' && !$('hostName').value) $('hostName').value = S.names[0] || '';
    $('goBtn').textContent = S.mode === 'host' ? 'Create lobby' : 'Let\'s play';
    renderNames();
  }

  // Solo has one name box too (never on a TV, which picks who played at the end), so a
  // guest plays under the name they chose instead of "Player 1". It's the first name of
  // the list, so it carries over to Multiplayer-Shared device and back.
  function renderSoloName() {
    const box = $('soloName');
    box.innerHTML = '';
    if (S.mode !== 'solo' || TV) return;
    const row = document.createElement('div');
    row.className = 'name-row';
    row.innerHTML = '<input maxlength="12" placeholder="Player 1">';
    const input = row.querySelector('input');
    input.value = S.names[0] || '';
    input.addEventListener('input', () => { S.names[0] = input.value; });
    box.appendChild(row);
  }

  function renderNames() {
    renderSoloName();
    const list = $('nameList');
    list.innerHTML = '';
    if (S.mode !== 'local') return;
    S.names.forEach((n, i) => {
      const row = document.createElement('div');
      row.className = 'name-row';
      row.innerHTML = `<input maxlength="12" placeholder="Player ${i + 1}"><button title="Remove">✕</button>`;
      row.querySelector('button').classList.toggle('hidden', S.names.length <= 2);
      const input = row.querySelector('input');
      input.value = n;
      input.addEventListener('input', () => { S.names[i] = input.value; });
      row.querySelector('button').addEventListener('click', () => {
        if (S.names.length > 2) { S.names.splice(i, 1); renderNames(); }
      });
      list.appendChild(row);
    });
    $('addPlayerBtn').classList.toggle('hidden', S.names.length >= 4);
  }

  async function loadConfig() {
    try {
      S.config = await api('/api/spinsolve/config', undefined, pinHeaders());
    } catch (e) { toast(e.message); return; }
    renderLevels();
    renderPacks();
  }

  function renderLevels() {
    const list = $('levelList');
    list.innerHTML = '';
    for (const l of S.config.levels) {
      const b = document.createElement('button');
      b.className = 'level';
      b.setAttribute('aria-pressed', String(l.id === S.level));
      b.innerHTML = '<div class="l-name"></div><div class="l-blurb"></div>';
      b.querySelector('.l-name').textContent = `${l.emoji} ${l.label}`;
      b.querySelector('.l-blurb').textContent = l.blurb;
      if (l.adult && !unlocked()) b.insertAdjacentHTML('beforeend', '<div class="l-lock">🔞 Adults only</div>');
      b.addEventListener('click', () => pickLevel(l.id));
      list.appendChild(b);
    }
    document.documentElement.classList.toggle('adult-mode', isAdult());
  }

  function renderPacks() {
    const select = $('packSelect');
    const packs = S.config.packs.filter(p => p.level === S.level);
    const total = levelInfo(S.level).builtin + packs.reduce((n, p) => n + p.count, 0);
    select.innerHTML = '';
    const all = document.createElement('option');
    all.value = 'all';
    all.textContent = `🎲 All ${levelInfo(S.level).label} puzzles (${total})`;
    select.appendChild(all);
    for (const p of packs) {
      const o = document.createElement('option');
      o.value = String(p.id);
      o.textContent = `${p.emoji} ${p.label} (${p.count})`;
      select.appendChild(o);
    }
    if (![...select.options].some(o => o.value === S.pack)) S.pack = 'all';
    select.value = S.pack;
  }

  async function pickLevel(id) {
    if (levelInfo(id).adult && !unlocked() && !(await unlockAdult())) return;
    S.level = id;
    S.pack = 'all';
    // Unlocking may reveal adult packs, so ask again.
    await loadConfig();
  }

  // The TV's own adult pass (tv.js). On a kids' TV an adult opens the adult games first.
  async function unlockOnTv() {
    S.pin = await ArcadeTV.adultPass();
    return !!S.pin;
  }

  function unlockAdult() {
    if (TV) return unlockOnTv();
    if (!S.config.adultRequiresPin) {
      const ok = confirm('These puzzles are for adults only (18+). Continue?');
      if (ok) { S.adultOk = true; try { sessionStorage.setItem('spin.adultOk', 'yes'); } catch { /* unavailable */ } }
      return Promise.resolve(ok);
    }
    // Nothing to type: the arcade asks for this device's adult pass, and a kid's or a
    // teen's device is told no.
    return AdultPass.get().then(async pin => {
      const r = await api('/api/spinsolve/unlock', { pin }).catch(() => ({ ok: false }));
      if (!r.ok) throw new Error('Adult games aren\'t available on this device.');
      S.pin = pin;
      try { sessionStorage.setItem('spin.adultPin', pin); } catch { /* unavailable */ }
      return true;
    }).catch(e => { toast(e.message); return false; });
  }

  // The scores are a profile's when someone's signed in (never on a TV, which plays as a guest).
  const profileHeaders = () => {
    const t = !TV && typeof ArcadeProfile !== 'undefined' ? ArcadeProfile.token() : null;
    return t ? { 'X-Profile-Token': t } : {};
  };
  // Every move goes to the game on the server. If the server no longer has it
  // (nobody came back to it for too long), the page forgets it and goes back to
  // the setup screen once the move that found out is done.
  const runApi = async (path, body) => {
    if (S.room) {
      // On several devices the move goes to the room, marked so this page knows its own move when the room tells everyone.
      S.nonce = newNonce();
      S.acting++;
      try {
        const r = await roomCall('act', { kind: path.slice(1), nonce: S.nonce, ...body });
        S.seq = Math.max(S.seq, r.seq);
        S.ownMove = null;
        // (Someone may have left since: the move is shown, and the game after it is the newest one.)
        if (ArcadeLive.older(S.snap, r.room) && S.snap.game) r.state = S.snap.game;
        else if (S.room && S.room.code === r.room.code) setSnap(r.room);
        return r;
      } catch (e) {
        // The answer got lost, but the move may have counted: then the room tells it, and it's shown like anyone's.
        S.nonce = '';
        const m = S.ownMove;
        S.ownMove = null;
        if (m) { S.seq = Math.min(S.seq, m.seq - 1); setTimeout(() => gotMove(m), 0); }
        throw e;
      } finally { S.acting--; }
    }
    try { return await api(`/api/spinsolve/run/${S.run}${path}`, body, pinHeaders()); } catch (e) {
      if (e.status === 404 && S.run) {
        forgetRun();
        setTimeout(() => { if (!$('game').classList.contains('hidden')) backToSetup(); }, 0);
      }
      throw e;
    }
  };

  // ---- picking a game back up --------------------------------------------------------
  // The game is on the server, so the page only has to remember which one it's
  // in: on this device, for the profile playing or for a guest. A reload (what
  // a browser does to a page that sat behind a locked screen) then lands back
  // in the same game instead of on the setup screen. A TV plays as itself and
  // always starts fresh.
  const runKey = () => {
    const p = typeof ArcadeProfile !== 'undefined' ? ArcadeProfile.get() : null;
    return `spin.run.${p && p.id ? p.id : 'guest'}`;
  };
  let rememberedAs = null;   // the key this game is remembered under
  function rememberRun() {
    if (TV || !S.run) return;
    rememberedAs = runKey();
    try { localStorage.setItem(rememberedAs, JSON.stringify({ id: S.run, turnSecs: S.turnSecs, pack: S.pack })); } catch { /* storage is off */ }
  }
  function forgetRun() {
    if (TV || S.room) return;
    try { localStorage.removeItem(rememberedAs || runKey()); } catch { /* storage is off */ }
    rememberedAs = null;
  }
  function rememberedRun() {
    if (TV) return null;
    try {
      const r = JSON.parse(localStorage.getItem(runKey()) || 'null');
      return r && /^[0-9a-f]{32}$/.test(String(r.id)) ? r : null;
    } catch { return null; }
  }
  // The home page's Continue row opens a game by its address (spinsolve.html?game=...),
  // so a game started on one device can be carried on from another. The address is
  // tidied so a reload doesn't ask twice. -> the game named there, or null.
  function linkedRun() {
    if (TV) return null;
    let id = null;
    try {
      const url = new URL(location.href);
      id = url.searchParams.get('game');
      if (id === null) return null;
      url.searchParams.delete('game');
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    } catch { return null; }
    return /^[0-9a-f]{32}$/.test(String(id)) ? id : null;
  }

  // Asked once, when the page loads. -> true when a game came back.
  async function pickUpGame() {
    if (await pickUpRoom()) return true;
    const linked = linkedRun();
    const kept = rememberedRun();
    if (!S.config) return false;
    // A game named in the address is asked for before anything is remembered, and
    // it only takes the remembered game's place once the arcade has handed it over.
    // So a link to a game that has ended, or never was, says so and leaves this
    // device's own game where it was, for the next visit.
    if (linked && !(kept && kept.id === linked)) return pickUp({ id: linked, turnSecs: kept ? kept.turnSecs : S.turnSecs, pack: '' }, true);
    return kept ? pickUp(kept, false) : false;
  }
  // saved: { id, turnSecs, pack }. fromLink: it came from the address, so this
  // device doesn't remember it yet and has nothing to forget when it isn't there.
  async function pickUp(saved, fromLink) {
    if (!fromLink) rememberedAs = runKey();
    const forget = () => { if (!fromLink) forgetRun(); };
    const ask = () => api(`/api/spinsolve/run/${saved.id}`, undefined, pinHeaders());
    // The server has no such game anymore: say so. An adult who doesn't unlock it:
    // forget it quietly. Anything else (no network) can be tried on the next load.
    const gone = e => {
      // Someone tapped Play while the answer was on its way: the new game is the one to keep.
      const now = rememberedRun();
      if (S.run || (!fromLink && now && now.id !== saved.id)) return false;
      if (e.status === 404) { forget(); toast(e.message); } else if (e.status === 403) forget();
      return false;
    };
    let got;
    try { got = await ask(); } catch (e) {
      // An adult game shows again only once an adult has unlocked it on this device.
      if (e.status !== 403 || !(await unlockAdult())) return gone(e);
      try { got = await ask(); } catch (again) { return gone(again); }
    }
    const st = got.state;
    // Someone tapped Play while the answer was on its way: the new game wins.
    if (S.run) return false;
    if (st.phase === 'over' && !st.canSave) { forget(); return false; }
    S.run = saved.id;
    S.level = got.level || 'kids';
    S.banter = got.banter || null;
    const timer = [...$('timerSeg').children].find(b => Number(b.dataset.secs) === Number(saved.turnSecs));
    if (timer) timer.click();
    // The arcade has the game, so now it's the one this device remembers.
    if (fromLink) rememberRun();
    apply(st);
    document.documentElement.classList.toggle('adult-mode', isAdult());
    $('setup').classList.add('hidden');
    $('game').classList.remove('hidden');
    ArcadeEnd.clear();
    if (st.phase === 'over') gameOver();
    else resumeRound();
    toast('Welcome back, your game is right where you left off.', 4000);
    // The setup screen's lists follow the game's level, and unlocking may have
    // brought the adult packs along, so they're read again.
    loadConfig().then(() => {
      if (![...$('packSelect').options].some(o => o.value === String(saved.pack))) return;
      S.pack = String(saved.pack);
      $('packSelect').value = S.pack;
    });
    return true;
  }

  // The round as the server has it: mid-turn, owing a letter, or already over.
  function resumeRound() {
    const st = S.state;
    const p = S.players[S.cur];
    S.wedge = null;
    S.busy = false;
    S.heckledThisRound = false;
    render();
    // On several devices the round says which robot it is, on a device that just opened the page too.
    if (S.room) Host.forRound();
    requestAnimationFrame(() => Host.home());
    if (st.phase === 'roundover') {
      const lost = solo() && S.strikes >= MAX_STRIKES;
      return showRound(lost ? '😵' : '🎉', lost ? 'Three strikes!' : `${p.name} solved it!`, lost ? 'You don\'t get any money for this round.' : '', 0);
    }
    if (st.phase === 'letter' && typeof st.wedge === 'number') {
      // The wheel had already stopped: the letter is still owed, with a full clock.
      S.wedge = st.wedge;
      showLanded(money(st.wedge));
      say(`${money(st.wedge)}! Pick a letter.`);
      if (!myTurn()) { say(`${money(st.wedge)}! ${p.name} is picking a letter.`); return startClock('letter'); }
      return openLetters('consonant');
    }
    say(consonantsLeft() ? turnCall() : noConsonants());
    resetTurn();
    const c = S.room && S.snap ? S.snap.clock : null;
    if (!c || c.by !== S.cur) return;
    // Someone is solving or buying a vowel. If it was this device, its card went with the page it was on.
    if (myTurn()) { S.clk = null; tellDoing(''); } else showDoing({ by: c.by, what: c.kind });
  }
  // Whose turn it is, said to them on their own device and by name on the others.
  const turnCall = () => (S.room && myTurn() ? 'Your turn!' : `${S.players[S.cur].name}, your turn!`);

  // The server's view of the game: the players, whose turn, the strikes, the
  // letters called, and the board with every hidden letter as _.
  function apply(st) {
    S.state = st;
    S.players = st.players;
    S.cur = st.cur;
    S.round = st.round;
    S.rounds = st.rounds;
    S.strikes = st.strikes;
    S.used = new Set(st.used);
    if (st.board) S.puzzle = { category: st.category, pack: st.pack, board: st.board, answer: st.answer || '' };
  }

  async function startGame() {
    if (S.mode === 'host') return createLobby();
    if (window.ArcadeStats) ArcadeStats.play();
    Blip.unlock();
    try {
      const body = { names: S.mode === 'local' ? S.names : S.names.slice(0, 1), rounds: S.rounds, ...(S.pack === 'all' ? { level: S.level } : { pack: S.pack }) };
      const got = await api('/api/spinsolve/run/start', body, { ...pinHeaders(), ...profileHeaders() });
      S.run = got.id;
      S.banter = got.banter;
      apply(got);
      rememberRun();
    } catch (e) { toast(e.message); return; }
    $('setup').classList.add('hidden');
    $('game').classList.remove('hidden');
    ArcadeEnd.clear();
    beginRound();
  }

  async function nextRound() {
    $('roundView').classList.add('hidden');
    try { apply((await runApi('/next', {})).state); } catch (e) {
      // On several devices someone else can tap Next round first: their move is on its way here.
      if (!(S.room && e.status === 409)) toast(e.message);
      return;
    }
    beginRound();
  }

  function beginRound() {
    if (S.state.phase === 'over') return gameOver();
    S.wedge = null;
    S.heckledThisRound = false;
    render();
    say(S.room && myTurn() ? 'Your turn! Spin the wheel!' : `${S.players[S.cur].name}, spin the wheel!`);
    requestAnimationFrame(() => {
      Host.home();
      const host = Host.rotate();
      Host.pose('wave', 1500);
      Host.talk(pick(host.intro), 2200);
    });
    resetTurn();
  }

  // ---- the board ------------------------------------------------------------------

  // Wraps the answer into lines of at most 12 tiles, without splitting words.
  function lines(answer) {
    const out = [];
    let line = '';
    for (const word of answer.split(' ')) {
      if (!line) line = word;
      else if (line.length + 1 + word.length <= COLS) line += ' ' + word;
      else { out.push(line); line = word; }
    }
    if (line) out.push(line);
    return out;
  }

  function renderBoard(flash) { fillBoard($('puzzleBoard'), flash, 3); }
  // The letter picker and the answer box cover the game, so each has the puzzle and the clock at its top.
  function drawPeek() {
    for (const peek of document.querySelectorAll('[data-peek]')) {
      if (!peek.firstChild) {
        peek.innerHTML = '<div class="peek-cat"></div><div class="puzzle-board"></div><div class="turn-timer idle"><div class="tt-fill"></div><span></span></div>';
      }
      peek.querySelector('.peek-cat').textContent = S.puzzle.category;
      fillBoard(peek.querySelector('.puzzle-board'), null, 1);
    }
  }
  function fillBoard(board, flash, least) {
    board.style.setProperty('--cols', COLS);
    board.innerHTML = '';
    const rows = lines(S.puzzle.board);
    board.classList.toggle('four', rows.length > 3);   // four lines take the room of three
    // Where each row starts in the answer, so a tile knows its place (data-pos)
    // when the server says which places a letter is in.
    const starts = [];
    let pos = 0;
    for (const line of rows) { starts.push(pos); pos += line.length + 1; }
    while (rows.length < least) { const top = rows.length % 2 === 0; rows[top ? 'unshift' : 'push'](''); starts[top ? 'unshift' : 'push'](-1); }
    rows.forEach((line, r) => {
      const pad = Math.floor((COLS - line.length) / 2);
      for (let c = 0; c < COLS; c++) {
        const ch = line[c - pad];
        const tile = document.createElement('div');
        tile.style.setProperty('--i', board.children.length);
        if (ch === undefined || ch === ' ') tile.className = 'tile blank';
        else if (ch !== '_') {
          tile.className = 'tile shown' + (flash === ch ? ' flip' : '');
          tile.textContent = ch;
        } else {
          tile.className = 'tile covered';
          tile.dataset.pos = starts[r] + c - pad;
        }
        board.appendChild(tile);
      }
    });
  }

  function renderPlayers() {
    const list = $('playerList');
    list.innerHTML = '';
    S.players.forEach((p, i) => {
      const li = document.createElement('li');
      li.className = (i === S.cur ? 'now' : '') + (S.state && (S.state.out || []).includes(i) ? ' out' : '');
      li.innerHTML = '<div class="pn"></div><div class="pr"></div><div class="pt"></div>';
      // This device's own player is You, as in the lobby.
      // A name too long for the tile is cut before its number, so Rosalind and Rosalind 2 can be told apart.
      const name = S.room && S.snap && S.snap.you === i ? 'You' : p.name;
      const [, base, num = ''] = /^(.*?)( \d+)?$/.exec(name);
      for (const part of [base, num]) if (part) li.querySelector('.pn').appendChild(document.createElement('span')).textContent = part;
      li.querySelector('.pr').textContent = money(p.round);
      li.querySelector('.pt').textContent = `Total ${money(p.total)}`;
      // On several devices the host can take a player out of the game from their tile (someone who walked away).
      const theirs = S.room && S.snap ? S.snap.seats.find(x => x.seat === i && !x.you) : null;
      if (theirs && !theirs.online) {
        const away = document.createElement('span');
        away.className = 'p-away';
        away.textContent = 'Away';
        li.appendChild(away);
      }
      const seat = S.snap && S.snap.host ? theirs : null;
      if (seat) {
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'p-remove arm-remove';   // (hidden for a kid's or a teen's device, removal.js)
        x.textContent = '✕';
        x.title = `Remove ${p.name}`;
        x.setAttribute('aria-label', `Remove ${p.name}`);
        x.addEventListener('click', () => ArcadeRemoval.ask({ game: 'spinsolve', ...S.room, seat: seat.id, name: p.name, inGame: true }));
        li.appendChild(x);
      }
      list.appendChild(li);
    });
    paintLine();
  }

  const consonantsLeft = () => !!(S.state && S.state.consonantsLeft);
  // On someone else's device the line names who has to do it.
  const noConsonants = () => (myTurn() ? 'No consonants left! Buy a vowel or solve.' : `No consonants left! ${S.players[S.cur].name} has to buy a vowel or solve.`);
  const vowelsLeft = () => !!(S.state && S.state.vowelsLeft);

  function render(flash) {
    renderBoard(flash);
    $('categoryLabel').textContent = S.puzzle.category;
    $('roundLabel').textContent = `Round ${Math.min(S.round, S.rounds)} of ${S.rounds}` + (S.puzzle.pack ? ` · ${S.puzzle.pack}` : '');
    $('strikes').textContent = solo() ? '❌'.repeat(S.strikes) + '⬜'.repeat(MAX_STRIKES - S.strikes) : '';
    renderPlayers();
    const p = S.players[S.cur];
    // On several devices the buttons are only for whoever's turn it is, and there are none once the game is over.
    const can = !S.busy && myTurn() && S.state.phase === 'turn';
    // With the picker put away while a letter is owed, Spin's place has the way back to it.
    const owed = !S.busy && myTurn() && S.state.phase === 'letter';
    $('spinBtn').classList.toggle('owed', owed);
    $('spinBtn').disabled = !owed && !(can && consonantsLeft());
    $('vowelBtn').disabled = !can || p.round < VOWEL_COST || !vowelsLeft();
    $('solveBtn').disabled = !can;
    // Where a TV's highlight goes next: Spin, or what's left to do when there are only vowels to find.
    const next = !can || !$('spinBtn').disabled ? 'spinBtn' : $('vowelBtn').disabled ? 'solveBtn' : 'vowelBtn';
    for (const id of ['spinBtn', 'vowelBtn', 'solveBtn']) $(id).toggleAttribute('data-tv-start', id === next);
    $('usedLetters').textContent = S.used.size ? 'Called: ' + [...S.used].sort().join(' ') : '';
  }

  function say(text) { S.line = text; paintLine(); }
  // On several devices, while it's the turn of someone whose device isn't there, the host reads how to go on.
  function paintLine() {
    const seat = S.room && S.snap && S.snap.host && !S.busy && S.state && ['turn', 'letter'].includes(S.state.phase) ? S.snap.seats.find(x => x.seat === S.cur) : null;
    const away = seat && !seat.you && !seat.online && !ArcadeRemoval.blocked();
    $('turnLine').textContent = away ? `${seat.name} is away. Tap the ✕ on their tile to go on without them.` : S.line;
  }

  // ---- the robot co-host -----------------------------------------------------------
  // A different robot from spin-hosts.js runs each round. It glides along under
  // the wall, touches each letter to light it up, and reacts to the wheel.
  // Poses are CSS (data-pose); this moves it, swaps it, and gives it a voice.
  const Host = (() => {
    const el = $('host');
    const bubble = $('hostSay');
    const lane = $('hostLane');
    let x = 0;
    let sayTimer = null;
    let poseTimer = null;
    let current = null;
    let HAND = 14;

    function setHost(id) {
      current = SPIN_HOSTS[id];
      HAND = current.hand;
      el.dataset.host = id;
      $('hostArt').innerHTML = current.svg;
      el.style.setProperty('--at', `translateX(${x}px)`);
      el.classList.remove('swap');
      void el.offsetWidth;
      el.classList.add('swap');
      Blip.tone([400, 1600], 0.25, { type: 'sine', volume: 0.05 });
    }
    // Each robot sounds different when it talks.
    function voice() {
      const v = current && current.voice;
      if (!v) return;
      if (v.beeps) {
        for (let i = 0; i < 5; i++) Blip.tone(900 + Math.random() * 1500, 0.05, { type: 'sine', volume: 0.06, delay: i * 0.06 });
      } else Blip.tune(v.notes, { type: v.type, volume: 0.05 });
    }
    // This robot's line for a moment, or the house line if it has none.
    function line(key, ...args) {
      const own = current && current.lines[key];
      const list = own ? (typeof own === 'function' ? own(...args) : own) : (typeof LINES[key] === 'function' ? LINES[key](...args) : LINES[key]);
      return pick(list);
    }

    function laneWidth() { return lane.clientWidth - el.offsetWidth; }
    function place(px) {
      x = Math.max(0, Math.min(laneWidth(), px));
      el.style.transform = `translateX(${x}px)`;
      el.style.setProperty('--at', `translateX(${x}px)`);
      bubble.classList.toggle('left', x > laneWidth() / 2);
    }
    // Walks so her raised hand is under a tile, and waits until she's there.
    async function walkTo(tile) {
      const laneBox = lane.getBoundingClientRect();
      const box = tile.getBoundingClientRect();
      const target = box.left + box.width / 2 - laneBox.left - el.offsetWidth / 2 - HAND;
      const distance = Math.abs(target - x);
      el.style.transitionDuration = `${Math.min(520, 140 + distance * 1.4)}ms`;
      place(target);
      await wait(Math.min(520, 140 + distance * 1.4));
    }
    function pose(name, ms) {
      clearTimeout(poseTimer);
      el.dataset.pose = name;
      if (ms) poseTimer = setTimeout(() => { el.dataset.pose = 'idle'; }, ms);
    }
    function talk(text, ms = 2000, punch = false) {
      voice();
      bubble.classList.toggle('punch', punch);
      bubble.textContent = text;
      bubble.classList.add('show');
      clearTimeout(sayTimer);
      sayTimer = setTimeout(() => bubble.classList.remove('show'), ms);
    }
    function home() {
      el.style.transitionDuration = '600ms';
      place(laneWidth());
    }
    window.addEventListener('resize', () => place(x));
    // A new robot each round, never the same one twice in a row.
    function rotate() {
      const ids = Object.keys(SPIN_HOSTS).filter(id => !current || SPIN_HOSTS[id] !== current);
      // On several devices every screen gets the same host: the round decides, not a roll on each page.
      const all = Object.keys(SPIN_HOSTS);
      setHost(S.room ? all[(Math.max(1, S.round) - 1) % all.length] : pick(ids));
      return current;
    }
    // The same robot on every device: the round says which. Nothing to do when it's already here.
    function forRound() {
      const all = Object.keys(SPIN_HOSTS);
      const id = all[(Math.max(1, S.round) - 1) % all.length];
      if (current !== SPIN_HOSTS[id]) setHost(id);
    }
    return { forRound, walkTo, pose, talk, home, rotate, line, setHost };
  })();

  const pick = list => list[Math.floor(Math.random() * list.length)];
  const LINES = {
    hello: ['Let\'s play!', 'Spin to win!', 'Big money, no whammies!', 'Good luck, have fun!'],
    hit: n => n > 2 ? ['Look at all those!', 'Jackpot of letters!', `${n} of them!`] : ['There it is!', 'Nice call!', 'Ooh, yes!'],
    miss: ['Sorry, not there.', 'Nope, none of those.', 'Ooh, so close.'],
    bankrupt: ['Ouch! Bankrupt!', 'Nooo, the money!', 'That hurts to watch.'],
    lose: ['Aww, lose a turn.', 'Skip-a-roo!'],
    spin: ['Round and round…', 'Come on, big money!', 'Spinning!'],
    solved: ['You got it! 🎉', 'Brilliant!', 'Puzzle solved!'],
    wrong: ['Ooh, not quite.', 'Close, but no.'],
    vowel: ['Vowels are on me!', 'One vowel, coming up!'],
    timeup: ['Time\'s up!', 'Tick tock… too slow!', 'Buzzer! Out of time!']
  };

  // Lights up every hidden copy of a letter, one at a time, with Vee touching
  // each: a ding for every one, and the tile glows as it turns over.
  async function revealLetter(ch, positions) {
    const board = $('puzzleBoard');
    const tiles = positions.map(p => board.querySelector(`.tile.covered[data-pos="${p}"]`)).filter(Boolean);
    for (const [i, tile] of tiles.entries()) {
      await Host.walkTo(tile);
      Host.pose('touch');
      tile.classList.add('lit');
      Blip.ding(i);
      await wait(320);
      tile.classList.remove('covered', 'lit');
      tile.classList.add('shown', 'flip');
      tile.textContent = ch;
      await wait(180);
    }
    Host.pose('idle');
  }

  // The whole wall at once, in a quick sweep, when the puzzle is solved.
  async function revealAll() {
    const tiles = [...$('puzzleBoard').querySelectorAll('.tile.covered')];
    Host.pose('cheer', 2600);
    for (const tile of tiles) {
      tile.classList.add('lit');
      Blip.tone(880 + Math.random() * 600, 0.05, { type: 'triangle', volume: 0.05 });
      await wait(45);
      tile.classList.remove('covered', 'lit');
      tile.classList.add('shown', 'flip');
      tile.textContent = S.puzzle.answer[Number(tile.dataset.pos)] || '';
    }
    for (const tile of $('puzzleBoard').querySelectorAll('.tile.shown')) tile.classList.add('win');
  }

  // ---- the wheel ------------------------------------------------------------------

  // A glossy wheel: gradient wedges, pegs, a chrome rim ringed with LEDs, a
  // glass highlight on top, and a glowing hub. Built once as SVG.
  function buildWheel() {
    const ns = 'http://www.w3.org/2000/svg';
    const make = (tag, attrs, parent) => {
      const n = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      if (parent) parent.appendChild(n);
      return n;
    };
    const defs = $('wheelDefs');
    const gradient = (id, stops, attrs = {}) => {
      const g = make('radialGradient', { id, cx: '0', cy: '0', r: '100', gradientUnits: 'userSpaceOnUse', ...attrs }, defs);
      stops.forEach(([o, c, a]) => make('stop', { offset: o, 'stop-color': c, ...(a != null ? { 'stop-opacity': a } : {}) }, g));
    };
    WEDGE_COLORS.forEach(([hi, mid, lo], i) => gradient(`wg${i}`, [['0.25', hi], ['0.7', mid], ['1', lo]]));
    gradient('wg-bankrupt', [['0.3', '#3a3a46'], ['0.75', '#101016'], ['1', '#000']]);
    gradient('wg-lose', [['0.3', '#ffffff'], ['0.75', '#cfd8ea'], ['1', '#7d8aa6']]);
    gradient('wg-gold', [['0.25', '#fff3b0'], ['0.7', '#ffcc33'], ['1', '#9a6a00']]);
    gradient('hub-grad', [['0', '#3b2a7a'], ['0.8', '#120d2a'], ['1', '#000']], { r: '22' });
    const shine = make('linearGradient', { id: 'wheel-shine', x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
    make('stop', { offset: '0', 'stop-color': '#fff', 'stop-opacity': '0.38' }, shine);
    make('stop', { offset: '0.5', 'stop-color': '#fff', 'stop-opacity': '0' }, shine);
    const rim = make('linearGradient', { id: 'wheel-rim', x1: '0', y1: '0', x2: '1', y2: '1' }, defs);
    [['0', '#f5f7ff'], ['0.35', '#8f97b8'], ['0.6', '#ffffff'], ['1', '#5b6283']].forEach(([o, c]) => make('stop', { offset: o, 'stop-color': c }, rim));
    const blur = make('filter', { id: 'wheel-blur', x: '-20%', y: '-20%', width: '140%', height: '140%' }, defs);
    make('feGaussianBlur', { id: 'wheel-blur-amount', stdDeviation: '0' }, blur);

    const pt = (deg, r) => {
      const a = (deg - 90) * Math.PI / 180;
      return [Math.cos(a) * r, Math.sin(a) * r];
    };
    const spinG = $('wheelSpin');
    wheelLabels.length = 0;
    WEDGES.forEach((w, i) => {
      const [x1, y1] = pt(i * SLICE, 100);
      const [x2, y2] = pt((i + 1) * SLICE, 100);
      const fill = w === 'BANKRUPT' ? 'url(#wg-bankrupt)' : w === 'LOSE A TURN' ? 'url(#wg-lose)'
        : w >= 1000 ? 'url(#wg-gold)' : `url(#wg${i % WEDGE_COLORS.length})`;
      make('path', { d: `M0 0 L${x1} ${y1} A100 100 0 0 1 ${x2} ${y2} Z`, fill, stroke: 'rgba(255,255,255,0.35)', 'stroke-width': '0.6' }, spinG);
      // Characters stacked from the rim inward, game-show style. A wedge that
      // stops in the bottom half turns its letters the right way up
      // (orientLabels), so LOSE TURN never reads upside down.
      const mid = i * SLICE + SLICE / 2;
      const label = typeof w === 'number' ? String(w) : w === 'LOSE A TURN' ? 'LOSE TURN' : w;
      const size = typeof w === 'number' ? 11 : 5.4;
      const step = typeof w === 'number' ? 11 : 5.6;
      const group = make('g', { transform: `rotate(${mid})` }, spinG);
      const set = { mid, n: label.length, step, texts: [] };
      wheelLabels.push(set);
      [...label].forEach((ch, k) => {
        if (ch === ' ') return;
        const t = make('text', {
          class: 'wheel-label', x: '0', y: String(-88 + k * step),
          'text-anchor': 'middle', 'dominant-baseline': 'middle', 'font-size': String(size)
        }, group);
        t.textContent = ch;
        set.texts.push({ el: t, k });
        if (w === 'LOSE A TURN') t.style.fill = '#1b1446';
      });
      // A peg at each wedge boundary
      const [px, py] = pt(i * SLICE, 95);
      make('circle', { cx: px, cy: py, r: '1.8', fill: '#fff', stroke: '#8f97b8', 'stroke-width': '0.6' }, spinG);
    });

    orientLabels();

    const still = $('wheelStatic');
    make('circle', { r: '100', fill: 'url(#wheel-shine)', 'pointer-events': 'none' }, still);
    make('circle', { r: '104', fill: 'none', stroke: 'url(#wheel-rim)', 'stroke-width': '8' }, still);
    for (let i = 0; i < LED_COUNT; i++) {
      const [lx, ly] = pt(i * 360 / LED_COUNT, 104);
      const led = make('circle', { cx: lx, cy: ly, r: '2.3', class: 'led' }, still);
      led.style.setProperty('--n', i % 2 ? i : i + LED_COUNT);
    }
    make('circle', { r: '20', fill: 'url(#hub-grad)', stroke: '#ffd23f', 'stroke-width': '2.5' }, still);
    make('circle', { r: '15', fill: 'none', stroke: '#2de2e6', 'stroke-width': '1', opacity: '0.8' }, still);
    const hub = make('text', { 'text-anchor': 'middle', 'dominant-baseline': 'middle', class: 'wheel-label', 'font-size': '7' }, still);
    hub.textContent = 'SPIN';
    $('wheel').classList.add('idle');
  }

  // On a phone held upright only the top half of the wheel shows (spinsolve.css): as big
  // as the room allows, cut off at the hub, never across the half moon, so the pointer
  // still fits above the rim. It may run past the sides of the screen.
  const cutWheel = window.matchMedia('(max-width: 599px) and (orientation: portrait)');
  function fitWheel() {
    const area = document.querySelector('#game > .wheel-area');
    if (!area) return;
    if (!fitWheel.watching) {
      fitWheel.watching = true;
      if (window.ResizeObserver) new ResizeObserver(() => fitWheel()).observe(area);
      cutWheel.addEventListener('change', () => fitWheel());
    }
    const { width: aw, height: ah } = area.getBoundingClientRect();
    if (TV || !cutWheel.matches || !aw || !ah) { area.style.removeProperty('--ww'); area.style.removeProperty('--ft'); return; }
    const RIM = 104 / 232;      // the rim's radius, as a share of the drawing's width
    const POINTER = 18;          // room above the rim for the pointer
    const size = Math.max(100, Math.min((ah - POINTER) / RIM, aw * 1.6));
    area.style.setProperty('--ww', size + 'px');
    area.style.setProperty('--ft', (ah - RIM * size - 14) + 'px');
  }

  // On a screen too small for everything the game scrolls: the buttons stay at its bottom, over a fade.
  function fitGame() {
    const g = $('game');
    g.classList.toggle('scrolls', !g.classList.contains('hidden') && g.scrollHeight > g.clientHeight + 2);
  }
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(fitGame);
    for (const el of [$('game'), $('puzzleBoard'), $('playerList'), $('usedLetters')]) ro.observe(el);
  }

  function setLeds(on) {
    const leds = $('wheelStatic').querySelectorAll('.led');
    leds.forEach((led, i) => led.classList.toggle('on', on(i)));
  }

  const wedgeAt = rot => Math.floor((((360 - rot) % 360) + 360) % 360 / SLICE) % WEDGES.length;

  // The server spins; the wheel then turns to where it landed.
  async function spin() {
    if (S.busy) return;
    if (S.state.phase === 'letter') return openLetters('consonant');
    Blip.unlock();
    S.busy = true;
    render();
    let res;
    try { res = await runApi('/spin', {}); } catch (e) { S.busy = false; toast(e.message); render(); return; }
    spinWheel(res);
  }
  // The wheel turning to where the server said it stopped: on the device that spun, and on
  // everyone else's when the room tells them. -> done once it has stopped and said what it landed on.
  function spinWheel(res) {
    let stopped;
    const done = new Promise(r => { stopped = r; });
    $('landed').classList.add('hidden');
    render();
    Host.talk(Host.line('spin'), 1400);
    Host.pose('point', 900);
    const wheel = $('wheel');
    wheel.classList.remove('idle', 'won');
    const blurAmount = $('wheel-blur-amount');
    const flapper = $('flapper');
    let chase = 0;
    let lastRot = S.rotation;
    let lastT = performance.now();
    const target = res.wedge;
    const jitter = (Math.random() - 0.5) * SLICE * 0.7;
    const want = 360 - (target * SLICE + SLICE / 2) + jitter;
    const startRot = S.rotation;
    const endRot = startRot + 360 * 4 + ((want - startRot) % 360 + 360) % 360;
    const duration = 3600;
    const t0 = performance.now();
    let lastWedge = wedgeAt(startRot);
    const g = $('wheelSpin');
    const frame = now => {
      const t = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      S.rotation = startRot + (endRot - startRot) * eased;
      g.setAttribute('transform', `rotate(${S.rotation})`);
      // Motion blur and chasing lights, both following how fast it's going.
      const speed = Math.abs(S.rotation - lastRot) / Math.max(1, now - lastT);   // degrees per ms
      lastRot = S.rotation;
      lastT = now;
      if (!reducedMotion) blurAmount.setAttribute('stdDeviation', Math.min(2.4, speed * 1.1).toFixed(2));
      chase = (chase + Math.max(0.15, speed * 1.2)) % LED_COUNT;
      setLeds(i => (i + Math.floor(chase)) % 6 < 2);
      const w = wedgeAt(S.rotation);
      if (w !== lastWedge) {
        lastWedge = w;
        // The click of a peg passing the pointer, and the pointer kicking.
        Blip.tick();
        flapper.classList.remove('kick');
        void flapper.offsetWidth;
        flapper.classList.add('kick');
      }
      if (t < 1) requestAnimationFrame(frame);
      else {
        blurAmount.setAttribute('stdDeviation', '0');
        orientLabels();
        setLeds(() => false);
        wheel.classList.add('won');
        setTimeout(() => { wheel.classList.remove('won'); wheel.classList.add('idle'); }, 1500);
        landed(res);
        stopped();
      }
    };
    requestAnimationFrame(frame);
    return done;
  }

  // The big word over the wheel. Every sound in the game has one of these
  // (or a glow on the board) too, so it all works with the sound off. A
  // passing note (`ms`) clears itself.
  let landedTimer = null;
  function showLanded(text, bad = false, ms = 0) {
    clearTimeout(landedTimer);
    $('landed').innerHTML = '<span></span>';
    $('landed').firstChild.textContent = text;
    $('landed').classList.toggle('bad', bad);
    $('landed').classList.remove('hidden');
    if (ms) landedTimer = setTimeout(() => $('landed').classList.add('hidden'), ms);
  }
  // The board flashes red for the buzzer.
  function buzz(text) {
    Blip.buzzer();
    showLanded(text, true, 2200);
    const board = $('puzzleBoard');
    board.classList.remove('buzz');
    void board.offsetWidth;
    board.classList.add('buzz');
  }

  function landed(res) {
    const w = res.value;
    const p = S.players[S.cur];
    const mine = S.room && myTurn();
    if (w === 'BANKRUPT') {
      showLanded('💸 BANKRUPT', true);
      Host.pose('oops', 1800);
      Host.talk(Host.line('bankrupt'));
      Blip.sting();
      S.busy = false;
      apply(res.state);
      return endTurn(mine ? 'You went bankrupt!' : `${p.name} went bankrupt!`, res);
    }
    if (w === 'LOSE A TURN') {
      showLanded('🙅 LOSE A TURN', true);
      Host.pose('oops', 1500);
      Host.talk(Host.line('lose'));
      Blip.tone([400, 200], 0.3, { type: 'square', volume: 0.08 });
      S.busy = false;
      apply(res.state);
      return endTurn(mine ? 'You lose a turn.' : `${p.name} loses a turn.`, res);
    }
    apply(res.state);
    showLanded(money(w));
    Blip.tune([[880, 0.08], [1320, 0.14]], { type: 'triangle' });
    Host.talk(myTurn() ? `${money(w)}! Pick a letter.` : `${money(w)}!`, 1600);
    S.wedge = w;
    setTimeout(() => {
      S.busy = false;
      if (myTurn()) { say(`${money(w)}! Pick a letter.`); return openLetters('consonant'); }
      // Someone else owes the letter: this device just watches their clock.
      render();
      say(`${money(w)}! ${p.name} is picking a letter.`);
      startClock('letter');
    }, 650);
  }

  // ---- letters ------------------------------------------------------------------------

  let letterMode = 'consonant';
  function openLetters(mode) {
    letterMode = mode;
    $('letterTitle').textContent = mode === 'vowel' ? 'Buy a vowel' : `Pick a consonant for ${money(S.wedge)}`;
    $('letterHint').textContent = mode === 'vowel'
      ? `Costs ${money(VOWEL_COST)} from this round.`
      : 'Every time it\'s in the puzzle, you earn the amount you spun.';
    $('letterCancel').classList.toggle('hidden', mode !== 'vowel');
    const grid = $('letterGrid');
    grid.innerHTML = '';
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      const b = document.createElement('button');
      b.textContent = ch;
      b.disabled = S.used.has(ch) || (mode === 'vowel') !== VOWELS.includes(ch);
      b.addEventListener('click', () => { $('letterView').classList.add('hidden'); callLetter(ch); });
      grid.appendChild(b);
    }
    drawPeek();
    $('letterView').classList.remove('hidden');
    // (Opened again after Back put it away: the clock never stopped.)
    if (mode !== 'vowel' && S.clock === 'letter') return paintClock();
    startClock(mode === 'vowel' ? 'vowel' : 'letter');
    if (mode === 'vowel') tellDoing('vowel');
  }

  async function callLetter(ch) {
    const p = S.players[S.cur];
    stopClock();
    S.busy = true;
    let res;
    try { res = await runApi('/letter', { letter: ch, vowel: letterMode === 'vowel' }); } catch (e) {
      S.busy = false;
      toast(e.message);
      render();
      if (!S.room || e.status !== 409) startClock(S.state.phase === 'letter' ? 'letter' : null);
      return;
    }
    return showLetter(ch, res, letterMode === 'vowel');
  }
  // What a called letter did, on the device that called it and on everyone else's.
  async function showLetter(ch, res, vowel) {
    const p = S.players[S.cur];
    stopClock();
    S.busy = false;
    const count = res.count;
    if (vowel) Host.talk(Host.line('vowel'), 1200);
    $('landed').classList.add('hidden');
    if (!count) {
      apply(res.state);
      buzz(`No ${ch}'s!`);
      Host.pose('oops', 1500);
      Host.talk(`${Host.line('miss')} No ${ch}'s.`);
      return endTurn(`No ${ch}'s.${solo() ? ' Strike!' : ''}`, res);
    }
    // Vee walks the wall lighting each one; the buttons wait until she's done.
    S.busy = true;
    if (!res.solved) S.players = res.state.players;
    S.used.add(ch);
    renderPlayers();
    $('spinBtn').disabled = $('vowelBtn').disabled = $('solveBtn').disabled = true;
    say(`${count} ${ch}${count > 1 ? '\'s' : ''}!`);
    await revealLetter(ch, res.positions);
    apply(res.state);
    S.busy = false;
    if (res.solved) return solved(res.won);
    Host.pose('cheer', 900);
    Host.talk(Host.line('hit', count), 1500);
    render();
    say(`${count} ${ch}${count > 1 ? '\'s' : ''}! ${S.room && myTurn() ? 'Go again' : `${p.name}, go again`}: spin, buy a vowel, or solve.`);
    if (!consonantsLeft()) say(noConsonants());
    resetTurn();
  }

  // After a miss of any kind; the server has already moved the turn on (or
  // counted the strike), and `res.lost` says the third strike ended the round.
  function endTurn(message, res = {}) {
    if (solo()) {
      render();
      if (res.lost) return roundLost();
      say(`${message} ${MAX_STRIKES - S.strikes} strike${MAX_STRIKES - S.strikes === 1 ? '' : 's'} left.`);
      resetTurn();
      maybeHeckle();
      return;
    }
    render();
    say(`${message} ${turnCall()}`);
    resetTurn();
    maybeHeckle();
  }

  // ---- the turn clock ---------------------------------------------------------------------
  // Like the TV show, there's no clock while you decide what to do (spin, buy
  // a vowel or solve), so nothing runs before your first spin. The clock runs
  // only when you owe an answer: once the wheel stops you have that long to
  // call a consonant, and the same to pick a vowel you're buying or to type
  // your answer when you solve. Running out passes the turn. It pauses while
  // the host lights up letters, behind a results screen, and while the page is
  // hidden (a locked screen, another app in front), so putting the device down
  // never burns a turn. Jokes and hecklers never stop it: they're just
  // entertainment while you think. On several devices everyone else is waiting, so
  // there the clock keeps going behind a card, a menu or a locked screen.

  const thinking = Blip.thinker();
  function resetTurn() {
    S.doing = '';
    stopClock();
    S.idleSince = Date.now();
    S.jokedThisTurn = false;
  }
  // which: 'letter' (after a spin), 'vowel' or 'solve'.
  // On several devices the arcade says when the time is up (S.clk), so a device that
  // reloads, or wakes up, shows the same time as the others.
  const roomLeft = which => (S.room && S.clk && S.clk.kind === which && S.clk.ends ? Math.max(0, Math.min(S.turnSecs * 1000, S.clk.ends - Date.now())) : null);
  function startClock(which) {
    S.clock = which;
    const left = roomLeft(which);
    S.timeLeft = left === null ? S.turnSecs * 1000 : left;
    thinking.reset();
    paintClock();
  }
  function stopClock() {
    S.clock = null;
    S.timeLeft = S.turnSecs * 1000;
    thinking.reset();
    $('turnTimer').classList.toggle('hidden', !S.turnSecs);
    paintClock();
  }

  const overlayOpen = id => !$(id).classList.contains('hidden');
  function clockPaused() {
    if ($('game').classList.contains('hidden') || S.busy || overlayOpen('roundView') || ArcadeEnd.isOpen) return true;
    return !S.room && (document.hidden || help.isOpen || overlayOpen('scoresView') || overlayOpen('totalsView'));
  }

  const CLOCK_FOR = { letter: 'to call a letter', vowel: 'to pick a vowel', solve: 'to solve' };
  function paintClock(paused = false) {
    if (!S.turnSecs) return;
    const who = !S.players[S.cur] ? '' : S.room && myTurn() ? 'You' : S.players[S.cur].name;
    const secs = Math.ceil(S.timeLeft / 1000);
    // The one under the wheel, and the one in the card that covers it.
    for (const bar of document.querySelectorAll('.turn-timer')) {
      // Nothing is running: the bar is out of sight, but keeps its place so nothing jumps when it starts.
      bar.classList.toggle('idle', !S.clock);
      if (!S.clock) continue;
      bar.querySelector('.tt-fill').style.transform = `scaleX(${Math.max(0, S.timeLeft / (S.turnSecs * 1000))})`;
      bar.querySelector('span').textContent = `${paused ? '⏸' : '⏱'} ${secs}s ${CLOCK_FOR[S.clock]} · ${who}`;
      bar.classList.toggle('paused', paused);
      bar.classList.toggle('warn', secs <= 10);
    }
  }

  // A page that isn't running (the screen locked, the browser put it to sleep)
  // misses its ticks, and the first one after it wakes would otherwise count
  // the whole gap. So a late tick counts for a second at most, and coming back
  // into view starts counting from that moment.
  const MAX_STEP = 1000;
  let lastTick = Date.now();
  const wake = () => { lastTick = Date.now(); S.idleSince = lastTick; };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('pagehide', wake);
  window.addEventListener('pageshow', wake);
  setInterval(() => {
    const now = Date.now();
    const step = Math.min(Math.max(0, now - lastTick), MAX_STEP);
    lastTick = now;
    if (!S.puzzle || clockPaused()) {
      S.idleSince += step;
      if (S.puzzle && S.clock && (S.busy || document.hidden)) paintClock(true);
      return;
    }
    if (S.turnSecs && S.clock) {
      const before = Math.ceil(S.timeLeft / 1000);
      const left = roomLeft(S.clock);
      S.timeLeft = left === null ? S.timeLeft - step : left;
      const after = Math.ceil(S.timeLeft / 1000);
      // The thinking tune while the player decides (it pauses with the
      // clock), or quiet ticks at the end if the tune is turned off.
      if (Blip.tuneOn) thinking.step(S.timeLeft);
      else if (after !== before && after <= 5 && after > 0) Blip.tone(after <= 2 ? 1320 : 990, 0.05, { type: 'square', volume: 0.05 });
      paintClock();
      // On several devices only the device whose turn it is says time's up; the others' clocks just show it.
      if (S.timeLeft <= 0) { if (myTurn()) return timeUp(); S.timeLeft = 0; S.clock = null; return; }
    }
    // Nobody's done anything for a while: the host fills the silence.
    const letterOrSolveOpen = overlayOpen('letterView') || overlayOpen('solveView');
    if (!S.jokedThisTurn && !S.heckling && !letterOrSolveOpen && now - S.idleSince > 9000) {
      S.jokedThisTurn = true;
      tellJoke();
    }
  }, 250);

  function timeUpShow() {
    S.timeLeft = 0;
    S.clock = null;
    $('letterView').classList.add('hidden');
    $('solveView').classList.add('hidden');
    S.wedge = null;
    buzz('⏰ TIME\'S UP');
    Host.pose('oops', 1500);
    Host.talk(Host.line('timeup'));
  }
  async function timeUp() {
    timeUpShow();
    let res = {};
    try { res = await runApi('/timeup', {}); apply(res.state); } catch (e) {
      // On several devices the arcade may have passed the turn already, or will in a moment: it tells every device.
      if (S.room) { if (e.status !== 409) toast(e.message); return render(); }
      toast(e.message);
    }
    endTurn('⏰ Time\'s up!', res);
  }

  // Any tap on the game counts as "doing something", so the host waits for a lull.
  document.addEventListener('pointerdown', () => { S.idleSince = Date.now(); }, true);

  // ---- jokes and hecklers -----------------------------------------------------------------

  async function tellJoke() {
    const jokes = S.banter && S.banter.jokes;
    if (!jokes || !jokes.length) return;
    const [setup, punch] = pick(jokes);
    const beeper = $('host').dataset.host === 'bleep';
    // Each line stays up long enough to read at a relaxed pace.
    Host.talk(beeper ? `Bwee-doo? (${setup})` : setup, ArcadeKit.readMs(setup) + 400);
    await wait(ArcadeKit.readMs(setup));
    if (clockPaused()) return;
    Host.talk(beeper ? `Dweet! (${punch})` : punch, ArcadeKit.readMs(punch) + 1000, true);
    Host.pose('cheer', 900);
    // Ba-dum-tss.
    Blip.tone(150, 0.08, { type: 'sine', volume: 0.12 });
    Blip.tone(150, 0.08, { type: 'sine', volume: 0.12, delay: 0.14 });
    setTimeout(() => Blip.noise(0.35, 0.08), 330);
  }

  // Once a round, sometimes, between turns.
  function maybeHeckle() {
    if (S.heckledThisRound || !S.banter || Math.random() > 0.4) return;
    S.heckledThisRound = true;
    setTimeout(heckle, 1400);
  }

  async function heckle() {
    if (clockPaused() || S.heckling || overlayOpen('letterView') || overlayOpen('solveView')) return;
    const hostEl = $('host');
    const hostId = hostEl.dataset.host;
    const hostName = SPIN_HOSTS[hostId].name;
    const others = Object.keys(SPIN_HOSTS).filter(id => id !== hostId);
    const id = pick(others);
    const h = $('heckler');
    const lane = $('hostLane');
    // Come in from whichever side the host isn't on.
    const hostX = hostEl.getBoundingClientRect().left - lane.getBoundingClientRect().left;
    const fromLeft = hostX > lane.clientWidth / 2;
    const offstage = fromLeft ? -80 : lane.clientWidth + 30;
    const stop = fromLeft ? Math.max(0, hostX - 110) : Math.min(lane.clientWidth - 52, hostX + 110);
    S.heckling = true;
    $('hecklerArt').innerHTML = SPIN_HOSTS[id].svg;
    h.dataset.host = id;
    h.style.transition = 'none';
    h.style.transform = `translateX(${offstage}px)`;
    h.classList.remove('hidden');
    // Its bubble opens toward the middle, so it stays on the screen.
    $('hecklerSay').classList.toggle('left', stop > lane.clientWidth / 2);
    h.getBoundingClientRect();
    h.style.transition = '';
    h.style.transform = `translateX(${stop}px)`;
    Blip.tone([200, 900], 0.3, { type: 'sawtooth', volume: 0.04 });
    await wait(600);
    h.dataset.pose = 'point';
    const say = $('hecklerSay');
    say.textContent = pick(S.banter.heckles).replace(/\{host\}/g, hostName);
    say.classList.add('show');
    await wait(ArcadeKit.readMs(say.textContent));
    say.classList.remove('show');
    // The comeback, with a gesture popping up over the host's head.
    const comeback = pick(S.banter.comebacks);
    const gesture = [...comeback][0];
    const text = comeback.slice(gesture.length).trim();
    Host.pose(gesture === '🖕' || gesture === '✋' ? 'point' : 'oops', 1800);
    const g = $('hostGesture');
    g.textContent = gesture;
    g.classList.remove('show');
    void g.offsetWidth;
    g.classList.add('show');
    Host.talk(text, ArcadeKit.readMs(text) + 600);
    await wait(ArcadeKit.readMs(text));
    h.dataset.pose = 'oops';
    await wait(500);
    h.style.transform = `translateX(${offstage}px)`;
    Blip.tone([900, 200], 0.3, { type: 'sawtooth', volume: 0.04 });
    await wait(600);
    h.classList.add('hidden');
    h.dataset.pose = 'idle';
    S.heckling = false;
    S.idleSince = Date.now();
  }

  // ---- solving --------------------------------------------------------------------------

  function openSolve() {
    drawPeek();
    $('solveInput').value = '';
    $('solveMsg').textContent = '';
    $('solveView').classList.remove('hidden');
    startClock('solve');
    tellDoing('solve');
    // On a TV the answer is typed on the keyboard on the screen, with the remote.
    if (TV) { const first = $('solveKeys').querySelector('button'); if (first) first.focus(); } else $('solveInput').focus();
  }
  // The keyboard on the screen for solving on a TV: the letters, a space and ⌫.
  function buildSolveKeys() {
    const box = $('solveKeys');
    for (const row of ['ABCDEFG', 'HIJKLMN', 'OPQRSTU', 'VWXYZ', [' ', '⌫']]) {
      const r = document.createElement('div');
      r.className = 'row';
      for (const k of row) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = k === ' ' ? 'Space' : k;
        b.className = k.length > 1 || k === ' ' || k === '⌫' ? 'wide' : '';
        b.setAttribute('aria-label', k === ' ' ? 'Space' : k === '⌫' ? 'Erase' : k);
        b.addEventListener('click', () => {
          const input = $('solveInput');
          input.value = k === '⌫' ? input.value.slice(0, -1) : (input.value + k).slice(0, 80);
          $('solveMsg').textContent = '';
        });
        r.appendChild(b);
      }
      box.appendChild(r);
    }
  }

  async function trySolve() {
    const guess = $('solveInput').value.toUpperCase().trim();
    if (!letters(guess)) { $('solveMsg').textContent = 'Type your answer first.'; return; }
    $('solveView').classList.add('hidden');
    stopClock();
    let res;
    try { res = await runApi('/solve', { guess }); } catch (e) { toast(e.message); return; }
    return showSolve(res);
  }
  // A try at the answer, on the device that typed it and on everyone else's.
  function showSolve(res) {
    const mine = myTurn(), who = S.players[S.cur].name;
    stopClock();
    apply(res.state);
    if (res.correct) return solved(res.won);
    buzz('Not quite!');
    Host.pose('oops', 1500);
    Host.talk(Host.line('wrong'));
    endTurn(res.guess && !mine ? `${who} guessed "${res.guess}".` : 'Not quite!', res);
  }

  // The server banked `won` for whoever's turn it is; the board still shows
  // what was hidden, and the whole answer sweeps in.
  async function solved(won) {
    const p = S.players[S.cur];
    S.busy = true;
    renderPlayers();
    Host.talk(Host.line('solved'), 2600);
    Blip.fanfare();
    showLanded('🎉 SOLVED!', false, 2600);
    await revealAll();
    S.busy = false;
    showRound('🎉', `${p.name} solved it!`, `+${money(won)}`, 1400);
  }

  function roundLost() {
    render();
    Host.pose('oops', 2000);
    Host.talk('Three strikes! Here\'s the answer.');
    showRound('😵', 'Three strikes!', 'You don\'t get any money for this round.');
  }

  function showRound(emoji, title, hint, delay = 700) {
    $('roundEmoji').textContent = emoji;
    $('roundTitle').textContent = title;
    $('roundAnswer').textContent = S.puzzle.answer;
    $('roundHint').textContent = hint;
    $('nextRoundBtn').textContent = S.round >= S.rounds ? 'See the results' : 'Next round';
    setTimeout(() => $('roundView').classList.remove('hidden'), delay);
  }

  // ---- the end -----------------------------------------------------------------------------

  // The end of a game: the shared end window (end-window.js). A solo game saves by itself, under the
  // profile or the guest's name (on a TV, whoever is picked under "Who played?"); the server saves the
  // total it worked out, and the page only says who.
  // "Sam wins!", or everyone with the most money: "Sam and Milo tied!", "Sam, Milo and Kim tied!".
  function winTitle(ranked) {
    const names = ranked.filter(p => p.total === ranked[0].total).map(p => p.name);
    return names.length === 1 ? `${names[0]} wins!` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} tied!`;
  }
  function gameOver() {
    const ranked = S.players.slice().sort((a, b) => b.total - a.total);
    // Behind the results nothing is left to press, and nobody's turn to announce.
    if (S.puzzle) render();
    say('');
    if (S.room) {
      S.endFor = hostKey(S.snap);
      // On several devices: the host takes everyone back to the lobby for another game; anyone can leave.
      const host = !!(S.snap && S.snap.host);
      return ArcadeEnd.show({
        title: winTitle(ranked), score: money(ranked[0].total),
        detail: ranked.map(p => `${p.name} ${money(p.total)}`).join(' · '),
        save: null, noSave: host ? '' : `Waiting for ${S.snap.hostName} to go back to the lobby…`,
        ...(host ? { again: () => roomCall('again').then(applySnap, e => toast(e.message)), againLabel: '▶ Back to the lobby' } : {}),
        setup: leaveRoom, setupLabel: 'Leave lobby'
      });
    }
    const canSave = !!S.state.canSave;
    // Nothing left to come back for, unless there's a score still to save.
    if (!canSave) forgetRun();
    const run = S.run;
    const board = isAdult() ? 'adult' : 'solo';
    ArcadeEnd.show({
      title: solo() ? (ranked[0].total > 0 ? `You banked ${money(ranked[0].total)}!` : 'No money, Mo problems. Spin again, seriously!') : winTitle(ranked),
      score: money(ranked[0].total),
      detail: solo() ? '' : ranked.map(p => `${p.name} ${money(p.total)}`).join(' · '),
      save: canSave ? async who => {
        const headers = { ...pinHeaders(), ...(who.profileToken ? { 'X-Profile-Token': who.profileToken } : {}) };
        const r = await api(`/api/spinsolve/run/${run}/save`, { name: who.name, avatar: who.avatar, playedBy: who.playedBy }, headers);
        forgetRun();
        return { rank: r.rank, id: r.id, where: board === 'adult' ? 'on the Adult leaderboard' : 'on the leaderboard' };
      } : null,
      noSave: solo() ? 'Guess the... what\'s that say?? Huh.. So yeah, Guess the puzzle and get on the board.' : '',
      scores: {
        tabs: [{ id: 'solo', label: '🧒 Family' }, { id: 'adult', label: '🔞 Adult' }], tab: board,
        load: async id => ArcadeEnd.boardRows(await api(`/api/scores/spinsolve?board=${id}&limit=20`, undefined, pinHeaders()), n => money(n))
      },
      // (The adult games can close on a TV while the results are on their way: then it's back to the setup.)
      again: S.stopped ? null : startGame,
      setup: backToSetup
    });
  }

  // On a phone each player's total isn't on their card, so it's here, from the top bar's menu.
  function openTotals() {
    const list = $('totalsList');
    list.innerHTML = '';
    for (const p of S.players) {
      const li = document.createElement('li');
      li.innerHTML = '<span></span><b></b>';
      li.firstChild.textContent = p.name;
      li.lastChild.textContent = money(p.total);
      list.appendChild(li);
    }
    $('totalsView').classList.remove('hidden');
  }

  function openScores(highlightId, board = isAdult() ? 'adult' : 'solo') {
    // Both boards are open to everyone; only playing the adult level needs the PIN.
    $('scoreBoardSeg').classList.remove('hidden');
    for (const b of $('scoreBoardSeg').children) b.setAttribute('aria-pressed', String(b.dataset.board === board));
    ArcadeKit.loadScores('spinsolve', board, $('scoreList'), highlightId, pinHeaders());
    $('scoresView').classList.remove('hidden');
  }

  // ---- theme requests ------------------------------------------------------------------

  function openRequest() {
    for (const id of ['reqTopic', 'reqNote', 'reqBy']) $(id).value = '';
    $('reqMsg').textContent = '';
    $('requestForm').classList.remove('hidden');
    $('reqThanks').classList.add('hidden');
    $('requestView').classList.remove('hidden');
    $('reqTopic').focus();
  }

  async function sendRequest() {
    const topic = $('reqTopic').value.trim();
    if (!topic) { $('reqMsg').textContent = 'Type a theme idea first.'; return; }
    try {
      await api('/api/spinsolve/requests', { topic, note: $('reqNote').value.trim(), requestedBy: $('reqBy').value.trim() });
      $('requestForm').classList.add('hidden');
      $('reqThanks').classList.remove('hidden');
      setTimeout(() => $('requestView').classList.add('hidden'), 1800);
    } catch (e) { $('reqMsg').textContent = e.message; }
  }

  function backToSetup() {
    // Leaving on purpose: there's no game to come back to.
    forgetRun();
    S.puzzle = null;
    S.run = null;
    ArcadeEnd.clear();
    stopClock();
    // The letter picker (consonants and vowels) and the solve box go with the game.
    for (const id of ['roundView', 'letterView', 'solveView']) $(id).classList.add('hidden');
    toSetup();
  }
  // The setup screen, from anywhere, with nothing forgotten.
  function toSetup() {
    stopFinding();
    S.puzzle = null;
    ArcadeEnd.clear();
    stopClock();
    for (const id of ['roundView', 'letterView', 'solveView', 'totalsView', 'detailsView']) $(id).classList.add('hidden');
    show('setup');
    steps.go(1);   // back to setup starts at the first step
    if (S.stopped) { const reset = S.stopped; S.stopped = null; reset(); }
  }

  // ---- on several devices: the lobby and the game in it (spinsolve/rooms.js) -----------
  // A host opens a lobby, up to three more join from List Hosted Games or its QR
  // code, and everyone plays from their own device. The game is the same one: the
  // server runs it, whoever's turn it is makes the moves from their device, and
  // every other device is told each move as it happens and shows it the same way
  // (the wheel spinning to the same wedge, the letters lighting up).
  const SECTIONS = ['setup', 'find', 'lobby', 'game'];
  function show(id) { for (const s of SECTIONS) $(s).classList.toggle('hidden', s !== id); }
  // The button under the game, and the same one in the top bar's menu on a phone.
  function nameLeave() {
    $('quitBtn').textContent = $('setupMenuBtn').title = S.room ? 'Leave game' : 'Back to setup';
  }
  // In a game on one device it's always "your" turn; on several, only when the turn is this device's player's.
  const myTurn = () => !S.room || (!!S.snap && S.snap.you === S.cur);
  const hostSeat = snap => (snap && snap.seats.find(x => x.host)) || null;
  const hostKey = snap => { const h = hostSeat(snap); return h ? h.id : ''; };
  // The room as the server just sent it. Its clock says how long is left, which is kept as a moment on this device.
  // When someone else has become the host, everyone is told who. later: whoever asked says it (someone left, and the
  // two belong in one message). -> what there is to say, or ''.
  function setSnap(snap, later = false) {
    if (ArcadeLive.older(S.snap, snap)) return '';
    S.snap = snap;
    const c = snap && snap.clock;
    S.clk = c ? { kind: c.kind, by: c.by, ends: c.left == null ? 0 : Date.now() + c.left } : null;
    const h = hostSeat(snap);
    if (!h || h.id === S.hostWas) return '';
    // (Just opened: only someone who was the host has news.)
    const news = S.hostWas || snap.lostHost ? (h.you ? 'You\'re the host now.' : `${h.name} is the host now.`) : '';
    S.hostWas = h.id;
    if (news && !later) toast(news, 4000);
    return news;
  }
  const newNonce = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
  const roomCall = (path, body = {}) => {
    const { code, playerId, token } = S.room;
    return api(`/api/spinsolve/rooms/${code}/${path}`, { playerId, token, ...body }, pinHeaders());
  };
  const tellDoing = what => {
    if (!S.room || !S.playing) return;
    roomCall('doing', { what }).then(r => {
      if (r.ok && S.clock === (what || null)) S.clk = r.clock ? { kind: r.clock.kind, by: r.clock.by, ends: r.clock.left == null ? 0 : Date.now() + r.clock.left } : null;
    }).catch(() => { /* the arcade's own clock still counts */ });
  };
  // Whoever's turn it is opened the vowels or the answer box: this device says so and shows their clock.
  function showDoing(d) {
    if (!S.playing || S.showing || S.entering || !S.puzzle || d.by !== S.cur || myTurn()) return;
    // Said again for the same thing: the clock on this device keeps running, it doesn't start over.
    if (d.what === S.doing) return;
    if (d.clock !== undefined) S.clk = d.clock ? { kind: d.clock.kind, by: d.clock.by, ends: d.clock.left == null ? 0 : Date.now() + d.clock.left } : null;
    S.doing = d.what;
    const name = S.players[S.cur].name;
    if (d.what === 'vowel') { say(`${name} is buying a vowel.`); startClock('vowel'); }
    else if (d.what === 'solve') { say(`${name} is solving the puzzle.`); startClock('solve'); }
    else { stopClock(); say(consonantsLeft() ? turnCall() : noConsonants()); }
  }
  const settingsLine = s => `${s.rounds} round${s.rounds === 1 ? '' : 's'} · ${s.packLabel || s.levelLabel} · ${s.turnSecs ? `${s.turnSecs}-second turn timer` : 'No turn timer'}`;

  async function createLobby() {
    if (window.ArcadeStats) ArcadeStats.play();
    Blip.unlock();
    try {
      const body = { name: $('hostName').value, rounds: S.rounds, turnSecs: S.turnSecs, ...(S.pack === 'all' ? { level: S.level } : { pack: S.pack }) };
      if (window.ArcadeRemoval && !(await ArcadeRemoval.mayEnter())) return;   // waiting on the admin, or banned: the card says so
      enterRoom(await api('/api/spinsolve/rooms', body, { ...pinHeaders(), ...profileHeaders() }));
    } catch (e) { toast(e.message); }
  }

  // List Hosted Games: checked every 5 seconds while the list is on screen and the tab is showing.
  function openFind() {
    show('find');
    loadLobbies();
    stopFinding();
    S.findTimer = setInterval(() => { if (!document.hidden) loadLobbies(); }, 5000);
  }
  function stopFinding() { if (S.findTimer) { clearInterval(S.findTimer); S.findTimer = null; } }
  const askLobbies = async () => (await (await fetch('/api/spinsolve/lobbies', { headers: profileHeaders(), cache: 'no-store' })).json()).lobbies || [];
  async function loadLobbies() {
    try { paintLobbies(await askLobbies()); } catch { /* tries again in a moment */ }
  }
  function paintLobbies(list) {
    const rows = $('lobbyRows');
    rows.replaceChildren();
    $('findEmpty').classList.toggle('hidden', list.length > 0);
    for (const l of list) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lb-row';
      if (l.status === 'full' && !l.mine) b.setAttribute('aria-disabled', 'true');
      const main = document.createElement('span'); main.className = 'lb-row-main';
      const name = document.createElement('b'); name.textContent = `${l.host}'s lobby`;
      const sub = document.createElement('small'); sub.textContent = settingsLine(l.settings);
      main.append(name, sub);
      const count = document.createElement('span'); count.className = 'lb-count'; count.textContent = `${l.count}/${l.max}`;
      b.append(main, count);
      if (l.status === 'full') { const f = document.createElement('span'); f.className = 'lb-full'; f.textContent = 'FULL'; b.append(f); }
      b.addEventListener('click', () => openDetails(l));
      li.append(b);
      rows.append(li);
    }
  }
  // The lobby's details, before joining it.
  function openDetails(l) {
    if (l.mine) return api(`/api/spinsolve/rooms/${l.code}/seat`, {}, profileHeaders()).then(enterRoom, e => toast(e.message));
    S.detailsCode = l.code;
    $('detailsTitle').textContent = `${l.host}'s Spin & Solve lobby`;
    $('dPlayers').textContent = `${l.players.join(', ')} · ${l.count} of ${l.max}`;
    $('dGame').textContent = settingsLine(l.settings);
    $('dStatus').textContent = l.status === 'full' ? 'Full' : 'Waiting for players';
    $('dGuest').classList.toggle('hidden', !!profileHeaders()['X-Profile-Token']);
    if (!$('joinName').value && typeof ArcadeProfile !== 'undefined') $('joinName').value = ArcadeProfile.name() || '';
    $('joinBtn').disabled = l.status === 'full';
    $('detailsMsg').textContent = '';
    $('detailsView').classList.remove('hidden');
    $('joinBtn').focus({ preventScroll: true });
  }
  const closeDetails = () => $('detailsView').classList.add('hidden');
  async function joinLobby() {
    $('detailsMsg').textContent = '';
    try {
      if (window.ArcadeRemoval && !(await ArcadeRemoval.mayEnter())) return;   // waiting on the admin, or banned: the card says so
      const r = await api(`/api/spinsolve/rooms/${S.detailsCode}/join`, { name: $('joinName').value }, { ...pinHeaders(), ...profileHeaders() });
      closeDetails();
      enterRoom(r);
    } catch (e) { $('detailsMsg').textContent = e.message; }
  }

  function enterRoom(r) {
    stopFinding();
    // The setup's own choices come back when the room is left.
    S.own = S.own || { turnSecs: S.turnSecs, level: S.level, rounds: S.rounds };
    S.room = { code: r.code, playerId: r.playerId, token: r.token };
    try { sessionStorage.setItem('spin.room', JSON.stringify(S.room)); } catch { /* unavailable */ }
    setSnap(null);
    S.hostWas = S.endFor = '';
    S.ownMove = null;
    S.seq = 0;
    S.moves = [];
    S.showing = false;
    S.playing = false;
    show('lobby');
    connect();
  }
  // spinsolve.html?join=CODE (the home page's list, a QR code) or ?room=CODE (a chat notification).
  // Your profile finds your seat; anyone else sees the lobby's details first.
  async function openRoom(code) {
    if (typeof ArcadeProfile !== 'undefined') await ArcadeProfile.arksId().ready;   // (the page knows who's here by then)
    if (profileHeaders()['X-Profile-Token']) {
      try { return enterRoom(await api(`/api/spinsolve/rooms/${code}/seat`, {}, profileHeaders())); } catch (e) {
        if (e.status === 403) return toast(e.message, 5000);   // not allowed in; anything else: not in it yet
      }
    }
    try {
      const l = (await askLobbies()).find(x => x.code === code);
      if (l) return openDetails(l);
    } catch { /* falls through */ }
    toast('This game isn\'t available. Choose List Hosted Games to see the ones that are.', 5000);
  }

  function renderLobby(snap) {
    const host = snap.host;
    $('lobbyTitle').textContent = host ? 'Your Spin & Solve lobby' : `${snap.hostName}'s Spin & Solve lobby`;
    $('lobbyCount').textContent = `${snap.seats.length} of ${snap.max} players`;
    ArcadeQR.lobbyButton($('lobbySeats'), 'spinsolve.html', S.room.code);
    // A device that isn't there says Away, whatever its player tapped before.
    LobbyUI.seats($('lobbySeats'), snap.seats.map(s => (s.online || s.you ? s : { ...s, host: false, ready: undefined })), { max: snap.max, canMute: host,
      onMute: (seat, on) => roomCall('mute', { seat, on }).then(applySnap, e => toast(e.message)),
      // Remove Player asks the host why first (removal.js); the lobby's own updates show the seat gone.
      onRemove: seat => ArcadeRemoval.ask({ game: 'spinsolve', ...S.room, seat, name: (snap.seats.find(s => s.id === seat) || {}).name || 'this player' }) });
    $('lobbySettings').textContent = settingsLine(snap.settings);
    $('lobbyHost').classList.toggle('hidden', !host);
    $('lobbyGuest').classList.toggle('hidden', host);
    if (host) {
      const some = snap.seats.length >= 2;
      $('lobbyStart').disabled = !some || !snap.allReady;
      $('lobbyStart').textContent = !some ? 'Waiting on players to join...' : !snap.allReady ? 'Waiting on players to be ready...' : 'Players Ready, Start Game!';
    } else {
      const me = snap.seats.find(x => x.you);
      const ready = !!(me && me.ready);
      $('readyHint').classList.toggle('hidden', ready);
      $('readyBtn').textContent = ready ? 'Not ready yet' : 'Ready!';
      $('readyBtn').className = ready ? 'ghost big' : 'primary big';
      $('lobbyWait').classList.toggle('hidden', !ready);
      $('lobbyWait').textContent = `Waiting for ${snap.hostName} to start the game…`;
    }
    S.lobbyChat.render(snap.chat, { muted: snap.muted });
  }
  async function setReady() {
    const me = S.snap && S.snap.seats.find(x => x.you);
    try { applySnap(await roomCall('ready', { ready: !(me && me.ready) })); } catch (e) { toast(e.message); }
  }
  async function startRoom() {
    Blip.unlock();
    try { applySnap(await roomCall('start')); } catch (e) { toast(e.message); }
  }

  function connect() {
    if (S.es) S.es.close();
    const { code, playerId, token } = S.room;
    const q = `playerId=${encodeURIComponent(playerId)}&token=${encodeURIComponent(token)}`;
    const es = S.es = new EventSource(`/api/spinsolve/rooms/${code}/events?${q}`);
    const gone = text => { exitRoom(); toast(text, 5000); };
    es.addEventListener('state', e => { if (S.es === es) { S.skippedLink = ''; applySnap(JSON.parse(e.data)); } });
    es.addEventListener('move', e => { if (S.es === es) gotMove(JSON.parse(e.data)); });
    es.addEventListener('doing', e => { if (S.es === es) showDoing(JSON.parse(e.data)); });
    es.addEventListener('closed', () => { if (S.es === es) gone('The host closed the lobby.'); });
    // The card saying who removed them and why comes from removal.js.
    es.addEventListener('removed', () => {
      if (S.es !== es) return;
      const text = S.playing ? 'The host removed you from the game.' : 'The host removed you from the lobby.';
      exitRoom();
      if (window.ArcadeRemoval) ArcadeRemoval.out(); else toast(text, 5000);
    });
    es.addEventListener('moved', e => { if (S.es === es) { exitRoom(); toast(ArcadeLive.movedLine(e), 8000); } });
    es.addEventListener('left', () => { if (S.es === es) exitRoom(); });
    // The same person opened the game on another device (or in another tab), so this one is out of it.
    const moved = () => { if (S.es !== es) return; exitRoom(); ArcadeLive.elsewhere('spinsolve', code, enterRoom); };
    es.addEventListener('taken', moved);
    // The game is gone (or this seat is): back to the setup screen. Anything else is the arcade being
    // away for a moment, and the live updates start again, by the browser or by live.js.
    const again = () => ArcadeLive.retry(es, () => S.es === es, connect);
    es.onerror = () => {
      fetch(`/api/spinsolve/rooms/${code}?${q}`, { cache: 'no-store' })
        .then(async r => {
          if (await ArcadeLive.wasMoved(r)) moved(); else if (r.status === 404 || r.status === 403) { if (S.es === es) { gone('That game has ended.'); reopenLink(); } } else again();
        })
        .catch(again);
    };
  }

  // (Start-up skipped the link's card for this saved seat. The seat turned out to be gone, so the link gets its turn.)
  function reopenLink() {
    const code = S.skippedLink;
    S.skippedLink = '';
    if (code) openRoom(code);
  }

  // Out of the room on this device (the server already knows, or never will): back to the setup screen.
  function exitRoom() {
    if (S.es) { S.es.close(); S.es = null; }
    S.room = null;
    nameLeave();
    setSnap(null);
    S.moves = [];
    S.playing = false;
    try { sessionStorage.removeItem('spin.room'); } catch { /* unavailable */ }
    if (S.own) { S.turnSecs = S.own.turnSecs; S.level = S.own.level; S.rounds = S.own.rounds; S.own = null; }
    document.documentElement.classList.toggle('adult-mode', isAdult());
    // Not backToSetup(): a solo game this device remembers is still there to come back to.
    toSetup();
  }
  // Leaving on purpose: the server is told, so the lobby gets the seat back (or the game skips this player).
  // Someone with a profile can come back to a game that's going, from Continue on the home page.
  // A guest's seat can't be kept: leaving gives it up, so that asks first.
  const losesSeat = () => !!(S.room && S.snap && S.snap.phase === 'playing' && !profileHeaders()['X-Profile-Token']);
  function leaveRoom() {
    if (!S.room) return;
    if (S.snap && S.snap.phase === 'playing' && profileHeaders()['X-Profile-Token']) toast('Your game is saved. Find it in Continue on the arcade\'s home page.', 4000);
    roomCall('leave').catch(() => { /* gone either way */ });
    exitRoom();
  }

  // The room as the server has it. In the lobby that's the whole screen. In a game, each
  // move arrives by itself (gotMove) and is shown as it happens, so this only has to
  // start the game, end it, and catch up after a gap (a device that slept through moves).
  function applySnap(snap) {
    if (!S.room || !snap || snap.code !== S.room.code || ArcadeLive.older(S.snap, snap)) return;
    const was = S.snap;
    setSnap(snap);
    if (snap.phase === 'lobby') {
      S.playing = false;
      S.seq = snap.seq;
      S.moves = [];
      if (!$('game').classList.contains('hidden')) { ArcadeEnd.clear(); stopClock(); S.puzzle = null; for (const id of ['roundView', 'letterView', 'solveView']) $(id).classList.add('hidden'); }
      renderLobby(snap);
      show('lobby');
      return;
    }
    if (!snap.game) return;
    if (!S.playing) return enterPlay(snap, !!was && was.phase === 'lobby');
    if (S.entering) return;
    // The results are up and someone else is the host now: their Back to the lobby moves with them.
    if (snap.phase === 'over' && ArcadeEnd.has && S.endFor !== hostKey(snap)) return gameOver();
    if (snap.seq > S.seq && !S.showing && !S.moves.length && !S.acting) catchUp(snap);
    else if (S.puzzle) renderPlayers();
  }
  // The game just started (fresh), or this device came back to one that's going.
  async function enterPlay(snap, fresh) {
    S.playing = true;
    S.entering = true;   // moves that arrive before the board is up are folded into the room as it stands then
    S.seq = snap.seq;
    S.level = snap.settings.level;
    S.turnSecs = snap.settings.turnSecs;
    try {
      const { code, playerId, token } = S.room;
      const full = await api(`/api/spinsolve/rooms/${code}?playerId=${encodeURIComponent(playerId)}&token=${encodeURIComponent(token)}`, undefined, pinHeaders());
      S.banter = full.banter || null;
    } catch { /* the hosts keep the lines they had */ }
    S.entering = false;
    if (!S.room || !S.snap || !S.snap.game) return;
    snap = S.snap;
    S.seq = Math.max(S.seq, snap.seq);
    apply(snap.game);
    document.documentElement.classList.toggle('adult-mode', isAdult());
    nameLeave();
    show('game');
    ArcadeEnd.clear();
    if (snap.game.phase === 'over') return gameOver();
    if (fresh) beginRound(); else resumeRound();
  }
  function catchUp(snap) {
    S.seq = snap.seq;
    apply(snap.game);
    for (const id of ['roundView', 'letterView', 'solveView']) $(id).classList.add('hidden');
    if (snap.game.phase === 'over') return gameOver();
    ArcadeEnd.clear();
    resumeRound();
  }

  // A move someone made, as the server tells every device. This device's own move is
  // already being shown from its own answer, so only the others' are played here, one
  // at a time and in order.
  function gotMove(m) {
    if (!S.room || !m || !m.room || m.room.code !== S.room.code) return;
    const willShow = m.kind === 'left' && S.playing && !S.entering && m.seq > S.seq;
    m.host = setSnap(m.room, willShow);
    if (m.nonce && m.nonce === S.nonce) { S.seq = Math.max(S.seq, m.seq); S.ownMove = S.acting ? m : null; return; }
    if (!S.playing || S.entering || m.seq <= S.seq) return;
    S.moves.push(m);
    if (!S.showing) showMoves();
  }
  async function showMoves() {
    S.showing = true;
    try {
      while (S.moves.length && S.room) {
        const m = S.moves.shift();
        if (m.seq <= S.seq) continue;
        S.seq = m.seq;
        await showMove(m, { ...m.result, state: m.room.game });
      }
    } finally { S.showing = false; }
    // Anything that slipped by while those were playing.
    if (S.room && S.snap && S.snap.phase !== 'lobby' && S.snap.seq > S.seq) catchUp(S.snap);
  }
  async function showMove(m, res) {
    if (!res.state) return;
    if (m.kind === 'back') {
      // Someone who had left is back in their seat. Whatever this turn was in the middle of carries on.
      apply(res.state);
      renderPlayers();
      return toast(`${res.name} is back in the game.`, 4000);
    }
    if (m.kind === 'left') {
      const gone = res.removed ? `${res.name} was removed from the game.` : `${res.name} left the game.`;
      if (m.host) toast(`${gone} ${m.host}`, 5000);
      // The turn didn't move (someone else left): whatever this turn was in the middle of carries on.
      if (res.state.cur === S.cur && res.state.phase === S.state.phase) {
        apply(res.state);
        renderPlayers();
        if (!m.host) toast(gone, 4000);
        return;
      }
      $('letterView').classList.add('hidden');
      $('solveView').classList.add('hidden');
      apply(res.state);
      stopClock();
      S.wedge = null;
      $('landed').classList.add('hidden');
      render();
      say(`${gone} ${turnCall()}`);
      return resetTurn();
    }
    $('letterView').classList.add('hidden');
    $('solveView').classList.add('hidden');
    if (m.kind === 'spin') { S.busy = true; render(); return spinWheel(res); }
    if (m.kind === 'letter') return showLetter(res.ch, res, VOWELS.includes(res.ch));
    if (m.kind === 'solve') return showSolve(res);
    if (m.kind === 'timeup') { timeUpShow(); apply(res.state); return endTurn('⏰ Time\'s up!', res); }
    if (m.kind === 'next') { $('roundView').classList.add('hidden'); apply(res.state); return beginRound(); }
  }

  // A room this tab was in (a reload), or one named in the address. -> true when there was one to open.
  async function pickUpRoom() {
    if (TV) return false;
    let named = null;
    try {
      const url = new URL(location.href);
      named = url.searchParams.get('join') || url.searchParams.get('room');
      if (named !== null) {
        url.searchParams.delete('join');
        url.searchParams.delete('room');
        history.replaceState(history.state, '', url.pathname + url.search + url.hash);
      }
    } catch { /* no address to read */ }
    let kept = null;
    try { kept = JSON.parse(sessionStorage.getItem('spin.room') || 'null'); } catch { /* unavailable */ }
    const code = typeof named === 'string' && /^[A-Za-z0-9]{4}$/.test(named) ? named.toUpperCase() : null;
    // (A game named in the address, from the Continue row, is the one that was asked for. The room this tab was in is
    // in that row too, for someone signed in.)
    if (!code && /[?&]game=/.test(location.search)) { try { sessionStorage.removeItem('spin.room'); } catch { /* unavailable */ } return false; }
    if (kept && kept.code && kept.playerId && kept.token && (!code || code === kept.code)) { S.skippedLink = code || ''; enterRoom(kept); return true; }
    if (code) { await openRoom(code); return true; }
    return false;
  }

  // On a phone the setup is two steps: Game mode (with the names) and How spicy?, then the
  // rounds and the turn timer with Let's play (setup-steps.js).
  // For the TV's screen saver (tv-idle.js): with no turn timer, a turn waits as long as it takes.
  TvIdle.waits(() => ($('game').classList.contains('hidden') || ArcadeEnd.has || S.busy || (S.turnSecs && S.clock) || !S.state ? null : `${S.cur} ${S.state.phase} ${S.used.size}`));

  const steps = SetupSteps.create($('setup'), { start: $('goBtn') });
  const onStep2 = () => steps.active && steps.step === 2 && !$('setup').classList.contains('hidden');

  // Back: from a game (or its results) or a lobby to the setup screen, from
  // the setup's second step to its first, and from there to the arcade.
  // A card on top closes first, and the game stays where it is.
  const CARDS = { letterView: 'letterCancel', solveView: 'solveCancel', totalsView: 'totalsClose', scoresView: 'scoresClose', requestView: 'reqCancel', detailsView: 'detailsClose' };
  const cardUp = () => Object.keys(CARDS).find(overlayOpen);
  function closeCard(id) {
    // The letter is still owed: the card goes, the clock keeps going, and Spin's place opens it again.
    if (id === 'letterView' && letterMode !== 'vowel') { $(id).classList.add('hidden'); render(); } else $(CARDS[id]).click();
  }
  // (Going to another page loses nothing: this tab still has the seat when it comes back.)
  ArcadeBack.losing(() => false);
  ArcadeBack.setup({
    atMenu: () => !$('setup').classList.contains('hidden') && !onStep2() && !cardUp(),
    close: () => { const card = cardUp(); if (card) closeCard(card); return !!card; },
    asks: losesSeat,
    back: () => {
      if (onStep2()) steps.go(1); else if (S.room) leaveRoom(); else if (!$('find').classList.contains('hidden')) toSetup(); else backToSetup();
    },
    busy: () => !$('game').classList.contains('hidden') && !ArcadeEnd.has
  });

  // ---- how to play ----------------------------------------------------------------------

  const help = Tutorial.create('spinsolve', [
    {
      emoji: '🎯', title: 'The goal',
      html: `<p>Figure out the hidden <b>phrase</b>. The <b>category</b> under it tells you what kind of thing it is.</p>
        <p>Whoever has the most money after the last round wins.</p>
        <p>Every round has its own <b>robot host</b> to light up your letters: Vee, Tinny, Bleep, Brass, Scrappy, Ova or Puffy.</p>`
    },
    {
      emoji: '🎡', title: 'Spin, then call a letter',
      html: `<p>Tap <b>Spin</b>. Where the wheel stops is what each letter is worth.</p>
        <p>Pick a <b>consonant</b>. You earn that amount every time it's in the puzzle, and you go again: spin, buy a vowel or solve.</p>
        <p>If it isn't there, your turn ends.</p>`
    },
    {
      emoji: '💸', title: 'Watch out',
      html: `<table>
          <tr><td>💸 Bankrupt</td><td>You lose this round's money and your turn.</td></tr>
          <tr><td>🙅 Lose a turn</td><td>Your turn ends, but you keep your money.</td></tr>
        </table>`
    },
    {
      emoji: '🅰️', title: 'Vowels and solving',
      html: `<p><b>Buy a vowel</b> for $250 of this round's money. It lights up everywhere it's in the puzzle, but earns nothing. If it isn't there, your turn ends.</p>
        <p>Think you know it? Tap <b>Solve</b> and type the whole answer. Get it right and you bank this round's money, at least $1,000. Get it wrong and your turn ends.</p>`
    },
    {
      emoji: '🎮', title: 'Solo or together',
      html: `<p><b>Solo:</b> you get 3 strikes a round. A letter that isn't there, a wrong answer, running out of time, Bankrupt or Lose a turn each cost one. Your total goes on the 🏆 leaderboard.</p>
        <p><b>2–4 players on one device:</b> pass it when your turn ends.</p>
        <p class="no-tv"><b>2–4 players on their own devices:</b> create a lobby, and everyone plays the same puzzle.</p>
        <p>Only whoever solves keeps that round's money.</p>`
    },
    {
      emoji: '⏱️', title: 'The timer and the puzzles',
      html: `<p><b>Turn timer:</b> choose 30 to 90 seconds, or Off, before you start. It only runs while you're picking a letter or typing your answer. If you run out of time, your turn ends.</p>
        <p><b>Puzzles:</b> play them all, or pick one theme pack. <b>Family</b> is for everyone. <b>Cheeky</b>, <b>Spicy</b> and <b>Filthy</b> are for adults.</p>
        <p><b>Sound off?</b> Everything you'd hear also shows on the screen.</p>`
    }
  ]);

  // ---- wiring ---------------------------------------------------------------------------

  $('addPlayerBtn').addEventListener('click', () => { if (S.names.length < 4) { S.names.push(''); renderNames(); } });
  // The name was read when the page opened; a guest who picks their name (or someone
  // who signs in) after that gets it in the first box, unless it was typed over.
  if (typeof ArcadeProfile !== 'undefined' && !TV) {
    let had = ArcadeProfile.name();
    ArcadeProfile.onChange(() => {
      const now = ArcadeProfile.name();
      if (!S.names[0] || S.names[0] === had) { S.names[0] = now; renderNames(); }
      had = now;
    });
  }
  for (const b of $('modeSeg').querySelectorAll('[data-mode]')) b.addEventListener('click', () => setMode(b.dataset.mode));
  for (const b of $('roundSeg').children) {
    b.addEventListener('click', () => {
      S.rounds = Number(b.dataset.rounds);
      for (const x of $('roundSeg').children) x.setAttribute('aria-pressed', String(x === b));
    });
  }
  for (const b of $('timerSeg').children) {
    b.addEventListener('click', () => {
      S.turnSecs = Number(b.dataset.secs);
      for (const x of $('timerSeg').children) x.setAttribute('aria-pressed', String(x === b));
    });
  }
  $('goBtn').addEventListener('click', startGame);
  $('packSelect').addEventListener('change', () => { S.pack = $('packSelect').value; });
  $('suggestBtn').addEventListener('click', openRequest);
  $('reqSend').addEventListener('click', sendRequest);
  $('reqCancel').addEventListener('click', () => $('requestView').classList.add('hidden'));
  for (const b of $('scoreBoardSeg').children) b.addEventListener('click', () => openScores(null, b.dataset.board));
  $('spinBtn').addEventListener('click', spin);
  $('vowelBtn').addEventListener('click', () => openLetters('vowel'));
  $('solveBtn').addEventListener('click', openSolve);
  $('letterCancel').addEventListener('click', () => { $('letterView').classList.add('hidden'); stopClock(); tellDoing(''); });
  $('solveOk').addEventListener('click', trySolve);
  $('solveInput').addEventListener('keydown', e => { if (e.key === 'Enter') trySolve(); });
  $('solveCancel').addEventListener('click', () => { $('solveView').classList.add('hidden'); stopClock(); tellDoing(''); });
  $('nextRoundBtn').addEventListener('click', nextRound);
  $('quitBtn').addEventListener('click', async () => {
    if (S.room) { if (!losesSeat() || await ArcadeBack.ask(ArcadeBack.LEAVE_QUESTION, { settle: true })) leaveRoom(); return; }
    if (await ArcadeBack.ask('Leave this game?')) backToSetup();
  });
  $('findBack').addEventListener('click', toSetup);
  $('detailsClose').addEventListener('click', closeDetails);
  $('joinBtn').addEventListener('click', joinLobby);
  $('joinName').addEventListener('keydown', e => { if (e.key === 'Enter') joinLobby(); });
  $('readyBtn').addEventListener('click', setReady);
  $('lobbyStart').addEventListener('click', startRoom);
  $('lobbyLeave').addEventListener('click', leaveRoom);
  S.lobbyChat = LobbyUI.chat($('lobbyChat'), { send: text => roomCall('chat', { text }), lobby: true });
  $('setupMenuBtn').addEventListener('click', () => $('quitBtn').click());
  $('totalsBtn').addEventListener('click', openTotals);
  $('totalsClose').addEventListener('click', () => $('totalsView').classList.add('hidden'));
  if (TV) {
    buildSolveKeys();
    // Typing on a TV pops up its own keyboard over everything; the one on the screen is easier.
    $('solveInput').readOnly = true;
    // A spin on the TV counts as a game being played (a kids' TV keeps its adult games open).
    $('spinBtn').addEventListener('click', () => ArcadeTV.played());
    // During a game the puzzle stays in sight under the top bar, whichever
    // button the highlight is on.
    document.addEventListener('focusin', () => requestAnimationFrame(() => {
      if ($('game').classList.contains('hidden') || !document.activeElement.closest('#game')) return;
      const bar = document.querySelector('.ah');
      const top = Math.max(0, $('game').getBoundingClientRect().top + window.scrollY - (bar ? bar.getBoundingClientRect().bottom : 0) - 8);
      // Only if the button the highlight is on stays clear of the bar at the bottom.
      const below = document.activeElement.getBoundingClientRect().bottom + window.scrollY - top;
      if (below < window.innerHeight - 110) window.scrollTo({ top });
    }));
    // The adult games closed on this TV (Back to the family games, or nobody played for 4 hours): family puzzles at once.
    document.addEventListener('arcadetv:mode', e => {
      if (e.detail.adult) return;
      S.pin = '';
      const playing = isAdult() && !!S.puzzle;
      // The last round is solved, and the results (and the score) are one press away.
      const finished = playing && !!S.state && S.state.phase === 'roundover' && S.round >= S.rounds;
      const reset = () => { if (isAdult()) { S.level = 'kids'; S.pack = 'all'; } loadConfig(); };
      if (ArcadeTV.stopAdult(playing, () => { if (playing) backToSetup(); reset(); }, finished)) S.stopped = reset;
    });
  }
  $('scoresBtn').addEventListener('click', () => openScores());
  $('scoresClose').addEventListener('click', () => $('scoresView').classList.add('hidden'));
  $('helpBtn').addEventListener('click', () => help.open());
  Blip.muteButton($('muteBtn'));
  Blip.tuneButton($('tuneBtn'));

  buildWheel();
  fitWheel();
  Host.setHost('vee');
  setMode(S.mode);
  // Once the levels are known: a game this page was in the middle of comes back.
  loadConfig().then(pickUpGame);
})();
