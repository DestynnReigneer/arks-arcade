'use strict';

// ARKS Train Station's page: the game (cab-train.js) runs in the cabinet frame (cab-frame.js), and GameShell handles the
// game-over panel and the high scores. The cars' names are this arcade's own, set on the admin page; the page fetches
// them before the train is built. The page sends the points it counted; the server refuses a score no real game could
// reach (arcade/scores.js), the deliberate exception the 3D cabinet games make to "the server decides".
(async () => {
  const $ = id => document.getElementById(id);
  const game = CAB.games[0];

  // The arcade's car names (the game keeps its made-up ones if this can't be reached).
  try {
    const r = await fetch('/api/train-cars');
    const d = r.ok ? await r.json() : null;
    if (d && Array.isArray(d.cars) && d.cars.length === 8) {
      game.cars = d.cars.map(c => [c.name, c.kind]);
      // The cars' pictures and 8-Bit characters, loaded before the station is built (a few seconds at most; a car whose
      // picture doesn't come keeps its letter).
      const load = src => new Promise(resolve => {
        if (!src) return resolve(null);
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        setTimeout(() => resolve(null), 4000);
        img.src = src;
      });
      game.carPics = await Promise.all(d.cars.map(c => load(c.picture)));
      // The character alone, without its circle, and holding still: the station moves it (cab-train.js).
      const drawn = id => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(Avatars.html(id)
        .replace('<svg ', '<svg width="512" height="512" ').replace(/<circle [^>]*\/>/, '').replace(/<animateTransform [^>]*\/>/g, ''));
      game.carBits = await Promise.all(d.cars.map(c => load(!c.picture && c.character ? drawn(c.character) : null)));
    }
  } catch { /* made-up names it is */ }

  const shell = GameShell.create({
    game: 'train', boards: { points: 'Points' }, mount: $('cab'),
    onAgain: () => frame.start(),
    onSetup: () => frame.setup()
  });

  const frame = CabFrame.run({
    game, root: $('cab'), muteBtn: $('muteBtn'), musicBtn: $('musicBtn'),
    onStart: () => shell.hideOver(),
    onSetup: () => shell.hideOver(),
    onOver: g => {
      const f = g.final();
      shell.over({ score: f.score, board: f.board, detail: f.detail, title: `Last stop, level ${g.level || 1}`, delay: 1600 });
    }
  });

  $('scoresBtn').addEventListener('click', () => shell.openScores('points'));
  Blip.muteButton($('muteBtn'));
  Blip.musicButton($('musicBtn'));

  // ---- how to play -------------------------------------------------------------------------------
  const help = Tutorial.create('train', [
    {
      emoji: '🚂', title: 'Drop the ball into the train',
      html: `<p>A train of eight cars circles the track. <b>Tap</b> to send a ball down the spiral and off the end of the ramp, one ball at a time. Time it so it lands in a car.</p>
        <p>The ball takes a few seconds to get there, so aim for the car that's coming, not the one under the ramp.</p>
        <table>
          <tr><td>📱 Touch screen</td><td>Tap the game or the big button.</td></tr>
          <tr><td>⌨️ Keyboard</td><td><b>Space</b> drops a ball. <b>P</b> pauses.</td></tr>
          <tr><td>🎮 Controller</td><td><b>X</b>, <b>R1</b> or the right trigger drops a ball. <b>Start</b> pauses.</td></tr>
        </table>`
    },
    {
      emoji: '💡', title: 'Light all 8 cars',
      html: `<p>Land a ball in a car and its name lights up on the station. The shorter the car, the more points you get.</p>
        <p>Light all eight for <b>All Aboard</b>. You get a big bonus and 15 new balls, and you move up to the next level. The game ends when you're out of balls.</p>`
    }
  ]);
  $('helpBtn').addEventListener('click', () => { frame.pause(); help.open(); });
})();
