# Setting up your arcade

A step-by-step guide to running the arcade at home: one Docker container, a
name like `arcade.example.com` on your own network through a reverse proxy,
and safe access from outside the house without opening any ports.

A common setup, and the one this guide walks through: Docker Compose,
Nginx Proxy Manager in front, and Tailscale for playing away from home.

---

## 1. What you need

- A machine that runs Docker (a mini PC, a NAS, a Proxmox LXC/VM, a Pi 4/5…).
  The arcade uses about 150 MB of memory and almost no CPU.
- Docker with the Compose plugin (`docker compose version` should work).
- Optional: a reverse proxy (Nginx Proxy Manager, Caddy, Traefik) and a
  domain or local DNS name.
- Optional: Tailscale (or WireGuard) to play from outside the house.

## 2. Get it running

```bash
mkdir arcade && cd arcade
# Copy two files from this repo into the folder:
#   docker-compose.prod.yml  → save it as docker-compose.yml
#   .env.example             → save it as .env
nano .env          # fill it in (see section 3)
docker compose pull
docker compose up -d
docker compose ps  # STATUS should say "healthy" after about 20 seconds
```

Open `http://<server-ip>:3000` (or the `HOST_PORT` you set in `.env`, if
something else on the host already uses 3000). Everything the arcade saves (scores,
profiles, themes, packs) lives in `./data/arcade.db` next to the compose
file. The arcade backs it up every night (section 9).

To update later: `docker compose pull && docker compose up -d`.

Prefer to build from source? Clone the repo and run `docker compose up -d --build`
with the repo's own `docker-compose.yml`.

## 3. The `.env` file

Copy `.env.example` to `.env`. Never commit `.env` anywhere: it holds your
admin password.

| Setting | What it does |
|---|---|
| `ARCADE_NAME` | Your arcade's name: `Smith` shows "Smith Arcade". Blank shows "Arcade". |
| `ADMIN_PASSWORD` | The admin page's password (`/admin.html`). **Set this**, and make it long. Without ARKS ID it's the way into the admin page; with ARKS ID, an admin signed in there goes straight in and this is only for when they can't. |
| `ADMIN_PIN` | Optional, exactly 6 digits. The admin page asks for it first, on a PIN pad, with "Use the password instead" under it. |
| `TZ` | Your timezone, e.g. `America/Los_Angeles` or `America/New_York`. Daily challenges and streaks roll over at your midnight. |
| `PUBLIC_URL` | The address phones should use, for QR codes. Set it to your arcade's real address, e.g. `https://arcade.example.com`. Pages opened on a real address already use that address, so this mainly matters for QR codes made from the server itself. |
| `TRUST_PROXY` | Set to `1` when the arcade sits behind **one** reverse proxy (like Nginx Proxy Manager) so rate limits see each visitor's real address. Leave blank if people connect to the container directly. |
| `TRIVIA_ONLINE` | Know-It-All downloads free questions from Open Trivia DB in the background and saves them. Set to `off` to never go online. |
| `DISCORD_WEBHOOK_URL` | Optional. Posts to a Discord channel when someone requests a theme or a pack. |
| `ARKS_ID_URL`, `ARKS_ID_SECRET` | Optional, and only if you also run an ARKS ID server, a family sign-in service the arcade can share with other apps. Both blank (the usual case) means no profiles: everyone plays as a guest. See "Profiles" and "Signing in through ARKS ID" below. |
| `ARKS_ID_API_URL` | Optional. Where the arcade's server reaches ARKS ID, if that's a different address from `ARKS_ID_URL` (for example a home-network address). Blank uses `ARKS_ID_URL`. |
| `HOST_PORT` | The port on the server, if something else already uses 3000 (e.g. `3070`). |
| `PUID` / `PGID` | Who owns `./data` and runs the arcade. Blank means 1000, the first user on most Linux machines; run `id -u` and `id -g` to check yours. The container fixes the folder's owner on start, so you never need `sudo chown`. |

After changing `.env`: `docker compose up -d` (it recreates the container
with the new values; your data stays).

The compose file hands the arcade everything in `.env` (its `env_file: .env`
line), so when a new version of the arcade adds a setting, you only add that
line to `.env`. You never need to change the compose file for it. The compose
file still lists the main settings under `environment:`, with their defaults,
so you can see them at a glance. Compose needs the `.env` file to be there, so
keep it next to `docker-compose.yml` even if it's nearly empty.

## 4. A nice name with Nginx Proxy Manager

This gives you `https://arcade.example.com` instead of an IP and port.

1. **Point the name at your proxy.** Either a public domain's DNS record, or a
   local DNS entry (Pi-hole, AdGuard Home, your router) pointing
   `arcade.example.com` to the machine running Nginx Proxy Manager.
