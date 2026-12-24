'use strict';

// Snake's rules, with no idea how it's drawn. The page calls step() on a
// timer and draws whatever comes back; the tests call it directly.
//
// Classic: hit a wall or yourself and it's over. Wrap-around: walls take you
// to the other side, so only your own tail can stop you. Every apple is worth
// more at faster speeds, and every fifth apple brings a golden one that
// disappears if you're too slow.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnakeEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SPEEDS = {
    chill: { label: 'Chill', ms: 210, mult: 1 },
    normal: { label: 'Normal', ms: 155, mult: 2 },
    fast: { label: 'Fast', ms: 112, mult: 3 }
  };
  const MODES = { classic: 'Classic', wrap: 'Wrap-around' };
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };
  const GOLD_TICKS = 55;
  // What each thing eaten is worth, before the speed's multiplier (the Points chart reads these too).
  const APPLE_POINTS = 10, STAR_POINTS = 50, STAR_EVERY = 5;

  function create({ cols = 20, rows = 20, mode = 'classic', speed = 'normal', rand = Math.random } = {}) {
    const x = Math.floor(cols / 2), y = Math.floor(rows / 2);
    const g = {
      cols, rows, rand,
      mode: MODES[mode] ? mode : 'classic',
      speed: SPEEDS[speed] ? speed : 'normal',
      snake: [{ x, y }, { x: x - 1, y }, { x: x - 2, y }],
      dir: 'right', queue: [], grow: 0,
      apples: 0, golds: 0, score: 0,
      food: null, gold: null,
      over: false, won: false, ticks: 0, events: []
    };
    g.food = emptyCell(g);
    return g;
  }

  const same = (a, b) => a && b && a.x === b.x && a.y === b.y;

  function emptyCell(g) {
    const taken = new Set(g.snake.map(s => s.y * g.cols + s.x));
    if (g.food) taken.add(g.food.y * g.cols + g.food.x);
    if (g.gold) taken.add(g.gold.y * g.cols + g.gold.x);
    const free = g.cols * g.rows - taken.size;
    if (free <= 0) return null;
    let n = Math.floor(g.rand() * free);
    for (let i = 0; i < g.cols * g.rows; i++) {
      if (taken.has(i)) continue;
      if (n-- === 0) return { x: i % g.cols, y: Math.floor(i / g.cols) };
    }
    return null;
  }

  // Queue a turn. Up to three quick presses are remembered, so a fast
  // down-left still works between ticks. You can't reverse into yourself.
  function turn(g, dir) {
    if (!DIRS[dir] || g.over) return false;
    const last = g.queue.length ? g.queue[g.queue.length - 1] : g.dir;
    if (dir === last || dir === OPPOSITE[last] || g.queue.length >= 3) return false;
    g.queue.push(dir);
    return true;
  }

  function die(g, why) {
    g.over = true;
    g.events.push(why);
    return g;
  }

  function step(g) {
    g.events = [];
    if (g.over) return g;
    if (g.queue.length) g.dir = g.queue.shift();
    const [dx, dy] = DIRS[g.dir];
    const head = g.snake[0];
    let x = head.x + dx, y = head.y + dy;
    if (g.mode === 'wrap') {
      x = (x + g.cols) % g.cols;
      y = (y + g.rows) % g.rows;
    } else if (x < 0 || y < 0 || x >= g.cols || y >= g.rows) {
      return die(g, 'wall');
    }
    // The tail moves out of the way this tick unless we're growing.
    const growing = g.grow > 0;
    const body = growing ? g.snake : g.snake.slice(0, -1);
    if (body.some(s => s.x === x && s.y === y)) return die(g, 'self');

    g.snake.unshift({ x, y });
    if (growing) g.grow--;
    else g.snake.pop();
    g.ticks++;

    const mult = SPEEDS[g.speed].mult;
    if (same(g.food, { x, y })) {
      g.apples++;
      g.score += APPLE_POINTS * mult;
      g.grow += 1;
      g.events.push('eat');
      g.food = null;
      g.food = emptyCell(g);
      if (g.apples % STAR_EVERY === 0 && !g.gold) {
        g.gold = emptyCell(g);
        if (g.gold) { g.gold.ttl = GOLD_TICKS; g.events.push('gold-appears'); }
      }
    } else if (g.gold && same(g.gold, { x, y })) {
      g.golds++;
      g.score += STAR_POINTS * mult;
      g.grow += 2;
      g.gold = null;
      g.events.push('gold');
    }
    if (g.gold && --g.gold.ttl <= 0) { g.gold = null; g.events.push('gold-gone'); }
    // Filled the whole board: nowhere left to put an apple.
    if (!g.food && !g.gold) { g.won = true; return die(g, 'won'); }
    return g;
  }

  // A little faster as the snake gets longer.
  function interval(g) {
    return Math.round(SPEEDS[g.speed].ms * Math.max(0.72, 1 - g.apples * 0.004));
  }

  // ---- a paused game -------------------------------------------------------------------
  // freeze() is the game as plain data, and thaw() makes a game of it again, or answers null for anything
  // that isn't a game this engine could have been in the middle of (the copy on a device can be edited).
  function freeze(g) {
    return {
      v: 1, cols: g.cols, rows: g.rows, mode: g.mode, speed: g.speed,
      snake: g.snake.map(s => [s.x, s.y]), dir: g.dir, queue: [...g.queue], grow: g.grow,
      apples: g.apples, golds: g.golds, score: g.score, ticks: g.ticks,
      food: g.food ? [g.food.x, g.food.y] : null,
      gold: g.gold ? [g.gold.x, g.gold.y, g.gold.ttl] : null
    };
  }
  function thaw(d, { cols = 20, rows = 20, rand = Math.random } = {}) {
    try {
      const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
      if (!d || d.v !== 1 || d.cols !== cols || d.rows !== rows) return null;
      if (![d.mode, d.speed, d.dir].every(v => typeof v === 'string')) return null;
      if (!Object.hasOwn(MODES, d.mode) || !Object.hasOwn(SPEEDS, d.speed) || !Object.hasOwn(DIRS, d.dir)) return null;
      const cells = cols * rows;
      const cell = c => Array.isArray(c) && whole(c[0], 0, cols - 1) && whole(c[1], 0, rows - 1);
      if (!Array.isArray(d.snake) || d.snake.length < 3 || d.snake.length > cells || !d.snake.every(cell)) return null;
      const taken = new Set(d.snake.map(c => c[1] * cols + c[0]));
      if (taken.size !== d.snake.length) return null;
      // Each piece sits next to the one before it (or across the wall from it, in Wrap-around).
      for (let i = 1; i < d.snake.length; i++) {
        let dx = Math.abs(d.snake[i][0] - d.snake[i - 1][0]), dy = Math.abs(d.snake[i][1] - d.snake[i - 1][1]);
        if (d.mode === 'wrap') { if (dx === cols - 1) dx = 1; if (dy === rows - 1) dy = 1; }
        if (dx + dy !== 1) return null;
      }
      if (!Array.isArray(d.queue) || d.queue.length > 3 || !d.queue.every(q => typeof q === 'string' && Object.hasOwn(DIRS, q))) return null;
      if (!whole(d.grow, 0, cells) || !whole(d.apples, 0, cells) || !whole(d.golds, 0, cells) || !whole(d.ticks, 0, 1e9)) return null;
      // The points are what the apples and stars paid, and the snake is as long as what it ate.
      const mult = SPEEDS[d.speed].mult;
      if (d.score !== (d.apples * APPLE_POINTS + d.golds * STAR_POINTS) * mult) return null;
      if (d.snake.length + d.grow !== 3 + d.apples + d.golds * 2) return null;
      if (d.golds > Math.floor(d.apples / STAR_EVERY)) return null;
      if (d.food !== null && (!cell(d.food) || taken.has(d.food[1] * cols + d.food[0]))) return null;
      if (d.gold !== null && (!cell(d.gold) || taken.has(d.gold[1] * cols + d.gold[0]) || !whole(d.gold[2], 1, GOLD_TICKS))) return null;
      if (d.food && d.gold && d.food[0] === d.gold[0] && d.food[1] === d.gold[1]) return null;
      if (!d.food && !d.gold) return null;
      return {
        cols, rows, rand, mode: d.mode, speed: d.speed,
        snake: d.snake.map(c => ({ x: c[0], y: c[1] })), dir: d.dir, queue: [...d.queue], grow: d.grow,
        apples: d.apples, golds: d.golds, score: d.score,
        food: d.food ? { x: d.food[0], y: d.food[1] } : null,
        gold: d.gold ? { x: d.gold[0], y: d.gold[1], ttl: d.gold[2] } : null,
        over: false, won: false, ticks: d.ticks, events: []
      };
    } catch { return null; }
  }

  return { SPEEDS, MODES, DIRS, create, turn, step, interval, GOLD_TICKS, APPLE_POINTS, STAR_POINTS, STAR_EVERY, freeze, thaw };
});
