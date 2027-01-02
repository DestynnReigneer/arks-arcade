const path = require('node:path');

// Running with plain `npm start`, read settings from .env the same way Docker
// Compose does. Already-set variables win, so Compose and the test runner are
// unaffected; tests skip it so a real password never leaks into the suite.
if (process.env.NODE_ENV !== 'test') {
  try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* no .env */ }
}

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const db = require('./db');
const dictionary = require('./rambler/dictionary');
const wordlessHints = require('./arcade/wordless-hints');
const ramblerRoutes = require('./rambler/routes');
const ramblerSeasons = require('./rambler/seasons');
const ramblerPacks = require('./rambler/packs');
const comm = require('./arcade/comm');
const adultPin = require('./arcade/adult-pin');

const app = express();
const PORT = process.env.PORT || 3000;
// ADMIN_PASSWORD is the name in .env; ADMIN_TOKEN is the older one, still honored.
const ADMIN_TOKEN = process.env.ADMIN_PASSWORD || process.env.ADMIN_TOKEN || '';
const DISCORD_WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL || '';

const security = require('./arcade/security');
app.set('trust proxy', security.trustProxySetting());
app.disable('x-powered-by');
app.use(security.headers);
app.use(security.writesFromHere);
// Feedback can carry a screenshot, so its route reads its own body with a
// bigger limit (arcade/comm.js). Everything else stays small.
const smallJson = express.json({ limit: '200kb' });
// Removing a player can carry one too (arcade/removals.js).
app.use((req, res, next) => (req.method === 'POST' && (req.path === '/api/comm/feedback' || req.path === '/api/removals') ? next() : smallJson(req, res, next)));
// Every device gets a key of its own, so a guest's seat in a lobby can be told from another guest's.
const removals = require('./arcade/removals');
app.use('/api', removals.deviceKey);
// A profile token only counts on the device that is signed in as that person: one
// that arrives without its own sign-in's cookie is taken off the request here,
// before any game looks at it (arcade/token-device.js). Feedback and removals read
// their own bodies, so their routes do the same after reading them.
app.use('/api', require('./arcade/token-device').middleware);
// A kid's or a teen's device never plays adult games (the maintainer, 2026-11-15), and neither
// does a kids' TV until an adult opens them on it,
// whatever adult pass it sends: a pass anyone can get as a guest is no gate on its
// own. So a request from such a device has its pass taken away here, before any
// game looks at it, wherever it carries it (arcade/adult-join.js says who's a kid).
// (A pass in a field called `pin` is known by what it looks like, "ap…" or "ag…" and a dot, not by
// which address it was sent to, so the answer is the same however the address is spelled. The
// admin page's recovery PIN travels in a `pin` field too, and is six digits.)
const isAdultPass = v => v != null && /^a[pg]\./.test(String(v));
app.use('/api', async (req, res, next) => {
  const body = req.body && typeof req.body === 'object' ? req.body : null;
  const carries = req.get('X-Adult-Pin') || (body && (body.adultPin || isAdultPass(body.pin)));
  if (!carries) return next();
  try {
    if (await require('./arcade/adult-join').kid(req)) {
      delete req.headers['x-adult-pin'];
      if (body) { delete body.adultPin; if (isAdultPass(body.pin)) delete body.pin; }
    }
  } catch { /* the games still check the pass itself */ }
  next();
});
// Stats and the error log: see every server error answer on its way out.
const stats = require('./arcade/stats');
stats.watchProcess();
app.use('/api', stats.watchResponses);
app.use(express.static(path.join(__dirname, 'public')));
// The one outside library the browser loads: html-to-image, for "Snap this
// page" on the feedback card. Served from the app itself, never a CDN.
app.use('/vendor/html-to-image', express.static(path.join(__dirname, 'node_modules', 'html-to-image', 'dist')));

// Rambler lives behind its own router; everything it needs is under
// rambler/ so this file stays about the arcade as a whole.
app.use('/api/rambler', ramblerRoutes);

const WORD_RE = /^[a-zA-Z]{3,10}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

