'use strict';

// Limits last as long as a server does, so the tests that use one up run on a
// server of their own, after everything else. A limit used up here can't make
// a test somewhere else wait.
//
// Every lobby limits how often one address can try to join, so nobody can
// hammer a game's join route.

const path = require('node:path');

async function run({ base }) {
  let pass = 0, fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };
  async function api(p, method = 'GET', body, headers = {}) {
    const res = await fetch(base + p, {
      method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  }

  console.log('\n-- limits: a wrong admin password on a removal\'s chat log counts --');
  {
    const host = (await api('/api/chess/rooms', 'POST', { name: 'Host', color: 'white' })).data;
    const sat = (await api(`/api/chess/rooms/${host.code}/join`, 'POST', { name: 'Sam' })).data;
    const gone = (await api('/api/removals', 'POST', { game: 'chess', code: host.code, playerId: host.playerId, token: host.token, seat: sat.playerId, reason: 'rude', note: 'test' })).data;
    ok('there\'s a removal to try it on', gone.id > 0, JSON.stringify(gone));
    const right = { 'X-Admin-Token': 'test-admin-token' }, wrong = { 'X-Admin-Token': 'not-the-password' };
    ok('the right password opens the chat log', (await api(`/api/removals/${gone.id}/chat`, 'GET', undefined, right)).status === 200);
    const tries = [];
    for (let k = 0; k < 12; k++) tries.push((await api(`/api/removals/${gone.id}/${k % 2 ? 'picture' : 'chat'}`, 'GET', undefined, wrong)).status);
    ok('a wrong one opens nothing', tries.every(s => s === 404), tries.join());
    const after = await api('/api/removals/admin/log', 'GET', undefined, right);
    ok('…and after ten of them the address has to wait, even with the right one', after.status === 429, `${after.status} ${JSON.stringify(after.data).slice(0, 100)}`);
    ok('…on the chat log too', (await api(`/api/removals/${gone.id}/chat`, 'GET', undefined, right)).status === 404);
  }

  console.log('\n-- limits: joining over and over --');
  for (const [name, game] of [['Rambler', 'rambler'], ['Know-It-All', 'trivia'], ['Uh-Oh: Part Deux', 'partdeux'], ['Dare Devil', 'daredevil']]) {
    const tries = [];
    for (let k = 0; k < 70; k++) tries.push((await api(`/api/${game}/rooms/ZZZZ/join`, 'POST', { name: 'Guest' })).status);
    const stopped = tries.indexOf(429);
    ok(`${name}: after enough tries at joining, the address has to wait`,
      stopped > 0 && stopped <= 60 && tries.slice(stopped).every(s => s === 429), `first wait at try ${stopped + 1}, answers ${[...new Set(tries)].join()}`);
  }

  // Shuffle Scuffle lets the tests join more often (scuffle/routes.js), so its real limit is tried on its routes alone, in a
  // process that isn't a test. (Not on the whole arcade: outside the tests that reads .env, and nothing real belongs here.)
  {
    const { execFileSync } = require('node:child_process');
    const tries = mode => JSON.parse(execFileSync(process.execPath, ['-e', `
      const app = require('express')();
      app.use(require('express').json());
      app.use('/', require('./scuffle/routes'));
      app.use((err, req, res, next) => res.status(err.status || 500).json({}));
      const server = app.listen(0, '127.0.0.1', async () => {
        const seen = [];
        for (let k = 0; k < 60; k++) seen.push((await fetch('http://127.0.0.1:' + server.address().port + '/rooms/ZZZZ/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"Guest"}' })).status);
        console.log(JSON.stringify(seen));
        process.exit(0);
      });`], { cwd: path.join(__dirname, '..'), env: { ...process.env, NODE_ENV: mode, RAMBLER_DB: 'test-limits.db' }, encoding: 'utf8' }).trim().split('\n').pop());
    const real = tries('production');
    ok('Shuffle Scuffle: after 40 tries at joining in ten minutes, the address has to wait', real.indexOf(429) === 40 && real.slice(40).every(s => s === 429), `first wait at try ${real.indexOf(429) + 1}, answers ${[...new Set(real)].join()}`);
    ok('…and only the tests get more', !tries('test').includes(429));
  }

  console.log(`\n  ${pass} passed, ${fail} failed`);
  return { pass, fail };
}

module.exports = { run };
