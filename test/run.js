'use strict';

// Test runner. Boots the real server on a spare port, runs every suite
// against it, shuts it down, and exits non-zero if anything failed — which is
// what makes it usable as a CI gate.
//
//   npm test

const path = require('node:path');
const { spawn } = require('node:child_process');
const net = require('node:net');

const fs = require('node:fs');

// Each run gets its own free ports unless TEST_PORT says otherwise, so two
// copies of the repo can run their tests at the same time without one suite
// quietly talking to the other's server (and sharing its rate limits).
let PORT = Number(process.env.TEST_PORT) || 0;

// Two runs in the same copy would share the test databases and fail for no real reason, so the second one says so and
// stops. A run that was cut off leaves its file behind, which counts for nothing once that program is gone.
const RUNNING = path.join(__dirname, '..', 'data', 'test-running.lock');
function onlyRun() {
  let other = 0;
  try { other = Number(fs.readFileSync(RUNNING, 'utf8')); } catch { /* nobody's running */ }
  let alive = false;
  if (other) { try { process.kill(other, 0); alive = true; } catch (e) { alive = e.code === 'EPERM'; } }
  if (alive) {
    console.error(`The tests are already running in this folder (program ${other}). Wait until they're done, then try again.\nIf no tests are running, delete data/test-running.lock.`);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(RUNNING), { recursive: true });
  // wx: if another run wrote its own a moment ago, this one stops too.
  try { fs.unlinkSync(RUNNING); } catch { /* there was none */ }
  try { fs.writeFileSync(RUNNING, String(process.pid), { flag: 'wx' }); } catch { console.error('Another test run just started in this folder.'); process.exit(1); }
  process.on('exit', () => { try { fs.unlinkSync(RUNNING); } catch { /* already gone */ } });
}
onlyRun();
let BASE = '';

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on('error', reject);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}
const ROOT = path.join(__dirname, '..');

// The suites that run right here in this process (the unit checks, the bot
// playing a whole Words with Family game, random Snake and Blocks games, free-play
// Shuffle Scuffle rounds) use Math.random. A seeded one makes every run roll
// the same dice, so a failure shows up every time instead of once in a while.
// TEST_SEED tries a different roll. The servers the suites talk to are
// separate processes and keep the real Math.random.
const SEED = Number(process.env.TEST_SEED) || 20261101;
Math.random = (() => {
  let a = SEED >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();

const SUITES = [
  ['unit', require('./unit.test.js')],
  ['api', require('./api.test.js')],
  ['sudoku', require('./sudoku.test.js')],
  ['scuffle', require('./scuffle.test.js')],
  ['crisscross', require('./crisscross.test.js')],
  ['chess', require('./chess.test.js')],
  ['spin-rooms', require('./spin-rooms.test.js')],
  ['clueless', require('./clueless.test.js')],
  ['tumbler', require('./tumbler.test.js')],
  ['continue', require('./continue.test.js')],
  ['my-settings', require('./my-settings.test.js')],
  ['eggs', require('./eggs.test.js')],
  ['trophies', require('./trophies.test.js')],
  ['cabinet', require('./cabinet.test.js')],
  ['housekeeping', require('./housekeeping.test.js')],
  ['backup', require('./backup.test.js')],
  ['boards', require('./boards.test.js')],
  ['tv', require('./tv.test.js')],
  ['tv-idle', require('./tv-idle.test.js')],
  ['tv-party', require('./tv-party.test.js')],
  ['party-lobby', require('./party-lobby.test.js')],
  ['removals', require('./removals.test.js')],
  ['lobby-chat', require('./lobby-chat.test.js')],
  ['points', require('./points.test.js')],
  ['bell-kit', require('./bell-kit.test.js')],
  ['discord-address', require('./discord-address.test.js')]
];

// A throwaway brand/ and media/ folder, so the tests can check what the
// arcade picks up from them and what it refuses to serve.
const os = require('node:os');
const MEDIA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'arcade-media-'));
const GIF = Buffer.from('R0lGODlhAQABAAAAACw=', 'base64');
for (const [file, body] of [
  ['brand/avatar.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>'],
  ['brand/notes.txt', 'not a logo'],
  ['media/clips/rickroll.gif', GIF],
  ['media/clips/bad name.gif', GIF],
  ['media/clips/readme.txt', 'not a clip'],
  ['media/images/cat.gif', GIF],
  ['media/sprites/dance-hero.gif', GIF]
]) {
  fs.mkdirSync(path.dirname(path.join(MEDIA_ROOT, file)), { recursive: true });
  fs.writeFileSync(path.join(MEDIA_ROOT, file), body);
}

