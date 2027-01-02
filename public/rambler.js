'use strict';

// Rambler client.
//
// Four modes share one board and one scoring path. The server owns the board
// and every verdict; this file owns the clock, the dragging, and the fuss.
//
// On a TV (tv.js), the TV hosts a room as its screen: it shows the board big,
// the clock and how many words everyone has found, and everyone traces words
// on their own phone. Tracing needs a finger, so the TV doesn't play itself.
// On a kids' TV an adult opens the unfiltered dictionary from their own device.

const API = '/api/rambler';
const $ = id => document.getElementById(id);
const TV = !!(window.ArcadeTV && ArcadeTV.on);

const S = {
  config: null,
  mode: 'solo',
  size: 4,
  duration: 180,
  profile: 'kids',
  difficulty: 'normal',
  season: null,          // current season + countdown, from /config and /season
  theme: null,           // the theme pack the season is wearing, if any
  daily: null,           // today's board and the house standings, from /daily
  player: null,          // the profile currently playing; null means guest
  profiles: [],          // every profile on the server -- NOT the round roster
  avatars: [],
  adultPin: (() => { try { return sessionStorage.getItem('rambler.adultPin') || ''; } catch { return ''; } })(),

  // single-device round
  boardId: null,
  board: null,
  minLength: 3,
  players: [],          // [{ id, name }] for Pass & Play (turns)
  submissions: [],      // [{ id, name, words: [] }]
  turnIndex: 0,

  // the turn in progress
  found: [],            // [{ word, points }]
  endsAt: 0,
  ticker: null,

  // rooms
  creds: null,          // { code, playerId, token }
  room: null,           // latest snapshot
  stream: null,
  clockSkew: 0,         // serverNow - Date.now()
  findTimer: null,      // List Hosted Games asks again every few seconds while it's open
  details: null,        // the lobby whose details card is open
  cameFromList: false,  // joined from List Hosted Games, so leaving goes back to the list
  noticeId: null,       // the last notice from the room that was shown
  freshRoom: false,     // the next snapshot is the first one since joining

  results: null
};

// ---------------------------------------------------------------- utilities

async function api(path, { method = 'GET', body, headers: more } = {}) {
  // The adult pass rides on every request once it has been entered. Posts could
  // put it in the body, but GETs cannot, and a query string would leave it in
  // logs and browser history.
  const headers = { ...(more || {}) };
  if (body) headers['Content-Type'] = 'application/json';
  if (S.adultPin) headers['X-Adult-Pin'] = S.adultPin;
  // Who's playing, as the arcade knows it. With sign-in on, this is what the server
  // goes by: coins, streaks and scores only ever go to the profile it belongs to.
  const who = typeof ArcadeProfile !== 'undefined' && ArcadeProfile.token();
  if (who) headers['X-Profile-Token'] = who;

  // A server that has gone away can leave a request hanging forever, which
  // looks to the player like the game froze. Give up and say so instead.
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: Object.keys(headers).length ? headers : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    throw new Error('The arcade didn\'t answer. Check your connection, then try again.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw Object.assign(new Error((data && data.error) || `Request failed (${res.status})`), { data: data || {} });
  return data;
}

// Mirrors the server's table so the running total updates without a round
// trip. The server's number is still the one that counts.
function pointsFor(word, min = 3) {
  const n = word.length;
  if (n < min) return 0;
  if (n <= 4) return 2;
  if (n === 5) return 4;
  if (n === 6) return 6;
  if (n === 7) return 10;
  return 20;
}

function plural(n, noun) {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

function mmss(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function screen(name) {
  if (name !== 'results' && name !== 'maraResults' && window.ArcadeEnd) ArcadeEnd.clear();
  for (const id of ['setupScreen', 'dailyScreen', 'lobbyScreen', 'gateScreen',
                    'playScreen', 'resultsScreen', 'marathonScreen',
                    'maraResultsScreen']) {
    $(id).classList.toggle('hidden', id !== `${name}Screen`);
  }
  // The list of lobbies is only kept fresh while the setup screen is showing it.
  if (name !== 'setup') stopFinding();
  window.scrollTo(0, 0);
}

function segment(host, items, current, onPick) {
  host.innerHTML = '';
  for (const item of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = item.label;
    b.setAttribute('aria-pressed', String(item.value === current));
    b.onclick = () => onPick(item.value);
    host.appendChild(b);
  }
}

function chips(host, items) {
  host.innerHTML = '';
  for (const it of items) {
    const c = document.createElement('span');
    c.className = 'chip' + (it.themed ? ' themed' : '');
    c.textContent = it.word;
    if (it.path) c.dataset.word = it.word;
    if (it.points) {
      const sup = document.createElement('sup');
      sup.textContent = it.points;
      c.appendChild(sup);
    }
    host.appendChild(c);
  }
}

function say(el, text, kind = '') {
  el.textContent = text;
  el.className = `msg ${kind}`;
}

// A short message over the page (the arcade's toast, from arcade-kit.js), used where
// the browser's own alert box used to be. It stays up long enough to read.
function notice(text) {
  ArcadeKit.toast(text, ArcadeKit.readMs(text));
}

// ------------------------------------------------------------------- board

// Same 8-way adjacency the server uses, so a drag can be rejected locally
// before it costs a request. Boards are rectangular in Marathon, so this
// takes a column count rather than assuming a square.
function adjacent(a, b, cols) {
  const ar = Math.floor(a / cols), ac = a % cols;
  const br = Math.floor(b / cols), bc = b % cols;
  return a !== b && Math.abs(ar - br) <= 1 && Math.abs(ac - bc) <= 1;
}

function renderBoard(host, tiles, cols, rows, { fresh = null } = {}) {
  host.className = 'board';
  host.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  // Its shape, so a layout can keep the squares square in a box of any shape (a marathon grows).
  host.style.setProperty('--cols', cols);
  host.style.setProperty('--rows', rows);
  // Shrink the type as the grid grows, or a 7-wide board overflows the phone.
  host.style.fontSize = cols >= 7 ? '0.62em' : cols >= 6 ? '0.74em' : cols >= 5 ? '0.85em' : '1em';
  host.innerHTML = '';
  tiles.forEach((tile, i) => {
    const d = document.createElement('div');
    d.className = 'die' + (fresh && fresh.has(i) ? ' fresh' : '');
    d.dataset.i = String(i);
    d.textContent = tile === 'QU' ? 'Qu' : tile;
    host.appendChild(d);
  });
}

// ------------------------------------------------------------- word tracing

// One tracer serves every board on the page. `ctx` says which board is being
// dragged on, where to draw the word, and what to do with it.
const trace = { active: false, path: [], busy: false, ctx: null };

function traceWord() {
  if (!trace.ctx) return '';
  const tiles = trace.ctx.tiles();
  return trace.path.map(i => tiles[i]).join('');
}

function paintTrace(state = '') {
  const ctx = trace.ctx;
  if (!ctx) return;
  const dice = ctx.boardEl().children;
  for (const d of dice) d.className = 'die';
  for (const i of trace.path) {
    if (dice[i]) dice[i].className = `die on${state ? ' ' + state : ''}`;
  }
  const bar = ctx.traceEl();
  const word = traceWord();
  bar.className = `trace-bar${state ? ' ' + state : ''}`;
  if (!word) {
    bar.innerHTML = '<span class="placeholder">Drag across the letters</span>';
  } else {
    bar.textContent = word;
  }
}

// While dragging, a die only counts once the finger is near its middle.
// Going diagonally means passing right by the corners of the two dice beside
// the one you want; with the whole square as the target, those get picked up
// by accident. A circle a bit smaller than the die leaves the corners alone.
const DRAG_HIT_RADIUS = 0.36;   // of the die's width

function dieIndexAt(x, y, strict = false) {
  const el = document.elementFromPoint(x, y);
  if (!el || !el.classList.contains('die')) return -1;
  if (strict) {
    const r = el.getBoundingClientRect();
    const dx = x - (r.left + r.width / 2);
    const dy = y - (r.top + r.height / 2);
    if (Math.hypot(dx, dy) > Math.min(r.width, r.height) * DRAG_HIT_RADIUS) return -1;
  }
  return Number(el.dataset.i);
}

function extendTrace(i) {
  if (i < 0 || !trace.ctx) return;
  const path = trace.path;
  // Sliding back over the previous die undoes the last step, which is how
  // every touch word game behaves and what fingers expect.
  if (path.length >= 2 && i === path[path.length - 2]) {
    path.pop();
    paintTrace();
    return;
  }
  if (path.includes(i)) return;
  if (path.length && !adjacent(path[path.length - 1], i, trace.ctx.cols())) return;
  path.push(i);
  paintTrace();
}

// Contexts, keyed by the board element's id.
const TRACERS = {
  board: {
    boardEl: () => $('board'),
    traceEl: () => $('traceBar'),
    tiles: () => S.board,
    cols: () => S.size,
    enabled: () => !(S.room && S.room.isScreen),
    submit: w => submitWord(w)
  },
  maraBoard: {
    boardEl: () => $('maraBoard'),
    traceEl: () => $('maraTrace'),
    tiles: () => M.board,
    cols: () => M.cols,
    enabled: () => !!M.id && !M.over,
    submit: w => marathonWord(w)
  }
};

function bindTracing() {
  for (const wrap of document.querySelectorAll('.board-wrap')) {
    const boardEl = wrap.querySelector('.board');
    if (!boardEl || !TRACERS[boardEl.id]) continue;
    const ctx = TRACERS[boardEl.id];

    wrap.addEventListener('pointerdown', e => {
      if (!ctx.enabled()) return;
      const i = dieIndexAt(e.clientX, e.clientY);
      if (i < 0) return;
      e.preventDefault();
      Sound.arm();
      trace.ctx = ctx;
      trace.active = true;
      trace.path = [i];
      paintTrace();
    });

    wrap.addEventListener('pointermove', e => {
      if (!trace.active || trace.ctx !== ctx) return;
      e.preventDefault();
      extendTrace(dieIndexAt(e.clientX, e.clientY, true));
    });
  }

  const finish = () => {
    if (!trace.active) return;
    trace.active = false;
    const word = traceWord();
    const ctx = trace.ctx;
    if (word.length && ctx) ctx.submit(word);
    else paintTrace();
  };
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
}

// ------------------------------------------------------------ word submission

function flashTrace(state, word) {
  paintTrace(state);
  if (trace.ctx) trace.ctx.traceEl().textContent = word;
  setTimeout(() => {
    trace.path = [];
    paintTrace();
  }, state === 'ok' ? 350 : 550);
}

async function submitWord(raw) {
  const word = String(raw || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!word || trace.busy) return;

  if (word.length < S.minLength) return flashTrace('no', `${word} — too short`);
  if (S.found.some(f => f.word === word)) return flashTrace('no', `${word} — already got it`);

  trace.busy = true;
  try {
    const verdict = await api('/check', { method: 'POST', body: { boardId: S.boardId, word } });
    if (!verdict.valid) {
      Sound.reject();
      flashTrace('no', `${word} — ${verdict.reason}`);
      return;
    }
    const themed = !!verdict.themed;
    const points = pointsFor(word, S.minLength) * (themed ? 2 : 1);
    S.found.push({ word, points, themed });
    Sound.word(word.length);
    flashTrace('ok', word);
    if (themed) celebrateThemeWord(word, points);
    renderFound();
    if (S.mode === 'room') pushRoomWords();
  } catch (e) {
    flashTrace('no', e.message);
  } finally {
    trace.busy = false;
  }
}

function renderFound() {
  const total = S.found.reduce((a, f) => a + f.points, 0);
  $('foundCount').textContent = plural(S.found.length, 'word');
  $('foundPoints').textContent = plural(total, 'pt');
  chips($('foundChips'), [...S.found].reverse());
}

let pushTimer = null;
function pushRoomWords() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    if (!S.creds) return;
    api(`/rooms/${S.creds.code}/words`, {
      method: 'POST',
      body: { ...S.creds, words: S.found.map(f => f.word) }
    }).catch(() => { /* the next word resends the whole list */ });
  }, 250);
}

// ------------------------------------------------------------------- clock

