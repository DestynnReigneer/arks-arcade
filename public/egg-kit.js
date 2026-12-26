'use strict';

// What the easter eggs share, on the home page (eggs-show.js) and on the end card (egg-crab.js): drawing the pixel
// pictures, sounds, whether things may move, and which ones this person has already found. Loaded only when an egg is
// about to show.

window.EggKit = (() => {
  const wait = ms => new Promise(done => setTimeout(done, ms));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // The looks, and the other scripts an egg needs, each asked for once.
  const ready = new Promise(done => {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = 'eggs.css';
    l.onload = l.onerror = () => done();
    document.head.appendChild(l);
  });
  const asked = new Map();
  function need(there, src) {
    if (there()) return Promise.resolve();
    if (!asked.has(src)) {
      asked.set(src, new Promise((done, fail) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = done;
        s.onerror = () => { asked.delete(src); s.remove(); fail(new Error(src)); };
        document.head.appendChild(s);
      }));
    }
    return asked.get(src);
  }

  // Still: the person's own Movement switch (the class profile.js puts on the page), or the device asks for less motion.
  const still = () => document.documentElement.classList.contains('avatars-still') || matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- sounds --------------------------------------------------------------------------------------
  // All of them come from blip.js, and only while Sound is on. A page nobody has touched yet stays silent (the browser
  // would hold the sound back and play it at the next tap).
  function sound(play) {
    let off = false;
    try { off = localStorage.getItem('arcade.muted') === 'yes'; } catch { /* no storage: sound is on */ }
    if (off || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) return;
    need(() => typeof Blip !== 'undefined', 'blip.js').then(() => play(Blip)).catch(() => { /* quiet, then */ });
  }

  // ---- what this person has found --------------------------------------------------------------------
  // Kept like their other settings (my-settings.js): with the profile for someone signed in, on the device for a guest.
  const settings = () => need(() => !!window.ArcadeSettings, 'my-settings.js').then(() => window.ArcadeSettings);
  async function found(name) {
    try { const s = await settings(); if (!s.get(`egg-${name}`)) s.set(`egg-${name}`, true); } catch { /* not kept this time */ }
  }
  // Which of these they've found. The arcade gets 3 seconds to answer; after that, what the device remembers counts.
  async function foundOf(names) {
    const s = await settings();
    await Promise.race([Promise.all(names.map(n => s.load(`egg-${n}`))), wait(3000)]);
    return names.filter(n => s.get(`egg-${n}`));
  }

  // ---- pictures --------------------------------------------------------------------------------------
  const INK = { W: '#f5eaff', V: '#c3a6e6', P: '#ff2ec4', T: '#00ffc2', Y: '#ffd23f', A: '#e0a52a', B: '#9a6233', D: '#5b3418', L: '#d9b48a', K: '#12111c',
    R: '#ff5e6e', M: '#c9344f', G: '#5a4a86', N: '#8a3ffc', C: '#6fe3d2', E: '#ffe9b8', F: '#c79a5a' };
  // Rows of letters, one letter for each pixel, as an SVG `px` CSS pixels for each. `extra` goes in behind it.
  function picture(rows, px, extra = '') {
    const w = rows[0].length, h = rows.length;
    let out = '';
    rows.forEach((row, y) => {
      for (let x = 0; x < w;) {
        let n = 1;
        while (x + n < w && row[x + n] === row[x]) n++;
        if (INK[row[x]]) out += `<rect x="${x}" y="${y}" width="${n + 0.03}" height="1.03" fill="${INK[row[x]]}"/>`;
        x += n;
      }
    });
    return `<svg viewBox="0 0 ${w} ${h}" width="${w * px}" height="${h * px}" shape-rendering="crispEdges" aria-hidden="true" focusable="false">${extra}${out}</svg>`;
  }

  // Little squares flying out from x, y inside `host`.
  const STARS = ['#ff2ec4', '#ffd23f', '#00ffc2', '#8a3ffc', '#ffffff'];
  function sparks(host, x, y, { n = 16, far = 60 } = {}) {
    if (still()) return;
    for (let i = 0; i < n; i++) {
      const s = el('i', 'egg-spark'), a = i / n * 6.28 + 0.3, d = far * (0.5 + (i % 3) * 0.25);
      s.style.cssText = `left:${x}px;top:${y}px;background:${STARS[i % 5]}`;
      host.appendChild(s);
      s.animate([{ opacity: 1 }, { opacity: 0, transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d + 30}px)` }], { duration: 1000, easing: 'ease-out', fill: 'forwards' })
        .finished.catch(() => {}).then(() => s.remove());
    }
  }

  // The page's own zoom (a TV draws everything half as big again): what's measured on the screen, over this, is what a
  // style on the page needs. A browser too old to say measures without the zoom already.
  const zoom = () => document.body.currentCSSZoom || 1;

  return { ready, need, wait, el, still, sound, found, foundOf, picture, sparks, zoom };
})();
