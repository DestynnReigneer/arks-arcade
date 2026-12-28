'use strict';

// The arcade's "join a game" board: every room being hosted right now, in
// any game, so a phone that just scanned the QR code can find the game
// everyone's in. Adult games are listed too (it's for parties), marked adult.
// Also: the address phones should use, and QR codes for it.

const os = require('node:os');
const express = require('express');
const QRCode = require('qrcode');

const GAMES = {
  rambler: { label: 'Rambler', emoji: '🔠', icon: 'rambler-logo.svg', page: 'rambler.html' },
  chess: { label: 'Chess', emoji: '♞', page: 'chess.html' },
  spinsolve: { label: 'Spin & Solve', emoji: '🎡', page: 'spinsolve.html' },
  trivia: { label: 'Know-It-All', emoji: '🧠', page: 'trivia.html' },
  partdeux: { label: 'Uh-Oh: Part Deux', emoji: '🚨', page: 'partdeux.html' },
  daredevil: { label: 'Dare Devil', emoji: '😈', page: 'daredevil.html' },
  scuffle: { label: 'Shuffle Scuffle', emoji: '🔀', page: 'scuffle.html' },
  crisscross: { label: 'Words with Family', emoji: '🔡', page: 'crisscross.html' }
};

// Each game keeps its rooms in its own module; this reads them without
// changing anything. status: open (can join), live (already going, and can
// still be joined), full.
// viewer: the profile asking (from its token), so the lobby they're already in can
// be marked as theirs. Every lobby is listed for everyone.
function collect(viewer = null) {
  const out = [];
  const add = (game, room) => out.push({ game, ...GAMES[game], href: `${GAMES[game].page}?join=${room.code}`, ...room });

  // Rambler: a room can be joined at any time, even in the middle of a round.
  for (const l of require('../rambler/rooms').lobbies(viewer)) {
    add('rambler', {
      adult: l.adult, code: l.code, mine: !!l.mine, host: l.host, players: l.count, max: l.max,
      status: l.status === 'playing' ? 'live' : l.status,
      detail: `${l.size === 5 ? '5x5' : '4x4'} board${l.adult ? ' · Unfiltered' : ''}`
    });
  }

  const chess = require('../chess/rooms');
  // Only lobbies: a game in progress can be saved for weeks, and it's nobody else's.
  for (const l of chess.lobbies(viewer)) {
    add('chess', {
      code: l.code, mine: !!l.mine, host: l.host, players: l.count, max: l.max, status: l.status,
      detail: 'Multiplayer-Multiple devices'
    });
  }

  // Spin & Solve: lobbies only, since a game that's going takes nobody new.
  for (const l of require('../spinsolve/rooms').lobbies(viewer)) {
    add('spinsolve', {
      adult: l.adult, code: l.code, mine: !!l.mine, host: l.host, players: l.count, max: l.max, status: l.status,
      detail: `${l.settings.rounds} round${l.settings.rounds === 1 ? '' : 's'} · ${l.settings.packLabel || l.settings.levelLabel}`
    });
  }

  // Only rooms this person may join: open lobbies, and games everyone answers
  // together that are still going (joined from the next question).
  const trivia = require('../trivia/rooms');
  for (const l of trivia.lobbies(viewer)) {
    add('trivia', {
      adult: l.adult, code: l.code, mine: !!l.mine, host: l.host, players: l.count, max: l.max,
      status: l.status === 'full' ? 'full' : l.status === 'playing' ? 'live' : 'open',
      detail: l.question ? `Game started · question ${l.question.index} of ${l.question.total}` : (l.adult ? l.level : 'Everyone plays on their own device')
    });
  }

  // The party card games share one kind of table.
  for (const [game, mod, cards] of [['partdeux', '../partdeux/tables', '../partdeux/cards'], ['daredevil', '../daredevil/tables', '../daredevil/cards']]) {
    for (const l of require(mod).lobbies(viewer)) {
      add(game, {
        adult: l.adult, code: l.code, mine: !!l.mine, host: l.host, players: l.count, max: l.max, status: l.status,
        detail: `${require(cards).LEVELS[l.level].label} deck${l.drinking ? ' · 🍺' : ''}`
      });
    }
  }

  // Shuffle Scuffle: latecomers can jump in mid-game, on the next word.
  for (const l of require('../scuffle/rooms').lobbies(viewer)) {
    add('scuffle', {
      adult: l.adult, code: l.code, mine: !!l.mine, host: l.host, players: l.count, max: l.max,
      status: l.status === 'playing' ? 'live' : l.status,
      detail: l.round ? `Game started · round ${l.round.index} of ${l.round.total}` : `${l.rounds} rounds · ${l.seconds}s each${l.adult ? ' · Unfiltered' : ''}`
    });
  }

  // Words with Family: lobbies waiting for players. A game that has started is nobody else's.
  for (const l of require('../crisscross/games').lobbies(viewer)) {
    add('crisscross', {
      adult: l.adult, code: l.code, mine: !!l.mine, host: l.host, players: l.count, max: l.max, status: l.status,
      detail: `${l.adult ? 'Unfiltered words' : 'Family words'} · a turn whenever you're free`
    });
  }

  const rank = { open: 0, live: 1, playing: 1, full: 2 };
  return out.sort((a, b) => rank[a.status] - rank[b.status]);
}

// The address phones on the same network should use. PUBLIC_URL wins (set it
// to your arcade's real address, like http://arcade.home or a LAN IP); if
// it's blank we use this machine's LAN address, so a QR code scanned from a
// phone doesn't point at "localhost".
function publicUrl() {
  const set = String(process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (set) return set;
  const port = process.env.PORT || 3000;
  const candidates = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) candidates.push(a.address);
    }
  }
  const lan = candidates.find(ip => /^192\.168\./.test(ip)) || candidates.find(ip => /^10\./.test(ip)) ||
    candidates.find(ip => /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) || candidates[0];
  return lan ? `http://${lan}:${port}` : `http://localhost:${port}`;
}

const router = express.Router();

// The home page checks this every few seconds.
const listLimiter = require('express-rate-limit').rateLimit({
  windowMs: 10 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Slow down a little, then try again.' }
});
router.get('/lobby', listLimiter, (req, res) => {
  const viewer = require('./profiles').verify(req.get('X-Profile-Token')) || null;
  let rooms = collect(viewer);
  // A game this person is in the middle of is in their Continue row, so it isn't here a second time.
  if (rooms.some(r => r.mine)) {
    const theirs = new Set(require('./continue').listFor(viewer).map(g => `${g.game}:${g.ref}`));
    rooms = rooms.filter(r => !(r.mine && theirs.has(`${r.game}:${r.code}`)));
  }
  res.json({ rooms, publicUrl: publicUrl() });
});

// A QR code as SVG. Only for links to this arcade, so it can't be used to
// make codes for anything else.
router.get('/qr', async (req, res, next) => {
  try {
    const text = String(req.query.text || '').slice(0, 300);
    const base = publicUrl();
    const ok = text.startsWith(base) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(text) ||
      (req.get('host') && text.startsWith(`${req.protocol}://${req.get('host')}`));
    if (!ok) return res.status(400).json({ error: 'QR codes are only for links to this arcade.' });
    const svg = await QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#12111c', light: '#ffffff' } });
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600').send(svg);
  } catch (e) { next(e); }
});

module.exports = { router, collect, publicUrl };
