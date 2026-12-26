'use strict';

// Shuffle Scuffle: the page. The server (scuffle/) picks the letters, keeps
// the clock, checks every word and adds up the points. This page draws the
// tiles, takes taps and typing, and shows what the server says.
//
// Playing together: someone creates a lobby, and everyone else finds it in
// List Hosted Games (or the home page's list) and taps it to join. Nobody is
// picked and nobody types a code.
//
// On a TV (tv.js): the daily letters and free play work with the remote (the
// arrows move along the tiles and OK picks one), or the TV hosts a room as
// its screen and shows the letters, the clock and everyone's counts big while
// everyone races on their own phone. The unfiltered list needs an adults'
// night, never a PIN on the TV.

(() => {
  const { $, toast, api } = ArcadeKit;
  const TV = !!(window.ArcadeTV && ArcadeTV.on);
  const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
  const recall = (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } };
  const token = () => (typeof ArcadeProfile !== 'undefined' ? ArcadeProfile.token() : null);
  const myName = () => { try { return typeof ArcadeProfile !== 'undefined' ? ArcadeProfile.name() || '' : ''; } catch { return ''; } };

  const S = {
    config: null,
    status: null,        // which of today's dailies this profile has finished, from the server
    mode: TV ? 'tvphones' : ['daily', 'free', 'host', 'join'].includes(recall('scuffle.mode')) ? recall('scuffle.mode') : 'daily',
    dict: 'kids',
    rounds: Number(recall('scuffle.rounds')) || 5,
    seconds: Number(recall('scuffle.seconds')) || 75,
    pin: TV ? '' : (() => { try { return sessionStorage.getItem('scuffle.adultPin') || ''; } catch { return ''; } })(),
    adultOk: !TV && (() => { try { return sessionStorage.getItem('scuffle.adultOk') === 'yes'; } catch { return false; } })(),
    solo: null,          // what the server said about a solo game
    room: null,          // { code, playerId, token } in a room
    snap: null,          // the room's latest state
    es: null,
    skew: 0,             // server clock minus this phone's clock
    letters: '',         // this round's letters, as the server sent them
    order: [],           // the order the tiles are shown in (shuffling only changes this)
    guess: [],           // the tiles picked so far, by their place in `letters`
    roundKey: null,      // which round the tiles are drawn for
    found: [],           // [{ word, points }] this round
    busy: false,
    shownReveal: null,
    shownFirst: null,
    findTimer: null,     // List Hosted Games asks again every few seconds while it's open
    details: null,       // the lobby whose details card is open
    noticeId: null,      // the last notice from the room that was shown
    fresh: false         // the next snapshot is the first one since joining
  };
  const pinHeaders = () => (S.pin ? { 'X-Adult-Pin': S.pin } : {});
  // Who's making or joining a lobby, so a removal or a ban follows the right person.
  const whoHeaders = () => ({ ...pinHeaders(), ...(token() ? { 'X-Profile-Token': token() } : {}) });
  // On a TV, the unfiltered list follows adults' night, with the TV's adult pass.
  const unlocked = () => (TV ? ArcadeTV.adult() && !!S.pin : S.config && S.config.adultRequiresPin ? !!S.pin : S.adultOk);
  const show = id => { for (const s of ['setup', 'lobby', 'play', 'reveal']) $(s).classList.toggle('hidden', s !== id); };
  // The TV showing a room: it shows the game and doesn't play.
  const onScreen = () => !!(S.room && S.snap && S.snap.isScreen);
  const now = () => Date.now() + S.skew;
  const playing = () => (S.room ? S.snap && S.snap.phase === 'playing' : S.solo && S.solo.phase === 'playing');
  const adultMode = on => document.documentElement.classList.toggle('adult-mode', !!on);

  // ---- today's dailies -------------------------------------------------------------------
  // There's a family daily and an unfiltered daily, each with its own letters
  // and board. Once you've played one today it fades and free play is picked
  // instead. A profile's plays come from the server; a guest's are kept on
  // this device.
  const LIST = { kids: 'family', adult: 'unfiltered' };
  const today = () => (S.config && S.config.day) || (S.status && S.status.day) || '';
  function localDone() {
    try {
      const v = JSON.parse(recall('scuffle.dailyDone', 'null'));
      return v && v.day === today() ? v : { day: today() };
    } catch { return { day: today() }; }
  }
  const dailyDone = dict => !!today() && ((S.status && S.status.day === today() && S.status[dict] === 'done') || !!localDone()[dict]);
  function markDailyDone(st) {
    if (!st || st.mode !== 'daily' || st.phase !== 'over') return;
    if (st.day !== today()) return;
    const v = localDone();
    v[st.dictionary] = true;
    store('scuffle.dailyDone', JSON.stringify(v));
    if (S.status) S.status[st.dictionary] = 'done';
  }
  async function refreshStatus() {
    try {
      S.status = await api('/api/scuffle/daily-status', { profileToken: token() });
      paintSetup();
    } catch { /* the device's own record still works */ }
  }

  // ---- setup ---------------------------------------------------------------------------
  const HINTS = {
    daily: 'Today\'s letters are the same for everyone: four rounds of 75 seconds. Your first go of the day can go on the 🏆 board.',
    free: 'New letters every time, as many games as you like. Free play scores don\'t go on the board.',
    host: 'Everyone plays on their own device at the same time. Your lobby will show in List Hosted Games and on the Arcade\'s home page once created.',
    join: 'Tap a lobby to see who\'s in it and join.',
    tvphones: 'The TV shows the letters, the clock and how many words everyone has found. Everyone scans the code on the TV with their own phone and races on the same letters at the same time.'
  };
  if (TV) {
    HINTS.daily = 'Today\'s letters, the same for everyone: four rounds of 75 seconds. Use the arrows to move along the tiles and OK to pick a letter. Your first go of the day can go on the 🏆 board.';
    HINTS.free = 'New letters every time, played with the remote: the arrows move along the tiles and OK picks a letter. Free play scores don\'t go on the board.';
  }

  function seg(box, items, current, onPick) {
    box.innerHTML = '';
    for (const [v, label] of items) {
      const b = document.createElement('button');
      b.textContent = label;
      b.setAttribute('aria-pressed', String(String(v) === String(current)));
      b.onclick = () => onPick(v);
      box.appendChild(b);
    }
  }

  function paintSetup() {
    // Today's daily on this word list is done: fade it and pick free play.
    const done = dailyDone(S.dict);
    if (done && S.mode === 'daily') S.mode = 'free';
    const daily = $('modeSeg').querySelector('[data-mode="daily"]');
    daily.classList.toggle('faded', done);
    if (done) daily.setAttribute('aria-disabled', 'true'); else { daily.removeAttribute('aria-disabled'); daily.classList.remove('tip-on'); }
    $('dailyTip').textContent = done ? `You've played today's ${LIST[S.dict]} daily. Come back tomorrow for a new one.` : '';
    for (const b of $('modeSeg').querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode));
    $('modeHint').textContent = S.mode === 'daily'
      ? `${HINTS.daily} The ${LIST[S.dict]} daily has its own letters and its own board; ${S.dict === 'adult' ? 'family words' : 'the unfiltered list'} has a separate one.`
      : HINTS[S.mode];
    $('hostSetup').classList.toggle('hidden', S.mode !== 'host');
    $('joinSetup').classList.toggle('hidden', S.mode !== 'join');
    $('wordsPanel').classList.toggle('hidden', S.mode === 'join');
    $('optionsPanel').classList.toggle('hidden', S.mode === 'daily' || S.mode === 'join');
    $('hostSetup').classList.toggle('hidden', S.mode !== 'host');
    for (const b of $('dictSeg').children) b.setAttribute('aria-pressed', String(b.dataset.v === S.dict));
    $('dictHint').textContent = S.dict === 'adult'
      ? 'Every word on the list counts, rude ones included.'
      : 'Rude words are left out, so it\'s good for kids. The full word is always an everyday word.';
    adultMode(S.dict === 'adult');
    if (S.config) {
      seg($('roundsSeg'), S.config.rounds.map(n => [n, String(n)]), S.rounds, v => { S.rounds = v; store('scuffle.rounds', v); paintSetup(); });
      seg($('secondsSeg'), S.config.seconds.map(n => [n, `${n}s`]), S.seconds, v => { S.seconds = v; store('scuffle.seconds', v); paintSetup(); });
    }
    $('goBtn').textContent = S.mode === 'host' ? 'Create lobby'
      : S.mode === 'tvphones' ? 'Show the QR code on the TV' : S.mode === 'daily' ? 'Play today\'s letters' : 'Let\'s play';
    // List Hosted Games: the lobbies to pick from, and nothing to start.
    const finding = S.mode === 'join' && !$('setup').classList.contains('hidden');
    $('goBtn').classList.toggle('hidden', S.mode === 'join');
    if (finding) { if (!S.findTimer) startFinding(); } else stopFinding();
  }

  async function pickDict(v) {
    if (v === 'adult' && !unlocked() && !(await unlockAdult())) return;
    S.dict = v;
    paintSetup();
  }

  async function unlockOnTv() {
    S.pin = await ArcadeTV.adultPass();
    return !!S.pin;
  }

  function unlockAdult() {
    if (TV) return unlockOnTv();
    if (!S.config || !S.config.adultRequiresPin) {
      // The arcade's own card, not the browser's confirm box.
      return ArcadeBack.ask('The unfiltered list is for adults only (18+). Continue?', { yes: "I'm 18 or older", no: 'Back' }).then(ok => {
        if (ok) { S.adultOk = true; try { sessionStorage.setItem('scuffle.adultOk', 'yes'); } catch { /* unavailable */ } }
        return ok;
      });
    }
    // Nothing to type: the arcade asks for this device's adult pass, and a kid's or a
    // teen's device is told no.
    return AdultPass.get().then(async pin => {
      const r = await api('/api/scuffle/unlock', { pin }).catch(() => ({ ok: false }));
      if (!r.ok) throw new Error('Adult games aren\'t available on this device.');
      S.pin = pin;
      try { sessionStorage.setItem('scuffle.adultPin', pin); } catch { /* unavailable */ }
      return true;
    }).catch(e => { toast(e.message); return false; });
  }

  async function go() {
    Blip.unlock();
    $('setupMsg').textContent = '';
    try {
      if (S.mode === 'daily' || S.mode === 'free') {
        const state = await api('/api/scuffle/solo', {
          mode: S.mode, dictionary: S.dict, rounds: S.rounds, seconds: S.seconds, profileToken: token()
        }, pinHeaders());
        S.solo = state;
        S.room = null;
        markDailyDone(state);
        if (window.ArcadeStats) ArcadeStats.play();
        if (state.phase === 'ready') await soloNext(); else applySolo(state);
        return;
      }
      if (S.mode === 'tvphones') {
        // The TV hosts as its screen.
        if (window.ArcadeStats) ArcadeStats.play();
        if (window.ArcadeRemoval && !(await ArcadeRemoval.mayEnter())) return;   // waiting on the admin, or banned: the card says so
        enterRoom(await api('/api/scuffle/rooms', {
          name: (ArcadeTV.state.tv && ArcadeTV.state.tv.name) || 'TV', screen: true,
          settings: { rounds: S.rounds, seconds: S.seconds, dictionary: S.dict }
        }, whoHeaders()));
        return;
      }
      if (S.mode === 'host') {
        if (window.ArcadeRemoval && !(await ArcadeRemoval.mayEnter())) return;   // waiting on the admin, or banned: the card says so
        const r = await api('/api/scuffle/rooms', {
          name: $('hostName').value || myName(),
          settings: { rounds: S.rounds, seconds: S.seconds, dictionary: S.dict }
        }, whoHeaders());
        enterRoom(r);
      }
    } catch (e) { $('setupMsg').textContent = e.message; }
  }

  // ---- List Hosted Games ---------------------------------------------------------------
  // Every Shuffle Scuffle lobby, for anyone to tap and join. A game that's already going
  // is listed too: a latecomer jumps in on the next word.
  function startFinding() {
    stopFinding();
    loadLobbies();
    S.findTimer = setInterval(() => { if (!document.hidden) loadLobbies(); }, 5000);
  }
  function stopFinding() { if (S.findTimer) { clearInterval(S.findTimer); S.findTimer = null; } }
  async function fetchLobbies() {
    const r = await fetch('/api/scuffle/lobbies', { headers: whoHeaders(), cache: 'no-store' });
    return (await r.json()).lobbies || [];
  }
  const settingsLine = l => `${l.rounds} rounds of ${l.seconds} seconds · ${l.adult ? 'Unfiltered words' : 'Family words'}`;
  async function loadLobbies() {
    let list;
    try { list = await fetchLobbies(); } catch { return; }
    const rows = $('lobbyRows');
    rows.replaceChildren();
    $('findEmpty').classList.toggle('hidden', list.length > 0);
    for (const l of list) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lb-row';
      if (l.status === 'full') b.setAttribute('aria-disabled', 'true');
      const main = document.createElement('span'); main.className = 'lb-row-main';
      const name = document.createElement('b'); name.textContent = `${l.adult ? '🔞 ' : ''}${l.host}'s lobby`;
      const sub = document.createElement('small');
      sub.textContent = l.round ? `Game started · round ${l.round.index} of ${l.round.total}` : settingsLine(l);
      main.append(name, sub);
      const count = document.createElement('span'); count.className = 'lb-count'; count.textContent = `${l.count}/${l.max}`;
      b.append(main, count);
      if (l.status === 'full') { const f = document.createElement('span'); f.className = 'lb-full'; f.textContent = 'FULL'; b.append(f); }
      b.addEventListener('click', () => openDetails(l));
      li.append(b);
      rows.append(li);
    }
  }
  function openDetails(l) {
    if (l.mine) return ArcadeLive.mySeat('scuffle', l.code).then(r => (r ? enterRoom(r) : openDetails({ ...l, mine: false })));
    S.details = l;
    $('detailsTitle').textContent = `${l.host}'s Shuffle Scuffle lobby`;
    $('dPlayers').textContent = `${l.players.length ? l.players.join(', ') : 'Nobody yet'} · ${l.count} of ${l.max}`;
    $('dHow').textContent = `${settingsLine(l)}. ` + (l.screen ? 'The letters are on the TV, and everyone plays on their own device.'
      : 'Each player on their own device, all racing on the same letters.');
    $('dStatus').textContent = l.status === 'full' ? 'Full' : l.round ? `Playing, round ${l.round.index} of ${l.round.total}` : 'Waiting for players';
    $('dLate').classList.toggle('hidden', !l.round);
    $('joinBtn').textContent = l.round ? 'Join game in progress?' : 'Join lobby';
    $('joinBtn').disabled = l.status === 'full';
    // A profile joins under its own name. A guest can type one, or keep the one they have.
    $('dGuest').classList.toggle('hidden', !!token());
    $('joinName').placeholder = myName() || 'e.g. Alex';
    $('detailsMsg').textContent = '';
    $('detailsView').classList.remove('hidden');
  }
  const closeDetails = () => $('detailsView').classList.add('hidden');
  async function joinLobby() {
    const l = S.details;
    if (!l) return;
    $('detailsMsg').textContent = '';
    try {
      if (window.ArcadeRemoval && !(await ArcadeRemoval.mayEnter())) return;   // waiting on the admin, or banned: the card says so
      const r = await api(`/api/scuffle/rooms/${l.code}/join`, { name: token() ? myName() : $('joinName').value || myName() }, whoHeaders());
      closeDetails(); enterRoom(r);
    } catch (e) { $('detailsMsg').textContent = e.message; }
  }
  // Opening scuffle.html?join=CODE (the TV's QR code, or the home page's list): that lobby's details.
  async function openFromLink(code) {
    const mine = await ArcadeLive.mySeat('scuffle', code);
    if (mine) return enterRoom(mine);
    try {
      const l = (await fetchLobbies()).find(x => x.code === code);
      if (l) return openDetails(l);
    } catch { /* falls through */ }
    S.mode = 'join';
    paintSetup();
    $('setupMsg').textContent = 'This game isn\'t available. Here are the ones that are.';
  }

  // ---- solo --------------------------------------------------------------------------------
  const soloApi = (path, body = {}) => api(`/api/scuffle/solo/${S.solo.gameId}${path}`, body);

  async function soloNext() {
    if (S.busy) return;
    S.busy = true;
    try { applySolo(await soloApi('/next')); } catch (e) { toast(e.message, 4000); }
    S.busy = false;
  }

  function applySolo(state) {
    S.solo = state;
    markDailyDone(state);
    S.skew = state.serverNow - Date.now();
    adultMode(state.dictionary === 'adult');
    if (state.phase === 'playing') {
      startRound(`solo:${state.gameId}:${state.index}`, state.round.letters);
      S.found = state.round.found;
      paintPlay();
      return;
    }
    if (state.phase === 'reveal' || state.phase === 'over') showSoloReveal(state);
  }

  // When the clock runs out, ask the server how the round ended.
  let endCheck = null;
  function soloTimeUp() {
    if (endCheck) return;
    endCheck = setTimeout(async () => {
      endCheck = null;
      try {
        const st = await api(`/api/scuffle/solo/${S.solo.gameId}`);
        if (st.phase === 'playing') {
          // The server's clock is still waiting (the page's release never got there), but this page's clock, which
          // waited for exactly as long as the chart was open, has run out: the round ends here.
          if (st.round && st.round.held && !help.isOpen) applySolo(await soloApi('/stop'));
          else soloTimeUp();
          return;
        }
        applySolo(st);
      } catch (e) { toast(e.message); }
    }, 1700);
  }

  function showSoloReveal(st) {
    const key = `solo:${st.gameId}:${st.index}`;
    if (S.shownReveal === key && !$('reveal').classList.contains('hidden')) return;
    S.shownReveal = key;
    Blip.musicPlaying(false);
    const mine = st.round.found.map(f => f.word);
    paintReveal({
      roundText: `Round ${st.index + 1} of ${st.totalRounds}`,
      word: st.reveal.word, full: st.reveal.full, words: st.reveal.words, mine, found: st.round.found,
      scoreText: `You scored ${st.round.score.toLocaleString('en-US')} this round, and ${st.total.toLocaleString('en-US')} so far.`
    });
    $('standingsPanel').classList.add('hidden');
    const over = st.phase === 'over';
    $('nextBtn').classList.toggle('hidden', over);
    $('nextBtn').textContent = st.index + 2 === st.totalRounds ? 'Last round' : 'Next round';
    $('waitNext').classList.add('hidden');
    show('reveal');
    if (over) showSoloOver(st);
    window.scrollTo({ top: 0 });
  }

  // The end of a game: the shared end window (end-window.js). The daily set saves by itself, under the
  // profile or the guest's name (on a TV, whoever is picked under "Who played?").
  function showSoloOver(st) {
    const daily = st.mode === 'daily';
    const id = st.gameId;
    ArcadeEnd.show({
      title: 'Nice scuffling!',
      score: st.total,
      detail: st.past.length ? 'Your best words: ' + st.past.slice().sort((a, b) => b.score - a.score).slice(0, 3).map(p => p.word).join(', ') : '',
      save: daily && !st.saved ? async who => {
        const r = await api(`/api/scuffle/solo/${id}/save`, who);
        st.saved = true;
        // Celebrations are real: the banner only says #1 when the board says so.
        if (r.dayRank === 1 && window.Fx) { Fx.banner(r.allRank === 1 ? 'BEST EVER!' : 'TOP OF TODAY!', 'You\'re in 1st place', { ms: 2200 }); Fx.burst({ count: 200, coins: 30 }); }
        return { rank: r.dayRank, where: 'for today', id: r.id };
      } : null,
      noSave: daily ? 'Your score is on today\'s board.' : 'Free play scores don\'t go on the board. Try the daily letters for that.',
      scores: dailyBoard(st.dictionary),
      // The daily letters are once a day, so only free play goes again.
      again: daily ? null : () => { S.mode = 'free'; go(); },
      setup: backToMenu
    });
    Blip.tune([[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.3]], { type: 'triangle', volume: 0.06 });
    if (window.Fx && st.total > 0) Fx.burst({ count: 120, coins: 12 });
  }

  // Today's and every day's daily board for one word list, for the end window.
  function dailyBoard(dict) {
    const list = dict === 'adult' ? 'adult' : 'kids';
    return {
      tabs: [{ id: 'day', label: 'Today' }, { id: 'all', label: 'Overall' }], tab: 'day',
      load: async scope => ArcadeEnd.boardRows((await api(`/api/scuffle/board?scope=${scope}&dictionary=${list}&limit=20`)).map(r => ({
        ...r, detail: [`${r.words} words`, r.bestWord || '', scope === 'all' ? niceDay(r.day) : ''].filter(Boolean).join(' · ')
      })))
    };
  }

  // ---- the daily board -------------------------------------------------------------------
  let scoreScope = 'day', scoreDict = null;
  async function openScores(scope = scoreScope, highlightId, dict = scoreDict || S.dict) {
    scoreScope = scope;
    scoreDict = dict === 'adult' ? 'adult' : 'kids';
    for (const b of $('scoreScope').children) b.setAttribute('aria-pressed', String(b.dataset.scope === scope));
    for (const b of $('scoreDict').children) b.setAttribute('aria-pressed', String(b.dataset.dict === scoreDict));
    $('scoreNote').textContent = scope === 'day'
      ? `Everyone gets the same ${LIST[scoreDict]} letters today. Only your first go counts, and new letters arrive at midnight.`
      : `The best ${LIST[scoreDict]} daily scores from every day so far. Before November 2026 there was one daily for both lists; those scores are on the board of the list they were played with.`;
    $('scores').classList.remove('hidden');
    const list = $('scoreList');
    list.innerHTML = '<li class="empty">Loading…</li>';
    try {
      const rows = await api(`/api/scuffle/board?scope=${scope}&dictionary=${scoreDict}&limit=20`);
      ArcadeKit.renderScores(list, rows.map(r => ({
        ...r,
        detail: [`${r.words} words`, r.bestWord || '', scope === 'all' ? niceDay(r.day) : '']
          .filter(Boolean).join(' · ')
      })), highlightId);
      if (!rows.length) list.firstChild.textContent = scope === 'day' ? 'Nobody has played today\'s letters yet. Be the first!' : 'No scores yet. Be the first!';
    } catch (e) {
      list.innerHTML = '<li class="empty"></li>';
      list.firstChild.textContent = e.message;
    }
  }
  const niceDay = d => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  // ---- rooms --------------------------------------------------------------------------------
  function enterRoom(r) {
    S.room = { code: r.code, playerId: r.playerId, token: r.token };
    S.solo = null;
    S.shownReveal = null;
    S.roundKey = null;   // (back in the round it was in a moment ago: the round is drawn again)
    try { sessionStorage.setItem('scuffle.room', JSON.stringify(S.room)); } catch { /* unavailable */ }
    show('lobby');
    connect();
  }

  function connect() {
    if (S.es) S.es.close();
    stopFinding();
    const { code, playerId, token: tk } = S.room;
    const q = `playerId=${encodeURIComponent(playerId)}&token=${encodeURIComponent(tk)}`;
    S.es = new EventSource(`/api/scuffle/rooms/${code}/events?${q}`);
    S.fresh = true;
    S.es.addEventListener('state', e => { S.skippedLink = ''; applySnap(JSON.parse(e.data)); });
    // The card saying who removed them and why comes from removal.js.
    S.es.addEventListener('removed', () => {
      leaveRoom();
      show('setup');
      paintSetup();
      if (window.ArcadeRemoval) ArcadeRemoval.out(); else toast('The host removed you from the lobby.');
    });
    // The host switched to the unfiltered word list, and this device isn't signed in as an adult.
    S.es.addEventListener('moved', () => {
      leaveRoom();
      show('setup');
      paintSetup();
      toast('The host switched the game mode to adult, you have been removed.', 8000);
    });
    // The same person opened the game on another device (or in another tab), so this one is out of it.
    const moved = () => { ArcadeEnd.clear(); leaveRoom(); Blip.musicPlaying(false); show('setup'); paintSetup(); ArcadeLive.elsewhere('scuffle', code, enterRoom); };
    S.es.addEventListener('taken', moved);
    // Left with Back in another tab: the seat waits for them.
    S.es.addEventListener('left', () => { ArcadeEnd.clear(); leaveRoom(); Blip.musicPlaying(false); show('setup'); paintSetup(); });
    // The game is gone (or this seat is): back to the setup screen. Anything else is the arcade being
    // away for a moment, and the live updates start again, by the browser or by live.js.
    const es = S.es;
    const again = () => ArcadeLive.retry(es, () => S.es === es, connect);
    es.onerror = () => {
      fetch(`/api/scuffle/rooms/${code}?${q}`).then(async r => {
        if (await ArcadeLive.wasMoved(r)) { if (S.es === es) moved(); } else if (r.status === 404 || r.status === 403) { leaveRoom(); show('setup'); paintSetup(); tellGone(r.status); reopenLink(); } else again();
      }).catch(again);
    };
  }

  // A device that was asleep when the host removed its player never got the message: the seat is just gone (403).
  // The card says so then. The game has only ended when there's no removal to tell about.
  function tellGone(status) {
    const ended = () => { if (!S.room) toast('That game has ended.'); };   // (not once they've joined another lobby)
    if (status === 403 && window.ArcadeRemoval) ArcadeRemoval.out().then(told => { if (!told) ended(); }, ended); else ended();
  }

  // (Start-up skipped the link's card for this saved seat. The seat turned out to be gone, so the link gets its turn.)
  function reopenLink() {
    const code = S.skippedLink;
    S.skippedLink = '';
    if (code) openFromLink(code);
  }

  function leaveRoom() {
    if (S.es) { S.es.close(); S.es = null; }
    S.room = null;
    S.snap = null;
    try { sessionStorage.removeItem('scuffle.room'); } catch { /* unavailable */ }
  }

  async function roomPost(path, body = {}) {
    const { code, playerId, token: tk } = S.room;
    return api(`/api/scuffle/rooms/${code}/${path}`, { playerId, token: tk, ...body });
  }

  function applySnap(snap) {
    // A new round on the TV counts as a game being played (adults' night keeps going).
    if (TV && snap.phase === 'playing' && (!S.snap || S.snap.index !== snap.index || S.snap.phase !== 'playing')) ArcadeTV.played();
    S.snap = snap;
    S.skew = snap.serverNow - Date.now();
    // Something the room wants everyone still in it to read once (who was moved out, and why).
    // Someone who has only just come in doesn't need news from before they arrived.
    if (snap.notice && snap.notice.id !== S.noticeId) { S.noticeId = snap.notice.id; if (!S.fresh) toast(snap.notice.text, 7000); }
    S.fresh = false;
    adultMode(snap.settings.dictionary === 'adult');
    document.body.classList.toggle('tv-screen', !!snap.isScreen);
    if (snap.phase === 'lobby') { Blip.musicPlaying(false); return renderLobby(snap); }
    if (!snap.screen) ArcadeLive.hostNews(snap.code, { name: snap.hostName, you: snap.host, lost: snap.lostHost });
    if (snap.phase === 'playing') {
      startRound(`room:${snap.code}:${snap.index}:${snap.endsAt}`, snap.round.letters);
      S.found = snap.mine ? snap.mine.found : [];
      if (snap.round.firstFull && S.shownFirst !== S.roundKey) {
        S.shownFirst = S.roundKey;
        const me = snap.players.find(p => p.id === snap.you);
        if (snap.isScreen) news(`⚡ ${snap.round.firstFull} found the full word first!`);
        else if (!me || me.name !== snap.round.firstFull) {
          news(`⚡ ${snap.round.firstFull} found the full word first! You can still find it too.`);
          Blip.tone([880, 660], 0.15, { type: 'triangle', volume: 0.05 });
        }
      }
      paintPlay();
      return;
    }
    renderRoomReveal(snap);
  }

  function renderLobby(snap) {
    show('lobby');
    $('lobbyTitle').textContent = snap.screen ? 'Shuffle Scuffle on the TV' : snap.host ? 'Your Shuffle Scuffle lobby' : `${snap.hostName}'s Shuffle Scuffle lobby`;
    // The QR code is for the TV, where phones scan to join. A lobby made on a device
    // is joined from List Hosted Games.
    $('tvJoin').classList.toggle('hidden', !snap.screen);
    if (!snap.screen) ArcadeQR.lobbyButton($('lobbySettings'), 'scuffle.html', snap.code);
    if (snap.screen && $('joinQr').dataset.code !== snap.code) { $('joinQr').dataset.code = snap.code; ArcadeQR.forGame($('joinQr'), 'scuffle.html', snap.code); }
    const s = snap.settings;
    $('lobbySettings').textContent = `${s.rounds} rounds of ${s.seconds} seconds, ${s.dictionary === 'adult' ? 'unfiltered words' : 'family words'}.`;
    $('lobbyHow').textContent = snap.isScreen
      ? 'Scan the code to join. Everyone races on the same letters, and the letters, the clock and the scores are here on the TV.'
      : '';
    $('lobbyCount').textContent = `(${snap.players.length} of ${snap.maxPlayers})`;
    const list = $('lobbyPlayers');
    list.innerHTML = '';
    for (const p of snap.players) {
      const li = document.createElement('li');
      li.className = p.online ? '' : 'offline';
      li.textContent = p.name;
      if (p.id === snap.you) li.insertAdjacentHTML('beforeend', '<span class="tag">you</span>');
      if (p.name === snap.hostName && !snap.screen) li.insertAdjacentHTML('beforeend', '<span class="tag">host</span>');
      if (p.mutedChat) li.insertAdjacentHTML('beforeend', '<span class="tag">🔇</span>');
      // The host can mute someone's chat, or take them out of the lobby. removal.js asks why first.
      if (snap.host && !snap.screen && p.id !== snap.you) {
        const acts = LobbyUI.actions();
        for (const [label, act] of [[p.mutedChat ? 'Unmute' : 'Mute', () => roomPost('mute', { seat: p.id, on: !p.mutedChat }).catch(e => toast(e.message))],
          ['Remove Player', () => ArcadeRemoval.ask({ game: 'scuffle', ...S.room, seat: p.id, name: p.name })]]) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'lb-mute' + (label === 'Remove Player' ? ' arm-remove' : '');   // (arm-remove: hidden for a kid's or a teen's device, removal.js)
          b.textContent = label;
          b.onclick = act;
          acts.appendChild(b);
        }
        li.appendChild(acts);
      }
      list.appendChild(li);
    }
    if (!snap.players.length) list.innerHTML = '<li class="offline">Nobody yet. Scan the code to join.</li>';
    $('startBtn').classList.toggle('hidden', !snap.host);
    $('startBtn').disabled = !snap.players.length;
    $('startBtn').toggleAttribute('data-tv-start', !!snap.players.length);
    $('waitHost').classList.toggle('hidden', snap.host && !!snap.players.length);
    $('waitHost').textContent = snap.host ? 'Waiting for someone to join…' : snap.screen ? 'Waiting for the TV to start the game…' : 'Waiting for the host to start…';
    // The chat is on everyone's own device, not on the TV.
    $('chatPart').classList.toggle('hidden', !!snap.isScreen);
    if (!snap.isScreen) S.lobbyChat.render(snap.chat, { muted: snap.muted });
  }

  function renderRoomReveal(snap) {
    const rv = snap.reveal;
    if (!rv) return;
    const key = `room:${snap.code}:${snap.index}:${snap.phase}`;
    const me = rv.players.find(p => p.id === snap.you);
    const mine = me ? me.words : [];
    paintReveal({
      roundText: `Round ${snap.index + 1} of ${snap.totalRounds}`,
      word: rv.word, full: rv.full, words: rv.words, mine,
      found: mine.map(w => ({ word: w })),
      first: rv.firstFull ? `${rv.firstFull.name} found it first and got ${S.config ? S.config.firstBonus : 50} extra points.` : 'Nobody found the full word this round.',
      scoreText: me ? `You scored ${me.roundScore.toLocaleString('en-US')} this round.` : ''
    });
    // The TV didn't play: it shows every word in the letters instead of "yours".
    if (snap.isScreen) {
      $('revealFound').closest('.panel').querySelector('h2').textContent = 'Every word in these letters';
      $('revealFound').innerHTML = '';
      $('missedTitle').textContent = '';
    } else $('revealFound').closest('.panel').querySelector('h2').textContent = 'Words you found';
    const over = snap.phase === 'over';
    $('standingsPanel').classList.remove('hidden');
    $('standingsTitle').textContent = over ? 'Final scores' : 'Scores so far';
    const ol = $('standings');
    ol.innerHTML = '';
    for (const p of snap.players.slice().sort((a, b) => b.score - a.score)) {
      const li = document.createElement('li');
      li.innerHTML = '<span></span><small></small><b></b>';
      li.firstChild.textContent = p.name + (p.id === snap.you ? ' (you)' : '');
      if (!p.online && p.id !== snap.you) li.firstChild.append(ArcadeLive.away());
      li.children[1].textContent = `+${p.roundScore.toLocaleString('en-US')} this round`;
      li.lastChild.textContent = p.score.toLocaleString('en-US');
      ol.appendChild(li);
    }
    $('nextBtn').classList.toggle('hidden', over || !snap.host);
    $('nextBtn').textContent = snap.index + 2 === snap.totalRounds ? 'Last round' : 'Next round';
    $('waitNext').classList.toggle('hidden', over || snap.host);
    // (The hosting can change hands while the results are up.)
    const again = async () => { try { await roomPost('start'); } catch (e) { toast(e.message); } };
    if (over) ArcadeEnd.setAgain(snap.host ? again : null);
    if (S.shownReveal !== key) {
      S.shownReveal = key;
      Blip.musicPlaying(false);
      if (over && top1(snap) === snap.you && window.Fx) { Fx.banner('YOU WIN!', 'Top of the room', { ms: 2200 }); Fx.burst({ count: 200, coins: 30 }); }
      show('reveal');
      window.scrollTo({ top: 0 });
      if (over) {
        const order = snap.players.slice().sort((a, b) => b.score - a.score);
        const top = order[0];
        const me = snap.players.find(x => x.id === snap.you);
        ArcadeEnd.show({
          title: top ? `${top.name} wins the scuffle! 🏆` : 'Game over',
          score: me ? me.score : top ? top.score : null,
          detail: order.map(x => `${x.id === snap.you ? 'You' : x.name} ${x.score.toLocaleString('en-US')}`).join(' · '),
          scores: dailyBoard(snap.settings ? snap.settings.dictionary : S.dict),
          // Only the host starts the next game; everyone else waits for it.
          again: snap.host ? again : null,
          setup: backToMenu
        });
      }
    }
  }
  const top1 = snap => { const t = snap.players.slice().sort((a, b) => b.score - a.score); return t.length > 1 && t[0].score > t[1].score ? t[0].id : null; };

  // ---- a round: the tiles ------------------------------------------------------------------
  function startRound(key, letters) {
    if (S.roundKey === key) return;
    // A new round: the last game's results go.
    ArcadeEnd.clear();
    S.roundKey = key;
    S.letters = letters;
    S.order = [...letters].map((_, i) => i);
    S.guess = [];
    S.found = [];
    $('news').textContent = '';
    show('play');
    window.scrollTo({ top: 0 });
    Blip.musicPlaying(true);
    lastSec = null;
  }

  function paintPlay() {
    const tiles = $('tiles');
    tiles.innerHTML = '';
    for (const i of S.order) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sc-tile' + (S.guess.includes(i) ? ' used' : '');
      b.textContent = S.letters[i];
      b.setAttribute('aria-label', `Letter ${S.letters[i]}`);
      b.onclick = () => tap(i);
      // The TV showing a room only shows the letters.
      if (onScreen()) { b.disabled = true; b.tabIndex = -1; }
      tiles.appendChild(b);
    }
    const guess = $('guess');
    guess.innerHTML = '';
    for (let k = 0; k < S.letters.length; k++) {
      const s = document.createElement('div');
      const i = S.guess[k];
      s.className = 'sc-slot' + (i !== undefined ? ' on' : '');
      s.textContent = i !== undefined ? S.letters[i] : '';
      guess.appendChild(s);
    }
    const list = $('found');
    // Where the two boxes that slide on a sideways phone were left, to put them back after drawing them again.
    // A slide to a new word that's still on its way counts as already there.
    // A new round starts both at the top.
    if (seen.key !== S.roundKey) slide.to = null;
    const slidTo = seen.key !== S.roundKey ? [0, 0] : [slide.to !== null ? slide.to : list.scrollTop, $('strip').scrollTop];
    list.innerHTML = '';
    const sorted = S.found.slice().sort((a, b) => b.word.length - a.word.length || a.word.localeCompare(b.word));
    // A word found since the last time this round was drawn (never on the round's first drawing).
    const known = seen.key === S.roundKey ? seen.words : null;
    let fresh = null;
    for (const f of sorted) {
      const li = document.createElement('li');
      li.className = f.word.length === S.letters.length ? 'full' : '';
      li.textContent = f.word;
      if (f.points) li.insertAdjacentHTML('beforeend', `<small>+${f.points}</small>`);
      list.appendChild(li);
      if (known && !known.has(f.word)) fresh = li;
    }
    seen.key = S.roundKey;
    seen.words = new Set(S.found.map(f => f.word));
    if (!sorted.length) list.innerHTML = '<li class="empty">Words you find show up here.</li>';
    const gotFull = S.found.some(f => f.word.length === S.letters.length);
    const count = S.room ? S.snap.round.wordCount : S.solo.round.wordCount;
    $('goal').innerHTML = onScreen()
      ? `There are <b>${count}</b> words of 3 or more letters hiding in here, and the full word uses all <b>${S.letters.length}</b> letters. Find them on your own devices!`
      : `There are <b>${count}</b> words of 3 or more letters hiding in here. You've found <b>${S.found.length}</b>. ` +
      (gotFull ? '<span class="got">★ You found the full word!</span>' : `The full word uses all <b>${S.letters.length}</b> letters.`);
    if (S.room) {
      const s = S.snap;
      $('roundLabel').textContent = `${s.index + 1}/${s.totalRounds}`;
      const me = s.players.find(p => p.id === s.you);
      $('scoreLabel').textContent = me ? me.score.toLocaleString('en-US') : '0';
      const strip = $('strip');
      strip.classList.remove('hidden');
      strip.innerHTML = '';
      for (const p of s.players.slice().sort((a, b) => b.score - a.score)) {
        const li = document.createElement('li');
        li.className = [p.id === s.you ? 'me' : '', p.gotFull ? 'star' : '', p.done ? 'done' : ''].join(' ').trim();
        li.innerHTML = '<span></span><b></b>';
        li.firstChild.textContent = `${p.name} (${p.count})`;
        if (!p.online && p.id !== s.you) li.firstChild.append(ArcadeLive.away());
        li.lastChild.textContent = p.score.toLocaleString('en-US');
        li.title = `${p.name} has found ${p.count} word${p.count === 1 ? '' : 's'}${p.gotFull ? ', including the full word' : ''}.`;
        strip.appendChild(li);
      }
      $('doneBtn').disabled = !!(s.mine && s.mine.done);
      $('doneBtn').textContent = s.isScreen ? 'End this round now' : s.mine && s.mine.done ? 'Waiting for the others to finish…' : 'I\'m done with this round';
    } else {
      $('strip').classList.add('hidden');
      $('roundLabel').textContent = `${S.solo.index + 1}/${S.solo.totalRounds}`;
      $('scoreLabel').textContent = (S.solo.total + S.solo.round.score).toLocaleString('en-US');
      $('doneBtn').disabled = false;
      $('doneBtn').textContent = 'End this round now';
    }
    fitSlides(fresh, slidTo);
    tick();
  }

  // ---- a phone turned sideways: the two boxes that slide ---------------------------------------
  // Beside the letters, the words found and a room's scores each slide inside a box of their own (scuffle.css). A
  // box holding more than it shows has to look it, so its bottom edge is set partway down a row, never between
  // two rows, and an edge with more beyond it fades (.more-t and .more-b). The words found are sorted longest
  // first, so a new short word lands out of sight: the box slides to a new word once, when it's found. Any other
  // drawing leaves both boxes where a finger left them.
  const seen = { key: null, words: new Set() };
  // Where the words found are sliding to, while they slide (null otherwise). Drawing the round again in the
  // middle of a slide finishes it; a finger on the box takes over.
  const slide = { to: null, timer: 0 };
  const CUT = 0.7;   // how much of the cut row shows
  function rowsOf(box) {
    const top = box.getBoundingClientRect().top - box.scrollTop;
    const rows = [];
    // In the order they're on the screen (your own score is moved to the front there, not in the page).
    const cells = [...box.children].map(li => li.getBoundingClientRect()).filter(r => r.height).sort((a, b) => a.top - b.top);
    for (const r of cells) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(last.top - (r.top - top)) < 2) last.h = Math.max(last.h, r.height);
      else rows.push({ top: r.top - top, h: r.height });
    }
    return rows;
  }
  // The tallest a box can be within `room` with its edge partway down a row; null when every row fits whole.
  function cutHeight(rows, room) {
    if (!rows.length || rows[rows.length - 1].top + rows[rows.length - 1].h <= room + 0.5) return null;
    let j = Math.min(1, rows.length - 1);
    for (let i = 1; i < rows.length; i++) if (rows[i].top + rows[i].h * CUT <= room) j = i;
    return Math.round(rows[j].top + rows[j].h * CUT);
  }
  function markEdges(box) {
    const max = box.scrollHeight - box.clientHeight;
    box.classList.toggle('more-t', max > 1 && box.scrollTop > 1);
    box.classList.toggle('more-b', max > 1 && box.scrollTop < max - 1);
  }
  // `at` is where each box was before the round was drawn again (the words found, then the scores); without it
  // they stay where they are.
  function fitSlides(fresh, at) {
    const found = $('found'), strip = $('strip'), side = found.parentNode;
    // Only where the boxes slide (a phone turned sideways). Anywhere else the page is as it was.
    if (getComputedStyle(found).overflowY === 'visible' || $('play').classList.contains('hidden')) {
      found.style.maxHeight = strip.style.maxHeight = '';
      for (const box of [found, strip]) box.classList.remove('more-t', 'more-b');
      return;
    }
    at = at || [slide.to !== null ? slide.to : found.scrollTop, strip.scrollTop];
    // The room for the two boxes is worked out from the column, not by letting them go to see how tall they'd
    // be: a box let go for a moment loses its place.
    const css = getComputedStyle(side), gap = parseFloat(css.rowGap) || 0;
    const shown = [...side.children].filter(el => el.offsetHeight);
    let room = side.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom) - gap * (shown.length - 1);
    for (const el of shown) if (el !== found && el !== strip) room -= el.offsetHeight;
    const words = rowsOf(found);
    if (shown.includes(strip)) {
      // The words found keep two rows and the cut one when there's room for that beside one row of scores and
      // its cut one, and one row and the cut one when there isn't. The scores get the rest.
      const h = words.length ? words[0].h : 27, pitch = h + (parseFloat(getComputedStyle(found).rowGap) || 0);
      const scores = rowsOf(strip);
      const least = scores.length > 1 ? scores[1].top + scores[1].h * CUT : 0;
      const keep = room - (2 * pitch + h * CUT) >= least ? 2 * pitch + h * CUT : pitch + h * CUT;
      const tall = cutHeight(scores, room - keep);
      strip.style.maxHeight = tall === null ? '' : `${tall}px`;
      room -= tall === null ? (scores.length ? scores[scores.length - 1].top + scores[scores.length - 1].h : 0) : tall;
    } else strip.style.maxHeight = '';
    const tall = cutHeight(words, room);
    found.style.maxHeight = tall === null ? '' : `${tall}px`;
    found.scrollTop = at[0];
    strip.scrollTop = at[1];
    // Slide to a word that was just found, when it isn't whole inside the box. The box moves by whole rows, so
    // its bottom edge is still partway down one.
    if (fresh && words.length > 1 && found.scrollHeight > found.clientHeight + 1) {
      const r = fresh.getBoundingClientRect(), b = found.getBoundingClientRect();
      const pitch = words[1].top - words[0].top;
      const row = Math.round((r.top - b.top + found.scrollTop - words[0].top) / pitch);
      const whole = Math.max(1, Math.floor((found.clientHeight + pitch - words[0].h) / pitch));   // rows that fit whole
      const below = found.scrollTop < found.scrollHeight - found.clientHeight - 1;
      let to = null;
      if (r.top < b.top - 0.5) to = row * pitch;
      else if (r.bottom > b.bottom - (below ? 8 : -0.5)) to = (row - whole + 1) * pitch;   // under the fade counts as out of sight
      if (to !== null) {
        to = Math.max(0, Math.min(to, found.scrollHeight - found.clientHeight));
        const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
        slide.to = to;
        clearTimeout(slide.timer);
        slide.timer = setTimeout(() => { slide.to = null; }, 800);
        found.scrollTo({ top: to, behavior: calm ? 'auto' : 'smooth' });
      }
    }
    markEdges(found);
    markEdges(strip);
  }
  for (const id of ['found', 'strip']) $(id).addEventListener('scroll', () => markEdges($(id)), { passive: true });
  // A finger (or a wheel) on the words found takes over from a slide that's on its way.
  for (const ev of ['touchstart', 'pointerdown', 'wheel']) $('found').addEventListener(ev, () => { slide.to = null; }, { passive: true });
  // When the screen turns or changes size, the boxes are fitted once the column beside the letters has its new
  // size. The window's own resize comes first, before the top bar has said how tall the screen is now
  // (--app-h), so fitting there measured the old screen. Fitting changes only the two boxes, never the column,
  // the count line or the round's button, so this can't set itself off.
  const refit = () => { if (!$('play').classList.contains('hidden')) fitSlides(null); };
  if (window.ResizeObserver) {
    const watch = new ResizeObserver(refit);
    for (const el of [$('found').parentNode, $('goal'), $('doneBtn')]) watch.observe(el);
  }
  addEventListener('resize', () => requestAnimationFrame(refit));

  function tap(i) {
    if (!playing() || S.guess.includes(i) || S.busy) return;
    Blip.unlock();
    S.guess.push(i);
    Blip.tone(520 + S.guess.length * 60, 0.04, { type: 'triangle', volume: 0.04 });
    paintPlay();
  }
  function typeLetter(ch) {
    const i = S.order.find(k => S.letters[k] === ch && !S.guess.includes(k));
    if (i === undefined) { nudge(); return; }
    tap(i);
  }
  function back() { if (S.guess.length) { S.guess.pop(); paintPlay(); } }
  function clear() { if (S.guess.length) { S.guess = []; paintPlay(); } }
  function shuffle() {
    if (!playing()) return;
    for (let i = S.order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [S.order[i], S.order[j]] = [S.order[j], S.order[i]];
    }
    Blip.tone([300, 600], 0.1, { type: 'sine', volume: 0.04 });
    paintPlay();
  }
  function nudge() {
    const g = $('guess');
    g.classList.remove('bad');
    void g.offsetWidth;
    g.classList.add('bad');
  }

  const REASONS = {
    short: 'Words need at least 3 letters.',
    letters: 'That uses a letter that isn\'t here (or one too many times).',
    again: 'You already found that one.',
    unknown: 'That one isn\'t in the word list.'
  };

  async function enter() {
    if (!playing() || S.busy) return;
    const word = S.guess.map(i => S.letters[i]).join('');
    if (word.length < 3) { toast(REASONS.short); nudge(); return; }
    S.busy = true;
    try {
      let verdict;
      if (S.room) verdict = await roomPost('word', { word });
      else {
        const r = await api(`/api/scuffle/solo/${S.solo.gameId}/word`, { word });
        verdict = r;
        S.solo = r.state;
      }
      S.busy = false;
      if (verdict.ok) {
        S.found = S.found.filter(f => f.word !== verdict.word).concat([{ word: verdict.word, points: verdict.points }]);
        S.guess = [];
        const g = $('guess');
        g.classList.add('good');
        setTimeout(() => g.classList.remove('good'), 300);
        if (window.Fx) Fx.flyTo(`+${verdict.points}`, g, $('scoreLabel'), { tone: verdict.full ? 'gold' : 'teal' });
        if (verdict.full) {
          Blip.tune([[523, 0.08], [659, 0.08], [784, 0.08], [1047, 0.2]], { type: 'triangle', volume: 0.07 });
          if (window.Fx) {
            Fx.banner(verdict.first ? 'FIRST!' : 'FULL WORD!', verdict.first ? `${verdict.word} · +${verdict.points} with the bonus` : `${verdict.word} · +${verdict.points}`, { ms: 1800 });
            Fx.burst({ count: 160, coins: 20 });
          }
        } else {
          Blip.tune([[660, 0.06], [880, 0.1]], { type: 'triangle', volume: 0.05 });
        }
      } else {
        toast(REASONS[verdict.reason] || 'That one doesn\'t count.');
        Blip.tone([220, 140], 0.18, { type: 'sawtooth', volume: 0.04 });
        nudge();
        if (verdict.reason === 'again') S.guess = [];
      }
      if (!S.room) applySolo(S.solo); else paintPlay();
    } catch (e) {
      S.busy = false;
      toast(e.message);
      if (!S.room && S.solo) soloTimeUp();
    }
  }

  async function doneEarly() {
    if (!playing()) return;
    if (S.room) { try { await roomPost(onScreen() ? 'next' : 'done'); } catch (e) { toast(e.message); } return; }
    if (!(await ArcadeBack.ask('End this round now? Any words you haven\'t found yet will be shown.', { yes: 'End the round', no: 'Keep playing' }))) return;
    try { applySolo(await api(`/api/scuffle/solo/${S.solo.gameId}/stop`, {})); } catch (e) { toast(e.message); }
  }

  // ---- the clock ---------------------------------------------------------------------------
  let lastSec = null;
  // How to play or the Points chart over a game on your own: the round's clock waits (the server's too, so the
  // time they were open is added back) and carries on from where it was. A lobby's clock keeps going for the others.
  let holding = false, heldTick = 0;
  function holdSolo(on) {
    const id = S.solo.gameId;
    soloApi('/hold', { on }).then(st => {
      if (on || !S.solo || S.solo.gameId !== id || !st.round || st.index !== S.solo.index) return;
      S.solo.round.endsAt = st.round.endsAt;
      S.skew = st.serverNow - Date.now();
    }).catch(() => { /* the next word ends the server's wait, and so does the round running out here (soloTimeUp) */ });
  }
  // While it waits, the letters, the word being made and the words found are hidden: the wait isn't thinking time.
  const veil = () => Tutorial.veil([$('guess'), $('tiles'), $('found')], Tutorial.open && !S.room && !!S.solo && playing());
  Tutorial.watch(() => veil());
  function tick() {
    veil();
    if (!playing()) { holding = false; return; }
    const hold = !S.room && help.isOpen;
    if (hold !== holding) { holding = hold; heldTick = Date.now(); holdSolo(hold); }
    if (holding) { const t = Date.now(); S.solo.round.endsAt += t - heldTick; heldTick = t; return; }
    const endsAt = S.room ? S.snap.endsAt : S.solo.round.endsAt;
    const left = Math.max(0, endsAt - now());
    const sec = Math.ceil(left / 1000);
    $('clock').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    $('clock').parentElement.classList.toggle('low', sec <= 10);
    if (sec !== lastSec && sec <= 5 && sec > 0) Blip.tone(sec <= 2 ? 1320 : 990, 0.04, { type: 'square', volume: 0.04 });
    lastSec = sec;
    if (left <= 0 && !S.room) soloTimeUp();
  }
  setInterval(tick, 200);

  // ---- end of a round --------------------------------------------------------------------
  function chips(box, words, cls = () => '', points = {}) {
    box.innerHTML = '';
    for (const w of words) {
      const li = document.createElement('li');
      li.className = cls(w);
      li.textContent = w;
      if (points[w]) li.insertAdjacentHTML('beforeend', `<small>+${points[w]}</small>`);
      box.appendChild(li);
    }
  }

  function paintReveal({ roundText, word, full, words, mine, found, first = '', scoreText }) {
    $('revealRound').textContent = roundText;
    $('revealFull').textContent = word;
    // Other words that use every letter counted as the full word too.
    const others = full.filter(w => w !== word);
    $('revealFirst').textContent = [others.length ? `${others.join(', ')} used every letter too, so ${others.length === 1 ? 'it' : 'they'} counted as the full word.` : '', first].filter(Boolean).join(' ');
    $('revealScore').textContent = scoreText;
    const length = full[0].length;
    const points = Object.fromEntries(found.filter(f => f.points).map(f => [f.word, f.points]));
    const have = new Set(mine);
    const sortW = list => list.slice().sort((a, b) => b.length - a.length || a.localeCompare(b));
    chips($('revealFound'), sortW(mine), w => (w.length === length ? 'full' : ''), points);
    if (!mine.length) $('revealFound').innerHTML = '<li class="empty">None this time. Next round!</li>';
    const missed = sortW(words.filter(w => !have.has(w)));
    chips($('revealMissed'), missed, w => (w.length === length ? 'full' : ''));
    $('missedTitle').textContent = missed.length ? `Words you missed (${missed.length})` : 'You found every word! 🎉';
  }

  function news(text) {
    $('news').textContent = text;
    clearTimeout(news.t);
    news.t = setTimeout(() => { $('news').textContent = ''; }, 5000);
  }

  // Someone signed in keeps their seat in a game that's going when they leave it: it's in Continue on the home page.
  const keeps = () => !!(S.room && S.snap && !S.snap.isScreen && ['playing', 'reveal'].includes(S.snap.phase) && typeof ArcadeProfile !== 'undefined' && ArcadeProfile.token());
  // A guest's seat can't be kept: leaving gives it up, so Back asks first.
  const losesSeat = () => !!(S.room && S.snap && !S.snap.isScreen && ['playing', 'reveal'].includes(S.snap.phase) && !keeps());
  function backToMenu() {
    ArcadeEnd.clear();
    if (S.room) { if (keeps()) ArcadeLive.saved(); roomPost('leave').catch(() => {}); leaveRoom(); }
    S.solo = null;
    S.roundKey = null;
    Blip.musicPlaying(false);
    show('setup');
    paintSetup();
    refreshStatus();
  }

  // Back: from a round, the scores between rounds or a room's lobby to the
  // menu (asking first when a guest's seat would be lost), and from there to the arcade.
  const busy = () => !$('play').classList.contains('hidden') || (!$('reveal').classList.contains('hidden') && !ArcadeEnd.has);
  ArcadeBack.losing(() => !S.room && busy());
  ArcadeBack.setup({
    atMenu: () => !$('setup').classList.contains('hidden'),
    back: backToMenu,
    busy,
    asks: losesSeat,
    close: () => { const up = !$('scores').classList.contains('hidden'); $('scores').classList.add('hidden'); return up; }
  });

  // For the TV's screen saver (tv-idle.js): the letters have their clock, and what's shown between two rounds waits for Next.
  TvIdle.waits(() => (!$('reveal').classList.contains('hidden') && !ArcadeEnd.has ? `${((S.room ? S.snap : S.solo) || {}).index}` : null));

  // ---- how to play --------------------------------------------------------------------------
  const help = Tutorial.create('scuffle', [
    {
      emoji: '🔀', title: 'Find the hidden word',
      html: `<p>Every round you get 6 or 7 letters, all mixed up. They spell a word when they're put back in the right order. That's the <b>full word</b>, and finding it is the big prize.</p>
        <p>While you hunt for it, every smaller word you can make from the letters (3 letters or more) scores too. Each letter can only be used as many times as it shows up.</p>`
    },
    {
      emoji: '👆', title: 'Spelling a word',
      html: `<p>Tap the letters in order to spell a word, then tap <b>Enter</b>. <b>Shuffle</b> mixes them up again, which often helps you see a new word.</p>
        <table><tr><td>⌨️ Keyboard</td><td>Type the word and press <b>Enter</b>. <b>Backspace</b> takes a letter back, <b>Esc</b> clears them all and <b>Space</b> shuffles.</td></tr></table>`
    },
    {
      emoji: '⏱️', title: 'Rounds and the clock',
      html: `<p>When the clock runs out, you see the full word and every word you missed. The next round has new letters.</p>
        <p>Done early? Tap the button under your words. When you're playing with others, the round ends early once everyone is done.</p>`
    }
  ]);

  // ---- wiring -------------------------------------------------------------------------------
  for (const b of $('modeSeg').querySelectorAll('[data-mode]')) {
    b.onclick = () => {
      // A daily you've already played only says why it's faded.
      if (b.dataset.mode === 'daily' && dailyDone(S.dict)) {
        b.classList.add('tip-on');
        clearTimeout(b.tipTimer);
        b.tipTimer = setTimeout(() => b.classList.remove('tip-on'), 2800);
        return;
      }
      S.mode = b.dataset.mode; store('scuffle.mode', S.mode); paintSetup();
    };
  }
  for (const b of $('scoreDict').children) b.onclick = () => openScores(scoreScope, undefined, b.dataset.dict);
  for (const b of $('dictSeg').children) b.onclick = () => pickDict(b.dataset.v);
  $('goBtn').onclick = go;
  // A phone turned sideways: the choices in two columns and the start button at the bottom of the screen (setup-steps.js).
  SetupSteps.create($('setup'), { start: $('goBtn'), msg: $('setupMsg'), phone: false, single: true });
  $('joinBtn').onclick = joinLobby;
  $('joinName').onkeydown = e => { if (e.key === 'Enter') joinLobby(); };
  $('detailsClose').onclick = closeDetails;
  $('detailsView').addEventListener('click', e => { if (e.target === $('detailsView')) closeDetails(); });
  $('startBtn').onclick = async () => { if (window.ArcadeStats) ArcadeStats.play(); try { await roomPost('start'); } catch (e) { toast(e.message); } };
  $('lobbyLeave').onclick = backToMenu;
  S.lobbyChat = LobbyUI.chat($('lobbyChat'), { send: text => roomPost('chat', { text }), lobby: true, turns: false });
  $('menuBtn').onclick = backToMenu;
  $('tiles').addEventListener('contextmenu', e => e.preventDefault());
  $('shuffleBtn').onclick = shuffle;
  $('clearBtn').onclick = clear;
  $('backBtn').onclick = back;
  $('enterBtn').onclick = enter;
  $('doneBtn').onclick = doneEarly;
  $('nextBtn').onclick = async () => {
    if (S.room) { try { await roomPost('next'); } catch (e) { toast(e.message); } } else soloNext();
  };
  $('scoresBtn').onclick = () => openScores('day', undefined, S.solo ? S.solo.dictionary : S.dict);
  $('scoresClose').onclick = () => $('scores').classList.add('hidden');
  $('scores').addEventListener('click', e => { if (e.target === $('scores')) $('scores').classList.add('hidden'); });
  for (const b of $('scoreScope').children) b.onclick = () => openScores(b.dataset.scope);
  $('helpBtn').onclick = () => help.open();
  window.addEventListener('keydown', e => {
    if ((e.target.closest && e.target.closest('input, textarea, select')) || help.isOpen) return;
    if (!$('scores').classList.contains('hidden')) { if (e.key === 'Escape') $('scores').classList.add('hidden'); return; }
    if (!playing() || onScreen()) return;
    const k = e.key;
    if (/^[a-zA-Z]$/.test(k) && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); typeLetter(k.toUpperCase()); return; }
    // On a TV, OK (Enter) presses whatever the highlight is on: a tile, or the Enter key on the screen.
    if (k === 'Enter' && TV && e.target.closest && e.target.closest('button, a')) return;
    if (k === 'Enter') { e.preventDefault(); enter(); return; }
    if (k === 'Backspace') { e.preventDefault(); back(); return; }
    if (k === 'Escape') { e.preventDefault(); clear(); return; }
    if (k === ' ') { e.preventDefault(); shuffle(); }
  });
  Blip.muteButton($('muteBtn'));
  Blip.musicButton($('musicBtn'));
  Blip.music('scuffle');

  // ---- start ---------------------------------------------------------------------------------
  if (TV) {
    // Adults' night ended (Back to family, or it ran out): family words at once.
    document.addEventListener('arcadetv:mode', e => {
      if (e.detail.adult) return;
      S.pin = '';
      if (S.room && S.snap && S.snap.settings.dictionary === 'adult') { backToMenu(); toast('Back to family mode.'); }
      if (S.solo && S.solo.dictionary === 'adult') { backToMenu(); toast('Back to family mode.'); }
      S.dict = 'kids';
      paintSetup();
    });
  }
  paintSetup();
  api('/api/scuffle/config').then(c => {
    S.config = c;
    if (!c.rounds.includes(S.rounds)) S.rounds = c.defaultRounds;
    if (!c.seconds.includes(S.seconds)) S.seconds = c.defaultSeconds;
    paintSetup();
    refreshStatus();
  }).catch(e => toast(e.message));
  // Signing in or switching profile changes whose dailies these are.
  if (typeof ArcadeProfile !== 'undefined' && ArcadeProfile.onChange) {
    ArcadeProfile.onChange(() => {
      refreshStatus();
      // A lobby's details card that's open says who would be joining: draw it again for the new person.
      if (S.details && !$('detailsView').classList.contains('hidden')) openDetails(S.details);
    });
  }
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem('scuffle.room') || 'null'); } catch { /* nothing saved */ }
  if (!saved || !saved.code) saved = null;
  // A device that joined through the link and reloads still has ?join=CODE in its address. It's
  // already in that game, so it goes straight back to its seat with no join card over it.
  const joinParam = (new URLSearchParams(location.search).get('join') || '').toUpperCase().slice(0, 4);
  if (joinParam && !TV && !(saved && saved.code === joinParam)) openFromLink(joinParam);
  // If that seat turns out to be gone (the lobby closed), the link is opened then.
  else if (joinParam && !TV) S.skippedLink = joinParam;
  if (saved) { S.room = saved; connect(); }
})();