// How to play or the Points chart is over the game. A clock this device keeps (on your own, or passing one device
// around, and a Marathon run) waits while either is open and carries on from where it was; a lobby's clock is
// everyone's, so it keeps going for the others.
const covered = () => !!(window.ramblerTutorial && window.ramblerTutorial.isOpen);
// While such a clock waits, the letters, the word being made and the words found are hidden: the wait isn't
// thinking time. A lobby's view stays as it is.
function veilClock() {
  const open = typeof Tutorial !== 'undefined' && Tutorial.open;
  Tutorial.veil([$('board'), $('traceBar'), $('typeRow'), $('foundChips')], open && !!S.ticker && !!S.clockWaits);
  Tutorial.veil([$('maraBoard'), $('maraTrace'), $('maraInput'), $('maraChips')], open && !!M.id && !M.over && !!M.ticker);
}
if (typeof Tutorial !== 'undefined' && Tutorial.watch) Tutorial.watch(() => veilClock());

// total: how long the round is altogether, for a round this page comes into partway (the bar starts where it is).
function startClock(endsAt, onDone, { waits = false, total: whole = 0 } = {}) {
  S.endsAt = endsAt;
  S.clockWaits = waits;
  clearInterval(S.ticker);
  const total = Math.max(1, whole, endsAt - (Date.now() + S.clockSkew));
  let at = Date.now();

  const tick = () => {
    const now = Date.now();
    if (waits && covered()) { S.endsAt += now - at; at = now; return; }
    at = now;
    const left = S.endsAt - (Date.now() + S.clockSkew);
    $('clock').textContent = mmss(left);
    const frac = Math.max(0, Math.min(1, left / total));
    $('timerFill').style.width = `${frac * 100}%`;

    const urgent = left <= 10000;
    const warn = left <= 30000;
    $('clock').className = `clock${urgent ? ' urgent' : warn ? ' warn' : ''}`;
    $('timerFill').className = `timer-fill${urgent ? ' urgent' : ''}`;

    if (left <= 0) {
      clearInterval(S.ticker);
      S.ticker = null;
      veilClock();
      if (onDone) onDone();
    }
  };
  tick();
  S.ticker = setInterval(tick, 250);
  veilClock();
}

function stopClock() {
  clearInterval(S.ticker);
  S.ticker = null;
  S.clockWaits = false;
  veilClock();
}

// ------------------------------------------------------------ single device

async function newBoard() {
  const data = await api('/board', {
    method: 'POST',
    body: { size: S.size, profile: S.profile, difficulty: S.difficulty, adultPin: S.adultPin }
  });
  S.boardId = data.boardId;
  S.board = data.board;
  S.size = data.size;
  S.minLength = data.minLength;
}

function beginTurn() {
  const player = S.players[S.turnIndex];
  S.found = [];
  trace.path = [];
  trace.ctx = TRACERS.board;

  renderBoard($('board'), S.board, S.size, S.size);
  paintTrace();
  renderFound();

  const alone = S.mode === 'solo' || S.mode === 'daily';
  $('turnName').innerHTML = '';
  if (!alone) {
    const b = document.createElement('b');
    b.textContent = player.name;
    $('turnName').append(b, "'s turn");
  }
  $('playRoster').classList.add('hidden');   // single-device modes have no roster
  $('typeRow').classList.remove('hidden');
  $('traceBar').classList.remove('hidden');
  $('foundChips').parentElement.classList.remove('hidden');
  $('doneBtn').textContent = "I'm done";

  screen('play');
  startClock(Date.now() + S.duration * 1000, endTurn, { waits: true });
}

function endTurn() {
  stopClock();
  S.submissions.push({
    id: S.players[S.turnIndex].id,
    name: S.players[S.turnIndex].name,
    words: S.found.map(f => f.word)
  });

  S.turnIndex++;
  if (S.turnIndex < S.players.length) return showGate();
  finishSingleDevice();
}

function showGate() {
  const player = S.players[S.turnIndex];
  $('gateName').textContent = player.name;
  $('gateNote').textContent = S.turnIndex === 0
    ? "Everyone gets the same board. Don't peek before your turn."
    : `Same board as before. ${S.duration / 60 >= 1 ? '' : ''}Hand the device over.`;
  screen('gate');
}

async function finishSingleDevice() {
  try {
    const results = await api('/score', {
      method: 'POST',
      body: {
        boardId: S.boardId,
        players: S.submissions,
        // Solo and the daily bank for the signed-in profile. In a shared-device
        // game there is no way to know which player is the profile, so nothing
        // is banked.
        profileId: (S.mode === 'solo' || S.mode === 'daily') && S.player
          ? S.player.id
          : undefined,
        // A guest's daily goes on today's board under the name they play under.
        ...(S.mode === 'daily' && !S.player ? guestWho() : {})
      }
    });
    showResults(results);
  } catch (e) {
    notice(e.message);
    screen('setup');
  }
}

// ------------------------------------------------------------------- daily

// One board a day, the same sixteen letters for everyone in the house,
// generated from the date. The point of it is the comparison, so everything
// here is about where you stand rather than what you scored.
const D = { ticker: null };

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
                'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const WEEKDAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY',
                  'THURSDAY', 'FRIDAY', 'SATURDAY'];

// '2026-09-13' as a local date. new Date('2026-09-13') parses as UTC and can
// land on the 12th west of Greenwich, which would put the wrong number on the
// card for half the world.
function localDate(day) {
  const [y, m, d] = String(day || '').split('-').map(Number);
  return (y && m && d) ? new Date(y, m - 1, d) : new Date();
}

function ordinal(n) {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
}

async function loadDaily() {
  const guest = S.player ? '' : guestName();
  const q = S.player ? `?playerId=${S.player.id}&profile=${S.profile}`
    : `?profile=${S.profile}${guest ? `&guest=${encodeURIComponent(guest)}` : ''}`;
  // A guest's hidden id goes in a header, never the address, so it stays out of logs.
  S.daily = await api('/daily' + q, guest ? { headers: { 'X-Guest-Id': guestIdOf() } } : undefined);
  return S.daily;
}

// The strip above the modes. Deliberately not one of the mode tiles: the
// daily expires, and a row that reads the same every day would stop being
// looked at by the second week.
function renderDailyCard() {
  const card = $('dailyCard');
  const d = S.daily;
  if (!d) {
    $('dcSub').textContent = 'One board a day for the whole house, with four minutes on the clock.';
    $('dcRight').textContent = '';
    return;
  }

  const date = localDate(d.day);
  $('dcDay').textContent = String(date.getDate());
  $('dcMonth').textContent = MONTHS[date.getMonth()];

  const played = !!d.alreadyPlayed;
  card.classList.toggle('played', played);

  const standings = d.standings || [];
  if (played) {
    const rank = standings.findIndex(r => r.playerId === (S.player && S.player.id)) + 1;
    $('dcSub').textContent = standings.length > 1
      ? `You scored ${d.yourResult.score}, and you're ${rank === 1 ? 'in 1st place' : `${ordinal(rank)} of ${standings.length}`}.`
      : `You scored ${d.yourResult.score}. Nobody else has played it yet.`;
    $('dcRight').textContent = '✓';
  } else {
    $('dcSub').textContent = standings.length
      ? `${standings.length} ${standings.length === 1 ? 'person has' : 'people have'} played today. Your turn!`
      : 'One board a day for the whole house, with four minutes on the clock.';
    $('dcRight').textContent = '›';
  }
}

async function openDaily() {
  screen('daily');
  say($('dailyMsg'), '');
  $('dailyStandings').innerHTML = '<div class="note">Loading…</div>';
  try {
    await loadDaily();
  } catch (e) {
    say($('dailyMsg'), e.message, 'err');
    $('dailyStandings').innerHTML = '';
    return;
  }
  renderDaily();
  startDailyCountdown();
}

function renderDaily() {
  const d = S.daily;
  if (!d) return;

  const date = localDate(d.day);
  $('dhDay').textContent = String(date.getDate());
  $('dhRest').textContent = `${MONTHS[date.getMonth()]} · ${WEEKDAYS[date.getDay()]}`;

  const standings = d.standings || [];
  const played = !!d.alreadyPlayed;

  // Three numbers, and only the ones that are actually about today. A career
  // total on this screen would blunt the only thing it is for.
  const stats = [
    // The flame is for a streak that exists. Hanging one off a zero
    // congratulates somebody for nothing.
    { value: !S.player ? '—'
      : S.player.streak > 0 ? `\u{1F525} ${S.player.streak}` : '0',
      label: 'day streak', lit: !!(S.player && S.player.streak > 1) },
    { value: String(standings.length),
      label: standings.length === 1 ? 'has played' : 'have played', lit: false },
    { value: String(d.totalWords || 0), label: 'words to find', lit: false }
  ];
  const host = $('dhStats');
  host.innerHTML = '';
  for (const st of stats) {
    const el = document.createElement('div');
    el.className = 'dh-stat' + (st.lit ? ' lit' : '');
    el.innerHTML = '<b></b><span></span>';
    el.querySelector('b').textContent = st.value;
    el.querySelector('span').textContent = st.label;
    host.appendChild(el);
  }

  $('dailyPlayBtn').textContent = played
    ? 'Play it again'
    : 'Play the daily challenge';

  // Replaying is allowed and banks nothing. Saying so is better than either
  // locking the board -- which means telling a seven-year-old no -- or letting
  // someone grind the same sixteen letters until the standings are a lie.
  const mins = Math.round((d.durationSec || 240) / 60);
  if (played) {
    $('dailyReplayNote').textContent =
      `Your ${d.yourResult.score} is the score that counts today. ` +
      'You can play it again as much as you want, just for fun.';
  } else {
    $('dailyReplayNote').textContent = `You get ${mins} minutes and only one try that counts.`;
  }

  renderDailyStandings($('dailyStandings'), standings, { empty: false });
  $('dailyBoardSub').textContent = dictionaryNote(standings);
}

// Everyone gets the same letters, but not the same word list, and pretending
// otherwise would make the standings quietly dishonest.
function dictionaryNote(standings) {
  if (!standings.length) return 'Nobody has played yet. Be first on the leaderboard.';
  const lists = new Set(standings.map(r => r.profile));
  if (lists.size > 1) {
    return 'Everyone gets the same letters, but the unfiltered list has more words to find. ' +
      'The tag shows which list each person played.';
  }
  return 'Everyone gets the same letters.';
}

// The daily screen says it once, under its heading (dictionaryNote), so its list stays empty.
function renderDailyStandings(host, standings, { mineId = null, empty = true } = {}) {
  host.innerHTML = '';
  if (!standings.length) {
    if (empty) host.innerHTML = '<div class="note">No scores yet today.</div>';
    return;
  }
  const me = mineId || (S.player ? S.player.id : S.daily && S.daily.youId) || null;
  standings.forEach((r, i) => {
    const row = document.createElement('div');
    row.className = 'd-row' + (i === 0 ? ' first' : '') + (r.playerId === me ? ' mine' : '');
    row.innerHTML =
      '<span class="r"></span><span class="av"></span><span class="nm"></span>' +
      '<span class="tag"></span><span class="s"></span>';
    row.querySelector('.r').textContent = String(i + 1);
    showAvatar(row.querySelector('.av'), r.avatar);
    row.querySelector('.nm').textContent = r.name;
    row.querySelector('.tag').textContent = r.profile === 'adult' ? 'unfiltered' : 'kids';
    row.querySelector('.s').textContent = String(r.score);
    host.appendChild(row);
  });
}

// Counts down to local midnight, when the board turns over. A date with no
// deadline attached is just a date.
function startDailyCountdown() {
  stopDailyCountdown();
  const paint = () => {
    const el = $('dhCountdown');
    if (!el || !S.daily || !S.daily.resetsAt) return;
    const left = new Date(S.daily.resetsAt).getTime() - Date.now();
    if (left <= 0) {
      el.textContent = 'There\'s a new board. Reload to play it.';
      return stopDailyCountdown();
    }
    const h = Math.floor(left / 3600000);
    const m = Math.floor((left % 3600000) / 60000);
    el.textContent = h > 0
      ? `New board in ${h}h ${m}m`
      : `New board in ${m} ${m === 1 ? 'minute' : 'minutes'}`;
  };
  paint();
  D.ticker = setInterval(paint, 30000);
}

function stopDailyCountdown() {
  clearInterval(D.ticker);
  D.ticker = null;
}

