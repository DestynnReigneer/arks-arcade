'use strict';

// Hands the Discord address in this app's .env (DISCORD_WEBHOOK_URL) to the sign-in service
// when the app starts. Feedback goes to the sign-in service's inbox, so that's what posts
// about it, and with this address it does that in the app's own Discord channel. A blank one
// goes too, so the service knows when it's gone.
//
// - The app never waits for this, and nothing here ever throws.
// - No answer, or anything else that isn't a yes: it tries again, a little later each time.
//   An older sign-in service answers 404, which is the same: one day it's updated.
// - The service only takes addresses the way Discord makes them, so one that's turned down
//   gets a line in the log, without the address.

const FIRST_MS = 60 * 1000;
const LAST_MS = 60 * 60 * 1000;
const upper = s => s[0].toUpperCase() + s.slice(1);

// call: async (method, path, body) -> { status }, the app's own way to ask the service. Throws when it can't be reached.
// app and service are what the line in the log calls them: "the arcade", "the sign-in service".
function createDiscordAddress({ call, app, service = 'the sign-in service', url = process.env.DISCORD_WEBHOOK_URL, log = msg => console.warn(msg), firstMs = FIRST_MS, lastMs = LAST_MS }) {
  const webhook = String(url || '').trim();
  let timer = null, wait = firstMs, stopped = false;

  // -> true when there's nothing left to do
  async function send() {
    let status = 0;
    try { ({ status } = await call('PUT', '/discord/channel', { webhook })); } catch { /* not there right now */ }
    if (status === 400) log(`${upper(service)} didn't take the address in DISCORD_WEBHOOK_URL, because Discord doesn't make addresses like that. Copy it again in Discord (the channel's settings, Integrations, Webhooks, Copy Webhook URL), put it in .env and start ${app} again. Until then, feedback from ${app} shows up in ${service}'s own channel.`);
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
