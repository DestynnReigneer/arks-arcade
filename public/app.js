// Wordless. On a TV (tv.js), it's played with the remote: the arrows move
// along the keyboard on the screen and OK types the letter (or presses
// Enter or ⌫ on it). On a kids' TV an adult opens the adult themes from their own device.
(function() {
  const TV = !!(window.ArcadeTV && ArcadeTV.on);
  const MAX_GUESSES = 6;
  const MAX_HINTS = 3;
  const THEME_KEY = 'wordless_theme_v2';
  const DIFFICULTY_KEY = 'wordless_difficulty';

  // Difficulty picks the answer by length: short words for little kids, long
  // ones for show-offs. Each has its own leaderboard, so a five-year-old's
  // Easy win never has to sit under somebody's Ludicrous score.
  // Must match DIFFICULTIES in server.js.
  const DIFFICULTIES = {
    easy:      { label: 'Easy',      emoji: '🐣', min: 3, max: 4,  blurb: 'Short words, 3–4 letters' },
    normal:    { label: 'Normal',    emoji: '🙂', min: 5, max: 6,  blurb: '5–6 letters' },
    hard:      { label: 'Hard',      emoji: '🔥', min: 7, max: 8,  blurb: '7–8 letters' },
    ludicrous: { label: 'Ludicrous', emoji: '🤯', min: 9, max: 10, blurb: '9–10 letters. Good luck.' }
  };

  // Must match SCORING constants in db.js
  const SCORING = {
    BASE: 1000,
    GUESS_PENALTY: 120,
    HINT_PENALTY: 150,
    SPEED_BONUS_MAX: 300,
    SPEED_BONUS_PER_SEC: 3
  };
  // The Points chart in the top bar's menu (points.js) shows these.
  window.WordlessScoring = SCORING;

  function computeScoreClient({ won, guesses, hintsUsed, elapsedMs }) {
    if (!won) return 0;
    const guessPenalty = Math.max(0, guesses - 1) * SCORING.GUESS_PENALTY;
    const hintPenalty = Math.max(0, hintsUsed) * SCORING.HINT_PENALTY;
    const elapsedSec = Math.max(0, elapsedMs) / 1000;
    const speedBonus = Math.max(0, Math.round(SCORING.SPEED_BONUS_MAX - elapsedSec * SCORING.SPEED_BONUS_PER_SEC));
    const raw = SCORING.BASE - guessPenalty - hintPenalty + speedBonus;
    return Math.max(0, Math.round(raw / 10) * 10);
  }

  function safeStorageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function safeStorageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* unavailable */ }
  }

  // ---- State ----
  let themes = [];
  let currentTheme = null;
  let difficulty = DIFFICULTIES[safeStorageGet(DIFFICULTY_KEY)] ? safeStorageGet(DIFFICULTY_KEY) : 'normal';
  let answer = "";
  let wordLen = 5;
  let guesses = [];
  let guessSlots = [];
  let revealedSlots = [];
  let revealedLetters = [];
  let hintsRemaining = MAX_HINTS;
  let hintsUsed = 0;
  // The puzzle's category and hint ladder, fetched when a word is picked.
  let puzzle = { category: null, clue: null, endsLike: null };
  let puzzleToken = 0;
  let gameOver = false;
  // True while a guess's tiles are turning over. Keys wait until it's done: the
  // guess is already counted, so an Enter pressed meanwhile used to send the same
  // guess again on the next row and use up a try.
  let revealing = false;
  let revealTimer = null;
  let startTime = 0;
  // The hints used on this word, in order: { kind: 'clue' | 'ends' } or { kind: 'letter', at }.
  let hintsGiven = [];
  let lastResult = null;

  // ---- DOM refs ----
  const board = document.getElementById('board');
  const keyboardEl = document.getElementById('keyboard');
  const messageEl = document.getElementById('message');
  const newGameBtn = document.getElementById('newGameBtn');
  const themeSelect = document.getElementById('themeSelect');
  const suggestThemeBtn = document.getElementById('suggestThemeBtn');
  const subtitleEl = document.getElementById('subtitle');
  const titleEmojiEl = document.getElementById('titleEmoji');
  const hintBtn = document.getElementById('hintBtn');
  const hintCountEl = document.getElementById('hintCount');
  const puzzleTitleEl = document.getElementById('puzzleTitle');
  const puzzleCategoryEl = document.getElementById('puzzleCategory');
  const hintListEl = document.getElementById('hintList');
  const leaderboardBtn = document.getElementById('leaderboardBtn');
  const helpBtn = document.getElementById('helpBtn');
  hintBtn.dataset.tvUp = newGameBtn.dataset.tvUp = '#helpBtn';


  const leaderboardOverlay = document.getElementById('leaderboardOverlay');
  const leaderboardThemeFilter = document.getElementById('leaderboardThemeFilter');
  const leaderboardDifficultyFilter = document.getElementById('leaderboardDifficultyFilter');
  const difficultyOverlay = document.getElementById('difficultyOverlay');
  const difficultyChoices = document.getElementById('difficultyChoices');
  const difficultyNote = document.getElementById('difficultyNote');
  const difficultyBtn = document.getElementById('difficultyBtn');
  const difficultyLabel = document.getElementById('difficultyLabel');
  const leaderboardList = document.getElementById('leaderboardList');
  const closeLeaderboardBtn = document.getElementById('closeLeaderboardBtn');

  const themeRequestOverlay = document.getElementById('themeRequestOverlay');
  const themeRequestForm = document.getElementById('themeRequestForm');
  const requestTopicInput = document.getElementById('requestTopicInput');
  const requestNoteInput = document.getElementById('requestNoteInput');
  const requestByInput = document.getElementById('requestByInput');
  const themeRequestError = document.getElementById('themeRequestError');
  const themeRequestThanks = document.getElementById('themeRequestThanks');
  const closeThemeRequestBtn = document.getElementById('closeThemeRequestBtn');

  const KEY_ROWS = [
    // Delete top right, Enter bottom right: where thumbs expect them.
    [..."qwertyuiop".split(""), "back"],
    "asdfghjkl".split(""),
    [..."zxcvbnm".split(""), "enter"]
  ];

  // ---- API helpers ----
  // (With no connection the browser's own error is "Failed to fetch".)
  const reach = (url, options) => fetch(url, options).catch(() => { throw Object.assign(new Error('That didn\'t work. Try again in a moment.'), { noAnswer: true }); });
  async function apiGet(url, headers) {
    const res = await reach(url, headers ? { headers } : undefined);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Request failed');
    return res.json();
  }
  // keepalive: it finishes even when the page closes. limit: how long to wait for an answer, in milliseconds.
  async function apiPost(url, body, { keepalive = false, limit = 0 } = {}) {
    const stop = limit ? new AbortController() : null, timer = stop ? setTimeout(() => stop.abort(), limit) : 0;
    try {
      const res = await reach(url, {
        method: 'POST', keepalive, ...(stop ? { signal: stop.signal } : {}),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Request failed');
      return data;
    } finally { clearTimeout(timer); }
  }
  // ---- Adult themes ----
  // Hidden until unlocked with an adult's ARKS ID adult pass. Remembered for this browser tab only.
  const adult = {
    on: !TV && (() => { try { return sessionStorage.getItem('wordless.adult') === 'on'; } catch { return false; } })(),
    pin: TV ? '' : (() => { try { return sessionStorage.getItem('wordless.adultPin') || ''; } catch { return ''; } })(),
    requiresPin: false
  };
  const adultQuery = sep => (adult.on ? `${sep}adult=1` : '');
  const adultHeaders = () => (adult.on && adult.pin ? { 'X-Adult-Pin': adult.pin } : undefined);

  function setAdult(on, pin = '') {
    adult.on = on;
    adult.pin = on ? pin : '';
    try {
      if (on) { sessionStorage.setItem('wordless.adult', 'on'); sessionStorage.setItem('wordless.adultPin', adult.pin); }
      else { sessionStorage.removeItem('wordless.adult'); sessionStorage.removeItem('wordless.adultPin'); }
    } catch { /* private mode */ }
    document.getElementById('adultBtn').classList.toggle('on', on);
    document.documentElement.classList.toggle('adult-mode', on);
  }

  // ---- Theme select / skin ----
  function populateThemeSelect() {
    themeSelect.innerHTML = "";
    const builtinGroup = document.createElement('optgroup');
    builtinGroup.label = "Built-in";
    const customGroup = document.createElement('optgroup');
    customGroup.label = "Custom";
    const adultGroup = document.createElement('optgroup');
    adultGroup.label = "🔞 Adult";
    themes.forEach(t => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = `${t.emoji} ${t.label}`;
      (t.adult ? adultGroup : t.builtin ? builtinGroup : customGroup).appendChild(opt);
    });
    themeSelect.appendChild(builtinGroup);
    if (customGroup.children.length) themeSelect.appendChild(customGroup);
    if (adultGroup.children.length) themeSelect.appendChild(adultGroup);
  }

  function applyThemeSkin(theme) {
    const root = document.documentElement;
    root.style.setProperty('--accent', theme.accent);
    root.style.setProperty('--bg', theme.bg);
    root.style.setProperty('--font', theme.font);
    document.title = `Wordless — ${theme.label}`;
    titleEmojiEl.textContent = theme.emoji;
    subtitleEl.textContent = document.getElementById('goal').textContent = `Guess the ${theme.subject} in 6 tries`;
  }

  function setTheme(id) {
    const theme = themes.find(t => t.id === id) || themes.find(t => t.id === 'classic') || themes[0];
    currentTheme = theme;
    themeSelect.value = theme.id;
    safeStorageSet(THEME_KEY, theme.id);
    applyThemeSkin(theme);
  }

  // True once the adult themes are in the list. Until then a word from one can't be looked up.
  let adultHere = false;
  async function refreshThemes() {
    try {
      const wanted = adult.on;
      themes = await apiGet('/api/themes' + adultQuery('?'), adultHeaders());
      adultHere = wanted;
    } catch (e) {
      // A PIN changed since this tab unlocked: quietly go back to family mode.
      if (!adult.on) throw e;
      setAdult(false);
      adultHere = false;
      themes = await apiGet('/api/themes');
    }
    populateThemeSelect();
  }

  async function openAdult() {
    if (adult.on) {
      if (currentTheme && currentTheme.adult && !(await mayLose('theme'))) return;
      setAdult(false);
      await refreshThemes();
      if (currentTheme && currentTheme.adult) { setTheme('classic'); newGame(); }
      else themeSelect.value = currentTheme.id;
      showMessage('Adult themes are off.');
      return;
    }
    // On a TV: the TV's adult pass goes where the PIN would. A kids' TV shows a code for an adult's device first.
    if (TV) {
      const pass = await ArcadeTV.adultPass();
      if (!pass) return;
      setAdult(true, pass);
      await refreshThemes();
      themeSelect.value = currentTheme.id;
      showMessage(themes.some(t => t.adult) ? 'Adult themes are on. Pick one from the Theme menu.' : 'There aren\'t any adult themes yet.');
      return;
    }
    // Nothing to type: the arcade asks for this device's adult pass, and a kid's or a
    // teen's device is told no.
    try {
      const pass = await AdultPass.get();
      const r = await apiPost('/api/adult-check', { pin: pass });
      if (!r.ok) throw new Error('Adult games aren\'t available on this device.');
      setAdult(true, pass);
      await refreshThemes();
      themeSelect.value = currentTheme.id;
      showMessage(themes.some(t => t.adult) ? 'Adult themes are on. Pick one from the Theme menu. 😈' : 'There aren\'t any adult themes yet.');
    } catch (e) { showMessage(e.message); }
  }

  // ---- Board / keyboard ----
  // Words in the difficulty's length range. A theme with none that length
  // falls back to its closest lengths, so a small theme still plays.
  function pickAnswer() {
    const { min, max } = DIFFICULTIES[difficulty];
    const words = currentTheme.words;
    const distance = w => w.length < min ? min - w.length : w.length > max ? w.length - max : 0;
    const best = Math.min(...words.map(distance));
    const pool = words.filter(w => distance(w) === best);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function renderDifficultyChoices() {
    difficultyChoices.innerHTML = '';
    Object.entries(DIFFICULTIES).forEach(([id, d]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'difficulty-choice' + (id === difficulty ? ' current' : '');
      btn.innerHTML = `<span class="d-emoji"></span><span><div class="d-name"></div><div class="d-blurb"></div></span>`;
      btn.querySelector('.d-emoji').textContent = d.emoji;
      btn.querySelector('.d-name').textContent = d.label;
      btn.querySelector('.d-blurb').textContent = d.blurb;
      btn.addEventListener('click', () => chooseDifficulty(id));
      difficultyChoices.appendChild(btn);
    });
  }

  function openDifficulty() {
    renderDifficultyChoices();
    difficultyNote.textContent = '';
    difficultyOverlay.classList.remove('hidden');
  }

  function chooseDifficulty(id) {
    difficulty = id;
    safeStorageSet(DIFFICULTY_KEY, id);
    difficultyLabel.textContent = DIFFICULTIES[id].label;
    difficultyOverlay.classList.add('hidden');
    // The button that was pressed lets go of the keyboard now, not at the next frame: an Enter meant for the first
    // guess pressed it again, and that started another word.
    if (!TV && document.activeElement && difficultyOverlay.contains(document.activeElement)) document.activeElement.blur();
    newGame();
  }

  // The height that can really be seen (waffle.js): a browser's row of tabs along the bottom isn't part of it.
  const seenHeight = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-h')) || window.innerHeight;
  function computeTileSize(cols) {
    // On a TV the board has a side of the screen to itself (style.css), and the rows are what limits it.
    if (TV) return Math.max(20, Math.min(76, Math.floor(((board.clientWidth || 560) - (cols - 1) * 6) / cols)));
    // clientWidth leaves out the scrollbar; innerWidth counts it, which made
    // the board a few pixels wider than a phone screen.
    const available = Math.min(document.documentElement.clientWidth - 24, 600);
    const gap = parseFloat(getComputedStyle(board).rowGap) || 6;
    // (Turned sideways, and on a laptop, the board has the left side to itself.)
    const has = c => document.documentElement.classList.contains(c), side = has('wl-side'), wide = has('wl-wide') || side;
    const most = side || (!wide && has('wl-short')) ? 72 : 60;
    // (On a laptop, half the room beside the keys, whatever the word: the board itself is only as wide as its tiles.)
    const half = side ? (document.body.clientWidth - 72) / 2 : board.clientWidth || available / 2;
    const size = Math.floor(((wide ? half : available) - (cols - 1) * gap) / cols);
    // Tall enough for the hints and the keyboard too, so nothing scrolls away.
    const top = board.getBoundingClientRect().top + window.scrollY;
    const keys = wide || has('wl-nokeys') ? 0 : keyboardEl.offsetHeight || 170;
    const under = parseFloat(getComputedStyle(board).marginBottom) || 0;
    const tip = document.getElementById('hint'), line = tip.offsetHeight && !side ? tip.offsetHeight + 24 : 0;   // (the line under the keyboard)
    const byHeight = Math.floor((seenHeight() - top - keys - under - line - 4 - (MAX_GUESSES - 1) * gap) / MAX_GUESSES);
    // Never wider than the screen: a 10-letter word on a small phone gets
    // smaller tiles rather than a page that scrolls sideways.
    return Math.min(size, Math.max(16, Math.min(most, size, byHeight)));
  }

  function fitBoard() {
    // (A phone gets the title, the theme and the hints closer together (style.css), however tall it is: with the roomy
    // layout, an 844 tall one had tiles of 26 pixels once the hints were used, and a 640 tall one had 46.)
    if (!TV) {
      const across = window.innerWidth > window.innerHeight, tall = seenHeight();
      const wide = across && tall < 600;
      // (A laptop's window has the width to put the board beside the keys, and not the height to put it above them:
      // the tiles came out half their size. A small window without that width gets the phone's layout.)
      const side = across && !wide && window.innerWidth >= 900 && tall < 1080;
      const short = wide || window.innerWidth <= 640 || (!side && tall < 1020);
      document.documentElement.classList.toggle('wl-side', side);
      document.documentElement.classList.toggle('wl-short', short);
      document.documentElement.classList.toggle('wl-wide', wide);
      // The last line stays once the word is over, so it goes beside New Game then, not over the board.
      document.documentElement.classList.toggle('wl-over', gameOver);
      suggestThemeBtn.toggleAttribute('data-in-menu', short);
    }
    keyboardEl.style.removeProperty('--key-h');
    const root = document.documentElement.classList;
    root.remove('wl-nokeys', 'wl-wider', 'wl-goal');
    if (wordLen) {
      let size = computeTileSize(wordLen);
      // (Under 24 pixels a finished board is hard to read, and its keys aren't needed anymore. Turned sideways it's the
      // long words that are small, so the board gets a wider side.)
      if (gameOver && size < 24 && root.contains('wl-short')) { root.add(root.contains('wl-wide') ? 'wl-wider' : 'wl-nokeys'); size = computeTileSize(wordLen); }
      board.style.setProperty('--tile-size', size + 'px');
      // (Turned sideways the keys are beside the board: they go when the hints and the last line push them off the screen.)
      if (gameOver && root.contains('wl-wide') && keyboardEl.getBoundingClientRect().bottom + window.scrollY > seenHeight()) root.add('wl-nokeys');
    }
    // What a phone has left over goes to the line that says what to do, and then to the keys.
    if (!TV && wordLen && root.contains('wl-short')) {
      const left = () => seenHeight() - 4 - (keyboardEl.getBoundingClientRect().bottom + window.scrollY);
      let spare = left();
      if (spare >= 28 && !gameOver) { root.add('wl-goal'); spare = left() - 28; }
      if (spare >= 3 && !root.contains('wl-wide')) keyboardEl.style.setProperty('--key-h', Math.min(54, 40 + Math.floor(spare / 3)) + 'px');
    }
  }

  function buildBoard() {
    board.innerHTML = "";
    const size = computeTileSize(wordLen);
    board.style.setProperty('--cols', wordLen);
    board.style.setProperty('--tile-size', size + 'px');
    for (let r = 0; r < MAX_GUESSES; r++) {
      const row = document.createElement('div');
      row.className = 'board-row';
      row.id = `row-${r}`;
      for (let c = 0; c < wordLen; c++) {
        const tile = document.createElement('div');
        tile.className = 'tile';
        tile.id = `tile-${r}-${c}`;
        row.appendChild(tile);
      }
      board.appendChild(row);
    }
  }

  // (A frame later, once waffle.js has said how tall the screen is now.)
  const refit = () => requestAnimationFrame(fitBoard);
  window.addEventListener('resize', refit);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', refit);

  function buildKeyboard() {
    keyboardEl.innerHTML = "";
    KEY_ROWS.forEach(rowKeys => {
      const row = document.createElement('div');
      row.className = 'key-row';
      rowKeys.forEach(k => {
        const btn = document.createElement('button');
        btn.className = 'key' + (k === 'enter' || k === 'back' ? ' wide' : '');
        btn.textContent = k === 'back' ? '⌫' : (k === 'enter' ? 'Enter' : k);
        btn.id = `key-${k}`;
        if (k === 'q') btn.dataset.tvStart = '';   // (where the TV's highlight starts)
        // On a TV, Up from the top row is Hint. Once the hints are used it's New Game, or How to play, which costs
        // nothing by a slip. Down from there is the key it came from.
        if (rowKeys === KEY_ROWS[0]) btn.dataset.tvUp = '#hintBtn,#newGameBtn,#helpBtn';
        btn.addEventListener('focus', () => { for (const b of [hintBtn, newGameBtn, helpBtn]) b.dataset.tvDown = `#${btn.id}`; });
        btn.addEventListener('click', () => handleKey(k === 'back' ? 'Backspace' : (k === 'enter' ? 'Enter' : k)));
        row.appendChild(btn);
      });
      keyboardEl.appendChild(row);
    });
  }

  function buildSlotsFromRevealed() {
    const slots = new Array(wordLen).fill('');
    for (let i = 0; i < wordLen; i++) {
      if (revealedSlots[i]) slots[i] = revealedLetters[i];
    }
    return slots;
  }

  function newGame() {
    // The adult games closed on this TV while the last word's results were up.
    if (TV && currentTheme && currentTheme.adult && !adult.on) setTheme('classic');
    sendWin();   // (a word solved a moment ago, whose card hasn't come up yet)
    if (window.ArcadeStats) ArcadeStats.play();
    // A word on the TV counts as a game being played (a kids' TV keeps its adult games open).
    if (TV) ArcadeTV.played();
    answer = pickAnswer();
    wordLen = answer.length;
    guesses = [];
    revealedSlots = new Array(wordLen).fill(false);
    revealedLetters = new Array(wordLen).fill('');
    guessSlots = new Array(wordLen).fill('');
    hintsRemaining = MAX_HINTS;
    hintsUsed = 0;
    gameOver = false;
    clearTimeout(revealTimer);
    revealing = false;
    lastResult = null;
    startTime = Date.now();
    hintsGiven = [];
    // (The word that was being played is given up. One that was only waiting isn't this page's to erase.)
    if (run) ArcadePaused.clear('wordless', mine);
    mine = ArcadePaused.owner();
    ArcadePaused.began('wordless', mine);
    run = '';
    away = 0;
    ended = win = null;
    drawWord();
    loadPuzzle();
    updateHintUI();
  }
  // Something that starts another word asks first when this one has a guess or a hint in it. -> true when it's fine.
  async function mayLose(what) {
    // A TV has to ask who solved the word, so it waits for the results, a second away.
    if (TV && revealing && over()) return false;
    if (!started()) return true;
    return ArcadeBack.ask(`Change the ${what}? You'll lose this word.`, { yes: 'Change it' });
  }
  // An empty board and keyboard for the word being played.
  function drawWord() {
    messageEl.textContent = "";
    newGameBtn.style.display = "none";
    ArcadeEnd.clear();
    buildBoard();
    buildKeyboard();
    fitBoard();
    updateRowDisplay(0);
  }

  // ---- A word you're in the middle of is kept (paused.js) ----
  // After every guess and hint, and when the page is hidden or closed: on this device, and with the profile of someone
  // signed in, so it opens on any of their devices, with the time it had. It opens by itself the next time. Whoever
  // opens it somewhere else has it from then on, and this page hears so at its next guess or when it's looked at
  // again. A word with no guess and no hint yet has nothing to keep.
  let mine = 'g:';      // whose word it is
  let run = '';         // the word's id among the kept ones, the same on every device
  let away = 0;         // how long the word had been played when the page went away, or 0
  let ended = null;     // once it's over: was it still this page's word?
  // The word that was just solved, until its score is on its way: { sent (the answer to come), mine (ended's answer) }.
  // The letters take a second to turn before the card saves it, and a page that closes meanwhile, or starts another
  // word, sends it then. (Not on
  // a TV, which has to ask who played: there the word is only over once the letters have turned, and a TV that's
  // turned off meanwhile has the word back, before its last guess.)
  let win = null;
  let endRun = '';      // the id of the word that's over, so its score counts once however often it's sent
  const over = () => gameOver || guesses.length >= MAX_GUESSES || guesses[guesses.length - 1] === answer;
  const started = () => !!answer && !over() && (guesses.length > 0 || hintsUsed > 0);
  // (While a guess is turning over, its letters are still in guessSlots. The next row starts empty.)
  const freeze = () => ({
    v: 1, theme: currentTheme.id, adult: !!currentTheme.adult, difficulty, answer, guesses, typed: revealing ? [] : guessSlots, hints: hintsGiven,
    puzzle, elapsedMs: Math.max(0, Math.round(away || Date.now() - startTime))
  });
  const pausedLine = () => (guesses.length ? `Paused after ${guesses.length} guess${guesses.length === 1 ? '' : 'es'}` : '');
  function keepWord() {
    if (!started()) return;
    const now = run = run || ArcadePaused.newRun();
    ArcadePaused.keep('wordless', freeze(), pausedLine(), mine, { run, lost: () => { if (run === now && !gameOver) wordGone(); } });
  }
  // It's being played on another device (or in another tab) now.
  function wordGone() {
    noWord();
    difficultyNote.textContent = 'This game was picked up somewhere else.';
  }
  const scoreOf = r => ({ themeId: r.themeId, won: r.won, guesses: r.guesses, hintsUsed: r.hintsUsed, word: r.word, elapsedMs: r.elapsedMs, difficulty: r.difficulty });
  const resultOf = won => ({ won, guesses: guesses.length, hintsUsed, elapsedMs: Date.now() - startTime, word: answer, themeId: currentTheme.id, difficulty });
  // The word is over, so no other page gets it from here on.
  function endWord(won) {
    ended = ArcadePaused.finish('wordless', mine);
    endRun = run || ArcadePaused.newRun();
    run = '';
    if (!won || TV) return;
    // (The theme and the difficulty it was played in: changing them is one of the ways out of it.)
    const it = win = { sent: null, mine: null, themeId: currentTheme.id, difficulty };
    ended.then(yes => { it.mine = yes; });
  }
  // (The arcade's answer can still be on its way, or have been cut off as the page closes, so the score names the page's
  // copies and the arcade decides.)
  function sendWin() {
    const who = win && !win.sent && win.mine !== false && ended.here ? ArcadeEnd.boardWho() : null, r = who && { ...resultOf(true), themeId: win.themeId, difficulty: win.difficulty };
    if (!r || !(computeScoreClient(r) > 0)) return;
    win.body = { ...who, ...scoreOf(r), run: endRun, ...(ended.names ? { kept: ended.names } : {}) };
    win.sent = apiPost('/api/leaderboard', win.body, { keepalive: true });
    win.sent.catch(() => { /* the card says so, if the page is still here */ });
  }
  function leaveWord() {
    sendWin();
    if (away || !started()) return;
    away = Math.max(1, Date.now() - startTime);
    keepWord();
  }
  function comeBack() {
    if (!away) return;
    startTime = Date.now() - away;
    away = 0;
    keepWord();   // (this says whether it's still this page's)
  }
  function noWord() {
    answer = '';
    run = '';
    away = 0;
    guesses = [];
    guessSlots = [];
    startTime = 0;
    ended = win = null;
    clearTimeout(revealTimer);
    revealing = false;
    openDifficulty();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) leaveWord(); else comeBack(); });
  window.addEventListener('pagehide', leaveWord);
  window.addEventListener('pageshow', e => { if (e.persisted) comeBack(); });

  // The word kept for whoever is playing, when nothing has been started here yet.
  let looking = 0;
  async function openKept() {
    if (answer) return;
    const now = ++looking, who = ArcadePaused.owner();
    const found = await ArcadePaused.find('wordless');
    const waiting = () => now === looking && !answer && ArcadePaused.owner() === who;
    if (!found || !waiting()) return;
    const d = found.state;
    // A word from an adult theme needs this device's adult pass, like the theme does, and the adult themes in the
    // list. Without them (a kid's device, or the arcade didn't answer), it keeps waiting.
    if (d && d.adult && !(adult.on && adultHere)) {
      if (TV) return;
      try {
        const pass = await AdultPass.get();
        if ((await apiPost('/api/adult-check', { pin: pass })).ok) { setAdult(true, pass); await refreshThemes(); }
      } catch { return; }
      if (!adult.on || !adultHere) return;
    }
    if (!waiting()) return;
    if (!thaw(d)) { ArcadePaused.clear('wordless', who, found.stamp); return; }
    mine = who;
    run = found.run || '';
    ArcadePaused.own('wordless', found.stamp, mine);
    comeBack();
    if (ArcadePaused.more('wordless')) showMessage(ArcadePaused.MORE, false, 5000);
  }
  // Puts a kept word back on the board. False for anything that isn't a word this page could have been in the middle of.
  function thaw(d) {
    const theme = d && d.v === 1 && themes.find(t => t.id === d.theme);
    const word = theme && theme.words.find(w => w === d.answer);
    if (!word || !Object.hasOwn(DIFFICULTIES, d.difficulty)) return false;
    const letters = w => typeof w === 'string' && w.length === word.length && /^[a-z]+$/.test(w);
    const list = Array.isArray(d.guesses) ? d.guesses : [], hints = Array.isArray(d.hints) ? d.hints : [];
    if (list.length >= MAX_GUESSES || !list.every(w => letters(w) && w !== word) || hints.length > MAX_HINTS || !(list.length + hints.length)) return false;
    if (!hints.every(h => h && (h.kind === 'clue' || h.kind === 'ends' || (h.kind === 'letter' && Number.isInteger(h.at) && h.at >= 0 && h.at < word.length)))) return false;
    if (!(d.elapsedMs >= 0 && d.elapsedMs < 366 * 864e5)) return false;
    const text = v => (typeof v === 'string' && v ? v.slice(0, 200) : null);
    setTheme(theme.id);
    difficulty = d.difficulty;
    difficultyLabel.textContent = DIFFICULTIES[difficulty].label;
    difficultyOverlay.classList.add('hidden');
    answer = word;
    wordLen = word.length;
    guesses = [];
    revealedSlots = new Array(wordLen).fill(false);
    revealedLetters = new Array(wordLen).fill('');
    guessSlots = new Array(wordLen).fill('');
    gameOver = false;
    lastResult = null;
    ended = win = null;
    away = Math.max(1, d.elapsedMs);
    drawWord();
    puzzleToken++;
    puzzle = { category: text(d.puzzle && d.puzzle.category) || theme.subject || 'Word', clue: text(d.puzzle && d.puzzle.clue), endsLike: text(d.puzzle && d.puzzle.endsLike) };
    hintListEl.innerHTML = '';
    showPuzzleTitle();
    list.forEach((guess, r) => {
      guessSlots = guess.split('');
      updateRowDisplay(r);
      const result = evaluateGuess(guess);
      result.forEach((is, c) => document.getElementById(`tile-${r}-${c}`).classList.add(is));
      updateKeyColors(guess, result);
      guesses.push(guess);
    });
    hintsGiven = [];
    for (const h of hints) giveHint(h);
    hintsUsed = hints.length;
    hintsRemaining = MAX_HINTS - hintsUsed;
    guessSlots = buildSlotsFromRevealed().map((ch, i) => ch || (Array.isArray(d.typed) && /^[a-z]$/.test(d.typed[i] || '') ? d.typed[i] : ''));
    updateRowDisplay(guesses.length);
    updateHintUI();
    return true;
  }

  // The title shows straight away (it's free); clue and ends-like wait in the
  // ladder until a hint is spent.
  async function loadPuzzle() {
    const token = ++puzzleToken;
    puzzle = { category: currentTheme.subject || 'Word', clue: null, endsLike: null };
    hintListEl.innerHTML = '';
    showPuzzleTitle();
    try {
      const data = await apiGet(`/api/wordless/hints?theme=${encodeURIComponent(currentTheme.id)}&word=${encodeURIComponent(answer)}` +
        adultQuery('&'), adultHeaders());
      if (token !== puzzleToken) return;
      puzzle = { category: data.category || puzzle.category, clue: data.clue, endsLike: data.endsLike };
      showPuzzleTitle();
      updateHintUI();
    } catch (e) { /* offline: the title stays the theme's subject, hints fall back to letters */ }
  }

  function showPuzzleTitle() {
    const base = currentTheme.id === 'classic' ? '' : `${currentTheme.emoji} ${currentTheme.label} · `;
    const same = puzzle.category && currentTheme.subject &&
      puzzle.category.toLowerCase() === currentTheme.subject.toLowerCase();
    puzzleCategoryEl.textContent = same ? `${currentTheme.emoji} ${puzzle.category}` : base + (puzzle.category || 'Word');
    puzzleTitleEl.classList.remove('hidden');
    fitBoard();
  }

  // Hints get stronger as you go: the meaning, then the sound, then letters.
  function nextHintKind() {
    const ladder = [];
    if (puzzle.clue) ladder.push('clue');
    if (puzzle.endsLike) ladder.push('ends');
    return ladder[hintsUsed] || 'letter';
  }

  function addHintLine(icon, html) {
    const li = document.createElement('li');
    li.innerHTML = `<span></span><span></span>`;
    li.firstChild.textContent = icon;
    li.lastChild.innerHTML = html;
    hintListEl.appendChild(li);
    fitBoard();
  }

  let messageTimer = 0;
  function showMessage(msg, persist, ms = 1400) {
    messageEl.textContent = msg;
    clearTimeout(messageTimer);
    if (!persist) {
      messageTimer = setTimeout(() => { if (!gameOver) messageEl.textContent = ""; }, ms);
    }
  }

  function shakeRow(r) {
    const row = document.getElementById(`row-${r}`);
    row.classList.add('shake');
    setTimeout(() => row.classList.remove('shake'), 400);
  }

  function updateRowDisplay(r) {
    for (let c = 0; c < wordLen; c++) {
      const tile = document.getElementById(`tile-${r}-${c}`);
      if (!tile) continue;
      const ch = guessSlots[c] || "";
      tile.textContent = ch;
      tile.classList.toggle('filled', !!ch);
      tile.classList.toggle('hinted', revealedSlots[c]);
    }
  }

  function evaluateGuess(guess) {
    const result = new Array(wordLen).fill('absent');
    const answerArr = answer.split("");
    const guessArr = guess.split("");
    const used = new Array(wordLen).fill(false);

    for (let i = 0; i < wordLen; i++) {
      if (guessArr[i] === answerArr[i]) {
        result[i] = 'correct';
        used[i] = true;
        revealedSlots[i] = true;
        revealedLetters[i] = answerArr[i];
      }
    }
    for (let i = 0; i < wordLen; i++) {
      if (result[i] === 'correct') continue;
      const idx = answerArr.findIndex((a, j) => a === guessArr[i] && !used[j]);
      if (idx !== -1) {
        result[i] = 'present';
        used[idx] = true;
      }
    }
    return result;
  }

  function updateKeyColors(guess, result) {
    const rank = { absent: 0, present: 1, correct: 2 };
    for (let i = 0; i < wordLen; i++) {
      const keyEl = document.getElementById(`key-${guess[i]}`);
      if (!keyEl) continue;
      const current = keyEl.dataset.state || 'absent';
      if (!keyEl.dataset.state || rank[result[i]] > rank[current]) {
        keyEl.dataset.state = result[i];
        keyEl.classList.remove('correct', 'present', 'absent');
        keyEl.classList.add(result[i]);
      }
    }
  }

  function updateHintUI() {
    hintCountEl.textContent = hintsRemaining;
    const noCandidates = nextHintKind() === 'letter' && revealedSlots.every(Boolean);
    hintBtn.disabled = gameOver || hintsRemaining <= 0 || noCandidates;
  }

  function useHint() {
    if (gameOver || !answer || hintsRemaining <= 0) return;
    const kind = nextHintKind();
    if (kind === 'clue' || kind === 'ends') {
      hintsRemaining--;
      hintsUsed++;
      giveHint({ kind });
      updateHintUI();
      keepWord();
      return;
    }
    const candidates = [];
    for (let i = 0; i < wordLen; i++) if (!revealedSlots[i]) candidates.push(i);
    if (candidates.length === 0) return;
    const idx = candidates[Math.floor(Math.random() * candidates.length)];
    hintsRemaining--;
    hintsUsed++;
    giveHint({ kind: 'letter', at: idx });
    guessSlots[idx] = answer[idx];
    updateRowDisplay(guesses.length);
    updateHintUI();
    keepWord();
  }
  // One hint, on the screen and in the list of hints this word has had.
  function giveHint(h) {
    hintsGiven.push(h.kind === 'letter' ? { kind: h.kind, at: h.at } : { kind: h.kind });
    if (h.kind === 'clue') addHintLine('🗣️', escapeHtml(puzzle.clue || ''));
    else if (h.kind === 'ends') addHintLine('🎵', `Ends the same way as <b>${escapeHtml(puzzle.endsLike || '')}</b>`);
    else {
      revealedSlots[h.at] = true;
      revealedLetters[h.at] = answer[h.at];
      addHintLine('🔤', `Letter ${h.at + 1} is <b>${answer[h.at].toUpperCase()}</b>`);
    }
  }

  function submitGuess() {
    const r = guesses.length;
    if (guessSlots.includes('')) {
      shakeRow(r);
      showMessage("Not enough letters");
      return;
    }
    const guess = guessSlots.join('');
    const result = evaluateGuess(guess);

    for (let c = 0; c < wordLen; c++) {
      const tile = document.getElementById(`tile-${r}-${c}`);
      setTimeout(() => tile.classList.add(result[c]), c * 250);
    }

    updateKeyColors(guess, result);
    guesses.push(guess);
    updateHintUI();


    const isWin = guess === answer;
    const isLastGuess = guesses.length === MAX_GUESSES;

    revealing = true;
    if ((isWin || isLastGuess) && !TV) endWord(isWin); else keepWord();
    revealTimer = setTimeout(() => {
      revealing = false;
      if (isWin) {
        endGame(true);
      } else if (isLastGuess) {
        endGame(false);
      } else {
        guessSlots = buildSlotsFromRevealed();
        updateRowDisplay(guesses.length);
      }
    }, wordLen * 250 + 200);
  }

  function handleKey(key) {
    if (gameOver || revealing || !answer) return;
    const r = guesses.length;
    if (r >= MAX_GUESSES) return;

    if (key === 'Enter') {
      submitGuess();
    } else if (key === 'Backspace') {
      for (let i = wordLen - 1; i >= 0; i--) {
        if (!revealedSlots[i] && guessSlots[i] !== '') {
          guessSlots[i] = '';
          break;
        }
      }
      updateRowDisplay(r);
    } else if (/^[a-z]$/i.test(key)) {
      const idx = guessSlots.findIndex((v, i) => !revealedSlots[i] && v === '');
      if (idx === -1) return;
      guessSlots[idx] = key.toLowerCase();
      updateRowDisplay(r);
      const tile = document.getElementById(`tile-${r}-${idx}`);
      tile.classList.add('pop');
      setTimeout(() => tile.classList.remove('pop'), 100);
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Escape closes High scores and Suggest a theme, like How to play. (On a TV it's Back, topbar.js.)
    if (e.key === 'Escape' && !TV && !e.defaultPrevented && !e.isComposing && !document.querySelector('.ah-menu.open')) {
      const card = [leaderboardOverlay, themeRequestOverlay].find(o => !o.classList.contains('hidden'));
      if (card) { e.preventDefault(); card.classList.add('hidden'); return; }
    }
    // On a TV, OK (Enter) presses whatever the highlight is on: a key on the
    // screen, or a button. The arrows belong to the highlight.
    if (TV && (e.key === 'Enter' || e.key.startsWith('Arrow')) && e.target.closest && e.target.closest('button, a, select')) return;
    if (ArcadeEnd.isOpen) return;
    if (!leaderboardOverlay.classList.contains('hidden')) return;
    if (!themeRequestOverlay.classList.contains('hidden')) return;
    if (!difficultyOverlay.classList.contains('hidden')) return;
    if (window.wordlessTutorial && window.wordlessTutorial.isOpen) return;
    handleKey(e.key);
  });

  // For the TV's screen saver (tv-idle.js): a word nobody has typed in yet, or one being kept hidden, is only a page to
  // look at. One that's begun waits for the next letter.
  const begun = () => !gameOver && (guesses.length > 0 || guessSlots.some(Boolean)) && !Tutorial.open;
  TvIdle.page(begun);
  TvIdle.waits(() => (begun() && !revealing ? 'word' : null));

  // The speed bonus's clock waits while How to play or the Points chart is open: the time they're up is added to
  // the start, so it carries on from where it was when they close.
  let coveredAt = 0;
  setInterval(() => {
    const now = Date.now();
    if (!gameOver && startTime && window.wordlessTutorial && window.wordlessTutorial.isOpen) startTime += coveredAt ? now - coveredAt : 0;
    coveredAt = now;
  }, 200);
  // While it waits, the guesses (and the keyboard's colors) are hidden: the wait isn't thinking time.
  if (typeof Tutorial !== 'undefined' && Tutorial.watch) {
    Tutorial.watch(open => Tutorial.veil([document.getElementById('board'), document.getElementById('keyboard')], open && !gameOver && !!startTime));
  }
  // For the browser tests: how long the speed bonus has counted so far, and the word.
  if (navigator.webdriver) window.WordlessTest = { elapsed: () => (startTime ? Date.now() - startTime : 0), answer: () => answer };

  // A key is lighter while a finger or the mouse holds it down, and for a moment after the quickest tap (style.css).
  keyboardEl.addEventListener('pointerdown', e => {
    const key = e.target.closest('.key'), at = Date.now();
    if (!key) return;
    key.classList.add('down');
    const up = lifted => {
      if (lifted.pointerId !== e.pointerId) return;   // (another finger's)
      for (const type of ['pointerup', 'pointercancel']) window.removeEventListener(type, up);
      setTimeout(() => key.classList.remove('down'), Math.max(0, 120 - (Date.now() - at)));
    };
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, up);
  });
  newGameBtn.addEventListener('click', newGame);
  hintBtn.addEventListener('click', useHint);
  difficultyBtn.addEventListener('click', async () => { if (await mayLose('difficulty')) openDifficulty(); });
  helpBtn.addEventListener('click', () => window.wordlessTutorial.open());
  document.getElementById('adultBtn').addEventListener('click', openAdult);
  themeSelect.addEventListener('change', async () => {
    const id = themeSelect.value;
    // (The box says the theme being played until the answer.)
    themeSelect.value = currentTheme.id;
    if (!(await mayLose('theme'))) return;
    setTheme(id);
    newGame();
  });

  // Back closes what's open over the word (High scores, Suggest a theme, How hard?) and stays here. With nothing open
  // it's the arcade, where the word waits in Continue.
  const openOver = () => [leaderboardOverlay, themeRequestOverlay, started() ? difficultyOverlay : null].find(o => o && !o.classList.contains('hidden'));
  const closeOver = () => { const o = openOver(); if (o) o.classList.add('hidden'); return !!o; };
  ArcadeBack.setup({ atMenu: () => !openOver(), close: closeOver, back: closeOver });

  // ---- End of game: the shared end window (end-window.js) ----
  // A solved word saves by itself, under the profile or the guest's name (on a TV, whoever is
  // picked under "Who played?"). The server works the score out again from what's sent.
  function endGame(won) {
    gameOver = true;
    // (The word can have been picked up somewhere else since the last guess: then it, and its score, are there.)
    if (!ended) endWord(won);
    const stillMine = ended, solved = win, wordRun = endRun;
    lastResult = resultOf(won);
    lastResult.score = computeScoreClient(lastResult);
    const line = won ? "🎉 You got it! " + answer.toUpperCase() : "😔 Out of tries. The word was... " + answer.toUpperCase() + ".";
    showMessage(line, true);
    newGameBtn.style.display = "inline-block";
    updateHintUI();
    fitBoard();
    const r = lastResult;
    const secs = Math.round(r.elapsedMs / 1000);
    ArcadeEnd.show({
      title: line,
      score: r.score,
      // A word that wasn't solved is already named in the title.
      detail: DIFFICULTIES[r.difficulty].label + (r.won
        ? ` · ${r.guesses} guess${r.guesses === 1 ? '' : 'es'} · ${r.hintsUsed} hint${r.hintsUsed === 1 ? '' : 's'} · ${secs}s`
        : ''),
      save: r.won && r.score > 0 ? async who => {
        if (!(solved && solved.sent) && !(await stillMine)) throw new Error('This game was picked up somewhere else.');
        const post = () => apiPost('/api/leaderboard', { ...who, ...scoreOf(r), run: wordRun }, { keepalive: true });
        const early = solved && solved.sent;
        let out;
        try { out = await (solved ? solved.sent = early || post() : post()); } catch (e) {
          // Sent while the page was hidden, and never answered: once more now that someone's looking. The arcade knows
          // the word by its id, so it still counts once if the first one got there after all.
          if (!early || !e.noAnswer) throw e;
          while (document.hidden) await new Promise(done => document.addEventListener('visibilitychange', done, { once: true }));
          out = await apiPost('/api/leaderboard', solved.body, { keepalive: true });
        }
        return { rank: out.rank, id: out.id, where: `on ${DIFFICULTIES[r.difficulty].label}` };
      } : null,
      noSave: 'Solve the word, like the wheel of... anyways, get on the board.',
      scores: {
        tabs: [{ id: 'theme', label: `${currentTheme.emoji} ${currentTheme.label}` }, { id: 'all', label: 'All themes' }], tab: 'theme',
        load: async tab => {
          const theme = tab === 'theme' ? r.themeId : 'all';
          const rows = await apiGet(`/api/leaderboard?theme=${encodeURIComponent(theme)}&difficulty=${encodeURIComponent(r.difficulty)}&limit=20` + adultQuery('&'), adultHeaders());
          return rows.map(row => ({
            id: row.id, name: row.profileName || row.initials, avatar: row.profileAvatar, score: String(row.score),
            detail: row.won ? `${row.themeEmoji} ${row.guesses} guess${row.guesses === 1 ? '' : 'es'} · ${row.hintsUsed} hint${row.hintsUsed === 1 ? '' : 's'}` : `${row.themeEmoji} not solved`
          }));
        }
      },
      again: newGame,
      // Wordless has no setup screen; the difficulty is what you set up.
      setup: openDifficulty,
      delay: 650
    });
  }

  // ---- Leaderboard ----
  function populateLeaderboardFilter(selectedId) {
    leaderboardThemeFilter.innerHTML = "";
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'All Themes';
    leaderboardThemeFilter.appendChild(allOpt);
    themes.forEach(t => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = `${t.emoji} ${t.label}`;
      leaderboardThemeFilter.appendChild(opt);
    });
    leaderboardThemeFilter.value = selectedId || 'all';
  }

  function populateDifficultyFilter(selected) {
    leaderboardDifficultyFilter.innerHTML = "";
    const all = document.createElement('option');
    all.value = 'all';
    all.textContent = '🎚️ All difficulties';
    leaderboardDifficultyFilter.appendChild(all);
    Object.entries(DIFFICULTIES).forEach(([id, d]) => {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = `${d.emoji} ${d.label}`;
      leaderboardDifficultyFilter.appendChild(opt);
    });
    leaderboardDifficultyFilter.value = selected;
  }

  function renderLeaderboard(rows, highlightId) {
    leaderboardList.innerHTML = "";
    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'lb-empty';
      empty.textContent = "No scores yet. Be the first!";
      leaderboardList.appendChild(empty);
      return;
    }
    rows.forEach((row, i) => {
      const div = document.createElement('div');
      div.className = 'lb-row' + (i === 0 ? ' top1' : i === 1 ? ' top2' : i === 2 ? ' top3' : '');
      const level = (DIFFICULTIES[row.difficulty] || DIFFICULTIES.normal).label;
      const metaText = row.won
        ? `${level} · ${row.themeEmoji} ${row.themeLabel} · ${row.guesses} guess${row.guesses === 1 ? '' : 'es'} · ${row.hintsUsed} hint${row.hintsUsed === 1 ? '' : 's'}`
        : `${level} · ${row.themeEmoji} ${row.themeLabel} · not solved`;
      div.innerHTML = `
        <div class="lb-rank">#${i + 1}</div>
        <div class="lb-initials"></div>
        <div class="lb-meta">${escapeHtml(metaText)}</div>
        <div class="lb-score">${row.score}</div>
      `;
      // A profile's score shows its avatar and name instead of initials.
      const who = div.querySelector('.lb-initials');
      if (row.profileName && typeof ArcadeProfile !== 'undefined') {
        const name = document.createElement('span');
        name.textContent = row.profileName;
        who.classList.add('with-av');
        who.append(ArcadeProfile.avatarEl(row.profileAvatar, 22), name);
      } else who.textContent = row.initials;
      if (row.id === highlightId) {
        div.style.outline = '2px solid var(--accent)';
      }
      leaderboardList.appendChild(div);
    });
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  async function openLeaderboard(themeId, highlightId, level) {
    populateLeaderboardFilter(themeId);
    populateDifficultyFilter(level || leaderboardDifficultyFilter.value || difficulty);
    try {
      const rows = await apiGet(`/api/leaderboard?theme=${encodeURIComponent(leaderboardThemeFilter.value)}` +
        `&difficulty=${encodeURIComponent(leaderboardDifficultyFilter.value)}&limit=25` + adultQuery('&'), adultHeaders());
      renderLeaderboard(rows, highlightId);
    } catch (e) {
      leaderboardList.innerHTML = `<div class="lb-empty">${escapeHtml(e.message)}</div>`;
    }
    leaderboardOverlay.classList.remove('hidden');
  }

  leaderboardBtn.addEventListener('click', () => openLeaderboard(currentTheme ? currentTheme.id : 'all', null, difficulty));
  closeLeaderboardBtn.addEventListener('click', () => leaderboardOverlay.classList.add('hidden'));
  leaderboardThemeFilter.addEventListener('change', () => openLeaderboard(leaderboardThemeFilter.value));
  leaderboardDifficultyFilter.addEventListener('change', () => openLeaderboard(leaderboardThemeFilter.value));

  // ---- Suggest a theme (kid-facing request, no direct creation power) ----
  // (What was typed stays until it's sent, however the card was closed. It's only for whoever typed it: the form is empty
  // for the next person, and when the browser brings back a page someone left. autocomplete="off" on the form keeps the
  // browser from filling it in again by itself.)
  let sentTimer = 0, sending = false, typedBy = ArcadePaused.owner();
  const themeRequestBtn = themeRequestForm.querySelector('button[type="submit"]');
  const typed = () => JSON.stringify([requestTopicInput.value, requestNoteInput.value, requestByInput.value]);
  if (typeof ArcadeProfile !== 'undefined') ArcadeProfile.onChange(() => { const now = ArcadePaused.owner(); if (now !== typedBy) themeRequestForm.reset(); typedBy = now; });
  window.addEventListener('pageshow', e => { if (e.persisted) themeRequestForm.reset(); });
  suggestThemeBtn.addEventListener('click', () => {
    clearTimeout(sentTimer);
    themeRequestForm.classList.remove('hidden');
    themeRequestThanks.classList.add('hidden');
    themeRequestError.textContent = '';
    themeRequestOverlay.classList.remove('hidden');
    requestTopicInput.focus();
  });
  closeThemeRequestBtn.addEventListener('click', () => themeRequestOverlay.classList.add('hidden'));

  themeRequestForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending) return;
    themeRequestError.textContent = '';
    const sent = typed();
    const topic = requestTopicInput.value.trim();
    const note = requestNoteInput.value.trim();
    const requestedBy = requestByInput.value.trim();

    if (!topic) {
      themeRequestError.textContent = 'Please enter a theme idea.';
      return;
    }

    sending = themeRequestBtn.disabled = true;
    try {
      await apiPost('/api/theme-requests', { topic, note, requestedBy }, { limit: 15000 });
      if (typed() !== sent) return;   // (another idea was typed while this one was on its way: that one stays)
      themeRequestForm.classList.add('hidden');
      themeRequestThanks.classList.remove('hidden');
      themeRequestForm.reset();
      sentTimer = setTimeout(() => themeRequestOverlay.classList.add('hidden'), 1800);
    } catch (e) {
      themeRequestError.textContent = e.message;
    } finally { sending = themeRequestBtn.disabled = false; }
  });

  // ---- Init ----
  (async function init() {
    try { adult.requiresPin = !!(await apiGet('/api/arcade-info')).adultRequiresPin; } catch { /* assume no PIN */ }
    setAdult(adult.on, adult.pin);
    await refreshThemes();
    const savedId = safeStorageGet(THEME_KEY);
    const initial = themes.find(t => t.id === savedId) || themes.find(t => t.id === 'classic') || themes[0];
    setTheme(initial.id);
    difficultyLabel.textContent = DIFFICULTIES[difficulty].label;
    fitBoard();
    // Ask before the first game; picking one starts it. First-timers see how
    // to play on top of it, and land on the difficulty question after.
    openDifficulty();
    // A word someone left is opened in place of that question. Someone else picked meanwhile gets their own.
    if (typeof ArcadeProfile !== 'undefined') {
      ArcadeProfile.onChange(openKept);
      ArcadeProfile.arksId().ready.then(openKept, () => {});
    } else openKept();
    if (TV) {
      // The adult games closed on this TV (Back to the family games, or nobody played for 4 hours): family themes at once.
      document.addEventListener('arcadetv:mode', async e => {
        if (e.detail.adult || !adult.on) return;
        const playing = !!currentTheme && currentTheme.adult && !!answer;
        // (A word that was just solved takes a second to turn over, and then has a score to save.)
        const stayed = ArcadeTV.stopAdult(playing, () => {}, revealing && over());
        setAdult(false);
        await refreshThemes();
        // While the results are up, the next word is what goes back to the family themes (newGame).
        if (stayed) return;
        if (currentTheme && currentTheme.adult) { setTheme('classic'); newGame(); } else themeSelect.value = currentTheme.id;
      });
    }
  })();
})();
