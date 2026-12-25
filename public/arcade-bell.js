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
  const notify = {
    async state() {
      now = await (await push()).status();
      return now.state === 'tip' ? 'blocked' : now.state;
    },
    async turnOn() {
      try { await (await push()).turnOn(now.wanted); } catch (e) { throw e && e.blocked ? new Error(ArcadePush.help('blocked', 'list')) : e; }
      // The first time on this device, the profile card has one more step to show.
      if (typeof ArcadeProfile !== 'undefined') ArcadeProfile.notifyTurnedOn();
    },
    get help() { return now ? ArcadePush.help(now.state, 'list') : ''; }
  };

  // -> true when the page is really leaving, so a game goes on waiting however long the next page takes
  async function go(url) {
    const to = new URL(url);
    if (path && to.pathname + to.search === path) return false;
    if (window.ArcadeBack && !(await ArcadeBack.leave())) return false;
    // (Another part of the page that's already open, like the admin page's bans: the address alone wouldn't load what's new.)
    const here = to.pathname === location.pathname && to.search === location.search && to.hash;
    location.assign(url);
    if (here) location.reload();
    return true;
  }

  // Who the page was opened as. Someone else can sign in on this device while it stays open, and what this page's
  // person looked at isn't seen by them, so it goes along with "seen" (arcade/bell.js). '' is a page opened by
  // nobody signed in, and only the server's own word makes it that: when its answer never came, the page doesn't
  // know, and says nothing. The profile script comes later on the page, so this waits for the page.
  let openedAs = null;
  const note = () => {
    if (typeof ArcadeProfile === 'undefined') return;
    ArcadeProfile.arksId().ready.then(({ me }) => { if (me && me.answered) openedAs = me.signedIn && me.profile ? me.profile.id : ''; });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', note); else note();

  // A game waits behind the list, and behind the question it can lead to, the way it does behind the Points chart:
  // until the whole menu is gone and the question is answered.
  let covers = 0;
  function covering(on) {
    const was = covers > 0;
    covers = Math.max(0, covers + (on ? 1 : -1));
    const is = covers > 0;
    if (was === is) return;
    try { if (typeof Tutorial !== 'undefined') Tutorial.cover(is); } catch { /* the list still works */ }
    window.dispatchEvent(new CustomEvent('arcade:list', { detail: { open: is } }));
  }

  function start(waffle, { tv = false } = {}) {
    bell = ArksBell.attach(waffle, {
      tv, notify, go, covering, looking: () => tags, openedAs: () => openedAs,
      signIn: { label: 'Sign in with ARKS ID', run: () => { location.href = '/auth/signin?return=' + encodeURIComponent(location.pathname + location.search + location.hash); } }
    });
  }

  function showing(list = [], at = '') {
    const changed = String(list) !== String(tags);
    tags = list; path = at;
    if (changed && tags.length && bell && bell.fresh) bell.check();
  }

  return { start, showing };
})();
