'use strict';

// The bell in the top bar's menu, on every page: a person's notifications, new and old. The bell itself is the
// shared one (bell.js, inside waffle.js's menu). This is what the arcade adds to it: signing in, this device's
// notifications switch, the game on the screen, and leaving a game to open one.
//
//   ArcadeBell.start(waffle, { tv })     topbar.js and hub.js, once each page's menu is made
//   ArcadeBell.showing(tags, path)       a game says what's on the screen: the tags its notifications go out
//                                        with, and the address they open. They don't light the dot meanwhile,
//                                        and opening one just closes the menu. showing() with nothing: no game
window.ArcadeBell = (() => {
  let bell = null, tags = [], path = '';

  // Notifications on this device (push-optin.js, which most pages only load for the profile card).
  let loading = null, now = null;
  const push = () => (window.ArcadePush ? Promise.resolve(window.ArcadePush) : loading || (loading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'push-optin.js';
    s.onload = () => resolve(window.ArcadePush);
    s.onerror = () => { loading = null; reject(new Error('push-optin.js')); };
    document.head.appendChild(s);
  })));
  const HELP = {
    tip: 'iPhones and iPads only get notifications from apps on the Home Screen. Tap Share, then Add to Home Screen, and open the Arcade from its new icon.',
    blocked: 'Chrome is blocking notifications. Tap the icon left of the address, then Permissions, then Notifications, and choose Allow.'
  };
  const notify = {
    async state() {
      now = await (await push()).status();
      return now.state === 'tip' ? 'blocked' : now.state;
    },
    async turnOn() {
      try { await (await push()).turnOn(now.wanted); } catch (e) { throw e && e.blocked ? new Error(HELP.blocked) : e; }
      // The first time on this device, the profile card has one more step to show.
      if (typeof ArcadeProfile !== 'undefined') ArcadeProfile.notifyTurnedOn();
    },
    get help() { return HELP[now && now.state] || ''; }
  };

  async function go(url) {
    const to = new URL(url);
    if (path && to.pathname + to.search === path) return;
    if (window.ArcadeBack && !(await ArcadeBack.leave())) return;
    // (Another part of the page that's already open, like the admin page's bans: the address alone wouldn't load what's new.)
    const here = to.pathname === location.pathname && to.search === location.search && to.hash;
    location.assign(url);
    if (here) location.reload();
  }

  function start(waffle, { tv = false } = {}) {
    bell = ArksBell.attach(waffle, {
      tv, notify, go, looking: () => tags,
      signIn: { label: 'Sign in with ARKS ID', run: () => { location.href = '/auth/signin?return=' + encodeURIComponent(location.pathname + location.search + location.hash); } },
      // A game waits behind the list, the way it does behind the Points chart.
      covering: on => {
        try { if (typeof Tutorial !== 'undefined') Tutorial.cover(on); } catch { /* the list still works */ }
        window.dispatchEvent(new CustomEvent('arcade:list', { detail: { open: on } }));
      }
    });
  }

  function showing(list = [], at = '') {
    const changed = String(list) !== String(tags);
    tags = list; path = at;
    if (changed && tags.length && bell && bell.fresh) bell.check();
  }

  return { start, showing };
})();
