'use strict';

// Removing a player from a lobby, the same in every game that has Remove Player
// (the server's side is arcade/removals.js):
//
//   ArcadeRemoval.allowed()            can this device's host remove players? (a kid's or a teen's can't)
//   ArcadeRemoval.ask({ game, code, playerId, token, seat, name, inGame })
//                                      the host's card: why, a note for the admin, a screenshot, and the
//                                      second time, for an adult who is signed in, asking the admin for a ban
//                                      (inGame: the game has started, so there's no joining again until the next one)
//   ArcadeRemoval.news()               shows this player what they haven't been shown yet: a removal,
//                                      the admin's answer to a ban, and a ban being over
//   ArcadeRemoval.out()                the arcade took this player out of a lobby: the same, or the line about their ban
//                                      when there's nothing new; answers whether a card was shown
//   ArcadeRemoval.mayEnter()           asked before making or joining a lobby: false, with a card, for someone
//                                      waiting on the admin's answer to a ban or banned
//   ArcadeRemoval.closeTop()           closes the card on top, if there is one, and says whether there was (Back, topbar.js)
//   ArcadeRemoval.hosted()             Players you removed, the host's own list
//   ArcadeRemoval.openChat(id), openPictures(r)   one removal's chat log and its screenshots
//   ArcadeRemoval.line(r, { admin })   a row of a list (the admin page uses it too)
//
// A page that draws Remove Player listens for the window's 'arcade-removal' event
// and draws its lobby again, because allowed() is only known once the arcade answers.

