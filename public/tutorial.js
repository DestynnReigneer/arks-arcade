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
  let covers = 0;
  const cover = on => { covers = Math.max(0, covers + (on ? 1 : -1)); };

  function create(id, steps, { onClose } = {}) {
    let root = null;
    let index = 0;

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
        if (e.key === 'Escape') close();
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
      root.hidden = false;
      show(at);
      root.querySelector('.tut-next').focus({ preventScroll: true });
      root.querySelector('.tut-card').scrollTop = 0;
    }

    function close() {
      if (!root) return;
      root.hidden = true;
      if (onClose) onClose();
    }

    return { open, close, get isOpen() { return (!!root && !root.hidden) || covers > 0; } };
  }

  return { create, cover };
})();
