'use strict';

// A short step-by-step "how to play", shared by every game in the arcade.
// It opens when it's asked for: the game's ? button, or How to play in the top
// bar's menu on a phone. It never opens by itself (the maintainer, 2026-12-07).
// Steps are written by us, never by players, so their HTML is trusted.
//
//   const help = Tutorial.create('partdeux', [{ emoji, title, html }, ...]);
//   help.open();              // from the game's ? button
//   help.open(2);             // jump to a step

const Tutorial = (() => {
  // Something else laid over the game that should stop it the way How to play does (the Points chart, points.js):
  // while it's up, every game's help.isOpen is true, so whatever a game does for How to play it does for this too.
  let covers = 0, opened = 0;
  const watchers = [];
  const anyOpen = () => covers > 0 || opened > 0;
  const tell = () => { const on = anyOpen(); watchers.forEach(fn => { try { fn(on); } catch { /* one game's trouble stays its own */ } }); };
  const cover = on => { covers = Math.max(0, covers + (on ? 1 : -1)); tell(); };
  // Told whenever How to play or the Points chart opens or closes: watch(open => ...).
  const watch = fn => { watchers.push(fn); };
  // While a game's clock waits for How to play or the chart, what's being solved (the letters, the question, the
  // guesses) is hidden altogether, so the wait isn't thinking time: not drawn, not read out by a screen reader, and
  // nothing in it can take the focus (inert). It's back the moment the clock runs again.
  const veil = (els, on) => {
    for (const el of els) {
      if (!el || el.classList.contains('tut-veiled') === on) continue;
      el.classList.toggle('tut-veiled', on);
      el.inert = on;
    }
  };

  function create(id, steps, { onClose } = {}) {
    let root = null;
    let index = 0;
    let back = null;
    // Opening it adds one step to the browser's history, like the big QR code (arcade-qr.js), so Back closes it
    // and the game stays where it is.
    let entry = false;
    const popped = () => { if (entry && !(history.state && history.state.tutOpen)) { entry = false; close(); } };

    function build() {
      root = document.createElement('div');
      root.className = 'tut-overlay';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.innerHTML = `
        <div class="tut-card">
          <button class="tut-x" type="button" aria-label="Close">✕</button>
          <div class="tut-emoji"></div>
          <h2 class="tut-title"></h2>
          <div class="tut-body"></div>
          <div class="tut-dots"></div>
          <div class="tut-nav">
            <button class="tut-back" type="button">Back</button>
            <button class="tut-next" type="button">Next</button>
          </div>
        </div>`;
      root.querySelector('.tut-x').onclick = close;
      root.querySelector('.tut-back').onclick = () => show(index - 1);
      root.querySelector('.tut-next').onclick = () => (index === steps.length - 1 ? close() : show(index + 1));
      root.addEventListener('click', e => { if (e.target === root) close(); });
      document.addEventListener('keydown', e => {
        if (!root || root.hidden) return;
        // (Kept from the game under it, where Escape is a pause.)
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
        if (e.key === 'ArrowRight') show(Math.min(steps.length - 1, index + 1));
        if (e.key === 'ArrowLeft') show(Math.max(0, index - 1));
      });
      const dots = root.querySelector('.tut-dots');
      steps.forEach((_, i) => {
        const d = document.createElement('button');
        d.type = 'button';
        d.className = 'tut-dot';
        d.setAttribute('aria-label', `Step ${i + 1}`);
        d.onclick = () => show(i);
        dots.appendChild(d);
      });
      document.body.appendChild(root);
    }


    function show(i) {
      index = Math.max(0, Math.min(steps.length - 1, i));
      const step = steps[index];
      root.querySelector('.tut-emoji').textContent = step.emoji || '';
      root.querySelector('.tut-title').textContent = step.title;
      root.querySelector('.tut-body').innerHTML = step.html;
      root.querySelector('.tut-back').style.visibility = index === 0 ? 'hidden' : 'visible';
      root.querySelector('.tut-next').textContent = index === steps.length - 1 ? "Let's play!" : 'Next';
      [...root.querySelectorAll('.tut-dot')].forEach((d, n) => d.classList.toggle('on', n === index));
      // A long step on a short screen scrolls inside the card: every step opens at its top.
      root.querySelector('.tut-card').scrollTop = 0;
    }

    function open(at = 0) {
      if (!root) build();
      if (root.dataset.open !== '1') {
        // Where the focus was, to give it back on closing, but only to someone using the keyboard or a remote (the
        // focus ring was showing): after a tap or a click, the ? button keeping the focus would make the game's next
        // Enter or Space open How to play again.
        const at = document.activeElement;
        back = at && at !== document.body && (document.documentElement.classList.contains('tv') || at.matches(':focus-visible')) ? at : null;
        root.dataset.open = '1'; opened++;
        try { history.pushState({ tutOpen: 1 }, ''); entry = true; window.addEventListener('popstate', popped); } catch { /* Back just leaves */ }
      }
      root.hidden = false;
      tell();
      show(at);
      root.querySelector('.tut-next').focus({ preventScroll: true });
      root.querySelector('.tut-card').scrollTop = 0;
    }

    function close() {
      if (!root) return;
      root.hidden = true;
      window.removeEventListener('popstate', popped);
      if (entry) { entry = false; const s = history.state; if (s && s.tutOpen === 1 && Object.keys(s).length === 1) history.back(); }
      if (root.dataset.open === '1') { root.dataset.open = ''; opened = Math.max(0, opened - 1); tell(); }
      if (onClose) onClose();
      const was = back; back = null;
      if (was && was.isConnected && !was.closest('[inert]') && (!document.activeElement || document.activeElement === document.body || root.contains(document.activeElement))) {
        was.focus({ preventScroll: true });
      } else if (root.contains(document.activeElement)) document.activeElement.blur();
    }

    return { open, close, get isOpen() { return (!!root && !root.hidden) || covers > 0; } };
  }

  return { create, cover, watch, veil, get open() { return anyOpen(); } };
})();
