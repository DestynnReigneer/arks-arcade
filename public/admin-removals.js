'use strict';

// The admin page's part of removing players (arcade/removals.js): the log of every
// removal, at the top of the Arcade tab. The rows, the chat log and the screenshot
// are drawn by removal.js, the same as a host's own list.

(() => {
  const box = () => document.getElementById('removalsAdmin');
  const make = ArcadeRemoval.make;
  const section = title => {
    const s = make('div', 'admin-section');
    s.append(make('h2', '', title));
    return s;
  };

  async function get(path) {
    const res = await fetch('/api/removals/admin' + path);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'That didn\'t work. Try again.');
    return data;
  }

  // parts: more sections drawn above the log (admin-bans.js adds the bans).
  const parts = [];
  async function refresh() {
    const root = box();
    if (!root) return;
    const made = [];
    for (const part of parts) { try { made.push(...await part()); } catch { /* that part stays away */ } }
    const log = section('Removed and banned players');
    try {
      const d = await get('/log');
      const list = make('div', 'arm-log');
      for (const r of d.removals) list.append(ArcadeRemoval.line(r, { admin: true }));
      if (d.picturesFull) log.append(make('p', 'admin-note', 'The arcade is holding as many screenshots from removals as it keeps (200 MB), so new removals are arriving without theirs. Room comes back as removals pass 90 days.'));
      log.append(d.removals.length ? list : make('p', 'admin-note', 'Nobody has been removed from a lobby.'));
    } catch (e) { log.append(make('p', 'admin-note', e.message)); }
    root.replaceChildren(...made, log);
  }

  window.AdminRemovals = { refresh, section, get, part: fn => parts.push(fn) };

  document.addEventListener('DOMContentLoaded', () => {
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
