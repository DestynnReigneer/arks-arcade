'use strict';

// Hands the Discord address in .env (DISCORD_WEBHOOK_URL) to the sign-in service when the
// arcade starts. Feedback goes to the sign-in service's inbox, so that's what posts about it,
// and with this address it does that in the arcade's own Discord channel. A blank one goes
// too, so the service knows when it's gone. Theme requests, trivia requests and recovery
// warnings are still posted by the arcade itself (server.js), with the same address.
//
// - The arcade never waits for this, and nothing here ever throws.
// - No answer, or anything else that isn't a yes: it tries again, a little later each time.
//   An older sign-in service answers 404, which is the same: one day it's updated.
// - The service only takes addresses the way Discord makes them, so one that's turned down
//   gets a line in the log, without the address.

const FIRST_MS = 60 * 1000;
const LAST_MS = 60 * 60 * 1000;

// call: async (method, path, body) -> { status }, as in arcade/arksid.js. Throws when the service can't be reached.
function createDiscordAddress({ call, url = process.env.DISCORD_WEBHOOK_URL, log = msg => console.warn(msg), firstMs = FIRST_MS, lastMs = LAST_MS }) {
  const webhook = String(url || '').trim();
  let timer = null, wait = firstMs, stopped = false;

  // -> true when there's nothing left to do
  async function send() {
    let status = 0;
    try { ({ status } = await call('PUT', '/discord/channel', { webhook })); } catch { /* not there right now */ }
    if (status === 400) log("The sign-in service didn't take the address in DISCORD_WEBHOOK_URL, because Discord doesn't make addresses like that. Copy it again in Discord (the channel's settings, Integrations, Webhooks, Copy Webhook URL), put it in .env and start the arcade again. Until then, feedback shows up in the sign-in service's own channel.");
    return status === 200 || status === 400;
  }
  async function run() {
    if (await send() || stopped) return;
    timer = setTimeout(run, wait);
    timer.unref();
    wait = Math.min(wait * 2, lastMs);
  }
  return { start: () => { run(); }, stop: () => { stopped = true; clearTimeout(timer); } };
}

module.exports = { createDiscordAddress };
