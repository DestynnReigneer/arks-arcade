# Status and to-dos

Last updated 2027-01-02. Update this file whenever a piece of work lands or
a plan changes, so the next session can pick up from here. When the
maintainer says "I'm back", start from "Last session" below, then show the
to-do list as checkboxes (the rule is in the maintainer's global CLAUDE.md
and `arks-internal/conventions/sessions.md`): do the checked items in the
order they were clicked, and keep the rest pinned here.

## A TV for adults or for kids (2027-01-02)

Built against contract v26 of the sign-in service. Nothing changes in `.env` or the compose file.

- **Who a TV is for** is `tvFor` on its account, kept as `tv_for` in `arcade_id_accounts`. Anything but `adults` counts as kids, and
  so does a service from before v26. So update the sign-in service first, or every TV is a kids' TV for a while.
- **An adults' TV** has every game with nothing to scan. **A kids' TV** has the family games until an adult scans the code on it
  (`unlock` in `public/tv.js`). They close 4 hours after the last game, with Back to the family games, or from someone's device.
- **The server decides,** every time: `familyTv` and `kid` in `arcade/adult-join.js`, and `passOk` in `arcade/arksid.js`, which
  looks at the TV as it is now, so a pass from before stops working. A TV is asked about once a minute.
- **A game that was going** when the adult games closed is stopped by `guard` in `arcade/tv-family.js`, which the routes of every game
  with an adult part use. What ends or saves a game still works. Ten seconds later the adult lobbies the TV was showing
  are closed, in case its page didn't leave by itself. A lobby on its results stays.
- **A TV that joined someone else's lobby as a player** (`leaveSeats` there) is taken out at once if it's an adult one, its results too,
  and its live updates end. In a family lobby its seat counts as a kid's device from then on. The same happens when the TV's
  sign-in ends. After a restart, the first answer that the adult games aren't open counts as them closing.
- **A new game with an adult part** needs the adult pass where it starts, `guard` on the routes that go on with a game, and
  `tvRooms` if it has lobbies. On the page, `ArcadeTV.adultPass()`, and `ArcadeTV.stopAdult(playing, leave)` in its
  `arcadetv:mode` listener. Add it to `DOORS` in `test/tv-family.test.js`.
- **Games are reported** by `ArcadeTV.played()`. `tv.js` also does it by itself while a game is going (`arksTvIdle`) and somebody
  presses something or takes a turn on another device, so a long game can't run out in the middle.
- **When the sign-in service doesn't answer,** a kids' TV goes back to the family games after one more try a second later. An adults'
  TV carries on. The next check, at least ten seconds later, puts `tvFor` and `adultMode` right again. `adultMode` can also end before its
  time (the adult who opened the games isn't one anymore), so only the latest answer counts.
- **The TV app before its TV is set up** has the family games only.
- **The trip through the sign-in service** (`/auth/tv/open` in `arcade/tv.js`) makes one setup of a TV enough: the service then
  knows it's this TV's browser. `TRIP` in `arcade/tv.js` turns it on or off.
  - The server sends the TV's browser there itself. The page never sees the address, and the arcade doesn't log it.
  - It goes after a TV is set up, and from the home page for one that was set up before, so never in the middle of a game.
  - It only counts as done when the callback brought a code for the same TV. Otherwise the TV carries on and tries again after
    an hour (`arcade_tvtrip`, a cookie with a fingerprint of the sign-in). A TV that's set up again goes again.
- **The bar along the bottom** (`#tvBar`) is in the middle on the home page. In a game it's short and in the bottom right corner
  (`.in-game`), or at the bottom of the left column where the game is on the right. Chess has it on the right until its game starts.
- **Where the highlight goes when its button disappears** (`settle` in `tv.js`): to the page's `data-tv-start`. When that one is in
  the page but can't be pressed yet (a dare that's still turning over), the highlight waits for it (1.2 seconds, or 8 when it's there but turned off, like Spin while the wheel turns), and after that
  still moves there within 8 seconds if nobody has moved it. So mark the next button, not only the first one.
- **Back on the code for the adult games** is Cancel (`ArcadeBack.withStep`; the home page doesn't load `topbar.js`, so `withBack` in
  `tv.js` does the same there).
- Tests: `test/tv-family.test.js` (every way into an adult game, one by one), `test/tv-arksid.test.js` (with the trip off) and
  `test/browser/tv-family.spec.js`.
- **Not checked:** a real TV, and the real sign-in service.

## Corpo Run, a new game (2026-12-28)

Twenty levels over a 3D city, each with a boss of its own. The rules are in the README.

- **Files:** `public/corporun.js` (the game and its page), `corporun-data.js` (levels, bosses, points; the tests and the Points chart read it),
  `corporun-city.js` (WebGL 2), `corporun-art.js`, `corporun-sound.js`, and `corporun.css`, where everything is under `.cr-app`.
- **The page is the whole screen under the top bar.** The field is 900 units tall and 440 to 1080 wide, whatever the screen. Turned
  sideways, a phone has the weapons and the row with the creds on the left and the joystick on the right.
- **The score** is sent by the page, up to 30,000,000. A robot pilot that wins every level in one run ends at about 4.4 million.
  A run is one row, raised with its key (`runBoards` in `arcade/scores.js`, `saveRun` in `corporun.js`): after each boss, and on the
  end card. On a TV it's only saved on the end card, once someone says who played.
- **The highest level** is `corporun-level` in `arcade/my-settings.js`, which never goes down (`ONLY_UP`).
- **A paused game** (`freeze` and `load`) has no enemies or shots in it. With the page still open, Continue carries on exactly where it was.
  On the card after a boss, what's kept is the start of the next level.
- **The seconds after a boss dies** (`mode` is `clear`, no card yet): pausing, Back or a hidden page brings up the card right away, and
  after the last boss the ending. So nothing can start that level over with its creds, and one run stays one row. A copy that was kept
  while a score was on its way is kept again once the row is known (`saveRun`).
- **`GameShell`'s end card** takes `saveWith`, `again`, `againLabel`, `setup` and `setupLabel` for one ending now.
- **The home page on a TV:** a game alone in the last row takes the whole row (`loneCard` in `hub.js`), so Down from the games above
  reaches it. With 24 games there is one.
- **On a slow device** the city is drawn with fewer pixels (`cq`), and the game itself stays sharp.
- Tests: `test/browser/corporun.spec.js`, the TV in `tv-games.spec.js`, `points.test.js`, `boards.test.js` and `my-settings.test.js`.
- **Not checked:** a real phone, a Shield, and how the music sounds.

## Nightly backups (2026-12-28)

- **Every night at 03:00** the arcade writes a checked copy of its database into `data/backups/` (`kit/backup.js`), keeps the newest
  14 there and moves older ones to `data/backups/.old/`. The first is made a minute after the start, and a missed night is made up for.
- **The copy goes through the arcade's own database connection** (SQLite's online backup). The arcade's database isn't in WAL mode,
  so a copy made with `VACUUM INTO` from a second connection would make a move played at that moment fail to save.
- **The bottom of the admin page** says when the last one was made (`GET /api/admin/backup`), in red and at
  the top when something's wrong.
- **Off with `NODE_ENV=test`.** `test/backup.test.js` tries it on databases of its own, and CI checks that the image makes one.
- Restoring one is section 9 of `docs/SETUP.md`.

## Four small leftovers (2026-12-27)

- **A theme suggestion that never gets an answer** stops waiting after 15 seconds: the page says to try again, the text
  stays and Send comes back on (`limit` in `apiPost`, `public/app.js`).
- **Back on a TV closes the question about a paused game,** and there's a test for it now (`tv-games.spec.js`).
- **`staying` in `test/browser/helpers.js`** looks again each time whether the page is leaving. It used to keep its first yes.
- **Shuffle Scuffle's limit on new games and joins** is 40 in ten minutes, and 600 only with `NODE_ENV=test`, because the browser
  tests share one address. `test/limits.test.js` tries the real one on its routes alone, and CI asks the image for the number.

## An older answer never replaces newer news (2026-12-26)

- **Each picture of a room has a number** (`made`, from `arcade/news-order.js`): one higher than the last picture made of any
  game, and a new `run` when the arcade starts. `ArcadeLive.older` in `public/live.js` says whether a picture is older than the
  one on the page, and the page ignores it then. Before, a host who picked a color just as someone joined could see an empty
  seat and couldn't start.
- **Chess, Dare Devil, Uh-Oh: Part Deux, Spin & Solve and Words with Family** show answers beside their live updates (or
  their look every eight seconds), so they check it. Know-It-All, Shuffle Scuffle and Rambler only show their live updates, which
  come in order. A new game that shows an answer has to check it too.
- **The numbers aren't kept with the rooms.** Pictures from two runs are never compared, so a restart, and rooms kept by
  an earlier version, need nothing. A page from before the update ignores the number.
- **An answer that comes after the page left the room** is dropped, and so is a move's answer in Words with Family once
  the page is back on its list.
- **When a game ends under a question,** the question's own step goes into the browser's history the moment the game's is
  off. It came up to a tenth of a second later, and a Back or a reload in between left the arcade. `arcade:step` lets
  `live.js` clean the older address first.
- **Wordless on phones:** a finished board has tiles of 24 pixels or more. Where it needs to, it takes the keys' room
  (`wl-nokeys`), or a wider side when the phone is sideways (`wl-wider`). What to do is under the keys where there's room
  (`#goal`), and never makes the tiles smaller. Hover styles are only for devices with a mouse, and a key is lighter
  while it's held down (`.key.down`).
- **Wordless on a laptop:** from 900 wide and under 1080 tall, the board is on one side and everything else on the other, like
  on a TV (`wl-side`, set in `fitBoard`), so the tiles are big and nothing scrolls. A smaller window (under 1020 tall)
  gets the phones' layout. The line about typing goes once the word is over. The board is as wide as its word and the keys
  start about 74 pixels after it, with the pair in the middle, so nothing moves as hints come up. Under 1200 wide what to
  do is under the keys, so the title and theme stay on one line.
- **Escape** closes High scores and Suggest a theme. What was typed in a suggestion stays until it's sent, and
  it's gone for the next person: the form has `autocomplete="off"`, because the browser fills it in again after a sign-out
  and Back, and `app.js` empties it when the person changes. An idea typed while another is being sent stays.
- **Browser tests that play Wordless** use `wordlessGuess` (`test/browser/helpers.js`): the page takes no letters while a
  guess is turning, and a fixed wait for that is too short on a slow computer.
- **Chess in a room:** a piece that's picked up stays up through a chat message or a draw offer. It goes down when the
  position changes, when it isn't your turn, or when the game ends.
- Tests: `older-answers.spec.js`, `leave-asks.spec.js`, `seat-moves.spec.js`, `fit.spec.js`, `wordless-screen.spec.js`
  and `test/restart.test.js`.

## The home page's bar on phones, and a second tab (2026-12-26)

- **The profile button is 36 pixels on every phone** (it used to shrink to nothing at 360 wide), and the logo is as big as the
  room that leaves. `hub.js` says how wide the whole logo is (`--lock-w`), and `index.html` works out the rest (`--bit`).
- **While a game is being hosted and the page is scrolled,** the LIVE button takes the trophy's place, because both don't fit.
  They swap when LIVE is half faded in and can be tapped, so one of them is always there. Up to 350 wide only the helm
  stands beside LIVE, because the logo would be 9 pixels tall.
- **The trophy's pink number is back** (`paintTrophies` in `hub.js`): how many leaderboards the person signed in is in 1st
  place on. It was lost by accident on 2026-11-14. It's asked for once a visit and once each time someone else plays.
- **Without the owner's logos** the plain title (with `ARCADE_NAME` in front of it) gets smaller for its room, down to 10
  pixels, and then ends in an ellipsis (`--title-em` from `hub.js`).
- **A word solved while a second tab opens keeps its score:** only one tab at a time tells the arcade that a paused game is over
  (`saying` in `public/paused.js`, a browser lock named after the copy).
  A browser that refuses the lock says it without one.
- **The games' and the Trophy Room's bar does the same** (`topbar.css`, with `--lock-w` from `topbar.js`): full size from 356
  wide, and smaller below that, so it's clear of the trophy and the menu button. Turned sideways, from 641 to 727 wide, it
  makes room for the whole Admin button beside the ?.
- Tests: `test/browser/home-header.spec.js` and "a second tab opens" in `pickup-once.spec.js`.

## Wordless on a TV, and the second its letters turn (2026-12-26)

- **On a TV the board is on one side and the keyboard on the other,** so the category, the hints, all six rows and the whole
  keyboard are on the screen at once, above the TV's name (`style.css`). The highlight starts on Q. Tests: `tv-size.spec.js`.
- **Up from the top row of keys** is Hint, then New Game once the word is over, or How to play once the hints are used, so
  a slip never lands on the theme. Down is the key it came from (`data-tv-up` and `data-tv-down` in `public/tv.js`, for any page).
- **After the results are closed,** OK on New Game starts one (`data-new-game`) and OK anywhere else brings the results back.
  The line that says so is in the top bar, beside the ?. Along the bottom there's no place that every game leaves empty.
- **A word is over when its last guess is in,** not once the letters have turned over, so a tab opened in that second doesn't
  take it (`endWord` in `public/app.js`). The card still comes after the letters.
- **A page that closes in that second, or starts another word, sends the score then** (`sendWin`), so it's always the score that's kept and never the
  word. That score names the page's copies (`kept`), and the arcade decides whose word it was and saves it
  in one go (`endedBy` in `arcade/paused.js`). A TV has to ask who played first, so there the word is only over once the
  letters have turned: turned off before that, it has the word back, before its last guess. Theme and difficulty do nothing
  on a TV in that second.
- **A score sent from a hidden page that got no answer** is sent once more when someone is back. Each score carries the
  word's id (`run`, a column in `scores`), so a word counts once however often it's sent.
- **The list of finished words** has each one twice, plain and with the copy that ended it, because the version before only
  looks for the plain one. Going back to it keeps every finished word finished.
- **A word that went to another device** leaves nothing typed behind, so the TV's screen saver can come on.
- Tests: `pickup-once.spec.js`, `tv-idle.spec.js` and `test/continue.test.js`.

## Wordless on small phones, and asking before a word is lost (2026-12-26)

- **The whole board and keyboard fit the height that can be seen** (`--app-h`), down to 320x568, for words from 3 to 10 letters
  and with three hints used. Up to 640 wide (`wl-short`, set in `fitBoard`) the title and the theme are on one line and
  Suggest a theme and How to play are in the menu, however tall the phone is, so a taller one never has smaller tiles. The
  tiles get smaller before the keys, which are 40 tall, or up to 54 where there's room to spare. Turned sideways
  (`wl-wide`) the board is on the left and the keys, 36 tall, on the right. The bug button is in the menu on phones.
- **Changing the theme or the difficulty, or hiding the 🔞 themes the word is from,** asks first once there's a guess or a hint.
- **Back closes** High scores, Suggest a theme and How hard? over a word, and stays in Wordless.
- **The device's Back with a question up is its safe answer** (Keep playing) for every question that comes from
  `ArcadeBack.ask` in `topbar.js`: it adds a step to the browser's history where the game has none, and takes it off again
  before the answer counts. The game's own step still goes as soon as its first screen is up, question or not, because
  `elsewhere` in `live.js` cleans the older address, the one that names the room, when that step goes. The question about
  erasing a paused game is a card of its own (`askNew` in `paused.js`), and Back is Cancel there: the page stays, and
  nothing is erased.
- **Once a word is over** its last line is beside New Game (`wl-over`), so nothing covers the board.
- **The Trophy Room says leaderboards,** never just boards, and one is "1 leaderboard". A game's name takes one line, and what doesn't fit
  beside it goes under it. Rambler's Season badges say how you get one when you have none.
- Tests: `test/browser/wordless-screen.spec.js`, `leave-asks.spec.js`, `fit.spec.js`, `trophies.spec.js` and `rambler-profile.spec.js`.

## Six new easter eggs (2026-12-26)

All drawn in code, with sounds from `blip.js` while Sound is on. The README doesn't mention them on purpose.

- **Files:** `public/eggs.js` is on the home page and only decides when one shows. `eggs-show.js` (pictures, hints, jokes),
  `egg-kit.js` (drawing, sounds, finds), `eggs.css`, `blip.js` and `my-settings.js` are asked for when one is about to show, so
  an ordinary visit loads one small file and keeps one timer. `egg-crab.js` is asked for by `end-window.js` once a
  score has the same number three times in a row.
- **Message in a bottle:** about 1 in 30 openings of the home page, beside the logo at the bottom. It's the only place hints
  come from (`HINTS`), and a hint is only for an egg this page has and this person hasn't found. Someone who found all of them
  gets no bottle. The bottle has no hint of its own, because hints only come in it.
- **The flying ship:** about 1 in 20 openings, never with a bottle. It stops beside INSERT COIN for 10 seconds and brings one of
  the 36 `JOKES`. A device hears all of them before one comes back.
- **The lighthouse:** 00:00, 11:11, 22:22 and 23:11 (a 12-hour clock says 11:11 then) by the device's clock, until the minute is
  over. It stands at the top of the page and waits for someone to be there. The page only gets darker, and it only counts as
  found, while the lighthouse itself is on the screen. It also waits until the page knows who's here (`staying`), so a find isn't
  kept for a guest while a first visit is on its way to sign in.
- **The friend tower:** all the pixel friends pressed within 5 seconds, a second more for each one past four, and 8 to begin with
  where they're spread out (a computer's page, a TV). It takes any number of the owner's pictures from two up. A trick that covers
  the page (a clip, `/help`, `/respawn`) now waits a second, and is left out if anything else is pressed meanwhile or something
  is open by then. On a small screen the slogan fades out while the tower stands, because a long one is as wide as the page.
- **The crab:** on the end card, never before it. It walks along the card's top edge, takes no tap or key, and goes the moment the
  card closes. On a TV it waits until "Who played?" is answered.
- **The big wave:** the logo at the bottom, held for 3 seconds and let go (a finger, the mouse, Enter, Space or OK). The page goes
  up to the games with it when they're out of sight, and back after, unless someone scrolled or moved the highlight meanwhile.
  What has the highlight afterwards is always on the screen. Nothing under the top bar can be pressed until the games have been
  still for half a second, and a press or a key from before that doesn't count however late it ends (`shield`). An open card, menu
  or question can still be used. If it took more than a second to load, or something is open by then, there's no wave.
- **Where they stand** (`topSpot`): beside INSERT COIN, clear of the slogan, the words and the friends. With no room beside the
  friends (six on a small screen) they're small and stay in the strip above them. The layer they're in (`layer`) is always as wide
  as the page and as tall as all of it. When the page changes size the ship and the lighthouse find a new place, and the tower
  comes down at once.
- **A card that just closed** still catches taps for 0.4 seconds, so a double tap doesn't open the game behind it.
- **Finds** are kept as `egg-ship`, `egg-light`, `egg-tower`, `egg-crab` and `egg-wave` in `profile_settings`
  (`arcade/my-settings.js`) for someone signed in, and on the device for a guest.
- **Nothing comes by itself while a card, a menu or a question is open** (`busy` in `eggs.js`). A new kind of window without
  `role="dialog"` goes on its list (`OPEN`).
- **Still:** for the Movement switch (`avatars-still`) and a device that asks for less motion, each one has a version that
  doesn't move. The wave then only changes the page's colors for two seconds.
- **On a TV** the friends and the logo have a row of their own under the games now (`#chin` in `tv.css`), the ship and the
  lighthouse go beside the title, and the arrows reach all of them.
- **A new egg:** its show in `eggs-show.js`, when it comes in `eggs.js`, its hint in `HINTS`, and its name in `CHOICES`.
- **Tests:** `test/eggs.test.js` and `test/browser/eggs.spec.js`. The browser tests choose what `Math.random` answers while the
  page opens (0 brings a bottle, 0.04 a ship, 0.99 nothing).
- **Not checked:** a real finger holding the logo on a phone or a tablet, and holding OK in the TV app.

## Space Sharks: the whirlpool, the pilot fish and the wreck (2026-12-26)

Three original parts took the places of the tow beam, the two ships and the swim-by.
The power-ups, combos, specials, Old Ironjaw and the regular stages are as they were, so where an
older section below still talks about the three that went, this one counts.

- **The whirlpool** (`stepPool`, `bendShots`, `poolDrag` in `public/sharks-engine.js`, `whirlpool` in `sharks.js`): a
  hammerhead stops off to one side of the ship and spins one open below itself. It takes 1.1 seconds to open, stays 3.4,
  and there's never more than one.
  - **One is due as soon as stage 3 starts** (`whirlT`), and again about 30 seconds of fighting after one opened (the wait
    stands still during a boss). The first hammerhead in its place goes then. With none left, one more swims in for it
    from the side, twice a stage at the most (`late`), and the stage waits for that. Until it's all the way open, shots bounce off the hammerhead, or a quick
    player would never see one open. It's always 95 to 135 units off to the side of the ship.
  - **While it's open its hammerhead is a bigger target** (`WHIRL_R`, 32 units, and drawn that big), so single shots
    reach it from 40 to 100 units to either side. It was 70 to 90.
  - It drags the ship at up to 150 units a second. The arrows move it at 250, so steering away always works. A finger or
    the mouse has the ship lag about 20 units toward it (`HEAVY`), so holding still isn't enough close by.
  - Shots near it bend around the middle at the speed they had, and one that gets within 14 units is swallowed (8 at the
    most). Neither costs the combo. A ship right underneath gets a red lane and "Look out!", then every
    shot it swallowed comes straight down, each one a hit like any other shot. From the words to the first shot is 1.2 real
    seconds at every game speed (`warnFor`).
  - A mouse that slides off the game keeps steering to where it left while one is open (`lastMouse` in `sharks.js`).
  - **Three hits on the hammerhead close it** (`WHIRL_HP`; two is what one takes anywhere else, and what it goes back to when
    nobody closed it). Shots bounce off for 0.6 seconds after each hit (`WHIRL_RING`, `bounces`), so spread shots and rapid
    fire can't close it at once. The ring around it is in three parts, one goes with each hit, and it's white while shots
    bounce off. It was two hits with nothing in between, and good players closed one 0.3 seconds after it had opened.
  - "Look out!" goes when the whirlpool closes. A frozen hammerhead's whirlpool stands still. When a hammerhead is ready,
    about four dives in ten are given to one on purpose, or whirlpools would hardly ever be seen in a full school.
- **The pilot fish** (`movePilot`): from stage 2 a bubble drifts across, 8 seconds into the stage, while the sharks
  still swim in. One that nobody pops is followed by another in 20 seconds, and after a fish swims off it's 75. Shooting
  it counts as a hit and pays nothing. The fish eats a shot that's about to hit the ship, then chews for 14 seconds: its
  cheeks are full, crumbs fall, and a ring around it runs down until it can eat again. It's drawn bigger on a small
  screen (`fishSize`), under the ship and the sharks' shots, so it hides neither. It fetches a capsule more than 60 units
  away once every 90 seconds at the most. Both waits are what keep the game as hard as it was. It swims off when a ship is lost, not when a power-up or a shield takes the hit.
- **The wreck** (`makeWreck`, `stepWreck`, stages 5, 15, 25 and so on): ten walls with a gap and 36 pearls on the way
  through, about 15 seconds. Nothing shoots. Bumping a wall drops 3 pearls, once a wall. It gets a little faster and the
  gaps a little narrower at 15 and 25. No step of the way is wider than the arrows can steer. The pay is the same as
  before: 100 each, 7,500 for all 36, never multiplied. The end window counts the pearls (`g.pearls`) when there are any.
- **A paused game is version 5.** Versions 2 to 4 still open (`fromV4`): a second ship, or one a hammerhead had, goes to
  the spare ships, up to nine, and a bonus stage starts over in the wreck, unless it was already paid for. Every new field
  is checked. A game picked up at the very start of a stage says which stage it is again.
- **As hard as before:** three computer players played 100 games each the old way and the new way, with the same seeds.
  | Player | Average score, old and new | Middle score | Average stage | Minutes |
  |---|---|---|---|---|
  | Slow to react | 192,145 and 187,242 | 171,190 and 159,740 | 27.2 and 27.3 | 8.4 and 8.5 |
  | Quicker | 212,108 and 226,606 | 210,910 and 217,210 | 29.8 and 30.2 | 8.9 and 9.2 |
  | Never goes for a capsule | 99,249 and 131,009 | 65,630 and 102,140 | 15.9 and 18.2 | 5.3 and 6.1 |

  The last one is the simple bot from before. Its average is pulled up by a few very long games, which the fetched capsules
  make a little likelier. At Fastest (60 games) the quicker one scores 334,332 on average and
  263,060 in the middle (289,329 and 252,670 before), and the best of those games had 1.2 million.
- **How long a whirlpool is all the way open:** about 2 seconds for casual and good players, with 8 of 10 between 1.5 and 3
  (it closes by itself at 3.1).
- **The server takes a score up to 99,999,999** (it was 9,999,999, and the best game a computer player had was 2.7 million, too
  close for a very long game). The page, the end window, the leaderboards and the TV all have room for it.
- **Who sees what:** in 40 games of 7 minutes by each of four kinds of player, everyone who got to stage 3 saw a whirlpool open
  by stage 4 and nearly everyone popped the bubble by then. Before, it was 2 to 19 of the 40 for the whirlpool.
- **Less motion:** on a device that asks for it, the whirlpool turns slowly with a steady lane, the stars don't rush by in
  the wreck, and the new parts don't shake the screen.
- **The big words wait while the game is paused** (`bannerShown`), since "Paused" is written in the same place.
- **The end window on a TV** (every game, `end-window.css`) sits in the middle of the screen, inside the outer 5% some TVs
  cut off. It measured the screen in the wrong pixels before, and could end below it. A long list of High scores slides
  inside the card with the remote's up and down once the highlight is beside it, and fades at its bottom while there's more
  (`ew-more`).
  - **On a small TV page** (many Android TVs give 960 by 540, a 720p one 1280 by 720) the card slides so the highlighted
    button is always on the screen (`focusOn` in `end-window.js`), and the TV's name along the bottom steps aside.
- **Tests:** `test/unit.test.js` ("space sharks"), `test/points.test.js`, `test/browser/sharks-own.spec.js`, and the wreck
  with the remote in `tv-games.spec.js`.

## Back keeps your seat (2026-12-26)

Know-It-All, Uh-Oh: Part Deux, Dare Devil, Rambler and Shuffle Scuffle do what Chess and Spin & Solve already did: Back in
the middle of a game keeps the seat, the cards, the words and the score of someone signed in. The game is in their Continue
row, and opening it puts them back. `arcade/away.js` has it once for these five; Spin & Solve has its own in `rooms.js`.

- **Away** means they pressed Back (`left`), or their device isn't connected. A device that isn't connected (a closed page,
  a phone that locked its screen) gets 30 seconds, and on its turn 30 seconds from when the turn started. After that its
  turns are skipped at once (`asleep`) until it's back, and so is the turn of someone who was gone for 30 seconds before it
  came. The others see Away beside the name.
- **The card games:** the turns go around without them (`setOut` and `skipAway` in the two engines). Cards that were
  coming to them are drawn all the same, a Gift can't go to them, and a dare they had drawn goes away with no points and no
  cost. **With fewer than two players there, the game waits** for the next one instead of giving one player every turn, and
  the screen says who's away and what the player can do (`ArcadeLive.waitFor`).
- **A skipped turn is said twice:** one line in the game's log each time someone goes away (`toldOut` in the engines), and one
  to that player when their device is back (`skipped` on the seat, `ArcadeLive.skipped`). When a move is turned down
  because the screen was behind, the page looks at the room again and shows that instead of the error (`caughtUp`).
- **Know-It-All:** nobody waits for their answer, they aren't in that question's results (so no drink and no dare), and a
  game that takes turns passes over their question. With nobody there, the next question waits (`held`). After a restart
  nothing moves on until someone from the room is heard from (`nobodyYet`).
- **Rambler and Shuffle Scuffle:** the round goes on, and it ends early once everyone who's there is done.
- **The host:** Back passes the hosting on at once, and a device that isn't connected loses it after a minute, in the lobby
  too. The new host is told, and so is the old one when they come back (`lostHost`). A TV that hosts keeps it.
- **Leaving for good** is ending it from the Continue row (`quit`). In a lobby, and once a game is over, Back leaves, as
  before. A guest gives the seat up, and since it can't be kept, Back asks first ("Leave this game? You'll lose your
  progress."), in these five, Chess and Spin & Solve (`asks` in `ArcadeBack.setup` can be a function). When the host starts the next game (Rambler: goes back to the lobby), the seats of
  whoever left the last one go.
- **Back closes a picker first** (`close` in `ArcadeBack.setup`): Uh-Oh's color, Gift and card, a pawn's new piece and a draw
  offer in Chess, the blank tile and swapping in Words with Family, the letter and the answer in Spin & Solve, and the high
  scores or a profile over Rambler and Shuffle Scuffle. In Uh-Oh and Dare Devil, pressing Back on your own turn costs nothing.
- **Coming back** after Back is a way in, so a ban counts then, and a kid's or a teen's device never gets a seat in an adult
  game (`test/seats-teen.test.js` tries every game).
- **Kept for a quiet day** while the game is going and someone signed in has a seat in it. A game with nobody in it isn't in
  the lists. When the arcade is full, the one left the longest goes, and one nobody can come back to goes first.
- A Rambler round's score is saved once, however many times its results are opened (`posted` on the room).
- **With no connection** a tap says "That didn't work. Try again in a moment." (`ArcadeKit.reach`), never the browser's own error.
- Tests: `test/away.test.js`, `test/away-rules-check.js` (the rules that take minutes or hours, with a clock the test
  moves), `test/seats-teen.test.js`, `test/browser/away.spec.js`, `test/browser/away-more.spec.js`. `POST /api/test/away/<game>/<code>`
  (only for the tests) makes everyone who isn't connected long gone.

## One kept game is one game (2026-12-26)

What the review of the paused games found, and how it works now (`arcade/paused.js`, `public/paused.js`):

- **The arcade remembers the last 60 copies that went** (`went`: picked up, ended or replaced), not only the last one, and
  takes none of them back. The answer to a pickup says whether a copy went (`gone`) or never got here, so a device whose
  page closed, or that never heard the arcade's answer, doesn't play it a second time. A game kept with no connection is
  still that device's to play.
- **A game that's over is remembered by its id,** the last 200 of them for each game (`done` on the row), because one that's
  kept while it's played uses up a stamp with every move.
- **Playing on while the arcade can't be reached:** each copy names up to 12 it takes the place of (`replaces`), and the last
  one the arcade said it has (`has` on the device's copy) is always one of them. So the next copy to arrive is taken,
  however many didn't. A game that ends hands its last copy over first if it never got there.
- **A copy is the page's own only once the page opens it** (`own`, `began`), so a game that starts before the waiting one is
  found doesn't erase it.
- **Wordless and Chess on one device are kept after every guess and move,** so a page left open on one device doesn't keep
  the game from another. The copy stays while the game is played, and each new one takes the place of the one before in one
  step (`run`). Whoever opens it has it, and the other page hears so at its next move. At the end only the page that still
  has it saves the score (`finish`).
- **A Tower Defense Campaign** works the same way, with how far along it is (`far`). There's one copy of each Campaign: the
  one further along wins, and one that was started over doesn't come back. The setup screen looks again when Continue or
  Play is pressed and when someone comes back to the page. A page playing a level asks after each wave whether the
  Campaign is still its own (`ArcadePaused.still`), so nobody plays a whole level for nothing.
- **Going back a version:** the version before empties the top of a row and leaves `aside`, and then the first of those
  opens (`test/paused-versions-check.js`). The new columns are additive.
- **A kept adult word** waits until the adult themes have really loaded.
- **The Continue row** shows five games and Show all. A paused game of Chess has its own address (`chess.html?kept=1`), so it
  doesn't open the room the tab was in, and it says against the computer or on one device. A game you're in isn't in Lobbies
  a second time. Two games with the same people say when each was last played (`twin` in `arcade/continue.js`).
- **Cards over a game that moved away** close (`ArcadeLive.closeCards`), and with two cards up the keys are for the one on
  top.
- `ArcadeKit`, `ArcadeProfile`, `Tutorial` and `Blip` are consts of their own scripts: check them with `typeof`, never with `window.`.
  Wordless doesn't load `arcade-kit.js` and says things in its own message line; `test/unit.test.js` checks every page for that.
- **The end of a game gets to the arcade too.** When the arcade can't be told that a paused copy was picked up, ended or
  thrown away, the device remembers it (`pausedover.<game>.p<profile id>`) and says so again the next time that game's page
  looks for a paused one. A solved word would open and score once more otherwise.
- **Going back to an older version** clears a Space Sharks game that was paused on this one, because the older page can't read it.
- Tests: `test/continue.test.js`, `test/browser/pickup-once.spec.js`, `towers-campaign-follows.spec.js`.

## A seat in a room follows the person (2026-12-26)

Signed in as the same person on another device, you get your own seat back there, and the device you were on says
"This game was picked up somewhere else." with OK and Play here. `arcade/seats.js` has it once for every game.

- **The seat moves, it isn't copied.** It gets a new token, and every page that had it open gets a `taken` event and is
  closed. So two devices never play one seat, and the first one can't see a hand or an answer anymore. The tokens it had
  before are kept as fingerprints (`was` on the seat, saved with the room), so a device that was asleep, or off during a
  restart, is told the game moved (`moved: true` with the 403) and not that it ended.
- **`POST /rooms/:code/seat`** is the way in, in every game, and joining again does the same. Who is asking is the person
  signed in on the device. A guest gets a 401: a guest's seat stays with their device.
- **A ban counts for a seat in a lobby** (it's a way in, like joining). In a game that's going, someone who never left it
  carries on, on any device. A kid's or a teen's device never gets a seat in an adult game.
- **The Continue row** has Know-It-All, Uh-Oh: Part Deux and Dare Devil now, for as long as a game is being played.
  Leaving from there gives the seat up (`quit`).
- **On the page** (`public/live.js`): `mySeat`, `wasMoved` and `elsewhere`. A link to a game someone is in opens their
  seat with no join card. Once a game has moved away the room's name goes out of the address, so a reload doesn't take
  the game back.
- **Rambler and Shuffle Scuffle:** the words found so far come along (`mine` in Rambler's snapshot, only for the seat's
  owner). Someone signed in who reloads or closes Rambler in the middle of a game keeps their seat now; it used to be
  given up. A guest still gives it up, and so does anyone in the lobby. Both games are in the Continue row while a game is
  going.
- **Words with Family** isn't part of this: its seat was always the person's, on every device at once, and a move there
  is one request.
- **A TV that hosts a room** has no person behind its seat, so that can't move. Players on a passed-around device move
  with the seat of whoever added them.
- Tests: `test/seats.test.js` (every game, on a server of its own), `test/restart.test.js`, `test/token-device.test.js`
  and `test/browser/seat-moves.spec.js`.

## What a page tells the TV app's screen saver (2026-12-26)

- **`public/tv-idle.js`**, on every page a TV can open: the TV app asks `window.arksTvIdle()` every few seconds before and while
  its screen saver is on. `still` is a menu, a paused game or the card at the end. `lobby` is an open lobby and `wait` a game
  that waits for somebody (Chess, Sudoku, a turn in a card game): those get 30 minutes instead of 5. `busy` is a game that moves
  or has a clock that can run out, a clip, or the TV being set up. No answer counts as busy. Nothing on the page changes.
- **A new game needs nothing extra** when it has `TvPlay.setup` with an `active` that's false while it's paused, or
  `ArcadeBack.setup` with a `busy`. A page with neither calls `TvIdle.page(() => true while it's being used)`.
- **A new game that waits for people** also calls `TvIdle.waits(() => ...)`: null while something moves or a clock runs, or a few
  words that change with every turn. A turn taken on someone's own device then starts the 30 minutes again.
- The number after the word is made from what the lobby says, so a new player, a Ready! or a chat message starts the 30 minutes
  again. **Nothing in a lobby may count or change by itself** on the TV, or the 30 minutes are never up.
- Sudoku and Clueless count the time you take, but nothing runs out, so they wait like the others. That time keeps counting.
- **TVs that say they're 960 or 1280 wide:** the TV pages are drawn for 1920 (`tv.css`). The TV app shows them zoomed out there,
  so they get 1920, and `tv.js` asks for the same in another browser. It also makes `devicePixelRatio` say what the TV can really
  show, or every game would draw four times too many pixels. A TV with 1920 of its own looks the way it always has.
- Tests: `test/tv-idle.test.js`, `test/browser/tv-idle.spec.js` and `test/browser/tv-size.spec.js`.

## The lobby chat, bans and small things from a review (2026-12-26)

- **Every lobby's chat** (`LobbyUI.chat` in `public/lobby-ui.js`, looks in `lobby-chat.css`):
  - The feedback bug steps aside while a chat's box is on a screen up to 900 wide (`html.chat-on`), so nothing covers Send.
    Report a problem is in the top bar's menu meanwhile.
  - "The host muted you" is a line over the box, and what was being typed stays in it.
  - `lobby: true`: a message from someone else while the chat is off the screen shows "New message" under the top bar, and
    that goes to the chat. Someone reading older messages stays where they are, with the same note over the messages.
  - When the lobby goes away while someone is typing, their keys go nowhere for a second (`typed`), in every game.
  - `turns: false` (Rambler and Shuffle Scuffle) leaves out "Your move!". A new game with a lobby passes both.
  - The host's two buttons go in `LobbyUI.actions()`: on the name's line when there's room, and together under it when not.
- **The card that asks a guest to sign in** has Sign in with ARKS ID beside OK, and comes back to the same page (`signIn` in
  `/api/removals/banned`).
- **Bans:** a TV's screen seat keeps its person and its device, so it's taken out like any other seat. A rematch in Chess waits
  for the ban to end (`keptOut`). An admin who was let in while banned isn't let off a later ban. `test/ban-rooms-check.js` puts
  every game's room at its end and starts the next one.
- **ARKS Train Station:** the characters fill the circles on the light board (`fillDisc` in `cab-train.js`), whatever room their
  picture leaves around them. On a sideways phone the score has a line of its own under Restart and Pause (`cab.css`, every
  cabinet game). On the admin page, what happened to a car's picture is said in that car's row.
- **Tower Defense:** a guest's saved Campaign is cleared after 30 days, with the paused games (`sweepGuests` in `paused.js`).
- **Browser tests fail when a page does something the arcade's own security rules block** (`watchRules` in
  `test/browser/helpers.js`, for every page opened with `quietFonts` or `openPage`).
- **The TV test for Back in Snake** failed on a slow machine because the snake reached the wall first. It has no walls now.
- Tests: `test/browser/lobby-touches.spec.js`, `rules.spec.js`, `ban-request.spec.js`, `train.spec.js`, `train-cars.spec.js`,
  `towers-layout.spec.js`, `test/bans.test.js` and `test/arksid.test.js`.

## 8-Bit characters on the Train Station's light board (2026-12-26)

- Each car's circle on the light board has one of the 32 8-Bit characters, where its first letter was. Each car starts with a
  different one, and the admin chooses others under ARKS Train Station cars (`character` in `arcade/train-cars.js`).
- **A picture the admin added stays,** and takes the character's place as before.
- A lit car's character lights up and hops. It holds still for someone who keeps avatars still, or whose device asks for less
  motion.
- **Adding a picture works now.** The page opened it in a way the arcade's own security rules block, so every picture got "That
  file isn't a picture." The rules didn't change.
- Adding a picture to one car keeps what the admin typed and chose for the others and hasn't saved yet.
- Tests: `test/cabinet.test.js`, `test/browser/train.spec.js` and `test/browser/train-cars.spec.js`.

## 24-hour time, and small things (2026-12-26)

- Turning notifications on and turning them off each have a limit of their own, so someone who tried too often to turn them
  on can still turn them off (`arcade/push.js`).
- CI checks that no commit of a pull request carries a real email address (`scripts/check-commits.js`, from the shared kit).
- Every time on the screen is like 14:05 now, never AM or PM: the home page, the bell, bans and removals, the TV and the
  admin page. In code that's `{ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }`, and a check in `test/unit.test.js`
  fails when a page shows a time any other way.

## Chat while waiting in the Rambler and Shuffle Scuffle lobbies (2026-12-26)

- **It's the chat the other games have** (`arcade/room-chat.js` on the server, `LobbyUI.chat` on the page), with the same
  rules: anyone in the lobby can write, rude words are starred out in a family lobby, five messages in ten seconds is the
  most, and the host has Mute beside each player. On a TV the chat is on the players' devices, not on the TV.
- **Only in the lobby.** `say` in both games' `rooms.js` answers "The game has already started." outside it, and the game's
  live updates carry no chat. Rambler's comes back, with what was said before, when the host returns to the lobby.
- **A lobby that goes from the unfiltered words back to the family ones** gets what was already said starred out too
  (`familyNow`), because the next person to join reads it.
- **Mute is kept with the seat** (`muted`) and survives a restart. A muted player who becomes the host is unmuted.
- **Removals:** both games now register like the rest, so `hasChat` is true: the card offers "Spamming the chat", and the log
  has the lobby's chat. "Sam was removed." is a line in the chat instead of a notice.
- The chat's looks moved out of `lobby-ui.css` into `lobby-chat.css`, which `lobby-ui.css` imports. Rambler loads only that
  one, because its leaderboard already uses the name `.lb-row`.
- Tests: `test/lobby-chat.test.js`, `test/removals.test.js`, `test/restart.test.js`, `test/browser/remove-player.spec.js`.

## Whose seat it is, and a tidier Remove Player card (2026-12-25)

- **A seat in a lobby is whoever is signed in on the device.** `removals.enter()` answers with that person, and every game
  keeps it with the seat, so a removal or a ban always follows them. A device that isn't signed in is who the profile
  token says. New games: use what `enter()` answers, don't read the header again.
- **The box being typed in stays in sight.** On a sideways phone the card's buttons covered it. It now scrolls clear of
  them, and again when the keyboard opens.
- **A double tap on Remove Player** no longer chooses a reason on the card it opens.
- **A player who left while the host was filling in the card:** "That player already left."
- **A device that was asleep** gets the card about its removal without "That game has ended." beside it.
- In Know-It-All and Shuffle Scuffle an away player's name fades and the buttons beside it don't. Very wide names wrap.

## Remove Player in Rambler and Shuffle Scuffle (2026-12-25)

Neither game had any of it before. Both only had the part that keeps a banned player out of a lobby, and the part that
moves a kid out when the host switches to the unfiltered words.

- **It's the same Remove Player as the other lobbies,** with the same card and the same words: `find` and `remove` in
  `scuffle/rooms.js`, `findSeat` and `removePlayer` in `rambler/rooms.js`, registered with `arcade/removals.js`.
- **Only in the lobby,** like Chess, Know-It-All and the card games. Once the first round starts the arcade answers "The game
  has already started." Rambler goes back to its lobby between rounds, so the host can remove someone there. Shuffle
  Scuffle never goes back to its lobby, so there it's only before the first round. A lobby a TV hosts has no button.
- **Seats remember more now:** the player's profile, their device's key, and whether the host's device is a kid's or a
  teen's. All of it survives a restart. Shuffle Scuffle's page sends who's signed in when it makes or joins a lobby,
  which it didn't before, so a removal or a ban follows a profile and not only the device.
- **A device that was asleep** when its player was removed asks for its card when it wakes up and finds the seat gone (403).
  The other games say "That game has ended." then, and show the card the next time a page opens.
- Tests: `test/removals.test.js`, `test/tv-party-arksid.test.js` (kids' devices), `test/restart.test.js`, and
  `test/browser/remove-player.spec.js` and `join-reload.spec.js`.

## Chess keeps a game on one device (2026-12-26)

Leaving a game against the computer, or one two players share a device for, used to end it, after asking. Now Back asks
nothing: the game waits on the setup screen behind Continue paused game, and Start asks before it's erased.

- **It's kept like a paused game** (`public/paused.js`, `chess-here` in `GAMES` of `arcade/paused.js`): on the device, and with
  the profile of someone signed in, so it's in Continue and opens on any of their devices. It's kept after every move, and
  when the page is hidden or closed.
- **It's kept as the list of its moves** and played through again when it opens (`replay` in `public/chess.js`), so it can
  only be a position a real game got to. Undo works on it, and the suggestions used still count.
- **Leaving while the computer is thinking** (or a piece is still moving): the move that comes after belongs to a game
  that isn't on the board anymore, and is dropped. The computer thinks again when the game is back.
- Games on several devices are rooms, as before (`chess/rooms.js`).
- Tests: `test/browser/chess-keep.spec.js` and `test/continue.test.js`.

## A page left open says when its sign-in ended (2026-12-25)

- `watchSignIn` in `public/profile.js` asks when someone comes back to the page, when another tab changes who's playing,
  and every two minutes while the page is on the screen. A line under the top bar then says scores won't count for that
  person, with Sign in, or Play as whoever is signed in now. Nothing else on the page changes, because a game could be
  going, and the button asks first about a game that would be lost.
- `GET /api/arksid/still?as=<profile id>` only glances at what the arcade already knows. When it says no,
  `GET /api/arksid/now` makes sure and says who's signed in instead. Neither counts as anyone using the arcade: with Milo
  signed in, Alex's old page asking `/api/arksid/me` would have kept Milo signed in.
- The line waits while a game is going (`ArcadeBack.inside`, or `wouldLose` in Wordless) or a window is open, and ignores
  taps for its first half second. The card at the end of a game says the same sentence (`ArcadeProfile.signInEnded`).
- TVs and pages nobody was signed in on never ask.

## Stop on the account page stays stopped (2026-12-25)

Built against contract v24 of the sign-in service.

- `ArcadePush.status()` (`public/push-optin.js`) used to hand this device's subscription over again on every visit, which
  turned notifications back on after someone had pressed Stop on their account page. It asks whether the device is still on
  now (`POST /api/push/check`, `arcade/push.js`), and a no ends the browser's subscription and shows the switch off.
- Only a clear no does that. When the service is away, is an older one or doesn't answer, everything stays as it was.
- The browser has its subscription a moment before the service knows about it, so turning on, turning off and asking take turns,
  in every tab (`navigator.locks`). The browser's own question comes before that, so a list never waits for its answer.
  A turn lasts 20 seconds at most, and someone only asking waits 5 for one, then shows what the browser says.
- Someone else signing in on a device starts with notifications off there, instead of getting the last person's switch.
- Tests: `test/arksid.test.js` and "stopped from the account page" in `test/browser/notify-switch.spec.js`.

## Wordless keeps the word you're in the middle of (2026-12-26)

It didn't before: a reload, Back or closing the page lost the word. Now leaving stops the word where it is, and it opens
again by itself with its guesses, its hints and the time it had.

- **It's kept like a paused game** (`public/paused.js`, `wordless` in `GAMES` of `arcade/paused.js`): on the device, and with
  the profile of someone signed in, so it's in Continue and opens on any of their devices. A guest's stays on the device
  for 30 days.
- **It's kept after every guess and hint,** and when the page is hidden. A word that's open on two devices is only played on
  one of them: the other goes back to How hard? with "This game was picked up somewhere else.", and there's one score.
- **What's kept is checked** (`thaw` in `public/app.js`): the word has to be in its theme, and the colors are worked out
  again from the guesses. A word with no guess and no hint yet isn't kept, and a solved one is gone.
- **A word from an adult theme** opens only on a device that may play adult themes, and keeps waiting on any other. Its line
  in Continue doesn't name the theme.
- Tests: `test/browser/wordless-keep.spec.js` and `test/continue.test.js`.

## Feedback is posted in the arcade's own Discord channel again (2026-12-25)

Built against contract v23 of the sign-in service.

- Feedback goes to the sign-in service's inbox, so that's what posts about it on Discord, and it only knew its own channel.
  The arcade hands it the address in `DISCORD_WEBHOOK_URL` now when it starts (`kit/discord-address.js`), so feedback
  shows up in the arcade's channel. Nothing changes in `.env` or the compose file.
- Theme requests, trivia requests and recovery warnings are still posted by the arcade itself, exactly as before.
- The arcade never waits for it. When the service can't be reached, or is an older one, it tries again after a minute, then a
  little later each time up to an hour, and says nothing. An address the service turns down gets one line in the log,
  without the address. Without a sign-in service nothing is handed over.
- Tests: `test/discord-address.test.js`.

## A Tower Defense Campaign follows the person (2026-12-26)

Signed in, a Campaign goes on from the level it reached on any of your devices. It used to be on one device only, unlike a
level paused partway, which already followed.

- **It's kept with the profile like a paused game** (`towers-campaign1` to `3` in `GAMES` of `arcade/paused.js`), each of the
  three by itself. They're `quiet`: on the game's own setup screen behind Continue, and not in the Continue row.
- **The setup screen still reads the copy on the device,** which follows the profile's (`lookForCampaigns` in
  `public/towers.js`). `shared` on that copy says it's been handed over: one that's gone from the profile was finished or
  started over on another device, so it goes from here too.
- **A Campaign a device had from before** is handed over the next time Tower Defense opens. If the profile already has one,
  the older waits behind it and opens once that one is finished or started over.
- Tests: `test/browser/towers-campaign-follows.spec.js` and `test/continue.test.js`.

## Two paused games: the newest opens, and the other waits (2026-12-26)

Someone signed in can have a game paused on each of two devices, for example when both pages were open before either
was paused, or one device had no connection. The later one used to take the other's place without a word. Now the newest
opens, and the other is set aside with the profile and opens once the newest is picked up or ended.

- **On the arcade** (`arcade/paused.js`): `aside` on the row of `paused_games`, up to three, newest first. The Continue row
  still shows one line for each game. The column is new and the version before ignores it.
- **The page says which copies are its own game** (`replaces`, in `public/paused.js`): the stamps the same game was kept
  under before. So pausing again takes the place of its own copy and never of another game, and the same moment can't be
  kept twice. A page from before this sends none and works as it did.
- **Starting a new game** erases the paused game on the screen, after asking, and only that one.
- Tests: `test/continue.test.js` and `test/browser/pause-two.spec.js`.

## Announcing a new game, and who lost 1st place (2026-12-24)

Built against ARKS ID contract v22.

- **Announce a new game** is on the admin page's Arcade tab (`public/admin-announce.js`, `arcade/announce.js`). The
  admin chooses a game, and either the game itself (the words are always the same) or something in it (they write up
  to 200 characters). A card then shows the words, asks where they go (Devices, Discord or Both), and sends them after
  a second press. Without ARKS ID the section isn't there.
- **Who hears about it:** the game's own switch goes along (`feature: game.<id>`), so ARKS ID only tells people who
  can open the game. Everyone in a Discord channel can read a post, so for a game that isn't open to everyone the card
  starts on Devices and says why. "Everyone" is asked fresh each time (`closedNow` in `arcade/switches.js`): as nobody
  signed in, and as up to ten kids, teens and TVs signed in here. A kid who isn't signed in here can't be asked about. When any of
  those questions gets no answer, that counts as not everyone, and the card says it couldn't check.
- **Not twice:** the tag is `news-<game>`, or that and a fingerprint of the words for something new in it. When it went
  out in the last 30 days, or only admins can open the game, or no Discord channel gets News, the admin reads that
  nothing was sent.
- **An older ARKS ID** (before v22) would skip over where it goes and send a Discord-only announcement to every
  device. So the arcade asks first, with news that has no tag, which every version turns down (`ready`). If the
  answer isn't one it knows, the page says ARKS ID needs its update and nothing goes out.
- **Trophies say who lost 1st place** (`lost`) for every game that sends one, and Rambler says who took it now.
  `firstPlace` in `arcade/trophies.js` reads it from the same list the trophy page shows, before the new score is saved.
  A new game that sends a trophy asks it the same way. Guests have no id, and your own id is left out.
- **A tie doesn't take 1st place anymore** in the games that share `arcade/scores.js`, and in Wordless. It used to be
  announced as taken, on the home page and on Discord, though the trophy page kept whoever was there first. A
  Campaign in Tower Defense that catches up and then goes past says so once, when it goes past.
- **High-score posts say "took 1st place on"** instead of "took #1 on". Older ones are shown that way too (`rowToPost` in
  `arcade/comm.js`); the saved rows stay as they were.
- **Small fixes:** a score of 1 is "1 point" (`comm.many`), and Shuffle Scuffle's trophy says "family words, all time"
  instead of "family daily", because it's the best score of all the daily sets.
- **Tests:** `test/first-place-check.js` (every game's round of scores), `test/announce.test.js` and
  `test/browser/announce.spec.js`.

## The top bar's menu is shared, and the home page has it (2026-12-24)

- **The menu behind the nine-square button is a kit file now:** `public/waffle.js` and `waffle.css`, moved out of
  `topbar.js` and `topbar.css`. `topbar.js` still decides what's in it on a game page (`items`), and nothing about
  it looks different there. The names games use are the same: `.ah-waffle`, `.ah-menu`, `data-key`, `data-note`,
  `data-stay`. Every page with the top bar loads `waffle.css` after `topbar.css` and `waffle.js` before `topbar.js`.
- **The home page has the button too,** between ? and Admin, with Full screen in it (`hub.js`). On a phone the ? moves
  into the menu as Help. Where the browser has no full screen, Help is always in it, so it's never empty.
- **Back closes the menu first.** Opening it adds a step to the browser's history, marked `arksMenu`, which is in
  `POPUPS` in `topbar.js`. An item runs once that step is off again, a few milliseconds after the press, because what
  it opens (How to play, Points) adds a step of its own. The menu stays up until the item has run, which is how Space
  Sharks knows the Points chart came from the menu.
- **On a TV the menu is on the screen now.** It opened past the right edge before, because the TV layout is drawn
  half as big again and the menu's place didn't count that. The remote's arrows stay inside it (`MODALS` in `tv.js`).
- **Tab stays inside the menu,** like in any window over a page.
- **`--app-h`, the height you can really see, is set by `waffle.js` now.** It was in `topbar.js`, which the home page
  doesn't load, so the home page's menu opened under Chrome's row of tabs on a phone.
- **Half a second between the menu and the list:** when one takes the other's place, taps and clicks count again after
  500 ms (`ah-settling`), because the second tap of a double tap landed on a notification. "Leave this game?" waits the
  same when it comes from there. A keyboard and a remote never wait. A browser test that taps in the list uses
  `settled(page)` first.
- An item in the menu runs one task after the menu's own step is off, so `ArcadeBack` has heard that Back first.

## The bell: a person's notifications, in that menu (2026-12-24)

Built against ARKS ID contract v21. With an older ARKS ID, or without one, there's no bell.

- **Files:** `arcade/bell.js` (three routes under `/api/bell`), `public/arcade-bell.js` (what the arcade adds to the
  shared bell), and the kit's `public/bell.js`, `bell.css` and `kit/bell-server.js`. Every page with the top bar has it.
- **Whose list:** only the sign-in cookie says (`arks.glance`), never a profile token. `glance` doesn't ask the service
  and doesn't count as use, because every open page asks once a minute. If the service turns a sign-in down, the
  arcade looks again at once (`recheck`) and ends it here if it's over.
- **A TV** only gets news for everyone. The server decides: a TV's own account, or anyone on the TV app.
- **What's on the screen doesn't light the dot.** Words with Family and Chess say which game is showing
  (`ArcadeBell.showing(tags, path)`), with the tags their notifications go out with. A new game that sends
  notifications should do the same.
- **Leaving a game to open one** (`ArcadeBack.leave`): a game that keeps itself when its page closes just goes. One
  that would be lost asks first, and says so with `ArcadeBack.losing(() => ...)`: Wordless, Rambler, Chess on one device,
  Shuffle Scuffle and Know-It-All on your own, and the two card games on one device. The ones Back already asks about
  (`asks`) ask here too.
- **A game waits behind the list** the way it does behind the Points chart (`Tutorial.cover`), until the whole menu is
  gone and "Leave this game?" is answered, not only until the list is. Tumbler Rumble and the 3D cabinet games pause
  themselves on the page's `arcade:list` event; after Keep playing they carry on. Once a notification is really
  opening its page, the game goes on waiting however long that page takes. If the page stays after all, the game
  comes back: at once when someone presses Stop or Back restores the page, and otherwise on the first tap or key
  after ten seconds.
- **A page left open by someone else marks nothing.** The page says which profile it was opened as (`as`), and when
  that isn't who the cookie says, "seen" does nothing. A page that never heard who's signed in leaves `as` out. It can only stop a mark; the cookie alone says whose list it is.
- **The sign-in service being away** doesn't go in the arcade's error log (`res.locals.errorLogged`).
- **How to allow notifications again** is in one place, `ArcadePush.help` in `push-optin.js`: Chrome's own words on
  Android and on a computer, the Settings app on an iPhone or iPad, and plain steps in any other browser.
- **`sw.js` tells open pages** only `{ bell: true }` when a notification comes in.
- **New notifications:** the others in a Words with Family or Chess game hear who started it and who's first (whoever's
  joining started it gets a line of their own), and a player hears what the admin decided about their ban, in the
  same words as the card (the server makes the sentence for both, `banLine` in `arcade/removals.js`). Someone another
  ban still keeps out is never told they can join. The admins' two notices and the ban answers have kinds of their own (`admin`, `ban`);
  an older service that doesn't know them gets them once more without (`arcade/push.js`).
- **A game's address now opens that game every time.** `crisscross.html?game=...` could land on the list of games
  instead, when the page heard who's playing before it had read the address.
- **How times look** is in one place, `when` in `public/bell.js` (a kit file).
- **Browser tests:** `openPage` carries on after 10 seconds when Chromium loses track of a request. Every time it does
  is printed at the end of the run with the page and what it was waiting for, and more than three fail the run
  (`test/browser/quiet-reporter.js`).

## Spin & Solve on several devices (built 2026-12-05, finished 2026-12-23)

The last game without a lobby got one.

- **Setup:** Game mode has two rows now: Solo and Multiplayer-Shared device, then a Multiplayer-Multiple devices
  heading over Create a game lobby and List Hosted Games (`#modeSeg.spin-modes` in `spinsolve.css`). Create a game
  lobby keeps the setup's own choices (puzzles, rounds, turn timer), shows a name box for a guest, and turns Let's
  play into Create lobby. List Hosted Games is a screen of its own (`#find`). To make room for the second row, the
  puzzle list and Suggest a theme or topic are on step 2 on an upright phone too (they already were sideways).
- **Server** (`spinsolve/rooms.js`, routes in `spinsolve/routes.js` under `/rooms` and `/lobbies`): a room is the
  lobby and its seats (Chess's pattern: a seat's `playerId` and token, a profile gets its seat back on any device,
  Ready, chat, Mute and Remove Player, kept in `room-store`). Start makes an ordinary `game.js` game for the room;
  `act` lets only the seat whose turn it is spin, call a letter, solve or run out of time, and anyone playing go on
  to the next round. Up to four players.
- **Every device shows each move:** a move is numbered (`seq`) and sent to every device as a `move` event with what
  happened (the wedge, the letter's positions) and the room after it. The device that made the move shows it from
  its own answer and skips its own event (a `nonce` it made up); the others play them in order (`gotMove`,
  `showMoves` in `spinsolve.js`). A device that slept through moves catches up from the room's state (`catchUp`).
  To share the screens, `spin()`, `callLetter()`, `trySolve()` and `timeUp()` were each split into the request and
  the part that shows it (`spinWheel`, `showLetter`, `showSolve`, `timeUpShow`).
- **The turn timer:** the room keeps when the time is up for a letter, a vowel or an answer (`r.clock` in
  `rooms.js`), and sends how long is left with every update (`clock` in the room, `S.clk` on the page). So every
  device shows the same time, one that reloads included, and someone else leaving or coming back doesn't change it.
  The player's own device says time's up; if it's gone, the server passes the turn 4 seconds later
  (`CLOCK_GRACE_MS`). With the timer off, or before a spin, nothing passes by itself: the host can remove the
  player. A device that reloads while its player was solving tells the others it stopped.
- **The host's device goes away:** after a minute (`HOST_GONE_MS`, `watchHost`) the next player who's there is the
  host, someone who can remove players first. Everyone is told who it is, and the old host doesn't get it back by
  coming back. A player whose device isn't there has Away on their tile.
  When a player leaves and that changes the host, both are one message; someone coming back who isn't the host anymore
  is told who is (`lostHost`). While it's the turn of someone who's away, the host's line says how to go on.
- **Leaving, and coming back:** Back leaves at once, with no question. Someone who leaves a game, or is removed by
  the host, sits out (`game.sitOut`, `out` in the game's view): their place and total stay, dimmed, and the turn
  skips them. A player with a profile keeps their seat (`left` on the seat in `rooms.js`) and is told where to find
  the game: it's in their Continue row (`rooms.mine`, `spinRooms` in `arcade/continue.js`), and opening it gives them
  their turns back (`game.comeBack`) and tells the others. The game waits even when everyone has left, as long as one
  of them has a profile; the first one back is the host. Leaving from the Continue row gives the seat up (`quit`). A
  guest gives up the seat by leaving, as in Chess. If the host leaves, the next player there becomes the host. In the
  lobby the host leaving closes it, as in Chess. The game is kept for a quiet day. Coming back asks what joining asks
  (`removals.enter`); opening a game you never left doesn't.
- **After a power cut** a room and its game can be a step apart. When the arcade starts, `agree` puts them together:
  the game says whether it's over, and the room says who left.
- **Remove Player asks why,** in the lobby and in the middle of a game (the button on a player's tile), through
  `arcade/removals.js` like the other lobbies, so bans count here too. It's the only game whose host can remove
  someone after the start, for a player who walked away on their turn. So a removal remembers `in_game`, and the two
  cards say "from the game" and "can join the next game" there.
- **The end:** the end window says who won, or everyone who has the most money ("Sam and Milo tied!", on one device
  too). The host's first button is Back to the lobby (everyone still there goes with them, and taps Ready for another
  game); anyone can leave. Nothing is saved to a leaderboard.
- **Adult levels:** the host needs a device that may play them, a kid's or a teen's device can't join, and a lobby
  switched to an adult level moves those devices out (the same lines as the other lobbies). There's no button to
  change the settings inside the lobby yet; the server takes it.
- **Tests:** `test/spin-rooms.test.js` (the lobby, turns, every device being told, leaving, coming back, removing,
  the end and another game), `test/restart.test.js` (a lobby and a game in progress come back), `removals.test.js`
  and `tv-party-arksid.test.js` (removing, bans and kids' devices), `continue.test.js`,
  `test/browser/spin-lobby.spec.js` (two devices through a whole game, leaving and coming back, removing, ties) and
  the fit test (the lobby's game at 412x640, and the puzzle and clock in the cards).
- **Safety:** no device is ever told the game's own id (`viewOf` in `rooms.js`), and the routes
  for a game on one device answer 404 for a lobby's game (`room: true` on the game), so the room is the only way
  to make a move. A seat's token is compared in constant time, one seat keeps four live connections, and the lobby cap
  keeps only a fingerprint of the address (`arcade/live-cap.js`, as in the other lobbies). Leaving on the results is
  saved, the letter timer starts again after a restart, and finding your seat asks again whether the device is a
  kid's.
- **Small things:**
  - The other devices are told when the player opens the vowels or the answer box (`doing` in `rooms.js`, an event
    that changes nothing): "Sam is buying a vowel." / "Sam is solving the puzzle.", with their clock.
  - When someone leaves and the turn doesn't change, a letter picker or answer box that's open stays open.
  - Every device has the same robot host for a round (the round number picks it).
  - In the lobby, Ready and the start button come right under the title, so they're on a short screen. The card
    for joining is two columns on a sideways phone.
  - Someone who isn't the host reads "Waiting for Sam to go back to the lobby…" on the results, and the last
    button says Leave lobby (`setupLabel`, a new option of the end window).
- **The turn clock doesn't stop for a card or a locked screen** in a game on several devices, because the others are
  waiting (`clockPaused`). On one device it still does.
- **Back closes the card on top first** (`CARDS` in `spinsolve.js`): the answer box, the letters, the scores. A
  consonant that's owed stays owed: Spin's place says Pick a letter and opens the letters again, and the clock keeps
  going. How to play closes with Back in every game now (`tutOpen`, a step in the browser's history like the Points
  chart's), and so do the cards about removing a player (`ArcadeRemoval.closeTop`).
- **The letters and the answer box have the puzzle and the clock at their top** (`drawPeek`), because the card covers
  the game. The clock under the wheel is out of sight until something is running, with its place kept.
- **Who's who:** your own tile says You, and the line under the wheel says "Your turn!" on that device only. A second
  Milo is Milo 2. The host's Remove Player is a ✕ in the corner of a tile, so the tiles keep their height, and a
  phone's tiles show the total too. A wrong answer is shown to the others, starred out like the chat in a family game and cut with
  an … at 40 letters; a muted player's isn't shown.
- **Small screens:** a puzzle of four lines takes the room of three (`.puzzle-board.four`), so the letters called so far
  stay on the screen. If the game still doesn't fit, it scrolls and the buttons stay at the bottom (`fitGame`,
  `#game.scrolls`).
- **A room on its results with nobody there** is cleared after an hour, any other after a quiet day. One address (a
  whole household) has ten at once, not counting finished games or ones nobody has been in for 15 minutes
  (`ABANDONED_MS`); those can still be opened from Continue. If the arcade is full, the
  address with the most games gives up one nobody is in (`spinsolve/make-room.js`).
  Tests that open a lobby close it again (`/test/hurry/:code` with `close`), since they share one address.
- **Guests at one address share 30 saved games** (`MAX_PER_ADDRESS` in `spinsolve/game.js`; it was 10, and a profile
  still has 10). When the share is full, a game nobody has made a move in goes first, which used to be the one somebody
  had just started. A game counts as being played for its first ten minutes now (`JUST_STARTED_MS`).
- **The first level is called Family** in this game, as in Know-It-All and Dare Devil. Only the label changed: the id
  is still `kids`, and scores already on the leaderboard keep the word they were saved with.
- **Known and left:** the host can't change the settings from inside the lobby; a TV can't host one (the TV keeps
  passing the remote); before a spin, or with the timer off, nothing passes a turn by itself (the host removes the
  player); on a 320x568 phone step 1's Next is below the screen with Create a game lobby picked; with a solo game kept
  on the device, the home page's quick menu opens that game first.

## Start pressed before the puzzle arrives (2026-12-24)

In Clueless Crosswords and Sudoku, the Start button is on the page before the puzzle's levels
have loaded, and pressing it that early did nothing. The press is kept now, and the puzzle starts
once it's here (`ArcadeKit.earlyStart`). Because the clock starts with it, the press is dropped if
the person does anything else first: another press or key, or leaving the page. It's also dropped
after 10 seconds, or if something like How to play is open over the button. Choosing
a level before the levels answered only changes the choice now: a Start there used to put a new
puzzle over the one a guest had under way, and Clueless could throw that start away.
`test/browser/early-start.spec.js` holds the levels back to check all of it.

A bad connection doesn't cost a guest the puzzle they're on. The levels are asked for twice, ten seconds at most each
time (`ArcadeKit.levels`). If today's date or the saved puzzle still couldn't be read, Start looks for it again before
it starts anything new, and says "Your puzzle didn't load" if it can't. A saved puzzle is only forgotten when the
server says it's gone (404), or trips over it (500) three times, so nobody is stuck with one that can't be opened
(`ArcadeKit.savedRun`).

## An idle connection stays open for 65 seconds (2026-12-24)

- The server used to hang up on a connection after about 6 quiet seconds, and a request sent at that same moment was
  lost. `keepAliveTimeout` in `server.js` is 65 seconds now.
- **Tests that sign out** use `signOutTo(page, path)` (`test/browser/helpers.js`): the home page may stop at the sign-in
  service first, which cut off a page opened too soon.

## How to play counts 3, 2, 1 on the way out, and Chess after a closed lobby (2026-12-24)

- **Snake, Block Drop, Brick Breaker, Tower Defense, Space Sharks and Dino Dash** count 3, 2, 1 when How to play
  closes over a game that was moving, as the first five already did after the Points chart. Both go through `Tutorial.watch` now
  (`coverWait` in each game). A game that was paused, or hadn't started, stays as it was. Escape closes How to play
  and doesn't reach the game under it, where it's a pause.
- **Chess:** when the host closes the lobby or removes a player, `roomGone()` makes the setup ready for another game.
  Before, Start opened a board where no piece could be picked up.

## Settings that didn't line up between games (2026-12-24)

- **Rambler** follows the arcade's one Sound switch (`arcade.muted`), not one of its own. Difficulty is hidden when
  creating a lobby, because a lobby's rounds are always Normal. Its word list choice has the same name and choices as
  Shuffle Scuffle's: "Which words count?", Family words or Unfiltered.
- **Uh-Oh: Part Deux's** first deck is called Family, like the other games. Its id is still `kids`.
- **Chess** asks for the host's color once, in the lobby. A lobby starts with the host as White. Someone signed in has
  nothing left to fill in, so Create a game lobby opens the lobby right away. On a phone turned sideways, Show QR code
  sits beside the lobby's name.
- **The countdown tune's button** is an hourglass now, since 🎵 means music everywhere else (`Blip.tuneButton`), and
  says On or Off in the top bar's menu, which stays open.
- **ARKS Racer** only shows its Steering choice on a device with a touch screen (`touchOnly` in a cabinet's options),
  and a choice saved there before doesn't count without one.
- **Rambler's running total** goes by the round's own shortest word (`pointsFor(word, min)`), so a 3-letter word on Easy
  with the 5×5 grid shows its 2 points. The Points chart doesn't mention the grid anymore; How to play has the lengths.
- **The hint under Big Swing, Bucket Drop, the Launcher and the Train Station** names the controller buttons that work
  in a browser: X, R1 and the right trigger.
- `test/browser/settings-tidy.spec.js` covers these.

## Space Sharks: Auto shoot in the menu, and a place for a person's own settings (2026-12-21)

The maintainer asked for the TV's shoot-by-itself as a choice on laptops and phones, with no effect on scores, that a
person's account remembers.

- **The switch** is "Auto shoot" in the waffle menu on Space Sharks' page, with On or Off under it. It's a button in
  the game's header (`#autoBtn`) that the menu takes over, like Sudoku's switches, and `no-tv` keeps it off a TV,
  where the ship always shoots by itself. Opening the menu pauses the game, as it always has.
- **It only holds the button:** `hold` in the input `sharks.js` hands the game is true while it's on, the same as a
  finger or Space held down, so the shots, the points and the leaderboard are the same. Nothing is shot on the start
  screen, in a pause, during the 3, 2, 1 or behind the menu or How to play, since the game isn't stepped then.
  Shooting yourself still works while it's on.
- **Where it's kept:** the arcade had no place for a person's settings (the home page's order of games is a table of
  its own), so there's a small one now: `profile_settings` in the arcade's own database (`arcade/my-settings.js`,
  `GET` and `PUT /api/my-settings/:name`), one of the choices `CHOICES` lists for each setting (on or off for Auto
  shoot, 1, 2 or 3 seconds of safe time, and normal, fast or fastest). Whose setting it is comes only from the
  person's profile token, which counts only on the device it was handed to, so nobody can read or change someone
  else's. Another game's setting is one more line in that list. The newest choice stays: one sent late says how long ago
  it was made (`ago`, measured on the device, so a clock there that's set wrong doesn't matter as long as it stays just
  as wrong), and an older one is left out.
- **On the page** `public/my-settings.js` (`ArcadeSettings.get`, `load`, `set`) remembers the last answer on the device,
  so the game starts right away with it, then asks the arcade. A choice the arcade couldn't be told is sent the next
  time, unless the person chose again on another device after it. One the arcade refuses (400 or 404, say a choice
  it no longer has) is dropped, and the device takes what the arcade has on that same load. A guest's choice stays on the device, for every guest
  there.
- **In every game's menu** (`topbar.js`): pressing an item that keeps the menu open leaves the keyboard on it, Off is
  gray, and an on/off switch has a lit border while it's on and tells a screen reader so (`aria-pressed`). A paused
  game's ▶ item reads "Keep going" (it said "Pause" everywhere but Sudoku, Clueless Crosswords and Dino Dash). In
  Space Sharks, which pauses itself when the menu opens, pressing it did nothing, since the menu closing counted as
  still open and paused the game again.
- **Tests:** `test/my-settings.test.js` (kept per person, refused without a token, only the setting's own choices),
  `token-device.test.js` (two more ways in), `sharks-auto.spec.js` (the menu, a guest's reload, two devices of one
  person and someone else's, two people taking turns on one device, storage that fails once, the keyboard and Keep
  going in the menu, no shots while it's paused, counting or covered), and `sharks-options.spec.js` (the two settings
  in the menu: each press moves on, the keyboard stays, a change mid-game counts after the 3, 2, 1, a paused game
  takes the current choice, whole at 320 wide, two people on one device) and `tv-games.spec.js` (not on a TV).
- **Two settings in the menu, beside Auto shoot (the maintainer's ask, 2026-12-22):** "Safe time after a hit"
  (Easy (3 seconds), Normal (2 seconds), Hard (1 second); Easy to begin with, the maintainer's "Go with 3") and
  "Game speed" (Normal, Fast, Fastest). They were on the start screen at first, which was a misreading: the maintainer
  wanted them in the top bar's menu, and the start screen is back to how it was. They're header buttons the menu takes
  over (`#safeBtn`, `#speedBtn`, `data-stay`, the choice in `data-note`), and each press moves to the next choice the
  way Sound does, with the menu staying open and the keyboard on it. A screen reader hears the name and the choice.
  Kept like Auto shoot, as `sharks-safe-time` (1, 2 or 3) and `sharks-speed` ("normal", "fast", "fastest"); the
  arcade refuses anything else (`CHOICES` in `arcade/my-settings.js`, which keeps a choice as JSON now; a row kept as
  1 or 0 still reads as on or off).
  - **A change counts right away.** Opening the menu pauses the game, and when the 3, 2, 1 after it ends the game
    takes the person's current choice (`takeChoices` in `sharks.js`). A paused game that's picked up again does the
    same, so `g.safe` and `g.speed` saved with it are only what it had when it was paused. A safe time already running
    keeps the length it started with. The game on the start screen takes a change at once.
  - **Speed** (`SPEEDS` in the engine): the game moves on `dt` times the speed, in the same short steps, so the
    ship, the sharks, the shots and the shooting rate all speed up evenly and nothing passes through anything. The
    seconds people read stay real (`realOf`): the safe time, blast shots, a frozen shark, an ink cloud, and the safe
    moment after a new ship comes out. The points don't change, by the maintainer's choice.
  - **On a TV** they're above Play instead (`#options`, `.seg`, shown only with `html.tv` on the start screen and
    while a paused game waits). The remote does reach the TV's top bar (Up past the first row, then right to the
    menu button), but on a TV that menu holds no game settings, only Points, Full screen and Report a problem (`topbar.js`
    leaves the game's buttons out on a TV, since the game's own header row is on the screen there), and the arrows
    aren't kept inside it, so they walk out to the page behind. Above Play, the settings show their words big and the
    arrows go straight to them. The TV doesn't know who's playing until "Who played?" at the end, so its choices are
    kept for the TV, the way a guest's are kept for a device.
- **The TV highlight no longer scrolls for nothing** (`tvRevealAt` in `tv.js`, which `tv-play.js` calls too, shared by
  every TV page; `tvSeen` decides): what it lands on is centered only when some of it can't be seen, meaning its
  middle or the middle of an edge is off the screen or has something on top of it (the top bar, the TV's name tag
  along the bottom, or the edge of a list that scrolls on its own). Anything sideways behind the bar along the bottom
  (`#tvBar`) has to end above its top. Centering it anyway moved Space Sharks' page 166px, and the top bar
  then covered the title, buttons and scores for the whole game. Allowing only for the top bar left Dare Devil's last
  button under the name tag. Tests: `tv-party.spec.js` walks every TV page down to its last control and checks
  nothing covers it, Dare Devil's and Chess's last buttons are clear of `#tvBar`, and `tv-games.spec.js` checks Up to
  Space Sharks' settings and Down to Play leaves the page unscrolled, and again after Back.
- **Words:** the maintainer approved all of them on 2026-12-22 ("Auto shoot" with On or Off, the two settings and
  their choices). How to play doesn't mention them (the maintainer's answer: the menu is enough).

## A shorter How to play in every game (2026-12-23)

Every game's How to play except Spin & Solve's was read against today's code, corrected and cut from 107 pages to 82 and
from about 6,700 words to 4,800. It replaces the wording round that was waiting (about 150 suggested changes).

- **What a page is for:** how to move, and the rules a new player can't see on the screen. Point values are in the
  Points chart (💯 in the top bar's menu), and what each mode or setting does is on the setup screen, so neither is
  repeated in How to play. A change to a game's points doesn't need a change there anymore, unless a rule changed.
- **Corrected:** a cabinet game's controller buttons in a browser are X, R1 and the right trigger (A only works in the
  TV app; the Racer's A is the gas everywhere). The Racer's gas is always on unless Hold to go is picked, so letting
  off to slow down only works with that. Rambler never shows the shortest word allowed, so the page says it. Tower
  Defense has two maps with a bridge, two where the road splits and four where one side speeds up.
- **Left alone:** Space Sharks, and the lines the maintainer wrote.
- `test/points.test.js` no longer looks for Rambler's points table in How to play, since it's gone.

## A Points chart in every game's menu (2026-12-14)

The maintainer asked for a short chart of how scoring works in each game, like a casino's payout chart, opened from
the top bar's menu (the waffle). The maintainer went through every line on 2026-12-21 and rewrote many of them.

**What changed with that review (2026-12-21):**

- **Rambler's words are worth about twice as much:** 2 points for 3 or 4 letters, then 4, 6, 10, and 20 for 8 or more
  (`wordPoints` in `rambler/scoring.js` and `pointsFor` in `public/rambler.js`; the tests hold the two together). A round's coins come from its score, so `coinsFor` in `rambler/progress.js` now divides
  by 24 (it was 12) and a round pays about the coins it did. The MEGA WORD banner goes by the word (8 letters or more), not its points. The
  50 and 100 point milestones are unchanged, so they're easier to reach.
- **Bucket Drop's jackpot grows by 250 every game** (it was 10). An amount already stored carries on from where it is.
  It stops growing at 999,250 (`max` in `arcade/cab-jackpot.js`, the owner's call on 2026-12-22), so the winner's
  750 + 999,250 is exactly the board's 1,000,000 and a win can always be saved. That takes about 4,000 games without a
  winner, and nothing on the screen says it: the number just stays put. An amount already stored above it reads as
  999,250. The screen draws an amount of six digits a little narrower.
- **ARKS Launcher:** a ball that misses the Super Bonus adds 25 to 40 (it was 5 to 8), and a surprise boost adds 75 to
  100 (it was 25 to 75). A paused game kept before this still comes back (`GROW_KEPT`). The board's limit of 50,000 is unchanged.
- **Scores already on the boards weren't touched.** Old Rambler and Launcher scores are from the smaller numbers.
- **In a chart,** a row can be one line across (Brick Breaker's gold bricks), a `note` can sit under a row (Tower
  Defense's worked example), a heading can say the column names again (`cols`), and a chart can set how wide its labels
  are (`labelWidth`).
- **Three lines say the game's rule where the first wording didn't:** solving pays at least $1,000 even with less than
  that in the round, the others lose only that round's money, and 4 rows count for back-to-back as well as T-spins.

- **`public/points.js` and `points.css`:** one popup for every game. `topbar.js` loads the script and puts
  **💯 Points** in the menu on a page that has a chart (`ArcadePoints.has()`). The chart is a title, a table and at
  most one tip line. It scrolls inside itself (a fade at an edge with more to see, no scroll bar), and the page
  behind doesn't scroll.
- **Closing:** its ✕, Esc, a tap outside it, and Back (the device's, the browser's and the TV remote's). Opening
  it adds one step to the browser's history, like the big QR code and the hold menu, and Back uses that step up.
  The step doesn't carry ArcadeBack's mark, so ArcadeBack never takes the game a screen back for it. Closing it
  any other way takes the step back off, and only when the step on top is exactly its own. The keys belong to the
  chart while it's open (the arrows scroll it).
- **ArcadeBack waits for a popup's step** (`topbar.js`, from the guardian's review): while the step on top is the
  chart's, the big QR code's or the hold menu's (`arcadePoints`, `qrBig`, `lpMenu`), `sync()` neither adds nor
  takes away its own entry, and its entry never copies their marks. The 400 ms check catches up once the popup has
  closed. Before this, a screen that left Chess's setup under the open chart put ArcadeBack's entry on top of the
  chart's, and ✕ then took ArcadeBack's away, so the next Back threw the player out of the game. The big QR code
  (`arcade-qr.js`) now only takes its own step back too. The hold menu (`longpress.js`, a kit file) still takes a
  step back without looking; that's for the kit.
- **From the play-test:** a tap in the first 400 ms after the chart opens, or the second click of a double click,
  closes nothing (a double tap on Points used to open and close it at once; a key or the remote's OK always
  works). The column names of a three-column chart stay at the top while it scrolls (sticky `thead`). The label
  column takes 55% of a two-column table and 42% of a wider one, so short labels don't break next to long values.
  The bug-report button waits while the chart is open (`html.pc-lock`). The fade at an edge with more to see is
  44px, and a sideways phone gets tighter rows. A reload with a popup open leaves the browser on the popup's step:
  `topbar.js` steps back off it as the page loads, and ArcadeBack takes its own entry up again once it's on top.
  `fit.spec.js` checks every chart at 360x640, 412x640, 740x360 and 844x390.
- **A game that ends under the chart** keeps its results until the chart closes (`end-window.js`), and the end
  window counts `.pc-layer` as a dialog, so the chart's ✕, a tap outside it, Enter and Esc stay the chart's (on a
  TV too) while results wait in the menu.
- **The game waits** the way it does for How to play: `Tutorial.cover(on)` (new, in `tutorial.js`) makes every
  game's `help.isOpen` true while the chart is up, and the `arcade:points` event says when it opens and closes.
  Exactly what waits (corrected 2026-12-22, after the play-test found clocks running under the chart):
  - **Snake, Block Drop, Brick Breaker and Tower Defense** stop moving. A game that was moving when the chart opened
    counts 3, 2, 1 after it closes (`ArcadePaused.count`, the same countdown as carrying on from Pause), so the
    snake no longer sets off the moment the chart closes and costs a life. A game that wasn't moving (the start
    screen, Paused, a ball waiting on the paddle) just stays as it was.
  - **Space Sharks** (2026-12-22) stops the same way and counts 3, 2, 1 with its own countdown after the chart closes.
    Opening the top bar's menu already pauses it, so closing the chart carries on from that pause with the countdown
    instead of leaving it on Paused. A game the player paused themselves stays paused.
  - **The 3D cabinet games** pause on the event (`cab-frame.js`) and stay on Paused after it closes; Resume counts down.
  - **Clocks that belong to this device wait** and carry on from where they were, for the chart and How to play alike:
    Wordless's speed bonus (`app.js`), Rambler on your own, passing one device around, and a Marathon run (its
    server's clock waits too: `POST /api/rambler/marathon/:id/hold`, and the wait isn't counted as time survived),
    Shuffle Scuffle on your own (`POST /api/scuffle/solo/:id/hold`, which adds the wait to the round's end), and
    Know-It-All on this device (the time used for the speed bonus is what the clock showed). Spin & Solve's turn
    clock already waited for How to play, so it waits for the chart too. On the server, a word ends the wait (and a
    Marathon hint, and picking a Scuffle daily up again), so a page whose release never arrived isn't stuck: when
    its own clock runs out, Scuffle ends the round (`/stop`) and Marathon finishes the run.
    While such a clock waits, what's being solved is hidden altogether (`Tutorial.veil` in `tutorial.js`, a
    `.tut-veiled` class and `inert`, so it isn't drawn, read out or focusable): Know-It-All's question and answers,
    Wordless's guesses and keyboard, Rambler's and Marathon's letters, word being made and words found, and Shuffle
    Scuffle's letters, word being made and words found. It's back the moment the clock runs again. `Tutorial.watch`
    tells a game when How to play or the chart opens or closes. A lobby's view stays as it is.
  - **A lobby's clock is everyone's,** so in a Rambler, Shuffle Scuffle or Know-It-All lobby it keeps going for the
    others while one person reads the chart. Words with Family and Chess have no clock.
- **The focus after closing How to play or the chart** goes back (to the ? button, or the menu button for the chart)
  only for someone using the keyboard or a remote, told by `:focus-visible` on what had the focus when it opened.
  After a tap or a click the focus is let go, so the game's next Enter or Space (sending a Wordless guess, starting
  Snake) doesn't open How to play or the menu again.
- **The column being played lights up** (2026-12-22): a page can say which column of its chart it's playing with
  `window.arcadePointsColumn`, and the chart lights that column and dims the others. Tower Defense says the map's
  difficulty while a map is being played, Snake the speed of the game on the board, and Chess the level of a game
  against the computer. Nothing lights up on a setup screen.
- **Also from the 2026-12-22 play-test:** the TV's bar of remote buttons (`#tvBar`) waits while the chart is open
  (it covered Words with Family's last line); the "more below" fade is worked out again when the card changes size
  (a `ResizeObserver` on `.pc-body`, for a phone turned with the chart open); a cabinet game's numbers are a size
  smaller at 380px wide and under, so a six-digit jackpot stays on one line; and Words with Family's "All seven
  tiles in one turn" has its own heading, Bonus, since it isn't a square.
- **Bucket Drop no longer loses a real win when the page's jackpot is out of date** (2026-12-22). `/api/cab-jackpot/bucketdrop/played` answers a win with `won`, the amount the server recorded, and the
  game ends (and saves 750 + `won`) only once that answer is in, instead of adding the number the page was showing,
  which the board refused if someone else had finished a game since. It waits at most 10 seconds for that answer, then
  saves the amount it was showing. Each game also asks for the jackpot as it starts.
- **The numbers come from the games:** the engines' own constants (new names for numbers that were inline:
  `SnakeEngine.APPLE_POINTS`, `STAR_POINTS`, `STAR_EVERY`; Block Drop's `LINE_POINTS`, `TSPIN_POINTS`, `B2B`,
  `COMBO_POINTS`, `PERFECT_POINTS` and the drop points; `BricksEngine.POINTS`; `TowersEngine.SCORE`;
  `ChessEngine.WIN_POINTS` and `winPoints()`, which `chess.js` now calls), a cabinet game's object (`scoring` on
  Bucket Drop, the Launcher and Big Swing, `allAboard` and `sizes` on the Train Station), `window.WordlessScoring`
  and Rambler's `pointsFor`, `TriviaRules`, and each game's `/config` (Words with Family, Shuffle Scuffle, Dare
  Devil's `chickenCost` and `chickenSips`, and Spin & Solve's new `scoring`). Two numbers can't be read by the page and are typed in
  `TYPED` (Rambler's theme double and Bucket Drop's jackpot step); `test/points.test.js` checks them.
- **Charts:** Wordless, Rambler, Words with Family, Shuffle Scuffle, Spin & Solve, Know-It-All, Snake, Block Drop,
  Brick Breaker, Tower Defense, Chess, Dare Devil, Bucket Drop, the Train Station, the Launcher, Big Swing and Space
  Sharks: 17 games.
  **No chart:** the Racer, Sudoku and Clueless Crosswords (scored by time), Uh-Oh: Part Deux (no score), Tumbler
  Rumble and Dino Dash (the score is a count of locks or how far you ran, with nothing else to chart).
- **Space Sharks' chart** (2026-12-22, after #236 merged) is the one the maintainer reviewed, with every number read
  from `public/sharks-engine.js` (`KINDS`, `FIN_POINTS`, `BOSS_POINTS`, `bossLevel`, `BONUS_EACH`, `BONUS_COUNT`,
  `PERFECT`, `COMBO_STEP`, `COMBO_MAX`, `FIRST_EXTRA`, `NEXT_EXTRA`). Old Ironjaw's rows have one value for both
  columns, so a row shorter than the columns now has its last value take the rest of the width.
- **Tests:** `test/points.test.js` (every chart built from the real games, page against server where both keep a
  copy, a Snake apple and a Brick Breaker brick played for real, the live `/config` answers, and the wording rules)
  and `test/browser/points.spec.js` (Snake paused and Back closing only the chart, Words with Family scrolling at
  360x640, the ✕, Esc and a tap outside, no Points on Sudoku, Chess's screen changing under the chart both ways,
  Brick Breaker ending under the chart, Bucket Drop paused and counting down on Resume), and two TV tests in
  `tv-games.spec.js` (the remote's arrows scroll the chart, OK and Back close it; results wait under it).

## Space Sharks: power-ups, a boss shark, two new sharks, combos and specials (2026-12-13, specials 2026-12-14)

(The tow beam, the two ships and the swim-by named below are gone since 2026-12-26; the section at the top has what took
their places.)

The maintainer picked these on 2026-12-13. Everything is in `public/sharks-engine.js` (its top comment tells the
whole game again) and drawn in `public/sharks.js`; all of it is our own design, drawn in code. **The maintainer went over
every line on 2026-12-21** and their words are in; the lines not listed below were approved as they were.

- **The bomb is gone (the maintainer, 2026-12-14).** In a one-button shooter you hold the stick and fire the whole
  game, and big blasts come from shooting the right thing at the right time, so the bomb button, B, the TV's OK
  bomb, the controller's Y/L1 bomb, the bomb count and the bomb capsule went. On a TV, OK now acts as Space (it
  carries on from a pause; the ship already shoots by itself), and Y and L1 shoot like the other buttons. The game
  takes back the height the bomb row used: its old cap (68% of the window) is gone, so `fitCanvas` alone decides
  (the room under the score row, above what Chrome's tab row covers). On an upright phone the page's 40px bottom
  padding goes and the bug-report button waits in the top bar's menu. The game is sized again when anything above
  it changes height (a `ResizeObserver` on those elements) and when the fonts arrive, since it used to keep a height
  worked out before the top bar settled, 13px short. At 412x640 it's 467 tall (was 433), at 412x860 with the
  bottom 136 covered 551 (was 504, and it ends 16px above the tab row); at 390x844 it's as wide as the screen
  allows already, so it stays 531.
- **From the wording review (the maintainer, 2026-12-21):**
  - Nothing pops up when blast shots end. The timer at the bottom right has its name now ("Blast shots", beside the
    ring), blinks for its last 5 seconds and goes away (`blastTimer` in `sharks.js`: dimmed half of every 0.8
    seconds, only while the 10 seconds are counting, so not in a pause, between stages or in a swim-by). On a device that asks for
    less motion it turns white once and holds still. Blast shots are the only power-up with a clock, so no other one
    had a line like that; "Spread shot lost", "Rapid fire lost" and "Shield popped!" are about being hit and stay.
  - **The extra ship comes at 10,000 points, then every 20,000** (30,000, 50,000 and on; it was 20,000, then every
    40,000). Nine ships is still the most, counting the one you fly; one that would be the tenth is skipped, and the next
    still moves on. The server's limit on a Space Sharks score (9,999,999 then) didn't need to change. A paused game with
    the old numbers in it is still taken and gets its next ship by the new ones (`nextExtraAt`).
  - It's "Tesla Battery" wherever people read it. Losing five ways says "Back to three-way".
  - The line "you lose the ship, along with the last power-up you caught" said a bit more than the game did. The
    maintainer answered with the new rule for a hit (below).
  - A blast shot on Old Ironjaw's armor still bursts, and sharks taken out by lightning, spikes or a burst are paid
    times the combo and never add to it (both confirmed).
  - How to play's Specials page is longer now, so on a phone screen up to 700 tall its lines sit closer together.
- **From the play-test (2026-12-21):**
  - "Extra ship!" floats up above the ship like "Shield up!". It was a pop-up at the bottom of the page, which covered
    the ship on a phone and swallowed a finger put down on it. The shared pop-up (`.toast` in `arcade-ui.css`) lets
    taps through now in every game: they only ever say something, and Rambler's and Tower Defense's already did.
  - Ink clouds are a lighter violet, and each shark in one has see-through ink and dark drips over it for as long as it
    can't shoot or dive (`inkedOver`, asking the engine's own `inked`). Shots are drawn on top of it.
  - The puffer is emerald green with white spines, since orange got lost among the tiger sharks.
  - **Known and left:** at 320x568, and on a phone turned sideways, the long How to play pages scroll inside their
    card, with Next below the edge. The card belongs to every game, so changing it is a separate piece of work.
- **Capsules:** every 15 sharks taken out (`CAPSULE_EVERY`, counting splashed sharks, pups and swim-by sharks), a
  capsule drops from the 15th and floats down at 70 units a second. The ship catches it by touching it; missed, it
  falls off the bottom. What's in it is picked by the game's seeded generator with weights spread 3, rapid 3,
  shield 2, blast 2 (`CAPSULE_WEIGHTS`), leaving out anything already full, counting capsules still falling. With
  everything full no capsule drops. Each has its own color and a picture drawn in code: gold spread (a fan),
  green rapid (two arrows up), light blue shield (a ring), orange blast (a burst).
- **Blast shots:** `g.blast` counts down 10 seconds (`BLAST_TIME`) while a stage is being fought. Every shot that
  hits a shark (or the boss) bursts there and hits every shark within 40 units (`BLAST_R`: the ones beside and
  above or below, not the corners). The shots are orange while it lasts, and a ring at the bottom right shows the
  time left, with its name beside it. In a swim-by the shots stay plain, so every shark counted toward all 36 is
  one you shot, and the 10 seconds wait: the clock stops and the timer is out of sight until the next stage.
  Losing a ship doesn't end them.
- **Specials** (`specialsFor`, `placeSpecials`): the battery from stage 2 (2 and 3 have one), the puffer at 4, the
  comet at 6, battery and puffer at 7, the squid at 8, then one or two of the four a stage picked by the seeded
  generator. None in a swim-by or a boss's lineup; on a boss stage the first pup Old Ironjaw calls in carries a
  battery (`boss.battery`). A battery or a comet goes on a reef, tiger, splitter or armored shark, never a
  hammerhead; the squid and the puffer take a reef or tiger shark's place, never shoot, and pay 50 in line and 100
  on the move (`CRITTER_POINTS`). A special goes off whenever its carrier is taken out, by anything.
  - **Tesla Battery:** `g.zaps` holds each chain: it jumps every 0.07 seconds (`ZAP_GAP`) to the nearest shark on the
    screen it hasn't hit, 8 jumps at most, at 100, 85, 70, 60, 50, 40, 30 and 20% (`ZAP_POWER`); 2 hits while 70% or
    more, 1 after. A chain can jump to one of Old Ironjaw's fins once (1 hit, never the mouth).
  - **Comet:** every shark within 70 units (`FREEZE_R`) freezes for 4 seconds (`e.frozen`): it doesn't move, dive,
    shoot, ram or hold a beam, and any hit breaks it. One frozen in its place swims back to it after.
  - **Squid:** an ink cloud (`g.inks`, 56 units, 5 seconds). A shark inside isn't picked to dive and doesn't shoot.
  - **Puffer:** 8 spikes (`g.spikes`, 320 units a second, one each 45 degrees), each hitting the first shark it
    reaches for 1.
  - **Splash kills** (a burst, lightning, a spike: `hit(g, e, how)` with `how` set) pay their normal points times
    the combo, but only your own shots add to the chain. A splitter taken out by a splash doesn't split.
  - Each special has a floating label when it goes off, and its own look drawn in code and its own color: an
    electric-blue battery strapped on a blue-glowing shark, a big white ice comet with a periwinkle tail (drawn over
    the sharks so its tail shows), a coral squid, a round spiny green puffer, ice blocks, ink blots with a dotted
    edge, and lightning bolts drawn one jump after another. Blast shots are red-orange, so none of them is the
    spread shot's gold.
  - **Floating words** have a dark outline, so they read over ice, sharks of their own color and bursts. A new word
    is measured at the size it's drawn and moved up off any word it would touch, or down when that would reach the
    band at the top (the combo at its biggest pulse, the boss's name and bar); words drift up only to that band,
    and one drifting into a word already stopped there stops under it (`floatTop`, `float` in `sharks.js`).
- **Spread shot:** three ways, then five (`SPREADS`). **Rapid fire:** `SHOT_GAP` halved and twice as many volleys in
  the air (4, not 2), since the game's limit on shots in the air would otherwise hide the faster gap. One level.
- **Shield:** a bubble that takes one hit, a bullet, a shark ramming or a tow beam, then pops with a second of
  safety.
- **Getting hit, in order (the maintainer's rule, 2026-12-22: power-ups are the ship's shield):**
  1. A shield pops, and nothing else is lost (the combo is kept).
  2. With any power-up, the ship isn't lost. Only the newest one caught goes, one step (`gains` is the order they
     came in, blast shots included while they last): five ways back to three, three back to the single shot, rapid
     fire off, or blast shots over. A power-down sound, a ring and a burst in its color, and the words "Spread shot
     lost", "Back to three-way", "Rapid fire lost" or "Blast shots lost". The ship is then safe and blinking for
     `g.safe` seconds (picked in the top bar's menu, or above Play on a TV; 3 to begin with).
  3. With none, the ship goes as before (one of two, or your only one) and the combo starts over.
  - **While the ship is safe** (after any hit, and when a new ship comes out) it flickers between full and 35% faded
    instead of disappearing, and a white ring around it runs down with the time left (`safeLook` in `sharks.js`,
    `p.invFor` in the engine is how long that safe time began with). On a device that asks for less motion it stays
    faded and still, with the ring. A popped shield gives the same safe time as any other hit (it was 1 second).
    On #250 the flicker is 3 times a second (it was 4), and two ships get one wide ring around both, like the shield.
  - **My calls on the open points:** a shark that rams a protected ship is still taken out and paid for, as it is with
    a shield. A tow beam is a hit like any other: a power-up takes it and the ship stays free (as the shield already
    did), so a ship is only carried off with nothing to protect it. The combo is kept when a power-up takes the hit,
    the same as a shield, since the power-up was the shield. Losing a ship used to drop a level too; now a ship is
    only lost with none left, so that's gone on its own.
  - A paused game from before this (version 3) still loads: blast shots it has count as the newest power-up, since
    they only last 10 seconds, and it gets the 3 seconds.
  - **A simple bot, 100 games each** (it follows the nearest shark, steps away from a shot coming at it and shoots
    all the time): before, games ran 4.9 minutes on average (median 4.3), reached stage 17.1 on average (best
    81) and beat Old Ironjaw 115 times in all; after, 6.0 minutes (median 6.1), stage 20.1 (best 93) and 147 times.
    With a 1-second safe time it's about the same as 3. The score limit (9,999,999 then) is far off: the best bot game
    scored about a million.
  - How to play's line is the maintainer's: "Get hit and you lose the newest power-up you caught, not your ship. No
    power-ups left? Then the hit takes your ship. A shield pops first, and you keep your power-ups."
- **The combo:** each shot that hits a shark, or the boss's fins or open mouth, adds one to `chain` (a shot stopped
  by the boss's armored body neither adds nor breaks it, the maintainer's call; nor do shots that fly past while the
  boss swims in); ×2 at 10 in a
  row, ×3 at 20, ×4 at 30 (`comboOf`). A volley leaving the screen with none of its shots hitting starts it over
  (so a spread's side shots missing don't), and so does losing a ship. Every shark's points (splashed ones too), a
  fin and the boss are multiplied; the swim-by's bonus isn't. "COMBO ×2" shows top left with a bar toward the next.
- **The schedule:** swim-bys moved to stages 5, 15, 25 and so on (`isBonus`: `stage % 10 === 5`), and the boss is
  on 10, 20, 30 and so on (`isBoss`). `fights()` skips both when picking the formation.
- **Old Ironjaw, the boss:** a giant shark from above with an iron jaw in two riveted plates and two big fins.
  Its mouth is the only place that hurts it, and only while the jaws are open (more than 60%); the rest of it
  stops the shot. The fins can be shot off. It has four moves, picked by the seeded generator: an aimed burst from
  the mouth (jaws open, 3/4/5 shots), fans from each fin it still has (5/6/7 shots, a second fan from level 2), a
  call for 2/3/4 pups (never more than 6 at once), and a roar with the jaws wide open. It slows down while its jaws
  are open. Level 1 at stage 10, 2 at 20, 3 from 30 on (`bossLevel`, levelling off like `tune`): health 30/40/50,
  each fin 12/16/20, shorter rests at each level. Points: 1,000 a fin and 5,000 for the boss, times the level and
  the combo. A health bar with its name sits at the top.
- **New sharks:** armored (steel gray, three hits, 100 and 200, plates and cracks that grow with each hit) and
  splitters (lime green with a seam, one hit, 70 and 140). A splitter that's shot breaks into two pups (small,
  1.45 times as fast, 30 and 60) that dive at the ship and leave out the bottom, and don't come back. `rowsFor`
  swaps reef sharks for splitters from stage 3 (2, rising to 6) and tiger sharks for armored ones from stage 6 (2,
  rising to 6), spread across the columns, levelling off at stage 30.
- **A paused game:** `freeze`/`thaw` carry all of it (power-ups, blast shots, shield, combo, capsules, the boss, the
  new kinds, frozen timers, what each shark carries, lightning partway through its jumps, ink clouds, spikes in
  flight); `thaw` checks every new field: a boss's health and fins are whole numbers no bigger than its level's
  (`bossStats`) and `battery` is true or false, a shark's kind is a string and its health no more than its kind's,
  `frozen` is 0 to 4 and `carry` is null, battery or comet, a chain's jump count is a whole number under 8 and the
  sharks it hit are real ids, and there are no more capsules, chains (4), clouds (8) or spikes (64) than a game can
  hold. **Fixed on the way:** a ship waiting a long time to come back out let `player.dead` run below -1, and `thaw`
  refused that game, so a real paused game could be thrown away; it stops at -1 now, and a unit test plays a game
  that loses ships with a freeze and thaw after every step. `FROZEN` is 3 now; a version 2 game (from before the bomb
  went) is still taken: its bombs, a bomb waiting and bomb capsules are left behind (`fromV2`). A version 1 game isn't.
- **Tests:** `test/unit.test.js` ("space sharks": capsules every 15 and their weights, catching and missing, spread
  and rapid, the shield, dropping a level, blast shots and their 10 seconds, the schedule, the boss's mouth and fins,
  beating it, armored and splitter sharks, the combo and its reset, freeze and thaw with the new state; then the
  specials: the pacing, the chain's falloff and damage, a chain frozen partway, the chain on Old Ironjaw's fin once,
  his battery pup, the comet's reach, frozen one-shot kills, frozen sharks not moving, diving or shooting, ink stopping
  shots and dives, the puffer's 8 spikes and the first shark they reach, splash kills not adding to the combo, a
  version 2 game loading, and `thaw` refusing bad values). `sharks-pause.spec.js` checks there's no bomb button and
  that blast shots and the specials come back after a reload; `tv-games.spec.js` that OK while playing changes nothing.
  Its `score()` step used to hold Space and wait up to 30 seconds for the ship's own shots to hit, which alone could
  use up a slow runner's whole 30-second test; it now puts a shot on a shark that's on the screen and waits up to 10.
- **From the play-test:** the boss's bar starts after the combo (measured at its biggest pulse), floating labels
  are drawn bigger on a small screen like the banners and stack when they land together, the spread picture is
  dots flying up in a fan, a long score shrinks to fit its box (`fitIn`), and How to play's Power-ups page is
  tighter so Back and Next fit 360x640 (`fit.spec.js` checks every page there). The Specials page is tightened the
  same way.
- **Known and left:** the end window's line doesn't mention bosses beaten. The capsule picture is the only thing
  saying which power-up it is (no letter).

## Chess turn and chat notices were missing the leading / in their address (2026-12-20)

A notification carries the address of the page it opens when it's tapped. The sign-in service only accepts a
path that starts with `/` there, 300 characters at the most, and turns the whole notification down otherwise.
Chess sent `chess.html?room=...` with no `/` in front, so its "your move" and chat notifications most likely
reached nobody. Words with Family always sent `/crisscross.html?game=...`, which is why it worked.

- **The addresses that were wrong now start with `/`:** Chess's turn and chat notifications
  (`chess/rooms.js`), and the lobby chat notifications of Know-It-All (`trivia/rooms.js`) and of the card
  games, Uh-Oh: Part Deux and Dare Devil (`arcade/party-tables.js`), which had the same mistake. The admins'
  notifications and the trophy posts already had it right.
- **A wrong address can't go out quietly anymore** (`arcade/site-path.js`, used by `tell()` and `trophy()` in
  `arcade/push.js`). A bare page name gets its `/`. Anything that isn't a page on this arcade isn't sent at
  all: another site as `//host` or `http:`, a backslash, a space, a `..` step or a dot written as `%2e`, a
  `//` in the page's path, more than 300 characters, or something that isn't text. A notification with no
  address, or an empty one, goes out without an address. It still never throws, and no game waits for it.
- **The server's log says so, once.** A refused address gets one line with the address (plain characters
  only, anything else shown as `?`) and never who it was for. When the sign-in service itself turns a
  notification or a trophy post down (any answer from 400 to 499), the log gets one line with the answer's
  number and which call it was. Each different line is written once, and at most 50 of each kind, so a game
  stuck on one mistake can't fill the log.
- **What the tests catch.** `tell()` now puts a bare page name right before it is sent, so the address that
  arrives at the pretend sign-in service looks fine either way. While the tests run (`NODE_ENV=test`, never
  otherwise) the arcade also sends the address as the game wrote it, `urlAsGiven`, and the pretend service
  keeps both for every notification and trophy post (`fake.addresses`). `test/arksid.test.js` checks the
  address as written for a Chess move, a Chess chat message, and a chat message in a Know-It-All, an Uh-Oh
  and a Dare Devil lobby, and ends by checking every address the whole suite asked for, as written and as
  sent, against the service's rule (`/^\/(?![/\\])[^\s]{0,299}$/`). Taking the `/` back off any of the four
  places above fails its own check and that last one. A new game is only caught if the suite makes it send a
  notification, so a game that gets notifications needs a line there. The unit tests
  (`test/unit.test.js`, `test/push-address-check.js`) cover what `sitePath()` keeps, fixes and refuses, and
  what `tell()` and `trophy()` send and log.
- **Not checked here:** that a notification really arrives on a phone. That needs the real sign-in service,
  so it wants a try after the next pull: make a Chess move while the other player has the game closed.

## Feedback screenshots opened when the arcade sits in a dot-folder (2026-12-20)

The admin page opens a feedback message's screenshot through `/api/comm/admin/feedback/:id/picture`. The
route handed Express the picture's full path, and Express won't send a file when any folder on the way to it
has a name that starts with a dot. So when the arcade's own folder sat inside one (a copy checked out under a
`.something` folder, for example), every screenshot answered 404, and the test `the admin can open the
screenshot` failed there and nowhere else.

- **The fix** is `sendPicture()` in `arcade/feedback.js`, which the route in `arcade/comm.js` now calls.
  Express is given the pictures' folder as the place to look and only the file's name to find in it, so its
  dot rule looks at the name alone. The name can't lead out of that folder: it comes from the message's own
  row, was made by the arcade as the message's number plus `.png` or `.jpg`, and `picturePath()` turns away
  anything that isn't exactly that.
- **The test** (`test/unit.test.js`, "a feedback screenshot opens wherever the arcade sits") serves a picture
  through `sendPicture()` from a temporary folder with a `.hidden` part in its path, so it checks this
  wherever the tests run. Sending the full path, as before, answers 404 there.

## Three of the 3D cabinet games keep a paused game, and two ask before leaving (2026-12-19)

Big Swing, ARKS Launcher and ARKS Train Station follow the same rule as the other games (the next section and
the ones from 2026-12-07): Back, a reload, the page closing or the game's own Pause keeps the game, it waits
behind Continue and New game, picking it up counts 3, 2, 1 in the ring at the top of the game, and New game
asks first. Bucket Drop and ARKS Racer can't be kept: Back asks before leaving them (the last bullet).

- **The frame does it once** (`public/cab-frame.js`, "a paused game"). A game that has `freeze()` and
  `thaw(data)` is kept through `keeper`, `buttons` and `count` from `public/paused.js`. `freeze()` answers the
  game as plain data, or null while there's nothing to keep; the frame adds the settings the game is being
  played with (`opt`), so a game comes back on its own level and look. A kept game waits on the game's own
  stage (phase `held`), not on the setup, with the bar's Start and Pause put away; New game goes to the setup,
  or to Start where a game has no setup. Space, Enter and P continue it. No banner from the game shows over a
  game that's waiting (`CAB.call` does nothing while held), and the Launcher's Power meter is put away there,
  so the paused line has the width of the stage.
- **The count is the ring for every cabinet game,** Bucket Drop and the Racer included: carrying on after any
  pause counts in the small ring at the top of the game, so the field stays in view. A new game's first 3, 2,
  1 is still the big one in the middle, with GO!.
- **Back** from a game with something to keep pauses it, keeps it and shows it waiting; Back from there leaves
  for the arcade. Before anything has happened (no ball played) there's nothing to keep, and Back is the setup
  or Start as before.
- **Between balls, and a ball on its way counts as missed (the maintainer, 2026-12-19).** The three games are
  kept as the game stands between balls: the score, the level, the outs or the balls left, and the train's
  place on the track. A ball that's still undecided when the game is kept (by Back, a reload or the page
  closing) counts as missed in the kept game: a strike in Big Swing (an out if it was the third; a ball that
  was hit and is still rolling is undecided too, and is a strike), a ball spent with nothing scored in the
  Launcher (the jackpot grows by 25, the least a ball adds) and in the Train Station. A ball that has already
  stopped counts as it landed: after a Super Bonus or All Aboard the kept game is the next level. The game's
  own Pause and Resume, with the page staying open, freezes in the middle of the ball and carries on with it.
- **The waiting game says when a ball counted as missed (2026-12-25).** After the paused line it adds "Your last ball
  counted as a miss.", or in Big Swing "Your last pitch counted as a strike." or "Your last pitch was strike three, so
  that's an out." (`undecided()` and `missLine(data)` on each game, `miss` in the kept copy). The Continue row keeps its
  short line. In the Train Station, a ball dropped while All Aboard is showing stays free, as a small extra for
  clearing the level, so nothing is said about it.
- **A game that's over isn't held.** When the ball that counts as missed was the last one, or the third out,
  the game has ended (`ended(data)` on each game). Back then goes straight to the usual end: the game is put
  on the stage as kept, ends there, and the end window shows the score, which is saved the usual way. The
  same happens when such a game is found after a reload or after the page was closed. Nothing stays kept.
  The page claims the kept copy by its stamp first (`claim()` on the keeper, phase `ending` in the frame), the
  way picking a game up does: the same ended game open in two tabs, or found on two devices by someone signed
  in, ends and saves its score in one of them, and the other gets a fresh start.
- **A kept game belongs to the person who was playing.** Restart while paused, and a kept game that can't be
  read back, give up that person's copy (`drop()` on the keeper), whoever is picked on the device by then.
- **What each `thaw` checks.** These games send their own score, so a kept game is only taken when a real game
  could have got there. The leaderboards' limits (`arcade/scores.js`) are unchanged.
  - Big Swing: at most two strikes, three outs only with no strikes (the game that has ended), and the runs
    and the runners together no more than the pitches that weren't strikes or outs (every hit puts one batter
    on base).
  - The Launcher: the level is worked out from the level it started at and the Super Bonuses so far, never
    read. No more balls than the last refill gave, a jackpot between 5 and 140 more for each ball since (a miss adds at least 25 now, and 5 is for games kept before), and a
    score between 200 for each Super Bonus and what the balls played so far could win.
  - The Train Station: at most 15 balls, no more cars lit than balls dropped on this level, never every car
    lit, and a score between what the lit cars and the cleared levels paid and 40 for every ball so far plus
    250 for each level. Once a level has been cleared, one more car may be lit than balls dropped: a ball
    dropped while All Aboard is still showing comes down on the next level, so a game where it lit a car
    there (one car lit, 15 balls) is a real one and is taken.
- **The paused lines** (the maintainer's, 2026-12-19; `pausedLine(data)` in each game): Big Swing "Paused with
  4 runs and 2 outs", the Launcher "Paused on level 3 with 5 balls left and 1,400 points", the Train Station
  "Paused on level 2 with 9 balls left and 320 points". Singulars are "1 run", "1 out", "1 ball left" and "1
  point". The same line is under the game in the Continue row.
- **Tests:** `test/cab-keep-check.js` (run by `test/unit.test.js`, outside a browser): a bot plays real games
  of the three, every kept moment is taken back by a second copy of the game and is the same game there, and
  the rare moments are set up directly (a level cleared, the last ball on its way, the third out, the ball
  dropped during All Aboard). `test/browser/pause-cabinets.spec.js`, through `CabTest` (which gained `freeze`,
  `load`, and `held` and `counting` in `state()`): for each game, nothing kept before the first ball, Back and
  Continue with the ring, the paused line on the stage and in the kept record, no banner over the waiting
  game, a ball on its way counted as missed, the game's own pause in the middle of a ball, the last ball
  missed ending the game at once (by Back and after a reload), two people on one device, a reload, the three
  answers, another guest's fresh start, what can't be a game, and a phone upright, sideways and small and
  sideways (740 by 360). `test/continue.test.js` has the three in the Continue row.
- **Known and left:** the game's random numbers aren't seeded, so the pitch or the gust that comes after a
  pickup isn't the one that would have come. The balls sitting in the Train Station's cars aren't put back
  (the cars stay lit). On a TV the New game question has two answers, as in the other games.
- **Known and left:** in ARKS Racer, Keep playing and the game's own Resume start the car again from a
  standstill (a car that isn't being driven is stopped, in `update` in `cab-racer.js`; it was so before this
  work).
- **Bucket Drop and the Racer can't be paused and kept (the maintainer, 2026-12-19),** like Tumbler Rumble. The
  frame sets `asks` for a game without `freeze()` (the next section has how `asks` works). Once the game has
  begun (`begun()`: the first ball dropped in Bucket Drop, the race's clock running in the Racer), Back pauses
  it, so its clock stops, and asks the leave question. Keep playing counts in the ring and carries on, and
  Leave goes back to Start or the setup with nothing kept. Before that, and on Start or the end window, Back
  doesn't ask. On a TV Escape is still the frame's pause, and the remote's Back key asks. Tests: their rows in
  `test/browser/leave-asks.spec.js`, two in `tv-games.spec.js`, and Bucket Drop's own pause in
  `pause-cabinets.spec.js`.

## Dino Dash and Tower Defense keep a paused game too, and Tumbler Rumble asks before leaving (2026-12-19)

The same rule as Space Sharks, Snake, Block Drop and Brick Breaker (the sections from 2026-12-07 below): Back, a
reload, the page closing or the game's own pause freezes the game and keeps it, it waits behind Continue and New
game, picking it up counts 3, 2, 1 in the ring at the top of the game, and New game asks first. Both use
`keeper`, `buttons` and `count` from `public/paused.js`, and both are in `GAMES` in `arcade/paused.js`,
so each is in its owner's Continue row. Back no longer asks whether to leave in either of them.

- **Dino Dash** (`public/dino.js`, `freeze` and `thaw`): the distance run, the dino's height and speed, every
  cactus and bird with where it is, the gap to the next one, the ground, the clouds, day or night. What comes next
  is as random as it always was. `thaw` works a cactus's size out from its kind, and takes no distance past
  what the leaderboard can hold.
- **Tower Defense** (`freeze` and `thaw` in `public/towers-engine.js`, and the page's own around them in
  `public/towers.js`): the map and difficulty, gold, lives, the wave and its clock, every tower with its level,
  cooldown and count, every monster with its health, how far it has walked, its slow and its poison, the monsters
  still to come, every shot in the air, which side is rushing, the speed, and the Campaign it's part of (its
  level, the score from the levels before and its row on the leaderboard). The puffs and floating numbers aren't
  kept. A paused level waits on its own map, not on the setup, and New game goes to the setup. A level with
  nothing built and no wave isn't kept: Back from it is the setup, as before. A tower built, upgraded or sold
  while paused is kept too.
- **What `thaw` checks in Tower Defense.** It takes a score only up to what
  the waves so far can give (`scoreBy`: every monster of every wave up to this one, and each cleared wave's
  bonus), gold only up to what the level has handed out, towers only where one can stand, monsters only with
  the health their wave gives, and the monsters still to come only as the end of this wave's own list. A
  Campaign's score from earlier levels can't be more than those levels can give (`maxScore`). `maxScore` and
  the leaderboards' limits are unchanged, and a unit test holds `scoreBy` under `maxScore` on every map.
- **Tests:** `test/browser/pause-rest.spec.js` (each game: Back, Continue and the count, the game's own pause, a
  reload, the three answers, another guest's fresh start, what can't be a game; a phone upright and sideways),
  `test/unit.test.js` ("tower defense: a level stopped partway": frozen at fourteen moments on five maps and
  played on beside the one that never stopped) and `test/continue.test.js`. `DinoTest` and the new parts of
  `TowersTest` only exist under `navigator.webdriver`.
- **The paused lines** (the maintainer's, 2026-12-19, in the pattern of the first four): Dino Dash "Paused with
  1,240 points", a Tower Defense Campaign "Paused on level 3 with 4,200 points" and Free Play "Paused on wave 4
  of 30 with 1,200 points" (`pausedLine` in `dino.js` and `towers.js`). The same line is the one under the game
  in the Continue row.
- **Tumbler Rumble can't be paused and kept (the maintainer, 2026-12-19).** A run is played in one go. Its
  page, engine and routes are the same as before this work, and a run the arcade hasn't heard the end of is
  cleared after a day. Its own short pause (How to play, High scores, the page hidden) works as before.
- **Back asks first in a game that can't be kept.** `ArcadeBack.setup` takes `asks: true` (`public/topbar.js`):
  while such a game is busy, Back puts up the arcade's question card (the TV's own card on a TV), the game
  waits behind it (`pause`), Keep playing carries on (`stay`; Tumbler Rumble's usual short countdown) and
  Leave goes back to the game's start with nothing kept. Keep playing has the focus, and a second Back while
  the card is up is the same as Keep playing. With no run going, Back leaves for the arcade without asking.
  Closing the page can't ask. Every other game is unchanged: Back still never asks there (2026-11-15).
  The question is the maintainer's (2026-12-19): "Leave this game? You'll lose your progress."
  (`LEAVE_QUESTION` in `public/topbar.js`), with the card's own Keep playing and Leave.
- **The question card takes every key while it's up** (`ask` in `public/topbar.js`, which Chess, Shuffle
  Scuffle, Spin & Solve, Tower Defense and the card games use too): no key reaches the game under it. Enter
  and Space press the button with the focus, the arrows and Tab move between the two, and Escape is the safe
  answer. On a TV the arrows, OK and Back stay the TV card's, and every other key stops at the card. The TV's
  highlight shows on the card's buttons even while the game under it has the arrows (`public/tv-play.css`).
  Tests: `test/browser/leave-asks.spec.js` (a phone and a laptop) and one in `tv-games.spec.js`.
- **Tower Defense dims the wave button and the towers while a level waits** behind Continue and New game
  (`body[data-state="held"]` in `public/towers.html`), and they take no presses there.
- **The 3D cabinet games** have a section of their own, above: three of the five keep a game now.
- **Known and left:** In Tower Defense the next random pick (which road a
  wave takes on a fork, which side rushes) isn't the one the level would have made without the pause, since the
  game's random numbers were never seeded. On a TV the New game question has two answers, as in the other games.
## The last three screens that didn't fit (2026-12-19)

The two screens left over from the sideways layouts, and one table in How to play.

- **Shuffle Scuffle's play screen on a phone turned sideways** (`scuffle.css`, and two wrappers in
  `scuffle.html`, `.sc-main` and `.sc-side`). The page was 547px tall on screens 334 to 390px tall, with Enter
  ending at 387. Now the round, the clock and the score, the word being spelled, the letters and the four keys
  are on the left (58% of the width, 62% under 700 wide), and the game's name, how many words there are, the
  words found, everyone's score in a room and the button that ends the round are beside them. Nothing scrolls
  at 844x390, 740x360, 844x334, 667x375 or 560x360. The letters are 54px (42px for seven letters on a 560-wide
  screen) and the keys 48px tall. The rule needs a touch screen at least 560px wide, like the sideways setups,
  so an upright phone is unchanged.
- **The two boxes that slide there** (`fitSlides` in `scuffle.js`). The words found and a room's scores each
  slide inside a box of their own, and a box holding more than it shows has to look it:
  - Its bottom edge is always 70% of the way down a row, never between two rows, and that edge fades. The page
    sets each box's height for that every time the round is drawn and when the screen changes size. The first
    version's boxes could end exactly between rows (140px was four rows of words, and the scores' 74px was two
    rows), which looked like the whole list.
  - The edge with more beyond it fades, top or bottom (`.more-t`, `.more-b`), and a box with nothing more has
    no fade.
  - In a room the words found keep two rows and the cut one when there's room for that beside one row of scores
    and its cut one, and one row and the cut one when there isn't. The scores get the rest.
  - Your own score comes first in the scores there (`order: -1` on `.me`), so it's in view without sliding. The
    rest stay sorted highest first.
  - The words found are sorted longest first, so a new short word lands below the others. The box slides to a
    word once, when it's found (`seen` remembers the round's words), by whole rows, so the bottom edge still
    cuts a row. Any other drawing puts both boxes back where a finger left them.
  - Three bugs in that script, found by playing it in a room, fixed 2026-12-19:
    - **After turning the device the boxes stayed the wrong height until the next tap.** The script fitted
      them on the window's `resize`, which comes before `topbar.js` hears the visual viewport's `resize` and
      sets `--app-h`. The column is built from `--app-h`, so the script measured the old screen (going from
      740x360 to 844x334, the column was still 272px at the window's `resize` and 246px a moment later). Now a
      `ResizeObserver` on the column, the count line and the round's button fits the boxes once they have
      their new size, and the window's `resize` waits a frame. Fitting changes only the two boxes, never
      those three, so it can't set itself off.
    - **In a room the box didn't reach a new word.** The slide is a smooth one, and the room's own update
      draws the round again a moment after every word. That drawing read the box part way there and put it
      back there. A letter tapped during the slide did the same on one device. Now the script remembers where
      a slide is going (`slide.to`, for 0.8 seconds or until a finger touches the box), and a drawing in the
      middle of it finishes it.
    - **A slid box moved back when the round was drawn again.** The script let both boxes go to their full
      height to measure them, and a box let go loses its place: the words found went from the end to 15px
      short of it, and the scores went back to the top. Now the room for the two boxes is worked out from
      the column without letting them go, and each box is put back to the pixel after its height is set.
    A new round starts both boxes at the top.
  - The game's name sat 5px onto the count line at 560 wide, because the top bar is 64px tall up to 640 wide
    and the layout counted 76px. `--bar-h` now says which, and the two parts get those 12px too.
  - The longest message over the letters (a 16-letter name found the full word first) wraps, and sits clear
    of the word being spelled at all five sizes, 560 wide included. The fullest-round test now puts it there
    and checks that nothing on the left sits on the thing under it.
- **Chess's "Your game's settings"** (after Create a game lobby) on a phone turned sideways (`chess.css`). The
  page was 590px tall, with Create lobby at 409 to 460 and Back at 468 to 519. Now How Multiplayer works is on
  the left, your name and Play as are beside it, and Back and Create lobby share the last row, ending at 316.
  A message about the last try shows under How Multiplayer works. The bug-report button waits in the top bar's
  menu there, as on the other setups.
- **Know-It-All's Ways to play table** in How to play (`.tut-stack` in `tutorial.css`, on the table in
  `trivia.js`). The names never wrap and took 237px. The card is never wider than 440px, so that left what each
  way means 157px at the most, and 68px on a 360-wide phone, a word to a line (16 lines for the last row). Each
  row is now a small block at every size, the name over what it means: 282px wide at 360, and 394px from a
  sideways phone up to a laptop. No word changed.
- **Tests** (`fit.spec.js`): Shuffle Scuffle's three sideways lines are out of `KNOWN`, and its play check now
  looks at the clock, the word, every key, the words found and the round's button. New: Shuffle Scuffle's
  fullest round at five sideways sizes (41 words, then nine players too, with the count line a line longer and
  with seven letters: nothing scrolls, 40px letters and keys, each box's edge partway down a row, your own score
  in view), the slide to a new word (once, with the top edge fading, and not on other drawings), Chess's game
  settings at every size (also with a message, and with a profile), and the Ways to play table at six sizes.
- **For new tests:** Shuffle Scuffle's setup asks the arcade about today's daily whenever it's drawn, and that
  shares a limit of 120 in ten minutes with starting a game, so a test that opens the page many times gets
  "That's a lot of taps in a short time." Open it once and put the cases through the same page.
- **Known and left:** upright, Shuffle Scuffle's page still scrolls once many words are found (834px on a
  412x640 phone with 26 words); the letters and keys stay on the screen. On a phone turned sideways the How to
  play card still scrolls on the Ways to play page, though less (67 to 123px, from 154 to 210): the picture, the
  title, the dots and the buttons take about 230px of a card that's 302 to 358px tall there, in every game.
## Small repairs: the join card after a reload, tokens, a count of the games dealt (2026-12-19)

Five small things, none of them with new wording.

- **The join card no longer comes back over a game after a reload.** A device that joined through a link
  (`page.html?join=CODE`, what a TV's QR code opens) keeps `?join=CODE` in its address. On a reload the page
  read the link before it looked for the seat it had saved, so the lobby's card ("This game already
  started...") sat over its own game until Not now, and in the lobby it offered to join a second time. The
  start-up code of Uh-Oh: Part Deux, Dare Devil, Shuffle Scuffle and Know-It-All now reads the saved seat
  first and skips the card when the link names the lobby the device is already in. A link to a different
  lobby still opens its card. Chess already worked this way, Words with Family finds a seat by profile, and
  Rambler keeps no seat across a reload (as before). Test: `test/browser/join-reload.spec.js`, all four games,
  in the lobby and in the middle of a game.
  - **When the saved seat turns out to be gone, the link gets its turn after all.** The lobby may have closed,
    or the host may have removed the player, while the device was on another page. The page finds out when
    the room answers 404 or 403 (`connect()` in each page), drops the seat, and then opens the link it
    skipped at start-up (`reopenLink`, from `S.skippedLink`): a closed lobby gets "This game isn't
    available." with the rest of that line, and an open one gets its join card, under the card that says who
    removed them. The skipped link is forgotten as soon as the room answers the seat, so a game that ends
    later in the same visit gets only the pop-up, as before, and a page with no link never does this. The
    same spec covers both cases.
- **A table's and a seat's token are compared in constant time** with `sameSecret` (the kit's compare, through
  `arcade/security.js`): `arcade/party-tables.js` (both card games), and `authenticate` in Chess, Know-It-All,
  Shuffle Scuffle and Rambler, and the device key of a Words with Family game on one device. What's accepted
  didn't change, with one exception: only text counts as a token or a seat's id in the card games, Rambler
  and Shuffle Scuffle now. Rambler and Shuffle Scuffle used to turn whatever was sent into text first, so a
  token sent as a one-item list was taken as its text (no page sends one), and an object that can't be
  turned into text got a server error (500) where a wrong token gets 403. The card games had the same 500
  for a seat's id. `test/api.test.js` and `test/scuffle.test.js` send six kinds of non-text and expect 403
  each time. `test/api.test.js` also checks a token one character off, a shortened one, one sent as a list and
  someone else's are all refused where the real one works, that no reply from a room carries every hand, and
  that a drawn card is only named to the player on turn.
- **A table counts the games it has dealt** (`deal` on the table in `arcade/party-tables.js`, kept across a
  restart and sent with every snapshot of both card games: 0 in a lobby, 1 for the first game, one more for
  each game after). `applySnap` in `public/partdeux.js` puts the device in nobody's hands when the number
  changes. Before, a device holding two players that missed the end of one game (its live updates were away)
  and next heard from the room in the middle of the following game still showed the hand of whoever was
  looking last. A table saved before this comes back with 1 if it has a game and 0 if it has none, and so does
  one whose number isn't a number (`test/restart.test.js` writes all three while the arcade is stopped). Dare Devil gets the number too
  and doesn't need it yet: its page keeps nothing from one game to the next. Tests: `test/api.test.js`
  (dealing again raises it) and `test/browser/partdeux-deal.spec.js`, which takes a device's live updates
  away, plays the game out, deals the next and brings them back.
- **Two test clean-ups.** `rambler-profile.spec.js` closes the two browsers it opens, pass or fail. Dare
  Devil's end window test looks for a button and taps it in one step in the page, like Uh-Oh's.
- **For new tests that make lobbies:** each card game lets one visitor make or join 60 tables in ten minutes,
  and every suite in `npm test` shares one server and so one count. Uh-Oh: Part Deux's is nearly used up by
  the end of the run (six more made `test/removals.test.js` fail), so the new checks use the tables
  `test/api.test.js` already makes.

## Tower Defense: the keys on two lines, and a Tesla that gets faster with each upgrade (2026-12-19)

The maintainer's answers to the last two tower lines.

- **The keys under the map** are two lines now, in the maintainer's words: how to pick and place a tower on
  the first, and cancel, upgrade, sell, the next wave, speed and pause on a line of their own. The word
  "Keyboard:" is gone from the start.
- **The Tesla's speed** is 0.9, 1 and 1.2 shots a second at levels 1, 2 and 3 (it was 0.9, 0.95 and 1). Level 2
  used to be about 5% faster, too little to show once the card rounded it, so two levels read the same. Now
  the cards read 1 shot/1.1 sec, 1 shot/sec and 1.2 shots/sec, and every "Next level:" line names the speed.
## Three browser tests that failed now and then (2026-12-19)

Each had a real cause, two of them in the games.

- **Tower Defense: the towers moved down a frame after Play.** The line over the towers (`#buildHow`) is empty
  until `renderBar()` first writes it, and that only happened on the next animation frame, which pushed the
  towers down 34px beside the map (16px on a phone). A press that was already on its way landed on the line
  and not on a tower, so a drag never started. `reset()` in `public/towers.js` now calls `renderBar()` itself.
  That was the cause of both drag tests in `towers-build.spec.js` failing on a busy machine, and a new test
  there presses Play and looks at the towers before the next frame.
- **Uh-Oh: Part Deux on one device never heard about a drawn card that fits.** `snapshot()` in
  `partdeux/engine.js` only named the drawn card to the player whose turn it is, and a one-device game asks as
  nobody. So Draw stayed up (a second press got "You already drew. Play it or pass."), Keep it never showed,
  and every matching card was lit though only the drawn one could be played. A one-device game is now told,
  as it already gets every hand. Tests: `test/unit.test.js` and `test/browser/partdeux-draw.spec.js`.
- **The end window's Uh-Oh test** (`playCards` in `end-window.spec.js`) looked for a button and tapped it in
  two steps, so it could tap a button the page had just hidden; it now does both in one step in the page. It
  also tapped a lit Gift that was the last card in a hand forever (a Gift needs another card to give away, so
  the tap only says so); it now draws, as a person would.
- **Known and left:** a Gift that is the last card in a hand is still lit when it matches the pile, and the
  line over it still says to play a lit-up card, though it can't be played. Whether it should be lit is the
  maintainer's call. (Dare Devil's end window test tapped in two steps too; it taps in one now, in the small
  repairs section at the top.)
  After a draw that fits, only the drawn card can be played, and a tap on any other card gives the line about
  not matching the color or number even when that card does match. The line is wording, so it's the
  maintainer's call too.
- **From the play-test of those fixes:**
  - On a short upright phone the map is as tall as the room left under it, and `reset()` fitted it before the
    lines under it were written, so the first Play drew the towers 14 to 17px low for one frame (the last row
    partly off the screen). `reset()` fits the map once more after writing them. The Play test runs at
    412x640, 360x640, 320x568 and 412x860 with Chrome's row of tabs too.
  - Uh-Oh: Part Deux draws no hand while the "Pass the device" card is up (`covered` in `renderGame()`). The
    card is see-through, and the last player's hand stayed under it until I'm ready was pressed (in a room on a
    shared device, the next player's hand was there early). A one-device game isn't kept by the page, so a
    reload opens the setup.
  - A drawn card that fits is last in the hand, and a big hand's row slides sideways: the row is slid until
    that card is whole inside it (the page itself isn't scrolled). Tests for both are in
    `partdeux-draw.spec.js`.
- **Three more on the same screen (Uh-Oh: Part Deux's hand-over card):**
  - The row slides to a drawn card once (`S.slidTo`). Anything new from the room draws the hand again, and
    that used to slide the row back while its holder was looking through the other cards; now the row is put
    back where it was left.
  - Nothing stays open over the hand-over card. A card's sheet can be opened while a move is on its way, and
    when that move ended the turn the sheet stayed on top. `renderGame()` now puts the sheet away and cancels
    an open color or Gift picker through its own Cancel, and the sheet and the Gift picker are emptied when
    they close (`closeSheet`, `closeGift`).
  - A new game starts with the device in nobody's hands (`applySnap` clears `S.viewer`). In a room, a device
    holding two players opened the next game on a hand with no hand-over card when the first turn went to
    whoever pressed I'm ready last.
  - Tests: `partdeux-draw.spec.js` (the sheet, and the row with a device each) and `tv-party.spec.js` (a
    device holding two players in a TV's room, through a whole game and into the next).
  - The same on the way back to the setup: Back with a card's sheet open left the sheet over the setup.
    `leave()` and the room's removed and moved events now put the sheet and the pickers away too
    (`closeOpen`), and a closed sheet keeps no card name or rule.
  - The room test steers the game so the first seat wins: that player then pressed I'm ready last and also
    gets the next game's first turn, which is the only case the fix is for.
  - Known and left: a picker open when the hand-over card comes up was not reproduced in a browser (a tap
    that opens one isn't taken while a move is on its way); the cancel is there in case. (A device that
    missed the end of a game and came back in the middle of the next kept its last viewer; the table's count
    of its games fixed that, in the small repairs section at the top.)
- **The TV's yes-or-no card highlights No at once** (`confirmOnTv` in `public/tv.js`). It used to wait a frame,
  and a press that had already moved to Yes was sent back to No. The Dare Devil TV test hit that every time
  under the browser test library 1.65, which is updated in the same change (with express-rate-limit 8.7.6).

## A profile token only counts on the device that is signed in as that person (2026-12-09)

- **The rule:** the arcade hands a profile token to the page that asks who's signed in, and that page holds the
  sign-in cookie. The token names that sign-in. A token that arrives without the cookie of its own sign-in is
  taken off the request before any game looks at it, so the request is a guest's, or is turned away where a
  profile is needed. Nothing is written under a profile by such a request.
- **Where:** `arcade/token-device.js` (`strip(req)`), run on everything under `/api` right after the body is read
  (`server.js`), and once more in the feedback route, which reads its own bigger body (`arcade/comm.js`). It
  takes the token off the `X-Profile-Token` header and off the body wherever it sits, by the token's own shape,
  so a route added later is covered without doing anything. A seat's token in a room has a different shape and
  is never touched. `arcade/arksid.js` says which sign-in a request's cookie belongs to.
- **What stays the same:** an arcade without the sign-in service (nothing is registered, nothing is taken, and
  the test suite's pretend profiles work as before), a person signed in on two devices (each device has its own
  token), a TV, two tabs, and signing out and in again. Nobody is signed out by this.
- **One answer to "is this a token":** `parse()` in `arcade/token-device.js` (three parts, a sign-in's key in
  the middle). `profiles.verify()` reads a token with it too, so whatever `verify()` could accept, the check
  recognizes.
- **The sign-in cookie's 15 days start again while it's in use** (`renewCookie` in `arcade/arksid.js`): every
  time a page asks who's signed in, and at most once a day when a request carries this device's own token
  (one that verifies, for a sign-in that hasn't ended). A
  sign-in lasts 15 days since it was last used, and before this the cookie ran out 15 days after signing in
  whatever happened; a page left open across that day would have had its token stop counting until a reload.
  How long the sign-in itself lasts is still the sign-in service's answer.
- **An adult's pass on a kid's device** (`server.js`): a pass sent in a field called `pin` is known by what it
  looks like, not by the address it was sent to, so the answer is the same with a slash after the address or
  capitals in it.
- **Tests:** `test/unit.test.js` ("a profile token only counts on its own device", with made-up requests) and
  `test/token-device.test.js`, which gets a sign-in service and an arcade of its own (so limits the other
  suites used up don't matter) and sends real requests: every game's lobby, joining, scores, paused games, the
  Continue row, the trophy page, the profile's own settings and feedback (both where the sign-in service keeps
  it and where the arcade does), each tried with the token on its own device, with no cookie, beside someone
  else's cookie, on the same person's other device and on a signed-out device. It also checks the cookie's
  renewal and the adult pass on a kid's device under eight spellings of the address.
- **For new tests:** a suite that signs in through the pretend sign-in service has to send a token together with
  the cookies it came with, the way a browser does. `test/token-cookie.js` does that for the suites that make
  bare fetches.
## Asking the admin for a ban (2026-12-08)

The second half of the maintainer's preview, built on the removals below.

- **Who can ask, and when:** the second time in a day (the server's own day) that the same host removes the same
  player, and only a host signed in as an adult (`hostKind` is `adult`). A guest who hosts gets the "again" card
  with no question. `POST /api/removals` with `ban: true` checks both itself; `POST /api/removals/before` tells the
  card what to show ("You removed Sam 20 minutes ago for swearing.").
- **The wait:** a row in `lobby_bans` (`waiting`). Every lobby's create and join call `removals.enter(req, res)`
  themselves (Rambler, Chess, Know-It-All, Uh-Oh: Part Deux, Dare Devil, Shuffle Scuffle, Words with Family), which
  answers 403 with the line the player reads. It's a call inside each handler, not a match on the address, because
  the arcade answers `/api/Chess/rooms/` the same as `/api/chess/rooms`. Games on one device and games played alone
  never call it. The pages ask first (`ArcadeRemoval.mayEnter()`), so the player gets a card with OK, not a red line.
- **Who a ban keeps out, said plainly:**
  - A ban made for a **profile** keeps that profile out on every device, and nobody signed in as someone else.
  - **Guests on a banned person's device (2026-12-26).** For an hour after a banned person was last signed in on a device,
    a guest there has to sign in to join or create a lobby ("Guests can't join or create lobbies on this device for 42 more
    minutes. Sign in to use one now, or play on your own."). The line names nobody and no ban, because the guest can be
    someone else. It ends sooner when the ban does, or when anyone else signs in there. Trying again doesn't start the hour
    over. Other devices in the house aren't touched
    (`sawHere` and `guestsWait` in `arcade/removals.js`, table `lobby_ban_devices`, and the sign-out in `arcade/arksid.js`).
    Someone else with no account who uses the device within that hour has to wait it out or sign in.
  - A ban made for a **guest** keeps that device out.
  - **An admin is never kept out,** and a ban can't be asked for about an admin's profile.
- **One ask a day about one player** (the maintainer, 2026-12-08): once any host has asked about a player
  today, nobody asks again that day, whatever the admin answered and whether it's still waiting or lapsed
  (`askedToday`). Other hosts can still remove that player. The card says "You already asked the admin about
  Sam today." or "Another host already asked the admin about Sam today." where the question was. A player who is already
  waiting or banned gets no second ban on top: the removal is recorded and the host is told which.
- **One request per player on the admin's page:** a new ask about a player whose 24-hour wait ended takes that
  same row up again (new host, new removal, the wait starts over), so there are never two waiting for one person.
- **A ban stands by itself:** the row keeps the host, the lobby, the reason and what was typed for Other, and a
  removal that a waiting or running ban points at is never swept at 90 days. A ban is kept 90 days from the
  admin's answer, and one that's still running is never swept. A request the admin never answers goes 90 days after its
  24-hour wait ended, with its removal and screenshot.
- **The cleanout and bans:** deleting a removal never ends a ban or a request. The ban row carries its host,
  lobby and reason, so a request whose removal was deleted still waits under Bans waiting for your review with
  who, where and why, and without the note, chat log and screenshots. The Delete all removals card says "Bans
  and requests remain while waiting for your review.", and a single removal's card says "The ban request that came with
  it remains active." when it has one.
- **The card agrees with the arcade:** `POST /api/removals/before` refuses a kid's host seat the way the removal
  does, and only offers a ban the removal would take.
- **The wait ends by itself after 24 hours** (the maintainer, 2026-12-08; `WAIT_MS`): the player can join lobbies
  again and gets "You can join lobbies again.", and the request stays under Bans waiting for your review with a
  line saying so. A ban given later starts at that moment and the player is told. A "Don't ban" that comes after
  the player was already told they can join again shows them nothing more; one that comes before they looked
  shows the admin's answer only.
- **The admin's answer** (`/api/removals/admin/bans`, `.../decide`, `.../end`, all `requireAdmin`): Ban with a
  length (`5m`, `1h`, `today`, `1w`, `open`), counted from the answer, or Don't ban. "The rest of today" ends at
  the server's next midnight. Only one ban is waiting or running for a player at a time.
- **What the player is told** (`ArcadeRemoval.news()`): the card when it happens, the admin's answer, and "You
  can join lobbies again." once a ban is over, each once (`told` on the ban), on any device for a profile.
- **A ban follows the profile, and a guest's follows the device.**
- **The admin page** (`public/admin-removals.js`): Bans waiting for your review (only while something waits),
  Active bans, and the log, which now has the admin's answers as lines of their own.
- **The notification:** `removals.setNotifier` in `server.js` tells every profile whose account is an admin,
  through `push.tell` with no kind, so it goes to their devices. It opens `/admin.html#bans`.
- **Tests:** `test/removals.test.js` (who can ask, every lobby kind refused, only the admin answers, the answer and
  the end told once, every length), `test/ban-times-check.js` (the words for how long is left, run by
  `unit.test.js`), `test/browser/ban-request.spec.js` (the whole path in three browsers).
- **Ending a ban early** is a line in the admin's log ("You ended Sam's ban early.") and on the host's list.
- **How long is left, in words:** minutes up to an hour, then "until 5:00 PM" for later the same day, "until
  midnight", "until tomorrow", or the date (`left` and `endsWords`, on the server's clock).
- **Lobbies they're already in (2026-12-26):** when a ban is asked for, and when the admin gives one, the player is taken out
  of every other lobby they're sitting in, in every game (`clearOut`). Each game says who is waiting where with
  `removals.waiting(game, seats)`, and what happens is what happens when that player leaves by themselves: the next player
  becomes the host, or the lobby closes in the games where the host leaving closes it. Their page shows the card about the
  removal, or the line about their ban (`ArcadeRemoval.out()`). A game that's being played is left alone for the others'
  sake, and they're out before the next one in that room starts (`tidy`, called by each game's start). A new game with
  lobbies needs both, and the device's key with the host's seat. An admin is never taken out.
- **Tests for both:** `test/bans.test.js`, and `test/browser/ban-request.spec.js`, which also follows the admin's
  notification from the host's ask to the list in the menu, the admin page and the answer.
- A ban with no end read to the host says "until the admin ends it".
- **New lines the maintainer hasn't seen:** "a moment ago", "1 hour ago" (how long ago), "until you end it" (the
  log, for a ban with no end), "Nobody is banned right now.", the waiting card's line for a reason with no "for"
  ("Dest removed Sam 2 times today. Away or not playing."), and the refusals only a made-up request can get.

## Removing a player, with a reason (2026-12-08)

From the maintainer's second preview, with every line approved. Remove Player used to take someone out at once; now
the host says why, and the removal is written down.

- **`arcade/removals.js`** holds the rules for every game with Remove Player (Chess, Know-It-All, Uh-Oh: Part Deux,
  Dare Devil, Spin & Solve, and since 2026-12-25 Rambler and Shuffle Scuffle). Each game registers its own `remove(code, playerId, token, seat, made)`, and `POST /api/removals` is
  the only way in: the games' own `/rooms/:code/remove` routes are gone, so a removal can't skip the reason.
- **The card** (`public/removal.js`, `ArcadeRemoval.ask`): a reason (eleven, as a list), What happened? when the
  reason is Other, a note for the admin, an optional screenshot (shrunk in the page, checked like a feedback
  screenshot on the server). The three red lines are the same on the page and the server.
- **Who can:** a kid's or a teen's device can't (`adultJoin.kid`); the page hides the button (`html.no-remove`)
  and the server refuses. Adults and guests can.
- **The record** (table `removals`): host, player, game, lobby, time, reason, note, the screenshot and the
  lobby's whole chat (`roomChat.log`), ending with "Dest removed Sam for swearing." Away or not playing reads
  "because they were away or not playing" ("because you were ..." to the player) and Making room for someone
  reads "to make room for someone" (the maintainer's words); Other ends the sentence at the name.
- **Who someone is:** their profile, and their device. A device gets a random key in a cookie the page can't
  read (`arcade_seat`, set the first time it makes or joins a lobby), kept with its seat (`dev`), because a guest
  has nothing else. The removed player (by profile on any device, or by device for a guest), the host who made it
  and the admin can open a removal's chat log and screenshot; nobody else can.
- **The removed player's card** comes from `ArcadeRemoval.news()` (what they haven't been shown yet), called when
  the lobby tells the page it was removed and when a page with `removal.js` loads.
- **The lists:** the admin page's "Removed and banned players" (`public/admin-removals.js`, top of the Arcade tab)
  and the host's "Players you removed" (in the card that opens from their name).
- **Kept for 90 days** (`KEEP_MS`).
- **Screenshots** (the maintainer's answers, 2026-12-08): up to five with one removal. The first goes in with
  📷 Add a screenshot, the rest with the + beside the last one, and each has its own ✕. The page makes any photo
  or screen capture small enough by itself (`shrink`), so size is never the person's problem; the arcade takes
  2 MB each. A guest who hosts adds 15 a day, a signed-in adult host 50.
  **One function, `pictureWho`, says which of the two a removal is and every identity it counts under** (the
  profile of the host's seat or of the request, the device, the address), and that one answer both checks the
  limit and labels the saved row. A host is the adult kind only when the request is signed in as an adult and a
  profile is known; anything else is the guest kind. A saved row counts under every identity it carries, so an
  adult's screenshots at an address count toward that address's guests too. `test/picture-limit-check.js` runs
  all 36 ways a removal can arrive. They're kept in a table of their own, `removal_pictures`, that no list reads: a list
  carries each removal's screenshot ids (`shots`), and `GET /api/removals/:id/picture/:shot` hands one over.
  A removal from when there was one screenshot is moved to the table at startup (`moveOldPictures`).
- **Signed in is who you are here:** on a device signed in through the sign-in service, removals use that
  account's profile and don't look at a profile token sent beside it (`who`, `signedIn`), for the limit, whose
  removal it is, the host's list and reading a record. Not signed in, the token says who.
- **The admin page's "full" line** shows from the moment a removal's screenshots were dropped for lack of room
  until the store is smaller than it was then (`removals_pictures_dropped`).
- **Seeing them:** "See the screenshot", or "See the screenshots" for more than one, opens them one under the
  other, each made to fit the screen, with Close in reach (`openPictures`).
- **The store is 200 MB.** Past that a removal goes in without its screenshots, the admin page says so in the
  maintainer's words, and every admin with notifications on is told once each time it fills
  (`removals_pictures_full` in settings; `removals.setNotifier` in `server.js`).
- **The admin's cleanout** (`public/admin-cleanout.js`, all `requireAdmin`): Delete this screenshot (under each
  one in the admin's viewer; the removal stays), Delete this removal (with its screenshots and chat log),
  Delete all screenshots (the removals stay) and Delete all removals. Each asks first on a card that says what
  goes and that it can't be undone, with Cancel in focus. Above them, "Screenshots: 42 MB of 200 MB". A removal
  that's gone leaves the host's list, and the player's chat log and screenshots answer "This removal no
  longer exists."
- **From the security review:** the device key is signed with the arcade's own secret (`signDev`), and a lobby's
  create and join hand it out themselves (`removals.seat(req, res)`), not a path match. A lobby made on a kid's
  or a teen's device remembers that on its host seat (`kid`), so the seat's token sent from another device
  still can't remove. A record made for a profile is only the profile's: someone signed out on the same device
  can't open it.
- **From the second review and the play-test:** a guest's screenshots are counted by address too (`host_fp`, a
  fingerprint the way the rate limits count a visitor), since a device's key is new whenever its cookie isn't
  sent. A wrong admin password sent to a removal's chat log or screenshot counts toward the admin page's pause
  (`adminSession.wrongHeader`). Every seat remembers whether it's a kid's or a teen's (`kid`, set at join in
  Chess and Know-It-All too), so a lobby passed on to one when its host leaves can't remove.
- **The cards** end at `--app-h`, not the bottom of the page, so Chrome's row of tabs never covers a button. A
  card's last part (`.arm-foot`: the red line and the buttons) stays at its bottom while the rest scrolls under
  a fade; on a sideways phone the reasons sit in two columns. A second tap on Remove Player while a card is
  open does nothing. The reasons are one Tab stop and the arrows move through them. The chat log opens at its
  last line. Mute and Remove Player in the lobby lists are 36px tall.
- **`removal.js` is on every page with the profile card,** so Players you removed is in the card everywhere.
- **Tests:** `test/removals.test.js` (every rule, in all four games), a kid host in `tv-party-arksid.test.js`,
  and `test/browser/remove-player.spec.js`.
- **New lines the maintainer hasn't seen:** how each reason reads in a sentence ("for being rude", "for cheating"
  and so on), the list lines for the reasons with no "for" ("Away or not playing.", 'Other: "..."'), "You haven't
  removed anyone.", "Nobody has been removed from a lobby.", and the refusals only a made-up request can get.

## Tower Defense: eight more towers, and upgrades that say what they give (2026-12-08)

- **Twelve towers.** Sniper, Poison, Flame, Rocket, Gold Mine, Rally Flag, Net and Laser join the first four,
  whose numbers didn't change (a unit test holds them). Each new one's rule is in `towers-engine.js` beside its
  numbers:
  - **Sniper:** one hit on the monster with the most health in reach.
  - **Poison:** a dart, then damage every second for a few seconds, armor or not, wherever the monster goes
    (under a bridge and in a tunnel too). It picks a monster that isn't poisoned yet. Poison from several towers
    doesn't add up on one monster, so Poison alone can't stop an ogre.
  - **Flame** and **Laser** have no shots: they hurt every frame. Armor takes a share of each second from them
    (never more than three quarters) instead of a bite out of each hit.
  - **Rocket:** like the Cannon from far away, with nothing hit inside two squares (a red ring on the map),
    by its aim or by its blast.
  - **Gold Mine:** pays once for each wave: when it's cleared, or at the call when the next wave is called
    while monsters are still on the road (`payMines`). What it paid floats over the mine for a couple of
    seconds, drawn over the wave's banner and moved above it when it would sit on it. It's priced to earn its cost back in about seven waves, and a
    game that opens with mines does worse against the same waves, so they don't snowball.
  - **Rally Flag:** each tower takes the best flag it stands near and no more. It speeds up the Flame and the
    Laser too. It gives nothing to another flag or a Gold Mine.
  - **Net:** a flying monster it pulls down stays down, walks at 0.6 of its speed, and goes under a bridge like
    the rest. One pulled down while it's over a bridge lands on the bridge and stays in reach until it's off it. Towers that can't hit flying monsters lose to them without a Net (a unit test plays it).
- **Balance** was checked with a bot that plays each mix on nine maps against tougher and tougher monsters.
  The first four alone hold to about 1.7 times the health; a mix with one of the new towers holds to between
  1.5 and 1.8 times.
- **The card's wording is Dest's (2026-12-08):** a tower slower than one shot a second says "1 shot/3.6 sec"
  (the Cannon too), the Net "1 net every 2 sec", the Laser "Damage 12-50/sec", the Rocket "Can't hit within 2
  squares of tower", and Poison "Damage: PHY- 2, DOT- 10/sec for 5 sec" (PHY is physical damage and DOT is
  damage over time; How to play's "More towers" page says so, the card doesn't). The keyboard's line starts
  "Use 1-9, 0, Q and W to pick a tower, or select the location and the tower you want to place."
- **The card.** "Reach" where it said Range and "shots/sec" where it said "/sec". Under the numbers, a green
  line "Next level: ..." lists only the numbers that change (`statBits` in `towers.js` makes both lines, so
  they can't disagree). Nothing is said at the top level. While the card is open, a white dashed ring shows the
  reach after the upgrade. The Gold Mine, the Rally Flag and the Net leave "Monsters defeated" out.
- **Twelve buttons on every screen.** Upright phone: six across, two rows, picture over name over price. An
  upright tablet: all twelve in one row. Beside the map (a computer, a tablet turned sideways): four across,
  three rows, and the keyboard's line moved under the map to make the room. A phone turned sideways: four
  across, three rows. On a phone turned sideways and on the TV, a picked tower's card takes the towers' place
  until it's put away, as it already covers them on an upright phone.
- **Upright phones keep 22-pixel squares.** The gold, lives, wave and score stand in a column beside the map on
  every upright phone up to 960 tall now (it was only the short ones), because two rows of towers take the height
  that row used. On a short phone (700 tall or less) the towers and the lines around them are smaller too.
  `fit.spec.js` holds the 22 pixels, and now expects the card in the towers' place on a phone turned sideways.
- **Keys:** 1 to 9, then 0, Q and W, in the row's order (- and = were already the speed).
- **How to play** has a "More towers" page that uses each new tower's own line. Every step now opens at the
  top of the card (`tutorial.js`); a long one on a short screen used to open scrolled down.
- **A tower picked from the row says what it does** (its own line, word for word) on a strip over one end of
  the map, `#towerSay`. It takes the end where it covers less of the road, counting the squares by a way in
  most of all (`sayEnd`), so monsters walking in are never under it; that is usually the castle's end. Taps go
  through it. With a mouse, a drag or the TV's cursor it also steps away from the square being looked at. It's
  three lines at the most on a 360-wide phone. A tower you can't pay for yet says it for six seconds. A finger has no hover to read the tip from.
- **A Rally Flag's help shows.** A helped tower flies a small red pennant at its corner all the time
  (`t.boost`, worked out when a tower is built, upgraded or sold as well as every step). A picked flag puts a
  red ring on each tower it helps, and a picked tower puts one on each flag helping it.
- **The pop-up message shows over the map** in this game (`toast` in `towers.js` places the arcade's own
  pop-up at 62% of the map's height, under the wave's banner), with taps going through it. At the bottom of the
  screen it sat on the second row of towers and took their taps.
- **Round three, from the second play-test.** On the TV the page no longer slides the gold, lives, wave and
  score under the top bar when the highlight goes to the second row of towers (a scroll listener in
  `towers.js` puts them back just under the bar). Where a picked tower's card takes the towers' place (a phone
  turned sideways, a computer window 700 tall or less), the card doesn't open by itself after a build, as on an
  upright phone. The short upright phone's card has the count beside the name and Upgrade and Sell side by side
  with a 14-pixel gap. A sideways phone up to 400 tall uses the smaller rows. A computer window 700 tall or
  less has a shorter map, so the keyboard's line fits under it. Gold Mines side by side stack their numbers. A
  picked flag's rings are dotted pink, unlike the Rocket's red ring.
- **Round two, from the play-test (2026-12-08).** A phone turned sideways keeps all twelve towers on the screen
  under a two-line next-wave list (the short how-to line there, and smaller rows at 370 tall or less). A short
  computer window (700 tall or less) puts a picked tower's card in the towers' place, and a taller one (up to
  800) lets the next wave's list step aside while a card is open. On an upright phone 700 tall or less and on
  an upright tablet, the card puts Upgrade and Sell beside the name so it ends under the wave button. Upgrade
  and Sell are 44 tall wherever a layout doesn't say otherwise. The stat phrases are in `STAT_WORDS` in
  `towers.js`, one line each.
- **Tests:** each tower's rule in `test/unit.test.js` ("the eight newer towers"), and the twelve buttons, the
  card's two lines and the keys in `towers-build.spec.js`. `TowersTest` gained `game`, `build` and `pick`.

## Space Sharks, a new game (2026-12-07)

(The tow beam, the two ships and the swim-by named below are gone since 2026-12-26; the section at the top has what took
their places.)

The maintainer asked for a space shooter with no last stage and a leaderboard, and picked the name. It's our own
game: the sharks, the formations, the paths, the music and the look are made here.

- **The rules** are in `public/sharks-engine.js` (its comment at the top tells the whole game): sharks swim in on
  curves a squad at a time, settle into one of six formations, then dive at the ship and shoot. Reef sharks, tiger
  sharks, and hammerheads that take two hits. A hammerhead's tow beam carries a ship off; shooting that hammerhead
  brings it back to fly beside the one you have (two ships, double the shots, and a hit costs one of them). Every
  fifth stage is a swim-by: 36 sharks, nothing can hurt the ship, and when it's over each one hit pays 100, or
  7,500 for all 36. An extra ship at 10,000 and every 20,000 after (the maintainer, 2026-12-21; it was 20,000 and 40,000), nine at most. A shark is worth double when
  it's shot on the move (40 and 80, 60 and 120, 150 and 300). The numbers are the game's own.
- **No last stage:** `tune(stage)` sets the speeds, how often they dive and how much they shoot, and levels off at
  stage 30, so stage 300 is stage 30 with a bigger number.
- **Everything random comes from a seed kept in the game,** so the tests replay a game exactly. One step is never
  longer than a tenth of a second and is taken in pieces of 1/80 of a second, so a shot can't pass through a shark.
- **The page** (`public/sharks.js`, `sharks.html`) is built like Brick Breaker's on GameShell: one Classic
  leaderboard, kept in the shared high-score table (`/api/scores/sharks`, up to 99,999,999 since 2026-12-26), the end window with
  "Cleared 6 stages and took out 212 sharks. 41% of your shots hit.", How to play in four pages, and music of its own (`sharks` in `blip.js`).
- **Controls:** a finger or the mouse moves the ship and it shoots while you touch or hold; arrows and Space on a
  keyboard. **On a TV the ship shoots by itself,** because a remote can't hold an arrow and OK at once; a
  controller's stick moves and Start pauses.
- **Listed everywhere a game is listed** (the home card and QR picker, `arcade/home-games.js`, the Comm Center's
  list, `arcade/switches.js`, `arcade/scores.js`, the trophy page, feedback, the dust sign, the admin's lists).
- **Tests:** `test/unit.test.js` ("space sharks": the formations, a whole stage, the beam and the rescue, two
  ships, a swim-by, the last ship, stage 298 into the 300s), `end-window.spec.js` (a played game ends in the window
  and saves), `tv-games.spec.js` (the remote and a controller) and `fit.spec.js`. `window.SharksTest` only exists
  when `navigator.webdriver` is true.
- **From the play-test:** a finger steers from anywhere on the game, the score row or the empty page around
  them, and only the first finger counts; the game pauses when the top bar's menu or High scores opens; on a
  small screen the banners and the sharks' teeth are drawn bigger; the beam's warning is brighter and lasts 0.9
  seconds; sharks have one shot each until stage 5 and don't shoot on the way in until stage 4; nobody dives for
  a moment after a new ship comes out.
- **Known and left:** there's one leaderboard and no choice of difficulty.

## A paused game: Back keeps the game you were in (2026-12-07, Space Sharks first)

The maintainer's rule: Back, even by accident, pauses the game you're in and keeps it, picking it up counts
3, 2, 1 first, and starting a new game warns that the paused one is erased. A paused game isn't a saved game:
it's the one game you were in the middle of, frozen at that moment, and the frozen copy goes the moment the game
moves again, so the same moment can't be played twice. One per person per game. Games between people are a
different thing and aren't part of this.

- **The engine freezes and thaws** (`freeze(g)` and `thaw(data)` in `public/sharks-engine.js`): the whole game as
  plain data, about 10,000 characters. A shark's path is kept as the few points it curves through and drawn
  again, and the random generator carries on from where it was, so a thawed game plays on exactly as the one
  that never stopped (a unit test plays both side by side). `thaw` checks every field and answers null for
  anything that isn't a game this version froze, since it reads from storage.
- **`public/paused.js`** (`ArcadePaused.owner`, `keep`, `find`, `take`, `clear`, `askNew`): the copy on the
  device, kept under whoever was playing (`paused.<game>.p<profile id>`, or `paused.<game>.g:<name>` for a
  guest), so someone else on the same device isn't handed it. Someone signed in also has it kept with their
  profile, so it can be picked up on another device. A guest's stays on the device. Its requests go one after
  another, so a keep and the take right after it arrive in that order.
- **A paused game is handed out once.** Each frozen copy gets a stamp. Picking the game up (`take`) names the
  stamp: the first to ask has it, and a second tab or another device gets "This game was picked up somewhere
  else." and a fresh start screen. The server remembers the last stamp that went (`gone`), so a device still
  holding that copy drops it and can't hand it back in. A copy frozen with no connection is still that device's
  to play, and when both the device and the arcade hold one, the newer is the game.
- **`arcade/paused.js`** (`/api/paused/:game`, table `paused_games`): GET, PUT and DELETE (`?stamp=` for a
  pickup) for the person asking, known only from their profile token. The server keeps the frozen game as handed
  over (48,000 bytes at most) and never reads into it; the page's `thaw` is what checks it. `GAMES` in that file
  lists the games that can be paused this way. A paused game is in its owner's Continue row on the home page
  ("Paused on stage 6 with 41,200 points"), and ending it there takes it away.
- **The game belongs to whoever started it** (`mine` in `public/sharks.js`): its kept copy goes under that
  person even if someone else is picked meanwhile, and a paused game waiting on the start screen steps aside
  when the person changes (`ArcadeProfile.onChange`).
- **The page** (`public/sharks.js`): the game is frozen and kept every time it stops partway (P or the pause
  button, the top bar's menu or High scores opening, Back, the page being hidden or closed, a reload), and the
  kept copy is cleared when it's picked up, when a new game takes its place, and when the game ends. Back from
  a game goes to the start screen, which shows the paused game behind "Paused on stage 6 with 41,200 points."
  with **Continue** and **New game**; Back from there leaves for the arcade. New game asks first (`askNew`):
  Continue paused game, Start a new game anyway, or Cancel. Picking a game up, from the start screen or from any
  pause, counts 3, 2, 1 in a ring at the top of the game before anything moves (`counting`). Your own ship can be
  moved during the count, so you can get it where you want it. With a keyboard, Space, Enter and P continue
  from the start screen. The Paused line says "Click or press P to keep going." with a mouse and "Tap to keep
  going." on a touch screen.
- **A phone turned sideways** (landscape, at least 560px wide and under 500px tall, a touch screen) pauses the game and covers the page
  with "Turn your device upright to play."; upright again, it counts down and carries on. The maintainer chose
  that over the narrow strip. `fit.spec.js` skips Space Sharks' sideways sizes for that reason.
- **How to play doesn't open by itself** here either (the section below covers every game).
- **Tests:** `unit.test.js` (frozen at six different moments and played on beside the original; things that
  aren't a game thaw to nothing), `continue.test.js` ("paused games": only the owner, the Continue row, the size
  limit), `test/browser/sharks-pause.spec.js` (Back, a reload, the countdown, the three answers, a signed-in
  person's copy, a phone turned sideways).
- **`thaw` only takes numbers a real game could hold** (positions near the field, a score and a stage with a
  ceiling, the next extra ship ahead of the score), because what it reads sets how long loops run and how far
  paths reach, and a shark's kind is looked up with `Object.hasOwn`.
- **Known and left:** on a TV the New game question has two answers (Start a new game anyway, Cancel), because
  the TV's card has two buttons, and the TV's big button still reads Play while a paused game waits (it
  continues it). The phone's or the remote's Back while the New game card is up leaves the page (the game is
  kept). A paused game kept with a profile has no end date.
  The arcade remembers only the last copy that went, so a device holding an older unsent copy can hand it in
  again. A guest's copy stays in the device's storage under that guest's name until it's picked up, or for 30 days
  (the maintainer, 2026-12-07): `find()` clears every guest's older copy, for every game.
  A guest's paused game isn't in the Continue row (the row is for profiles); it shows when the game is opened. A
  game paused on a TV belongs to the TV. Snake, Block Drop and Brick Breaker pause this way too (the next section); each other
  action game needs its own freeze and thaw.
- **The menu while a paused game waits (2026-12-26):** its pause item says Keep going (Keep running in Dino Dash) on the start
  screen too, and carries the game on. A game's `hold()` turns the pause button into ▶, which is what the menu reads.
- **Block Drop's 3, 2, 1 (2026-12-26)** sits beside the well, under HOLD, because a new piece starts at the top of the well
  where the ring used to be. `ArcadePaused.count(stage, done, at)` takes a place of its own for a game that needs one.
  Tests for both: `test/browser/pause-menu.spec.js`.

## Snake, Block Drop and Brick Breaker keep a paused game too (2026-12-07)

The maintainer's order for what pauses next. Each works like Space Sharks: Back, a reload, the page closing or
the game's own pause freezes the game and keeps it, it waits on the start screen behind Continue and New game,
picking it up counts 3, 2, 1, and New game asks first. Back no longer asks whether to leave in these three.

- **Three helpers in `public/paused.js`** do what Space Sharks' page does by hand: `keeper(game, page)` (whose
  game it is, which kept copy is its own, picking it up once, the New game question, stepping aside when
  someone else is picked), `buttons(msg, …)` (Continue and New game inside the start message) and
  `count(stage, done)` (the 3, 2, 1 ring at the top of the game, a small element over the stage, so it works
  on any game). Their looks are in `game-shell.css`. Space Sharks still uses its own copy of this.
- **Each engine has `freeze(g)` and `thaw(data)`**, and `thaw` answers null for anything that isn't a game it
  could have been in the middle of. Snake checks the points against the apples and stars eaten and the
  snake's length against what it ate; Block Drop that the piece fits, no row is full and the level matches
  the rows cleared; Brick Breaker keeps one character a brick (hits left) and takes only balls that are moving.
- **Snake and Block Drop:** a paused game comes back in the mode (and speed) it was played in, and the mode
  buttons hide while it waits. Nothing moves during the count; in Snake a turn made meanwhile is remembered.
- **Brick Breaker:** a game counts as started from the first launch. A ball in the air waits for the count
  (the paddle can be moved meanwhile); a ball still on the paddle waits for the launch as always, with no
  count. Pausing while a level's "cleared" message is up goes to the next level first.
- `GAMES` in `arcade/paused.js` lists all four, so each is in its owner's Continue row.
- **Tests:** `unit.test.js` (each engine: a thawed game plays on the same as the one that never stopped, and
  what isn't a game thaws to nothing), `continue.test.js`, and `test/browser/pause-games.spec.js` (the same
  two tests for each game). `SnakeTest`, `BlocksTest` and `BricksTest` only exist under `navigator.webdriver`.
- **Known and left:** the paused lines ("Paused with 12 apples and 240 points", "Paused on level 3 with 4,200
  points", "Paused with 1:12 left and 4,200 points") are new wording. Dino Dash and Tower Defense
  keep a game since 2026-12-19, and so do three of the 3D cabinet games (the sections at the top). Tumbler
  Rumble, Bucket Drop and the Racer can't be kept.

## How to play opens when it's asked for (2026-12-07)

The maintainer: now that the top bar's menu holds How to play, it shouldn't open by itself in any game.

- `Tutorial.create()` in `public/tutorial.js` no longer has `autoOpen()`, and the 22 games that called it on a
  first visit don't. The "seen" marks it kept on the device (`tutorial.<game>.seen`) aren't read or written anymore.
- How to play is behind the ? in the top bar on a tablet or a computer, How to play in the ☰ menu on a phone, and
  the game's own ? on a TV. The home page's hold menu still opens it with `?go=help`.
- **Tests:** `test/browser/how-to-play.spec.js` opens nine games for the first time: nothing pops up, asking for
  it opens it, and it stays away after a reload.

## Live updates: a few connections per seat (2026-12-05)

Every game with rooms shares `arcade/live-cap.js`:

- **One seat keeps four live connections** (`capStreams`, called in each game's `subscribe`): a fifth closes the
  oldest. Chess, Know-It-All, Rambler, Shuffle Scuffle and the card games all had no limit, so one seat could hold
  any number open, each sent every change.
- **Opening a stream has a limit** (300 a minute from one visitor, on every `/rooms/:code/events`). A page that
  lost its connection tries again every two seconds, so several tabs doing that still fit.
- **Chess keeps a short hash of its host's address in place of the address** (`fingerprint`), counted the way the rate
  limiter counts a visitor, so a whole IPv6 network shares the ten-games share. A room saved from before is
  switched over when the arcade starts.
- **Known and left:** a connection the limit closed isn't told why, so a fifth tab on one seat and the first take
  turns reconnecting. A line for that tab is new wording.
- **Tests:** `test/chess.test.js` (six streams on one seat, and the fingerprint). Only Chess is tested; the other
  games call the same function.

## Tower Defense's leftovers from the play-tests (2026-12-05)

The maintainer picked all four from a list.

- **2026-12-26: each person's saved Campaign is their own.** A device kept one save per campaign, so a second person's Play
  replaced the first person's without a word. Now it's kept under who's playing (`towers.campaign:<who>`, and
  `towers.campaign2:` and `3:`), so nobody has to be asked about someone else's. A save from before is still offered to its
  owner and moves over the next time it's written. Someone who takes over in the middle of a Campaign has it kept for them
  too, unless they have one of their own saved (`run.keepers`).
- **2026-12-26: at 320x568 and 568x320 all six levels are in sight above Continue and Start over.** The rows sit closer
  together there, in two columns on the sideways one, and nothing on the setup was left out.

- **On a TV, the setup's highlight starts on Continue** when a Campaign is saved (`start` in `TvPlay.setup`; Continue
  is marked `data-tv-start` in the markup too, ahead of Play, because `tv.js` gives the highlight to the first
  marked button that's showing), since
  Continue is the bright button. Without one it starts on Play, as before.
- **Start over asks first:** with a saved Campaign, the Play button reads Start over, and a tap asks before the
  save is erased (`ArcadeBack.ask`, Start over or Keep it). On a TV it's the TV's own card.
- **A tap on a tunnel's roof** says "You can't build on a tunnel." (the maintainer's pick), not that it's the road.
- **The arcade's question card** (`ArcadeBack.ask` in `topbar.js`) ignores the second click of a double click on
  its yes button: at some window heights the card's Start over sat exactly where the page's Start over was.
- **The trophy page's Tower Defense card** shows the three campaigns and then the maps six at a time, under the
  same three group buttons as Free Play (`GROUPED` in `public/trophies.js`; any game with many leaderboards can
  be added there). It opens on the group with the leaderboard you're highest on. The card is about half as tall on a phone.
- **Tests:** the Start over question in `towers-build.spec.js`, and the card's groups in `trophies.spec.js`.

## Tower Defense: drag a tower onto the map (2026-12-03)

- Press a tower in the bar and move: it follows the pointer, the squares you can build on light up, and the square
  it's over shows the tower and its reach (red where you can't build). Let go on a lit square to build; anywhere else
  puts it back. A plain tap still picks the tower, and the keyboard and the TV remote are unchanged (`towers.js`,
  "dragging a tower from the bar onto the map").
- On a touch screen the tower lands 44px above the finger (`LIFT`), so the finger doesn't hide the square. Within 84px
  of the bottom of the screen the lift shrinks (`EDGE`), so a sideways phone's last row doesn't need a finger on the
  screen's edge.
- One drag at a time, with one way out (`killDrag`): Esc, a right-click, the game ending, a new level and Back all end
  it, and the release after that builds and picks nothing. A second finger on the bar or the map does nothing during a
  drag. A tap that slides (10px with a mouse, 16px with a finger) without leaving the bar is still a tap, and keeps
  the square that was picked. The tower's picture stays with the pointer over a red square, and the level's banner
  clears when a drag starts.
- A tower you can't pay for isn't dragged: it gives the same message as a tap.
- One new line while dragging, in the maintainer's wording: "Let go on a lit square to build."
- Tests: three in `test/browser/towers-build.spec.js` (mouse, a finger with the lift, and the ways a drag ends).
## Dare Devil's game mode buttons and a setup in two steps on a phone (2026-12-03)

- **Game mode buttons like Uh-Oh: Part Deux** (`.seg-stack` in `lobby-ui.css`): Multiplayer-Shared device across the
  top, then the Multiplayer-Multiple devices heading, then Create a game lobby and List Hosted Games side by side.
  On a 320-wide phone the two lobby labels shrink to 11px so neither is cut off (both games).
- **Two steps on a phone** (`setup-steps.js`, like Know-It-All and Spin & Solve): step 1 is Game mode with the names,
  step 2 is How wild?, the Drinking switch and How long? with the start button. Why: with an adult deck and four
  players the one-screen setup already ran 14 to 80px past a short phone, and the extra row of buttons added about
  40px. Tablets, laptops and TVs keep one screen. Back on step 2 goes to step 1, and coming back to the setup from a
  game or a lobby starts at step 1 (`show('setup')` in `daredevil.js`).
- **Tests:** `fit.spec.js` checks both steps at every upright size, and Dare Devil joined Part Deux's
  everything-showing test (the Drinking switch, four players, back from Create a game lobby), which also checks the
  order of the mode buttons.
- **From the play-test** (`setup-steps.js` and `.css`, so Know-It-All, Spin & Solve and Rambler get them too): the
  dots hide when there's nothing to start (List Hosted Games); a message goes when the step changes; on a phone turned
  sideways that's still under 760 wide, the dots and buttons stay at the bottom of the screen while the step scrolls.
  In Dare Devil, picking List Hosted Games goes to step 1, a message goes when the mode changes, and the names, Add
  player and How long? buttons are at least 36px tall. **Still open, for the sideways setups:** on a sideways phone
  wide enough for one screen (844 wide), Game mode starts below the screen, so `?go=create` lands on How wild?.
  Uh-Oh: Part Deux's Deal 'em is cut off at 320×568.
- **Same-name guests:** `test/sudoku.test.js`, `test/clueless.test.js` and `test/scuffle.test.js` each play as two
  guests named Twin with different hidden ids: both get a row, a second finish from the same id is still refused,
  and the leaderboard never carries the id.

## Avatars: 8-Bit characters, and keeping them still (2026-12-04, contract v20)

- **The 8-Bit characters replaced the Toons** in the shared `public/avatars.js` (a kit file): 32 pixel characters
  that each loop a small move, drawn with SVG's own animation. A Toon someone still has is drawn as its 8-Bit one.
- **The Movement switch:** the sign-in service's user now says whether the person wants avatars kept still. The
  arcade keeps it with the account (`arcade_id_accounts.still`), `/api/arksid/me` hands it to the page as
  `still`, and `public/profile.js` puts `avatars-still` on `<html>` (and remembers it on the device, so the next
  page's first avatars already follow it). A guest's avatars move, unless the device asks for less motion.
- Built against contract v20.

## Tower Defense: twelve more maps, with depth, and three campaigns (2026-12-04)

The maintainer asked for about three times as many maps and for a "layered approach", and kept all twelve sketches.

- **Eighteen maps** in `MAPS` in `public/towers-engine.js`. The twelve new ones were drawn as sketches first and
  turned into ground rows by a script, so each road was checked against its picture.
- **Three new things in a map, all in the engine's comment above `MAPS`:**
  - `D` is a dock, a boardwalk or a stone bridge over water: a tower can stand on it. `P` is a rooftop, a wall or a
    platform: a tower can stand on it and reaches farther, like raised ground (`isHigh`).
  - `decks` are road squares with a footbridge over them. A tower can stand on one, and monsters walk under it and
    are still hit. `isSpot(map, x, y)` is the one place that says where a tower can stand.
  - `tunnel` squares hide a monster from every tower, a bat included (`e.inside`), which is how Tunnel Mountain's
    tunnel and Clock Tower Square's covered market work. `covers` (trees, gates, the Ferris wheel, the windmill's
    sails) are only looks: towers still hit a monster behind one. Both were the maintainer's answers.
- **Drawing** (`public/towers.js`): `paintGround` draws docks and rooftops. `paintOver` draws the tunnel's roof, the
  footbridges and the covers once, on two sheets laid over the monsters each frame; on a map with either, the
  monsters are drawn first, then the sheet, then the towers and the castle.
- **Three campaigns of six** (`CAMPAIGNS`; `CAMPAIGN` is still the first). Each is kept by itself on the device
  (`towers.campaign`, `towers.campaign2`, `towers.campaign3`) and has its own leaderboard (`campaign`,
  `campaign2`, `campaign3` in `arcade/scores.js`), so Campaign 1 keeps the scores it had.
- **The setup screen:** one row of four buttons (Campaign 1, 2, 3 and Free Play), and Free Play shows six maps at
  a time in three groups (the maintainer picked both from previews).
- **The leaderboard window** shows nine tabs at a time, not 21: the three campaigns and the six maps of one group
  (`tabsFor` in `GameShell.create`, a new option any game with many leaderboards can use).
- **Ids:** three new maps would have taken the ids of maps retired in November (`canyon`, `swamp`, `volcano`),
  whose scores are still in the database. They are `ropes`, `bog` and `switchbacks` instead, with `ruins` for the
  one near the old `castle`, and a unit test keeps a retired id from coming back.
- **How hard:** a test bot played every map on every difficulty; the new ones sit in the same range as the first
  six. The unit tests' "sensible player" wins all eighteen on Medium.
- **From the play-test and the review:** the leaderboard tabs are three even columns once there are seven or more
  (five across on a short sideways screen), in the end window and in the High scores window; the bridge where a
  road crosses itself has gray stone rails, because gold edges now mean "a tower can stand here"; a tower being
  placed on a footbridge is drawn again over the footbridge; a building outside the city is a hut, an old temple
  or a shed (`B` in a theme); a tunnel's squares can be listed in any order.
- **Fixed 2026-12-05:** with a kept campaign, Continue is the bright button and Start over the quiet one, and on a
  sideways phone they share a row, so the six levels show above them.
- **Known and left, from the play-test:** a tap on a tunnel's roof says it's the road; the trophy
  page's Tower Defense card lists all 21 leaderboards; the tree houses read as brown slabs.
- **Known and left:** Free Play's setup doesn't fit a short or sideways phone without scrolling (it didn't before
  either; Play stays on the screen). The covers don't move (the Ferris wheel and the sails are still pictures).

## Last session (2026-12-27)

**Finished** (merged and published)
- **#284: Wordless fits every phone and the TV,** and the bar at the top of the games fits small phones.
- **#285: an older answer never replaces newer news** in the games on several devices, Back answers every question, and
  Wordless has the board beside the keys on a laptop.

**In the middle of**
- The four small leftovers in the section at the top of this file. This is the last of the small updates.

**Next up**
- The to-do list.

## The session of 2026-12-03

**Finished** (merged and published)
- **#216: Dare Devil's game mode buttons match Uh-Oh: Part Deux,** its setup is two steps on a phone, and tests
  that two guests with the same name are two people on a daily leaderboard.
- **#217: drag a tower onto the map in Tower Defense.** The line while dragging is the maintainer's: "Let go on a
  lit square to build."
- **#218: every setup screen fits a phone turned sideways** (the section below has the details).

**In the middle of** (each waits on the maintainer's answers; nothing is built for these yet)
- Tower Defense: which new kinds of towers, and how a tower's card shows what an upgrade gives.
- Tower Defense: twelve sketched maps with depth (building on docks, rooftops and footbridges; roads that pass
  behind trees and gates; tunnels).
- The How to play wording round: every game's steps were read against the game. About 150 changes are suggested,
  and roughly 40 of them are lines that say something the game doesn't do.
- A review of every choice in every game (keep, change or delete), with eight things that don't line up between
  games.
- Previews of removing and banning a player with a reason, and of pixel avatars.

**Next up**
- Apply the maintainer's answers to the items above, one PR each.
- Spin & Solve on multiple devices (nothing built yet).
- Still not fitted to a sideways phone: Shuffle Scuffle's play screen and Chess's "Your game's settings" screen.

## Setup screens on a phone turned sideways (2026-12-03)

A phone turned sideways is wide but only 334 to 390px tall, and seven setup screens ran 150 to 200px past it. The
maintainer picked "two steps, side by side" over one scrolling screen.

- **`setup-steps.js` turns on for a sideways phone too** (landscape and under 500px tall), with the class
  `steps-wide` on the setup. In `setup-steps.css` that lays each step's parts out in two columns and puts the game's
  name, the two dots and the buttons in one row that stays at the bottom of the screen. The page's own title row is
  hidden meanwhile (its name is copied into that row), which gives the choices about 25px more.
- **Two new options** for `SetupSteps.create`: `phone: false` leaves an upright phone alone, and `single: true`
  makes the sideways setup one step with only the start button at the bottom. Chess, Uh-Oh: Part Deux and Shuffle
  Scuffle use both, because their setups are short enough for one sideways screen.
- **`.step-full`** on a part makes it take both columns, and the game's own CSS arranges the inside (Know-It-All's
  What about?, Dare Devil's two panels).
- **`data-step-wide="2"`** on a part inside a step 1 panel moves it to step 2 on a sideways phone only. Spin & Solve
  uses it for the puzzle list and Suggest a theme or topic, so How spicy? fits beside the game mode.
- **Rambler** keeps its own header row (the profile, How to play, sound and the leaderboard are on it). Step 1 is
  its six ways to play as cards, three across; step 2 puts each choice's name beside its buttons, with the names
  or the host's name beside the dictionary.
- **Know-It-All's List Hosted Games goes back to step 1**, as Dare Devil's does, so turning the phone can't leave
  someone on an empty step.
- **Tests:** the setup check in `fit.spec.js` now runs at the three sideways sizes as well (`wideSteps` on a game
  says what's on each step sideways when that differs from upright).
- **From the play-test:** the sideways rule needs a width of 560px or more, so an upright phone whose keyboard or
  split screen makes the page wider than tall keeps its upright layout. The bottom row is fixed to the screen
  (not sticky), so it's at the bottom on a short step too. Under 800 wide, Rambler's Add player goes under the
  names. A rule that shows a `data-step-wide` part carries `:not(.hidden)`, so it can't un-hide anything.
- **Known and left:** with three or more names on a shared device, or eight in Rambler's Pass & Play, a step gets
  taller than the shortest screen and scrolls under the bottom row. Chess's "Your game's settings" screen (after
  Create a game lobby) and Shuffle Scuffle's play screen aren't fitted to a sideways phone yet.

## Tower Defense: six new maps, a setup screen, Campaign and Free Play (2026-11-29)

From the maintainer's answers to the map mockup: every map turns on an upright phone, the maps are 18 by 10 with
longer roads, there's a setup screen like the other games, and the maps got creative (rounded corners, a loop, a
bridge, a fork, scenery to match each place, raised ground).

- **The engine** (`public/towers-engine.js`): a map is its roads as waypoints (`routes`, each a whole way from a way
  in to the castle, -1 or 18 for just off the edge) and a picture of the ground, one letter a square (`.` ground, `^`
  raised ground, `#` road, which has to match the routes exactly, and `~ T R B F` scenery nobody can build on).
  `smooth()` turns a route into the line monsters walk, with quarter-circle corners half a square wide; a monster's
  `d` is how far along that line it is, in squares. `parseMap` caches each map.
- **The six maps** (the Campaign's order): Snail Shell Garden (spiral, ends in the middle, 30 waves), Wiggle Creek
  Meadow (a creek runs under a little bridge, a hill in the best bend), Figure-Eight Fair (the road crosses itself;
  `bridge` is the square, and the first pass under it is `under` on the route: towers, arrows, cannon blasts and
  lightning can't reach a monster there, bats fly over), Lakeside Loop (a city: skyscrapers `B`, rooftops `^`),
  Frosty Fork (`kind: 'fork'`: each wave takes one way, picked at random when the wave before starts, shown in the
  next-wave list as "the top way" or "the bottom way", "right" and "left" on a turned map) and Lava Run (`kind:
  'two'`: two ways in, monsters take turns). The old six maps are gone.
- **A side that rushes** (the maintainer: random, unpredictable, changing during the game): on both maps with two
  ways, `stepRush` picks now and then (every 5 to 16 seconds of wave time) one side, the other, or neither, and
  monsters on that side's own part of the road (`side` on each route: between the split and the join, or from the
  way in to where the ways meet) walk 1.35 times as fast. White arrows run along that side and a toast says so.
- **Raised ground:** a tower on `^` reaches `HIGH_REACH` (0.6 squares) farther; its card says "Up high, reaches
  farther". This is my reading of the maintainer's "layered approach" (build on rooftops and hills); scenery that
  isn't raised ground can't be built on.
- **How hard** (`DIFFICULTY`): Easy 30 lives, gold x1.15, monsters x0.8; Medium 20 lives; Hard 15 lives, gold x0.9,
  monsters x1.2. Points are worth x1, x1.5 and x2, so one board per map stays fair. The bot in `unit.test.js` wins
  every map on Medium; on Hard the same bot wins three of the six (it loses to wave 10's two ogres on the others).
- **The setup screen** (`#setup` in `towers.html`): Game mode is Campaign (lists its six levels) or Free Play (the
  six maps, each with a small picture of itself, its line under them, and How hard?), then Play. The choices are kept
  in `towers.mode`, `towers.map` and `towers.level`. Back from a game goes to the setup (asking while waves are going,
  or in a Campaign past level 1); Back to setup on the end card too. The pickers that used to hide while playing are
  gone.
- **Campaign:** each map once, from Easy to Hard (`CAMPAIGN`). Winning a level offers "Next level: 2 of 6"; the score
  carries on, gold, lives and towers start over. It saves itself on the **Campaign** board (`runBoards: ['campaign']`)
  when the next level is taken and when it ends ("Beat Level 1: Snail Shell Garden", "Reached Level 3: ...", "Beat
  every level"). Play again starts at level 1.
- **Boards** (`arcade/scores.js`): one per map plus Campaign. A map's board takes up to 250,000 and Campaign up to
  1,000,000 (`maxScore` in the engine works out the real ceilings, about 224,000 and 892,000). **The old boards'
  scores stay in the database but on no board** (the maintainer picked that); posting to `meadow` or `all` is refused.
- **Turning the map** (`towers.js`): on an upright screen under 900px wide (never a TV), `turned` is true. Everything
  is still worked out in the map's own squares; `draw()` turns the whole picture a quarter turn and `standing()`
  draws trees, buildings, towers, monsters and numbers the right way up. A tap is turned back in `squareAt`.
  `GameShell.fitCanvas` now takes `aspect` as a function, so the canvas changes shape when the phone does.
- **The layout:** on a computer the map is wide and the side column is 300px (the towers two by two); on a sideways
  phone it's 290px. Squares: laptop 1366x768 about 41px, 844x390 about 28px, 740x360 about 22.5px, an upright phone
  390x844 about 30px.
- **Tests:** `unit.test.js` (maps, rounded roads, the bridge and bats, the fork's ways, the rush, raised ground, the
  difficulties, the board ceilings, the bot), `boards.test.js` (Campaign and the map boards), `towers-build.spec.js`
  (the setup, Free Play's board, a whole Campaign), `towers-layout.spec.js`, `fit.spec.js` (Tower Defense's squares
  are counted 18 across or 10 across depending on the map's shape, and the setup is checked), `end-window.spec.js`
  and the TV test. `TowersTest.free()` says where a free square is on the screen (`fx`, `fy`).
- **After the play-test and the guardian:**
  - A picked tower's card on an upright phone sits over the controls under the map (from under the wave button to
    the build bar's bottom; it reaches over the wave button when it needs the room), never over the map and the castle.
  - The setup's Play (and Continue) stay pinned at the bottom of the screen (`.td-go`, sticky, above Chrome's tab row).
  - On a sideways phone the tower buttons' text is smaller so nothing is cut off, the Speed label goes (the 1× says
    it), and the next wave's list steps aside while a tower's card is open (like the how-to line already did).
  - "Faster on the top way" is a chip in the next-wave line while a side rushes, not a toast over the controls.
  - **A Campaign is kept on the device** (`towers.campaign` in `localStorage`: the level, the score so far and its
    board row), from level 2 on, so a reload or Back doesn't lose it. The setup then shows "Continue at level 3: ...
    (45,210 points)" and Play reads "Start over at level 1". Losing or beating every level clears it.
  - Saved map and level names are checked with `Object.hasOwn`, and scores sent to the old boards' names are refused
    (400) instead of landing on Snail Shell Garden.
- **Merged 2026-12-02 (#214) with the reviewed wording.** What changed on the way in:
  - Waves and the next-wave list never say which road a wave on the fork takes (the list shows 🔀, the map shows the
    road). The rushing side reads "💨 faster up top" / "down low" ("on the right" / "on the left" on a turned map).
  - "Higher ground", "Difficulty" and "leaderboard" are the words (not raised ground, how hard, board).
  - A lost game's card counts completed waves ("Completed 11 out of 30 waves on Frosty Fork defeating 85 monsters
    overall."), and a map's High scores line is "Hard · 🏰 Won" or "Hard · 21 of 30 waves".
  - After a Campaign win, Next level is the big first button on the end card, in its High scores view too
    (`extra.first` in `end-window.js`), and Enter runs it.
  - Short upright phones (up to 600 wide and 760 tall): gold, lives, wave and score stand in a column beside the
    turned map, so its squares are about 23px at 412x640 (out of `KNOWN`). Phones around 320x568 still get about 18.5px.
  - On an upright phone a tower's card opens on a tap on the tower, not by itself after a build.
  - The map refits when the next wave's list takes another row.
  - A kept Campaign belongs to who was playing (a profile's id, or a guest's device id and name); someone else is
    not offered it, and someone taking over mid-Campaign gets a row of their own. A row that's gone is saved again.
- **Next for Tower Defense (asked for, not started):** about three times as many maps, depth (monsters and towers
  passing behind scenery), and building on top of some scenery (bridges, more rooftops, docks). Map sketches first.

## Two guests with the same name are two people on a daily board (2026-11-28)

The maintainer: "if a hidden id is simple then we don't need a cap since it's its own unique identifier with the
name." A guest's daily row was keyed by the name alone (`n:sam`), so two guests both called Sam shared one row and
the second one's daily never counted.

- **The page** (`ArcadeProfile.guestId()` in `public/profile.js`) makes up a random id once and keeps it in this
  browser (`arcade.guestId` in `localStorage`; in memory when storage is blocked). Nobody sees it. It's made with
  `crypto.getRandomValues`, because `crypto.randomUUID` only exists on https and localhost: on an arcade opened by its
  plain-http address it was never saved, and every reload was a new guest (found by the guardian).
  `ArcadeKit.boardWho()` and `ArcadeEnd.boardWho()` send it with a guest's save, and Rambler sends it with its daily
  (the `X-Guest-Id` header on `GET /daily`, never the address, so it stays out of the proxy's logs; `guestId` in
  `/score`'s body).
- **The server** (`boardWho` in `arcade/board-who.js`) adds a fingerprint of it to a guest's key
  (`n:sam#<16 hex>`), never the id itself, because Rambler's standings send each row's key to everyone. Sudoku,
  Clueless Crosswords, Shuffle Scuffle and Rambler's dailies pass it on. A page from before this sends no id and keeps
  the old key.
- **What it doesn't do:** it belongs to one browser, so the same guest on another device, in a private window or after
  clearing the browser's data is a new guest. There's no cap on guest rows (the maintainer's call).
- **Tests:** `test/api.test.js` plays Rambler's daily as two guests named Twin in two "browsers";
  `test/guest-id-check.js` (run by `unit.test.js` in its own process) checks the keys, bad ids and a profile;
  `test/browser/guest-id.spec.js` checks the id survives a reload, with and without `randomUUID`.

## No profiles without ARKS ID (2026-11-28)

The maintainer: "Without ARKS ID, no profiles at all." The rule behind it is that nobody should be able to select
someone else's profile. With profile PINs gone (2026-11-24), an arcade without ARKS ID let anyone tap anyone's
profile. With ARKS ID a profile already came only from the person's own sign-in; without it there's no way to tell
who's who, so everyone plays as a guest now. Nothing changed for an arcade with ARKS ID on. **This is a breaking
change for arcades without ARKS ID:** their profiles can't be used anymore.

- **The server** (`arcade/profiles.js`): `POST /api/profiles` (asking for a profile) and `POST /api/profiles/:id/use`
  (picking one) answer 403 on every arcade ("This arcade has no profiles. Everyone plays as a guest." without ARKS ID,
  the old ARKS ID line with it). `verify()` takes only the three-part token tied to a sign-in, so the two-part tokens
  the old picker handed out stop working everywhere (every game, the boards, My feedback, stats and Continue all go
  through `verify()`). `tokenFor()` always names a sign-in. The admin's profile routes are unchanged.
- **Rambler** (`rambler/routes.js`, `public/rambler.js`, `public/rambler.html`): `profileFor()` always needs the
  asker's own token, `GET /players` lists only the asker's profile (empty without ARKS ID) and always says
  `signIn: true`, `GET /players/:id` is only for that profile, and `POST /players`, `PATCH` and `DELETE
  /players/:id` are refused on every arcade. Rambler's own Who's playing? screen, New profile, Edit profile, the
  Delete button and Switch profile are gone from the page; the chip opens the arcade's card. Coins, hints and streaks
  behave the way they already did for a guest, and a guest's daily still goes on the board under their name (#208).
  The `rambler_players` rows stay, unused, and the admin's Rambler tab still lists them.
- **The page** (`public/profile.js`): without ARKS ID, Who's playing? goes straight to the guest card. There's no
  profile grid, New profile, My profile or My feedback for profiles anymore. The guest card's Back closes it (it shows
  only once someone is playing, since nobody plays as no one). A device holding a profile from before turns into a
  guest with the same name and avatar once the arcade answers that ARKS ID is off (not when it can't be reached).
  `rambler.playerId` in the browser's storage is cleared, since nothing reads it.
- **The admin page:** a pending request left from before shows only Turn down without ARKS ID (approving it would make
  a profile nobody can use); with ARKS ID, Approve stays. The Profiles notes say profiles come from ARKS ID sign-ins.
- **Kept:** the `arcade_profiles` table and every column, `ADMIN_PIN`, the adult pass (`AdultPass`, `X-Adult-Pin`)
  and the ARKS ID sign-in flow.
- **Tests:** most suites run on a server without ARKS ID, so `POST /api/profiles/test/signin` (only under
  `NODE_ENV=test`, and only with ARKS ID off) makes an approved profile and hands out a token tied to a pretend
  sign-in key that `verify()` accepts only there. Every suite that used to ask, approve and pick a profile uses it.
  `test/api.test.js` checks `/use` and asking are refused, an old two-part token gets no credit, and Rambler's
  `/players` refuses making, renaming, deleting and reading someone else's profile (its `api()` sends a profile's
  token whenever a request names that profile). `test/browser/no-profiles.spec.js` checks a stored profile turning
  into a guest and the guest card on a first visit; `rambler-profile.spec.js` checks Edit and Switch profile are gone.

## Profile PINs are gone (2026-11-24)

The maintainer: "Yes to removing profile pins, don't need them anymore, anywhere." With ARKS ID on, profiles come
from ARKS ID and their PINs couldn't be reached anyway; without it, the arcade's own profiles could have one. Both
are gone now.

- **The page** (`public/profile.js`): no PIN box on New profile, no Set PIN or Remove PIN in My profile (its button
  is now "My profile: avatar & name on boards"), no 🔒 PIN on a profile's tile, and no PIN pad when picking one.
  Tapping a profile picks it.
- **The server** (`arcade/profiles.js`): `POST /api/profiles/:id/pin`, the admin's `clear-pin` and `unlock` are gone,
  `/use` never asks for a PIN, and the profile lock ("Incorrect PIN. 3 attempts left before profile locks for 15
  minutes.") and the device limit for wrong profile PINs are gone. `hasPin` and `locked` are no longer in a profile's
  JSON. `arcade/arksid.js` no longer clears the PIN columns at sign-in.
- **The database keeps its columns, unused:** `pin_hash`, `pin_salt`, `pin_fails` and `locked_until` stay in
  `arcade_profiles` with whatever was in them, so no data was dropped; nothing reads or writes them. `pin_version`
  is still read, as the profile token's version, so tokens already handed out keep working.
- **The admin page:** the profile PIN notes, 🔑, 🔒 Locked, Unlock, Clear PIN and "Unlock all blocked devices" are
  gone from Profiles. `POST /api/profiles/admin/unlock-devices` stays on the server (it still resets the adult pass's
  wrong tries), with no button for now.
- **Kept:** `ADMIN_PIN` and the admin page's recovery PIN pad, and the adult pass (`AdultPass`, `X-Adult-Pin`).
  `public/pin-pad.js` is now only the admin's pad plus `AdultPass`; the adult pad code nobody attached anymore went
  with it.
- **Tests:** `test/api.test.js` checks the PIN routes are gone, a token keeps working, and a profile with an old PIN
  left in the database is picked with nothing to type. `test/arksid.test.js` lost its PIN wording.

## Three small fixes: Rambler's messages, the cabinet setups sideways, a Wordless test (2026-11-22)

- **Rambler no longer uses the browser's own boxes.** A guest's Hint ("Hints cost coins — pick a profile first.") and
  the other messages that used `alert()` now show in the arcade's toast (`ArcadeKit.toast`, so `rambler.html` loads
  `arcade-kit.js`, and `rambler.css` has its own copy of the toast's look). The words are the same as before. Deleting
  a profile asks with the arcade's own card (`ArcadeBack.ask`) instead of `confirm()`, with **Delete** and **Back** as
  its buttons; the maintainer approved those two labels.
- **The 3D cabinet games' setup screens fit a phone turned sideways** (the Launcher, the Train Station and the Racer;
  Big Swing and Bucket Drop have no setup). The choices sit side by side on the left and wrap to a second row when they
  need it, and Start sits beside them on the right, so nothing scrolls at 844x390, 740x360 or 844x334. The rules are
  in `cab.css` under the sideways media query, and `fit.spec.js` checks every choice and Start at those three sizes.
- **Wordless now waits while a guess turns over.** The flaky browser test ("a loss has nothing to save…") typed
  its next guess 900 ms after the last one, but a nine-letter word takes about 2.45 seconds to turn over. It turned out
  to be a real bug too: the guess counts as soon as Enter is pressed, so pressing Enter again while the tiles were
  still turning sent the same guess on the next row and used up a try. Now the keys wait until the row is done
  (`revealing` in `public/app.js`), and the test waits for the row to fill and turn over instead of a fixed time.

## Every game fits a phone turned sideways (2026-11-22)

Roadmap item 6. Each game's play screen fits a phone turned sideways (844x390 and 740x360) with nothing to
scroll, using Words with Family's fit side by side: the board as tall as the screen under the top bar allows, and
the buttons in a column beside it. Every rule is under `@media (orientation: landscape) and (max-height: 600px)`
and `html:not(.tv)`, so upright phones, tablets, laptops and the TV are unchanged.

- **The game's name stays.** It moves to the top of the side column (`header.top` placed there with
  `position: absolute`) instead of taking height from the board. Rambler keeps its own header row (profile, How to
  play, sound and the boards), only shorter.
- **Chess** (`chess.css`): the board on the left, the two players side by side, the last move, the status, the
  buttons, the moves (always at least two lines) and Back to setup beside it. The board gives up width when the side
  column needs it.
- **Know-It-All** (`trivia.css`): the question with its four answers under it on the left (60%), and whose turn,
  the result, the scores, Next question and Quit on the right. A long question scrolls inside its card, and "I'm
  ready" takes the question's place.
- **Rambler** (`rambler.css`): the board on the left, the clock, the traced word, typing with Hint and I'm done on
  the same row, and the words found (always room for a row of them) beside it. The marathon puts its two meters on
  one row too. **The marathon** too: `renderBoard` in `rambler.js` now sets `--cols` and `--rows` on the board, so
  the growing grid keeps square letters in any box.
- **Dare Devil** (`daredevil.css`): the deck, or the dare that was drawn, on the left; the scores, whose turn, the
  log (at least two lines, even with 12 players and a new rule showing) and Leave game on the right.
- **Uh-Oh: Part Deux** (`partdeux.css`): the table on the left (everyone else on one row that slides when there are
  many, with the edge that has more faded and a small arrow, `markEdges` in `partdeux.js`, smaller piles, what just happened, Game log and Leave game side by side), your hand on the right. The game log
  opens over the table instead of pushing Leave game off the screen.
- **The 3D cabinet games** (`cab.css`, all five): the stage on the left, the name, Restart and Pause, the score row
  (on one line) and the big button beside it, which takes the room left (56 to 110px). The bug-report button waits in the top bar's menu meanwhile. The setup screens are as
  before.
- **Tests:** the sideways lines in `KNOWN` in `fit.spec.js` are gone, Big Swing's included. A play-test added a
  sideways size with the address bar showing (844x334) to `SIZES`, Bucket Drop and the Racer to `GAMES`, and checks
  that Rambler's and the marathon's first words found are on the screen, that Chess's moves are at least 24px tall
  and clear of Back to setup, and that Uh-Oh's row of other players fades and shows an arrow when it slides.
- **The address bar showing (844x334):** Snake and the other `game-shell` games, Clueless Crosswords, Tower Defense
  (a picked tower's card) and the marathon got a little tighter under `(max-height: 350px)`, so nothing scrolls there.
  **Tower Defense's squares are 20px there, not 22:** the map's 13 rows need 286px and only 270 are left under the top
  bar. It's in `KNOWN` until the maintainer picks smaller squares at that size or a map that scrolls a little.
- **Not done:** the setup screens turned sideways (the check only looks at them upright), and the six games that
  already fit sideways (Sudoku, Clueless Crosswords, Snake, Block Drop, Brick Breaker, Tower Defense) and Words with
  Family still put their name away while you play sideways, as before.

## The hold menu comes from the shared kit (2026-11-22)

- `public/longpress.js` is now a kit copy, like `dock.js` and `banner.js`: change it in the kit and sync it, never here.
  Its looks moved out of the script into `public/longpress.css`, which the script loads itself, so no page changed
  and the menu looks and works the same. The other apps use the same file for their own hold menus.

## The maintainer's setup wording, Tabletop gone, Spin & Solve's Game mode (2026-11-22)

Started on the setup-steps branch (PR #201) and moved onto main once that merged.

- **Wording:** the maintainer's approved lines are in, word for word: every game's suggest button is "💡 Suggest a
  theme or topic", every daily mode is "📅 Daily challenge" on its card or button and as its screen title (Rambler,
  Shuffle Scuffle, Clueless Crosswords; code names, API paths and board keys are unchanged), Rambler's daily, Marathon
  and lobby lines, its How to play scoring rule and "someone else found it too" on a canceled word, Chess's "Play as",
  "Your game's settings" and "Against the computer", Dare Devil's deck card, game lengths and How to play line,
  Know-It-All's "Show the QR code on the TV", "Add a player on this device", Words with Family's "+ Add player",
  Clueless Crosswords' "🔀 New crossword", the Racer's touch setting and Wordless's "🏆 High scores", plus the README.
- **Game mode headings:** Dare Devil and Uh-Oh: Part Deux say Game mode, with a Multiplayer-Shared device heading over
  the one-device choice and a Multiplayer-Multiple devices heading over Create a game lobby and List Hosted Games
  (Chess's `.mode-label` and icons; `.seg > .mode-label` in `lobby-ui.css` gives a heading inside a row of buttons a
  line of its own). Shuffle Scuffle says Game mode, with Solo over the daily and free play and Multiplayer-Multiple
  devices over the lobby buttons. The pages that loop over `#modeSeg` now pick only `[data-mode]` buttons, so a tap on
  a heading does nothing (Chess's tapping its heading used to unpick every mode).
- **Rambler's Tabletop is gone**, client and server (the board mode `tabletop` is refused like any unknown mode and
  saved as solo). Pass & Play is the only choice under Multiplayer-Shared device.
- **Spin & Solve's setup has a Game mode:** 🙂 Solo (one name box, since the third round below) or Multiplayer-Shared device (two to four names,
  never fewer than two). Solo is picked first. The game is unchanged; Solo sends only the first name.
- **The lobby password is gone for good:** `public/room-password.js`, `arcade/room-password.js`, the TV's made-up
  passwords, the rooms' `password`, and `locked` and `lobbyPassword` in snapshots and lobby lists. The `X-Adult-Pin`
  header and `adultPin` fields stay: they carry the ARKS ID adult pass, a name kept from the PIN days.
- **Second round:** Words with Family's How to play no longer says it used to be Criss Cross (no screen says what
  something used to be called). Tower Defense's Archer, Cannon and Tesla descriptions are the maintainer's, and a
  picked tower's card shows its description on phones too, except the smallest sideways phones (360 tall), where
  the page would scroll 32px (the third round below shows it there too). Spin & Solve's turn timer paragraph
  and Rambler's first README line are the maintainer's.
- **Words with Family's home screen:** Your games holds only your games. Under it, a Multiplayer-Multiple devices
  heading (Chess's) over Create a game lobby (its own panel, with a profile) or the card about everyone's own device
  (without one), then List Hosted Games. The device panel has no heading or hint, just its games and two buttons:
  🤝 Multiplayer-Shared device (two to four people, no computer) and 🤖 Against the computer (your name and one to
  three computer players). Both open `#newLocal` set up by `localSetup(mode)`; the TV keeps its one Play on the TV
  button (`#newTvBtn`, mode `tv`, people and computer mixed as before). Same players again picks the mode from the
  finished game's seats.
- **Third round, the maintainer's last answers:**
  - **Spin & Solve:** under Solo, "Single player, plays for the 🏆 board."; under Multiplayer-Shared device, "Up to 4
    players on a single device." **Solo has a name box again** (`#soloName`, the same box as the shared names, with
    "Player 1" as its placeholder; not on a TV, which picks who played at the end). Before this PR the names list
    always showed and its first box was the Solo name; hiding it left a guest playing as "Player 1". The box is the
    first name of the list, so it carries over between the modes, and the page now follows `ArcadeProfile.onChange`:
    a guest who picks their name after the page opened (or someone who signs in) gets it in the box, unless they
    typed over it. Before, the name was read only once, when the page loaded.
  - **The daily buttons say just "📅 Daily"** (Rambler's card, Shuffle Scuffle's mode button, Clueless Crosswords'
    mode button). Screen titles and How to play keep "📅 Daily challenge"; Clueless Crosswords' daily screen is
    "📅 Daily challenge: Mini" or "📅 Daily challenge: Big" (`DAILY_LABEL`; Free play's title is unchanged).
  - **Rambler's daily screen:** the button is "Play the daily challenge" (no clock, no "today's board"), and an empty
    day says only "Nobody has played yet. Be first on the leaderboard." under Today in this house. The list under it
    stays empty (`renderDailyStandings(..., { empty: false })`); the result screen after a daily still says "No
    scores yet today." when it has nobody to list.
  - **Dare Devil and Uh-Oh: Part Deux:** the Multiplayer-Shared device heading over the button with the same words is
    gone; Multiplayer-Multiple devices still sits over the lobby buttons (on a phone it spans the second and third
    columns, over them).
  - **Words with Family's home:** every game the person has is in Your games. `paintMine()` lists the games on
    everyone's own device (from `/mine`, with a profile) and then the games on this device (`crisscross.local`), so
    "No Games Running..." only shows when there are none of either. Your games shows without a profile when this
    device has games. The device panel keeps its two buttons; on the TV its games stay in that panel. Against the
    computer's line is "Play a computer on this device. Add up to three computer players."
  - **Tower Defense:** a picked tower's count is on its own line, "Monsters defeated: 0". The rule hiding the
    description on the smallest sideways phones is gone (the maintainer's rule: information is never hidden on a small
    screen). Instead the `(max-height: 370px)` block tightens the gaps and the description's lines, and at 350 tall
    the score row is shorter too, so the longest description (the Cannon's) fits at 844x334, 740x360 and 844x390
    with nothing to scroll. `fit.spec.js` checks the description and the count are on the screen at every size.
  - **"Show the QR code on the TV"** in Dare Devil, Uh-Oh: Part Deux, Rambler and Shuffle Scuffle, like Know-It-All.
  - **The suggest pop-ups** in Know-It-All, Spin & Solve and Wordless are titled "💡 Suggest a theme or topic".
- **Fixes after the guardian and the play-tester (2026-11-24):**
  - **Words with Family:** `loadMine` keeps an answer only while the profile it asked for is still the one picked,
    and `paintMine` shows `S.mine` only for that profile, so a slow `/mine` never lists an earlier profile's games.
    Without a sign-in, a guest's name (`ArcadeProfile.name()`) fills the first player on this device. The "more
    below" arrow (`.cc-more`) sits at `calc(100dvh - var(--app-h, 100dvh))`, above Chrome's row of tabs, and
    `paintMore` counts what the tab row covers as below the screen.
  - **Shuffle Scuffle's setup** is `.fit-setup` now, with its Game mode row in four columns (each heading over its
    two buttons, `scuffle.css`). Play today's letters went from 611-662 to 445-490 at 412x640. It's in `GAMES` in
    `fit.spec.js` with a `setup` list; its play screen isn't fitted to a sideways phone yet, so those three sizes
    are in `KNOWN`.
  - **Dare Devil and Uh-Oh: Part Deux** follow `ArcadeProfile.onChange` like Spin & Solve: a guest's name picked
    after the page opened fills the first box, unless a name was typed there.
  - **Spin & Solve:** `backToSetup()` stops the clock and hides the letter picker and the solve box too.
  - **Tests:** `guest-name.spec.js` (a guest names themselves on the card: Spin & Solve's Solo box, Words with
    Family's first player, Dare Devil's and Uh-Oh's first name), a slow `/mine` with a profile switch in
    `crisscross.spec.js`, Back with the letter picker open in `back.spec.js`, and the arrow above the tab row in
    `fit.spec.js`.

## Setup in two steps on a phone: Know-It-All, Spin & Solve and Rambler (2026-11-20)

The maintainer chose "two steps each" for the three setups that didn't fit an upright phone. Built to be tried;
it waits for the maintainer before it's merged.

- **`public/setup-steps.js` and `setup-steps.css`** (both pages' head and Rambler's): `SetupSteps.create(root,
  { start, msg, next, backClass, nextClass })`. The page marks its parts `data-step="1"` or `"2"` (a part can move
  up with `style="--step-order:-1"`). Only under 760px wide and never on a TV (`html.tv`): one step at a time, two
  dots under it (the current one turquoise), **Next** on step 1, and **Back** beside the game's own start button on
  step 2 (the start button and the message line move into that row, and back again on a wider screen). Moving
  between steps only hides and shows, so every choice is kept. Next shows only while the start button does (List
  Hosted Games has nothing to start). Tablets and laptops keep the one-screen two-column setup.
- **The top bar's Back** (and the phone's): from step 2 to step 1, then the arcade. Each game's `ArcadeBack.setup`
  counts step 2 as not the menu. Coming back to the setup from a game lands on the step you left it on (step 2), so
  Back from a game goes game, step 2, step 1, arcade.
- **Know-It-All:** step 1 is Game mode (the heading was "Who's playing?") and How spicy?, step 2 What about? and
  Let's play. **Spin & Solve:** step 1 Who's playing? and How spicy?, step 2 How many rounds?, Turn timer and Let's
  play. **Rambler:** step 1 is the list of ways to play, and tapping a card goes straight to step 2 (no Next); Create
  a game lobby and List Hosted Games go to step 2 too (Your name, or the list of lobbies), and Today's Board opens its
  own screen as before.
- **Rambler's list, the maintainer's order:** Today's Board, Create a game lobby, List Hosted Games, Marathon, Solo,
  then a **Multiplayer-Shared device** heading over Pass & Play (Tabletop was removed on 2026-11-22). "How are you playing?" and the
  Multiplayer-Multiple devices heading are gone. How to play's Ways to play table follows the same order.
- **Tightened to fit:** the rows of choices stay one row on a phone in steps (as in two columns), and on a short
  screen the labels, the drop-down, Suggest a topic or theme and the headings give up a few pixels. Rambler's steps
  are tighter too (`#setupScreen.steps-on` in `rambler.css`), with its own header row shorter under 760px tall.
- **Fix:** Know-It-All's play screen had a second `readyHint` (the lobby has one), so the shared-device "Hand the
  device to ..." line never showed. It's `playReadyHint` now.
- **Tests:** `fit.spec.js` walks the steps at the upright phone sizes (`steps` per game: step 1 whole, Next or a
  card, step 2 whole with the start button) and the three KNOWN lines for phones are gone; tablets and laptops keep
  the `setup` list. `setup-steps.spec.js` checks Next and Back keep choices, the top bar's and the phone's Back go to
  step 1, Rambler's card tap, no steps on a tablet or a TV, and the hand-off line. `helpers.js` has `nextStep(page)`
  and `firstStep(page)` for specs that start a game.

## No scrolling on the setup screens, Rambler while playing, and Big Swing (2026-11-20)

- **Setup screens** (`.fit-setup` in `arcade-ui.css`, on Chess, Know-It-All, Spin & Solve, Dare Devil and Uh-Oh:
  Part Deux): on any screen up to 900px tall the spacing tightens (a little more under 700px) and the players'
  names sit two to a row, so Chess, Dare Devil and Uh-Oh fit every upright phone size with their Start button on
  screen. On a phone the bug-report button waits in the top bar's menu while the setup or the game is showing.
  `.two-col` puts Know-It-All's and Spin & Solve's panels side by side from 760px wide, and Rambler's setup has two
  columns there too (`.setup-col` in `rambler.html`), so all six fit a tablet and a laptop.
- **Still too long for a phone:** Know-It-All, Spin & Solve and Rambler have more choices than an upright phone
  can show at once, even tightened (Let's play or Slide to victory ends up 130 to 730px below the screen). That
  needs a design call, so they're in `KNOWN` in `fit.spec.js`. The maintainer chose **setup in steps** for these
  three; that's the section above.
- **Rambler while playing:** Words with Family's fit. The page is `--app-h` tall, the board shrinks (never under
  160px), Hint and I'm done sit under the typing row, and the words found fill the rest and scroll inside it. The
  dice and their letters are shares of the board's box, so a 5x5 board shrinks evenly. On a short screen Rambler's
  own header row and the clock give up some room (the board is about 274px at 412x640).
- **`--app-h` stays put while someone types** (`topbar.js`): a drop of more than 150px while a text box has focus is
  the phone's keyboard, and fitting the game above it squashed Rambler's board to nothing.
- **Players' names:** in Dare Devil, Uh-Oh and Know-It-All, + Add player is the next cell after the last name, and
  adding a player scrolls Start back into view if the new row pushed it off the screen.
- **Know-It-All in two columns** has What about? on the left and How spicy?, Game mode and Let's play on the
  right, so Let's play comes after every choice; rows of choices stay on one row there.
- **Big Swing (and the other cabinet games) on a phone:** the stage's height uses `--app-h`, so Chrome's row of
  tabs doesn't cover the big button.
- **Tests:** `fit.spec.js` has a `setup` list per game, checked at the upright sizes before anything is tapped, and
  Big Swing in `GAMES` (marked slow; its sideways sizes are skipped until the sideways layouts). It also checks
  Dare Devil's and Uh-Oh's Start with four players, Rambler's 5x5 board on short phones, Rambler with the keyboard
  open, the bug-report button clear of Know-It-All's answers and Quit, and Know-It-All's rows of choices on a tablet.

## One end window for every game (2026-11-19)

The maintainer approved a playable preview of a new end of game, the same in every game. It replaces the pop-up
from 2026-11-08 (ArcadeEnd lifting each game's own panel, with Look at the game and a 🏁 Results button), and every
game's own end screen.

- **`public/end-window.js` and `end-window.css`**, loaded right after `topbar.js` on every game page. A game calls
  `ArcadeEnd.show({ title, score, detail, save, saved, noSave, scores, again, setup, extra, delay })` when a run ends,
  and `ArcadeEnd.clear()` when a new game starts or it goes back to setup. The comment at the top of the file says
  what each part is.
- **The card:** the game's own end line, the big score, one detail line, and the save line ("Saved as Kim · #3 for
  today", with the avatar), over a dim layer that starts under the top bar, so Back, 🏆 and ☰ keep working. The dim
  ends at `--app-h`, so Chrome's tab row on a phone never covers a button. About 420px wide on a laptop; on a phone
  turned sideways the score is on the left and the buttons on the right, with nothing to scroll.
- **The score saves by itself, always.** No Save button and no initials anywhere. The window asks the game's
  `save(who)` with the profile's token, or the guest's name (`ArcadeEnd.boardWho()`), the moment it opens. Nothing
  to save (a score of 0) gets a plain line instead, such as "Pop one lock to get on the board."
- **The buttons, the same everywhere:** ▶ Play again, 🏆 High scores and ⚙️ Back to setup, plus at most one extra a
  game adds (Tower Defense's Next level). A game with no Play again (Sudoku's and Clueless Crosswords' daily puzzles)
  has its extra button first. **High scores open inside the card**, with Today and Overall tabs where a game has
  both, and ‹ Back to my score.
- **✕ Close** puts the card away and nothing floats over the game. The top bar's ☰ gets a small dot and a first item,
  **🏁 Last game's results**, which brings the same card back. It goes when a new game starts or on Back to setup.
  Opening ☰ (or How to play) while the card is up puts the card away first.
- **The game behind is frozen:** while the card is up, no key or tap reaches it (keys are caught on `window` before
  any game's own handlers, taps by the dim). Enter is Play again unless another button has the focus, and a key held
  from playing (or pressed the moment a game opened the card) does nothing. Escape closes one layer: the scores, then
  the card. `delay` waits before opening (the cabinet games' 1.6 seconds), and a new game in the meantime cancels it,
  so a late card can't come up over a new game with old numbers.
- **The TV** (`html.tv`): no ☰. The card asks **Who played?** with the family's pictures and Guest; the arrows move and
  OK saves under that person. After Close, the bottom of the screen says "Press OK to see your results", and OK brings
  it back. The old letter picker in `tv-play.js` is gone.
- **Server, who played on a TV:** `GET /api/tv/players` (only for a TV that's set up) lists the approved profiles that
  aren't TVs. A save can send `playedBy` (a profile id) with the TV's own profile token; `boardWho` in
  `arcade/board-who.js` accepts it only when that token belongs to a TV's account, and only for an approved profile
  that isn't a TV (403 and 400 otherwise). The server still decides every score as before. The shared board,
  Wordless, Sudoku, Clueless Crosswords, Tumbler Rumble, Shuffle Scuffle and Spin & Solve pass it on. Sudoku and
  Clueless Crosswords let a TV's run (started as a guest or as the TV) go under the person picked.
- **GameShell** (`game-shell.js`) now hands its end to the window; Snake, Block Drop, Brick Breaker and Tower Defense
  gained Back to setup. Big Swing and Bucket Drop have no settings, so no Back to setup.
- **The games that had end screens of their own** moved too (the second PR):
  - Chess: a win against the computer saves its points; on two devices Rematch (swap colors) takes Play again's
    place, and tapping the result line under the board brings the card back.
  - Know-It-All and Spin & Solve: a solo game saves by itself, with both boards inside the card; the trophy over a
    zero is gone.
  - Rambler: the card sits over the round's results, which stay on the page; a score that made the board goes on by
    itself after the banner, and the marathon gets the same card.
  - Wordless: a solved word saves by itself, a lost one has nothing to save, and Back to setup opens the difficulty
    picker (Wordless has no setup screen).
  - Uh-Oh: Part Deux and Dare Devil: no board, so no score line and no High scores; in a room only the host deals
    again, and everyone's card goes when the next game starts.
  - In a room, everyone's card now goes when the next game starts (before, only the host's did).
  - `ArcadeKit.wireInitials`, `readySave` and `saveFields` are gone; nothing used them anymore.
- **Fixes from the audit:** Words with Family and Shuffle Scuffle no longer leave a dead dim after Play again, Back to
  my games or the browser's Back; the hidden scores list doesn't come back after Play again; Words with Family's card
  isn't under its own dim on a laptop, and leaving a game asks on the arcade's own card (`ArcadeBack.ask`) and goes
  back to your games with no "Computer wins!" or confetti; Shuffle Scuffle's buttons are in the window and its
  results go when the next round starts; Dino Dash has High scores, and a tap or ↑ no longer starts a run behind the
  card; Tumbler Rumble says lock and number, never pin, and its losing lines are the maintainer's (one picked at
  random each run, `WRONG` and `SLOW` in `tumbler.js`), with WRONG # or TOO SLOW in the middle of the dial.
- **Tests:** `test/browser/end-window.spec.js` ends a run in each game and checks the card, the save line, Close and ☰,
  High scores inside the card, Escape and Enter, that Space and taps don't reach the game, Play again leaving nothing
  behind, and the sizes (phone, sideways phone 844x390, laptop). `tv-games.spec.js` picks who played with the remote,
  and `test/tv-arksid.test.js` covers the server (a TV naming a profile; refused for a person's device, a guest, a TV
  and a profile that isn't approved). In the browser tests only, `window.ShellTest` can end a GameShell run.

## Know-It-All's adult levels grew into a real party game (2026-11-17)

The maintainer found Filthy had three genres and a handful of questions, and asked for adult levels with enough
for hundreds of games, solo or with up to 12 players, without repeats.

- **The questions:** Cheeky 311, Spicy 264, Filthy 268 (765 new ones). The new ones live in plain text files,
  `trivia/questions/<level>.txt`, one question to a line under a `## Genre` heading; the format is at the top of
  `cheeky.txt`. `trivia/bank.js` reads them after the ones written in it. A file question's id is a fingerprint of
  its text (`b-<level>-<12 hex>`), so moving lines around keeps ids; the old ones keep their place numbers.
- **Genres** (every one has 20 or more): Cheeky has Love & Romance, Booze, Flirty Facts, Movies, Music, Seduction &
  Flirting, Aphrodisiacs, Lingerie, Kissing, Dating & Apps, Sexy History, Weddings & Honeymoons, Love Myths: True or
  False and Emoji Riddles. Spicy has Between the Sheets, Dirty Minds, Booze, Body Facts, Sex Around the World, Strip
  Club & Vegas, Sexy History, Erotic Movies & Books, Naughty Words & Slang, Sex Myths: True or False, Toys & Gadgets
  and Emoji Riddles. Filthy has Between the Sheets, Positions, Dirty Minds, Kinks & Fetishes, Toys & Gadgets,
  Swinging & the Lifestyle, The Big O, Naughty Words & Slang, Sex Myths: True or False, Kinky History, Safe & Sexy
  and Emoji Riddles. Everything is between consenting adults; nothing quotes lyrics or books.
- **Picture questions:** a question can start with `[[emojis]]`; the question gets a `picture`, which rooms send too,
  and the page shows it big above the question (`#qPic`). Uploaded pictures aren't built (a plan waits for the
  maintainer).
- **No repeats across nights:** table `trivia_seen` (who, question id, when). Who is `p:<profile id>` and
  `d:<device key>`, a random key the page keeps in `localStorage` (`trivia.device`) and sends as `X-Trivia-Device`.
  `store.pick({ seen })` gives fresh questions first and then the ones seen longest ago. A room counts everyone at
  the table (each seat's profile and device, kept with the seat across restarts). Each key keeps its newest 3,000,
  rows go after 180 days, and the table stays under 300,000 rows. `/questions` now has a limit (120 in 10 minutes).
- **12 players:** rooms already took 12. A shared device took 8; now 12. `/questions` takes `players`, so each player
  gets the count picked (before, three or more players fell back to 10 questions in all), and a turns game can have
  240 questions (it was 100).
- **Tests:** `test/unit.test.js` (sizes, 20 per genre, no repeats in a level, true or false answers, pictures,
  `pick()` and `remember()`), `test/api.test.js` (12 players, the next night gets new questions, pictures come
  through) and `test/browser/trivia-adult.spec.js` (an emoji riddle on screen, 12 names on a shared device).
## Tower Defense: the build bar and carrying on to the next level (2026-11-17)

The maintainer played on a laptop and asked for five things, mostly in `public/towers.html` and `public/towers.js`.

- **The build bar** (`#buildBar`): every tower with its picture, name and price, all the time, under the wave
  button. The old tower list that only showed in `#info` after picking a square is gone; `#info` now only holds a
  picked tower's card or a tip.
- **Both orders work.** Pick an empty square and then a tower (as before), or pick a tower first (it wears a
  turquoise ring) and then a square: every free square glows turquoise, and with a mouse the square under it
  shows the tower and how far it reaches. Esc, a right-click on the map, or picking the same tower again cancels.
  A line above the bar (`#buildHow`) says what to do next. 1-4 builds on the picked square as before, or picks
  that tower first when no square is picked.
- **Afford states:** a tower you can pay for is lit in gold with a glow; one you can't is gray at 45% with its
  price muted, and a tap says how much more gold it needs. The moment one becomes affordable it pops and flashes
  (`.lit`). Checked every frame, redrawn only when the gold changes.
- **The next level.** After the last wave the win card has **Next level: Medium** (or Hard) beside Play again
  (`.next-btn`, added to GameShell's own `.over-top`; the shared end window and GameShell weren't changed). Easy
  goes on to Medium and Medium to Hard, keeping the map's place in its level (Meadow, Canyon, Castle; Frozen
  Lake, Swamp, Volcano). **The score carries on; gold, lives and towers start over** with the new map's own. Hard
  has no next level. Back from a carried-on game asks first, even before its first wave, and **Play again** after
  one starts over from the map it began on.
- **The All levels board (the maintainer's call):** a carried-on game goes on its own board, `all` ("All
  levels"), never on a map's board, so each map's board stays one map only. It saves itself, the way every game
  should: when Next level is taken (so Back never loses it) and when the game ends, and the end card says
  "Saved on the All levels board at #N." instead of offering Save. It's one row per game: the first save hands
  the page a `runKey`, and later saves send `run: { id, key }` to raise that same row (`raiseRun` in
  `arcade/scores.js`; only a fingerprint of the key is kept, in `arcade_scores.run_key`, and the score can only
  go up). A TV, or a guest with no name, gets the end card's usual save instead. **Limits:** one map can give at
  most about 82,400, so a map's board takes up to 100,000 (it was 9,999,999) and All levels up to 300,000
  (`boardMax`). The high scores list has an All levels tab.
- **Out of the way while playing:** the map and level pickers hide once the first tower is built or the first
  wave starts (and for the whole of a carried-on game), and come back when the game ends or on Back to setup
  (`syncSetup`, `body[data-setup]`). The score row moved into the side column beside the map on a laptop and a
  sideways phone. On a sideways phone the map runs from just under the top bar (`.ah-spacer` is 64px there) to
  the bottom, a picked tower's card is two short rows (name with Upgrade and Sell, then its numbers), and the
  tower buttons all have the same shape.
- **Upright phones and tablets** (`(max-width: 899px) and (orientation: portrait)`): the page title steps aside
  while playing, the tips go, the how-to line is one short line ("Pick a square then a tower, or a tower then a
  square."), a picked tower's card floats over the half of the map the tower isn't in (`placeCard`, `.on-map`),
  the bug-report button waits in the top bar's menu, and the page keeps no empty strip at the bottom. On a short
  phone (640 tall) and on a sideways phone during setup, the next wave's monster list steps aside.
- **Map sizes during a wave** (main, then this change): 390x844 327x426 to 354x460; 412x640 171x222 to 272x354;
  412x860 with Chrome's tab row 235x306 to 314x408; 844x390 186x242 to 243x316; 740x360 165x215 to 220x286 (22px
  squares); tablet 768x1024 454x591 to 473x614; laptop 1366x768 445x579 to 492x640.
- **Tests:** `test/browser/towers-build.spec.js` (the bar, afford states, square first, tower first with Esc and
  a right-click, the tip after the first tower, three levels in a row with the All levels row raised in place,
  Play again, the pickers). `fit.spec.js` checks Tower Defense's `#canvas` with 22px squares at least on every
  touch size, the build bar whole on screen before the first wave, a picked tower's Upgrade and Sell on screen at
  every size, and the bug-report button on neither. `test/boards.test.js` covers the board limits and raising a
  run (a wrong key, no key, a lower score and a map's board are all refused). `window.TowersTest` (set the gold,
  win the last wave, find a free square, wait for a run's save) only exists when `navigator.webdriver` is true.

## Nobody types initials for a board anymore (2026-11-17)

The maintainer found some games still asking for three initials at the end, when the board is supposed to show
the profile's name. Whether the boxes showed depended on checks like "is the profile's token there yet", so they
popped up seemingly at random. The initials prompt is gone from every game.

- **Signed in:** the score goes on the board under the profile, which shows its name (or the initials it chose in
  its settings, the `boardShow` choice, which still works) and its avatar. Nothing to type.
- **A guest:** the score goes on the board under the name they're playing under (`ArcadeProfile.name()`, "Guest 7"
  or what they typed), with their avatar if it's one of the arcade's own. It's stored like a profile's name
  (`profile_name` and `profile_avatar`, no `profile_id`), so every board already shows it. A guest with no name at
  all gets "Sign in with ARKS ID to put your score on the board." and no Save button.
- **The server** asks one place who a score goes under: `arcade/board-who.js` (`boardWho`). The shared board
  (`arcade/scores.js`), Wordless (`server.js`), Sudoku, Clueless Crosswords, Tumbler Rumble, Shuffle Scuffle's daily,
  Spin & Solve and Rambler all use it. The `initials` column stays (filled in from the name), so old rows still show
  and the admin's Boards tab still works. A guest's daily key is `n:<name>` (one first finish per name per day).
- **Rambler** keeps the name and avatar with each score (`player_name`, `player_avatar` on `rambler_scores`), and its
  board and ladder show them (`name`, `avatar` in the API; old rows show their initials). A score that made the
  board goes up by itself after the banner. In a room or a pass-around game it goes under the name the round knows
  that player by. `saveMarathonScore` was never called and still isn't: Marathon runs don't go on the board from
  the page, as before.
- **The TV keeps what it did:** the games with the remote's letter picker (the cabinet games, Snake and the other
  GameShell games, Dino Dash, Chess, Sudoku, Tumbler Rumble) still save a TV's score under the initials picked with
  the arrows, since the TV is signed in as itself. The others leave TV scores off the board and now say so without
  mentioning a keyboard for initials. `ArcadeKit.wireInitials(boxes, onEnter, { tv })` only ever shows the boxes on
  a TV; `ArcadeKit.readySave` and `ArcadeKit.saveFields` do the rest for each game.
- How to play, the README and the home page's help say the score goes on the board under your name.
- **Tests:** `test/api.test.js` (a guest's name and avatar on the shared board, Wordless and Rambler, a profile still
  winning over a sent name, no name refused with the sign-in line), `test/sudoku.test.js` and `test/scuffle.test.js`
  (guests by name), and `test/browser/no-initials.spec.js` (signed in and as a guest in Dino Dash, no boxes and the
  name on the board; a guest with no name; Rambler sending the name by itself). The cabinet games', Tumbler Rumble's
  and Spin & Solve's browser tests now check for the guest's name instead of typing letters.

## Sign out signs out of the arcade only (2026-11-15, ARKS ID contract v19)

- **The maintainer's call:** Sign out ends the arcade's sign-in on this device and nothing else. The sign-in
  service and the other apps stay signed in there, and other devices were never touched. `/auth/signout`
  answers `next: '/'` instead of sending the browser on to the service's sign-out page.
- `public/profile.js` notes `arksid.signedOut` before it asks, so the hourly silent sign-in doesn't put the
  person straight back in; signing in again clears it.
- **An adult pass and a profile token now name the arcade's own sign-in** (`key` in `arcade_signins`), not
  the service's session. Signing out here and back in, with the service still signed in, gets a new key, so
  an old pass stays dead. A second record of the same sign-in (the page signing in again by itself) shares
  its key. Existing rows got the key their passes already named, so nothing in use broke.
- Tests: `test/arksid.test.js` (the sign-out answer, and signing back in doesn't revive the old pass) and
  `test/browser/adult-signout.spec.js` (it waits for the arcade's own sign-out now).

## The session before (2026-11-14)

**Finished** (merged and published)
- **#140: one notifications switch for every game, in the profile card,** with the maintainer's wording: the title
  is "🔔 Notifications" with nothing under it while it's off, "You're all set..." once it's on, and "One more step
  in Chrome" the first time. The old per-game card in `push-optin.js` is gone; that file now only answers where
  this device stands and turns notifications on and off for the switch.
- **#145: the maintainer's wording for the lobbies, and three sweeps of everything people read.**
  - The maintainer's lines: "There aren't any Dare Devil lobbies right now. Create one!" (every game with a lobby),
    "Choose your profile, or type your name to join as a guest.", "This game already started, you can join when a
    new lobby opens or you can create your own.", "The host removed you from the lobby.", "Only the player account
    that played this game can save this score." and the train car picture messages.
  - **No "invite" on any screen.** The arcade has no inviting: people create a lobby or join one. The home page's
    row is **📨 LOBBIES FOR YOU**, a selected person's empty seat says SELECTED, and the notification reads
    "Kim started a Chess lobby with you. Get in here!". Names in the code stay (`arcade/invites.js`,
    `/api/invites`, the `arcade_invites` table, the `invite` kind sent to ARKS ID, Words with Family's `invite`
    field and `/invite/:code` routes).
  - **"Device", not "phone",** wherever a line isn't about something only a phone does. "Phone" stays for scanning
    a QR code (the TV's join screens, Phone QR), Android's Chrome settings and an iPhone's Home Screen. The
    controls tables say **Touch screen**, and Rambler's Own Phones is **Own Devices**.
  - **No leftover codes** in the games that have the lobby: the card games' host button said "Get a game code"
    (now "Create lobby") and their pages still carried the old code box; "No game with that code." became "That
    game isn't open anymore."; the home page's help and Know-It-All's How to play name the lobby instead of Host
    and Join. Rambler and Shuffle Scuffle keep their room codes until they get the lobby.
  - **For new text:** no "invite", no code to type outside the TV's QR screen, and "device" unless it's about a
    phone.
- **#146: the maintainer's 64 new jokes.** Eight more in each set (Family, Cheeky, Spicy, Filthy) of Uh-Oh: Part
  Deux (`partdeux/banter.js`) and Spin & Solve (`spinsolve/banter.js`), next to the ones already there and in the
  maintainer's own words. Each file keeps its own quoting (curly apostrophes in Uh-Oh's, escaped straight ones in
  Spin & Solve's).
- **#147: Spin & Solve keeps your game.** The maintainer locked a device mid-game and found the setup screen when
  it was unlocked: the browser had reloaded the page, and the page never remembered which game it was in.
  - The page now stores the game's id on the device (`spin.run.<profile id>` or `spin.run.guest` in
    `localStorage`, never on a TV) and asks the server for it when it loads (`GET /api/spinsolve/run/:id`, which
    now also sends the level and the jokes). It comes back mid-turn, owing a letter, on a round's result or on
    the final results with the score still to save, and says "Welcome back, your game is right where you left
    it."
  - The turn clock stands still while the page is hidden, and a late tick counts for a second at most, so a page
    that slept doesn't wake up out of time.
  - The server keeps an untouched game for 24 hours (it was one hour). An adult game still needs the adult pass
    to come back.
  - Leaving on purpose, saving the score, or a game the server no longer has all forget it. A restart of the
    arcade still ends every game: keeping them in the database is the saved-games work below.
  - Browser tests in `test/browser/spin-resume.spec.js`.
- **#148: an adult pass ends with the sign-in it was made for.** A pass used to work for its full 12 hours whatever
  happened. It now names its sign-in (`ap.<profile>.<expires>.<sign-in>.<signature>`, `arcade/arksid.js`), and
  `passOk` refuses it once that sign-in is gone, so signing out locks the adult levels at once, on that device and
  anywhere the pass was copied to. Signing out also clears what unlocked them in that tab (`forgetAdultUnlocks` in
  `public/profile.js`). A second device signed in as the same adult keeps its own pass. Tests in
  `test/arksid.test.js` and `test/browser/adult-signout.spec.js`.
  - One sign-in can have two records in `arcade_signins` (the 15-day cookie ran out and the page signed in
    again by itself, or Sign in was followed twice), because the sign-in service hands a browser the same
    session id each time. Signing out now ends every record of that sign-in (`endSession`), and so does hearing
    from the service that it's over. A TV that's paired again drops its earlier record.
  - `test/fake-arksid.js` now keeps one session id per browser, the way the real service does. Before, it made
    a new one every time, which is why the tests couldn't see this.
  - Signing out also forgets the seat the tab held in a game room (`*.room`).
  - **#154:** using a pass also asks the sign-in service about its sign-in, in the background, when nobody has
    for three minutes (`checkSoon` in `arcade/arksid.js`), and takes in whatever it says: a sign-in that's
    over ends here too, and a changed role or name arrives. So a sign-in that ended on the service's side
    stops its pass within a few minutes, even from a game left open in a tab that never asks who's signed in.
    A tab still holding an unlock from a sign-in that's over forgets it on its next load and loads once more,
    with the levels locked (`dropDeadUnlocks` in `public/profile.js`); one tap unlocks them again for an adult
    who's signed in. Signing in again in a browser replaces the record its old cookie pointed to. The pretend
    service in the tests gained its own sign-out page.
- **#149: Spin & Solve's limits, ahead of the bigger puzzle bank.**
  - A visitor's ten games are counted the way the rate limiter counts visitors (`ipKeyGenerator`, so a whole IPv6
    network is one), and a full arcade (3,000 games) drops its longest-idle game instead of turning people away.
  - Each level's list of puzzles, and each pack's, is put together once and shared by every game (`pooled` in
    `spinsolve/routes.js`). It's rebuilt when the packs change. Before, every game carried its own copy, which
    would not have fit in memory with thousands of puzzles.
  - Small ones: a level's name has to be a string and is looked up with `Object.hasOwn` (Spin & Solve and the
    card games), a game's
    answers are sent `no-store`, the page only forgets the game it asked about (not one started meanwhile), and
    Words with Family's page decides a game is gone from the 404 instead of the wording.
- **Games that save, Spin & Solve first: a restart ends nobody's game.** The maintainer asked for a game to come
  back after a power cut or a restart with nobody noticing.
  - `spinsolve/game.js` writes a game down after every move through a store that `spinsolve/routes.js` hands it
    (table `spin_games`: the game as JSON, without its list of puzzles), and `restore()` reads them back when the
    arcade starts. A game keeps the name of its list (`poolKey`: `level:kids` or `pack:12`), so the shared list
    is found again; if its pack was deleted meanwhile, it carries on with the puzzle it's on. The tests that load
    `game.js` by itself give it no store, and games then live in memory only.
  - How long a game is kept: a profile's game that has been played, 30 quiet days (the rule from the saved-games
    plan); a guest's game or one with no move in it, a quiet day, as before; a finished one, ten minutes for its
    score. A sweep runs every hour.
  - **The Continue row** on the home page lists a profile's Spin & Solve game that was played and isn't finished
    ("Round 2 of 3, $1,250 so far"), and its link (`spinsolve.html?game=<id>`) opens it on any device. The page
    remembers a game opened that way like any other and tidies the address.
  - A visitor's address is no longer kept with a game: only a fingerprint of it, which is all the ten-games
    share needs, so no address is written to the database.
  - **A real restart in the tests:** `test/restart.test.js` runs from `test/run.js` after the main suites. It
    stops the server the hard way and starts it again on the same database, three times, and checks the games
    come back as they were, an adult game still needs the pass, a finished game still saves its score, and a
    saved game stays gone. `test/unit.test.js` covers the store with a Map, and
    `test/browser/spin-resume.spec.js` opens a game by its address on a device that never saw it.
  - **Still to do for the rest of the plan:** solo Rambler (the timed board and the marathon) and solo Shuffle
    Scuffle are still in memory only, and the action games run in the browser. Every room, Chess, Words with
    Family, Sudoku and Clueless Crosswords come back after a restart.
- **Rambler's and Shuffle Scuffle's rooms come back after a restart, in the middle of a round.**
  - `arcade/room-store.js` (table `saved_rooms`) keeps a game's rooms as text: `saveSoon` writes a room within
    400 ms of a change (ten words in a second are one write), `saveNow` at once, `remove` when it closes, and
    `all()` hands them back at startup. `server.js` writes anything still waiting when it's told to stop
    (SIGTERM or Ctrl+C); a power cut loses at most that last moment.
  - Each game's `rooms.js` has `pack(room)` and `restore()`. What comes back: every seat with its token (so a
    page's live updates reconnect by themselves), names, scores, the words found, the host, the settings, a TV
    as the room's screen, the lobby password of an adult room, and the round. **The clock stood still while the
    arcade was away:** a round gets the time it had left when it was last written down.
  - Rambler's board comes back under the id it had (`boards.stash(built, id)`), so pages keep checking words
    against it. The page's clock follows a round whose end moved.
  - A room is kept as long as before (Shuffle Scuffle 6 quiet hours, Rambler 3), so the lists don't fill up
    with rooms nobody is in. A room that closed stays closed.
  - Tests: `test/restart.test.js` now sets up a Shuffle Scuffle round and a Rambler round, keeps the arcade
    away for four seconds, and checks the seats, words, board, scores and the time left, then plays on and
    restarts twice more. Checked by hand in real browsers too: two devices in each game carried on with no
    reload after the server was stopped for five seconds.
  - **Not done:** a seat still belongs to the tab that took it (a reload in Rambler loses it, as before), where
    the saved-games plan wants it to follow the person.
- **Know-It-All's rooms and the card games come back after a restart too.**
  - Know-It-All (`trivia/rooms.js`): the seats, scores, streaks, the questions, the chat and who's muted come
    back. **A question that was being answered starts over with a full clock** (the maintainer's call from the
    saved-games plan), so this question's answers aren't kept. An answer that was showing is shown again
    before the next question.
  - Uh-Oh: Part Deux and Dare Devil (`arcade/party-tables.js`): a room comes back with every hand, the deck,
    whose turn it is and the chat, and so does a game on one device (its token still opens it). The engines'
    games are plain data, and `test/unit.test.js` now plays 40 Uh-Oh games and four Dare Devil games that are
    written down and read back after every single move.
  - The chat is no longer cleared at startup: `chat.keepOnly(rooms)` keeps it for the rooms that came back.
  - A room that would come back in a state that can't be shown (no question behind its phase, no host, an adult
    level with no password) either goes back to its lobby with everyone in their seat, or isn't brought back.
  - **Live updates start again by themselves behind a proxy** (`public/live.js`, on the six pages with rooms).
    A browser's EventSource tries again on its own when the connection drops, but gives up for good when it's
    answered with an error page, which is what a reverse proxy sends while the arcade restarts. Each page now
    checks whether its game is gone (404 or 403: back to the setup screen) and otherwise starts the updates
    again every two seconds until the arcade is back. Rambler gained `GET /rooms/:code` for that check, and now
    leaves a room that's gone the way the other games do.
  - Tests: `test/restart.test.js` adds a Know-It-All room in the middle of a question and both card games in
    the middle of a hand (a room and a one-device game each), compared field by field before and after;
    `test/browser/live-retry.spec.js` answers a room's live updates with a 502 for a while and checks the page
    keeps trying and carries on.
- **What a review of the lobby and saved-games work changed** (in #156 to #160):
  - **Nothing read back at startup can stop the arcade from starting.** Spin & Solve checks a saved game field
    by field before it's let back in (`sound()` in `spinsolve/game.js`), and each game's rooms are put back
    together one at a time (`store.restoreEach()` in `arcade/room-store.js`). A row that isn't a game or a
    room anymore is left out, said in the log and removed.
  - **A room's clock closes its room when it fails** (`arcade/room-clock.js`, used by Rambler, Shuffle
    Scuffle and Know-It-All), instead of stopping the whole arcade and reading the same room back at the
    next start.
  - **Spin & Solve:** a game only gets its list of puzzles back when the list is still the level the game
    was started on. A signed-in player's ten games are counted by profile and a guest's by address (30 since 2026-12-24), and a
    game nobody has made a move in makes room first, so a guest's new games never push out a game kept for
    a person. A game opened by its address (`?game=`) is asked for before it takes the place of the game a
    device remembers.
  - **Words with Family:** one person can have five lobbies waiting at once (`MAX_WAITING_PER_HOST`),
    because a waiting lobby is listed for everyone. The limit of 30 unfinished games is unchanged.
    A lobby nobody joined is cleared after one quiet day (`KEEP_UNJOINED`; one that someone joined still
    waits two weeks), and the test suite runs the cleanup through a test-only `POST /test/sweep`.
  - **No links (the maintainer, 2026-11-15):** "You either join a game by looking for one in the Lobbies,
    or you scan a qr code, there is no invites, or links or codes." Words with Family's waiting screen
    shows only its QR code: the address and Copy the link are gone, the QR picture's description no
    longer carries the address (`public/arcade-qr.js`), and How to play describes Create a game lobby.
    **For new text and screens:** nothing shows or copies a way into a game. The lists and a QR code are
    the only ways in.
  - **Rambler:** joining has a limit on tries (40 in ten minutes from one address), like every other lobby
    that takes a password. Changing one setting in a lobby leaves the others alone (the page sends one at a
    time, and the ones it left out used to go back to where they started).
  - **Tests:** `test/limits.test.js` runs on a server of its own, after everything else, because a limit
    lasts as long as its server does; it checks all five lobbies that take a password. `test/restart.test.js`
    writes damaged rows into the database while the arcade is stopped (five Spin & Solve games, sixteen
    rooms and tables) and checks the arcade starts, leaves them out and clears them away. The restart hook
    takes `{ downMs, whileDown }`.
- **Known flake:** `test/clueless.test.js` "New board ... gives a different crossword, not today's" fails once
  in a great while, when a random mini crossword happens to be today's. It passes on a rerun.

- **#151:** Bucket Drop is played one way (big cups, fast): no settings, no setup screen, one board. **#152:** a host
  can switch a lobby to an adult level at any time, and everyone the arcade doesn't know to be an adult is moved
  out and told why. **#153:** Spin & Solve has 4,200 built-in puzzles, most of them plain text in
  `spinsolve/bank/<level>/`.
- **#155: nobody is picked, and nobody is told. Lobbies are found in the lists.** The maintainer's rule: someone
  creates a lobby, and everyone else finds it and joins. So the choosing is gone, not only the word "invite":
  - **No "Who can join".** Chess, Know-It-All, Uh-Oh: Part Deux and Dare Devil always make a lobby anyone at the
    arcade can join. The list of people to choose from, the SELECTED seat and the notification to the people
    chosen are gone, with `arcade/invites.js`, `/api/invites` and Chess's `/rooms/:code/invite`. A request that
    still sends `who` or `allowed` gets an ordinary lobby.
  - **One list on the home page,** titled **📨 LOBBIES** (it was 📡 JOIN A GAME). The row of lobbies "for you" is gone.
  - Nothing sends the `invite` kind of notification anymore (`arcade/push.js`). The `arcade_invites` table is
    left in the database, unused.
  - **Icons:** Create a game lobby has three people and a wrench; the two devices sit by the
    Multiplayer-Multiple devices heading in Chess. "Multiplayer-Single device" is now "Multiplayer-Shared device".
  - **The maintainer's wording** from the same review is in: the home page's help, "This game isn't available.",
    "Game has already started.", the TV lines, "Sam was removed.", the lines for a lobby that turns adult,
    "right where you left off", and nothing under 🔔 Notifications whether it's on or off. The TV's pass-around
    choices say device (only the sentence about scanning says phone). The admin page hides its PIN notes and
    the unlock button when sign-in is on, since nobody has a PIN then.
- **#156: Words with Family has the lobby.** "New game with the family" and its list of people to choose from are
  gone. **Create a game lobby** asks how many players (2 to 4) and which words count, and the lobby shows in Words
  with Family's own **List Hosted Games**, in the home page's Lobbies list, and as a QR code and link.
  - `createOnline({ host, seats, dictionary })` always makes a waiting game with only its host; `lobbies(profile)`
    lists them; `GET /people` is gone; the link's routes are `/lobby/:code` and `/lobby/:code/join`. A request
    that still sends `invite` gets a lobby with nobody put in it.
  - Nobody is told that a lobby opened. When the seats fill and the game starts, whoever is first gets the
    maintainer's "Everyone's ready, the game started. You're first!" (unless they're the one who just joined).
  - A host's own waiting lobby is in their Continue row ("Waiting for players").
  - Tests: `test/crisscross.test.js`, and `test/browser/crisscross-lobby.spec.js` for two people in real browsers.

- **Rambler and Shuffle Scuffle have the lobby, and no game has a code to type or to read.** This finishes
  the maintainer's rule ("no choosing players as a host, no invites, no code for someone to join").
  - **Shuffle Scuffle:** 📡 Host and 🔗 Join (with its code box) are now **Create a game lobby** and **🔎 List
    Hosted Games**. The list shows every Shuffle Scuffle lobby; tapping one opens a card with who's in, the
    settings and the status, and Join. A game that's going is listed with its round ("Game started · round 2
    of 5") and the button reads "Join game in progress?".
  - **Rambler:** Own Devices is now a **Multiplayer-Multiple devices** heading with **Create a game lobby** and
    **List Hosted Games** under it (the wording and the icons are Chess's). "Join someone's room" and its
    code box are gone. A lobby in the middle of a round can be joined, as it could with a code. Leaving a lobby
    that was joined from the list goes back to the list.
  - **No code on any screen.** The lobby says whose it is ("Your Rambler lobby", "Sam's Shuffle Scuffle
    lobby"), and Rambler's round says "Sam's lobby" where it said "Room ABCD". The TV's lobby in Know-It-All,
    Uh-Oh: Part Deux, Dare Devil, Shuffle Scuffle and Rambler shows the QR code to scan and no four-letter
    code, since there's nowhere left to type one. The address that used to sit under the QR code is gone
    too, because it carried the code. The home page's list shows no code for any game (`NO_CODE` is gone
    from `public/hub.js`), and a row whose button is long ("Join game in progress?") puts the button under
    the text on a narrow screen.
  - A link with `?join=CODE` (the TV's QR code, or the home page's list) opens that lobby's card. If it's
    gone, the page opens List Hosted Games and says "This game isn't available. Here are the ones that are."
  - **Server:** `GET /api/scuffle/lobbies` and `GET /api/rambler/lobbies` (`lobbies()` in each `rooms.js`),
    which `arcade/lobby.js` now reads instead of reaching into the rooms. A room that's going is `live` on
    the home page's list (it was `open` for Shuffle Scuffle and `playing`, with no way in, for Rambler). The
    codes still exist, as a lobby's name in links, QR codes and the API.
  - **A lobby switched to the unfiltered words moves out everyone the arcade doesn't know to be an adult,**
    like the card games (`moveOutForAdultWords` in both `rooms.js`). A seat keeps its `adultSignin`, asked
    again at the switch. The page that's moved out gets the maintainer's line ("The host switched the game mode
    to adult, you have been removed. Only Adults can join."), and everyone still in reads who was removed (a
    `notice` in the room's state for 15 seconds, since these lobbies have no chat). Neither lobby has a
    button for the word list yet, so today this only happens through the API.
  - **Fixes found on the way:** Know-It-All's list sent `count` twice, so its rows showed the number of
    questions where the number of players belongs ("10/12" for one player). The second is now `questions`.
    The home page's list had no place for `live` in its sort order. In Uh-Oh: Part Deux and Dare Devil the QR
    code showed up on a device's lobby a moment after it was hidden (drawing it finishes late), until the next
    update; it's only drawn for a TV's lobby now. The home page's line for an empty list named a Host button
    that no game has anymore, and now says Create a game lobby.
  - Rambler's list says when a lobby is between rounds (`between`), so its card doesn't claim a round is being
    played.
  - `GAMES[game]` in `arcade/scores.js` and the jackpot's game name are looked up with `Object.hasOwn`.
  - Tests: `test/scuffle.test.js`, the rooms part of `test/api.test.js`, `test/tv-party-arksid.test.js` (an
    adult signed in stays, a kid and a guest are moved out, and an adult who signed out first is moved out
    too), and `test/browser/words-lobby.spec.js` (three devices in each game, and the switch).

**Next up** (the maintainer's order)
1. A button in the lobby for the host to change the word list in Rambler and Shuffle Scuffle (the server
   takes it already), if the maintainer wants one.
2. Games that save, the rest: a game in progress is kept in the database, so a restart of the arcade brings
   every game back where it was. The party games, the solo word games (Spin & Solve first), the action games.
3. The notification bell in the waffle menu, once ARKS ID keeps the list.
4. Previews before building: kick and ban for hosts, 8-Bit avatars, more easter eggs.
5. No-scroll layouts for the remaining games (Rambler's old header converts first), then the small repairs
   (a same-origin check on `/api` writes, Rambler's guest photos).

## The session before (2026-11-13, afternoon)

**Finished** (merged and published)
- **The lobby for Know-It-All (#135) and Uh-Oh: Part Deux and Dare Devil (#136):** Create a game lobby, List Hosted
  Games with a details card, Who can join, Ready, chat with emoji, Mute and Remove Player, no codes except on the
  TV. The card games share `public/party-lobby.js`. A security review found three things, all fixed: one seat per
  profile, a family lobby can't turn adult once people are in, and leftover chat and invites are cleared at startup.
  API tests in `test/party-lobby.test.js`. A card game can't be joined once dealt.
- **#137: Spin & Solve runs on the server** (`spinsolve/game.js`): the wheel, the letters, the answer and the total.
  The page only sees blanks, the shared board refuses a Spin & Solve score from a page, the family puzzles moved to
  `spinsolve/kids-puzzles.js`, and a game saves only to the profile that started it.
- **#138:** Tower Defense's panel sits beside the map on a computer. **#139:** the Cheat codes box is gone; the
  characters sit under INSERT COIN on a phone and dance after 20 idle seconds. **#141:** Bucket Drop has a board
  per Cups and Speed pair (old scores moved by their detail). **#142:** pictures for the Train Station's cars (admin
  page, stored in settings). **#143:** built against ARKS ID contract v16 (see the ARKS ID section).

**Waiting on the maintainer** (rollup: https://claude.ai/artifact/4X2aey17RQfyn9Dv5zkeo1): what Remove Player means
(blocked until the lobby closes, recommended), whether Spin & Solve's public puzzles matter for the board, the
notification center preview, the TV screen saver questions, the Hub chat questions, ARKS ID's Discord settings
screens, the jokes.

**Next up:** Rambler's no-scroll layout (convert its old header first), and the lobby for Rambler and Shuffle Scuffle.

## The session before (2026-11-13, morning)

**Finished** (all merged and published)
- **#124: the round 4 top bar** on every page: even 30px buttons (28 on a phone), the logo first, a gold
  trophy next to Back on game pages, and a waffle menu next to Admin that holds sound and music in one,
  full screen, each game's own extras and, on a phone, How to play. **`mist.js`**: a slow mist of pink,
  violet and turquoise behind every page, through the logo and the waffle (#131 moved its layer last).
- **No scrolling while you play:** Words with Family (#125), Sudoku and Clueless Crosswords (#126), and
  Snake, Block Drop, Brick Breaker and Tower Defense on phones through the shared `fitCanvas` (#129).
- **#123: the Chess lobby**, reworked to the maintainer's storyboard: no codes, Create a game lobby, List
  Hosted Games with a details card, Who can join (anyone, or only the people picked), Ready before the host
  can start. Reviewed for security before merging; its four findings were fixed in the PR.
- **#127: small fixes:** Dino Dash's pause, Dino no longer asking a profile for initials, the arcade's own
  question card (`ArcadeBack.ask`) instead of the browser's confirm box, Tumbler's old scores off the
  Boards tab, and two steadier tests.
- **#128:** Clueless Crosswords keeps a profile's letters on the arcade, like Sudoku.
- **#130:** a full emoji picker (about 1,150) in the lobby and game chat, made from Unicode.
- **#132:** Chess rows on Join a game show no code.

**Waiting on the maintainer** (previews ready): the notifications switch in the profile card, a batch of
new jokes, removing the cheat-code section, and the Discord notifications questions.

**Next up:** Tower Defense's tower panel beside the map on a computer, then the no-scroll look for the
remaining games (Chess, Know-It-All, Spin & Solve, Rambler, the party games, Big Swing on a phone).

## The session before (2026-11-10)

**Finished**
- **#113: the maintainer's wording** went into the rank lines ("You're #1 for today, and #3 overall!"), the profile
  PIN errors ("Incorrect PIN. 3 attempts left before profile locks for 15 minutes."), Words with Family ("Choose",
  not "Tick"), the pause cover in Sudoku and Clueless Crosswords, the Join a game note, the sign-in card and the
  Launcher's How to play. In Tumbler Rumble the gold spot is a **lock** and a pop on its stripe is a **perfect pop**.
  The code keeps its old names (`pins`, `bullseyes` in the engine, the API and the tables); only the words
  players read changed.
- **#115: Tumbler Rumble's dial.** The thing the light races around is a dial (the maintainer's word), in How to
  play, the home card and the README.
- **#114: the Continue row on the home page.** `arcade/continue.js` lists a profile's unfinished games: Words with
  Family games (the ones waiting on your move first) and today's Sudoku and Clueless Crosswords puzzles that were
  started, each with a Play button. The server works out who is asking from the profile token, so it only ever shows
  your own. The row hides when there's nothing in progress. Sudoku and Clueless Crosswords open straight to a level
  from a link (`sudoku.html?level=hard`). The wording is the maintainer's: "Sudoku, today's Easy Challenge" and
  "4:12 played so far" (a time always says whether it's played or left). Tests in `test/continue.test.js` and
  `test/browser/continue.spec.js`.
- **QI in Words with Family was the rule working.** The message was that a word has to join onto tiles already on
  the board. QI counts on both lists, and `test/crisscross.test.js` covers both cases. Nothing changed.

**In progress**
- **Games that save.** The Continue row was step 1 of the plan, which waits for the maintainer's markup. Decided so
  far: every game saves, the row shows only your own games, an unfinished game is kept for 30 days, a guest's save
  stays on the device, Know-It-All starts an interrupted question over, and a game picked up from a save counts on
  the boards like any other. The steps after this one: Chess, then the other room games, the solo word games, and
  the action games.
- **The trophy page** (a trophy in the top bar that opens every leaderboard, with a Trophy Shelf): the mockup is
  approved and nothing is built yet. Three questions are open: whether kids see that adult boards exist, which
  boards Words with Family gets (it has none today), and how Today and Overall switch when only the daily games
  have a Today board.
- Moving tiles (#111) is published but not tested on a phone by the maintainer yet.
- A flaky test: Clueless Crosswords' "New board (another free start) gives a different crossword, not today's"
  failed once in CI and once locally, and passes on a rerun (two random crosswords can match by chance).

**Next up**
- A design for how people play together: a lobby where joiners wait, and a chat. Design first, nothing built.
- A mockup of the layout with no scrolling to reach the board or the buttons.
- A batch of better jokes for the maintainer to read, and a preview of the home page without the cheat-code section.
- Building the trophy page, and Clueless Crosswords keeping its letters on the server so they follow you to another
  device the way Sudoku's squares do.

## Playing together, step 1: Chess's lobby, invites, chat and saving (2026-11-11)

From the maintainer's play-together design and the mockup they approved. Chess is first because
it's the simplest room and step 2 of games that save, so both land together. Later steps bring the same lobby to
Know-It-All, the party games, Rambler and Shuffle Scuffle.

- **Shared pieces** for every game with rooms:
  - `arcade/invites.js` (table `arcade_invites`): a host invites profiles by name. Each gets a notification (with
    ARKS ID on, through `push.tell`) and a row in **Invites** at the top of the home page (`GET /api/invites`, answered
    only for the profile token asking). `GET /api/invites/people` is the list to choose from. A game registers a check
    (`register(game, fn)`) saying whether a room is still open to that person. Invites go when the person gets in, the
    room closes or starts, or after 3 days. Everyone on the list is checked before anyone is invited, a repeat invite
    to the same room only notifies again after 10 minutes, and one profile can invite at most 20 people an hour.
  - `arcade/room-chat.js` (table `room_chat`): the chat, kept with the room (its newest 200 messages) and cleared
    with it. In family rooms every
    word on `blocklist-kids.txt` or `supplement-adult.txt` is starred out (first letter kept), with the usual endings
    on stems of 4+ letters; the kids allowlist wins, and `shot`, `lit` and `wang` are allowed. 200 characters, 5
    messages in 10 seconds per seat, and the host can mute someone.
  - `public/lobby-ui.js` and `lobby-ui.css`: the seats, the people to choose from, and the chat on the page.
- **Chess** (`chess/rooms.js`): a room starts in its lobby. The host chooses the color (White, Random or Black) and
  starts once someone's in; colors are settled at the start. Rooms are saved in `chess_rooms` on every change and
  read back at startup. A seat taken with a profile belongs to the profile: `POST /rooms/:code/seat` (or joining
  again) gives it back on any device, and `chess.html?room=CODE` opens it from an invite or the Continue row. Only a started game with moves between two
  profiles is kept 30 quiet days; a lobby, a guest game, a game with no moves and a finished game go after a quiet day
  (the guardian's review: otherwise rooms could be started to fill the 300 cap for a month). A profile can be in 5
  unfinished games, an address can host 10. The host can remove someone from a lobby seat. The sweep also deletes chat
  and invites whose room is gone. When it becomes your move and you aren't looking at the game, your phone is told.
  Join a game lists only lobbies.
- **Leaving a two-phone game no longer resigns it.** It's saved, so Back and Back to setup just leave, and it waits in
  Continue. Leaving a lobby gives up the seat; the host leaving closes the room.
- **Tests:** `test/chess.test.js` (the lobby, invites, the Invites row, host-only settings, the chat, its filter, mute,
  the burst limit, seats following a profile, Continue, leaving) and `test/browser/chess-lobby.spec.js` (two browsers:
  host, join from the link, chat both ways, start).
- **The maintainer's second round (2026-11-12), from the storyboard:** no codes and no share link. Choose game mode lists
  VS Computer, Multiplayer-Single device, and under Multiplayer-Multiple devices, Create a game lobby and List Hosted
  Games. **Who can join** is anyone at the arcade or Only People Selected (`settings.who`, `settings.allowed`; the
  people picked are invited at creation, and `rooms.lobbies(profile)` and `/api/lobby` only list it for them). Tapping
  a lobby shows its details before joining. Whoever joins taps **Ready!** (`POST /rooms/:code/ready`), and the host's
  start only works once everyone is ready (`allReady` in the snapshot). Open seats animate their dots. All the wording
  is the maintainer's, from the storyboard's Copy all.
- **Not yet:** the wording waits for the maintainer's rewrite, and a restart test (the rooms are read back at startup,
  but no test restarts the server).

## No PIN screen anywhere for adult levels (2026-11-17)

The maintainer picked Unfiltered in Rambler and got a PIN screen saying "Enter the PIN." Nobody has a PIN for adult
levels (the server stopped taking one on 2026-11-11), but every game still opened its old PIN screen and let the
pad fetch the adult pass behind it, and Rambler's screen ignored the pass and asked for digits.

- **`AdultPass.get()`** (in `public/pin-pad.js`) asks `/api/arksid/adult-pass` for this device's pass, with nothing on
  screen. Everyone gets one but a kid's or a teen's device, which gets the server's "not on a kid's account" line.
- **Every game calls it straight away** when someone picks an adult level (Wordless, Rambler, Words with Family,
  Shuffle Scuffle, Spin & Solve, Know-It-All, Part Deux, Dare Devil). The PIN screens (`pinView`, `adultOverlay`) are
  gone from their pages. A refusal shows as a short message and the level stays where it was.
- The TV's setup line says an adult approves it on their phone (ARKS ID has no PINs), and Tumbler Rumble says lock,
  never pin, on screen.
- **Test:** `test/browser/adult.spec.js` picks Unfiltered as a guest in Rambler and Shuffle Scuffle and checks it turns
  on with no PIN or password box.

## Adult levels need ARKS ID, and the adult PIN is gone (2026-11-11)

The maintainer asked for the adult unlock to be the ARKS ID login, so there's no PIN to guess.

- **`arcade/adult-pin.js`**: `matches()` only accepts the signed adult pass a grown-up's ARKS ID sign-in gets
  (`arksid.passOk`). Without ARKS ID nothing matches, so every adult level, theme, deck and word list is off.
  `status()` always says `set: true` (so the games show their unlock screen) and `arksId` says which way it goes.
  `set()` refuses. The header and field are still called `X-Adult-Pin` and `pin`, names kept from the PIN days.
- **`ADULT_PIN` is gone** from `.env.example`, both compose files, `docs/SETUP.md` and the README. An old value in `.env`
  is ignored, with a note at startup. The admin page's Adult PIN card is now a read-only "Adult levels" note.
- **The PIN pads** (`public/pin-pad.js`): every pad is an adult one unless attached with `{ profile: true }` (the
  profile PIN in `profile.js`). With ARKS ID it fetches the pass as before; without it, it says adult levels need ARKS
  ID. The games' hints and How to play say "for grown-ups signed in with ARKS ID" instead of "enter the adult PIN".
- **Tests:** the suite runs most games without ARKS ID, so `test/run.js` sets `TEST_ADULT_PASS`, a pass that only
  works under `NODE_ENV=test` (`test/unit.test.js` checks it's refused otherwise). A typed PIN could be guessed, so
  it's gone; the pass is signed by the server.

## The admin page: straight in for an ARKS ID admin, and the ARKS look (2026-11-11)

The maintainer's call, the same in all three ARKS apps, from an approved mockup.

- **The way in** (`arcade/admin-session.js`): with ARKS ID on, someone signed in with an ARKS ID admin account is
  straight in. `/api/admin/session` gives them an admin cookie marked `viaArks` (12 hours, renewed each time the
  page opens), which never counts on its own: `requireAdmin` and the new `isAdminNow()` (theme lists, photos, the
  Comm Center's limits) ask ARKS ID again, and the quick `isAdmin()` ignores it. Signing out of the arcade
  (`/auth/signout`) and the admin page's Exit clear it. Recovery, and the only way in without ARKS ID: `ADMIN_PIN`
  (new, optional, 6 digits) on a PIN pad, or `ADMIN_PASSWORD`, through `/api/admin/login` (`{ pin }` or
  `{ password }`). Wrong PINs, passwords and `X-Admin-Token` headers share one count: 10 from one address pauses it
  for 15 minutes, and 30 from anywhere in an hour pauses everyone for 15 minutes (so a made-up address on every guess
  doesn't help). Recovery opening the page, and the overall pause, ping Discord. Admin writes and the login refuse a
  request from another site (`kit/security.js` `sameOrigin`).
- **The cards** (`public/admin.html`, `public/admin.js`, `public/admin-look.css`): anyone else gets the not-the-admin
  card ("U n0 1337, 4DmiN", Oops, back to safety, and "I'm the admin, but I can't get in"). Its picture is
  `brand/not-admin.jpg` on the server (`notAdmin` in `/api/custom`'s brand list), never in this public repo; without
  it the card shows a lock. The link opens recovery: the PIN pad, "Use the password instead", and after a wrong
  password a Click Here card linking to `docs/SETUP.md`'s `.env` section. Without ARKS ID, recovery shows right away.
- **The look:** the shared top bar (`topbar.js`) with Admin lit in turquoise, the tabs as a side menu grouped into the
  arcade and game content (a swipeable strip on a phone), the sections as cards. Every tab's contents are unchanged:
  every id the admin scripts use is still on the page (checked before and after). The Lock button was inside the
  Wordless tab only; it's in the side menu now, as **Exit to the arcade** for an ARKS ID admin and **Lock admin panel**
  for a recovery visit. The banner stays above the cards.
- **Tests:** `test/arksid.test.js` (an ARKS ID admin straight in, a kid turned away, recovery with the PIN, signing out
  ending it, the shared pause, another site refused),
  `test/browser/admin-gate.spec.js` (the cards, Click Here, every tab, Lock).

## The trophy page (2026-11-10)

Built from the mockup the maintainer approved, with their answers to its three questions.

- **The trophy** sits beside who's playing in the home page's top bar and opens `trophies.html`. Its pink number is
  how many leaderboards the person playing is in 1st place on (`GET /api/trophies?summary=1`, painted by `public/hub.js`).
- **The page** (`public/trophies.*`): the Trophy Shelf (boards you're #1 on, top 3 on, and on), your closest climb
  (the smallest real gap to the score right above yours, with Go get it), filters (Every game, Only mine and the four
  kinds of game), and one card per game with its boards. A board opens to its top 10 with a Play button. A guest sees
  every board but no shelf.
- **The server** (`arcade/trophies.js`, `GET /api/trophies`) reads every board straight from its game's table and
  works out "you" from the profile token, never the address. Ranks count scores strictly better than your best, the
  same as the games do. Rambler's boards are the 4x4, 5x5 and Marathon top tens; Wordless leaves out adult themes,
  like its own board.
- **No leaderboard is locked** (the maintainer's call, 2026-11-11). Know-It-All's and Spin & Solve's Adult boards used
  to need the adult PIN to read; now `GET /api/scores/:game` serves them like any other board, both games show the
  board switch to everyone, and the trophy page lists them open. A board only shows names, scores and dates. Playing
  the adult levels still needs the PIN, and adult #1s are still never posted to the Comm Center. Wordless still leaves
  adult themes off its board, because those rows carry the theme's name.
- **Today and Overall:** only the daily games (Sudoku, Clueless Crosswords, Shuffle Scuffle, Tumbler Rumble) get the
  switch, on their own card (the maintainer's pick). The shelf counts Overall.
- **Words with Family's boards:** Games won, Best game score and Best single word, shared by everyone with nothing
  locked or hidden (the maintainer's call, including the unfiltered list's words). `crisscross/results.js` keeps one
  row per profile per finished game (`crisscross_results`), written when `save()` sees a game end, because a game's
  own row can be cleared later. Games that finished before it existed are filled in once at startup (setting
  `crisscross_results_filled`). Bots and players without a profile aren't on these boards.
- **Tests:** `test/trophies.test.js` and `test/browser/trophies.spec.js`; `/trophies.html` is in the browser page list.
- **The admin can take a Words with Family result off** (2026-11-11): the Boards tab lists
  Words with Family with Best single word and Best game score (`arcade/score-admin.js`). Removing a result moves it to
  `removed_scores` like any other score, which takes it off all three trophy boards at once, Games won included, and
  Put back restores it. For that, `crisscross_results` now has its own `id` (the first version was keyed only by game
  and profile); a table made the old way is copied into the new shape once at startup.

## Words with Family's word rules and moving tiles (2026-11-09)

- **#107** (setup screens and the end-of-game pop-up, below) was approved and merged.
- **#109 and #110: Words with Family's word rules were checked.** The word list is ENABLE1 (`words/enable1.txt`,
  public domain). The move rules were already right: the first word covers the star, later words join the board,
  one line with no empty gaps, every word made (crosses too) has to be real and the error names it, and bonus squares
  count only under new tiles. Tests for each now sit in `test/crisscross.test.js` ("words that touch other words").
  `words/supplement-all.txt` adds words ENABLE1 is missing because it stops around 2000: QI, ZA, KI, OI, EW, OK and
  about 90 everyday words (emoji, selfie, podcast). They count on both lists in every word game. The official
  Scrabble lists are licensed, so they're never bundled; the maintainer's rule is to add any real word that gets
  turned down. The all-seven-tiles bonus stays 40 (the maintainer's call).
- **#111: tiles you put down can be moved.** Press and hold one (300 ms, `hookCell` in `public/crisscross.js`) to
  drag it to another square, onto another of yours to switch them, or onto the rack to take it back. Dropping or
  tapping a new tile on one you put down sends that one back to the rack. Browser test in
  `test/browser/crisscross.spec.js`. The hint and How to play use the maintainer's wording.
- **#108:** Dependabot's express-rate-limit patch.

## Setup screens for the cabinet games, and the end of a game pops up (2026-11-08)

The maintainer asked for both after playing.

- **(Replaced on 2026-11-19 by the end window at the top of this file: no Look at the game or 🏁 Results
  button anymore.)** **The end of a game pops up over the page** instead of opening above the board and pushing it down. It's done in
  one place for every game: `ArcadeEnd` at the bottom of `public/topbar.js` lifts any `.over-panel` or `#overPanel`
  out of the page while it shows (`.end-pop` in `arcade-ui.css`), dims the page behind it, and adds **Look at the
  game**, which puts it away so the final board can be seen, with a **🏁 Results** button to bring it back (Escape
  does the same). The games still just show and hide their panel. That covers every GameShell game (Snake, Block
  Drop, Brick Breaker, Tower Defense and the five 3D cabinet games), Tumbler Rumble, Dino Dash, Sudoku, Clueless
  Crosswords, Words with Family and Shuffle Scuffle. The party games and Chess already ended in a pop-up. On a TV the
  panel keeps its place in the TV layout.
- **The 3D cabinet games open on a setup screen** with their settings and a big Start (`cab-frame.js`,
  `.cab-setup`), like the arcade's other games, and the settings never show while the game is played. Back, or the
  new **Back to setup** on the game-over panel (GameShell's `onSetup`), returns there. Big Swing has no settings, so
  it starts as before. The 3D is set up before the setup screen takes the page, so the stage has a size.
- **The Launcher's test settings are gone:** after every roll the gates open and the ball rolls back, and the TV
  camera is the only view (After a roll and View were for testing). Start at stays.
- **The Racer's gas is Always on to start with** (Touch was already Tap like the keys). A device that picked Hold to
  go keeps it.
- **Tests:** `test/browser/end-buttons.spec.js` checks the panel pops up, the board doesn't move, and Look at the game
  and Results work; the cabinet game tests check the setup screen comes first and goes away on Start.

## Notifications when it's your turn in Words with Family (2026-11-07, contract v15)

The maintainer asked for a notification on the phone when the other player has moved, that opens the game when
tapped. It's sent by ARKS ID (its contract v15, which this arcade is now built against), so later games and the
other apps can use the same thing. The README's Words with Family section has how it works for players.

- **Who's told** (`crisscross/games.js`, "telling people"): `save()` takes the profile whose move it was, and when
  the turn moves on to someone else in an online game, that person is told what happened ("Kim played QUIZ for 34
  points. You better come to win!", in the maintainer's own words). Starting a game tells everyone invited. The title is "Words with Family", the link is
  `/crisscross.html?game=<id>` and the tag is `ww-<id>`. The unfiltered list's words are left off. Nothing is sent
  for the end of a game (the maintainer picked turns and invites only), and there are no quiet hours (the
  maintainer's call).
- **`arcade/push.js`** passes the phone's subscription to ARKS ID with the person's session, and asks it to send to
  the ARKS ID account linked to a profile. Sending happens in the background, never throws, and a profile without an
  ARKS ID account is skipped. `games.setNotifier()` is only wired up with ARKS ID on.
- **The browser:** `public/push-optin.js` (its own card until #140 moved turning them on to the profile card's
  switch, and `ArcadePush.clear(tag)`, which Words with Family calls when a game opens) and `public/sw.js` (shows a notification; a tap opens or reuses a window on this arcade only). The
  install manifest's `display` is now `standalone`, because an iPhone only gives a Home Screen app notifications when
  it opens full screen; added to a Home Screen, the arcade now opens without the browser's bar on every phone.
- **Signing out stops them:** `/auth/signout` asks ARKS ID to drop this phone's subscriptions for that person
  (unsubscribe without an address) before the sign-in ends. ARKS ID also drops them on Sign out everywhere, a PIN
  reset, and when a device is signed out, moved or forgotten. Turning them on and off is limited to 30 times in 10
  minutes from one address, and ARKS ID limits each person too.
- A private or incognito window can't get notifications at all (Chrome refuses), and the switch says so in plain
  words.
- **Tests:** the ARKS ID suite (`test/arksid.test.js`, against the pretend ARKS ID, which gained the push calls):
  turning them on and off, a signed-out phone refused, an invite and a turn telling the right person with the right
  words and link, a move still working when sending fails, no notifications for a game against the computer, and
  signing out stopping them.

## Disco Drop, Roll Royale and Moonshot taken out (2026-11-07)

The maintainer asked for all three to go, now that the 3D cabinet games took their places (Bucket Drop for Disco Drop,
the Launcher for Roll Royale, Big Swing for Moonshot). Their pages, rules, server routes, music, TV styles, tests and
docs are gone, and so is every place a game is listed (the home page and QR picker, `arcade/home-games.js`, the Comm
Center's game list, `NAMES` in `arcade/switches.js`, feedback, the dust sign, the hub's Play links and the admin's
post picker). Git history still has every file.

- **Old scores stay in the database.** The server no longer touches `discodrop_*`, `royale_*` or `moonshot_*`
  tables, and `arcade/score-admin.js` skips their `_scores` tables so they don't come back on the Boards tab as
  "a game added later" (`test/boards.test.js` checks this).
- **Labels kept on purpose:** `public/admin-arcade.js` and `public/admin-stats.js` still know the three names, so
  old feedback and old visits in the stats read properly.
- **Bucket Drop:** "PRESS" on the time dial was wider than the ring and its P ran off the edge; it's now drawn
  smaller than the countdown numbers so the whole word fits.

## ARKS Racer, the fifth 3D cabinet game (2026-11-07)

Its id is `racer` (page `public/racer.*`, game `public/cab-racer.js`, accent hot pink `#ff2ec4`, emoji 🏎️), built from
the approved mockup with all eight tracks, Tap and Slide steering, the steering bar and the soft underglow.

- **Times on the shared board:** `arcade/scores.js` games can be `lowerIsBetter` (sorted fastest first, ranked by
  how many are faster, and the Comm Center's #1 post says "62.35 seconds") and have a `min`. GameShell takes `format`
  and `lowerIsBetter` (the panel, the device's best and the list show the time), and `ArcadeKit.renderScores` and
  `loadScores` take a `format`. Every other game is unchanged.
- **Boards:** one per track, keyed by the track's id. Times are thousandths of a second; under 30 s or over 85 s is
  refused (see the README for why). A race that runs out of time shows no score and can't be saved.
- **On a TV,** OK is the gas (`tvEnter` in the game, which cab-frame.js passes to TvPlay), and a controller's A and
  right trigger are the gas too.
- **Tests:** `test/cabinet.test.js` (fastest first, ranks, the min and max, one board per track) and
  `test/browser/racer.spec.js` (the gas moves the car, a held tap on the right steers right with the bar showing,
  and a finished time reads "0:55.12" and saves to that track's board, shown as a time).

## ARKS Train Station, the fourth 3D cabinet game (2026-11-07)

Its id is `train` (page `public/train.*`, game `public/cab-train.js`, cast `public/cab-cast.js`, accent purple
`#8a5cff`, emoji 🚂), built from the approved mockup with its 10 levels, the tunnel on the top right, the Blacklight
look and the cast's run-overs, balloons, ghosts and knock-overs.

- **The cars' names are each arcade's own, so they never go in this public repo.** The admin page's
  Arcade tab has an "ARKS Train Station cars" section (eight names, 1 to 12 letters, numbers or spaces, and easy,
  medium or hard each), saved in the settings table by `arcade/train-cars.js` through
  `GET/POST /api/comm/admin/train-cars`. Players' pages read `GET /api/train-cars`. Until names are saved, the train
  uses made-up ones. **Pictures** for each car (the roadmap mentioned them) aren't built yet; the board shows each
  name's first letter, as in the mockup.
- **Scores:** one Points board, capped at 100,000 (All Aboard refills the balls, so there's no natural end).
- **The board's save limit** (30 in 10 minutes from one address) is 300 under `NODE_ENV=test` only, because the
  cabinet tests save several scores per game.
- **Software 3D:** with four 3D games, CI's browser tests started timing out, because the test browser draws 3D in
  software (no graphics chip) and the games' animation used up the machine. `cab-engine.js` now notices software
  drawing (SwiftShader, llvmpipe) and sets `CAB.software`: half resolution, no shadows, and about 30 frames a second
  (`cab-frame.js`). Real devices without a graphics chip get the same lighter load. `pages.spec.js` marks the 3D pages
  slow (triple time).
- **Tests:** `test/cabinet.test.js` (the board, the made-up names in the code, only the admin can name the cars, and
  bad names are refused) and `test/browser/train.spec.js` (the cars carry the server's names, all 15 balls drop, and
  the points save).

## ARKS Launcher, the third 3D cabinet game (2026-11-07)

Its id is `launcher` (page `public/launcher.*`, game `public/cab-launcher.js`, accent lane blue `#2f8bff`, emoji 🚀),
built from the approved mockup with all 20 levels, the roll-back setting and the power bar inside the game.

- **Scores:** one Points board, capped at 50,000. A Super Bonus refills balls and the levels loop, so a game has no
  natural end for a perfect player; the cap is generous on purpose. A game started at a later level says so in the
  score's detail ("Level 7, started at 5").
- The Super Bonus jackpot is per game (it starts at 200 on each level), so it needs nothing on the server.
- **Tests:** `test/cabinet.test.js` (the board's ceiling) and `test/browser/launcher.spec.js` (launches balls with
  random pulls until they run out, then saves the points).

## Bucket Drop, the second 3D cabinet game (2026-11-07)

Its id is `bucketdrop` (page `public/bucketdrop.*`, game `public/cab-bucket.js`, accent cabinet red `#ff3040`,
emoji 🪣). Built from the approved mockup, including the maintainer's LED jackpot plate.

- **The jackpot is the arcade's, not the device's.** In the mockup each device kept its own; here
  `arcade/cab-jackpot.js` keeps it in the settings table (`cab_jackpot_bucketdrop`): it starts at 1,000, each finished
  game adds 250 (10 until 2026-12-21; `POST /api/cab-jackpot/bucketdrop/played`), and a win (`{ won: true }`) records the amount and starts
  it over. The page reads it on load and after every game.
- **Checking a score:** a perfect game without the jackpot is exactly 750 (50 catches, and catching all 50 means the
  streak never broke, so all ten 25-point bonuses). The board takes up to 750; above that, only 750 plus a jackpot won
  in the last 15 minutes, once per win. `arcade/scores.js` gained an optional per-game `check` for this.
- **One Points board** for every Cups and Speed setting, with the settings in each score's detail. Separate boards per
  setting would be fairer; that's the maintainer's call.
- **Tests:** `test/cabinet.test.js` (750 is the most without a jackpot, a jackpot nobody won is refused, a real win
  saves once, the jackpot grows and starts over) and `test/browser/bucketdrop.spec.js` (drops 20 balls, lets the time
  run out, sees the jackpot grow and saves the points).

## Big Swing, the first 3D cabinet game (2026-11-07)

Built from the approved mockup on the shared engine below. Its id is `bigswing` (page `public/bigswing.*`, game
`public/cab-swing.js`, accent gold `#ffd23f`, emoji ⚾).

- **The game** is the mockup's, unchanged except for what the arcade needs: `final()` gives the runs for the board,
  and `tvHint` says what the remote does. The bat is spring-loaded (it speeds up through the plate, with a whoosh and
  a motion blur), the swing is checked against the ball in small steps so it can't skip past it, and banners stay
  small at the top so they never cover the pitch.
- **The page** uses GameShell for the game-over panel and the one Runs board, and How to play has three pages.
  `/api/scores/bigswing` refuses anything over 300 runs.
- Registered everywhere a game is listed: the home card and QR picker, the admin's game list, stats and Comm Center
  game picker, `NAMES` in `arcade/switches.js`, feedback, the dust sign and the browser test page list.
  `test/api.test.js` now counts the home page's games from `arcade/home-games.js` instead of a fixed number.
- **Tests:** `test/cabinet.test.js` checks the board (an honest score saves, 300 is the most, 301 and 0 are refused),
  and `test/browser/bigswing.spec.js` swings at a real pitch, ends a game with three outs and saves the runs.
- **Moonshot** was taken out of the arcade later the same day (see the top of this file).

## The 3D cabinet games: the shared engine (2026-11-07)

The maintainer approved five 3D cabinet games through a playable mockup (Big Swing, Bucket Drop, the Launcher, the
Train Station and the Racer). They're built one PR each on a shared base, and they'll be released together once all
five are in.

- **three.js 0.128** is copied into `public/vendor/three/` with its MIT license (the build plus the bloom,
  post-processing and rounded-box add-ons). Nothing loads from outside the arcade, so the CSP didn't change.
- **`public/cab-engine.js`**: the shared look (renderer, glow, reflections, materials, the room, bulbs, labels,
  sparks, the floating "+15" numbers). `CAB.attach(stage)` sets it up once. The mockup's Retro look and palettes were
  left out, since the maintainer removed Retro.
- **`public/cab-sound.js`**: the music and sound effects, all made in code. It reads the arcade's own switches
  (`arcade.muted` and `arcade.music`, kept by blip.js), so the top bar's 🔊 and 🎵 buttons control it.
- **`public/cab-frame.js` and `public/cab.css`**: what every game runs in. Start and Pause, the score row, the
  settings (a list with more than six choices becomes a drop-down), the stage with its callouts and speech bubbles,
  the power bar and steering bar, the big buttons under the game (110px tall on a phone), touch, keys, the countdown,
  and a loop in steps of at most 1/240 of a second. It hooks into ArcadeBack, TvPlay and ArcadeStats, and a browser
  without WebGL gets a plain message instead of a broken page. Every class is prefixed `cab-`.
- **Scores:** these games send their own score to the shared board (`/api/scores/<game>`), and `arcade/scores.js`
  refuses anything above the game's `max`. That's the maintainer's deliberate exception to "the server decides every
  score" (in CLAUDE.md and `arks-internal/ROADMAP.md`).
- **Tests:** `test/cabinet.test.js` (the copied three.js and its license, the shared scripts, no page loading a script
  from outside, and each game's board). In the browser tests, `CabTest.manual(true)` stops the page's own animation
  and `CabTest.step(sec)` moves the game without drawing, because the test browser draws 3D slowly in software.

## Shuffle Scuffle: a family daily and an unfiltered daily (2026-11-02)

The maintainer asked for a daily for each word list, and for a played daily to fade, say "Come back tomorrow"
and hand over to free play.

- **Letters** (`scuffle/game.js` `dailyRounds(day, list)`): the family daily keeps the old seed
  (`scuffle|<date>`, picked from the kids list), so today's family letters didn't change. The unfiltered daily is
  seeded `scuffle|<date>|adult` and picked the unfiltered way (about 3 rounds in 10 hide a cheeky full word).
- **Boards:** `scuffle_scores` is now `UNIQUE (day, dictionary, who)` and `scuffle_daily_plays` is keyed by
  `(day, dictionary, profile_id)`. SQLite can't change those in place, so `migrate()` in `scuffle/solo.js` copies
  the old tables into new ones once (ids kept, so a removed score can still be put back; old plays count as
  family plays). `/board` takes `dictionary`, ranks and the Comm Center's best-ever post are per list, and the
  admin's Boards tab shows Family daily and Unfiltered daily. Old scores stay on the board of the list they were
  played with, even though back then both lists shared the family letters.
- **Fading** (`public/scuffle.js`): `POST /daily-status` says, for a profile, whether each daily is open,
  playing (can be carried on) or done; a guest's device remembers it in `scuffle.dailyDone` for the day. When the
  daily for the chosen list is done, the Daily button gets `.faded` and `aria-disabled`, its tip shows on hover,
  focus and tap, and free play is picked. Switching the word list re-checks, so the other daily is still there.
- The TV keeps the daily and free play with the remote (the TV plays as a guest, so its own device record is
  used). How to play, the board's note and the README say all of this.

## Clueless is now Clueless Crosswords, with free play (2026-11-02)

The maintainer asked for these after playing: the new name, different colors for across and down, a grid
that doesn't change shape while typing, solved clues crossed off, and a New board button.

- **The name** changed everywhere a player or the admin reads it (title, header, home card, QR picker, How
  to play, the admin's tab, switches, stats and Boards list, feedback, the dust sign, the Comm Center post).
  The id is still `clueless` (page, API, tables, storage keys), so links, boards and runs carry on.
- **Across is blue (`--across: #38c6ff`) and down is pink (`--down: #ff6ec7`)**, in the highlighted word
  and square, the clue bar, the direction button and the lists, always beside an arrow (→, ↓), with a small
  key under the grid. Neither is a status color or gold, which mean right, wrong and revealed here. The
  arcade has no light mode, so they were only checked on the dark background (cream letters on the selected
  square stay above 3:1 for these big letters).
- **Steady grid:** the rows and columns are `minmax(0, 1fr)` shares of a square box and each square is square
  with its overflow hidden, so a letter can't stretch a row any more (the rows used to be sized by their
  content). The browser test compares every square's size before and after typing.
- **Crossing off clues** (`POST /api/clueless/run/:id/solved`): the page sends the grid when a word is full
  and the server answers which clues to cross off. The Family mini crosses a clue off as soon as its word
  is right; the Grown-ups crossword waits until its whole row (across) or column (down) is right, so it
  gives away less. It never says which letter is wrong, and it costs nothing, which is a deliberate trade:
  on the mini, a full word that isn't crossed off is a free hint that something in it is wrong.
- **Free play** (`POST /start` with `free: true`): a random crossword at either level, its puzzle saved
  under a `free-<hex>` key in `clueless_puzzles` (new column `clueless_runs.puzzle_key`), and dropped by
  the sweep once no run is on it. Until the first letter is typed, **New board** starts another free run;
  it has its own rate limit (80 in 10 minutes). Free play times are refused by `/save`. The daily puzzle is
  untouched and still seeded by the date.
- On phones the level and mode pickers sit side by side with shorter names, so the clue bar, grid and
  keyboard still fit on a 390 by 844 screen.

## Criss Cross is now Words with Family (2026-11-02)

The maintainer renamed it after playing. Everything a player reads says Words with Family: the page title and
header, the home card, the QR picker, How to play (its first page says it used to be Criss Cross and games
carried over), the admin's switches, stats and Boards list, feedback, the dust sign and the turn badge.

- **Nothing behind the name moved,** so old links, bookmarks, saved games and the database keep working: the
  page is still `crisscross.html`, the id is still `crisscross` (API, tables, storage keys, music, tutorial key).
- **The logo** is `public/words-with-family-logo.svg`, made by a little script from the game's own tile values:
  wooden tiles in three rows (WORDS, WITH, FAMILY), each a little tilted, with its point value in the corner.
  It's on the home card, over the game lists and on an invite. It's our own art; it doesn't copy any other
  game's logo or name (the repo is public).
- The browser test checks the title, the header and that the logo loads.

## Play again and Back to setup above the board (2026-11-02)

The maintainer asked for the end-of-game buttons to sit above the board instead of at the
bottom, in every game.

- **The end panel comes before the board** in the page: GameShell puts its panel right
  above the `mount` (Snake, Block Drop, Brick Breaker, and Tower Defense, which now
  mounts on the map), and Dino Dash, Disco Drop, Moonshot, Roll Royale, Tumbler Rumble,
  Sudoku, Clueless and Criss Cross have their panel moved above the stage in their HTML.
  When it opens, it scrolls to just under the top bar (`scroll-margin-top` in
  `arcade-ui.css`, `block: 'start'`).
- **The buttons share one row at the top right** (`.over-top`, which now wraps and has a
  gap): Back to setup sits beside Play again in Chess, Know-It-All, Dare Devil, Uh-Oh:
  Part Deux and Spin & Solve; Criss Cross's game-over panel has its own Back to my games
  (`#overBackBtn`); Shuffle Scuffle's Back to the menu and Next round moved up next to
  Play again, with the save-your-score panel right under them; Rambler's "Put your
  initials up" and the marathon's Done (now "Back to setup") moved up beside Play again
  and Run again. Chess keeps "Look at the board" under the results (since 2026-11-19, ✕ Close on the end window).
- **The TV:** Criss Cross's panel sits at the top of the right-hand column there
  (`grid-row: 3` in `crisscross.css`); the cabinet games' stages are on the right on a
  TV anyway.
- Wordless already had New Game above the board, and its score box is a small card, so it
  didn't change.
- **Tests:** `test/browser/end-buttons.spec.js` ends a run in Snake, Dino Dash and Tumbler
  Rumble and resigns a Chess game, and checks the buttons are on the screen, under the
  top bar and above the board, on a phone and a laptop.

## Back goes one screen back (2026-11-02)

The maintainer asked for a Back that backs out of a screen: inside a game, Back used to
leave for the arcade instead of going back to that game's menu.

- **`ArcadeBack` in `public/topbar.js`** (every game page loads it). A game calls
  `ArcadeBack.setup({ atMenu, back, busy, pause, question })` at the end of its script:
  `atMenu()` says it's on its first screen (its menu or setup), `back()` goes one screen
  back, `busy()` says leaving would end a game in progress, `pause()` (optional) holds the
  game while the question is up. The comment at the top of the module has the details.
- **How it works:** while a game isn't on its menu there's one extra entry in the
  browser's history for the page (`history.pushState`). The phone's or browser's Back
  uses it up (`popstate`) and the game goes one screen back; if it's still not on its
  menu, the entry goes back in. When a game returns to its menu by itself (its own "Back
  to setup" button), the entry is taken away again (`history.back()`), so one Back from
  the menu always leaves for the arcade. A reload in the middle of a game steps off the
  leftover entry. The screen is checked after every change on the page (a
  MutationObserver) and every 400ms. Criss Cross's `setUrl` keeps the history entry's
  state when it changes the address.
- **The top bar's back arrow** does the same while a game isn't on its menu (it reads
  "Back" there, "Arcade" on the menu); on the menu it's still the plain link home.
- **Leaving a game in progress asks first** on the page: on a TV, `ArcadeTV.confirm()`
  (Keep playing / Leave); elsewhere a card in the top bar's colors (`.ab-confirm`), never
  the browser's own confirm box. A second Back while it's up answers "Keep playing".
- **The TV:** the TV app turns the remote's Back into the browser's Back
  (`web.goBack()`), so it follows the same rule. A `GoBack` or `BrowserBack` key, and
  Escape on a TV when the game didn't use it (Snake and Block Drop pause on Escape), go
  back too.
- **Game by game:** the classics and the cabinet games go back to their start (Snake,
  Block Drop, Brick Breaker, Tower Defense, Dino Dash, Disco Drop, Moonshot, Roll Royale,
  Tumbler Rumble); Sudoku and Clueless pause the puzzle (progress is kept, so nothing is
  asked) and Back from there leaves; Chess, Know-It-All, Dare Devil, Uh-Oh: Part Deux,
  Spin & Solve, Shuffle Scuffle and Rambler go back to their setup (leaving a room on the
  way); Criss Cross goes back to your games (games are kept, nothing is asked). Wordless
  has no menu screen, so Back there still goes to the arcade. Disco Drop, Roll Royale and
  Tumbler Rumble don't show a run's results if Back took them to the start while the
  server was still counting.
- **Tests:** `test/browser/back.spec.js` (Snake asks first, then the menu, then the arcade;
  Chess, Criss Cross and Know-It-All step back through their screens; a reload mid-game)
  and two TV tests at the end of `test/browser/tv-games.spec.js` (the remote's Back in
  Snake with the TV's card, and Escape in Chess).

## "Your games" on the home page move slowly (2026-11-02)

The maintainer found that a game played once jumped up the home page's list, and the
games they actually play a lot got pushed around. The order is now damped
(`arcade/game-order.js`, used by `gameOrder` in `arcade/stats.js`):

- **A play** is a visit to a game with at least 20 seconds on screen. Only the first
  three plays of a game on one day count, so one long evening doesn't outweigh weeks of
  steady play. Each play loses half its weight every 14 days, and plays older than 120
  days aren't read at all.
- **A game only moves up past the one right above it** when its score is more than 1.25
  times that game's plus 1.5. One play is worth at most 1, so a single play never moves
  a game on its own, and a game played a few times can't leapfrog one played many
  times. Games that are close keep the order they already had.
- **The list starts from what the page showed last time.** `public/hub.js` keeps the
  order it got in the browser's storage (one per profile, plus one for guests) and
  sends it back as `previous` with `POST /api/stats/game-order`; the server only checks
  it's a list of games it knows. Without one, the start is the admin's order, moved by
  everyone's plays. With a profile, its own plays decide; without one, everyone's do.
- **Tests:** the rule is in `test/unit.test.js` ("the home page's game order moves
  slowly"): one play doesn't jump past a game played 10 times, steady daily play passes
  it on the tenth day, and the per-day cap and half-life. `test/api.test.js`
  checks the endpoint end to end.

## Tumbler Rumble goes endless, and Spin & Solve follows the show (2026-11-02)

Fixes from the maintainer playing both games, with the sound off.

- **Tumbler Rumble is one endless run** (`public/tumbler-engine.js`). There are no more locks that
  open and start over: every pop turns the light around and lights the next pin at once, the run
  goes on until the first miss or slip, and the score is the number of pins popped. Difficulty
  comes in waves of 10 (`difficulty(pops)`, 0 to 1): 7 pins harder, 3 easing off, each wave starting
  and peaking 0.08 harder than the last (peak `0.16 + 0.08 x wave`, start 0.2 below the peak). It
  sets both the speed (130 to 320 degrees a second) and the pin's half-width (16 to 9 degrees); a
  bullseye is the middle third. From about pin 110 the waves swing between 0.8 and 1. The server's
  replay is the same engine, so `/finish` returns `score` (pins), `wave`, `bullseyes` and
  `bestStreak`; `tumbler_runs.level` and `tumbler_scores.level` hold the wave and `pins` the pops.
- **Old scores are kept but off the boards:** both tables gained `rules` (1 for the old points
  scores, 2 now). The boards and ranks only read rules 2, and a run started before the change can't
  be finished or saved. The admin page's Boards tab still lists every row (it doesn't know about
  `rules`), so the old scores show there and can be removed by hand if wanted.
- **A real 3, 2, 1 countdown** (`LEAD_MS` 3000, `COUNT_MS` 1000) on the lock and on the POP!
  button, which says Start before a run, is dimmed and disabled through the countdown, and lights
  up at Go. A press during the countdown does nothing.
- **Sound off:** every Tumbler sound has a visual: the lock glows on a pop, a bullseye, Go and a new
  wave, turns red on a miss, wave news ("WAVE 3", "EASING OFF") shows across the top of the lock,
  and the HUD has a Pace box (Harder or Easier).
- **Spin & Solve's clock follows the show:** it no longer runs while a player decides what to do,
  so nothing ticks before the first spin. It runs only when an answer is owed: after the wheel
  stops (call a letter), when buying a vowel, and when solving; backing out of the vowel or solve
  box stops it. The rest of the turn flow already matched the show (a wrong letter, a wrong answer,
  Bankrupt and Lose a Turn pass the turn; a vowel costs $250 and earns nothing; only the solver
  banks, at least $1,000).
- **Spin & Solve sounds, our own** (new in `public/blip.js`: `ding`, `buzzer`, `tick`, `sting`,
  `fanfare`, all synthesized): a bell-like ding per letter, a low two-tone buzzer for a miss, a wrong
  answer or time running out, a noise click per peg, a falling Bankrupt sting and a brassy solved
  fanfare. None of the show's recordings or music are used. Each has a visual too: the board flashes
  red with a big ✕ over the wheel for the buzzer, and Time's up and Solved show over the wheel.
- **Tests:** `test/tumbler.test.js` rewritten for the endless rules and the waves,
  `test/browser/tumbler.spec.js` checks the dimmed countdown and three pops, the TV test checks the
  pop count, and the new `test/browser/spinsolve.spec.js` checks the clock waits for the first spin.
- **Left for later:** Spin & Solve's score is still sent by the page (the older shared board,
  `/api/scores/spinsolve`), so it isn't decided by the server the way the newer games' are. Making
  it server-decided needs the game to run on the server, which is the same work as the TV rooms
  noted under "The puzzles and Spin & Solve on the TV".

## The cabinet games and the classics on the TV, with controllers (2026-11-02, contract v14)

Tumbler Rumble, Disco Drop, Roll Royale, Moonshot, Snake, Dino Dash, Block Drop, Brick Breaker, Tower
Defense, Sudoku and Chess (against the computer, or two players sharing the remote) play on the TV with only
the remote, or with a game controller. Nothing changed on the server: the replay games still send only
their inputs, and the server still decides every score.

- **`public/tv-play.js` and `tv-play.css`** (new, loaded by these eleven pages after tv-core.js and tv.js in
  their head). `TvPlay.setup({ stage, steering, active, begin, ready, start, enter, buttons, navButtons,
  dirs, hint })` is called at the end of each game's script. On a TV (`html.tv`, which adds `html.tv-play`)
  the `stage` is moved into a fixed `.tv-stage` on the right of the screen, drawn at the TV's own size
  (`zoom: 0.666667` undoes tv.css's 1.5x, so canvases are sharp), and the rest of the page is a 470px
  column on the left (phone width, drawn 1.5x). The TV bar moves under the left column. The phone's thumb
  pads and keyboard notes hide; a TV line says what the remote and a controller do; `begin` adds a big Play
  button (shown while `ready()`).
- **Who has the remote.** While `steering()` is true the game gets the arrows and OK and nothing wears the
  highlight; otherwise `data-tv-nav` is on and tv.js moves the highlight, and tv-play stops the arrows and OK
  from also reaching the game (so a menu press can't start or steer it). A dialog (How to play, the scores)
  always takes the highlight. `enter` turns OK into the game's own key while steering (Space in Snake, Block
  Drop, Brick Breaker and Dino Dash). The state is checked every 100ms, on every key press, and right after
  anything on the page changes (a MutationObserver); that last one closed real races where a press landed
  in the moment between a screen changing and the timer noticing. On a new screen with nothing highlighted
  the highlight goes straight to `start()` or, by default, the first initial, the Play button, then Play
  again.
- **The games keep the remote until their game-over panel is up** (Snake, Block Drop and Brick Breaker show
  it half a second after the crash), so pressing OK as a game ends can't reach the top bar's Arcade link.
- **Initials like an arcade cabinet** (tv-play.js, any `.initials input.ini` on these pages): up and down
  change the letter (A to Z, then 0 to 9), left and right move between the three (right from the last goes
  to Save), OK saves. `inputmode="none"` keeps Android's keyboard away; typing on a real keyboard still works.
- **On a TV the score goes under the initials, not the TV's account** (the TV is signed in as itself, not as
  whoever has the remote). The cabinet games and Sudoku start and save as a guest there (`token()` is null on
  a TV), GameShell, Dino Dash and Chess pass `profileToken: null`, and `ArcadeKit.wireInitials(boxes, onEnter,
  { guest })` keeps the boxes showing. `ArcadeKit.saveScore` honors a `profileToken` in the entry; without one
  it works as before, so the other games are unchanged.
- **Game by game.** The cabinet games keep their own controller code for A and Start and add X, R1 and the
  right trigger (Roll Royale: X and R1 held; its own code already had the trigger). Tower Defense: the map
  takes the highlight like a button, the arrows move a turquoise cursor around it (off the edge, the highlight
  leaves the map), OK picks the square the same as a tap (`pickSquare`), and picking grass sends the highlight
  to the towers; a controller's X calls the wave, Y upgrades, L1 and R1 change the speed, Start pauses.
  Sudoku: the arrows move around the board as on a keyboard, OK opens a number picker beside the board (the
  numbers with how many are left, Erase, Notes, Undo, Hint, Check), and the pad and tools under the board
  hide. Chess: the squares are buttons, so the highlight moves square by square; a redraw keeps it on the same
  square, the board hides with the game section, and Host and Join (two phones) are hidden on a TV.
- **Controllers everywhere** (not only on a TV): tv-play.js reads the Gamepad API every frame and sends the
  game the keys it already knows (`buttons`, plus the D-pad and left stick as arrows with `dirs`). In the TV
  app A arrives as Enter and the D-pad as arrow keys, so those are skipped there. If the TV app ever turns the
  left stick into arrow keys too, tv-play notices real arrow keys arriving as the stick moves and stops
  sending its own.
- **Activity** (`ArcadeTV.played()`): when a game starts, then every 20 seconds while `active()` (the game is
  really being played, not paused or in a menu); tv.js passes it on at most once a minute.
- **Tests:** `test/browser/tv-games.spec.js`, one test per game at 1920x1080 with the TV app's user agent:
  the game fills the right side inside the safe area with no sideways scroll, it's started and played with
  only the arrow keys and Enter, a pretend controller (`navigator.getGamepads` replaced in the page) presses
  the other buttons, and Tumbler Rumble, Disco Drop, Roll Royale, Dino Dash and Block Drop save initials
  picked with the arrows. One TV is set up per worker and its sign-in reused (the arcade allows 30 new TV
  codes in 10 minutes), as the pretend ARKS ID's fourth TV account, `playroom` ("Playroom TV"). The pretend
  controller holds each change until the page has drawn two frames.
- **A flaky test fixed:** `test/browser/discodrop.spec.js` dropped the first ball by waiting for the jackpot
  moment and then pressing, but a press takes a while to reach the page (Playwright's tap checks the stage
  first; on a busy machine the ball let go 120 to 560 ms late, after the cup had passed). It now stops the
  page's clock (`page.clock`) a little early, waits until the arcade's own clock is past the moment, moves
  the page's clock to exactly that moment and drops while time stands still.
- **Left for later:** Moonshot's, Snake's, Brick Breaker's, Sudoku's and Chess's own save flows aren't
  driven to the end in the TV tests (they share the same initials code as the five that are). Per-controller
  seats (two controllers as two players) and Rambler with the remote are still open. The other helper's word
  games skip initials on a TV; they could use the same letter picker by loading tv-play.js.

## The puzzles and Spin & Solve on the TV (2026-11-02, contract v14)

The second half of the TV work for the word, board and party games (the first half is the next section).
These are all played with the remote alone; nothing changed on the server.

- **Wordless** (`public/app.js`): the arrows move along the keyboard on the screen and OK presses a key.
  The page's own key handler leaves Enter and the arrows to the highlight when it's on a button.
- **Clueless:** the arrows move the highlight around the grid, OK picks a square (OK again switches across
  and down), and the keyboard on the screen (shown on a TV, not only on phones) types into the picked
  square. Arrowing back up from the keyboard lands on the picked square, so passing over other squares on
  the way down doesn't change which one you type in. Start has `data-tv-start`, and the highlight starts on
  the first square to fill.
- **Criss Cross:** against the computer or the remote passed around. OK on a tile picks it up and sends the
  highlight to the board (next to the last tile put down, or the middle square). The highlight starts on
  your first tile. The board sits on the left with the tiles and buttons beside it. The games on everyone's
  own phone, which need a person's profile, are hidden on a TV; so is Zoom.
- **Spin & Solve:** the remote passed between one to four players. Solving types on a keyboard on the
  screen (the text box is read-only on a TV so Android's own keyboard doesn't pop up). The wheel sits on the
  left of the players and buttons, and the page keeps the puzzle in sight under the top bar.
- **All four:** How to play doesn't open by itself, confirm boxes use `ArcadeTV.confirm()`, adult themes and
  levels unlock with `ArcadeTV.adultPass()` and Back to family puts family mode back at once, a new word,
  puzzle, move or spin calls `ArcadeTV.played()`, and a solo score made on the TV without a profile doesn't
  ask for initials (there's no keyboard) and says to play on your own phone to get on the board.
- **Tests:** `test/browser/tv-puzzles.spec.js` at 1920x1080 with the TV app's user agent, using only the
  arrow keys and Enter: each page fits, a Wordless guess, moving and typing in Clueless, a first word
  against the computer in Criss Cross, and a spin, a letter and typing an answer in Spin & Solve. It sets up
  the pretend ARKS ID's third TV account (`kitchen`), so all the TV browser test files can run at once.
- **Left for later:** Spin & Solve and Criss Cross on everyone's own phone with the TV as the screen (both
  need new server-side rooms: Spin & Solve runs in the browser today, and Criss Cross's games on everyone's
  phone are per-profile games that can last days). Rambler with the remote (tracing words needs a finger).
  Per-controller seats.

## The party and word games on the TV (2026-11-01, contract v14)

Following Know-It-All's pattern, so read its section below first. Built against ARKS ID contract v14
(nothing new in the contract).

- **Which ways each game supports:** Uh-Oh: Part Deux: everyone on their own phone, and one phone passed
  around (no remote-only way, because the TV would show everyone's hand). Dare Devil: all three (phones,
  one phone passed around, the remote on the TV, which is the old one-phone game run on the TV). Shuffle
  Scuffle: everyone on their own phone, plus the daily letters and free play with the remote alone (the
  arrows move along the tiles). Rambler: everyone on their own phone only (tracing words needs a finger).
- **Screen hosts** in `arcade/party-tables.js` (Part Deux, Dare Devil), `scuffle/rooms.js` and
  `rambler/rooms.js`: `screen: true` makes the room with the TV as host and not a player, the same as
  Know-It-All. It can't start with nobody there, can't send words or moves, and its leaving ends the room.
  Snapshots say `screen` and `isScreen`.
- **Seats in the card games** (`party-tables.js`): `POST /rooms/:code/seats` and `/seats/remove` (lobby
  only, not the screen), `as` on `/act` (must be one of the phone's own players), and `mine` and `as` in
  the room's state. A phone holding several players gets only the hand of whoever's turn it is, and only on
  their turn, so passing the phone can't leak another hand; the page shows the old pass-the-phone cover
  first. A phone leaving takes its seats with it.
- **Kids' phones** (`arcade/adult-join.js`, wired up in `server.js` with ARKS ID on): joining a grown-ups
  room in all four games refuses a phone signed in as a kid, a teen or a TV, the same rule as Know-It-All's.
- **Pages:** each opts in with `<html data-tv-nav>` and loads tv-core.js and tv.js itself. On a TV the
  phone-only modes are hidden (`no-tv`), the TV ways show (`tv-only`), How to play doesn't open by itself,
  adult levels unlock with `ArcadeTV.adultPass()`, the TV makes up the lobby password, Back to family ends an
  adult game, and each move or round calls `ArcadeTV.played()`. `body.tv-screen` styles the screen view in
  each game's own CSS (not tv.css, so the two TV helpers didn't touch the same lines).
- **tv.js additions** (small and backward-compatible): the highlight stays in the same spot when a page
  draws its buttons again (a hand, a row of tiles) instead of jumping back to the start; `ArcadeTV.confirm()`
  is a yes-or-no card the remote can answer (the TV app's web view can't show `confirm()`); and
  `ArcadeTV.adultPass()` does adults' night and fetches the pass in one call.
- **Tests:** `test/tv-party.test.js` (the screen and seats in each room API), `test/tv-party-arksid.test.js`
  (adult rooms only during adults' night, kids' phones turned away in all four), and
  `test/browser/tv-party.spec.js` at 1920x1080 with the TV app's user agent (each page fits with the TV
  ways showing, and the TV hosts each game while a phone joins in its own browser and plays). The pretend
  ARKS ID gained a second TV account (`den`, "Den TV") so browser test files can each set up their own TV
  at the same time (setting a TV up again signs its old sign-in out); `/test/tv/approve` takes `as`.

## Know-It-All on the TV (2026-11-01, contract v14)

- **The TV layout** (`public/tv-core.js`, `public/tv.js`, `public/tv.css`): on when the user agent has
  `ARKS-TV/` (the TV app) or the address has `?tv=1` (remembered for the visit, `?tv=0` turns it off).
  `html.tv` draws the page at 1.5x inside the overscan safe area and hides hover-only things (the
  feedback bug, the Admin link). Pages that opt in with `<html data-tv-nav>` (the home page and
  Know-It-All) get the focus helper: the arrows move a turquoise ring to the nearest button in that
  direction (`TvCore.pick`, left and right stay in the row, the bars pinned to the top and bottom come
  after the page's own buttons), Enter presses it (and cycles a menu, ticks a checkbox), dialogs keep the
  ring inside them, and when the screen changes the ring jumps to `[data-tv-start]` or the first button
  outside the bars. Other game pages get tv.js through topbar.js for the sign-in and the adults' night
  sign, but not the arrow navigation (they use the arrows themselves).
- **Setting the TV up** (`arcade/tv.js`, ARKS ID only): `POST /api/tv/pair` asks ARKS ID for a code,
  keeps the pollToken in the server's memory (tied to the page by the `arcade_tvpair` cookie) and hands
  the page the code and a QR code picture. `GET /api/tv/pair` is polled by the page every 2 seconds; the
  server asks ARKS ID only every `interval` (and slows down when told to). On approved it trades the code
  at `/api/token` like a callback and sets the usual `arcade_me` cookie. `profile.js` skips the silent
  sign-in, the device check and the "Who's playing?" picker on a TV.
- **Adults' night:** TV accounts (`kind: "tv"`, a new `kind` column on `arcade_id_accounts`) have the
  kid role. arksid.js keeps each TV's `adultMode` in memory from the latest session check, and the adult
  pass works for a TV only while it's set (checked on every use, so Back to family stops it at once).
  `POST /api/tv/unlock` (code + QR), `GET /api/tv/state?waiting=1` (checks ARKS ID at most every 1.5 s
  while the code shows, otherwise every 20 s), `POST /api/tv/lock` (Back to family, local first), and
  `POST /api/tv/activity` (sent to ARKS ID at most once every 55 s; Know-It-All calls it on each new
  question). Losing touch with ARKS ID means family. The bar along the bottom shows the TV's name and
  Adults' night, or "Adults' night until 11:40 PM · unlocked by Kim" and Back to family.
- **Know-It-All's rooms** gained a screen host (`screen: true`, not a player), `style: 'together' | 'turns'`,
  seats (more players on one device; a seat has no token of its own), a `ready` phase before each turn,
  and `seat` on answers. In turns mode each player gets `count` questions (at most 100 in all) and only
  the player whose turn it is gets scored. The TV leaving ends the room; a device leaving takes its seats.
  An adult room now also turns away a phone signed in to ARKS ID as a kid, a teen or a TV (password or not).
  The TV makes up the lobby password for an adult room and shows it in its lobby.
- **Tests:** `test/tv.test.js` (detection, `TvCore.pick`, the three ways through the room API),
  `test/tv-arksid.test.js` (pairing, family by default, unlock, Back to family, activity, kid phone
  turned away), and `test/browser/tv.spec.js` at 1920x1080 with the TV app's user agent (home screen with
  only the arrows, Know-It-All to the end with the keyboard, a phone joining in a second browser,
  adults' night and Back to family). The pretend ARKS ID has the TV routes, plus `/test/tv`,
  `/test/tv/approve` and `/test/tv/unlock` for the browser tests. **Profile requests:** the 6-an-hour
  limit is 60 only under `NODE_ENV=test` (never in production), so new suites can make profiles.
- **Left for later:** the other games' TV layouts and arrow navigation, controller play for the cabinet
  games, and per-controller seats (each controller its own player answering together). The layouts and
  controller play have since landed (the sections above); per-controller seats are still open.

## Sudoku follows you, one score off a board, a cheap /healthz, and env_file (2026-11-01)

- **Sudoku progress follows a profile across devices.** `sudoku_runs` gained `progress`
  (JSON: the 81-digit grid, 81 pencil-mark bit masks, and the square marks `wrong`/`hinted`)
  and `progress_at`. The page sends it to `POST /api/sudoku/run/:id/progress` 1.5 seconds
  after the last tap and, with `keepalive`, when the page is hidden or closed. Only the
  profile that owns the run can save it (its `profileToken`); a guest's run is refused (409)
  and keeps device-only progress as before. `/start`, `GET /run/:id` and `/resume` hand the
  progress back (`syncs` says whether the run keeps it). On this device the copy is marked
  `unsent` until the arcade has it, and an unsent device copy wins over the arcade's copy
  next time (so changes made with no signal aren't lost); otherwise the arcade's copy wins.
  Progress is never read by the finish or the clock: the finish still checks the grid it's
  sent. Tests in `test/sudoku.test.js`.
- **The admin can take one score off a board, and put it back** (`arcade/score-admin.js`,
  the admin page's new 🏆 Boards tab, `public/admin-boards.js`, routes under
  `/api/admin/scores`). Remove takes two taps (the first turns the button into "Tap again to
  remove" for four seconds). The row is moved, whole, into `removed_scores` with
  `removed_at` and `removed_by` (the ARKS ID name if the admin is signed in there, otherwise
  "the admin page" or "an admin script"), so every game's boards, ranks and "fastest ever"
  leave it out without any game's own queries changing. Put back copies it into its table
  again with the same id (refused with a clear message if the same player has since put
  another score in that day's slot). Covered: Sudoku, Clueless, Tumbler Rumble, Disco Drop,
  Roll Royale, Shuffle Scuffle, Wordless (by difficulty) and the older games' shared
  `arcade_scores` (each game by its own boards). **Any other `<game>_scores` table** with
  `id`, `initials` and `score` or `time_ms` is found by itself (named from `NAMES` in
  `arcade/switches.js`, split by `level` if it has one, by day if it has `day`). Moonshot,
  the batting-cage game that landed the same evening, is picked up that way with no code of
  its own (the boards test checks it). Rambler is left out: it has its own Remove and
  Clear on the Rambler tab, and its seasons turn the boards into badges. Tests in
  `test/boards.test.js` and `test/browser/boards.spec.js`.
- **`/healthz` only looks now.** The Rambler season check and the forced theme-pack
  refresh moved to `rambler/housekeeping.js`, a once-a-minute timer started after the
  server opens its port (it replaced the 10-minute timer that was in `rambler/seasons.js`).
  Seasons end at a local midnight; every Rambler board read and score post still checks
  first, and startup still checks and refreshes, so nothing changed for players except a
  quiet arcade now rolls over within a minute instead of within 30 seconds. The pack refresh
  is no longer forced: it rebuilds the dictionary only when the word edits or the season's
  theme changed (admin edits still force it). `HOUSEKEEPING_MS` slows the timer for the test
  suite only. Tests in `test/housekeeping.test.js`.
- **`env_file: .env`** in both compose files, keeping the `environment:` list and its
  defaults. Every setting in `.env` now reaches the arcade, so a new setting only needs a
  line in `.env`. `docs/SETUP.md` says so. On the server: copy the new
  `docker-compose.prod.yml` over `docker-compose.yml`, then
  `docker compose pull && docker compose up -d`. Nothing changes in `.env`.

## Roll Royale (2026-11-01)

A cabinet-style ball-rolling game like the skee-ball machines with a power meter, with our own
name, rules and look. Its id is `royale` (page `public/royale.*`, rules `public/royale-engine.js`,
server `royale/routes.js`, accent neon mint `#2effb4`, emoji 🎳). The name is ours: you roll
the ball, and "royale" is the casino-floor glamour the arcade's look goes for.

- **Rules** (`public/royale-engine.js`, loaded by both the page and the server, only adding,
  multiplying and rounding down so every device gets the same answer): 9 balls, the first ready
  1.5 seconds in and each next one 2.2 seconds after the last was let go. The aim is a triangle
  wave from -1 to 1 that starts at a seeded point (mulberry32) for each ball and takes 2.6, 2.1 or
  1.7 seconds there and back; pressing locks it. Power is a triangle wave on the hold time (1
  second up, 1 second down); the ball travels 0.6 + 0.75 x power lane units, and sideways aim x
  0.22 x that distance. Rings around (0, 1) have radii 0.035, 0.075, 0.115, 0.155 and 0.2 for 50
  down to 10; the jackpot cup is at y 1.24, radius 0.032, worth 100, and on balls 7 to 9 it slides
  0.12 either way (seeded, 2.6-second trip) and is worth 200. The cup is checked at landing time,
  0.95 seconds after letting go. Most a run can score: 1,200.
- **Scoring the server can trust** (`royale/routes.js`, tables `royale_runs` and `royale_scores`):
  `/start` keeps the start time and a random 32-bit seed; `/finish` takes only the 9
  `[press, release]` pairs (whole ms since the run started) and replays them. Refused: not exactly
  9 pairs, a press before the ball was ready, a hold under 80 ms or over 4 seconds, or a release
  later than the server's clock says the run lasted (1.5 s slack; `ROYALE_SLACK_MS` for the test
  suite only). Pausing (How to play, leaving the page) stops the page's game clock and drops a ball
  that was being held. `testHook` in the `/start` answer, only under `NODE_ENV=test`, turns on
  `window.RoyaleTest` (when to press and how long to hold) for the browser test.
- **The page:** a canvas lane seen from behind (rows of lights, the gold lip, the tilted board with
  its neon rings, the cup, the swaying arrow with the ball's real path dashed across the board, a
  power meter with the 50 band in pink and the cup band in gold, and the 9 balls' points along the
  top). Press and hold on the lane or the HOLD · ROLL button, Space or Enter held, or the Gamepad
  API (A or the right trigger held, Start pauses or starts again). Jackpots get a banner and a coin
  burst. After a run, the line under the score is the real gap to the next score up on today's board.
- Wired into the home card, the QR picker, the admin game switches, stats, feedback, the dust sign,
  `NAMES` in `arcade/switches.js`, Comm Center posts, its own music in `public/blip.js`, the
  Dockerfile, the Playwright page list and a browser test that rolls a ball into the middle.
- Not done: a swipe whose speed sets the power. The server can only check times, so touch uses the
  same press, hold and let go as the keyboard (a flick up the lane as you let go still works). No
  per-person "best only" view of the boards, and as with the other timing games, a bot that reads
  the seed could play perfectly; the server only makes sure the times could have happened.

## Tumbler Rumble (2026-11-01)

Since 2026-11-02 a run is endless and scored in pins popped (see the section at the top); the
rules below are how it was first built.

A cabinet-style timing game like the ticket-redemption lock games at arcades, with our own name,
rules and look. Its id is `tumbler` (page `public/tumbler.*`, rules
`public/tumbler-engine.js`, server `tumbler/routes.js`, accent electric blue `#3d8bff`, emoji 🔓).
The name is ours: a lock's tumblers are the pins you pop, and "rumble" is the arcade noise.

- **Rules** (`public/tumbler-engine.js`, loaded by both the page and the server): a 2.2-second
  "ready" before the first lock, pins 75 to 300 degrees ahead of the marker (seeded mulberry32),
  12 degrees either side of the pin's middle counts and 4 is a bullseye, 3 pins on lock 1 and one
  more per lock (at most 20), speed 140 degrees a second plus 14 per lock (at most 400), a
  1.8-second break after each lock with the marker back at the top. A tap off the pin or the marker
  passing the pin's far edge ends the run. Points: 10 x lock per pin, the same again x the bullseye
  streak (capped at 5) for a bullseye, 50 x lock for opening it.
- **Scoring the server can trust** (`tumbler/routes.js`, tables `tumbler_runs` and `tumbler_scores`):
  `/start` keeps the start time and a random 32-bit seed; `/finish` takes only the tap times
  (whole ms since the run started) and replays them. Refused: taps under 60 ms apart (the page
  counts a double tap once), out of order, over 4,000, during the ready or a break, after the run
  ended, or later than the server's clock says the run lasted (1.5 s slack; `TUMBLER_SLACK_MS` for
  the test suite only). Pausing (How to play, leaving the page) stops the page's game clock, so it
  never runs ahead of the server's. Every saved run counts on the boards (today and all time). A
  new best ever posts to the Comm Center. `testHook` in the `/start` answer, only under
  `NODE_ENV=test`, turns on `window.TumblerTest` for the browser test.
- **The page:** a canvas lock (shackle that lifts when a lock opens, a ring of 48 lights with a
  trail behind the marker, the gold pin with its bullseye stripe), the POP! button, Space and
  Enter, and the Gamepad API (A pops, Start pauses or starts again). After a run, the line under
  the score is the real gap to the next score up on today's board.
- Wired into the home card, the QR picker, the admin game switches, stats, feedback, the dust sign,
  `NAMES` in `arcade/switches.js`, Comm Center posts, its own music in `public/blip.js`, the
  Dockerfile, the Playwright page list and a browser test that pops the first lock.
- Not done: no per-person "best only" view of the boards (every saved run is listed), and a bot
  that reads the seed could still play perfectly. The server only makes sure the taps could have
  happened, which is the same trust the other timing games have.

## Moonshot, the batting cage (2026-11-01)

A cabinet-style timing game in the spirit of the arcade batting-cage cabinets, with our own
name, rules and look (no real teams, leagues or logos). Its id is `moonshot` (page
`public/moonshot.*`, rules `public/moonshot-engine.js`, server `moonshot/routes.js`, accent
ice blue `#7cf5ff`, emoji ⚾). "Moonshot" is baseball slang for a towering home run, and a
perfect swing here really does fly to the moon.

- **Rules** (`public/moonshot-engine.js`, loaded by both the page and the server): 12 pitches,
  levels of 4 (points x1, x2, x3). The seed alone sets every pitch: its kind (fastball, changeup,
  curveball that bows out and back; the first pitch is always a fastball), its windup (600-1400
  ms, shorter at higher levels), and its travel time (fastball 1250/1020/840 ms by level,
  changeup 1700/1450/1250, curve 1500/1280/1100, each ±60). The schedule doesn't depend on the
  swings: 1.8 s ready, then windup, flight, 220 ms where a late swing still counts, 1.6 s
  between pitches. A run takes about 50 seconds. Timing bands either side of perfect: 25 ms home
  run (100), 50 triple (60), 80 double (40), 120 single (25), 160 grounder (5), 210 foul (2),
  else a strike. Home runs in a row add 50 for each one before (up to 200), then the level
  multiplies. Most a run can score: 6,700.
- **Scoring the server can trust** (`moonshot/routes.js`, tables `moonshot_runs` and
  `moonshot_scores`): `/start` keeps the start time and a random 32-bit seed. The page posts each
  swing's time as it happens; the server checks it's a whole number, no later than its own
  clock allows (300 ms grace; `MOONSHOT_SLACK_MS` widens it for the test suite only), no more
  than 10 seconds old, not while paused, and inside a pitch's swing window with one swing per
  pitch, then replays the run. Save takes only initials or a profile; the score is the server's
  replay. **Pausing** (How to play, the boards, leaving the page, P/Esc, a controller's Start)
  stops the page's clock and calls `/pause` and `/resume`, so the server leaves paused time
  off the run's clock and the 10-second check still works. A run expires after 30 minutes.
- **Honest celebrations:** the HOME RUN! banner, coins and moon fireworks fire on the server's
  answer, and "So close!" only when the server measured the swing within 15 ms of the home-run
  window (it says the real gap). After a save, the line under the score is the real gap to the
  next score up on today's board.
- **The page:** a canvas cage (stadium lights, a moon, a chasing-light outfield wall, a pitching
  machine whose light ring fills during the windup, the glowing ring over the plate, a neon
  bat), the SWING button (acts on the press), Space and Enter, and the Gamepad API (A swings,
  Start pauses). `window.MoonshotClock` exposes the run's clock so the browser test can aim, and
  `GET /api/moonshot/test/homer/:id` gives the perfect swing time only under `NODE_ENV=test`.
- Wired into the home card, the QR picker, admin switches and stats, `NAMES` in
  `arcade/switches.js`, the banner, feedback, the dust sign, Comm Center posts (a new best run
  ever), its own ballpark-organ music in `public/blip.js`, the Dockerfile, the Playwright page
  list and a browser test that hits a home run on the first pitch and saves the run.
- Not done: no left/right aiming (the timing alone decides the hit; early goes left and late
  goes right), no party mode with turns, and a bot that reads the seed could still swing
  perfectly (the same trust the other timing games have).

## Disco Drop, the drop cabinet (2026-11-01)

The "cabinet-style game" from the to-do list, in the spirit of the arcade cabinets where a
prize hangs over moving holes and you press a button to drop it. Its id is `discodrop` (page
`public/discodrop.*`, server `discodrop/`, accent neon pink `#ff5cf0`, emoji 🪩). Our own name
and look: a disco ball over a row of neon cups, with chasing bulbs and spotlights. The name
was picked because the thing you drop is a disco ball and the cabinet is a little dance floor,
and it's nobody's trademark.

- **The motion** (`public/discodrop-engine.js`, loaded by the page and required by the server):
  a stage 1000 units wide, a looping belt of 12 cups (10, 25, 50, 100, two BUST cups and one
  80-unit jackpot worth 500), whole-number math only, mulberry32 seeded random numbers. The
  seed decides each ball's belt speed and direction, the arm's speed (still for balls 1-3), the
  cup order (reshuffled after balls 2, 5 and 7), and where the belt starts. The motion of ball
  k starts where ball k-1 landed, so `replay(seed, times)` works out every landing from the
  drop times alone. Balls 8-10 score double; the most a run can score is 6,500.
- **Scoring** (`discodrop/routes.js`, tables `discodrop_runs` and `discodrop_scores`): the
  server makes the seed and records the start. The page posts each drop's time (ms since the
  run arrived) as it happens; the server checks it's a whole number, no later than its own
  clock allows (300 ms grace), no more than 10 seconds old, and at least 1 second after the
  last drop (the 0.65-second fall plus the 0.35-second reload), replays the run and keeps the
  times. Save takes only initials or a profile; the score is the server's replay. Every saved
  run counts (it's an arcade game, not a daily puzzle). A run expires after 30 minutes.
- **Honest celebrations:** the jackpot banner and coins fire on the server's answer, and "So
  close!" only when the server measured the ball within 18 units of the jackpot cup.
- **The page:** the whole stage is the tap area, plus a big DROP button; Space and Enter; a
  controller's A button (Gamepad API, polled each frame, acts on the press). The stage shrinks
  to fit short screens so the button stays in view. `window.DiscoDropClock` exposes the run's
  clock (it reveals nothing the page doesn't already have) so the browser test can aim.
  `GET /api/discodrop/test/jackpot/:id` gives jackpot drop windows only under `NODE_ENV=test`.
- Wired into the home card, the QR picker, admin switches and stats, `NAMES` in
  `arcade/switches.js`, the banner, feedback, the dust sign, Comm Center posts (a new best
  run ever), its own disco music in `public/blip.js`, the Dockerfile, the Playwright page list
  and a browser test that drops the first ball into the jackpot and saves the run.
- Not done: no multiplayer or party mode yet (taking turns on one cabinet would be a good
  next step), no pause (the cups keep moving, but nothing drops until you tap), and no
  removing a single score from a board (no game has that yet).

## Game switches and the banner from ARKS ID (2026-11-01, contract v13)

- **With ARKS ID on, its admin console can turn games on and off** for everyone, for a
  role or for one person (`arcade/switches.js`, through the shared kit's new
  `kit/switches.js` and the client's `appCall()`). The arcade sends its list of games
  (`game.<id>`, named from `NAMES` in that file) a few seconds after it starts, whenever
  the list changes (checked every minute), and right after the admin page's game list is
  saved. Each game's default there is the arcade's own setting: on, unless it's turned off
  on the admin page.
- **Who decides:** for a game someone set in ARKS ID's console, ARKS ID's answer; for every
  other game, the admin page's own switch, so it keeps working as before. A game that's off
  shows the "Pardon our dust" sign, on its tile and its page, the same as before.
  `/api/arcade-info` works the closed list out for whoever is asking (answers kept a
  minute). Without ARKS ID nothing changes. The admin page's game list says, under the
  buttons, that ARKS ID's console can switch games too (`arksId` on `/home-games`).
- **The banner:** `GET /api/banner` hands the message typed in ARKS ID's console to every
  page, and the kit's new `public/banner.js` shows it across the top (Hide puts it away on
  that device until tomorrow). Without ARKS ID it's always `{ banner: null }`. Every page
  in `public/` loads `banner.js`; a new game page needs the same line.
- When adding a game, also add its name to `NAMES` in `arcade/switches.js`, or the
  console shows its id.
- Nothing changes in `.env` or the compose file. Tests: the ARKS ID suite (switching
  games there and on the admin page, one person turned back on, the banner), `api.test.js`
  (no banner without ARKS ID), and `test/browser/switches.spec.js` (the banner shows and
  hides; a switched-off game shows the sign). The pretend ARKS ID has `/test/switches` for the
  browser tests, on the port after the arcade's. The banner browser test answers
  `/api/banner` for its own page only, so a banner never shifts another test's page.

## Status reports to ARKS ID (2026-11-01, contract v12)

- **With ARKS ID on, the arcade reports how it's doing every five minutes** (the first
  one a few seconds after it starts): the version, commit, build date and Node version,
  how long it has been running, the size of its database, and the free and total disk
  space where its data lives. It goes to `POST /api/app/status` through the shared kit's
  new `kit/status-report.js` and the client's `appReport()`. ARKS ID shows it on the
  status page of its admin console, and marks the arcade "not reporting" after 15 quiet
  minutes.
- The arcade's admin page still opens with its own password, so it doesn't send the
  "console opened" events the Hub sends. Nothing changes in `.env` or the compose file.
- Tests: the ARKS ID suite waits for the first report and checks its numbers;
  `test/fake-arksid.js` takes reports and events (`fake.reports`, `fake.events`).

## Clueless, the daily crossword (2026-11-01)

The "small daily crossword" from the to-do list. Its id is `clueless` (page `public/clueless.*`,
admin side `public/admin-clueless.js`, server `clueless/`, accent periwinkle `#9d8cff`, emoji 📰).
The name rhymes with Wordless, the arcade's first game, and is what you are before you read the
clues.

- **Two crosswords a day**, seeded with `clueless|<date>|<level>`: the **Family mini** (`mini`,
  5 by 5, family clues only, words up to 5 letters) and **Grown-ups** (`big`, 7 by 7, family and
  grown-up clues, grown-up ones picked first). 7 by 7 rather than 9 by 9 because it fits a phone
  with big squares and fills reliably from a modest clue list. No unfiltered crossword: there are
  no adult clue packs, and adding them would need their own gated level.
- **Grids** (`clueless/grid.js`, no database): six hand-picked shapes per size (every word 3+
  letters, every square checked both ways, symmetric, in one piece; picked by trying every
  symmetric shape against the built-in clues and keeping the ones that fill most often), filled
  by backtracking with the most-constrained spot first, words in a date-seeded order, no repeats,
  a try budget per shape. `maker.js` adds the clues (seeded pick when a word has several).
  `puzzles.js` builds from every clued word, falls back to the built-in clues alone, and saves
  the result in `clueless_puzzles`, so a day's puzzle never changes once made (packs added or
  deleted mid-day only affect tomorrow). The built-in clues filled every shape on 1,100
  consecutive days in testing, in at most about half a second.
- **Clues:** `clueless/starter-clues.txt` has about 1,000 hand-written family clues (3 to 7
  letters, weighted toward crossword-friendly letters, because the first few hundred common words
  couldn't fill a 7 by 7). Clue packs come from the admin's Clueless tab: copy the prompt (a batch
  of words from `common-10k.txt` without a clue of that kind yet), paste the chatbot's `WORD: clue`
  lines (JSON works too). `clueless/clues.js` checks each one: on the family list, 3-7 letters,
  not British, clue 3-80 characters, the answer (or a word starting with it, or a 4+ letter word
  it starts with) not in the clue, and no clue word that only the unfiltered list has (that's the
  kids blocklist and the adult supplement). The same rules apply to grown-up clues, since that
  crossword isn't behind the adult PIN. Tables `clueless_packs` and `clueless_clues`.
- **Scoring** (`clueless/routes.js`, tables `clueless_runs` and `clueless_scores`), built like
  Sudoku's: the start time on the server, a 32-hex run id, pause and resume, the page never gets
  letters until the finish (Reveal returns only the asked-for squares, logs them in
  `revealed`, and they come back on reload). Check costs 5/10/20 seconds (square/word/puzzle),
  Reveal 15 seconds a letter, counted once per square. Finish checks the grid and refuses
  anything under 0.3 seconds per square typed (`CLUELESS_MIN_MS_PER_SQUARE` for the test suites
  only). First finish per player per day per crossword counts (`UNIQUE (day, level, who)`); one
  run per profile per day. `GET /test/answer/:id` exists only under `NODE_ENV=test`, for the
  browser test.
- **The page:** clue bar above the grid (tap to switch direction, arrows step through clues),
  Check and Reveal menus, Pencil, a direction switch, a QWERTY keyboard on phones (narrow screens
  or touch), the real keyboard everywhere, and Across and Down lists under it. At 390 by 844 the
  clue bar, the grid and the keyboard all fit on screen (the browser test checks). Progress is
  kept on the device by run id. Leaving the page or opening How to play pauses it.
- Wired into the home card, the QR picker, the admin game switches and stats, feedback, the dust
  sign, Comm Center posts (fastest-ever time per crossword), its own music in `public/blip.js`,
  the Dockerfile, the Playwright page list and a browser test that solves the mini through the
  page.
- Not done: no adult crossword,
  and no "reveal the whole puzzle" (a finish after that wouldn't mean much).

## Criss Cross (2026-11-01)

The crossword tile game from the to-do list ("a crossword"), built for playing on everyone's
own phone over days. Its id is `crisscross` (page `public/crisscross.*`, server `crisscross/`,
accent coral `#ff7a59`, emoji 🔡). Our own name, board, bonus pattern and tile bag.

- **Rules** (`crisscross/engine.js`, no database): an 11 by 11 board (fits a phone) with our
  own symmetric bonus pattern (3W corners, 2W diagonals and the star, 2L and 3L scattered), a
  66-tile bag (two blanks; values 1 to 10, balanced for our lists), racks of 7, +40 for all
  seven, swap needs 7 in the bag, six scoreless turns end the game, the usual leftover-tile
  adjustments at the end. Two-letter words come straight from `enable1.txt` (the dictionary
  tree only holds 3+), with British spellings and the kids blocklist applied the same way.
- **Games** (`crisscross/games.js`, tables `crisscross_games` and `crisscross_seats`): the whole
  game is one JSON blob that never leaves the server; `view()` builds what one player may see
  (their own rack, the bag as a count). `turn_profile` makes "your turn" counts cheap. Online
  games are profiles only (`X-Profile-Token`); pass-and-play games get a device key
  (`X-Game-Key`, stored hashed) and are open to guests. Waiting games and untouched local games
  are swept after 14 and 30 days.
- **Adult rules:** an unfiltered game needs the adult PIN or pass on every request, from every
  player; with ARKS ID on, invitees must be grown-ups' accounts and so must whoever asks.
- **The computer** (`crisscross/bot.js`): greedy, best score along every row and column via the
  dictionary tree, no blanks, main word 3+ letters. A whole bot-vs-bot game takes well under a
  second.
- **"Your turn"**: the home card gets a badge (`GET /api/crisscross/turns`, every minute), and
  the game's list shows whose turn, the last move and when. An open game polls every 8 seconds.
  No push nudges: ARKS ID's contract (v12) has no short-message channel (the clip inbox is for
  media clips), so none were added.
- Wired into the home card, the QR picker, admin switches and stats, feedback, the dust sign,
  its own music in `public/blip.js`, the Dockerfile, the Playwright page list and a browser
  test that places a first word. The stats `visit` limit is 2000 under `NODE_ENV=test`, because
  the browser suite now opens more pages from one address than the old 120 allowed.
- Not done: no Comm Center post for a big score, no chat (on purpose), no time limit on a turn,
  and the computer can't sit in an online game.

## Shuffle Scuffle (2026-11-01)

The word scramble from the to-do list, built as a timed race: everyone gets the same 6 or 7
mixed-up letters, races to find the word they spell (the full word), and scores for every
smaller word inside it too. Several rounds a game. Its id is `scuffle` (page
`public/scuffle.*`, server `scuffle/`, accent lime `#b6ff3b`, emoji 🔀).

- **Letters** (`scuffle/game.js`): the full word comes from `words/common-10k.txt` (6 and 7
  letters, read in file order), and must be on the kids list and have at least 8 words
  inside it. Unfiltered rounds hide a word from `words/spice-adult.txt` about 3 times in 10.
  Words inside the letters are found by walking Rambler's dictionary tree with letter
  counts, so the kids list (and `blocklist-kids.txt`) decides what kids can score. Any word
  using every letter counts as the full word. `game.js` has its own copy of the mulberry32 and
  FNV seed code so it can be loaded without opening the database (the browser test loads it).
- **Daily:** 4 rounds of 75 seconds (6, 6, 7, 7 letters), seeded with `scuffle|<date>` and
  always picked from the kids list, so the letters are the same whichever list is chosen; the
  list only changes which smaller words count, and board rows carry `dictionary`. Saved in
  `scuffle_scores` (`UNIQUE (day, who)`); a profile gets one daily per day
  (`scuffle_daily_plays`; reopening carries on while the game is still in memory).
- **Scoring** is all on the server: solo games live in memory (`scuffle/solo.js`, 3 hours),
  rooms in `scuffle/rooms.js`. Each round's clock starts on the server; words are checked
  there (letters, list, not already found) with 1.5 seconds of grace after the clock, and
  the round's words are only sent once it ends. Points: 10/20/35/60/90 by length, +100 for
  the full word, +50 for the first in a room. `SCUFFLE_TEST_SECONDS` allows 2-second rounds
  for the test suite only.
- **Rooms:** the same four-letter codes and Join a game board as the others, up to 12
  phones, host picks rounds, seconds and list. Latecomers can join mid-game. "I'm done" ends
  the round early once everyone connected is done. The unfiltered list needs the adult PIN
  or pass to host, and a lobby password to join.
- Wired into the home card, the QR picker, admin switches and stats, feedback, Comm Center
  posts (a new best daily score ever), its own music in `public/blip.js`, and the
  Playwright page list plus a browser test that finds a word.
- Not done: no "share a phone" (local) mode, since a race on one phone doesn't work well;
  free play has no board (the letters differ every game); the host can't change settings
  from the lobby screen yet (the API has `/rooms/:code/settings`).

## Sudoku (2026-11-01)

The maintainer picked Sudoku as the next game: the classic 9x9, a daily puzzle everyone
shares, Family, Easy, Medium and Hard, pencil marks, fastest-time boards, and phones first.

- **Puzzles** come from `sudoku/generator.js`, our own code: a seeded full grid (the same
  mulberry32 as the Rambler daily, seeded with `sudoku|<date>|<level>|<try>`), then
  numbers taken away in mirrored pairs while there's still one answer. Grading tries the
  puzzle like a person would: tier 1 is naked singles, tier 2 adds hidden singles, tier 3
  adds pointing/claiming and naked and hidden pairs, tier 4 is "tier 3 gets stuck". Family
  must be tier 1 with at least 46 numbers, Easy tier 2 with at least 36, Medium exactly tier
  3 (at least 27), Hard tier 4. A try that doesn't fit is thrown away and the next try is
  made, still from the date, so everyone gets the same puzzle. A day's four take a few
  milliseconds; `sudoku/routes.js` keeps them in memory.
- **Scoring** (`sudoku/routes.js`, tables `sudoku_runs` and `sudoku_scores`): Start records
  the start time on the server and returns a 32-hex run id and the puzzle (never the
  answer). Pause and resume are recorded there too. Finish checks the full grid against the
  answer and works out the time; anything the browser sends as a time is ignored. A finish
  faster than 0.4 seconds per square left to fill is refused (`SUDOKU_MIN_MS_PER_SQUARE`
  shortens that for the test suite only). Hints add 30 seconds, Check 15, and each wrong
  number caught by "Show my mistakes as I go" 10. Only the first saved finish per player per
  day per level counts (`UNIQUE (day, level, who)`, who being the profile or the guest's
  initials), and a profile gets one run per day per level, so reopening carries the clock on.
- **The page** (`public/sudoku.html`, `.js`, `.css`): a cover with Start (so the clock
  doesn't start while someone reads How to play), the board, Undo, Erase, Notes, Hint and
  Check, and a row of nine number buttons. Leaving the page pauses the run. Progress lives in
  this device's storage, keyed by run id. Opening How to play mid-puzzle pauses it.
- Wired into the home page card, the QR picker, the admin game switches ("Pardon our
  dust"), stats, feedback, Comm Center posts (a new fastest-ever time per level) and the
  Playwright page list. It has its own calm music in `public/blip.js`.
- Since the later 2026-11-01 change at the top of this file, a profile's squares and pencil
  marks follow it to another device, and the admin can take a single time off a board.

## Feedback goes to ARKS ID's one inbox (2026-11-01, contract v10)

- **With ARKS ID on (`ARKS_ID_URL` set), new feedback isn't kept in the Comm Center.**
  The card and `POST /api/comm/feedback` work as before (same checks and limits), then
  `arcade/comm.js` passes the note on to ARKS ID (`POST /api/app/feedback`) through the
  shared kit's `kit/feedback-relay.js`. Kinds map issue to broken and feature to idea;
  the game and the device ride along as the arcade's own facts (`extra`). The sender is
  the signed-in ARKS ID account (from the cookie, never the browser), or the name a guest
  typed. ARKS ID pings Discord, so the arcade doesn't.
- **ARKS ID away:** the note waits in `feedback_outbox` and goes again every minute; the
  sender is told it arrived either way. **ARKS ID older than v10** (it answers 404): the
  note is kept in the Comm Center as before.
- **My feedback** (`POST /api/comm/mine...`) asks ARKS ID with the person's ARKS ID
  session, so the admin's replies show up here. ARKS ID's stages map back to the arcade's
  statuses: New is `new`, Seen is `pending`, Pending is `in-progress`, Fixed is
  `completed`, and Won't fix is `canceled` (ARKS ID added Won't fix for this).
- **The admin page** says feedback lives in ARKS ID's admin console, with a link that
  opens it in a new tab, and how many notes are waiting to go. The Comm Center's older
  notes stay as a read-only archive: status, replies and delete are refused (409), but
  the note to self still saves. Nothing was moved or deleted.
- **Without ARKS ID** (public self-hosted copies), the Comm Center inbox works exactly as
  before.
- Tests: the ARKS ID suite (`test/arksid.test.js`), against `test/fake-arksid.js`, which
  gained the inbox. The "pictures folder full" checks there run with the pretend ARKS ID
  acting like one without the inbox, so they still cover the Comm Center's own storage.

## The shared kit (2026-11-01)

- Shared code now comes from one kit kept in the private repo (`../arks-internal/kit`).
  `kit/version.js` and `kit/burst-limit.js` replace `arcade/version.js` and
  `arcade/burst-limit.js`; `kit/security.js` and `kit/feedback.js` hold the shared
  parts, and `arcade/security.js` and `arcade/feedback.js` keep what's the arcade's
  own (its CSP, its looser `TRUST_PROXY` reading, picture storage, the 413 for a big
  picture). `public/dock.js`, `public/snapframe.js` and `public/avatars.js` are kit
  copies at the same paths as before.
- `kit/kit.json` records the kit's commit and a fingerprint for each file, and
  `npm test` runs `scripts/check-kit.js` first, so CI fails if a kit file is edited
  here. Change them in the kit, run its sync, and open a PR here. The Dockerfile copies
  `kit/` into the image.
- Messages that changed while the copies were made to agree: the profile's wait says
  "in a short time" instead of "in a few minutes", the no-profile wait ends "this one
  has sent them all", and the picture-too-big message uses the shared words.

## Which version is running (2026-11-01)

- `kit/version.js` (part of the shared kit) reads the version (package.json), the commit (`GIT_SHA`), the
  build date (`BUILD_DATE`) and Node's version once at startup. `/healthz` returns them
  alongside what it already said, and the admin page shows one quiet line at the bottom
  from `GET /api/admin/version` (admin only), the commit linking to GitHub. Players never
  see it. Feedback's "which build" uses the same module, so its commit is now 7
  characters instead of 12.
- CI also labels every image `sha-<commit>` and passes the build date in. Rolling back
  is in `CONTRIBUTING.md`.
- ~~`/healthz` still runs the Rambler season check and a forced theme pack refresh on
  every call~~: moved to a once-a-minute timer (see the top of this file).

## Review fixes and browser tests (2026-11-01)

- **#65** Who's playing? keeps keyboard focus inside its card, marks the rest of the
  page `inert` while it's open, and gives focus back when it closes. With ARKS ID on,
  every game page asks too (`ArcadeProfile.askIfNobody()`, called from `topbar.js`;
  the home page calls it from `hub.js`).
- **#65** Feedback limits shared with the other apps: pictures at most 1.5 MB (the card
  shrinks screenshots to fit), 500 MB of pictures in all (past it, notes arrive without
  their picture and the admin gets one note in the Comm Center, flag
  `feedback_pictures_full_flagged` in settings), and 5 notes an hour from one device
  for people without a profile. Profiles keep 30 in 3 minutes; the admin has no limit.
- **#65** ARKS ID photos and team pictures: the server fetches them from ARKS ID and
  serves them at `/api/arksid/photo/<profile>` (only to people signed in with ARKS ID
  and the admin). A profile's avatar is then `photo:<profile>:<version>:<icon>`, drawn
  by `public/avatar-photo.js` (kept out of the shared `avatars.js`), and the icon
  shows whenever the picture can't load. The address checks are in
  `arcade/arksid-photo.js`.
- **Browser tests** (`npm run test:browser`, Playwright, a dev dependency only): every
  page loads cleanly at phone and laptop size, Who's playing? can't be skipped, and a
  guest can't open adult levels. CI runs them as their own job. See `CONTRIBUTING.md`.

## Feedback tracked like GitHub issues (2026-11-01)

The maintainer chose this for all their apps. In the arcade:

- **Statuses** keep their stored names but read New, Seen, Pending, Fixed and Won't fix
  (`new`, `pending`, `in-progress`, `completed`, `canceled`). Opening an item's replies
  in admin marks a new one Seen. Fixed and Won't fix move to the sender's Archive; a
  reply from the sender after that puts it back as Seen.
- **Replies** both ways (`comm_feedback_replies`). The admin's "note to self" stays
  private, as before.
- **Each side's own copy:** `admin_hidden` and `sender_hidden`. Admin's Delete is
  "Delete for me"; it's gone for good once both deleted it, or when it came from someone
  with no profile.
- **My feedback** in the Who's playing? card, for a profile: Open and Archive lists,
  the thread, a reply box, Edit (until it's done) and Delete my copy. Its calls are
  `POST /api/comm/mine[/:id[/reply|/edit|/delete]]` with the profile's token in the
  body, never in the address.

## The ARKS look (2026-10-29)

The maintainer approved a preview and chose: the whole arcade on the Vice background,
panels and text (`public/look.css`), and one top bar on every page
(`public/topbar.css`, built on game pages by `public/topbar.js`), the same as their
other apps. Game accents, the 8-bit characters, slogans, INSERT COIN and the gold for
coins and wins stay. Wordless keeps its own look but gets the bar. The bar on game
pages is pinned (`position: fixed`) with a spacer under it, and it's a `<div>`, not a
`<header>`, because some games style every `<header>`. Adult mode's pink frame and
ADULTS ONLY tab are now the signal for grown-up mode (`docs/DESIGN.md`).

## The sticky top bar (2026-10-27)

The home page's top bar now stays at the top of the screen. Once you scroll it shrinks
to one thin row: the rotating slogan and INSERT COIN fade away, and the title gets
smaller. While anyone is hosting a game, a LIVE pill with the number of games fades into
the bar as the lobby scrolls away, and tapping it jumps back to the lobby. The footer
logo fades in as you reach the bottom, and nothing shows a scroll bar.

- `public/dock.js` does the shrinking and fading. It comes from the shared kit, so change
  it there, not here.
- The title lockup is a little smaller (46 pixels tall instead of 60), and the two side
  columns share the leftover room, so the title stays centered on a phone too.
- The game pages keep their own headers for now.

## Last session (2026-10-24)

**Done and merged** (each its own PR, CI green, image published):

- #24 gentler adult level wording, and Rambler's adult PIN screen fixed (it
  looks like the other games' and checks the PIN on entry).
- #25 Rambler rooms ask for initials once, not on every room update.
- #26 Node security updates arrive on their own (exact `node:22.23.4-alpine`,
  weekly Dependabot, monthly rebuild).
- #28 Play again sits at the top right of every end screen.
- #29 Rambler's board stays up after the round; tap a word to see its path.
  #32 lines up the found and missed columns.
- #30 a profile locks after 5 wrong PINs and a device after 20; admin can
  unlock both. Only wrong PINs count.
- #31 turn games on and off from admin, with the "Pardon our dust" sign.
- #33 and #35 Rambler and Wordless no longer scroll sideways on phones.
- #34 package description, and Wordless keeps its own look (decided).
- #36 each profile chooses its name or initials on the high-score boards,
  past scores included; profiles aren't asked for initials anymore.
- #37 the feedback bug: a tiny red bug on every page opens a feedback card
  with a marked-up screenshot, merged into the Comm Center inbox.
- Cleaned up GitHub: the last merged branch is deleted.

**In progress:**

- **The feedback bug in the Hub and ARKS ID:** the maintainer said go; their
  sessions build it from `arks-internal/conventions/feedback.md`.

## To-do list (checkbox list; pinned items wait here)

Since 2026-10-24 the one to-do list for every ARKS product lives in the
maintainer's private roadmap (`arks-internal/ROADMAP.md`), worked from one
session for all the repos. This copy is the Arcade's part of it; tick items
off in both places. One rule from the roadmap shapes the Arcade's next big
item: when it signs in through ARKS ID (`ARKS_ID_URL` set), ARKS ID owns
everything about a person, and the Arcade's own profile PINs, locks,
board-name setting and adult PIN are only for copies running without it.

- **Play-test on the server:** pull the new image on the server and try
  everything from #15 to #37. Fix what turns up.
- **Start a new game:** the next one from the private feedback list. Sudoku, Shuffle
  Scuffle (the word scramble), Criss Cross (the crossword tile game), Clueless (the daily
  crossword), Tumbler Rumble (the lock cabinet), Disco Drop (the drop cabinet) and Moonshot
  (the batting cage) were built on 2026-11-01.
- **Achievements step 1:** waits for the maintainer's markup of the private
  plan. Then build step 1 (age groups, the feats engine, Rambler milestones
  moved over).
- **Node 26:** after 2026-10-28, move to an exact Node 26 version. The
  `body-parser` warning was patched with `npm audit fix` instead of Express 5
  (2026-10-25), so Dependabot #3 closed as replaced; Express 5 can come later
  as its own change.
- ~~**Get Claude in Chrome connected**~~: done. It was used on 2026-11-01 to check
  the review fixes, and the Playwright browser tests now run in CI as well.

## Parked until closer to finished

- **Passkey sign-in for admin** (fingerprint, face or phone instead of typing
  the password). The `.env` password stays as the recovery; no email
  recovery, by design. Passkeys are tied to the site's name, so one made on
  `localhost` won't work on the server's name: register a new one there.
  They need `localhost` or HTTPS. Plan: `@simplewebauthn/server` (rather than
  hand-rolling the crypto), a credentials table, register/sign-in endpoints
  that issue the same session cookie, and a "Manage passkeys" list in admin.
- **Shared family accounts ("ARKS ID")**: planned and approved. The
  contract is in the private `arks-id` repo (`docs/SPEC.md`); see CLAUDE.md
  for how to use it. The arcade integrates last (after ARKS ID, the Hub's
  sign-in and passkeys). **Built against ARKS ID contract v17** (2026-11-14): the `invite` kind is gone, because nobody is invited to anything anymore (the arcade stopped sending it in #155). Before that, v16 (2026-11-13): every notification says its kind (turn, started, chat; invite until v17), who it's from and the game, so ARKS ID can send it to the phone, Discord's #turns or both; chat messages tell the people in the room who aren't looking (never the words); and a new #1 on an all-time board goes to #trophies (`trophy` on a Comm Center post, `push.trophy`). Before that, v15 (2026-11-07): notifications when it's your turn in
  Words with Family (see the top of this file). Before that, v14 (2026-11-01): TVs (the pairing
  code sign-in, adults' night, see the top of this file). Before that, v13 (2026-11-01): game
  switches and the banner from ARKS ID's admin console (see the top of this file). Before
  that, v12 (2026-11-01): status reports for ARKS ID's admin console. Before that, v10
  (2026-11-01): feedback goes to ARKS ID's one inbox. Before that, v8 (2026-10-28): silent
  sign-in (at most once an hour, `/auth/signin?silent=1`, so someone signed in to ARKS ID
  elsewhere is signed in here with no tap). Before that, v7 (2026-10-26):
  sign-in, `/device` for guest play, `boardName`, the clip inbox, avatars from
  the account (`avatar.art`, or the icon as `arks:<icon>:<color>`), and
  handing a guest's name and avatar to sign-up (`/api/prefill`).
  `public/avatars.js` comes from the shared kit, like the other apps' copies, so
  change it there and sync it over.
  The Hub already signs in through ARKS ID (arks-family-hub PR #26, contract
  v3). When the arcade does, its `server/arksid.js` and `test/harness.js` (a
  pretend ARKS ID for tests) are worth copying. Two lessons from it: profile
  photos are fetched by the server, so the browser only talks to the app, and
  there's no Switch button, because Sign out is how people switch.

## Deployment

**Being deployed** (2026-10-21, pulling `:latest`). The host, port and proxy
name are tracked in the private `arks-family-hub` repo, not here, because
this repo is public. Two things to know:

- The server's port 3000 is taken, so its `.env` sets `HOST_PORT`.
- The family dashboard shows an arcade tile with a live status chip read
  from `/healthz`. Keep that endpoint working and cheap.

## Good to know

- **Still in beta.** Local scores and profiles don't matter yet, so wiping or
  renaming the local database is fine.
- **Dropped ideas**, so they don't come back by accident: Short Fuse (replaced by
  Uh-Oh: Part Deux and Dare Devil), the Kaleidoscope doodle pad (too young for
  the audience), and making the repo private.
- More games will be added over time.

## Smaller to-dos

- `DISCORD_WEBHOOK_URL` is unset locally, so theme/profile requests don't
  notify. That's expected in dev.
