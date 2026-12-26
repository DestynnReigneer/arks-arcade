'use strict';

// Tower Defense: the page. Rules are in towers-engine.js; this draws the
// map, handles tapping squares and towers, and shows what you can do with
// whatever is picked.
//
// Two screens: the setup (Campaign, or Free Play with a map and how hard) and
// the game. The map is 18 squares across and 10 down; on an upright phone it's
// turned a quarter turn, so the road runs from top to bottom instead of left to
// right. Everything is worked out on the map's own squares and only turned when
// it's drawn (and when a tap is read back).

(() => {
  const { $, toast: popUp } = ArcadeKit;
  // The pop-up message ("You need 20 more gold...") shows over the map during a game, below the wave's banner,
  // where it covers no tower button and stays apart from a picked tower's own line. Taps go through it.
  function toast(text, ms) {
    popUp(text, ms);
    const el = $('toast');
    if (!el) return;
    const r = $('stage').getBoundingClientRect();
    const on = screen === 'play' && r.width > 0;
    el.classList.toggle('td-toast', on);
    el.style.left = on ? `${r.left + r.width / 2}px` : '';
    el.style.top = on ? `${r.top + r.height * 0.62}px` : '';
    el.style.maxWidth = on ? `${Math.max(120, r.width - 16)}px` : '';
  }
  const E = TowersEngine;
  const TYPES = Object.keys(E.TOWERS);
  // The key that picks each tower, in the row's order.
  const KEYS = '1234567890QW';
  const EMOJI_FONT = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
  const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
  const recall = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
  const LEVELS = Object.keys(E.DIFFICULTY);

  // Colors and scenery for each kind of map. T is a tree (or cactus), R a rock,
  // deco the little things dotted on the ground (just looks: you can build there).
  const THEMES = {
    garden: { ground: ['#3f8f3a', '#46993f'], speck: ['#5aae4f', '#2f6b2a'], road: '#d8b27a', edge: '#a9824c', pebble: '#b8925a', water: '#3a8fd0', shore: 'rgba(0,0,0,0.28)', T: '🌳', R: '🪨', deco: ['🍄', '🌷', '🌼'], flowers: ['#ffd23f', '#ff8fc2', '#ffffff'], high: ['#4f9e45', '#79c467', '#7a5a3a'] },
    meadow: { ground: ['#4c9a3c', '#55a544'], speck: ['#67b553', '#3b7d2f'], road: '#dcb880', edge: '#ab8450', pebble: '#b8925a', water: '#3a9ae0', shore: 'rgba(0,0,0,0.25)', T: '🌳', R: '🪨', deco: ['🌼', '🐑', '🌻'], flowers: ['#ffd23f', '#ffffff', '#c79bff'], high: ['#6fbf4f', '#8fd66a', '#3f7d2c'] },
    fair: { ground: ['#5aa04a', '#62aa51'], speck: ['#74bb5f', '#467f39'], road: '#e2c08a', edge: '#b48a52', pebble: '#c49c62', water: '#3a8fd0', shore: 'rgba(0,0,0,0.25)', T: '🌳', R: '🪨', F: ['🎪', '🎠', '🎡'], deco: ['🎈', '🍿', '🎈'], flowers: ['#ff5c8a', '#ffd23f', '#7ad7ff'], high: ['#a8743e', '#d29a5a', '#6e4a24'] },
    city: { ground: ['#6f8f5a', '#779862'], speck: ['#8aa874', '#566f45'], road: '#8d9096', edge: '#4c4f55', pebble: '#a5a8ad', water: '#2f86cf', shore: '#d9c48e', T: '🌳', R: '🪨', deco: ['🌷', '🛴', '🌳'], lines: true, high: ['#8a8f98', '#a9aeb6', '#4f535a'] },
    ice: { ground: ['#dfeaf3', '#e9f1f8'], speck: ['#ffffff', '#c3d2e0'], road: '#a8b8c8', edge: '#7c8ea2', pebble: '#8fa0b3', water: '#9fd6f2', shore: '#b9cfe0', T: '🌲', R: '🪨', deco: ['⛄', '❄️', '🐧'], ice: true, high: ['#c9dcec', '#f4f9ff', '#8aa3ba'] },
    desert: { ground: ['#d9b274', '#d1aa6a'], speck: ['#e8c890', '#b8925a'], road: '#a77a46', edge: '#7a532c', pebble: '#8f6a40', water: '#ff6a1f', shore: '#2a1a14', T: '🌵', R: '🪨', deco: ['🦎', '🌵', '🦴'], lava: true, high: ['#c4683c', '#e08a52', '#7d3a1e'], plank: '#8a8580' },
    // The twelve maps of 2026-12: plank is a dock or a footbridge, roof a rooftop, a wall or a platform, and
    // cover the roof over a tunnel.
    harbor: { ground: ['#c9b98a', '#d1c193'], speck: ['#e0d2a6', '#a8996e'], road: '#8f8a80', edge: '#55514a', pebble: '#a9a49a', water: '#2f86cf', shore: '#e3d4a4', T: '🌴', R: '🪨', deco: ['⚓', '🦀', '🐚'], high: ['#b08a55', '#d1aa72', '#7a5c34'], B: '🏚️' },
    town: { ground: ['#7f838c', '#878b94'], speck: ['#9a9ea7', '#666a73'], road: '#5a5d66', edge: '#33363d', pebble: '#74777f', water: '#2f86cf', shore: 'rgba(0,0,0,0.28)', T: '🌳', R: '🪨', deco: ['🚲', '🪴', '📮'], high: ['#8a8f98', '#a9aeb6', '#4f535a'], roof: ['#a8483a', '#d06a52', '#6e2c22'], cover: '#d8a23a' },
    forest: { ground: ['#2f7a3a', '#358441'], speck: ['#4a9a52', '#235c2b'], road: '#b8925c', edge: '#8a6a3c', pebble: '#9c7a48', water: '#2f86c8', shore: 'rgba(0,0,0,0.28)', T: '🌲', R: '🪨', deco: ['🍄', '🌿', '🍄'], flowers: ['#ffd23f', '#ffffff', '#ff8fc2'], high: ['#4f9e45', '#79c467', '#7a5a3a'], roof: ['#7a5230', '#a0703c', '#4f331c'] },
    canyon: { ground: ['#c9884e', '#d19257'], speck: ['#e0a870', '#a56a38'], road: '#e6c79a', edge: '#b08a58', pebble: '#c9a877', water: '#3b1f14', shore: '#7a4a2a', T: '🌵', R: '🪨', deco: ['🦎', '🌵', '🦴'], gorge: true, high: ['#c4683c', '#e08a52', '#7d3a1e'], plank: '#8a5a2c' },
    ruins: { ground: ['#4f9a45', '#58a44d'], speck: ['#6cb55f', '#3b7d33'], road: '#cdb78f', edge: '#9a835a', pebble: '#b39c72', water: '#3a8fd0', shore: 'rgba(0,0,0,0.28)', T: '🌳', R: '🪨', deco: ['🌼', '🏺', '🌿'], flowers: ['#ffd23f', '#ffffff', '#c79bff'], high: ['#6fbf4f', '#8fd66a', '#3f7d2c'], roof: ['#8a8f9c', '#b0b5c0', '#5a5e69'], B: '🏛️' },
    swamp: { ground: ['#5b7f3d', '#638845'], speck: ['#7a9e55', '#44602c'], road: '#a58d5e', edge: '#7a6540', pebble: '#8f7a50', water: '#3d5f4a', shore: 'rgba(0,0,0,0.3)', T: '🌳', R: '🪨', deco: ['🐸', '🌾', '🍄'], high: ['#6f8a45', '#8fae5c', '#4a5e2c'], plank: '#9a744a' },
    mine: { ground: ['#8a7a62', '#93836a'], speck: ['#a8977c', '#6c5f4c'], road: '#5f5246', edge: '#3f352c', pebble: '#7a6c5e', water: '#2f7fc8', shore: 'rgba(0,0,0,0.3)', T: '🌲', R: '🪨', deco: ['⛏️', '💎', '🪵'], high: ['#8d8478', '#b0a698', '#5c544a'], roof: ['#6f6a72', '#8f8a93', '#4a464e'], cover: '#6b6570' },
    farm: { ground: ['#7fae45', '#88b84d'], speck: ['#9cc95f', '#5f8a30'], road: '#c9a56c', edge: '#9a7a48', pebble: '#b08d58', water: '#3a9ae0', shore: 'rgba(0,0,0,0.25)', T: '🌳', R: '🪨', deco: ['🌻', '🐔', '🌾'], flowers: ['#ffd23f', '#ffffff', '#ff8fc2'], high: ['#c9a23a', '#e3c45c', '#8a6d1f'], roof: ['#a83c2c', '#d05e48', '#6e2219'], B: '🛖' }
  };
  const blocked = { T: true, R: true, '~': true, B: true, F: true };

  let mode = recall('towers.mode', 'campaign') === 'free' ? 'free' : 'campaign';
  // Which of the three campaigns is picked on the setup screen (0, 1 or 2).
  let camp = Math.min(E.CAMPAIGNS.length - 1, Math.max(0, parseInt(recall('towers.camp', '0'), 10) || 0));
  // Free Play's maps in the campaigns' order, six to a group.
  const ORDER = E.CAMPAIGNS.flat().map(l => l[0]);
  // Saved choices are checked as the game's own names (Object.hasOwn, so "constructor" isn't one).
  let mapId = Object.hasOwn(E.MAPS, recall('towers.map', '')) ? recall('towers.map', '') : 'snail';
  let level = Object.hasOwn(E.DIFFICULTY, recall('towers.level', '')) ? recall('towers.level', '') : 'medium';
  let screen = 'setup';       // setup | play
  let g = null;
  let state = 'ready';        // ready (no wave yet) | playing | over
  let paused = false;
  let held = false;           // a paused level waits behind Continue and New game
  let counting = null;        // the 3, 2, 1 before a paused level moves again
  let speed = 1;
  let picked = null;          // { x, y } square
  let armed = null;           // a tower picked first, waiting for a square
  let hover = null;           // the square under the mouse, while a tower is armed
  let drag = null;            // a tower being dragged from the bar: { type, id, x0, y0, on, touch, btn }
  let dragAt = null;          // the square it's over, or null off the map
  let dragged = false;        // the click that ends a drag isn't a tap on the tower
  let run = null;             // a campaign: { step, score, kills, saved, saving, who, keepers } (keepers: whose saved Campaign it is)
  let barKey = '';
  const couldPay = {};        // which towers could be paid for last time the bar was drawn
  let banner = null;          // { text, sub, t }
  let last = performance.now();
  let infoKey = '', btnKey = '', nextKey = '';
  let lastTick = null;        // last countdown second we beeped on
  let particles = [], castleHurt = 0;
  let ground = null, groundKey = '';
  let extra = { roof: null, over: null };   // what stands over the road on this map (paintOver)

  // The map turns on an upright phone or tablet (never on a TV).
  const turnedNow = () => !TvPlay.on && window.innerWidth < 900 && window.innerHeight > window.innerWidth;
  let turned = turnedNow();
  window.addEventListener('resize', () => {
    infoKey = barKey = nextKey = '';
    if (turned !== turnedNow()) { turned = turnedNow(); groundKey = ''; if (view) view.resize(); }
  });

  // A leaderboard per map for Free Play, and one for each campaign (the first keeps the name it always had).
  const campBoard = i => (i ? `campaign${i + 1}` : 'campaign');
  const campName = i => `Campaign ${i + 1}`;
  const BOARDS = { ...Object.fromEntries(ORDER.map(id => [id, E.MAPS[id].label])), ...Object.fromEntries(E.CAMPAIGNS.map((_, i) => [campBoard(i), campName(i)])) };
  // The levels of the campaign being played, or of the one picked on the setup screen.
  const levels = () => E.CAMPAIGNS[run ? run.camp : camp];
  // With 21 leaderboards, the window shows the three campaigns and the six maps of one group: the group of the
  // map being looked at, or of the map picked when a campaign's leaderboard is open.
  const tabsFor = board => {
    const at = ORDER.includes(board) ? board : mapId;
    const group = Math.max(0, Math.floor(ORDER.indexOf(at) / 6));
    return [...E.CAMPAIGNS.map((_, i) => campBoard(i)), ...ORDER.slice(group * 6, group * 6 + 6)];
  };
  const shell = GameShell.create({ game: 'towers', boards: BOARDS, tabsFor, mount: $('stage'), onAgain: () => startGame(), onSetup: () => showSetup() });
  let view = null;

  const levelName = id => E.DIFFICULTY[id].label;
  const stepName = i => `Level ${i + 1}: ${E.MAPS[levels()[i][0]].label}`;

  // ---- the setup screen ------------------------------------------------------------------------------
  function paintSetup() {
    for (const b of $('modeSeg').querySelectorAll('[data-mode]')) {
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode && (mode === 'free' || Number(b.dataset.camp) === camp)));
    }
    $('campaignAbout').classList.toggle('hidden', mode !== 'campaign');
    $('freeAbout').classList.toggle('hidden', mode !== 'free');
    $('freeOpts').classList.toggle('hidden', mode !== 'free');
    $('campaignOpts').classList.toggle('hidden', mode !== 'campaign');
    // Free Play shows six maps at a time: the group the picked map is in.
    const group = Math.max(0, Math.floor(ORDER.indexOf(mapId) / 6));
    for (const b of $('groupSeg').querySelectorAll('[data-group]')) b.setAttribute('aria-pressed', String(Number(b.dataset.group) === group));
    const maps = $('mapSeg');
    if (maps.dataset.group !== String(group)) {
      maps.dataset.group = String(group);
      maps.textContent = '';
      for (const id of ORDER.slice(group * 6, group * 6 + 6)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.map = id;
        b.innerHTML = '<canvas aria-hidden="true"></canvas><span></span>';
        b.lastChild.textContent = E.MAPS[id].label;
        b.title = E.MAPS[id].blurb;
        b.onclick = () => { mapId = id; store('towers.map', id); paintSetup(); };
        maps.appendChild(b);
      }
      requestAnimationFrame(paintPreviews);
    }
    const list = $('campaignList');
    if (list.dataset.camp !== String(camp)) {
      list.dataset.camp = String(camp);
      list.textContent = '';
      E.CAMPAIGNS[camp].forEach(([id, lv], i) => {
        const li = document.createElement('li');
        li.innerHTML = '<b></b><span></span>';
        li.firstChild.textContent = `${i + 1}. ${E.MAPS[id].label}`;
        li.lastChild.textContent = levelName(lv);
        li.lastChild.className = `lvl-${lv}`;
        list.appendChild(li);
      });
    }
    for (const b of maps.children) b.setAttribute('aria-pressed', String(b.dataset.map === mapId));
    for (const b of $('levelSeg').querySelectorAll('[data-level]')) b.setAttribute('aria-pressed', String(b.dataset.level === level));
    $('mapAbout').textContent = E.MAPS[mapId].blurb;
    const kept = mode === 'campaign' && keptRun();
    $('continueBtn').classList.toggle('hidden', !kept);
    // On a TV the highlight may already be on Play (the save is read a moment after the page opens): it moves to Continue.
    if (kept && document.documentElement.classList.contains('tv') && document.activeElement === $('playBtn')) $('continueBtn').focus();
    if (kept) $('continueBtn').textContent = `▶ Continue at level ${kept.step + 1}: ${E.MAPS[E.CAMPAIGNS[camp][kept.step][0]].label} (${kept.score.toLocaleString('en-US')} points)`;
    $('playBtn').textContent = kept ? '▶ Start over at level 1' : '▶ Play';
    // With a game to go back to, Continue is the bright button and Start over the quiet one.
    $('playBtn').classList.toggle('primary', !kept);
    $('playBtn').classList.toggle('ghost', !!kept);
  }
  // A small picture of each map on its button.
  function paintPreviews() {
    for (const b of $('mapSeg').children) {
      const cv = b.querySelector('canvas'), w = cv.clientWidth;
      if (!w) continue;
      const c = w / E.COLS, dpr = Math.max(1, window.devicePixelRatio || 1);
      cv.width = Math.round(w * dpr); cv.height = Math.round(c * E.ROWS * dpr);
      const map = E.parseMap(b.dataset.map);
      const pic = paintGround(map, c, false), top = paintOver(map, c, false);
      for (const layer of [pic, top.roof, top.over]) if (layer) cv.getContext('2d').drawImage(layer, 0, 0, cv.width, cv.height);
    }
  }
  $('modeSeg').addEventListener('click', e => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    mode = b.dataset.mode;
    store('towers.mode', mode);
    if (mode === 'campaign') { camp = Number(b.dataset.camp) || 0; store('towers.camp', String(camp)); }
    paintSetup();
    requestAnimationFrame(paintPreviews);
  });
  // Free Play's three groups of maps: picking a group picks its first map.
  $('groupSeg').addEventListener('click', e => {
    const b = e.target.closest('[data-group]');
    if (!b) return;
    const first = ORDER[Number(b.dataset.group) * 6];
    if (Math.floor(ORDER.indexOf(mapId) / 6) !== Number(b.dataset.group)) { mapId = first; store('towers.map', first); }
    paintSetup();
  });
  $('levelSeg').addEventListener('click', e => {
    const b = e.target.closest('[data-level]');
    if (!b) return;
    level = b.dataset.level;
    store('towers.level', level);
    paintSetup();
  });
  // Play starts a game. With a saved Campaign it reads Start over, and that asks first, because it erases the save.
  $('playBtn').addEventListener('click', async () => {
    Blip.unlock();
    const fresh = freshCampaigns();
    if (fresh !== true && !(await fresh)) return;   // (with nothing to wait for, the map is there at the press)
    const kept = mode === 'campaign' && keptRun();
    if (kept && !(await ArcadeBack.ask('Start over? Your saved Campaign will be erased.', { yes: 'Start over', no: 'Keep it' }))) return;
    startGame(null, !!kept);
  });

  function showSetup() {
    killDrag();
    screen = 'setup';
    run = null;
    stopCount();
    paused = false;
    held = false;
    message(null);
    shell.hideOver();
    document.body.dataset.screen = 'setup';
    document.body.dataset.state = 'ready';
    $('setup').classList.remove('hidden');
    $('play').classList.add('hidden');
    paintSetup();
    requestAnimationFrame(paintPreviews);
    lookForCampaigns();
  }

  // A Campaign is kept on this device as it goes (the level it's on, the score from
  // the levels before, and its row on the board), so a reload or Back doesn't lose it.
  // It belongs to whoever was playing: someone else on the same device is never offered it.
  // Each campaign is kept by itself, and each person's apart, so nobody's Play erases someone else's.
  const keptKey = (i, who) => `${oldKey(i)}:${who}`;
  // Before 2026-12-26 a device kept one per campaign, whoever's it was. One of those is still its owner's.
  const oldKey = i => (i ? `towers.campaign${i + 1}` : 'towers.campaign');
  const readKept = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
  // A short upright phone: the score column stands beside the map (towers.html), and the map takes all the height there is.
  const shortUpright = window.matchMedia('(max-width: 600px) and (max-height: 760px) and (orientation: portrait)');
  function whoPlays() {
    const w = ArcadeKit.boardWho();
    if (!w) return '';
    // A guest is the device's guest id and the name: the id alone is the same for every guest on the device.
    return w.profileToken ? `p:${(ArcadeProfile.get() || {}).id}` : `g:${w.guestId || ''}:${String(w.name || '').toLowerCase()}`;
  }
  function keepRun() {
    try {
      // A Free Play game leaves a kept Campaign alone; a Campaign back at level 1, or over, has nothing to keep.
      const who = whoPlays();
      if (!run || !run.keepers.has(who)) return;
      const key = keptKey(run.camp, who), old = readKept(oldKey(run.camp));
      const rec = run.step > 0 && !run.done ? { step: run.step, score: run.score, kills: run.kills, saved: run.saved, who, id: run.id = run.id || newId(run.saved) } : null;
      if (rec) localStorage.setItem(key, JSON.stringify({ ...rec, shared: isPerson(who), at: Date.now() }));
      else localStorage.removeItem(key);
      share(run.camp, rec, who);
      if (old && old.who === who) localStorage.removeItem(oldKey(run.camp));
    } catch { /* private mode */ }
  }
  // Someone signed in has their Campaigns kept with their profile too (paused.js), so each goes on from the level it
  // reached on any of their devices. The copy on the device is what the setup screen reads, and it follows that one:
  // shared says it's been handed over, so one that's gone from the profile was finished or started over elsewhere.
  // (One from before it had an id goes by its row on the leaderboard, which its copies have in common.)
  const newId = saved => (saved && saved.id ? `row${String(saved.id).padStart(6, '0')}` : `run${Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}`);
  const isPerson = who => who.startsWith('p:');
  const campGame = i => `towers-campaign${i + 1}`;
  // A Campaign has an id of its own (run.id), the same on every device, and the arcade keeps one copy of it: the one
  // that's further along. Of two devices that continue it from the same level only the first goes on with it, and
  // the other one is told, the way it is in the other games.
  // campStamps: the copy of each Campaign that the setup screen is showing.
  const campStamps = E.CAMPAIGNS.map(() => '');
  function share(i, rec, who, how = {}) {
    if (!isPerson(who) || who !== whoPlays()) return;
    if (!rec) { ArcadePaused.clear(campGame(i)); return; }
    const mine = run;
    const stamp = ArcadePaused.keep(campGame(i), rec, '', ArcadePaused.owner(), { run: rec.id, far: rec.step, ...how, lost: () => {
      if (mine && run === mine && screen === 'play' && mine.who === who) playedElsewhere();
    } });
    if (mine && !how.older) mine.stamp = stamp;
  }
  // The Campaign that was being played here goes on somewhere else, so this page is out of it.
  function playedElsewhere() {
    pausedGame.drop();
    run.done = true;   // (a save that's still on its way doesn't keep it again)
    showSetup();
    toast('This game was picked up somewhere else.', 6000);
  }
  // A level is only kept once it's won, and that's a long time to play for nothing: after each wave the page asks
  // whether the Campaign is still its own.
  let checking = false;
  async function checkCampaign() {
    const mine = run;
    if (!mine || checking || !mine.stamp || !isPerson(mine.who) || mine.who !== whoPlays()) return;
    checking = true;
    try {
      const ok = await ArcadePaused.still(campGame(mine.camp));
      if (!ok && run === mine && screen === 'play' && state !== 'over') playedElsewhere();
    } finally { checking = false; }
  }
  let asked = 0;
  async function lookForCampaigns() {
    const who = whoPlays(), now = ++asked;
    if (!isPerson(who)) return;
    for (let i = 0; i < E.CAMPAIGNS.length; i++) {
      const still = () => now === asked && screen === 'setup' && whoPlays() === who;
      let found = await ArcadePaused.find(campGame(i));
      if (!still()) return;
      campStamps[i] = found ? found.stamp : '';
      const key = keptKey(i, who), before = readKept(oldKey(i)), local = readKept(key) || (before && before.who === who ? before : null);
      // One this device had from before: it's handed over, behind the one the profile already has if there is one.
      if (local && !local.shared && keptRun(i)) {
        share(i, { step: local.step, score: local.score, kills: local.kills, saved: local.saved, who, id: local.id || newId(local.saved) }, who, { older: !!found });
        if (!found) { found = { state: local }; campStamps[i] = ArcadePaused.stampHere(campGame(i)); }
      }
      try {
        if (found) localStorage.setItem(key, JSON.stringify({ ...found.state, who, shared: true }));
        else if (local) localStorage.removeItem(key);
        if (before && before.who === who) localStorage.removeItem(oldKey(i));
      } catch { /* private mode */ }
    }
    paintSetup();
  }
  // A setup screen that was left open can show a Campaign from before it went on, or was started over, on another
  // device. So it looks again before it plays one, and when someone comes back to the page. False while a first
  // press is still waiting for that. (With no answer it plays the one it knows: the arcade tells the two apart.)
  let pressing = false;
  function freshCampaigns() {
    if (pressing) return false;
    if (mode !== 'campaign' || !isPerson(whoPlays())) return true;
    pressing = true;
    return Promise.race([lookForCampaigns(), new Promise(done => setTimeout(done, 2500))]).catch(() => {}).then(() => { pressing = false; return screen === 'setup'; });
  }
  const lookAgain = () => { if (!document.hidden && screen === 'setup' && !pressing) lookForCampaigns(); };
  document.addEventListener('visibilitychange', lookAgain);
  addEventListener('pageshow', e => { if (e.persisted) lookAgain(); });
  const cleanId = v => (typeof v === 'string' && /^[a-z0-9]{6,40}$/.test(v) ? v : '');
  function keptRun(i = camp) {
    try {
      const who = whoPlays();
      const r = readKept(keptKey(i, who)) || readKept(oldKey(i));
      if (!r || !Number.isInteger(r.step) || r.step < 1 || r.step >= E.CAMPAIGNS[i].length || !Number.isFinite(r.score) || r.score < 0) return null;
      if (r.who !== who) return null;
      const saved = r.saved && Number.isInteger(r.saved.id) && typeof r.saved.key === 'string' ? { id: r.saved.id, key: r.saved.key } : null;
      return { camp: i, step: r.step, score: Math.floor(r.score), kills: Number.isInteger(r.kills) ? Math.max(0, r.kills) : 0, saved, saving: null, id: cleanId(r.id) };
    } catch { return null; }
  }

  // Play (and Play again): a Campaign starts at level 1; Free Play on the map and difficulty picked.
  // Continue picks a kept Campaign up at the level it reached.
  // over: a Campaign that was on the screen is started over, so that one goes.
  function startGame(resume = null, over = false) {
    // (Play again gives up the Campaign that was being played.)
    const last = run && run.stamp && run.camp === camp ? run.stamp : '';
    screen = 'play';
    document.body.dataset.screen = 'play';
    $('setup').classList.add('hidden');
    $('play').classList.remove('hidden');
    if (resume) run = resume;
    else if (mode === 'campaign') run = { camp, step: 0, score: 0, kills: 0, saved: null, saving: null };
    else run = null;
    if (run) {
      run.who = whoPlays(); run.keepers = new Set([run.who]); [mapId, level] = levels()[run.step];
      // The saved Campaign this one plays on from, or starts over: the one that was on the screen, if there was one.
      const shown = resume || over ? campStamps[run.camp] || ArcadePaused.stampHere(campGame(run.camp)) : last;
      const stamp = isPerson(run.who) ? shown : '';
      if (stamp) ArcadePaused.own(campGame(run.camp), stamp); else ArcadePaused.began(campGame(run.camp));
    }
    keepRun();
    pausedGame.began();
    reset();
  }
  $('continueBtn').addEventListener('click', async () => {
    Blip.unlock();
    if (!(await freshCampaigns())) return;
    const r = keptRun();
    if (r) startGame(r); else paintSetup();
  });
  // Who's playing can change on the setup (signing in, picking a guest name), and with it whose Campaign is offered.
  // Someone else taking over in the middle of a Campaign plays on, but their score goes on a row of their own.
  if (typeof ArcadeProfile !== 'undefined') ArcadeProfile.onChange(() => {
    if (screen === 'setup') { paintSetup(); lookForCampaigns(); return; }
    if (!run || run.who === whoPlays()) return;
    run.who = whoPlays();
    run.saved = null;
    // It's kept for them too, unless they have a Campaign of their own saved: that one stays as it is.
    if (!keptRun(run.camp)) run.keepers.add(run.who);
    keepRun();
  });

  // A new map: gold, lives and towers start over; a Campaign's score carries on.
  // (thawed: a paused level being put back, as it was.)
  function reset(thawed = null) {
    killDrag();
    stopCount();
    held = false;
    if (run) [mapId, level] = levels()[run.step];
    g = thawed || E.create({ map: mapId, level });
    if (run && !thawed) g.score = run.score;
    if (!view) view = GameShell.fitCanvas($('canvas'), { aspect: () => (turned ? E.ROWS / E.COLS : E.COLS / E.ROWS), maxHeight: () => (window.innerWidth >= 900 || shortUpright.matches ? Infinity : Math.max(320, window.innerHeight * 0.66)), fitScreen: 'phone' });
    else view.resize();
    state = thawed && thawed.wave > 0 ? 'playing' : 'ready';
    paused = false;
    $('pauseBtn').textContent = '⏸';
    message(null);
    picked = null;
    armed = null;
    particles = [];
    lastTick = null;
    groundKey = '';
    const m = E.MAPS[mapId];
    const two = g.map.kind === 'fork' ? 'The road splits!' : g.map.kind === 'two' ? 'Two ways in!' : '';
    banner = thawed ? null : run
      ? { text: stepName(run.step), sub: levelName(level), t: 3.5 }
      : { text: m.label, sub: `${levelName(level)} · ${two || 'Build a tower and the waves will come.'}`, t: 3 };
    shell.hideOver();
    document.body.dataset.state = state;
    btnKey = nextKey = barKey = '';
    for (const k of Object.keys(couldPay)) delete couldPay[k];
    hud();
    renderInfo(true);
    // The bar and the line over it are drawn now, not on the next frame: the line is empty until it's first
    // written, and filling it a frame late moved the towers down under a press that was already on its way.
    renderBar();
    // The map was fitted above, before those lines were written. Where it's as tall as the room left under it
    // (a short upright phone), it's fitted again now that they take their room, not a frame later.
    view.resize();
  }

  // Which side is speeding monsters up, as the player sees it: up top and down low, or right and left on a turned map.
  const sideName = r => (turned ? (r === 0 ? 'on the right' : 'on the left') : r === 0 ? 'up top' : 'down low');

  // The wave button: call the next wave now, with its clock and bonus.
  function hud() {
    $('gold').textContent = g.gold;
    $('lives').textContent = g.lives;
    $('wave').textContent = `${g.wave}/${g.waves}`;
    $('score').textContent = g.score.toLocaleString('en-US');
    $('score').classList.toggle('long', g.score >= 100000);
    const cd = g.countdown;
    let title, sub = '', frac = 0, disabled = false;
    if (state === 'over') { title = g.phase === 'won' ? 'Victory!' : 'Game over'; disabled = true; }
    else if (g.wave >= g.waves) { title = 'Last wave!'; sub = 'Hold them off!'; disabled = true; }
    else if (!E.canCall(g)) { title = `Wave ${g.wave} is coming…`; sub = `${g.spawnQueue.length} more on the way`; disabled = true; }
    else if (g.wave === 0 && cd == null) { title = '▶ Start wave 1'; sub = `Or build a tower: wave 1 comes ${E.FIRST_BREAK}s later`; }
    else {
      const bonus = E.earlyBonus(g);
      title = `▶ Call wave ${g.wave + 1} now`;
      if (cd != null) {
        sub = `Comes by itself in ${Math.ceil(cd)}s${bonus ? ` · +${bonus} 🪙 bonus` : ''}`;
        frac = cd / (g.wave === 0 ? E.FIRST_BREAK : E.BREAK);
      } else sub = `+${bonus} 🪙 for calling it early`;
    }
    const key = [title, sub, disabled].join('|');
    if (key !== btnKey) {
      btnKey = key;
      const b = $('waveBtn');
      b.disabled = disabled;
      b.querySelector('b').textContent = title;
      b.querySelector('small').textContent = sub;
      // The button changing height moves what's under it, and an open card with it.
      if ($('info').classList.contains('on-map')) placeCard();
    }
    $('waveBtn').querySelector('.timer').style.width = `${Math.round(frac * 100)}%`;

    // What's in the next wave. On a fork it's marked 🔀: the road it takes shows on the map.
    const n = g.wave + 1;
    const nk = state === 'over' || n > g.waves ? '' : [n, g.map.kind === 'fork' ? g.nextRoute : '', g.rush, turned].join('|');
    if (nk !== nextKey) {
      const rows = $('nextUp').offsetHeight;
      nextKey = nk;
      const box = $('nextUp');
      box.innerHTML = '';
      if (nk) {
        const counts = {};
        for (const t of E.waveList(n)) counts[t] = (counts[t] || 0) + 1;
        box.append(`Wave ${n}:`);
        if (g.map.kind === 'fork') {
          const s = document.createElement('span');
          s.className = 'way';
          s.textContent = '🔀';
          box.appendChild(s);
        }
        for (const [t, k] of Object.entries(counts)) {
          const s = document.createElement('span');
          s.textContent = `${E.ENEMIES[t].emoji} ${E.ENEMIES[t].label}${k > 1 ? ` ×${k}` : ''}`;
          box.appendChild(s);
        }
        // While one side speeds monsters up, it says which (the white arrows on the map show it too).
        if (g.rush != null) {
          const s = document.createElement('span');
          s.className = 'way rush';
          s.textContent = `💨 faster ${sideName(g.rush)}`;
          box.appendChild(s);
        }
      }
      // More chips can take another row; the map gives up that much, so the towers stay on the screen.
      if (view && box.offsetHeight !== rows) view.resize();
    }
  }

  function callWave() {
    if (held) { resume(); return; }
    if (paused) pause(false);
    if (state === 'over') return;
    if (!E.startWave(g)) return;
    Blip.unlock();
    react();
  }

  // The first wave starting turns "ready" into "playing".
  function waveStarted() {
    if (state === 'ready') {
      state = 'playing';
      document.body.dataset.state = 'playing';
      if (window.ArcadeStats) ArcadeStats.play();
    }
    const list = E.waveList(g.wave);
    const boss = list.includes('ogre');
    banner = { text: `Wave ${g.wave}`, sub: boss ? '👹 Boss wave!' : `${list.length} monsters coming`, t: 1.8 };
    Blip.tune(boss ? [[220, 0.15], [196, 0.15], [165, 0.3]] : [[440, 0.08], [660, 0.12]], { type: 'square', volume: 0.05 });
  }

  // A level counts as begun once there's something to lose: a tower, a wave, or the first wave's clock.
  const begun = () => !!g && (g.towers.length > 0 || g.wave > 0 || g.countdown != null);
  // Pausing a level that's begun freezes it and keeps it (public/paused.js), so Back, a reload or the page
  // closing never loses it. Carrying on counts 3, 2, 1 first, with the map in view.
  function pause(on = counting ? true : !paused) {
    if (state === 'over' || screen !== 'play') return;
    if (held) { if (!on) resume(); return; }
    if (!on) { if (paused) resume(); return; }
    if (paused && !counting) return;
    stopCount();
    paused = true;
    message('Paused', TvPlay.on ? 'Press OK on the map, or Start on a game controller, to keep going.' : 'Tap or press P to keep going.');
    $('pauseBtn').textContent = '▶';
    if (begun()) pausedGame.keep();
  }
  function stopCount() {
    if (counting) { counting.cancel(); counting = null; }
  }
  function resume() {
    if (screen !== 'play' || state === 'over' || !paused || counting) return;
    if (!pausedGame.pickUp()) return;
    held = false;
    document.body.dataset.state = state;
    message(null);
    Blip.unlock();
    counting = ArcadePaused.count($('stage'), () => {
      counting = null;
      paused = false;
      last = performance.now();
      $('pauseBtn').textContent = '⏸';
    });
  }
  // How to play and the Points chart (points.js) stop the game while they're open. A level that was moving when one
  // opened counts 3, 2, 1 after it closes, the same as carrying on from Pause, so nobody is caught out.
  let coverWait = false;
  Tutorial.watch(open => {
    const moving = screen === 'play' && state !== 'over' && !held && (!paused || counting) && begun();
    if (open) {
      if (moving) { stopCount(); paused = false; coverWait = true; }
      return;
    }
    if (!coverWait) return;
    coverWait = false;
    if (screen !== 'play' || state === 'over' || held || paused) return;
    paused = true;
    counting = ArcadePaused.count($('stage'), () => { counting = null; paused = false; last = performance.now(); });
  });
  // The paused level waiting: the map as it was left, behind Continue and New game.
  function hold() {
    killDrag();
    stopCount();
    cancelPick();
    held = true;
    paused = true;
    document.body.dataset.state = 'held';
    $('pauseBtn').textContent = '▶';
    message('Tower Defense', `${pausedLine()}.`);
    heldBtns.focus();
  }
  function message(title, text) {
    $('stageMsg').classList.toggle('hidden', !title);
    heldBtns.show(!!title && held);
    if (title) { $('stageMsg').querySelector('b').textContent = title; const line = $('stageMsg').querySelector('span'); line.textContent = text || ''; line.hidden = !text; }
  }
  // The line under the game's name while a paused level waits: a Campaign names its level, Free Play its wave.
  const pausedLine = () => `Paused on ${run ? `level ${run.step + 1}` : `wave ${g.wave} of ${g.waves}`} with ${g.score.toLocaleString('en-US')} point${g.score === 1 ? '' : 's'}`;
  // The most a Campaign can have scored before its level n.
  const scoreBefore = (c, n) => E.CAMPAIGNS[c].slice(0, n).reduce((sum, [id, lv]) => sum + E.maxScore(id, lv), 0);
  // A paused level as plain data: the level itself (the engine's freeze), the speed, and the Campaign it's part of.
  function freeze() {
    return {
      v: 1, speed, level: E.freeze(g),
      run: run ? { camp: run.camp, step: run.step, score: run.score, kills: run.kills, saved: run.saved ? { id: run.saved.id, key: run.saved.key } : null, stamp: run.stamp || '', id: run.id || '' } : null
    };
  }
  // …and back again. It reads from storage, so everything is checked: the Campaign has to be one of the three, on
  // one of its levels, with a score from the levels before that they could have given, and the level itself has
  // to be one the engine could have been in the middle of. Null for anything else.
  function thaw(d) {
    try {
      if (!d || typeof d !== 'object' || d.v !== 1 || !SPEEDS.includes(d.speed) || !d.level || typeof d.level !== 'object') return null;
      let r = null;
      if (d.run != null) {
        const q = d.run;
        if (typeof q !== 'object' || !Number.isInteger(q.camp) || q.camp < 0 || q.camp >= E.CAMPAIGNS.length) return null;
        if (!Number.isInteger(q.step) || q.step < 0 || q.step >= E.CAMPAIGNS[q.camp].length) return null;
        if (!Number.isInteger(q.score) || q.score < 0 || q.score > scoreBefore(q.camp, q.step) || !Number.isInteger(q.kills) || q.kills < 0 || q.kills > 100000) return null;
        const [id, lv] = E.CAMPAIGNS[q.camp][q.step];
        if (d.level.map !== id || d.level.level !== lv) return null;
        const saved = q.saved && Number.isInteger(q.saved.id) && typeof q.saved.key === 'string' && q.saved.key.length <= 200 ? { id: q.saved.id, key: q.saved.key } : null;
        r = { camp: q.camp, step: q.step, score: q.score, kills: q.kills, saved, saving: null, stamp: cleanId(q.stamp), id: cleanId(q.id) };
      }
      const game = E.thaw(d.level, { carry: r ? r.score : 0 });
      return game ? { game, run: r, speed: d.speed } : null;
    } catch { return null; }
  }
  const heldBtns = ArcadePaused.buttons($('stageMsg'), { onContinue: () => resume(), onNew: () => pausedGame.wantNew(), game: 'towers' });
  // (The setup screen has a Continue of its own, for a saved Campaign, so this one goes by another name.)
  $('stageMsg').querySelector('#continueBtn').id = 'pausedContinueBtn';
  const pausedGame = ArcadePaused.keeper('towers', {
    at: () => (screen === 'setup' ? 'ready' : held ? 'held' : state === 'over' ? 'over' : paused && !counting ? 'paused' : 'live'),
    freeze, line: pausedLine,
    load(data) {
      const t = thaw(data);
      if (!t) return false;
      screen = 'play';
      document.body.dataset.screen = 'play';
      $('setup').classList.add('hidden');
      $('play').classList.remove('hidden');
      run = t.run;
      // (Its Campaign's own copy, from the start of this level, is the same game: it's the one that goes when it's kept.)
      if (run) {
        run.who = whoPlays(); run.keepers = new Set([run.who]);
        if (run.stamp) ArcadePaused.own(campGame(run.camp), run.stamp); else ArcadePaused.began(campGame(run.camp));
      } else { mapId = t.game.map.id; level = t.game.level; }
      setSpeed(t.speed);
      reset(t.game);
      return true;
    },
    hold,
    fresh: () => showSetup(),
    resume
  });

  // ---- the info panel under the map ------------------------------------------------------------
  function renderInfo(force) {
    const tower = picked && E.towerAt(g, picked.x, picked.y);
    const key = JSON.stringify([picked, tower && tower.level, g.gold, state, g.towers.length]);
    if (!force && key === infoKey) return;
    infoKey = key;
    const box = $('info');
    box.innerHTML = '';
    box.classList.remove('on-map');
    box.style.top = box.style.left = box.style.width = box.style.minHeight = '';
    if (state === 'over') { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    if (tower) {
      const def = E.TOWERS[tower.type], s = E.stats(tower), up = E.upgradeCost(tower);
      const head = document.createElement('div');
      head.className = 'tower-head';
      head.innerHTML = '<span class="em"></span><div><b></b><small></small><small class="kills"></small></div>';
      head.querySelector('.em').textContent = def.emoji;
      head.querySelector('b').textContent = `${def.label} · level ${tower.level + 1} of ${def.levels.length}`;
      head.querySelector('small').textContent = def.blurb;
      // The towers that never hurt a monster themselves have nothing to count.
      if (s.pays || s.boost || tower.type === 'net') head.querySelector('.kills').remove();
      else head.querySelector('.kills').textContent = `Monsters defeated: ${tower.kills}`;
      const st = document.createElement('div');
      st.className = 'tower-stats';
      const now = statBits(tower.type, tower.level, tower.high);
      const bits = now.map(b => b[1]);
      // (A Gold Mine reaches nothing, and a Rally Flag reaches towers, so the line is only for the rest.)
      if (tower.high && !s.pays && !s.boost) bits.push('⛰️ On higher ground, reaches monsters further away.');
      st.textContent = bits.join(' · ');
      // What the upgrade gives: only the numbers that change.
      if (up != null) {
        const was = new Set(now.map(b => b[1]));
        const gain = statBits(tower.type, tower.level + 1, tower.high).map(b => b[1]).filter(text => !was.has(text));
        if (gain.length) {
          const next = document.createElement('span');
          next.className = 'tower-next';
          next.textContent = NEXT_WORDS(gain);
          st.appendChild(next);
        }
      }
      const actions = document.createElement('div');
      actions.className = 'tower-actions';
      const upBtn = document.createElement('button');
      upBtn.textContent = up == null ? 'Fully upgraded' : `⬆ Upgrade (${up})`;
      upBtn.disabled = up == null || g.gold < up;
      upBtn.onclick = () => doUpgrade();
      const sellBtn = document.createElement('button');
      sellBtn.textContent = `💰 Sell (+${E.sellValue(tower)})`;
      sellBtn.onclick = () => doSell();
      actions.append(upBtn, sellBtn);
      box.append(head, st, actions);
      placeCard(tower);
      return;
    }
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = !g.towers.length
      ? `Once you build, wave 1 comes in ${E.FIRST_BREAK} seconds, and after each wave you get a short break to build more.`
      : `${TvPlay.on ? 'Press OK on a tower' : 'Tap a tower'} to upgrade or sell it. Towers on higher ground, reach monsters further away.`;
    box.appendChild(p);
  }

  // The card's words for a tower's numbers, each phrase in one place. s is the level's numbers
  // (towers-engine.js) and far is its reach with higher ground counted.
  // (The wording is Dest's, 2026-12-08. On the Poison card PHY is the dart's own hit and DOT is the poison;
  // How to play says what the letters mean.)
  const every = rate => Math.round(10 / rate) / 10;   // seconds between shots, to one decimal ("2", "3.6")
  const STAT_WORDS = {
    damage: s => `Damage ${s.damage}`,
    dot: s => `Damage: PHY- ${s.damage}, DOT- ${s.poison}/sec for ${s.lasts} sec`,
    burn: s => `Damage ${s.burn}/sec`,
    beam: s => `Damage ${s.beam}-${s.peak}/sec`,
    pays: s => `Pays ${s.pays} gold after every wave`,
    reach: (s, far) => `Reach ${far}`,
    // One a second or faster counts shots in a second; slower counts the seconds for one shot.
    rate: (s, far, type) => (type === 'net' ? `1 net every ${every(s.rate)} sec` : s.rate < 1 ? `1 shot/${every(s.rate)} sec` : `${s.rate} ${s.rate === 1 ? 'shot' : 'shots'}/sec`),
    splash: s => `Blast ${s.splash}`,
    slow: s => `Slows ${Math.round(s.slow * 100)}%`,
    chain: s => `Jumps ×${s.chain}`,
    near: s => `Can't hit within ${s.near} squares of tower`,
    boost: s => `Towers near it shoot ${Math.round(s.boost * 100)}% faster`
  };
  const NEXT_WORDS = gains => `Next level: ${gains.join(', ')}`;
  // Which of them a level has, in the order the card lists them: [what, the words].
  const tenth = n => Math.round(n * 10) / 10;
  function statBits(type, level, high) {
    const s = E.TOWERS[type].levels[level], far = tenth(E.reachAt(type, level, high));
    const has = { damage: s.damage != null && !s.poison, dot: s.poison, burn: s.burn, beam: s.beam, pays: s.pays, reach: far, rate: s.rate, splash: s.splash, slow: s.slow, chain: s.chain, near: s.near, boost: s.boost };
    return Object.keys(STAT_WORDS).filter(k => has[k]).map(k => [k, STAT_WORDS[k](s, far, type)]);
  }

  // On a phone held upright the map gets all the room there is, so a picked
  // tower's card floats over the controls under the map: from just under the
  // wave button down to the bottom of the build bar (higher only if it needs
  // the room). The map, the castle included, and the wave button stay in sight;
  // picking anything else, or the tower again, puts it away.
  const upright = () => !TvPlay.on && window.matchMedia('(max-width: 899px) and (orientation: portrait)').matches;
  function placeCard() {
    if (!upright()) return;
    const box = $('info');
    box.classList.add('on-map');
    const bar = $('buildBar'), wave = document.querySelector('.wave-bar'), play = $('play');
    box.style.left = '0px';
    box.style.width = `${play.clientWidth}px`;
    const bottom = bar.offsetTop + bar.offsetHeight, under = wave.offsetTop + wave.offsetHeight + (window.innerHeight <= 700 ? 1 : 4);
    box.style.minHeight = `${Math.max(0, bottom - under)}px`;
    // It ends where the towers end, so Upgrade and Sell are always on the screen. A long card on a very
    // small phone reaches up over the wave button, and only then over the map's last row.
    box.style.top = `${Math.min(under, bottom - box.offsetHeight)}px`;
  }

  // ---- the build bar: every tower with its picture, name and price -------------------------------
  const touchOnly = () => !TvPlay.on && window.matchMedia('(hover: none)').matches;
  const cost = type => E.TOWERS[type].levels[0].cost;
  function paintBar() {
    const row = $('buildRow');
    row.innerHTML = '';
    TYPES.forEach((type, i) => {
      const def = E.TOWERS[type];
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.type = type;
      b.innerHTML = '<span class="key"></span><span class="em"></span><span class="nm"></span><span class="cost"></span>';
      b.querySelector('.key').textContent = KEYS[i];
      b.querySelector('.em').textContent = def.emoji;
      b.querySelector('.nm').textContent = def.label;
      b.querySelector('.cost').textContent = `${cost(type)} 🪙`;
      b.title = `${def.label}: ${def.blurb} (${KEYS[i]})`;
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => { if (dragged) { dragged = false; return; } chooseTower(type); });
      row.appendChild(b);
    });
  }
  // Lit up when you can pay for it, gray when you can't, and a quick flash the
  // moment one becomes affordable. Checked every frame, redrawn only on a change.
  function renderBar() {
    const spot = picked && E.canBuild(g, picked.x, picked.y);
    const key = [g.gold, armed, spot ? 1 : 0, state, TvPlay.on ? 1 : 0, drag && drag.on && !drag.dead ? 1 : 0].join('|');
    if (key === barKey) return;
    const first = !barKey;
    barKey = key;
    for (const b of $('buildRow').children) {
      const type = b.dataset.type, def = E.TOWERS[type], can = g.gold >= cost(type);
      b.classList.toggle('can', can);
      b.classList.toggle('cant', !can);
      b.setAttribute('aria-disabled', String(!can));
      b.setAttribute('aria-pressed', String(armed === type));
      b.setAttribute('aria-label', `${def.label}, ${cost(type)} gold${can ? '' : `, you need ${cost(type) - g.gold} more`}`);
      if (can && couldPay[type] === false && !first) {
        b.classList.remove('lit');
        void b.offsetWidth;   // start the flash over
        b.classList.add('lit');
      }
      couldPay[type] = can;
    }
    // On an upright phone the line is kept short enough for one line.
    const how = $('buildHow'), short = upright() || (!TvPlay.on && window.matchMedia('(orientation: landscape) and (max-height: 600px) and (pointer: coarse)').matches);
    if (armed && drag && drag.on && !drag.dead) how.textContent = 'Let go on a lit square to build.';
    else if (armed) {
      const name = E.TOWERS[armed].label;
      how.textContent = TvPlay.on ? `Now press OK on a lit square for the ${name}.`
        : short ? `Tap a lit square, or the ${name} again to cancel.`
          : touchOnly() ? `Now tap a lit square for the ${name}, or tap the ${name} again to cancel.`
            : `Now pick a lit square for the ${name}. Esc or a right-click cancels.`;
    } else if (spot) {
      how.textContent = short ? 'Now pick a tower, or tap the square again to cancel.'
        : touchOnly() ? 'Now pick a tower to build on that square, or tap the square again to cancel.'
          : TvPlay.on ? 'Now pick a tower to build on that square.'
            : 'Now pick a tower to build on that square. Esc or a right-click cancels.';
    } else how.textContent = short ? 'Pick a square then a tower, or a tower then a square.' : 'Pick an empty square and then a tower, or pick a tower and then a square.';
    document.body.classList.toggle('td-armed', !!armed);
    paintSay();
  }
  // A tower picked from the row says what it does, in its own words, on a strip over the map (a finger has no
  // hover to read it from). Taps go through the strip, and it moves to the other end of the map when the square
  // being looked at is under it. A tower you can't pay for yet says it for a few seconds too.
  let sayType = null, sayUntil = 0, sayKey = '';
  function paintSay(at) {
    const type = state === 'over' ? null : armed || (sayType && performance.now() < sayUntil ? sayType : null);
    const box = $('towerSay');
    if (type !== sayKey) {
      sayKey = type;
      box.classList.toggle('hidden', !type);
      if (type) {
        const def = E.TOWERS[type];
        box.innerHTML = '<b></b> <span></span>';
        box.querySelector('b').textContent = `${def.emoji} ${def.label}`;
        box.querySelector('span').textContent = def.blurb;
      }
    }
    if (type) box.classList.toggle('low', sayEnd(at));
  }
  // Which end of the map the strip takes: the one where it covers less of the road, counting the squares by a way
  // in most of all, so monsters walking in are never under it (a finger can't nudge it away the way a mouse can).
  // With a mouse, a drag or the TV's cursor, it also steps away from the square being looked at.
  function sayEnd(at) {
    const rows = turned ? E.COLS : E.ROWS, down = sq => (turned ? sq[0] : sq[1]);
    const cover = Math.ceil(($('towerSay').offsetHeight + 8) / (($('stage').clientHeight || 1) / rows));
    const under = (d, low) => (low ? d >= rows - cover : d < cover);
    const cost = low => g.map.squares.reduce((n, road) => n + road.reduce((m, sq, i) => m + (under(down(sq), low) ? (i < 6 ? 5 : 1) : 0), 0), 0);
    let low = cost(true) <= cost(false);
    if (at) { const d = turned ? at.x : at.y; if (low ? d >= rows - cover - 1 : d <= cover) low = !low; }
    return low;
  }
  function sayFor(type, ms) { sayType = type; sayUntil = performance.now() + ms; paintSay(); setTimeout(paintSay, ms + 30); }
  $('buildRow').addEventListener('animationend', e => e.target.classList.remove('lit'));

  // A tower from the bar: built on the picked square, or held until a square is picked.
  function chooseTower(type) {
    if (state === 'over') return;
    // While a tower is being dragged, a number key or another finger doesn't swap it for a different one.
    if (drag && drag.on && !drag.dead) return;
    if (held) return;
    if (paused) pause(false);
    if (picked && E.canBuild(g, picked.x, picked.y)) { doBuild(type); return; }
    const def = E.TOWERS[type];
    if (g.gold < cost(type)) {
      toast(`You need ${cost(type) - g.gold} more gold for the ${def.label}.`, 1600);
      sayFor(type, 6000);
      Blip.tone(140, 0.08, { type: 'square', volume: 0.04 });
      return;
    }
    armed = armed === type ? null : type;
    picked = null;
    Blip.unlock();
    Blip.tone(armed ? 640 : 420, 0.03, { type: 'square', volume: 0.025 });
    if (armed && TvPlay.on) $('stage').focus();
    renderBar();
    renderInfo(true);
  }
  // ---- dragging a tower from the bar onto the map ---------------------------------------------------
  // Press a tower and move: it follows the finger or the mouse, the squares you can build on light up, and the one
  // it's over shows the tower and how far it will reach (red when you can't build there). Let go on a lit square
  // to build; anywhere else puts it back. A plain tap still picks the tower, as before, and so does a tap that
  // slid a little without ever leaving the bar.
  const ghost = document.createElement('div');
  ghost.className = 'td-ghost hidden';
  ghost.setAttribute('aria-hidden', 'true');
  document.body.appendChild(ghost);
  // On a touch screen the tower lands a little above the finger, so the finger doesn't hide the square. Near the
  // bottom of the screen the lift shrinks, so the map's last row never needs a finger on the screen's very edge.
  const LIFT = 44, EDGE = 40;
  function dragPoint(e) {
    if (!drag.touch) return { clientX: e.clientX, clientY: e.clientY };
    const seen = window.visualViewport ? Math.min(window.innerHeight, window.visualViewport.height) : window.innerHeight;
    return { clientX: e.clientX, clientY: e.clientY - Math.max(0, Math.min(LIFT, seen - EDGE - e.clientY)) };
  }
  function squareUnder(p) {
    const r = $('canvas').getBoundingClientRect();
    if (p.clientX < r.left || p.clientX >= r.right || p.clientY < r.top || p.clientY >= r.bottom) return null;
    return squareAt(p);
  }
  const overBar = e => {
    const r = $('buildRow').getBoundingClientRect();
    return e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom;
  };
  // The click that follows a drag's release isn't a tap on the tower.
  function swallowClick() { dragged = true; setTimeout(() => { dragged = false; }, 400); }
  function hideDrag() {
    dragAt = null;
    ghost.classList.add('hidden');
    document.body.classList.remove('td-dragging');
  }
  // Ends a drag from outside (Esc, a right-click, the game ending, a new level, back to the setup). The pointer
  // is still down, so the drag is kept, marked dead, until it lets go: that release builds and picks nothing.
  function killDrag() {
    if (!drag) return;
    if (!drag.on) { drag = null; return; }
    drag.dead = true;
    hideDrag();
  }
  $('buildRow').addEventListener('pointerdown', e => {
    // One drag at a time: a second finger doesn't take over the first one's.
    if (drag) return;
    dragged = false;   // a new press: the click after it is its own
    const b = e.target.closest('button[data-type]');
    if (!b || e.button !== 0 || TvPlay.on || state === 'over' || screen !== 'play' || held) return;
    drag = { type: b.dataset.type, id: e.pointerId, x0: e.clientX, y0: e.clientY, on: false, dead: false, left: false, touch: e.pointerType !== 'mouse', btn: b, had: picked };
  });
  window.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id || drag.dead) return;
    if (!drag.on) {
      // A finger wobbles more than a mouse does.
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < (drag.touch ? 16 : 10)) return;
      // Not enough gold: nothing to drag, and the same message a tap gives.
      if (state === 'over' || screen !== 'play') { drag = null; return; }
      if (g.gold < cost(drag.type)) { const type = drag.type; drag = null; swallowClick(); armed = null; chooseTower(type); return; }
      drag.on = true;
      if (paused) pause(false);
      armed = drag.type;
      picked = null;
      banner = null;   // the level's banner would sit over the squares
      Blip.unlock();
      Blip.tone(640, 0.03, { type: 'square', volume: 0.025 });
      ghost.textContent = E.TOWERS[drag.type].emoji;
      document.body.classList.add('td-dragging');
      try { drag.btn.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
      renderBar();
      renderInfo(true);
    }
    // With a mouse: a right-click cancels, and a button let go where the page couldn't see it ends the drag.
    if (!drag.touch && ((e.buttons & 2) || e.buttons === 0)) { armed = null; killDrag(); renderBar(); renderInfo(true); if (e.buttons === 0) drag = null; return; }
    if (!overBar(e)) drag.left = true;
    const p = dragPoint(e);
    dragAt = squareUnder(p);
    // On a square it can go on, the map draws the tower; anywhere else it rides with the pointer.
    ghost.classList.toggle('hidden', !!dragAt && E.canBuild(g, dragAt.x, dragAt.y));
    ghost.style.transform = `translate(${p.clientX}px, ${p.clientY}px) translate(-50%, -50%)`;
    e.preventDefault();
  });
  function endDrag(e, drop) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag, at = dragAt;
    drag = null;
    if (!d.on) return;   // a plain tap: the click picks the tower
    hideDrag();
    if (d.dead) { swallowClick(); return; }
    // A tap that slid but never left the bar is still a tap, on the square that was picked before it if any.
    // (Done here, not left to the click: a finger that moved may never get one.)
    swallowClick();
    if (drop && !d.left && overBar(e) && state !== 'over' && screen === 'play') { armed = null; picked = d.had; chooseTower(d.type); return; }
    if (drop && at && state !== 'over' && screen === 'play' && E.canBuild(g, at.x, at.y)) { armed = d.type; pickSquare(at.x, at.y); return; }
    armed = null;
    if (drop && at) Blip.tone(140, 0.08, { type: 'square', volume: 0.04 });
    renderBar();
    renderInfo(true);
  }
  window.addEventListener('pointerup', e => endDrag(e, true));
  window.addEventListener('pointercancel', e => endDrag(e, false));

  function cancelPick() {
    killDrag();
    if (!armed && !picked) return false;
    armed = null;
    picked = null;
    renderBar();
    renderInfo(true);
    return true;
  }

  function attempt(fn) {
    if (held) return false;
    // (A tower built, upgraded or sold while the level is paused is part of the kept level too.)
    try { fn(); react(); renderInfo(true); renderBar(); hud(); if (paused && !counting && begun()) pausedGame.keep(); return true; }
    catch (e) { toast(e.message); Blip.tone(140, 0.08, { type: 'square', volume: 0.04 }); return false; }
  }
  // Where a picked tower's card takes the towers' place (towers.html): a phone turned sideways and a short computer window.
  const cardTakesTowers = () => !TvPlay.on && window.matchMedia('(orientation: landscape) and (max-height: 600px) and (pointer: coarse), (min-width: 900px) and (max-height: 700px)').matches;
  function doBuild(type) {
    if (!picked) return;
    // On an upright phone a tower's card sits over the wave button and the towers, and on a phone turned sideways
    // or a short computer window it takes the towers' place, so there it only opens when the tower is tapped,
    // never by itself after a build.
    if (attempt(() => { Blip.unlock(); E.build(g, type, picked.x, picked.y); if (upright() || cardTakesTowers()) picked = null; }) && TvPlay.on) $('stage').focus();
  }
  // On the TV the highlight moving to the second row of towers must not slide the gold, lives, wave and score up
  // under the top bar (the remote's own scrolling centers whatever is highlighted).
  window.addEventListener('scroll', () => {
    if (!TvPlay.on || screen !== 'play') return;
    const top = document.querySelector('.ah-bar');
    if (!top) return;
    const over = top.getBoundingClientRect().bottom + 8 - $('hud').getBoundingClientRect().top;
    if (over > 0.5) window.scrollBy(0, -over);
  }, { passive: true });
  function doUpgrade() { const t = picked && E.towerAt(g, picked.x, picked.y); if (t) attempt(() => E.upgrade(g, t.id)); }
  function doSell() {
    const t = picked && E.towerAt(g, picked.x, picked.y);
    if (t) attempt(() => { E.sell(g, t.id); });
  }

  // ---- loop -------------------------------------------------------------------------------------------
  function react() {
    for (const ev of g.events) {
      if (ev === 'build' || ev === 'upgrade') Blip.tune([[523, 0.05], [784, 0.08]], { type: 'square', volume: 0.04 });
      else if (ev === 'sell') Blip.tone([660, 330], 0.1, { type: 'triangle', volume: 0.04 });
      else if (ev === 'wave') waveStarted();
      else if (ev === 'arrow') Blip.tone(900, 0.015, { type: 'triangle', volume: 0.012 });
      else if (ev === 'dart') Blip.tone(620, 0.02, { type: 'triangle', volume: 0.012 });
      else if (ev === 'snipe') Blip.tone([1700, 260], 0.09, { type: 'square', volume: 0.03 });
      else if (ev === 'rocket') Blip.tone([220, 520], 0.16, { type: 'sawtooth', volume: 0.02 });
      else if (ev === 'net') Blip.tone([500, 950], 0.07, { type: 'triangle', volume: 0.025 });
      else if (ev.startsWith('mines:')) Blip.tune([[988, 0.05], [1319, 0.09]], { type: 'triangle', volume: 0.035 });
      else if (ev === 'boom') Blip.noise(0.08, 0.05);
      else if (ev === 'zap') Blip.tone([1400, 500], 0.06, { type: 'sawtooth', volume: 0.02 });
      else if (ev === 'kill') Blip.tone(1100, 0.025, { type: 'square', volume: 0.015 });
      else if (ev === 'boss-down') { Blip.tune([[392, 0.1], [523, 0.1], [659, 0.2]], { type: 'square', volume: 0.06 }); banner = { text: 'Ogre down! 👹', sub: '+80 gold', t: 1.5 }; }
      else if (ev === 'leak') { castleHurt = 0.5; Blip.tone([300, 150], 0.18, { type: 'sawtooth', volume: 0.05 }); }
      else if (ev.startsWith('rush:')) {
        Blip.tone([500, 900], 0.15, { type: 'triangle', volume: 0.03 });
      } else if (ev.startsWith('wave-clear:')) {
        if (g.phase !== 'won') banner = { text: `Wave ${g.wave} cleared!`, sub: `+${ev.split(':')[1]} gold · next wave in ${E.BREAK}s`, t: 1.8 };
        Blip.tune([[659, 0.08], [880, 0.12]], { type: 'triangle', volume: 0.05 });
        checkCampaign();
      } else if (ev.startsWith('early:')) toast(`Brave! +${ev.split(':')[1]} gold`);
      else if (ev === 'lost' || ev === 'won') end(ev === 'won');
    }
  }

  // After a Campaign level is won, the end window offers the next one. The
  // score keeps going; gold, lives and towers start over with the new map's own.
  function nextLevel() {
    if (!(state === 'over' && g.phase === 'won' && run && run.step + 1 < levels().length)) return;
    run.score = g.score;
    run.kills += g.kills;
    // The game so far goes on the Campaign board now, so leaving later never loses it.
    const saving = saveRun(run, g.score, `Beat ${stepName(run.step)}`);
    if (saving) saving.catch(e => toast(e.message));
    run.step++;
    keepRun();
    reset();
  }

  // A Campaign saves itself on the Campaign board: the first save adds it, and
  // each one after raises that same row (the server hands back a key for it).
  // Nothing to save on a TV (its scores go under who played, picked on the end
  // card) or for a guest with no name.
  function saveRun(r, score, detail) {
    if (ArcadeKit.onTvDevice() || !ArcadeKit.boardWho()) return null;
    const who = r.who;
    const send = () => ArcadeKit.saveScore('towers', { score, board: campBoard(r.camp), detail, ...(r.saved ? { run: r.saved } : {}) });
    // A row that's gone from the scores (they were cleared) is saved again as a new one.
    r.saving = (r.saving || Promise.resolve()).catch(() => {}).then(() =>
      send().catch(e => { if (e.status !== 404 || !r.saved) throw e; r.saved = null; return send(); })
    ).then(res => {
      // The row is only this game's to raise again if the same person is still playing.
      if (r.who === who) r.saved = { id: res.id, key: res.runKey || (r.saved && r.saved.key) };
      if (r === run && r.step > 0) keepRun();
      return res;
    });
    return r.saving;
  }
  function end(won) {
    killDrag();
    state = 'over';
    picked = null;
    armed = null;
    renderInfo(true);
    renderBar();
    hud();
    if (won) Blip.tune([[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.35]], { type: 'square', volume: 0.06 });
    else { Blip.noise(0.4, 0.12); Blip.tone([260, 60], 0.6, { type: 'sawtooth', volume: 0.07 }); }
    const m = E.MAPS[mapId].label, lv = levelName(level);
    const kills = (run ? run.kills : 0) + g.kills;
    const next = won && run && run.step + 1 < levels().length ? run.step + 1 : null;
    const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
    let detail;
    // A wave counts as completed once the one after it has started, so losing during wave 12 is 11 completed.
    if (!won) detail = `Completed ${Math.max(0, g.wave - 1)} out of ${g.waves} waves on ${m} defeating ${many(kills, 'monster', 'monsters')} overall.`;
    else if (next != null) detail = `All ${g.waves} waves completed on ${m} with ${many(g.lives, 'life', 'lives')} left. Next up is level ${next + 1}, ${E.MAPS[levels()[next][0]].label}, on ${levelName(levels()[next][1])}.`;
    else if (run) detail = `All ${g.waves} waves completed on ${m}. You beat every level of ${campName(run.camp)}!`;
    else detail = `All ${g.waves} waves completed on ${m} with ${many(g.lives, 'life', 'lives')} left.`;
    // A Campaign belongs on its own board, never on one map's board, and saves itself.
    const saving = run && saveRun(run, g.score, won && next == null ? 'Beat every level' : `${won ? 'Beat' : 'Reached'} ${stepName(run.step)}`);
    // A Campaign that's over (lost, or every level beaten) isn't one to continue anymore.
    // (Marked done first, so the save landing afterward doesn't keep it again.)
    if (run && (!won || next == null)) { run.done = true; keepRun(); }
    shell.over({
      score: g.score, board: run ? campBoard(run.camp) : mapId,
      title: won ? 'Victory! The castle is safe! 🏰' : undefined,
      lost: 'The monsters found the princess, huh, same place Mario looked...',
      // The board keeps the short line (which map, how hard); the card says the rest.
      detail: run ? '' : `${lv} · ${won ? '🏰 Won' : `${Math.max(0, g.wave - 1)} of ${g.waves} waves`}`, cardDetail: detail, delay: 700, saving: saving || undefined,
      extra: next != null ? { label: `Next level: ${next + 1} of ${levels().length}`, run: nextLevel, first: true } : undefined
    });
  }

  function frame(now) {
    const playing = screen === 'play' && state !== 'over' && !paused && !help.isOpen;
    Blip.musicPlaying(playing);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (screen !== 'play') { requestAnimationFrame(frame); return; }
    if (playing) {
      let left = dt * speed;
      while (left > 0) { const h = Math.min(left, 1 / 30); E.step(g, h); react(); left -= h; if (state === 'over') break; }
      // A beep for the last three seconds before a wave.
      const sec = g.countdown != null ? Math.ceil(g.countdown) : null;
      if (sec !== lastTick) { if (sec != null && sec <= 3 && sec > 0) Blip.tone(sec === 1 ? 880 : 660, 0.05, { type: 'triangle', volume: 0.04 }); lastTick = sec; }
      hud();
    }
    if (banner) { banner.t -= dt; if (banner.t <= 0) banner = null; }
    for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 3 * dt; p.life -= dt; }
    particles = particles.filter(p => p.life > 0);
    castleHurt = Math.max(0, castleHurt - dt);
    renderInfo(false);
    renderBar();
    draw(now / 1000, dt);
    requestAnimationFrame(frame);
  }

  // ---- drawing --------------------------------------------------------------------------------------------
  function emoji(ctx, ch, x, y, size) {
    ctx.fillStyle = '#000';     // emoji take the fill's transparency, so make it solid
    ctx.font = `${Math.round(size)}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch, x, y + size * 0.05);
  }
  function rounded(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function ellipse(ctx, x, y, rx, ry, color) {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Something that stands up (a tree, a tower, a monster, a number) is drawn the
  // right way up on the screen even when the map is turned: fn draws it around 0,0.
  function standing(ctx, x, y, fn, isTurned = turned) {
    ctx.save();
    ctx.translate(x, y);
    if (isTurned) ctx.rotate(-Math.PI / 2);
    fn();
    ctx.restore();
  }
  // The same scenery every time a map is drawn.
  function seeded(text) {
    let h = 2166136261;
    for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  }
  const trace = (ctx, pts, c) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * c, y * c) : ctx.moveTo(x * c, y * c))); };

  // Everything that doesn't move (ground, water, roads, scenery) is drawn once
  // into a picture of the map, in the map's own squares (c pixels each), and
  // copied each frame. Standing things are drawn upright for the way it's shown.
  function paintGround(map, c, isTurned) {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const w = map.cols * c, h = map.rows * c;
    const cv = document.createElement('canvas');
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    const th = THEMES[map.theme];
    const rnd = seeded(map.id);
    const P = v => v * c;
    const tile = (x, y) => (map.tiles[y] || '')[x];

    for (let y = 0; y < map.rows; y++) for (let x = 0; x < map.cols; x++) {
      ctx.fillStyle = th.ground[(x + y) % 2];
      ctx.fillRect(P(x), P(y), c + 0.5, c + 0.5);
    }
    // grass tufts, sand ripples, snow sparkles...
    for (let i = 0; i < map.cols * map.rows * 6; i++) {
      const x = rnd() * w, y = rnd() * h;
      ctx.fillStyle = th.speck[i % th.speck.length];
      ctx.globalAlpha = 0.45 + rnd() * 0.4;
      if (th.ice || th.lava) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.8, c * (0.02 + rnd() * 0.025)), 0, Math.PI * 2); ctx.fill(); }
      else ctx.fillRect(x, y, Math.max(1, c * 0.04), Math.max(2, c * 0.1));
    }
    ctx.globalAlpha = 1;
    if (th.flowers) for (let i = 0; i < map.cols * map.rows * 0.4; i++) {
      const x = rnd() * w, y = rnd() * h;
      ctx.fillStyle = th.flowers[i % th.flowers.length];
      ctx.beginPath(); ctx.arc(x, y, Math.max(1.2, c * 0.045), 0, Math.PI * 2); ctx.fill();
    }
    // The city's park paths, faint lines between the blocks.
    if (th.lines) {
      ctx.strokeStyle = 'rgba(230,225,210,0.35)';
      ctx.lineWidth = Math.max(1, c * 0.08);
      for (const y of [0.5, 9.5]) { ctx.beginPath(); ctx.moveTo(0, P(y)); ctx.lineTo(w, P(y)); ctx.stroke(); }
    }

    // A square is rounded off at the corners where it meets a different kind of
    // ground, so ponds, lava and raised ground have soft edges.
    const blob = (x, y, inset, round, same) => {
      const l = same(x - 1, y) ? 0 : inset, r = same(x + 1, y) ? 0 : inset, t = same(x, y - 1) ? 0 : inset, b = same(x, y + 1) ? 0 : inset;
      const x0 = P(x) + l, y0 = P(y) + t, x1 = P(x + 1) - r, y1 = P(y + 1) - b;
      const k = (a, bb) => (a && bb ? round : 0);
      const tl = k(l, t), tr = k(r, t), br = k(r, b), bl = k(l, b);
      ctx.beginPath();
      ctx.moveTo(x0 + tl, y0);
      ctx.lineTo(x1 - tr, y0); if (tr) ctx.arcTo(x1, y0, x1, y0 + tr, tr);
      ctx.lineTo(x1, y1 - br); if (br) ctx.arcTo(x1, y1, x1 - br, y1, br);
      ctx.lineTo(x0 + bl, y1); if (bl) ctx.arcTo(x0, y1, x0, y1 - bl, bl);
      ctx.lineTo(x0, y0 + tl); if (tl) ctx.arcTo(x0, y0, x0 + tl, y0, tl);
      ctx.closePath();
    };
    // Water under the road counts as water, so a creek runs on under its bridge.
    // A dock stands in the water, so the water runs on under it.
    const wet = (x, y) => tile(x, y) === '~' || tile(x, y) === 'D';
    const isWet = (x, y) => wet(x, y) || (tile(x, y) === '#' && ((wet(x - 1, y) && wet(x + 1, y)) || (wet(x, y - 1) && wet(x, y + 1))));
    for (let y = 0; y < map.rows; y++) for (let x = 0; x < map.cols; x++) {
      if (!isWet(x, y)) continue;
      ctx.fillStyle = th.shore;
      blob(x, y, c * 0.04, c * 0.42, isWet);
      ctx.fill();
      ctx.fillStyle = th.water;
      blob(x, y, c * 0.13, c * 0.34, isWet);
      ctx.fill();
      if (th.lava) {
        // a dark crust drifting on the lava
        ctx.strokeStyle = 'rgba(90,20,10,0.5)';
        ctx.lineWidth = Math.max(1, c * 0.04);
        ctx.beginPath(); ctx.moveTo(P(x) + c * rnd(), P(y) + c * 0.25); ctx.quadraticCurveTo(P(x + 0.5), P(y) + c * rnd(), P(x) + c * rnd(), P(y) + c * 0.75); ctx.stroke();
      }
      if (th.ice) {
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(P(x) + c * (0.2 + rnd() * 0.6), P(y) + c * 0.15); ctx.lineTo(P(x) + c * (0.2 + rnd() * 0.6), P(y + 1) - c * 0.15); ctx.stroke();
      } else if (!th.lava && !th.gorge && rnd() < 0.35) {
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(P(x) + c * 0.25, P(y) + c * (0.3 + rnd() * 0.4), c * 0.4, Math.max(1, c * 0.04));
      }
    }

    // Docks, boardwalks and stone bridges: planks over the water, with a shadow on it.
    for (let y = 0; y < map.rows; y++) for (let x = 0; x < map.cols; x++) {
      if (tile(x, y) !== 'D') continue;
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(P(x) + c * 0.07, P(y) + c * 0.1, c, c);
      ctx.fillStyle = th.plank || '#a0703c';
      ctx.fillRect(P(x), P(y), c + 0.5, c + 0.5);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(P(x), P(y) + i * c / 4); ctx.lineTo(P(x + 1), P(y) + i * c / 4); ctx.stroke(); }
    }

    for (const [x, y, ch] of map.props) standing(ctx, P(x + 0.5), P(y + 0.5), () => emoji(ctx, ch, 0, -c * 0.05, c * 0.8), isTurned);

    // Raised ground, and rooftops, walls and platforms: a block a step up from the rest, with its own edge and shadow.
    for (const [high, tone] of [[(x, y) => tile(x, y) === '^', th.high], [(x, y) => tile(x, y) === 'P', th.roof || th.high]])
    for (let y = 0; y < map.rows; y++) for (let x = 0; x < map.cols; x++) {
      if (!high(x, y)) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.save(); ctx.translate(c * 0.06, c * 0.08); blob(x, y, c * 0.06, c * 0.3, high); ctx.fill(); ctx.restore();
      ctx.fillStyle = tone[2];
      blob(x, y, c * 0.06, c * 0.3, high); ctx.fill();
      const hg = ctx.createLinearGradient(0, P(y), 0, P(y + 1));
      hg.addColorStop(0, tone[1]); hg.addColorStop(1, tone[0]);
      ctx.fillStyle = hg;
      ctx.save(); ctx.translate(-c * 0.02, -c * 0.04); blob(x, y, c * 0.1, c * 0.26, high); ctx.fill(); ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      for (let i = 0; i < 3; i++) ctx.fillRect(P(x) + c * (0.2 + rnd() * 0.5), P(y) + c * (0.2 + rnd() * 0.5), c * 0.12, Math.max(1, c * 0.035));
    }

    // roads: a dark edge, the road itself, then pebbles
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    for (const [width, color] of [[0.92, 'rgba(0,0,0,0.25)'], [0.84, th.edge], [0.68, th.road]]) {
      for (const r of map.routes) { trace(ctx, r.pts, c); ctx.strokeStyle = color; ctx.lineWidth = c * width; ctx.stroke(); }
    }
    for (const key of map.pathSet) {
      const [x, y] = key.split(',').map(Number);
      for (let i = 0; i < 3; i++) {
        const px = P(x + 0.25 + rnd() * 0.5), py = P(y + 0.25 + rnd() * 0.5);
        ctx.fillStyle = th.pebble;
        ctx.beginPath(); ctx.arc(px, py, Math.max(1, c * 0.035), 0, Math.PI * 2); ctx.fill();
      }
      // A little wooden bridge where the road crosses a creek.
      const across = wet(x - 1, y) && wet(x + 1, y), down = wet(x, y - 1) && wet(x, y + 1);
      if (across || down) {
        ctx.fillStyle = '#8b5a2b';
        ctx.strokeStyle = '#5e3b1a';
        ctx.lineWidth = 1;
        for (let i = 0; i < 4; i++) {
          if (down) ctx.fillRect(P(x) + c * (0.12 + i * 0.2), P(y) + c * 0.08, c * 0.16, c * 0.84);
          else ctx.fillRect(P(x) + c * 0.08, P(y) + c * (0.12 + i * 0.2), c * 0.84, c * 0.16);
        }
        ctx.fillStyle = '#5e3b1a';
        if (down) { ctx.fillRect(P(x) + c * 0.08, P(y) + c * 0.08, c * 0.84, c * 0.07); ctx.fillRect(P(x) + c * 0.08, P(y) + c * 0.85, c * 0.84, c * 0.07); }
        else { ctx.fillRect(P(x) + c * 0.08, P(y) + c * 0.08, c * 0.07, c * 0.84); ctx.fillRect(P(x) + c * 0.85, P(y) + c * 0.08, c * 0.07, c * 0.84); }
      }
    }
    // dashes down the middle, so the way the road goes reads at a glance
    ctx.setLineDash([c * 0.18, c * 0.32]);
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = Math.max(1, c * 0.05);
    for (const r of map.routes) { trace(ctx, r.pts, c); ctx.stroke(); }
    ctx.setLineDash([]);

    // little things dotted on the ground you can build on
    for (let i = 0; i < 10; i++) {
      const x = Math.floor(rnd() * map.cols), y = Math.floor(rnd() * map.rows);
      if (tile(x, y) !== '.') continue;
      standing(ctx, P(x + 0.3 + rnd() * 0.4), P(y + 0.3 + rnd() * 0.4), () => emoji(ctx, th.deco[i % th.deco.length], 0, 0, c * 0.34), isTurned);
    }

    // Standing scenery, back to front as it's seen, so taller things overlap the row behind them.
    const things = [];
    for (let y = 0; y < map.rows; y++) for (let x = 0; x < map.cols; x++) if ('TRBF'.includes(tile(x, y))) things.push({ x, y, t: tile(x, y), r: rnd() });
    const depth = p => (isTurned ? p.x * 100 - p.y : p.y * 100 + p.x);
    things.sort((a, b) => depth(a) - depth(b));
    let tents = 0;
    for (const s of things) {
      const cx = P(s.x + 0.5), cy = P(s.y + 0.5);
      standing(ctx, cx, cy, () => {
        if (s.t === 'B' && th.B) {
          // Outside the city a building is whatever belongs there: a barn, an old temple, a warehouse.
          ellipse(ctx, 0, c * 0.34, c * 0.38, c * 0.1, 'rgba(0,0,0,0.25)');
          emoji(ctx, th.B, 0, -c * 0.05, c * 0.9);
        } else if (s.t === 'B') {
          // A building: taller ones are skyscrapers, with rows of lit windows.
          const bw = c * (0.66 + s.r * 0.14), bh = c * (0.95 + s.r * 0.75), base = c * 0.42;
          ellipse(ctx, c * 0.06, base, bw * 0.62, c * 0.12, 'rgba(0,0,0,0.3)');
          const body = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0);
          const tones = [['#5b6b8a', '#3a4762'], ['#7a6a8f', '#4d4161'], ['#4f7f8f', '#2f5360']][Math.floor(s.r * 3)];
          body.addColorStop(0, tones[0]); body.addColorStop(1, tones[1]);
          ctx.fillStyle = body;
          ctx.fillRect(-bw / 2, base - bh, bw, bh);
          ctx.fillStyle = 'rgba(255,255,255,0.12)';
          ctx.fillRect(-bw / 2, base - bh, bw, c * 0.06);
          const cols = 3, rows = Math.max(3, Math.round(bh / (c * 0.2)));
          for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
            ctx.fillStyle = (i * 7 + j * 3 + Math.floor(s.r * 10)) % 4 ? 'rgba(255,224,130,0.85)' : 'rgba(20,24,40,0.7)';
            ctx.fillRect(-bw / 2 + bw * (0.14 + i * 0.27), base - bh + c * 0.12 + j * (bh - c * 0.2) / rows, bw * 0.16, c * 0.07);
          }
          if (s.r > 0.6) { ctx.strokeStyle = '#c9ccd2'; ctx.lineWidth = Math.max(1, c * 0.03); ctx.beginPath(); ctx.moveTo(0, base - bh); ctx.lineTo(0, base - bh - c * 0.22); ctx.stroke(); }
        } else if (s.t === 'F') {
          ellipse(ctx, 0, c * 0.34, c * 0.38, c * 0.1, 'rgba(0,0,0,0.25)');
          emoji(ctx, th.F[tents++ % th.F.length], 0, -c * 0.05, c * 0.9);
        } else {
          ellipse(ctx, 0, c * 0.3, c * 0.32, c * 0.1, 'rgba(0,0,0,0.25)');
          emoji(ctx, s.t === 'T' ? th.T : th.R, 0, -c * (s.t === 'T' ? 0.08 : 0), c * (s.t === 'T' ? 0.86 : 0.6));
        }
      }, isTurned);
    }
    // a faint outline on squares you can build on
    ctx.strokeStyle = th.ice ? 'rgba(40,70,100,0.08)' : 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (let y = 0; y < map.rows; y++) for (let x = 0; x < map.cols; x++) if (tile(x, y) !== '#' && E.isSpot(map, x, y)) ctx.strokeRect(P(x) + 1.5, P(y) + 1.5, c - 3, c - 3);
    return cv;
  }

  // Everything that stands over the road: footbridges a tower can stand on, things the road passes behind, and
  // the roof of a tunnel. They're drawn once, like the ground, and laid over the monsters each frame.
  function paintOver(map, c, isTurned) {
    if (!map.decks.size && !map.covers.length && !map.tunnel.length) return { roof: null, over: null };
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const th = THEMES[map.theme];
    const P = v => v * c;
    const sheet = () => {
      const cv = document.createElement('canvas');
      cv.width = Math.round(map.cols * c * dpr); cv.height = Math.round(map.rows * c * dpr);
      const ctx = cv.getContext('2d');
      ctx.scale(dpr, dpr);
      return [cv, ctx];
    };
    let roof = null, over = null;
    if (map.tunnel.length) {
      let ctx;
      [roof, ctx] = sheet();
      const xs = map.tunnel.map(p => p[0]), ys = map.tunnel.map(p => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, y0 = Math.min(...ys), y1 = Math.max(...ys) + 1;
      const across = x1 - x0 >= y1 - y0;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(P(x0) + c * 0.06, P(y0) - c * 0.02, P(x1 - x0), P(y1 - y0) + c * 0.14);
      ctx.fillStyle = th.cover || '#6b6570';
      rounded(ctx, P(x0) - (across ? 0 : c * 0.08), P(y0) - (across ? c * 0.08 : 0), P(x1 - x0) + (across ? 0 : c * 0.16), P(y1 - y0) + (across ? c * 0.16 : 0), c * 0.12);
      ctx.fill();
      // stripes, so it reads as a roof and not as more road
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      const n = Math.round((across ? x1 - x0 : y1 - y0) * 3);
      for (let i = 0; i < n; i += 2) {
        if (across) ctx.fillRect(P(x0) + i * P(x1 - x0) / n, P(y0) - c * 0.08, P(x1 - x0) / n, P(1) + c * 0.16);
        else ctx.fillRect(P(x0) - c * 0.08, P(y0) + i * P(y1 - y0) / n, P(1) + c * 0.16, P(y1 - y0) / n);
      }
      // the two dark mouths
      ctx.fillStyle = '#120a16';
      for (const end of [0, 1]) {
        ctx.beginPath();
        if (across) ctx.ellipse(end ? P(x1) : P(x0), P(y0 + 0.5), c * 0.13, c * 0.36, 0, 0, Math.PI * 2);
        else ctx.ellipse(P(x0 + 0.5), end ? P(y1) : P(y0), c * 0.36, c * 0.13, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (map.decks.size || map.covers.length) {
      let ctx;
      [over, ctx] = sheet();
      for (const key of map.decks) {
        const [x, y] = key.split(',').map(Number);
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(P(x) + c * 0.08, P(y) + c * 0.1, c, c);
        ctx.fillStyle = th.plank || '#a0703c';
        ctx.fillRect(P(x) + c * 0.02, P(y) - c * 0.04, c * 0.96, c * 0.96);
        ctx.strokeStyle = 'rgba(0,0,0,0.28)';
        ctx.lineWidth = 1;
        for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(P(x) + c * 0.02, P(y) - c * 0.04 + i * c * 0.24); ctx.lineTo(P(x) + c * 0.98, P(y) - c * 0.04 + i * c * 0.24); ctx.stroke(); }
        ctx.strokeStyle = '#ffd23f';
        ctx.lineWidth = Math.max(1.5, c * 0.05);
        ctx.strokeRect(P(x) + c * 0.05, P(y) - c * 0.01, c * 0.9, c * 0.9);
      }
      // A run of squares under one big thing (the Ferris wheel, the windmill's sails) is drawn as one.
      const groups = {};
      for (const [x, y, what] of map.covers) (groups[what] = groups[what] || []).push([x, y]);
      const mid = list => [list.reduce((n, p) => n + p[0], 0) / list.length + 0.5, list.reduce((n, p) => n + p[1], 0) / list.length + 0.5];
      const order = [...map.covers].sort((a, b) => (isTurned ? a[0] - b[0] : a[1] - b[1]));
      for (const [x, y, what] of order) {
        if (what === 'wheel' || what === 'sails') continue;
        standing(ctx, P(x + 0.5), P(y + 0.5), () => {
          ellipse(ctx, c * 0.08, c * 0.34, c * 0.5, c * 0.14, 'rgba(0,0,0,0.25)');
          if (what === 'tree' || what === 'willow') emoji(ctx, '🌳', 0, -c * 0.18, c * 1.4);
          else if (what === 'pine') emoji(ctx, '🌲', 0, -c * 0.18, c * 1.4);
          else if (what === 'crane') emoji(ctx, '🏗️', 0, -c * 0.2, c * 1.4);
          else if (what === 'line') {
            ctx.strokeStyle = '#f1ede4'; ctx.lineWidth = Math.max(1, c * 0.04);
            ctx.beginPath(); ctx.moveTo(-c * 0.62, -c * 0.22); ctx.lineTo(c * 0.62, -c * 0.22); ctx.stroke();
            ['#ff7ab8', '#ffd23f', '#6cb6ee', '#ffffff'].forEach((col, i) => { ctx.fillStyle = col; ctx.fillRect(-c * 0.52 + i * c * 0.27, -c * 0.22, c * 0.2, c * 0.38); });
          } else {
            // an archway, a gate or the clock tower: stone across the road, with a dark way through
            const tall = what === 'clock' ? c * 1.5 : c * 0.95;
            ctx.fillStyle = what === 'arch' ? (th.roof || th.high)[0] : '#9aa0ad';
            ctx.fillRect(-c * 0.6, c * 0.4 - tall, c * 1.2, tall);
            ctx.fillStyle = 'rgba(255,255,255,0.28)';
            for (let i = 0; i < 3; i++) ctx.fillRect(-c * 0.6 + i * c * 0.46, c * 0.4 - tall - c * 0.12, c * 0.28, c * 0.12);
            ctx.fillStyle = '#1a1220';
            ctx.beginPath(); ctx.moveTo(-c * 0.3, c * 0.4); ctx.lineTo(-c * 0.3, c * 0.02); ctx.arc(0, c * 0.02, c * 0.3, Math.PI, 0); ctx.lineTo(c * 0.3, c * 0.4); ctx.fill();
            if (what === 'clock') emoji(ctx, '🕐', 0, c * 0.4 - tall + c * 0.38, c * 0.62);
          }
        }, isTurned);
      }
      if (groups.wheel) { const [mx, my] = mid(groups.wheel); standing(ctx, P(mx), P(my), () => emoji(ctx, '🎡', 0, -c * 0.4, c * 4.4), isTurned); }
      if (groups.sails) {
        const [mx, my] = mid(groups.sails);
        standing(ctx, P(mx + 0.5), P(my), () => {
          ctx.fillStyle = '#e9e2d2'; ctx.fillRect(-c * 0.3, -c * 0.3, c * 0.6, c * 1.0);
          ctx.fillStyle = '#8a4a2c'; ctx.beginPath(); ctx.moveTo(-c * 0.4, -c * 0.3); ctx.lineTo(0, -c * 0.75); ctx.lineTo(c * 0.4, -c * 0.3); ctx.fill();
          for (let i = 0; i < 4; i++) {
            ctx.save(); ctx.rotate(0.4 + i * Math.PI / 2);
            ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fillRect(c * 0.1, -c * 0.2, c * 1.8, c * 0.4);
            ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = Math.max(1, c * 0.04); ctx.strokeRect(c * 0.1, -c * 0.2, c * 1.8, c * 0.4);
            ctx.restore();
          }
        }, isTurned);
      }
    }
    return { roof, over };
  }

  function drawTower(ctx, tw, c, t) {
    const lv = tw.level;
    // A tower on raised ground stands a little taller, with a longer shadow.
    ellipse(ctx, 0, c * 0.33, c * (tw.high ? 0.46 : 0.4), c * 0.12, 'rgba(0,0,0,0.3)');
    const bw = c * 0.8, by = -bw / 2 + c * 0.05;
    const base = ctx.createLinearGradient(0, by, 0, by + bw);
    base.addColorStop(0, '#9aa0ad'); base.addColorStop(1, '#5a5f6d');
    ctx.fillStyle = base;
    rounded(ctx, -bw / 2, by, bw, bw * 0.9, c * 0.18);
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, c * 0.06);
    ctx.strokeStyle = lv === 2 ? '#ffc72c' : lv === 1 ? '#e4e8ef' : '#3d404b';
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    rounded(ctx, -bw / 2 + 2, by + 2, bw - 4, bw * 0.22, c * 0.1);
    ctx.fill();
    const recoil = Math.max(0, tw.cooldown * (E.stats(tw).rate || 0) - 0.8) * 5 * c * 0.06;
    // Aim is on the map's squares; turned, the picture is a quarter turn off from them.
    const aim = tw.aim + (turned ? Math.PI / 2 : 0);

    if (tw.type === 'archer') {
      ctx.fillStyle = '#8b5a2b';
      ctx.beginPath(); ctx.arc(0, 0, c * 0.27, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#5e3b1a'; ctx.lineWidth = 1;
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(-c * 0.25, i * c * 0.09); ctx.lineTo(c * 0.25, i * c * 0.09); ctx.stroke(); }
      ctx.save();
      ctx.rotate(aim);
      ctx.strokeStyle = '#3ddc84'; ctx.lineWidth = Math.max(2, c * 0.07);
      ctx.beginPath(); ctx.arc(-c * 0.02, 0, c * 0.2, -1.2, 1.2); ctx.stroke();
      ctx.strokeStyle = '#f4ecd0'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(c * 0.05, -c * 0.19); ctx.lineTo(-c * 0.08 - recoil, 0); ctx.lineTo(c * 0.05, c * 0.19); ctx.stroke();
      ctx.strokeStyle = '#e8d9b0'; ctx.lineWidth = Math.max(1.5, c * 0.04);
      ctx.beginPath(); ctx.moveTo(-c * 0.08 - recoil, 0); ctx.lineTo(c * 0.28, 0); ctx.stroke();
      ctx.restore();
    } else if (tw.type === 'cannon') {
      ctx.fillStyle = '#3a3d48';
      ctx.beginPath(); ctx.arc(0, 0, c * 0.26, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.rotate(aim);
      const bwid = c * (0.17 + lv * 0.025);
      const barrel = ctx.createLinearGradient(0, -bwid / 2, 0, bwid / 2);
      barrel.addColorStop(0, '#5b5f6e'); barrel.addColorStop(0.5, '#2a2c34'); barrel.addColorStop(1, '#16171c');
      ctx.fillStyle = barrel;
      rounded(ctx, -c * 0.05 - recoil, -bwid / 2, c * 0.44, bwid, bwid * 0.3);
      ctx.fill();
      ctx.fillStyle = '#ff9f2c';
      ctx.fillRect(c * 0.34 - recoil, -bwid / 2, c * 0.05, bwid);
      ctx.restore();
      ctx.fillStyle = '#4d5160';
      ctx.beginPath(); ctx.arc(0, 0, c * 0.12, 0, Math.PI * 2); ctx.fill();
    } else if (tw.type === 'frost') {
      const pulse = 1 + Math.sin(t * 3 + tw.id) * 0.06;
      ctx.save();
      ctx.shadowColor = '#2de2e6'; ctx.shadowBlur = c * 0.35;
      const s = c * 0.3 * pulse;
      const crystal = ctx.createLinearGradient(0, -s, 0, s);
      crystal.addColorStop(0, '#ffffff'); crystal.addColorStop(1, '#2de2e6');
      ctx.fillStyle = crystal;
      ctx.beginPath(); ctx.moveTo(0, -s * 1.15); ctx.lineTo(s * 0.6, 0); ctx.lineTo(0, s * 0.9); ctx.lineTo(-s * 0.6, 0); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, -s * 1.15); ctx.lineTo(0, s * 0.9); ctx.stroke();
    } else if (tw.type === 'sniper') {
      ctx.fillStyle = '#4a4f3a';
      ctx.beginPath(); ctx.arc(0, 0, c * 0.24, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.rotate(aim);
      ctx.fillStyle = '#23262b';
      rounded(ctx, -c * 0.12 - recoil, -c * 0.035, c * 0.6, c * 0.07, c * 0.02); ctx.fill();
      ctx.fillStyle = '#6b7059';
      rounded(ctx, -c * 0.16 - recoil, -c * 0.08, c * 0.26, c * 0.16, c * 0.04); ctx.fill();
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath(); ctx.arc(-c * 0.02 - recoil, -c * 0.11, c * 0.045, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else if (tw.type === 'poison') {
      const vat = ctx.createRadialGradient(-c * 0.06, -c * 0.08, 1, 0, 0, c * 0.27);
      vat.addColorStop(0, '#d8ff9a'); vat.addColorStop(1, '#4c9a2a');
      ctx.fillStyle = '#2c3324';
      ctx.beginPath(); ctx.arc(0, 0, c * 0.28, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = vat;
      ctx.beginPath(); ctx.arc(0, 0, c * 0.22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      for (let i = 0; i < 3; i++) {
        const k = (t * 0.9 + i / 3 + tw.id * 0.37) % 1;
        ctx.beginPath(); ctx.arc(Math.sin(i * 2.1 + tw.id) * c * 0.11, c * 0.1 - k * c * 0.22, c * 0.035 * (1 - k * 0.5), 0, Math.PI * 2); ctx.fill();
      }
    } else if (tw.type === 'flame') {
      ctx.fillStyle = '#2b2422';
      ctx.beginPath(); ctx.arc(0, c * 0.04, c * 0.26, 0, Math.PI * 2); ctx.fill();
      const big = tw.lit ? 1.25 : 0.85, lick = 1 + Math.sin(t * 14 + tw.id) * 0.12;
      ctx.save();
      ctx.shadowColor = '#ff6b3d'; ctx.shadowBlur = c * (tw.lit ? 0.5 : 0.2);
      for (const [col, k] of [['#ff6b3d', 1], ['#ffd23f', 0.6]]) {
        const h = c * 0.34 * big * k * lick, w = c * 0.17 * k;
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.moveTo(0, c * 0.08 - h); ctx.quadraticCurveTo(w * 1.5, c * 0.02, 0, c * 0.14); ctx.quadraticCurveTo(-w * 1.5, c * 0.02, 0, c * 0.08 - h); ctx.fill();
      }
      ctx.restore();
    } else if (tw.type === 'rocket') {
      ctx.fillStyle = '#3a3d48';
      ctx.beginPath(); ctx.arc(0, 0, c * 0.25, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.rotate(aim);
      ctx.fillStyle = '#565b6b';
      rounded(ctx, -c * 0.2 - recoil, -c * 0.13, c * 0.4, c * 0.26, c * 0.05); ctx.fill();
      // The rocket sits in the launcher until it's fired.
      if (tw.cooldown * E.stats(tw).rate < 0.6) {
        ctx.fillStyle = '#e9ecf2';
        rounded(ctx, -c * 0.12, -c * 0.05, c * 0.34, c * 0.1, c * 0.04); ctx.fill();
        ctx.fillStyle = '#ff5c8a';
        ctx.beginPath(); ctx.moveTo(c * 0.3, 0); ctx.lineTo(c * 0.2, -c * 0.055); ctx.lineTo(c * 0.2, c * 0.055); ctx.fill();
      }
      ctx.restore();
    } else if (tw.type === 'goldmine') {
      ctx.fillStyle = '#7a5a3a';
      ctx.beginPath(); ctx.moveTo(-c * 0.3, c * 0.2); ctx.quadraticCurveTo(0, -c * 0.5, c * 0.3, c * 0.2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#1c1512';
      ctx.beginPath(); ctx.moveTo(-c * 0.11, c * 0.2); ctx.lineTo(-c * 0.11, c * 0.04); ctx.quadraticCurveTo(0, -c * 0.1, c * 0.11, c * 0.04); ctx.lineTo(c * 0.11, c * 0.2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffc72c';
      for (const [x, y, r] of [[-0.2, 0.16, 0.05], [0.19, 0.14, 0.06], [0.02, 0.17, 0.045]].slice(0, lv + 1)) { ctx.beginPath(); ctx.arc(x * c, y * c, r * c, 0, Math.PI * 2); ctx.fill(); }
      const glint = (Math.sin(t * 2.4 + tw.id) + 1) / 2;
      ctx.fillStyle = `rgba(255,255,255,${0.2 + glint * 0.6})`;
      ctx.beginPath(); ctx.arc(c * 0.17, c * 0.11, c * 0.02, 0, Math.PI * 2); ctx.fill();
    } else if (tw.type === 'flag') {
      ctx.fillStyle = '#4d5160';
      ctx.beginPath(); ctx.arc(0, c * 0.12, c * 0.12, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#e4e8ef'; ctx.lineWidth = Math.max(1.5, c * 0.05);
      ctx.beginPath(); ctx.moveTo(-c * 0.08, c * 0.14); ctx.lineTo(-c * 0.08, -c * 0.34); ctx.stroke();
      ctx.fillStyle = '#ff4d6d';
      ctx.beginPath(); ctx.moveTo(-c * 0.08, -c * 0.34);
      for (let i = 1; i <= 6; i++) ctx.lineTo(-c * 0.08 + i * c * 0.05, -c * 0.34 + Math.sin(t * 5 + i * 0.9 + tw.id) * c * 0.02 + i * c * 0.004);
      for (let i = 6; i >= 0; i--) ctx.lineTo(-c * 0.08 + i * c * 0.05, -c * 0.14 + Math.sin(t * 5 + i * 0.9 + tw.id) * c * 0.02 - i * c * 0.004);
      ctx.closePath(); ctx.fill();
    } else if (tw.type === 'net') {
      ctx.fillStyle = '#3a3d48';
      ctx.beginPath(); ctx.arc(0, 0, c * 0.26, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.beginPath(); ctx.arc(0, 0, c * 0.2, 0, Math.PI * 2); ctx.clip();
      ctx.strokeStyle = '#e9eef5'; ctx.lineWidth = 1;
      for (let i = -3; i <= 3; i++) {
        ctx.beginPath(); ctx.moveTo(i * c * 0.07 - c * 0.2, -c * 0.2); ctx.lineTo(i * c * 0.07 + c * 0.2, c * 0.2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(i * c * 0.07 + c * 0.2, -c * 0.2); ctx.lineTo(i * c * 0.07 - c * 0.2, c * 0.2); ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = '#cfd8e3'; ctx.lineWidth = Math.max(1.5, c * 0.045);
      ctx.beginPath(); ctx.arc(0, 0, c * 0.2, 0, Math.PI * 2); ctx.stroke();
    } else if (tw.type === 'laser') {
      const hot = tw.on ? tw.on.k : 0;
      ctx.fillStyle = '#2f3440';
      ctx.beginPath(); ctx.arc(0, 0, c * 0.25, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.rotate(aim);
      ctx.fillStyle = '#596173';
      rounded(ctx, -c * 0.14, -c * 0.09, c * 0.4, c * 0.18, c * 0.05); ctx.fill();
      ctx.shadowColor = '#7df9ff'; ctx.shadowBlur = c * (0.15 + hot * 0.5);
      ctx.fillStyle = hot > 0.6 ? '#ffffff' : '#7df9ff';
      ctx.beginPath(); ctx.arc(c * 0.26, 0, c * (0.06 + hot * 0.03), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else if (tw.type === 'tesla') {
      ctx.strokeStyle = '#c47a3a'; ctx.lineWidth = Math.max(1.5, c * 0.05);
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.ellipse(0, c * 0.14 - i * c * 0.1, c * 0.2 - i * c * 0.03, c * 0.06, 0, 0, Math.PI * 2); ctx.stroke(); }
      const flicker = 0.75 + Math.random() * 0.25;
      ctx.save();
      ctx.shadowColor = '#c86bff'; ctx.shadowBlur = c * 0.4 * flicker;
      const orb = ctx.createRadialGradient(-c * 0.04, -c * 0.2, 1, 0, -c * 0.16, c * 0.16);
      orb.addColorStop(0, '#ffffff'); orb.addColorStop(1, '#a24dff');
      ctx.fillStyle = orb;
      ctx.beginPath(); ctx.arc(0, -c * 0.16, c * 0.15, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      if (Math.random() < 0.15) {
        ctx.strokeStyle = 'rgba(230,200,255,0.9)'; ctx.lineWidth = 1;
        const a = Math.random() * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(0, -c * 0.16); ctx.lineTo(Math.cos(a) * c * 0.3, -c * 0.16 + Math.sin(a) * c * 0.3); ctx.stroke();
      }
    }
    // A tower a Rally Flag is helping flies a little pennant of its own.
    if (tw.boost > 0) {
      ctx.strokeStyle = '#e4e8ef'; ctx.lineWidth = Math.max(1, c * 0.03);
      ctx.beginPath(); ctx.moveTo(c * 0.3, -c * 0.12); ctx.lineTo(c * 0.3, -c * 0.42); ctx.stroke();
      ctx.fillStyle = '#ff4d6d'; ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(c * 0.3, -c * 0.42); ctx.lineTo(c * 0.3 - c * 0.17, -c * 0.35 + Math.sin(t * 5 + tw.id) * c * 0.012); ctx.lineTo(c * 0.3, -c * 0.28); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // level stars
    for (let i = 0; i <= lv; i++) {
      ctx.fillStyle = '#ffc72c';
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(-c * 0.14 + i * c * 0.14, c * 0.37, Math.max(2, c * 0.055), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }

  // The Rocket can't hit anything this close: a red ring around it.
  function tooClose(ctx, c, x, y, near) {
    if (!near) return;
    ctx.fillStyle = 'rgba(255,70,90,0.12)';
    ctx.strokeStyle = 'rgba(255,70,90,0.75)';
    ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.arc((x + 0.5) * c, (y + 0.5) * c, near * c, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawMonster(ctx, e, c, t) {
    const def = E.ENEMIES[e.type];
    const r = def.size * c;
    // A flying monster a Net pulled down walks under its net from then on.
    const flying = E.flies(e);
    const hop = flying ? Math.sin(t * 8 + e.id) * c * 0.08 - c * 0.15 : -Math.abs(Math.sin(t * 9 * def.speed + e.id)) * c * 0.06;
    // Which way it faces on the screen (turned, across the screen is down the map).
    const sx = turned ? -e.y : e.x;
    if (e.lastSx != null && Math.abs(sx - e.lastSx) > 1e-4) e.faceSx = sx > e.lastSx ? 1 : -1;
    e.lastSx = sx;
    standing(ctx, e.x * c, e.y * c, () => {
      ellipse(ctx, 0, r * 0.85, r * (flying ? 0.55 : 0.8), r * 0.22, 'rgba(0,0,0,0.3)');
      ctx.save();
      if (e.under) ctx.globalAlpha = 0.45;
      if (def.boss) { ctx.shadowColor = '#ff3b3b'; ctx.shadowBlur = c * 0.4; }
      ctx.translate(0, hop);
      if ((e.faceSx || 1) > 0) ctx.scale(-1, 1);   // most emoji face left
      emoji(ctx, def.emoji, 0, 0, r * 2.1);
      ctx.restore();
      if (e.hurt > 0) { ctx.fillStyle = `rgba(255,255,255,${e.hurt * 3})`; ctx.beginPath(); ctx.arc(0, hop, r * 0.9, 0, Math.PI * 2); ctx.fill(); }
      if (e.slow > 0) {
        ctx.strokeStyle = 'rgba(160,240,255,0.9)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(0, hop, r * 1.1, 0, Math.PI * 2); ctx.stroke();
      }
      if (e.grounded && !e.under) {
        ctx.save();
        ctx.beginPath(); ctx.arc(0, hop, r * 1.05, 0, Math.PI * 2); ctx.clip();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.2, c * 0.035);
        for (let i = -2; i <= 2; i++) {
          ctx.beginPath(); ctx.moveTo(i * r * 0.8 - r, hop - r); ctx.lineTo(i * r * 0.8 + r, hop + r); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(i * r * 0.8 + r, hop - r); ctx.lineTo(i * r * 0.8 - r, hop + r); ctx.stroke();
        }
        ctx.restore();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.5, c * 0.05);
        ctx.beginPath(); ctx.arc(0, hop, r * 1.05, 0, Math.PI * 2); ctx.stroke();
      }
      if (e.poisonFor > 0 && !e.under) {
        ctx.fillStyle = 'rgba(155,229,100,0.9)';
        for (let i = 0; i < 3; i++) {
          const k = (t * 1.3 + i / 3 + e.id * 0.21) % 1;
          ctx.beginPath(); ctx.arc((i - 1) * r * 0.55, hop - r * 0.4 - k * r * 0.9, r * 0.16 * (1 - k * 0.6), 0, Math.PI * 2); ctx.fill();
        }
      }
      if (e.rush) {
        ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = Math.max(1, c * 0.03);
        for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(r * 1.1, hop + i * r * 0.4); ctx.lineTo(r * 1.6, hop + i * r * 0.4); ctx.stroke(); }
      }
      if (e.hp < e.maxHp && !e.under) {
        const w = Math.max(r * 2, c * 0.6), frac = Math.max(0, e.hp / e.maxHp), bh = Math.max(3, c * 0.09);
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        rounded(ctx, -w / 2 - 1, hop - r - bh - 5, w + 2, bh + 2, bh / 2); ctx.fill();
        ctx.fillStyle = frac > 0.5 ? '#3ddc84' : frac > 0.25 ? '#ffc72c' : '#ff5e5e';
        rounded(ctx, -w / 2, hop - r - bh - 4, Math.max(bh, w * frac), bh, bh / 2); ctx.fill();
      }
    });
  }

  // The bridge's deck runs along the road's second pass, over the first.
  function drawBridge(ctx, c) {
    const [bx, by] = g.map.bridge;
    const r = g.map.routes[0], u = r.under[0];
    if (!u) return;
    const a = E.pointAt(g, u[0] + 0.2, 0), b = E.pointAt(g, u[1] - 0.2, 0);
    const underAcross = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
    const x = (bx + 0.5) * c, y = (by + 0.5) * c, long = c * 1.3, wide = c * 0.9;
    ctx.save();
    ctx.translate(x, y);
    if (!underAcross) ctx.rotate(Math.PI / 2);   // the deck runs across the road under it (it's drawn up and down)
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(-wide / 2 + c * 0.06, -long / 2 + c * 0.08, wide, long);
    ctx.fillStyle = '#a0703c';
    ctx.fillRect(-wide / 2, -long / 2, wide, long);
    ctx.strokeStyle = '#6e4a24'; ctx.lineWidth = Math.max(1, c * 0.03);
    for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(-wide / 2, -long / 2 + i * long / 6); ctx.lineTo(wide / 2, -long / 2 + i * long / 6); ctx.stroke(); }
    // Gray stone rails: gold edges are for the footbridges a tower can stand on.
    ctx.fillStyle = '#8a8f9c';
    ctx.fillRect(-wide / 2 - c * 0.04, -long / 2, c * 0.08, long);
    ctx.fillRect(wide / 2 - c * 0.04, -long / 2, c * 0.08, long);
    ctx.restore();
  }

  // Arrows along the side of a fork (or a way in) that's speeding monsters up, and
  // a faint glow on the way the next wave takes.
  function drawWays(ctx, c, t) {
    if (g.map.routes.length < 2) return;
    g.map.routes.forEach((r, i) => {
      if (!r.side) return;
      const [a, b] = r.side;
      if (g.map.kind === 'fork' && state !== 'over' && g.phase === 'build' && i === g.nextRoute) {
        ctx.save();
        ctx.strokeStyle = `rgba(255,215,80,${0.25 + 0.15 * Math.sin(t * 4)})`;
        ctx.lineWidth = c * 0.5; ctx.lineCap = 'round';
        ctx.beginPath();
        for (let d = a; d <= b; d += 0.25) { const p = E.pointAt(g, d, i); if (d === a) ctx.moveTo(p.x * c, p.y * c); else ctx.lineTo(p.x * c, p.y * c); }
        ctx.stroke();
        ctx.restore();
      }
      if (g.rush !== i) return;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = Math.max(1.5, c * 0.07); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (let d = a + ((t * 1.5) % 1); d < b; d += 1) {
        const p = E.pointAt(g, d, i), q = E.pointAt(g, d + 0.05, i);
        const ang = Math.atan2(q.y - p.y, q.x - p.x);
        ctx.save(); ctx.translate(p.x * c, p.y * c); ctx.rotate(ang);
        ctx.beginPath(); ctx.moveTo(-c * 0.12, -c * 0.14); ctx.lineTo(c * 0.04, 0); ctx.lineTo(-c * 0.12, c * 0.14); ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    });
  }

  function draw(t, dt) {
    const { ctx, size } = view;
    const pays = [];
    let ghostOnDeck = null;   // a tower being placed on a footbridge, drawn again once the footbridge is
    const c = size.w / (turned ? E.ROWS : E.COLS);
    const P = v => v * c;
    const th = THEMES[g.map.theme];
    const key = `${mapId}|${size.w}|${size.h}|${turned}|${window.devicePixelRatio || 1}`;
    if (key !== groundKey) { ground = paintGround(g.map, c, turned); extra = paintOver(g.map, c, turned); groundKey = key; }
    ctx.save();
    ctx.clearRect(0, 0, size.w, size.h);
    // Turned: a quarter turn, so the map's left edge is the screen's top.
    if (turned) { ctx.translate(size.w, 0); ctx.rotate(Math.PI / 2); }
    ctx.drawImage(ground, 0, 0, P(E.COLS), P(E.ROWS));
    const W = E.COLS, H = E.ROWS;

    // glowing lava
    if (th.lava) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (E.tileAt(g, x, y) !== '~') continue;   // not under a stone bridge
      ctx.fillStyle = `rgba(255,210,80,${0.15 + 0.15 * Math.sin(t * 2 + x * 1.3 + y)})`;
      ctx.beginPath(); ctx.arc(P(x + 0.5), P(y + 0.5), c * 0.32, 0, Math.PI * 2); ctx.fill();
      if (Math.sin(t * 1.7 + x * 3 + y * 5) > 0.97) particles.push({ x: x + 0.3 + Math.random() * 0.4, y: y + 0.5, vx: 0, vy: -0.6, life: 0.6, color: '#ffb13b', size: 0.05 });
    }

    // portals at each way in, and the castle at the end
    for (const [sx, sy] of g.map.starts) {
      const cx = P(sx + 0.5), cy = P(sy + 0.5);
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = `rgba(200,107,255,${0.8 - i * 0.22})`;
        ctx.lineWidth = Math.max(1.5, c * 0.06);
        ctx.beginPath(); ctx.arc(cx, cy, c * (0.36 - i * 0.1), t * (2 + i) + i, t * (2 + i) + i + Math.PI * 1.3); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(40,10,60,0.6)';
      ctx.beginPath(); ctx.arc(cx, cy, c * 0.12, 0, Math.PI * 2); ctx.fill();
    }
    drawWays(ctx, c, t);

    // A tower picked first: every square it can go on glows, and the one under
    // the mouse (or the TV's cursor) shows how far the tower would reach.
    if (armed && state !== 'over') {
      const glow = 0.16 + 0.1 * Math.sin(t * 5);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (!E.canBuild(g, x, y)) continue;
        ctx.fillStyle = `rgba(0,255,194,${glow})`;
        rounded(ctx, P(x) + 2, P(y) + 2, c - 4, c - 4, c * 0.15);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,255,194,0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      const at = dragAt || hover || (TvPlay.on && cursor);
      // The tower's own line stays clear of the square being looked at.
      paintSay(at || null);
      // A dragged tower over a square it can't go on: the square shows red.
      if (dragAt && !E.canBuild(g, dragAt.x, dragAt.y) && dragAt.x >= 0 && dragAt.y >= 0 && dragAt.x < W && dragAt.y < H) {
        ctx.fillStyle = 'rgba(255,70,90,0.35)';
        rounded(ctx, P(dragAt.x) + 2, P(dragAt.y) + 2, c - 4, c - 4, c * 0.15);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,70,90,0.9)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (at && E.canBuild(g, at.x, at.y)) {
        const reach = E.reachAt(armed, 0, E.isHigh(g, at.x, at.y));
        if (reach) {
          ctx.fillStyle = 'rgba(0,255,194,0.1)';
          ctx.strokeStyle = 'rgba(0,255,194,0.8)';
          ctx.setLineDash([6, 4]);
          ctx.beginPath(); ctx.arc(P(at.x + 0.5), P(at.y + 0.5), P(reach), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.setLineDash([]);
          tooClose(ctx, c, at.x, at.y, E.TOWERS[armed].levels[0].near);
        }
        ctx.globalAlpha = 0.75;
        standing(ctx, P(at.x + 0.5), P(at.y + 0.5), () => emoji(ctx, E.TOWERS[armed].emoji, 0, 0, c * 0.7));
        ctx.globalAlpha = 1;
        if (g.map.decks.has(`${at.x},${at.y}`)) ghostOnDeck = { x: at.x, y: at.y, type: armed };
      }
    }

    // the picked square / tower range
    if (picked) {
      const tower = E.towerAt(g, picked.x, picked.y);
      ctx.strokeStyle = '#ffc72c';
      ctx.lineWidth = 2;
      rounded(ctx, P(picked.x) + 1.5, P(picked.y) + 1.5, c - 3, c - 3, c * 0.15);
      ctx.stroke();
      if (tower && E.reach(tower)) {
        ctx.fillStyle = 'rgba(255,199,44,0.12)';
        ctx.strokeStyle = 'rgba(255,199,44,0.7)';
        ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.arc(P(tower.x + 0.5), P(tower.y + 0.5), P(E.reach(tower)), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // How far it will reach after the upgrade: a white dashed ring outside its own.
        if (E.upgradeCost(tower) != null) {
          const after = E.reachAt(tower.type, tower.level + 1, tower.high);
          if (after > E.reach(tower)) {
            ctx.strokeStyle = 'rgba(255,255,255,0.95)';
            ctx.setLineDash([5, 5]);
            ctx.beginPath(); ctx.arc(P(tower.x + 0.5), P(tower.y + 0.5), P(after), 0, Math.PI * 2); ctx.stroke();
          }
        }
        ctx.setLineDash([]);
        tooClose(ctx, c, tower.x, tower.y, E.stats(tower).near);
      }
      // A picked Rally Flag rings the towers it's helping, and a picked tower rings the flags helping it.
      if (tower) {
        const near = (f, t) => f.type === 'flag' && t.type !== 'flag' && t.type !== 'goldmine' && Math.hypot(f.x - t.x, f.y - t.y) <= E.reach(f);
        // (Dotted and pink, so it isn't taken for the Rocket's red ring.)
        ctx.strokeStyle = '#ff9ad5'; ctx.lineWidth = Math.max(2.5, c * 0.08); ctx.lineCap = 'round';
        ctx.setLineDash([0.01, Math.max(5, c * 0.16)]);
        for (const o of g.towers) {
          if (o === tower || !(near(tower, o) || near(o, tower))) continue;
          rounded(ctx, P(o.x) + 2, P(o.y) + 2, c - 4, c - 4, c * 0.18);
          ctx.stroke();
        }
        ctx.setLineDash([]); ctx.lineCap = 'butt';
      }
    }

    // the remote's cursor on the TV, while the map has the highlight
    if (cursor && document.activeElement === $('stage')) {
      ctx.strokeStyle = '#00ffc2';
      ctx.lineWidth = Math.max(3, c * 0.09);
      ctx.shadowColor = '#00ffc2';
      ctx.shadowBlur = c * 0.3;
      rounded(ctx, P(cursor.x) + 2, P(cursor.y) + 2, c - 4, c - 4, c * 0.15);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // Monsters, towers and the castle, back to front as the screen shows them;
    // monsters under the bridge come first, then the bridge over them. A monster
    // inside a tunnel isn't drawn at all: the tunnel's roof is there instead.
    const depth = (x, y) => (turned ? x : y);
    const under = g.enemies.filter(e => e.under && !e.inside);
    for (const e of under) drawMonster(ctx, e, c, t);
    if (g.map.bridge) drawBridge(ctx, c);
    if (extra.roof) ctx.drawImage(extra.roof, 0, 0, P(E.COLS), P(E.ROWS));
    const items = [];
    for (const e of g.enemies) if (!e.under) items.push({ d: depth(e.x, e.y), draw: () => drawMonster(ctx, e, c, t) });
    for (const tw of g.towers) items.push({ top: true, d: depth(tw.x + 0.5, tw.y + 0.5) + 0.01, draw: () => standing(ctx, P(tw.x + 0.5), P(tw.y + 0.5) - (tw.high ? c * 0.06 : 0), () => drawTower(ctx, tw, c, t)) });
    const [ex, ey] = g.map.end;
    items.push({
      top: true, d: depth(ex + 0.5, ey + 0.5),
      draw: () => standing(ctx, P(ex + 0.5), P(ey + 0.5), () => {
        ellipse(ctx, 0, c * 0.35, c * 0.45, c * 0.12, 'rgba(0,0,0,0.3)');
        const wob = castleHurt ? Math.sin(t * 60) * c * 0.04 : 0;
        emoji(ctx, '🏰', wob, -c * 0.05, c * 1.05);
        if (castleHurt) { ctx.fillStyle = `rgba(255,60,60,${castleHurt * 0.6})`; ctx.beginPath(); ctx.arc(0, 0, c * 0.6, 0, Math.PI * 2); ctx.fill(); }
      })
    });
    items.sort((a, b) => a.d - b.d);
    // A map with footbridges or things over the road: the monsters, then those, then the towers and the castle,
    // so a monster walks behind a tree and a tower stands on a footbridge.
    if (extra.over) {
      for (const it of items) if (!it.top) it.draw();
      ctx.drawImage(extra.over, 0, 0, P(E.COLS), P(E.ROWS));
      if (ghostOnDeck) {
        ctx.globalAlpha = 0.75;
        standing(ctx, P(ghostOnDeck.x + 0.5), P(ghostOnDeck.y + 0.5), () => emoji(ctx, E.TOWERS[ghostOnDeck.type].emoji, 0, 0, c * 0.7));
        ctx.globalAlpha = 1;
      }
      for (const it of items) if (it.top) it.draw();
    } else for (const it of items) it.draw();

    // shots
    // The Flame's fire over its reach while something is burning, and the Laser's beam.
    for (const tw of g.towers) {
      if (tw.type === 'flame' && tw.lit) {
        const x = P(tw.x + 0.5), y = P(tw.y + 0.5), far = P(E.reach(tw)) * (0.94 + Math.sin(t * 11 + tw.id) * 0.06);
        const fire = ctx.createRadialGradient(x, y, 0, x, y, far);
        fire.addColorStop(0, 'rgba(255,210,63,0.5)'); fire.addColorStop(0.6, 'rgba(255,107,61,0.32)'); fire.addColorStop(1, 'rgba(255,60,30,0)');
        ctx.fillStyle = fire;
        ctx.beginPath(); ctx.arc(x, y, far, 0, Math.PI * 2); ctx.fill();
      } else if (tw.type === 'laser' && tw.on) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.shadowColor = '#7df9ff'; ctx.shadowBlur = 6 + tw.on.k * 10;
        ctx.strokeStyle = `rgba(125,249,255,${0.55 + tw.on.k * 0.35})`;
        ctx.lineWidth = Math.max(1.5, c * (0.04 + tw.on.k * 0.09));
        ctx.beginPath(); ctx.moveTo(P(tw.x + 0.5), P(tw.y + 0.5)); ctx.lineTo(P(tw.on.x), P(tw.on.y)); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = Math.max(1, c * 0.025);
        ctx.stroke();
        ctx.restore();
      }
    }
    for (const s of g.shots) {
      if (s.kind === 'arrow' || s.kind === 'dart') {
        const target = g.enemies.find(e => e.id === s.target);
        const a = target ? Math.atan2(target.y - s.y, target.x - s.x) : 0;
        const dart = s.kind === 'dart';
        ctx.save();
        ctx.translate(P(s.x), P(s.y)); ctx.rotate(a);
        ctx.strokeStyle = dart ? '#c9f7a0' : '#f4ecd0'; ctx.lineWidth = Math.max(1.5, c * 0.045);
        ctx.beginPath(); ctx.moveTo(-c * (dart ? 0.14 : 0.24), 0); ctx.lineTo(0, 0); ctx.stroke();
        ctx.fillStyle = dart ? '#9be564' : '#d9d2bd';
        ctx.beginPath(); ctx.moveTo(c * 0.06, 0); ctx.lineTo(-c * 0.03, -c * 0.04); ctx.lineTo(-c * 0.03, c * 0.04); ctx.fill();
        ctx.fillStyle = dart ? '#5fbf3a' : '#3ddc84';
        ctx.fillRect(-c * (dart ? 0.16 : 0.26), -c * 0.035, c * 0.06, c * 0.07);
        ctx.restore();
      } else if (s.kind === 'rocket') {
        const a = Math.atan2(s.ty - s.y, s.tx - s.x);
        ctx.save();
        ctx.translate(P(s.x), P(s.y)); ctx.rotate(a);
        ctx.fillStyle = 'rgba(255,190,80,0.85)';
        ctx.beginPath(); ctx.moveTo(-c * 0.14, 0); ctx.lineTo(-c * (0.26 + Math.random() * 0.1), -c * 0.04); ctx.lineTo(-c * (0.26 + Math.random() * 0.1), c * 0.04); ctx.fill();
        ctx.fillStyle = '#e9ecf2';
        rounded(ctx, -c * 0.14, -c * 0.045, c * 0.26, c * 0.09, c * 0.03); ctx.fill();
        ctx.fillStyle = '#ff5c8a';
        ctx.beginPath(); ctx.moveTo(c * 0.2, 0); ctx.lineTo(c * 0.11, -c * 0.05); ctx.lineTo(c * 0.11, c * 0.05); ctx.fill();
        ctx.restore();
      } else {
        // cannonballs fly in an arc (up the screen, whichever way the map is turned)
        const done = Math.hypot(s.x - s.from.x, s.y - s.from.y), left = Math.hypot(s.tx - s.x, s.ty - s.y);
        const k = done / Math.max(0.01, done + left);
        const lift = Math.sin(Math.PI * k) * c * 0.5;
        ellipse(ctx, P(s.x), P(s.y), c * 0.08, c * 0.04, 'rgba(0,0,0,0.25)');
        standing(ctx, P(s.x), P(s.y), () => {
          ctx.fillStyle = '#1b1a24';
          ctx.beginPath(); ctx.arc(0, -lift, c * 0.11, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.5)';
          ctx.beginPath(); ctx.arc(-c * 0.035, -lift - c * 0.035, c * 0.03, 0, Math.PI * 2); ctx.fill();
        });
      }
    }

    // effects
    for (const f of g.fx) {
      if (f.kind === 'shot') {
        // The Sniper's shot: a streak that's gone at once.
        ctx.strokeStyle = `rgba(255,236,170,${Math.min(1, f.t / 0.12)})`;
        ctx.lineWidth = Math.max(1.5, c * 0.045);
        ctx.beginPath(); ctx.moveTo(P(f.from.x), P(f.from.y)); ctx.lineTo(P(f.x), P(f.y)); ctx.stroke();
      } else if (f.kind === 'net') {
        // The net flies out from its tower and opens over the monster.
        const k = 1 - f.t / 0.45, x = P(f.from.x + (f.x - f.from.x) * Math.min(1, k * 1.6)), y = P(f.from.y + (f.y - f.from.y) * Math.min(1, k * 1.6));
        ctx.strokeStyle = `rgba(235,240,248,${0.9 * (1 - k * 0.5)})`;
        ctx.lineWidth = 1.5;
        const r = c * (0.1 + Math.min(1, k * 1.6) * 0.28);
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4; ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r); ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); ctx.stroke(); }
      } else if (f.kind === 'frost') {
        const k = 1 - f.t / 0.5;
        ctx.strokeStyle = `rgba(160,240,255,${0.7 * (1 - k)})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(P(f.x), P(f.y), P(f.r * (0.3 + k * 0.7)), 0, Math.PI * 2); ctx.stroke();
      } else if (f.kind === 'boom') {
        const k = 1 - f.t / 0.35;
        const grad = ctx.createRadialGradient(P(f.x), P(f.y), 0, P(f.x), P(f.y), P(f.r * (0.4 + k * 0.6)));
        grad.addColorStop(0, `rgba(255,240,180,${0.9 * (1 - k)})`);
        grad.addColorStop(0.5, `rgba(255,140,40,${0.7 * (1 - k)})`);
        grad.addColorStop(1, 'rgba(120,60,30,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(P(f.x), P(f.y), P(f.r * (0.4 + k * 0.6)), 0, Math.PI * 2); ctx.fill();
      } else if (f.kind === 'zap') {
        ctx.save();
        ctx.shadowColor = '#c86bff'; ctx.shadowBlur = 8;
        ctx.strokeStyle = `rgba(240,220,255,${Math.min(1, f.t / 0.1)})`;
        ctx.lineWidth = Math.max(1.5, c * 0.05);
        ctx.beginPath();
        f.points.forEach((p, i) => {
          if (!i) { ctx.moveTo(P(p.x), P(p.y)); return; }
          const q = f.points[i - 1];
          for (let j = 1; j <= 3; j++) {
            const k = j / 3;
            const jx = j < 3 ? (Math.random() - 0.5) * c * 0.3 : 0, jy = j < 3 ? (Math.random() - 0.5) * c * 0.3 : 0;
            ctx.lineTo(P(q.x + (p.x - q.x) * k) + jx, P(q.y + (p.y - q.y) * k) + jy);
          }
        });
        ctx.stroke();
        ctx.restore();
      } else if (f.kind === 'pop') {
        if (!f.seen) {
          f.seen = true;
          for (let i = 0; i < 9; i++) {
            const a = Math.random() * Math.PI * 2, sp = 0.6 + Math.random() * 1.2;
            particles.push({ x: f.x, y: f.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.45, color: i % 2 ? '#ffffff' : '#ffd23f', size: 0.05 });
          }
        }
        // A Gold Mine's pay is drawn last of all, over the wave's banner.
        if (f.life) { pays.push(f); continue; }
        // the gold it gave floats up the screen
        standing(ctx, P(f.x), P(f.y), () => {
          ctx.globalAlpha = Math.min(1, f.t / 0.3);
          ctx.fillStyle = '#ffd23f';
          ctx.strokeStyle = 'rgba(0,0,0,0.6)';
          ctx.lineWidth = 3;
          ctx.font = `800 ${Math.round(c * 0.32)}px system-ui, sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const py = -(0.5 - f.t) * c * 1.2 - c * 0.3;
          ctx.strokeText(`+${f.reward}`, 0, py);
          ctx.fillText(`+${f.reward}`, 0, py);
          ctx.globalAlpha = 1;
        });
      }
    }
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2.5));
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(P(p.x), P(p.y), Math.max(1.2, P(p.size)), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // On the screen itself: the break's clock, top-left, and the banner.
    if (g.countdown != null && state !== 'over') {
      const total = g.wave === 0 ? E.FIRST_BREAK : E.BREAK;
      const cx = c * 0.55, cy = c * 0.55, rr = c * 0.36;
      ctx.fillStyle = 'rgba(8,8,15,0.7)';
      ctx.beginPath(); ctx.arc(cx, cy, rr + 3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = g.countdown <= 3 ? '#ff5e5e' : '#ffc72c';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, rr, -Math.PI / 2, -Math.PI / 2 + (g.countdown / total) * Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = `800 ${Math.round(c * 0.34)}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.ceil(g.countdown)), cx, cy + 1);
    }

    if (banner) {
      ctx.globalAlpha = Math.min(1, banner.t * 2);
      const bw = Math.min(size.w - 16, c * 9), bh = Math.max(56, c * 1.6), bx = (size.w - bw) / 2, by = size.h * 0.4 - bh / 2;
      ctx.fillStyle = 'rgba(8,8,15,0.75)';
      rounded(ctx, bx, by, bw, bh, 14); ctx.fill();
      ctx.strokeStyle = 'rgba(255,199,44,0.6)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const fit = (text, px, weight) => {
        let s = px;
        ctx.font = `${weight} ${Math.round(s)}px system-ui, sans-serif`;
        while (s > 10 && ctx.measureText(text).width > bw - 20) { s -= 1; ctx.font = `${weight} ${Math.round(s)}px system-ui, sans-serif`; }
      };
      ctx.fillStyle = '#ffc72c';
      fit(banner.text, Math.min(26, bh * 0.36), 800);
      ctx.fillText(banner.text, size.w / 2, by + bh * 0.36);
      ctx.fillStyle = '#f4ecd0';
      fit(banner.sub, Math.min(15, bh * 0.22), 600);
      ctx.fillText(banner.sub, size.w / 2, by + bh * 0.74);
      ctx.globalAlpha = 1;
    }
    // What each Gold Mine paid: bigger than a monster's gold, up for a couple of seconds, over everything.
    const drawn = [];
    for (const f of pays) {
      const x = turned ? size.w - f.y * c : f.x * c, y = turned ? f.x * c : f.y * c;
      const k = 1 - f.t / f.life, py = y - c * 0.35 - k * c * 0.7;
      ctx.globalAlpha = Math.min(1, f.t / 0.4);
      ctx.font = `800 ${Math.round(Math.max(15, c * 0.46))}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.fillStyle = '#ffd23f';
      const text = `+${f.reward} 🪙`;
      const half = ctx.measureText(text).width / 2;
      const tx = Math.max(half + 4, Math.min(size.w - half - 4, x));
      // Clear of the banner: one that would sit on it goes just above it.
      let ty = Math.max(c * 0.3, py);
      if (banner) {
        const bw = Math.min(size.w - 16, c * 9), bh = Math.max(56, c * 1.6), bx = (size.w - bw) / 2, by = size.h * 0.4 - bh / 2;
        if (tx + half > bx && tx - half < bx + bw && ty > by - c * 0.3 && ty < by + bh + c * 0.3) ty = by - c * 0.32;
      }
      // Mines side by side: each number a line above the one it would sit on.
      const tall = Math.max(15, c * 0.46) * 1.1;
      for (let tries = 0; tries < 12 && drawn.some(d => Math.abs(d.x - tx) < d.half + half + 4 && Math.abs(d.y - ty) < tall); tries++) ty -= tall;
      if (ty < tall / 2) ty = tall / 2;
      drawn.push({ x: tx, y: ty, half });
      ctx.strokeText(text, tx, ty);
      ctx.fillText(text, tx, ty);
      ctx.globalAlpha = 1;
    }
    void dt;
  }

  // ---- input ----------------------------------------------------------------------------------------
  // A tap on the screen, back to a square on the map.
  const squareAt = e => {
    const r = $('canvas').getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    return turned ? { x: Math.floor(fy * E.COLS), y: Math.floor((1 - fx) * E.ROWS) } : { x: Math.floor(fx * E.COLS), y: Math.floor(fy * E.ROWS) };
  };
  $('stage').addEventListener('pointerdown', e => {
    // While a tower is being dragged, another finger on the map does nothing.
    if (drag && drag.on) return;
    if (held) return;
    if (paused) { pause(false); return; }
    if (state === 'over' || screen !== 'play') return;
    // A right-click lets go of whatever was picked.
    if (e.button === 2) { cancelPick(); return; }
    if (e.button !== 0) return;
    const { x, y } = squareAt(e);
    pickSquare(x, y);
  });
  $('stage').addEventListener('contextmenu', e => e.preventDefault());
  $('stage').addEventListener('pointermove', e => { hover = e.pointerType === 'mouse' ? squareAt(e) : null; });
  $('stage').addEventListener('pointerleave', () => { hover = null; });
  function pickSquare(x, y) {
    if (x < 0 || y < 0 || x >= E.COLS || y >= E.ROWS) return;
    const tile = E.tileAt(g, x, y);
    // A tower picked first goes on the square picked now.
    if (armed && E.canBuild(g, x, y)) {
      const type = armed;
      armed = null;
      picked = { x, y };
      doBuild(type);
      renderBar();
      return;
    }
    if (armed && E.towerAt(g, x, y)) armed = null;
    if (E.towerAt(g, x, y) || E.isSpot(g.map, x, y)) {
      picked = picked && picked.x === x && picked.y === y ? null : { x, y };
      Blip.tone(500, 0.02, { type: 'square', volume: 0.02 });
    } else {
      if (!armed) picked = null;
      const theme = g.map.theme;
      const why = {
        T: theme === 'desert' || theme === 'canyon' ? 'There\'s a cactus here.' : 'There\'s a tree here.', R: 'There\'s a big rock here.', B: 'There\'s a building here.', F: 'The fair is using this spot.',
        '~': theme === 'desert' ? 'That\'s lava!' : theme === 'ice' ? 'That\'s thin ice!' : theme === 'canyon' ? 'That\'s the gorge!' : 'That\'s water!'
      }[tile];
      const tunnel = g.map.tunnel.some(([tx, ty]) => tx === x && ty === y);
      toast(why ? `${why} Pick an empty square.` : tunnel ? 'You can\'t build on a tunnel.' : 'That\'s the road! Build next to it.', 1500);
    }
    renderInfo(true);
    renderBar();
  }
  $('waveBtn').addEventListener('click', callWave);
  const SPEEDS = [1, 2, 3];
  function setSpeed(s) {
    speed = Math.max(SPEEDS[0], Math.min(SPEEDS[SPEEDS.length - 1], s));
    $('speedVal').textContent = `${speed}×`;
    $('slowerBtn').disabled = speed === SPEEDS[0];
    $('fasterBtn').disabled = speed === SPEEDS[SPEEDS.length - 1];
  }
  $('slowerBtn').addEventListener('click', () => setSpeed(speed - 1));
  $('fasterBtn').addEventListener('click', () => setSpeed(speed + 1));
  setSpeed(1);
  window.addEventListener('keydown', e => {
    if (help.isOpen || screen !== 'play') return;
    const k = e.key;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // A paused level waiting: Space, Enter and P continue it, and nothing else is the level's.
    if (held) { if (!e.repeat && heldBtns.continues(e)) { e.preventDefault(); resume(); } return; }
    // A tower's key builds it on the picked square, or picks that tower first when no square is.
    const which = k.length === 1 ? KEYS.indexOf(k.toUpperCase()) : -1;
    if (which >= 0 && which < TYPES.length) { const type = TYPES[which]; if (picked) doBuild(type); else chooseTower(type); return; }
    if (k === 'u' || k === 'U') doUpgrade();
    else if (k === 's' || k === 'S') doSell();
    else if (k === ' ') { e.preventDefault(); callWave(); }
    else if (k === '+' || k === '=' || k === 'f' || k === 'F') setSpeed(speed + 1);
    else if (k === '-' || k === '_') setSpeed(speed - 1);
    else if (k === 'p' || k === 'P') pause();
    else if (k === 'Escape') { if (cancelPick()) e.preventDefault(); }
  });
  $('pauseBtn').addEventListener('click', () => pause());
  $('scoresBtn').addEventListener('click', () => shell.openScores(run ? campBoard(run.camp) : mode === 'free' ? mapId : campBoard(camp)));
  document.addEventListener('visibilitychange', () => { if (document.hidden && state !== 'over') pause(true); });
  // The page closing or reloading: the level is frozen and kept.
  window.addEventListener('pagehide', () => { if (state !== 'over') pause(true); });
  Blip.muteButton($('muteBtn'));
  Blip.musicButton($('musicBtn'));
  Blip.music('towers');

  const help = Tutorial.create('towers', [
    {
      emoji: '🏰', title: 'Guard the castle',
      html: `<p>Monsters come out of the 🌀 portal and walk the road to your 🏰 castle. Every one that gets in costs a life (an ogre costs 5).</p>
        <p>Build towers next to the road to stop them, and survive every wave to win. Each map has 25 or 30 waves.</p>`
    },
    {
      emoji: '🗺️', title: 'Campaign and Free Play',
      html: `<p>Each <b>Campaign</b> starts at level 1 and goes through its six maps, from Easy to Hard. Win a level to go on to the next, your score carries on; each map starts with its own gold and lives, but no towers. Your Campaign score saves after every level, so it's kept even if you stop partway.</p>
        <p><b>Free Play</b> lets you pick any map and how hard it is. Easy gives you more lives, Hard tougher monsters and fewer lives. Hard is worth twice the points of Easy, and each map has its own leaderboard.</p>`
    },
    {
      emoji: '🏹', title: 'Towers',
      html: `<table>
          <tr><td>🏹 Archer</td><td>Cheap and quick. Hits flyers.</td></tr>
          <tr><td>💣 Cannon</td><td>Blasts a whole group, but can't hit 🦇 bats.</td></tr>
          <tr><td>❄️ Frost</td><td>Slows everything nearby. Great next to a bend.</td></tr>
          <tr><td>⚡ Tesla</td><td>Lightning that jumps from monster to monster.</td></tr>
        </table>
        <p>Every tower is in the row under the wave button, lit up in gold once you have the gold for it. Pick an empty square and then a tower, or pick a tower first and then one of the squares that light up. Tap a tower on the map to <b>upgrade</b> it (twice) or <b>sell</b> it.</p>
        <div class="tut-tip">⛰️ Hills, rooftops and mesas are <b>higher ground</b>: a tower up top reaches farther.</div>`
    },
    {
      emoji: '🎯', title: 'More towers',
      html: `<table>
          ${TYPES.slice(4).map(type => `<tr><td>${E.TOWERS[type].emoji} ${E.TOWERS[type].label}</td><td>${E.TOWERS[type].blurb}</td></tr>`).join('')}
        </table>
        <p>On the Poison card, PHY is physical damage and DOT is damage over time.</p>`
    },
    {
      emoji: '🔀', title: 'Bridges and forks',
      html: `<p>On Figure-Eight Fair and Frozen Ship Lake the road crosses over itself on a bridge. Monsters walking <b>under the bridge</b> are safe from every tower for a moment.</p>
        <p>On Frosty Fork and Boardwalk Bog the road splits in two. Each wave takes a road, picked at random. On those two, Lava Run and Clock Tower Square, one side sometimes <b>speeds monsters up</b> 💨, watch for the white arrows.</p>
        <p>On some maps you can build on docks, rooftops and footbridges over the road. A monster inside a tunnel is safe from every tower until it comes out.</p>`
    },
    {
      emoji: '⏱️', title: 'Waves come on their own',
      html: `<p>Wave 1 comes ${E.FIRST_BREAK} seconds after your first tower. After each wave you get a ${E.BREAK}-second break to build, then the next one starts by itself.</p>
        <p>Ready sooner? <b>Call the next wave now</b> for bonus gold: the earlier, the more. <b>+</b> speeds things up, and you can see what's coming next under the button.</p>
        <div class="tut-tip">Watch out for <b>🛡️ knights</b> (tough armor: big hits work best) and the <b>👹 ogre</b> every 5th wave.</div>`
    }
  ]);
  $('helpBtn').addEventListener('click', () => help.open());
  // The Points chart lights up the difficulty of the map being played (points.js).
  window.arcadePointsColumn = () => (screen === 'play' && g && E.DIFFICULTY[g.level] ? E.DIFFICULTY[g.level].label : null);

  // ---- on the TV ----------------------------------------------------------------------------
  // The map on the right, big, and everything else on the left. The map
  // takes the highlight like a button; while it has it, the arrows move a
  // cursor around the map (off the edge, the highlight leaves the map), and
  // OK picks the square under it, the same as a tap. Picking a square to
  // build on moves the highlight to the towers to choose from. The TV never
  // turns the map.
  let cursor = null;
  TvPlay.setup({
    stage: $('stage'),
    steering: () => false,
    active: () => screen === 'play' && state === 'playing' && !paused,
    // On the setup the highlight starts on the bright button: Continue when a Campaign is saved, Play otherwise.
    // (Both are marked data-tv-start in the markup, Continue first: tv.js gives the highlight to the first marked
    // button that's showing, before this is ever asked.)
    start: () => (screen === 'setup' ? ($('continueBtn').classList.contains('hidden') ? $('playBtn') : $('continueBtn')) : held ? $('pausedContinueBtn') : state !== 'over' ? $('stage') : null),
    navButtons: { 2: ' ', 3: 'u', 4: '-', 5: '+', 9: 'p' },
    goAfter: $('hud'),
    hint: 'Move around the map with the arrows and press OK on a square to build there, or on a tower to upgrade or sell it. Press OK on Start wave when you\'re ready. On a game controller, X calls the next wave, Y upgrades the picked tower, L1 and R1 change the speed, and Start pauses.'
  });
  if (TvPlay.on) {
    const map = $('stage');
    map.tabIndex = 0;
    map.setAttribute('aria-label', 'The map. The arrows move around it, and OK picks the square.');
    window.addEventListener('keydown', e => {
      if (document.activeElement !== map || help.isOpen || screen !== 'play' || state === 'over' || (held && e.key !== 'Enter') || e.altKey || e.ctrlKey || e.metaKey) return;
      if (!cursor || cursor.x >= E.COLS || cursor.y >= E.ROWS) cursor = picked ? { ...picked } : { x: Math.floor(E.COLS / 2), y: Math.floor(E.ROWS / 2) };
      const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (step) {
        const x = cursor.x + step[0], y = cursor.y + step[1];
        if (x < 0 || y < 0 || x >= E.COLS || y >= E.ROWS) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        cursor = { x, y };
      } else if (e.key === 'Enter' && !e.repeat) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (paused) { pause(false); return; }
        pickSquare(cursor.x, cursor.y);
        const choice = picked && E.canBuild(g, picked.x, picked.y) && $('buildRow').querySelector('button.can');
        if (choice) choice.focus();
      }
    }, true);
  }

  // Back: a level that's begun is paused and kept, and waits behind Continue and New game; Back from there
  // leaves for the arcade. A level with nothing built yet, or one that's over, goes back to the setup, and
  // the setup to the arcade.
  ArcadeBack.setup({
    atMenu: () => screen === 'setup' || held,
    back: () => {
      if (screen === 'play' && state !== 'over' && begun()) { pause(true); hold(); } else showSetup();
    }
  });

  // For the browser tests only (a browser driven by Playwright says so in
  // navigator.webdriver): set the gold, and jump to the last wave and win it.
  if (navigator.webdriver) {
    window.TowersTest = {
      state: () => ({ screen, mode, state, paused, held, counting: !!counting, speed, gold: g && g.gold, score: g && g.score, wave: g && g.wave, waves: g && g.waves, map: mapId, level, turned, towers: g ? g.towers.length : 0, armed, picked, run: run && { step: run.step, saved: run.saved && run.saved.id } }),
      // Waits for a Campaign's save to finish, and says where it went.
      runSaved: () => (run && run.saving ? run.saving.then(r => r.id, () => null) : null),
      setGold: n => { g.gold = n; hud(); },
      // The game itself, a tower built straight onto a square, and a square picked as a tap would.
      game: () => g,
      // A paused level: the page's own freeze and thaw, and stopping the way the pause button does.
      freeze, thaw: d => !!thaw(d), pause: () => pause(true),
      build: (type, x, y) => E.build(g, type, x, y),
      pick: (x, y) => pickSquare(x, y),
      // An empty square to build on, nearest the middle of the map, with where it is on the screen (0 to 1 across and down).
      free: () => {
        let best = null;
        for (let y = 0; y < E.ROWS; y++) for (let x = 0; x < E.COLS; x++) {
          const d = Math.abs(x + 0.5 - E.COLS / 2) + Math.abs(y + 0.5 - E.ROWS / 2);
          if (E.canBuild(g, x, y) && (!best || d < best.d)) best = { x, y, d };
        }
        if (!best) return null;
        const fx = turned ? 1 - (best.y + 0.5) / E.ROWS : (best.x + 0.5) / E.COLS, fy = turned ? (best.x + 0.5) / E.COLS : (best.y + 0.5) / E.ROWS;
        return { x: best.x, y: best.y, fx, fy, cols: turned ? E.ROWS : E.COLS, rows: turned ? E.COLS : E.ROWS };
      },
      // Clears the road and calls the last wave with nobody in it, so the next frame wins.
      win: () => {
        if (state === 'over') return;
        g.wave = g.waves - 1;
        g.phase = 'build';
        g.countdown = null;
        g.enemies = [];
        g.spawnQueue = [];
        callWave();
        g.spawnQueue = [];
      }
    };
  }

  paintBar();
  ArcadePaused.sweep();   // (a guest's Campaign waits 30 days, like a paused game)
  showSetup();
  // A level paused earlier by whoever is playing waits on its map.
  pausedGame.look();
  requestAnimationFrame(frame);
})();
