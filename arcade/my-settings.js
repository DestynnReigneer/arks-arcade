'use strict';

// A person's own settings in the games (Space Sharks' Auto shoot is the first), kept with their profile so a
// choice made on one device is there on the next. A guest's choices stay on their own device
// (public/my-settings.js).
//
// It only ever answers for the person asking. Who that is comes from their own profile token, never from an id in
// the address, so nobody can read or change someone else's.

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const db = require('../db');

const profiles = () => require('./profiles');

// Every setting there is. Each one is on or off.
const NAMES = ['sharks-auto-shoot'];

db.db.exec(`
  CREATE TABLE IF NOT EXISTS profile_settings (
    profile_id TEXT NOT NULL,
    name TEXT NOT NULL,
    value INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (profile_id, name)
  );
`);

// true, false, or null for someone who never chose.
function get(profileId, name) {
  const row = db.db.prepare('SELECT value FROM profile_settings WHERE profile_id = ? AND name = ?').get(String(profileId), name);
  return row ? !!row.value : null;
}

function set(profileId, name, value) {
  db.db.prepare(`
    INSERT INTO profile_settings (profile_id, name, value, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (profile_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(String(profileId), name, value ? 1 : 0, Date.now());
}

const router = express.Router();
const limit = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false,
  message: { error: 'That\'s a lot of taps in a short time. Take a breather and try again in a few minutes.' }
});

router.use('/:name', limit, (req, res, next) => {
  if (!NAMES.includes(req.params.name)) return res.status(404).json({ error: 'Unknown setting.' });
  const profile = profiles().verify(req.get('X-Profile-Token'));
  if (!profile) return res.status(401).json({ error: 'Pick your profile first.' });
  req.profile = profile;
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/:name', (req, res) => {
  res.json({ value: get(req.profile.id, req.params.name) });
});

router.put('/:name', (req, res) => {
  const { value } = req.body || {};
  if (typeof value !== 'boolean') return res.status(400).json({ error: 'That setting is either on or off.' });
  set(req.profile.id, req.params.name, value);
  res.json({ value });
});

module.exports = { router, NAMES, get, set };
