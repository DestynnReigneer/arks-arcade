'use strict';

// Know-It-All: multiple-choice trivia. Solo or take turns on one phone (all
// in the browser), or everyone on their own phone in a room run by the
// server. Adult levels add spicier questions, a drinking mode and
// couples dares.
//
// On a TV (tv.js), the TV hosts a room and shows it big, in one of three
// ways: everyone answers on their own phone, one phone is passed around, or
// the TV remote plays for everyone in turn. The server keeps every score.
// The TV always starts on the family level. On a kids' TV an adult opens the
// adult levels from their own device.

(() => {
  const { $, toast, api } = ArcadeKit;
  const KEYS = ['A', 'B', 'C', 'D'];
  const TV = !!(window.ArcadeTV && ArcadeTV.on);

  const S = {
    config: null, level: 'kids', drinking: false, couples: false, genres: new Set(), pack: '',
    difficulty: 'mixed', count: 10, seconds: 20, mode: TV ? 'tvphones' : 'solo', names: [typeof ArcadeProfile !== 'undefined' && !TV ? ArcadeProfile.name() : '', ''],
    pin: TV ? '' : (() => { try { return sessionStorage.getItem('trivia.adultPin') || ''; } catch { return ''; } })(),
    adultOk: !TV && (() => { try { return sessionStorage.getItem('trivia.adultOk') === 'yes'; } catch { return false; } })(),
    game: null,      // a solo / one-phone game
    room: null, es: null, snap: null, skew: 0, shownReveal: null, shownFinale: false
  };
  const pinHeaders = () => (S.pin ? { 'X-Adult-Pin': S.pin } : {});
  const levelInfo = id => (S.config ? S.config.levels.find(l => l.id === id) : null) || { id: 'kids', label: 'Family', adult: false, genres: [] };
  const isAdult = () => levelInfo(S.level).adult;
  // On a TV, adult levels need the TV's adult pass, and a kids' TV needs an adult to open them first.
  const unlocked = () => (TV ? ArcadeTV.adult() && !!S.pin : S.config && S.config.adultRequiresPin ? !!S.pin : S.adultOk);
  const show = id => { for (const s of ['setup', 'lobby', 'play']) $(s).classList.toggle('hidden', s !== id); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // ---- setup -----------------------------------------------------------------------

  async function loadConfig() {
    try { S.config = await api('/api/trivia/config', undefined, pinHeaders()); } catch (e) { toast(e.message); return; }
    $('credit').textContent = S.config.credit + (S.config.online.downloaded ? ` ${S.config.online.downloaded.toLocaleString('en-US')} downloaded so far.` : '');
    renderLevels();
    renderGenres();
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
      b.onclick = () => pickLevel(l.id);
      list.appendChild(b);
    }
    $('adultOptions').classList.toggle('hidden', !isAdult());
    document.documentElement.classList.toggle('adult-mode', isAdult());
  }

  function renderGenres() {
    const box = $('genreChips');
    box.innerHTML = '';
    const genres = levelInfo(S.level).genres || [];
    for (const g of [...S.genres]) if (!genres.some(x => x.name === g)) S.genres.delete(g);
    for (const g of genres) {
      const b = document.createElement('button');
      b.setAttribute('aria-pressed', String(S.genres.has(g.name)));
      b.innerHTML = '<span></span><small></small>';
      b.firstChild.textContent = g.name;
      b.lastChild.textContent = g.count;
      b.onclick = () => {
        if (S.genres.has(g.name)) S.genres.delete(g.name); else S.genres.add(g.name);
        b.setAttribute('aria-pressed', String(S.genres.has(g.name)));
      };
      box.appendChild(b);
    }
  }

  function renderPacks() {
    const sel = $('packSelect');
    sel.innerHTML = '<option value="">No, use the genres above</option>';
    for (const p of S.config.packs.filter(p => p.level === S.level)) {
      const o = document.createElement('option');
      o.value = String(p.id);
      o.textContent = `${p.emoji} ${p.label} (${p.count})`;
      sel.appendChild(o);
    }
    if (![...sel.options].some(o => o.value === S.pack)) S.pack = '';
    sel.value = S.pack;
  }

  async function pickLevel(id) {
    if (levelInfo(id).adult && !unlocked() && !(await unlockAdult())) return;
    S.level = id;
    await loadConfig();
  }

  // On a TV: its adult pass, used wherever the PIN would go. A kids' TV shows a
  // code for an adult's device first (tv.js).
  async function unlockOnTv() {
    S.pin = await ArcadeTV.adultPass();
    return !!S.pin;
  }

  function unlockAdult() {
    if (TV) return unlockOnTv();
    if (!S.config.adultRequiresPin) {
      const ok = confirm('These questions are for adults only (18+). Continue?');
      if (ok) { S.adultOk = true; try { sessionStorage.setItem('trivia.adultOk', 'yes'); } catch { /* unavailable */ } }
      return Promise.resolve(ok);
    }
    // Nothing to type: the arcade asks for this device's adult pass, and a kid's or a
    // teen's device is told no.
    return AdultPass.get().then(async pin => {
      const r = await api('/api/trivia/unlock', { pin }).catch(() => ({ ok: false }));
      if (!r.ok) throw new Error('Adult games aren\'t available on this device.');
      S.pin = pin;
      try { sessionStorage.setItem('trivia.adultPin', pin); } catch { /* unavailable */ }
      return true;
    }).catch(e => { toast(e.message); return false; });
  }

  // The setup's two steps on a phone (setup-steps.js), made further down once the page is ready.
  let steps = null;
  function setMode(mode) {
    S.mode = mode;
    for (const b of $('modeSeg').children) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    // The remote plays for everyone in turn: the same list of names as sharing a phone.
    const panel = mode === 'tvremote' ? 'local' : mode;
    for (const m of ['solo', 'local', 'host', 'join', 'tvphones', 'tvpass']) $(`${m}Setup`).classList.toggle('hidden', m !== panel);
    $('goBtn').textContent = mode === 'host' ? 'Create lobby'
      : mode === 'tvphones' || mode === 'tvpass' ? 'Show the QR code on the TV' : 'Let\'s play';
    // List Hosted Games: the lobbies to pick from replace the game's own settings.
    const finding = mode === 'join';
    for (const id of ['levelList', 'genreChips']) $(id).closest('.panel').classList.toggle('hidden', finding);
    $('goBtn').classList.toggle('hidden', finding);
    if (finding) startFinding(); else stopFinding();
    // List Hosted Games has no second step, so nobody is left on an empty one after turning the phone.
    if (finding && steps) steps.go(1);
    $('hostNameRow').classList.toggle('hidden', !!profileToken());
    $('countHint').textContent = ['local', 'tvpass', 'tvremote'].includes(mode) ? '(each)' : '';
    $('localSetup').querySelector('.hint').textContent = mode === 'tvremote'
      ? 'Take turns with the remote: each player gets their own questions. Add everyone\'s names (or leave them as they are).'
      : 'Take turns: each player gets their own questions.';
  }

  function renderNames() {
    const list = $('nameList');
    list.innerHTML = '';
    S.names.forEach((n, i) => {
      const row = document.createElement('div');
      row.className = 'name-row';
      row.innerHTML = `<input maxlength="16" placeholder="Player ${i + 1}"><button title="Remove">✕</button>`;
      const input = row.querySelector('input');
      input.value = n;
      input.oninput = () => { S.names[i] = input.value; };
      row.querySelector('button').onclick = () => { if (S.names.length > (S.mode === 'tvremote' ? 1 : 2)) { S.names.splice(i, 1); renderNames(); } };
      list.appendChild(row);
    });
    $('addPlayerBtn').classList.toggle('hidden', S.names.length >= 12);
  }

  function settings() {
    return {
      level: S.level, drinking: isAdult() && $('drinkingOpt').checked, couples: isAdult() && $('couplesOpt').checked,
      genres: [...S.genres], difficulty: S.difficulty, count: S.count, seconds: S.seconds, packId: Number(S.pack) || null
    };
  }

  async function go() {
    Blip.unlock();
    $('setupMsg').textContent = '';
    try {
      if (S.mode.startsWith('tv')) return await hostOnTv(S.mode);
      if (S.mode === 'solo' || S.mode === 'local') return await startLocal();
      if (S.mode === 'host') {
        if (window.ArcadeRemoval && !(await ArcadeRemoval.mayEnter())) return;   // waiting on the admin, or banned: the card says so
        const r = await api('/api/trivia/rooms', { name: $('hostName').value, settings: settings() }, { ...pinHeaders(), ...profileHeaders(), ...deviceHeaders() });
        enterRoom(r);
        return;
      }
    } catch (e) { $('setupMsg').textContent = e.message; }
  }

  // ---- Create a game lobby ----------------------------------------------------------
  const profileToken = () => (typeof ArcadeProfile !== 'undefined' ? ArcadeProfile.token() : null);
  const profileHeaders = () => (profileToken() ? { 'X-Profile-Token': profileToken() } : {});
  // A random key this device keeps so the server can hold back questions it asked
  // here lately. It says nothing about who's playing.
  function deviceHeaders() {
    try {
      let key = localStorage.getItem('trivia.device');
      if (!/^[a-f0-9]{32}$/.test(key || '')) {
        key = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
        localStorage.setItem('trivia.device', key);
      }
      return { 'X-Trivia-Device': key };
    } catch { return {}; }
  }

  // ---- List Hosted Games ----------------------------------------------------------------
  function startFinding() {
    stopFinding();
    loadLobbies();
    S.findTimer = setInterval(() => { if (!document.hidden) loadLobbies(); }, 5000);
  }
  function stopFinding() { if (S.findTimer) { clearInterval(S.findTimer); S.findTimer = null; } }
  async function fetchLobbies() {
    const r = await fetch('/api/trivia/lobbies', { headers: profileHeaders(), cache: 'no-store' });
    return (await r.json()).lobbies || [];
  }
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
      if (l.status === 'full' && !l.mine) b.setAttribute('aria-disabled', 'true');
      const main = document.createElement('span'); main.className = 'lb-row-main';
      const name = document.createElement('b'); name.textContent = `${l.adult ? '🔞 ' : ''}${l.host}'s lobby`;
      const sub = document.createElement('small');
      sub.textContent = l.question ? `Game started · question ${l.question.index} of ${l.question.total}` : `${l.level} · Multiplayer-Multiple devices`;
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
    if (l.mine) return ArcadeLive.mySeat('trivia', l.code, deviceHeaders()).then(r => (r ? enterRoom(r) : openDetails({ ...l, mine: false })));
    S.details = l;
    $('detailsTitle').textContent = `${l.host}'s Know-It-All lobby`;
    $('dPlayers').textContent = `${l.players.join(', ')} · ${l.count} of ${l.max}`;
    $('dHow').textContent = l.screen ? 'The questions are on the TV. Everyone answers on their own device at the same time.'
      : 'Everyone answers on their own device at the same time, and faster right answers score more.';
    $('dStatus').textContent = l.status === 'full' ? 'Full' : l.question ? `Playing, question ${l.question.index} of ${l.question.total}` : 'Waiting for players';
    $('dLate').classList.toggle('hidden', !l.question);
    $('joinBtn').textContent = l.question ? 'Join game in progress?' : 'Join lobby';
    $('joinBtn').disabled = l.status === 'full';
    $('dGuest').classList.toggle('hidden', !!profileToken());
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
      const r = await api(`/api/trivia/rooms/${l.code}/join`, { name: $('joinName').value }, { ...profileHeaders(), ...deviceHeaders() });
      closeDetails(); enterRoom(r);
    } catch (e) { $('detailsMsg').textContent = e.message; }
  }
  // Opening trivia.html?join=CODE (from the home page's list): that lobby's details.
  async function openFromLink(code) {
    const mine = await ArcadeLive.mySeat('trivia', code, deviceHeaders());
    if (mine) return enterRoom(mine);
    try {
      const l = (await fetchLobbies()).find(x => x.code === code);
      if (l) return openDetails(l);
    } catch { /* falls through */ }
    setMode('join');
    $('setupMsg').textContent = 'This game isn\'t available. Here are the ones that are.';
  }

  // ---- the TV hosts ------------------------------------------------------------------
  // The TV makes the room as its screen (it shows the game and doesn't play).
  // Everyone on their own phone answers together; passing a phone around or
  // using the remote takes turns. With the remote, the TV holds every player.
  async function hostOnTv(mode) {
    if (window.ArcadeStats) ArcadeStats.play();
    const st = { ...settings(), style: mode === 'tvphones' ? 'together' : 'turns' };
    const tvName = (ArcadeTV.state.tv && ArcadeTV.state.tv.name) || 'TV';
    const r = await api('/api/trivia/rooms', { name: tvName, screen: true, settings: st }, { ...pinHeaders(), ...deviceHeaders() });
    if (mode === 'tvremote') {
      for (const [i, n] of S.names.entries()) {
        await api(`/api/trivia/rooms/${r.code}/seats`, { playerId: r.playerId, token: r.token, name: n.trim() || `Player ${i + 1}` });
      }
    }
    enterRoom(r);
  }

  // ---- solo and one-phone games ------------------------------------------------------

  async function startLocal() {
    if (window.ArcadeStats) ArcadeStats.play();
    const names = S.mode === 'solo' ? ['You'] : S.names.map((n, i) => n.trim() || `Player ${i + 1}`);
    const st = settings();
    const per = st.count;
    const q = new URLSearchParams({ level: st.level, genres: st.genres.join(','), difficulty: st.difficulty, count: String(per), players: String(names.length), seconds: String(st.seconds) });
    if (st.packId) q.set('pack', String(st.packId));
    const data = await api(`/api/trivia/questions?${q}`, undefined, { ...pinHeaders(), ...profileHeaders(), ...deviceHeaders() });
    if (!data.questions.length) throw new Error('No questions match. Try more genres.');
    S.game = {
      settings: st, players: names.map(name => ({ id: name, name, score: 0, streak: 0 })),
      questions: data.questions, qi: -1, drinks: data.drinks, dares: data.dares, timer: null
    };
    show('play');
    nextLocal();
  }

  async function nextLocal() {
    const g = S.game;
    g.qi++;
    $('nextBtn').classList.add('hidden');
    if (g.qi >= g.questions.length) return finishLocal();
    const owner = g.players[g.qi % g.players.length];
    if (g.players.length > 1) {
      $('passTitle').textContent = `${owner.name}'s turn`;
      $('passView').classList.remove('hidden');
      await new Promise(r => { $('passOk').onclick = () => { $('passView').classList.add('hidden'); r(); }; });
    }
    const q = g.questions[g.qi];
    renderQuestion(q, g.qi, g.questions.length, g.players.length > 1 ? `${owner.name.toUpperCase()}'S QUESTION` : null);
    renderStrip(g.players, owner.id);
    const total = g.settings.seconds * 1000;
    g.answered = false;
    // The time used is what the clock shows, so a wait while How to play or the Points chart was open isn't counted.
    enableAnswers(choice => answerLocal(choice, total - timerLeft(), total));
    runTimer(Date.now() + total, total, () => answerLocal(null, total, total), { waits: true });
  }

  async function answerLocal(choice, used, total) {
    const g = S.game;
    if (g.answered) return;
    g.answered = true;
    stopTimer();
    const q = g.questions[g.qi];
    const owner = g.players[g.qi % g.players.length];
    const correct = choice === q.correctIndex;
    const pts = TriviaRules.points(q.difficulty, correct, total - used, total);
    owner.score += pts;
    owner.streak = correct ? owner.streak + 1 : 0;
    markAnswers(q.correctIndex, choice);
    sound(correct);
    $('qStatus').innerHTML = choice == null ? '⏰ Out of time!' : correct ? `✅ Right! <span class="pts">+${pts}</span>` : '❌ Not quite.';
    renderStrip(g.players, owner.id);
    await sleep(900);
    const callouts = TriviaRules.afterQuestion([{ id: owner.id, name: owner.name, correct, streak: owner.streak }], { ...g.settings, drinks: g.drinks, dares: g.dares });
    for (const c of callouts) await showCallout(c);
    $('nextBtn').textContent = g.qi + 1 >= g.questions.length ? 'See the results →' : 'Next question →';
    $('nextBtn').classList.remove('hidden');
  }

  async function finishLocal() {
    const g = S.game;
    const standings = g.players.slice().sort((a, b) => b.score - a.score);
    for (const c of TriviaRules.afterGame(standings, { ...g.settings, drinks: g.drinks, dares: g.dares })) await showCallout(c);
    showFinal(standings, g.players.length === 1 ? (standings[0].score > 0 ? `You scored ${standings[0].score.toLocaleString('en-US')}!` : 'Zero this time, Questions won this round, you didn\'t know?') : `${standings[0].name} knows it all! 🏆`, g.players.length === 1 && standings[0].score > 0);
  }

  // ---- rooms ------------------------------------------------------------------------------

  function enterRoom(r) {
    S.room = { code: r.code, playerId: r.playerId, token: r.token };
    try { sessionStorage.setItem('trivia.room', JSON.stringify(S.room)); } catch { /* unavailable */ }
    S.game = null;
    S.shownReveal = null;
    S.shownFinale = false;
    show('lobby');
    connect();
  }

  function connect() {
    if (S.es) S.es.close();
    const { code, playerId, token } = S.room;
    S.es = new EventSource(`/api/trivia/rooms/${code}/events?playerId=${encodeURIComponent(playerId)}&token=${encodeURIComponent(token)}`);
    S.es.addEventListener('state', e => { S.skippedLink = ''; applySnap(JSON.parse(e.data)); });
    // The card saying who removed them and why comes from removal.js.
    S.es.addEventListener('removed', () => { leaveRoom(); show('setup'); if (window.ArcadeRemoval) ArcadeRemoval.out(); else toast('The host removed you from the lobby.'); });
    S.es.addEventListener('moved', e => { stopTimer(); ArcadeEnd.clear(); leaveRoom(); show('setup'); toast(ArcadeLive.movedLine(e), 8000); });
    // The same person opened the game on another device (or in another tab), so this one is out of it.
    const moved = () => { stopTimer(); ArcadeEnd.clear(); $('calloutView').classList.add('hidden'); leaveRoom(); show('setup'); ArcadeLive.elsewhere('trivia', code, enterRoom, deviceHeaders()); };
    S.es.addEventListener('taken', moved);
    // Left with Back in another tab: the seat waits for them.
    S.es.addEventListener('left', () => { stopTimer(); ArcadeEnd.clear(); $('calloutView').classList.add('hidden'); leaveRoom(); show('setup'); });
    // The game is gone (or this seat is): back to the setup screen. Anything else is the arcade being
    // away for a moment, and the live updates start again, by the browser or by live.js.
    const es = S.es;
    const again = () => ArcadeLive.retry(es, () => S.es === es, connect);
    es.onerror = () => {
      fetch(`/api/trivia/rooms/${code}?playerId=${encodeURIComponent(playerId)}&token=${encodeURIComponent(token)}`)
        .then(async r => {
          if (await ArcadeLive.wasMoved(r)) { if (S.es === es) moved(); } else if (r.status === 404 || r.status === 403) { leaveRoom(); show('setup'); toast('That game has ended.'); reopenLink(); } else again();
        }).catch(again);
    };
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
    try { sessionStorage.removeItem('trivia.room'); } catch { /* unavailable */ }
  }

  async function roomPost(path, body = {}) {
    const { code, playerId, token } = S.room;
    try { await api(`/api/trivia/rooms/${code}/${path}`, { playerId, token, ...body }); } catch (e) { toast(e.message); }
  }

  function applySnap(snap) {
    S.snap = snap;
    S.skew = snap.serverNow - Date.now();
    document.documentElement.classList.toggle('adult-mode', !!(levelInfo(snap.settings.level).adult || ['cheeky', 'spicy', 'filthy'].includes(snap.settings.level)));
    if (snap.phase === 'lobby') return renderLobby(snap);
    if (!snap.screen) ArcadeLive.hostNews(snap.code, { name: snap.hostName, you: snap.host, lost: snap.lostHost });
    if (snap.phase === 'over') return renderRoomFinal(snap);
    show('play');
    // The chat goes on under the game (not on the TV's own screen).
    $('gameChat').classList.toggle('hidden', !!snap.isScreen);
    if (!snap.isScreen) S.gameChat.render(snap.chat || [], { muted: snap.muted });
    // A new game in the room (the host started it): the last one's results go, for everyone.
    if (S.shownFinale) { S.shownFinale = false; S.shownReveal = null; ArcadeEnd.clear(); }
    const turns = snap.settings.style === 'turns';
    const turn = snap.turn;
    $('turnBanner').classList.toggle('hidden', !turn);
    if (turn) $('turnBanner').textContent = `${turn.name.toUpperCase()}'S TURN`;
    renderStrip(snap.players.map(p => ({ ...p, done: p.answered })), turn ? turn.id : null, snap.phase === 'question' && !turns);
    // Taking turns: the room waits until whoever's up is ready.
    const waiting = snap.phase === 'ready';
    $('readyBox').classList.toggle('hidden', !waiting);
    for (const id of ['qText', 'answers', 'qStatus']) $(id).classList.toggle('hidden', waiting);
    $('qText').parentElement.classList.toggle('hidden', waiting);
    if (waiting) {
      stopTimer();
      S.focusedKey = null;
      const u = snap.upNext;
      $('qProgress').textContent = u ? `Q ${u.index + 1} / ${u.total}` : '';
      $('qGenre').textContent = u ? u.genre : '';
      $('qDiff').textContent = u ? u.difficulty : '';
      $('qDiff').className = `tag ${u ? u.difficulty : ''}`;
      $('qTimerFill').style.transform = 'scaleX(1)';
      $('readyTitle').textContent = `${turn.name}'s turn`;
      const seat = snap.players.find(p => p.id === turn.id) || {};
      $('playReadyHint').textContent = turn.yours
        ? (snap.isScreen ? `${turn.name}, grab the remote. Press OK when you're ready and the clock starts.`
          : snap.mine.length > 1 ? `Hand the device to ${turn.name}. The clock starts when they press I'm ready.` : 'The clock starts when you press I\'m ready.')
        : seat.on === 'screen' ? `${turn.name} answers with the TV remote.`
          : `Waiting for ${turn.name} to get ready${seat.on ? ` on ${seat.on}'s device` : ''}.`;
      $('readyBtn').textContent = turn.yours ? 'I\'m ready' : 'Start the clock';
      $('readyBtn').classList.toggle('hidden', !turn.yours && !snap.host);
      $('nextBtn').classList.add('hidden');
      return;
    }
    const q = snap.question;
    const key = `${q.index}`;
    if ($('qText').dataset.key !== key) {
      renderQuestion(q, q.index, q.total, null);
      $('turnBanner').classList.toggle('hidden', !turn);
      $('qText').dataset.key = key;
      // A question on the TV counts as a game being played (a kids' TV keeps its adult games open).
      if (TV) ArcadeTV.played();
    }
    $('nextBtn').classList.toggle('hidden', !snap.host);
    $('nextBtn').textContent = snap.phase === 'question' ? 'Reveal now →' : 'Next question →';
    // Nobody waits for an answer from someone who's away.
    const asked = snap.players.filter(p => p.online || p.answered).length;
    if (snap.phase === 'question') {
      if (snap.answeringFor && snap.yourChoice == null) {
        const seat = snap.answeringFor;
        enableAnswers(choice => { markMine(choice); roomPost('answer', { choice, seat }); });
        $('qStatus').textContent = '';
        // On the TV, the highlight starts on the first answer.
        if (S.focusedKey !== key) { S.focusedKey = key; const first = $('answers').firstElementChild; if (first && TV) first.focus(); }
      } else if (snap.answeringFor) {
        markMine(snap.yourChoice, true);
        const n = snap.players.filter(p => p.answered).length;
        $('qStatus').textContent = turns ? '🔒 Locked in!' : `🔒 Locked in! Waiting for the others (${n}/${asked})`;
      } else {
        const n = snap.players.filter(p => p.answered).length;
        const seat = turn && snap.players.find(p => p.id === turn.id);
        $('qStatus').textContent = turn ? `${turn.name} is answering${seat && seat.on && seat.on !== 'screen' ? ` on ${seat.on}'s device` : ''}…`
          : `📱 Answer on your device! (${n}/${asked} locked in)`;
      }
      const total = snap.settings.seconds * 1000;
      runTimer(snap.endsAt - S.skew, total, () => {});
    } else if (snap.phase === 'reveal') {
      stopTimer();
      const rv = snap.reveal;
      const me = rv.results.find(r => r.id === snap.answeringFor) || rv.results.find(r => r.id === snap.you);
      markAnswers(rv.correctIndex, me ? me.choice : null, rv.results);
      if (S.shownReveal !== key) {
        S.shownReveal = key;
        if (me) sound(me.correct); else if (rv.results.length) sound(rv.results.some(r => r.correct));
        const right = rv.results.filter(r => r.correct);
        const who = me && turns ? `${me.name}: ` : '';
        $('qStatus').innerHTML = '';
        if (me) $('qStatus').textContent = me.choice == null ? `⏰ ${who}Out of time!` : me.correct ? `✅ ${who}Right! +${me.points}` : `❌ ${who}Not quite.`;
        else if (rv.results.length === 1) { const r = rv.results[0]; $('qStatus').textContent = r.choice == null ? `⏰ ${r.name} ran out of time.` : r.correct ? `✅ ${r.name} got it! +${r.points}` : `❌ Not quite, ${r.name}.`; }
        else if (rv.results.length) $('qStatus').textContent = right.length ? `✅ ${right.map(r => r.name).join(', ')} got it right!` : '❌ Nobody got that one.';
        (async () => { for (const c of rv.callouts) await showCallout(c, 4500); })();
      }
    }
  }

  function renderLobby(snap) {
    show('lobby');
    $('lobbyTitle').textContent = snap.screen ? 'Know-It-All on the TV' : snap.host ? 'Your Know-It-All lobby' : `${snap.hostName}'s Know-It-All lobby`;
    // The QR code is for the TV, where phones scan to join. A lobby hosted on a
    // device is joined from List Hosted Games. Nobody types a code.
    $('tvJoin').classList.toggle('hidden', !snap.screen);
    if (!snap.screen) ArcadeQR.lobbyButton($('lobbyHow'), 'trivia.html', snap.code);
    if (snap.screen && $('joinQr').dataset.code !== snap.code) { $('joinQr').dataset.code = snap.code; ArcadeQR.forGame($('joinQr'), 'trivia.html', snap.code); }
    const s = snap.settings;
    const turns = s.style === 'turns';
    $('lobbyLevel').textContent = `${s.levelLabel} · ${s.count} questions${turns ? ' each' : ''} · ${s.seconds}s each` +
      (s.drinking ? ' · 🍺 Drinking' : '') + (s.couples ? ' · 💋 Dares' : '');
    $('lobbyHow').textContent = !snap.screen ? ''
      : !turns ? 'Everyone scans the code with their own phone and types their name. You all answer at the same time on your phones, and the questions show up here on the TV.'
        : snap.isScreen ? 'Scan the code with the phone you\'ll pass around and add everyone\'s names on it, or add players right here to play with the remote. Each player gets their own questions, one turn at a time.'
          : 'You take turns. Add everyone who\'ll share this device below, and hand it over when it\'s their turn.';
    $('lobbyCount').textContent = `(${snap.players.length})`;
    const list = $('lobbyPlayers');
    list.innerHTML = '';
    for (const p of snap.players) {
      const li = document.createElement('li');
      li.className = p.online ? '' : 'offline';
      li.textContent = p.name;
      const tag = text => { const t = document.createElement('span'); t.className = 'tag'; t.textContent = text; li.appendChild(t); };
      if (p.id === snap.you) tag('you');
      if (p.name === snap.hostName && !snap.screen) tag('host');
      else if (!snap.screen && p.device) tag(p.ready ? 'ready' : 'not ready');
      if (p.mutedChat) tag('🔇');
      // The host can mute someone's chat or take them out of the lobby.
      const acts = LobbyUI.actions();
      if (snap.host && !snap.screen && p.device && p.id !== snap.you) {
        for (const [label, act] of [[p.mutedChat ? 'Unmute' : 'Mute', () => roomPost('mute', { seat: p.id, on: !p.mutedChat })], ['Remove Player', () => ArcadeRemoval.ask({ game: 'trivia', ...S.room, seat: p.id, name: p.name })]]) {
          const b = document.createElement('button');
          b.className = 'lb-mute' + (label === 'Remove Player' ? ' arm-remove' : '');
          b.textContent = label;
          b.onclick = act;
          acts.appendChild(b);
        }
      }
      if (p.on === 'screen') tag('on the TV');
      else if (p.on) tag(`on ${p.on}'s device`);
      // Players this device added can be taken off again before the start.
      if (snap.mine.includes(p.id) && p.id !== snap.you) {
        const x = document.createElement('button');
        x.className = 'ghost seat-x';
        x.textContent = '✕';
        x.title = `Remove ${p.name}`;
        x.style.cssText = 'margin-left:10px;padding:2px 10px';
        x.onclick = () => roomPost('seats/remove', { seat: p.id });
        li.appendChild(x);
      }
      if (acts.childElementCount) li.appendChild(acts);
      list.appendChild(li);
    }
    $('seatBox').classList.toggle('hidden', !turns);
    $('seatLabel').firstChild.textContent = snap.isScreen ? 'Add a player who uses the remote' : 'Add a player on this device';
    $('startBtn').classList.toggle('hidden', !snap.host);
    // Lights up once someone's in and everyone is ready (the TV starts whenever it's set).
    const canStart = !!snap.players.length && (snap.screen || (snap.players.length > 1 && snap.allReady));
    $('startBtn').disabled = !canStart;
    $('startBtn').textContent = snap.screen ? 'Start the game' : snap.players.length < 2 ? 'Waiting on players to join...'
      : !snap.allReady ? 'Waiting on players to be ready...' : 'Players Ready, Start Game!';
    $('startBtn').toggleAttribute('data-tv-start', canStart);
    const me = snap.players.find(p => p.id === snap.you);
    const guest = !snap.host && !snap.isScreen && !snap.screen && !!me;
    $('lobbyReadyBtn').classList.toggle('hidden', !guest);
    $('readyHint').classList.toggle('hidden', !guest || (me && me.ready));
    if (guest) { $('lobbyReadyBtn').textContent = me.ready ? 'Not ready yet' : 'Ready!'; $('lobbyReadyBtn').className = me.ready ? 'ghost big' : 'primary big'; }
    $('waitHost').classList.toggle('hidden', snap.host || (guest && !me.ready));
    $('waitHost').textContent = `Waiting for ${snap.hostName || 'the host'} to start the game…`;
    S.lobbyChat.render(snap.chat || [], { muted: snap.muted });
  }

  function renderRoomFinal(snap) {
    stopTimer();
    ArcadeEnd.setAgain(snap.host ? again : null);
    if (S.shownFinale) return;
    S.shownFinale = true;
    (async () => {
      for (const c of snap.finale.callouts) await showCallout(c, 5000);
      const top = snap.finale.standings[0];
      showFinal(snap.finale.standings, top ? `${top.name} knows it all! 🏆` : 'Game over', false, snap.host);
    })();
  }

  // ---- drawing -----------------------------------------------------------------------------

  function renderQuestion(q, index, total, banner) {
    $('qProgress').textContent = `Q ${index + 1} / ${total}`;
    $('qGenre').textContent = q.genre;
    $('qDiff').textContent = q.difficulty;
    $('qDiff').className = `tag ${q.difficulty}`;
    $('turnBanner').classList.toggle('hidden', !banner);
    $('turnBanner').textContent = banner || '';
    $('qText').textContent = q.question;
    // A picture question: a row of emojis shown big above the question.
    $('qPic').textContent = q.picture || '';
    $('qPic').classList.toggle('hidden', !q.picture);
    $('qStatus').textContent = '';
    const box = $('answers');
    box.innerHTML = '';
    box.classList.remove('revealed');
    q.answers.forEach((a, i) => {
      const b = document.createElement('button');
      b.innerHTML = '<span class="k"></span><span class="a"></span><span class="who"></span>';
      b.querySelector('.k').textContent = q.answers.length === 2 ? (a === 'True' ? '✓' : '✗') : KEYS[i];
      b.querySelector('.a').textContent = a;
      b.disabled = true;
      box.appendChild(b);
    });
  }

  function enableAnswers(onPick) {
    [...$('answers').children].forEach((b, i) => {
      b.disabled = false;
      b.onclick = () => {
        for (const x of $('answers').children) x.disabled = true;
        onPick(i);
      };
    });
  }

  function markMine(choice, lock = false) {
    [...$('answers').children].forEach((b, i) => {
      b.classList.toggle('mine', i === choice);
      if (lock) b.disabled = true;
    });
  }

  function markAnswers(correctIndex, choice, results = null) {
    $('answers').classList.add('revealed');
    [...$('answers').children].forEach((b, i) => {
      b.disabled = true;
      b.classList.toggle('right', i === correctIndex);
      b.classList.toggle('wrong', i === choice && i !== correctIndex);
      if (results) b.querySelector('.who').textContent = results.filter(r => r.choice === i).map(r => r.name).join(', ');
    });
  }

  function renderStrip(players, nowId, showDone = false) {
    const ul = $('scoreStrip');
    ul.innerHTML = '';
    for (const p of players.slice().sort((a, b) => b.score - a.score)) {
      const li = document.createElement('li');
      li.className = (p.id === nowId ? 'now' : '') + (showDone && p.done ? ' done' : '');
      li.innerHTML = '<span></span><b></b>';
      li.firstChild.textContent = p.name;
      if (S.room && p.online === false) li.firstChild.append(ArcadeLive.away());
      li.lastChild.textContent = p.score.toLocaleString('en-US');
      ul.appendChild(li);
    }
  }

  let raf = null;
  const thinking = Blip.thinker();
  // A question on this device (on your own, or passing it around) waits while How to play or the Points chart is
  // open, and carries on from where it was (waits). A lobby's clock is everyone's, so it keeps going for the others.
  let clockEnds = 0, clockAt = 0, clockWaits = false;
  // While it waits, the question and its answers are hidden: the wait isn't thinking time.
  const veil = () => Tutorial.veil([$('qText'), $('qPic'), $('answers')], clockWaits && Tutorial.open);
  const timerLeft = () => Math.max(0, clockEnds - Date.now());
  function runTimer(endsAt, total, onEnd, { waits = false } = {}) {
    stopTimer();
    const fill = $('qTimerFill');
    let lastSec = null;
    thinking.reset();
    clockEnds = endsAt; clockAt = Date.now(); clockWaits = waits;
    veil();
    const tick = () => {
      const now = Date.now();
      if (waits && help.isOpen) { clockEnds += now - clockAt; clockAt = now; raf = requestAnimationFrame(tick); return; }
      clockAt = now;
      const left = Math.max(0, clockEnds - now);
      fill.style.transform = `scaleX(${left / total})`;
      $('qTimerFill').parentElement.classList.toggle('low', left < 5000);
      const sec = Math.ceil(left / 1000);
      // The thinking tune while people pick, or quiet ticks at the end if the
      // tune is turned off (the ⏳ button).
      if (Blip.tuneOn) thinking.step(left);
      else if (sec !== lastSec && sec <= 5 && sec > 0) Blip.tone(sec <= 2 ? 1320 : 990, 0.04, { type: 'square', volume: 0.04 });
      lastSec = sec;
      if (left <= 0) { raf = null; clockWaits = false; veil(); onEnd(); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  function stopTimer() { if (raf) cancelAnimationFrame(raf); raf = null; clockWaits = false; veil(); }
  Tutorial.watch(() => veil());

  function sound(correct) {
    if (correct) Blip.tune([[660, 0.08], [880, 0.08], [1320, 0.16]], { type: 'triangle' });
    else Blip.tone([300, 120], 0.35, { type: 'sawtooth', volume: 0.07 });
  }

  // A drink or a dare, big enough to read across the room.
  function showCallout(c, autoMs = 0) {
    return new Promise(resolve => {
      const card = $('calloutCard');
      card.classList.toggle('dare', c.kind === 'dare');
      $('calloutEmoji').textContent = c.kind === 'dare' ? '💋' : '🍺';
      $('calloutWho').textContent = c.name ? c.name.toUpperCase() : 'EVERYONE';
      $('calloutText').textContent = c.text;
      $('calloutView').classList.remove('hidden');
      Blip.tune(c.kind === 'dare' ? [[523, 0.1], [784, 0.2]] : [[392, 0.1], [523, 0.15]], { type: 'triangle', volume: 0.08 });
      let t = null;
      const done = () => { clearTimeout(t); $('calloutView').classList.add('hidden'); $('calloutOk').onclick = null; resolve(); };
      $('calloutOk').onclick = done;
      if (autoMs) t = setTimeout(done, autoMs);
    });
  }

  // The end of a game: the shared end window (end-window.js). A solo game saves by itself, under the
  // profile or the guest's name (on a TV, whoever is picked under "Who played?").
  function showFinal(standings, title, canSave, isHost = true) {
    const top = standings[0];
    const g = S.game;
    const board = isAdult() ? 'adult' : 'solo';
    const solo = !S.room && g && g.players.length === 1;
    const score = top ? top.score : 0;
    const detail = g ? `${g.questions.length} Qs · ${levelInfo(S.level).label}${g.settings.difficulty !== 'mixed' ? ' · ' + g.settings.difficulty : ''}` : '';
    ArcadeEnd.show({
      title,
      score: top ? score : null,
      detail: solo && g ? `${g.questions.length} questions on ${levelInfo(S.level).label} level${g.settings.difficulty !== 'mixed' ? ', ' + g.settings.difficulty : ''}` : solo ? detail : standings.map(p => `${p.name} ${p.score.toLocaleString('en-US')}`).join(' · '),
      save: canSave ? async who => {
        const r = await ArcadeKit.saveScore('trivia', { ...who, score, board, detail });
        return { rank: r.rank, id: r.id, where: board === 'adult' ? 'on the Adult leaderboard' : 'on the leaderboard' };
      } : null,
      noSave: solo ? 'Show some brain power and get on the board.' : '',
      scores: ArcadeEnd.sharedBoard('trivia', { solo: 'Family', adult: 'Adult' }, board),
      // In a room only the host starts the next game.
      again: isHost ? again : null,
      setup: backToSetup
    });
    Blip.tune([[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.3]], { type: 'triangle' });
  }

  function again() {
    if (S.room) { S.shownFinale = false; S.shownReveal = null; roomPost('start'); } else startLocal().catch(e => toast(e.message));
  }

  function openScores(highlightId, board = isAdult() ? 'adult' : 'solo') {
    // Both boards are open to everyone; only playing the adult level needs the PIN.
    $('scoreBoardSeg').classList.remove('hidden');
    for (const b of $('scoreBoardSeg').children) b.setAttribute('aria-pressed', String(b.dataset.board === board));
    ArcadeKit.loadScores('trivia', board, $('scoreList'), highlightId, pinHeaders());
    $('scoresView').classList.remove('hidden');
  }

  // Someone signed in keeps their seat in a game that's going when they leave it: it's in Continue on the home page.
  const keeps = () => !!(S.room && S.snap && !S.snap.isScreen && ['ready', 'question', 'reveal'].includes(S.snap.phase) && profileToken());
  // A guest's seat can't be kept: leaving gives it up, so Back asks first.
  const losesSeat = () => !!(S.room && S.snap && !S.snap.isScreen && ['ready', 'question', 'reveal'].includes(S.snap.phase) && !profileToken());
  function backToSetup() {
    stopTimer();
    ArcadeEnd.clear();
    if (S.room) { if (keeps()) ArcadeLive.saved(); roomPost('leave'); leaveRoom(); }
    S.game = null;
    show('setup');
    steps.go(1);   // back to setup starts at the first step
    renderLevels();
  }

  // ---- how to play --------------------------------------------------------------------------

  const help = Tutorial.create('trivia', [
    {
      emoji: '🧠', title: 'The goal',
      html: `<p>Answer multiple-choice questions. Harder questions are worth more, and so is answering <b>fast</b>.</p>
        <p>Whoever has the most points at the end knows it all.</p>`
    },
    {
      emoji: '🎮', title: 'Ways to play',
      html: `<table class="tut-stack">
          <tr><td>🙂 Solo</td><td>Play by yourself and go for the 🏆 leaderboard.</td></tr>
          <tr><td>📱 Multiplayer-Shared device</td><td>Take turns, and everyone gets their own questions.</td></tr>
          <tr><td>📱📱 Create a game lobby</td><td>Players use their own devices. The quickest to answer correctly receives the highest score. Join from 🔎 List Hosted Games.</td></tr>
        </table>`
    }
  ]);

  // ---- wiring ---------------------------------------------------------------------------------

  const segs = { diffSeg: v => { S.difficulty = v; }, countSeg: v => { S.count = Number(v); }, secsSeg: v => { S.seconds = Number(v); } };
  for (const [id, set] of Object.entries(segs)) {
    for (const b of $(id).children) b.onclick = () => { set(b.dataset.v); for (const x of $(id).children) x.setAttribute('aria-pressed', String(x === b)); };
  }
  for (const b of $('modeSeg').children) b.onclick = () => setMode(b.dataset.mode);
  $('packSelect').onchange = () => { S.pack = $('packSelect').value; };
  $('addPlayerBtn').onclick = () => { if (S.names.length < 12) { S.names.push(''); renderNames(); } };
  $('goBtn').onclick = go;
  $('joinBtn').onclick = joinLobby;
  $('detailsClose').onclick = closeDetails;
  $('joinName').onkeydown = e => { if (e.key === 'Enter') joinLobby(); };
  $('lobbyReadyBtn').onclick = () => { const me = S.snap && S.snap.players.find(p => p.id === S.snap.you); roomPost('lobby-ready', { ready: !(me && me.ready) }); };
  const sendChat = text => { const { code, playerId, token } = S.room; return api(`/api/trivia/rooms/${code}/chat`, { playerId, token, text }); };
  S.lobbyChat = LobbyUI.chat($('lobbyChat'), { send: sendChat, lobby: true });
  S.gameChat = LobbyUI.chat($('gameChat'), { send: sendChat });
  $('startBtn').onclick = () => { if (window.ArcadeStats) ArcadeStats.play(); roomPost('start'); };
  $('lobbyLeave').onclick = backToSetup;
  $('nextBtn').onclick = () => { if (S.room) roomPost('next'); else nextLocal(); };
  // A TV can't show a confirm box, so there it's "press again to quit".
  let quitArmed = null;
  $('quitBtn').onclick = () => {
    if (!TV) { if (keeps() || confirm('Quit this game?')) backToSetup(); return; }
    if (quitArmed) { clearTimeout(quitArmed); quitArmed = null; $('quitBtn').textContent = 'Quit'; backToSetup(); return; }
    $('quitBtn').textContent = 'Press OK again to quit';
    quitArmed = setTimeout(() => { quitArmed = null; $('quitBtn').textContent = 'Quit'; }, 4000);
  };
  $('readyBtn').onclick = () => roomPost('ready');
  const addSeat = () => {
    const name = $('seatName').value.trim();
    $('seatName').value = '';
    roomPost('seats', { name });
  };
  $('seatAdd').onclick = addSeat;
  $('seatName').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addSeat(); } };
  if (TV) {
    // A controller's X, Y and shoulder buttons pick answers A to D.
    const PAD = { 2: 0, 3: 1, 4: 2, 5: 3 };
    ArcadeTV.onPad(({ button }) => {
      const b = $('answers').children[PAD[button]];
      if (b && !b.disabled && !$('play').classList.contains('hidden')) b.click();
    });
    // The adult games closed on this TV (Back to the family games, or nobody played for 4 hours): family mode at
    // once. An adult game on the TV stops and the setup comes back.
    document.addEventListener('arcadetv:mode', e => {
      if (e.detail.adult) { renderLevels(); return; }
      S.pin = '';
      const playing = !!(S.room && S.snap && levelInfo(S.snap.settings.level).adult);
      if (isAdult()) S.level = 'kids';
      ArcadeTV.stopAdult(playing, () => {
        if (playing) {
          roomPost('leave'); leaveRoom(); stopTimer();
          ArcadeEnd.clear();
          show('setup');
        }
        loadConfig();
      });
    });
  }
  $('scoresBtn').onclick = () => openScores();
  $('scoresClose').onclick = () => $('scoresView').classList.add('hidden');
  for (const b of $('scoreBoardSeg').children) b.onclick = () => openScores(null, b.dataset.board);
  $('helpBtn').onclick = () => help.open();
  $('suggestBtn').onclick = () => {
    for (const id of ['reqTopic', 'reqNote', 'reqBy']) $(id).value = '';
    $('reqMsg').textContent = '';
    $('requestForm').classList.remove('hidden');
    $('reqThanks').classList.add('hidden');
    $('requestView').classList.remove('hidden');
  };
  $('reqCancel').onclick = () => $('requestView').classList.add('hidden');
  $('reqSend').onclick = async () => {
    const topic = $('reqTopic').value.trim();
    if (!topic) { $('reqMsg').textContent = 'Type a topic first.'; return; }
    try {
      await api('/api/trivia/requests', { topic, note: $('reqNote').value.trim(), requestedBy: $('reqBy').value.trim() });
      $('requestForm').classList.add('hidden');
      $('reqThanks').classList.remove('hidden');
      setTimeout(() => $('requestView').classList.add('hidden'), 1800);
    } catch (e) { $('reqMsg').textContent = e.message; }
  };
  Blip.muteButton($('muteBtn'));
  Blip.tuneButton($('tuneBtn'));

  // On a phone the setup is two steps: Game mode and How spicy?, then What about?
  // with Let's play (setup-steps.js).
  steps = SetupSteps.create($('setup'), { start: $('goBtn'), msg: $('setupMsg') });
  const onStep2 = () => steps.active && steps.step === 2 && !$('setup').classList.contains('hidden');

  // Back: from a game, its results or a room's lobby to the setup screen
  // (asking first while questions are left), from the setup's second step to
  // its first, and from there to the arcade.
  ArcadeBack.losing(() => !S.room && !$('play').classList.contains('hidden') && !ArcadeEnd.has);
  ArcadeBack.setup({
    atMenu: () => !$('setup').classList.contains('hidden') && !onStep2(),
    back: () => { if (onStep2()) steps.go(1); else backToSetup(); },
    busy: () => !$('play').classList.contains('hidden') && !ArcadeEnd.has,
    asks: losesSeat
  });

  // For the TV's screen saver (tv-idle.js): a question has its clock. The answer, and whoever's turn it is to say they're
  // ready, wait for somebody.
  TvIdle.waits(() => ($('play').classList.contains('hidden') || ArcadeEnd.has || raf ? null : `${$('qProgress').textContent} ${$('nextBtn').textContent}`));

  // ---- boot --------------------------------------------------------------------------------------
  setMode(S.mode);
  renderNames();
  loadConfig();
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem('trivia.room') || 'null'); } catch { /* nothing saved */ }
  if (!saved || !saved.code) saved = null;
  // A device that joined through the link and reloads still has ?join=CODE in its address. It's
  // already in that game, so it goes straight back to its seat with no join card over it.
  const joinParam = (new URLSearchParams(location.search).get('join') || '').toUpperCase().slice(0, 4);
  // (A TV shows its own lobbies and doesn't play in someone else's.)
  if (joinParam && TV) { if (!saved) $('setupMsg').textContent = 'Join that lobby on your own device. On this TV you can start a new game.'; }
  else if (joinParam && !(saved && saved.code === joinParam)) openFromLink(joinParam);
  // If that seat turns out to be gone (the lobby closed, or the host removed this player), the link is opened then.
  else if (joinParam) S.skippedLink = joinParam;
  if (saved) { S.room = saved; connect(); }
})();