// ---- Admin auth ----
// An ARKS ID admin is straight in; the PIN and password in .env are for
// recovery (and the only way in without ARKS ID). See arcade/admin-session.js.
const adminSession = require('./arcade/admin-session');
const { requireAdmin } = adminSession;
app.use('/api/admin', adminSession.routes());
// Recovery opening the admin page pings the admin (arcade/admin-session.js).
adminSession.useNotify(text => { notifyText(text).catch(() => {}); });
// Which build is running, for the line at the bottom of the admin page.
const { version } = require('./kit/version');
app.get('/api/admin/version', requireAdmin, (req, res) => res.json(version()));
// A copy of the database every night at 3, into data/backups (kit/backup.js),
// and when the last one was made, for the line under that.
const backups = require('./kit/backup').createBackups({ db: require('./db').db, dbFile: require('./db').db.location() });
if (process.env.NODE_ENV !== 'test') backups.start();
app.get('/api/admin/backup', requireAdmin, (req, res) => res.json(backups.status()));

// ---- Optional: signing in through ARKS ID (arcade/arksid.js) ----
// Off unless ARKS_ID_URL and ARKS_ID_SECRET are set. With it on, profiles,
// names, the boards choice and adult levels follow ARKS ID instead of the
// arcade's own profiles. Without it, adult levels are off.
const arksid = require('./arcade/arksid');
{
  const problem = arksid.problem();
  if (problem) { console.error(`Refusing to start: ${problem}`); process.exit(1); }
}
const arks = (() => {
  const client = arksid.createClient();
  return client ? arksid.createArksId({ client, profiles: require('./arcade/profiles') }) : null;
})();
if (arks) {
  require('./arcade/profiles').setArksMode(true);
  // Feedback goes to ARKS ID's one inbox (arcade/comm.js), and waits in a
  // small queue that's sent again every minute when ARKS ID can't be reached.
  const relay = require('./kit/feedback-relay').createRelay({ db: require('./db').db, call: (method, p, body) => arks.client.appFeedback(method, p, body) });
  relay.start();
  // Every five minutes, tell ARKS ID which build is running, how long it has
  // been up, the database size, the free disk space and how the nightly
  // backups are going, for the status page
  // in its admin console (kit/status-report.js).
  const dbFile = require('./db').db.location();
  require('./kit/status-report').createStatusReporter({ dbFile, backup: backups.status, call: (p, body) => arks.client.appReport(p, body) }).start();
  comm.setInbox({ relay, current: arks.current, url: arks.client.url });
  // Game switches and the banner from ARKS ID's admin console
  // (arcade/switches.js): the list of games goes now, and again when it changes.
  require('./arcade/switches').createArcadeSwitches({ client: arks.client }).start();
  // The arcade's own Discord channel, for the sign-in service to post feedback in.
  require('./kit/discord-address').createDiscordAddress({ call: arks.client.appCall, app: 'the arcade' }).start();
  adultPin.usePasses(arks.passOk);
  // Signed in with an ARKS ID admin account = straight into the admin page (arcade/admin-session.js).
  adminSession.useArksId(async req => { const me = await arks.current(req); return !!(me && !me.tv && me.account && me.account.role === 'admin'); });
  // A kid's or a teen's device can't join an adult game (arcade/adult-join.js).
  require('./arcade/adult-join').use((req, how) => arks.current(req, how), req => arks.deviceFrom(req), req => arks.glance(req));
  app.use(arks.routes());
  // The arcade on a TV (contract v26): setting a TV up with a pairing code,
  // for adults or for kids, and adult games on a kids' one (arcade/tv.js).
  app.use(require('./arcade/tv').createTv({ arks }).routes());
  // Notifications on people's phones, sent by ARKS ID (contract v15,
  // arcade/push.js): Words with Family tells you when it's your turn.
  const push = require('./arcade/push').createPush({ arks });
  app.use(push.routes());
  // The list of them, in the top bar's menu (arcade/bell.js).
  app.use(require('./arcade/bell').createBellRoutes({ arks }));
  require('./crisscross/games').setNotifier(push.tell);
  // Chess's turns.
  require('./chess/rooms').setNotifier(push.tell);
  // Contract v16: chat messages to people who aren't looking, and a new 1st place for Discord (since v22 with who lost it).
  require('./arcade/room-chat').setNotifier(push.tell);
  // Something the admins should know (a ban waiting for review, the screenshots store filling up): every admin who
  // turned notifications on is told.
  // With `to`, it's for one person instead: the admin's answer about their own ban.
  removals.setNotifier(({ to, body, url, tag }) => {
    if (to) { push.tell(to, { title: 'Lobby ban', body, url, tag, kind: 'ban' }); return; }
    const admins = require('./db').db.prepare(`SELECT p.id FROM arcade_profiles p JOIN arcade_id_accounts a ON a.user_id = p.arksid_user
      WHERE a.role = 'admin' AND p.status = 'approved'`).all();
    for (const a of admins) push.tell(a.id, { title: 'For the admins', body, url, tag, kind: 'admin' });
  });
  require('./arcade/comm').setTrophyNotifier(push.trophy);
  // Announcing a new game from the admin page (contract v22, arcade/announce.js).
  app.use('/api/admin/announce', requireAdmin, require('./arcade/announce').createAnnounce({ arks }));
} else {
  app.get('/api/arksid/me', (req, res) => res.set('Cache-Control', 'no-store').json({ on: false }));
  app.use(require('./arcade/tv').offRoutes());
  app.get('/api/push/key', (req, res) => res.set('Cache-Control', 'no-store').json({ on: false }));
  app.get('/api/bell/count', (req, res) => res.set('Cache-Control', 'no-store').json({ on: false }));
  app.use('/api/admin/announce', requireAdmin, require('./arcade/announce').offRoutes());
}

