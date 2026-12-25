'use strict';

// The admin page's Announce a new game (arcade/announce.js): choose the game and what's new, then a card shows the
// words, asks where they go, and only sends them after a second press, because an announcement can't be taken back.
// Without ARKS ID there's nobody to send it, and the section stays hidden.

(() => {
  const $ = id => document.getElementById(id);
  const { make, btn, card, pills } = ArcadeRemoval;
  const API = '/api/admin/announce';
  let games = [], what = 'new', away = false;

  async function api(path = '', body) {
    let res;
    try {
      res = await fetch(API + path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch { throw new Error('The arcade didn\'t answer. Check your connection, then try again.'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'That didn\'t work. Try again.');
    return data;
  }
  function say(text, good) {
    $('announceMsg').textContent = text;
    $('announceMsg').style.color = good ? '#6ee7a8' : '#ffd76a';
  }

  function drawWhat() {
    $('announceWhat').replaceChildren(pills('What\'s new?', [['new', 'The game'], ['update', 'Something in it']], what, v => {
      what = v;
      $('announceTextRow').hidden = v !== 'update';
      say('');
    }));
    $('announceTextRow').hidden = what !== 'update';
  }

  async function load() {
    let d;
    try { d = await api(); } catch { return; }   // the admin page isn't open yet, or not anymore
    if (!d.on) return;
    $('announceBox').hidden = false;
    $('announceForm').hidden = !d.ready;
    $('announceAgain').hidden = d.ready;
    if (!d.ready) { away = true; return say(d.message, false); }
    // Coming back to the tab keeps what was chosen and written, and what was said about it.
    if (games.length) { if (away) say(''); away = false; return; }
    away = false;
    say('');
    games = d.games;
    $('announceGame').replaceChildren(new Option('Choose a game', ''), ...games.map(g => new Option(g.name, g.id)));
    drawWhat();
  }

  // The card: the words, where they go, and the last chance to stop.
  function ask(game, text, { everyone, unknown }) {
    let where = everyone ? 'both' : 'devices', sending = false, open = true;
    const c = card({ onClose: () => { open = false; } });
    const title = `Announce ${game.name}?`;
    const note = make('p', '');
    const about = () => {
      note.textContent = where === 'discord' ? 'No device makes a sound, but it\'s still in the list of notifications.' : '';
      note.hidden = !note.textContent;
    };
    const err = make('p', 'arm-err', '');
    err.setAttribute('role', 'alert');
    const cancel = btn('Cancel'), go = btn('Announce', 'go');
    const row = make('div', 'arm-btns');
    row.append(cancel, go);
    cancel.onclick = () => c.close();
    go.onclick = async () => {
      if (sending) return;
      sending = true;
      go.disabled = cancel.disabled = true;
      err.textContent = '';
      try {
        const r = await api('', { game: game.id, what, text, where });
        say(r.message, r.sent);
        if (r.sent) { $('announceGame').value = ''; $('announceText').value = ''; what = 'new'; drawWhat(); }
        c.close();
      } catch (e) {
        if (open) err.textContent = e.message; else say(e.message, false);
      }
      sending = false;
      go.disabled = cancel.disabled = false;
    };
    c.box.setAttribute('aria-label', title);
    c.box.append(make('h2', '', title), make('div', 'announce-say', text),
      pills('Where to send it', [['devices', 'Devices'], ['discord', 'Discord'], ['both', 'Both']], where, v => { where = v; about(); }), note,
      ...(everyone ? [] : [make('p', '', `${unknown ? `I couldn't check who can open ${game.name}` : `Not everyone can open ${game.name}`}, and anyone in the Discord channel can read what's posted there.`)]),
      c.foot(err, make('p', '', 'You can\'t take it back once it\'s sent.'), row));
    about();
    c.focus(cancel);
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('announceGame').onchange = () => say('');
    $('announceText').oninput = () => say('');
    $('announceAgain').onclick = async () => { $('announceAgain').disabled = true; await load(); $('announceAgain').disabled = false; };
    $('announceBtn').onclick = async () => {
      const game = games.find(g => g.id === $('announceGame').value);
      if (!game) { say('Choose a game first.', false); return $('announceGame').focus(); }
      const text = what === 'new' ? game.text : $('announceText').value.replace(/\s+/g, ' ').trim();
      if (!text) { say('Write what\'s new first.', false); return $('announceText').focus(); }
      say('');
      $('announceBtn').disabled = true;
      try {
        ask(game, text, await api('/' + game.id));
      } catch (e) { say(e.message, false); }
      $('announceBtn').disabled = false;
    };
    document.addEventListener('admin-tab', e => { if (e.detail === 'tabArcade') load(); });
    const content = $('adminContent');
    const ready = () => !content.classList.contains('hidden');
    if (ready()) load();
    else {
      const obs = new MutationObserver(() => { if (ready()) { obs.disconnect(); load(); } });
      obs.observe(content, { attributes: true, attributeFilter: ['class'] });
    }
  });
})();