function startServer(port, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: ROOT,
      env: {
        ...process.env,
        ...extraEnv,
        PORT: String(port),
        NODE_ENV: 'test',
        // Adult levels need an ARKS ID adult pass; without ARKS ID the suite uses this
        // test-only pass instead (arcade/adult-pin.js, never read outside NODE_ENV=test).
        TEST_ADULT_PASS: '246810',
        // Admin routes are deny-by-default, so the suite has to supply a
        // token to be able to prove they are locked *and* that they work.
        ADMIN_TOKEN: 'test-admin-token',
        // The recovery PIN on the admin page's PIN pad (arcade/admin-session.js).
        ADMIN_PIN: '135790',
        BRAND_DIR: path.join(MEDIA_ROOT, 'brand'),
        MEDIA_DIR: path.join(MEDIA_ROOT, 'media'),
        CLIP_SURPRISE: '0',
        // Sudoku turns away a finish faster than this per square; the real
        // rule (400) would make the tests wait half a minute per puzzle.
        SUDOKU_MIN_MS_PER_SQUARE: '20',
        // Lets the Shuffle Scuffle tests ask for 2-second rounds.
        SCUFFLE_TEST_SECONDS: '2',
        // Clueless turns away a finish faster than this per square.
        CLUELESS_MIN_MS_PER_SQUARE: '20',
        // Giving up a daily puzzle restarts the clock only before this much play (a minute for real).
        PUZZLE_FREE_RESTART_MS: '1500',
        // Tumbler Rumble refuses taps later than the run has really lasted;
        // this lets the suite send a whole run without playing it in real time.
        TUMBLER_SLACK_MS: '60000',
        // Rambler's once-a-minute housekeeping, slowed to once an hour, so the
        // check that /healthz no longer rolls a season over can't be beaten
        // to it by the timer.
        HOUSEKEEPING_MS: '3600000'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let out = '';
    const onData = chunk => {
      out += chunk.toString();
      if (out.includes('running at')) resolve(child);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', code => reject(new Error(`server exited early (${code})\n${out}`)));
    setTimeout(() => reject(new Error(`server did not start in time\n${out}`)), 30000);
  });
}

// Stops a server the hard way and waits until it's really gone, so the same port can be used again.
function stopServer(child) {
  return new Promise(resolve => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return resolve();
    child.once('exit', () => resolve());
    child.kill();
  });
}

