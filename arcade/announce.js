'use strict';

// Announcing a new game, or something new in one, from the admin page's Arcade tab. The sign-in service sends it
// (its contract v22, news to everyone): to devices, to Discord, or both, as the admin chose. Without the sign-in
// service there's nobody to send it, so the admin page doesn't show it.
//
//   GET  /api/admin/announce         { on, ready, message, games: [{ id, name }] }
//   GET  /api/admin/announce/:game   { everyone, unknown }  can everyone open it? If not, or if ARKS ID couldn't be
//                                                  asked (unknown), the page starts on devices only, because anyone
//                                                  in a Discord channel reads what's posted there
//   POST /api/admin/announce         { game, what: 'new' | 'update', text, where: 'both' | 'discord' | 'devices' }
//                                    -> { sent, message }
//
// The game's own switch goes along (`feature`), so only people who can open the game hear about it on their devices.
// The tag keeps the same thing from going out twice within 30 days: one per game for the game itself, and one per
// text for something new in it.

const crypto = require('node:crypto');
const express = require('express');
const db = require('../db');
const homeGames = require('./home-games');
const switches = require('./switches');

const WHERE = ['both', 'discord', 'devices'];
const TEXT_MAX = 200;
const nameOf = id => switches.NAMES[id] || id;
const newGameText = id => `${nameOf(id)} just landed in the Arcade. Come try it!`;
// One line of plain text.
const cleanText = raw => String(raw === undefined || raw === null ? '' : raw).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim();
const tagFor = (id, what, text) => (what === 'new' ? `news-${id}` : `news-${id}-${crypto.createHash('sha256').update(text.toLowerCase()).digest('hex').slice(0, 8)}`);

const DOWN = 'ARKS ID can\'t be reached right now, so nothing was sent. Try again in a few minutes.';
const OLD = 'ARKS ID needs its update first. After that, you can announce new games from here.';
const TOO_MANY = 'That\'s a lot of announcements in one minute. Wait a moment, then try again.';

