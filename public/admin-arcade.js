'use strict';

// Admin for the arcade as a whole: the Comm Center inbox, home-page
// announcements, and whether adult levels are on. Shares the admin password admin.js unlocks.

(() => {
  const API = '/api/comm/admin';
  const $ = id => document.getElementById(id);

  // The same words as the maintainer's other apps (2026-11-01): New, Seen,
  // Pending (you're on it), Fixed, plus Won't fix. Fixed and Won't fix move to
  // the sender's Archive.
  const STATUS_LABELS = {
    new: '🆕 New', pending: '👀 Seen', 'in-progress': '🔧 Pending',
    completed: '✅ Fixed', canceled: '🚫 Won\'t fix'
  };
  const KIND_LABELS = { feature: '💡 Feature idea', issue: '🐛 Issue', message: '💬 Message' };
  const GAME_LABELS = { wordless: 'Wordless', rambler: 'Rambler', spinsolve: 'Spin & Solve', chess: 'Chess', dino: 'Dino Dash', trivia: 'Know-It-All', partdeux: 'Uh-Oh: Part Deux', daredevil: 'Dare Devil', snake: 'Snake', bricks: 'Brick Breaker', sharks: 'Space Sharks', blocks: 'Block Drop', towers: 'Tower Defense', sudoku: 'Sudoku', scuffle: 'Shuffle Scuffle', crisscross: 'Words with Family', clueless: 'Clueless Crosswords', tumbler: 'Tumbler Rumble', discodrop: 'Disco Drop', royale: 'Roll Royale', moonshot: 'Moonshot', racer: 'ARKS Racer', train: 'ARKS Train Station', launcher: 'ARKS Launcher', bucketdrop: 'Bucket Drop', bigswing: 'Big Swing' };

  // One-tap posts. Gaming culture is half the fun of the board.
  const QUICK_POSTS = [
    { emoji: '🍀', title: 'GLHF', body: 'Good luck, have fun!' },
    { emoji: '🤝', title: 'GG', body: 'Good game, everyone. See you on the leaderboard.' },
    { emoji: '🛠️', title: 'Patch notes', body: 'New fixes and features just landed in the arcade.' },
    { emoji: '🌙', title: 'Servers closing soon', body: 'Last round, everybody. Time for bed.' },
    { emoji: '🏁', title: 'Tournament night!', body: 'Highest score tonight gets bragging rights until next time.' }
  ];

  const state = { filter: 'all' };
  // With ARKS ID on, new feedback lives in ARKS ID's admin console: { url,
  // waiting }. The items here are then the arcade's older notes, read-only
  // except for your own note to self.
  let inbox = null;

  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch(API + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    let data = null;
    try { data = await res.json(); } catch { /* empty */ }
    if (!res.ok) throw new Error((data && data.error) || `Failed (${res.status})`);
    return data;
  }

  function say(el, text, good = true) {
    el.textContent = text;
    el.style.color = good ? '#6ee7a8' : '#ff9a9a';
    if (text) setTimeout(() => { el.textContent = ''; }, 5000);
  }

  const when = iso => new Date(iso.replace(' ', 'T') + 'Z').toLocaleString(undefined,
    { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

  // ---- inbox ------------------------------------------------------------------

  async function loadFeedback() {
    const host = $('feedbackList');
    try {
      const data = await api('/feedback');
      const { statuses, items } = data;
      inbox = data.inbox || null;
      renderInboxNote();
      renderFeedbackTabs(statuses, items);
      const shown = state.filter === 'all' ? items : items.filter(i => i.status === state.filter);
      host.innerHTML = '';
      if (!shown.length) {
        host.innerHTML = '<div class="empty-note">Nothing here.</div>';
        return;
      }
      shown.forEach(item => host.appendChild(feedbackCard(item, statuses)));
    } catch (e) {
      host.textContent = e.message;
    }
  }

  // The pointer to ARKS ID's console, above the older notes.
  function renderInboxNote() {
    let box = $('feedbackInbox');
    if (!inbox) { if (box) box.remove(); return; }
    if (!box) {
      box = document.createElement('div');
      box.id = 'feedbackInbox';
      box.className = 'fb-inbox';
      $('feedbackTabs').before(box);
    }
    box.innerHTML = '<p></p><p data-waiting></p><a target="_blank" rel="noopener">Open ARKS ID\'s admin console</a><p class="fb-inbox-sub"></p>';
    box.querySelector('p').textContent = 'Feedback now lives in ARKS ID\'s admin console. When someone taps the little bug here, their note goes there, next to the notes from your other apps, and you answer it there. Your reply reaches them under My feedback here in the arcade.';
    const waiting = box.querySelector('[data-waiting]');
    if (inbox.waiting) waiting.textContent = `${inbox.waiting} ${inbox.waiting === 1 ? 'note is' : 'notes are'} waiting to go to ARKS ID because it couldn't be reached. The arcade tries again every minute, so you don't need to do anything.`;
    else waiting.remove();
    box.querySelector('a').href = inbox.url;
    box.querySelector('.fb-inbox-sub').textContent = 'Below are the notes that came in before. They stay so you can still read them, with their screenshots and details, and you can still keep a note to self on each one, but they can\'t be answered, moved or deleted anymore.';
  }

  function renderFeedbackTabs(statuses, items) {
    const host = $('feedbackTabs');
    host.innerHTML = '';
    for (const key of ['all', ...statuses]) {
      const count = key === 'all' ? items.length : items.filter(i => i.status === key).length;
      const b = document.createElement('button');
      b.textContent = `${key === 'all' ? 'All' : STATUS_LABELS[key]} (${count})`;
      b.setAttribute('aria-pressed', String(state.filter === key));
      b.onclick = () => { state.filter = key; loadFeedback(); };
      host.appendChild(b);
    }
  }

  function feedbackCard(item, statuses) {
    const card = document.createElement('div');
    card.className = 'fb-card';
    card.innerHTML = `
      <div class="fb-head"><span class="fb-kind"></span><span class="fb-from"></span><span class="fb-when"></span></div>
      <div class="fb-msg"></div>
      <div class="fb-extra"></div>
      <div class="fb-controls">
        <select></select>
        <input type="text" maxlength="500" placeholder="Note to self (optional)">
        <button data-act="save">Save</button>
        <button data-act="copy">📋 Copy for chat</button>
        <button data-act="replies">💬 Replies</button>
        <button data-act="delete" class="danger">Delete for me</button>
      </div>
      <div class="fb-thread" hidden></div>`;
    card.querySelector('.fb-kind').textContent = KIND_LABELS[item.kind] || item.kind;
    card.querySelector('.fb-from').textContent =
      `from ${item.from || 'anonymous'}${item.game ? ' · ' + GAME_LABELS[item.game] : ''}`;
    card.querySelector('.fb-when').textContent = when(item.createdAt);
    card.querySelector('.fb-msg').textContent = item.message;
    // From the feedback card: where it was sent from, the device, the errors
    // the page saw, and maybe a screenshot (tap it to open the viewer).
    const extra = card.querySelector('.fb-extra');
    const d = item.details || {};
    const facts = [item.page && `Page: ${item.page}`, d.device && `Device: ${d.device}`, (d.window || d.screen) && `Window: ${d.window || d.screen}`,
      d.app ? `Arcade ${d.app.version}, ${d.app.commit}` : d.version && `Arcade ${d.version}`].filter(Boolean);
    if (facts.length) {
      const line = document.createElement('div');
      line.className = 'fb-facts';
      line.textContent = facts.join(' · ');
      extra.appendChild(line);
    }
    if (item.hasPicture) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'fb-thumb';
      b.setAttribute('aria-label', 'Open the screenshot full screen');
      const img = document.createElement('img');
      img.className = 'fb-pic';
      img.alt = 'Screenshot sent with this message';
      img.loading = 'lazy';
      img.src = `${API}/feedback/${item.id}/picture`;
      b.appendChild(img);
      b.onclick = () => openViewer(item.id);
      extra.appendChild(b);
    }
    // Each error the page saw gets a Search the web button.
    if ((d.errors || []).length) {
      const ul = document.createElement('ul');
      ul.className = 'fb-errs';
      d.errors.forEach(err => {
        const li = document.createElement('li');
        const msg = document.createElement('span');
        msg.textContent = err.message;
        const s = document.createElement('button');
        s.type = 'button';
        s.textContent = '🔎 Search the web';
        s.onclick = () => openSearch(err.message);
        li.append(msg, s);
        ul.appendChild(li);
      });
      extra.appendChild(ul);
    }
    const det = document.createElement('details');
    det.className = 'fb-diag';
    const sum = document.createElement('summary');
    sum.textContent = 'Diagnostics for a Claude session';
    const pre = document.createElement('pre');
    pre.textContent = chatBlock(item);
    det.append(sum, pre);
    extra.appendChild(det);
    card.querySelector('[data-act="copy"]').onclick = async e => {
      const text = chatBlock(item);
      try {
        await navigator.clipboard.writeText(text);
        e.target.textContent = '✓ Copied';
      } catch {
        // The clipboard needs HTTPS or localhost: select the block instead.
        det.open = true;
        const r = document.createRange();
        r.selectNodeContents(pre);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
        e.target.textContent = 'Selected, press Ctrl+C';
      }
      setTimeout(() => { e.target.textContent = '📋 Copy for chat'; }, 1800);
    };

    const select = card.querySelector('select');
    for (const s of statuses) {
      const o = document.createElement('option');
      o.value = s;
      o.textContent = STATUS_LABELS[s] || s;
      select.appendChild(o);
    }
    select.value = item.status;
    const note = card.querySelector('input');
    note.value = item.note || '';
    // The older notes, once ARKS ID has the inbox: only the note to self changes.
    if (inbox) {
      select.disabled = true;
      select.title = 'Older feedback can only be read here now.';
      card.querySelector('[data-act="delete"]').remove();
    }

    card.querySelector('[data-act="save"]').onclick = async () => {
      try {
        await api(`/feedback/${item.id}`, { method: 'PATCH', body: { status: select.value, note: note.value } });
        say($('feedbackMsg'), 'Saved.');
        loadFeedback();
      } catch (e) { say($('feedbackMsg'), e.message, false); }
    };
    // The thread: replies between you and the sender, and a box to answer.
    // Someone who sent it without a profile can't see a reply, so there's no box.
    const thread = card.querySelector('.fb-thread');
    const repliesBtn = card.querySelector('[data-act="replies"]');
    repliesBtn.textContent = `💬 Replies${item.replyCount ? ` (${item.replyCount})` : ''}`;
    repliesBtn.onclick = async () => {
      if (!thread.hidden) { thread.hidden = true; return; }
      try {
        const { replies } = await api(`/feedback/${item.id}/replies`);
        thread.innerHTML = '';
        if (!replies.length) thread.insertAdjacentHTML('beforeend', '<div class="empty-note">No replies yet.</div>');
        for (const r of replies) {
          const div = document.createElement('div');
          div.className = 'fb-rep' + (r.fromAdmin ? ' admin' : '');
          const who = document.createElement('div');
          who.className = 'fb-rep-who';
          who.textContent = `${r.fromAdmin ? 'You' : r.name || 'Them'} · ${when(r.createdAt)}`;
          const tx = document.createElement('div');
          tx.textContent = r.body;
          div.append(who, tx);
          thread.appendChild(div);
        }
        if (inbox) thread.insertAdjacentHTML('beforeend', '<div class="empty-note">This came in before feedback moved to ARKS ID, so it can only be read here.</div>');
        else if (item.fromProfile) {
          const ta = document.createElement('textarea');
          ta.maxLength = 5000; ta.rows = 3; ta.placeholder = 'Your reply. Only the person who sent it sees it.';
          const send = document.createElement('button');
          send.textContent = 'Send reply';
          send.onclick = async () => {
            if (!ta.value.trim()) return;
            try { await api(`/feedback/${item.id}/replies`, { method: 'POST', body: { body: ta.value } }); loadFeedback(); }
            catch (e) { say($('feedbackMsg'), e.message, false); }
          };
          thread.append(ta, send);
        } else thread.insertAdjacentHTML('beforeend', '<div class="empty-note">They sent it without a profile, so they can\'t see a reply.</div>');
        thread.hidden = false;
      } catch (e) { say($('feedbackMsg'), e.message, false); }
    };
    // Older notes have no Delete button once ARKS ID has the inbox (taken off above).
    const del = card.querySelector('[data-act="delete"]');
    if (del) del.onclick = async () => {
      if (!confirm('Delete your copy? The person who sent it keeps theirs until they delete it too.')) return;
      try {
        await api(`/feedback/${item.id}`, { method: 'DELETE' });
        loadFeedback();
      } catch (e) { say($('feedbackMsg'), e.message, false); }
    };
    return card;
  }

  // Everything the bug sent, as one plain-text block made for pasting into a
  // chat with an AI helper: who, when, what they wrote, then the details.
  function chatBlock(item) {
    const d = item.details || {}, app = d.app || {}, srv = d.server || {};
    const yes = (v, a, b) => (v === true ? a : v === false ? b : 'unknown');
    return [
      `Arcade feedback #${item.id}`,
      `Kind: ${KIND_LABELS[item.kind] || item.kind}`,
      `From: ${item.from || 'a guest'}`,
      `About: ${item.game ? GAME_LABELS[item.game] : 'the arcade in general'}`,
      `Sent: ${srv.receivedAt ? new Date(srv.receivedAt).toString().slice(0, 33) : item.createdAt}`,
      `Status: ${STATUS_LABELS[item.status] || item.status}`,
      '',
      'What they wrote:',
      ...item.message.split('\n').map(l => '> ' + l),
      '',
      `App: Arcade ${app.version || d.version || '?'}, commit ${app.commit || 'unknown'}`,
      `Page: ${d.page || item.page || '?'}${d.view ? ` (${d.view})` : ''}`,
      `Device: ${[d.device, d.platform, d.screen && d.screen + ' screen', d.window && d.window + ' window', d.pixelRatio && 'pixel ratio ' + d.pixelRatio, yes(d.touch, 'touch', 'mouse')].filter(Boolean).join(', ')}`,
      `Browser: ${d.userAgent || srv.userAgent || 'unknown'}`,
      `Language and time zone: ${d.language || '?'}, ${d.timeZone || '?'}${d.localTime ? ` (their clock: ${d.localTime})` : ''}`,
      `Preferences: ${d.colorScheme || '?'} color scheme, reduced motion ${yes(d.reducedMotion, 'on', 'off')}`,
      `Network: ${yes(d.online, 'online', 'offline')}${d.connection ? ', ' + d.connection : ''}`,
      `Page open for: ${d.openForSeconds != null ? d.openForSeconds + ' s' : '?'}${d.loadMs != null ? `, loaded in ${d.loadMs} ms` : ''}`,
      `Screenshot: ${item.hasPicture ? 'yes, on the admin page' : 'none'}`,
      '',
      'JavaScript errors on the page (last 10):',
      ...((d.errors || []).length ? d.errors.map(e => `- ${e.at} ${e.message}${e.source ? ` (${e.source})` : ''}`) : ['- none']),
      '',
      'Failed requests to the arcade (last 10):',
      ...((d.requests || []).length ? d.requests.map(r => `- ${r.at} ${r.method} ${r.path} → ${r.status || 'no answer'} in ${r.ms} ms`) : ['- none'])
    ].join('\n');
  }

  // The picture viewer: full screen, zoom with the buttons, the wheel or a
  // pinch, drag to look around, or open the picture in its own tab.
  let viewer = null;
  function openViewer(id) {
    const src = `${API}/feedback/${id}/picture`;
    let zoom = 1, fit = 1;
    viewer = document.createElement('div');
    viewer.className = 'fbv';
    viewer.setAttribute('role', 'dialog');
    viewer.setAttribute('aria-modal', 'true');
    viewer.setAttribute('aria-label', `Feedback #${id} screenshot`);
    viewer.innerHTML = '<div class="fbv-bar"><button type="button" data-z="out" aria-label="Zoom out">−</button><span class="fbv-zoom"></span>' +
      '<button type="button" data-z="in" aria-label="Zoom in">+</button><button type="button" data-z="fit">Fit</button>' +
      '<button type="button" data-z="one">Actual size</button><a target="_blank" rel="noopener">Open in a new tab</a>' +
      '<span class="fbv-sp"></span><button type="button" data-z="close" class="fbv-close">Close</button></div><div class="fbv-stage"><img alt=""></div>';
    viewer.querySelector('a').href = src;
    document.body.appendChild(viewer);
    const stage = viewer.querySelector('.fbv-stage'), img = viewer.querySelector('img');
    img.alt = `Screenshot sent with feedback #${id}`;
    const setZoom = z => {
      zoom = Math.min(8, Math.max(0.1, z));
      img.style.width = Math.round(img.naturalWidth * zoom) + 'px';
      viewer.querySelector('.fbv-zoom').textContent = Math.round(zoom * 100) + '%';
    };
    img.onload = () => {
      fit = Math.min(1, (stage.clientWidth - 20) / img.naturalWidth, (stage.clientHeight - 20) / img.naturalHeight);
      setZoom(fit);
    };
    img.src = src;
    viewer.addEventListener('click', e => {
      const b = e.target.closest('[data-z]');
      if (!b) return;
      const z = b.dataset.z;
      if (z === 'close') return closeViewer();
      setZoom(z === 'in' ? zoom * 1.25 : z === 'out' ? zoom / 1.25 : z === 'fit' ? fit : 1);
    });
    stage.addEventListener('wheel', e => { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });
    // Drag with one finger or the mouse to look around; pinch with two to zoom.
    const pts = {};
    let drag = null, pinch = null;
    stage.addEventListener('pointerdown', e => {
      pts[e.pointerId] = e;
      stage.setPointerCapture(e.pointerId);
      const ids = Object.keys(pts);
      if (ids.length === 1) { drag = { x: e.clientX, y: e.clientY, l: stage.scrollLeft, t: stage.scrollTop }; stage.classList.add('drag'); }
      if (ids.length === 2) { const a = pts[ids[0]], b = pts[ids[1]]; pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: zoom }; drag = null; }
    });
    stage.addEventListener('pointermove', e => {
      if (!pts[e.pointerId]) return;
      pts[e.pointerId] = e;
      const ids = Object.keys(pts);
      if (pinch && ids.length === 2) { const a = pts[ids[0]], b = pts[ids[1]]; setZoom(pinch.z * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.d); }
      else if (drag) { stage.scrollLeft = drag.l - (e.clientX - drag.x); stage.scrollTop = drag.t - (e.clientY - drag.y); }
    });
    const lift = e => {
      delete pts[e.pointerId];
      if (Object.keys(pts).length < 2) pinch = null;
      if (!Object.keys(pts).length) { drag = null; stage.classList.remove('drag'); }
    };
    stage.addEventListener('pointerup', lift);
    stage.addEventListener('pointercancel', lift);
    viewer.querySelector('[data-z="close"]').focus();
  }
  function closeViewer() { if (viewer) { viewer.remove(); viewer = null; } }

  // Search the web, in two steps: first the error message alone is cleaned
  // (addresses, emails, IPs, this server's own name, ids and long numbers
  // become placeholders), then shown in a box you can edit. Nothing goes to
  // the search engine until you press Search.
  function cleanForSearch(msg) {
    const host = location.hostname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return String(msg)
      .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'")\]]+/gi, '<address>')   // web addresses
      .replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+\b/g, '<email>')           // email addresses
      .replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b/g, '<ip address>')    // IP addresses
      .replace(host ? new RegExp(`\\b${host}\\b`, 'gi') : /$^/, '<address>') // this server's name
      .replace(/\b[us]_[0-9a-f]{6,}\b/gi, '<id>')                      // account and session ids
      .replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{12,}\b/gi, '<id>')           // long hex ids
      .replace(/\b\d{5,}\b/g, '<number>')                              // long numbers
      .replace(/\s+/g, ' ').trim();
  }
  function openSearch(msg) {
    const wrap = document.createElement('div');
    wrap.className = 'fbv fbs';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.innerHTML = '<form class="fbs-card"><h2>Search the web</h2>' +
      '<p>This is exactly what will be searched. Web addresses, IP addresses, this server\'s name, ids and long numbers have been swapped for placeholders, so nothing about your network goes out. You can change the words before searching.</p>' +
      '<textarea rows="3" maxlength="400" aria-label="Search for"></textarea>' +
      '<div class="fbs-row"><button type="button" data-cancel>Cancel</button><button type="submit" class="fbs-go">Search</button></div></form>';
    document.body.appendChild(wrap);
    const q = wrap.querySelector('textarea');
    q.value = cleanForSearch(msg);
    const close = () => wrap.remove();
    wrap.querySelector('[data-cancel]').onclick = close;
    wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
    wrap.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const words = q.value.trim();
      if (!words) return;
      window.open('https://www.google.com/search?q=' + encodeURIComponent(words), '_blank', 'noopener');
      close();
    };
    q.focus();
  }
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (viewer) closeViewer();
    const s = document.querySelector('.fbs');
    if (s) s.remove();
  });

  // ---- announcements -------------------------------------------------------

  async function loadPosts() {
    const host = $('postList');
    try {
      const posts = await fetch('/api/comm/posts?limit=30').then(r => r.json());
      host.innerHTML = '';
      if (!posts.length) {
        host.innerHTML = '<div class="empty-note">Nothing posted yet.</div>';
        return;
      }
      for (const p of posts) {
        const row = document.createElement('div');
        row.className = 'row';
        row.innerHTML = `<span class="grow"><span class="t"></span><div class="muted"></div></span><button class="danger">Remove</button>`;
        row.querySelector('.t').textContent = `${p.emoji} ${p.title}`;
        row.querySelector('.muted').textContent = `${when(p.createdAt)} · ${p.kind}`;
        row.querySelector('button').onclick = async () => {
          try {
            await api(`/posts/${p.id}`, { method: 'DELETE' });
            loadPosts();
          } catch (e) { say($('postMsg'), e.message, false); }
        };
        host.appendChild(row);
      }
    } catch (e) {
      host.textContent = e.message;
    }
  }

  function renderQuickPosts() {
    const host = $('quickPosts');
    host.innerHTML = '';
    for (const q of QUICK_POSTS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `${q.emoji} ${q.title}`;
      b.title = 'Fill the form with this';
      b.onclick = () => {
        $('postEmoji').value = q.emoji;
        $('postTitle').value = q.title;
        $('postBody').value = q.body;
      };
      host.appendChild(b);
    }
  }

  async function postAnnouncement() {
    try {
      await api('/posts', {
        method: 'POST',
        body: {
          emoji: $('postEmoji').value, title: $('postTitle').value,
          body: $('postBody').value, game: $('postGame').value || null
        }
      });
      $('postTitle').value = '';
      $('postBody').value = '';
      say($('postMsg'), 'Posted. It is on the home page now.');
      loadPosts();
    } catch (e) { say($('postMsg'), e.message, false); }
  }

  // ---- adult levels ----------------------------------------------------------

  async function loadPin() {
    try {
      const s = await api('/adult-pin');
      $('pinStatus').textContent = s.arksId
        ? 'Adult levels are on for everyone but kids and teens.'
        : 'Adult levels are off, because this arcade doesn’t sign in through ARKS ID. Set it up (see docs/SETUP.md) to turn them on.';
    } catch (e) { $('pinStatus').textContent = e.message; }
  }

  // ---- send a clip ----------------------------------------------------------

  async function loadClips() {
    try {
      const [media, people] = await Promise.all([fetch('/api/custom').then(r => r.json()), fetch('/api/profiles/admin').then(r => (r.ok ? r.json() : [])).then(list => list.filter(p => p.status === 'approved'))]);
      const pick = $('clipPick');
      const to = $('clipTo');
      pick.innerHTML = '';
      to.innerHTML = '';
      for (const c of media.clips) pick.add(new Option(`${c.name} (${c.type})`, c.name));
      to.add(new Option('Everyone', 'everyone'));
      for (const p of people) to.add(new Option(p.name, p.id));
      const none = !media.clips.length;
      $('clipSendBtn').disabled = none;
      if (none) pick.add(new Option('No clips on the server yet', ''));
    } catch (e) { say($('clipMsg'), e.message, false); }
  }
  async function sendClip() {
    try {
      const r = await fetch('/api/custom/admin/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clip: $('clipPick').value, to: $('clipTo').value })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'That did not work.');
      say($('clipMsg'), d.sent === 1 ? 'Sent. It plays the next time their screen is open.' : `Sent to ${d.sent} people. It plays the next time each of their screens is open.`);
    } catch (e) { say($('clipMsg'), e.message, false); }
  }

  // ---- home page games -------------------------------------------------------

  const GAME_EMOJI = { wordless: '🔤', rambler: '🔠', spinsolve: '🎡', chess: '♞', dino: '🦖', trivia: '🧠', partdeux: '🚨', daredevil: '😈', snake: '🐍', bricks: '🧱', sharks: '🦈', blocks: '🟪', towers: '🏰', sudoku: '🧩', scuffle: '🔀', crisscross: '🔡', clueless: '📰', tumbler: '🔓', discodrop: '🪩', royale: '🎳', moonshot: '⚾', racer: '🏎️', train: '🚂', launcher: '🚀', bucketdrop: '🪣', bigswing: '⚾' };
  let home = null;

  async function loadHomeGames() {
    try { home = await api('/home-games'); renderHomeGames(); } catch (e) { $('homeGames').textContent = e.message; }
  }

  function renderHomeGames() {
    const box = $('homeGames');
    box.innerHTML = '';
    const sortRow = document.createElement('label');
    sortRow.className = 'theme-row';
    sortRow.style.justifyContent = 'flex-start';
    sortRow.style.gap = '8px';
    sortRow.innerHTML = '<input type="checkbox"> <span>Put each person\'s most-played games first</span>';
    const sortBox = sortRow.querySelector('input');
    sortBox.checked = home.sort === 'played';
    sortBox.onchange = () => saveHomeGames({ ...home, sort: sortBox.checked ? 'played' : 'fixed' });
    box.appendChild(sortRow);
    home.order.forEach((id, i) => {
      const hidden = home.hidden.includes(id);
      const closed = home.closed.includes(id);
      const row = document.createElement('div');
      row.className = 'theme-row';
      row.style.opacity = hidden || closed ? '0.5' : '1';
      row.innerHTML = `<span></span>
        <span style="display:flex;gap:6px">
          <button class="small-btn" data-act="up" title="Move up">▲</button>
          <button class="small-btn" data-act="down" title="Move down">▼</button>
          <button class="small-btn" data-act="close"></button>
          <button class="small-btn" data-act="hide"></button>
        </span>`;
      row.firstChild.textContent = `${i + 1}. ${GAME_EMOJI[id] || ''} ${GAME_LABELS[id] || id}${closed ? ' (turned off)' : ''}${hidden ? ' (hidden)' : ''}`;
      const closeBtn = row.querySelector('[data-act="close"]');
      closeBtn.textContent = closed ? '🚧 Turn on' : '✅ Turn off';
      closeBtn.title = closed ? 'Open this game again' : 'Show the "Pardon our dust" sign instead of the game';
      closeBtn.onclick = () => saveHomeGames({ ...home, closed: closed ? home.closed.filter(x => x !== id) : [...home.closed, id] });
      const up = row.querySelector('[data-act="up"]');
      const down = row.querySelector('[data-act="down"]');
      up.disabled = i === 0;
      down.disabled = i === home.order.length - 1;
      row.querySelector('[data-act="hide"]').textContent = hidden ? '👁 Show' : '🙈 Hide';
      up.onclick = () => move(i, -1);
      down.onclick = () => move(i, 1);
      row.querySelector('[data-act="hide"]').onclick = () => toggleHidden(id);
      box.appendChild(row);
    });
    if (home.arksId) {
      const note = document.createElement('p');
      note.className = 'admin-msg';
      note.textContent = 'Games can also be turned on and off on the Switches page in ARKS ID\'s admin console, for everyone, for a role or for one person. A game set there follows ARKS ID. Every other game follows the buttons here.';
      box.appendChild(note);
    }
  }

  async function saveHomeGames(next) {
    try {
      home = await api('/home-games', { method: 'POST', body: next });
      renderHomeGames();
      say($('homeGamesMsg'), 'Saved. The home page shows the new order now.');
    } catch (e) { say($('homeGamesMsg'), e.message, false); }
  }

  function move(i, by) {
    const order = home.order.slice();
    const [id] = order.splice(i, 1);
    order.splice(i + by, 0, id);
    saveHomeGames({ ...home, order });
  }

  function toggleHidden(id) {
    const hidden = home.hidden.includes(id) ? home.hidden.filter(x => x !== id) : [...home.hidden, id];
    saveHomeGames({ ...home, hidden });
  }

  // ---- ARKS Train Station's cars ---------------------------------------------

  const CAR_KINDS = [['easy', 'Easy (5)'], ['med', 'Medium (15)'], ['hard', 'Hard (40)']];
  async function loadTrainCars() {
    try { renderTrainCars((await api('/train-cars')).cars); } catch (e) { $('trainCars').textContent = e.message; }
  }
  // What's typed and chosen in the rows right now, saved or not.
  const typedCars = () => [...$('trainCars').children].map(row => ({ name: row.querySelector('.train-name').value.trim(), kind: row.querySelector('.train-kind').value, character: row.querySelector('.train-character').value }));
  // A picture is saved at once and the rest with Save, so a new picture keeps what isn't saved yet.
  const withTyped = cars => { const typed = typedCars(); return cars.map((c, i) => ({ ...c, ...typed[i] })); };
  // What happened to a car's picture is said in that car's own row (the rows are drawn again when one changes).
  const sayCar = (i, text, ok) => say($('trainCars').children[i].querySelector('.train-msg'), text, ok);
  function renderTrainCars(cars) {
    const box = $('trainCars');
    box.innerHTML = '';
    cars.forEach((c, i) => {
      const row = document.createElement('div');
      row.className = 'theme-row';
      row.style.justifyContent = 'flex-start';
      row.style.gap = '8px';
      row.style.flexWrap = 'wrap';   // the picture buttons go under the name on a phone
      const n = document.createElement('span'); n.textContent = `Car ${i + 1}`; n.style.minWidth = '48px';
      const name = document.createElement('input'); name.maxLength = 12; name.value = c.name; name.className = 'train-name'; name.setAttribute('aria-label', `Car ${i + 1}'s name`);
      const kind = document.createElement('select'); kind.className = 'train-kind'; kind.setAttribute('aria-label', `How hard car ${i + 1} is`);
      CAR_KINDS.forEach(([v, label]) => { const o = document.createElement('option'); o.value = v; o.textContent = label; o.selected = v === c.kind; kind.appendChild(o); });
      // What's in the car's circle on the station's light board: its 8-Bit character, or a picture in its place.
      const who = document.createElement('select'); who.className = 'train-character'; who.setAttribute('aria-label', `Car ${i + 1}'s character`);
      Avatars.SETS.find(s => s.id === 'bit').items.forEach(({ id, name: label }) => { const o = document.createElement('option'); o.value = id; o.textContent = label; o.selected = id === c.character; who.appendChild(o); });
      who.hidden = !!c.picture;
      const pic = document.createElement(c.picture ? 'img' : 'span');
      pic.className = 'train-pic';
      pic.style.cssText = 'width:36px;height:36px;border-radius:50%;object-fit:cover;border:1px solid var(--border);overflow:hidden';
      if (c.picture) { pic.alt = ''; pic.src = c.picture; } else Avatars.put(pic, c.character);
      who.onchange = () => { if (!c.picture) Avatars.put(pic, who.value); };
      const file = document.createElement('input');
      file.type = 'file'; file.accept = 'image/*'; file.hidden = true;
      const pick = document.createElement('button');
      pick.type = 'button'; pick.className = 'small-btn'; pick.textContent = c.picture ? 'Change picture' : 'Add a picture';
      pick.onclick = () => file.click();
      file.onchange = async () => {
        if (!file.files[0]) return;
        try {
          const image = await squareJpeg(file.files[0]);
          renderTrainCars(withTyped((await api(`/train-cars/${i + 1}/picture`, { method: 'POST', body: { image } })).cars));
          sayCar(i, 'The picture is saved. You\'ll see it when the next train game starts.');
        } catch (e) { sayCar(i, e.message, false); }
      };
      row.append(n, name, kind, pic, who, pick, file);
      if (c.picture) {
        const drop = document.createElement('button');
        drop.type = 'button'; drop.className = 'small-btn'; drop.textContent = 'Remove picture';
        drop.onclick = async () => {
          try { renderTrainCars(withTyped((await api(`/train-cars/${i + 1}/picture`, { method: 'DELETE' })).cars)); } catch (e) { sayCar(i, e.message, false); }
        };
        row.append(drop);
      }
      const msg = document.createElement('div');
      msg.className = 'admin-msg train-msg'; msg.style.flex = '1 0 100%'; msg.setAttribute('role', 'status');
      row.append(msg);
      box.appendChild(row);
    });
  }
  // Any picture, cropped to its middle square and shrunk to 256 pixels, as a JPEG data: URL.
  // (Read as a data: address, because the arcade's security rules don't let a page show a blob: one.)
  function squareJpeg(blob) {
    return new Promise((resolve, reject) => {
      const img = new Image(), reader = new FileReader();
      const no = () => reject(new Error('That file isn\'t a picture. Try a JPG or PNG.'));
      img.onload = () => {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = reader.onerror = no;
      reader.onload = () => { img.src = reader.result; };
      reader.readAsDataURL(blob);
    });
  }
  // Saved by the Game settings tab's one Save (saveGameSettings below).
  async function saveTrainCars() {
    const cars = typedCars();
    renderTrainCars((await api('/train-cars', { method: 'POST', body: { cars } })).cars);
  }

  // ---- the line under each game's name on the home page --------------------

  async function loadBlurbs() {
    try { const r = await api('/game-blurbs'); renderBlurbs(r.games, r.max); } catch (e) { $('gameBlurbs').textContent = e.message; }
  }
  function renderBlurbs(games, max) {
    const box = $('gameBlurbs');
    box.innerHTML = '';
    for (const g of games) {
      const row = document.createElement('div');
      row.className = 'blurb-row';
      row.dataset.id = g.id;
      const label = document.createElement('label');
      label.textContent = g.label;
      label.htmlFor = `blurb-${g.id}`;
      const ta = document.createElement('textarea');
      ta.id = `blurb-${g.id}`;
      ta.rows = 2;
      ta.maxLength = max;
      ta.value = g.line;
      const count = document.createElement('span');
      count.className = 'blurb-count';
      const orig = document.createElement('div');
      orig.className = 'blurb-orig';
      const show = () => {
        count.textContent = `${ta.value.length}/${max}`;
        const changed = ta.value.trim() !== g.original;
        orig.hidden = !changed;
        orig.textContent = `It came with: ${g.original}`;
      };
      ta.addEventListener('input', show);
      show();
      row.append(label, ta, count, orig);
      box.appendChild(row);
    }
  }
  async function saveBlurbs() {
    const lines = {};
    for (const row of $('gameBlurbs').querySelectorAll('.blurb-row')) lines[row.dataset.id] = row.querySelector('textarea').value;
    const r = await api('/game-blurbs', { method: 'POST', body: { lines } });
    renderBlurbs(r.games, r.max);
  }

  // The tab's one Save: the descriptions and the train's cars together. It turns turquoise
  // with a check for a moment once both are saved.
  async function saveGameSettings() {
    const btn = $('gamesSave');
    btn.disabled = true;
    try {
      await saveBlurbs();
      await saveTrainCars();
      say($('gamesMsg'), '');
      btn.textContent = '✓ Saved';
      btn.classList.add('saved');
      setTimeout(() => { btn.textContent = 'Save'; btn.classList.remove('saved'); }, 2000);
    } catch (e) {
      say($('gamesMsg'), e.message, false);
    } finally { btn.disabled = false; }
  }

  // ---- wiring --------------------------------------------------------------

  function refresh() {
    loadFeedback();
    loadPosts();
    loadHomeGames();
    loadClips();
    loadPin();
  }

  document.addEventListener('DOMContentLoaded', () => {
    renderQuickPosts();
    $('postBtn').onclick = postAnnouncement;
    $('gamesSave').onclick = saveGameSettings;
    $('clipSendBtn').onclick = sendClip;
    document.addEventListener('admin-tab', e => {
      if (e.detail === 'tabArcade') refresh();
      if (e.detail === 'tabGames') { loadBlurbs(); loadTrainCars(); }
    });

    // admin.js reveals #adminContent once the password is accepted.
    const content = $('adminContent');
    const ready = () => !content.classList.contains('hidden');
    if (ready()) refresh();
    else {
      const obs = new MutationObserver(() => { if (ready()) { obs.disconnect(); refresh(); } });
      obs.observe(content, { attributes: true, attributeFilter: ['class'] });
    }
  });
})();
