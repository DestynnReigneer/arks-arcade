'use strict';

// The notifications switch in the profile card: someone signed in with ARKS ID
// sees it, with a pink dot until they've used it once; turning it on the first
// time shows "One more step in Chrome", and the switch is then on.
// On or off, the switch shows its title and nothing under it.
// The device's push service is pretended (a test browser has none to talk to).

const { test, expect } = require('@playwright/test');
const { quietFonts, watchProblems } = require('./helpers');

const PORT = Number(process.env.BROWSER_TEST_PORT || 3101);
const FAKE = `http://localhost:${PORT + 1}`;   // the pretend ARKS ID (serve.js)
const fake = (p, body) => fetch(FAKE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());

test('the notifications switch: the pink dot, turning it on, and the Chrome check', async ({ browser }) => {
  test.skip(test.info().project.name !== 'phone', 'once is enough');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' });
  const page = await ctx.newPage();
  await quietFonts(page);
  const problems = watchProblems(page);
  // Pretend the phone's push service: subscribing works and hands back a subscription.
  await page.addInitScript(() => {
    const sub = { endpoint: 'https://push.example/test', options: {}, toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'x', auth: 'y' } }; }, unsubscribe: async () => true };
    let subscribed = false;
    window.__pushOn = () => subscribed;
    Object.defineProperty(window, 'Notification', { value: { permission: 'default', requestPermission: async () => 'granted' }, configurable: true });
    window.PushManager = window.PushManager || function PushManager() {};
    navigator.serviceWorker.register = async () => ({
      pushManager: {
        getSubscription: async () => (subscribed ? sub : null),
        subscribe: async opts => { sub.options = { applicationServerKey: opts.applicationServerKey }; subscribed = true; window.Notification.permission = 'granted'; return sub; }
      },
      getNotifications: async () => []
    });
  });
  await page.route('**/api/push/subscribe', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.route('**/api/push/check', route => route.fulfill({ json: { on: true } }));

  // Sign in as Alex with ARKS ID (no photo, so other pages' profile lists don't fetch one).
  expect((await fake('/test/next-once', { as: 'alex' })).ok).toBe(true);
  await page.goto('/auth/signin?return=/');
  await page.waitForURL(u => new URL(u).pathname === '/');
  await page.evaluate(() => { ArcadeProfile.open(); });
  const row = page.locator('.apf-notify');
  await expect(row).toBeVisible();
  await expect(row.locator('b')).toHaveText('🔔 Notifications');
  await expect(row.locator('small')).toBeHidden();
  await expect(row.locator('.apf-dot')).toBeVisible();
  await expect(row).toHaveAttribute('aria-checked', 'false');

  await row.click();
  await expect(page.locator('.apf-card h2')).toHaveText('One more step in Chrome');
  await page.getByRole('button', { name: 'Got it' }).click();
  await expect(page.locator('.apf-notify')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.apf-notify')).toHaveClass(/\bon\b/);
  await expect(page.locator('.apf-notify b')).toHaveText('🔔 Notifications');
  await expect(page.locator('.apf-notify small')).toHaveText('');
  await expect(page.locator('.apf-notify .apf-dot')).toHaveCount(0);
  expect(await page.evaluate(() => window.__pushOn())).toBe(true);
  expect(problems, problems.join('\n')).toEqual([]);
  await ctx.close();
});

