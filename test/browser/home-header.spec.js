'use strict';

// The home page's top bar on a phone: the profile button keeps its size, the logo is as big as the room that leaves and
// stays in the middle, and nothing touches it, at the top of the page, scrolled, and with the LIVE button.

const { test, expect } = require('@playwright/test');
const { quietFonts, openPage } = require('./helpers');

const LOGO = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 678 445"><path d="M0 0h678v445H0z"/></svg>');
const room = { game: 'rambler', code: 'ABCD', host: 'Milo', players: 1, max: 8, status: 'open', detail: '4x4 board', label: 'Rambler' };

for (const width of [320, 344, 350, 360, 390, 412]) {
  for (const live of [false, true]) {
    test(`the bar at ${width} wide${live ? ', with a game being hosted' : ''}`, async ({ page, isMobile }) => {
      test.skip(!isMobile, 'a phone\'s bar');
      await quietFonts(page);
      await page.setViewportSize({ width, height: 760 });
      await page.addInitScript(() => localStorage.setItem('arcade.profile', JSON.stringify({ guest: true, name: 'Guest 7', avatar: 'shiba:2' })));
      await page.route('**/api/custom', r => r.fulfill({ json: { brand: { avatar: LOGO, wide: LOGO, square: LOGO }, sprites: [], coin: [], clips: [], images: [], surprise: 0 } }));
      await page.route('**/api/lobby', r => r.fulfill({ json: { rooms: live ? Array.from({ length: width % 20 ? 1 : 12 }, (_, i) => ({ ...room, code: `AB${i}` })) : [] } }));
      await openPage(page, '/');
      await expect(page.locator('#lockup')).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.getElementById('lockup').style.getPropertyValue('--lock-w'))).not.toBe('');
      // (Before the page is scrolled the LIVE button is there, but folded up to nothing.)
      const look = () => page.evaluate(() => {
        const box = s => { const e = document.querySelector(s), r = e && e.getBoundingClientRect(); return r && r.width > 4 ? r : null; };
        const chip = box('#playerChip'), logo = box('#lockup'), left = [chip, box('#trophyLink'), box('#liveDock')].filter(Boolean), right = box('.ah-waffle');
        const apart = left.every((b, i) => !i || b.left >= left[i - 1].right);
        return { chip: [Math.round(chip.width), Math.round(chip.height)], trophy: !!box('#trophyLink'), live: !!box('#liveDock'), apart, wide: logo.width > 40, word: !!box('#lockup .word'), helm: Math.round((box('.lockup .helm') || {}).width || 0),
          clear: logo.left >= left.at(-1).right + 6 && logo.right <= right.left - 6, middle: Math.abs((logo.left + logo.right) / 2 - innerWidth / 2) < 2, page: document.documentElement.scrollWidth };
      });
      const good = { chip: [36, 36], apart: true, wide: true, clear: true, middle: true, page: width };
      await expect.poll(look).toMatchObject({ ...good, trophy: true });
      await page.evaluate(() => scrollTo(0, 700));
      await expect(page.locator('.top-bar')).toHaveClass(/docked/);
      if (live) await page.waitForTimeout(600);   // (LIVE opens over a third of a second)
      // The LIVE button takes the trophy's place while it's there.
      await expect.poll(look).toMatchObject({ ...good, trophy: !live, live, ...(live && width <= 350 ? { wide: false, word: false, helm: 24 } : { word: true }) });
      await page.evaluate(() => scrollTo(0, 0));
      await expect.poll(look).toMatchObject({ ...good, trophy: true });
    });
  }
}