// The daily borrows the single-device round wholesale. It does not get to
// choose the board, the shape, the difficulty or the clock -- that is what
// makes the standings mean anything.
async function playDaily() {
  if (window.ArcadeStats) ArcadeStats.play();
  say($('dailyMsg'), '');
  try {
    const d = await loadDaily();
    S.mode = 'daily';
    S.boardId = d.boardId;
    S.board = d.board;
    S.size = d.size;
    S.minLength = d.minLength;
    S.duration = d.durationSec || 240;
    S.players = [{ id: 'p0', name: S.player ? S.player.name : guestName() || 'You' }];
    S.submissions = [];
    S.turnIndex = 0;
    stopDailyCountdown();
    beginTurn();
  } catch (e) {
    say($('dailyMsg'), e.message, 'err');
  }
}

// Where the round just played left you. Shown on the results screen under the
// score, because "47 points" means nothing until you know whether it beat Dad.
function showDailyResult(daily) {
  const panel = $('dailyResultPanel');
  if (!daily) { panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');

  const standings = daily.standings || [];
  const you = daily.you;
  const rank = you ? standings.findIndex(r => r.playerId === you.playerId) + 1 : 0;

  if (!S.player && !daily.you) {
    // A guest with no name isn't on the standings; there's nothing to say about them.
    $('dailyResultHeading').textContent = 'Today’s scores';
    $('dailyResultSub').textContent = '';
  } else if (!daily.counted) {
    $('dailyResultHeading').textContent = 'Today’s scores';
    $('dailyResultSub').textContent =
      `You already played today, so this one was just for fun. Your score today is still ${you ? you.score : 0}.`;
  } else if (rank === 1 && standings.length > 1) {
    $('dailyResultHeading').textContent = 'You’re in 1st place!';
    $('dailyResultSub').textContent =
      `You beat ${standings.length - 1} other ${standings.length === 2 ? 'person' : 'people'}!`;
    Sound.kaching();
    Fx.banner('1ST PLACE TODAY!', `${plural(you.score, 'point')}`, { tone: 'gold', ms: 2100 });
    Fx.burst({ count: 130, coins: 18 });
  } else if (rank) {
    const above = standings[rank - 2];
    const gap = above ? above.score - you.score : 0;
    $('dailyResultHeading').textContent = `${ordinal(rank)} of ${standings.length}`;
    $('dailyResultSub').textContent = above
      ? `${above.name} is ${gap} ${gap === 1 ? 'point' : 'points'} ahead.`
      : 'You’re the first one to play today.';
  } else {
    $('dailyResultHeading').textContent = 'Today’s scores';
    $('dailyResultSub').textContent = '';
  }

  renderDailyStandings($('dailyResultStandings'), standings,
    { mineId: you ? you.playerId : null });
}

// ---------------------------------------------------------------- profiles

// The profile is whoever this device is signed in as through ARKS ID (the
// arcade's Who's playing? card, profile.js). Rambler used to keep its own list
// of profiles anyone could pick from; that's gone (the maintainer, 2026-11-28),
// so without ARKS ID everyone plays as a guest.

// Arcade profiles use drawn avatars ("shiba:3"); older Rambler ones are emoji.
function showAvatar(el, avatar) {
  if (typeof Avatars !== 'undefined' && /^[a-z]+:/.test(String(avatar))) {
    el.textContent = '';
    el.style.display = 'inline-block';
    el.style.width = el.style.height = '1.6em';
    el.style.verticalAlign = 'middle';
    Avatars.put(el, avatar);
  } else {
    el.textContent = avatar;
  }
}

async function loadProfiles() {
  // On an arcade with sign-in, wait until it's known who is signed in on this device,
  // so the request below carries their profile token the first time.
  const signIn = typeof ArcadeProfile !== 'undefined' && ArcadeProfile.arksId();
  if (signIn && signIn.ready) await signIn.ready.catch(() => {});
  try {
    const data = await api('/players');
    S.profiles = data.players || [];
  } catch {
    S.profiles = [];
  }
  // There's nobody to pick: the list holds only whoever this device is signed
  // in as, and anyone else plays as a guest.
  S.player = S.profiles[0] || null;
  renderProfileChip();
}

function setProfile(player) {
  S.player = player;
  renderProfileChip();
  renderMaraFound();
  refreshDailyCard();
}

function profileMeta(p) {
  if (!p) return '';
  const bits = [];
  if (p.streak > 0) bits.push(`\u{1F525} ${p.streak}`);
  bits.push(`${p.coins} \u{1FA99}`);
  return bits.join(' \u00B7 ');
}

function renderProfileChip() {
  const chip = $('profileBtn');
  chip.classList.toggle('signed', !!S.player);
  showAvatar($('pcAvatar'), S.player ? S.player.avatar : '\u{1F464}');
  $('pcName').textContent = S.player ? S.player.name : 'Guest';
  $('pcMeta').textContent = S.player ? profileMeta(S.player) : 'tap to pick';
}

async function showProfilePicker() {
  await loadProfiles();
  // The arcade's own Who's playing? card is the only place to choose: signing
  // in with ARKS ID, or playing as a guest.
  if (!S.player && typeof ArcadeProfile !== 'undefined') ArcadeProfile.open();
}

async function openProfileDetail() {
  if (!S.player) return showProfilePicker();
  let full;
  try {
    full = await api(`/players/${S.player.id}`);
  } catch {
    return showProfilePicker();
  }
  S.player = { ...S.player, ...full };
  renderProfileChip();

  $('pdTitle').textContent = full.name;

  const stats = [
    ['Streak', full.streak + (full.streak === 1 ? ' day' : ' days')],
    ['Best streak', full.longestStreak],
    ['Coins', full.coins],
    ['Rounds', full.games],
    ['Best score', full.bestScore],
    ['Marathon', full.bestMarathon],
    ['Longest word', full.bestWord || '\u2014']
  ];
  $('pdStats').innerHTML = '';
  for (const [label, value] of stats) {
    const el = document.createElement('div');
    el.className = 'pdstat';
    el.innerHTML = '<span></span><b></b>';
    el.querySelector('span').textContent = label;
    el.querySelector('b').textContent = String(value);
    $('pdStats').appendChild(el);
  }

  // Season badges: what they took home from boards that have since cleared.
  let badges = [];
  try {
    const seasonData = await api(`/season?playerId=${full.id}`);
    badges = seasonData.badges || [];
    S.season = seasonData;
  } catch { badges = []; }

  $('pdBadgeCount').textContent = badges.length ? String(badges.length) : '';
  const badgeHost = $('pdBadges');
  badgeHost.innerHTML = '';
  if (!badges.length) {
    badgeHost.innerHTML =
      '<div class="note">You don\'t have any badges yet. If you\'re on a leaderboard when the season ends, your place there becomes a badge.</div>';
  } else {
    for (const b of badges) {
      const el = document.createElement('div');
      el.className = 'badge' + (b.rank === 1 ? ' gold' : '');
      el.innerHTML =
        '<div class="bg-rank"></div><div class="bg-board"></div>' +
        '<div class="bg-season"></div><div class="bg-score"></div>';
      el.querySelector('.bg-rank').textContent = b.rank === 1 ? '\u{1F3C6}' : `#${b.rank}`;
      el.querySelector('.bg-board').textContent = boardName(b.boardKey);
      el.querySelector('.bg-season').textContent = b.seasonLabel;
      el.querySelector('.bg-score').textContent = `${b.score} pts`;
      badgeHost.appendChild(el);
    }
  }

  $('pdMsCount').textContent = `${full.earnedCount}/${full.milestoneTotal}`;
  const host = $('msGrid');
  host.innerHTML = '';
  for (const m of full.milestones) {
    const el = document.createElement('div');
    el.className = 'ms' + (m.earned ? ' earned' : '');
    el.title = m.blurb + (m.earned ? '' : ` \u2014 ${m.coins} coins`);
    el.innerHTML = '<div class="em"></div><span class="lb"></span>';
    el.querySelector('.em').textContent = m.emoji;
    el.querySelector('.lb').textContent = m.earned ? m.label : m.blurb;
    host.appendChild(el);
  }

  $('profileDetailOverlay').classList.remove('hidden');
}

// A hint on a classic board. Costs coins; the word still has to be found on
// the grid, so it buys a direction rather than the points.
async function classicHint() {
  if (!S.player) {
    notice('Hints cost coins — pick a profile first.');
    return showProfilePicker();
  }
  try {
    const r = await api('/hint', {
      method: 'POST',
      body: { boardId: S.boardId, playerId: S.player.id, found: S.found.map(f => f.word) }
    });
    S.player.coins = r.coins;
    renderProfileChip();
    Sound.coin();
    Fx.banner(r.word, `hint \u2014 cost ${r.cost} coins`, { tone: 'teal', ms: 1700 });
  } catch (e) {
    notice(e.message);
  }
}

// ---------------------------------------------------------------- marathon

// A run lives on the server; this mirrors just enough to draw it. The clock in
// particular is the server's -- the browser only renders a countdown to it.
const M = {
  id: null,
  board: [],
  cols: 4,
  rows: 4,
  minLength: 3,
  score: 0,
  level: 1,
  found: [],
  endsAt: 0,
  maxHeld: 1,          // most time held this run, so the gauge has a scale
  growEvery: 5,
  nextGrowIn: 5,
  over: false,
  ticker: null,
  risingFrom: 0,
  heartOn: false
};

function viceOn(on) {
  document.body.classList.toggle('in-vice', on);
}

async function startMarathon() {
  if (window.ArcadeStats) ArcadeStats.play();
  Sound.arm();
  const diff = S.config.difficulties.find(d => d.id === S.difficulty);
  $('maraHintCost').textContent = diff ? `(${diff.hintCost})` : '';
  const data = await api('/marathon', {
    method: 'POST',
    body: { profile: S.profile, difficulty: S.difficulty, adultPin: S.adultPin }
  });
  M.holding = false; M.at = 0;
  applyMarathon(data, { first: true });
  screen('marathon');
  viceOn(true);
  marathonTick();
  clearInterval(M.ticker);
  M.ticker = setInterval(marathonTick, 200);
}

function applyMarathon(d, { first = false, grew = null } = {}) {
  const prevScore = M.score;
  M.id = d.id;
  M.cols = d.cols;
  M.rows = d.rows;
  M.minLength = d.minLength;
  M.score = d.score;
  M.level = d.level;
  M.found = d.found || [];
  M.endsAt = d.endsAt;
  M.nextGrowIn = d.nextGrowIn;
  M.over = !!d.over;
  S.clockSkew = d.serverNow - Date.now();

  const left = M.endsAt - (Date.now() + S.clockSkew);
  M.maxHeld = Math.max(M.maxHeld, left, 1);

  // A grown board shifts every index, so it is redrawn wholesale with the new
  // tiles marked rather than patched in place.
  const freshSet = new Set();
  if (grew) {
    const added = grew.side === 'top' ? [...Array(grew.cols).keys()]
      : grew.side === 'bottom' ? [...Array(grew.cols).keys()].map(i => d.board.length - grew.cols + i)
      : grew.side === 'left' ? [...Array(grew.rows).keys()].map(r => r * grew.cols)
      : [...Array(grew.rows).keys()].map(r => r * grew.cols + grew.cols - 1);
    added.forEach(i => freshSet.add(i));
  }

  M.board = d.board;
  trace.ctx = TRACERS.maraBoard;
  renderBoard($('maraBoard'), M.board, M.cols, M.rows, { fresh: freshSet.size ? freshSet : null });
  if (first) { trace.path = []; paintTrace(); }

  $('maraLevel').textContent = String(M.level);
  if (!first) Fx.countUp($('maraScore'), prevScore, M.score, 500);
  else $('maraScore').textContent = String(M.score);

  renderMaraFound();
  renderPips();
}

function renderPips() {
  const host = $('maraPips');
  const every = Math.max(1, M.growEvery);
  const done = every - Math.min(every, M.nextGrowIn);
  host.innerHTML = '';
  for (let i = 0; i < every; i++) {
    const pip = document.createElement('i');
    if (i < done) pip.className = 'lit';
    host.appendChild(pip);
  }
  const imminent = M.nextGrowIn <= 1 && !M.over;
  $('maraGrowMeter').classList.toggle('imminent', imminent);

  // One word from a new row: start the heartbeat. This is a real near-miss,
  // not a manufactured one -- the grid genuinely grows on the next word.
  if (imminent && !M.heartOn) { Sound.startHeartbeat(); M.heartOn = true; }
  if (!imminent && M.heartOn) { Sound.stopHeartbeat(); M.heartOn = false; }
}

function renderMaraFound() {
  $('maraFoundCount').textContent = plural(M.found.length, 'word');
  const coins = S.player ? S.player.coins : null;
  $('maraCoins').textContent = coins === null ? '' : `${coins} coins`;
  chips($('maraChips'), [...M.found].reverse().map(f => ({ word: f.word, points: f.points, themed: f.themed })));
}

// The run's clock is the server's: it's told when How to play or the Points chart opens and closes, and waits too.
function holdMarathon(on) {
  const id = M.id;
  api(`/marathon/${id}/hold`, { method: 'POST', body: { on } }).then(d => {
    if (on || M.id !== id || !d || !Number.isFinite(d.endsAt)) return;
    M.endsAt = d.endsAt;
    S.clockSkew = d.serverNow - Date.now();
  }).catch(() => { /* the next word or hint ends the server's wait, and the run running out here ends the run (endMarathon) */ });
}

function marathonTick() {
  if (!M.id) return;
  const now = Date.now();
  const hold = covered() && !M.over;
  if (hold !== !!M.holding) { M.holding = hold; holdMarathon(hold); }
  if (hold) { M.endsAt += M.at ? now - M.at : 0; M.at = now; return; }
  M.at = now;
  const left = M.endsAt - (Date.now() + S.clockSkew);
  $('maraClock').textContent = mmss(left);

  const frac = Math.max(0, Math.min(1, left / M.maxHeld));
  $('maraGauge').style.width = `${frac * 100}%`;

  const urgent = left <= 10000;
  const warn = left <= 25000;
  $('maraClock').className = `mara-clock${urgent ? ' urgent' : warn ? ' warn' : ''}`;
  $('maraGauge').classList.toggle('urgent', urgent);

  // The riser runs only while the run is genuinely about to end, and stops the
  // moment a word buys enough time to pull clear.
  if (urgent && left > 0 && !M.risingFrom) {
    M.risingFrom = Date.now();
    Sound.startRiser(Math.max(2, left / 1000));
  }
  if (!urgent && M.risingFrom) { Sound.stopRiser(); M.risingFrom = 0; }

  if (left <= 0 && !M.over) {
    M.over = true;
    endMarathon();
  }
}

async function marathonWord(raw) {
  const word = String(raw || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!word || trace.busy || M.over) return;
  if (word.length < M.minLength) return flashTrace('no', `${word} — too short`);
  if (M.found.some(f => f.word === word)) return flashTrace('no', `${word} — already found`);

  trace.busy = true;
  try {
    const r = await api(`/marathon/${M.id}/word`, { method: 'POST', body: { word } });
    if (!r.valid) {
      Sound.reject();
      flashTrace('no', `${word} — ${r.reason}`);
      return;
    }

    const grew = r.grew;
    Sound.word(word.length);
    flashTrace('ok', word);
    if (r.themed) celebrateThemeWord(word, r.points);

    // Show where the time came from before the clock changes, so the jump has
    // a visible cause.
    Fx.flyTo(`+${r.seconds}s`, $('maraTrace'), $('maraClock'), { tone: 'teal' });
    if (r.points > 0) Fx.flyTo(`+${r.points}`, $('maraTrace'), $('maraScore'), { tone: 'pink' });
    $('maraGauge').classList.remove('gain');
    void $('maraGauge').offsetWidth;
    $('maraGauge').classList.add('gain');

    applyMarathon(r, { grew });
    const mega = word.length >= 8 && r.points > 0;

    // Both can happen at once. Queue the second rather than dropping it --
    // an eight-letter word that also grows the grid deserves both.
    if (grew) {
      celebrateGrowth(grew);
      if (mega) setTimeout(() => megaWord(word), 1700);
    } else if (mega) {
      megaWord(word);
    }
  } catch (e) {
    console.error('marathon word failed:', e);
    Sound.reject();
    flashTrace('no', e.message);
  } finally {
    trace.busy = false;
  }
}

// The pay-off the heartbeat was building to.
function celebrateGrowth(grew) {
  Sound.bassDrop();
  M.heartOn = false;
  Fx.flash('rgba(255,46,196,.55)');
  $('maraBoard').classList.remove('growing');
  void $('maraBoard').offsetWidth;
  $('maraBoard').classList.add('growing');
  Fx.banner(`LEVEL ${grew.level}`, `${grew.cols} × ${grew.rows} — new row ${grew.side}`, { tone: 'teal', ms: 1500 });
  Fx.burst({ count: 70, coins: 0 });
}

// Eight letters or more. Rare enough that a screen-filler still means something.
function megaWord(word) {
  Sound.fanfare();
  Fx.banner('MEGA WORD', word, { tone: 'gold', ms: 2200 });
  Fx.burst({ count: 170, coins: 26 });
}

async function marathonHint() {
  if (!S.player) return notice('Pick a profile first — hints cost coins.');
  try {
    const r = await api(`/marathon/${M.id}/hint`, { method: 'POST', body: { playerId: S.player.id } });
    S.player.coins = r.coins;
    Sound.coin();
    Fx.banner(r.word, `hint — costs ${r.cost} coins`, { tone: 'teal', ms: 1600 });
    applyMarathon(r);
  } catch (e) {
    notice(e.message);
  }
}

async function endMarathon() {
  clearInterval(M.ticker);
  M.ticker = null;
  veilClock();
  Sound.stopRiser();
  Sound.stopHeartbeat();
  M.risingFrom = 0;
  M.heartOn = false;

  let done;
  try {
    done = await api(`/marathon/${M.id}/finish`, {
      method: 'POST',
      body: S.player ? { profileId: S.player.id } : {}
    });
  } catch (e) {
    backToSetup();
    return;
  }
  M.result = done;
  if (done.progress && done.progress.player) S.player = done.progress.player;
  showMarathonResults(done);
}

function showMarathonResults(done) {
  screen('maraResults');
  viceOn(true);

  $('maraFinalScore').textContent = '0';
  Fx.countUp($('maraFinalScore'), 0, done.finalScore, 900);
  $('maraFinalSub').textContent =
    `level ${done.level} · ${plural(done.wordCount, 'word')} · lasted ${mmss(done.survivedMs)}`;

  const stats = [
    ['Level', done.level],
    ['Words', done.wordCount],
    ['Longest', done.longest || '—'],
    ['Best', done.best ? `${done.best.word}` : '—']
  ];
  $('maraStats').innerHTML = '';
  for (const [label, value] of stats) {
    const el = document.createElement('div');
    el.className = 'mstat';
    el.innerHTML = '<span class="cap"></span><b></b>';
    el.querySelector('.cap').textContent = label;
    el.querySelector('b').textContent = String(value);
    $('maraStats').appendChild(el);
  }

  say($('maraSaveMsg'), done.arcade ? arcadeVerdictText(done.arcade, done.finalScore) : '',
    done.arcade && done.arcade.makesBoard ? 'ok' : '');
  buildLadder(done);
  ArcadeEnd.show({
    title: 'Run over',
    score: done.finalScore,
    detail: $('maraFinalSub').textContent,
    // Marathon runs go on the board from the server, not from the page.
    noSave: done.arcade ? arcadeVerdictText(done.arcade, done.finalScore) : '',
    scores: arcadeScores('marathon'),
    again: () => { screen('setup'); startMarathon(); },
    setup: backToSetup,
    delay: 900
  });
}

// The escalation ladder. Every rung is a score that is really on the board,
// and the climb stops exactly where this run actually placed — the drama is
// real, which is the only reason it is worth having.
async function buildLadder(done) {
  const host = $('maraLadder');
  host.innerHTML = '';

  let rows = [];
  try {
    const wall = await api('/arcade?board=marathon');
    rows = wall.entries || [];
  } catch { rows = []; }

  // Worst first, because the climb goes upward through them.
  const board = rows.map(r => ({ who: r.name || r.initials, score: r.score })).reverse();
  const landing = board.filter(r => r.score < done.finalScore).length;
  board.splice(landing, 0, { who: 'YOU', score: done.finalScore, you: true });

  const els = board.map((r, i) => {
    const el = document.createElement('div');
    el.className = 'lrung' + (r.you ? ' you' : '');
    el.innerHTML = '<span class="rn"></span><span class="who"></span><span class="sc"></span>';
    el.querySelector('.rn').textContent = String(board.length - i).padStart(2, '0');
    el.querySelector('.who').textContent = r.who;
    el.querySelector('.sc').textContent = String(r.score);
    host.appendChild(el);
    return el;
  });

  const target = board.findIndex(r => r.you);

  setTimeout(() => {
    Fx.climb(els, target, {
      stepMs: 300,
      onStep: step => Sound.crush(step),
      onDone: () => {
        const top = target === board.length - 1;
        if (top) {
          Sound.fanfare();
          Fx.banner('1ST PLACE!', 'on the Marathon leaderboard', { tone: 'gold', ms: 2400 });
          Fx.burst({ count: 200, coins: 40 });
        } else {
          Sound.kaching();
          Fx.burst({ count: 90, coins: 14 });
        }
        if (done.progress) celebrateProgress(done.progress);
      }
    });
  }, 700);
}

function celebrateProgress(p) {
  if (!p) return;
  const bits = [];
  if (p.coinsEarned) bits.push(`+${p.coinsEarned} coins`);
  if (p.streak > 1) bits.push(`${p.streak}-day streak`);
  if (bits.length) say($('maraSaveMsg'), bits.join(' · '), 'ok');

  // Milestones queue up behind the climb so they never collide with it.
  (p.milestones || []).forEach((m, i) => {
    setTimeout(() => {
      Sound.kaching();
      Fx.banner(m.emoji + ' ' + m.label, m.blurb, { tone: 'pink', ms: 1900 });
      Fx.burst({ count: 60, coins: m.coins * 2 });
    }, 2600 + i * 2100);
  });
}

// Not called yet: a Marathon run doesn't go on the board from the page.
async function saveMarathonScore() {
  return api('/leaderboard', {
    method: 'POST',
    body: { marathonId: M.id, ...boardIdentity() }
  });
}

// ------------------------------------------------------------------- rooms

function openStream() {
  if (S.stream) S.stream.close();
  const { code, playerId, token } = S.creds;
  // (Kept for this tab, so a reload comes back to the seat.)
  try { sessionStorage.setItem('rambler.room', JSON.stringify(S.creds)); } catch { /* unavailable */ }
  const url = `${API}/rooms/${code}/events?playerId=${encodeURIComponent(playerId)}&token=${encodeURIComponent(token)}`;
  S.stream = new EventSource(url);
  S.freshRoom = true;
  S.stream.addEventListener('state', e => applyRoomState(JSON.parse(e.data)));
  // The same person opened the game on another device (or in another tab), so this one is out of it.
  const moved = () => { ArcadeEnd.clear(); backToSetup(); ArcadeLive.elsewhere('rambler', code, enterRoom); };
  S.stream.addEventListener('taken', moved);
  // Left with Back in another tab: the seat waits for them.
  S.stream.addEventListener('left', () => { ArcadeEnd.clear(); backToSetup(); });
  // The card saying who removed them and why comes from removal.js.
  S.stream.addEventListener('removed', () => {
    backToSetup();
    if (window.ArcadeRemoval) ArcadeRemoval.out(); else say($('setupMsg'), 'The host removed you from the lobby.', 'err');
  });
  // The host switched to the unfiltered word list, and this device isn't signed in as an adult.
  S.stream.addEventListener('moved', e => {
    backToSetup();
    say($('setupMsg'), ArcadeLive.movedLine(e), 'err');
  });
  // The room is gone (or this seat is): back to the setup screen. Anything else is the arcade being
  // away for a moment, and the live updates start again, by the browser or by live.js.
  const stream = S.stream;
  const again = () => ArcadeLive.retry(stream, () => S.stream === stream && !!S.creds, openStream);
  stream.onerror = () => {
    fetch(`${API}/rooms/${code}?playerId=${encodeURIComponent(playerId)}&token=${encodeURIComponent(token)}`).then(async r => {
      const elsewhere = await ArcadeLive.wasMoved(r);
      if (S.stream !== stream) return;
      if (elsewhere) { moved(); return; }
      if (r.status !== 404 && r.status !== 403) { again(); return; }
      backToSetup();
      // A device that was asleep when the host removed its player never got the message: the seat is just gone (403).
      // The card says so then. The game has only ended when there's no removal to tell about.
      const ended = () => { if (!S.creds) say($('setupMsg'), 'That game has ended.', 'err'); };
      if (r.status === 403 && window.ArcadeRemoval) ArcadeRemoval.out().then(told => { if (!told) ended(); }, ended); else ended();
    }).catch(again);
  };
}

// This person's own seat in a room, on this device from here on (live.js).
function enterRoom(r) {
  closeHosted();
  S.creds = { code: r.code, playerId: r.playerId, token: r.token };
  S.mode = 'room';
  S.room = null;
  openStream();
}

function closeStream() {
  if (S.stream) S.stream.close();
  S.stream = null;
}

function applyRoomState(snap) {
  const previous = S.room;
  S.room = snap;
  document.body.classList.toggle('tv-screen', !!snap.isScreen);
  // A new round on the TV counts as a game being played (a kids' TV keeps its adult games open).
  if (TV && snap.state === 'playing' && (!previous || previous.state !== 'playing')) ArcadeTV.played();
  S.clockSkew = snap.serverNow - Date.now();
  S.size = snap.settings.size;
  S.duration = snap.settings.durationSec;
  S.profile = snap.settings.profile;
  paintPalette();
  // Something the room wants everyone still in it to read once (who was moved out, and why).
  // Someone who has only just come in doesn't need news from before they arrived.
  if (snap.notice && snap.notice.id !== S.noticeId) {
    S.noticeId = snap.notice.id;
    if (!S.freshRoom) {
      say($('lobbyNotice'), snap.notice.text);
      clearTimeout(S.noticeTimer);
      S.noticeTimer = setTimeout(() => say($('lobbyNotice'), ''), 9000);
    }
  }
  S.freshRoom = false;

  if (snap.state === 'lobby') {
    renderLobby(snap);
    if (!previous || previous.state !== 'lobby') screen('lobby');
    return;
  }

  if (!snap.screen) ArcadeLive.hostNews(snap.code, { name: snap.hostName, you: snap.youAreHost, lost: snap.lostHost });

  if (snap.state === 'playing') {
    const fresh = !previous || previous.state !== 'playing';
    S.board = snap.board;
    S.boardId = snap.boardId;
    S.minLength = snap.minLength;
    $('turnName').textContent = snap.screen ? 'Rambler on the TV' : snap.youAreHost ? 'Your lobby' : `${snap.hostName}'s lobby`;
    if (fresh) {
      // (Coming back to a round, here or from another device, the words found so far are still theirs.)
      S.found = (snap.mine || []).map(m => ({ word: m.word, points: pointsFor(m.word, S.minLength) * (m.themed ? 2 : 1), themed: m.themed }));
      trace.path = [];
      trace.ctx = TRACERS.board;
      renderBoard($('board'), S.board, S.size, S.size);
      paintTrace();
      renderFound();
      // The TV only shows the board: the words are traced on the phones.
      $('typeRow').classList.toggle('hidden', !!snap.isScreen);
      $('traceBar').classList.toggle('hidden', !!snap.isScreen);
      // (Someone who was done already still is, on the device they came back on.)
      const done = !!(snap.you && snap.you.done);
      $('doneBtn').textContent = done ? 'Waiting for the others…' : "I'm done";
      $('doneBtn').disabled = done;
      $('playRosterTitle').textContent = snap.isScreen ? 'Words found so far' : 'Everyone else';
      screen('play');
      startClock(snap.endsAt, () => { /* the server ends the round */ }, { total: snap.settings.durationSec * 1000 });
    } else if (snap.endsAt !== S.endsAt) {
      // The round's end moved: the arcade was away for a moment, and the clock stood still meanwhile.
      startClock(snap.endsAt, () => { /* the server ends the round */ }, { total: snap.settings.durationSec * 1000 });
    }
    // Counts only, never the words themselves -- watching a rival's tally
    // climb is the fun part; seeing what they found would spoil the round.
    renderPlayRoster(snap);
    return;
  }

  // The room keeps sending updates while everyone sits on the results (people
  // leaving, reconnecting). Show each round's results once, or the score
  // would be put on the board again.
  if (snap.state === 'results' && snap.results) {
    const roundKey = `${snap.boardId}:${snap.startedAt}`;
    ArcadeEnd.setAgain(snap.youAreHost ? playAgain : null);
    if (S.shownRoundKey === roundKey) return;
    S.shownRoundKey = roundKey;
    stopClock();
    showResults(snap.results);
  }
}

function renderPlayRoster(snap) {
  const others = snap.players.filter(p => !snap.you || p.id !== snap.you.id);
  $('playRoster').classList.toggle('hidden', others.length === 0);
  if (!others.length) return;

  const host = $('playRosterList');
  host.innerHTML = '';
  for (const p of others) {
    const row = document.createElement('div');
    row.className = `who${p.connected ? '' : ' away'}`;
    row.innerHTML =
      '<span class="dot"></span><span class="nm"></span><span class="count"></span>';
    row.querySelector('.nm').textContent = p.name;
    if (!p.connected) row.querySelector('.nm').append(ArcadeLive.away());
    row.querySelector('.count').textContent = p.ready ? 'done' : plural(p.wordCount, 'word');
    host.appendChild(row);
  }
}

let lobbyChat = null;   // the lobby's chat (lobby-ui.js), built the first time a lobby opens
const lobbyPost = (path, body) => api(`/rooms/${S.creds.code}/${path}`, { method: 'POST', body: { ...S.creds, ...body } });
function renderLobby(snap) {
  $('lobbyTitle').textContent = snap.screen ? 'Rambler on the TV' : snap.youAreHost ? 'Your Rambler lobby' : `${snap.hostName}'s Rambler lobby`;
  $('lobbyHow').textContent = snap.isScreen
    ? 'Everyone scans the code with their own phone and types their name. The board shows up big here on the TV, and you all trace words on your phones at the same time.'
    : '';
  // The QR code is for the TV, where phones scan to join. A lobby made on a device
  // is joined from List Hosted Games.
  $('tvJoin').classList.toggle('hidden', !snap.screen);
  if (!snap.screen) ArcadeQR.lobbyButton($('lobbyRoster'), 'rambler.html', snap.code);
  if (snap.screen && $('joinQr').dataset.code !== snap.code) { $('joinQr').dataset.code = snap.code; ArcadeQR.forGame($('joinQr'), 'rambler.html', snap.code); }
  const roster = $('lobbyRoster');
  roster.innerHTML = '';
  for (const p of snap.players) {
    const row = document.createElement('div');
    row.className = `who${p.connected ? '' : ' away'}`;
    row.innerHTML =
      `<span class="dot"></span><span class="nm"></span>` +
      (p.isHost ? '<span class="tag">Host</span>' : '');
    row.querySelector('.nm').textContent = p.name + (p.id === snap.you?.id ? ' (you)' : '');
    if (p.mutedChat) row.querySelector('.nm').insertAdjacentHTML('afterend', '<span class="tag">🔇</span>');
    // The host can mute someone's chat, or take them out of the lobby. removal.js asks why first.
    if (snap.youAreHost && !snap.screen && !p.isHost) {
      const acts = LobbyUI.actions();
      for (const [label, act] of [[p.mutedChat ? 'Unmute' : 'Mute', () => lobbyPost('mute', { seat: p.id, on: !p.mutedChat }).catch(e => notice(e.message))],
        ['Remove Player', () => ArcadeRemoval.ask({ game: 'rambler', ...S.creds, seat: p.id, name: p.name })]]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'lb-mute' + (label === 'Remove Player' ? ' arm-remove' : '');   // (arm-remove: hidden for a kid's or a teen's device, removal.js)
        b.textContent = label;
        b.onclick = act;
        acts.appendChild(b);
      }
      row.appendChild(acts);
    }
    roster.appendChild(row);
  }
  if (!snap.players.length) roster.innerHTML = '<div class="note">Nobody yet. Scan the code to join.</div>';

  $('hostControls').classList.toggle('hidden', !snap.youAreHost);
  $('guestWaiting').classList.toggle('hidden', snap.youAreHost && snap.players.length > 0);
  $('guestWaiting').textContent = snap.youAreHost ? 'Waiting for someone to join…' : snap.screen ? 'Waiting for the TV to start the round…' : 'Waiting for the host to start…';
  $('lobbyStartBtn').disabled = !snap.players.length;
  $('lobbyStartBtn').toggleAttribute('data-tv-start', snap.players.length > 0);
  // The chat is on everyone's own device, not on the TV.
  $('chatPart').classList.toggle('hidden', !!snap.isScreen);
  if (!snap.isScreen) {
    lobbyChat = lobbyChat || LobbyUI.chat($('lobbyChat'), { send: text => lobbyPost('chat', { text }), lobby: true, turns: false });
    lobbyChat.render(snap.chat, { muted: snap.muted });
  }

  if (snap.youAreHost) {
    segment($('lobbySizeSeg'), S.config.sizes.map(s => ({ label: s.label, value: s.size })),
      snap.settings.size, v => pushRoomSettings({ size: v }));
    segment($('lobbyDurationSeg'), S.config.durations.map(d => ({ label: mmss(d * 1000), value: d })),
      snap.settings.durationSec, v => pushRoomSettings({ durationSec: v }));
  }
}

function pushRoomSettings(patch) {
  api(`/rooms/${S.creds.code}/settings`, { method: 'POST', body: { ...S.creds, ...patch } })
    .catch(e => notice(e.message));
}

// ------------------------------------------------------------------ results

function showResults(results) {
  S.results = results;
  stopClock();

  const multi = results.results.length > 1;
  const mine = S.mode === 'room' && S.room?.you
    ? results.results.find(r => r.playerId === S.room.you.id)
    : results.results[0];
  // The TV didn't play, so nothing on the results is "yours" there.
  const onScreen = S.mode === 'room' && S.room && S.room.isScreen;
  const top = results.results[0];

  // Duplicate cancellation makes ties genuinely common, so don't crown the
  // first row just because it sorted first.
  const winners = results.results.filter(r => r.rank === 1);
  const tied = winners.length > 1;

  $('resultTitle').textContent = !multi ? 'Final score' : tied ? 'Tied' : 'Winner';
  $('resultScore').textContent = !multi
    ? String(mine ? mine.score : 0)
    : tied ? winners.map(w => w.name).join(' & ') : top.name;
  $('resultSub').textContent = multi
    ? `${plural(top.score, 'point')} each · ${plural(top.wordCount, 'word')}`
    : `${plural(mine ? mine.wordCount : 0, 'word')} · ${results.totalWords} were on the board`;
  if (multi && !tied) {
    $('resultSub').textContent = `${plural(top.score, 'point')} · ${plural(top.wordCount, 'word')}`;
  }

  const standings = $('standings');
  standings.innerHTML = '';
  results.results.forEach((r, i) => {
    const d = document.createElement('details');
    d.className = `stand${r.rank === 1 ? ' first' : ''}`;
    if (!multi) d.open = true;

    const sum = document.createElement('summary');
    sum.innerHTML =
      `<span class="rank">${r.rank}</span><span class="nm"></span>` +
      `<span class="sc">${r.score}<small>${r.score === 1 ? 'pt' : 'pts'}</small></span>`;
    // "You found", so the column needs no heading of its own and lines up
    // with "Words nobody found" beside it.
    sum.querySelector('.nm').textContent = `${r.name} found`;
    d.appendChild(sum);

    const detail = document.createElement('div');
    detail.className = 'detail';
    if (!r.words.length) {
      detail.innerHTML = '<div class="note">No words submitted.</div>';
    }
    for (const w of r.words) {
      const line = document.createElement('div');
      line.className = `word-line${!w.valid ? ' bad' : w.canceled ? ' dead' : ''}`;
      const label = !w.valid ? w.reason : w.canceled ? 'someone else found it too' : '';
      line.innerHTML = `<span class="w"></span><span class="p${w.points ? '' : ' zero'}"></span>`;
      line.querySelector('.w').textContent = w.word;
      line.querySelector('.p').textContent = w.points ? `+${w.points}` : label;
      if (w.path) line.dataset.word = w.word;
      detail.appendChild(line);
    }
    d.appendChild(detail);
    standings.appendChild(d);
  });

  const canceled = results.canceled || [];
  $('canceledPanel').classList.toggle('hidden', canceled.length === 0);
  if (canceled.length) {
    chips($('canceledChips'), canceled.map(w => ({ word: w, points: 0, path: wordPaths(results).get(w) })));
  }

  $('missedPanel').classList.toggle('hidden', results.missed.length === 0);
  $('missedSub').textContent = results.profile === 'kids'
    ? `Nobody found ${plural(results.missedTotal, 'everyday word')}. The best word on the board was ${results.bestPossible ? results.bestPossible.word : '—'}.`
    : `Nobody found ${results.missedTotal} of the ${results.totalWords} words on the board.`;
  chips($('missedChips'), results.missed.map(m => ({ word: m.word, points: m.points, themed: m.themed, path: m.path })));
  showResultBoard(results);

  showDailyResult(S.mode === 'daily' ? results.daily : null);

  if (results.progress) celebrateProgress(results.progress);
  if (results.progress && results.progress.player) {
    S.player = results.progress.player;
    renderProfileChip();
  }
  showArcadePanel(results.arcade, scoreTarget() ? scoreTarget().score : 0);
  refreshSeason();
  screen('results');
  // The shared end window (end-window.js), over the results. A score that made the board goes on it by
  // itself, under the player's name, after the banner (that's the delay). The results stay on the page
  // under it, for ✕ Close.
  const boardKey = results.arcade && results.arcade.boardKey ? String(results.arcade.boardKey) : String(S.size);
  ArcadeEnd.show({
    title: $('resultTitle').textContent,
    score: $('resultScore').textContent,
    detail: $('resultSub').textContent,
    save: !onScreen && canSaveScore() ? () => saveToBoard(results) : null,
    noSave: onScreen ? '' : results.arcade ? arcadeVerdictText(results.arcade, scoreTarget() ? scoreTarget().score : 0) : '',
    scores: arcadeScores(boardKey),
    again: S.mode === 'daily' || (S.mode === 'room' && !(S.room && S.room.youAreHost)) ? null : playAgain,
    // The daily board is once a day, so it goes back to today's board instead.
    extra: S.mode === 'daily' ? { label: 'Back to today\u2019s board', run: playAgain } : null,
    setup: leaveToSetup,
    delay: canSaveScore() ? 2100 : 0
  });
}

// The arcade boards (4x4, 5x5, Marathon), for the end window.
function arcadeScores(key) {
  return {
    tabs: [{ id: '4', label: '4×4' }, { id: '5', label: '5×5' }, { id: 'marathon', label: 'Marathon' }], tab: key,
    load: async board => (await api(`/arcade?board=${board}`)).entries.map(e => ({ name: e.name || e.initials, avatar: e.avatar, score: String(e.score) }))
  };
}

// Play again: the next round (a room's host), today's board (the daily), or a new game with the same setup.
function playAgain() {
  if (S.mode === 'daily') {
    S.mode = 'solo';
    S.results = null;
    S.found = [];
    return openDaily();
  }
  if (S.mode === 'room') {
    if (S.room && S.room.youAreHost) {
      api(`/rooms/${S.creds.code}/next`, { method: 'POST', body: S.creds }).catch(e => notice(e.message));
    }
    $('doneBtn').disabled = false;
    return;
  }
  backToSetup();
  startPressed();
}
// Back to setup, leaving a room on the way.
// Someone signed in keeps their seat in a game that has started: it's in Continue on the home page.
function leaveToSetup() {
  if (S.creds && S.player && S.room && !S.room.isScreen && S.room.state !== 'lobby') ArcadeLive.saved();
  if (S.creds) api(`/rooms/${S.creds.code}/leave`, { method: 'POST', body: S.creds }).catch(() => {});
  backToSetup();
}

// Every word on the results screen that has a path, found or missed.
function wordPaths(results) {
  const paths = new Map();
  for (const r of results.results) for (const w of r.words) if (w.path) paths.set(w.word, w.path);
  for (const m of results.missed || []) if (m.path) paths.set(m.word, m.path);
  return paths;
}

// The round's board stays on the results screen. Tapping a word lights up
// the tiles that spell it, numbered in order, so a missed word shows how it
// could have been made.
function showResultBoard(results) {
  const tiles = results.board;
  const cols = results.cols || results.size;
  const rows = results.rows || results.size;
  $('resultBoardPanel').classList.toggle('hidden', !tiles || !tiles.length);
  if (!tiles || !tiles.length) return;
  renderBoard($('resultBoard'), tiles, cols, rows);
  $('resultBoardHint').textContent = 'Tap any word below to see where it was on the board.';
}

function pickResultWord(word) {
  const path = S.results && wordPaths(S.results).get(word);
  if (!path) return;
  const dice = $('resultBoard').children;
  for (const d of dice) { d.className = 'die'; delete d.dataset.step; }
  path.forEach((cell, n) => {
    if (!dice[cell]) return;
    dice[cell].className = 'die on';
    dice[cell].dataset.step = String(n + 1);
  });
  for (const el of $('resultsScreen').querySelectorAll('.picked')) el.classList.remove('picked');
  for (const el of $('resultsScreen').querySelectorAll('[data-word]')) {
    if (el.dataset.word === word) el.classList.add('picked');
  }
  $('resultBoardHint').textContent = `${word}: follow the numbers from 1.`;
  $('resultBoardPanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function scoreTarget() {
  if (!S.results) return null;
  if (S.mode === 'room') {
    return S.room?.you ? S.results.results.find(r => r.playerId === S.room.you.id) : null;
  }
  return S.results.results[0];   // already sorted, so this is the winner
}

// The button only appears if the round actually earned a slot. On a cabinet
// a score that missed doesn't get a spot on the board.
function canSaveScore() {
  const target = scoreTarget();
  if (!target || target.score <= 0) return false;
  if (S.mode === 'room') return true;                 // rooms score per player
  return !!(S.results && S.results.arcade && S.results.arcade.makesBoard);
}

// -------------------------------------------------------------------- theme

// The season's pack, worn by the whole game. Only the accent is swapped --
// re-skinning everything would fight the Vice and arcade palettes rather than
// sit inside them.
function applyTheme(theme) {
  S.theme = theme || null;
  const root = document.documentElement;
  if (theme && theme.accent) root.style.setProperty('--accent', theme.accent);
  else root.style.removeProperty('--accent');

  const banner = $('themeBanner');
  if (!banner) return;
  banner.classList.toggle('hidden', !theme);
  if (!theme) return;
  $('tbEmoji').textContent = theme.emoji || '\u2728';
  $('tbLabel').textContent = theme.label;
  $('tbBlurb').textContent = theme.blurb
    || `${theme.wordCount} bonus words can show up, and each one scores double.`;
}

// Finding a theme word is meant to be an event, not a quiet five points.
function celebrateThemeWord(word, points) {
  Sound.fanfare();
  Fx.banner(`${S.theme && S.theme.emoji ? S.theme.emoji + ' ' : ''}${word}`,
    `${S.theme ? S.theme.label : 'Theme'} word \u00B7 double points`, { tone: 'gold', ms: 2000 });
  Fx.burst({ count: 120, coins: Math.max(10, points * 2) });
}

// ------------------------------------------------------------------- season

function boardName(key) {
  return key === 'marathon' ? 'Marathon' : key === '5' ? '5x5 Big' : '4x4 Classic';
}

function seasonStripText(season) {
  if (!season || !season.season) return '';
  const label = season.season.label;
  if (season.daysLeft === null) return `${label} \u00B7 no end date yet`;
  if (season.daysLeft === 0) return `${label} \u00B7 ends today, last chance!`;
  if (season.closingSoon) {
    return `${label} \u00B7 ${season.daysLeft} ${season.daysLeft === 1 ? 'day' : 'days'} left, then the leaderboards start over`;
  }
  return `${label} \u00B7 ${season.daysLeft} days left`;
}

function renderSeasonStrip() {
  const el = $('seasonStrip');
  if (!el) return;
  const text = seasonStripText(S.season);
  const soon = !!(S.season && S.season.closingSoon);
  // The spec's rule: status is color + icon + word, never color alone.
  // The words were already there; the warn color and the hourglass make
  // the third.
  el.textContent = soon && text ? '⏳ ' + text : text;
  el.classList.toggle('hidden', !text);
  el.classList.toggle('soon', soon);
}

async function refreshSeason() {
  try {
    S.season = await api('/season' + (S.player ? `?playerId=${S.player.id}` : ''));
    // A rollover can change the pack, so re-read it rather than trusting the
    // config fetched when the page first loaded.
    const cfg = await api('/config');
    applyTheme(cfg.theme || null);
  } catch { /* the countdown is not worth an error */ }
  renderSeasonStrip();
}

// -------------------------------------------------------------- arcade board

// Ten slots. Empty ones are drawn as empty rather than hidden, because a
// board with three names on it and seven blanks is an invitation.
function renderArcadeRows(host, entries, slots, { highlightScore = null } = {}) {
  host.innerHTML = '';
  for (let i = 0; i < slots; i++) {
    const e = entries[i];
    const row = document.createElement('div');
    row.className = 'lb-row' + (!e ? ' empty' : '');
    if (e && highlightScore !== null && e.score === highlightScore) row.classList.add('mine');
    row.innerHTML = '<span class="r"></span><span class="i"></span><span class="d"></span><span class="s"></span>';
    row.querySelector('.r').textContent = String(i + 1).padStart(2, '0');
    const who = row.querySelector('.i');
    // The player's name (a profile's, or a guest's), with their avatar; older
    // scores only have initials.
    if (e && e.avatar && typeof ArcadeProfile !== 'undefined') {
      who.classList.add('with-av');
      who.append(ArcadeProfile.avatarEl(e.avatar, 20), e.name || e.initials);
    } else who.textContent = e ? e.name || e.initials : '\u2014\u2014\u2014';
    row.querySelector('.d').textContent = e
      ? `${e.wordCount} words${e.bestWord ? ' \u00B7 ' + e.bestWord : ''}`
      : 'open spot';
    row.querySelector('.s').textContent = e ? String(e.score) : '';
    host.appendChild(row);
  }
}

function arcadeVerdictText(a, score) {
  if (!a) return '';
  // Nothing found: no talk of points short of a board you can't get on with zero.
  if (!a.makesBoard && score === 0) return 'Find a word to get on the leaderboard.';
  if (a.makesBoard) {
    // The count is what is left *after* this score takes its slot.
    const freeAfter = Math.max(0, a.slots - a.filled - 1);
    if (a.filled >= a.slots) return `That's good for ${ordinal(a.rank)} place, and it knocks somebody off the leaderboard!`;
    return freeAfter
      ? `That's good for ${ordinal(a.rank)} place on the leaderboard.`
      : `That's good for ${ordinal(a.rank)} place, and it takes the last open spot!`;
  }
  return `You needed ${a.shortBy} more ${a.shortBy === 1 ? 'point' : 'points'} to make the leaderboard.`;
}

function showArcadePanel(a, score) {
  const panel = $('arcadePanel');
  if (!a) { panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');
  $('arcadeHeading').textContent = a.makesBoard ? 'You made the leaderboard!' : 'Leaderboard';
  $('arcadeVerdict').textContent = arcadeVerdictText(a, score);
  renderArcadeRows($('arcadeBoardList'), a.entries || [], a.slots || 10, { highlightScore: null });
  if (a.makesBoard) {
    Sound.kaching();
    Fx.banner('HIGH SCORE!', `${ordinal(a.rank)} place`, { tone: 'gold', ms: 2000 });
    Fx.burst({ count: 140, coins: 22 });
  }
}

// -------------------------------------------------------------- leaderboard

const lbState = { board: '4' };

async function openLeaderboard() {
  lbState.board = S.mode === 'marathon' ? 'marathon' : String(S.size);
  $('leaderboardOverlay').classList.remove('hidden');
  renderSeasonStrip();
  await Promise.all([loadLeaderboard(), refreshSeason()]);
}

async function loadLeaderboard() {
  const host = $('leaderboardList');
  host.innerHTML = '<div class="note">Loading…</div>';
  try {
    const data = await api(`/arcade?board=${lbState.board}`);
    segment($('lbBoardSeg'), data.boards.map(b => ({ label: b.label, value: b.key })),
      lbState.board, v => { lbState.board = v; loadLeaderboard(); });
    $('lbCaption').textContent = data.filled >= data.slots
      ? `The leaderboard is full. Beat ${ordinal(data.slots)} place to get on it.`
      : `${data.filled} of ${data.slots} spots are taken.`;
    renderArcadeRows(host, data.entries, data.slots);
  } catch (e) {
    host.innerHTML = '<div class="note"></div>';
    host.firstChild.textContent = e.message;
  }
}

// -------------------------------------------------------------------- setup

function defaultPlayers(n) {
  return Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Player ${i + 1}` }));
}

function renderPlayersEditor() {
  const host = $('playersEdit');
  host.innerHTML = '';
  S.players.forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'player-row';

    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 16;
    input.value = p.name;
    input.placeholder = `Player ${i + 1}`;
    input.oninput = () => { p.name = input.value; };
    row.appendChild(input);

    if (S.players.length > 2) {
      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = '×';
      del.title = 'Remove';
      del.onclick = () => {
        S.players.splice(i, 1);
        renderPlayersEditor();
      };
      row.appendChild(del);
    }
    host.appendChild(row);
  });
  $('addPlayerBtn').classList.toggle('hidden', S.players.length >= (S.config?.maxPlayers || 8));
}

// 8-Bit for the kids list, Vice for unfiltered. One switch, read from the
// dictionary actually in play, so a phone handed across the room says which
// mode it is in before anyone reads a word on it.
function paintPalette() {
  document.documentElement.classList.toggle('unfiltered', S.profile === 'adult');
  document.documentElement.classList.toggle('adult-mode', S.profile === 'adult');
}

function renderSetup() {
  paintPalette();
  for (const b of $('modeList').querySelectorAll('.mode')) {
    b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode));
  }

  const needsRoster = S.mode === 'turns';
  const marathon = S.mode === 'marathon';
  // List Hosted Games: the lobbies to pick from replace the game's own settings.
  const finding = S.mode === 'find';
  $('playersField').classList.toggle('hidden', !needsRoster);
  $('nameField').classList.toggle('hidden', S.mode !== 'room');
  // A profile's own name is used unless another is typed.
  $('nameInput').placeholder = (S.player ? S.player.name : guestName()) || 'Who\'s playing?';
  $('hostedField').classList.toggle('hidden', !finding);
  // A lobby's rounds are always Normal, so there's no Difficulty to choose there.
  $('difficultyField').classList.toggle('hidden', finding || S.mode === 'room');
  $('profileSeg').parentElement.classList.toggle('hidden', finding);
  $('startBtn').classList.toggle('hidden', finding);
  if (finding && !$('setupScreen').classList.contains('hidden')) { if (!S.findTimer) startFinding(); } else stopFinding();
  if (needsRoster) renderPlayersEditor();

  // Marathon sets its own board size and buys its own time, so neither
  // control means anything there.
  $('sizeSeg').parentElement.classList.toggle('hidden', marathon || finding);
  $('durationSeg').parentElement.classList.toggle('hidden', marathon || finding);

  segment($('sizeSeg'), S.config.sizes.map(s => ({ label: s.label, value: s.size })),
    S.size, v => { S.size = v; renderSetup(); });
  segment($('durationSeg'), S.config.durations.map(d => ({ label: mmss(d * 1000), value: d })),
    S.duration, v => { S.duration = v; renderSetup(); });
  segment($('profileSeg'), S.config.profiles.map(p => ({ label: p.label, value: p.id })),
    S.profile, pickProfile);
  segment($('difficultySeg'), S.config.difficulties.map(d => ({ label: d.label, value: d.id })),
    S.difficulty, v => { S.difficulty = v; renderSetup(); });

  const diff = S.config.difficulties.find(d => d.id === S.difficulty);
  $('difficultyNote').textContent = diff ? `${diff.blurb}. Each hint costs ${plural(diff.hintCost, 'coin')}.` : '';

  const profile = S.config.profiles.find(p => p.id === S.profile);
  $('profileNote').textContent = profile
    ? `${profile.words.toLocaleString()} words. ${profile.blurb}.`
    : '';

  $('startBtn').textContent = TV ? 'Show the QR code on the TV'
    : S.mode === 'room' ? 'Create lobby' : S.mode === 'marathon' ? 'Start the run' : 'Slide to victory';
}

// The PIN is checked with the server before it's kept, so a wrong one can't
// stick to the tab. A PIN remembered from earlier is checked again too, in
// case the admin changed it since.
async function adultPinOk(pin) {
  return !!(await api('/unlock', { method: 'POST', body: { pin } })).ok;
}

function forgetAdult() {
  S.adultPin = '';
  try { sessionStorage.removeItem('rambler.adult'); sessionStorage.removeItem('rambler.adultPin'); } catch { /* unavailable */ }
}

async function pickProfile(value) {
  // On a TV: the TV's adult pass goes where the PIN would. A kids' TV shows a code for an adult's device first.
  if (TV) {
    if (value === 'adult' && !(ArcadeTV.adult() && S.adultPin)) {
      S.adultPin = await ArcadeTV.adultPass();
      if (!S.adultPin) return;
    }
    S.profile = value;
    renderSetup();
    return;
  }
  let unlocked = sessionStorage.getItem('rambler.adult') === 'yes';
  if (value === 'adult' && unlocked && S.config.adultRequiresPin && !(S.adultPin && await adultPinOk(S.adultPin).catch(() => false))) {
    forgetAdult();
    unlocked = false;
  }
  if (value !== 'adult' || unlocked) {
    S.profile = value;
    renderSetup();
    return;
  }
  // Nothing to type: the arcade asks for this device's adult pass, and a kid's or a
  // teen's device is told no.
  try {
    const pass = await AdultPass.get();
    if (!(await adultPinOk(pass))) throw new Error('Adult games aren\'t available on this device.');
    S.adultPin = pass;
    try { sessionStorage.setItem('rambler.adultPin', pass); sessionStorage.setItem('rambler.adult', 'yes'); } catch { /* unavailable */ }
    S.profile = 'adult';
    renderSetup();
  } catch (e) {
    renderSetup();
    say($('setupMsg'), e.message, 'err');
  }
}

// ------------------------------------------------------------------- start

async function startPressed() {
  if (window.ArcadeStats) ArcadeStats.play();
  say($('setupMsg'), '');
  try {
    if (S.mode === 'marathon') {
      M.growEvery = (S.config.marathon.start[S.difficulty] || S.config.marathon.start.normal).growEvery;
      await startMarathon();
      return;
    }

    if (S.mode === 'room' && TV) {
      // The TV hosts as its screen.
      if (window.ArcadeRemoval && !(await ArcadeRemoval.mayEnter())) return;   // waiting on the admin, or banned: the card says so
      const data = await api('/rooms', {
        method: 'POST',
        body: {
          name: (ArcadeTV.state.tv && ArcadeTV.state.tv.name) || 'TV', screen: true,
          size: S.size, profile: S.profile, durationSec: S.duration, adultPin: S.adultPin
        }
      });
      S.creds = { code: data.code, playerId: data.playerId, token: data.token };
      openStream();
      return;
    }

    if (S.mode === 'room') {
      if (window.ArcadeRemoval && !(await ArcadeRemoval.mayEnter())) return;   // waiting on the admin, or banned: the card says so
      const data = await api('/rooms', {
        method: 'POST',
        body: {
          name: $('nameInput').value || (S.player ? S.player.name : guestName()),
          size: S.size,
          profile: S.profile,
          durationSec: S.duration,
          adultPin: S.adultPin
        }
      });
      S.creds = { code: data.code, playerId: data.playerId, token: data.token };
      openStream();
      return;
    }

    S.players = S.mode === 'solo'
      ? [{ id: 'p0', name: 'You' }]
      : S.players.map((p, i) => ({ id: `p${i}`, name: (p.name || '').trim() || `Player ${i + 1}` }));
    S.submissions = [];
    S.turnIndex = 0;

    await newBoard();

    if (S.mode === 'turns') showGate();
    else beginTurn();
  } catch (e) {
    say($('setupMsg'), e.message, 'err');
  }
}

// ---------------------------------------------------------- List Hosted Games
// Every Rambler lobby, for anyone to tap and join. One that's in the middle of
// a round is listed too: a latecomer plays what's left of it.

function startFinding() {
  stopFinding();
  loadHosted();
  S.findTimer = setInterval(() => { if (!document.hidden) loadHosted(); }, 5000);
}

function stopFinding() {
  if (S.findTimer) clearInterval(S.findTimer);
  S.findTimer = null;
}

async function fetchHosted() {
  return (await api('/lobbies')).lobbies || [];
}

// The name a seat gets: the profile's, or a guest's own ("Guest 12" until they type another).
const guestName = () => { try { return typeof ArcadeProfile !== 'undefined' ? ArcadeProfile.name() || '' : ''; } catch { return ''; } };
// A guest's name and avatar, for the daily board.
function guestWho() {
  const name = guestName();
  if (!name) return {};
  let me = {};
  try { me = ArcadeProfile.get() || {}; } catch { /* no profile helper */ }
  // Someone signed in isn't a guest, even if Rambler hasn't picked up their profile.
  if (me.token || me.id) return {};
  const avatar = me.avatar || undefined;
  return { guestName: name, guestAvatar: avatar, guestId: guestIdOf() };
}
// This browser's hidden guest id (profile.js), so two guests with the same name are two rows.
const guestIdOf = () => { try { return ArcadeProfile.guestId() || ''; } catch { return ''; } };

const hostedLine = l => `${l.size === 5 ? '5x5' : '4x4'} board · ${mmss(l.durationSec * 1000)} on the clock · ${l.adult ? 'Unfiltered words' : 'Family words'}`;

async function loadHosted() {
  let list;
  try { list = await fetchHosted(); } catch { return; }
  const rows = $('hostedRows');
  rows.replaceChildren();
  $('hostedEmpty').classList.toggle('hidden', list.length > 0);
  for (const l of list) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hosted-row';
    if (l.status === 'full') b.setAttribute('aria-disabled', 'true');
    b.innerHTML = '<span class="main"><b></b><small></small></span><span class="count"></span>';
    b.querySelector('b').textContent = `${l.adult ? '🔞 ' : ''}${l.host}'s lobby`;
    b.querySelector('small').textContent = l.status === 'playing' ? 'Game started · a round is being played' : hostedLine(l);
    b.querySelector('.count').textContent = `${l.count}/${l.max}`;
    if (l.status === 'full') {
      const f = document.createElement('span');
      f.className = 'full';
      f.textContent = 'FULL';
      b.append(f);
    }
    b.onclick = () => openHosted(l);
    rows.append(b);
  }
}

function openHosted(l) {
  if (l.mine) return ArcadeLive.mySeat('rambler', l.code).then(r => (r ? enterRoom(r) : openHosted({ ...l, mine: false })));
  S.details = l;
  $('hostedTitle').textContent = `${l.host}'s Rambler lobby`;
  $('hPlayers').textContent = `${l.players.length ? l.players.join(', ') : 'Nobody yet'} · ${l.count} of ${l.max}`;
  $('hHow').textContent = `${hostedLine(l)}. ` + (l.screen ? 'The board is on the TV, and everyone traces words on their own device.'
    : 'Everyone plays the same board on their own device.');
  $('hStatus').textContent = l.status === 'full' ? 'Full' : l.status === 'playing' ? 'Playing a round' : l.between ? 'Between rounds' : 'Waiting for players';
  $('hLate').classList.toggle('hidden', l.status !== 'playing');
  $('hostedJoinBtn').textContent = l.status === 'playing' ? 'Join game in progress?' : 'Join lobby';
  $('hostedJoinBtn').disabled = l.status === 'full';
  // A profile joins under its own name. A guest can type one, or keep the one they have.
  $('hGuest').classList.toggle('hidden', !!S.player);
  $('hostedName').placeholder = guestName() || 'Who\'s playing?';
  say($('hostedMsg'), '');
  $('hostedOverlay').classList.remove('hidden');
}

function closeHosted() {
  $('hostedOverlay').classList.add('hidden');
}

async function joinHosted() {
  const l = S.details;
  if (!l) return;
  say($('hostedMsg'), '');
  try {
    if (window.ArcadeRemoval && !(await ArcadeRemoval.mayEnter())) return;   // waiting on the admin, or banned: the card says so
    const data = await api(`/rooms/${l.code}/join`, {
      method: 'POST',
      body: { name: S.player ? S.player.name : $('hostedName').value || guestName() }
    });
    closeHosted();
    S.creds = { code: data.code, playerId: data.playerId, token: data.token };
    S.cameFromList = true;
    S.mode = 'room';
    openStream();
  } catch (e) {
    say($('hostedMsg'), e.message, 'err');
  }
}

// Opening rambler.html?join=CODE (the TV's QR code, or the home page's list):
// that lobby's details.
async function openFromLink(code) {
  const mine = await ArcadeLive.mySeat('rambler', code);
  if (mine) return enterRoom(mine);
  try {
    const l = (await fetchHosted()).find(x => x.code === code);
    if (l) return openHosted(l);
  } catch { /* falls through */ }
  S.mode = 'find';
  renderSetup();
  steps.go(2);
  say($('setupMsg'), 'This game isn\'t available. Here are the ones that are.', 'err');
}

function backToSetup() {
  stopClock();
  stopDailyCountdown();
  closeStream();
  clearInterval(M.ticker);
  M.ticker = null;
  M.id = null;
  Sound.stopRiser();
  Sound.stopHeartbeat();
  viceOn(false);
  S.creds = null;
  try { sessionStorage.removeItem('rambler.room'); } catch { /* unavailable */ }
  S.room = null;
  S.results = null;
  S.found = [];
  // Back to setup always starts at the first step (Dest, 2026-11-22), even for someone
  // who came in from List Hosted Games: it's one tap from there.
  if (S.cameFromList) { S.cameFromList = false; S.mode = 'find'; }
  steps.go(1);
  say($('setupMsg'), '');
  screen('setup');
  renderSetup();
  refreshDailyCard();
}

// Fire-and-forget: the card is a nicety, and a failed fetch should never stop
// somebody getting back to the setup screen.
function refreshDailyCard() {
  loadDaily().then(renderDailyCard).catch(() => {});
}

// -------------------------------------------------------------- score entry

const NO_BOARD_NAME = 'Sign in with ARKS ID to put your score on the leaderboard.';

// Who's playing on this device, for the board: the profile banking the score
// (the server checks it), and the name and avatar a guest plays under.
function boardIdentity() {
  const P = typeof ArcadeProfile !== 'undefined' ? ArcadeProfile : null;
  const me = (P && P.get()) || {};
  return {
    profileId: S.player ? S.player.id : undefined,
    name: (P && P.name()) || (S.player ? S.player.name : ''),
    avatar: me.avatar || undefined
  };
}

// Puts the score on the board under the player's name. Nobody types
// anything: a profile's score shows the profile's name (or the initials it
// chose in its settings), a guest's shows the guest's name, and in a room or a
// pass-around game the round already knows each player's name.
async function saveToBoard(results) {
  const target = scoreTarget();
  if (!target || !results || results.boardSaved) throw new Error('This score is already on the leaderboard.');
  // In a pass-around game the winner may not be whoever owns this device, so
  // the score goes under the name they played under in the round.
  const shared = S.mode === 'turns';
  const me = boardIdentity();
  const who = shared ? {} : me;
  if (!shared && S.mode !== 'room' && !me.profileId && !me.name) throw new Error(NO_BOARD_NAME);
  // profileId is who banks the badge; playerId is which player of the round
  // the score belongs to. They are only the same thing by coincidence.
  const body = S.mode === 'room'
    ? { ...S.creds, ...who }
    : { boardId: S.boardId, playerId: target.playerId, mode: S.mode, durationSec: S.duration, ...who };
  const saved = await api('/leaderboard', { method: 'POST', body });
  results.boardSaved = true;
  if (!saved.made) throw new Error(`Somebody beat you to it. You need ${plural(saved.shortBy, 'more point')} now.`);
  Sound.fanfare();
  Fx.burst({ count: 120, coins: 18 });
  const bumped = (saved.evicted || [])[0];
  const name = shared || S.mode === 'room' ? target.name : me.name || target.name;
  return {
    name, avatar: shared ? null : me.avatar, rank: saved.rank,
    text: `Saved as ${name} · #${saved.rank}${bumped ? `. You knocked ${bumped.name || bumped.initials} off.` : ''}`
  };
}

// -------------------------------------------------------------------- wiring

function bind() {
  for (const b of $('modeList').querySelectorAll('.mode')) {
    b.onclick = () => {
      S.mode = b.dataset.mode;
      say($('setupMsg'), '');
      if (S.mode === 'turns' && S.players.length < 2) {
        S.players = defaultPlayers(2);
      }
      renderSetup();
      // On a phone the ways to play are the first step, and a tap on one goes on to the rest.
      if (steps.active) { steps.go(2); return; }
      // The list of lobbies sits under the ways to play: bring it into view, or the tap seems to do nothing.
      if (S.mode === 'find') $('hostedField').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
  }

  $('addPlayerBtn').onclick = () => {
    if (S.players.length >= (S.config?.maxPlayers || 8)) return;
    S.players.push({ id: `p${S.players.length}`, name: '' });
    renderPlayersEditor();
  };

  $('dailyCard').onclick = () => { Sound.arm(); openDaily(); };
  $('dailyPlayBtn').onclick = playDaily;
  $('dailyBackBtn').onclick = () => {
    stopDailyCountdown();
    screen('setup');
    renderDailyCard();
  };

  $('startBtn').onclick = startPressed;
  $('hostedJoinBtn').onclick = joinHosted;
  $('hostedName').addEventListener('keydown', e => { if (e.key === 'Enter') joinHosted(); });
  $('hostedCancelBtn').onclick = closeHosted;
  $('closeHostedBtn').onclick = closeHosted;
  $('hostedOverlay').addEventListener('click', e => { if (e.target === $('hostedOverlay')) closeHosted(); });

  $('gateBtn').onclick = beginTurn;

  $('typeBtn').onclick = () => {
    const v = $('typeInput').value;
    $('typeInput').value = '';
    submitWord(v);
  };
  $('typeInput').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const v = $('typeInput').value;
    $('typeInput').value = '';
    submitWord(v);
  });

  $('doneBtn').onclick = () => {
    if (S.mode === 'room') {
      api(`/rooms/${S.creds.code}/ready`, { method: 'POST', body: S.creds }).catch(() => {});
      $('doneBtn').textContent = 'Waiting for the others…';
      $('doneBtn').disabled = true;
      return;
    }
    endTurn();
  };

  $('resultsScreen').addEventListener('click', e => {
    const el = e.target.closest('[data-word]');
    if (el) pickResultWord(el.dataset.word);
  });

  $('leaderboardBtn').onclick = openLeaderboard;
  $('closeLeaderboardBtn').onclick = () => $('leaderboardOverlay').classList.add('hidden');

  // ---- profiles ----
  $('profileBtn').onclick = () => { Sound.arm(); openProfileDetail(); };
  // Signing in or out on this page changes who's playing here too.
  if (typeof ArcadeProfile !== 'undefined') ArcadeProfile.onChange(() => { loadProfiles().then(() => setProfile(S.player)); });
  $('closeProfileDetailBtn').onclick = () => $('profileDetailOverlay').classList.add('hidden');
  $('hintBtn').onclick = classicHint;

  // ---- marathon ----
  const maraSubmit = () => {
    const v = $('maraInput').value;
    $('maraInput').value = '';
    marathonWord(v);
  };
  $('maraAdd').onclick = maraSubmit;
  $('maraInput').addEventListener('keydown', e => { if (e.key === 'Enter') maraSubmit(); });
  $('maraHintBtn').onclick = marathonHint;
  $('maraEndBtn').onclick = () => { if (!M.over) { M.over = true; endMarathon(); } };

  // ---- sound ----
  const paintSound = () => {
    $('soundBtn').textContent = Sound.muted ? '\u{1F507}' : '\u{1F50A}';
    $('soundBtn').title = Sound.muted ? 'Sound off' : 'Sound on';
  };
  $('soundBtn').onclick = () => { Sound.arm(); Sound.setMuted(!Sound.muted); paintSound(); };
  paintSound();

  // Browsers will not make a sound until the page has been interacted with,
  // so the very first tap anywhere is what wakes the audio engine.
  document.addEventListener('pointerdown', () => Sound.arm(), { once: true });
  $('helpBtn').onclick = () => window.ramblerTutorial.open();
  // No touch on a TV: the remote's first press wakes the sound instead.
  document.addEventListener('keydown', () => Sound.arm(), { once: true });
  if (TV) {
    // The adult games closed on this TV (Back to the family games, or nobody played for 4 hours): family words at once.
    document.addEventListener('arcadetv:mode', e => {
      if (e.detail.adult) return;
      S.adultPin = '';
      const playing = !!S.room && S.room.settings.profile === 'adult';
      S.profile = 'kids';
      ArcadeTV.stopAdult(playing, () => {
        if (playing) {
          if (S.creds) api(`/rooms/${S.creds.code}/leave`, { method: 'POST', body: S.creds }).catch(() => {});
          backToSetup();
        }
        renderSetup();
      });
    });
  }

  $('lobbyStartBtn').onclick = () => {
    api(`/rooms/${S.creds.code}/start`, { method: 'POST', body: S.creds })
      .catch(e => notice(e.message));
  };

  $('leaveRoomBtn').onclick = () => {
    if (S.creds) api(`/rooms/${S.creds.code}/leave`, { method: 'POST', body: S.creds }).catch(() => {});
    backToSetup();
  };

  bindTracing();

  window.addEventListener('beforeunload', () => {
    // Someone signed in keeps their seat in a game that's started: it's in Continue on the home page, and a reload
    // comes back to it. Anyone else gives it up, as in a lobby.
    if (S.player && S.room && S.room.state !== 'lobby') return;
    if (S.creds && navigator.sendBeacon) {
      navigator.sendBeacon(
        `${API}/rooms/${S.creds.code}/leave`,
        new Blob([JSON.stringify(S.creds)], { type: 'application/json' })
      );
    }
  });
}

async function boot() {
  try {
    S.config = await api('/config');
  } catch {
    document.body.innerHTML =
      '<p style="padding:30px;text-align:center">Could not reach the server.</p>';
    return;
  }
  S.duration = S.config.defaultDuration;
  S.difficulty = S.config.defaultDifficulty || 'normal';
  S.players = defaultPlayers(2);
  if (TV) { S.mode = 'room'; S.adultPin = ''; }
  bind();
  S.season = S.config.season || null;
  applyTheme(S.config.theme || null);
  await loadProfiles();
  renderSeasonStrip();
  renderSetup();
  refreshDailyCard();

  // A link like rambler.html?join=ABCD (from the TV's QR code or the home
  // page's list of lobbies) opens that lobby's details, with Join.
  const joinParam = (new URLSearchParams(location.search).get('join') || '').toUpperCase().slice(0, 4);
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem('rambler.room') || 'null'); } catch { /* nothing saved */ }
  try { sessionStorage.removeItem('rambler.room'); } catch { /* unavailable */ }
  // A reload in the middle of a game: this tab still has the seat, unless leaving the page gave it up.
  if (saved && saved.code && saved.playerId && saved.token && !TV && S.player && (!joinParam || joinParam === saved.code)) {
    const still = await fetch(`${API}/rooms/${saved.code}?playerId=${encodeURIComponent(saved.playerId)}&token=${encodeURIComponent(saved.token)}`).catch(() => null);
    if (still && (still.ok || await ArcadeLive.wasMoved(still))) { enterRoom(saved); return; }
  }
  if (joinParam && !TV) openFromLink(joinParam);
}