// ---- Rate limiting for public write endpoints ----
// (The browser tests are every device in one house at once.)
const leaderboardLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 600 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many score submissions. Try again in a few minutes.' }
});

const requestLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many theme requests. Try again later.' }
});

async function notifyDiscord(request, game = 'Wordless') {
  if (!DISCORD_WEBHOOK_URL) return;
  try {
    await fetch(DISCORD_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: `🎮 **New ${game} theme request**\n**Topic:** ${request.topic}${request.requestedBy ? `\n**From:** ${request.requestedBy}` : ''}${request.note ? `\n**Note:** ${request.note}` : ''}`
      })
    });
  } catch (e) {
    console.error('Discord webhook failed:', e.message);
  }
}

// A plain message to Discord, for anything that isn't a theme request.
async function notifyText(content) {
  if (!DISCORD_WEBHOOK_URL) return;
  try {
    await fetch(DISCORD_WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }) });
  } catch (e) {
    console.error('Discord webhook failed:', e.message);
  }
}

// ---- Health ----
// Used by the container healthcheck (every 30 seconds), so it only looks:
// it touches the dictionary and the database deliberately, because a process
// that is listening but whose word lists failed to load is not healthy. The
// Rambler season rollover and theme-pack refresh it used to run on every call
// now run once a minute on their own timer (rambler/housekeeping.js).
app.get('/healthz', (req, res) => {
  try {
    const stats = dictionary.stats;
    const themes = db.listThemes().length;
    if (!stats.kids || !themes) throw new Error('not ready');
    res.json({
      ok: true,
      uptime: Math.round(process.uptime()),
      words: { kids: stats.kids, adult: stats.adult },
      themes,
      // Which build answered (read once at startup, so this stays cheap).
      ...version()
    });
  } catch (e) {
    res.status(503).json({ ok: false, error: e.message });
  }
});

