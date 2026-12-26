'use strict';

// The pieces every game's lobby shares (the play-together design):
// the players' seats and the live chat.
// Chess is the first game to use them. Each game keeps its own rooms on the
// server and hands these the room's snapshot; nothing here talks to a server
// except through the functions the game passes in.
//
//   LobbyUI.seats(el, seats, { max, canMute, onMute, onRemove })
//   LobbyUI.chat(el, { send, lobby, turns }) builds the chat once; returns { render(messages, { muted }) }
//                                            lobby: it's the chat of a lobby, so a message that comes while it's off the
//                                            screen gets a note that goes to it. turns: false in a game without turns
//   LobbyUI.actions(...buttons)              the host's buttons beside a name, kept together when the name needs the line
//
// The chat keeps three things out of the way of whoever is using it. The feedback bug steps aside while the box is on
// the screen (html.chat-on). A new message doesn't move someone who is reading older ones. And when the lobby goes away
// while someone is typing, the keys they're still pressing go nowhere for a second, not into the game (typed()).
//
// The host can press and hold someone's seat for Mute or Unmute and Remove Player.
// Press and hold a message (or right-click it) for Copy message, and, for the host, Mute or
// Unmute and Remove Player for whoever sent it: the same buttons as on their seat, taken
// from the last LobbyUI.seats call while that seat is showing.