window.ArcadeRemoval = (() => {
  const CSS = `
  .arm-back{position:fixed;top:0;left:0;right:0;height:var(--app-h,100dvh);box-sizing:border-box;z-index:2147482000;background:rgba(5,4,10,.78);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;
    padding:calc(12px + env(safe-area-inset-top,0px)) 12px calc(12px + env(safe-area-inset-bottom,0px))}
  .arm-card{background:#1b1230;color:#f3eefc;border:1px solid #3a2a5c;border-radius:16px;padding:16px 16px 0;width:min(440px,100%);max-height:100%;box-sizing:border-box;overflow:auto;display:grid;grid-template-columns:minmax(0,1fr);gap:10px;
    font:16px/1.45 Nunito,system-ui,sans-serif;text-align:left;box-shadow:0 20px 60px rgba(0,0,0,.6)}
  .arm-card.wide{width:min(620px,100%)}
  .arm-card h2{margin:0;font-size:19px;font-weight:800;line-height:1.3;overflow-wrap:anywhere}
  .arm-card p{margin:0;color:#b9a9d6;font-size:14.5px}
  .arm-card p.arm-err{color:#ff6b7d;font-weight:700}
  .arm-card label,.arm-field{display:grid;gap:4px;font-size:14.5px;color:#b9a9d6}
  .arm-reasons{display:grid;background:#120a22;border:1px solid #3a2a5c;border-radius:10px;overflow:hidden}
  .arm-reasons button{all:unset;box-sizing:border-box;padding:8px 10px;font-size:15px;color:#f3eefc;border-top:1px solid #2a1d47;cursor:pointer;min-height:36px}
  .arm-reasons button:first-child{border-top:0}
  .arm-reasons button[aria-checked=true]{background:#2a1d47;color:#2de2c7;font-weight:800}
  .arm-reasons button:focus-visible{outline:3px solid #2de2c7;outline-offset:-3px}
  .arm-card select,.arm-card input[type=text],.arm-card textarea{width:100%;box-sizing:border-box;background:#120a22;color:#f3eefc;border:1px solid #3a2a5c;border-radius:10px;
    padding:9px 10px;font:inherit;font-size:16px;min-height:42px}
  .arm-card textarea{min-height:64px;resize:vertical}
  .arm-btns{display:flex;gap:8px;flex-wrap:wrap}
  .arm-btn{border:1px solid #4a3a70;background:#241640;color:#f3eefc;border-radius:10px;padding:8px 14px;font:inherit;font-weight:800;font-size:15px;min-height:42px;max-width:100%;overflow-wrap:anywhere;cursor:pointer}
  .arm-btn.go{background:#ff4fb8;border-color:#ff4fb8;color:#1a0f2e}
  .arm-btn:focus-visible,.arm-card select:focus-visible,.arm-card input:focus-visible,.arm-card textarea:focus-visible{outline:3px solid #2de2c7;outline-offset:2px}
  .arm-btn[disabled]{opacity:.5;cursor:default}
  .arm-shot{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  /* Each screenshot is a square with its own X under it, five to a row on the narrowest phone, so no X sits on a neighbor. */
  .arm-thumbs{flex:1 0 100%;display:grid;grid-template-columns:repeat(5,minmax(0,56px));gap:6px}
  .arm-thumbs:empty{display:none}
  .arm-thumb{display:grid;gap:4px;min-width:0}
  .arm-thumb img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;border:1px solid #3a2a5c;display:block}
  .arm-thumb .arm-btn{min-height:36px;min-width:0;width:100%;padding:0;font-size:14px}
  .arm-btn.danger{border-color:#ff6b7d;color:#ff9aa7}
  .arm-btns.apart,.arm-log .x .arm-btns.apart{margin-top:14px;gap:12px}
  .arm-shots{display:grid;gap:12px;justify-items:center}
  .arm-shots figure{margin:0;display:grid;gap:6px;justify-items:center;max-width:100%}
  .arm-pic{max-width:100%;max-height:calc(var(--app-h,100dvh) - 150px);width:auto;height:auto;justify-self:center;object-fit:contain;border-radius:10px;border:1px solid #3a2a5c}
  /* The last part of a card (its red line and its buttons) stays at the bottom while the rest scrolls under a fade. */
  .arm-foot{position:sticky;bottom:0;background:#1b1230;display:grid;gap:8px;padding:6px 0 16px;z-index:1}
  .arm-foot::before{content:"";position:absolute;left:0;right:0;top:-18px;height:18px;background:linear-gradient(rgba(27,18,48,0),#1b1230);pointer-events:none}
  @media (orientation:landscape) and (max-height:500px){
    .arm-reasons{grid-template-columns:1fr 1fr}
    .arm-reasons button{min-height:30px;padding:5px 10px;font-size:14px}
    .arm-reasons button:nth-child(2){border-top:0}
    .arm-reasons button:nth-child(odd){border-right:1px solid #2a1d47}
    .arm-card textarea{min-height:44px}
  }
  .arm-log{display:grid;gap:0;font-size:14.5px}
  .arm-log > div{display:grid;grid-template-columns:auto minmax(0,1fr);gap:10px;border-top:1px solid #2a1d47;padding:7px 2px}
  .arm-log > div:first-child{border-top:0}
  .arm-log .t{color:#b9a9d6;white-space:nowrap}
  .arm-log .x{overflow-wrap:anywhere}
  .arm-log .x .arm-btns{margin-top:6px}
  .arm-pills{display:flex;flex-wrap:wrap;gap:6px}
  .arm-pills button{all:unset;box-sizing:border-box;border:1px solid #4a3a70;border-radius:999px;padding:6px 14px;font-weight:800;font-size:14.5px;min-height:38px;
    display:inline-flex;align-items:center;color:#f3eefc;cursor:pointer}
  .arm-pills button[aria-checked=true]{border-color:#2de2c7;color:#2de2c7}
  .arm-pills button:focus-visible{outline:3px solid #2de2c7;outline-offset:2px}
  .arm-card [hidden]{display:none!important}
  html.no-remove .arm-remove{display:none!important}`;
  let styled = false;
  const style = () => { if (styled) return; styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.append(s); };
  const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const btn = (text, cls) => { const b = make('button', 'arm-btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; return b; };

  // (ArcadeProfile is a top-level const in profile.js, so it isn't on window.)
  const token = () => (typeof ArcadeProfile !== 'undefined' && ArcadeProfile.token ? ArcadeProfile.token() : null);
  const headers = extra => ({ ...(token() ? { 'X-Profile-Token': token() } : {}), ...extra });
  async function call(path, body) {
    const res = await fetch('/api/removals' + path, body === undefined ? { headers: headers() }
      : { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) })
      .catch(() => { throw new Error('That didn\'t work. Try again in a moment.'); });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'That didn\'t work. Try again.'), { status: res.status, data });
    return data;
  }

  const day = at => new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  const time = at => new Date(at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const stamp = at => `${new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time(at)}`;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  // ---- a card over the page ---------------------------------------------------------------------------
  // While a card is up every key is the card's, so nothing reaches the game under it.
  const open = [];
  function card({ wide = false, onClose } = {}) {
    style();
    const back = make('div', 'arm-back');
    const box = make('div', 'arm-card' + (wide ? ' wide' : ''));
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    back.append(box);
    const before = document.activeElement;
    // The buttons stay at the bottom of the card, over whatever is under them. A box being typed in scrolls clear of
    // them, and again when the keyboard opens.
    const clear = () => {
      const el = document.activeElement;
      if (!el || !box.contains(el) || !el.matches('input[type=text],textarea')) return;
      const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(), f = box.querySelector('.arm-foot');
      const top = b.top + 8, bottom = (f ? f.getBoundingClientRect().top : b.bottom) - 8;
      if (r.bottom > bottom) box.scrollTop += Math.min(r.bottom - bottom, r.top - top);
      else if (r.top < top) box.scrollTop -= top - r.top;
    };
    const clearSoon = () => requestAnimationFrame(clear);
    box.addEventListener('focusin', clearSoon);
    window.addEventListener('resize', clearSoon);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', clearSoon);
    const keys = e => {
      if (open[open.length - 1] !== entry) return;
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      // A list of choices is one Tab stop, and the arrows move through it, the way radio buttons work.
      const t = e.target;
      if (/^Arrow(Up|Down|Left|Right)$/.test(e.key) && t && t.getAttribute && t.getAttribute('role') === 'radio') {
        const all = [...t.parentElement.children];
        const next = all[(all.indexOf(t) + (/Down|Right/.test(e.key) ? 1 : -1) + all.length) % all.length];
        e.preventDefault();
        next.focus();
        next.click();
      }
      if (e.key === 'Tab') {
        const f = [...box.querySelectorAll('button:not([disabled]):not([tabindex="-1"]),input:not([type=file]),textarea')].filter(x => x.offsetParent !== null);
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    const quiet = e => { if (open[open.length - 1] === entry) e.stopPropagation(); };
    function close() {
      if (!back.isConnected) return;
      back.remove();
      open.splice(open.indexOf(entry), 1);
      window.removeEventListener('keydown', keys, true);
      window.removeEventListener('keyup', quiet, true);
      window.removeEventListener('resize', clearSoon);
      if (window.visualViewport) window.visualViewport.removeEventListener('resize', clearSoon);
      if (before && before.isConnected) { try { before.focus({ preventScroll: true }); } catch { /* not focusable anymore */ } }
      if (onClose) onClose();
    }
    const entry = { close };
    open.push(entry);
    window.addEventListener('keydown', keys, true);
    window.addEventListener('keyup', quiet, true);
    document.body.append(back);
    return { box, close, foot, focus: el => setTimeout(() => { try { (el || box.querySelector('button')).focus({ preventScroll: true }); } catch { /* gone */ } }, 30) };
  }

  const closeTop = () => { const top = open[open.length - 1]; if (top) top.close(); return !!top; };

  // The part of a card that stays at its bottom: the red line and the buttons.
  function foot(...els) { const f = make('div', 'arm-foot'); f.append(...els); return f; }
  // One of a list of choices was picked: it's the one Tab stops on.
  function choose(row, b) {
    for (const x of row.children) { x.setAttribute('aria-checked', String(x === b)); x.tabIndex = x === b ? 0 : -1; }
  }

  // ---- can this host remove anyone? -------------------------------------------------------------------
  let me = null;
  const ready = call('/me').then(d => { me = d; }, () => { me = null; }).then(() => { window.dispatchEvent(new Event('arcade-removal')); });
  const allowed = () => !!(me && me.canRemove);
  // Known not to be allowed (a kid's or a teen's device). Until the arcade has answered, nobody is blocked:
  // the buttons show, and they go once it says no. The arcade refuses the removal itself either way.
  const blocked = () => !!(me && !me.canRemove);
  ready.then(() => { style(); document.documentElement.classList.toggle('no-remove', blocked()); });

  // ---- a screenshot, shrunk to fit --------------------------------------------------------------------
  // Any phone photo or full-screen capture goes through: it's made smaller until it's a little under what
  // the arcade takes (2 MB), never turned away for its size.
  const maxPicture = () => Math.floor(((me && me.pictureMax) || 2 * 1024 * 1024) * 0.93);
  const maxPictures = () => (me && me.picturesEach) || 5;
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const url = new FileReader();
      url.onerror = () => reject(new Error('That screenshot couldn\'t be read. Try another one.'));
      url.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('That screenshot couldn\'t be read. Try another one.'));
        img.onload = () => {
          let side = 2400, q = 0.88, out = '';
          for (let i = 0; i < 14; i++) {
            const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(img.naturalWidth * k));
            c.height = Math.max(1, Math.round(img.naturalHeight * k));
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            out = c.toDataURL('image/jpeg', q);
            if (out.length * 0.75 <= maxPicture()) break;
            side = Math.max(480, Math.round(side * 0.8)); q = Math.max(0.45, q - 0.06);
          }
          resolve(out);
        };
        img.src = url.result;
      };
      url.readAsDataURL(file);
    });
  }

  // ---- the host's card --------------------------------------------------------------------------------
  // A row of choices, one picked at a time: pills(label, [[value, text]], picked, onPick).
  function pills(labelText, choices, picked, onPick) {
    const field = make('div', 'arm-field');
    const label = make('span', '', labelText);
    label.id = 'armPills' + Math.random().toString(36).slice(2, 8);
    const rowEl = make('div', 'arm-pills');
    rowEl.setAttribute('role', 'radiogroup');
    rowEl.setAttribute('aria-labelledby', label.id);
    for (const [value, text] of choices) {
      const b = make('button', '', text);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(value === picked));
      b.tabIndex = value === picked ? 0 : -1;
      b.onclick = () => { choose(rowEl, b); onPick(value); };
      rowEl.append(b);
    }
    field.append(label, rowEl);
    return field;
  }

  // One card at a time: a second tap on Remove Player while one is open, or being asked about, does nothing.
  let asking = false;
  // Where the last tap on the page was, and when.
  let lastTap = null;
  document.addEventListener('click', e => { if (e.detail) lastTap = { x: e.clientX, y: e.clientY, at: performance.now() }; }, true);
  async function ask({ game, code, playerId, token: seatToken, seat, name, inGame = false }) {
    if (asking) return false;
    asking = true;
    const opener = lastTap && performance.now() - lastTap.at < 100 ? lastTap : null;
    // Has this host removed this player today already, and can they ask for a ban?
    let before = { hasChat: true, again: null, canAskBan: false, already: null, asked: false };
    try { before = await call('/before', { game, code, playerId, token: seatToken, seat }); } catch { /* the plain card */ }
    return new Promise(resolve => {
      const c = card({ onClose: () => { asking = false; resolve(false); } });
      const state = { more: {} };
      const title = make('h2', '', before.again ? `Remove ${name} again?` : `Remove ${name}?`);
      const last = before.again ? make('p', '', `You removed ${name} ${before.again.ago}${before.again.why ? ' ' + before.again.why : ''}.`) : null;
      // The reasons as a list, one picked at a time.
      const why = make('div', 'arm-field');
      const whyLabel = make('span', '', 'Why?');
      whyLabel.id = 'armWhy';
      const reasons = make('div', 'arm-reasons');
      reasons.setAttribute('role', 'radiogroup');
      // The second half of a double tap on Remove Player lands on this list, in the same spot. It chooses nothing.
      const openedAt = performance.now();
      reasons.addEventListener('click', e => {
        if (e.detail && opener && performance.now() - openedAt < 400 && Math.hypot(e.clientX - opener.x, e.clientY - opener.y) < 24) e.stopPropagation();
      }, true);
      reasons.setAttribute('aria-labelledby', 'armWhy');
      const pick = { value: '' };
      for (const r of (me && me.reasons) || []) {
        if (r.id === 'spam' && !before.hasChat) continue;   // this lobby has no chat
        const b = make('button', '', r.label);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', 'false');
        b.tabIndex = reasons.children.length ? -1 : 0;
        b.dataset.reason = r.id;
        b.onclick = () => {
          pick.value = r.id;
          choose(reasons, b);
          what.hidden = r.id !== 'other';
          say('');
          if (r.id === 'other') other.focus();
        };
        reasons.append(b);
      }
      why.append(whyLabel, reasons);
      const what = make('label', '', 'What happened?');
      const other = make('input'); other.type = 'text'; other.maxLength = (me && me.otherMax) || 200;
      what.append(other); what.hidden = true;
      const noteLabel = make('label', '', 'Add a note for the admin');
      const note = make('textarea'); note.maxLength = (me && me.noteMax) || 500;
      noteLabel.append(note);
      // Up to five screenshots: the first with Add a screenshot, the rest with the + beside the last one.
      const shotRow = make('div', 'arm-shot');
      const shotBtn = btn('📷 Add a screenshot');
      const more = btn('+'); more.setAttribute('aria-label', 'Add another screenshot'); more.title = 'Add another screenshot'; more.hidden = true;
      const file = make('input'); file.type = 'file'; file.accept = 'image/png,image/jpeg'; file.multiple = true; file.hidden = true;
      const thumbs = make('div', 'arm-thumbs');
      shotRow.append(shotBtn, file, thumbs, more);
      const pictures = [];
      const err = make('p', 'arm-err'); err.setAttribute('aria-live', 'polite'); err.hidden = true;
      const say = text => { err.textContent = text || ''; err.hidden = !text; };
      const drawShots = () => {
        thumbs.replaceChildren();
        pictures.forEach((src, i) => {
          const one = make('span', 'arm-thumb');
          const img = make('img'); img.src = src; img.alt = `Screenshot ${i + 1} of ${pictures.length}`;
          const off = btn('✕'); off.setAttribute('aria-label', `Take screenshot ${i + 1} off`);
          off.onclick = () => { pictures.splice(i, 1); drawShots(); (pictures.length ? more : shotBtn).focus(); };
          one.append(img, off);
          thumbs.append(one);
        });
        shotBtn.hidden = pictures.length > 0;
        seesShots();
        more.hidden = !pictures.length || pictures.length >= maxPictures();
      };
      shotBtn.onclick = more.onclick = () => file.click();
      file.onchange = async () => {
        const chosen = [...(file.files || [])];
        file.value = '';
        say('');
        for (const f of chosen) {
          if (pictures.length >= maxPictures()) { say(`Up to ${maxPictures()} screenshots go with one removal.`); break; }
          try { pictures.push(await shrink(f)); } catch (e) { say(e.message); }
        }
        drawShots();
      };
      const sees = make('p', '', '');
      const seesShots = () => {
        const shots = pictures.length > 1 ? 'screenshots' : 'screenshot';
        sees.textContent = before.hasChat ? `The admin gets the lobby's chat log with this. ${name} can see the chat log and your ${shots}, but not your note.`
          : `${name} can see your ${shots}, but not your note.`;
      };
      seesShots();
      const again = make('p', '', inGame ? `${name} can join the next game.` : `${name} can join again.`);
      const go = btn(`Remove ${name}`, 'go');
      const cancel = btn('Cancel');
      const row = make('div', 'arm-btns');
      row.append(go, cancel);
      // The second time, an adult who is signed in can ask the admin for a ban.
      const stays = make('p', '', `${name} stays out of every lobby until the admin decides. The admin chooses how long the ban lasts.`);
      stays.hidden = true;
      const banPick = before.canAskBan ? pills(`Ask the admin to ban ${name}?`, [['no', 'No'], ['yes', 'Yes']], 'no', v => {
        state.more = v === 'yes' ? { ban: true } : {};
        stays.hidden = v !== 'yes';
        again.hidden = v === 'yes';
        go.textContent = v === 'yes' ? 'Remove and ask for a ban' : `Remove ${name}`;
      }) : null;
      // Someone already waiting on the admin or banned can't be asked about again: the card says which.
      // And the admin is asked once a day about one player, whichever host asked.
      const alreadyLine = before.already ? make('p', '', alreadyWords(name, before.already))
        : before.asked === 'other' ? make('p', '', `Another host already asked the admin about ${name} today.`)
        : before.asked ? make('p', '', `You already asked the admin about ${name} today.`) : null;
      c.box.append(title, ...(last ? [last] : []), why, what, noteLabel, shotRow, sees, ...(banPick ? [banPick, stays] : []), again, foot(...(alreadyLine ? [alreadyLine] : []), err, row));
      c.box.setAttribute('aria-label', title.textContent);
      cancel.onclick = () => c.close();
      go.onclick = async () => {
        // The same three checks the arcade makes, in the same order.
        if (!pick.value) return say('Choose a reason first.');
        if (pick.value === 'other' && !other.value.trim()) return say('Say what happened first.');
        if (!note.value.trim()) return say('Add a note for the admin first.');
        go.disabled = true;
        try {
          const done = await call('', { game, code, playerId, token: seatToken, seat, reason: pick.value, other: other.value, note: note.value,
            ...(pictures.length ? { pictures } : {}), ...state.more });
          const asked = !!state.more.ban;
          resolve(true);
          c.close();
          // The admin's review is only promised when the arcade recorded the ask.
          if (asked && done && done.asked) askedCard(name);
          else if (asked && done && done.already) tell(alreadyWords(name, done.already));
        } catch (e) { say(e.message); go.disabled = false; }
      };
      c.focus(reasons.firstElementChild);
    });
  }

  const alreadyWords = (name, state) => (state === 'banned' ? `${name} is already banned.` : `${name} is already waiting for the admin's review.`);
  // Asked before a page makes or joins a lobby. Someone kept out gets the card and false.
  async function mayEnter() {
    let d = null;
    try { d = await call('/banned'); } catch { return true; }   // the arcade itself still refuses
    if (!d || !d.banned) return true;
    await tell(d.line, '', { signIn: !!d.signIn });
    return false;
  }
  // What the host reads right after asking for a ban.
  function askedCard(name) {
    const c = card();
    const ok = btn('OK', 'go');
    ok.onclick = () => c.close();
    const row = make('div', 'arm-btns'); row.append(ok);
    c.box.append(make('h2', '', 'The admin will review the ban.'),
      make('p', '', `${name} stays out of every lobby until then. You'll find the answer under Players you removed, in your menu.`), foot(row));
    c.box.setAttribute('aria-label', 'The admin will review the ban.');
    c.focus(ok);
  }
  // A card with a line, maybe a second line, and OK. signIn: signing in is the way on, so there's a button for it,
  // which comes back to this page. (Not on a TV, which signs in with a code.)
  function tell(titleText, under, { signIn = false } = {}) {
    return new Promise(resolve => {
      const c = card({ onClose: resolve });
      const id = typeof ArcadeProfile !== 'undefined' && ArcadeProfile.arksId();
      const into = signIn && id && id.on && !document.documentElement.classList.contains('tv') ? btn('Sign in with ARKS ID', 'go') : null;
      if (into) into.onclick = () => { location.href = '/auth/signin?return=' + encodeURIComponent(location.pathname + location.search + location.hash); };
      const ok = btn('OK', into ? '' : 'go');
      ok.onclick = () => c.close();
      const row = make('div', 'arm-btns'); row.append(...(into ? [into] : []), ok);
      c.box.append(make('h2', '', titleText), ...(under ? [make('p', '', under)] : []), foot(row));
      c.box.setAttribute('aria-label', titleText);
      c.focus(ok);
    });
  }

  // A card that asks before something that can't be undone. Cancel has the focus.
  function confirm(titleText, text, yes) {
    return new Promise(resolve => {
      let answer = false;
      const c = card({ onClose: () => resolve(answer) });
      const go = btn(yes, 'go'), cancel = btn('Cancel');
      go.onclick = () => { answer = true; c.close(); };
      cancel.onclick = () => c.close();
      const row = make('div', 'arm-btns'); row.append(go, cancel);
      c.box.append(make('h2', '', titleText), make('p', '', text), foot(row));
      c.box.setAttribute('aria-label', titleText);
      c.focus(cancel);
    });
  }

  // ---- one removal's chat log and screenshot ----------------------------------------------------------
  async function openChat(id) {
    const c = card({ wide: true });
    c.box.append(make('h2', '', 'Chat log'));
    c.box.setAttribute('aria-label', 'Chat log');
    const sub = make('p', '', '');
    const list = make('div', 'arm-log');
    const close = btn('Close', 'go');
    const row = make('div', 'arm-btns'); row.append(close);
    close.onclick = () => c.close();
    c.box.append(sub, list, foot(row));
    c.focus(close);
    try {
      const d = await call(`/${id}/chat`);
      sub.textContent = `The ${d.lobby} lobby, ${day(d.at)}`;
      for (const m of d.lines) {
        const line = make('div');
        const x = make('span', 'x');
        if (m.system) x.textContent = m.text; else { x.append(make('b', '', `${m.name}: `), document.createTextNode(m.text)); }
        line.append(make('span', 't', time(m.at)), x);
        list.append(line);
      }
      // It opens at its last line, the removal itself.
      c.box.scrollTop = c.box.scrollHeight;
    } catch (e) { sub.textContent = e.message; }
  }
  // A removal's screenshots, one under the other, each made to fit the screen, with Close in reach.
  // onDelete (the admin page): a button under each one, and what to do once it's gone.
  async function openPictures(r, { onDelete } = {}) {
    const c = card({ wide: true });
    const list = make('div', 'arm-shots');
    const msg = make('p', '', '');
    const close = btn('Close', 'go');
    const row = make('div', 'arm-btns'); row.append(close);
    close.onclick = () => c.close();
    // The heading says how many there are: "Screenshots (5)", or "Screenshot" for one.
    const head = make('h2', '', '');
    const count = () => { const n = list.children.length || r.shots.length; head.textContent = n > 1 ? `Screenshots (${n})` : 'Screenshot'; c.box.setAttribute('aria-label', head.textContent); };
    c.box.append(head, list, msg, foot(row));
    count();
    c.focus(close);
    for (const [i, shot] of r.shots.entries()) {
      const fig = make('figure');
      const img = make('img', 'arm-pic'); img.alt = r.shots.length > 1 ? `Screenshot ${i + 1} of ${r.shots.length} the host added` : 'The screenshot the host added';
      fig.append(img);
      list.append(fig);
      try {
        // Asked for with this person's profile, then shown from memory (the page only shows its own pictures).
        const res = await fetch(`/api/removals/${r.id}/picture/${shot}`, { headers: headers() });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'That didn\'t work. Try again.');
        const blob = await res.blob();
        img.src = await new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(fr.result); fr.onerror = reject; fr.readAsDataURL(blob); });
        if (onDelete) {
          const del = btn('Delete this screenshot', 'danger');
          // Once it's gone the card stays, counts again, and the focus goes to the next one's button, or to Close.
          del.onclick = () => onDelete(shot, () => {
            const next = fig.nextElementSibling || fig.previousElementSibling;
            fig.remove();
            if (!list.children.length) { c.close(); return; }
            count();
            ((next && next.querySelector('button')) || close).focus();
          });
          fig.append(del);
        }
      } catch (e) { fig.remove(); msg.textContent = e.message; }
    }
  }
  const lookButtons = r => {
    const row = make('div', 'arm-btns');
    if (r.shots && r.shots.length) { const b = btn(r.shots.length > 1 ? 'See the screenshots' : 'See the screenshot'); b.onclick = () => openPictures(r, r.onDelete ? { onDelete: r.onDelete } : {}); row.append(b); }
    // (A lobby without a chat has no log worth opening.)
    if (r.hasChat !== false) { const b = btn('See the chat log'); b.onclick = () => openChat(r.id); row.append(b); }
    return row;
  };

  // ---- what the removed player sees -------------------------------------------------------------------
  // When the host also asked for a ban, the player is kept out until the admin answers.
  const playerLines = r => (r.asked
    ? { title: `${r.host} removed you from the ${r.inGame ? 'game' : 'lobby'}${r.why ? ' ' + r.why : ''}, and asked the admin to ban you.`,
      under: 'You\'re banned from every lobby until the admin reviews the ban. You can still play on your own. I\'ll let you know what the admin decides.' }
    : { title: `${r.host} removed you from the ${r.inGame ? 'game' : 'lobby'}${r.why ? ' ' + r.why : ''}.`, under: r.inGame ? 'You can join the next game.' : 'You can join again.' });
  function showOne(r) {
    return new Promise(resolve => {
      const c = card({ onClose: () => { call(`/${r.id}/seen`, {}).catch(() => {}); resolve(); } });
      const t = playerLines(r);
      const title = make('h2', '', t.title);
      const ok = btn('OK', 'go');
      ok.onclick = () => c.close();
      const row = lookButtons(r);
      row.append(ok);
      c.box.append(title, make('p', '', t.under), foot(row));
      c.box.setAttribute('aria-label', t.title);
      c.focus(ok);
    });
  }
  // The arcade took this player out of a lobby. Usually there's a card about it. Someone who was banned while they sat
  // in another lobby may have read theirs already, so they get the line about their ban.
  const out = async () => (await news()) || !(await mayEnter());
  let showing = null;
  // Answers whether there was a removal to tell about. Asked again while it's still finding out, both get the same answer.
  const news = () => (showing || (showing = tellNews().finally(() => { showing = null; })));
  async function tellNews() {
    let told = false;
    try {
      const d = await call('/news');
      told = (d.removals || []).length > 0 || (d.answers || []).some(a => a.banned);
      for (const r of d.removals || []) await showOne(r);
      // The admin's answer to a ban, then a ban that's over, each shown once.
      for (const a of d.answers || []) {
        await tell(a.line, a.under);
        await call(`/bans/${a.id}/told`, {}).catch(() => {});
      }
      for (const o of d.over || []) {
        await tell(o.line, o.under);
        await call(`/bans/${o.id}/told`, { over: true }).catch(() => {});
      }
    } catch { /* nothing to show */ }
    return told;
  }

  // ---- the lists --------------------------------------------------------------------------------------
  // The reason as its own short sentence: "For swearing.", "To make room for someone.", 'Other: "...".'
  const reasonLine = r => (r.reason === 'other' ? `Other: "${r.other}".` : r.why ? `${cap(r.why)}.` : `${r.label}.`);
  // One row: the time, then who removed whom, the reason, and the two buttons.
  function line(r, { admin = false } = {}) {
    const row = make('div');
    const x = make('div', 'x');
    const first = make('div');
    if (admin) first.append(make('b', '', r.host), document.createTextNode(' removed '));
    else first.append(document.createTextNode('You removed '));
    first.append(make('b', '', r.player), document.createTextNode(` from the ${r.lobby} lobby${r.asked ? ' and asked for a ban' : ''}.`));
    x.append(first, make('div', '', reasonLine(r) + (admin ? ` Note: "${r.note}"` : '')));
    // What became of the ban the host asked for, on the host's own list.
    if (r.answer && !admin) {
      x.append(make('div', '', r.answer.state === 'waiting' ? 'The admin hasn\'t answered yet.'
        : r.answer.state === 'banned' ? `The admin banned ${r.player} ${r.answer.how}.` : `The admin didn\'t ban ${r.player}.`));
      if (r.answer.early) x.append(make('div', '', 'The admin ended the ban early.'));
    }
    // (A removal the admin deleted has no chat log or screenshots left to open.)
    if (!r.gone) x.append(lookButtons(r));
    row.append(make('span', 't', stamp(r.at)), x);
    return row;
  }
  async function hosted() {
    const c = card({ wide: true });
    c.box.append(make('h2', '', 'Players you removed'));
    const msg = make('p', '', '');
    const list = make('div', 'arm-log');
    const close = btn('Close', 'go');
    const row = make('div', 'arm-btns'); row.append(close);
    close.onclick = () => c.close();
    c.box.append(msg, list, foot(row));
    c.box.setAttribute('aria-label', 'Players you removed');
    c.focus(close);
    try {
      const d = await call('/hosted');
      if (!d.removals.length) msg.textContent = 'You haven\'t removed anyone.';
      for (const r of d.removals) list.append(line(r));
    } catch (e) { msg.textContent = e.message; }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => news()); else news();

  return { confirm, closeTop, ready, allowed, blocked, ask, news, out, mayEnter, hosted, openChat, openPictures, line, lookButtons, pills, card, call, make, btn, stamp, day, time, reasonLine };
})();