2. **Add a Proxy Host** in Nginx Proxy Manager:
   - Domain names: `arcade.example.com`
   - Scheme `http`, Forward Hostname/IP: the arcade machine (or the container
     name, if NPM shares a Docker network with it), Forward Port: `3000`
     (your `HOST_PORT` if you set one; use `3000` when going by container name)
   - Turn on **Websockets Support** and **Block Common Exploits**.
3. **SSL tab:** request a Let's Encrypt certificate (a DNS challenge works even
   if nothing is reachable from the internet), and turn on **Force SSL**.
4. **Advanced tab:** paste this so live updates (game lobbies, games on two devices,
   the Lobbies list) aren't held back by buffering:

   ```nginx
   proxy_buffering off;
   proxy_cache off;
   proxy_read_timeout 1h;
   ```

5. In `.env`, set `TRUST_PROXY=1` and `PUBLIC_URL=https://arcade.example.com`,
   then `docker compose up -d`.
6. Optional: if NPM reaches the arcade over a Docker network, remove the
   `ports:` section from the compose file so the arcade is *only* reachable
   through the proxy.

## 5. Playing from outside the house (without opening ports)

You don't need to open anything on your router. Use **Tailscale** (or
WireGuard):

- Install Tailscale on the server (or the machine running your proxy) and on
  your phone. Your phone then reaches the arcade at its Tailscale address, or
  at your proxy's name if you've set up DNS for it (for example Tailscale's
  split DNS pointing your domain at your proxy).
- Keep the arcade off the public internet. It has no user accounts or email
  sign-ups by design; it's made for people you trust.

## 6. Parties: getting guests in

- On the home page, **📱 Phone QR** shows a code that opens the arcade (or one
  game) on a guest's phone. A game hosted on a TV shows its own scan-to-join
  code too.
- **📨 Lobbies** on the home page lists every game being hosted right now.
  Guests tap **Join**. Full or already-running games say so.
- **Adult games** show on that list with 🔞. Anyone can host or join one
  except a kid's or a teen's device, which ARKS ID knows. There's no password.
- Guests on your Wi-Fi need to reach the arcade's address. If you use a local
  DNS name, make sure guest devices use your DNS (or give them the IP-based
  QR code).

## 7. Profiles

A profile is how the arcade knows who you are, so your scores, Rambler coins and
streaks, and unfinished games follow you. Nobody can pick someone else's profile:
a profile only ever comes from signing in yourself, and that needs ARKS ID (next
section).

- **Without ARKS ID there are no profiles** (decided 2026-11-28). The arcade has
  no way to tell people apart, so everyone plays as a guest. **Who's playing?**
  on the home page goes straight to the guest card: type a name (or leave it
  blank to get "Guest 1", "Guest 2"…) and pick an avatar. A guest's scores still
  go on the boards under that name. There's no New profile, no list of profiles
  to pick from, and Rambler has no profiles of its own either.
- **A device that had picked a profile before this change** keeps playing as a
  guest with the same name and avatar. Profiles and their scores stay in the
  database; nothing is deleted.
- **With ARKS ID** your profile is whoever you signed in as, and scores are
  credited to it (the server checks a signed token tied to that sign-in, which
  stops working when you sign out).

### Signing in through ARKS ID (optional)

If you run an ARKS ID server, register the arcade there as an app named
`arcade` with the callback `https://<your arcade>/auth/callback`, then put its
address in `ARKS_ID_URL` and the app's secret in `ARKS_ID_SECRET` (make the
secret with `openssl rand -hex 32`, the same value in both). With both
set, ARKS ID takes over everything about a person:

- **Who's playing?** shows *Sign in with ARKS ID*. The first time someone signs
  in, their account is linked to the arcade profile with the same name, so
  their scores come along; with no match, a new profile is made. You can move a
  wrong link in **Admin → Arcade → Profiles**.
- Names, avatars and "name or initials on the boards" are set in ARKS ID.
  ARKS ID keeps a
  copy of the arcade's avatar collection, so someone can pick a Shiba or a toon
  there, and it shows here. Someone using one of ARKS ID's plain icons gets that
  icon here in their color.
- **Photos and team pictures** picked in ARKS ID show here too, in Who's
  playing?, the top bar and the high-score boards. The arcade's server fetches
  each picture from ARKS ID (through `ARKS_ID_API_URL` if you set it) and serves
  it from the arcade's own address, so browsers never load anything from
  ARKS ID and nothing needs changing in your proxy. Only people signed in with
  ARKS ID (and the admin) see the photos; a guest sees that person's icon.
- **Who's playing?** also comes up on a game page opened straight from its
  address or a bookmark, so nobody plays as no one.
- **Guests pick an avatar for fun.** **Make an account** sends them to ARKS ID's
  sign-up page with the name and avatar they played with already filled in.
- **Adult levels follow the person's role**: a signed-in adult or admin opens
  them, and kids, teens and guests can't. Without ARKS ID, adult levels are off.
