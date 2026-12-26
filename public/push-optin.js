'use strict';

// Notifications on this device (arcade/push.js on the server, sw.js in the
// browser). They only work when the arcade signs in with ARKS ID, someone is
// signed in, and the browser can do it. An iPhone or iPad can only once the
// arcade is on its Home Screen. The profile card's switch (profile.js) is the
// one place that turns them on and off.
//
//   ArcadePush.status()   where this device stands: { state, sub, wanted }, state
//                         being 'none' (can't here), 'tip' (an iPhone that needs
//                         the Home Screen first), 'blocked', 'off' or 'on'
//   ArcadePush.turnOn(wanted) / turnOff(sub)   the profile card's switch uses these
//   ArcadePush.help(state, where)   what to do about 'tip' or 'blocked', on this device and in this browser. where
//                         is 'list' (the bell's) or 'card' (the profile card's), for how to carry on from there
//   ArcadePush.clear(tag) takes away a notification that's showing for tag
window.ArcadePush = (() => {
  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const apple = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = () => navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  const toBytes = b64 => {
    const s = atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, c => c.charCodeAt(0));
  };
  const same = (a, b) => !!a && !!b && a.byteLength === b.byteLength && new Uint8Array(a).every((x, i) => x === b[i]);
  const OOPS = 'Something went wrong, wait a moment and try again.';
  const post = (path, body) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined })
    .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || OOPS); return d; });

  let reg = null;
  const worker = async () => reg || (reg = await navigator.serviceWorker.register('sw.js'));

  // One at a time, in every tab: the browser has its subscription a moment before the sign-in service knows, and
  // asking in between would get a no and end it.
  // Nothing holds the others up for long: after 20 seconds the turn is over, and late() tells whoever had it.
  // Someone who only wants to look waits 5 seconds for a turn.
  function alone(run, wait) {
    let late = false;
    const go = () => Promise.race([run(() => late), new Promise((r, no) => setTimeout(() => { late = true; no(new Error(OOPS)); }, 20000))]);
    return navigator.locks ? navigator.locks.request('arcade-push', wait && AbortSignal.timeout ? { signal: AbortSignal.timeout(wait) } : {}, go) : go();
  }

  // Where this device stands, for the profile card's switch.
  async function status() {
    let info = null, key = null;
    try {
      info = await (await fetch('/api/arksid/me')).json();
      key = await (await fetch('/api/push/key')).json();
    } catch { return { state: 'none' }; }
    if (!info || !info.on || !info.signedIn || !key || !key.on) return { state: 'none' };
    if (!supported()) return { state: apple() && !installed() ? 'tip' : 'none' };
    const r = await worker().catch(() => null);
    if (!r) return { state: 'none' };
    const wanted = toBytes(key.publicKey);
    const mine = () => r.pushManager.getSubscription().catch(() => null);
    const sub = await alone(async late => {
      const s = await mine();
      if (!s || Notification.permission !== 'granted') return null;
      if (same(s.options && s.options.applicationServerKey, wanted)) {
        // They may have been stopped from the person's account page since. Only a clear no turns them off here.
        const { on } = await post('/api/push/check', { endpoint: s.endpoint }).catch(() => ({}));
        if (on !== false || late()) return s;
      }
      await s.unsubscribe().catch(() => {});
      return null;
    }, 5000).catch(async () => (Notification.permission === 'granted' ? mine() : null));   // no turn, so nothing changes
    if (sub) return { state: 'on', sub, wanted };
    return { state: Notification.permission === 'denied' ? 'blocked' : 'off', wanted };
  }
  // Throws an Error whose message can be shown as it is; `blocked` is set when the browser said no for good.
  async function turnOn(wanted) {
    try {
      // The device asks "Allow notifications?" here. It can stay up for as long as they like, so nothing waits for it.
      const answer = await Notification.requestPermission();
      if (answer !== 'granted') throw Object.assign(new Error(answer), { name: answer === 'denied' ? 'AbortError' : 'NotAllowedError' });
      const r = await worker();
      return await alone(async late => {
        const s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
        try {
          if (!late()) await post('/api/push/subscribe', { subscription: s.toJSON() });
          if (late()) throw new Error(OOPS);
        } catch (e) {
          // Too late, it may be a newer try's by now: status() takes a turn of its own and asks before it ends anything.
          if (late()) status().catch(() => {}); else await s.unsubscribe().catch(() => {});
          throw e;
        }
        return s;
      });
    } catch (e) {
      if (Notification.permission === 'denied') throw Object.assign(new Error('blocked'), { blocked: true });
      // A plain Error is the arcade's own message; the browser's own errors get ours.
      throw new Error(e && e.name === 'NotAllowedError' ? 'Notifications weren\'t allowed. Try again and choose Allow.'
        // Said no without asking: a private or incognito window can't get notifications.
        : e && e.name === 'AbortError' ? 'Notifications don\'t work in incognito. Open the Arcade in a regular window and try again.'
          : e && e.name === 'Error' && e.message ? e.message : OOPS);
    }
  }
  const turnOff = sub => alone(async () => {
    await post('/api/push/unsubscribe', { endpoint: sub.endpoint });
    await sub.unsubscribe();
  });

  // The steps are Chrome's own names for things: Permissions on an Android device, Site settings on a computer.
  const android = () => /Android/.test(navigator.userAgent);
  const chrome = () => /Chrome\//.test(navigator.userAgent) && !/Edg|OPR\/|SamsungBrowser|YaBrowser|Vivaldi/.test(navigator.userAgent);
  function help(state, where) {
    if (state === 'tip') return 'iPhones and iPads only get notifications from apps on the Home Screen. Tap Share, then Add to Home Screen, and open the Arcade from its new icon.';
    if (state !== 'blocked') return '';
    if (apple()) return 'Notifications are blocked. Open Settings, then Notifications, choose the Arcade, and turn on Allow Notifications.';
    const steps = !chrome() ? 'Your browser is blocking notifications. Open its settings for this site and allow notifications.'
      : android() ? 'Chrome is blocking notifications. Tap the icon left of the address, then Permissions, then Notifications, and choose Allow.'
        : 'Chrome is blocking notifications. Click the icon left of the address, then Site settings, then Notifications, and choose Allow.';
    return `${steps} ${where === 'card' ? 'Then open this card again.' : `Then open this list again and ${android() ? 'tap' : 'click'} Turn on.`}`;
  }

  async function clear(tag) {
    if (!supported()) return;
    try {
      const r = await navigator.serviceWorker.getRegistration();
      if (r) (await r.getNotifications({ tag })).forEach(n => n.close());
    } catch { /* nothing showing */ }
  }

  return { clear, status, turnOn, turnOff, apple, android, help };
})();
