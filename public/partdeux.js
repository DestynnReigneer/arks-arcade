'use strict';

// Uh-Oh: Part Deux. The rules run on the server (partdeux/engine.js); this
// draws the table, the hand, and the overlays around them.
//
// On a TV (tv.js), the TV hosts a room as its screen and shows the table big:
// the pile, everyone's card counts and whose turn it is. Everyone plays their
// hand on their own phone, or one phone holds several players and is passed
// around (it hides the cards between turns). Hands stay on the phones, so
// the TV never plays a hand itself. On a kids' TV an adult opens the adult decks from their own device.

(() => {
  const { $, toast } = ArcadeKit;
  const TV = !!(window.ArcadeTV && ArcadeTV.on);
  // The arcade's own question card (the TV's on a TV), never the browser's confirm box.
  const ask = text => ArcadeBack.ask(text);
  const API = '/api/partdeux';
  // The one symbol each card shows; the funny names are for the pile and the log.
  const SYMBOLS = { skip: '⊘', draw2: '+2', reverse: '⇄', nope: '✋', gift: '🎁', wild: '★', wild4: '+4' };
  const KIND_NAMES = { skip: 'Skip', draw2: 'Draw Two', reverse: 'Reverse', nope: 'Nope', gift: 'Gift', wild: 'Wild', wild4: 'Wild Draw Four' };
  const COLOR_HEX = { red: '#e5383b', yellow: '#f6c90e', green: '#2fbf71', blue: '#2e86de' };

  const S = {
    config: null, level: 'kids', mode: TV ? 'tvphones' : 'local', names: [typeof ArcadeProfile !== 'undefined' && !TV ? ArcadeProfile.name() : '', ''],
    pin: TV ? '' : (() => { try { return sessionStorage.getItem('pd.pin') || ''; } catch { return ''; } })(),
    adultOk: !TV && (() => { try { return sessionStorage.getItem('pd.adultOk') === 'yes'; } catch { return false; } })(),
    table: null,       // { kind: 'local', id, token } or { kind: 'room', code, playerId, token }
    snap: null, viewer: null, es: null, seenCallout: 0, overShown: false,
    fxSeen: null, jokeSeen: null, lastWomp: 0, lastTop: null,
    slidTo: null       // the drawn card the hand's row was last slid to
  };
  const pinHeaders = () => (S.pin ? { 'X-Adult-Pin': S.pin } : {});
  const levelInfo = id => (S.config ? S.config.levels.find(l => l.id === id) : null) || { id: 'kids', label: 'Family', adult: false };
  // On a TV, adult decks need the TV's adult pass, and a kids' TV needs an adult to open them first.
  const unlocked = () => (TV ? ArcadeTV.adult() && !!S.pin : S.config && S.config.adultRequiresPin ? !!S.pin : S.adultOk);
  const G = () => S.snap && S.snap.game;
  const show = id => { for (const s of ['setup', 'lobby', 'game']) $(s).classList.toggle('hidden', s !== id); };

  async function api(path, { method = 'GET', body, headers = {} } = {}) {
    const res = await ArcadeKit.reach(API + path, {
      method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `Something went wrong (${res.status}).`), { data, status: res.status });
    return data;
  }

  // ---- setup ---------------------------------------------------------------------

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
    renderLevels($('levelList'), S.level, pickLevel);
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
      return ArcadeBack.ask('This deck is for adults only (18+). Continue?', { yes: "I'm 18 or older", no: 'Back' }).then(ok => {
        if (ok) { S.adultOk = true; try { sessionStorage.setItem('pd.adultOk', 'yes'); } catch { /* unavailable */ } }
        return ok;
      });
    }
    // Nothing to type: the arcade asks for this device's adult pass, and a kid's or a
    // teen's device is told no.
    return AdultPass.get().then(async pin => {
      const r = await api('/unlock', { method: 'POST', body: { pin } }).catch(() => ({ ok: false }));
      if (!r.ok) throw new Error('Adult games aren\'t available on this device.');
      S.pin = pin;
      try { sessionStorage.setItem('pd.pin', pin); } catch { /* unavailable */ }
      return true;
    }).catch(e => { toast(e.message); return false; });
  }

  // The lobby pieces both party card games share (party-lobby.js).
  let lobbyRef = null;
  const lobby = () => lobbyRef || (lobbyRef = PartyLobby.attach({ game: 'partdeux', title: 'Uh-Oh: Part Deux', enterRoom: r => enterRoom(r), creds: () => S.table }));

  function setMode(mode) {
    S.mode = mode;
    for (const b of $('modeSeg').querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    for (const m of ['local', 'host', 'join', 'tvphones', 'tvpass']) $(`${m}Setup`).classList.toggle('hidden', m !== mode);
    $('goBtn').textContent = mode === 'host' ? 'Create lobby' : mode === 'join' ? 'Join the game'
      : mode.startsWith('tv') ? 'Show the QR code on the TV' : 'Deal \'em';
    $('levelList').closest('.panel').classList.toggle('hidden', mode === 'join');
    lobby().mode(mode);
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
    $('addPlayerBtn').classList.toggle('hidden', S.names.length >= 8);
  }

  async function go() {
    Blip.unlock();
    $('setupMsg').textContent = '';
    const drinking = levelInfo(S.level).adult && $('drinkingOpt').checked;
    try {
      if (S.mode.startsWith('tv')) return await hostOnTv(drinking);
      if (S.mode === 'local') {
        const names = S.names.map((n, i) => n.trim() || `Player ${i + 1}`);
        if (window.ArcadeStats) ArcadeStats.play();
        const r = await api('/local', { method: 'POST', body: { names, level: S.level, drinking }, headers: pinHeaders() });
        S.table = { kind: 'local', id: r.id, token: r.token };
        S.viewer = null;
        S.seenCallout = 0;
        S.overShown = false;
        S.fxSeen = S.jokeSeen = null;
        return applySnap(r);
      }
      if (S.mode === 'host') {
        if (window.ArcadeRemoval && !(await ArcadeRemoval.mayEnter())) return;   // waiting on the admin, or banned: the card says so
        const r = await api('/rooms', { method: 'POST', body: { name: $('hostName').value, level: S.level, drinking }, headers: { ...pinHeaders(), ...lobby().headers() } });
        enterRoom(r);
        return;
      }
    } catch (e) { $('setupMsg').textContent = e.message; }
  }

  // ---- the TV hosts ------------------------------------------------------------------
  // The TV makes the room as its screen: it shows the table and starts the
  // game, and doesn't play.
  async function hostOnTv(drinking) {
    if (window.ArcadeStats) ArcadeStats.play();
    const name = (ArcadeTV.state.tv && ArcadeTV.state.tv.name) || 'TV';
    const r = await api('/rooms', { method: 'POST', body: { name, screen: true, level: S.level, drinking }, headers: pinHeaders() });
    enterRoom(r);
  }

  // ---- rooms ------------------------------------------------------------------------

  function enterRoom(r) {
    S.table = { kind: 'room', code: r.code, playerId: r.playerId, token: r.token };
    try { sessionStorage.setItem('pd.room', JSON.stringify(S.table)); } catch { /* unavailable */ }
    S.seenCallout = 0;
    S.overShown = false;
    S.fxSeen = S.jokeSeen = null;
    connect();
  }

  function connect() {
    if (S.es) S.es.close();
    const { code, playerId, token } = S.table;
    S.es = new EventSource(`${API}/rooms/${code}/events?playerId=${encodeURIComponent(playerId)}&token=${encodeURIComponent(token)}`);
    S.es.addEventListener('state', e => { S.skippedLink = ''; applySnap(JSON.parse(e.data)); });
    // The card saying who removed them and why comes from removal.js.
    S.es.addEventListener('removed', () => { closeOpen(); closeRoom(); show('setup'); if (window.ArcadeRemoval) ArcadeRemoval.out(); else toast('The host removed you from the lobby.'); });
    // The host switched the lobby to an adult level, and this device isn't signed in as an adult.
    S.es.addEventListener('moved', e => { closeOpen(); closeRoom(); show('setup'); toast(ArcadeLive.movedLine(e), 8000); });
    // The same person opened the game on another device (or in another tab), so this one is out of it.
    const moved = () => { closeOpen(); closeRoom(); for (const id of ['passCover', 'calloutView']) $(id).classList.add('hidden'); ArcadeEnd.clear(); show('setup'); ArcadeLive.elsewhere('partdeux', code, enterRoom); };
    S.es.addEventListener('taken', moved);
    // Left with Back in another tab: the seat waits for them.
    S.es.addEventListener('left', () => { closeOpen(); closeRoom(); ArcadeEnd.clear(); S.table = null; S.snap = null; show('setup'); });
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
    try { sessionStorage.removeItem('pd.room'); } catch { /* unavailable */ }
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
  // go out as a second move, which the arcade turned down ("It's not your turn.") in a message.
  let sending = false;
  async function send(body) {
    if (sending) return;
    sending = true;
    try {
      if (S.table.kind === 'local') {
        const snap = await api(`/local/${S.table.id}/act`, { method: 'POST', body: { ...body, as: body.as || S.viewer }, headers: { 'X-Table-Token': S.table.token } });
        applySnap(snap);
      } else {
        // A phone passed around plays for whoever's hand it's showing.
        applySnap(await api(`/rooms/${S.table.code}/act`, { method: 'POST', body: { ...roomCreds(), as: body.as || S.snap.as || undefined, ...body } }));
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
    const at = snap => JSON.stringify([snap.game && [snap.game.phase, snap.game.turn, snap.game.deckCount, snap.game.top && snap.game.top.id], snap.deal]);
    const { code, playerId, token } = S.table;
    try {
      const was = at(S.snap), now = await api(`/rooms/${code}?playerId=${encodeURIComponent(playerId)}&token=${encodeURIComponent(token)}`);
      if (!S.table || S.table.code !== code || !now.game) return !S.table;
      applySnap(now);
      return at(now) !== was;
    } catch { return false; }
  }


  // ---- drawing everything ----------------------------------------------------------------

  // Whose hand this screen shows: in a room, the server says (nobody's on the
  // TV, and on a phone passed around, only whoever's turn it is).
  const me = () => (S.table.kind === 'room' ? S.snap.as : S.viewer);
  const shared = () => S.table.kind === 'room' && (S.snap.mine || []).length > 1;
  const nameOf = id => ((G() && G().players.find(p => p.id === id)) || {}).name || '?';
  const myHand = () => (S.table.kind === 'room' ? G().hand : (G().hands && G().hands[S.viewer]) || []);

  // (An answer to a tap can come after newer news, or after this page has left the room.)
  function applySnap(snap) {
    if (snap.kind === 'room' && (!S.es || S.table.code !== snap.code || ArcadeLive.older(S.snap, snap))) return;
    const before = S.snap && S.snap.game ? `${S.snap.game.turn}|${S.snap.game.deckCount}|${S.snap.game.top && S.snap.game.top.id}` : null;
    // A new game starts with the device in nobody's hands. Whoever pressed "I'm ready" last in the game before
    // was still the one looking, so when a room's next game gave them the first turn, a device that holds two
    // players showed their hand with no hand-over card.
    const wasPlaying = S.snap && S.snap.game && S.snap.game.phase !== 'over';
    // The table counts its games (deal). A page that missed the end of one game and next hears from the room in
    // the middle of the following one was still playing as far as it knew; the count says it's a new game.
    const newDeal = !!S.snap && snap.deal !== undefined && S.snap.deal !== undefined && snap.deal !== S.snap.deal;
    if (snap.game && snap.game.phase !== 'over' && (!wasPlaying || newDeal)) S.viewer = null;
    S.snap = snap;
    document.documentElement.classList.toggle('adult-mode', levelInfo(snap.level).adult);
    document.body.classList.toggle('tv-screen', !!snap.isScreen);
    if (snap.kind === 'room' && !snap.game) { renderLobby(snap); return lobby().render(snap); }
    // A move on the TV's table counts as a game being played (a kids' TV keeps its adult games open).
    if (TV && snap.game && `${snap.game.turn}|${snap.game.deckCount}|${snap.game.top && snap.game.top.id}` !== before) ArcadeTV.played();
    if (snap.game && snap.game.phase !== 'over' && S.overShown) { S.overShown = false; S.seenCallout = 0; ArcadeEnd.clear(); }
    show('game');
    lobby().game(snap);
    if (snap.kind === 'room' && !snap.screen) {
      ArcadeLive.hostNews(snap.code, { name: snap.hostName, you: snap.youAreHost, lost: snap.lostHost });
      ArcadeLive.skipped(snap);
      ArcadeEnd.setAgain(snap.youAreHost ? playAgain : null);
    }
    renderGame();
    reactTo(snap.game);
  }

  // Sounds and jokes for what just happened. The first snapshot of a game only
  // sets the starting point, so joining late doesn't replay old ones.
  function reactTo(g) {
    const fx = g.fx;
    const newest = (g.jokes || []).reduce((n, j) => Math.max(n, j.n), 0);
    if (S.fxSeen === null || (fx && fx.n < S.fxSeen)) S.fxSeen = fx ? fx.n : 0;
    if (S.jokeSeen === null || newest < S.jokeSeen) S.jokeSeen = newest;
    if (fx && fx.n > S.fxSeen) {
      S.fxSeen = fx.n;
      if (fx.kind === 'reverse') Blip.backup();
      else if (['skip', 'draw2', 'wild4', 'penalty', 'caught'].includes(fx.kind)) {
        // Now and then, never back to back: it's funnier when it's a surprise.
        const now = Date.now();
        if ((fx.kind === 'caught' || Math.random() < 0.5) && now - S.lastWomp > 6000) { S.lastWomp = now; Blip.womp(); }
      } else if (fx.kind === 'nope') Blip.tone([300, 900], 0.18, { type: 'triangle', volume: 0.1 });
    }
    for (const j of g.jokes || []) {
      if (j.n <= S.jokeSeen) continue;
      S.jokeSeen = j.n;
      ArcadeKit.joke(j.setup, j.punch);
    }
  }

  function renderLobby(snap) {
    show('lobby');
    // The QR code is only drawn for a TV's lobby. (Drawing it finishes a moment later and would show it on a device's lobby.)
    if (!snap.screen) ArcadeQR.lobbyButton($('joinQr'), 'partdeux.html', snap.code);
    if (snap.screen && $('joinQr').dataset.code !== snap.code) { $('joinQr').dataset.code = snap.code; ArcadeQR.forGame($('joinQr'), 'partdeux.html', snap.code); }
    const lv = levelInfo(snap.level);
    $('lobbyInfo').textContent = `Deck: ${lv.emoji} ${lv.label}` + (snap.drinking ? ' · 🍺 Drinking' : '');
    $('lobbyHow').textContent = !snap.isScreen ? ''
      : S.mode === 'tvpass' ? 'Scan the code with the phone you\'ll pass around, then add everyone\'s names on it. The table shows up here on the TV, and the phone shows each person their own cards on their turn.'
        : 'Everyone scans the code with their own phone and types their name. Your cards stay on your phone, and the table shows up here on the TV. Sharing a phone? Add more players on it.';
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
        try {
          await api(`/rooms/${snap.code}/settings`, { method: 'POST', body: { ...roomCreds(), level: id }, headers: pinHeaders() });
        } catch (e) { $('lobbyMsg').textContent = e.message; }
      });
      $('lobbyDrinkRow').classList.toggle('hidden', !lv.adult);
      $('lobbyDrinking').checked = snap.drinking;
      $('startBtn').disabled = snap.players.length < 2;
      $('startBtn').toggleAttribute('data-tv-start', snap.players.length >= 2);
      $('lobbyMsg').textContent = snap.isScreen && snap.players.length < 2 ? 'Uh-Oh needs at least two players to start.' : '';
    }
  }

  function cardEl(c) {
    const el = document.createElement('div');
    el.className = `card ${c.color || 'wild'}`;
    const sym = c.kind === 'num' ? String(c.value) : SYMBOLS[c.kind];
    el.innerHTML = '<span class="corner tl"></span><span class="oval"><span class="sym"></span></span><span class="corner br"></span>';
    const big = el.querySelector('.sym');
    big.textContent = sym;
    if (c.kind === 'draw2' || c.kind === 'wild4') big.classList.add('wide');
    if (c.kind === 'nope' || c.kind === 'gift') big.classList.add('emoji');
    for (const corner of el.querySelectorAll('.corner')) corner.textContent = sym;
    el.title = c.kind === 'num' ? `${c.color} ${c.value}` : `${KIND_NAMES[c.kind]} · ${c.name}: ${c.rule}`;
    return el;
  }

  // A row that slides sideways says where there's more: .more-l and .more-r fade that edge (partdeux.css), and the
  // table shows a small arrow while there's more to the right.
  function markEdges(el) {
    const max = el.scrollWidth - el.clientWidth;
    el.classList.toggle('more-l', max > 1 && el.scrollLeft > 1);
    el.classList.toggle('more-r', max > 1 && el.scrollLeft < max - 1);
  }
  $('opponents').addEventListener('scroll', () => markEdges($('opponents')), { passive: true });

  // Overlap the hand just enough to fit the row; scroll if it still won't.
  function fitHand(hand, n) {
    const w = hand.firstElementChild ? hand.firstElementChild.offsetWidth : 72;
    const room = hand.clientWidth - 16;
    const gap = n > 1 ? Math.max(-w * 0.62, Math.min(6, (room - w * n) / (n - 1))) : 0;
    hand.style.setProperty('--gap', `${gap}px`);
  }

  function renderGame() {
    const g = G();
    const local = S.table.kind === 'local';

    // One phone: hide the hand until the right person has it. A phone passed
    // around in a room does the same, on the turns of the players it holds.
    const passing = local || (shared() && S.snap.mine.includes(g.turn));
    const covered = passing && g.phase !== 'over' && g.turn !== S.viewer;
    if (covered) {
      // Nothing stays open over the hand-over card: a card's sheet opened while a move was on its way, or a
      // picker, would sit on top of it with the last player's cards in it. A picker is canceled the way its
      // own Cancel does it, so the tap that's waiting on it ends.
      closeOpen();
      $('passTitle').textContent = `Pass the device to ${nameOf(g.turn)}`;
      const forgot = g.vulnerable && g.vulnerable !== g.turn;
      $('passCatch').classList.toggle('hidden', !forgot);
      if (forgot) {
        $('passCatchText').textContent = `🚨 ${nameOf(g.vulnerable)} has one card and never said "Uh-Oh!"`;
        $('passCatchBtn').textContent = `Catch ${nameOf(g.vulnerable)}! (+2 cards)`;
        $('passCatchBtn').onclick = () => send({ action: 'catch', as: g.turn, target: g.vulnerable });
      }
      $('passReady').onclick = () => { S.viewer = g.turn; $('passCover').classList.add('hidden'); renderGame(); };
      $('passCover').classList.remove('hidden');
    } else {
      $('passCover').classList.add('hidden');
    }

    // While the hand-over card is up, this screen is nobody's: no hand is drawn under the card, which is
    // see-through. (It used to keep the last player's hand there, or in a room the next player's, until
    // "I'm ready" was pressed.)
    const viewer = covered ? null : me();
    const myTurn = g.phase !== 'over' && g.turn === viewer && (!shared() || S.viewer === g.turn);

    // Everyone else around the table
    const opp = $('opponents');
    opp.innerHTML = '';
    for (const p of g.players) {
      if (p.id === viewer) continue;
      const li = document.createElement('li');
      li.className = (p.id === g.turn ? 'now' : '') + (p.cards === 1 ? ' one' : '');
      li.innerHTML = '<span class="av"></span><span class="who"></span><span class="count"></span>';
      li.querySelector('.av').textContent = (p.name.trim()[0] || '?').toUpperCase();
      li.querySelector('.who').textContent = p.name;
      if (isAway(p.id)) li.querySelector('.who').append(ArcadeLive.away());
      li.querySelector('.count').textContent = p.cards;
      if (p.cards === 1) li.insertAdjacentHTML('beforeend', '<span class="alert">UH-OH!</span>');
      if (g.vulnerable === p.id && viewer && !local) {
        const b = document.createElement('button');
        b.textContent = 'Catch!';
        b.onclick = () => send({ action: 'catch', target: p.id });
        li.appendChild(b);
      }
      opp.appendChild(li);
    }
    // A row too long for its box slides sideways: bring whoever's playing into view, and mark which edges have more.
    const now = opp.querySelector('li.now');
    if (now && opp.scrollWidth > opp.clientWidth + 1) {
      const l = now.offsetLeft - opp.offsetLeft, r = l + now.offsetWidth;
      if (l < opp.scrollLeft || r > opp.scrollLeft + opp.clientWidth) opp.scrollLeft = l - 16;
    }
    markEdges(opp);

    // The two piles, and what's in play
    const discard = $('discard');
    discard.innerHTML = '';
    if (g.top) discard.appendChild(cardEl(g.top));
    const topId = g.top && g.top.id;
    discard.classList.toggle('fresh', S.lastTop !== null && topId !== S.lastTop);
    S.lastTop = topId;
    const last = $('lastPlay');
    last.textContent = '';
    if (g.top && g.top.kind !== 'num') {
      const b = document.createElement('b');
      b.textContent = `${g.top.emoji} ${g.top.name}`;
      last.append(b, document.createElement('br'), g.top.quip || '');
    }
    $('deckCount').textContent = `${g.deckCount} cards`;
    $('dirArrow').classList.toggle('ccw', g.dir < 0);
    $('colorChip').style.setProperty('--now', COLOR_HEX[g.color] || '#fff');
    $('colorChip').textContent = g.color || '';
    $('latest').textContent = g.log.length ? g.log[g.log.length - 1] : '';
    $('pendingBanner').classList.toggle('hidden', !g.pendingDraw);
    $('pendingBanner').textContent = g.pendingDraw ? `+${g.pendingDraw} waiting for ${myTurn ? 'you' : nameOf(g.turn)}! Draw, or bounce it with a ✋ Nope.` : '';

    // My side: a big "your turn" when it is
    const cards = viewer ? myHand() : [];
    const playable = new Set(local ? playableLocal(g, cards) : g.playable);
    $('myArea').classList.toggle('myturn', myTurn);
    $('turnLine').textContent = g.phase === 'over' ? `${nameOf(g.winner)} wins! 🏆`
      : myTurn ? `✨ YOUR TURN${local || shared() ? `, ${nameOf(viewer).toUpperCase()}` : ''} ✨`
        : S.snap.isScreen ? `${nameOf(g.turn).toUpperCase()}'S TURN`
          : `Waiting for ${nameOf(g.turn)}…`;
    $('turnHint').textContent = g.phase === 'over' ? ''
      : S.table.kind === 'room' && waitsFor(g) ? ArcadeLive.waitFor(nameOf(g.turn), { keeps: keeps(), tv: S.snap.isScreen })
      : S.snap.isScreen && isAway(g.turn) ? `Waiting for ${nameOf(g.turn)}…`
      : S.snap.isScreen ? (g.pendingDraw ? `+${g.pendingDraw} waiting for ${nameOf(g.turn)}!` : `${nameOf(g.turn)} is playing on their device.`)
      : !viewer ? 'Your cards show up when it\'s your turn.'
      : !myTurn ? `${cards.length} card${cards.length === 1 ? '' : 's'} in your hand`
        : g.pendingDraw ? `Take the +${g.pendingDraw}, or play a ✋ Nope to bounce it.`
          : g.drew ? 'You drew one that fits. Play it, or keep it.'
            : playable.size ? `Play a lit-up card: match ${g.color} or ${g.top.kind === 'num' ? `the ${g.top.value}` : 'the symbol'}.`
              : 'Nothing fits. Draw a card.';

    const hand = $('hand');
    const slidAt = hand.scrollLeft;
    hand.innerHTML = '';
    hand.classList.toggle('myturn', myTurn);
    let drawn = null;
    for (const c of cards) {
      const el = cardEl(c);
      if (myTurn && g.drew === c.id) drawn = el;
      if (myTurn && playable.has(c.id)) el.classList.add('ok');
      el.onclick = () => tapCard(c, myTurn && playable.has(c.id));
      hand.appendChild(el);
    }
    fitHand(hand, cards.length);
    // A drawn card that fits is the last one in the hand, and a big hand's row slides sideways: the row is
    // slid (the page isn't) until that card is whole inside it.
    // That's done once for each drawn card. On a later redraw (anything new from the room redraws the hand) the
    // row goes back to where the player left it, so looking back through the other cards isn't undone.
    if (!g.drew) S.slidTo = null;
    if (drawn && S.slidTo === g.drew) hand.scrollLeft = slidAt;
    else if (drawn) {
      S.slidTo = g.drew;
      const row = hand.getBoundingClientRect(), box = drawn.getBoundingClientRect();
      if (box.right > row.right - 8) hand.scrollLeft += box.right - (row.right - 8);
      else if (box.left < row.left + 8) hand.scrollLeft -= row.left + 8 - box.left;
    }

    const handSize = cards.length;
    $('uhohBtn').classList.toggle('hidden', !(myTurn && handSize === 2 && g.calledUhOh !== viewer));
    $('drawBtn').classList.toggle('hidden', !!g.drew);
    $('drawBtn').disabled = !myTurn;
    $('drawBtn').textContent = g.pendingDraw && myTurn ? `Draw ${g.pendingDraw}` : 'Draw a card';
    $('drawPile').disabled = !myTurn || !!g.drew;
    $('drawPile').classList.toggle('nudge', myTurn && !g.drew && !playable.size);
    $('keepBtn').classList.toggle('hidden', !(myTurn && g.drew));

    $('log').innerHTML = '';
    for (const l of g.log) { const d = document.createElement('div'); d.textContent = l; $('log').appendChild(d); }
    $('log').scrollTop = $('log').scrollHeight;

    showCallouts(g);
    if (g.phase === 'over') showOver(g);
  }

  // A Gift gives away one of your other cards, so it can't be the last one in your hand.
  const lastGift = (c, cards) => c.kind === 'gift' && cards.length === 1;
  // On one phone the server sends every hand; work out what can be played here.
  function playableLocal(g, cards) {
    if (g.phase === 'over' || g.turn !== S.viewer) return [];
    return cards.filter(c => {
      if (g.drew && g.drew !== c.id) return false;
      if (g.pendingDraw) return c.kind === 'nope';
      if (lastGift(c, cards)) return false;
      if (c.kind === 'wild' || c.kind === 'wild4') return true;
      if (c.color === g.color) return true;
      if (c.kind === 'num') return g.top.kind === 'num' && g.top.value === c.value;
      return c.kind === g.top.kind;
    }).map(c => c.id);
  }

  // Tap a playable card to play it. Tap any other card to see what it does.
  // A card with a picker (a wild's color, a gift's card and who gets it) is only sent if it's still that
  // player's hand when the picker is answered: a move still on its way when the picker opened can pass the
  // turn meanwhile, and the card would go out for a hand that's gone (the arcade answered 400).
  let picking = false;
  async function tapCard(c, canPlay) {
    Blip.unlock();
    if (!canPlay) return openSheet(c);
    if (sending || picking) return;
    const stillMine = () => (myHand() || []).some(x => x.id === c.id);
    if (c.kind === 'wild' || c.kind === 'wild4' || c.kind === 'gift') {
      picking = true;
      try { return await pickThenPlay(c, stillMine); } finally { picking = false; }
    }
    return pickThenPlay(c, stillMine);
  }
  async function pickThenPlay(c, stillMine) {
    if (c.kind === 'wild' || c.kind === 'wild4') {
      const color = await pickColor();
      if (!color || !stillMine()) return;
      Blip.tone(520, 0.08, { type: 'triangle' });
      return send({ action: 'play', cardId: c.id, color });
    }
    if (c.kind === 'gift') {
      const pickedGift = await pickGift(c);
      if (!pickedGift || !stillMine()) return;
      return send({ action: 'play', cardId: c.id, ...pickedGift });
    }
    Blip.tone(c.kind === 'num' ? 560 : 700, 0.06, { type: 'triangle', volume: 0.1 });
    send({ action: 'play', cardId: c.id });
  }

  function openSheet(c) {
    const box = $('sheetCard');
    box.innerHTML = '';
    box.appendChild(cardEl(c));
    $('sheetName').textContent = c.kind === 'num' ? `${c.color} ${c.value}` : `${c.emoji} ${c.name}`;
    $('sheetQuip').textContent = c.quip || '';
    $('sheetRule').textContent = c.rule;
    const g = G();
    $('sheetWhy').textContent = g.turn !== me() ? '' : g.pendingDraw ? 'Right now only a Nope can bounce the draw.'
      : g.drew && g.drew !== c.id ? 'After drawing you can only play the card you drew.'
      : lastGift(c, myHand()) ? 'You don\'t have another card to give, so draw one.'
      : 'This one doesn\'t match the color or number right now.';
    $('cardSheet').classList.remove('hidden');
  }

  function pickColor() {
    return new Promise(resolve => {
      const row = $('colorRow');
      row.innerHTML = '';
      for (const color of ['red', 'yellow', 'green', 'blue']) {
        const b = document.createElement('button');
        b.className = color;
        b.textContent = color;
        b.onclick = () => { $('colorPick').classList.add('hidden'); resolve(color); };
        row.appendChild(b);
      }
      $('colorCancel').onclick = () => { $('colorPick').classList.add('hidden'); resolve(null); };
      $('colorPick').classList.remove('hidden');
    });
  }

  // Putting the Gift picker or a card's sheet away takes the cards out of it too.
  function closeGift() { $('giftPick').classList.add('hidden'); $('giftCards').innerHTML = ''; }
  function closeSheet() {
    $('cardSheet').classList.add('hidden');
    $('sheetCard').innerHTML = '';
    for (const id of ['sheetName', 'sheetQuip', 'sheetRule']) $(id).textContent = '';
  }
  // A card's sheet and the pickers, put away from outside: when the hand-over card comes up, and on the way
  // back to the setup (Back, or the host taking this player out), where one left open stayed over the setup.
  // A picker goes the way its own Cancel does it, so the tap that's waiting on it ends.
  function closeOpen() {
    closeSheet();
    if (!$('colorPick').classList.contains('hidden')) $('colorCancel').click();
    if (!$('giftPick').classList.contains('hidden')) $('giftCancel').click();
  }

  function pickGift(giftCard) {
    return new Promise(resolve => {
      const others = myHand().filter(c => c.id !== giftCard.id);
      if (!others.length) { toast('You need another card to give away.'); resolve(null); return; }
      let chosen = null;
      const cards = $('giftCards');
      cards.innerHTML = '';
      for (const c of others) {
        const el = cardEl(c);
        el.onclick = () => { chosen = c.id; for (const x of cards.children) x.classList.remove('pick'); el.classList.add('pick'); };
        cards.appendChild(el);
      }
      const targets = $('giftTargets');
      targets.innerHTML = '';
      for (const p of G().players) {
        if (p.id === me() || p.noGift) continue;
        const b = document.createElement('button');
        b.className = 'ghost';
        b.textContent = `🎁 Give it to ${p.name}`;
        b.onclick = () => {
          if (!chosen) { toast('Pick a card first.'); return; }
          closeGift();
          resolve({ giftCardId: chosen, target: p.id });
        };
        targets.appendChild(b);
      }
      $('giftCancel').onclick = () => { closeGift(); resolve(null); };
      $('giftPick').classList.remove('hidden');
    });
  }

  // Drinking mode: new party rules pop up one at a time.
  let calloutQueue = Promise.resolve();
  function showCallouts(g) {
    for (const c of g.callouts) {
      if (c.n <= S.seenCallout) continue;
      S.seenCallout = c.n;
      calloutQueue = calloutQueue.then(() => new Promise(resolve => {
        $('calloutWho').textContent = c.name ? c.name.toUpperCase() : 'EVERYONE';
        $('calloutText').textContent = c.text;
        $('calloutView').classList.remove('hidden');
        Blip.tune([[392, 0.1], [523, 0.15]], { type: 'triangle', volume: 0.08 });
        const t = setTimeout(done, 4000);
        function done() { clearTimeout(t); $('calloutView').classList.add('hidden'); resolve(); }
        $('calloutOk').onclick = done;
      }));
    }
  }

  function showOver(g) {
    if (S.overShown) return;
    S.overShown = true;
    const iWon = g.winner === me() || S.table.kind === 'local' || S.snap.isScreen;
    // The shared end window (end-window.js). A card game has no board, so no score and no High scores.
    // In a room only the host deals again.
    ArcadeEnd.show({
      title: `${nameOf(g.winner)} wins!`,
      detail: g.players.filter(p => p.id !== g.winner).map(p => `${p.name}: ${p.cards} left`).join(' · '),
      again: S.table.kind === 'room' && !S.snap.youAreHost ? null : playAgain,
      setup: leave,
      delay: 900
    });
    if (iWon) Blip.tune([[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.3]], { type: 'triangle' });
  }

  async function playAgain() {
    S.overShown = false;
    S.seenCallout = 0;
    S.fxSeen = S.jokeSeen = null;
    try {
      if (S.table.kind === 'local') {
        S.viewer = null;
        applySnap(await api(`/local/${S.table.id}/rematch`, { method: 'POST', headers: { 'X-Table-Token': S.table.token } }));
      } else {
        await api(`/rooms/${S.table.code}/start`, { method: 'POST', body: roomCreds() });
      }
    } catch (e) { toast(e.message); }
  }

  async function leave() {
    S.viewer = null;
    closeOpen();
    if (S.table && S.table.kind === 'room') {
      if (keeps()) ArcadeLive.saved();
      // Stop listening first: the room ending as we leave isn't news to us.
      if (S.es) { S.es.close(); S.es = null; }
      try { await api(`/rooms/${S.table.code}/leave`, { method: 'POST', body: roomCreds() }); } catch { /* gone anyway */ }
      closeRoom();
    }
    S.table = null;
    S.snap = null;
    ArcadeEnd.clear();
    for (const id of ['passCover', 'calloutView']) $(id).classList.add('hidden');
    show('setup');
    paintLevel(S.level);
  }

  // ---- how to play --------------------------------------------------------------------------

  const help = Tutorial.create('partdeux', [
    {
      emoji: '🎯', title: 'The goal',
      html: `<p>Be the first to get rid of <b>all your cards</b>.</p>
        <p>On your turn, play a card that matches the top of the pile by <b>color</b>, <b>number</b> or <b>symbol</b>.</p>
        <p>Can't play? <b>Draw a card.</b> If it fits, you can play it right away, or keep it and end your turn.</p>`
    },
    {
      emoji: '😂', title: 'The action cards',
      html: `<p>Every deck gives them different funny names, but the <b>symbol in the middle</b> always says what they do.</p>
        <table>
          <tr><td>⊘ Skip</td><td>The next player misses a turn.</td></tr>
          <tr><td>+2</td><td>The next player draws 2 and misses a turn.</td></tr>
          <tr><td>⇄ Reverse</td><td>Turn order flips. Beep, beep!</td></tr>
          <tr><td>✋ Nope</td><td>Bounce a +2 or +4 on to the next player.</td></tr>
          <tr><td>🎁 Gift</td><td>Give one of your cards to any player.</td></tr>
          <tr><td>★ Wild</td><td>Play it on anything and pick the color.</td></tr>
          <tr><td>+4 Wild</td><td>Play it on anything and pick the color. The next player draws 4 and misses a turn.</td></tr>
        </table>
        <div class="tut-tip">Tap a card you can't play to see what it does.</div>`
    },
    {
      emoji: '🚨', title: 'Say "Uh-Oh!"',
      html: `<p>Down to two cards? Tap <b>Say "Uh-Oh!"</b> before you play one.</p>
        <p>Forget, and anyone can <b>catch</b> you before the next player goes. Then you draw 2.</p>`
    },
    {
      emoji: '🍺', title: 'Adult decks',
      html: `<p>Cheeky, Spicy and Filthy decks have naughtier card names, and you can turn on <b>🍺 Drinking</b>.</p>
        <p>Drink a sip for every card you're forced to draw, and two when you're caught. When someone wins, everyone else drinks.</p>`
    }
  ]);

  // Back: from a game, its results or a room's lobby to the setup screen (asking first when a guest's seat would be
  // lost), and from there to the arcade. A picker or a card's sheet closes first.
  ArcadeBack.losing(() => !!S.table && S.table.kind !== 'room' && !$('game').classList.contains('hidden') && !ArcadeEnd.has);
  ArcadeBack.setup({
    atMenu: () => !$('setup').classList.contains('hidden'),
    back: leave,
    busy: () => !$('game').classList.contains('hidden') && !ArcadeEnd.has,
    asks: losesSeat,
    close: () => { const up = ['cardSheet', 'colorPick', 'giftPick'].some(id => !$(id).classList.contains('hidden')); closeOpen(); return up; }
  });

  // For the TV's screen saver (tv-idle.js): whoever's turn it is, the game waits for them.
  TvIdle.waits(() => (S.snap && S.snap.game && !$('game').classList.contains('hidden') && !ArcadeEnd.has ? `${S.snap.game.turn} ${S.snap.game.deckCount} ${S.snap.game.top && S.snap.game.top.id}` : null));

  // ---- wiring ---------------------------------------------------------------------------------

  for (const b of $('modeSeg').querySelectorAll('[data-mode]')) b.onclick = () => setMode(b.dataset.mode);
  // A new name can push Start below the screen on a phone; bring it back into view,
  // above anything that covers the bottom of the page (Chrome's row of tabs).
  function showStart() {
    const r = $('goBtn').getBoundingClientRect();
    const seen = window.visualViewport ? Math.min(window.innerHeight, window.visualViewport.height) : window.innerHeight;
    if (r.bottom > seen - 8) window.scrollBy(0, r.bottom - seen + 8);
  }
  $('addPlayerBtn').onclick = () => { if (S.names.length < 8) { S.names.push(''); renderNames(); showStart(); } };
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
  // A phone turned sideways: the choices in two columns and the start button at the bottom of the screen (setup-steps.js).
  SetupSteps.create($('setup'), { start: $('goBtn'), msg: $('setupMsg'), phone: false, single: true });
  $('drawBtn').onclick = () => { Blip.tone(330, 0.06, { type: 'triangle' }); send({ action: 'draw' }); };
  $('drawPile').onclick = () => $('drawBtn').click();
  $('keepBtn').onclick = () => send({ action: 'pass' });
  $('uhohBtn').onclick = () => { Blip.tune([[880, 0.08], [660, 0.08], [880, 0.12]], { type: 'square', volume: 0.07 }); send({ action: 'uhoh' }); };
  $('sheetClose').onclick = closeSheet;
  $('startBtn').onclick = async () => { if (window.ArcadeStats) ArcadeStats.play(); try { await api(`/rooms/${S.table.code}/start`, { method: 'POST', body: roomCreds() }); } catch (e) { $('lobbyMsg').textContent = e.message; } };
  $('lobbyDrinking').onchange = () => api(`/rooms/${S.table.code}/settings`, { method: 'POST', body: { ...roomCreds(), drinking: $('lobbyDrinking').checked } }).catch(e => toast(e.message));
  $('leaveBtn').onclick = leave;
  $('quitBtn').onclick = async () => { if (keeps() || await ask(S.snap && S.snap.isScreen ? 'End this game for everyone?' : 'Leave this game?')) leave(); };
  $('passLeave').onclick = async () => { if (keeps() || await ask('Leave this game?')) leave(); };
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
  addEventListener('resize', () => { if (G()) { fitHand($('hand'), $('hand').children.length); markEdges($('opponents')); } });

  // ---- boot ---------------------------------------------------------------------------------------
  (async () => {
    try { S.config = await api('/config'); } catch { $('setupMsg').textContent = 'Could not reach the server.'; return; }
    renderLevels($('levelList'), S.level, pickLevel);
    paintLevel(S.level);
    renderNames();
    setMode(S.mode);
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem('pd.room') || 'null'); } catch { /* nothing saved */ }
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
