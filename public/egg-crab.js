'use strict';

// The crab on the end card (end-window.js loads this once a score has the same number three times in a row). It walks in
// along the card's top edge, snips once for each of those numbers, and leaves. It never takes a tap or a key, the score
// stays as it is, and it's gone the moment the card closes, so it can't be there while a game is played.

window.ArcadeCrab = (() => {
  const OPEN = ['R..R........R..R', 'RR.R........R.RR', '.RRR........RRR.', '..R...W..W...R..', '..R...K..K...R..', '...RRRRRRRRRR...', '..RRRRRRRRRRRR..', '..RMMRRRRRRMMR..', '...RRRRRRRRRR...', '................', '................'];
  const SHUT = ['................', 'RRRR........RRRR', ...OPEN.slice(2)];
  const RUN = /(\d)(?:[,.:]?\1){2,}/;
  let now = null;   // the visit going on: { cfg, at: how many are snipped, crab, off }

  const kit = () => (window.EggKit ? Promise.resolve() : new Promise((done, fail) => {
    const s = document.createElement('script');
    s.src = 'egg-kit.js'; s.onload = done; s.onerror = fail;
    document.head.appendChild(s);
  })).then(() => window.EggKit.ready).then(() => window.EggKit);

  // Where each of those numbers is, from the left edge of `from`.
  function digits(score, from) {
    const node = score.firstChild, m = node && RUN.exec(node.data);
    if (!m) return [];
    const z = window.EggKit.zoom(), base = from.getBoundingClientRect(), out = [];
    for (let i = m.index; i < m.index + m[0].length; i++) {
      if (!/\d/.test(node.data[i])) continue;
      const r = document.createRange();
      r.setStart(node, i); r.setEnd(node, i + 1);
      const b = r.getBoundingClientRect();
      out.push({ x: (b.left - base.left) / z, y: (b.bottom - base.top) / z, w: b.width / z });
    }
    return out;
  }

  // The lines under the numbers snipped so far. (The card is drawn again when the score is saved, so this runs then too.)
  function lines(score, n) {
    score.querySelectorAll('.egg-line').forEach(l => l.remove());
    if (!n) return;
    score.style.position = 'relative';
    digits(score, score).slice(0, n).forEach((d, i) => {
      const l = window.EggKit.el('i', `egg-line c${i % 3}`);
      l.style.left = `${d.x + 1}px`;
      l.style.width = `${d.w - 2}px`;
      score.appendChild(l);
    });
  }

  function gone() {
    if (!now) return;
    now.off = true;
    if (now.crab) now.crab.remove();
    if (now.score) lines(now.score, 0);
    now = { cfg: now.cfg, off: true };
  }

  async function visit(cfg, layer, card, score) {
    // Once for each game's results. The card drawn again keeps the lines it had.
    if (now && now.cfg === cfg) { if (!now.off) { now.score = score; if (now.at) lines(score, now.at); } return; }
    gone();
    const me = now = { cfg, at: 0, off: false, score, crab: null };
    let K;
    try { K = await kit(); } catch { return; }
    const { el, wait, still, picture, sound, sparks, zoom } = K;
    await wait(still() ? 0 : 900);
    if (me.off) return;

    const px = 2.4, w = 16 * px, h = 11 * px;
    const crab = me.crab = el('div', 'egg-crab');
    crab.setAttribute('aria-hidden', 'true');
    crab.innerHTML = `<span class="open">${picture(OPEN, px)}</span><span class="shut">${picture(SHUT, px)}</span>` +
      [0, 1, 2, 3, 4, 5].map(i => `<i class="leg${i < 3 ? '' : ' right'}" style="left:${(i < 3 ? 3 + i * 1.8 : 10 + (i - 3) * 1.8) * px}px"></i>`).join('');
    const box = () => {
      const z = zoom(), l = layer.getBoundingClientRect(), c = card.getBoundingClientRect();
      // Standing on the card's top edge, or on the empty strip inside it when the card fills the screen.
      return { y: Math.max(1, (c.top - l.top) / z - h + 2), wide: l.width / z };
    };
    const put = x => { const b = box(); crab.style.transform = `translate(${x - w / 2}px, ${b.y}px)`; };
    // The TV's or a sideways phone's score can move while the card is drawn again, so this asks every time.
    const spot = i => { const d = digits(me.score, layer); return d[i] ? d[i].x + d[i].w / 2 : null; };
    const many = digits(me.score, layer).length;
    if (!many) return;
    layer.appendChild(crab);

    if (still()) {
      put(spot(Math.floor(many / 2)));
      me.at = many;
      lines(me.score, me.at);
      K.found('crab');
      return;
    }
    const walk = async (x, ms) => {
      crab.classList.add('walk');
      crab.style.transition = `transform ${ms}ms linear`;
      put(x);
      await wait(ms);
      crab.classList.remove('walk');
    };
    put(box().wide + w);
    void crab.offsetWidth;
    await walk(spot(0), 2300);
    for (let i = 0; i < many && !me.off; i++) {
      const x = spot(i);
      if (x == null) break;
      if (i) await walk(x, 220);
      await wait(140);
      if (me.off) return;
      crab.classList.add('snip');
      sound(B => { B.tick(0.3); B.tone([1500, 900], 0.05, { type: 'triangle', volume: 0.06, delay: 0.05 }); });
      me.at = i + 1;
      lines(me.score, me.at);
      sparks(crab, w / 2, 4, { n: 6, far: 24 });
      await wait(240);
      crab.classList.remove('snip');
    }
    if (me.off) return;
    K.found('crab');
    await wait(1300);
    if (me.off) return;
    await walk(-w * 2, 1800);
    if (me.off) return;
    lines(me.score, 0);
    me.at = 0;
    crab.remove();
  }

  return { visit, gone };
})();
