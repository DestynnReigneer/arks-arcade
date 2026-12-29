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

// Every setting there is, with the choices it has. (Space Sharks: Auto shoot, the safe time after a hit in seconds,
// and the game speed. Corpo Run: the highest level they've reached. egg-...: which of the home page's easter eggs they've found, so a hint is never for one of
// those.)
const CHOICES = {
  'sharks-auto-shoot': [true, false],
  'sharks-safe-time': [1, 2, 3],
  'sharks-speed': ['normal', 'fast', 'fastest'],
  'corporun-level': Array.from({ length: 20 }, (_, i) => i + 1),
  'egg-ship': [true, false],
  'egg-light': [true, false],
  'egg-tower': [true, false],
  'egg-crab': [true, false],
  'egg-wave': [true, false]
};
// Progress, which only ever goes up: a device that was offline can't take a level away again.
const ONLY_UP = new Set(['corporun-level']);
const NAMES = Object.keys(CHOICES);
const allowed = (name, value) => Object.hasOwn(CHOICES, name) && CHOICES[name].includes(value);

db.db.exec(`
  CREATE TABLE IF NOT EXISTS profile_settings (
    profile_id TEXT NOT NULL,
    name TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (profile_id, name)
  );
`);

// The choice, or null for someone who never chose. (Kept as JSON. A row from when every setting was on or off holds
// 1 or 0.)
function get(profileId, name) {
  const row = db.db.prepare('SELECT value FROM profile_settings WHERE profile_id = ? AND name = ?').get(String(profileId), name);
  if (!row) return null;
  let value;
  try { value = JSON.parse(String(row.value)); } catch { return null; }
  if (typeof value === 'number' && CHOICES[name][0] === true) value = value === 1;
  return allowed(name, value) ? value : null;
}

// Saves a choice made at `at` and answers what's saved after: the newest choice stays, so one that arrives late from a
// device that was offline doesn't take the place of a newer one.
function set(profileId, name, value, at = Date.now()) {
  if (ONLY_UP.has(name) && get(profileId, name) >= value) return get(profileId, name);
  // (Never before what's saved, or a clock that was ahead once would keep every later level out.)
  if (ONLY_UP.has(name)) {
    const row = db.db.prepare('SELECT updated_at FROM profile_settings WHERE profile_id = ? AND name = ?').get(String(profileId), name);
    at = Math.max(Date.now(), row ? row.updated_at : 0);
  }
  db.db.prepare(`
    INSERT INTO profile_settings (profile_id, name, value, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (profile_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    WHERE excluded.updated_at >= profile_settings.updated_at
  `).run(String(profileId), name, JSON.stringify(value), at);
  return get(profileId, name);
}

const router = express.Router();
const limit = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many tries, wait a few minutes, then try again.' }
});

router.use('/:name', limit, (req, res, next) => {
  if (!Object.hasOwn(CHOICES, req.params.name)) return res.status(404).json({ error: 'Unknown setting.' });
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
  // ago: how many milliseconds ago the choice was made, when it's sent late. (Never a time from the device's clock,
  // which could be wrong, and a choice can't come from the future.)
  const { value, ago = 0 } = req.body || {};
  const why = CHOICES[req.params.name][0] === true ? 'That setting is either on or off.' : 'That isn\'t one of the choices for that setting.';
  if (!allowed(req.params.name, value)) return res.status(400).json({ error: why });
  if (typeof ago !== 'number' || !Number.isFinite(ago) || ago < 0) return res.status(400).json({ error: why });
  const now = Date.now();
  res.json({ value: set(req.profile.id, req.params.name, value, Math.max(0, Math.round(now - ago))) });
});

module.exports = { router, NAMES, CHOICES, get, set };