app.use('/api/chess', require('./chess/routes'));
app.use('/api/spinsolve', require('./spinsolve/routes')({ requireAdmin, notify: notifyDiscord }));
// whoIs: who's asking, with ARKS ID on, so a kid's phone can't join an adult game.
app.use('/api/trivia', require('./trivia/routes')({ requireAdmin, notify: notifyDiscord, whoIs: arks ? req => arks.current(req) : null }));
app.use('/api/partdeux', require('./partdeux/routes'));
app.use('/api/daredevil', require('./daredevil/routes'));
// Only for the test suite: whoever isn't connected to a room has been gone for a while (arcade/away.js).
if (process.env.NODE_ENV === 'test') app.post('/api/test/away/:game/:code', (req, res) => res.json(require('./arcade/away').hurry(req.params.game, req.params.code)));
app.use('/api/sudoku', require('./sudoku/routes').router);
app.use('/api/scuffle', require('./scuffle/routes'));
app.use('/api/crisscross', require('./crisscross/routes'));
app.use('/api/clueless', require('./clueless/routes')({ requireAdmin }));
app.use('/api/tumbler', require('./tumbler/routes').router);
// The home page's Continue row: the games the person asking has in progress.
app.use('/api/continue', require('./arcade/continue').router);
// A paused game, kept with the profile of the person who paused it.
app.use('/api/paused', require('./arcade/paused').router);
// A person's own settings in the games (Space Sharks' Auto shoot), kept with their profile.
app.use('/api/my-settings', require('./arcade/my-settings').router);
// The trophy page: every leaderboard, with the asker's own place on each.
app.use('/api/trophies', require('./arcade/trophies').router);
// Taking a single score off any game's board, and putting it back (the admin
// page's Leaderboards tab). "Removed by" is the ARKS ID name when the admin is
// signed in there too, otherwise where the request came from.
app.use('/api/admin/scores', requireAdmin, require('./arcade/score-admin').routes({
  whoOf: async req => {
    if (arks) {
      try { const me = await arks.current(req); if (me && me.profile) return me.profile.name; } catch { /* not signed in */ }
    }
    return req.get('X-Admin-Token') ? 'an admin script' : 'the admin page';
  }
}));
app.use('/api', require('./arcade/lobby').router);
app.use('/api/profiles', require('./arcade/profiles')({ requireAdmin, notify: notifyDiscord }));
app.use('/api/scores', require('./arcade/scores').router);
app.use('/api/cab-jackpot', require('./arcade/cab-jackpot').router);
// ARKS Train Station's car names, set on the admin page (the repo only has made-up ones)
app.get('/api/train-cars', (req, res) => res.json({ cars: require('./arcade/train-cars').get() }));
// A car's picture. The address carries a version, so the browser may keep it.
app.get('/api/train-cars/:n/picture', (req, res) => {
  let jpeg = null;
  try { jpeg = require('./arcade/train-cars').picture(req.params.n); } catch { /* not a car */ }
  if (!jpeg) return res.status(404).json({ error: 'No picture for that car.' });
  res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' }).send(jpeg);
});
app.use('/api/stats', stats.routes({ requireAdmin }));

// ---- the owner's own logos, characters, sounds and clips (optional) ----
const customMedia = require('./arcade/custom-media');
app.use('/api/custom', customMedia.routes({ requireAdmin, arks }));
app.use('/custom', customMedia.staticFiles());
// The install manifest: the name and icon a phone uses when the arcade is
// added to its home screen. The icons come from the brand folder when it has
// them (app-icon-192.png and app-icon-512.png); without them the phone uses
// the page's own icon. It opens full screen, like an app: an iPhone only lets a
// Home Screen app have notifications when it does (public/push-optin.js).
app.get('/manifest.webmanifest', (req, res) => {
  const b = customMedia.brand(), name = String(process.env.ARCADE_NAME || '').trim().slice(0, 30);
  const icons = [['icon192', '192x192'], ['icon512', '512x512']].filter(([k]) => b[k])
    .map(([k, sizes]) => ({ src: b[k], sizes, type: 'image/png', purpose: 'any maskable' }));
  res.type('application/manifest+json').set('Cache-Control', 'no-cache').json({
    name: name ? `${name} Arcade` : 'Arcade', short_name: 'Arcade', start_url: '/', scope: '/', display: 'standalone',
    background_color: '#12111c', theme_color: '#12111c', icons
  });
});

// ---- Comm Center (home page message board) ----
comm.setFeedbackNotify(notifyText);
// An admin (the admin page unlocked, or signed in with ARKS ID's admin role)
// sends as much feedback as they like.
comm.setAdminCheck(async req => require('./arcade/admin-session').isAdminNow(req));
app.use('/api/comm/admin', comm.adminRouter(requireAdmin));
app.use('/api/comm', comm.router);
// A host removing a player from a lobby, with a reason (arcade/removals.js).
app.use('/api/removals', removals.routes({ requireAdmin, isAdminNow: adminSession.isAdminNow }));
removals.start();

