'use strict';

// Nightly backups (kit/backup.js), on throwaway databases with a clock the
// test sets, and the admin route that says how they're going.

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { createBackups, lastDue } = require('../kit/backup');

const HOUR = 3600000;

async function run({ base }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arcade-backup-'));
  const open = [];
  // A database with 300 rows, a clock, and its backups.
  function setUp(name, { wal = false, at = new Date(2026, 10, 2, 14, 0).getTime(), free = 1e12, keep } = {}) {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    const dbFile = path.join(dir, 'game.db');
    const db = new DatabaseSync(dbFile);
    open.push(db);
    if (wal) db.exec('PRAGMA journal_mode = WAL');
    db.exec('CREATE TABLE t (n INTEGER)');
    const add = db.prepare('INSERT INTO t VALUES (?)');
    for (let i = 0; i < 300; i++) add.run(i);
    const t = { dir, db, dbFile, add, at, free, lines: [], folder: path.join(dir, 'backups') };
    t.make = () => createBackups({ db, dbFile, now: () => t.at, freeBytes: () => t.free, log: l => t.lines.push(l), ...(keep ? { keep } : {}) });
    t.b = t.make();
    t.files = (sub = '') => { try { return fs.readdirSync(path.join(t.folder, sub)).filter(f => f !== '.old').sort(); } catch { return []; } };
    return t;
  }
  const rows = file => {
    const db = new DatabaseSync(file, { readOnly: true });
    try { return { n: db.prepare('SELECT COUNT(*) n FROM t').get().n, mode: db.prepare('PRAGMA journal_mode').get().journal_mode }; } finally { db.close(); }
  };

  try {
    console.log('\n-- one backup --');
    for (const wal of [false, true]) {
      const t = setUp(wal ? 'wal' : 'plain', { wal });
      const going = t.b.run();
      let wrote = true;
      try { t.add.run(1000); } catch { wrote = false; }
      ok(`${wal ? 'WAL' : 'plain'}: the app can write while it's made`, wrote);
      ok('…it works', await going === true, String(t.b.status().error));
      ok('…and it\'s one file, named with the date and time', t.files().join() === 'game-2026-11-02-1400.db', t.files().join());
      const got = rows(path.join(t.folder, t.files()[0]));
      ok('…that holds every row and stands on its own', got.n >= 300 && got.mode === 'delete', JSON.stringify(got));
      const s = t.b.status();
      ok('…and status says when and how big', s.at === t.at && s.bytes > 0 && s.count === 1 && !s.late && !s.error, JSON.stringify(s));
    }

    console.log('\n-- when one is due --');
    {
      const day = (d, h, m = 0) => new Date(2026, 10, d, h, m).getTime();
      ok('before 3 it\'s last night\'s', lastDue(day(3, 2, 59)) === day(2, 3));
      ok('from 3 on it\'s tonight\'s', lastDue(day(3, 3)) === day(3, 3));
      const t = setUp('due');
      ok('a new install makes one right away', await t.b.tick() === true);
      t.at = day(3, 2, 59);
      ok('nothing more until 3', await t.b.tick() === false && t.files().length === 1);
      t.at = day(3, 3);
      ok('…and one at 3', await t.b.tick() === true && t.files().includes('game-2026-11-03-0300.db'));
      t.at = day(3, 3, 1);
      ok('…only one', await t.b.tick() === false && t.files().length === 2);
      t.at = day(6, 11);
      ok('nights the app was off are made up for after a restart', await t.make().tick() === true && t.files().length === 3);
    }

    console.log('\n-- keeping the newest, never deleting --');
    {
      const t = setUp('keep', { keep: 3 });
      fs.mkdirSync(t.folder);
      fs.writeFileSync(path.join(t.folder, 'game-notes.txt'), 'mine');
      fs.writeFileSync(path.join(t.folder, 'game-2-2026-10-01-0300.db'), 'another database');
      for (const end of ['', '-journal', '-wal', '-shm']) fs.writeFileSync(path.join(t.folder, 'game-2026-10-31-0300.db.part' + end), 'half');
      for (let i = 0; i < 5; i++) { await t.b.run(); t.at += 24 * HOUR; }
      const mine = t.files().filter(f => /^game-2026/.test(f));
      ok('the newest three stay', mine.join() === 'game-2026-11-04-1400.db,game-2026-11-05-1400.db,game-2026-11-06-1400.db', mine.join());
      ok('…the older two are in .old', t.files('.old').join() === 'game-2026-11-02-1400.db,game-2026-11-03-1400.db', t.files('.old').join());
      ok('…other files are left alone', t.files().includes('game-notes.txt') && t.files().includes('game-2-2026-10-01-0300.db'));
      ok('…and half a copy from a stop in the middle is gone', !t.files().some(f => f.includes('.part')));
    }

    console.log('\n-- when it doesn\'t work --');
    {
      const t = setUp('full', { free: 1000 });
      ok('a full disk makes no backup', await t.b.tick() === false && t.files().length === 0);
      ok('…status says why', /enough free space/.test(t.b.status().error || ''), String(t.b.status().error));
      t.at += 30 * 60000;
      await t.b.tick();
      t.at += 31 * 60000;
      await t.b.tick();
      ok('…the log says it once', t.lines.length === 1, JSON.stringify(t.lines));
      ok('…with none after an hour, it\'s late', t.b.status().late === true);
      t.free = 1e12;
      ok('…it waits an hour between tries', await t.b.tick() === false);
      t.at += HOUR;
      ok('…and works again when there\'s room', await t.b.tick() === true && t.b.status().error === null && !t.b.status().late);
      t.at += 49 * HOUR;
      ok('two days without one is late', t.b.status().late === true);
    }
    {
      const t = setUp('broken');
      fs.writeFileSync(t.folder, 'a file where the folder should be');
      ok('a folder that can\'t be made is an error, not a crash', await t.b.run() === false && !!t.b.status().error);
      const m = createBackups({ db: t.db, dbFile: ':memory:' });
      ok('a database in memory has no backups', await m.run() === false && m.status().late === false);
    }

    console.log('\n-- a clock that was ahead --');
    {
      const t = setUp('clock', { keep: 3 });
      const today = t.at;
      t.at = new Date(2031, 0, 1, 12).getTime();
      await t.b.run();
      t.at = today;
      ok('a backup from the future doesn\'t count', t.b.status().at === null && t.b.status().count === 0);
      let made = 0;
      for (let i = 0; i < 5; i++) { if (await t.b.tick()) made++; t.at += 24 * HOUR; }
      ok('…so there\'s still one every night', made === 5 && !t.b.status().late, String(made));
      ok('…and it doesn\'t take a place from a real one', t.files().length === 4 && t.files('.old').length === 2, t.files().join());
      fs.writeFileSync(path.join(t.folder, 'copied'), '');
      fs.utimesSync(path.join(t.folder, 'copied'), new Date(2031, 0, 1), new Date(2031, 0, 1));
      ok('a copy from the future is never all well', t.b.status().copyLate === true);
    }

    console.log('\n-- a copy that doesn\'t finish --');
    {
      const t = setUp('stuck');
      const going = t.b.run();
      ok('nothing is said at first', t.b.status().error === null);
      t.at += 31 * 60000;
      ok('after half an hour it says so', /still isn't done/.test(t.b.status().error || ''));
      await going;
      ok('…and no more once it\'s done', t.b.status().error === null);
    }

    console.log('\n-- copied somewhere else --');
    {
      const t = setUp('copied');
      await t.b.run();
      ok('nothing is said when nobody copies them', t.b.status().copiedAt === null && !t.b.status().copyLate);
      const mark = path.join(t.folder, 'copied');
      fs.writeFileSync(mark, '');
      fs.utimesSync(mark, new Date(t.at), new Date(t.at));
      ok('the copied file says when', t.b.status().copiedAt === t.at && !t.b.status().copyLate);
      t.at += 49 * HOUR;
      ok('…and two days later that\'s late', t.b.status().copyLate === true);
    }

    console.log('\n-- the restore steps in docs/SETUP.md --');
    {
      // Setting the database aside has to use a new folder each time, or restoring twice loses the first one.
      const guide = fs.readFileSync(path.join(__dirname, '..', 'docs', 'SETUP.md'), 'utf8');
      ok('each time gets its own folder', /aside="data\/before-restore-\$\(date \+%F-%H%M%S\)"/.test(guide) && /mv data\/arcade\.db\* "\$aside"\//.test(guide));
    }

    console.log('\n-- the admin page\'s route --');
    {
      const shut = await fetch(base + '/api/admin/backup');
      ok('is only for the admin', shut.status === 401 || shut.status === 403, String(shut.status));
      const r = await fetch(base + '/api/admin/backup', { headers: { 'x-admin-token': 'test-admin-token' } });
      const s = await r.json().catch(() => ({}));
      ok('answers the admin', r.status === 200 && 'at' in s && 'late' in s && 'copiedAt' in s, `${r.status} ${JSON.stringify(s)}`);
    }
  } finally {
    for (const db of open) { try { db.close(); } catch { /* closed */ } }
    fs.rmSync(root, { recursive: true, force: true });
  }
  return { pass, fail };
}

module.exports = { run };
