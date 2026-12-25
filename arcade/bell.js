'use strict';

// The bell in the top bar's menu: a person's notifications, which the sign-in service keeps. The
// pages ask here (public/arcade-bell.js), and kit/bell-server.js asks the service.
//
//   GET  /api/bell/count   how many are new
//   GET  /api/bell         the list
//   POST /api/bell/seen    they've looked: { upTo } from the list, or { tag } of the game on their screen
//
// Whose list it is comes from this device's own sign-in cookie and nothing else. A profile token isn't
// looked at, so one that was copied can't read anyone's notifications. Asking doesn't count as using the
// arcade, because every open page asks once a minute.
//
// A page also says who it was opened as (`as`, a profile's id). When that isn't who is signed in now, "seen" marks
// nothing: a game one person left open doesn't mark another person's. It can only ever stop a mark.
//
// A TV only gets news for everyone. That's decided here: a TV's own account, or anyone signed in on the
// TV app. (A page can ask for only the news too, which never shows more.)

const express = require('express');
const { createBell } = require('../kit/bell-server');

const TV_APP = /(^|\s)ARKS-TV\//;

function createBellRoutes({ arks }) {
  const bell = createBell({ call: (method, path, body) => arks.client.appCall(method, path, body), refused: arks.recheck,
    // (The browser tests are one person doing a day's worth in a minute.)
    ...(process.env.NODE_ENV === 'test' ? { aMinute: 2000 } : {}) });
  arks.whenEnded(bell.forget);

  const router = express.Router();
  router.use('/api/bell', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const me = arks.glance(req);
    req.bellWho = me && { session: me.sessionId, person: me.userId };
    req.bellProfile = me && me.profileId;
    const asked = req.method === 'POST' ? (req.body || {}).kind : req.query.kind;
    req.bellKind = (me && me.tv) || TV_APP.test(req.get('User-Agent') || '') || asked === 'news' ? 'news' : '';
    next();
  });
  // (The service being away isn't the arcade's error: a line in the error log for every page that asks would bury
  // the real ones.)
  const reply = (res, { status, body }) => { if (status === 502) res.locals.errorLogged = true; res.status(status).json(body); };
  router.get('/api/bell/count', async (req, res) => reply(res, await bell.count(req.bellWho, { kind: req.bellKind, fresh: req.query.fresh === '1' })));
  router.get('/api/bell', async (req, res) => reply(res, await bell.list(req.bellWho, { kind: req.bellKind })));
  router.post('/api/bell/seen', async (req, res) => {
    const { upTo, tag, as } = req.body || {};
    if (as !== undefined && as !== (req.bellProfile || '')) return reply(res, await bell.count(req.bellWho, { kind: req.bellKind }));
    reply(res, await bell.seen(req.bellWho, { upTo, tag, kind: req.bellKind }));
  });
  return router;
}

module.exports = { createBellRoutes };
