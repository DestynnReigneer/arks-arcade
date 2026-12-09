'use strict';

// The admin's cleanout of removals (arcade/removals.js), used by admin-removals.js:
//   AdminCleanout.tools(d, refresh)     how much room screenshots take, Delete all screenshots, Delete all removals
//   AdminCleanout.row(r, refresh)       a log row for removal r, with Delete this removal, and Delete this
//                                       screenshot under each one in its viewer
// Each asks first, on a card that says what goes and that it can't be undone, with Cancel in focus.
// keeps: a line the bans add to the Delete all removals card (admin-removals.js sets it).

window.AdminCleanout = (() => {
  const { make, btn, confirm } = ArcadeRemoval;
  let keeps = '';

  async function post(path) {
    const res = await fetch('/api/removals/admin' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'That didn\'t work. Try again.');
    return data;
  }
  // "42 MB", and one decimal under 10 so a few screenshots don't read as nothing.
  const mb = bytes => { const n = bytes / (1024 * 1024); return `${n >= 10 || n === 0 ? Math.round(n) : Math.max(0.1, Math.round(n * 10) / 10)} MB`; };

  function tools(d, refresh) {
    const box = make('div', 'arm-clean');
    const space = d.space || { used: 0, max: 0 };
    box.append(make('p', 'admin-note', `Screenshots: ${mb(space.used)} of ${mb(space.max)}`));
    if (d.picturesFull) box.append(make('p', 'admin-note', 'The arcade screenshots storage is full (200 MB), space becomes available as screenshots are purged past the 90 day limit.'));
    const msg = make('p', 'admin-msg', '');
    const shots = btn('Delete all screenshots', 'danger'), all = btn('Delete all removals', 'danger');
    shots.disabled = !space.used;
    all.disabled = !d.removals.length;
    const run = async (path) => { try { await post(path); await refresh(); } catch (e) { msg.textContent = e.message; } };
    shots.onclick = async () => {
      if (await confirm('Delete all screenshots?', 'Every removal stays in the log, without its screenshots. This can\'t be undone.', 'Delete them all')) run('/pictures/delete-all');
    };
    all.onclick = async () => {
      if (await confirm('Delete all removals?', `Every removal goes, with its screenshots and chat log.${keeps ? ' ' + keeps : ''} This can't be undone.`, 'Delete them all')) run('/delete-all');
    };
    const row = make('div', 'arm-btns apart');
    row.append(shots, all);
    box.append(row, msg);
    return box;
  }

  function row(r, refresh) {
    // Under each screenshot in the viewer: delete that one, and the removal stays.
    r.onDelete = async (shot, done) => {
      if (!(await confirm('Delete this screenshot?', 'The removal stays in the log. This can\'t be undone.', 'Delete it'))) return;
      try { await post(`/${r.id}/pictures/${shot}/delete`); } catch { /* it was gone already */ }
      r.shots = r.shots.filter(x => x !== shot);
      done();
    };
    const el = ArcadeRemoval.line(r, { admin: true });
    const del = btn('Delete this removal', 'danger');
    del.onclick = async () => {
      if (!(await confirm('Delete this removal?', `Its screenshots and chat log go too. ${r.host} and ${r.player} won't be able to open it anymore.${r.asked ? ' The ban request that came with it keeps working.' : ''} This can't be undone.`, 'Delete it'))) return;
      try { await post(`/${r.id}/delete`); } catch { /* it was gone already */ }
      refresh();
    };
    // On a row of its own, away from See the chat log.
    const apart = make('div', 'arm-btns apart');
    apart.append(del);
    el.querySelector('.arm-btns').after(apart);
    return el;
  }

  return { tools, row, keep: line => { keeps = line; } };
})();