window.LobbyUI = (() => {
  const make = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const initial = name => (String(name || '?').trim()[0] || '?').toUpperCase();
  const HUES = ['#00ffc2', '#ff2ec4', '#ffd23f', '#9b7bff', '#ff8a3d', '#38c6ff'];
  const hue = name => HUES[[...String(name)].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];

  function avatar(name, empty) {
    const a = make('span', 'lb-av' + (empty ? ' empty' : ''), empty ? (name === '+' ? '+' : initial(name)) : initial(name));
    if (!empty) a.style.background = hue(name);
    return a;
  }

  // The emoji picker: a row of groups, and the group's emoji to tap. The list is a
  // separate file (about 1,150 emoji), fetched the first time anyone opens it.
  let listLoading = null;
  function loadList() {
    if (window.EMOJI_GROUPS) return Promise.resolve(window.EMOJI_GROUPS);
    if (!listLoading) listLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'emoji-list.js';
      s.onload = () => resolve(window.EMOJI_GROUPS || []);
      s.onerror = reject;
      document.head.appendChild(s);
    });
    return listLoading;
  }
  function emojiPanel(panel, pickOne) {
    if (panel.dataset.built) return;
    panel.dataset.built = '1';
    panel.textContent = 'Loading…';
    loadList().then(groups => {
      panel.replaceChildren();
      const tabs = make('div', 'lb-emo-tabs');
      const grid = make('div', 'lb-emo-grid');
      const show = g => {
        for (const t of tabs.children) t.setAttribute('aria-pressed', String(t.dataset.id === g.id));
        grid.replaceChildren(...g.emoji.map(ch => {
          const b = make('button', '', ch);
          b.type = 'button';
          b.addEventListener('click', () => pickOne(ch));
          return b;
        }));
        grid.scrollTop = 0;
      };
      for (const g of groups) {
        const t = make('button', '', [...g.label][0] === '❤' ? '❤️' : g.label.split(' ')[0]);
        t.type = 'button';
        t.title = g.label.slice(g.label.indexOf(' ') + 1);
        t.dataset.id = g.id;
        t.addEventListener('click', () => show(g));
        tabs.append(t);
      }
      panel.append(tabs, grid);
      if (groups.length) show(groups[0]);
    }, () => { panel.textContent = 'The emoji didn\'t load. Try again in a moment.'; delete panel.dataset.built; });
  }

  // Who's in, and the empty seats. A seat with `ready` (true or
  // false) says Ready or Not ready under the name; an open seat's dots grow and start
  // over while it waits for someone.
  // A kid's or a teen's device can't remove anyone (removal.js knows once the arcade has answered).
  const noRemove = () => !!(window.ArcadeRemoval && ArcadeRemoval.blocked());
  let seatsShown = null;   // { el, list, canMute, onMute, onRemove } from the last seats() call
  function seats(el, list, { max = 2, canMute = false, onMute, onRemove } = {}) {
    seatsShown = { el, list, canMute, onMute, onRemove };
    el.replaceChildren();
    for (const s of list) {
      const box = make('div', 'lb-seat' + (s.ready === false ? ' waiting' : ''));
      const tag = s.host ? 'HOST' : s.ready === true ? 'READY' : s.ready === false ? 'NOT READY' : s.online ? 'HERE' : 'AWAY';
      box.append(avatar(s.name), make('span', 'lb-name', s.you ? 'You' : s.name), make('span', 'lb-tag', (s.muted ? '🔇 ' : '') + tag));
      if (canMute && !s.host && !s.you) {
        const b = make('button', 'lb-mute', s.muted ? 'Unmute' : 'Mute');
        b.type = 'button';
        b.title = s.muted ? 'Show their chat messages again' : 'Hide their chat messages from everyone';
        b.addEventListener('click', () => onMute(s.id, !s.muted));
        box.append(b);
        if (onRemove) {
          const x = make('button', 'lb-mute arm-remove', 'Remove Player');
          x.type = 'button';
          x.addEventListener('click', () => onRemove(s.id));
          box.append(x);
        }
        // The host can also press and hold (or right-click) the seat for the same two.
        if (window.LongPress) {
          LongPress.attach(box, () => ({ title: s.name, items: [
            { icon: '🔇', label: s.muted ? 'Unmute' : 'Mute', run: () => onMute(s.id, !s.muted) },
            ...(onRemove && !noRemove() ? [{ icon: '🚪', label: 'Remove Player', danger: true, run: () => onRemove(s.id) }] : [])
          ] }));
        }
      }
      el.append(box);
    }
    for (let open = Math.max(0, max - list.length); open > 0; open--) {
      const box = make('div', 'lb-seat empty');
      const name = make('span', 'lb-name lb-open', 'Open');
      name.append(make('span', 'lb-dots'));
      box.append(avatar('+', true), name, make('span', 'lb-tag', ''));
      el.append(box);
    }
  }

  function actions(...buttons) { const n = make('span', 'lb-acts'); n.append(...buttons); return n; }

  // The chat: messages fading in at the bottom, quick buttons, and a box to type in.
  const QUICK = ['👋', '😂', '🔥', 'GG', 'Let\'s go!'];
  const YOUR_MOVE = 'Your move!';

  // Whoever was typing in a chat that just went away (the host started, or they were removed).
  const KEYS_MS = 1000;
  let typing = null;   // { input, goneAt }: the chat box that had the focus, and when it left the screen
  const seen = n => !!(n.isConnected && n.offsetParent);
  function typed(e) {
    if (!typing || seen(typing.input)) return;
    if (!typing.goneAt) typing.goneAt = performance.now();
    if (performance.now() - typing.goneAt > KEYS_MS) { typing = null; return; }
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  window.addEventListener('keydown', typed, true);
  window.addEventListener('beforeinput', typed, true);
  // They went somewhere else themselves, so the next keys are meant for it.
  window.addEventListener('pointerdown', () => { typing = null; }, true);
  window.addEventListener('focusin', e => { if (typing && e.target !== typing.input && seen(typing.input)) typing = null; }, true);

  const boxes = new Set();   // the chat boxes on the screen now
  const calm = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  function chat(el, { send, lobby = false, turns = true }) {
    el.replaceChildren();
    el.classList.add('lb-chat');
    const read = make('div', 'lb-read');
    const lines = make('div', 'lb-lines');
    lines.setAttribute('aria-live', 'polite');
    // A message came: this one is over the older messages someone is reading, and the other is under the top bar when
    // the chat itself is off the screen.
    const newer = make('button', 'lb-new hidden', '💬 New message');
    newer.type = 'button';
    const far = make('button', 'lb-new lb-far hidden', '💬 New message');
    far.type = 'button';
    read.append(lines, newer);
    if (lobby) document.body.append(far);
    const quick = make('div', 'lb-quick');
    const form = make('form', 'lb-say');
    const input = make('input');
    input.maxLength = 200;
    input.placeholder = 'Say something…';
    input.setAttribute('aria-label', 'Chat message');
    input.autocomplete = 'off';
    const go = make('button', 'lb-send', 'Send');
    go.type = 'submit';
    // Every standard emoji, in groups (emoji-list.js, loaded the first time it's opened).
    const smile = make('button', 'lb-emo-btn', '😀');
    smile.type = 'button';
    smile.title = 'Emoji';
    smile.setAttribute('aria-label', 'Emoji');
    smile.setAttribute('aria-expanded', 'false');
    const panel = make('div', 'lb-emo hidden');
    form.append(smile, input, go);
    const muteLine = make('div', 'lb-muted hidden', 'The host muted you');
    muteLine.setAttribute('role', 'status');
    el.append(read, quick, panel, muteLine, form);

    const atEnd = () => lines.scrollHeight - lines.scrollTop - lines.clientHeight < 24;
    let end = true;      // they're at the newest message
    const toEnd = () => { lines.scrollTop = lines.scrollHeight; end = true; newer.classList.add('hidden'); };
    lines.addEventListener('scroll', () => { end = atEnd(); if (end) newer.classList.add('hidden'); }, { passive: true });
    // The list got smaller or bigger (a turned phone, the muted line): whoever was at the newest message still is.
    if (window.ResizeObserver) new ResizeObserver(() => { if (seen(lines) && (end || atEnd())) toEnd(); }).observe(lines);
    newer.addEventListener('click', toEnd);
    far.addEventListener('click', e => {
      far.classList.add('hidden');
      toEnd();
      form.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
      if (!e.detail && !input.disabled) input.focus({ preventScroll: true });   // from a keyboard: on to the box
    });
    let known = null;     // the messages this lobby's chat has shown, or null when it hasn't yet
    input.addEventListener('focus', () => { typing = { input, goneAt: 0 }; });
    // The box came onto the screen, or left it.
    const near = on => {
      if (on) { boxes.add(el); far.classList.add('hidden'); } else boxes.delete(el);
      document.documentElement.classList.toggle('chat-on', boxes.size > 0);
    };
    if (window.IntersectionObserver) new IntersectionObserver(list => near(list[list.length - 1].isIntersecting)).observe(form);
    let shows = false;
    if (window.ResizeObserver) new ResizeObserver(() => {
      if (seen(el) === shows) return;
      shows = !shows;
      if (shows) return toEnd();
      if (typing && typing.input === input && !typing.goneAt) typing.goneAt = performance.now();
      known = null;       // the next lobby's messages aren't news
      far.classList.add('hidden');
      near(false);
    }).observe(el);
    smile.addEventListener('click', () => {
      const open = panel.classList.toggle('hidden') === false;
      smile.setAttribute('aria-expanded', String(open));
      if (open) emojiPanel(panel, ch => {
        const at = input.selectionStart == null ? input.value.length : input.selectionStart;
        const end = input.selectionEnd == null ? at : input.selectionEnd;
        const next = input.value.slice(0, at) + ch + input.value.slice(end);
        if (next.length > input.maxLength) return;
        input.value = next;
        input.setSelectionRange(at + ch.length, at + ch.length);
      });
    });

    let busy = false;
    const post = async text => {
      if (busy || !text.trim()) return;
      busy = true;
      try { await send(text); if (input.value === text) input.value = ''; } catch (e) { if (typeof ArcadeKit !== 'undefined') ArcadeKit.toast(e.message); } finally { busy = false; }
    };
    for (const q of turns ? [...QUICK, YOUR_MOVE] : QUICK) {
      const b = make('button', '', q);
      b.type = 'button';
      b.addEventListener('click', () => post(q));
      quick.append(b);
    }
    form.addEventListener('submit', e => { e.preventDefault(); post(input.value); });

    let shown = null;   // what's on the screen now, so the same messages aren't drawn again
    function render(messages, { muted = false } = {}) {
      input.disabled = go.disabled = smile.disabled = muted;
      if (muted) panel.classList.add('hidden');
      for (const b of quick.children) b.disabled = muted;
      // Said beside the box, because someone in the middle of typing never sees the box's own hint. What they typed stays.
      muteLine.classList.toggle('hidden', !muted);
      input.placeholder = muted ? '' : 'Say something…';
      const now = JSON.stringify(messages.map(m => [m.id, m.text]));
      if (now === shown) return;
      shown = now;
      const others = known ? messages.filter(m => !known.has(m.id)) : [];
      const news = others.some(m => !m.system && !m.mine);
      known = new Set(messages.map(m => m.id));
      // Someone reading older messages stays on the one they're at.
      const stay = seen(lines) && !end && !atEnd() && !others.some(m => m.mine);
      const at = stay ? [...lines.children].find(n => n.offsetTop + n.offsetHeight > lines.scrollTop) : null;
      const place = at ? { id: at.dataset.id, off: at.offsetTop - lines.scrollTop } : null;
      lines.replaceChildren();
      if (!messages.length) lines.append(make('div', 'lb-sys', 'Nobody has said anything yet. Say hi!'));
      for (const m of messages) {
        const row = make('div', m.system ? 'lb-sys' : 'lb-line', m.system ? m.text : null);
        row.dataset.id = m.id;
        if (m.system) { lines.append(row); continue; }
        const who = make('b', '', m.mine ? 'You' : m.name);
        who.style.color = hue(m.name);
        row.append(who, document.createTextNode(' ' + m.text));
        if (window.LongPress) LongPress.attach(row, () => messageMenu(m));
        lines.append(row);
      }
      if (stay) {
        const n = place && [...lines.children].find(x => x.dataset.id === place.id);
        lines.scrollTop = n ? n.offsetTop - place.off : 0;
        if (news) newer.classList.remove('hidden');
      } else toEnd();
      if (news && lobby && seen(el) && !boxes.has(el)) {
        // Right under the top bar, so it's never on the host's Start button.
        const bar = document.querySelector('.ah');
        far.style.top = Math.max(8, bar ? bar.getBoundingClientRect().bottom + 8 : 8) + 'px';
        far.classList.remove('hidden');
      }
    }
    return { render };
  }

  // What a held message offers.
  function messageMenu(m) {
    const items = [{ icon: '📋', label: 'Copy message', run: () => copy(m.text) }];
    const s = seatsShown;
    const seat = s && s.canMute && !m.mine && m.seat && s.list.find(x => x.id === m.seat && !x.host && !x.you);
    // The host's buttons only while the seats are on the screen (in the lobby).
    if (seat && s.el.isConnected && s.el.offsetParent) {
      items.push({ sep: true });
      items.push({ icon: '🔇', label: seat.muted ? 'Unmute' : 'Mute', run: () => s.onMute(seat.id, !seat.muted) });
      if (s.onRemove && !noRemove()) items.push({ icon: '🚪', label: 'Remove Player', danger: true, run: () => s.onRemove(seat.id) });
    }
    return { title: `${m.mine ? 'You' : m.name}: ${m.text.length > 60 ? m.text.slice(0, 57) + '...' : m.text}`, items };
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      // Without the clipboard (an address that isn't https), a hidden box is copied instead.
      const t = document.createElement('textarea');
      t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;opacity:0';
      document.body.append(t); t.select();
      try { document.execCommand('copy'); } catch { /* nothing more to try */ }
      t.remove();
    }
  }

  return { seats, actions, chat };
})();
