'use strict';

// What the TV app asks before it starts its screen saver: is anything on this
// page standing still? The app calls window.arksTvIdle() every few seconds and
// reads the short word it gets back. Nothing here starts anything or changes
// the page, and the page can't call the app.
//
//   'busy'       a game is going, a clip is playing, or the TV is being set up
//   'lobby:412'  a lobby is open and waiting for players
//   'still:2'    a menu, a paused game, the card at the end of a game
//   null         this page hasn't said where it is, which counts as busy
//
// The number only matters when it changes: someone joined the lobby or wrote in
// its chat, or a clip turned up. The app counts its minutes again from there.
//
// Most games say nothing new here. A game played on the TV itself has told
// TvPlay when it's being played, and the others told ArcadeBack where their menu
// is. A page with neither calls TvIdle.page(() => true while it's being used),
// or TvIdle.page() when it's always just a page to look at.

(function (root, factory) {
  const core = factory();
  if (typeof module === 'object' && module.exports) module.exports = core;
  else root.TvIdle = core.start(root);
})(typeof self !== 'undefined' ? self : this, function () {
  // s: { setup, media, lobby (its text, or null), page, play, back, ended, reading, clips }
  //   page: null, or { busy } from TvIdle.page
  //   play: null, or { active } from TvPlay
  //   back: null, or { menu, busy } from ArcadeBack (busy undefined when the game never said)
  function decide(s) {
    if (s.setup || s.media) return 'busy';
    if (s.lobby != null) return `lobby:${mark(s.lobby, s.clips)}`;
    const still = `still:${(s.clips || 0) % 10000}`;
    if (s.page) return s.page.busy ? 'busy' : still;
    // How to play stops a game that's played on the TV itself, so it's a page to read.
    if (s.play) return s.play.active && !s.reading ? 'busy' : still;
    if (s.back) {
      if (s.back.menu || s.ended) return still;
      return s.back.busy === false ? still : 'busy';
    }
    return null;
  }

  // A small number for what the lobby says, so a new player, a Ready! or a chat message changes it.
  function mark(text, clips) {
    let h = clips || 0;
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 9973;
    return h;
  }

  function start(root) {
    const doc = root.document;
    const LOBBIES = '#lobby, #lobbyScreen, #waiting';
    const shown = e => !!e && !e.closest('[hidden], .hidden') && e.getClientRects().length > 0;
    let page = null;

    function look() {
      const lobby = [...doc.querySelectorAll(LOBBIES)].find(shown);
      return {
        setup: [...doc.querySelectorAll('.tv-pair, .tv-unlock')].some(shown),
        media: [...doc.querySelectorAll('video, audio')].some(m => !m.paused && !m.ended),
        lobby: lobby ? lobby.textContent.replace(/\s+/g, ' ') : null,
        page: page ? { busy: !!page() } : null,
        play: root.TvPlay ? root.TvPlay.where() : null,
        back: root.ArcadeBack ? root.ArcadeBack.where() : null,
        ended: !!(root.ArcadeEnd && root.ArcadeEnd.has),
        reading: typeof Tutorial !== 'undefined' && !!Tutorial.open,   // eslint-disable-line no-undef
        clips: typeof ArcadeMedia !== 'undefined' ? ArcadeMedia.shown() : 0   // eslint-disable-line no-undef
      };
    }
    // Anything that goes wrong while looking is no answer, so the screen saver stays away.
    root.arksTvIdle = () => { try { return decide(look()); } catch { return null; } };
    return { decide, page: busy => { page = busy || (() => false); } };
  }

  return { decide, mark, start };
});
