'use strict';

// Nightly backups. Every night at 3 the app writes a complete copy of its
// database into data/backups/, next to the database, while it keeps running.
//
//   data/backups/arcade-2026-11-02-0300.db   the newest 14 stay here
//   data/backups/.old/                       older ones move here
//
// Nothing is ever deleted: .old is the owner's to empty. A backup is written
// under a .part name, checked, and only then renamed, so a file that ends in
// .db is always a whole, readable database.
//
// A backup on the same disk doesn't survive that disk. If a script of yours
// copies this folder somewhere else, have it write (or touch) a file named
// `copied` in data/backups/ when it's done, and the admin page says when that
// last happened. Skip .old and *.part when you copy.
//
// Part of the shared kit: every app has this exact file in kit/backup.js.
//
// createBackups({ db, dbFile, dir, keep, now, log, freeBytes })
//   db      the app's open node:sqlite database. The copy goes through this
//           same connection, so the app can go on writing while it's made. (A
//           second connection would lock out writes in a database that isn't
//           in WAL mode.)
//   dbFile  the database's file. No backups are made of one in memory.
// -> { start, stop, tick, run, status }
//   status() -> { at, bytes, count, late, error, copiedAt, copyLate }, times in ms:
//     at        when the last good backup was made, or null
//     late      true when that's more than two days ago, or when there has
//               been none and the app has been running for an hour
//     error     a plain sentence when the last try failed or is stuck, or null
//     copiedAt  when the folder was last copied somewhere else, or null
//     copyLate  true when that's more than two days ago (never when it's null)

const fs = require('node:fs');
const path = require('node:path');
const sqlite = require('node:sqlite');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

const HOUR = 60 * 60 * 1000;
const AT_HOUR = 3;                    // 03:00, in the app's own time zone (TZ)
const KEEP = 14;
const LATE_MS = 48 * HOUR;
const LOOK_EVERY_MS = 60 * 1000;
const RETRY_MS = HOUR;                // after a failed try
const STUCK_MS = HOUR / 2;            // a copy that's still going after this says so
const AHEAD_MS = 24 * HOUR;           // a file dated further ahead than this has a wrong date
const SPARE_BYTES = 200 * 1024 * 1024; // always left free on the disk
const OLD = '.old';

// Checking a big copy takes a moment, so it happens on its own thread and a
// game in progress never feels it. The copy also leaves WAL mode here, which
// makes it one file on its own. The app turns WAL back on when it opens it.
function checkCopy(file) {
  const db = new sqlite.DatabaseSync(file);
  try {
    db.exec('PRAGMA journal_mode = DELETE');
    const said = Object.values(db.prepare('PRAGMA quick_check(1)').get())[0];
    if (said !== 'ok') throw new Error(`the copy didn't pass its check (${said})`);
  } finally { db.close(); }
}
if (!isMainThread && workerData && workerData.checkBackup) {
  checkCopy(workerData.checkBackup);
  parentPort.postMessage('ok');
}
const checkOnThread = file => new Promise((resolve, reject) => {
  const w = new Worker(__filename, { workerData: { checkBackup: file } });
  let ok = false;
  w.on('message', () => { ok = true; });
  w.on('error', reject);
  // Only once the thread is gone, so nothing still has the file open.
  w.on('exit', () => (ok ? resolve() : reject(new Error('the copy couldn\'t be checked'))));
});

const two = n => String(n).padStart(2, '0');
const stamp = ms => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
};

// The newest 03:00 that has already passed.
function lastDue(ms) {
  const d = new Date(ms);
  d.setHours(AT_HOUR, 0, 0, 0);
  if (d.getTime() > ms) d.setDate(d.getDate() - 1);
  return d.getTime();
}

function freeOn(dir) {
  const s = fs.statfsSync(dir);
  return s.bavail * s.bsize;
}

// What went wrong, in words, with the server's own words after them.
function why(e) {
  if (e.code === 'EACCES' || e.code === 'EPERM' || e.code === 'EROFS') return `the app isn't allowed to write in its data folder (${e.message})`;
  if (e.code === 'ENOSPC') return 'the disk is full';
  return e.message;
}

