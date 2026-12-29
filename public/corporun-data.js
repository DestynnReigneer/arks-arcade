'use strict';

// Corpo Run's levels, bosses and numbers, with nothing in it that needs a page, so the tests and the Points chart
// (points.js) read the same numbers the game plays with. The game itself is in corporun.js.

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CorpoData = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const TAU = Math.PI * 2, H = 900;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const rnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
  const pick = a => a[Math.floor(Math.random() * a.length)];
  function seeded(s) { return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

  // ---------- the twenty districts ----------
  // ground: 0 highway, 1 wet alley, 2 canal, 3 rails, 4 metal deck, 5 plaza
  // pal: main neon, second neon, accent, shadow color
  const LEVELS = [
    { name: 'Drip Alley', tag: 'BACK ALLEY', kind: 'alley', ground: 1, road: .50, tall: 330, rain: 1, pal: ['#ff2f8e', '#18e0d0', '#ffc93c', '#150d22'], foes: ['gnat', 'kite'] },
    { name: 'Noodle Roofs', tag: 'BACK ALLEY', kind: 'market', ground: 1, road: .56, tall: 240, rain: 0, pal: ['#ff5a4e', '#ffb52e', '#1fe3d2', '#1c0f1e'], foes: ['gnat', 'kite', 'cruiser'] },
    { name: 'Rust Viaduct', tag: 'INDUSTRIAL', kind: 'rail', ground: 3, road: .62, tall: 220, rain: 0, pal: ['#e0529a', '#ff8a3c', '#26cfd0', '#1a1020'], foes: ['gnat', 'kite', 'cruiser', 'mine'] },
    { name: 'Storm Conduit', tag: 'STORM DRAIN', kind: 'canal', ground: 2, road: .64, tall: 200, rain: 1, pal: ['#14d6c0', '#8a4dff', '#ff3f98', '#08131d'], foes: ['gnat', 'splitter', 'kite'] },
    { name: 'Wet Neon Strip', tag: 'NEON BAZAAR', kind: 'market', ground: 5, road: .56, tall: 260, rain: 0, pal: ['#ff2f8e', '#a34dff', '#ffd23c', '#180b26'], foes: ['kite', 'cruiser', 'spindle'] },
    { name: 'Freight Yard 9', tag: 'INDUSTRIAL', kind: 'yard', ground: 0, road: .60, tall: 210, rain: 0, pal: ['#ffb02e', '#18cfd6', '#ff3f86', '#14121f'], foes: ['cruiser', 'gnat', 'mine', 'splitter'] },
    { name: 'Dumpster Trench', tag: 'BACK ALLEY', kind: 'alley', ground: 1, road: .66, tall: 420, rain: 0, pal: ['#c44dff', '#8dff4a', '#ff6a5a', '#14101f'], foes: ['kite', 'spindle', 'gnat'] },
    { name: 'Mag-Rail Gutter', tag: 'MAG-TRANSIT', kind: 'tunnel', ground: 3, road: .46, tall: 400, rain: 0, pal: ['#8a4dff', '#19e5e8', '#ff3f98', '#0c0a1c'], foes: ['gnat', 'splitter', 'cruiser', 'kite'] },
    { name: 'Steam Stacks', tag: 'INDUSTRIAL', kind: 'stacks', ground: 4, road: .54, tall: 380, rain: 0, pal: ['#ff7a3c', '#ff3f98', '#23e0d6', '#1a0e1a'], foes: ['kite', 'mine', 'spindle', 'gnat'] },
    { name: 'Black-Market Overpass', tag: 'NEON BAZAAR', kind: 'market', ground: 0, road: .60, tall: 340, rain: 1, pal: ['#ff2fb4', '#ffd52e', '#25d8ff', '#1a0a26'], foes: ['cruiser', 'spindle', 'kite'] },
    { name: 'Abandoned Metro', tag: 'MAG-TRANSIT', kind: 'tunnel', ground: 3, road: .54, tall: 250, rain: 0, pal: ['#3f7bff', '#ff3f6e', '#c9f0ff', '#090d1e'], foes: ['splitter', 'cruiser', 'mine', 'kite'] },
    { name: 'Slag Foundry', tag: 'INDUSTRIAL', kind: 'stacks', ground: 4, road: .58, tall: 360, rain: 1, pal: ['#ff6a1e', '#ff2f5e', '#ffd23c', '#180c12'], foes: ['gnat', 'spindle', 'splitter', 'cruiser'] },
    { name: 'Broken Antennae', tag: 'BACK ALLEY', kind: 'alley', ground: 1, road: .54, tall: 460, rain: 0, pal: ['#b04dff', '#22f0a8', '#ff2f8e', '#100b20'], foes: ['kite', 'spindle', 'cruiser', 'gnat'] },
    { name: 'Neon Scrapyard', tag: 'INDUSTRIAL', kind: 'yard', ground: 4, road: .58, tall: 330, rain: 0, pal: ['#ff3f98', '#9dff3c', '#ff9f2e', '#170d1a'], foes: ['mine', 'cruiser', 'splitter', 'kite'] },
    { name: 'Skybridge Slums', tag: 'NEON BAZAAR', kind: 'rail', ground: 1, road: .50, tall: 400, rain: 1, pal: ['#ff5a7a', '#29d8ff', '#ffd23c', '#120b24'], foes: ['spindle', 'splitter', 'kite', 'gnat'] },
    { name: 'Cooling Towers', tag: 'CORPO SPIRE', kind: 'stacks', ground: 4, road: .62, tall: 290, rain: 0, pal: ['#5cc8ff', '#b04dff', '#ffffff', '#0a1122'], foes: ['cruiser', 'spindle', 'mine', 'gnat'] },
    { name: 'Data Vaults', tag: 'CORPO SPIRE', kind: 'yard', ground: 4, road: .56, tall: 480, rain: 1, pal: ['#19d5ff', '#7a5cff', '#ff3f98', '#070d20'], foes: ['kite', 'cruiser', 'spindle', 'splitter'] },
    { name: 'Glass Causeway', tag: 'CORPO SPIRE', kind: 'canal', ground: 2, road: .60, tall: 480, rain: 0, pal: ['#ff3fae', '#5ff2ff', '#ffe08a', '#0d0c22'], foes: ['cruiser', 'spindle', 'kite', 'mine'] },
    { name: 'Spire Gantries', tag: 'CORPO SPIRE', kind: 'spire', ground: 5, road: .52, tall: 520, rain: 0, pal: ['#ffcf5c', '#a34dff', '#ffffff', '#140d20'], foes: ['spindle', 'splitter', 'cruiser', 'kite', 'gnat'] },
    { name: 'Apex Crown', tag: 'CORPO SPIRE', kind: 'spire', ground: 5, road: .60, tall: 520, rain: 1, pal: ['#ff1f5e', '#ffcf5c', '#23e0d6', '#160812'], foes: ['cruiser', 'spindle', 'kite', 'splitter', 'mine', 'gnat'] }
  ];

  // Boss health: levels 1-10 carry 30% extra, 11-15 carry 40% extra, 16-20 are set directly.
  function bossHP(n) {
    if (n <= 10) return Math.round((360 + n * 170) * 1.3);
    if (n <= 15) return Math.round((360 + n * 170) * 1.4);
    if (n < 20) return 4150 + (n - 16) * 250;
    return 5200;
  }
  // Guns grow over the first ten levels, so there is always something to look forward to.
  function gunCap(n) {
    return Math.min(5, 2 + Math.floor((n - 1) / 3));
  }

  // move: sway, strafe (fast side to side), slam (drops on you), snake (with a body), train, orbit
  const BOSS = [null,
    { name: 'Scrap-Bot Courier', line: 'Your package has arrived.', move: 'sway', guns: [0], atk: ['fan', 'gnats', 'bombs'] },
    { name: 'Wok-Burner Heavy', line: 'Extra spicy. No refunds.', move: 'sway', guns: [-84, 84], atk: ['ring', 'shotgun', 'spiral'] },
    { name: 'Gantry Crusher', line: 'Watch your head.', move: 'slam', guns: [-100, 100], atk: ['fan', 'wall', 'stream'] },
    { name: 'Sluice Viper', line: 'Something is moving in the water.', move: 'snake', body: 9, guns: [0], atk: ['curtain', 'fan', 'ring'] },
    { name: 'Pawn-Broker Rig', line: 'Everything has a price.', move: 'strafe', guns: [-74, 74], atk: ['bombs', 'gears', 'shotgun'] },
    { name: 'Dockloader Mech', line: 'It lifts forty tons. You weigh two.', move: 'slam', guns: [-104, 104], atk: ['mines', 'stream', 'wall'] },
    { name: 'Rivet Swarm Core', line: 'The trash learned to fight back.', move: 'orbit', orbit: 6, guns: [0], atk: ['gnats', 'ring', 'petals'] },
    { name: 'Express Splitter', line: 'This train makes no stops.', move: 'train', body: 5, guns: [0], atk: ['columns', 'fan', 'stream'] },
    { name: 'Boiler Sovereign', line: 'The gauge is way past the red.', move: 'sway', guns: [-72, 72], atk: ['spiral', 'bombs', 'rain'] },
    { name: "Broker's Jackal", line: 'It already sold your parts.', move: 'strafe', guns: [-25, 25], atk: ['shotgun', 'missiles', 'cross'] },
    { name: 'Tunnel Bore Drone', line: 'It digs, and you\'re in the way.', move: 'slam', guns: [0], atk: ['bounce', 'columns', 'gears'] },
    { name: 'Smelter Bastion', line: 'Everything melts here.', move: 'sway', guns: [-94, 94], atk: ['sweep', 'bombs', 'petals'] },
    { name: 'Signal Leech', line: 'It\'s been listening to you.', move: 'orbit', orbit: 5, guns: [0], atk: ['curtain', 'twinBeam', 'missiles'] },
    { name: 'Magnet Wrecker', line: 'Your ship is mostly metal. So sorry.', move: 'strafe', pull: 1, guns: [-65, 65], atk: ['gears', 'mines', 'wall'] },
    { name: 'Tollgate Enforcer', line: 'Exact change only.', move: 'sway', guns: [-122, 122], atk: ['columns', 'wall', 'stream'] },
    { name: 'Cryo Turbine', line: 'Time to chill. Watch the blades.', move: 'orbit', orbit: 0, guns: [0], spin: 1.4, atk: ['spiral', 'petals', 'cross'] },
    { name: 'Cipher Sentinel', line: 'Access denied.', move: 'sway', orbit: 8, guns: [0], atk: ['bits', 'sweep', 'ring'] },
    { name: 'Mirror Interceptor', line: 'It flies like you do.', move: 'mirror', twin: 1, guns: [-70, 70], atk: ['stream', 'bounce', 'fan'] },
    { name: 'Megacorp Warden', line: 'Security has been called.', move: 'slam', guns: [-111, 111], atk: ['missiles', 'twinBeam', 'shotgun', 'spiral'] },
    { name: "Director's Sovereign", line: 'The board has voted. You lose.', move: 'sway', guns: [-130, 130], atk: ['curtain', 'columns', 'petals', 'missiles', 'sweep'] }
  ];

  // ---------- what everything pays ----------
  // Every number but `clean` is multiplied by the multiplier, up to `maxMult`.
  const PAY = {
    foes: { gnat: 100, kite: 150, mine: 150, splitter: 300, spindle: 400, cruiser: 600, hauler: 1500, missile: 50 },
    creds: { 1: 50, 5: 250, 25: 1250 },
    pickup: 500,
    boss: n => 5000 + n * 1500,
    clean: 25000,
    maxMult: 5
  };
  return { TAU, H, clamp, lerp, rnd, pick, seeded, hex, LEVELS, bossHP, gunCap, BOSS, PAY };
});
