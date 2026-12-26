'use strict';

// Notifications on people's phones, sent by the sign-in service (its
// notifications API). The page asks the browser for a push subscription and
// gives it here; this server passes it on with the person's sign-in, and later
// asks the sign-in service to tell that person something ("it's your turn").
// The browser's service worker (public/sw.js) shows it and opens the game when
// it's tapped. Without the sign-in service there are no notifications, and the
// page never offers them.

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const db = require('../db');
const { sitePath } = require('./site-path');

const KEY_MS = 60 * 60 * 1000;    // ask for the public key again after an hour

const NEWER = ['news', 'ban', 'admin'];
const KINDS = ['turn', 'started', 'chat', ...NEWER];

function createPush({ arks }) {
  let key = null, keyAt = 0;
  async function publicKey() {
    if (key && Date.now() - keyAt < KEY_MS) return key;
    const r = await arks.client.appCall('GET', '/push/key');
    if (r.status !== 200 || typeof r.data.publicKey !== 'string' || !/^[A-Za-z0-9_-]{80,100}$/.test(r.data.publicKey)) throw new Error('no push key');
    key = r.data.publicKey; keyAt = Date.now();
    return key;
  }

  // Tells the person behind an arcade profile something, on every phone they
  // turned notifications on. Never throws, and nobody waits for it: a game
  // move doesn't fail because a phone couldn't be reached.
  // It also says what kind of news it is (turn, started, chat, news, ban, admin), who it's from and which game, so
  // ARKS ID can send it to the person's devices, to Discord, or both, as they chose.
  const accountOf = profileId => {
    const p = db.db.prepare("SELECT arksid_user FROM arcade_profiles WHERE id = ? AND status = 'approved'").get(String(profileId || ''));
    return p && p.arksid_user ? p.arksid_user : null;
  };
  // The address has to be a page on this arcade, as a path that starts with "/": the sign-in service turns the whole
  // notification down otherwise. A bare "chess.html?room=..." gets its "/", and anything that isn't a page here
  // (another site, a backslash, a space) isn't sent at all, with one line in the server's log saying which.
  // The log gets each thing once (the first 50 different ones of a kind), so a game stuck on a wrong address can't fill it.
  const wrongAddresses = new Set(), refusals = new Set();
  const sayOnce = (said, key, line) => {
    if (said.has(key) || said.size >= 50) return;
    said.add(key);
    try { console.warn(line); } catch { /* a log line never stops a game */ }
  };
  const pagePath = (what, url) => {
    // No address at all is fine: the notification goes out without one.
    if (url === undefined || url === null || url === '') return { ok: true, url: undefined };
    const path = sitePath(url);
    if (path) return { ok: true, url: path };
    // What the log shows is the address itself when it's text (plain characters only), or just what kind of thing it was.
    const shown = typeof url === 'string' ? JSON.stringify(url.slice(0, 120).replace(/[^\x20-\x7e]/g, '?')) : `a value of type ${typeof url}`;
    sayOnce(wrongAddresses, `${what} ${shown}`, `${what} was not sent, because its address is not a page on this arcade: ${shown}`);
    return { ok: false };
  };
  // The sign-in service turning one down (a 4xx answer) is said once per answer, so it's never silent.
  const refused = (call, what, r) => {
    const status = r && Number(r.status);
    if (status >= 400 && status < 500) sayOnce(refusals, `${call} ${status}`, `The sign-in service turned ${what} down: ${call} answered ${status}. Nobody was told.`);
    return r;
  };
  // Only while the tests run: the address as the game gave it goes along too, so the tests can tell a game that
  // sends a wrong address from one that sends a right one, even though the address is put right above.
  const asGiven = url => (process.env.NODE_ENV === 'test' && typeof url === 'string' ? { urlAsGiven: url } : {});
  function tell(profileId, { title, body, url, tag, kind, from, game }) {
    const to = accountOf(profileId);
    if (!to) return Promise.resolve(0);
    const page = pagePath('A notification', url);
    if (!page.ok) return Promise.resolve(0);
    const extra = asGiven(url);
    url = page.url;
    if (KINDS.includes(kind)) extra.kind = kind;
    const fromAccount = from ? accountOf(from) : null;
    if (fromAccount) extra.from = fromAccount;
    if (game) extra.game = String(game).slice(0, 40);
    const send = more => arks.client.appCall('POST', '/push/send', { to, title, body, url, tag, ...more });
    return send(extra)
      // An older sign-in service doesn't know the newer kinds: once more without it, the way they went out before.
      // (Only for that answer. "Not an admin anymore" is a no.)
      .then(r => (NEWER.includes(extra.kind) && r && r.status === 400 && /^kind is one of/i.test((r.data || {}).error || '') ? send({ ...extra, kind: undefined }) : r))
      .then(r => (refused('/push/send', 'a notification', r).status === 200 ? Number(r.data.sent) || 0 : 0)).catch(() => 0);
  }
  // A new 1st place on an all-time leaderboard, for Discord (v16). `lost` is the profile that was in 1st place until
  // now (v22), so the sign-in service can tell that person the way they chose. Never throws.
  function trophy({ game, profileId, name, score, board, url, lost }) {
    const who = profileId ? accountOf(profileId) : null;
    const page = pagePath('A new 1st place for the trophy channel', url);
    if (!page.ok) return Promise.resolve(false);
    const body = { game: String(game).slice(0, 40), score: String(score), url: page.url, ...asGiven(url) };
    if (board) body.board = String(board).slice(0, 40);
    if (who) body.who = who; else body.name = String(name || 'Someone').slice(0, 30);
    // Beating your own score loses nobody anything, and a guest has no account to tell.
    const loser = lost ? accountOf(lost) : null;
    if (loser && loser !== who) body.lost = loser;
    return arks.client.appCall('POST', '/discord/trophy', body).then(r => refused('/discord/trophy', 'a new 1st place for the trophy channel', r).status === 200 && !!r.data.posted).catch(() => false);
  }

  function routes() {
    const router = express.Router();
    router.use('/api/push', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
    // Turning them on and off, from one address.
    router.use(['/api/push/subscribe', '/api/push/unsubscribe'], rateLimit({
      windowMs: 10 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
      message: { error: 'Too many tries, wait a few minutes, then try again.' }
    }));
    // Looking is cheaper, and a whole house can share one address.
    router.use('/api/push/check', rateLimit({ windowMs: 10 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false,
      message: { error: 'Too many tries, wait a few minutes, then try again.' } }));
    const signedIn = async (req, res) => {
      let me = null;
      try { me = await arks.current(req); } catch { /* treated as signed out */ }
      if (!me || me.tv) { res.status(401).json({ error: 'Sign in on this device first, so we know whose turns to tell you about.' }); return null; }
      return me;
    };
    const fromService = (res, r) => (r.status === 200 ? res.json({ ok: true })
      : res.status([401, 429].includes(r.status) ? r.status : 400).json({ error: r.data.error || 'Something went wrong. Give it a moment and try again.' }));

    router.get('/api/push/key', async (req, res) => {
      try { res.json({ on: true, publicKey: await publicKey() }); } catch { res.json({ on: false }); }
    });
    // { subscription } from the browser's PushManager.
    router.post('/api/push/subscribe', async (req, res) => {
      const me = await signedIn(req, res);
      if (!me) return;
      const sub = (req.body || {}).subscription;
      if (!sub || typeof sub !== 'object') return res.status(400).json({ error: 'There was no subscription to save.' });
      try { fromService(res, await arks.client.appCall('POST', '/push/subscribe', { session: me.sessionId, subscription: sub })); }
      catch { res.status(503).json({ error: 'Notifications can\'t be turned on right now. Try again in a minute or two.' }); }
    });
    // { endpoint }: does this device still get them? on is true, false, or null when the sign-in service can't say
    // (it's away, or an older one).
    router.post('/api/push/check', async (req, res) => {
      const me = await signedIn(req, res);
      if (!me) return;
      let on = null;
      try {
        const r = await arks.client.appCall('POST', '/push/check', { session: me.sessionId, endpoint: String((req.body || {}).endpoint || '') });
        if (r.status === 200 && typeof r.data.on === 'boolean') on = r.data.on;
      } catch { /* it can't say right now */ }
      res.json({ on });
    });
    router.post('/api/push/unsubscribe', async (req, res) => {
      const me = await signedIn(req, res);
      if (!me) return;
      try { fromService(res, await arks.client.appCall('POST', '/push/unsubscribe', { session: me.sessionId, endpoint: String((req.body || {}).endpoint || '') })); }
      catch { res.status(503).json({ error: 'Something went wrong. Give it a moment and try again.' }); }
    });
    return router;
  }

  return { routes, tell, trophy };
}

module.exports = { createPush };