- **Guest play** is only offered on a device ARKS ID doesn't know, or one that
  belongs to an admin, so nobody can get around the adult rules by playing as a
  guest. The first visit from a signed-out browser makes one quick stop at
  ARKS ID to find out.
- **Clips** you send from admin go through ARKS ID, so they pop up in whichever
  app the person opens next.
- **Feedback goes to ARKS ID's admin console.** When someone taps the little bug
  and sends a note, the arcade passes it on to ARKS ID instead of keeping it, so
  you read and answer feedback from all your apps in one place. People still see
  your replies under **My feedback** in Who's playing?. If ARKS ID can't be
  reached, the note waits on the arcade and goes on its own a little later, and
  the person is told it arrived either way. Notes that came in before you turned
  this on stay in the admin page's Comm Center inbox, where you can still read
  them (and keep a note to self on each), but not answer or change them. If your
  ARKS ID is too old to have a feedback inbox, the arcade keeps new notes itself,
  as before.

## 8. Keeping it safe

What's already done for you:

- The container runs as an unprivileged user with a memory cap and a health check.
- Every move in every game is checked on the server; rate limits slow down
  spam and PIN guessing; room and request limits cap memory use.
- Pages carry strict browser security headers (scripts only from your server,
  no embedding by other sites), and player-typed text is always shown as text.
- Downloaded trivia and pasted AI packs are stored and shown as plain text;
  they can't run code.

What's up to you:

- Set a long `ADMIN_PASSWORD`. Adult levels need ARKS ID to tell a kid's device apart, so without it they stay off, and there's no adult PIN to set.
- Anyone who isn't the admin and opens `/admin.html` gets a "not the admin" card. Put a picture named `not-admin.jpg` in the `brand/` folder to show it on that card; without one it shows a lock.
- Keep the arcade on your home network; use Tailscale/WireGuard from outside.
- Put HTTPS in front (Nginx Proxy Manager does it in a few clicks): the admin
  password travels with every admin request.
- If it shares a Docker host with other services, give it its own network and
  don't mount the Docker socket into it.
- Copy the backups somewhere other than this server (section 9).

## 9. Backups and restoring one

Every night at 03:00 the arcade writes a complete copy of its database into
`./data/backups/`, named with the date and time, like
`arcade-2026-11-02-0300.db`. It does this while people play. The first one is
made about a minute after the arcade starts, and a night the server was off is
made up for when it's back.

- **The newest 14 stay there,** which is about two weeks. Older ones move to `./data/backups/.old/`.
  The arcade never deletes them, so empty that folder now and then.
- **The bottom of the admin page** says when the last backup was made. The line
  turns red and moves to the top when that's more than two days ago, or when a backup didn't work.
- **Copy them to another computer or a cloud drive too.** They're on the same
  disk as the arcade, so they're lost with it if the disk dies. If you use a
  script for that, copy only the files that end in `.db`, skip `.old`, and have it run
  `touch data/backups/copied` at the end. The admin page then shows when they
  were last copied, and turns red if that stops.
- **Pictures** people send with feedback are in `./data/feedback/`, not in the
  database, so copy that folder as well.

To restore a backup:

1. On the server, go to the arcade's folder (the one with
   `docker-compose.yml`) and stop the arcade:

   ```bash
   cd ~/arks-arcade     # or wherever you put it
   docker compose stop
   ```

2. Set the current database aside, in a folder of its own. Don't delete it, in
   case you want it back:

   ```bash
   aside="data/before-restore-$(date +%F-%H%M%S)"
   mkdir -p "$aside"
   mv data/arcade.db* "$aside"/
   ```

3. See which backups there are. The older ones are in `.old`:

   ```bash
   ls data/backups data/backups/.old
   ```

4. Copy the one you want into place. Change the date and time in this line to
   the backup you picked:

   ```bash
   cp data/backups/arcade-2026-11-02-0300.db data/arcade.db
   ```

5. Start the arcade and check that the scores look right:

   ```bash
   docker compose up -d
   ```

Anything that happened after that backup was made isn't in it. If it says
"Permission denied" in step 2 or 4, put `sudo` in front of that command: only
the user the arcade runs as (`PUID` in `.env`) can read the backups.

To try another backup, do the same steps again. To go back to what you had, do
steps 1 and 2, copy the files from the `before-restore` folder you want into
`data`, and start the arcade.

## 10. Troubleshooting

- **Rooms or the Lobbies list don't update live** → the proxy is buffering.
  Add the Advanced snippet from step 4 and turn on Websockets Support.
- **QR codes point at the wrong address** → set `PUBLIC_URL` in `.env`.
- **"Too many requests" for everyone behind the proxy** → set `TRUST_PROXY=1`.
- **Admin says the password is wrong after editing `.env`** → run
  `docker compose up -d` so the container picks up the new value.
- **Container shows "unhealthy" or keeps restarting** → `docker compose logs`.
  If it says PUID or PGID is wrong, fix them in `.env` (numbers, never 0).
