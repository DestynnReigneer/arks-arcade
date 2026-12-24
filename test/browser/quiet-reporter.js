'use strict';

// Pages that never went quiet (openPage in helpers.js): prints which ones and what they were still waiting for, and
// fails the run when there are more than a few. One or two in a run is Chromium losing track of a request on a slow
// machine. More than that means a page really is asking for something that never answers.
const A_FEW = 3;

module.exports = class QuietReporter {
  constructor() { this.loud = []; }
  printsToStdio() { return false; }
  onTestEnd(test, result) {
    const all = result.annotations || test.annotations;
    for (const a of all) if (a.type === 'never quiet') this.loud.push(`${test.location.file.split(/[\\/]/).pop()}: ${a.description}`);
  }
  onEnd() {
    if (!this.loud.length) return undefined;
    console.log(`\n  ${this.loud.length} page(s) never went quiet:\n    ${this.loud.join('\n    ')}`);
    if (this.loud.length <= A_FEW) return undefined;
    console.log(`  That's more than ${A_FEW}, so the run fails (test/browser/quiet-reporter.js).`);
    return { status: 'failed' };
  }
};
