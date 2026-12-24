'use strict';

// Run by unit.test.js in its own process with NODE_ENV=test, so loading the removals
// module opens the test database. Checks the words for how long a ban lasts and how
// much of it is left, at times a test can't wait for. Prints a JSON list of [label, passed].

const R = require('../arcade/removals');

const at = (h, m = 0) => new Date(2026, 11, 8, h, m, 0, 0).getTime();   // December 8, 2026, this server's time
const MIN = 60 * 1000;

console.log(JSON.stringify([
  ['5 minutes ends five minutes on', R.endsFor('5m', at(20)) === at(20, 5)],
  ['the rest of today ends at midnight', R.endsFor('today', at(20, 42)) === new Date(2026, 11, 9).getTime()],
  ['a ban with no end has no end', R.endsFor('open', at(20)) === null],
  ['52 minutes left', R.left(at(21), at(20, 8)) === 'for 52 more minutes'],
  ['part of a minute counts as a minute', R.left(at(21), at(20, 8) + 1) === 'for 52 more minutes' && R.left(at(21), at(20, 59, 0) + 30000) === 'for 1 more minute'],
  ['the last minute', R.left(at(21), at(20, 59)) === 'for 1 more minute'],
  ['the rest of today, from the morning', R.left(R.endsFor('today', at(9)), at(9)) === 'until midnight'],
  ['later the same day says the time', R.left(at(17), at(9)) === 'until 5:00 PM' && R.endsWords(at(17), at(9)) === 'Today at 5:00 PM'],
  ['the next day is tomorrow', R.left(new Date(2026, 11, 9, 10).getTime(), at(20)) === 'until tomorrow' && R.endsWords(new Date(2026, 11, 9, 10).getTime(), at(20)) === 'Tomorrow'],
  ['a week', R.left(R.endsFor('1w', at(20, 42)), at(20, 42)) === 'until December 15'],
  ['no end', R.left(null, at(20)) === 'until the admin ends it'],
  ['the admin\'s table reads the same times its own way', R.endsWords(at(21), at(20, 8)) === 'In 52 minutes' && R.endsWords(at(21), at(20, 59)) === 'In 1 minute' &&
    R.endsWords(R.endsFor('today', at(9)), at(9)) === 'At midnight' && R.endsWords(R.endsFor('1w', at(20)), at(20)) === 'December 15' && R.endsWords(null, at(20)) === 'When you end it'],
  ['how long ago a host removed someone', R.ago(at(20), at(20) + 20000) === 'a moment ago' && R.ago(at(20), at(20, 1)) === '1 minute ago' &&
    R.ago(at(20), at(20, 20)) === '20 minutes ago' && R.ago(at(19), at(20, 10)) === '1 hour ago' && R.ago(at(9), at(20)) === '11 hours ago'],
  ['the whole line, with why', R.banLine('1h', 'for being rude') === 'The admin banned you from every lobby for 1 hour, for being rude.' &&
    R.banLine('today', 'for being rude') === 'The admin banned you from every lobby until midnight, for being rude.' &&
    R.banLine('open', 'for being rude') === 'The admin banned you from every lobby for being rude, until the admin ends it.'],
  ['how long, in words', R.howLong('1h') === 'for 1 hour' && R.howLong('today') === 'for the rest of today' && R.howLong('open') === 'until the admin ends it' && R.howLong('open', true) === 'until you end it'],
  ['a ban that ran out keeps nobody out', (() => {
    const db = R.db.db;
    const dev = 'ab'.repeat(16);
    const id = Number(db.prepare("INSERT INTO lobby_bans (removal_id, asked_at, player_name, player_dev, state, length, decided_at, ends_at) VALUES (0, ?, 'T', ?, 'banned', '5m', ?, ?)")
      .run(Date.now() - 10 * MIN, dev, Date.now() - 10 * MIN, Date.now() - 5 * MIN).lastInsertRowid);
    const out = R.banFor({ profileId: null, dev }) === null;
    db.prepare('UPDATE lobby_bans SET ends_at = ? WHERE id = ?').run(Date.now() + MIN, id);
    const inn = !!R.banFor({ profileId: null, dev }) && R.banFor({ profileId: null, dev: 'cd'.repeat(16) }) === null && R.banFor({ profileId: null, dev: null }) === null;
    db.prepare('DELETE FROM lobby_bans WHERE id = ?').run(id);
    return out && inn;
  })()],
  ['a profile\'s ban is the profile\'s, and a guest\'s is the device\'s', (() => {
    const db = R.db.db;
    const dev = 'ef'.repeat(16);
    const mk = profile => Number(db.prepare("INSERT INTO lobby_bans (removal_id, asked_at, player_name, player_profile, player_dev) VALUES (0, ?, 'T', ?, ?)").run(Date.now(), profile, dev).lastInsertRowid);
    const a = mk('prof-one');
    const profileBan = !!R.banFor({ profileId: 'prof-one', dev: null }) && !!R.banFor({ profileId: 'prof-one', dev: '12'.repeat(16) }) &&
      R.banFor({ profileId: null, dev }) === null && R.banFor({ profileId: 'prof-two', dev }) === null;
    db.prepare('DELETE FROM lobby_bans WHERE id = ?').run(a);
    const b = mk(null);
    const guestBan = !!R.banFor({ profileId: null, dev }) && R.banFor({ profileId: 'prof-two', dev }) === null;
    db.prepare('DELETE FROM lobby_bans WHERE id = ?').run(b);
    return profileBan && guestBan;
  })()],
  ['a ban that\'s still running is never swept, however long ago it was asked for', (() => {
    const db = R.db.db;
    const DAY = 24 * 60 * MIN;
    const old = Date.now() - R.KEEP_MS - DAY;
    // Asked 91 days ago, answered yesterday with a week: still running.
    const id = Number(db.prepare("INSERT INTO lobby_bans (removal_id, asked_at, player_name, player_dev, state, length, decided_at, ends_at) VALUES (0, ?, 'T', ?, 'banned', '1w', ?, ?)")
      .run(old, '77'.repeat(16), Date.now() - DAY, Date.now() + 6 * DAY).lastInsertRowid);
    const there = () => !!db.prepare('SELECT id FROM lobby_bans WHERE id = ?').get(id);
    R.sweep();
    const running = there();
    // Over, but answered yesterday: kept 90 days from the answer.
    db.prepare('UPDATE lobby_bans SET ends_at = ? WHERE id = ?').run(Date.now() - MIN, id);
    R.sweep();
    const recent = there();
    db.prepare('UPDATE lobby_bans SET decided_at = ? WHERE id = ?').run(old, id);
    R.sweep();
    return running && recent && !there();
  })()],
  ['a request the admin never answers goes 90 days after its wait ended, with its removal', (() => {
    const db = R.db.db;
    const DAY = 24 * 60 * MIN;
    const mk = at => {
      const rid = Number(db.prepare("INSERT INTO removals (at, game, title, room, host_name, player_name, reason, note, picture, picture_type) VALUES (?, 'chess', 'Chess', 'ZZZZ', 'H', 'P', 'rude', 'n', ?, 'png')").run(at, Buffer.from('picture')).lastInsertRowid);
      const bid = Number(db.prepare("INSERT INTO lobby_bans (removal_id, asked_at, player_name, player_dev, host_name, lobby, reason) VALUES (?, ?, 'P', ?, 'H', 'Chess', 'rude')").run(rid, at, '55'.repeat(16)).lastInsertRowid);
      return { rid, bid };
    };
    const has = x => [!!db.prepare('SELECT id FROM removals WHERE id = ?').get(x.rid), !!db.prepare('SELECT id FROM lobby_bans WHERE id = ?').get(x.bid)];
    // 90 days and 12 hours old: its wait ended under 90 days ago, so it stays. 91 days and an hour: it goes.
    const young = mk(Date.now() - R.KEEP_MS - DAY / 2), old = mk(Date.now() - R.KEEP_MS - R.WAIT_MS - 60 * MIN);
    R.sweep();
    const kept = has(young), gone = has(old);
    db.prepare('DELETE FROM lobby_bans WHERE id = ?').run(young.bid);
    db.prepare('DELETE FROM removals WHERE id = ?').run(young.rid);
    return kept[0] && kept[1] && !gone[0] && !gone[1];
  })()],
  ['a removal that a waiting or running ban points at is never swept', (() => {
    const db = R.db.db;
    const old = Date.now() - R.KEEP_MS - 60000;
    const rid = Number(db.prepare("INSERT INTO removals (at, game, title, room, host_name, player_name, reason, note) VALUES (?, 'chess', 'Chess', 'ZZZZ', 'H', 'P', 'rude', 'n')").run(old).lastInsertRowid);
    const bid = Number(db.prepare("INSERT INTO lobby_bans (removal_id, asked_at, player_name, player_dev, host_name, lobby, reason) VALUES (?, ?, 'P', ?, 'H', 'Chess', 'rude')").run(rid, old, '99'.repeat(16)).lastInsertRowid);
    const has = () => !!db.prepare('SELECT id FROM removals WHERE id = ?').get(rid);
    R.sweep();
    const waiting = has() && !!db.prepare('SELECT id FROM lobby_bans WHERE id = ?').get(bid);
    db.prepare("UPDATE lobby_bans SET state = 'banned', length = 'open', decided_at = ? WHERE id = ?").run(old, bid);
    R.sweep();
    const open = has() && !!db.prepare('SELECT id FROM lobby_bans WHERE id = ?').get(bid);
    db.prepare('UPDATE lobby_bans SET ended_at = ?, early = 1 WHERE id = ?').run(old, bid);
    R.sweep();
    const over = !has() && !db.prepare('SELECT id FROM lobby_bans WHERE id = ?').get(bid);
    return waiting && open && over;
  })()]
]));
