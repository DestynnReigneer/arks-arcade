#!/usr/bin/env node
'use strict';

// Fails a pull request when one of its commits carries a real email address, as its author or
// committer or anywhere in its message. Once a commit is on GitHub, an address in it is there
// for good, so this is a second look after the checks on the computer the commit came from.
//
//   node scripts/check-commits.js <base commit> <head commit>
//
// It says which commit and where, and never prints the address. It needs only Node and git.

const { execFileSync } = require('node:child_process');

// Addresses that belong to nobody: GitHub's own no-reply ones, and the ones tools sign with.
const FINE = /^([^@\s]+@users\.noreply\.github\.com|noreply@(github|anthropic)\.com|support@github\.com|[^@\s]+@([a-z0-9-]+\.)*example(\.(com|org|net))?)$/i;
const EMAIL = /[A-Z0-9._%+\-[\]]+@[A-Z0-9-]+(\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;

// -> what's wrong with one commit, in words
function wrongWith({ author, committer, message }) {
  const wrong = [];
  if (!FINE.test(author)) wrong.push('its author');
  if (!FINE.test(committer)) wrong.push('its committer');
  if ((message.match(EMAIL) || []).some(a => !FINE.test(a))) wrong.push('its message');
  return wrong;
}

function main([base, head]) {
  if (![base, head].every(c => /^[0-9a-f]{40}$/.test(c || ''))) { console.error('Say which commits: check-commits.js <base> <head>, both in full.'); return 1; }
  const out = execFileSync('git', ['log', '--format=%H%x00%ae%x00%ce%x00%B%x01', `${base}..${head}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const commits = out.split('\x01').map(c => c.trim()).filter(Boolean).map(c => { const [id, author, committer, message] = c.split('\0'); return { id, author, committer, message: message || '' }; });
  let bad = 0;
  for (const c of commits) {
    const wrong = wrongWith(c);
    if (wrong.length) { bad++; console.error(`${c.id.slice(0, 7)} has an email address that isn't a no-reply one: ${wrong.join(' and ')}.`); }
  }
  if (!bad) console.log(`${commits.length} commit${commits.length === 1 ? '' : 's'} checked: no real email addresses.`);
  return bad ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { wrongWith };