// The arcade's name for the hub page, from ARCADE_NAME in .env. With ARKS ID
// on, a game can also be turned off from its admin console, for everyone or
// for one person (arcade/switches.js), so the closed list is worked out for
// whoever is asking.
app.get('/api/arcade-info', async (req, res) => {
  const games = require('./arcade/home-games').get();
  const sw = arks ? require('./arcade/switches').current() : null;
  if (sw) {
    let me = null;
    try { me = await arks.current(req); } catch { /* treat as nobody signed in */ }
    games.closed = await sw.closedFor(me ? me.sessionId : null);
  }
  res.json({
    name: String(process.env.ARCADE_NAME || '').trim().slice(0, 30),
    adultRequiresPin: adultPin.status().set,
    games,
    // Which games have a board on the trophies page (the home page's quick menu links there).
    trophies: require('./arcade/trophies').games().map(g => g.id),
    // The card lines the admin changed (the rest stay as the home page has them).
    blurbs: require('./arcade/game-blurbs').changed(),
    publicUrl: require('./arcade/lobby').publicUrl()
  });
});

// The banner from ARKS ID's admin console, for public/banner.js on every
// page. Only when the arcade signs in through ARKS ID; otherwise there's none.
app.get('/api/banner', async (req, res) => {
  let banner = null;
  if (arks) {
    try { banner = await require('./arcade/switches').current().banner(); } catch { /* none */ }
  }
  res.set('Cache-Control', 'no-store').json({ banner });
});

// Adult-only Wordless themes (and their scores) show up only when the page
// asks for them with ?adult=1 and an adult's ARKS ID adult pass.
const adultUnlocked = req => req.query.adult === '1' && adultPin.matches(req.get('X-Adult-Pin'));

app.post('/api/adult-check', adultPin.tryLimiter(), (req, res) => {
  res.json(adultPin.check(req, res));
});

// ---- Themes (read: public, write: admin-only) ----
// Wordless difficulty levels, by answer length. Must match DIFFICULTIES in public/app.js.
const DIFFICULTIES = { easy: [3, 4], normal: [5, 6], hard: [7, 8], ludicrous: [9, 10] };

// Classic's built-in list is all five- and six-letter words, which leaves
// nothing for Easy or Ludicrous. Top it up from the most common kid-safe
// dictionary words (common-10k is in frequency order, so the first ones taken
// are the most familiar).
const CLASSIC_EXTRA_PER_LEVEL = 300;
let classicExtras = null;
function getClassicExtras() {
  if (!classicExtras) {
    const counts = {};
    classicExtras = [];
    for (const upper of dictionary.load().common) {
      const w = upper.toLowerCase();
      const level = Object.keys(DIFFICULTIES).find(k => w.length >= DIFFICULTIES[k][0] && w.length <= DIFFICULTIES[k][1]);
      if (!level || !WORD_RE.test(w)) continue;
      counts[level] = (counts[level] || 0) + 1;
      if (counts[level] <= CLASSIC_EXTRA_PER_LEVEL) classicExtras.push(w);
    }
  }
  return classicExtras;
}

// An AI-written adult theme only ever has a handful of 3-4 letter words, and
// some of those are tame, so adult Easy ended up feeling like the kids game.
// Adult themes short on Easy words get these on top, so Easy always has plenty
// of rude ones. Themes with their own short words (the built-ins) keep to them.
const ADULT_SHORT_WORDS = `
  ass butt boob tit tits dick cock cum jizz sex sexy nude nip nips porn lust
  kink lewd milf lube anal oral bang bone hump wang dong pube perv whip lick
  suck blow fuck shit damn hell piss crap twat muff nads bra wet moan kiss
  rack buns stud hunk orgy thot horn
`.split(/\s+/).filter(w => w.length >= 3 && w.length <= 4);

// Clues for a theme that was made before clues existed (or made without them).
app.post('/api/themes/:id/clues', requireAdmin, (req, res) => {
  const theme = db.getTheme(req.params.id);
  if (!theme) return res.status(404).json({ error: 'Theme not found' });
  const raw = req.body && (req.body.clues || req.body);
  const clues = wordlessHints.cleanClues(raw, theme.words);
  if (!Object.keys(clues).length) {
    return res.status(400).json({ error: 'No usable clues. Expected { "word": "clue", ... } for words in this theme.' });
  }
  const updated = db.setThemeClues(theme.id, clues);
  res.json({ saved: Object.keys(clues).length, total: Object.keys(updated.clues).length, of: theme.words.length });
});

