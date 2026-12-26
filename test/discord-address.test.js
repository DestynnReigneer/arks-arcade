'use strict';

// The arcade hands its own Discord address to the sign-in service when it starts
// (kit/discord-address.js), and nothing ever waits for it or breaks on it.

const { createDiscordAddress } = require('../kit/discord-address');

const ADDRESS = 'https://discord.com/api/webhooks/123456789012345678/' + 'T'.repeat(68);
const wait = ms => new Promise(r => setTimeout(r, ms));

// answers: what the service says, one after the other: a status, or 'away'.
function setUp(url, answers) {
  const calls = [], logs = [];
  const a = createDiscordAddress({ url, app: 'the arcade', firstMs: 5, lastMs: 10, log: m => logs.push(m), call: async (method, path, body) => {
    calls.push([method, path, body]);
    const say = answers.length > 1 ? answers.shift() : answers[0];
    if (say === 'away') throw new Error('away');
    return { status: say, data: {} };
  } });
  return { a, calls, logs };
}

async function run() {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };

  console.log('\n-- the arcade\'s own Discord address --');
  for (const [given, sent, what] of [[` ${ADDRESS}\n`, ADDRESS, 'an address goes once, with nothing around it'], ['', '', 'a blank one goes too']]) {
    const { a, calls, logs } = setUp(given, [200]);
    ok(what + ', and there\'s nothing to wait for', a.start() === undefined);
    await wait(40);
    ok('…and that\'s all', JSON.stringify(calls) === JSON.stringify([['PUT', '/discord/channel', { webhook: sent }]]) && !logs.length, String(calls.length));
  }
  {
    const { a, calls, logs } = setUp(ADDRESS, ['away', 404, 503, 429, 200]);
    a.start();
    await wait(150);
    ok('away, older or busy: it tries again without a word until it\'s taken', calls.length === 5 && !logs.length, String(calls.length));
  }
  {
    const { a, calls } = setUp(ADDRESS, [404]);
    a.start();
    await wait(12);
    a.stop();
    const n = calls.length;
    await wait(40);
    ok('stopped is stopped', calls.length === n);
  }
  {
    const { a, calls, logs } = setUp('https://discord.com/api/webhooks/123/abc_SECRET', [400]);
    a.start();
    await wait(40);
    ok('turned down: one line in the log and no more tries', calls.length === 1 && logs.length === 1 && /DISCORD_WEBHOOK_URL/.test(logs[0]));
    ok('…without the address', !/SECRET|webhooks\/|123/.test(logs[0]));
  }

  console.log(`\n  ${pass} passed, ${fail} failed`);
  return { pass, fail };
}

module.exports = { run };