// Without the owner's logos the bar has the plain title, with the arcade's name in front of it when there is one. It gets
// smaller for its room, and ends in an ellipsis when that isn't enough.
for (const width of [320, 344, 360, 375, 390, 412]) {
  test(`the plain title at ${width} wide, with a name and without, and with LIVE`, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a phone\'s bar');
    test.slow();
    if (process.env.HEADER_SHOTS) await page.route('**/nothing', r => r.continue()); else await quietFonts(page);
    await page.setViewportSize({ width, height: 760 });
    await page.addInitScript(() => localStorage.setItem('arcade.profile', JSON.stringify({ guest: true, name: 'Guest 7', avatar: 'shiba:2' })));
    let name = '', hosted = 0;
    await page.route('**/api/arcade-info', async r => { const got = await r.fetch(); await r.fulfill({ response: got, json: { ...(await got.json()), name } }); });
    await page.route('**/api/lobby', r => r.fulfill({ json: { rooms: Array.from({ length: hosted }, (_, i) => ({ ...room, code: `AB${i}` })) } }));
    const look = () => page.evaluate(() => {
      const box = s => { const e = document.querySelector(s), r = e && e.getBoundingClientRect(); return r && r.width > 4 ? r : null; };
      const h = document.getElementById('arcadeTitle'), t = h.getBoundingClientRect(), left = [box('#playerChip'), box('#trophyLink'), box('#liveDock')].filter(Boolean), right = box('.ah-waffle');
      return { live: !!box('#liveDock'), trophy: !!box('#trophyLink'), clear: t.left >= left.at(-1).right + 6 && t.right <= right.left - 6, middle: Math.abs((t.left + t.right) / 2 - innerWidth / 2) < 2,
        readable: parseFloat(getComputedStyle(h).fontSize) >= 10, page: document.documentElement.scrollWidth, cut: h.scrollWidth > h.clientWidth + 1, whole: h.scrollWidth <= h.clientWidth + 1 };
    });
    for (name of ['', 'Example']) for (hosted of [0, 1, 12]) {
      await openPage(page, '/');
      await expect.poll(() => page.evaluate(() => document.getElementById('arcadeTitle').style.getPropertyValue('--title-em'))).not.toBe('');
      const good = { clear: true, middle: true, readable: true, page: width };
      await expect.poll(look, `${name || 'no name'}, at the top`).toMatchObject({ ...good, trophy: true, ...(name ? {} : { cut: false }), ...(!name || width >= 390 ? { whole: true } : {}) });
      if (process.env.HEADER_SHOTS) await page.screenshot({ path: `${process.env.HEADER_SHOTS}/title-${width}-${name || 'plain'}-${hosted}-top.png`, clip: { x: 0, y: 0, width, height: 80 } });
      await page.evaluate(() => scrollTo(0, 1600));
      await expect(page.locator('.top-bar')).toHaveClass(/docked/);
      await page.waitForTimeout(600);   // (LIVE opens over a third of a second)
      await expect.poll(look, `${name || 'no name'}, scrolled with ${hosted}`).toMatchObject({ ...good, live: hosted > 0, trophy: !hosted });
      if (process.env.HEADER_SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.HEADER_SHOTS}/title-${width}-${name || 'plain'}-${hosted}-scrolled.png`, clip: { x: 0, y: 0, width, height: 80 } }); }
    }
  });
}

// The trophy and LIVE swap when LIVE is half faded in and can be tapped, so there's always one of them to see.
test('the trophy stays until LIVE is half there', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a phone\'s bar');
  await quietFonts(page);
  await page.setViewportSize({ width: 390, height: 760 });
  await page.route('**/api/lobby', r => r.fulfill({ json: { rooms: [room, { ...room, code: 'EFGH' }, { ...room, code: 'JKLM' }] } }));
  await openPage(page, '/');
  await page.getByRole('button', { name: /Play as a guest/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('#liveN')).toHaveText('3');
  const seen = [];
  for (let y = 0; y < 1600; y += 12) {
    await page.evaluate(to => new Promise(done => { scrollTo(0, to); requestAnimationFrame(() => requestAnimationFrame(done)); }), y);
    seen.push(await page.evaluate(() => { const l = document.getElementById('liveDock'), t = document.getElementById('trophyLink'); return { fade: Number(l.style.opacity) || 0, tap: !l.inert, trophy: t.getBoundingClientRect().width > 4, wide: getComputedStyle(l).maxWidth !== '0px' }; }));
  }
  const early = seen.filter(s => s.fade > 0.02 && s.fade < 0.5), late = seen.filter(s => s.fade >= 0.5);
  expect(early.length).toBeGreaterThan(1);
  expect(late.length).toBeGreaterThan(1);
  expect(early.every(s => s.trophy && !s.tap)).toBe(true);
  expect(late.every(s => !s.trophy && s.tap)).toBe(true);
});

// The trophy's number: whoever is signed in, how many leaderboards they're in 1st place on.
const as = (page, id, name) => page.evaluate(([i, n]) => ArcadeProfile.set(i ? { id: i, name: n, avatar: 'shiba:2', token: `${i}.token` } : { guest: true, name: 'Guest 7', avatar: 'shiba:2' }), [id, name]);
const trophies = page => page.evaluate(() => { const l = document.getElementById('trophyLink'), n = document.getElementById('trophyN'); return { n: n.getClientRects().length ? n.textContent : '', title: l.title, heard: l.getAttribute('aria-label') }; });
const says = n => { const t = n ? `Trophy Room. You're in 1st place on ${n} leaderboard${n === 1 ? '' : 's'}.` : 'Trophy Room'; return { n: n ? String(n) : '', title: t, heard: t }; };
test('the trophy says how many leaderboards the person playing is in 1st place on', async ({ page }) => {
  await quietFonts(page);
  await page.addInitScript(() => { if (!localStorage.getItem('arcade.profile')) localStorage.setItem('arcade.profile', JSON.stringify({ guest: true, name: 'Guest 7', avatar: 'shiba:2' })); });
  const gold = { p1: 3, p2: 1, p3: 0 }, asked = [];
  let hold = null;
  await page.route('**/api/trophies?summary=1', async r => {
    const who = (r.request().headers()['x-profile-token'] || '').split('.')[0];
    asked.push(who);
    if (hold && who === hold.who) await hold.until;
    await r.fulfill({ json: { gold: gold[who] || 0, you: true } }).catch(() => {});
  });
  await openPage(page, '/');
  expect(await trophies(page)).toEqual(says(0));
  expect(asked).toEqual([]);   // (nobody asks for a guest)
  await as(page, 'p1', 'Ana');
  await expect.poll(() => trophies(page)).toEqual(says(3));
  // Someone else plays, and the arcade is slow: the last person's number is gone at once.
  let go;
  hold = { who: 'p2', until: new Promise(done => { go = done; }) };
  await as(page, 'p2', 'Ben');
  expect(await trophies(page)).toEqual(says(0));
  // …and back to the first one before that's answered: the late answer changes nothing.
  await as(page, 'p1', 'Ana');
  await expect.poll(() => trophies(page)).toEqual(says(3));
  go();
  await page.waitForTimeout(300);
  expect(await trophies(page)).toEqual(says(3));
  hold = null;
  await as(page, 'p2', 'Ben');
  await expect.poll(() => trophies(page)).toEqual(says(1));
  await as(page, 'p3', 'Cy');
  await as(page, null);
  await page.waitForTimeout(300);
  expect(await trophies(page)).toEqual(says(0));
  // One question for each person who started playing, and none for the same person again.
  expect(asked).toEqual(['p1', 'p2', 'p1', 'p2', 'p3']);
  await as(page, 'p1', 'Ana');
  await as(page, 'p1', 'Ana B');
  await expect.poll(() => trophies(page)).toEqual(says(3));
  expect(asked.length).toBe(6);
});

for (const width of [320, 360, 390, 412]) {
  test(`the trophy's number at ${width} wide, at the top and while it swaps with LIVE`, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a phone\'s bar');
    await quietFonts(page);
    await page.setViewportSize({ width, height: 760 });
    await page.route('**/api/custom', r => r.fulfill({ json: { brand: { avatar: LOGO, wide: LOGO, square: LOGO }, sprites: [], coin: [], clips: [], images: [], surprise: 0 } }));
    await page.route('**/api/lobby', r => r.fulfill({ json: { rooms: [room, { ...room, code: 'EFGH' }, { ...room, code: 'JKLM' }] } }));
    let gold = 1;
    await page.route('**/api/trophies?summary=1', r => r.fulfill({ json: { gold, you: true } }));
    for (gold of [1, 12]) {
      await openPage(page, '/');
      await page.evaluate(() => scrollTo(0, 0));
      await expect(page.locator('#lockup')).toBeVisible();
      await as(page, null);
      await as(page, 'p1', 'Ana');
      await expect.poll(() => trophies(page)).toEqual(says(gold));
      const look = () => page.evaluate(() => {
        const box = s => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return r.width > 4 ? r : null; };
        const n = box('#trophyN'), chip = box('#playerChip'), logo = box('#lockup'), l = document.getElementById('liveDock');
        return { fade: Number(l.style.opacity) || 0, swapped: !l.inert, live: !!box('#liveDock'), number: !!n, clear: !n || (n.left >= chip.right && n.right <= logo.left - 2 && n.top >= 0), whole: !n || document.getElementById('trophyN').scrollWidth <= n.width + 1 };
      });
      await page.waitForTimeout(300);
      expect(await look()).toMatchObject({ number: true, clear: true, whole: true, live: false });
      const shot = async where => { if (process.env.HEADER_SHOTS) await page.screenshot({ path: `${process.env.HEADER_SHOTS}/trophy-${width}-${gold}-${where}.png`, clip: { x: 0, y: 0, width, height: 80 } }); };
      await shot('top');
      // Just before the middle of the swap the trophy and its number are there; just after it LIVE is.
      let before = null, after = null;
      for (let y = 0; y < 1600 && !after; y += 4) {
        await page.evaluate(to => new Promise(done => { scrollTo(0, to); requestAnimationFrame(() => requestAnimationFrame(done)); }), y);
        const s = await look();
        if (!s.swapped && s.fade > 0.4) { if (!before) { await page.waitForTimeout(300); await shot('almost'); } before = await look(); }
        if (s.swapped) after = s;
      }
      expect(before).toMatchObject({ number: true, clear: true, whole: true, live: false });
      await page.waitForTimeout(600);
      expect(await look()).toMatchObject({ number: false, live: true });
      await shot('swapped');
      await as(page, null);   // (or the next time it opens asks who's playing)
    }
  });
}