// The puzzle title and the hint ladder for one answer. The answer is already
// on the client (Wordless picks it there), so this gives nothing away.
app.get('/api/wordless/hints', (req, res) => {
  const theme = db.getTheme(String(req.query.theme || ''));
  const word = String(req.query.word || '').toLowerCase();
  if (!theme || !WORD_RE.test(word)) return res.status(400).json({ error: 'Unknown theme or word' });
  if (theme.adult && !adultUnlocked(req)) return res.status(403).json({ error: 'Adult levels need an adult signed in with ARKS ID.' });
  res.json(wordlessHints.hintsFor(theme, word, dictionary.load().common));
});

app.get('/api/themes', async (req, res) => {
  if (req.query.adult === '1' && !adultUnlocked(req)) {
    return res.status(403).json({ error: 'Adult levels need an adult signed in with ARKS ID.' });
  }
  // The admin page lists every theme, so adult ones can be deleted too.
  const isAdmin = await adminSession.isAdminNow(req);
  res.json(db.listThemes({ includeAdult: isAdmin || adultUnlocked(req) }).map(t =>
    t.id === 'classic' ? { ...t, words: [...new Set([...t.words, ...getClassicExtras()])] }
      : t.adult && !isAdmin && t.words.filter(w => w.length <= 4).length < 10
        ? { ...t, words: [...new Set([...t.words, ...ADULT_SHORT_WORDS])] }
        : t));
});

app.post('/api/themes', requireAdmin, (req, res) => {
  const body = req.body || {};
  const label = String(body.label || '').trim().slice(0, 40);
  const subject = String(body.subject || '').trim().slice(0, 60) || 'word';
  const emoji = String(body.emoji || '⭐').trim().slice(0, 8) || '⭐';
  const accent = HEX_COLOR_RE.test(body.accent) ? body.accent : '#7dd3fc';
  const bg = HEX_COLOR_RE.test(body.bg) ? body.bg : '#0f1115';
  const fontKey = Object.keys(db.FONT_STACKS).includes(body.fontKey) ? body.fontKey : 'sans';

  if (!label) {
    return res.status(400).json({ error: 'Theme name is required.' });
  }

  const rawWords = Array.isArray(body.words) ? body.words : [];
  const words = [...new Set(
    rawWords.map(w => String(w).trim().toLowerCase())
      .filter(w => WORD_RE.test(w) && !dictionary.isBritish(w.toUpperCase()))
  )];

  if (words.length < 5) {
    return res.status(400).json({ error: 'Need at least 5 valid words (letters only, 3-10 letters each).' });
  }

  const adult = body.adult === true;
  const clues = wordlessHints.cleanClues(body.clues, words);
  const theme = db.createTheme({ label, subject, emoji, accent, bg, fontKey, words, adult, clues });

  // Made from a kid's suggestion? Close the request in the same step -- there
  // is nothing left to decide once the theme exists.
  const requestId = Number(body.requestId);
  const request = requestId ? db.getThemeRequest(requestId) : null;
  if (request && request.status === 'pending') db.fulfillThemeRequest(requestId, theme.id);

  // The home page is the kids' front door too, so adult themes stay quiet.
  if (!adult) {
    comm.safePost({
      kind: 'theme', emoji, game: 'wordless',
      title: `New Wordless theme: ${label}`,
      body: request && request.requestedBy
        ? `${label} is ready to play, thanks to ${request.requestedBy} for the idea!`
        : `${label} is ready to play. Pick it from the Theme menu in Wordless.`
    });
  }
  res.status(201).json(theme);
});

app.delete('/api/themes/:id', requireAdmin, (req, res) => {
  const ok = db.deleteTheme(req.params.id);
  if (!ok) return res.status(400).json({ error: 'Cannot delete this theme.' });
  res.json({ deleted: true });
});

// ---- Theme requests (kids suggest, admin fulfills) ----
app.post('/api/theme-requests', requestLimiter, async (req, res) => {
  const body = req.body || {};
  const topic = String(body.topic || '').trim().slice(0, 60);
  const note = String(body.note || '').trim().slice(0, 200);
  const requestedBy = String(body.requestedBy || '').trim().slice(0, 30);

  if (!topic) {
    return res.status(400).json({ error: 'Please enter a theme idea.' });
  }

  const request = db.createThemeRequest({ topic, note, requestedBy });
  notifyDiscord(request);
  res.status(201).json(request);
});

