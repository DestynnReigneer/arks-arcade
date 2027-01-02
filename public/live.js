'use strict';

// Live updates that come back by themselves.
//
// A room's page listens to the arcade with an EventSource. When the connection
// drops, the browser tries again on its own. But when it's answered with an
// error page instead (what a proxy in front of the arcade sends while the
// arcade restarts), the browser gives up for good, and the page would sit on
// a game that never moves again. ArcadeLive.retry starts the live updates
// again in that case, every couple of seconds, until the arcade is back.
//
// A page uses it where its live updates report an error, after checking the
// game isn't simply gone:
//
//   es.onerror = () => stillThere().then(yes => {
//     if (!yes) leave(); else ArcadeLive.retry(es, () => S.es === es, connect);
//   });
//
// A seat also follows the person signed in (arcade/seats.js on the server), so this has
// what every one of those pages does about it:
//
//   await ArcadeLive.mySeat(game, code)   this person's own seat in that game, moved to this
//                    device: { code, playerId, token }, or null when they have none there.
//   await ArcadeLive.wasMoved(response)   is this answer (a 403) about a seat that's on
//                    another device now?
//   ArcadeLive.elsewhere(game, code, enter)   says so, and offers the game back. The page
//                    has left the room by then; enter(seat) is how it goes in again.
//
// And when someone is away from a game that's going (arcade/away.js):
//
//   ArcadeLive.older(shown, got)   an answer that came after newer news: every game that shows both checks this first.
//   ArcadeLive.movedLine(event)   why a seat is gone, for the `moved` event: the host turned the lobby adult, or the
//                    adult games closed on the TV it was on.
//   ArcadeLive.saved()   says where the game they just left with Back can be found.
//   ArcadeLive.hostNews(code, { name, you, lost })   says who the host is now, when that changed.
//   ArcadeLive.away()    the small Away beside a player's name.
//   ArcadeLive.waitFor(name, { keeps, tv })   the line when the game waits for someone who's away and nobody else can go on.
//   ArcadeLive.skipped(snap)   says that this player's turn was skipped while their device was asleep.

window.ArcadeLive = (() => {
  const GAVE_UP = 2;   // EventSource.CLOSED. 0 means the browser is already trying again by itself.

  // es: the EventSource that just reported an error.
  // current(): is it still the one the page is using (the page may have left the room since)?
  // again(): open a new one.
  function retry(es, current, again, ms = 2000) {
    if (!es || es.readyState !== GAVE_UP) return;
    setTimeout(() => { if (current()) again(); }, ms);
  }

  // headers: anything else the game sends when it joins.
  async function mySeat(game, code, headers = {}) {
    if (typeof ArcadeProfile === 'undefined') return null;
    // (The page knows who's here once its quick stop at the sign-in service is over.)
    try { await ArcadeProfile.arksId().ready; } catch { /* nobody then */ }
    const token = ArcadeProfile.token();
    if (!token) return null;
    try {
      const res = await fetch(`/api/${game}/rooms/${encodeURIComponent(code)}/seat`, {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': token, ...headers }, body: '{}'
      });
      return res.ok ? await res.json() : null;
    } catch { return null; }
  }

  async function wasMoved(res) {
    if (!res || res.status !== 403) return false;
    try { return (await res.clone().json()).moved === true; } catch { return false; }
  }

  function forgetRoom() {
    try {
      const url = new URL(location.href);
      if (!url.searchParams.has('join') && !url.searchParams.has('room')) return;
      url.searchParams.delete('join');
      url.searchParams.delete('room');
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    } catch { /* it stays */ }
  }

  // What's still open over a game this page isn't in anymore: a question (answered with its no), or the QR code.
  function closeCards() {
    for (const card of document.querySelectorAll('.ab-confirm, .qr-big')) card.click();
    for (let i = 0; i < 3 && window.ArcadeRemoval && ArcadeRemoval.closeTop && ArcadeRemoval.closeTop(); i++) { /* the host's card about a player */ }
  }
  // (ArcadeKit is a const of its own script, not a property of window.)
  const say = (text, ms) => { if (typeof ArcadeKit !== 'undefined') ArcadeKit.toast(text, ms); };
  // Two of these can be due at once (someone wakes up to a skipped turn and a new host): one after the other.
  let freeAt = 0;
  function news(text, ms) {
    const wait = Math.max(0, freeAt - Date.now());
    freeAt = Date.now() + wait + ms;
    if (wait) setTimeout(() => say(text, ms), wait); else say(text, ms);
  }
  const saved = () => say('Your game is saved. Find it in Continue on the arcade\'s home page.', 4000);
  let hostOf = '', hostIs = '';
  function hostNews(code, { name, you, lost = false }) {
    const now = you ? '*' : name, was = hostOf === code ? hostIs : '';
    hostOf = code;
    hostIs = now;
    if (was === now || !(was || lost)) return;
    news(you ? 'You\'re the host now.' : `${name} is the host now.`, 4000);
  }
  // (The arcade counts the skipped turns until it has told this device, and can say the same number twice.)
  let told = 0;
  function skipped(snap) {
    const n = snap.skipped || 0;
    if (n && n !== told) news('You were away, so your turn was skipped.', 5000);
    told = n;
  }
  // keeps: this player's own seat waits for them when they leave. tv: it's for everyone in the room.
  const waitFor = (name, { keeps = false, tv = false } = {}) => (tv ? `${name} is away. The game goes on once they're back.`
    : keeps ? `${name} is away. You can wait for them, or leave and come back to this game from Continue.`
      : `${name} is away. You can wait for them, or leave.`);
  function away() {
    const tag = document.createElement('span');
    tag.className = 'away-tag';
    tag.textContent = 'Away';
    tag.style.cssText = 'display:inline-block;margin-left:6px;padding:1px 6px;border-radius:999px;font-size:max(10px,.72em);line-height:1.5;font-weight:700;letter-spacing:0;background:#3a2f5e;color:#fff;vertical-align:middle';
    return tag;
  }

  // Why this seat is gone: the host turned the lobby adult, or the adult games closed on the TV it's on.
  function movedLine(e) {
    let why = '';
    try { why = JSON.parse(e.data).why; } catch { /* the usual one */ }
    return why === 'tv' ? 'The adult games on this TV just closed, so it left that game.' : 'The host switched the game mode to adult, you have been removed.';
  }

  async function elsewhere(game, code, enter, headers) {
    closeCards();
    // The room's name in the address would take the game back by itself on the next reload. The page
    // can still step back to the address it was opened with (topbar.js), so that one is cleared too. (arcade:step
    // comes first: right after it, the question below adds a step of its own, and the older address is out of reach.)
    forgetRoom();
    addEventListener('popstate', forgetRoom);
    addEventListener('arcade:step', forgetRoom);
    if (!(await ArcadeBack.ask('This game was picked up somewhere else.', { yes: 'Play here', no: 'OK', settle: true }))) return;
    const seat = await mySeat(game, code, headers);
    if (seat) enter(seat);
    else say('This game isn\'t available.');
  }

  // Is this picture of a game older than the one on the page? (arcade/news-order.js has why, and how they're numbered.)
  const older = (shown, got) => !!(shown && shown.made && got && got.made) && got.made.run === shown.made.run && got.made.n < shown.made.n;

  return { movedLine, retry, older, mySeat, wasMoved, elsewhere, closeCards, saved, hostNews, away, skipped, waitFor };
})();