// The bar on the games and the Trophy Room: the logos are as big as the buttons leave room for and in the middle, no
// button is on another or under the logos, and ADMIN is inside its button. From 360 wide it's full size, as it was.
for (const [width, height, wide] of [[320, 640, 25], [340, 640, 28], [360, 640, 32], [390, 844, 32], [641, 360, 34], [667, 375, 38], [700, 375, 44], [740, 360, 44], [844, 390, 44]]) {
  test(`the games' bar at ${width} wide`, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a phone\'s bar');
    await quietFonts(page);
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => localStorage.setItem('arcade.profile', JSON.stringify({ guest: true, name: 'Guest 7', avatar: 'shiba:2' })));
    await page.route('**/api/custom', r => r.fulfill({ json: { brand: { avatar: LOGO, wide: LOGO, square: LOGO }, sprites: [], coin: [], clips: [], images: [], surprise: 0 } }));
    for (const at of ['/snake.html', '/wordless.html', '/trophies.html']) {
      await openPage(page, at);
      await expect(page.locator('.ah-brand .word.mist-stroke')).toBeVisible();
      const look = () => page.evaluate(() => {
        const box = s => { const e = document.querySelector(s); return e && e.getClientRects().length ? e.getBoundingClientRect() : null; };
        const all = ['.ah-back', '.ah-trophy', '.ah-brand', '.ah-ib.help', '.ah-waffle', '.ah-lock'].map(box).filter(Boolean), logo = box('.ah-brand'), bar = box('.ah-bar');
        const words = [...document.querySelectorAll('.ah-lock span, .ah-back span')].filter(e => e.getClientRects().length);
        return { apart: all.every((b, i) => !i || b.left >= all[i - 1].right + 4), middle: Math.abs((logo.left + logo.right) / 2 - innerWidth / 2) < 2, inside: all[0].left >= bar.left && all.at(-1).right <= bar.right,
          words: words.every(e => { const a = e.getBoundingClientRect(), b = e.parentElement.getBoundingClientRect(); return a.left >= b.left && a.right <= b.right; }) };
      });
      const good = { apart: true, middle: true, inside: true, words: true };
      await expect.poll(look, { message: at }).toEqual(good);
      // (A computer with other fonts can draw the logo a pixel bigger or smaller.)
      const tall = at === '/trophies.html' && width > 640 ? 44 : wide, off = tall === 44 || tall === 32 ? 0 : 1;
      expect(Math.abs(await page.evaluate(() => Math.floor(document.querySelector('.ah-brand .wide').getBoundingClientRect().height)) - tall), `${at} logo`).toBeLessThanOrEqual(off);
      if (process.env.HEADER_SHOTS) await page.screenshot({ path: `${process.env.HEADER_SHOTS}/games-${width}${at.replace(/\W/g, '-')}.png`, clip: { x: 0, y: 0, width, height: 76 } });
      await page.evaluate(() => { document.body.style.minHeight = '3000px'; scrollTo(0, 300); });
      await expect(page.locator('.ah')).toHaveClass(/docked/);
      await expect.poll(look, { message: `${at} scrolled` }).toMatchObject(good);
    }
  });
}
