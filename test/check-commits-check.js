'use strict';

// scripts/check-commits.js, with made-up commits in place of git: which ones it stops, and that it never says
// an address. Used by unit.test.js. -> [label, passed][]

const { main } = require('../scripts/check-commits');

const ID = n => String(n).repeat(40);
const OK = 'someone@users.noreply.github.com';
const REAL = ['made.up', 'mail-place.net'].join('@');      // (made up)

function check(...commits) {
  const said = [];
  const out = commits.map((c, i) => [ID(i + 1), c.authorName || 'Someone', c.author || OK, c.committerName || 'GitHub', c.committer || 'noreply@github.com', (c.message || 'Fixed it') + '\n'].join('\0') + '\0').join('');
  const code = main([ID('a'), ID('b')], { git: () => out, log: m => said.push(m) });
  return { code, said: said.join('\n') };
}
const quiet = r => !/made|mail-place|@/.test(r.said);
const stops = (c, where) => { const r = check({}, c); return r.code === 1 && quiet(r) && r.said.startsWith('2222222 ') && r.said.includes(where); };
const passes = message => check({ message }).code === 0;

module.exports = [
  ['clean commits pass', check({}, {}).code === 0 && /^2 commits checked/.test(check({}, {}).said)],
  ['no commits at all pass', check().code === 0],
  ['an address of the author, the committer or in the message stops it', stops({ author: REAL }, 'its author') && stops({ committer: REAL }, 'its committer') && stops({ message: `Thanks to ${REAL}` }, 'its message')],
  ['…and so does one used as a name', stops({ authorName: REAL }, 'its author') && stops({ committerName: REAL }, 'its committer')],
  ['control characters in a message change nothing', stops({ message: `One\x01${REAL}\x01two` }, 'its message')],
  ['Dependabot\'s own sign-off passes', passes('Bump it\n\nSigned-off-by: dependabot[bot] <support@github.com>')],
  ['when git breaks, its own words stay out of the log', (() => {
    const said = [], code = main([ID('a'), ID('b')], { git: () => { throw Object.assign(new Error(REAL), { stdout: REAL }); }, log: m => said.push(m) });
    return code === 1 && said.length === 1 && !said[0].includes('@');
  })()],
  ['anything git shouldn\'t say isn\'t checked, and isn\'t said', (() => {
    const said = [], code = main([ID('a'), ID('b')], { git: () => `${REAL}\0a\0b\0c\0d\0e\0`, log: m => said.push(m) });
    return code === 1 && !said.join().includes('made');
  })()],
  ['half a commit id is turned down', main(['abc', ID('b')], { git: () => '', log: () => {} }) === 1]
];