function createAnnounce({ arks }) {
  const call = (path, body) => arks.client.appCall('POST', path, body);

  // A service from before v22 would skip over `where` and send a Discord-only announcement to every device, so this
  // asks first. News without a tag is always turned down, by every version, so the question itself can never go out:
  // v22 says no because of `where`, and an older one because of something else.
  async function ready() {
    let r;
    try { r = await call('/push/send', { to: 'everyone', kind: 'news', title: 'Check', where: 'check' }); } catch { return 'down'; }
    if (r.status !== 400) return r.status === 429 ? 'busy' : r.status === 404 ? 'old' : 'down';
    return /^where is/i.test(String((r.data || {}).error || '')) ? 'yes' : 'old';
  }

  // Can everyone open this game? Asked as nobody signed in, and as the kids, teens and TVs signed in here now.
  // One question that gets no answer is enough not to know, and that never counts as everyone.
  async function everyone(id) {
    const now = switches.current();
    if (!now) return { everyone: false, unknown: true };
    const sessions = db.db.prepare(`SELECT s.session_id AS id FROM arcade_signins s JOIN arcade_id_accounts a ON a.user_id = s.user_id
      WHERE a.role IN ('kid', 'teen') AND s.expires_at > ? GROUP BY s.user_id ORDER BY MAX(s.used_at) DESC LIMIT 10`).all(Date.now()).map(r => r.id);
    const closed = await Promise.all([null, ...sessions].map(s => now.closedNow(s)));
    if (closed.some(list => list && list.includes(id))) return { everyone: false, unknown: false };
    const unknown = closed.some(list => !list);
    return { everyone: !unknown, unknown };
  }

  const router = express.Router();
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  // The service being away isn't the arcade's own error, so it stays out of the error log.
  const away = (res, message) => { res.locals.errorLogged = true; res.status(503).json({ error: message }); };

  router.get('/', async (req, res) => {
    const state = await ready();
    res.json({
      on: true, ready: state === 'yes', message: state === 'yes' ? '' : state === 'old' ? OLD : state === 'busy' ? TOO_MANY : 'ARKS ID can\'t be reached right now. Try again in a few minutes.',
      games: homeGames.GAMES.map(id => ({ id, name: nameOf(id), text: newGameText(id) })).sort((a, b) => a.name.localeCompare(b.name, 'en'))
    });
  });

  router.get('/:game', async (req, res) => {
    if (!homeGames.GAMES.includes(req.params.game)) return res.status(404).json({ error: 'That game isn\'t in the arcade.' });
    res.json(await everyone(req.params.game));
  });

  router.post('/', async (req, res) => {
    const { game, what, where, text } = req.body || {};
    if (!homeGames.GAMES.includes(game)) return res.status(400).json({ error: 'Choose a game first.' });
    if (!['new', 'update'].includes(what)) return res.status(400).json({ error: 'Choose what\'s new first.' });
    if (!WHERE.includes(where)) return res.status(400).json({ error: 'Choose where to send it first.' });
    const body = what === 'new' ? newGameText(game) : cleanText(text);
    if (!body) return res.status(400).json({ error: 'Write what\'s new first.' });
    if (body.length > TEXT_MAX) return res.status(400).json({ error: `Keep it to ${TEXT_MAX} characters.` });
    const name = nameOf(game);

    const state = await ready();
    if (state === 'old') return res.status(409).json({ error: OLD });
    if (state === 'busy') return res.status(429).json({ error: TOO_MANY });
    if (state !== 'yes') return away(res, DOWN);
    // The service has to know the game, and whether it's on, before it can say who hears about it.
    const now = switches.current();
    if (!now || !(await now.register())) return away(res, DOWN);

    let r;
    try {
      r = await call('/push/send', { to: 'everyone', kind: 'news', title: 'Just added', body, url: `/${game}.html`, tag: tagFor(game, what, body), feature: `game.${game}`, where, game: name });
    } catch { r = { status: 0, data: {} }; }
    const d = r.data || {};
    if (r.status === 429) return res.status(429).json({ error: TOO_MANY });
    if (r.status === 503) return away(res, 'That didn\'t go through, so nobody was told. Try again in a moment.');
    if (r.status >= 400 && r.status < 500) {
      console.warn(`The sign-in service turned an announcement down: ${r.status}.`);
      return away(res, 'ARKS ID didn\'t take that announcement, so nothing was sent.');
    }
    // No answer. It may have gone out, and the tag makes trying again safe.
    if (r.status !== 200) return away(res, 'ARKS ID didn\'t answer, so I don\'t know if it was sent. You can announce it again, nobody hears about it twice.');

    if (d.already) return res.json({ sent: false, message: what === 'new' ? `Nothing was sent. ${name} was already announced in the last 30 days.` : 'Nothing was sent. You already announced this in the last 30 days.' });
    if (!d.saved && !d.discord) {
      // (Turned off on this page, it's off for the admins too.)
      if (homeGames.get().closed.includes(game)) return res.json({ sent: false, message: `Nothing was sent. ${name} is turned off right now, so announce it once it's back on.` });
      return res.json({ sent: false, message: where === 'discord'
        ? `Nothing was sent. Either only admins can open ${name} so far, or none of your Discord channels get News.`
        : `Nothing was sent. Only admins can open ${name} so far, so announce it once it's open to everyone else.` });
    }
    const to = where === 'devices' ? 'devices' : where === 'discord' ? 'Discord' : d.discord ? 'devices and Discord' : 'devices';
    res.json({ sent: true, message: `Announced! It's on its way to ${to}.${where === 'both' && !d.discord ? ' It didn\'t go to Discord, because none of your channels get News right now.' : ''}` });
  });
  return router;
}

// Without the sign-in service the admin page leaves it out.
function offRoutes() {
  const router = express.Router();
  router.use((req, res) => res.set('Cache-Control', 'no-store').json({ on: false }));
  return router;
}

module.exports = { createAnnounce, offRoutes, tagFor };
