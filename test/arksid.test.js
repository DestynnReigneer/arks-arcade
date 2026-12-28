'use strict';

// The arcade signing in through ARKS ID (arcade/arksid.js), against a second
// server started with ARKS_ID_URL set and a pretend ARKS ID (fake-arksid.js).

const path = require('node:path');

async function run({ base, root, fake, admin: ADMIN }) {
  let pass = 0;
  let fail = 0;
  const ok = (label, cond, extra = '') => {
    if (cond) { pass++; console.log('  PASS  ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (extra ? '  ' + extra : '')); }
  };

  // A browser: keeps cookies, follows redirects itself (across both servers).
  function browser() {
    const jar = new Map();
    async function call(url, { method = 'GET', body, headers = {}, follow = true } = {}) {
      let target = url.startsWith('http') ? url : base + url;
      for (let hop = 0; hop < 8; hop++) {
        const h = { ...headers };
        const host = new URL(target).host;
        const mine = [...jar].filter(([k]) => k.startsWith(host + ' ')).map(([k, v]) => `${k.split(' ')[1]}=${v}`);
        if (mine.length) h.Cookie = mine.join('; ');
        if (body !== undefined) h['Content-Type'] = 'application/json';
        const res = await fetch(target, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
        for (const c of res.headers.getSetCookie()) {
          const [pair] = c.split(';');
          const i = pair.indexOf('=');
          const k = `${host} ${pair.slice(0, i)}`, v = pair.slice(i + 1);
          if (!v || /Expires=Thu, 01 Jan 1970/i.test(c)) jar.delete(k); else jar.set(k, v);
        }
        if (follow && res.status >= 300 && res.status < 400 && res.headers.get('location')) {
          target = new URL(res.headers.get('location'), target).href;
          method = 'GET'; body = undefined;
          continue;
        }
        const text = await res.text();
        let data = null;
        try { data = JSON.parse(text); } catch { data = text; }
        return { status: res.status, data, url: target, location: res.headers.get('location'), cookies: res.headers.getSetCookie() };
      }
      throw new Error('too many redirects');
    }
    return { call, jar, me: () => call('/api/arksid/me').then(r => r.data) };
  }
  const asAdmin = (p, method = 'GET', body) => fetch(base + p, {
    method, headers: { 'X-Admin-Token': ADMIN, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined
  }).then(async r => ({ status: r.status, data: await r.json().catch(() => null) }));

  console.log('\n-- whose device is this (guest play) --');
  const visitor = browser();
  let me = await visitor.me();
  ok('ARKS ID mode is on; nobody signed in; the device is not checked yet', me.on && !me.signedIn && !me.deviceChecked);
  fake.deviceOwner = null;
  const peek = await visitor.call('/auth/device?return=%2Frambler.html');
  ok('the device check goes to ARKS ID and comes straight back', peek.url === base + '/rambler.html', peek.url);
  me = await visitor.me();
  ok('a visitor\'s phone may play as a guest', me.deviceChecked && me.guestAllowed);
  const kidsTablet = browser();
  fake.deviceOwner = 'milo';
  await kidsTablet.call('/auth/device?return=%2F');
  ok('a family member\'s device may not', (await kidsTablet.me()).guestAllowed === false);
  const adminPhone = browser();
  fake.deviceOwner = 'sam';
  await adminPhone.call('/auth/device?return=%2F');
  ok('an admin\'s phone may, to hand it to a visitor', (await adminPhone.me()).guestAllowed === true);
  const forged = browser();
  forged.jar.set(`${new URL(base).host} arcade_dev`, '0.-.99999999999999.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  ok('a made-up device cookie counts for nothing', (await forged.me()).deviceChecked === false);

  console.log('\n-- signing in --');
  // An arcade profile from before, with the same name: it gets linked.
  const { DatabaseSync } = require('node:sqlite');
  const file = path.join(root, 'data', 'test-arksid.db');
  const db = new DatabaseSync(file, { timeout: 5000 });
  db.prepare("INSERT INTO arcade_profiles (id, name, avatar, status, pin_hash, pin_salt) VALUES ('abcdefabcdef0001', 'Milo', 'emoji:🦖', 'approved', 'x', 'y')").run();
  db.close();
  const milo = browser();
  fake.next = 'milo';
  const signed = await milo.call('/auth/signin?return=%2Fchess.html');
  ok('signing in goes to ARKS ID and back to the page it started on', signed.url === base + '/chess.html', signed.url);
  me = await milo.me();
  ok('…as the old profile with the same name, scores and all', me.signedIn && me.profile.id === 'abcdefabcdef0001');
  ok('…wearing the character picked in ARKS ID (a Toon from before shows as its 8-Bit character)', me.profile.avatar === 'bit:29', me.profile.avatar);
  ok('…and the boards show the initials chosen in ARKS ID', me.profile.boardShow === 'initials' && me.profile.initials === 'MIL');
  ok('…and avatars stay still for someone who turned Movement off in ARKS ID', me.still === true, JSON.stringify(me.still));
  ok('…and the token works like any profile token', /^abcdefabcdef0001\./.test(me.token));
  ok('a role is reported, and a kid is not an adult', me.role === 'kid' && me.adult === false);
  ok('nobody asks for an arcade profile anymore', (await milo.call('/api/profiles', { method: 'POST', body: { name: 'Sneaky' } })).status === 403);
  ok('or picks one here', (await milo.call('/api/profiles/abcdefabcdef0001/use', { method: 'POST', body: {} })).status === 403);
  ok('the boards choice is made in ARKS ID', (await milo.call('/api/profiles/abcdefabcdef0001', { method: 'PATCH', body: { token: me.token, boardShow: 'name' } })).status === 403);
  ok('the avatar is picked in ARKS ID too', (await milo.call('/api/profiles/abcdefabcdef0001', { method: 'PATCH', body: { token: me.token, avatar: 'emoji:🐙' } })).status === 403);
  // Silent sign-in (v8): nobody signed in to ARKS ID, so straight back, still signed out.
  const quiet = browser();
  fake.next = null;
  const miss = await quiet.call('/auth/signin?silent=1&return=%2Fsnake.html');
  ok('a silent try with nobody signed in comes straight back to the page', miss.url === base + '/snake.html', miss.url);
  ok('…still signed out', !(await quiet.me()).signedIn);
  const fresh = browser();
  fake.next = 'alex';
  await fresh.call('/auth/signin?silent=1&return=%2F');
  const alex = await fresh.me();
  ok('someone with no matching profile gets a new one', alex.signedIn && alex.profile.name === 'Alex' && alex.profile.id !== 'abcdefabcdef0001');
  ok('…showing their ARKS ID icon in its color', alex.profile.avatar === 'arks:cat:teal', alex.profile.avatar);

  console.log('\n-- a guest makes an account --');
  const guestPhone = browser();
  const su = await guestPhone.call('/auth/signup', { method: 'POST', body: { name: 'Zed Q', avatar: 'shiba:4', return: '/chess.html' } });
  const to = new URL(su.data.url);
  const handed = fake.prefills.get(to.searchParams.get('prefill')) || {};
  ok('it goes to the sign-in service with a prefill token, not the name', to.pathname === '/signin' && /^[A-Za-z0-9_-]{20,}$/.test(to.searchParams.get('prefill') || '') && !/Zed( |\+|%20)Q/.test(su.data.url));   // (a space, which the random token never has)
  ok('…and the name and avatar were handed over', handed.name === 'Zed Q' && handed.art === 'shiba:4');
  const odd = await guestPhone.call('/auth/signup', { method: 'POST', body: { name: '', avatar: 'arks:cat:teal' } });
  ok('nothing to hand over: the plain sign-up page', !new URL(odd.data.url).searchParams.get('prefill'));

  console.log('\n-- adult levels follow the role --');
  ok('a kid gets no adult pass', (await milo.call('/api/arksid/adult-pass', { method: 'POST' })).status === 403);
  const guestPass = await visitor.call('/api/arksid/adult-pass', { method: 'POST' });
  ok('a guest does, on a device that isn\'t a kid\'s', guestPass.status === 200 && /^ag\./.test(guestPass.data.pass), JSON.stringify(guestPass.data));
  ok('…and it opens the adult levels', (await visitor.call('/api/adult-check', { method: 'POST', body: { pin: guestPass.data.pass } })).data.ok === true);
  ok('a made-up guest pass doesn\'t', (await visitor.call('/api/adult-check', { method: 'POST', body: { pin: 'ag.9999999999999.' + 'x'.repeat(43) } })).data.ok === false);
  const p = await fresh.call('/api/arksid/adult-pass', { method: 'POST' });
  ok('an adult does', p.status === 200 && /^ap\./.test(p.data.pass));
  ok('…and it works wherever the adult PIN did', (await visitor.call('/api/adult-check', { method: 'POST', body: { pin: p.data.pass } })).data.ok === true &&
    (await visitor.call('/api/trivia/unlock', { method: 'POST', body: { pin: p.data.pass } })).data.ok === true);
  ok('a PIN does nothing', (await visitor.call('/api/adult-check', { method: 'POST', body: { pin: '123456' } })).data.ok === false);
  ok('a tampered pass does nothing', (await visitor.call('/api/adult-check', { method: 'POST', body: { pin: p.data.pass.slice(0, -2) + 'xx' } })).data.ok === false);
  ok('the games say an unlock is needed', (await visitor.call('/api/arcade-info')).data.adultRequiresPin === true);
  fake.users.alex.role = 'teen';
  await fresh.call('/auth/signin?return=%2F');
  ok('a role change takes the pass away', (await visitor.call('/api/adult-check', { method: 'POST', body: { pin: p.data.pass } })).data.ok === false);
  ok('there is no adult PIN to set', (await asAdmin('/api/comm/admin/adult-pin', 'POST', { pin: '654321' })).status === 400);

  console.log('\n-- admin links and clips --');
  const accounts = await asAdmin('/api/profiles/admin/accounts');
  ok('the admin sees every account the arcade has met', accounts.data.on && accounts.data.accounts.length === 2);
  const list = (await asAdmin('/api/profiles/admin')).data;
  ok('…and which profile each one plays as', list.find(x => x.id === 'abcdefabcdef0001').account.name === 'Milo');
  const sent = await asAdmin('/api/custom/admin/send', 'POST', { clip: 'rickroll', to: 'abcdefabcdef0001' });
  ok('a clip is sent through ARKS ID to the person', sent.status === 200 && fake.inbox.milo[0] === 'rickroll', JSON.stringify(sent.data));
  const got = await milo.call('/api/custom/inbox', { method: 'POST', body: {} });
  ok('…and plays for them once', got.data.clip && got.data.clip.name === 'rickroll' && !(await milo.call('/api/custom/inbox', { method: 'POST', body: {} })).data.clip);
  fake.inbox.milo = ['meme-cat'];
  const meme = (await milo.call('/api/custom/inbox', { method: 'POST', body: {} })).data.clip;
  ok('a meme sent from another app shows the picture from the images folder', meme && meme.meme === true && meme.url === '/custom/media/images/cat.gif', JSON.stringify(meme));
  fake.inbox.milo = ['meme-nope'];
  ok('…and one this arcade has no file for is skipped', !(await milo.call('/api/custom/inbox', { method: 'POST', body: {} })).data.clip);
  const moved = await asAdmin('/api/profiles/admin/abcdefabcdef0001/link', 'POST', { arksid_user: 'u_alex000001' });
  ok('the admin can move a wrong link', moved.status === 200 && (await asAdmin('/api/profiles/admin/accounts')).data.accounts.find(a => a.name === 'Alex').profile_id === 'abcdefabcdef0001');

  console.log('\n-- ARKS ID photos and team pictures --');
  // A fetch that sends a browser's cookies and keeps the raw bytes.
  const host = new URL(base).host;
  const getPicture = async (b, url, headers = {}) => {
    const cookie = b ? [...b.jar].filter(([k]) => k.startsWith(host + ' ')).map(([k, v]) => `${k.split(' ')[1]}=${v}`).join('; ') : '';
    const res = await fetch(base + url, { headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers } });
    return { status: res.status, type: res.headers.get('content-type') || '', body: Buffer.from(await res.arrayBuffer()) };
  };
  const kim = browser();
  fake.next = 'kim';
  await kim.call('/auth/signin?return=%2F');
  let kimMe = await kim.me();
  const kimAvatar = kimMe.profile && kimMe.profile.avatar;
  ok('a photo picked in ARKS ID becomes the avatar, with the icon kept to fall back on', /^photo:[A-Za-z0-9]+:[0-9a-f]{8}:arks:star:pink$/.test(kimAvatar), kimAvatar);
  const photoUrl = av => `/api/arksid/photo/${kimMe.profile.id}?v=${av.split(':')[2]}`;
  const before = fake.photoFetches;
  let pic = await getPicture(kim, photoUrl(kimAvatar));
  ok('the arcade serves the photo from its own address', pic.status === 200 && pic.type.startsWith('image/webp') && pic.body.subarray(0, 4).toString() === 'RIFF', `${pic.status} ${pic.type}`);
  await getPicture(kim, photoUrl(kimAvatar));
  ok('…fetching it from ARKS ID once and keeping it for a while', fake.photoFetches === before + 1, String(fake.photoFetches - before));
  ok('the admin page can show it too', (await getPicture(null, photoUrl(kimAvatar), { 'X-Admin-Token': ADMIN })).status === 200);
  ok('someone not signed in gets no photo, so their page draws the icon', (await getPicture(visitor, photoUrl(kimAvatar))).status === 404);
  ok('an address that isn\'t a profile gets nothing', (await getPicture(kim, '/api/arksid/photo/..%2F..%2Fetc')).status === 404);
  const csp = (await fetch(base + '/')).headers.get('content-security-policy') || '';
  ok('pages still only load pictures from the arcade itself', /img-src 'self' data:(;|$)/.test(csp), csp);
  fake.users.kim.avatar.image = `${fake.base}/avatars/teams/faithful.png`;
  await kim.call('/auth/signin?return=%2F');
  kimMe = await kim.me();
  pic = await getPicture(kim, photoUrl(kimMe.profile.avatar));
  ok('a team picture works the same way, under a new address', kimMe.profile.avatar !== kimAvatar && pic.status === 200 && pic.type.startsWith('image/png'), `${kimMe.profile.avatar} ${pic.status} ${pic.type}`);
  fake.users.kim.avatar.image = `${fake.base}/avatars/u_fake000001.webp?v=1`;
  await kim.call('/auth/signin?return=%2F');
  kimMe = await kim.me();
  ok('a file that only claims to be a picture is never served', (await getPicture(kim, photoUrl(kimMe.profile.avatar))).status === 404);
  fake.users.kim.avatar.image = 'https://elsewhere.example.com/avatars/u_kim0000001.webp';
  await kim.call('/auth/signin?return=%2F');
  kimMe = await kim.me();
  ok('a picture on some other site is ignored, and the icon shows', kimMe.profile.avatar === 'arks:star:pink', kimMe.profile.avatar);
  fake.users.kim.avatar.image = null;

  console.log('\n-- feedback pictures when the folder is full --');
  // This server was started with a tiny cap, so any picture is one too many.
  // The pretend ARKS ID acts like one without the feedback inbox, so the
  // arcade keeps these notes itself, as it does without ARKS ID.
  fake.inboxMissing = true;
  const pngHead = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const smallPng = 'data:image/png;base64,' + Buffer.concat([pngHead, Buffer.alloc(200)]).toString('base64');
  const miloToken = (await milo.me()).token;
  const full1 = await milo.call('/api/comm/feedback', { method: 'POST', body: { message: 'Look at this', picture: smallPng, profileToken: miloToken } });
  ok('the note still arrives, without its picture, and says so kindly', full1.status === 201 && full1.data.pictureDropped === true && /no room left/.test(full1.data.note), JSON.stringify(full1.data));
  await milo.call('/api/comm/feedback', { method: 'POST', body: { message: 'And this', picture: smallPng, profileToken: miloToken } });
  const inbox = (await asAdmin('/api/comm/admin/feedback')).data.items;
  const flags = inbox.filter(i => i.from === 'The arcade');
  ok('the admin is told once in the Comm Center, not for every note', flags.length === 1 && /500 MB/.test(flags[0].message), String(flags.length));
  ok('…and the notes themselves have no picture', inbox.filter(i => /^(Look at this|And this)$/.test(i.message)).every(i => !i.hasPicture));
  fake.inboxMissing = false;

  console.log('\n-- feedback goes to ARKS ID\'s one inbox --');
  // Milo signs in again (an earlier part of the suite signed this device out).
  fake.next = 'milo';
  await milo.call('/auth/signin?return=%2F');
  const localBefore = (await asAdmin('/api/comm/admin/feedback')).data.items.length;
  const fwd = await milo.call('/api/comm/feedback', { method: 'POST', body: { kind: 'issue', message: 'Snake is too fast.', game: 'snake', from: 'Not Milo', profileToken: miloToken, picture: smallPng, details: { page: '/snake.html?room=secret' } } });
  ok('a note is passed on to ARKS ID, and the sender is told it arrived', fwd.status === 201 && fwd.data.forwarded === true, JSON.stringify(fwd.data));
  const n1 = fake.notes[fake.notes.length - 1];
  ok('…as ARKS ID\'s kind, from the signed-in account, never a typed name', n1 && n1.kind === 'broken' && n1.person.user === 'u_milo000001' && !n1.person.guestName, JSON.stringify(n1 && n1.person));
  ok('…with its picture (not stored here, so the full folder doesn\'t matter)', n1.picture === true);
  ok('…with the game and device as the arcade\'s own facts, and the page without its ? part', n1.details.extra.game === 'snake' && /,/.test(n1.details.extra.device) && n1.details.page === '/snake.html', JSON.stringify(n1.details.extra));
  ok('…and nothing new in the Comm Center\'s own inbox', (await asAdmin('/api/comm/admin/feedback')).data.items.length === localBefore);
  const guestFb = await visitor.call('/api/comm/feedback', { method: 'POST', body: { kind: 'feature', message: 'Add mini golf!', from: 'Zed' } });
  ok('a guest\'s note goes with the name they typed', guestFb.status === 201 && fake.notes[fake.notes.length - 1].person.guestName === 'Zed' && fake.notes[fake.notes.length - 1].kind === 'idea');

  const mine = (b, p, body = {}) => b.call('/api/comm/mine' + p, { method: 'POST', body });
  let myList = (await mine(milo, '', { view: 'open' })).data.items;
  ok('My feedback comes from ARKS ID, in the arcade\'s words', myList.length === 1 && myList[0].id === n1.id && myList[0].message === 'Snake is too fast.' && myList[0].status === 'new' && myList[0].kind === 'issue', JSON.stringify(myList));
  fake.adminReply(n1.id, 'Which level?');
  fake.setStage(n1.id, 'seen');
  let thread = (await mine(milo, `/${n1.id}`)).data.thread;
  ok('the admin\'s reply from ARKS ID\'s console shows up here, and Seen reads as Seen', thread.status === 'pending' && thread.replies[0].fromAdmin && thread.replies[0].body === 'Which level?');
  ok('the sender answers', (await mine(milo, `/${n1.id}/reply`, { body: 'Level 3.' })).status === 201 && fake.notes.find(n => n.id === n1.id).replies[1].body === 'Level 3.');
  ok('…and fixes what they wrote', (await mine(milo, `/${n1.id}/edit`, { message: 'Snake is too fast on level 3.' })).status === 200 && fake.notes.find(n => n.id === n1.id).body === 'Snake is too fast on level 3.');
  fake.setStage(n1.id, 'wontfix');
  myList = (await mine(milo, '', { view: 'archive' })).data.items;
  ok('Won\'t fix in ARKS ID is the arcade\'s "canceled", in the Archive', myList.length === 1 && myList[0].status === 'canceled');
  ok('…and can\'t be edited anymore', (await mine(milo, `/${n1.id}/edit`, { message: 'again' })).status === 409);
  ok('Delete my copy goes through to ARKS ID', (await mine(milo, `/${n1.id}/delete`)).status === 200 && (await mine(milo, '', { view: 'archive' })).data.items.length === 0);
  ok('someone not signed in has no My feedback here', (await mine(visitor, '', { view: 'open' })).status === 401);

  // The admin page: a pointer to ARKS ID, and the older notes read-only.
  const page = (await asAdmin('/api/comm/admin/feedback')).data;
  ok('the admin page says where feedback lives now', page.inbox && page.inbox.url === `${fake.base}/admin` && page.inbox.waiting === 0, JSON.stringify(page.inbox));
  const old = page.items.find(i => i.message === 'Look at this');
  ok('older notes can\'t change status, get replies or be deleted', (await asAdmin(`/api/comm/admin/feedback/${old.id}`, 'PATCH', { status: 'completed' })).status === 409 &&
    (await asAdmin(`/api/comm/admin/feedback/${old.id}/replies`, 'POST', { body: 'Thanks' })).status === 409 &&
    (await asAdmin(`/api/comm/admin/feedback/${old.id}`, 'DELETE')).status === 409);
  const noted = await asAdmin(`/api/comm/admin/feedback/${old.id}`, 'PATCH', { status: old.status, note: 'Asked Milo about it' });
  ok('…but the admin\'s private note to self still saves', noted.status === 200 && noted.data.note === 'Asked Milo about it');

  fake.feedbackDown = true;
  const notesBefore = fake.notes.length;
  const queued = await milo.call('/api/comm/feedback', { method: 'POST', body: { message: 'Is anyone there?', profileToken: miloToken } });
  ok('with ARKS ID away, the sender is still told it arrived, and it waits to go later', queued.status === 201 && queued.data.forwarded === true && fake.notes.length === notesBefore &&
    (await asAdmin('/api/comm/admin/feedback')).data.inbox.waiting === 1);
  fake.feedbackDown = false;

  console.log('\n-- status reports --');
  // The first report goes a few seconds after the server starts.
  for (let i = 0; i < 40 && !fake.reports.length; i++) await new Promise(r => setTimeout(r, 250));
  const report = fake.reports[0] || {};
  ok('the arcade tells the sign-in service how it is doing, a few seconds after starting', fake.reports.length >= 1, JSON.stringify(fake.reports));
  ok('…with its build, Node version and how long it has been up', typeof report.version === 'string' && typeof report.commit === 'string' &&
    report.node === process.versions.node && Number.isInteger(report.uptimeSec), JSON.stringify(report));
  ok('…its database size and the free disk space where its data lives', report.dbBytes > 0 && report.diskTotalBytes > 0 &&
    report.diskFreeBytes >= 0 && report.diskFreeBytes <= report.diskTotalBytes, JSON.stringify(report));

  console.log('\n-- criss cross: adults only on the unfiltered list --');
  const kimCB = browser();
  fake.next = 'kim';
  await kimCB.call('/auth/signin?return=%2F');
  const samCB = browser();
  fake.next = 'sam';
  await samCB.call('/auth/signin?return=%2F');
  const [kimCC, samCC, miloCC] = [await kimCB.me(), await samCB.me(), await milo.me()];
  const kimPass = (await kimCB.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
  const samPass = (await samCB.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
  const cc = (p, who, { method = 'GET', body, pass } = {}) => fetch(`${base}/api/crisscross${p}`, {
    method, headers: { 'X-Profile-Token': who.token, ...(pass ? { 'X-Adult-Pin': pass } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  }).then(async r => ({ status: r.status, data: await r.json().catch(() => null) }));
  ok('there is no list of people to pick from', (await cc('/people', kimCC)).status === 404);
  const grown = await cc('/games', kimCC, { method: 'POST', body: { kind: 'online', seats: 2, dictionary: 'adult' }, pass: kimPass });
  ok('an adult opens a lobby on the unfiltered list', grown.status === 201 && grown.data.game.status === 'waiting');
  const grownCode = grown.data.game.joinCode;
  const kidTry = await cc(`/lobby/${grownCode}/join`, miloCC, { method: 'POST', body: {}, pass: kimPass });
  ok('a kid can\'t join it, even holding an adult\'s pass', kidTry.status === 403, JSON.stringify(kidTry.data));
  ok('an adult can\'t join it without their own pass', (await cc(`/lobby/${grownCode}/join`, samCC, { method: 'POST', body: {} })).status === 403);
  ok('two adults can play one', (await cc(`/lobby/${grownCode}/join`, samCC, { method: 'POST', body: {}, pass: samPass })).status === 200);
  ok('…each opening it with their own adult pass', (await cc(`/games/${grown.data.id}`, samCC)).status === 403 &&
    (await cc(`/games/${grown.data.id}`, samCC, { pass: samPass })).status === 200);
  ok('a kid holding an adult\'s pass still can\'t start one', (await cc('/games', miloCC, { method: 'POST', body: { kind: 'local', players: [{ name: 'A' }, { name: 'B' }], dictionary: 'adult' }, pass: kimPass })).status === 403);
  const kidLobby = await cc('/games', miloCC, { method: 'POST', body: { kind: 'online', seats: 2 } });
  ok('a kid can open a family-words lobby, and an adult can join it', kidLobby.status === 201 &&
    (await cc(`/lobby/${kidLobby.data.game.joinCode}/join`, kimCC, { method: 'POST', body: {} })).status === 200);

  console.log('\n-- notifications: your turn in Words with Family --');
  // Notifications go out in the background, so wait for them to land (or for nothing to).
  const settle = async (want = 1) => { for (let i = 0; i < 40 && fake.pushes.length < want; i++) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, 150)); };
  const sub = n => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'x', auth: 'y' } });
  ok('the page gets the key to turn notifications on with', (await browser().call('/api/push/key')).data.publicKey === 'B' + 'A'.repeat(86));
  ok("someone signed out can't turn them on", (await browser().call('/api/push/subscribe', { method: 'POST', body: { subscription: sub('nobody') } })).status === 401);
  ok('a signed-in phone turns them on', (await samCB.call('/api/push/subscribe', { method: 'POST', body: { subscription: sub('sam') } })).status === 200 &&
    fake.pushSubs[fake.users.sam.id].length === 1);
  ok("…and something that isn't a push address is turned away", (await samCB.call('/api/push/subscribe', { method: 'POST', body: { subscription: sub('x').endpoint } })).status === 400);
  await kimCB.call('/api/push/subscribe', { method: 'POST', body: { subscription: sub('kim') } });
  fake.pushes.length = 0;
  const ng = await cc('/games', kimCC, { method: 'POST', body: { kind: 'online', seats: 2 } });
  await settle(0);
  ok('opening a lobby tells nobody', fake.pushes.length === 0, JSON.stringify(fake.pushes));
  // Sam finds the lobby and joins, which starts the game. Kim hosts, so Kim is first, and is told.
  await cc(`/lobby/${ng.data.game.joinCode}/join`, samCC, { method: 'POST', body: {} });
  await settle();
  const toSam = fake.pushes.filter(p => p.to === fake.users.sam.id), toKim = () => fake.pushes.filter(p => p.to === fake.users.kim.id);
  ok('the game starting tells whoever is first, with a link straight to it', toKim().length === 1 && toKim()[0].body === 'Everyone\'s ready, the game started. You\'re first!' &&
    toKim()[0].url === `/crisscross.html?game=${ng.data.id}` && toKim()[0].tag === `ww-${ng.data.id}`, JSON.stringify(fake.pushes));
  ok('…and the one whose joining started it hears who that is, never that someone "started a game with" them', toSam.length === 1 &&
    toSam[0].body === 'Everyone\'s ready, the game started. Kim is first, I\'ll let you know when it\'s your turn.' && toSam[0].kind === 'started' && toSam[0].from === undefined, JSON.stringify(toSam));
  ok('…saying it is a new game, in Words with Family (contract v16)', toKim()[0].kind === 'started' && toKim()[0].game === 'Words with Family', JSON.stringify(toKim()[0]));
  {
    // Three seats, and the host starts with two in: the host pressed the button, so only the other one is told.
    fake.pushes.length = 0;
    const early = await cc('/games', kimCC, { method: 'POST', body: { kind: 'online', seats: 3 } });
    await cc(`/lobby/${early.data.game.joinCode}/join`, samCC, { method: 'POST', body: {} });
    await settle(0);
    ok('joining a lobby that isn\'t full tells nobody', fake.pushes.length === 0, JSON.stringify(fake.pushes));
    await cc(`/games/${early.data.id}/start`, kimCC, { method: 'POST', body: {} });
    await settle();
    ok('the host starting a game tells the others who started it and who is first', fake.pushes.length === 1 && fake.pushes[0].to === fake.users.sam.id &&
      fake.pushes[0].body === 'Kim started a game with you. Kim is first, I\'ll let you know when it\'s your turn.' && fake.pushes[0].from === fake.users.kim.id, JSON.stringify(fake.pushes));
    fake.pushes.length = 0;
  }
  // Whoever goes first passes; the other one hears about it.
  let g = (await cc(`/games/${ng.data.id}`, kimCC)).data;
  const [first, second, secondKey] = g.you === g.turn ? [kimCC, samCC, 'sam'] : [samCC, kimCC, 'kim'];
  const firstName = first === kimCC ? 'Kim' : 'Sam';
  fake.pushes.length = 0;
  ok('a move goes through', (await cc(`/games/${ng.data.id}/pass`, first, { method: 'POST', body: {} })).status === 200);
  await settle();
  const told = fake.pushes.filter(p => p.to === fake.users[secondKey].id);
  ok("…and the next player hears it's their turn, and what was played", fake.pushes.length === 1 && told.length === 1 &&
    told[0].body === `${firstName} passed. Your move!` && told[0].title === 'Words with Family', JSON.stringify(fake.pushes));
  ok('…as a turn, from the player who moved', told[0].kind === 'turn' && told[0].from === fake.users[first === kimCC ? 'kim' : 'sam'].id, JSON.stringify(told[0]));
  fake.pushDown = true;
  ok("a move still goes through when the notification can't be sent", (await cc(`/games/${ng.data.id}/pass`, second, { method: 'POST', body: {} })).status === 200);
  await settle();
  fake.pushDown = false;
  ok('a game against the computer never sends any', await (async () => {
    fake.pushes.length = 0;
    await cc('/games', kimCC, { method: 'POST', body: { kind: 'local', players: [{ name: 'Kim' }, { name: 'Computer', bot: true }] } });
    await settle();
    return fake.pushes.length === 0;
  })());
  console.log('\n-- Discord #trophies: a new #1 (contract v16) --');
  fake.trophies = [];
  const top = await fetch(`${base}/api/scores/launcher`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ score: 49999, board: 'points', profileToken: kimCC.token }) });
  await new Promise(r => setTimeout(r, 200));
  const t0 = fake.trophies[0] || {};
  ok('a new #1 on an all-time board goes to the trophy channel, as that person', top.status === 201 && t0.game === 'ARKS Launcher' && t0.who === fake.users.kim.id && /49,999 points/.test(t0.score), JSON.stringify(fake.trophies));
  fake.trophies = [];
  await fetch(`${base}/api/scores/launcher`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ score: 10, board: 'points', initials: 'LOW' }) });
  await new Promise(r => setTimeout(r, 200));
  ok('…and a score that isn\'t #1 doesn\'t', fake.trophies.length === 0);
  console.log('\n-- notifications: opening a lobby tells nobody --');
  {
    // A lobby is found in the lists. Nobody is picked, so nobody gets a notification about it.
    fake.pushes.length = 0;
    const chessCall = (p, who, body) => fetch(`${base}/api/chess${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': who.token }, body: JSON.stringify(body || {}) })
      .then(async r => ({ status: r.status, data: await r.json().catch(() => null) }));
    const hostRoom = (await chessCall('/rooms', kimCC, { color: 'w', who: 'selected', allowed: [samCC.profile.id] })).data;
    const lobbySeat = { playerId: hostRoom.playerId, token: hostRoom.token };
    ok('a Chess lobby opens', !!hostRoom.code, JSON.stringify(hostRoom));
    ok('there is no way to send it to someone', (await chessCall(`/rooms/${hostRoom.code}/invite`, kimCC, { ...lobbySeat, to: [samCC.profile.id] })).status === 404);
    await settle(0);
    ok('…and nobody was told about it', fake.pushes.length === 0, JSON.stringify(fake.pushes));
    // Sam finds the lobby and joins; a chat message from Kim reaches Sam, who isn't looking at the game.
    await chessCall(`/rooms/${hostRoom.code}/join`, samCC, {});
    fake.pushes.length = 0;
    await chessCall(`/rooms/${hostRoom.code}/chat`, kimCC, { ...lobbySeat, text: 'ready when you are' });
    await settle();
    const chatPush = fake.pushes.filter(p => p.to === fake.users.sam.id);
    ok('a chat message tells the others who aren\'t looking, as a chat, never with the words', chatPush.length === 1 && chatPush[0].kind === 'chat' &&
      chatPush[0].body === 'Kim sent a chat message in Chess.' && !/ready when/.test(JSON.stringify(chatPush[0])) && !fake.pushes.some(p => p.to === fake.users.kim.id), JSON.stringify(fake.pushes));
    // urlAsGiven is the address as the game itself wrote it, before the arcade put anything right (arcade/push.js).
    const both = list => JSON.stringify(list.map(p => [p.urlAsGiven, p.url]));
    ok('…and tapping it opens that Chess game: Chess gives a path that starts with /', chatPush.length === 1 && chatPush[0].urlAsGiven === `/chess.html?room=${hostRoom.code}` &&
      chatPush[0].url === chatPush[0].urlAsGiven, both(chatPush));
    // The game starts and Kim (White) moves while Sam isn't looking: Sam hears it's their move.
    const samSeat = (await chessCall(`/rooms/${hostRoom.code}/join`, samCC, {})).data;
    await chessCall(`/rooms/${hostRoom.code}/ready`, samCC, { playerId: samSeat.playerId, token: samSeat.token, ready: true });
    fake.pushes.length = 0;
    await chessCall(`/rooms/${hostRoom.code}/start`, kimCC, lobbySeat);
    await settle();
    ok('Chess starting tells the player who isn\'t looking who started it and who is first, and not the host', fake.pushes.length === 1 && fake.pushes[0].to === fake.users.sam.id && fake.pushes[0].kind === 'started' &&
      fake.pushes[0].body === 'Kim started a game with you. Kim is first, I\'ll let you know when it\'s your turn.' && fake.pushes[0].tag === `chess-${hostRoom.code}`, JSON.stringify(fake.pushes));
    fake.pushes.length = 0;
    const moved = await chessCall(`/rooms/${hostRoom.code}/move`, kimCC, { ...lobbySeat, from: 'e2', to: 'e4' });
    await settle();
    const turnPush = fake.pushes.filter(p => p.to === fake.users.sam.id);
    ok('a Chess move tells the other player it\'s their move, as a turn', moved.status === 200 && turnPush.length === 1 && turnPush[0].kind === 'turn' &&
      turnPush[0].body === 'Kim moved. Your move!' && turnPush[0].tag === `chess-${hostRoom.code}`, JSON.stringify([moved.status, fake.pushes]));
    ok('…with an address that opens that game: Chess gives a path that starts with /', turnPush.length === 1 && turnPush[0].urlAsGiven === `/chess.html?room=${hostRoom.code}` &&
      turnPush[0].url === turnPush[0].urlAsGiven, both(turnPush));
    await chessCall(`/rooms/${hostRoom.code}/leave`, kimCC, lobbySeat);

    // The other games with a lobby chat: Know-It-All, and the two card games.
    const gameCall = (p, who, body) => fetch(`${base}/api${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Token': who.token }, body: JSON.stringify(body || {}) })
      .then(async r => ({ status: r.status, data: await r.json().catch(() => null) }));
    for (const [game, page, made] of [['trivia', 'trivia', { name: 'Kim', settings: {} }], ['partdeux', 'partdeux', { name: 'Kim', level: 'kids' }], ['daredevil', 'daredevil', { name: 'Kim', level: 'kids' }]]) {
      const host = (await gameCall(`/${game}/rooms`, kimCC, made)).data || {};
      await gameCall(`/${game}/rooms/${host.code}/join`, samCC, { name: 'Sam' });
      fake.pushes.length = 0;
      const said = await gameCall(`/${game}/rooms/${host.code}/chat`, kimCC, { playerId: host.playerId, token: host.token, text: 'hello there' });
      await settle();
      const heard = fake.pushes.filter(p => p.to === fake.users.sam.id);
      ok(`a chat message in a ${game} lobby opens that lobby: /${page}.html?join=…`, said.status === 200 && heard.length === 1 && heard[0].kind === 'chat' &&
        heard[0].urlAsGiven === `/${page}.html?join=${host.code}` && heard[0].url === heard[0].urlAsGiven, JSON.stringify([host.code, said.status, fake.pushes]));
      await gameCall(`/${game}/rooms/${host.code}/leave`, kimCC, { playerId: host.playerId, token: host.token });
    }
  }

  console.log('\n-- notifications: a ban, for the admin and for the player --');
  {
    const alexCB = browser();
    fake.next = 'alex';
    await alexCB.call('/auth/signin?return=%2F');
    const alexCC = await alexCB.me();
    const as = (b, me) => (p, body) => b.call('/api' + p, { method: 'POST', body: body || {}, headers: { 'X-Profile-Token': me.token } });
    const kimDoes = as(kimCB, kimCC), alexDoes = as(alexCB, alexCC);
    const askBan = async () => {
      for (const ban of [false, true]) {
        const room = (await kimDoes('/daredevil/rooms', { name: 'Kim', level: 'kids' })).data;
        const seat = (await alexDoes(`/daredevil/rooms/${room.code}/join`, { name: 'Alex' })).data;
        fake.pushes.length = 0;
        const r = await kimDoes('/removals', { game: 'daredevil', code: room.code, playerId: room.playerId, token: room.token, seat: seat.playerId, reason: 'rude', note: 'test', ban });
        await settle(ban ? 1 : 0);
        if (r.status >= 300) return r;
        await kimDoes(`/daredevil/rooms/${room.code}/leave`, { playerId: room.playerId, token: room.token });
      }
      return (await asAdmin('/api/removals/admin/bans')).data.waiting.find(w => w.player === 'Alex');
    };
    const w = await askBan();
    const toAdmin = fake.pushes[0] || {};
    ok('someone asking for a ban tells the admins, as an admin notice', !!w && !!w.ban && fake.pushes.length === 1 && toAdmin.to === fake.users.sam.id && toAdmin.kind === 'admin' && toAdmin.title === 'For the admins' && toAdmin.url === '/admin.html#bans', JSON.stringify([w, fake.pushes]));
    const answer = async (path, body) => { fake.pushes.length = 0; await asAdmin(`/api/removals/admin/bans/${w.ban}/${path}`, 'POST', body); await settle(); return fake.pushes; };
    const news = async () => (await alexCB.call('/api/removals/news', { headers: { 'X-Profile-Token': alexCC.token } })).data;
    {
      // Signing out starts a guest's wait on that device by itself: how long ago the arcade last saw them there, or
      // whether it ever did, doesn't matter.
      const out = browser();
      fake.next = 'alex';
      await out.call('/auth/signin?return=%2F');
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(path.join(root, 'data', 'test-arksid.db'), { timeout: 5000 });
      db.exec('PRAGMA busy_timeout = 5000');
      db.exec('DELETE FROM lobby_ban_devices');
      const door = async () => { const r = await out.call('/api/daredevil/rooms', { method: 'POST', body: { name: 'Gail', level: 'kids' } }); return [r.status, (r.data || {}).error || '']; };
      const left = await out.call('/auth/signout', { method: 'POST', body: {} });
      const marks = db.prepare('SELECT COUNT(*) AS n FROM lobby_ban_devices').get().n;
      const tried = await door();
      ok('a banned person signing out starts the wait for guests on that device', left.status === 200 && marks === 1 && tried[0] === 403 && /^Guests can't join or create lobbies on this device for \d+ more minutes\./.test(tried[1]), JSON.stringify([left.status, marks, tried]));
      db.exec('DELETE FROM lobby_ban_devices');
      db.close();
      ok('...and without it that guest gets in', (await door())[0] < 300);
    }
    let said = await answer('decide', { ban: true, length: '1h' });
    const card = (await news()).answers[0] || {};
    ok('the player hears it, in the words the card uses', said.length === 1 && said[0].to === fake.users.alex.id && said[0].kind === 'ban' &&
      said[0].title === 'Lobby ban' && said[0].body === 'The admin banned you from every lobby for 1 hour, for being rude. You can still play on your own.' &&
      said[0].body === `${card.line} ${card.under}`, JSON.stringify([said, card]));
    said = await answer('end');
    ok('and when it ends early', said.length === 1 && said[0].kind === 'ban' && said[0].body === 'Your ban is over, you can join lobbies again.', JSON.stringify(said));
    {
      // Two bans at once, which the pages don't make: the end of one doesn't say they can join.
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(path.join(root, 'data', 'test-arksid.db'), { timeout: 5000 });
      db.exec('PRAGMA busy_timeout = 5000');
      const cols = 'removal_id, asked_at, player_name, player_profile, player_dev, times, host_name, host_profile, host_dev, lobby, reason, other';
      const twin = state => Number(db.prepare(`INSERT INTO lobby_bans (${cols}, state, length, decided_at) SELECT ${cols}, ?, ?, ? FROM lobby_bans WHERE id = ?`)
        .run(state, state === 'banned' ? 'open' : null, state === 'banned' ? Date.now() : null, w.ban).lastInsertRowid);
      const [one, two, asked] = [twin('banned'), twin('banned'), twin('waiting')];
      const say = async (id, path, body) => { fake.pushes.length = 0; await asAdmin(`/api/removals/admin/bans/${id}/${path}`, 'POST', body); await settle(); return (fake.pushes[0] || {}).body; };
      const said = [await say(one, 'end'), await say(asked, 'decide', { ban: false })];
      const cards = await news();
      ok('one of two bans ending never says they can join', said[0] === 'That ban is over. You\'re still banned from every lobby, because of another ban.' &&
        said[1] === 'The admin decided not to ban you. You\'re still banned from every lobby, because of another ban.', JSON.stringify(said));
      ok('nor does the card', cards.over.length > 0 && !/can join/.test(JSON.stringify([cards.over, cards.answers.filter(a => !a.banned)])), JSON.stringify(cards));
      ok('the last one ending does', await say(two, 'end') === 'Your ban is over, you can join lobbies again.');
      db.prepare('DELETE FROM lobby_bans WHERE id IN (?, ?, ?)').run(one, two, asked);
      db.close();
    }
    ok('it\'s in their bell', (await alexCB.call('/api/bell')).data.items.some(i => i.kind === 'ban'));
  }

  {
    const on = async (c = samCB, endpoint = sub('sam').endpoint) => (await c.call('/api/push/check', { method: 'POST', body: { endpoint } })).data.on;
    ok('a device can ask whether it\'s still on, for its own person only', await on() === true && await on(kimCB) === false && await on(samCB, '') === null);
    ok('someone signed out can\'t ask', (await browser().call('/api/push/check', { method: 'POST', body: { endpoint: sub('sam').endpoint } })).status === 401);
    fake.pushDown = true;
    ok('with the sign-in service away, it can\'t say', await on() === null);
    fake.pushDown = false; fake.pushOld = true;
    ok('…and an older one can\'t either', await on() === null);
    fake.pushOld = false;
    const kept = fake.pushSubs[fake.users.sam.id];
    fake.pushSubs[fake.users.sam.id] = [];
    ok('stopped from the account page, it\'s off, and asking doesn\'t turn it on', await on() === false && fake.pushSubs[fake.users.sam.id].length === 0);
    fake.pushSubs[fake.users.sam.id] = kept;
  }
  ok('a phone can turn them off again', (await samCB.call('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub('sam').endpoint } })).status === 200 &&
    fake.pushSubs[fake.users.sam.id].length === 0);
  await samCB.call('/api/push/subscribe', { method: 'POST', body: { subscription: sub('sam2') } });
  ok('…and on once more', fake.pushSubs[fake.users.sam.id].length === 1, JSON.stringify(fake.pushSubs[fake.users.sam.id]));
  await samCB.call('/auth/signout', { method: 'POST' });
  ok('signing out on a phone stops its notifications', fake.pushSubs[fake.users.sam.id].length === 0, JSON.stringify(fake.pushSubs[fake.users.sam.id]));
  // (Last, because it uses up the tries this address has.) Trying to turn them on too often never keeps anyone from turning them off, or asking.
  {
    const from = { method: 'POST', body: { subscription: sub('x').endpoint } };
    let last = 0;
    for (let i = 0; i < 31 && last !== 429; i++) last = (await kimCB.call('/api/push/subscribe', from)).status;
    ok('after too many tries at turning them on, turning them off and asking still work', last === 429 &&
      (await kimCB.call('/api/push/check', { method: 'POST', body: { endpoint: sub('kim').endpoint } })).data.on === true &&
      (await kimCB.call('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub('kim').endpoint } })).status === 200, String(last));
  }

  console.log('\n-- game switches and the banner from the sign-in service --');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const guest = browser();
  const closedFor = async b => (await b.call('/api/arcade-info')).data.games.closed;
  // A no-op save on the admin page's game list: it also sends the list again
  // and forgets the answers it kept, so the next question is a fresh one.
  const resave = async (closed) => {
    const h = (await asAdmin('/api/comm/admin/home-games')).data;
    return asAdmin('/api/comm/admin/home-games', 'POST', { order: h.order, hidden: h.hidden, closed: closed || h.closed, sort: h.sort });
  };
  const home = (await asAdmin('/api/comm/admin/home-games')).data;
  ok('the admin page says the sign-in service can switch games too', home.arksId === true);
  for (let i = 0; i < 40 && !fake.features; i++) await wait(250);
  ok('it hands over its own Discord address once, and a blank one says there is none', JSON.stringify(fake.discordAddresses) === '[""]', JSON.stringify(fake.discordAddresses));
  const chessF = (fake.features || []).find(x => x.key === 'game.chess');
  ok('the arcade tells it every game, named, each on for everyone by default',
    !!fake.features && fake.features.every(x => x.key.startsWith('game.') && x.group === 'Games') && fake.features.length >= 14 &&
    !!chessF && chessF.name === 'Chess' && chessF.on === true && chessF.roles.guest === true && chessF.roles.kid === true, JSON.stringify(chessF));
  ok('nothing is closed until someone closes something', (await closedFor(guest)).length === 0 && (await closedFor(milo)).length === 0);

  await resave(['snake']);
  for (let i = 0; i < 40 && (fake.features.find(x => x.key === 'game.snake') || {}).on !== false; i++) await wait(250);
  ok('turning a game off on the admin page still works, and becomes its default there', (await closedFor(guest)).includes('snake') &&
    fake.features.find(x => x.key === 'game.snake').on === false);

  fake.set['game.chess'] = { all: false };
  await resave();
  ok('Chess turned off for everyone in the sign-in service closes it for guests and the signed in', (await closedFor(guest)).includes('chess') &&
    (await closedFor(milo)).includes('chess'));
  fake.set['game.chess'].people = { [fake.users.milo.id]: 'on' };
  await resave();
  ok('…except for someone it turned on for', !(await closedFor(milo)).includes('chess') && (await closedFor(guest)).includes('chess'));
  fake.set['game.snake'] = { all: true };
  await resave();
  ok('a game the sign-in service turned on opens, even when the admin page has it off', !(await closedFor(guest)).includes('snake'));
  fake.set = {};
  await resave([]);
  ok('…and with nothing set there, everything is back the way it was', (await closedFor(guest)).length === 0);

  fake.banner = { id: 3, text: 'The arcade is getting an update tonight at 9.', tone: 'warning', until: null, at: Date.now() };
  const bn = (await guest.call('/api/banner')).data;
  ok('the banner from the sign-in service is handed to the pages', !!bn.banner && bn.banner.text === fake.banner.text && bn.banner.tone === 'warning', JSON.stringify(bn));
  const chessPage = await fetch(base + '/chess.html').then(r => r.text());
  ok('…and every page loads the banner script', chessPage.includes('<script src="banner.js" defer></script>'));

  console.log('\n-- the admin page: an ARKS ID admin is straight in --');
  {
    const sam = browser();
    fake.next = 'sam';
    await sam.call('/auth/signin?return=%2Fadmin.html');
    const s = (await sam.call('/api/admin/session')).data;
    ok('an ARKS ID admin is straight into the admin page, with no PIN or password', s.admin === true && s.signedIn === true && s.arksId === true, JSON.stringify(s));
    ok('…and the admin routes answer them', (await sam.call('/api/admin/version')).status === 200 && (await sam.call('/api/admin/scores')).status === 200);
    const kid = browser();
    fake.next = 'milo';
    await kid.call('/auth/signin?return=%2Fadmin.html');
    const k = (await kid.call('/api/admin/session')).data;
    ok('a kid signed in with ARKS ID is not the admin', k.admin === false && k.arksId === true, JSON.stringify(k));
    ok('…and the admin routes turn them away', (await kid.call('/api/admin/version')).status === 401);
    const lost = browser();
    const ways = (await lost.call('/api/admin/session')).data;
    ok('recovery: the page learns there\'s a PIN and a password to try', ways.admin === false && ways.hasPin === true && ways.hasPassword === true);
    ok('…a wrong PIN is refused', (await lost.call('/api/admin/login', { method: 'POST', body: { pin: '000000' } })).status === 401);
    ok('…the admin PIN from setup opens it', (await lost.call('/api/admin/login', { method: 'POST', body: { pin: '135790' } })).status === 200);
    const r = (await lost.call('/api/admin/session')).data;
    ok('…as recovery, not as an ARKS ID admin', r.admin === true && r.signedIn === false && (await lost.call('/api/admin/version')).status === 200);

    // Signing out takes the admin page with it.
    const adultThemes = async who => ((await who.call('/api/themes')).data || []).filter(t => t.adult).length;
    const all = (await browser().call('/api/themes', { headers: { 'X-Admin-Token': ADMIN } })).data.filter(t => t.adult).length;
    ok('an ARKS ID admin on the admin page sees the adult themes too', all > 0 && await adultThemes(sam) === all, `${await adultThemes(sam)} of ${all}`);
    await sam.call('/auth/signout', { method: 'POST', follow: false });
    ok('…and after signing out of the arcade, that browser doesn\'t', await adultThemes(sam) === 0);
    ok('…and the admin page turns it away', (await sam.call('/api/admin/version')).status === 401 && (await sam.call('/api/admin/session')).data.admin === false);
    fake.next = 'milo';
  }

  console.log('\n-- signing out --');
  const miloPage = (await milo.me()).profile.id, still = async (b, id) => (await b.call(`/api/arksid/still?as=${id}`)).data;
  ok('a page left open hears that its person is still signed in', JSON.stringify(await still(milo, miloPage)) === '{"on":true,"same":true}');
  ok('…but not for somebody else, and not without saying who', (await still(milo, 'nobody')).same === false && (await milo.call('/api/arksid/still')).data.same === false);
  {
    // The page belongs to someone else, and Milo is the one signed in: asking says so, and isn't Milo using the arcade.
    const db = new (require('node:sqlite').DatabaseSync)(path.join(root, 'data', 'test-arksid.db')), age = () => db.prepare('UPDATE arcade_signins SET checked_at = checked_at - 600000').run();
    const used = () => JSON.stringify(db.prepare('SELECT token_hash, used_at FROM arcade_signins ORDER BY token_hash').all());
    const touches = fake.sessionTouches, checks = fake.sessionChecks, before = used();
    let last = null;
    for (let i = 0; i < 4; i++) { age(); last = await milo.call('/api/arksid/now'); }
    ok('…and when somebody else is signed in, it says who, and nothing more', JSON.stringify(Object.keys(last.data.who)) === '["id","name"]' && last.data.who.id === miloPage);
    ok('…without counting as them using the arcade', fake.sessionChecks > checks && fake.sessionTouches === touches && used() === before && last.cookies.length === 0);
    db.close();
  }
  const out = await milo.call('/auth/signout', { method: 'POST', follow: false });
  ok('signing out ends the arcade sign-in only, and stays on the arcade (contract v19)', out.data.next === '/');
  ok('…and the device is signed out', (await milo.me()).signedIn === false);
  ok('…and a page left open hears that too', (await still(milo, miloPage)).same === false);

  console.log('\n-- an adult pass ends with the sign-in it was made for --');
  {
    const spin = (p, { body, key } = {}) => fetch(`${base}/api/spinsolve${p}`, {
      method: body ? 'POST' : 'GET', headers: { ...(key ? { 'X-Adult-Pin': key } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    }).then(async r => ({ status: r.status, data: await r.json().catch(() => null) }));
    const checks = key => visitor.call('/api/adult-check', { method: 'POST', body: { pin: key } }).then(r => r.data.ok);
    // Kim is signed in on two devices, and each one gets a pass of its own.
    const kimTablet = browser();
    fake.next = 'kim';
    await kimTablet.call('/auth/signin?return=%2F');
    const phonePass = (await kimCB.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
    const tabletPass = (await kimTablet.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
    const game = await spin('/run/start', { body: { level: 'filthy', names: ['Kim'] }, key: tabletPass });
    ok('while the adult is signed in, the pass opens an adult game', game.status === 201 && game.data.adult === true, JSON.stringify(game.data).slice(0, 120));
    ok('…and both devices\' passes work', (await checks(phonePass)) === true && (await checks(tabletPass)) === true);
    await kimTablet.call('/auth/signout', { method: 'POST', follow: false });
    ok('signing out on one device ends that device\'s pass', (await checks(tabletPass)) === false);
    ok('…so it can\'t start an adult game anymore', (await spin('/run/start', { body: { level: 'filthy', names: ['Kim'] }, key: tabletPass })).status === 403);
    ok('…or pick one back up', (await spin(`/run/${game.data.id}`, { key: tabletPass })).status === 403);
    ok('…and it gets no jokes or puzzles with it', !JSON.stringify((await spin(`/run/${game.data.id}`, { key: tabletPass })).data).includes('banter'));
    ok('the device still signed in keeps its pass', (await checks(phonePass)) === true && (await spin(`/run/${game.data.id}`, { key: phonePass })).status === 200);
    ok('a pass in the old shape, with no sign-in in it, opens nothing', (await checks(phonePass.split('.').filter((part, i) => i !== 3).join('.'))) === false);
    await kimCB.call('/auth/signout', { method: 'POST', follow: false });
    ok('…and once that one signs out too, nothing of Kim\'s opens an adult level', (await checks(phonePass)) === false);

    // One browser signing in twice has one sign-in (ARKS ID hands it the same session),
    // which the arcade holds two records of. Signing out ends both.
    const twice = browser();
    fake.next = 'kim';
    await twice.call('/auth/signin?return=%2F');
    await twice.call('/auth/signin?return=%2F');
    const twicePass = (await twice.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
    ok('a browser that signed in twice gets a pass that works', (await checks(twicePass)) === true);
    await twice.call('/auth/signout', { method: 'POST', follow: false });
    ok('…and signing out ends it, though the arcade held two records of that sign-in', (await checks(twicePass)) === false);
    ok('…for starting an adult game too', (await spin('/run/start', { body: { level: 'filthy', names: ['Kim'] }, key: twicePass })).status === 403);
    // Signing out of the arcade leaves ARKS ID signed in (contract v19), so signing in here
    // again comes back with the same ARKS ID sign-in. The old pass must stay dead.
    fake.next = 'kim';
    await twice.call('/auth/signin?return=%2F');
    ok('signing in again after signing out does not bring the old pass back',(await checks(twicePass)) === false);
    const backPass = (await twice.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
    ok('…and a new pass works', (await checks(backPass)) === true && backPass !== twicePass);
    await twice.call('/auth/signout', { method: 'POST', follow: false });

    // The arcade's own cookie runs out before ARKS ID's sign-in does; the page then signs
    // in again by itself, which leaves the old record behind. Signing out ends that one too.
    const longTime = browser();
    await longTime.call('/auth/signin?return=%2F');
    const arcadeHost = new URL(base).host;
    ok('the arcade set its sign-in cookie', longTime.jar.delete(`${arcadeHost} arcade_me`));
    ok('…and without it the browser counts as signed out', (await longTime.me()).signedIn === false);
    await longTime.call('/auth/signin?silent=1&return=%2F');
    ok('the page signs in again by itself', (await longTime.me()).signedIn === true);
    const latePass = (await longTime.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
    ok('…and its pass works', (await checks(latePass)) === true);
    await longTime.call('/auth/signout', { method: 'POST', follow: false });
    ok('signing out ends the pass, with nothing left over from the first cookie', (await checks(latePass)) === false);

    // A sign-in can also end on ARKS ID's side (signed out there, or from another app)
    // while a game sits open in a tab that never asks who's signed in. Using the pass
    // makes the arcade ask ARKS ID in the background, so it stops soon after.
    const openTab = browser();
    await openTab.call('/auth/signin?return=%2F');
    const tabPass = (await openTab.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
    ok('a pass for a game left open in a tab works', (await checks(tabPass)) === true);
    const before = new Set(fake.sessions.keys());
    const mine = [...fake.sessions].filter(([, v]) => v.key === 'kim' && v.valid).map(([id]) => id).pop();
    fake.sessions.get(mine).valid = false;
    await new Promise(r => setTimeout(r, 1200));
    ok('the sign-in ended at ARKS ID, and nothing was made in its place', before.size === fake.sessions.size && fake.sessions.get(mine).valid === false);
    await checks(tabPass);   // this use sets the check going
    await new Promise(r => setTimeout(r, 400));
    ok('…so the pass stops, without that tab loading a page', (await checks(tabPass)) === false);
    ok('…for picking up or starting an adult game too', (await spin('/run/start', { body: { level: 'filthy', names: ['Kim'] }, key: tabPass })).status === 403);

    // That same background check also brings news about the person: an account that
    // stops being an adult's loses its pass, even while the pass is in steady use.
    const roleTab = browser();
    await roleTab.call('/auth/signin?return=%2F');
    const rolePass = (await roleTab.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
    ok('an adult\'s pass works', (await checks(rolePass)) === true);
    fake.users.kim.role = 'kid';
    await new Promise(r => setTimeout(r, 1200));
    await checks(rolePass);   // sets the check going
    await new Promise(r => setTimeout(r, 400));
    ok('after the account became a kid\'s, the pass in use is refused', (await checks(rolePass)) === false);
    ok('…and the arcade says kid when that device asks who\'s signed in', (await roleTab.me()).role === 'kid');
    fake.users.kim.role = 'adult';

    // Two records of one sign-in, and the sign-in ends at ARKS ID: the next time that
    // browser asks who's signed in, both records go, so the pass has nothing left to stand on.
    const pair = browser();
    await pair.call('/auth/signin?return=%2F');
    const arcadeCookie = `${new URL(base).host} arcade_me`;
    const firstCookie = pair.jar.get(arcadeCookie);
    pair.jar.delete(arcadeCookie);
    await pair.call('/auth/signin?silent=1&return=%2F');
    ok('the browser has a second record of the same sign-in', pair.jar.get(arcadeCookie) && pair.jar.get(arcadeCookie) !== firstCookie);
    const pairPass = (await pair.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
    const pairSession = [...fake.sessions].filter(([, v]) => v.key === 'kim' && v.valid).map(([id]) => id).pop();
    fake.sessions.get(pairSession).valid = false;
    await new Promise(r => setTimeout(r, 5200));
    ok('the browser hears it is signed out when it asks', (await pair.call('/api/arksid/me?fresh=1')).data.signedIn === false);
    ok('…and the pass is refused straight away, with no record of that sign-in left', (await checks(pairPass)) === false);

    // Signing in again in a browser replaces the record its cookie pointed to.
    const again = browser();
    await again.call('/auth/signin?return=%2F');
    await again.call('/auth/signin?return=%2F');
    const againPass = (await again.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
    await again.call('/auth/signout', { method: 'POST', follow: false });
    ok('signing in twice and out once leaves nothing behind', (await checks(againPass)) === false);

    // The profile token ends with its sign-in too, wherever it was copied to.
    const tokenTab = browser();
    await tokenTab.call('/auth/signin?return=%2F');
    const kimToken = (await tokenTab.call('/api/arksid/me')).data.token;
    const mineWith = async t => (await fetch(`${base}/api/crisscross/mine`, { headers: { 'X-Profile-Token': t } })).status;
    ok('a profile token from a sign-in works, from anywhere', kimToken.split('.').length === 3 && (await mineWith(kimToken)) === 200);
    ok('…an old-style token for a signed-in account is refused', (await mineWith(kimToken.split('.')[0] + '.' + kimToken.split('.')[2])) === 401);
    await tokenTab.call('/auth/signout', { method: 'POST', follow: false });
    ok('…and once that sign-in ends, the token is refused', (await mineWith(kimToken)) === 401);
    // A sign-in that ends at ARKS ID ends a copied token too, without the owner's browser coming back.
    const awayTab = browser();
    await awayTab.call('/auth/signin?return=%2F');
    const awayToken = (await awayTab.call('/api/arksid/me')).data.token;
    const awaySession = [...fake.sessions].filter(([, v]) => v.key === 'kim' && v.valid).map(([id]) => id).pop();
    fake.sessions.get(awaySession).valid = false;
    await new Promise(r => setTimeout(r, 1200));
    await mineWith(awayToken);   // this use sets the background check going
    await new Promise(r => setTimeout(r, 400));
    ok('…and a sign-in that ended at ARKS ID ends its token soon after, from a token alone', (await mineWith(awayToken)) === 401);

    // A browser whose sign-in ended at ARKS ID signs in again. That's a different sign-in
    // there, and the record this browser's cookie pointed to goes at once, so a pass from
    // the first sign-in is refused without anyone having to ask ARKS ID about it.
    const kimsLatest = () => [...fake.sessions].filter(([, v]) => v.key === 'kim' && v.valid).map(([id]) => id).pop();
    const swap = browser();
    await swap.call('/auth/signin?return=%2F');
    const swapPass = (await swap.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
    const swapFirst = kimsLatest();
    fake.sessions.get(swapFirst).valid = false;
    await swap.call('/auth/signin?return=%2F');
    ok('signing in again after the sign-in ended at ARKS ID is a new sign-in there', !!kimsLatest() && kimsLatest() !== swapFirst);
    ok('…and a pass from the first one is refused at once', (await checks(swapPass)) === false);
    const swapNew = (await swap.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
    ok('…while a pass from the new one works', (await checks(swapNew)) === true);
    await swap.call('/auth/signout', { method: 'POST', follow: false });
    ok('…until that browser signs out, which leaves neither pass working', (await checks(swapNew)) === false && (await checks(swapPass)) === false);
    // The same when the arcade held two records of the first sign-in (its own cookie had
    // run out once, and the page signed in again by itself): both go, not only the one
    // the browser's cookie points to.
    const swapTwo = browser();
    await swapTwo.call('/auth/signin?return=%2F');
    swapTwo.jar.delete(arcadeCookie);
    await swapTwo.call('/auth/signin?silent=1&return=%2F');
    const swapTwoPass = (await swapTwo.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
    ok('a pass from a sign-in the arcade holds two records of works', (await checks(swapTwoPass)) === true);
    fake.sessions.get(kimsLatest()).valid = false;
    await swapTwo.call('/auth/signin?return=%2F');
    ok('…and it is refused at once when that browser signs in anew', (await checks(swapTwoPass)) === false);
    await swapTwo.call('/auth/signout', { method: 'POST', follow: false });

    // ARKS ID can't be reached. A pass in steady use asks about its sign-in once and then
    // leaves ARKS ID alone for half a minute, instead of asking again on every use. This
    // comes last here: nothing after it in this section waits on that background check.
    const steady = browser();
    await steady.call('/auth/signin?return=%2F');
    const steadyPass = (await steady.call('/api/arksid/adult-pass', { method: 'POST' })).data.pass;
    await new Promise(r => setTimeout(r, 1200));   // long enough for a check to be due
    fake.sessionDown = true;
    const askedBefore = fake.sessionChecks;
    let stillOpen = 0;
    for (let i = 0; i < 20; i++) {
      if (await checks(steadyPass)) stillOpen++;
      await new Promise(r => setTimeout(r, 25));
    }
    await new Promise(r => setTimeout(r, 300));
    const asked = fake.sessionChecks - askedBefore;
    fake.sessionDown = false;
    ok('with ARKS ID away, twenty uses of a pass ask it once and not twenty times', asked === 1, `asked ${asked} times`);
    ok('…and the pass keeps working meanwhile', stillOpen === 20, `${stillOpen} of 20`);
    await steady.call('/auth/signout', { method: 'POST', follow: false });
    fake.next = 'milo';
  }

  console.log('\n-- the admin page: wrong recovery tries pause --');
  {
    // Last in this suite: it pauses this address on purpose.
    const guesser = browser();
    for (let i = 0; i < 9; i++) await guesser.call('/api/admin/login', { method: 'POST', body: { pin: '000000' } });
    const tenth = await guesser.call('/api/admin/login', { method: 'POST', body: { password: 'not it either' } });
    ok('wrong PINs and passwords count together', tenth.status === 401);
    const after = await guesser.call('/api/admin/login', { method: 'POST', body: { pin: '135790' } });
    ok('…and after ten, even the right PIN waits', after.status === 429);
    ok('…and so does the password header', (await browser().call('/api/admin/version', { headers: { 'X-Admin-Token': ADMIN } })).status === 429);
    ok('a write from another site is refused', (await guesser.call('/api/admin/logout', { method: 'POST', body: {}, headers: { Origin: 'https://evil.example' } })).status === 403);
  }

  console.log('\n-- every notification opens a page on this arcade --');
  {
    // The sign-in service only accepts an address that is a path starting with one "/", 300 characters at the most.
    // Anything else and the notification reaches nobody. The arcade puts a bare page name right before sending
    // (arcade/push.js), which would hide a game that writes one, so two things are checked for every notification
    // and trophy post this whole suite asked for: the address as the game wrote it (`given`), and the one sent (`url`).
    const rule = /^\/(?![/\\])[^\s]{0,299}$/;
    const withAddress = fake.addresses.filter(a => a.url !== undefined || a.given !== undefined);
    const wroteWrong = withAddress.filter(a => typeof a.given !== 'string' || !rule.test(a.given));
    const sentWrong = withAddress.filter(a => typeof a.url !== 'string' || !rule.test(a.url));
    ok('the suite sent notifications and trophy posts to check', withAddress.length >= 8, `${withAddress.length} seen`);
    ok('every game wrote its address as a path that starts with /', wroteWrong.length === 0, JSON.stringify(wroteWrong));
    ok('…and every address sent is one the sign-in service accepts', sentWrong.length === 0, JSON.stringify(sentWrong));
  }

  console.log(`\n  ${pass} passed, ${fail} failed`);
  return { pass, fail };
}

module.exports = { run };