// On a phone the setup is two steps: the ways to play, and tapping one shows the
// board, timer, difficulty and dictionary with Slide to victory (setup-steps.js).
// There's no Next: the cards already make the first step taller than a phone.
const steps = SetupSteps.create($('setupScreen'), {
  start: $('startBtn'), msg: $('setupMsg'), next: false, backClass: 'ghost-btn', nextClass: 'primary-btn'
});
const onStep2 = () => steps.active && steps.step === 2 && !$('setupScreen').classList.contains('hidden');

// Back (topbar.js): any other screen goes back to setup, asking first when a
// guest's seat would be lost, from the setup's second step to its first, and
// from there to the arcade. The leaderboard or a profile over the game closes first.
const inPlay = () => ['playScreen', 'gateScreen'].some(id => !$(id).classList.contains('hidden')) ||
  (!$('marathonScreen').classList.contains('hidden') && !M.over);
ArcadeBack.losing(inPlay);
ArcadeBack.setup({
  atMenu: () => !$('setupScreen').classList.contains('hidden') && !onStep2(),
  back: () => { if (onStep2()) steps.go(1); else leaveToSetup(); },
  busy: inPlay,
  asks: () => !!(S.mode === 'room' && S.creds && S.room && !S.room.isScreen && S.room.state !== 'lobby' && !S.player),
  close: () => {
    const up = ['profileDetailOverlay', 'leaderboardOverlay'].map($).find(el => !el.classList.contains('hidden'));
    if (up) up.classList.add('hidden');
    return !!up;
  }
});

// For the TV's screen saver (tv-idle.js): passing the device to the next player waits for them. Every round has its clock.
TvIdle.waits(() => ($('gateScreen').classList.contains('hidden') ? null : `${$('gateScreen').textContent}`));

boot();