test('stopped from the account page: the switch is off at the next visit, and stays off', async ({ page }) => {
  test.setTimeout(120000);
  test.skip(test.info().project.name !== 'phone', 'once is enough');
  await quietFonts(page);
  const problems = watchProblems(page);
  // This device's one subscription, kept across page loads the way a real one is.
  await page.context().addInitScript(() => {
    const get = () => localStorage.getItem('test.sub');
    const sub = () => ({ endpoint: get(), options: { applicationServerKey: Uint8Array.from(atob('B' + 'A'.repeat(86) + '='), c => c.charCodeAt(0)).buffer },
      toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'x', auth: 'y' } }; }, unsubscribe: async () => { localStorage.removeItem('test.sub'); return true; } });
    Object.defineProperty(window, 'Notification', { value: { permission: 'granted', requestPermission: () => (window.__unanswered ? new Promise(() => {}) : Promise.resolve('granted')) }, configurable: true });
    window.PushManager = window.PushManager || function PushManager() {};
    navigator.serviceWorker.register = async () => ({ getNotifications: async () => [], pushManager: {
      getSubscription: async () => (get() ? sub() : null),
      subscribe: async () => { if (window.__stuck) await new Promise(r => { window.__answer = r; }); if (!get()) localStorage.setItem('test.sub', 'https://push.example/' + Math.random()); return sub(); } } });
  });
  // The sign-in service's side: what it knows, and what it can say.
  let known = null, handed = 0, says = () => ({ on: known !== null });
  await page.context().route('**/api/push/subscribe', async r => { handed++; await new Promise(done => setTimeout(done, 300)); known = r.request().postDataJSON().subscription.endpoint; await r.fulfill({ json: { ok: true } }); });
  await page.context().route('**/api/push/check', r => { const a = says(); return a ? r.fulfill({ json: a }) : r.fulfill({ status: 429, json: { error: 'Too many tries' } }); });
  const row = page.locator('.apf-notify'), inBrowser = () => page.evaluate(() => localStorage.getItem('test.sub'));
  const visit = async on => { await page.goto('/'); await page.evaluate(() => { ArcadeProfile.open(); }); await expect(row).toHaveAttribute('aria-checked', String(on)); };

  expect((await fake('/test/next-once', { as: 'alex' })).ok).toBe(true);
  await page.goto('/auth/signin?return=/');
  await page.waitForURL(u => new URL(u).pathname === '/');
  await visit(false);
  // While the browser's question is unanswered, nothing else waits for it.
  expect(await page.evaluate(async () => {
    const { wanted } = await ArcadePush.status();
    window.__unanswered = true;
    ArcadePush.turnOn(wanted);
    const st = await Promise.race([ArcadePush.status(), new Promise(r => setTimeout(() => r({ state: 'stuck' }), 5000))]);
    window.__unanswered = false;
    return st.state;
  })).toBe('off');
  // Something asking meanwhile doesn't undo it, on this page or in another tab: the service doesn't know this device yet.
  const tab = await page.context().newPage();
  await quietFonts(tab);
  await tab.goto('/');
  await tab.addScriptTag({ url: '/push-optin.js' });
  const turning = page.evaluate(async () => {
    const { wanted } = await ArcadePush.status();
    const before = ArcadePush.status(), on = ArcadePush.turnOn(wanted), during = ArcadePush.status();
    await Promise.all([before, on]);
    return (await during).state;
  });
  await expect.poll(() => handed).toBe(1);
  expect(known, 'the service is still saving it').toBe(null);
  expect(await tab.evaluate(async () => (await ArcadePush.status()).state)).toBe('on');
  expect(await turning).toBe('on');
  expect(await inBrowser()).toBe(known);
  await tab.close();
  await visit(true);
  expect(handed, 'a visit never hands it over again').toBe(1);
  // No answer changes nothing: the service is away, an older one, or the arcade had too many questions.
  for (const answer of [{ on: null }, null]) { says = () => answer; await visit(true); }
  says = () => ({ on: known !== null });
  // Stop, on the account page.
  known = null;
  await visit(false);
  expect(await inBrowser()).toBe(null);
  await visit(false);
  expect(handed).toBe(1);
  // A browser that never answers doesn't hold up another tab, or this one for good. An answer after that counts for nothing.
  const other = await page.context().newPage();
  await quietFonts(other);
  await other.goto('/');
  await other.addScriptTag({ url: '/push-optin.js' });
  const gaveUp = page.evaluate(async () => {
    const { wanted } = await ArcadePush.status();
    window.__stuck = true;
    return ArcadePush.turnOn(wanted).then(() => 'on', e => e.message);
  });
  await expect.poll(() => page.evaluate(() => !!window.__answer)).toBe(true);
  expect(await other.evaluate(async () => { const from = performance.now(); const { state } = await ArcadePush.status(); return [state, performance.now() - from < 9000]; })).toEqual(['off', true]);
  await other.close();
  expect(await gaveUp).toBe('Something went wrong, wait a moment and try again.');
  await page.evaluate(() => { window.__stuck = false; window.__answer(); });
  await page.waitForTimeout(500);
  expect([await inBrowser(), handed]).toEqual([null, 1]);
  // The same, but the second try works before the first one's answer comes: that one stays.
  const [first, second] = await page.evaluate(async () => {
    const { wanted } = await ArcadePush.status();
    window.__stuck = true;
    const one = await ArcadePush.turnOn(wanted).then(() => 'on', () => 'gave up');
    window.__stuck = false;
    return [one, await ArcadePush.turnOn(wanted).then(() => 'on', e => e.message)];
  });
  expect([first, second]).toEqual(['gave up', 'on']);
  await page.evaluate(() => window.__answer());
  await page.waitForTimeout(700);
  expect(await inBrowser()).toBe(known);
  await visit(true);
  known = null;
  await visit(false);
  handed = 1;
  // And they can turn it on again.
  await expect(row).toBeEnabled();
  await row.click();
  await expect(row).toHaveAttribute('aria-checked', 'true');
  expect(handed).toBe(2);
  expect(problems.filter(p => !/429/.test(p)), problems.join('\n')).toEqual([]);
});