function createBackups({ db, dbFile, dir, keep = KEEP, now = Date.now, log = msg => console.log(msg), freeBytes = freeOn }) {
  const on = !!dbFile && dbFile !== ':memory:';
  const folder = dir || (on ? path.join(path.dirname(path.resolve(dbFile)), 'backups') : null);
  const name = on ? path.basename(dbFile).replace(/\.[^.]*$/, '') : '';
  const started = now();
  let error = null;
  let triedAt = null;
  let running = null;

  // This database's backups, newest first. The time in the name puts them in
  // order, and the name has to match exactly, so any other file is left alone.
  const ours = f => f.startsWith(name + '-') && /^\d{4}-\d\d-\d\d-\d{4}\.db$/.test(f.slice(name.length + 1));
  function list() {
    if (!on) return [];
    let names;
    try { names = fs.readdirSync(folder); } catch { return []; }
    return names.filter(ours).sort().reverse();
  }
  // The ones that count. A backup made while the server's clock was ahead has
  // a date that's still to come. It stays where it is, but if it counted as
  // the newest, no backup would be made until that day.
  function dated() {
    const out = [];
    for (const f of list()) {
      try {
        const s = fs.statSync(path.join(folder, f));
        if (s.mtimeMs <= now() + AHEAD_MS) out.push({ f, at: s.mtimeMs, bytes: s.size });
      } catch { /* moved a moment ago */ }
    }
    return out;
  }
  const newest = () => dated()[0] || null;

  function moveOld() {
    const old = dated().slice(keep).map(b => b.f);
    if (!old.length) return;
    fs.mkdirSync(path.join(folder, OLD), { recursive: true });
    for (const f of old) fs.renameSync(path.join(folder, f), path.join(folder, OLD, f));
  }

  async function make() {
    fs.mkdirSync(folder, { recursive: true });
    const size = f => { try { return fs.statSync(f).size; } catch { return 0; } };
    const need = size(dbFile) + size(dbFile + '-wal') + SPARE_BYTES;
    if (freeBytes(folder) < need) throw new Error('there isn\'t enough free space on the disk');
    const when = now();
    const to = path.join(folder, `${name}-${stamp(when)}.db`);
    const part = to + '.part';
    // Half a copy, left by a stop in the middle, is no use to anyone.
    for (const f of fs.readdirSync(folder)) {
      const half = /^(.*)\.part(-journal|-wal|-shm)?$/.exec(f);
      if (half && ours(half[1])) fs.rmSync(path.join(folder, f), { force: true });
    }
    try {
      await sqlite.backup(db, part);
      await checkOnThread(part);
      fs.chmodSync(part, 0o600);           // it holds everything the database does
      fs.utimesSync(part, new Date(when), new Date(when));
      fs.renameSync(part, to);
    } catch (e) {
      try { fs.rmSync(part, { force: true }); } catch { /* the next try clears it */ }
      throw e;
    }
  }

  // One backup, now. -> true when it worked. Never throws.
  function run() {
    if (!on) return Promise.resolve(false);
    if (running) return running;
    triedAt = now();
    running = make().then(() => {
      if (error) log('Backups are working again.');
      error = null;
      // The backup is safe by now, so trouble tidying up only gets a line in the log.
      try { moveOld(); } catch (e) { log(`Older backups couldn't be moved to ${OLD} (${e.message}).`); }
      return true;
    }).catch(e => {
      const said = `The latest try didn't work: ${why(e)}.`;
      if (said !== error) log(`${said} The app tries again every hour.`);
      error = said;
      return false;
    }).finally(() => { running = null; });
    return running;
  }

  // Is one due? A night the app was off is made up for as soon as it's back.
  async function tick() {
    if (!on) return false;
    const last = newest();
    if (last && last.at >= lastDue(now())) return false;
    // (Either way from now, in case the clock was ahead for that try.)
    if (error && triedAt !== null && Math.abs(now() - triedAt) < RETRY_MS) return false;
    return run();
  }

  let timer = null;
  function start(everyMs = LOOK_EVERY_MS) {
    if (timer || !on) return;
    timer = setInterval(() => { tick().catch(() => {}); }, everyMs);
    if (timer.unref) timer.unref();
  }
  function stop() { if (timer) clearInterval(timer); timer = null; }

  function status() {
    const last = newest();
    let copiedAt = null;
    if (on) try { copiedAt = fs.statSync(path.join(folder, 'copied')).mtimeMs; } catch { /* nobody copies it */ }
    return {
      at: last ? Math.round(last.at) : null,
      bytes: last ? last.bytes : null,
      count: dated().length,
      late: on && (last ? now() - last.at > LATE_MS : now() - started > HOUR),
      error: running && now() - triedAt > STUCK_MS ? 'The backup that started a while ago still isn\'t done.' : error,
      copiedAt: copiedAt === null ? null : Math.round(copiedAt),
      // (A time still to come is wrong too, so it can't say all is well.)
      copyLate: copiedAt !== null && (now() - copiedAt > LATE_MS || copiedAt > now() + AHEAD_MS)
    };
  }

  return { start, stop, tick, run, status };
}

module.exports = { createBackups, lastDue, KEEP, OLD };
