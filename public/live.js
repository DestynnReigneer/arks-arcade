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

  async function elsewhere(game, code, enter, headers) {
    // The room's name in the address would take the game back by itself on the next reload. The page
    // can still step back to the address it was opened with (topbar.js), so that one is cleared too.
    forgetRoom();
    addEventListener('popstate', forgetRoom);
    if (!(await ArcadeBack.ask('This game was picked up somewhere else.', { yes: 'Play here', no: 'OK', settle: true }))) return;
    const seat = await mySeat(game, code, headers);
    if (seat) enter(seat);
    else if (window.ArcadeKit) ArcadeKit.toast('This game isn\'t available.');
  }

  return { retry, mySeat, wasMoved, elsewhere };
})();