// Poll rather than assume: the log line appears just before listen() resolves.
async function waitForHealth(base) {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${base}/healthz`);
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('server never became healthy');
}

// Wipe the test database before every run so results never depend on what a
// previous run left behind.
function resetTestDb() {
  const dir = path.join(ROOT, 'data');
  for (const f of ['test.db', 'test.db-journal', 'test.db-wal', 'test.db-shm',
    'test-arksid.db', 'test-arksid.db-journal', 'test-arksid.db-wal', 'test-arksid.db-shm',
    'test-limits.db', 'test-limits.db-journal', 'test-limits.db-wal', 'test-limits.db-shm',
    'test-seats.db', 'test-seats.db-journal', 'test-seats.db-wal', 'test-seats.db-shm',
    'test-away.db', 'test-away.db-journal', 'test-away.db-wal', 'test-away.db-shm',
    'test-bans.db', 'test-bans.db-journal', 'test-bans.db-wal', 'test-bans.db-shm',
    'test-token.db', 'test-token.db-journal', 'test-token.db-wal', 'test-token.db-shm',
    'test-tv.db', 'test-tv.db-journal', 'test-tv.db-wal', 'test-tv.db-shm',
    'test-renew.db', 'test-renew.db-journal', 'test-renew.db-wal', 'test-renew.db-shm',
    'test-hold.db', 'test-hold.db-journal', 'test-hold.db-wal', 'test-hold.db-shm',
    'test-jackpot.db', 'test-jackpot.db-journal', 'test-jackpot.db-wal', 'test-jackpot.db-shm',
    'test-first.db', 'test-first.db-journal', 'test-first.db-wal', 'test-first.db-shm',
    'test-rules.db', 'test-rules.db-journal', 'test-rules.db-wal', 'test-rules.db-shm',
    'test-ban-rooms.db', 'test-ban-rooms.db-journal', 'test-ban-rooms.db-wal', 'test-ban-rooms.db-shm']) {
    try { fs.unlinkSync(path.join(dir, f)); } catch { /* not there */ }
  }
}

(async () => {
  let server = null, server2 = null, server3 = null, fake = null;
  resetTestDb();
  let total = 0;
  let failed = 0;

  try {
    if (!PORT) PORT = await freePort();
    BASE = `http://localhost:${PORT}`;
    server = await startServer(PORT);
    await waitForHealth(BASE);

    for (const [name, suite] of SUITES) {
      console.log(`\n${'='.repeat(60)}\n  ${name}\n${'='.repeat(60)}`);
      const result = await suite.run({ base: BASE, root: ROOT });
      total += result.pass + result.fail;
      failed += result.fail;
    }
    // The arcade stopped in the middle of things (a new image, or a power cut) and started
    // again on the same database: the games it keeps come back as they were.
    console.log(`\n${'='.repeat(60)}\n  restart\n${'='.repeat(60)}`);
    const restartResult = await require('./restart.test.js').run({
      base: BASE, root: ROOT,
      // downMs: how long the arcade stays away before it comes back.
      // whileDown: something to do to the database while the arcade is stopped.
      restart: async ({ downMs = 0, whileDown } = {}) => {
        await stopServer(server);
        if (whileDown) await whileDown();
        if (downMs) await new Promise(r => setTimeout(r, downMs));
        server = await startServer(PORT);
        await waitForHealth(BASE);
      }
    });
    total += restartResult.pass + restartResult.fail;
    failed += restartResult.fail;
    // The same arcade signing in through ARKS ID: a second server with
    // ARKS_ID_URL set, talking to a pretend ARKS ID, on its own database.
    const { startFakeArksId } = require('./fake-arksid');
    const ID_PORT = process.env.TEST_PORT ? PORT + 1 : await freePort(), ID_BASE = `http://localhost:${ID_PORT}`;
    const secret = 'arcade-test-secret-'.padEnd(43, 's');
    fake = await startFakeArksId({ secret, arcadeBase: ID_BASE });
    // FEEDBACK_PICTURES_MAX_BYTES: a tiny cap, to try what happens when the
    // feedback pictures folder is full (only read when NODE_ENV is test).
    // TEST_PASS_CHECK_MS: using an adult pass asks ARKS ID about its sign-in when nobody has
    // for this long (three minutes outside the tests).
    server2 = await startServer(ID_PORT, { ARKS_ID_URL: fake.base, ARKS_ID_SECRET: secret, RAMBLER_DB: 'test-arksid.db', TEST_TV_TRIP: '0', FEEDBACK_PICTURES_MAX_BYTES: '1', REMOVAL_PICTURES_MAX_BYTES: String(15 * Buffer.from(require('./removals.test.js').PNG.split(',')[1], 'base64').length + 30), TEST_PASS_CHECK_MS: '1000' });
    await waitForHealth(ID_BASE);
    // A profile token only counts beside its own sign-in cookie, so these suites'
    // bare fetches send the cookie along the way a browser would (test/token-cookie.js).
    const tokenCookie = require('./token-cookie').install(ID_BASE);
    console.log(`\n${'='.repeat(60)}\n  arksid\n${'='.repeat(60)}`);
    const result = await require('./arksid.test.js').run({ base: ID_BASE, root: ROOT, fake, admin: 'test-admin-token' });
    total += result.pass + result.fail;
    failed += result.fail;
    // The arcade on a kids' TV with ARKS ID: pairing, the adult games opened from a phone, back to the family games.
    console.log(`\n${'='.repeat(60)}\n  tv-arksid\n${'='.repeat(60)}`);
    const tvResult = await require('./tv-arksid.test.js').run({ base: ID_BASE, root: ROOT, fake });
    total += tvResult.pass + tvResult.fail;
    failed += tvResult.fail;
    // The party and word games on a TV with ARKS ID: adults rooms, kids' phones.
    console.log(`
${'='.repeat(60)}
  tv-party-arksid
${'='.repeat(60)}`);
    const partyResult = await require('./tv-party-arksid.test.js').run({ base: ID_BASE, root: ROOT, fake });
    total += partyResult.pass + partyResult.fail;
    failed += partyResult.fail;
    tokenCookie.restore();
    // The check itself, with every token sent exactly as the test says. It gets a sign-in
    // service and an arcade of its own, so the limits the suites above used up (notes an
    // hour, tries at a pass, the admin's wrong tries) and what they left behind don't matter.
    await stopServer(server2); server2 = null;
    fake.close(); fake = null;
    console.log(`\n${'='.repeat(60)}\n  token-device\n${'='.repeat(60)}`);
    const TD_PORT = process.env.TEST_PORT ? PORT + 3 : await freePort(), TD_BASE = `http://localhost:${TD_PORT}`;
    fake = await startFakeArksId({ secret, arcadeBase: TD_BASE });
    server2 = await startServer(TD_PORT, { ARKS_ID_URL: fake.base, ARKS_ID_SECRET: secret, RAMBLER_DB: 'test-token.db' });
    await waitForHealth(TD_BASE);
    const deviceResult = await require('./token-device.test.js').run({ base: TD_BASE, fake, fetch, admin: 'test-admin-token' });
    total += deviceResult.pass + deviceResult.fail;
    failed += deviceResult.fail;
    // A seat in an adult game, and an account that becomes a teen's, on the same arcade.
    console.log(`\n${'='.repeat(60)}\n  seats-teen\n${'='.repeat(60)}`);
    const teenResult = await require('./seats-teen.test.js').run({ base: TD_BASE, fake, fetch });
    total += teenResult.pass + teenResult.fail;
    failed += teenResult.fail;
    // The bell in the top bar's menu, on the same arcade.
    console.log(`\n${'='.repeat(60)}\n  bell\n${'='.repeat(60)}`);
    const bellResult = await require('./bell.test.js').run({ base: TD_BASE, fake, fetch });
    total += bellResult.pass + bellResult.fail;
    failed += bellResult.fail;
    // Announcing a new game from the admin page, and who lost 1st place, on the same arcade.
    console.log(`\n${'='.repeat(60)}\n  announce\n${'='.repeat(60)}`);
    const announceResult = await require('./announce.test.js').run({ base: TD_BASE, offBase: BASE, fake, fetch, admin: 'test-admin-token' });
    total += announceResult.pass + announceResult.fail;
    failed += announceResult.fail;
    // A TV for adults or for kids, on a server with the TV's trip through ARKS ID on, as it is by itself (the suites
    // above have it off), and only a moment before a TV's adult lobbies close (arcade/tv-family.js).
    await stopServer(server2); server2 = null;
    fake.close(); fake = null;
    console.log(`\n${'='.repeat(60)}\n  tv-family\n${'='.repeat(60)}`);
    const TVF_PORT = process.env.TEST_PORT ? PORT + 6 : await freePort(), TVF_BASE = `http://localhost:${TVF_PORT}`;
    fake = await startFakeArksId({ secret, arcadeBase: TVF_BASE });
    const tvServer = async () => { server2 = await startServer(TVF_PORT, { ARKS_ID_URL: fake.base, ARKS_ID_SECRET: secret, RAMBLER_DB: 'test-tv.db', TEST_TV_LEAVE_MS: '2500' }); await waitForHealth(TVF_BASE); };
    await tvServer();
    const familyResult = await require('./tv-family.test.js').run({ base: TVF_BASE, fake, restart: async () => { await stopServer(server2); await tvServer(); } });
    total += familyResult.pass + familyResult.fail;
    failed += familyResult.fail;
    // Limits last as long as a server does, so the tests that use one up get a
    // server of their own, on its own database.
    console.log(`\n${'='.repeat(60)}\n  limits\n${'='.repeat(60)}`);
    const LIMITS_PORT = process.env.TEST_PORT ? PORT + 2 : await freePort(), LIMITS_BASE = `http://localhost:${LIMITS_PORT}`;
    server3 = await startServer(LIMITS_PORT, { RAMBLER_DB: 'test-limits.db' });
    await waitForHealth(LIMITS_BASE);
    const limitsResult = await require('./limits.test.js').run({ base: LIMITS_BASE });
    total += limitsResult.pass + limitsResult.fail;
    failed += limitsResult.fail;
    // Seats that follow the person make and join a lot of rooms, so they get a server of their own too.
    console.log(`\n${'='.repeat(60)}\n  seats\n${'='.repeat(60)}`);
    await stopServer(server3); server3 = null;
    const SEATS_PORT = process.env.TEST_PORT ? PORT + 4 : await freePort(), SEATS_BASE = `http://localhost:${SEATS_PORT}`;
    server3 = await startServer(SEATS_PORT, { RAMBLER_DB: 'test-seats.db' });
    await waitForHealth(SEATS_BASE);
    const seatsResult = await require('./seats.test.js').run({ base: SEATS_BASE });
    total += seatsResult.pass + seatsResult.fail;
    failed += seatsResult.fail;

    // Back in the middle of a game, in every game that keeps the seat, on an arcade of its own as well.
    console.log(`\n${'='.repeat(60)}\n  away\n${'='.repeat(60)}`);
    await stopServer(server3); server3 = null;
    const AWAY_PORT = process.env.TEST_PORT ? PORT + 5 : await freePort(), AWAY_BASE = `http://localhost:${AWAY_PORT}`;
    server3 = await startServer(AWAY_PORT, { RAMBLER_DB: 'test-away.db' });
    await waitForHealth(AWAY_BASE);
    const awayResult = await require('./away.test.js').run({ base: AWAY_BASE });
    total += awayResult.pass + awayResult.fail;
    failed += awayResult.fail;

    // Bans sit people down in a lobby of every game many times over, so they get an arcade of their own too.
    console.log(`\n${'='.repeat(60)}\n  bans\n${'='.repeat(60)}`);
    await stopServer(server3);
    const BANS_PORT = process.env.TEST_PORT ? PORT + 3 : await freePort();
    server3 = await startServer(BANS_PORT, { RAMBLER_DB: 'test-bans.db' });
    await waitForHealth(`http://localhost:${BANS_PORT}`);
    const bansResult = await require('./bans.test.js').run({ base: `http://localhost:${BANS_PORT}` });
    total += bansResult.pass + bansResult.fail;
    failed += bansResult.fail;
  } catch (e) {
    console.error('\nRUNNER FAILED:', e.message);
    failed++;
  } finally {
    if (server) server.kill();
    if (server2) server2.kill();
    if (server3) server3.kill();
    if (fake) fake.close();
  }

  console.log(`\n${'='.repeat(60)}`);
  console.log(`  ${total - failed}/${total} checks passed`);
  console.log(`  (dice seed ${SEED}; set TEST_SEED to roll differently)`);
  console.log(`${'='.repeat(60)}\n`);
  process.exit(failed ? 1 : 0);
})();
