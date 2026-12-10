'use strict';

// The admin page's part of removing and banning players (arcade/removals.js), at
// the top of the Arcade tab:
//   - Bans waiting for your review: a host asked, the player is kept out of every
//     lobby until the admin picks Ban (with a length) or Don't ban. Only shown
//     while something is waiting.
//   - Active bans, each with End the ban now.
//   - Removed and banned players: every removal and every answer, newest first.
// The rows, the chat log and the screenshot are drawn by removal.js, the same as
// a host's own list.

(() => {
  const box = () => document.getElementById('removalsAdmin');
  const { make, btn, day, time, stamp, lookButtons, pills } = ArcadeRemoval;
  const section = title => {
    const s = make('div', 'admin-section');
    s.append(make('h2', '', title));
    return s;
  };

  async function api(path, body) {
    const res = await fetch('/api/removals/admin' + path, body === undefined ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'That didn\'t work. Try again.');
    return data;
  }

  // One ban waiting: who asked, where and when, how often today and why, the note, then the answer.
  function waitingCard(w, lengths) {
    const card = make('div', 'arm-wait');
    card.append(make('b', '', `${w.host} asked to ban ${w.player}`),
      make('div', '', `From the ${w.lobby} lobby, ${day(w.at)} at ${time(w.at)}.`),
      make('div', '', `${w.host} removed ${w.player} ${w.times} times today${w.reason === 'other' ? `. Other: "${w.other}".` : w.why ? `, this time ${w.why}.` : `. ${w.label}.`}`));
    // (The note, the chat log and the screenshot are the removal's; a ban whose removal is gone has none.)
    if (!w.gone) card.append(make('div', '', `Note: "${w.note}"`), lookButtons(w));
    else card.append(make('div', 'admin-note', 'The removal this came with was deleted.'));
    // The player waited a day and is back in the lobbies; the request is still the admin's to answer.
    if (w.lapsed) card.append(make('div', 'admin-note', `${w.player} waited 24 hours and can join lobbies again. A ban you give now starts now.`));
    let length = lengths[0].id;
    card.append(pills('How long?', lengths.map(l => [l.id, l.label]), length, v => { length = v; }));
    const ban = btn(`Ban ${w.player}`, 'go'), no = btn('Don\'t ban');
    const msg = make('p', 'admin-msg', '');
    const row = make('div', 'arm-btns');
    row.append(ban, no);
    card.append(row, msg);
    const answer = body => async () => {
      ban.disabled = no.disabled = true;
      try { await api(`/bans/${w.ban}/decide`, body()); await refresh(); } catch (e) { msg.textContent = e.message; ban.disabled = no.disabled = false; }
    };
    ban.onclick = answer(() => ({ ban: true, length }));
    no.onclick = answer(() => ({ ban: false }));
    return card;
  }

  function activeTable(active) {
    const wrap = make('div', 'arm-tablewrap');
    const table = make('table', 'arm-table');
    const head = make('tr');
    for (const h of ['Player', 'Why', 'Ends', '']) head.append(make('th', '', h));
    table.append(head);
    for (const a of active) {
      const tr = make('tr');
      const who = make('td'); who.append(make('b', '', a.player));
      const end = btn('End the ban now');
      end.onclick = async () => { end.disabled = true; try { await api(`/bans/${a.ban}/end`, {}); } catch { /* it was over already */ } refresh(); };
      const last = make('td'); last.append(end);
      tr.append(who, make('td', '', `${a.reason === 'other' ? `Other: "${a.other}"` : a.label}. ${a.host} asked for the ban on ${day(a.askedAt)} at ${time(a.askedAt)}.`), make('td', '', a.ends), last);
      table.append(tr);
    }
    wrap.append(table);
    // No scroll bar: when there's more to the right, that edge fades and an arrow says to swipe.
    const outer = make('div', 'arm-swipe');
    const hint = make('span', 'arm-swipe-hint', '›');
    hint.setAttribute('aria-hidden', 'true');
    outer.append(wrap, hint);
    const mark = () => outer.classList.toggle('more', wrap.scrollWidth - wrap.clientWidth - wrap.scrollLeft > 4);
    wrap.addEventListener('scroll', mark, { passive: true });
    window.addEventListener('resize', mark);
    requestAnimationFrame(mark);
    setTimeout(mark, 300);
    return outer;
  }

  // A line of the log for the admin's own answer.
  function answerLine(a) {
    const row = make('div');
    const x = make('div', 'x');
    if (a.ended) x.append(document.createTextNode('You ended '), make('b', '', a.player), document.createTextNode('\'s ban early.'));
    else if (a.banned) x.append(document.createTextNode('You banned '), make('b', '', a.player), document.createTextNode(` ${a.how}. ${a.host} asked for it.`));
    else x.append(document.createTextNode(`${a.host} asked for a ban, and you didn't ban `), make('b', '', a.player), document.createTextNode('.'));
    row.append(make('span', 't', stamp(a.at)), x);
    return row;
  }

  async function refresh() {
    const root = box();
    if (!root) return;
    const out = [];
    try {
      const b = await api('/bans');
      if (b.waiting.length) {
        const s = section('Bans waiting for your review');
        s.id = 'bans';
        for (const w of b.waiting) s.append(waitingCard(w, b.lengths));
        out.push(s);
      }
      const act = section('Active bans');
      act.append(b.active.length ? activeTable(b.active) : make('p', 'admin-note', 'Nobody is banned right now.'));
      out.push(act);
    } catch { /* the log still shows */ }
    const log = section('Removed and banned players');
    try {
      const d = await api('/log');
      const rows = [...d.removals.map(r => ({ at: r.at, el: () => AdminCleanout.row(r, refresh) })),
        ...(d.answers || []).map(a => ({ at: a.at, el: () => answerLine(a) }))].sort((p, q) => q.at - p.at);
      const list = make('div', 'arm-log');
      for (const r of rows) list.append(r.el());
      log.id = 'removals';
      log.append(AdminCleanout.tools(d, refresh));
      log.append(rows.length ? list : make('p', 'admin-note', 'Nobody has been removed from a lobby.'));
    } catch (e) { log.append(make('p', 'admin-note', e.message)); }
    root.replaceChildren(...out, log);
    if (location.hash === '#bans' && document.getElementById('bans')) document.getElementById('bans').scrollIntoView({ block: 'start' });
  }

  // Deleting removals never ends a ban or a request: the Delete all removals card says so.
  AdminCleanout.keep('Bans and requests remain while waiting for your review.');
  window.AdminRemovals = { refresh };

  document.addEventListener('DOMContentLoaded', () => {
    const css = document.createElement('style');
    css.textContent = `.arm-wait{display:grid;gap:8px;border:1px solid #3a2a5c;border-radius:12px;padding:12px;margin-top:10px}
      .arm-wait .arm-field{display:grid;gap:4px}
      .arm-tablewrap{overflow-x:auto;scrollbar-width:none}
      .arm-tablewrap::-webkit-scrollbar{display:none}
      .arm-swipe{position:relative}
      .arm-swipe.more .arm-tablewrap{-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 56px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 56px),transparent)}
      .arm-swipe-hint{display:none;position:absolute;right:2px;top:50%;transform:translateY(-50%);font-size:26px;font-weight:800;pointer-events:none;animation:arm-nudge 1.2s ease-in-out infinite}
      .arm-swipe.more .arm-swipe-hint{display:block}
      @keyframes arm-nudge{50%{transform:translate(4px,-50%)}}
      @media (prefers-reduced-motion:reduce){.arm-swipe-hint{animation:none}}
      .arm-table{width:100%;min-width:560px;border-collapse:collapse;font-size:14.5px}
      .arm-table .arm-btn{white-space:nowrap}
      .arm-table th{text-align:left;font-size:12px;letter-spacing:.06em;text-transform:uppercase;opacity:.75;padding:6px}
      .arm-table td{border-top:1px solid #2a1d47;padding:8px 6px;vertical-align:top}`;
    document.head.append(css);
    document.addEventListener('admin-tab', e => { if (e.detail === 'tabArcade') refresh(); });
    const content = document.getElementById('adminContent');
    const ready = () => !content.classList.contains('hidden');
    if (ready()) refresh();
    else {
      const obs = new MutationObserver(() => { if (ready()) { obs.disconnect(); refresh(); } });
      obs.observe(content, { attributes: true, attributeFilter: ['class'] });
    }
  });
})();
