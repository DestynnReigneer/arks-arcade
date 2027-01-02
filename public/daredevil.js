'use strict';

// Dare Devil: draw a card, do the dare (or chicken out). The deck and
// scoring run on the server (daredevil/engine.js); this draws it.
//
// On a TV (tv.js), the cards show big on the TV in one of three ways: the TV
// hosts a room as its screen and everyone draws on their own phone, one
// phone passed around draws for everyone, or the remote plays for everyone
// right on the TV. On a kids' TV an adult opens the adult decks from their own device.

(() => {
  const { $, toast } = ArcadeKit;
  const API = '/api/daredevil';
  const TV = !!(window.ArcadeTV && ArcadeTV.on);
  // The arcade's own question card (the TV's on a TV), never the browser's confirm box.
  const ask = text => ArcadeBack.ask(text);
  const S = {
    config: null, level: 'kids', length: 'standard', mode: TV ? 'tvphones' : 'local', names: [typeof ArcadeProfile !== 'undefined' && !TV ? ArcadeProfile.name() : '', ''],
    pin: TV ? '' : (() => { try { return sessionStorage.getItem('dd.pin') || ''; } catch { return ''; } })(),
    adultOk: !TV && (() => { try { return sessionStorage.getItem('dd.adultOk') === 'yes'; } catch { return false; } })(),
    table: null, snap: null, es: null, seenCallout: 0, overShown: false
  };
  const pinHeaders = () => (S.pin ? { 'X-Adult-Pin': S.pin } : {});
  const levelInfo = id => (S.config ? S.config.levels.find(l => l.id === id) : null) || { id: 'kids', label: 'Family', adult: false };
  // On a TV, adult decks need the TV's adult pass, and a kids' TV needs an adult to open them first.
  const unlocked = () => (TV ? ArcadeTV.adult() && !!S.pin : S.config && S.config.adultRequiresPin ? !!S.pin : S.adultOk);
  const G = () => S.snap && S.snap.game;
  // On a phone the setup is two steps (setup-steps.js): Game mode with the names, then How wild? and How long?
  // with the start button. Coming back to the setup always starts at the first step.
  let steps = null;
  const show = id => {
    for (const s of ['setup', 'lobby', 'game']) $(s).classList.toggle('hidden', s !== id);
    if (id === 'setup' && steps) steps.go(1);
  };

  async function api(path, { method = 'GET', body, headers = {} } = {}) {
    const res = await ArcadeKit.reach(API + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `Something went wrong (${res.status}).`), { data, status: res.status });
    return data;
  }

  // ---- setup -----------------------------------------------------------------------

  function renderLevels(box, current, onPick) {
    box.innerHTML = '';
    for (const l of S.config.levels) {
      const b = document.createElement('button');
      b.className = 'level';
      b.setAttribute('aria-pressed', String(l.id === current));
      b.innerHTML = '<div class="l-name"></div><div class="l-blurb"></div>';
      b.querySelector('.l-name').textContent = `${l.emoji} ${l.label}`;
      b.querySelector('.l-blurb').textContent = l.blurb;
      if (l.adult && !unlocked()) b.insertAdjacentHTML('beforeend', '<div class="l-lock">🔞 Adults only</div>');
      b.onclick = () => onPick(l.id);
      box.appendChild(b);
    }
  }
  function paintLevel(level) {
    const adult = levelInfo(level).adult;
    document.documentElement.classList.toggle('adult-mode', adult);
    $('drinkRow').classList.toggle('hidden', !adult);
  }
  async function pickLevel(id) {
    if (levelInfo(id).adult && !unlocked() && !(await unlockAdult())) return;
    S.level = id;
    renderLevels($('levelList'), id, pickLevel);
    paintLevel(id);
  }
  async function unlockOnTv() {
    S.pin = await ArcadeTV.adultPass();
    return !!S.pin;
  }
  function unlockAdult() {
    if (TV) return unlockOnTv();
    if (!S.config.adultRequiresPin) {
      // The arcade's own card, not the browser's confirm box.
      return ArcadeBack.ask('These cards are for adults only (18+). Continue?', { yes: "I'm 18 or older", no: 'Back' }).then(ok => {
        if (ok) { S.adultOk = true; try { sessionStorage.setItem('dd.adultOk', 'yes'); } catch { /* unavailable */ } }
        return ok;
      });
    }
    // Nothing to type: the arcade asks for this device's adult pass, and a kid's or a
    // teen's device is told no.
    return AdultPass.get().then(async pin => {
      const r = await api('/unlock', { method: 'POST', body: { pin } }).catch(() => ({ ok: false }));
      if (!r.ok) throw new Error('Adult games aren\'t available on this device.');
      S.pin = pin;
      try { sessionStorage.setItem('dd.pin', pin); } catch { /* unavailable */ }
      return true;
    }).catch(e => { toast(e.message); return false; });
  }
  // The lobby pieces both party card games share (party-lobby.js).
  let lobbyRef = null;
  const lobby = () => lobbyRef || (lobbyRef = PartyLobby.attach({ game: 'daredevil', title: 'Dare Devil', enterRoom: r => enterRoom(r), creds: () => S.table }));

  function setMode(mode) {
    S.mode = mode;
    for (const b of $('modeSeg').querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    // The remote plays for everyone on the TV: the same list of names as sharing a phone.
    const panel = mode === 'tvremote' ? 'local' : mode;
    for (const m of ['local', 'host', 'join', 'tvphones', 'tvpass']) $(`${m}Setup`).classList.toggle('hidden', m !== panel);
    $('goBtn').textContent = mode === 'host' ? 'Create lobby' : mode === 'join' ? 'Join the game'
      : mode === 'tvphones' || mode === 'tvpass' ? 'Show the QR code on the TV' : 'I dare you';
    $('localHint').textContent = mode === 'tvremote'
      ? 'Take turns with the remote: the TV shows each card big, and whoever\'s turn it is presses OK to draw and says whether they did it. Add everyone\'s names (or leave them as they are).'
      : 'Put the device in the middle, or pass it around.';
    $('levelList').closest('.panel').classList.toggle('hidden', mode === 'join');
    // A message about the last try belongs to the mode it was about.
    $('setupMsg').textContent = '';
    lobby().mode(mode);
    // List Hosted Games has no second step (its lobbies are the whole screen), so it never sits on one.
    if (mode === 'join' && steps) steps.go(1);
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
      row.querySelector('button').onclick = () => { if (S.names.length > 2) { S.names.splice(i, 1); renderNames(); } };
      list.appendChild(row);
    });
    $('addPlayerBtn').classList.toggle('hidden', S.names.length >= 12);
  }

  async function go() {
    Blip.unlock();
    $('setupMsg').textContent = '';
    const drinking = levelInfo(S.level).adult && $('drinkingOpt').checked;
    const options = { length: S.length };
    try {
      if (S.mode === 'tvphones' || S.mode === 'tvpass') return await hostOnTv(drinking, options);
      if (S.mode === 'local' || S.mode === 'tvremote') {
        const names = S.names.map((n, i) => n.trim() || `Player ${i + 1}`);
        if (window.ArcadeStats) ArcadeStats.play();
        const r = await api('/local', { method: 'POST', body: { names, level: S.level, drinking, options }, headers: pinHeaders() });
        S.table = { kind: 'local', id: r.id, token: r.token };
        S.seenCallout = 0;
        S.overShown = false;
        return applySnap(r);
      }
      if (S.mode === 'host') {
        if (window.ArcadeRemoval && !(await ArcadeRemoval.mayEnter())) return;   // waiting on the admin, or banned: the card says so
        const r = await api('/rooms', { method: 'POST', body: { name: $('hostName').value, level: S.level, drinking, options }, headers: { ...pinHeaders(), ...lobby().headers() } });
        enterRoom(r);
        return;
      }
    } catch (e) { $('setupMsg').textContent = e.message; }
  }

  // ---- the TV hosts ----------------------------------------------------------------------
  // The TV makes the room as its screen: it shows the cards and starts the
  // game, and doesn't play.
  async function hostOnTv(drinking, options) {
    if (window.ArcadeStats) ArcadeStats.play();
    const name = (ArcadeTV.state.tv && ArcadeTV.state.tv.name) || 'TV';
    const r = await api('/rooms', { method: 'POST', body: { name, screen: true, level: S.level, drinking, options }, headers: pinHeaders() });
    enterRoom(r);
  }

  // ---- rooms ---------------------------------------------------------------------------

  function enterRoom(r) {
    S.table = { kind: 'room', code: r.code, playerId: r.playerId, token: r.token };
    try { sessionStorage.setItem('dd.room', JSON.stringify(S.table)); } catch { /* unavailable */ }
    S.seenCallout = 0;
    S.overShown = false;
    connect();
  }
  function connect() {
    if (S.es) S.es.close();
    const { code, playerId, token } = S.table;
    S.es = new EventSource(`${API}/rooms/${code}/events?playerId=${encodeURIComponent(playerId)}&token=${encodeURIComponent(token)}`);
    S.es.addEventListener('state', e => { S.skippedLink = ''; applySnap(JSON.parse(e.data)); });
    // The card saying who removed them and why comes from removal.js.
    S.es.addEventListener('removed', () => { closeRoom(); show('setup'); if (window.ArcadeRemoval) ArcadeRemoval.out(); else toast('The host removed you from the lobby.'); });
    // The host switched the lobby to an adult level, and this device isn't signed in as an adult.
    S.es.addEventListener('moved', e => { closeRoom(); show('setup'); toast(ArcadeLive.movedLine(e), 8000); });
    // The same person opened the game on another device (or in another tab), so this one is out of it.
    const moved = () => { closeRoom(); $('calloutView').classList.add('hidden'); ArcadeEnd.clear(); show('setup'); ArcadeLive.elsewhere('daredevil', code, enterRoom); };
    S.es.addEventListener('taken', moved);
    // Left with Back in another tab: the seat waits for them.
    S.es.addEventListener('left', () => { closeRoom(); ArcadeEnd.clear(); S.table = null; S.snap = null; show('setup'); });
    // The game is gone (or this seat is): back to the setup screen. Anything else is the arcade being
    // away for a moment, and the live updates start again, by the browser or by live.js.
    const es = S.es;
    const again = () => ArcadeLive.retry(es, () => S.es === es, connect);
    es.onerror = () => {
      fetch(`${API}/rooms/${code}?playerId=${encodeURIComponent(playerId)}&token=${encodeURIComponent(token)}`)
        .then(async r => {
          if (await ArcadeLive.wasMoved(r)) { if (S.es === es) moved(); } else if (r.status === 404 || r.status === 403) { closeRoom(); show('setup'); toast('That game has ended.'); reopenLink(); } else again();
        }).catch(again);
    };
  }

  // (Start-up skipped the link's card for this saved seat. The seat turned out to be gone, so the link gets its turn.)
  function reopenLink() {
    const code = S.skippedLink;
    S.skippedLink = '';
    if (code) lobby().openFromLink(code);
  }
  function closeRoom() {
    if (S.es) { S.es.close(); S.es = null; }
    try { sessionStorage.removeItem('dd.room'); } catch { /* unavailable */ }
  }
  // Someone signed in keeps their seat in a game that's going when they leave it: it's in Continue on the home page.
  const keeps = () => !!(S.table && S.table.kind === 'room' && S.snap && !S.snap.isScreen && S.snap.game && S.snap.game.phase !== 'over' && lobby().headers()['X-Profile-Token']);
  // A guest's seat can't be kept: leaving gives it up.
  const losesSeat = () => !!(S.table && S.table.kind === 'room' && S.snap && !S.snap.isScreen && S.snap.game && S.snap.game.phase !== 'over' && !keeps());
  // A player whose device isn't there (or who left with Back). Players on a shared device go with the device.
  const isAway = id => { const p = S.table && S.table.kind === 'room' && S.snap ? S.snap.players.find(x => x.id === id) : null; return !!p && !p.online; };
  // Someone away, and nobody else to go on with: the game waits for them.
  const waitsFor = g => g.phase !== 'over' && isAway(g.turn) && S.snap.players.filter(p => p.online).length < 2;
  const roomCreds = () => ({ playerId: S.table.playerId, token: S.table.token });

  // One move at a time: a second tap before the arcade has answered the first isn't sent. It used to
  // go out as a second move, which the arcade turned down ("Draw a card first.") in a message.
  let sending = false;
  let cardAt = 0;   // when the card came up
  async function send(action) {
    if (sending) return;
    sending = true;
    try {
      if (S.table.kind === 'local') {
        applySnap(await api(`/local/${S.table.id}/act`, { method: 'POST', body: { action, as: G().turn }, headers: { 'X-Table-Token': S.table.token } }));
      } else {
        // A phone passed around plays for whoever's turn it is.
        const as = (S.snap.mine || []).includes(G().turn) ? G().turn : undefined;
        applySnap(await api(`/rooms/${S.table.code}/act`, { method: 'POST', body: { ...roomCreds(), action, as } }));
      }
    } catch (e) {
      // A device that was asleep shows the game as it was. It catches up, and a tap on what's not there anymore says nothing.
      if (e.status === 409 && await caughtUp()) return;
      toast(e.message);
    } finally { sending = false; }
  }
  // Looks at the room again. True when the screen was behind.
  async function caughtUp() {
    if (!S.table || S.table.kind !== 'room') return false;
    const at = snap => JSON.stringify([snap.game && [snap.game.phase, snap.game.turn, snap.game.left], snap.deal]);
    const { code, playerId, token } = S.table;
    try {
      const was = at(S.snap), now = await api(`/rooms/${code}?playerId=${encodeURIComponent(playerId)}&token=${encodeURIComponent(token)}`);
      if (!S.table || S.table.code !== code || !now.game) return !S.table;
      applySnap(now);
      return at(now) !== was;
    } catch { return false; }
  }


  // ---- drawing ---------------------------------------------------------------------------

  const nameOf = id => ((G() && G().players.find(p => p.id === id)) || {}).name || '?';

  // (An answer to a tap can come after newer news, or after this page has left the room.)
  function applySnap(snap) {
    if (snap.kind === 'room' && (!S.es || S.table.code !== snap.code || ArcadeLive.older(S.snap, snap))) return;
    const before = S.snap && S.snap.game ? `${S.snap.game.turn}|${S.snap.game.left}|${S.snap.game.phase}` : null;
    S.snap = snap;
    document.documentElement.classList.toggle('adult-mode', levelInfo(snap.level).adult);
    document.body.classList.toggle('tv-screen', !!snap.isScreen);
    if (snap.kind === 'room' && !snap.game) { renderLobby(snap); return lobby().render(snap); }
    // A card drawn on the TV counts as a game being played (a kids' TV keeps its adult games open).
    if (TV && snap.game && `${snap.game.turn}|${snap.game.left}|${snap.game.phase}` !== before) ArcadeTV.played();
    if (snap.game && snap.game.phase !== 'over' && S.overShown) { S.overShown = false; S.seenCallout = 0; ArcadeEnd.clear(); }
    show('game');
    lobby().game(snap);
    if (snap.kind === 'room' && !snap.screen) {
      ArcadeLive.hostNews(snap.code, { name: snap.hostName, you: snap.youAreHost, lost: snap.lostHost });
      ArcadeLive.skipped(snap);
      ArcadeEnd.setAgain(snap.youAreHost ? playAgain : null);
    }
    renderGame();
  }

  function renderLobby(snap) {
    show('lobby');
    // The QR code is only drawn for a TV's lobby. (Drawing it finishes a moment later and would show it on a device's lobby.)
    if (!snap.screen) ArcadeQR.lobbyButton($('joinQr'), 'daredevil.html', snap.code);
    if (snap.screen && $('joinQr').dataset.code !== snap.code) { $('joinQr').dataset.code = snap.code; ArcadeQR.forGame($('joinQr'), 'daredevil.html', snap.code); }
    const lv = levelInfo(snap.level);
    $('lobbyInfo').textContent = `${lv.emoji} ${lv.label} · ${(snap.options && snap.options.length) || 'standard'} game` + (snap.drinking ? ' · 🍺 Drinking' : '');
    $('lobbyHow').textContent = !snap.isScreen ? ''
      : S.mode === 'tvpass' ? 'Scan the code with the phone you\'ll pass around, then add everyone\'s names on it. Each card shows up big here on the TV.'
        : 'Everyone scans the code with their own phone and types their name. Each card shows up big here on the TV, and on your turn you draw from your phone. Sharing a phone? Add more players on it.';
    $('lobbyCount').textContent = `(${snap.players.length})`;
    const ul = $('lobbyPlayers');
    ul.innerHTML = '';
    for (const p of snap.players) {
      const li = document.createElement('li');
      li.className = p.online ? '' : 'offline';
      li.textContent = p.name;
      const tag = text => { const t = document.createElement('span'); t.className = 'tag'; t.textContent = text; li.appendChild(t); };
      if (p.id === snap.you) tag('you');
      if (p.host) tag('host');
      if (p.on) tag(`on ${p.on}'s device`);
      // Players this phone added can be taken off again before the start.
      if ((snap.mine || []).includes(p.id) && p.id !== snap.you) {
        const x = document.createElement('button');
        x.className = 'ghost seat-x';
        x.textContent = '✕';
        x.title = `Remove ${p.name}`;
        x.style.cssText = 'margin-left:10px;padding:2px 10px';
        x.onclick = () => api(`/rooms/${snap.code}/seats/remove`, { method: 'POST', body: { ...roomCreds(), seat: p.id } }).catch(e => toast(e.message));
        li.appendChild(x);
      }
      ul.appendChild(li);
    }
    if (!snap.players.length) ul.innerHTML = '<li class="offline">Nobody yet. Scan the code to join.</li>';
    // Passing one phone around: more players on it (in a game the TV hosts).
    $('seatBox').classList.toggle('hidden', !snap.screen || snap.isScreen);
    $('hostControls').classList.toggle('hidden', !snap.youAreHost);
    $('waitHost').classList.toggle('hidden', snap.youAreHost);
    $('waitHost').textContent = snap.screen ? 'Waiting for the TV to start the game…' : 'Waiting for the host to start…';
    if (snap.youAreHost) {
      renderLevels($('lobbyLevels'), snap.level, async id => {
        if (levelInfo(id).adult && !unlocked() && !(await unlockAdult())) return;
        try { await api(`/rooms/${snap.code}/settings`, { method: 'POST', body: { ...roomCreds(), level: id }, headers: pinHeaders() }); }
        catch (e) { $('lobbyMsg').textContent = e.message; }
      });
      $('lobbyDrinkRow').classList.toggle('hidden', !lv.adult);
      $('lobbyDrinking').checked = snap.drinking;
      $('startBtn').disabled = snap.players.length < 2;
      $('startBtn').toggleAttribute('data-tv-start', snap.players.length >= 2);
      $('lobbyMsg').textContent = snap.isScreen && snap.players.length < 2 ? 'Dare Devil needs at least two players to start.' : '';
    }
  }

  function renderGame() {
    const g = G();
    const local = S.table.kind === 'local';
    const mine = local ? [] : S.snap.mine || [];
    const myTurn = g.phase !== 'over' && (local || mine.includes(g.turn));

    const strip = $('scoreStrip');
    strip.innerHTML = '';
    for (const p of g.players) {
      const li = document.createElement('li');
      li.className = p.id === g.turn ? 'now' : '';
      li.innerHTML = '<span></span><b></b>';
      li.firstChild.textContent = p.name;
      if (isAway(p.id)) li.firstChild.append(ArcadeLive.away());
      li.lastChild.textContent = p.score;
      strip.appendChild(li);
    }
    $('ruleBanner').classList.toggle('hidden', !g.rule);
    $('ruleBanner').textContent = g.rule ? `📜 ${g.rule}` : '';

    const turn = $('turnLine');
    turn.innerHTML = '';
    if (g.phase === 'over') turn.textContent = 'Game over!';
    else {
      const who = document.createElement('span');
      const you = !local && g.turn === S.snap.you && mine.length === 1;
      who.textContent = you ? 'You' : nameOf(g.turn);
      turn.append(who, you ? 'r turn' : '\'s turn');
      if (!local && waitsFor(g)) turn.append(Object.assign(document.createElement('small'), { textContent: ArcadeLive.waitFor(nameOf(g.turn), { keeps: keeps(), tv: S.snap.isScreen }) }));
    }

    const drawing = g.phase === 'draw';
    $('deckBtn').classList.toggle('hidden', !drawing);
    $('deckBtn').disabled = !myTurn;
    $('deckTap').textContent = myTurn ? (TV ? 'Press OK to draw' : 'Tap to draw') : isAway(g.turn) ? `Waiting for ${nameOf(g.turn)}…` : `${nameOf(g.turn)} is drawing…`;
    $('deckLeft').textContent = `${g.left} of ${g.total} cards left`;

    const card = g.card;
    if (card && $('dareCard').classList.contains('hidden')) cardAt = performance.now();
    $('dareCard').classList.toggle('hidden', !card);
    if (card) {
      $('dareCard').classList.toggle('bomb', card.type === 'bomb');
      $('dcEmoji').textContent = card.emoji;
      $('dcLabel').textContent = card.label;
      $('dcPts').textContent = `+${card.points}`;
      $('dcText').textContent = card.text;
      $('dcBtns').classList.toggle('hidden', !myTurn);
      $('doneBtn').textContent = `✅ Did it! +${card.points}`;
      $('chickenBtn').textContent = g.drinking ? '🐔 Chicken out (drink 3)' : '🐔 Chicken out (−1)';
      $('dcWait').textContent = myTurn ? '' : S.snap.isScreen && !isAway(g.turn) ? `${nameOf(g.turn)} says whether they did it, on their device.` : `Waiting for ${nameOf(g.turn)}…`;
    }

    timeCard(card, g, myTurn);

    $('log').innerHTML = '';
    for (const l of g.log) { const d = document.createElement('div'); d.textContent = l; $('log').appendChild(d); }
    $('log').scrollTop = $('log').scrollHeight;

    showCallouts(g);
    if (g.phase === 'over') showOver(g);
  }

  // ---- timed dares ---------------------------------------------------------------------------
  // A card that says "for 10 seconds" gets a timer: a few seconds to read it
  // first, then the countdown with the thinking tune, then the buzzer.
  const GRACE = 5;
  const timer = { key: null, run: null, grace: null };

  function stopTimer() {
    if (timer.run) timer.run.stop();
    clearInterval(timer.grace);
    timer.run = timer.grace = null;
  }

  function paintTimer(state, label, num, fraction) {
    const box = $('dcTimer');
    box.className = `dc-timer ${state}`;
    $('dctLabel').textContent = label;
    $('dctNum').textContent = num;
    $('dctFill').style.transform = `scaleX(${fraction})`;
  }

  function timeCard(card, g, myTurn) {
    const match = card && /(\d+)[- ]second/i.exec(card.text);
    const secs = match ? Math.min(120, Number(match[1])) : 0;
    const key = secs ? `${g.left}|${card.text}` : null;
    if (key === timer.key) { $('dctGo').classList.toggle('hidden', !myTurn || !timer.grace); return; }
    stopTimer();
    timer.key = key;
    $('dcTimer').classList.toggle('hidden', !secs);
    if (!secs) return;

    const start = () => {
      clearInterval(timer.grace);
      timer.grace = null;
      $('dctGo').classList.add('hidden');
      paintTimer('', 'Go!', secs, 1);
      timer.run = Blip.think(secs, {
        onTick: left => paintTimer(left <= 3 ? 'final' : '', 'Go!', left, left / secs),
        onDone: () => { timer.run = null; paintTimer('done', 'Time!', '⏰', 0); }
      });
    };
    let wait = GRACE;
    paintTimer('reading', `Read it. ${secs}-second timer starts in`, wait, 1);
    $('dctGo').classList.toggle('hidden', !myTurn);
    $('dctGo').onclick = () => { Blip.unlock(); start(); };
    timer.grace = setInterval(() => {
      wait--;
      if (wait <= 0) return start();
      paintTimer('reading', `Read it. ${secs}-second timer starts in`, wait, wait / GRACE);
    }, 1000);
  }

  let queue = Promise.resolve();
  function showCallouts(g) {
    for (const c of g.callouts) {
      if (c.n <= S.seenCallout) continue;
      S.seenCallout = c.n;
      queue = queue.then(() => new Promise(resolve => {
        $('calloutWho').textContent = c.name ? c.name.toUpperCase() : 'EVERYONE';
        $('calloutText').textContent = c.text;
        $('calloutView').classList.remove('hidden');
        const t = setTimeout(done, 4000);
        function done() { clearTimeout(t); $('calloutView').classList.add('hidden'); resolve(); }
        $('calloutOk').onclick = done;
      }));
    }
  }

  function showOver(g) {
    if (S.overShown) return;
    S.overShown = true;
    const ranked = g.players.slice().sort((a, b) => b.score - a.score);
    // The shared end window (end-window.js). A card game has no board, so no High scores.
    // In a room only the host deals again.
    ArcadeEnd.show({
      title: `${nameOf(g.winner)} is the Dare Devil!`,
      score: ranked[0] ? ranked[0].score : null,
      detail: ranked.map(p => `${p.name}${p.chickens ? ` (🐔×${p.chickens})` : ''} ${p.score}`).join(' · '),
      again: S.table.kind === 'room' && !S.snap.youAreHost ? null : playAgain,
      setup: leave,
      delay: 700
    });
    Blip.tune([[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.3]], { type: 'triangle' });
  }

  async function playAgain() {
    S.overShown = false;
    S.seenCallout = 0;
    try {
      if (S.table.kind === 'local') applySnap(await api(`/local/${S.table.id}/rematch`, { method: 'POST', headers: { 'X-Table-Token': S.table.token } }));
      else await api(`/rooms/${S.table.code}/start`, { method: 'POST', body: roomCreds() });
    } catch (e) { toast(e.message); }
  }

  async function leave() {
    stopTimer();
    timer.key = null;
    if (S.table && S.table.kind === 'room') {
      if (keeps()) ArcadeLive.saved();
      // Stop listening first: the room ending as we leave isn't news to us.
      if (S.es) { S.es.close(); S.es = null; }
      try { await api(`/rooms/${S.table.code}/leave`, { method: 'POST', body: roomCreds() }); } catch { /* gone */ }
      closeRoom();
    }
    S.table = null;
    S.snap = null;
    ArcadeEnd.clear();
    $('calloutView').classList.add('hidden');
    show('setup');
    paintLevel(S.level);
  }

  const help = Tutorial.create('daredevil', [
    {
      emoji: '😈', title: 'The goal',
      html: `<p>On your turn, <b>draw a card and do what it says</b> to score points.</p>
        <p>A <b>📜 New rule</b> card stays in play until the next rule comes up.</p>
        <p>Whoever has the most points when the deck runs out is the <b>Dare Devil</b>.</p>`
    },
    {
      emoji: '🐔', title: 'Chickening out',
      html: `<p>Don't want to? Tap <b>Chicken out</b>. You lose a point, or drink 3 sips if <b>🍺 Drinking</b> is on.</p>`
    },
    {
      emoji: '🔞', title: 'Adult decks',
      html: `<p>Adult decks turn on when you select them. Anyone can join except for kids' or teens' accounts.</p>`
    }
  ]);

  steps = SetupSteps.create($('setup'), { start: $('goBtn'), msg: $('setupMsg') });
  const onStep2 = () => steps.active && steps.step === 2 && !$('setup').classList.contains('hidden');

  // Back: from a game or a lobby to the setup, from the setup's second step to its first, and from there
  // to the arcade. It asks first when a guest's seat would be lost.
  ArcadeBack.losing(() => !!S.table && S.table.kind !== 'room' && !$('game').classList.contains('hidden') && !ArcadeEnd.has);
  ArcadeBack.setup({
    atMenu: () => !$('setup').classList.contains('hidden') && !onStep2(),
    back: () => { if (onStep2()) steps.go(1); else leave(); },
    busy: () => !$('game').classList.contains('hidden') && !ArcadeEnd.has,
    asks: losesSeat
  });

  // For the TV's screen saver (tv-idle.js): whoever's turn it is, the game waits for them, unless a card's timer is running.
  TvIdle.waits(() => (S.snap && S.snap.game && !$('game').classList.contains('hidden') && !ArcadeEnd.has && !timer.run && !timer.grace ? `${S.snap.game.turn} ${S.snap.game.left} ${S.snap.game.phase}` : null));

  // ---- wiring -------------------------------------------------------------------------------
  for (const b of $('modeSeg').querySelectorAll('[data-mode]')) b.onclick = () => setMode(b.dataset.mode);
  for (const b of $('lengthSeg').children) b.onclick = () => { S.length = b.dataset.v; for (const x of $('lengthSeg').children) x.setAttribute('aria-pressed', String(x === b)); };
  // A new name can push Start below the screen on a phone; bring it back into view,
  // above anything that covers the bottom of the page (Chrome's row of tabs).
  function showStart() {
    // On a phone's first step that's Next, which stands where Start will.
    const next = $('setup').querySelector('.steps-next');
    const r = (next && next.offsetParent ? next : $('goBtn')).getBoundingClientRect();
    const seen = window.visualViewport ? Math.min(window.innerHeight, window.visualViewport.height) : window.innerHeight;
    if (r.bottom > seen - 8) window.scrollBy(0, r.bottom - seen + 8);
  }
  $('addPlayerBtn').onclick = () => { if (S.names.length < 12) { S.names.push(''); renderNames(); showStart(); } };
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
  $('goBtn').onclick = go;
  $('deckBtn').onclick = () => { Blip.tone([300, 900], 0.15, { type: 'triangle' }); send('draw'); };
  // (On a TV the same OK that drew the card is on Did it! next: a second quick press doesn't count before anyone could read it.)
  const tooSoon = () => TV && performance.now() - cardAt < 1000;
  $('doneBtn').onclick = () => { if (tooSoon()) return; Blip.tune([[660, 0.08], [990, 0.14]], { type: 'triangle' }); send('done'); };
  $('chickenBtn').onclick = () => { Blip.tune([[500, 0.08], [380, 0.08], [300, 0.14]], { type: 'square', volume: 0.06 }); send('chicken'); };
  $('startBtn').onclick = async () => { if (window.ArcadeStats) ArcadeStats.play(); try { await api(`/rooms/${S.table.code}/start`, { method: 'POST', body: roomCreds() }); } catch (e) { $('lobbyMsg').textContent = e.message; } };
  $('lobbyDrinking').onchange = () => api(`/rooms/${S.table.code}/settings`, { method: 'POST', body: { ...roomCreds(), drinking: $('lobbyDrinking').checked } }).catch(e => toast(e.message));
  $('leaveBtn').onclick = leave;
  $('quitBtn').onclick = async () => { if (keeps() || await ask(S.snap && S.snap.isScreen ? 'End this game for everyone?' : 'Leave this game?')) leave(); };
  const addSeat = () => {
    const name = $('seatName').value.trim();
    $('seatName').value = '';
    api(`/rooms/${S.table.code}/seats`, { method: 'POST', body: { ...roomCreds(), name } }).catch(e => { $('lobbyMsg').textContent = e.message; });
  };
  $('seatAdd').onclick = addSeat;
  $('seatName').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addSeat(); } };
  if (TV) {
    // The adult games closed on this TV (Back to the family games, or nobody played for 4 hours): family mode at
    // once. An adult game on the TV ends and the setup comes back.
    document.addEventListener('arcadetv:mode', e => {
      if (!S.config) return;
      if (!e.detail.adult) {
        S.pin = '';
        const playing = !!S.snap && levelInfo(S.snap.level).adult;
        if (levelInfo(S.level).adult) S.level = 'kids';
        if (!ArcadeTV.stopAdult(playing, () => { if (playing) leave(); })) paintLevel(S.level);
      }
      renderLevels($('levelList'), S.level, pickLevel);
    });
  }
  $('helpBtn').onclick = () => help.open();
  Blip.muteButton($('muteBtn'));

  (async () => {
    try { S.config = await api('/config'); } catch { $('setupMsg').textContent = 'Could not reach the server.'; return; }
    renderLevels($('levelList'), S.level, pickLevel);
    paintLevel(S.level);
    renderNames();
    setMode(S.mode);
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem('dd.room') || 'null'); } catch { /* nothing saved */ }
    if (!saved || !saved.code) saved = null;
    // A device that joined through the link and reloads still has ?join=CODE in its address. It's
    // already in that game, so it goes straight back to its seat with no join card over it.
    const join = (new URLSearchParams(location.search).get('join') || '').toUpperCase().slice(0, 4);
    if (join && !TV && !(saved && saved.code === join)) lobby().openFromLink(join);
    // If that seat turns out to be gone (the lobby closed, or the host removed this player), the link is opened then.
    else if (join && !TV) S.skippedLink = join;
    if (saved) { S.table = saved; connect(); }
  })();
})();