app.get('/api/theme-requests', requireAdmin, (req, res) => {
  res.json(db.listThemeRequests(req.query.status || 'pending'));
});

app.post('/api/theme-requests/:id/dismiss', requireAdmin, (req, res) => {
  const ok = db.dismissThemeRequest(Number(req.params.id));
  if (!ok) return res.status(400).json({ error: 'Request not found or already handled.' });
  res.json({ dismissed: true });
});

app.post('/api/theme-requests/:id/fulfill', requireAdmin, (req, res) => {
  const themeId = String((req.body || {}).themeId || '');
  if (!db.getTheme(themeId)) {
    return res.status(400).json({ error: 'Unknown theme id.' });
  }
  const ok = db.fulfillThemeRequest(Number(req.params.id), themeId);
  if (!ok) return res.status(400).json({ error: 'Request not found or already handled.' });
  res.json({ fulfilled: true });
});

// ---- Leaderboard ----
app.get('/api/leaderboard', (req, res) => {
  const { boardName } = require('./arcade/profiles');
  res.json(db.listLeaderboard({
    themeId: req.query.theme, difficulty: req.query.difficulty, limit: req.query.limit,
    includeAdult: adultUnlocked(req)
  }).map(({ profileId, ...r }) => {
    // A profile's current choice (name or initials) wins over what was saved.
    const now = boardName(profileId);
    return now ? { ...r, profileName: now.label, profileAvatar: now.avatar } : r;
  }));
});

app.post('/api/leaderboard', leaderboardLimiter, (req, res) => {
  const body = req.body || {};
  // Signed in, the score is the profile's; a guest's goes under the name they play
  // under (arcade/board-who.js). Nobody types initials.
  let as;
  try {
    as = require('./arcade/board-who').boardWho({ profileToken: body.profileToken, name: body.name, avatar: body.avatar, initials: body.initials, playedBy: body.playedBy });
  } catch (e) {
    return res.status(e.status || 400).json({ error: e.message });
  }
  const profile = as.profile;
  const initials = as.initials;
  const shout = profile ? require('./arcade/profiles').boardName(profile.id).label : as.name || initials;
  const themeId = String(body.themeId || '');
  const won = !!body.won;
  const guesses = Math.max(0, Math.min(20, parseInt(body.guesses, 10) || 0));
  const hintsUsed = Math.max(0, Math.min(3, parseInt(body.hintsUsed, 10) || 0));
  const word = String(body.word || '').toLowerCase().slice(0, 20);
  const elapsedMs = Math.max(0, Math.min(3600000, parseInt(body.elapsedMs, 10) || 0));
  const difficulty = Object.hasOwn(DIFFICULTIES, body.difficulty) ? body.difficulty : 'normal';

  const theme = db.getTheme(themeId);
  if (!theme) {
    return res.status(400).json({ error: 'Unknown theme.' });
  }
  // kept: a page that closed as its word was solved (arcade/paused.js, endedBy).
  const kept = require('./arcade/paused');
  // run: the word's own id. Its score is in already when a page that never heard the answer sends it again.
  const run = typeof body.run === 'string' && kept.STAMP.test(body.run) ? body.run : '';
  const before = run ? db.scoreOfRun(run, profile ? profile.id : null) : null;
  if (before) return res.json(before);
  if (won && profile && kept.isKept(body.kept) && !kept.endedBy(profile.id, 'wordless', body.kept.stamps, body.kept.run)) {
    return res.status(409).json({ error: 'This game was picked up somewhere else.' });
  }

  // A guest's name and avatar are kept like a profile's, with no profile id.
  const { firstPlace, takesFirst } = require('./arcade/trophies');
  const first = firstPlace('wordless', difficulty);
  const result = db.insertScore({ initials, themeId, won, guesses, hintsUsed, word, elapsedMs, difficulty, run,
    profile: profile || (as.name ? { id: null, name: as.name, avatar: as.avatar } : null) });
  if (won && result.rank === 1 && takesFirst(first, result.score) && !theme.adult) {
    const level = difficulty[0].toUpperCase() + difficulty.slice(1);
    comm.safePost({
      trophy: { game: 'Wordless', profileId: profile ? profile.id : null, name: shout, score: comm.many(result.score, 'point'), board: level, lost: first && first.profileId, url: '/wordless.html' },
      kind: 'highscore', emoji: '🏆', game: 'wordless',
      title: `${shout} took 1st place on Wordless ${level}`,
      body: `${shout} just set the top Wordless ${level} score: ${comm.many(result.score, 'point')} in ${guesses} guess${guesses === 1 ? '' : 'es'}. Think you can beat it?`
    });
  }
  res.status(201).json(result);
});

