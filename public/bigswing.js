'use strict';

// Big Swing's page: the game (cab-swing.js) runs in the cabinet frame (cab-frame.js), and GameShell handles the
// game-over panel and the high scores. The page sends the runs it counted; the server only refuses a score no real
// game could reach (arcade/scores.js), the deliberate exception the 3D cabinet games make to "the server decides".
(() => {
  const $ = id => document.getElementById(id);

  const shell = GameShell.create({
    game: 'bigswing', boards: { runs: 'Runs' }, mount: $('cab'),
    onAgain: () => frame.start()
  });

  const frame = CabFrame.run({
    game: CAB.games[0], root: $('cab'), muteBtn: $('muteBtn'), musicBtn: $('musicBtn'),
    onStart: () => shell.hideOver(),
    onOver: g => {
      const f = g.final();
      // the game's own THREE OUTS banner shows first, then the panel
      shell.over({ score: f.score, board: f.board, detail: f.detail, title: g.big ? 'The Big Win! 🏆' : 'Three outs!', delay: 1600 });
    }
  });

  $('scoresBtn').addEventListener('click', () => shell.openScores('runs'));
  Blip.muteButton($('muteBtn'));
  Blip.musicButton($('musicBtn'));

  // ---- how to play -------------------------------------------------------------------------------
  const help = Tutorial.create('bigswing', [
    {
      emoji: '⚾', title: 'Pull back, let go, swing',
      html: `<p>A ball rolls down the track to your bat at home plate. <b>Hold</b> to pull the bat back, and <b>let go</b> to swing. The longer you hold, the harder the swing.</p>
        <p>Swing early and the ball goes left, swing late and it goes right.</p>
        <table>
          <tr><td>📱 Touch screen</td><td>Hold the game or the big button under it.</td></tr>
          <tr><td>⌨️ Keyboard</td><td>Hold <b>Space</b>. <b>P</b> pauses.</td></tr>
          <tr><td>🎮 Controller</td><td>Hold <b>X</b>, <b>R1</b> or the right trigger. <b>Start</b> pauses.</td></tr>
        </table>`
    },
    {
      emoji: '🏟️', title: 'Singles, doubles and home runs',
      html: `<p>The slots at the back wall are a single (<b>1B</b>), a double (<b>2B</b>), a triple (<b>3B</b>) or an <b>OUT</b>, and they shuffle before every pitch.</p>
        <p>A full-power swing that meets the ball right over the plate flies up into the <b>HOME RUN</b> target.</p>
        <p>Every runner who gets home is a run. An <b>OUT</b> slot, three strikes, or a hit too weak to reach the back wall is an out. Three outs and it's Game over.</p>`
    }
  ]);
  $('helpBtn').addEventListener('click', () => { frame.pause(); help.open(); });
})();
