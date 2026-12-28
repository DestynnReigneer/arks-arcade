'use strict';

// Admin for arcade profiles: approve or turn down requests, rename, or remove
// a profile. Lives in the Arcade tab.

(() => {
  const API = '/api/profiles/admin';
  const $ = id => document.getElementById(id);
  async function api(path = '', { method = 'GET', body } = {}) {
    const res = await fetch(API + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }
  const avatar = id => {
    const el = document.createElement('span');
    el.style.cssText = 'display:inline-block;width:32px;height:32px;border-radius:50%;overflow:hidden;flex:none';
    Avatars.put(el, id);
    return el;
  };
  const btn = (label, onClick, danger = false) => {
    const b = document.createElement('button');
    b.className = 'small-btn';
    b.textContent = label;
    if (danger) b.style.cssText = 'border-color:#7f3a3a;color:#f5a3a3';
    b.onclick = onClick;
    return b;
  };

  async function load() {
    const box = $('profileList');
    try {
      const [rows, ids] = await Promise.all([api(), api('/accounts')]);
      // Profiles come only from ARKS ID sign-ins; without ARKS ID there are none (2026-11-28).
      box.innerHTML = rows.length ? '' : ids.on ? '<div class="admin-note">No profiles yet. Each profile comes from someone signing in with ARKS ID.</div>'
        : '<div class="admin-note">This arcade has no profiles. Everyone plays as a guest.</div>';
      for (const p of rows) {
        const row = document.createElement('div');
        row.className = 'theme-row';
        row.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap';
        const label = document.createElement('span');
        label.style.cssText = 'flex:1;min-width:120px;font-weight:700';
        label.textContent = `${p.name}${p.status === 'pending' ? ' · waiting for approval' : ''}`;
        const actions = document.createElement('span');
        actions.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';
        if (p.status === 'pending') {
          // A request left from before 2026-11-28. Without ARKS ID an approved
          // profile can't be used by anyone, so only Turn down is offered there.
          if (ids.on) actions.append(btn('✅ Approve', async () => { await api(`/${p.id}/approve`, { method: 'POST', body: {} }); load(); }));
          actions.append(btn('✕ Turn down', async () => { await api(`/${p.id}/reject`, { method: 'POST', body: {} }); load(); }, true));
        } else {
          actions.append(
            btn('✏️ Rename', async () => {
              const name = prompt('New name', p.name);
              if (!name) return;
              try { await api(`/${p.id}`, { method: 'PATCH', body: { name } }); load(); } catch (e) { alert(e.message); }
            }),
            btn('🗑 Remove', async () => {
              if (!confirm(`Remove ${p.name}'s profile? Their old scores stay on the leaderboards.`)) return;
              await api(`/${p.id}`, { method: 'DELETE' });
              load();
            }, true)
          );
        }
        // With ARKS ID on: which account this profile is, and a way to move a
        // wrong first-time link (it links by name the first time someone signs in).
        if (ids.on && p.status === 'approved') {
          const pick = document.createElement('select');
          pick.className = 'small-btn';
          pick.title = 'Which ARKS ID account plays as this profile';
          const none = document.createElement('option');
          none.value = ''; none.textContent = 'ARKS ID: not linked';
          pick.appendChild(none);
          for (const a of ids.accounts) {
            const o = document.createElement('option');
            const other = a.profile_id && a.profile_id !== p.id ? rows.find(x => x.id === a.profile_id) : null;
            o.value = a.user_id;
            o.textContent = `ARKS ID: ${a.name} (${a.role})${other ? `, now ${other.name}` : ''}`;
            pick.appendChild(o);
          }
          pick.value = p.account ? p.account.user_id : '';
          pick.onchange = async () => {
            try { await api(`/${p.id}/link`, { method: 'POST', body: { arksid_user: pick.value || null } }); } catch (e) { alert(e.message); }
            load();
          };
          actions.prepend(pick);
        }
        row.append(avatar(p.avatar), label, actions);
        box.appendChild(row);
      }
    } catch (e) { box.textContent = e.message; }
  }

  document.addEventListener('admin-tab', e => { if (e.detail === 'tabArcade') load(); });
  const content = $('adminContent');
  const ready = () => !content.classList.contains('hidden');
  if (ready()) load();
  else new MutationObserver((_, obs) => { if (ready()) { obs.disconnect(); load(); } }).observe(content, { attributes: true, attributeFilter: ['class'] });
})();
