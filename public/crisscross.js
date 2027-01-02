'use strict';

// Words with Family (once called Criss Cross): the page. The server (crisscross/) keeps the bag and every
// rack, checks every move and decides every score. This page draws the board
// and your tiles, lets you tap or drag them into place, and sends only where
// they went.
//
// On a TV (tv.js), it's played on the TV against the computer, or with the
// remote passed between players: OK on one of your tiles picks it up and
// sends the highlight to the board, the arrows move it from square to
// square, and OK puts the tile down. The games on everyone's own phone need
// to know who you are, so they stay on the phones.

(() => {
  const { $, toast, api } = ArcadeKit;
  const TV = !!(window.ArcadeTV && ArcadeTV.on);
  // The arcade's own question card (the TV's on a TV), never the browser's confirm box.
  const ask = (text, opts) => ArcadeBack.ask(text, opts);
  const store = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } };
  const recall = (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } };
  const token = () => (typeof ArcadeProfile !== 'undefined' ? ArcadeProfile.token() : null);
  const me = () => { try { return token() ? ArcadeProfile.get() : null; } catch { return null; } };
  const SECTIONS = ['home', 'newOnline', 'newLocal', 'waiting', 'invite', 'game'];
  const show = id => {
    for (const s of SECTIONS) $(s).classList.toggle('hidden', s !== id);
    if (id !== 'game') { adultMode(false); Blip.musicPlaying(false); ArcadeBell.showing(); }
  };
  const adultMode = on => document.documentElement.classList.toggle('adult-mode', !!on);

  const S = {
    config: null,
    pin: TV ? '' : (() => { try { return sessionStorage.getItem('crisscross.adultPin') || ''; } catch { return ''; } })(),
    adultOk: !TV && (() => { try { return sessionStorage.getItem('crisscross.adultOk') === 'yes'; } catch { return false; } })(),
    view: null,          // the game, as the server showed it to us
    key: null,           // a pass-and-play game's key, from this device's list
    rack: [],            // [{ id, letter }] in the order shown; letter '?' is a blank
    rackSeat: null,      // whose rack it is (it changes as a shared phone goes round)
    pending: new Map(),  // board square -> { id, letter, blank }, tiles placed but not played yet
    selected: null,      // the rack tile picked up by a tap
    swapping: false,
    swapPick: new Set(),
    handoffSeen: null,
    previewSeq: 0,
    poll: null,
    busy: false,
    onlineDict: 'kids',
    localDict: 'kids',
    localPlayers: []
  };
  let tileIds = 0;

  // ---- talking to the server ---------------------------------------------------------------
  function headers() {
    const h = {};
    if (token()) h['X-Profile-Token'] = token();
    if (S.key) h['X-Game-Key'] = S.key;
    if (S.pin) h['X-Adult-Pin'] = S.pin;
    return h;
  }
  // Asks again for the adult pass when an unfiltered game wants it.
  async function call(path, body) {
    try {
      return await api('/api/crisscross' + path, body, headers());
    } catch (e) {
      if (e.data && e.data.adult && await unlockAdult()) return api('/api/crisscross' + path, body, headers());
      throw e;
    }
  }

  // On a TV, the unfiltered list needs the TV's adult pass, and a kids' TV needs an adult to open it first.
  function unlocked() { return TV ? ArcadeTV.adult() && !!S.pin : S.config && S.config.adultRequiresPin ? !!S.pin : S.adultOk; }
  async function unlockOnTv() {
    S.pin = await ArcadeTV.adultPass();
    return !!S.pin;
  }
  function unlockAdult() {
    if (TV) return unlockOnTv();
    if (!S.config || !S.config.adultRequiresPin) {
      // The arcade's own card, not the browser's confirm box.
      return ArcadeBack.ask('The unfiltered list is for adults only (18+). Continue?', { yes: "I'm 18 or older", no: 'Back' }).then(ok => {
        if (ok) { S.adultOk = true; try { sessionStorage.setItem('crisscross.adultOk', 'yes'); } catch { /* unavailable */ } }
        return ok;
      });
    }
    // Nothing to type: the arcade asks for this device's adult pass, and a kid's or a
    // teen's device is told no.
    return AdultPass.get().then(async pin => {
      const r = await api('/api/crisscross/unlock', { pin }).catch(() => ({ ok: false }));
      if (!r.ok) throw new Error('Adult games aren\'t available on this device.');
      S.pin = pin;
      try { sessionStorage.setItem('crisscross.adultPin', pin); } catch { /* unavailable */ }
      return true;
    }).catch(e => { toast(e.message); return false; });
  }

  // ---- little helpers -----------------------------------------------------------------------
  function ago(ms) {
    const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (s < 60) return 'just now';
    const m = Math.round(s / 60);
    if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
    const d = Math.round(h / 24);
    return `${d} day${d === 1 ? '' : 's'} ago`;
  }
  const names = list => (list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
  const possessive = n => (/s$/i.test(n) ? `${n}'` : `${n}'s`);
  function setUrl(params) {
    const q = new URLSearchParams(params).toString();
    // Keeps the history entry's state, which Back (topbar.js) uses.
    history.replaceState(history.state, '', location.pathname + (q ? `?${q}` : ''));
  }
  function seg(box, current, onPick) {
    for (const b of box.children) {
      b.setAttribute('aria-pressed', String(b.dataset.v === current));
      b.onclick = () => onPick(b.dataset.v);
    }
  }
  function moveText(m, players) {
    const who = players[m.seat] ? players[m.seat].name : 'Someone';
    if (m.kind === 'play') return `${who} played ${m.words.map(w => w.word).join(', ')} for ${m.score}`;
    if (m.kind === 'swap') return `${who} swapped ${m.count} tile${m.count === 1 ? '' : 's'}`;
    if (m.kind === 'pass') return `${who} passed`;
    return `${who} left the game`;
  }

  // ---- your games -----------------------------------------------------------------------------
  const localGames = () => { try { return JSON.parse(recall('crisscross.local', '[]')) || []; } catch { return []; } };
  const saveLocalGames = list => store('crisscross.local', JSON.stringify(list.slice(0, 20)));

  async function home() {
    stopPoll();
    ArcadeEnd.clear();
    S.view = null; S.key = null;
    setUrl({});
    show('home');
    const p = me();
    // Your games from the server are a profile's; another profile starts with none loaded.
    if (!p || (S.mine && S.mine.profile !== p.id)) S.mine = null;
    paintMine();
    $('noProfile').classList.toggle('hidden', !!p);
    $('createPanel').classList.toggle('hidden', !p);
    if (TV) return;
    // The lobbies are for everyone to see; your own games need a profile.
    const refresh = () => { loadHosted(); if (p) loadMine(); };
    refresh();
    S.poll = setInterval(() => { if (!document.hidden) refresh(); }, 15000);
  }

  // List Hosted Games: every lobby that's waiting for players. Tapping one shows who's in it, and Join.
  async function loadHosted() {
    const list = $('hostedList');
    let lobbies = [];
    try { lobbies = (await call('/lobbies')).lobbies || []; } catch { /* leave the list as it was */ return; }
    $('hostedHint').textContent = lobbies.length ? 'Tap a lobby to see who\'s in it and join.' : 'There aren\'t any Words with Family lobbies right now. Create one!';
    list.innerHTML = '';
    for (const l of lobbies) {
      const li = document.createElement('li');
      li.innerHTML = '<span class="cc-li-main"><div class="cc-li-title"></div><div class="cc-li-sub"></div></span><span class="cc-li-tag"></span>';
      li.querySelector('.cc-li-title').textContent = l.mine ? 'Your lobby' : `${l.host}'s lobby`;
      li.querySelector('.cc-li-sub').textContent = `${l.count} of ${l.max} players · ${l.adult ? 'Unfiltered words' : 'Family words'}`;
      li.querySelector(".cc-li-tag").textContent = l.mine ? 'Open' : l.status === 'full' ? 'Full' : 'Join';
      li.onclick = () => (l.mine && l.id ? openGame(l.id) : showInvite(l.code));
      list.appendChild(li);
    }
  }

  async function loadMine() {
    const p = me();
    let mine;
    try {
      const r = await call('/mine');
      mine = { profile: p && p.id, games: r.games, yourTurn: r.yourTurn };
    } catch (e) {
      mine = { profile: p && p.id, games: [], yourTurn: 0, error: e.message };
    }
    // An answer for a profile picked before this one doesn't replace the one for this profile.
    const now = me();
    if (!now || !p || now.id !== p.id) return;
    S.mine = mine;
    paintMine();
  }

  // Your games: every game this person has, in one list. First the ones on everyone's own device
  // (from the server, with a profile), then the ones on this device (kept on it, profile or not).
  // On the TV, this device's games stay in their own panel.
  function paintMine() {
    if (TV) { paintLocalList($('localList')); return; }
    const p = me();
    const local = localGames();
    // A late answer from /mine for a profile picked before this one is never shown.
    const mine = p && S.mine && S.mine.profile === p.id ? S.mine : null;
    const online = mine ? mine.games : [];
    $('minepanel').classList.toggle('hidden', !p && !local.length);
    $('mineTitle').textContent = mine && mine.yourTurn ? `Your turn in ${mine.yourTurn} game${mine.yourTurn === 1 ? '' : 's'}` : 'Your games';
    // Before a profile's games have loaded, say nothing rather than "No Games Running".
    $('mineHint').textContent = online.length || local.length
      ? 'Tap a game to open it.'
      : p && !mine ? '' : 'No Games Running... join or start a game.';
    const list = $('mineList');
    list.innerHTML = '';
    if (mine && mine.error) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = mine.error;
      list.appendChild(li);
    }
    for (const g of online) list.appendChild(gameItem(g));
    paintLocalList(list, true);
  }

  function gameItem(g) {
    const li = document.createElement('li');
    li.innerHTML = '<span class="cc-li-main"><div class="cc-li-title"></div><div class="cc-li-sub"></div></span><span class="cc-li-tag"></span>';
    const others = g.players.filter(p => !p.you).map(p => p.name);
    li.querySelector('.cc-li-title').textContent = `${g.dictionary === 'adult' ? '🔞 ' : ''}You and ${names(others)}`;
    let tag, sub;
    if (g.status === 'waiting') {
      tag = 'Waiting';
      sub = `${g.players.length} of ${g.seats} players are in. It starts when the seats fill up.`;
    } else {
      const lead = g.players.map(p => `${p.you ? 'You' : p.name} ${p.score.toLocaleString('en-US')}`).join(' · ');
      sub = g.lastMove ? `${moveText({ ...g.lastMove, words: (g.lastMove.words || []).map(w => ({ word: w })) }, g.players)}, ${ago(g.lastMove.at)} · ${lead}` : `Started ${ago(g.updatedAt)} · ${lead}`;
      if (g.status === 'over') {
        const winners = (g.over && g.over.winners || []).map(s => g.players[s]);
        tag = winners.some(p => p && p.you) ? 'You won! 🏆' : winners.length ? `${winners.map(p => p.name).join(' and ')} won` : 'Over';
      } else tag = g.yourTurn ? 'Your turn' : `${possessive(g.players[g.turn].name)} turn`;
    }
    li.classList.toggle('turn', !!g.yourTurn);
    li.querySelector('.cc-li-sub').textContent = sub;
    li.querySelector('.cc-li-tag').textContent = tag;
    li.onclick = () => openGame(g.id);
    const clear = async () => { try { await call(`/games/${g.id}/hide`, {}); li.remove(); } catch (err) { toast(err.message); } };
    if (g.status === 'over') {
      const x = document.createElement('button');
      x.className = 'cc-x'; x.title = 'Clear it from my list'; x.setAttribute('aria-label', 'Clear it from my list'); x.textContent = '✕';
      x.onclick = e => { e.stopPropagation(); clear(); };
      li.appendChild(x);
    }
    // Press and hold (or right-click) for Resume and leaving, worded the way the home page's
    // Continue row words them, or Clear it from my list once the game is over.
    if (window.LongPress && !TV) LongPress.attach(li, () => gameMenu(g, clear));
    return li;
  }

  function gameMenu(g, clear) {
    const others = g.players.filter(p => !p.you && !p.bot).map(p => p.name);
    const title = others.length ? `Words with Family with ${others.join(', ')}` : 'Words with Family';
    if (g.status === 'over') {
      return { title, items: [
        { icon: '▶️', label: 'Resume', run: () => openGame(g.id) },
        { icon: '✕', label: 'Clear it from my list', run: clear }
      ] };
    }
    // Your own lobby closes when you leave it; someone else's you just leave. In a game, two
    // players means it ends; with more, the others play on (arcade/continue.js says the same).
    const me = ArcadeProfile.name() || 'you';
    const leave = g.status !== 'playing'
      ? (g.host
        ? { icon: '🚪', label: 'Close lobby', yes: 'Close', ask: 'Close this lobby? Nobody can join after this.' }
        : { icon: '🚪', label: 'Leave lobby', yes: 'Leave', ask: 'Leave this lobby? Your seat opens up for someone else.' })
      : others.length === 1
        ? { icon: '🚪', label: 'Leave this game', yes: 'Leave', ask: `Leave your game with ${others[0]}? The game ends, and ${others[0]} wins.` }
        : { icon: '🚪', label: 'Leave this game', yes: 'Leave', ask: `Leave this game, ${me}? Everyone else keeps playing without you.` };
    return { title, items: [
      { icon: '▶️', label: 'Resume', run: () => openGame(g.id) },
      { ...leave, danger: true, run: () => leaveGame(g) }
    ] };
  }
  async function leaveGame(g) {
    try {
      const r = await fetch('/api/continue/leave', {
        method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Token': ArcadeProfile.token() || '' },
        body: JSON.stringify({ game: 'crisscross', ref: g.id })
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { toast(data.error || "That didn't work. Try again in a moment."); return; }
    } catch { toast("That didn't work. Try again in a moment."); return; }
    loadMine();
  }

  // This device's games, added to a list (Your games) or filling one (the TV's own panel).
  function paintLocalList(list, append = false) {
    if (!append) list.innerHTML = '';
    for (const g of localGames()) {
      const li = document.createElement('li');
      li.innerHTML = '<span class="cc-li-main"><div class="cc-li-title"></div><div class="cc-li-sub"></div></span><button class="cc-x" title="Forget this game" aria-label="Forget this game">✕</button>';
      li.querySelector('.cc-li-title').textContent = `${g.dictionary === 'adult' ? '🔞 ' : ''}${names(g.names)}`;
      li.querySelector('.cc-li-sub').textContent = `Started ${ago(g.at)} on this device`;
      li.onclick = () => openGame(g.id, g.key);
      li.querySelector('.cc-x').onclick = e => {
        e.stopPropagation();
        saveLocalGames(localGames().filter(x => x.id !== g.id));
        paintMine();
      };
      list.appendChild(li);
    }
  }

  // ---- a new online game ------------------------------------------------------------------------
  // Create a game lobby: how many seats, and which words count. Nobody is picked.
  S.onlineSeats = 2;
  function newOnline() {
    if (!me()) { ArcadeProfile.open(); return; }
    show('newOnline');
    $('onlineMsg').textContent = '';
    paintDict();
    seg($('seatsSeg'), String(S.onlineSeats), v => { S.onlineSeats = Number(v); newOnline(); });
  }
  function paintDict() {
    seg($('dictSeg'), S.onlineDict, async v => {
      if (v === 'adult' && !unlocked() && !(await unlockAdult())) return;
      S.onlineDict = v; paintDict();
    });
    $('dictHint').textContent = S.onlineDict === 'adult'
      ? 'Every word on the list counts, rude ones included. Not for kids.'
      : 'Rude words are left out, so it\'s good for kids.';
    adultMode(S.onlineDict === 'adult');
  }
  async function startOnline() {
    $('onlineMsg').textContent = '';
    try {
      if (window.ArcadeRemoval && !(await ArcadeRemoval.mayEnter())) return;   // waiting on the admin, or banned: the card says so
      const r = await call('/games', { kind: 'online', seats: S.onlineSeats, dictionary: S.onlineDict });
      if (window.ArcadeStats) ArcadeStats.play();
      showGame(r.game);
    } catch (e) { $('onlineMsg').textContent = e.message; }
  }

  // ---- a new game on one phone ------------------------------------------------------------------------
  // Three ways in: 'shared' (people pass the device around), 'bot' (you against the computer, with up to three
  // computer players) and 'tv' (the TV's one button, where people and the computer can mix, as before).
  const SHARED_HINT = 'Two to four players take turns on this device. Between turns the tiles are hidden, so you can pass it along without peeking.';
  function localSetup(mode) {
    S.localMode = mode;
    const bot = mode === 'bot';
    $('localTitle').textContent = bot ? 'Against the computer' : 'Who\'s playing?';
    $('localHint').textContent = bot ? 'You can play against up to three computer players.' : SHARED_HINT;
    $('addPerson').classList.toggle('hidden', bot);
    $('addBot').classList.toggle('hidden', mode === 'shared');
    $('addBot').textContent = bot ? '🤖 Add another computer player' : '🤖 Add the computer';
  }
  function newLocal(mode) {
    show('newLocal');
    $('localMsg').textContent = '';
    localSetup(mode);
    const p = me();
    // Without a sign-in, a guest's name (from the Who's playing? card) fills the first seat.
    const first = p ? p.name : !TV && typeof ArcadeProfile !== 'undefined' ? ArcadeProfile.name() : '';
    S.localPlayers = [{ name: first }, mode === 'shared' ? { name: '' } : { bot: true }];
    paintLocalPlayers();
    paintLocalDict();
  }
  // A new game on one device with the last one's players, in the same seats, and the same words.
  function sameLocal(g) {
    show('newLocal');
    $('localMsg').textContent = '';
    const people = g.players.filter(pl => !pl.bot).length;
    localSetup(TV ? 'tv' : people === g.players.length ? 'shared' : people === 1 && !g.players[0].bot ? 'bot' : 'tv');
    S.localPlayers = g.players.map(pl => (pl.bot ? { bot: true } : { name: pl.name }));
    S.localDict = g.dictionary;
    paintLocalPlayers();
    paintLocalDict();
    startLocal();
  }
  function paintLocalPlayers() {
    const box = $('localPlayers');
    box.innerHTML = '';
    // Named the way the game names them: "The computer" alone, Computer 1, Computer 2 and so on when there are more.
    const bots = S.localPlayers.filter(q => q.bot).length;
    let botNo = 0;
    S.localPlayers.forEach((p, k) => {
      const row = document.createElement('div');
      row.className = 'cc-local-row';
      if (p.bot) {
        const span = document.createElement('span');
        span.className = 'cc-bot';
        span.textContent = bots > 1 ? `🤖 Computer ${++botNo}` : '🤖 The computer';
        row.appendChild(span);
      } else {
        const input = document.createElement('input');
        input.maxLength = 16;
        const label = S.localMode === 'bot' ? 'Your name' : `Player ${k + 1}'s name`;
        input.placeholder = label;
        input.value = p.name || '';
        input.setAttribute('aria-label', label);
        input.oninput = () => { p.name = input.value; };
        row.appendChild(input);
      }
      const x = document.createElement('button');
      x.className = 'ghost'; x.textContent = '✕'; x.title = 'Remove this player';
      // Against the computer, you stay and so does one computer player (no ✕ on either); otherwise at least two
      // players stay.
      x.disabled = S.localMode !== 'bot' && S.localPlayers.length <= 2;
      x.onclick = () => { S.localPlayers.splice(k, 1); paintLocalPlayers(); };
      if (S.localMode !== 'bot' || (p.bot && bots > 1)) row.appendChild(x);
      box.appendChild(row);
    });
    $('addPerson').disabled = $('addBot').disabled = S.localPlayers.length >= 4;
  }
  function paintLocalDict() {
    seg($('localDictSeg'), S.localDict, async v => {
      if (v === 'adult' && !unlocked() && !(await unlockAdult())) return;
      S.localDict = v; paintLocalDict();
    });
    $('localDictHint').textContent = S.localDict === 'adult'
      ? 'Every word on the list counts, rude ones included. Adults only.'
      : 'Rude words are left out, so it\'s good for kids.';
    adultMode(S.localDict === 'adult');
  }
  async function startLocal() {
    $('localMsg').textContent = '';
    try {
      const r = await call('/games', { kind: 'local', players: S.localPlayers, dictionary: S.localDict });
      const g = r.game;
      saveLocalGames([{ id: r.id, key: r.key, names: g.players.map(p => p.name), dictionary: g.dictionary, at: Date.now() },
        ...localGames().filter(x => x.id !== r.id)]);
      S.key = r.key;
      if (window.ArcadeStats) ArcadeStats.play();
      showGame(g);
    } catch (e) { $('localMsg').textContent = e.message; }
  }

  // ---- a lobby, from the list or its QR code ---------------------------------------------------------------
  async function showInvite(code) {
    show('invite');
    setUrl({ join: code });
    $('inviteMsg').textContent = '';
    try {
      const r = await call(`/lobby/${encodeURIComponent(code)}`);
      $('inviteTitle').textContent = 'Join game?';
      $('inviteText').textContent = `${names(r.players)} ${r.players.length === 1 ? 'is' : 'are'} playing Words with Family, with ${r.seats - r.players.length} seat${r.seats - r.players.length === 1 ? '' : 's'} left, on ${r.dictionary === 'adult' ? 'the unfiltered word list (adults only)' : 'family words'}.` +
        (me() ? '' : ' Pick your profile first, so the game knows whose turn is whose.');
      $('inviteJoin').textContent = me() ? 'Join the game' : 'Pick my profile';
      $('inviteJoin').onclick = async () => {
        if (!me()) { ArcadeProfile.open(); return; }
        try {
          if (window.ArcadeRemoval && !(await ArcadeRemoval.mayEnter())) return;   // waiting on the admin, or banned: the card says so
          const j = await call(`/lobby/${encodeURIComponent(code)}/join`, {});
          showGame(j.game);
        } catch (e) { $('inviteMsg').textContent = e.message; }
      };
    } catch (e) {
      $('inviteTitle').textContent = 'This game isn\'t available.';
      $('inviteText').textContent = e.message;
      $('inviteJoin').classList.add('hidden');
    }
  }

  // ---- opening a game -----------------------------------------------------------------------------------------
  async function openGame(id, key = null) {
    stopPoll();
    // A notification for this game that's still showing has done its job.
    ArcadePush.clear(`ww-${id}`);
    S.key = key || (localGames().find(g => g.id === id) || {}).key || null;
    try {
      showGame(await call(`/games/${encodeURIComponent(id)}`));
    } catch (e) {
      if (S.key && e.status === 404) { saveLocalGames(localGames().filter(g => g.id !== id)); }
      toast(e.message, 4000);
      home();
    }
  }

  function showGame(g) {
    if (S.view && S.view.id === g.id && ArcadeLive.older(S.view, g)) return;
    const changedGame = !S.view || S.view.id !== g.id;
    if (changedGame) { S.pending.clear(); S.rack = []; S.rackSeat = null; S.selected = null; S.swapping = false; ArcadeEnd.clear(); }
    S.view = g;
    setUrl({ game: g.id });
    adultMode(g.dictionary === 'adult');
    if (g.status === 'waiting') { paintWaiting(g); startPoll(); return; }
    show('game');
    if (!S.key) ArcadeBell.showing([`ww-${g.id}`], `/crisscross.html?game=${g.id}`);
    adultMode(g.dictionary === 'adult');
    // A move on the TV counts as a game being played (a kids' TV keeps its adult games open).
    if (TV && (changedGame || S.movesSeen !== g.moves.length)) ArcadeTV.played();
    S.movesSeen = g.moves.length;
    syncRack(g);
    paintGame();
    startPoll();
  }

  function paintWaiting(g) {
    show('waiting');
    adultMode(g.dictionary === 'adult');
    $('waitHint').textContent = g.host
      ? `Your lobby is in List Hosted Games and on the Arcade's home page. Anyone can also scan this code to jump straight in. The game starts by itself when all ${g.seats} seats are full.`
      : `You're in! The game starts when all ${g.seats} seats are full, or when ${g.players[0].name} starts it.`;
    const link = g.joinCode ? `crisscross.html?join=${g.joinCode}` : null;
    // The QR code is the only way in besides the lists: no address to read and no link to copy.
    $('joinQr').classList.toggle('hidden', !link);
    if (link) ArcadeQR.show($('joinQr'), link);
    const list = $('seatedList');
    list.innerHTML = '';
    g.players.forEach(p => {
      const li = document.createElement('li');
      li.append(ArcadeProfile.avatarEl(p.avatar, 24), `${p.name}${p.you ? ' (you)' : ''}`);
      list.appendChild(li);
    });
    for (let k = g.players.length; k < g.seats; k++) {
      const li = document.createElement('li');
      li.className = 'cc-note';
      li.textContent = 'An open seat';
      list.appendChild(li);
    }
    $('startNow').classList.toggle('hidden', !g.host || g.players.length < 2);
    $('waitLeave').textContent = g.host ? 'Close lobby' : 'Leave';
  }

  // Keeps your tiles in the order you arranged them when the game updates.
  function syncRack(g) {
    if (S.rackSeat !== g.rackSeat) { S.rack = []; S.pending.clear(); S.selected = null; }
    S.rackSeat = g.rackSeat;
    const left = (g.rack || []).slice();
    const next = [];
    for (const t of S.rack) {
      const k = left.indexOf(t.letter);
      if (k >= 0) { next.push(t); left.splice(k, 1); }
    }
    for (const letter of left) next.push({ id: ++tileIds, letter });
    S.rack = next;
    const ids = new Set(S.rack.map(t => t.id));
    for (const [i, p] of [...S.pending]) if (!ids.has(p.id) || g.board[i]) S.pending.delete(i);
    if (S.selected && !ids.has(S.selected)) S.selected = null;
  }

  // ---- drawing the game -----------------------------------------------------------------------------------------
  const cells = [];
  function buildBoard() {
    const box = $('board');
    const size = S.config.size;
    S.config.layout.join('').split('').forEach((ch, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.i = i;
      b.dataset.bonus = { T: 'tw', D: 'dw', t: 'tl', d: 'dl', '*': 'star' }[ch] || '';
      b.addEventListener('click', () => { if (justDragged) { justDragged = false; return; } tapCell(i); });
      hookCell(b, i);
      b.setAttribute('role', 'gridcell');
      box.appendChild(b);
      cells.push(b);
    });
    box.style.gridTemplateColumns = `repeat(${size}, 1fr)`;
  }
  const BONUS_TEXT = { tw: '3W', dw: '2W', tl: '3L', dl: '2L', star: '★' };
  const BONUS_SAY = { tw: 'triple word', dw: 'double word', tl: 'triple letter', dl: 'double letter', star: 'the star' };

  function paintBoard() {
    const g = S.view;
    const last = new Set(g.last || []);
    cells.forEach((c, i) => {
      const ch = g.board[i];
      const pend = S.pending.get(i);
      const bonus = c.dataset.bonus;
      c.className = 'cc-cell';
      c.replaceChildren();
      const where = `row ${Math.floor(i / S.config.size) + 1}, column ${(i % S.config.size) + 1}`;
      if (ch || pend) {
        const letter = ch ? ch.toUpperCase() : pend.letter;
        const blank = ch ? ch !== ch.toUpperCase() : pend.blank;
        c.classList.add('filled');
        if (blank) c.classList.add('blank');
        if (pend) c.classList.add('pending'); else if (last.has(i)) c.classList.add('last');
        c.append(letter);
        const v = document.createElement('span');
        v.className = 'v';
        v.textContent = blank ? '' : S.config.values[letter];
        c.appendChild(v);
        c.setAttribute('aria-label', `${where}: ${letter}${pend ? ', yours, not played yet' : ''}`);
      } else {
        if (bonus) { c.classList.add(bonus); c.textContent = BONUS_TEXT[bonus]; }
        c.setAttribute('aria-label', `${where}: empty${bonus ? `, ${BONUS_SAY[bonus]}` : ''}`);
      }
    });
  }

  function paintRack() {
    const box = $('rack');
    box.replaceChildren();
    const used = new Set([...S.pending.values()].map(p => p.id));
    for (const t of S.rack) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cc-tile' + (t.letter === '?' ? ' blank' : '') + (used.has(t.id) ? ' used' : '') +
        (S.selected === t.id ? ' sel' : '') + (S.swapping && S.swapPick.has(t.id) ? ' swap' : '');
      b.dataset.id = t.id;
      b.dataset.letter = t.letter;
      b.textContent = t.letter === '?' ? '' : t.letter;
      const v = document.createElement('span');
      v.className = 'v';
      v.textContent = t.letter === '?' ? '' : S.config.values[t.letter];
      b.appendChild(v);
      b.setAttribute('aria-label', t.letter === '?' ? 'Blank tile' : `${t.letter}, worth ${S.config.values[t.letter]}`);
      hookTile(b, t);
      // On a TV the highlight starts on your tiles.
      if (TV && !box.children.length) b.dataset.tvStart = '';
      box.appendChild(b);
    }
  }

  function paintGame() {
    const g = S.view;
    const local = g.kind === 'local';
    // Scores, with the player whose turn it is marked.
    const strip = $('scoreStrip');
    strip.replaceChildren();
    g.players.forEach((p, s) => {
      const li = document.createElement('li');
      if (!g.over && g.turn === s) li.classList.add('turn');
      if (p.resigned) li.classList.add('out');
      const nm = document.createElement('div');
      nm.className = 'cc-name';
      if (p.bot) nm.append('🤖 '); else if (p.avatar) nm.append(ArcadeProfile.avatarEl(p.avatar, 16));
      nm.append(p.you ? 'You' : p.name);
      const pts = document.createElement('div');
      pts.className = 'cc-pts';
      pts.textContent = p.score.toLocaleString('en-US');
      const sm = document.createElement('small');
      sm.textContent = p.resigned ? 'left' : `${p.tiles} tile${p.tiles === 1 ? '' : 's'}`;
      li.append(nm, pts, sm);
      strip.appendChild(li);
    });
    const lastMove = g.moves[g.moves.length - 1];
    let status;
    if (g.over) status = 'Game over';
    else if (g.yourTurn) status = local ? `${possessive(g.players[g.turn].name)} turn` : 'Your turn!';
    else status = `Waiting for ${g.players[g.turn].name}`;
    if (lastMove && !g.over) status = `${moveText(lastMove, g.players)}. ${status}`;
    $('status').textContent = status;
    $('bagLabel').textContent = `${g.bag} tile${g.bag === 1 ? '' : 's'} left in the bag`;
    document.body.classList.toggle('waiting-turn', !g.yourTurn);
    $('actions').classList.toggle('hidden', !!g.over || S.swapping);
    $('swapActions').classList.toggle('hidden', !S.swapping || !!g.over);
    $('rack').classList.toggle('hidden', !!g.over || !g.rack);
    $('preview').classList.toggle('hidden', !!g.over);
    $('resignBtn').classList.toggle('hidden', !!g.over);
    $('resignBtn').textContent = local ? `${g.players[g.turn].name} leaves the game` : 'Leave this game';
    paintBoard();
    paintRack();
    paintMoves();
    paintOver();
    preview();
    Blip.musicPlaying(!g.over);
    handoff();
  }

  function paintMoves() {
    const g = S.view;
    const list = $('moveList');
    list.replaceChildren();
    if (!g.moves.length) { list.innerHTML = '<li class="empty">Nobody has played a word yet. The first one has to cover the ★ in the middle.</li>'; return; }
    for (const m of [...g.moves].reverse()) {
      const li = document.createElement('li');
      const who = document.createElement('span');
      who.className = 'who';
      who.textContent = g.players[m.seat].you ? 'You' : g.players[m.seat].name;
      const what = document.createElement('span');
      what.className = 'what';
      if (m.kind === 'play') {
        m.words.forEach((w, k) => {
          if (k) what.append(', ');
          const b = document.createElement('b');
          b.textContent = w.word;
          what.append(b, ` ${w.score}`);
        });
        if (m.allTiles) what.append(` + ${S.config.allTilesBonus} for all seven tiles`);
      } else what.textContent = m.kind === 'swap' ? `swapped ${m.count} tile${m.count === 1 ? '' : 's'}` : m.kind === 'pass' ? 'passed' : 'left the game';
      const pts = document.createElement('span');
      pts.className = 'pts';
      pts.textContent = m.kind === 'play' ? `+${m.score}` : '';
      li.append(who, what, pts);
      list.appendChild(li);
    }
  }

  // The end of a game: the shared end window (end-window.js), once per game. The arcade keeps every
  // finished game's results for the boards by itself (crisscross/results.js), so nothing needs saving here.
  let celebrated = null;
  function paintOver() {
    const g = S.view;
    if (!g.over || celebrated === g.id) return;
    celebrated = g.id;
    const o = g.over;
    // You left this game yourself: no results and no party for whoever is left. Back to your games.
    if (o.why === 'resigned' && S.leaving === g.id) { S.leaving = null; home(); return; }
    const winners = o.winners.map(s => g.players[s]);
    const youWon = winners.some(p => p.you);
    const order = g.players.map((p, s) => s).sort((a, b) => g.players[b].score - g.players[a].score);
    const standings = order.map(s => {
      const p = g.players[s];
      return `${p.you && g.kind !== 'local' ? 'You' : p.name} ${p.score.toLocaleString('en-US')}${p.resigned ? ' (left)' : ''}`;
    }).join(' · ');
    const mine = g.kind !== 'local' ? g.players.find(p => p.you) : null;
    const me = typeof ArcadeProfile !== 'undefined' ? ArcadeProfile.get() : null;
    ArcadeEnd.show({
      title: !g.moves.some(m => m.kind === 'play') ? 'Nobody played a word. Call it a draw.' : winners.length > 1 ? `It's a tie: ${names(winners.map(p => p.name))}! 🎉` : youWon ? 'You won! 🏆' : `${winners[0].name} wins! 🏆`,
      score: (mine || winners[0]).score,
      detail: standings,
      // An online game is on the boards under each player's profile.
      saved: mine && me ? { name: me.name, avatar: me.avatar } : null,
      scores: {
        tabs: [{ id: 'won', label: 'Games won' }, { id: 'best', label: 'Best game' }, { id: 'word', label: 'Best word' }], tab: 'won',
        load: async id => {
          const data = await api('/api/trophies', undefined, token() ? { 'X-Profile-Token': token() } : {});
          const game = (data.games || []).find(x => x.id === 'crisscross');
          const board = game && game.boards.find(b => b.id === id);
          return (board ? board.rows : []).map(r => ({ name: r.name, avatar: r.avatar, score: Number(r.value).toLocaleString('en-US') }));
        }
      },
      // On one device, the same players again (the computer only if it played); online, a new lobby.
      again: () => (g.kind === 'local' ? sameLocal(g) : newOnline()),
      setup: home
    });
    // Celebrations are real: none for a game where nobody played a word, or a winner with no points.
    const real = g.moves.some(m => m.kind === 'play') && winners[0].score > 0;
    if (real && (youWon || g.kind === 'local')) {
      if (window.Fx) { Fx.burst({ count: 200, coins: 30 }); Fx.banner(youWon ? 'You won!' : `${winners[0].name} wins!`, `${winners[0].score.toLocaleString('en-US')} points`); }
      Blip.tune([[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.3]], { type: 'triangle', volume: 0.06 });
    }
  }

  // A shared phone hides the tiles until the next person says they're holding it.
  function handoff() {
    const g = S.view;
    const humans = g.players.filter((p, s) => !p.bot && !p.resigned).length;
    const key = `${g.id}:${g.moves.length}`;
    const need = g.kind === 'local' && humans > 1 && !g.over && g.yourTurn && S.handoffSeen !== key;
    $('handoff').classList.toggle('hidden', !need);
    $('rack').style.visibility = need ? 'hidden' : '';
    if (!need) return;
    const name = g.players[g.turn].name;
    $('handoffTitle').textContent = `Pass the ${TV ? 'remote' : 'device'} to ${name}`;
    $('handoffText').textContent = `It's ${possessive(name)} turn. Only ${name} should look at the tiles that come up next.`;
    $('handoffGo').textContent = `I'm ${name}, show my tiles`;
    $('handoffGo').onclick = () => { S.handoffSeen = key; handoff(); };
  }

  // ---- placing tiles -------------------------------------------------------------------------------------------------
  function place(i, tile) {
    const g = S.view;
    if (!g || g.over || g.board[i]) return;
    const old = S.pending.get(i);
    if (old && old.id === tile.id) return;
    const finish = letter => {
      S.lastCell = i;
      // A tile dropped on one you put down this turn sends that one back to your rack.
      for (const [k, p] of [...S.pending]) if (p.id === tile.id) S.pending.delete(k);
      S.pending.set(i, { id: tile.id, letter, blank: tile.letter === '?' });
      S.selected = null;
      Blip.tone(520, 0.04, { type: 'triangle', volume: 0.05 });
      paintBoard(); paintRack(); preview();
    };
    if (tile.letter === '?') pickBlank(finish); else finish(tile.letter);
  }
  function pickBlank(then) {
    const box = $('blankLetters');
    box.replaceChildren();
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      const b = document.createElement('button');
      b.textContent = ch;
      b.onclick = () => { $('blankView').classList.add('hidden'); then(ch); };
      box.appendChild(b);
    }
    $('blankCancel').onclick = () => $('blankView').classList.add('hidden');
    $('blankView').classList.remove('hidden');
  }

  function tapCell(i) {
    const g = S.view;
    if (!g || g.over || S.swapping) return;
    if (S.pending.has(i)) {
      const used = new Set([...S.pending.values()].map(p => p.id));
      const pick = S.rack.find(t => t.id === S.selected && !used.has(t.id));
      if (pick) { place(i, pick); return; }
      // Tapping your own tile takes it back.
      S.pending.delete(i);
      paintBoard(); paintRack(); preview();
      return;
    }
    if (g.board[i]) return;
    const used = new Set([...S.pending.values()].map(p => p.id));
    const tile = S.rack.find(t => t.id === S.selected && !used.has(t.id));
    if (!tile) { toast('You can drag your tile to the board, or tap a tile and the position on the board to place it.'); return; }
    place(i, tile);
  }

  // Tap to pick a tile up, or drag it straight onto a square.
  let drag = null, justDragged = false;
  function hookTile(el, t) {
    el.addEventListener('click', () => {
      if (justDragged) { justDragged = false; return; }
      tapTile(t);
    });
    el.addEventListener('pointerdown', e => {
      if (S.swapping || el.classList.contains('used') || !S.view || S.view.over) return;
      drag = { t, x: e.clientX, y: e.clientY, ghost: null, el, id: e.pointerId };
      try { el.setPointerCapture(e.pointerId); } catch { /* fine */ }
    });
    el.addEventListener('pointermove', e => {
      if (!drag || drag.id !== e.pointerId) return;
      if (!drag.ghost) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
        drag.ghost = el.cloneNode(true);
        drag.ghost.classList.remove('sel');
        drag.ghost.classList.add('cc-ghost');
        document.body.appendChild(drag.ghost);
        el.style.opacity = '0.3';
      }
      drag.ghost.style.left = `${e.clientX}px`;
      drag.ghost.style.top = `${e.clientY}px`;
      const over = cellAt(e.clientX, e.clientY);
      cells.forEach(c => c.classList.toggle('target', c === over));
    });
    const end = e => {
      if (!drag || drag.id !== e.pointerId) return;
      const d = drag;
      drag = null;
      cells.forEach(c => c.classList.remove('target'));
      if (!d.ghost) return;
      d.ghost.remove();
      el.style.opacity = '';
      justDragged = true;
      setTimeout(() => { justDragged = false; }, 50);
      const over = e.type === 'pointerup' ? cellAt(e.clientX, e.clientY) : null;
      if (over) place(Number(over.dataset.i), d.t);
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  function cellAt(x, y) {
    const hit = document.elementFromPoint(x, y);
    const c = hit && hit.closest && hit.closest('.cc-cell');
    return c && (!c.classList.contains('filled') || c.classList.contains('pending')) ? c : null;
  }

  // Press and hold a tile you put down this turn to pick it up again, then drop it
  // on another square (or on another of yours to swap them), or on your rack to
  // take it back. With a mouse there's no hold: dragging picks it up straight
  // away, like a tile on the rack. The hold is only for fingers, where moving
  // right away has to stay a scroll.
  const HOLD_MS = 300;
  function hookCell(el, i) {
    let hold = null;
    const pickUp = (x, y) => {
      const ghost = el.cloneNode(true);
      ghost.className = 'cc-tile cc-ghost';
      ghost.style.left = `${x}px`;
      ghost.style.top = `${y}px`;
      document.body.appendChild(ghost);
      el.style.opacity = '0.3';
      hold.ghost = ghost;
    };
    el.addEventListener('contextmenu', e => { if (S.pending.has(i)) e.preventDefault(); });
    el.addEventListener('pointerdown', e => {
      if (drag || S.swapping || !S.pending.has(i) || !S.view || S.view.over) return;
      const start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      try { el.setPointerCapture(e.pointerId); } catch { /* fine */ }
      if (e.pointerType === 'mouse') { hold = { start, mouse: true, timer: null }; return; }
      hold = { start, timer: setTimeout(() => {
        pickUp(start.x, start.y);
        if (navigator.vibrate) try { navigator.vibrate(15); } catch { /* fine */ }
      }, HOLD_MS) };
    });
    el.addEventListener('pointermove', e => {
      if (!hold || hold.start.id !== e.pointerId) return;
      if (!hold.ghost) {
        const moved = Math.hypot(e.clientX - hold.start.x, e.clientY - hold.start.y);
        // A mouse picks the tile up as soon as it drags (8px, like the rack).
        if (hold.mouse) { if (moved < 8) return; pickUp(e.clientX, e.clientY); }
        // With a finger, moving before the hold finishes isn't a pick-up.
        else { if (moved > 10) { clearTimeout(hold.timer); hold = null; } return; }
      }
      hold.ghost.style.left = `${e.clientX}px`;
      hold.ghost.style.top = `${e.clientY}px`;
      const over = cellAt(e.clientX, e.clientY);
      cells.forEach(c => c.classList.toggle('target', c === over && c !== el));
    });
    const end = e => {
      if (!hold || hold.start.id !== e.pointerId) return;
      const h = hold;
      hold = null;
      clearTimeout(h.timer);
      cells.forEach(c => c.classList.remove('target'));
      if (!h.ghost) return;
      h.ghost.remove();
      el.style.opacity = '';
      justDragged = true;
      setTimeout(() => { justDragged = false; }, 50);
      if (e.type !== 'pointerup') return;
      const mine = S.pending.get(i);
      if (!mine) return;
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      if (hit && hit.closest && hit.closest('#rack')) { S.pending.delete(i); paintBoard(); paintRack(); preview(); return; }
      const over = cellAt(e.clientX, e.clientY);
      if (!over) return;
      const to = Number(over.dataset.i);
      if (to === i) return;
      const other = S.pending.get(to);
      S.pending.delete(i);
      if (other) S.pending.set(i, other);
      S.pending.set(to, mine);
      S.lastCell = to;
      Blip.tone(520, 0.04, { type: 'triangle', volume: 0.05 });
      paintBoard(); paintRack(); preview();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  function tapTile(t) {
    if (S.swapping) {
      if (S.swapPick.has(t.id)) S.swapPick.delete(t.id); else S.swapPick.add(t.id);
      paintRack();
      return;
    }
    if ([...S.pending.values()].some(p => p.id === t.id)) return;
    S.selected = S.selected === t.id ? null : t.id;
    paintRack();
    // On a TV, a tile picked up sends the highlight to the board: next to
    // the last tile put down, or the middle square, so the arrows can take it
    // to its square.
    if (TV && S.selected) {
      const at = cells[S.lastCell] && !cells[S.lastCell].classList.contains('filled') ? S.lastCell : S.config.center;
      cells[at].focus();
      cells[at].scrollIntoView({ block: 'center', inline: 'nearest' });
    }
  }

  // ---- the score before you play --------------------------------------------------------------------------------
  let previewTimer = null;
  function placements() {
    return [...S.pending].map(([index, p]) => ({ index, letter: p.letter, blank: p.blank }));
  }
  function preview() {
    clearTimeout(previewTimer);
    const box = $('preview');
    const g = S.view;
    box.className = 'cc-preview';
    $('playBtn').querySelector('small').textContent = 'Play';
    if (!g || g.over) { box.textContent = ''; return; }
    if (!S.pending.size) {
      box.textContent = g.yourTurn ? (g.moves.some(m => m.kind === 'play') ? 'Drag or tap your tiles onto the board.' : 'Make the first word. It has to cover the ★ in the middle.')
        : 'You can try out words while you wait.';
      return;
    }
    const seq = ++S.previewSeq;
    previewTimer = setTimeout(async () => {
      try {
        const r = await call(`/games/${S.view.id}/preview`, { placements: placements() });
        if (seq !== S.previewSeq) return;
        box.classList.add('ok');
        box.textContent = `${r.words.map(w => `${w.word} ${w.score}`).join(', ')}${r.allTiles ? `, +${S.config.allTilesBonus} for all seven` : ''}. That's ${r.score} point${r.score === 1 ? '' : 's'}.`;
        $('playBtn').querySelector('small').textContent = `Play ${r.score}`;
      } catch (e) {
        if (seq !== S.previewSeq) return;
        box.classList.add('bad');
        box.textContent = e.message;
      }
    }, 200);
  }

  // ---- your turn -------------------------------------------------------------------------------------------------
  async function act(kind, body = {}) {
    if (S.busy) return null;
    S.busy = true;
    try {
      const { id } = S.view;
      const r = await call(`/games/${id}/${kind}`, body);
      if (!S.view || S.view.id !== id) return null;   // (they've gone back to their games meanwhile)
      if (kind === 'play') S.pending.clear();
      S.swapping = false; S.swapPick.clear(); S.selected = null;
      if (r.game) showGame(r.game); else home();
      return r;
    } catch (e) {
      toast(e.message, 4000);
      return null;
    } finally { S.busy = false; }
  }
  async function playWord() {
    const g = S.view;
    if (!g.yourTurn) { toast(`It's ${possessive(g.players[g.turn].name)} turn. You can set up your word, and play it when your turn comes.`); return; }
    if (!S.pending.size) { toast('Put some tiles on the board first.'); return; }
    const r = await act('play', { placements: placements() });
    if (!r) return;
    const res = r.result || {};
    Blip.tune([[660, 0.07], [880, 0.12]], { type: 'triangle', volume: 0.06 });
    if (res.allTiles && window.Fx) { Fx.burst({ count: 160, coins: 24 }); Fx.banner('All seven tiles!', `+${S.config.allTilesBonus} bonus points`); } else if (res.score >= 30 && window.Fx) Fx.burst({ count: 70 });
  }

  // ---- keeping up with the others -----------------------------------------------------------------------------------
  function stopPoll() { clearInterval(S.poll); S.poll = null; }
  function startPoll() {
    stopPoll();
    const g = S.view;
    if (!g || g.kind === 'local' || g.status === 'over') return;
    S.poll = setInterval(async () => {
      if (document.hidden || S.busy || !S.view) return;
      try {
        const before = S.view;
        const next = await call(`/games/${before.id}`);
        if (!S.view || S.view.id !== next.id || ArcadeLive.older(S.view, next)) return;
        const moved = next.status !== before.status || (next.moves || []).length !== (before.moves || []).length || (next.players || []).length !== (before.players || []).length;
        if (!moved) return;
        showGame(next);
        if (next.yourTurn && !before.yourTurn) {
          toast('Your turn!');
          Blip.tune([[784, 0.08], [1047, 0.14]], { type: 'sine', volume: 0.06 });
        }
      } catch (e) {
        // Their seat in a lobby is gone: it closed, or they were banned from the lobbies, and then the card says so.
        if (![403, 404].includes(e.status) || !S.view || S.view.status !== 'waiting') return;   // (anything else: try again next time)
        const told = !!window.ArcadeRemoval && await ArcadeRemoval.out();
        await home();
        if (!told) toast('This game isn\'t available.');
      }
    }, 8000);
  }

  // The home screen's bottom edge fades while there's more of it below the screen.
  function paintMore() {
    const more = $('moreBelow');
    // What Chrome's row of tabs covers counts as below the screen (the visual viewport is shorter then).
    const seen = window.visualViewport ? Math.min(window.innerHeight, window.visualViewport.height) : window.innerHeight;
    const below = document.documentElement.scrollHeight - (window.scrollY + seen);
    more.classList.toggle('on', !TV && !$('home').classList.contains('hidden') && below > 8);
  }
  window.addEventListener('scroll', paintMore, { passive: true });
  window.addEventListener('resize', paintMore);
  if (window.ResizeObserver) new ResizeObserver(paintMore).observe(document.body);
  if (window.MutationObserver) new MutationObserver(paintMore).observe($('home'), { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });

  // ---- buttons -----------------------------------------------------------------------------------------------------
  $('newOnlineBtn').onclick = newOnline;
  $('pickProfileBtn').onclick = () => ArcadeProfile.open();
  // Where the family signs in with ARKS ID, the line says so.
  ArcadeProfile.arksId().ready.then(id => {
    if (id.on) $('noProfileHint').textContent = 'A game can last a few days, with each person taking their turn whenever they\'re free, so the arcade needs your ARKS ID. Pick your profile to start or to see your open games.';
  }).catch(() => {});
  $('newSharedBtn').onclick = () => newLocal('shared');
  $('newBotBtn').onclick = () => newLocal('bot');
  $('newTvBtn').onclick = () => newLocal('tv');
  $('onlineGo').onclick = startOnline;
  $('onlineBack').onclick = home;
  $('localGo').onclick = startLocal;
  $('localBack').onclick = home;
  $('addPerson').onclick = () => { S.localPlayers.push({ name: '' }); paintLocalPlayers(); };
  $('addBot').onclick = () => { S.localPlayers.push({ bot: true }); paintLocalPlayers(); };
  $('inviteBack').onclick = home;
  $('waitBack').onclick = home;
  $('startNow').onclick = async () => {
    try { showGame((await call(`/games/${S.view.id}/start`, {})).game); } catch (e) { toast(e.message); }
  };
  $('waitLeave').onclick = async () => {
    if (!(await ask(S.view.host ? 'Close this lobby? The game ends for everyone who joined.' : 'Leave this game?', { yes: S.view.host ? 'Close' : 'Leave' }))) return;
    await act('resign');
  };
  $('backBtn').onclick = home;
  $('shuffleBtn').onclick = () => {
    for (let i = S.rack.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [S.rack[i], S.rack[j]] = [S.rack[j], S.rack[i]]; }
    paintRack();
  };
  $('recallBtn').onclick = () => { S.pending.clear(); S.selected = null; paintBoard(); paintRack(); preview(); };
  $('swapBtn').onclick = () => {
    const g = S.view;
    if (!g.yourTurn) { toast('You can swap tiles on your turn.'); return; }
    if (!g.canSwap) { toast(`Swapping needs at least ${S.config.swapMin} tiles left in the bag.`); return; }
    S.pending.clear(); S.selected = null; S.swapping = true; S.swapPick.clear();
    paintGame();
  };
  $('swapCancel').onclick = () => { S.swapping = false; S.swapPick.clear(); paintGame(); };
  $('swapGo').onclick = () => {
    const tiles = S.rack.filter(t => S.swapPick.has(t.id)).map(t => t.letter);
    if (!tiles.length) { toast('Tap the tiles you want to swap first.'); return; }
    act('swap', { tiles });
  };
  $('passBtn').onclick = async () => {
    const g = S.view;
    if (!g.yourTurn) { toast('You can pass on your turn.'); return; }
    if (await ask('Skip your turn without playing?', { yes: 'Skip my turn', no: 'Keep playing' })) act('pass');
  };
  $('playBtn').onclick = playWord;
  $('resignBtn').onclick = async () => {
    const g = S.view;
    const who = g.kind === 'local' ? g.players[g.turn].name : 'you';
    if (!(await ask(g.kind === 'local' ? `Should ${who} leave this game? Their score stays, but they can't win.` : 'Leave this game? Your score stays, but you can\'t win, and the others carry on without you.'))) return;
    S.leaving = g.id;
    await act('resign');
    if (S.leaving === g.id && !(S.view && S.view.over)) S.leaving = null;
  };
  // The top bar's menu on a phone: zoom, the words played, and the two ways out,
  // which sit under the board on a bigger screen.
  $('zoomMenuBtn').onclick = () => $('zoomBtn').click();
  $('gamesMenuBtn').onclick = () => $('backBtn').click();
  $('leaveMenuBtn').onclick = () => $('resignBtn').click();
  const showMoves = on => document.body.classList.toggle('cc-moves-open', on);
  $('movesMenuBtn').onclick = () => showMoves(true);
  $('movesClose').onclick = () => showMoves(false);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('cc-moves-open')) showMoves(false); });
  $('zoomBtn').onclick = () => {
    const box = $('boardBox');
    const on = !box.classList.contains('zoomed');
    box.classList.toggle('zoomed', on);
    $('zoomBtn').textContent = on ? '🔍 Zoom out' : '🔍 Zoom in';
    store('crisscross.zoom', on ? 'on' : 'off');
    if (on) {
      // Zoom in around your tiles, the last move, or the middle.
      const focus = [...S.pending.keys()][0] ?? (S.view && S.view.last && S.view.last[0]) ?? S.config.center;
      const c = cells[focus];
      requestAnimationFrame(() => {
        box.scrollLeft = c.offsetLeft - box.clientWidth / 2 + c.offsetWidth / 2;
        box.scrollTop = c.offsetTop - box.clientHeight / 2 + c.offsetHeight / 2;
      });
    }
  };
  window.addEventListener('keydown', e => {
    if ((e.target.closest && e.target.closest('input, textarea, select')) || help.isOpen || !S.view || S.view.over || $('game').classList.contains('hidden')) return;
    // On a TV, OK (Enter) presses whatever the highlight is on: a tile, a square, Play.
    if (TV && e.target.closest && e.target.closest('button, a')) return;
    if (e.key === 'Enter') { e.preventDefault(); playWord(); }
    if (e.key === 'Escape') $('recallBtn').click();
  });
  // For the TV's screen saver (tv-idle.js): a game going, which always waits for somebody's word.
  const going = () => !$('game').classList.contains('hidden') && !!S.view && !S.view.over;
  TvIdle.page(going);
  TvIdle.waits(() => (going() ? `${S.view.id} ${(S.view.moves || []).length}` : null));
  Blip.muteButton($('muteBtn'));
  Blip.musicButton($('musicBtn'));
  Blip.music('crisscross');

  // Back: every other screen goes back to your games. Games are kept, so
  // nothing needs asking. From your games, Back goes to the arcade.
  // Back closes the blank tile's letters, or stops picking tiles to swap, before it leaves the game.
  ArcadeBack.setup({
    atMenu: () => !$('home').classList.contains('hidden'), back: home,
    close: () => {
      if (!$('blankView').classList.contains('hidden')) { $('blankCancel').click(); return true; }
      if (!S.swapping || !S.view || S.view.over || $('swapActions').classList.contains('hidden')) return false;
      $('swapCancel').click();
      return true;
    }
  });

  // ---- how to play ---------------------------------------------------------------------------------------------------
  const help = Tutorial.create('crisscross', [
    {
      emoji: '🔡', title: 'Build words that cross',
      html: `<p>Everyone has seven letter tiles. Take turns putting tiles on the board to make words, across or down, that join onto the words already there, like a crossword.</p>
        <p>The first word has to cover the <b>★</b> in the middle.</p>
        <p>There's no rush when everyone plays on their own device. A turn can wait for hours, and the arcade's home page shows when it's yours.</p>`
    },
    {
      emoji: '👆', title: 'Placing your tiles',
      html: `<p>You can drag your tile to the board, or tap a tile and the position on the board to place it.</p>
        <p>To move a tile you put down, press and hold it, then drag it somewhere else. Drop a tile on one you put down to switch them. Tap a tile you put down to take it back, or <b>Recall</b> to take them all back.</p>
        <p>All the tiles you put down in one turn have to be in one line, across or down, with no gaps.</p>`
    },
    {
      emoji: '💯', title: 'Points',
      html: `<p>A word scores the total of its tiles, and every new word you make in a turn counts, including the ones that cross.</p>
        <p><b>2L</b> and <b>3L</b> double or triple the letter on them. <b>2W</b> and <b>3W</b> double or triple the whole word. They only count on the turn a tile lands on them.</p>
        <p>The two blank tiles can be any letter you like, but they're worth nothing.</p>`
    },
    {
      emoji: '♻️', title: 'Swapping and leaving',
      html: `<p><b>♻️ Swap</b> trades some of your tiles for new ones. It uses your turn, and there have to be at least 7 tiles left in the bag.</p>
        <p>If you leave the game, your score stays, but you can't win.</p>`
    },
    {
      emoji: '🏁', title: 'The end',
      html: `<p>The game ends when the bag is empty and someone uses their last tile. Everyone else loses the points on the tiles they have left, and the player who finished gets them all.</p>
        <p>It also ends if nobody scores for six turns in a row. Then everyone loses the points on the tiles they have left.</p>
        <p>The highest score wins.</p>`
    }
  ]);
  $('helpBtn').addEventListener('click', () => help.open());

  // ---- start ---------------------------------------------------------------------------------------------------------
  if (recall('crisscross.zoom') === 'on' && !TV) { $('boardBox').classList.add('zoomed'); $('zoomBtn').textContent = '🔍 Zoom out'; }
  // A game or a lobby asked for in the address (a notification, a QR code). Hearing who's playing draws the list of
  // games again, which would take the address away before anything was opened, so that waits until this is done.
  const asked = new URLSearchParams(location.search);
  let opening = !!(asked.get('join') || asked.get('game'));
  if (typeof ArcadeProfile !== 'undefined') ArcadeProfile.onChange(() => { if (!opening && !$('home').classList.contains('hidden')) home(); });
  api('/api/crisscross/config').then(async cfg => {
    S.config = cfg;
    buildBoard();
    if (!opening) return home();
    // (Your own games open once the page knows who you are.)
    if (typeof ArcadeProfile !== 'undefined') await ArcadeProfile.arksId().ready;
    try { await (asked.get('join') ? showInvite(asked.get('join')) : openGame(asked.get('game'))); } finally { opening = false; }
  }).catch(e => toast(e.message, 5000));
  if (TV) {
    // The adult games closed on this TV (Back to the family games, or nobody played for 4 hours): family words at once.
    document.addEventListener('arcadetv:mode', e => {
      if (e.detail.adult) return;
      S.pin = '';
      S.localDict = 'kids';
      // (A game with turns is kept. It's in the list on this page, and opens again with the adult games.)
      const playing = !!S.view && S.view.dictionary === 'adult';
      if (ArcadeTV.stopAdult(playing, () => { if (playing) home(); }) || playing) return;
      if (!$('newLocal').classList.contains('hidden')) paintLocalDict();
    });
  }
})();
