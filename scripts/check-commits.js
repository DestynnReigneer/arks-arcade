#!/usr/bin/env node
'use strict';

// Fails a pull request when one of its commits carries a real email address, as its author or
// committer or anywhere in its message. Once a commit is on GitHub, an address in it is there
// for good, so this is a second look after the checks on the computer the commit came from.
// It's there for accidents: a pull request runs its own copy, so it can't stop someone who means to.
//
//   node scripts/check-commits.js <base commit> <head commit>
//
// It says which commit and where, and never prints the address, not even when something goes
// wrong. It needs only Node and git.

const { execFileSync } = require('node:child_process');

// Addresses that belong to nobody: GitHub's own no-reply ones, the ones tools sign with, and git@github.com,
// which is how a repo's address starts.
const FINE = /^([^@\s]+@users\.noreply\.github\.com|noreply@(github|anthropic)\.com|(support|git)@github\.com|[^@\s]+@([a-z0-9-]+\.)*example(\.(com|org|net))?)$/i;
const EMAIL = /[A-Z0-9._%+\-[\]]+@[A-Z0-9-]+(\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;
const VERSION = /@v?\d+\.\d/;      // a package and its version, not a person
const COMMIT = /^[0-9a-f]{40}$/;
const FIELDS = 6;                  // for each commit: its id, the author's name and address, the committer's, the message

const hasReal = text => (String(text || '').match(EMAIL) || []).some(a => !FINE.test(a) && !VERSION.test(a));

// -> what's wrong with one commit, in words
function wrongWith({ author, authorName, committer, committerName, message }) {
  const wrong = [];
  if (!FINE.test(author) || hasReal(authorName)) wrong.push('its author');
  if (!FINE.test(committer) || hasReal(committerName)) wrong.push('its committer');
  if (hasReal(message)) wrong.push('its message');
  return wrong;
}

// What git printed -> the commits. A commit can hold any character but NUL, so that's what's between the fields.
function commitsIn(out) {
  const parts = out.split('\0');
  if (parts.at(-1) === '') parts.pop();
  if (parts.length % FIELDS) throw new Error('unexpected');
  const commits = [];
  for (let i = 0; i < parts.length; i += FIELDS) {
    const [id, authorName, author, committerName, committer, message] = parts.slice(i, i + FIELDS);
    if (!COMMIT.test(id)) throw new Error('unexpected');
    commits.push({ id, authorName, author, committerName, committer, message });
  }
  return commits;
}

function main([base, head], { git = args => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }), log = console.log } = {}) {
  if (![base, head].every(c => COMMIT.test(c || ''))) { log('Say which commits: check-commits.js <base> <head>, both in full.'); return 1; }
  let commits;
  try { commits = commitsIn(git(['log', '-z', '--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B', `${base}..${head}`])); } catch {
    log("The commits couldn't be read, so they weren't checked.");      // (the error itself could hold an address)
    return 1;
  }
  let bad = 0;
  for (const c of commits) {
    const wrong = wrongWith(c);
    if (wrong.length) { bad++; log(`${c.id.slice(0, 7)} has an email address that isn't a no-reply one: ${wrong.join(' and ')}.`); }
  }
  if (bad) log('Use the no-reply address from github.com/settings/emails (git config user.email), then make the commit again.');
  else log(`${commits.length} commit${commits.length === 1 ? '' : 's'} checked: no real email addresses.`);
  return bad ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
