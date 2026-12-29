'use strict';

// Corpo Run's ships, enemies, bosses and shots. All of it is drawn here in code, once, and kept as pictures.

const CorpoArt = (() => {
  const { TAU, clamp, hex } = CorpoData;
  // ---------- art: every ship is drawn here, then kept as a picture ----------
  const INK = '#07050e';
  function shade(h, k) { const c = hex(h).map(v => clamp(k > 0 ? v + (1 - v) * k : v * (1 + k), 0, 1) * 255 | 0); return `rgb(${c})`; }
  function sprite(w, h, draw, o = {}) {
    const S = o.s || 2.4, mk = () => { const c = document.createElement('canvas'); c.width = Math.ceil(w * S); c.height = Math.ceil(h * S); return c; };
    const c = mk(), g = c.getContext('2d'); g.scale(S, S); g.translate(w / 2, h / 2); g.lineJoin = 'round'; draw(g);
    if (o.rim) { // colored light from the street on both sides
      g.globalCompositeOperation = 'source-atop'; const l = g.createLinearGradient(-w / 2, 0, w / 2, 0);
      l.addColorStop(0, o.rim[0]); l.addColorStop(.3, 'transparent'); l.addColorStop(.7, 'transparent'); l.addColorStop(1, o.rim[1]);
      g.globalAlpha = .34; g.fillStyle = l; g.fillRect(-w / 2, -h / 2, w, h); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    if (o.top) o.top(g);
    const f = mk(), q = f.getContext('2d'); q.drawImage(c, 0, 0); q.globalCompositeOperation = 'source-atop'; q.fillStyle = '#fff'; q.fillRect(0, 0, f.width, f.height);
    return { c, f, w, h };
  }
  const trace = (g, p, sx = 1) => { g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0] * sx, q[1]) : g.moveTo(q[0] * sx, q[1])); g.closePath(); };
  function plate(g, pts, col, mode = 'm', lw = 2) { // m: right half given and mirrored into one shape, b: one plate on each side, s: as is
    const run = (p, sx) => {
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of p) { x0 = Math.min(x0, x * sx); x1 = Math.max(x1, x * sx); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const l = g.createLinearGradient(x0, y0, x1 * .6 + x0 * .4, y1); l.addColorStop(0, shade(col, .3)); l.addColorStop(.38, col); l.addColorStop(1, shade(col, -.58));
      trace(g, p, sx); g.fillStyle = l; g.fill(); g.save(); g.clip();
      g.translate(.9, 1.5); trace(g, p, sx); g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 1.3; g.stroke(); g.translate(-1.8, -3); trace(g, p, sx); g.strokeStyle = 'rgba(0,0,0,.38)'; g.lineWidth = 2.6; g.stroke(); g.restore();
      trace(g, p, sx); g.strokeStyle = INK; g.lineWidth = lw; g.stroke();
    };
    if (mode === 'm') run([...pts, ...pts.slice().reverse().map(([x, y]) => [-x, y])], 1); else { run(pts, 1); if (mode === 'b') run(pts, -1); }
  }
  function seam(g, pts, both = true, c = 'rgba(4,2,10,.75)', w = 1.1) { for (const s of both ? [1, -1] : [1]) { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x * s, y) : g.moveTo(x * s, y)); g.strokeStyle = c; g.lineWidth = w; g.stroke(); } }
  function neon(g, pts, c, both = true, w = 1.8) { g.save(); g.lineCap = 'round'; g.shadowColor = c; g.shadowBlur = 14; for (let k = 0; k < 2; k++) seam(g, pts, both, k ? shade(c, .65) : c, k ? w * .5 : w * 1.5); g.restore(); }
  function lamp(g, x, y, r, c, both = false) { for (const s of both ? [1, -1] : [1]) { const l = g.createRadialGradient(x * s, y, 0, x * s, y, r * 2.4); l.addColorStop(0, '#fff'); l.addColorStop(.22, shade(c, .5)); l.addColorStop(.42, c); l.addColorStop(1, 'transparent'); g.fillStyle = l; g.beginPath(); g.arc(x * s, y, r * 2.4, 0, TAU); g.fill(); } }
  function disc(g, x, y, r, col, both = false) { for (const s of both ? [1, -1] : [1]) { const l = g.createRadialGradient(x * s - r * .35, y - r * .4, r * .1, x * s, y, r); l.addColorStop(0, shade(col, .38)); l.addColorStop(.5, col); l.addColorStop(1, shade(col, -.6)); g.beginPath(); g.arc(x * s, y, r, 0, TAU); g.fillStyle = l; g.fill(); g.strokeStyle = INK; g.lineWidth = 2; g.stroke(); } }
  function hazard(g, x, y, w, h, both = true) { for (const s of both ? [1, -1] : [1]) { g.save(); g.beginPath(); g.rect(x * s - w / 2, y - h / 2, w, h); g.clip(); g.fillStyle = '#e9b520'; g.fillRect(x * s - w / 2, y - h / 2, w, h); g.fillStyle = '#15101c'; for (let i = -w - h; i < w + h; i += 9) { g.beginPath(); g.moveTo(x * s + i, y - h / 2); g.lineTo(x * s + i + 4.5, y - h / 2); g.lineTo(x * s + i + 4.5 - h, y + h / 2); g.lineTo(x * s + i - h, y + h / 2); g.fill(); } g.restore(); g.strokeStyle = INK; g.lineWidth = 1.4; g.strokeRect(x * s - w / 2, y - h / 2, w, h); } }
  function vents(g, x, y, w, n, both = true, step = 5) { for (const s of both ? [1, -1] : [1]) for (let i = 0; i < n; i++) { g.fillStyle = '#06040c'; g.fillRect(x * s - w / 2, y + i * step, w, 2.6); g.fillStyle = 'rgba(255,255,255,.13)'; g.fillRect(x * s - w / 2, y + i * step + 2.6, w, .8); } }
  const PINK = '#ff2f8e', TEAL = '#12f0dc', GOLD = '#ffc93c', VIO = '#9a5cff', RED = '#ff2447', STEEL = '#434a63', DARK = '#242237', OBS = '#1b1a27', PURP = '#4a3a7c';
  const RIM = ['#ff2f8e', '#16e0e8'];

  const ART = {};
  function buildArt() {
    const A = (n, w, h, d, o = {}) => ART[n] = sprite(w, h, d, { rim: RIM, ...o });
    // The Kuro-X9: obsidian, chrome and champagne gold
    A('ship', 76, 104, g => {
      plate(g, [[8, -4], [17, 6], [35, 32], [35, 39], [20, 36], [9, 40]], '#22212f', 'b');
      plate(g, [[11, 4], [18, 12], [29, 31], [17, 30], [11, 30]], '#383a4d', 'b', 1.3);
      neon(g, [[17, 7], [34, 33]], PINK, true, 1.3); seam(g, [[30, 37], [20, 34]], true, GOLD, 1.6);
      plate(g, [[13, 14], [17, 18], [17, 42], [9, 42], [9, 18]], '#15141f', 'b');
      plate(g, [[0, -50], [2.6, -42], [6, -20], [11, 2], [12, 26], [8, 41], [0, 44]], '#2a2a3a');
      plate(g, [[0, -47], [2, -40], [4.4, -20], [0, -14]], '#a9b2c9', 'm', 1);
      plate(g, [[0, 16], [5, 20], [5, 38], [0, 41]], '#3b3d52', 'm', 1);
      seam(g, [[4, -26], [8.6, 3], [9, 27]], true, GOLD, 1.2);
      const c = g.createLinearGradient(0, -20, 0, 10); c.addColorStop(0, '#d7fffb'); c.addColorStop(.35, '#17c9c4'); c.addColorStop(1, '#073442');
      trace(g, [[0, -18], [4, -8], [4.6, 4], [0, 12], [-4.6, 4], [-4, -8]]); g.fillStyle = c; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.4; g.stroke(); g.fillStyle = 'rgba(255,255,255,.75)'; g.beginPath(); g.ellipse(-1.7, -7, .9, 5, .1, 0, TAU); g.fill();
      vents(g, 13, 24, 5, 3, true, 4);
    }, { s: 4, top: g => { lamp(g, 13, 43, 2.8, TEAL, true); } });

    A('gnat', 58, 46, g => {
      plate(g, [[4, -8], [16, -14], [27, -18], [25, -7], [15, 6], [5, 10]], PURP, 'b'); neon(g, [[27, -17], [24, -7], [14, 6]], '#ff7ab0', true, 1.5);
      plate(g, [[0, -14], [6, -8], [6, 8], [0, 20]], '#6a5aa6'); seam(g, [[2, -4], [3, 9]]); }, { top: g => lamp(g, 0, 4, 2.6, PINK) });
    A('kite', 54, 62, g => {
      plate(g, [[4, -20], [11, -24], [25, -10], [9, 9], [4, 14]], '#c79a1c', 'b'); plate(g, [[8, -16], [18, -9], [8, 2]], '#1d1826', 'b', 1.2);
      plate(g, [[0, -24], [5, -16], [6, 6], [0, 29]], '#2b2336'); neon(g, [[24, -10], [9, 9]], '#ffdf6a', true, 1.2); }, { top: g => { lamp(g, 0, 11, 2.4, '#ff5a2e'); lamp(g, 7, -24, 2.4, TEAL, true); } });
    A('cruiser', 96, 100, g => {
      plate(g, [[22, -30], [36, -36], [44, -24], [44, 22], [34, 36], [24, 26]], STEEL, 'b'); hazard(g, 34, -14, 16, 7); vents(g, 34, 2, 13, 4);
      plate(g, [[0, -44], [16, -38], [24, -18], [22, 24], [12, 42], [0, 45]], '#515b78'); plate(g, [[0, -28], [10, -22], [12, 4], [0, 10]], '#2a2d42', 'm', 1.4);
      plate(g, [[0, 16], [10, 14], [8, 30], [0, 33]], '#e0ac22', 'm', 1.6); seam(g, [[14, -34], [16, 8], [11, 38]]); }, { top: g => { lamp(g, 0, 38, 3.4, RED); lamp(g, 34, 32, 2.8, '#ff7a2e', true); lamp(g, 0, -10, 3, TEAL); } });
    A('hauler', 104, 128, g => {
      plate(g, [[26, -48], [44, -44], [48, 34], [40, 48], [28, 44]], '#3f4668', 'b'); for (const y of [-34, -8, 18]) { plate(g, [[30, y], [43, y], [43, y + 20], [30, y + 20]], '#0d8f86', 'b', 1.4); }
      plate(g, [[0, -58], [18, -54], [28, -36], [28, 36], [16, 54], [0, 60]], '#5a617f'); plate(g, [[0, -34], [15, -30], [15, 26], [0, 32]], '#26283b', 'm', 1.5); hazard(g, 0, 42, 26, 8, false);
      credGlyph(g, 0, -3, 15, '#7dfff0'); }, { top: g => { lamp(g, 36, -46, 3, PINK, true); lamp(g, 0, 53, 3, GOLD); } });
    A('spindle', 60, 96, g => {
      plate(g, [[6, -30], [26, -14], [16, 0], [7, 8]], '#2f5a8c', 'b'); neon(g, [[26, -14], [16, 0]], '#58d6ff', true, 1.3);
      plate(g, [[0, -42], [8, -32], [9, 8], [5, 18], [0, 20]], '#35476b'); plate(g, [[0, 14], [4, 16], [3, 44], [0, 46]], '#161925', 'm', 1.4); vents(g, 0, -24, 9, 4, false); }, { top: g => { lamp(g, 0, 2, 3.6, RED); lamp(g, 0, 44, 2, RED); } });
    A('mine', 54, 54, g => {
      for (let i = 0; i < 6; i++) { g.save(); g.rotate(i * TAU / 6); plate(g, [[0, -25], [4, -19], [5, -12], [0, -10]], '#7d86a5', 'm', 1.4); g.restore(); }
      const p = []; for (let i = 0; i < 6; i++) p.push([Math.sin(i * TAU / 6) * 17, -Math.cos(i * TAU / 6) * 17]); plate(g, p, '#4d4568', 's'); for (let i = 0; i < 6; i++) { const a = i * TAU / 6; neon(g, [[Math.sin(a) * 6, Math.cos(a) * 6], [Math.sin(a) * 14, Math.cos(a) * 14]], PINK, false, 1.3); } }, { top: g => lamp(g, 0, 0, 3.6, PINK) });
    A('splitter', 88, 78, g => {
      disc(g, 26, 6, 15, '#5b3a86', true); disc(g, 0, -12, 20, '#7a4aae'); plate(g, [[0, -4], [16, 2], [12, 24], [0, 34]], '#33264f'); seam(g, [[4, 4], [10, 6]], true, '#c9a0ff', 1.4); neon(g, [[12, -26], [24, -10]], VIO); }, { top: g => { lamp(g, 26, 6, 4, '#a5ff4a', true); lamp(g, 0, -12, 5, '#a5ff4a'); } });
    A('missile', 20, 36, g => { plate(g, [[3, -14], [8, -16], [7, -8], [3, -4]], '#7c1f35', 'b', 1.2); plate(g, [[0, -14], [4, -12], [4, 8], [0, 16]], '#c8ccdc', 'm', 1.4); }, { top: g => { lamp(g, 0, 12, 2, RED); lamp(g, 0, -15, 3, '#ff9a3c'); } });
    A('seeker', 16, 30, g => { plate(g, [[2, 6], [7, 13], [2, 11]], PINK, 'b', 1); plate(g, [[0, -14], [3.4, -8], [3.4, 10], [0, 12]], '#eef2ff', 'm', 1.2); }, { rim: null });
    A('car', 60, 104, g => { plate(g, [[0, -48], [24, -46], [27, -30], [27, 38], [22, 47], [0, 49]], '#5b3f94'); plate(g, [[0, -34], [18, -32], [18, 22], [0, 26]], '#2a2145', 'm', 1.5); hazard(g, 0, 36, 40, 7, false); seam(g, [[22, -40], [22, 40]]); vents(g, 0, -24, 26, 6, false, 7); }, { top: g => { lamp(g, 0, 8, 5, TEAL); lamp(g, 22, 44, 2, RED, true); } });
    A('segment', 62, 62, g => { plate(g, [[10, -22], [29, -8], [24, 8], [12, 18]], '#1c6a63', 'b'); disc(g, 0, 0, 21, '#2a8d80'); disc(g, 0, 0, 12, '#123b3e'); neon(g, [[28, -8], [24, 8]], '#5affd6'); }, { top: g => lamp(g, 0, 0, 4, '#5affd6') });

    // pickups
    const chip = (n, w, h, c, big) => A(n, w, h, g => { const x = w / 2 - 4, y = h / 2 - 4; g.save(); g.shadowColor = c; g.shadowBlur = 16; trace(g, [[-x + 3, -y], [x, -y], [x, y - 4], [x - 4, y], [-x, y], [-x, -y + 3]]); g.fillStyle = shade(c, -.72); g.fill(); g.strokeStyle = c; g.lineWidth = big ? 2.4 : 1.8; g.stroke(); g.restore(); credGlyph(g, 0, 0, big ? 11 : 6.4, shade(c, .55)); }, { rim: null, s: 3 });
    chip('cred1', 24, 30, '#22f2dd'); chip('cred5', 32, 38, '#ffc93c', 1); chip('cred25', 38, 46, '#ff4fa8', 1);
    const mod = (n, c, icon) => A('mod_' + n, 60, 60, g => { g.save(); g.shadowColor = c; g.shadowBlur = 20; const p = []; for (let i = 0; i < 6; i++) p.push([Math.sin(i * TAU / 6 + .52) * 22, Math.cos(i * TAU / 6 + .52) * 22]); trace(g, p); g.fillStyle = shade(c, -.76); g.fill(); g.strokeStyle = c; g.lineWidth = 2.6; g.stroke(); g.restore(); g.strokeStyle = g.fillStyle = shade(c, .7); g.lineWidth = 2.6; g.lineCap = 'round'; icon(g); }, { rim: null, s: 3 });
    const L = (g, ...p) => { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); };
    mod('gun', TEAL, g => { L(g, [-8, 8], [-8, -4]); L(g, [0, 8], [0, -10]); L(g, [8, 8], [8, -4]); });
    mod('fast', GOLD, g => { L(g, [-7, -1], [0, -9], [7, -1]); L(g, [-7, 8], [0, 0], [7, 8]); });
    mod('wing', PINK, g => { L(g, [-10, 7], [-10, -5]); L(g, [10, 7], [10, -5]); L(g, [0, 9], [-4, 1], [0, -9], [4, 1], [0, 9]); });
    mod('shield', '#4db4ff', g => { L(g, [0, -10], [9, -6], [7, 4], [0, 11], [-7, 4], [-9, -6], [0, -10]); });
    mod('hull', '#7dff5a', g => { L(g, [-9, 0], [9, 0]); L(g, [0, -9], [0, 9]); });
    ART.wingman = sprite(30, 40, g => { plate(g, [[4, -2], [13, 12], [4, 10]], '#3a2b4e', 'b', 1.4); plate(g, [[0, -17], [4, 0], [4, 12], [0, 15]], '#2b2a3c', 'm', 1.4); }, { rim: RIM, s: 3, top: g => { lamp(g, 0, 13, 2, PINK); } });

    // shots
    const shot = (n, w, h, d) => ART[n] = sprite(w, h, d, { s: 3 });
    shot('bolt', 26, 58, g => { const l = g.createRadialGradient(0, 0, 0, 0, 0, 1); g.save(); g.scale(11, 27); l.addColorStop(0, 'rgba(18,240,220,.8)'); l.addColorStop(1, 'transparent'); g.fillStyle = l; g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill(); g.restore(); g.fillStyle = '#12f0dc'; g.beginPath(); g.ellipse(0, 0, 4, 21, 0, 0, TAU); g.fill(); g.fillStyle = '#eafffd'; g.beginPath(); g.ellipse(0, -3, 2, 15, 0, 0, TAU); g.fill(); });
    shot('bolt2', 22, 46, g => { const l = g.createRadialGradient(0, 0, 0, 0, 0, 1); g.save(); g.scale(9, 21); l.addColorStop(0, 'rgba(125,255,160,.8)'); l.addColorStop(1, 'transparent'); g.fillStyle = l; g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill(); g.restore(); g.fillStyle = '#7dffa0'; g.beginPath(); g.ellipse(0, 0, 3.2, 16, 0, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.ellipse(0, -2, 1.5, 11, 0, 0, TAU); g.fill(); });
    const orb = (n, r, c) => shot(n, r * 5, r * 5, g => { const l = g.createRadialGradient(0, 0, r * .4, 0, 0, r * 2.4); l.addColorStop(0, c); l.addColorStop(1, 'transparent'); g.fillStyle = l; g.globalAlpha = .75; g.beginPath(); g.arc(0, 0, r * 2.4, 0, TAU); g.fill(); g.globalAlpha = 1; g.fillStyle = INK; g.beginPath(); g.arc(0, 0, r * 1.18, 0, TAU); g.fill(); g.fillStyle = c; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, r * .52, 0, TAU); g.fill(); });
    orb('orb', 8, '#ff2b6d'); orb('orbg', 8, '#ffa51f'); orb('orbv', 8, '#b45cff'); orb('orbb', 13, '#ff4a2e');
    buildBosses(A);
  }
  function credGlyph(g, x, y, r, c) { g.save(); g.translate(x, y); g.strokeStyle = c; g.lineCap = 'butt'; g.lineWidth = Math.max(1.5, r * .24); g.beginPath(); g.arc(0, 0, r * .72, .75, TAU - .75); g.stroke(); g.beginPath(); g.moveTo(-r * .14, -r * 1.05); g.lineTo(-r * .14, r * 1.05); g.moveTo(r * .2, -r * 1.05); g.lineTo(r * .2, r * 1.05); g.lineWidth = Math.max(1, r * .15); g.stroke(); g.restore(); }

  // ---------- the twenty bosses ----------
  function buildBosses(A) {
    const B = (n, w, h, d, t) => A('boss' + n, w, h, d, { top: t, s: 2.2 });
    B(1, 190, 170, g => { // Scrap-Bot Courier: a delivery bot with parcels strapped on
      plate(g, [[40, -50], [74, -56], [84, -20], [74, 24], [46, 20]], '#8a5a34', 'b'); seam(g, [[42, -16], [82, -20]]); seam(g, [[60, -54], [60, 22]], true, '#e8c58c', 3); plate(g, [[60, 24], [76, 26], [70, 60], [62, 60]], STEEL, 'b');
      plate(g, [[0, -72], [30, -66], [46, -34], [42, 26], [26, 52], [0, 58]], '#5d6684'); plate(g, [[0, -46], [24, -42], [28, -4], [0, 4]], '#2a2f45'); hazard(g, 0, 18, 58, 10, false); plate(g, [[0, 28], [18, 28], [12, 48], [0, 52]], '#d9a520'); vents(g, 0, -38, 36, 5, false, 6); }, g => { lamp(g, 12, 12 - 24, 5, RED, true); lamp(g, 66, 60, 4, '#ff8a2e', true); });
    B(2, 230, 190, g => { // Wok-Burner Heavy
      plate(g, [[60, -40], [92, -52], [106, -14], [98, 34], [70, 44]], '#7c2b26', 'b'); vents(g, 84, -26, 24, 6); plate(g, [[74, 40], [94, 36], [90, 74], [78, 74]], STEEL, 'b');
      disc(g, 0, 0, 76, '#3a3340'); disc(g, 0, 0, 62, '#6b2a22'); disc(g, 0, 0, 50, '#1a1118'); for (let i = 0; i < 8; i++) { g.save(); g.rotate(i * TAU / 8); neon(g, [[0, 30], [0, 44]], '#ff8a2e', false, 3); g.restore(); } plate(g, [[0, -88], [22, -84], [30, -66], [0, -60]], '#c9992a'); plate(g, [[0, 60], [20, 62], [12, 86], [0, 90]], '#c9992a'); }, g => { lamp(g, 0, 0, 13, '#ff7a1e'); lamp(g, 84, 74, 5, '#ff7a1e', true); });
    B(3, 260, 170, g => { // Gantry Crusher
      plate(g, [[0, -66], [118, -66], [122, -40], [0, -34]], '#b8761e'); hazard(g, 62, -50, 80, 12); plate(g, [[84, -34], [116, -34], [120, 40], [104, 72], [82, 44]], STEEL, 'b'); plate(g, [[82, 44], [104, 72], [94, 80], [70, 58]], '#8b93ad', 'b');
      plate(g, [[0, -46], [38, -42], [48, 0], [36, 44], [0, 56]], '#4a4360'); plate(g, [[0, -20], [22, -16], [24, 16], [0, 24]], '#1e1a2c'); vents(g, 34, -20, 14, 5); }, g => { lamp(g, 0, 2, 9, '#ffb02e'); lamp(g, 100, -4, 5, RED, true); });
    B(4, 150, 160, g => { // Sluice Viper head
      plate(g, [[24, -40], [62, -58], [70, -18], [48, 20], [30, 26]], '#175f5a', 'b'); neon(g, [[62, -56], [69, -18], [48, 20]], '#5affd6'); plate(g, [[0, -66], [26, -56], [38, -14], [30, 34], [14, 62], [0, 58]], '#26897c'); plate(g, [[0, -44], [14, -36], [16, 6], [0, 16]], '#0f3a3d'); plate(g, [[8, 44], [18, 46], [13, 74]], '#e8f4ee', 'b', 1.4); }, g => { lamp(g, 19, 20, 6, '#ffd23c', true); lamp(g, 0, -14, 5, '#5affd6'); });
    B(5, 220, 190, g => { // Pawn-Broker Rig
      disc(g, 74, 8, 30, '#c9952a', true); credGlyph(g, 74, 8, 18, '#4a3208'); credGlyph(g, -74, 8, 18, '#4a3208'); plate(g, [[30, -56], [66, -44], [72, -22], [40, -12]], '#6d2a78', 'b'); plate(g, [[0, -84], [28, -76], [44, -40], [40, 28], [20, 60], [0, 66]], '#8a3594'); plate(g, [[0, -50], [24, -44], [26, 4], [0, 10]], '#291036'); disc(g, 0, 52, 24, '#c9952a'); credGlyph(g, 0, 52, 14, '#4a3208'); neon(g, [[30, -72], [44, -40], [40, 26]], PINK); }, g => { lamp(g, 12, -22, 6, PINK, true); lamp(g, 74, 44, 4, GOLD, true); });
    B(6, 270, 200, g => { // Dockloader Mech
      plate(g, [[56, -62], [112, -58], [126, -20], [122, 24], [70, 18]], '#d08c1a', 'b'); hazard(g, 94, -36, 46, 10); plate(g, [[88, 20], [120, 20], [120, 84], [108, 90], [108, 44], [98, 44], [98, 90], [88, 84]], '#6e7793', 'b'); plate(g, [[0, -84], [44, -76], [62, -36], [56, 30], [30, 58], [0, 62]], '#4b5270'); plate(g, [[0, -52], [30, -46], [32, -6], [0, 0]], '#1c2136'); vents(g, 0, 12, 60, 6, false, 6); }, g => { lamp(g, 16, -26, 7, TEAL, true); lamp(g, 104, 0, 5, RED, true); lamp(g, 0, 56, 5, '#ff8a2e'); });
    B(7, 180, 180, g => { // Rivet Swarm Core
      for (let i = 0; i < 10; i++) { g.save(); g.rotate(i * TAU / 10); plate(g, [[0, -84], [10, -72], [12, -48], [0, -44]], i % 2 ? '#7a8f3a' : '#59632e', 'm'); g.restore(); } disc(g, 0, 0, 56, '#4a4a3a'); for (let i = 0; i < 12; i++) disc(g, Math.cos(i * TAU / 12) * 46, Math.sin(i * TAU / 12) * 46, 5, '#b8b094'); disc(g, 0, 0, 32, '#1d2414'); }, g => { lamp(g, 0, 0, 14, '#9dff4a'); });
    B(8, 170, 260, g => { // Express Splitter: a bullet train
      plate(g, [[44, -80], [70, -70], [74, 60], [50, 84]], '#3d2f7a', 'b'); neon(g, [[72, -66], [74, 56]], TEAL); plate(g, [[0, -122], [40, -116], [52, -90], [52, 60], [34, 104], [0, 124]], '#dfe5f7'); plate(g, [[0, -96], [34, -92], [36, 40], [0, 48]], '#4a3a9c'); plate(g, [[0, 52], [28, 48], [20, 88], [0, 100]], '#0e1630'); seam(g, [[44, -90], [46, 56], [32, 96]], true, PINK, 3); for (const y of [-80, -50, -20, 10]) plate(g, [[0, y], [22, y], [22, y + 16], [0, y + 16]], '#141030', 'm', 1.2); }, g => { lamp(g, 26, 92, 6, '#fff4c8', true); lamp(g, 60, 70, 4, TEAL, true); });
    B(9, 230, 210, g => { // Boiler Sovereign
      disc(g, 70, -10, 34, '#8a4a2a', true); disc(g, 70, -10, 20, '#2c1812', true); plate(g, [[56, 24], [88, 22], [80, 76], [64, 76]], '#5a5f78', 'b'); disc(g, 0, 0, 62, '#a85a2c'); for (const y of [-34, 0, 34]) seam(g, [[-58, y], [58, y]], false, 'rgba(20,8,8,.7)', 3); plate(g, [[0, -100], [12, -76], [26, -96], [36, -66], [0, -56]], '#e0b03a'); disc(g, 0, 6, 28, '#22100e'); }, g => { lamp(g, 0, 6, 13, '#ff6a1e'); lamp(g, 70, -10, 7, '#ff9a3c', true); lamp(g, 72, 76, 4, '#fff', true); });
    B(10, 240, 210, g => { // Broker's Jackal
      plate(g, [[40, -90], [64, -100], [62, -40], [44, -30]], '#b8328a', 'b'); plate(g, [[34, -30], [104, -56], [116, -14], [76, 26], [40, 32]], '#5a1f64', 'b'); neon(g, [[104, -54], [115, -14], [76, 26]], '#25d8ff'); plate(g, [[0, -60], [40, -54], [50, -10], [30, 36], [14, 92], [0, 98]], '#7c2a80'); plate(g, [[0, 30], [13, 34], [8, 84], [0, 90]], '#ffd52e'); plate(g, [[0, -40], [24, -34], [20, 6], [0, 14]], '#26102e'); }, g => { lamp(g, 25, 4, 7, '#ffd52e', true); lamp(g, 0, 86, 4, RED); });
    B(11, 200, 220, g => { // Tunnel Bore Drone
      plate(g, [[46, -80], [82, -66], [88, 0], [56, 14]], '#3b4a78', 'b'); vents(g, 68, -50, 22, 7); plate(g, [[0, -98], [42, -92], [54, -50], [54, 14], [0, 20]], '#56648f'); hazard(g, 0, 2, 100, 12, false); for (let i = 0; i < 6; i++) { const y = 12 + i * 15, w = 54 - i * 9; plate(g, [[0, y], [w, y], [w - 9, y + 20], [0, y + 24]], i % 2 ? '#8d97b8' : '#5c6484'); } }, g => { lamp(g, 24, -50, 8, RED, true); lamp(g, 0, 104, 4, '#c9f0ff'); });
    B(12, 260, 200, g => { // Smelter Bastion
      plate(g, [[60, -70], [116, -60], [124, 40], [100, 70], [64, 50]], '#59323a', 'b'); plate(g, [[80, -40], [108, -36], [108, 20], [80, 20]], '#1f0f12', 'b'); for (let i = 0; i < 4; i++) neon(g, [[82, -30 + i * 14], [106, -30 + i * 14]], '#ff6a1e', true, 3); plate(g, [[0, -86], [54, -78], [68, -20], [60, 44], [30, 74], [0, 80]], '#6d4048'); plate(g, [[0, -10], [40, -6], [32, 44], [0, 54]], '#1c0c10'); seam(g, [[10, -80], [16, -16]], true); }, g => { lamp(g, 0, 20, 17, '#ff7a1e'); lamp(g, 24, -44, 6, GOLD, true); lamp(g, 94, 66, 5, '#ff6a1e', true); });
    B(13, 230, 210, g => { // Signal Leech
      for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(s * 30, -40 + i * 24); g.quadraticCurveTo(s * (90 + i * 5), -80 + i * 34, s * (100 - i * 6), 10 + i * 26); g.lineWidth = 9; g.strokeStyle = INK; g.stroke(); g.lineWidth = 5.5; g.strokeStyle = '#6a3aa8'; g.stroke(); } plate(g, [[0, -96], [4, -94], [6, -60], [0, -58]], '#aab2cc'); disc(g, 0, -96, 7, RED); disc(g, 0, -10, 50, '#4a2a7c'); disc(g, 0, 0, 34, '#1c1036'); for (let i = 0; i < 9; i++) { g.save(); g.rotate(i * TAU / 9); plate(g, [[0, 32], [5, 26], [0, 14]], '#e6dcff', 'm', 1); g.restore(); } }, g => { lamp(g, 0, 0, 9, '#22f0a8'); for (let i = 0; i < 4; i++) lamp(g, 100 - i * 6, 10 + i * 26, 5, '#22f0a8', true); lamp(g, 0, -96, 6, RED); });
    B(14, 270, 190, g => { // Magnet Wrecker
      for (const s of [-1, 1]) { g.save(); g.translate(s * 88, 10); g.scale(s, 1); plate(g, [[-34, -50], [34, -50], [40, 0], [34, 62], [12, 62], [14, 4], [0, -16], [-14, 4], [-12, 62], [-34, 62], [-40, 0]], '#c22a4a', 's'); plate(g, [[-34, 42], [-12, 42], [-12, 62], [-34, 62]], '#e3e8f5', 's'); plate(g, [[12, 42], [34, 42], [34, 62], [12, 62]], '#e3e8f5', 's'); g.restore(); } plate(g, [[0, -76], [40, -68], [56, -24], [46, 32], [0, 54]], '#474c66'); plate(g, [[0, -40], [26, -34], [26, 6], [0, 14]], '#1b1e30'); hazard(g, 0, 28, 60, 9, false); }, g => { lamp(g, 0, -14, 10, '#9dff3c'); lamp(g, 65, 74, 4, '#9dff3c', true); });
    B(15, 280, 170, g => { // Tollgate Enforcer
      plate(g, [[50, -26], [132, -22], [134, -4], [50, 6]], '#e8ecfa', 'b'); for (let i = 0; i < 4; i++) plate(g, [[58 + i * 20, -24], [68 + i * 20, -24], [64 + i * 20, 2], [54 + i * 20, 2]], RED, 'b', .8); plate(g, [[108, -40], [136, -36], [136, 20], [110, 16]], '#3a4870', 'b'); plate(g, [[0, -76], [42, -68], [58, -30], [52, 34], [24, 66], [0, 72]], '#46598f'); plate(g, [[0, -48], [32, -42], [34, -14], [0, -8]], '#0d1530'); vents(g, 0, 6, 54, 5, false, 7); }, g => { lamp(g, 20, -28, 6, '#29d8ff', true); lamp(g, 24, -66, 5, RED); lamp(g, -24, -66, 5, '#3c6cff'); lamp(g, 122, 14, 6, GOLD, true); });
    B(16, 220, 220, g => { // Cryo Turbine
      disc(g, 0, 0, 98, '#33507a'); disc(g, 0, 0, 84, '#0d1830'); for (let i = 0; i < 9; i++) { g.save(); g.rotate(i * TAU / 9); plate(g, [[-4, -28], [10, -78], [26, -72], [10, -24]], '#9fd4f2', 's', 1.5); g.restore(); } disc(g, 0, 0, 32, '#4f7fb0'); for (let i = 0; i < 6; i++) { g.save(); g.rotate(i * TAU / 6 + .5); plate(g, [[0, -106], [12, -96], [10, -86], [0, -84]], '#dff4ff', 'm', 1.4); g.restore(); } }, g => lamp(g, 0, 0, 13, '#8fe6ff'));
    B(17, 220, 220, g => { // Cipher Sentinel
      const p = []; for (let i = 0; i < 6; i++) p.push([Math.sin(i * TAU / 6) * 92, Math.cos(i * TAU / 6) * 92]); plate(g, p, '#22306e', 's'); const q = p.map(([x, y]) => [x * .72, y * .72]); plate(g, q, '#0b1130', 's'); neon(g, [...q, q[0]], '#19d5ff', false, 2); g.font = '700 11px monospace'; g.fillStyle = '#19d5ff'; g.textAlign = 'center'; for (let y = -46; y < 52; y += 13) { let s = ''; const n = 11 - Math.abs(y) / 9; for (let i = 0; i < n; i++) s += Math.random() < .5 ? '0' : '1'; g.globalAlpha = .55; g.fillText(s, 0, y); } g.globalAlpha = 1; disc(g, 0, 0, 24, '#3a4fc0'); }, g => { lamp(g, 0, 0, 11, PINK); });
    B(18, 250, 170, g => { // Mirror Interceptor
      plate(g, [[14, -30], [60, -62], [120, -30], [96, 0], [116, 34], [54, 30], [20, 40]], '#a9c6e6', 'b'); plate(g, [[34, -28], [62, -46], [96, -26], [70, -4], [32, 4]], '#e9f7ff', 'b', 1.3); neon(g, [[60, -62], [120, -30], [96, 0], [116, 34]], '#ff3fae'); plate(g, [[0, -76], [16, -50], [24, 10], [12, 60], [0, 80]], '#7f9cc4'); plate(g, [[0, -40], [10, -24], [12, 16], [0, 34]], '#20284e'); }, g => { lamp(g, 0, 4, 7, '#ff3fae'); lamp(g, 70, 24, 5, '#5ff2ff', true); });
    B(19, 290, 220, g => { // Megacorp Warden
      plate(g, [[60, -80], [100, -96], [136, -50], [138, 30], [112, 88], [84, 64], [66, 10]], '#2f2b45', 'b'); plate(g, [[92, -74], [122, -44], [122, 20], [96, 28]], '#c9962a', 'b'); vents(g, 107, -34, 18, 7); plate(g, [[100, 60], [120, 50], [116, 100], [106, 100]], '#8d93ad', 'b'); plate(g, [[0, -104], [30, -94], [62, -54], [66, 14], [40, 64], [0, 84]], '#474360'); plate(g, [[0, -74], [26, -66], [38, -30], [30, -4], [0, 4]], '#15131f'); plate(g, [[0, 16], [30, 14], [20, 56], [0, 66]], '#d9a62c'); credGlyph(g, 0, 36, 13, '#3b2807'); neon(g, [[62, -54], [66, 14], [40, 64]], VIO); }, g => { lamp(g, 17, -34, 8, RED, true); lamp(g, 111, 98, 6, VIO, true); });
    B(20, 310, 250, g => { // Director's Sovereign
      for (let i = 0; i < 4; i++) plate(g, [[56 + i * 12, -60 + i * 22], [150 - i * 8, -96 + i * 40], [146 - i * 8, -66 + i * 42], [60 + i * 10, -24 + i * 22]], i % 2 ? '#b3862a' : '#4d1530', 'b'); neon(g, [[148, -94], [142, -64]], RED); neon(g, [[134, -18], [128, 16]], RED);
      plate(g, [[0, -96], [36, -88], [66, -40], [64, 34], [36, 84], [0, 112]], '#2c1626'); plate(g, [[0, -122], [10, -100], [24, -120], [32, -96], [46, -108], [44, -78], [0, -70]], '#f0bf3c'); plate(g, [[0, -54], [32, -46], [40, -6], [20, 22], [0, 28]], '#0f060d'); plate(g, [[0, 36], [30, 32], [22, 72], [0, 92]], '#e2ae34'); seam(g, [[48, -50], [50, 30], [32, 74]], true, GOLD, 2); neon(g, [[66, -40], [64, 34], [36, 84]], RED); }, g => { lamp(g, 18, -20, 8, RED, true); lamp(g, 0, 2, 5, RED); lamp(g, 0, 86, 7, GOLD); lamp(g, 0, -100, 5, TEAL); });
  }

  return { ART, buildArt, shade, INK, PINK, TEAL, GOLD, VIO, RED };
})();
