'use strict';

// How to play Rambler, behind the ? button.
window.ramblerTutorial = Tutorial.create('rambler', [
  {
    emoji: '🔠', title: 'The goal',
    html: `<p>You get a grid of letter tiles. <b>Ramble</b> from letter to letter, chaining them into <b>as many words as you can</b> before the timer runs out.</p>
      <p>Longer words score <b>a lot</b> more.</p>`
  },
  {
    emoji: '👆', title: 'Making a word',
    html: `<p><b>Drag your finger</b> across letters that <b>touch</b> (up, down, sideways or diagonally), then let go. You can also <b>type the word</b> and tap Add.</p>
      <ul><li>Each letter tile can only be used <b>once</b> per word.</li>
        <li>Words need at least <b>3 letters</b>. On Hard, and on Normal with the 5×5 grid, they need 4.</li></ul>`
  },
  {
    emoji: '👥', title: 'Playing with others',
    html: `<p>The classic Boggle rule: if <b>two of you</b> find the same word, <b>neither of you</b> gets points for it.</p>
      <p>So hunt for the words nobody else will think of.</p>`
  },
  {
    emoji: '💡', title: 'Coins and hints',
    html: `<p>Sign in with <b>ARKS ID</b> to earn <b>coins</b>, streaks and badges as you play.</p>
      <p><b>Hint</b> spends coins to show you a word that's on the grid.</p>`
  }
]);
