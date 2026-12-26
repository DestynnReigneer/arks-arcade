'use strict';

// What the home page's easter eggs look like and say (eggs.js decides when). Everything is drawn here from rows of
// letters, and moves with the browser's own animations, so there's nothing to run between them. Each one takes itself
// off the page when it's over. For someone who turned Movement off, each has a version that stands still.

(function (root, factory) {
  const words = factory();
  if (typeof module === 'object' && module.exports) module.exports = words;
  else root.EggShow = Object.assign(words, words.start());
})(typeof self !== 'undefined' ? self : this, function () {
  // One hint for each egg a bottle can tell about, named the way it's kept with the person's settings.
  const HINTS = {
    ship: 'Look up. Not every ship needs water.',
    light: 'When all four numbers match, the lighthouse wakes.',
    tower: 'Wake everyone up fast, and someone ends up on top.',
    crab: 'There’s a crab who loves triplets. Check your score.',
    wave: 'Don’t tap the spinning logo. Hold on tight.'
  };

  const JOKES = [
    ['What does a shark eat at the arcade?', 'Fish and microchips!'],
    ['Why don’t pirates play the claw machine?', 'They brought their own hook.'],
    ['Why did the snake bring a ruler to the game?', 'It wanted to see how long it could last.'],
    ['Why was the robot so full after lunch?', 'It had a mega bite.'],
    ['Why did the slime win the dance-off?', 'Nobody could get it off the floor.'],
    ['What’s a bat’s favorite part of the arcade?', 'Just hanging out.'],
    ['Why did the knight fall asleep in the middle of the game?', 'It was a long knight.'],
    ['Why did the crab get sent home from the arcade?', 'It kept pinching the tokens.'],
    ['What did the brick say when the ball came back?', 'You again? You crack me up.'],
    ['Why can’t the chess king ever relax?', 'Somebody is always checking on him.'],
    ['How does a dinosaur say sorry?', 'I’m so-saur-y.'],
    ['Why did the dinosaur listen to the cactus?', 'It made a good point.'],
    ['Why was the crossword in such a bad mood?', 'It was full of cross words.'],
    ['Why did the number 9 get lost in the sudoku?', 'It couldn’t find its place.'],
    ['How did the train get so good at the game?', 'It had lots of training.'],
    ['Why did the race car need a nap?', 'It was completely exhausted.'],
    ['Why was the rocket smiling on its last day of work?', 'It loves getting fired.'],
    ['Why did the bucket go to the nurse?', 'It was looking a little pail.'],
    ['Why did the baseball pack a suitcase?', 'It was hoping to leave the park.'],
    ['Why did the lock feel so much better after the game?', 'Somebody finally got it to open up.'],
    ['What kind of bug wins every word game?', 'A spelling bee.'],
    ['What did the prize wheel say at the end of the night?', 'My head is spinning.'],
    ['Why did the tower win every argument?', 'It always had the high ground.'],
    ['Why did the coin jump into the machine?', 'It just made cents.'],
    ['What button does a ghost press to go faster?', 'The boo-st button.'],
    ['Why was the controller so annoyed?', 'Everybody kept pushing its buttons.'],
    ['Why did the player bring a ladder to the arcade?', 'To reach the high score.'],
    ['How does an octopus celebrate a win?', 'With a high eight.'],
    ['Why did the fish quit the card game?', 'Everybody kept telling it to go fish.'],
    ['What do cows play at parties?', 'Moo-sical chairs.'],
    ['Why did the chicken cross the arcade?', 'It was her turn on the other side.'],
    ['Why did the lighthouse get such good grades?', 'It was very bright.'],
    ['What happened when the ship heard a good joke?', 'It went overboard laughing.'],
    ['Why did the duck get kicked out of the quiz?', 'It kept quacking up.'],
    ['Why does the robot always lose at hide-and-seek?', 'It can’t stop beeping.'],
    ['Why did the puzzle go to bed early?', 'It was falling to pieces.']
  ];

  // The next joke: one this device hasn't had yet, until it has had them all. seen: the numbers of the ones it had.
  // -> { n, seen } to keep. The last one is never told twice in a row.
  function nextJoke(seen, random = Math.random) {
    const had = (Array.isArray(seen) ? seen : []).filter(n => Number.isInteger(n) && n >= 0 && n < JOKES.length);
    const round = new Set(had).size >= JOKES.length ? had.slice(-1) : had;
    const left = JOKES.map((_, n) => n).filter(n => !round.includes(n));
    const n = left[Math.floor(random() * left.length)];
    return { n, seen: [...round, n] };
  }
  // The hint a bottle brings: for an egg this page has, that this person hasn't found. null when there's none.
  function pickHint(here, found, random = Math.random) {
    const left = here.filter(n => HINTS[n] && !found.includes(n));
    return left.length ? left[Math.floor(random() * left.length)] : null;
  }

  const ART = {
    ship: ['..........PPPP........', '..........LPPP........', '.......WWWLWWWW.......', '......WWWWLWWWWV......', '......WWWWLWWWWWV.....', '......WWWWLWWWWWV.....', '.......WWWLWWWWV......', '.....WWWWWLWWWWWWV....', '....WWWNWWLWWWNWWWV...', '....WWNNNWLWWNNNWWV...', '....WWWNWWLWWWNWWWV...', '.....WWWWWLWWWWWWV....', '..........L...........', 'BB........L.........BB', 'BBBBBBBBBBBBBBBBBBBBB.', '.BTTTTTTTTTTTTTTTTTB..', '..BBYBBBYBBBYBBBYBB...', '...DBBBBBBBBBBBBBD....', '....DDDDDDDDDDDDD.....'],
    bottle: ['...FF...', '...FF...', '..CCCC..', '...CC...', '..CWWC..', '.CWEEWC.', '.CEEEEC.', '.CEFFEC.', '.CEEEEC.', '.CEFFEC.', '.CEEEEC.', '.CCCCCC.', '..CCCC..'],
    light: ['.....PP.....', '....PPPP....', '...PPPPPP...', '...KYYYYK...', '...KYYYYK...', '...KYYYYK...', '..KKKKKKKK..', '...WWWWWV...', '...WWWWWV...', '...PPPPPP...', '...PPPPPP...', '..WWWWWWWV..', '..WWWWWWWV..', '..PPPPPPPP..', '..PPPPPPPP..', '.WWWWWWWWWV.', '.WWWWWWWWWV.', '.PPPPKKPPPP.', '.PPPPKKPPPP.', '.WWWWKKWWWV.', 'GGGGGGGGGGGG', 'GGGGGGGGGGGG'],
    chest: ['.BBBBBBBBBB.', 'BBBBBBBBBBBB', 'BBBBBBBBBBBB', 'YYYYYYYYYYYY', 'BBBBBYYBBBBB', 'BBBBBYYBBBBB', 'BBBBBBBBBBBB', 'DDDDDDDDDDDD'],
    chestOpen: ['.BBBBBBBBBB.', 'BDDDDDDDDDDB', 'BDDDDDDDDDDB', '.YYEYYYEYYY.', 'YYYYYYYYYYYY', 'BBBBBYYBBBBB', 'BBBBBYYBBBBB', 'BBBBBBBBBBBB', 'DDDDDDDDDDDD']
  };

  function start() {
    const K = window.EggKit, { el, wait, still, picture, sound, sparks, found } = K;
    const $ = id => document.getElementById(id);
    const tv = document.documentElement.classList.contains('tv');
    const play = (e, frames, ms, more = {}) => e.animate(frames, { duration: ms, easing: 'ease-in-out', fill: 'both', ...more }).finished.catch(() => {});
    const pixel = () => (tv ? 2.8 : window.innerWidth < 500 ? 2.3 : 2.7);
    const pals = () => [...document.querySelectorAll('.pal')].filter(p => p.getClientRects().length);

    // A see-through layer as big as the page. It never takes a tap; an egg that can be pressed takes its own.
    function layer(cls = '') {
      const z = K.zoom(), b = document.body.getBoundingClientRect(), box = el('div', `egg-layer ${cls}`);
      box.style.left = `${-b.left / z}px`;
      box.style.width = `${document.documentElement.clientWidth / z}px`;
      document.body.appendChild(box);
      return box;
    }
    // Where something is, in the layer's own measure.
    function at(e, box) {
      const z = K.zoom(), r = e.getBoundingClientRect(), b = box.getBoundingClientRect();
      const x = (r.left - b.left) / z, y = (r.top - b.top) / z, w = r.width / z, h = r.height / z;
      return { x, y, w, h, r: x + w, b: y + h };
    }
    // The same for its words alone (a centered line is as wide as the page).
    const textAt = (e, box) => { const r = document.createRange(); r.selectNodeContents(e); return at(r, box); };

    // Beside INSERT COIN, clear of it and of the friends under it; on a TV, beside the page's title.
    // far: how much of the page's width to go out from the middle, when there's room.
    function topSpot(box, w, far) {
      const wide = document.documentElement.clientWidth / K.zoom();
      if (tv) {
        const t = textAt(document.querySelector('.tv-title'), box);
        return { x: t.r + 40 + w / 2 + (far > 0.3 ? 70 : 0), y: t.b + 4 };
      }
      const coin = textAt($('insertCoin'), box), marquee = at(document.querySelector('.marquee'), box);
      const row = [...$('spriteRow').children].filter(p => p.getClientRects().length).map(p => at(p, box));
      const near = Math.max(coin.r + 16 + w / 2, coin.x + coin.w / 2 + far * Math.min(wide, 680)), most = wide - w / 2 - 6;
      const x = Math.max(near, ...row.map(p => p.r + 10 + w / 2));
      if (x <= most) return { x, y: marquee.b };
      // Many friends in the row: it stays above them.
      return { x: Math.min(near, most), y: Math.min(...row.map(p => p.y)) - 4 };
    }

    // How big one of its pixels is there: smaller where the top bar is close above, so its top isn't under the bar.
    function fitting(box, rows, foot) {
      const bar = document.querySelector('.ah');
      return bar ? Math.max(1.6, Math.min(pixel(), (foot - at(bar, box).b - 6) / rows)) : pixel();
    }

    // ---- the card a note or a joke is on ---------------------------------------------------------
    // Closed by its ✕, a tap anywhere, Escape or Back. The focus goes back where it was.
    function card(cls, label, back) {
      const veil = el('div', `egg-veil ${cls}`), box = el('div', 'egg-card'), x = el('button', 'egg-x', '✕');
      veil.setAttribute('role', 'dialog');
      veil.setAttribute('aria-modal', 'true');
      veil.setAttribute('aria-label', label);
      x.type = 'button'; x.title = 'Close'; x.setAttribute('aria-label', 'Close');
      box.appendChild(x);
      veil.appendChild(box);
      const opened = performance.now();
      let entry = false, shut;
      const closed = new Promise(ok => { shut = ok; });
      try { history.pushState({ egg: 1 }, ''); entry = true; } catch { /* Back leaves the page, then */ }
      function close() {
        if (!veil.isConnected) return;
        window.removeEventListener('popstate', pop);
        window.removeEventListener('keydown', key, true);
        if (entry) { entry = false; history.back(); }
        veil.remove();
        if (back && back.isConnected) back.focus({ preventScroll: true });
        shut();
      }
      const pop = () => { entry = false; close(); };
      const key = e => {
        // (A key still held from pressing the egg mustn't close its card.)
        if (e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopImmediatePropagation(); return; }
        if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
        if (e.key === 'Tab') { e.preventDefault(); x.focus({ preventScroll: true }); }
      };
      window.addEventListener('popstate', pop);
      window.addEventListener('keydown', key, true);
      // (The second half of a double tap on the egg doesn't close it either.)
      veil.addEventListener('click', () => { if (performance.now() - opened > 450) close(); });
      document.body.appendChild(veil);
      x.focus({ preventScroll: true });
      return { box, closed, open: () => veil.isConnected };
    }

    // Who had the highlight before an egg took it, so it can go back there. (null: nobody did.)
    function before(egg) {
      let last = null;
      egg.addEventListener('focus', e => { last = e.relatedTarget || last; });
      return () => (last && last.isConnected ? last : null);
    }

    // ---- 1. message in a bottle --------------------------------------------------------------------
    async function hint() {
      const here = ['ship', 'light', 'crab'];
      if (pals().length > 1) here.push('tower');
      if (document.querySelector('#footLogo.holdable')) here.push('wave');
      return pickHint(here, await K.foundOf(here));
    }
    async function bottle() {
      if (!await hint()) return;   // they've found everything
      const sea = el('div', 'egg-sea'), b = el('button', 'egg-bottle');
      sea.classList.toggle('alone', !document.querySelector('#footLogo img'));
      b.type = 'button';
      b.setAttribute('aria-label', 'A message in a bottle');
      b.innerHTML = picture(ART.bottle, tv ? 4 : 3.4);
      sea.append(b, el('div', 'egg-water'));
      $('chin').appendChild(sea);
      const from = before(b);
      // It drifts in the first time it's on the screen, and only bobs while it is.
      const seen = new IntersectionObserver(([q]) => { sea.classList.toggle('in', q.isIntersecting); if (q.isIntersecting) sea.classList.add('here'); }, { threshold: 0.3 });
      seen.observe(sea);
      const leave = async () => { seen.disconnect(); if (!still()) await play(sea, [{ opacity: 1 }, { opacity: 0 }], 900); sea.remove(); };
      let opening = false;
      b.addEventListener('click', async () => {
        if (opening) return;
        opening = true;
        // Asked again: someone else may be playing on this device now, or they found it since.
        const name = await hint().catch(() => null);
        if (!name) { leave(); return; }
        sound(B => { B.tone([260, 900], 0.09, { type: 'sine', volume: 0.16 }); B.bell(1175, { volume: 0.05, delay: 0.16 }); });
        const c = card('egg-note', `A message in a bottle: ${HINTS[name]}`, from()), roll = el('div', 'egg-paper');
        roll.append(el('p', 'egg-hint', HINTS[name]));
        c.box.appendChild(roll);
        leave();
      });
    }

    // ---- 2. the flying ship -------------------------------------------------------------------------
    async function ship() {
      const box = layer(), b = el('button', 'egg-ship'), spot = topSpot(box, 22 * pixel(), 0.26), px = fitting(box, 19, spot.y), w = 22 * px, h = 19 * px;
      b.type = 'button';
      b.setAttribute('aria-label', 'A flying ship');
      b.innerHTML = `<span class="egg-trail"></span><span class="egg-bob">${picture(ART.ship, px)}<i class="egg-anchor"></i></span>`;
      b.style.cssText = `left:${spot.x - w / 2}px;top:${spot.y - h}px;width:${w}px;height:${h}px`;
      const from = before(b), calm = still();
      b.disabled = true;           // it can be pressed once it has stopped
      box.appendChild(b);
      if (!calm) {
        b.classList.add('sailing');
        await play(b, [{ transform: `translateX(${-(spot.x + w)}px)` }, { transform: 'none' }], 3400, { easing: 'cubic-bezier(.3,.1,.3,1)' });
      }
      b.classList.remove('sailing');
      b.disabled = false;
      const pressed = await new Promise(done => {
        b.addEventListener('click', () => done(true), { once: true });
        // It waits 10 seconds, and a little longer for someone who's on it right then.
        (async () => { await wait(10000); for (let i = 0; i < 20 && b.matches(':hover, :focus'); i++) await wait(500); done(false); })();
      });
      const last = from(), had = document.activeElement === b, start = b.getBoundingClientRect();
      const away = async () => {
        if (!calm) {
          b.classList.add('sailing');
          await play(b, [{ transform: 'none' }, { transform: `translateX(${box.offsetWidth - spot.x + w * 2}px)` }], 2600, { easing: 'cubic-bezier(.5,0,.8,.6)' });
        }
        box.remove();
      };
      if (had && last && !pressed) last.focus({ preventScroll: true });
      b.disabled = true;
      if (!pressed) { await away(); return; }
      found('ship');
      away();
      await chest(start, had ? last : null);
    }
    async function chest(from, back) {
      let had = [];
      try { had = JSON.parse(localStorage.getItem('arcade.eggJokes') || '[]'); } catch { /* start over */ }
      const { n, seen } = nextJoke(had);
      try { localStorage.setItem('arcade.eggJokes', JSON.stringify(seen)); } catch { /* it may come again sooner */ }
      const [ask, tell] = JOKES[n];
      const c = card('egg-joke', ask, back), calm = still();
      const says = el('div', 'egg-says'), drop = el('div', 'egg-chest');
      says.append(el('p', 'egg-ask', ask), el('p', 'egg-tell', tell));
      says.lastChild.setAttribute('role', 'status');   // (read out once it shows, not before)
      drop.innerHTML = '<svg class="egg-chute" viewBox="0 0 60 56" aria-hidden="true"><path d="M4 26a26 24 0 0 1 52 0q-6.5-5-13 0-6.5-5-13 0-6.5-5-13 0-6.5-5-13 0z" fill="#ff2ec4"/>' +
        '<path d="M4 26 30 55 56 26M17 26 30 55 43 26" fill="none" stroke="#f5eaff" stroke-width="1.2"/></svg>' +
        `<span class="shut">${picture(ART.chest, 5)}</span><span class="wide">${picture(ART.chestOpen, 5)}</span>`;
      c.box.append(says, drop);
      if (!calm) {
        c.box.classList.add('dropping');
        const z = K.zoom(), d = drop.getBoundingClientRect();
        sound(B => B.tone([900, 300], 0.9, { type: 'sine', volume: 0.05 }));
        await play(drop, [{ transform: `translate(${(from.left + from.width / 2 - d.left - d.width / 2) / z}px, ${(from.bottom - d.bottom) / z}px)` }, { transform: 'none' }], 1300, { easing: 'cubic-bezier(.4,0,.5,1)' });
        if (!c.open()) return;
        c.box.classList.remove('dropping');
      }
      c.box.classList.add('landed');
      sound(B => B.tune([[523, 0.07], [659, 0.07], [784, 0.12]], { type: 'triangle', volume: 0.09 }));
      sparks(drop, drop.offsetWidth / 2, drop.offsetHeight - 30);
      if (!calm) await wait(1300);
      if (!c.open()) return;
      c.box.classList.add('told');
      sound(B => B.ding(3));
      await c.closed;
    }

    // ---- 3. the lighthouse ----------------------------------------------------------------------------
    // over(): the minute has passed.
    async function light(over) {
      const box = layer('egg-night'), spot = topSpot(box, 12 * pixel(), 0.36), ground = spot.y + (tv ? 0 : 10), px = fitting(box, 22, ground), w = 12 * px, h = 22 * px, calm = still();
      const house = el('div', 'egg-house'), lamp = el('div', 'egg-lamp');
      house.style.cssText = `left:${spot.x - w / 2}px;top:${ground - h}px;width:${w}px;height:${h}px`;
      house.innerHTML = `<span>${picture(ART.light, px)}</span>`;
      lamp.style.cssText = `left:${spot.x}px;top:${ground - h + 4.5 * px}px`;
      lamp.innerHTML = '<i class="egg-glow"></i><i class="egg-beam"></i><i class="egg-beam thin"></i>';
      lamp.style.setProperty('--long', `${Math.min(1500, Math.max(window.innerWidth, window.innerHeight) * 1.1) / K.zoom()}px`);
      box.append(el('div', 'egg-dark'), lamp, house);
      found('light');
      sound(B => { B.tone(98, 1.1, { type: 'sawtooth', volume: 0.05 }); B.tone(147, 1.1, { type: 'triangle', volume: 0.08 }); });
      if (!calm) {
        play(house.firstChild, [{ transform: 'translateY(100%)' }, { transform: 'none' }], 1400);
        play(box, [{ opacity: 0 }, { opacity: 1 }], 1400);
        play(lamp, [{ opacity: 0 }, { opacity: 0, offset: 0.7 }, { opacity: 1 }], 2000);
      }
      while (!over()) await wait(500);
      if (!calm) {
        play(house.firstChild, [{ transform: 'none' }, { transform: 'translateY(100%)' }], 1100);
        await play(box, [{ opacity: 1 }, { opacity: 0 }], 1200);
      }
      box.remove();
    }

    // ---- 4. the friend tower ----------------------------------------------------------------------------
    // all: the friends on the page. last: the one pressed last.
    async function tower(all, last) {
      const box = layer(), calm = still(), n = all.length, z = K.zoom();
      const homes = all.map(p => at(p, box));
      // How much of its square each one fills, from the bottom up, so nobody stands on thin air.
      const tall = all.map((p, i) => homes[i].h * (Number(p.dataset.tall) || 1));
      const order = all.map((_, i) => i).sort((a, b) => tall[b] - tall[a]);
      // What can be seen right now, between the top bar and the bottom of the screen.
      const top = box.getBoundingClientRect().top, bar = document.querySelector('.ah'), flag = 30;
      const roof = ((bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0) - top) / z + 8, floor = (window.innerHeight - top) / z - 12;
      const high = tall.reduce((s, h) => s + h * 0.88, 0) + flag, stands = at(last, box);
      // At the side of the page: with the friends on the wall, or left of the row they're in.
      const left = Math.min(...homes.map(h => h.x));
      const x = last.closest('.wall') ? stands.x + stands.w / 2 : tv ? at(document.body, box).x + 32 : Math.max(26, left - 34);
      const k = Math.min(1, Math.max(0.6, (Math.min(floor, stands.b) - roof) / high)), foot = Math.min(floor, Math.max(stands.b, roof + high * k));
      let y = foot;
      const people = order.map((i, step) => {
        const p = el('div', 'egg-friend'), h = homes[i];
        p.innerHTML = all[i].innerHTML;
        p.style.cssText = `left:${h.x}px;top:${h.y}px;width:${h.w}px;height:${h.h}px`;
        const to = { x: x - (h.x + h.w / 2), y: y - h.b };
        y -= tall[i] * 0.88 * k;
        box.appendChild(p);
        all[i].style.opacity = '0';
        return { p, to, step, on: `translate(${to.x}px, ${to.y}px) scale(${k})` };
      });
      const pole = el('div', 'egg-flag');
      pole.style.cssText = `left:${x + 4}px;top:${y - flag + 6}px`;
      pole.appendChild(el('i'));
      try {
        found('tower');
        if (calm) {
          for (const q of people) q.p.style.transform = q.on;
          box.appendChild(pole);
          await wait(4500);
          return;
        }
        await Promise.all(people.map(async q => {
          await wait(400 + q.step * 420);
          sound(B => B.tone([300 + q.step * 90, 520 + q.step * 120], 0.12, { type: 'square', volume: 0.05 }));
          await play(q.p, [{ transform: 'none' }, { transform: `translate(${q.to.x * 0.6}px, ${Math.min(0, q.to.y) - 34}px) scale(${(1 + k) / 2})`, offset: 0.55 }, { transform: q.on }], 620);
          const lean = side => `translate(${q.to.x + side * q.step * 1.6}px, ${q.to.y}px) scale(${k})`;
          play(q.p, [{ transform: q.on }, { transform: lean(1) }, { transform: q.on }, { transform: lean(-1) }, { transform: q.on }], 2000, { iterations: 4 });
        }));
        box.appendChild(pole);
        sound(B => B.tune([[523, 0.08], [659, 0.08], [784, 0.08], [1047, 0.24]], { volume: 0.06 }));
        sparks(box, x, y, { n: 18, far: 70 });
        await wait(2600);
        pole.remove();
        sound(B => B.tone([700, 120], 0.6, { type: 'triangle', volume: 0.09 }));
        await Promise.all(people.map(q => {
          for (const a of q.p.getAnimations()) a.cancel();
          return play(q.p, [{ transform: q.on }, { transform: `translate(${q.to.x * 0.5}px, ${Math.min(0, q.to.y) - 26}px) scale(${(1 + k) / 2}) rotate(200deg)`, offset: 0.5 }, { transform: 'rotate(360deg)' }], 900, { delay: (n - 1 - q.step) * 60 });
        }));
      } finally {
        for (const p of all) p.style.opacity = '';
        box.remove();
      }
    }

    // ---- 6. the big wave ----------------------------------------------------------------------------------
    // The games move, so nothing under the top bar can be pressed until they're back and have been still for half a
    // second. A press that started before that doesn't count either, however late the finger comes up.
    function shield() {
      const cover = el('div', 'egg-shield');
      document.body.appendChild(cover);
      let up = true, started = false;
      const swallow = e => { e.preventDefault(); e.stopImmediatePropagation(); };
      const inBar = t => !!(t && t.closest && t.closest('.ah, .ah-menu, .ah-menu-back'));
      function down(e) {
        if (!up) { started = false; drop(); return; }
        if (inBar(e.target)) return;
        started = true;
        swallow(e);
      }
      // (e.detail is 0 for a click made with a key, which lands on what has the highlight.)
      const click = e => { if (up ? !inBar(e.target) : started && e.detail) swallow(e); };
      const key = e => { if (up && (e.key === 'Enter' || e.key === ' ') && !inBar(e.target)) swallow(e); };
      const CLICKS = ['click', 'auxclick', 'contextmenu'];
      function drop() {
        window.removeEventListener('pointerdown', down, true);
        for (const t of CLICKS) window.removeEventListener(t, click, true);
        window.removeEventListener('keydown', key, true);
      }
      window.addEventListener('pointerdown', down, true);
      for (const t of CLICKS) window.addEventListener(t, click, true);
      window.addEventListener('keydown', key, true);
      return async () => { await wait(500); up = false; cover.remove(); if (!started) drop(); };
    }
    async function wave() {
      found('wave');
      if (still()) {
        const tint = el('div', 'egg-tint');
        document.body.appendChild(tint);
        sound(B => B.noise(1.2, 0.07));
        await wait(2000);
        tint.remove();
        return;
      }
      const over = shield(), was = window.scrollY, front = el('div', 'egg-wave');
      // Someone who scrolls meanwhile is left where they went.
      let moved = false;
      const mine = () => { moved = true; };
      for (const t of ['wheel', 'touchmove']) window.addEventListener(t, mine, { passive: true });
      try {
        const games = [...document.querySelectorAll('.games > .game')].filter(g => g.getClientRects().length);
        const vh = window.innerHeight, low = Math.max(0, ...games.map(g => g.getBoundingClientRect().bottom));
        // The logo is under the games. When most of them are off the screen, the page goes up to them with the wave.
        if (low < vh * 0.7) {
          window.scrollTo({ top: Math.max(0, was - (vh * 0.85 - low)), behavior: 'smooth' });
          await wait(650);
        }
        sound(B => { B.noise(1.6, 0.1); B.tone([120, 420], 1.4, { type: 'sine', volume: 0.12 }); });
        const z = K.zoom(), ms = 2900, deep = 230, speed = (vh + deep * z) / ms;
        document.body.appendChild(front);
        play(front, [{ transform: `translateY(${vh / z}px)` }, { transform: `translateY(${-deep}px)` }], ms, { easing: 'linear' });
        await Promise.all([wait(ms), ...games.map((g, i) => {
          const r = g.getBoundingClientRect(), mid = (r.top + r.bottom) / 2, lean = r.left + r.width / 2 > window.innerWidth / 2 ? 5 : -5;
          if (mid < -r.height || mid > vh + r.height) return null;
          return g.animate([
            { transform: 'none', easing: 'ease-out' }, { transform: `translateY(-26px) rotate(${lean}deg)`, offset: 0.45, easing: 'ease-in-out' },
            { transform: `translateY(5px) rotate(${-lean / 4}deg)`, offset: 0.8, easing: 'ease-in-out' }, { transform: 'none' }
          ], { duration: 1300, delay: Math.max(0, (vh - mid) / speed - 80 + (i % 3) * 60) }).finished.catch(() => {});
        })]);
        if (!moved && Math.abs(window.scrollY - was) > 2) { window.scrollTo({ top: was, behavior: 'smooth' }); await wait(650); }
      } finally {
        front.remove();
        for (const t of ['wheel', 'touchmove']) window.removeEventListener(t, mine);
        await over();
      }
    }

    return { bottle, ship, light, tower, wave };
  }

  return { HINTS, JOKES, nextJoke, pickHint, start };
});
