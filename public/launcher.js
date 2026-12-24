'use strict';

// ARKS Launcher's page: the game (cab-launcher.js) runs in the cabinet frame (cab-frame.js), and GameShell handles the
// game-over panel and the high scores. The page sends the points it counted; the server refuses a score no real game
// could reach (arcade/scores.js), the deliberate exception the 3D cabinet games make to "the server decides".
(() => {
  const $ = id => document.getElementById(id);

  const shell = GameShell.create({
    game: 'launcher', boards: { points: 'Points' }, mount: $('cab'),
    onAgain: () => frame.start(),
    onSetup: () => frame.setup()
  });

  const frame = CabFrame.run({
    game: CAB.games[0], root: $('cab'), muteBtn: $('muteBtn'), musicBtn: $('musicBtn'),
    onStart: () => shell.hideOver(),
    onSetup: () => shell.hideOver(),
    onOver: g => {
      const f = g.final();
      shell.over({ score: f.score, board: f.board, detail: f.detail, title: `Out of balls on level ${g.level || 1}`, delay: 1600 });
    }
  });

  $('scoresBtn').addEventListener('click', () => shell.openScores('points'));
  Blip.muteButton($('muteBtn'));
  Blip.musicButton($('musicBtn'));

  // ---- how to play -------------------------------------------------------------------------------
  const help = Tutorial.create('launcher', [
    {
      emoji: '🚀', title: 'Pull back and launch',
      html: `<p><b>Press and hold</b> to fill the power bar, <b>let it go</b> to launch. A white line marks your last pull.</p>
        <p>The ball pushes through the clear gates on the way up, but they won't let it back down. When it stops, the last gate it passed is what you win.</p>
        <table>
          <tr><td>📱 Touch screen</td><td>Hold the game or the big button, and let go.</td></tr>
          <tr><td>⌨️ Keyboard</td><td>Hold <b>Space</b> and let go. <b>P</b> pauses.</td></tr>
          <tr><td>🎮 Controller</td><td>Hold <b>X</b>, <b>R1</b> or the right trigger, and let go. <b>Start</b> pauses.</td></tr>
        </table>`
    },
    {
      emoji: '🎰', title: 'The Super Bonus',
      html: `<p>The glowing green gate is the <b>Super Bonus</b>. It has tight gates on both sides, so a soft launch stops short and a hard one sails past. Its jackpot grows every time you miss it.</p>
        <p>Land the jackpot to level up. You only have 8 balls, level up to refill (from level 6 on, a refill is 4).</p>`
    }
  ]);
  $('helpBtn').addEventListener('click', () => { frame.pause(); help.open(); });
})();