// Last: anything a route threw ends up here, gets logged with a code, and the
// player is told something went wrong (and the code to mention).
app.use(stats.errorHandler);

// Told to stop (a new image is being pulled, or Ctrl+C): whatever a room changed in its
// last moment is written down first, so the game comes back exactly as it was.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    try { require('./arcade/room-store').flushAll(); } catch { /* stopping either way */ }
    process.exit(0);
  });
}

const server = app.listen(PORT, err => {
  // Express 5 calls this even when the port could not be opened (another
  // copy of the arcade already has it). Say so and stop, rather than print
  // "running at" for a server that is not actually listening.
  if (err) {
    console.error(`Could not open port ${PORT}: ${err.message}`);
    process.exit(1);
  }
  // Build the trie now rather than on the first player's request -- it takes
  // about 200ms, which is a visible stutter if it lands mid-round.
  const stats = dictionary.stats;

  // Open a season if there is not one, and roll over anything already due --
  // a container that was switched off across a month boundary should come
  // back current rather than still running last month's board.
  ramblerSeasons.checkDue();
  const season = ramblerSeasons.status();

  // Apply the admin's word edits and the season's theme pack before anyone
  // plays, so the first board of the day already knows about them.
  ramblerPacks.refresh({ force: true });
  const theme = ramblerPacks.active();
  // From here on, once a minute: roll the season over when it's due and
  // re-apply the theme pack if anything changed (rambler/housekeeping.js).
  require('./rambler/housekeeping').start();
  // Words with Family games that finished before the trophy page existed.
  try { require('./crisscross/results').fillIn(); } catch (e) { console.warn('Could not fill in Words with Family results:', e.message); }

  // Know-It-All downloads Open Trivia DB's questions in the background the
  // first time (about 8 minutes), then once a month. Set TRIVIA_ONLINE=off
  // to stay fully offline.
  require('./trivia/store').syncOpenTdb().then(s => {
    if (s.addedThisRun) console.log(`Know-It-All: downloaded ${s.addedThisRun} questions from Open Trivia DB (${s.downloaded} saved).`);
    if (s.lastError) console.warn(`Know-It-All: Open Trivia DB download stopped: ${s.lastError}`);
  });

  console.log(`Arcade running at http://localhost:${PORT}`);
  console.log(
    `Rambler dictionary: ${stats.kids.toLocaleString()} kids / ` +
    `${stats.adult.toLocaleString()} unfiltered words (${stats.buildMs}ms)`
  );
  console.log(
    `Arcade season: ${season.season.label} \u2014 ends ${season.endsAt ? season.endsAt.slice(0, 10) : 'when you say so'}` +
    ` (${season.intervalLabel})`
  );
  if (theme) {
    console.log(`Theme pack: ${theme.emoji} ${theme.label} \u2014 ${theme.wordCount} words, ${theme.audience}`);
  }
  if (!ADMIN_TOKEN) {
    console.warn('ADMIN_PASSWORD is not set — admin routes (create/delete theme, view requests) are disabled.');
  }
  if (!DISCORD_WEBHOOK_URL) {
    console.warn('DISCORD_WEBHOOK_URL is not set — theme request notifications will not be sent.');
  }
  if (arks) {
    console.log('Signing in through ARKS ID is on: profiles and adult levels follow ARKS ID.');
  } else {
    console.log('ARKS ID sign-in is off, so adult levels are off.');
  }
});
// A device keeps its connection open between requests. Node hangs up after a few quiet seconds, and a request sent at
// that same moment is lost. A bit over a minute is longer than browsers and proxies usually wait to reuse one.
server.keepAliveTimeout = 65 * 1000;

