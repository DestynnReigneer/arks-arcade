'use strict';

// Tower Defense's rules, with no idea how it's drawn: the map, the roads,
// towers, enemies, waves, gold and lives. The page calls step() every frame;
// the tests play whole games with it.
//
// Waves come on their own: after a wave is cleared there's a short break
// (BREAK seconds) to build, then the next one starts. Calling it before the
// timer runs out pays bonus gold, more the earlier you call. The first wave
// waits until you've built something (or pressed start).
//
// Every map is 18 squares wide and 10 tall (the page turns it on an upright
// phone). Distances are in squares and times in seconds.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TowersEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const COLS = 18, ROWS = 10;
  const WAVES = 25;   // the most common length; each map says its own
  const FIRST_BREAK = 30, BREAK = 15;
  // A tower on raised ground (a hill, a rooftop, a mesa) reaches this much farther.
  const HIGH_REACH = 0.6;
  // Monsters on the rushing side of a fork (or one way in) walk this much faster.
  const RUSH = 1.35;

  // How hard: monsters' health, the lives and gold you start with, and how much
  // every point is worth (so a Hard game's score beats the same game on Easy).
  const DIFFICULTY = {
    easy: { label: 'Easy', hp: 0.8, lives: 30, gold: 1.15, points: 1 },
    medium: { label: 'Medium', hp: 1, lives: 20, gold: 1, points: 1.5 },
    hard: { label: 'Hard', hp: 1.2, lives: 15, gold: 0.9, points: 2 }
  };

  // Each map: its roads as waypoints at square centers (x across, y down; -1 or
  // 18 is just off the edge), each one a whole way from a way in to the castle,
  // and a picture of the ground, one letter a square:
  //   '#' road (must match the roads exactly)   '.' ground you can build on
  //   '^' raised ground you can build on (a tower there reaches farther)
  //   '~' water, ice or lava   'T' a tree or cactus   'R' a rock
  //   'B' a building   'F' a tent or ride   (nothing can be built on those)
  //   'D' a dock, a boardwalk or a stone bridge over the water: you can build on it
  //   'P' a rooftop, a wall or a platform you can build on (a tower there reaches farther)
  // kind: 'one' road; 'fork' splits and joins again, and each wave takes one
  // way, picked at random; 'two' ways in, used in turn.
  // bridge: the square where the road crosses itself; monsters on their first
  // pass are under it, out of every tower's reach.
  // decks: road squares with a footbridge over them. A tower can stand on one, and
  // monsters walk under it (towers still hit them).
  // tunnel: road squares inside a tunnel or under a roof. Nothing reaches a monster
  // in there, flying ones included.
  // covers: things the road passes behind, [x, y, what]. They're only looks: towers
  // still hit a monster behind one.
  // props: a little picture on a square, [x, y, emoji], only looks (the frozen ship's sail).
  const MAPS = {
    snail: {
      label: 'Snail Shell Garden', theme: 'garden', kind: 'one', waves: 30, gold: 190, hp: 0.85,
      blurb: 'The road spirals in to the snail\'s burrow in the middle. It\'s the longest road there is, with 30 waves to hold off.',
      routes: [[[-1, 1], [16, 1], [16, 8], [1, 8], [1, 3], [14, 3], [14, 6], [5, 6]]],
      ground: [
        'T.....^^.....T..TT',
        '#################T',
        '................#.',
        '.##############.#.',
        '.#..^^......~~#.#.',
        '.#..^^......~~#.#.',
        '.#...##########.#.',
        '.#......T.......#T',
        '.################.',
        'TT.....^^.....T..T'
      ]
    },
    creek: {
      label: 'Wiggle Creek Meadow', theme: 'meadow', kind: 'one', waves: 25, gold: 180, hp: 1.05,
      blurb: 'A road of soft bends with a creek running past. The inside of each bend is a good spot for defense.',
      routes: [[[-1, 2], [3, 2], [3, 7], [8, 7], [8, 2], [13, 2], [13, 7], [18, 7]]],
      ground: [
        '.T.....^^.......~.',
        '..........T.....~.',
        '####....######..~T',
        '...#....#....#.~~.',
        '...#.~~.#.^^.#.~..',
        '...#.~~.#.^^.#.~..',
        '.T.#....#....#.~..',
        '...######....#####',
        '..T......T.....~..',
        '...^^..........~.T'
      ]
    },
    fair: {
      label: 'Figure-Eight Fair', theme: 'fair', kind: 'one', waves: 25, gold: 180, hp: 1.05,
      blurb: 'The road loops around and crosses over itself on a bridge. Monsters under the bridge are safe so prepare to take them out when they reappear.',
      routes: [[[-1, 5], [10, 5], [10, 1], [5, 1], [5, 8], [14, 8], [14, 3], [18, 3]]],
      bridge: [5, 5],
      ground: [
        'FF......^^......FF',
        '.....######.......',
        '..F..#....#.......',
        '.....#.^^.#...####',
        '.....#.^^.#...#...',
        '###########...#...',
        '.....#........#.F.',
        '..F..#..FF....#...',
        '.....##########...',
        '...........^^....T'
      ]
    },
    loop: {
      label: 'Lakeside Loop', theme: 'city', kind: 'one', waves: 25, gold: 190, hp: 1.1,
      blurb: 'The road runs around a lake in the middle of the city. Build on the rooftops for a farther reach.',
      routes: [[[-1, 1], [16, 1], [16, 8], [-1, 8]]],
      ground: [
        'BB.^^.BB..^^.BB.BB',
        '#################B',
        '................#.',
        '..~~~~~~~~~~~...#.',
        '..~~~~~~~~~~~~..#^',
        '..~~~~~~~~~~~~..#^',
        '..~~~~~~~~~~~...#.',
        '................#.',
        '#################B',
        'BB.^^.BB..^^.BB.BB'
      ]
    },
    fork: {
      label: 'Frosty Fork', theme: 'ice', kind: 'fork', waves: 30, gold: 200, hp: 1.05,
      blurb: 'The road splits around a frozen pond and joins again. Each wave picks a side, sometimes going faster, be prepared.',
      routes: [
        [[-1, 4], [4, 4], [4, 1], [12, 1], [12, 4], [18, 4]],
        [[-1, 4], [4, 4], [4, 8], [12, 8], [12, 4], [18, 4]]
      ],
      ground: [
        'T.T......^^....T.T',
        '....#########.....',
        '..^.#.......#..T..',
        '..^.#.~~~~~.#.....',
        '#####.~~~~~.######',
        '....#.~~~~~.#.....',
        '....#.~~~~~.#..^^.',
        '.T..#.......#.....',
        '....#########...T.',
        'T.T.....^^.....T.T'
      ]
    },
    lava: {
      label: 'Lava Run', theme: 'desert', kind: 'two', waves: 30, gold: 220, hp: 1.05,
      blurb: 'Two ways across the desert, meeting in the middle. Each path may sometimes make monsters walk faster. The hardest map of all.',
      routes: [
        [[-1, 1], [6, 1], [6, 5], [11, 5], [11, 2], [15, 2], [15, 7], [18, 7]],
        [[-1, 8], [6, 8], [6, 5], [11, 5], [11, 2], [15, 2], [15, 7], [18, 7]]
      ],
      ground: [
        '..T.....~~....T...',
        '#######.....^^....',
        '..~~..#....#####..',
        '..~~..#.^^.#...#..',
        '..~~..#.^^.#.~.#..',
        '..~~..######...#.T',
        '......#..R.....#..',
        '.T....#.~~.....###',
        '#######.~~.....^^.',
        '...T....~~..T.....'
      ]
    },
    harbor: {
      label: 'Fishhook Harbor', theme: 'harbor', kind: 'one', waves: 25, gold: 190, hp: 1,
      blurb: 'The road comes in from the top, runs all the way around the harbor and ends on the long pier in the middle. Build on the docks to get closer to the road.',
      routes: [[[8, -1], [8, 2], [2, 2], [2, 7], [15, 7], [15, 2], [11, 2], [11, 5]]],
      covers: [[4, 7, 'crane'], [5, 7, 'crane'], [15, 4, 'crane']],
      ground: [
        'BB..BB..#.......BB',
        '........#.........',
        '..#######..#####..',
        '..#~~D~~~~~#~~~#..',
        '..#~~D~~D~~#~D~#^^',
        '..#~~DDDD~~#~D~#^^',
        '..#~~~~~D~~~~D~#..',
        '..##############..',
        '..................',
        'T.................'
      ]
    },
    town: {
      label: 'Chimney Street', theme: 'town', kind: 'one', waves: 25, gold: 180, hp: 1,
      blurb: 'The road winds up and down four streets between rows of houses. Build on the rooftops for a farther reach, or on the three footbridges that cross right over the road.',
      routes: [[[2, -1], [2, 8], [6, 8], [6, 1], [10, 1], [10, 8], [14, 8], [14, 1], [18, 1]]],
      decks: [[6, 5], [10, 4], [14, 5]],
      covers: [[2, 3, 'arch'], [10, 6, 'line'], [14, 3, 'line']],
      ground: [
        '..#...............',
        '..#PPP#####PPP####',
        'P.#PBP#...#PBP#...',
        'P.#PBP#PPP#PBP#PPP',
        'P.#PPP#PPP#PPP#PPP',
        'P.#PPP#PBP#PPP#PBP',
        'P.#PPP#PBP#PPP#PBP',
        'P.#...#PPP#...#PBP',
        '..#####PPP#####PPP',
        'TT..............TT'
      ]
    },
    forest: {
      label: 'Tall Timber Trail', theme: 'forest', kind: 'one', waves: 25, gold: 200, hp: 1,
      blurb: 'A short trail that climbs through the woods like a staircase. The big trees hang over it, so you see monsters, lose them behind the leaves, and see them again. Build on the tree houses for a farther reach.',
      routes: [[[-1, 8], [3, 8], [3, 6], [7, 6], [7, 4], [11, 4], [11, 2], [15, 2], [15, -1]]],
      covers: [[1, 8, 'tree'], [5, 6, 'tree'], [6, 6, 'tree'], [7, 5, 'tree'], [10, 4, 'tree'], [13, 2, 'tree'], [14, 2, 'tree']],
      ground: [
        'TTT...TT.......#..',
        'TTT......T.....#..',
        '...........#####..',
        '.....P.....#......',
        'T....P.#####.P....',
        'T......#.....P....',
        '...#####..........',
        '...#.....PP.....TT',
        '####........~~~.TT',
        '....TT......~~~.TT'
      ]
    },
    ropes: {
      label: 'Rope Bridge Canyon', theme: 'canyon', kind: 'one', waves: 25, gold: 200, hp: 0.95,
      blurb: 'The road drops in from the top, snakes between two deep gorges and leaves at the bottom. Rope bridges hang over the gorges and the road. Build on them to stand right over the monsters.',
      routes: [[[3, -1], [3, 7], [8, 7], [8, 2], [13, 2], [13, 10]]],
      decks: [[3, 3], [8, 5], [13, 6]],
      ground: [
        '^^.#.~~........^^.',
        '^^.#.~~........^^.',
        '...#.~~.######....',
        '...#DDD.#....#....',
        '...#.~~.#.~~.#..R.',
        '^^.#.~~.#.~~.#....',
        '^^.#....#.DDD#....',
        '...######.~~.#....',
        '..........~~.#..^^',
        'RR........~~.#..^^'
      ]
    },
    ruins: {
      label: 'Twin Gate Ruins', theme: 'ruins', kind: 'one', waves: 30, gold: 190, hp: 1,
      blurb: 'A long road through the old ruins, in and out of two gates. Build on the walls for a farther reach.',
      routes: [[[-1, 8], [4, 8], [4, 5], [1, 5], [1, 1], [8, 1], [8, 4], [12, 4], [12, 1], [16, 1], [16, 8], [9, 8]]],
      covers: [[4, 6, 'gate'], [10, 4, 'gate']],
      ground: [
        'T.........P.......',
        '.########.P.#####.',
        '.#......#.P.#...#.',
        '.#...~~.#.P.#.^.#.',
        '.#......#####.^.#T',
        '.####.....P.....#T',
        '..PP#PPPPPPPPPP.#.',
        '....#...........#.',
        '#####.BB.########.',
        '......BB.........T'
      ]
    },
    bog: {
      label: 'Boardwalk Bog', theme: 'swamp', kind: 'fork', waves: 30, gold: 230, hp: 0.85,
      blurb: 'The road splits and rejoins around the bog. Each wave picks a side, sometimes going faster. Build on the boardwalk to reach both paths.',
      routes: [
        [[-1, 2], [4, 2], [13, 2], [18, 2]],
        [[-1, 2], [4, 2], [4, 7], [13, 7], [13, 2], [18, 2]]
      ],
      covers: [[10, 2, 'willow'], [11, 2, 'willow'], [6, 7, 'willow']],
      ground: [
        '.......T........~~',
        '..................',
        '##################',
        '....#~~~DD~~~#....',
        '....#~DDDDDD~#....',
        '~~..#~~~DD~~~#.TT.',
        '~~..#~~~DD~~~#....',
        '~~..##########....',
        '~~.............^^^',
        '~~.............^^^'
      ]
    },
    clock: {
      label: 'Clock Tower Square', theme: 'town', kind: 'two', waves: 30, gold: 220, hp: 0.9,
      blurb: 'Two roads, from the left and from the bottom, meet in the square and leave together. A covered market stands over the road after that, and nothing can reach a monster while it\'s inside.',
      routes: [
        [[-1, 1], [6, 1], [6, 5], [11, 5], [11, 8], [18, 8]],
        [[2, 10], [2, 5], [6, 5], [11, 5], [11, 8], [18, 8]]
      ],
      tunnel: [[8, 5], [9, 5]],
      covers: [[6, 3, 'clock']],
      ground: [
        '........BB.......T',
        '#######......PPP.T',
        '...PPP#PPP...PPP..',
        'B..PPP#PPP........',
        '......#.........^^',
        '..##########PPP.^^',
        '..#........#PPP...',
        '..#BB..PPP.#......',
        '..#BB..PPP.#######',
        'T.#...............'
      ]
    },
    mine: {
      label: 'Tunnel Mountain', theme: 'mine', kind: 'one', waves: 25, gold: 210, hp: 0.9,
      blurb: 'The road climbs to the mountain, goes through a tunnel and comes back down. Nothing reaches a monster inside the tunnel, so be ready where they come out. The ledges beside the tunnel are higher ground.',
      routes: [[[-1, 7], [5, 7], [5, 2], [12, 2], [12, 7], [18, 7]]],
      tunnel: [[7, 2], [8, 2], [9, 2], [10, 2]],
      ground: [
        'TT.....RRRR.....RR',
        'TT.....PPPP.....RR',
        '.....########.....',
        '.....#.PPPP.#.....',
        '.^^..#.RRRR.#..^^.',
        '.^^..#.^^^^.#..^^.',
        '.....#......#.....',
        '######......######',
        '.......~~~~.......',
        'TT.....~~~~.......'
      ]
    },
    ship: {
      label: 'Frozen Ship Lake', theme: 'ice', kind: 'one', waves: 25, gold: 200, hp: 0.95,
      blurb: 'The road loops around a frozen lake and crosses over itself on an ice bridge. Monsters under the bridge are safe. A ship is stuck in the ice, and you can build on its deck in the middle of the loop.',
      routes: [[[-1, 3], [12, 3], [12, 7], [5, 7], [5, -1]]],
      bridge: [5, 3],
      covers: [[8, 3, 'pine'], [9, 7, 'pine']],
      props: [[9, 4, '⛵']],
      ground: [
        'TT...#...T......TT',
        '.....#..........TT',
        '.....#............',
        '#############.....',
        '.....#~~~D~~#.^^..',
        '.....#~~DDD~#.^^..',
        '.^^..#~~~~~~#.....',
        '.^^..########.....',
        '..................',
        '~~~............TTT'
      ]
    },
    switchbacks: {
      label: 'Volcano Switchbacks', theme: 'desert', kind: 'one', waves: 30, gold: 180, hp: 0.9,
      blurb: 'The road zigzags up the side of the volcano with lava running between each stretch. Build on the old stone bridges to reach both sides.',
      routes: [[[-1, 8], [16, 8], [16, 6], [1, 6], [1, 4], [16, 4], [16, 2], [8, 2], [8, -1]]],
      ground: [
        '...R..^^#........R',
        '........#.........',
        '........#########.',
        '...~~D~~~~D~~~..#.',
        '.################.',
        '.#..~~~D~~~~D~~...',
        '.################.',
        '...~~D~~~~D~~~..#.',
        '#################.',
        '...........^^.....'
      ]
    },
    ferris: {
      label: 'Ferris Wheel Midway', theme: 'fair', kind: 'one', waves: 25, gold: 190, hp: 1,
      blurb: 'Three long stretches across the fairground. The middle one runs behind the Ferris wheel. The roller coaster has three platforms right over the road.',
      routes: [[[-1, 1], [16, 1], [16, 4], [2, 4], [2, 8], [18, 8]]],
      decks: [[5, 1], [12, 8], [14, 4]],
      covers: [[7, 4, 'wheel'], [8, 4, 'wheel'], [9, 4, 'wheel'], [10, 4, 'wheel']],
      ground: [
        '..................',
        '#################.',
        '....FF......FF..#F',
        '................#F',
        '..###############.',
        '..#....FFFF......T',
        '..#.^^.FFFF.^^....',
        '..#...............',
        '..################',
        'F.......FF........'
      ]
    },
    windmill: {
      label: 'Windmill Farm', theme: 'farm', kind: 'one', waves: 25, gold: 185, hp: 1,
      blurb: 'The road comes in from the right and winds in to the barn. The windmill\'s sails turn over one corner of it. Build on the barn roof for a farther reach, or on the two footbridges over the road.',
      routes: [[[18, 1], [1, 1], [1, 8], [15, 8], [15, 4], [5, 4]]],
      decks: [[10, 4], [10, 8]],
      covers: [[1, 2, 'sails'], [1, 3, 'sails'], [2, 1, 'sails']],
      ground: [
        'T.................',
        '.#################',
        '.#......TT..BB....',
        '.#.B..............',
        '.#.B.###########.^',
        '.#....PPP......#.^',
        '.#.^^.PPP.~~~..#..',
        '.#.............#..',
        '.###############..',
        'T................T'
      ]
    }
  };
  // Three campaigns of six levels, each map once, each from Easy to Hard.
  const CAMPAIGNS = [
    [['snail', 'easy'], ['creek', 'easy'], ['fair', 'medium'], ['loop', 'medium'], ['fork', 'hard'], ['lava', 'hard']],
    [['harbor', 'easy'], ['windmill', 'easy'], ['town', 'medium'], ['ferris', 'medium'], ['ropes', 'hard'], ['bog', 'hard']],
    [['switchbacks', 'easy'], ['ruins', 'easy'], ['ship', 'medium'], ['mine', 'medium'], ['forest', 'hard'], ['clock', 'hard']]
  ];
  // The first campaign, under the name it had when there was only one.
  const CAMPAIGN = CAMPAIGNS[0];

  // Each tower: cost to build, then each level's stats (and its upgrade cost).
  const TOWERS = {
    archer: {
      label: 'Archer', emoji: '🏹', color: '#3ddc84', blurb: 'Quick shots at one monster; can hit the flying monsters too.',
      levels: [
        { cost: 50, range: 2.6, damage: 9, rate: 1.6 },
        { cost: 60, range: 2.9, damage: 15, rate: 1.8 },
        { cost: 110, range: 3.2, damage: 26, rate: 2.1 }
      ]
    },
    cannon: {
      label: 'Cannon', emoji: '💣', color: '#ff9f2c', blurb: 'Big blasts that hit a whole group of monsters, but can\'t hit the flying monsters.',
      levels: [
        { cost: 80, range: 2.3, damage: 24, rate: 0.6, splash: 0.9 },
        { cost: 90, range: 2.5, damage: 40, rate: 0.65, splash: 1.0 },
        { cost: 160, range: 2.7, damage: 72, rate: 0.7, splash: 1.15 }
      ]
    },
    frost: {
      label: 'Frost', emoji: '❄️', color: '#2de2e6', blurb: 'Slows down everything near it.',
      levels: [
        { cost: 65, range: 2.2, damage: 3, rate: 1, slow: 0.4 },
        { cost: 70, range: 2.4, damage: 5, rate: 1, slow: 0.5 },
        { cost: 120, range: 2.7, damage: 8, rate: 1, slow: 0.6 }
      ]
    },
    tesla: {
      label: 'Tesla', emoji: '⚡', color: '#c86bff', blurb: 'Lightning jumps from monster to monster, flying monsters included.',
      levels: [
        { cost: 120, range: 2.4, damage: 20, rate: 0.9, chain: 3 },
        { cost: 120, range: 2.6, damage: 32, rate: 1, chain: 4 },
        { cost: 200, range: 2.8, damage: 50, rate: 1.2, chain: 5 }
      ]
    },
    // One shot at the monster with the most health in reach.
    sniper: {
      label: 'Sniper', emoji: '🎯', color: '#ffd23f', blurb: 'One big hit on a monster far away, but slow to reload; can hit the flying monsters too.',
      levels: [
        { cost: 120, range: 4.2, damage: 50, rate: 0.28 },
        { cost: 120, range: 4.6, damage: 85, rate: 0.3 },
        { cost: 200, range: 5, damage: 140, rate: 0.32 }
      ]
    },
    // A dart that leaves poison behind: `poison` damage a second for `lasts` seconds, armor or not,
    // and it goes on working under a bridge or in a tunnel. It picks a monster that isn't poisoned yet.
    poison: {
      label: 'Poison', emoji: '🧪', color: '#9be564', blurb: 'Poisons one monster at a time, and the poison keeps hurting it after it gets away; can hit the flying monsters too.',
      levels: [
        { cost: 60, range: 2.6, damage: 2, rate: 1, poison: 10, lasts: 5 },
        { cost: 65, range: 2.8, damage: 3, rate: 1.1, poison: 17, lasts: 5.5 },
        { cost: 115, range: 3.1, damage: 4, rate: 1.2, poison: 27, lasts: 6 }
      ]
    },
    // No shots: `burn` damage a second to every walking monster in reach, all the time.
    flame: {
      label: 'Flame', emoji: '🔥', color: '#ff6b3d', blurb: 'A steady flame that burns every monster near it, but can\'t hit the flying monsters.',
      levels: [
        { cost: 90, range: 1.6, burn: 26 },
        { cost: 95, range: 1.75, burn: 42 },
        { cost: 165, range: 1.9, burn: 68 }
      ]
    },
    // Like the Cannon from far away; nothing closer than `near` squares can be hit.
    rocket: {
      label: 'Rocket', emoji: '🚀', color: '#ff5c8a', blurb: 'Big blasts that hit a group of monsters far across the map, but can\'t hit anything close to it or the flying monsters.',
      levels: [
        { cost: 150, range: 5, near: 2, damage: 32, rate: 0.3, splash: 1.1 },
        { cost: 150, range: 5.5, near: 2, damage: 52, rate: 0.32, splash: 1.2 },
        { cost: 240, range: 6, near: 2, damage: 88, rate: 0.35, splash: 1.3 }
      ]
    },
    // Pays `pays` gold each time a wave is cleared. Priced to earn its cost back in about seven waves.
    goldmine: {
      label: 'Gold Mine', emoji: '🪙', color: '#ffc72c', blurb: 'Doesn\'t shoot, but pays you gold after every wave.',
      levels: [
        { cost: 100, range: 0, pays: 15 },
        { cost: 90, range: 0, pays: 25 },
        { cost: 130, range: 0, pays: 36 }
      ]
    },
    // Towers in reach work `boost` faster. Two flags over one tower don't add up: the better one counts.
    flag: {
      label: 'Rally Flag', emoji: '🚩', color: '#ff4d6d', blurb: 'Doesn\'t shoot, but the towers near it shoot faster.',
      levels: [
        { cost: 80, range: 1.8, boost: 0.2 },
        { cost: 90, range: 2.1, boost: 0.3 },
        { cost: 150, range: 2.4, boost: 0.4 }
      ]
    },
    // Pulls one flying monster down at a time. It walks from then on, for the rest of its way, slower than it flew.
    net: {
      label: 'Net', emoji: '🕸️', color: '#cfd8e3', blurb: 'Pulls flying monsters down to the road, so every tower can hit them.',
      levels: [
        { cost: 50, range: 2.6, rate: 0.5 },
        { cost: 50, range: 3, rate: 0.65 },
        { cost: 90, range: 3.4, rate: 0.8 }
      ]
    },
    // A beam that stays on one monster: `beam` damage a second at first, growing to `peak` over
    // LASER_WARM seconds, and back to `beam` when it has to pick another.
    laser: {
      label: 'Laser', emoji: '🔦', color: '#7df9ff', blurb: 'A beam that hurts more the longer it stays on one monster; can hit the flying monsters too.',
      levels: [
        { cost: 130, range: 2.5, beam: 12, peak: 50 },
        { cost: 130, range: 2.7, beam: 19, peak: 80 },
        { cost: 210, range: 3, beam: 30, peak: 125 }
      ]
    }
  };
  const LASER_WARM = 3;
  // A flying monster a Net pulled down walks, and walking is this much slower than flying.
  const NETTED = 0.6;
  // The towers that can't hit a flying monster.
  const GROUND_ONLY = { cannon: true, rocket: true, flame: true };

  // The points (the Points chart reads these too), all times the difficulty's `points`: a monster pays its gold
  // reward times perGold, a cleared wave perWave times its number, and a win `win` plus perLife for each life kept.
  const SCORE = { perGold: 10, perWave: 100, win: 5000, perLife: 100 };

  const ENEMIES = {
    slime: { label: 'Slime', emoji: '🟢', hp: 30, speed: 1.0, reward: 5, size: 0.32 },
    rat: { label: 'Rat', emoji: '🐀', hp: 18, speed: 1.9, reward: 4, size: 0.3 },
    knight: { label: 'Knight', emoji: '🛡️', hp: 85, speed: 0.72, reward: 12, armor: 4, size: 0.36 },
    bat: { label: 'Bat', emoji: '🦇', hp: 26, speed: 1.55, reward: 6, flying: true, size: 0.32 },
    ogre: { label: 'Ogre', emoji: '👹', hp: 520, speed: 0.55, reward: 80, armor: 6, size: 0.45, boss: true }
  };

  function fail(message, status = 400) { return Object.assign(new Error(message), { status }); }

  // The squares a list of waypoints walks over, on the map.
  function squaresOf(pts) {
    const out = [];
    for (let i = 1; i < pts.length; i++) {
      let [x, y] = pts[i - 1];
      const [x2, y2] = pts[i];
      if (x !== x2 && y !== y2) throw fail('A road can only go straight across or down');
      const dx = Math.sign(x2 - x), dy = Math.sign(y2 - y);
      for (;;) {
        if (x >= 0 && x < COLS && y >= 0 && y < ROWS && !(out.length && out[out.length - 1][0] === x && out[out.length - 1][1] === y)) out.push([x, y]);
        if (x === x2 && y === y2) break;
        x += dx; y += dy;
      }
    }
    return out;
  }

  // A road as the line monsters walk: straight runs joined by curves half a
  // square wide, so every corner is rounded. Points are in squares, measured
  // from the map's top-left corner.
  function smooth(pts) {
    const P = pts.map(([x, y]) => [x + 0.5, y + 0.5]);
    const out = [P[0]];
    const N = 8;
    for (let i = 1; i < P.length - 1; i++) {
      const [a, b, c] = [P[i - 1], P[i], P[i + 1]];
      const d1 = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])];
      const d2 = [Math.sign(c[0] - b[0]), Math.sign(c[1] - b[1])];
      const s = [b[0] - d1[0] * 0.5, b[1] - d1[1] * 0.5], e = [b[0] + d2[0] * 0.5, b[1] + d2[1] * 0.5];
      out.push(s);
      for (let k = 1; k < N; k++) {
        // A quarter circle around the inside corner.
        const t = (k / N) * Math.PI / 2;
        const cx = s[0] + d2[0] * 0.5, cy = s[1] + d2[1] * 0.5;
        out.push([cx - d2[0] * 0.5 * Math.cos(t) + d1[0] * 0.5 * Math.sin(t), cy - d2[1] * 0.5 * Math.cos(t) + d1[1] * 0.5 * Math.sin(t)]);
      }
      out.push(e);
    }
    out.push(P[P.length - 1]);
    const L = [0];
    for (let i = 1; i < out.length; i++) L.push(L[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]));
    return { pts: out, L, total: L[L.length - 1] };
  }

  function along(line, d) {
    const { pts, L } = line;
    if (d <= 0) return { x: pts[0][0], y: pts[0][1] };
    if (d >= line.total) { const p = pts[pts.length - 1]; return { x: p[0], y: p[1] }; }
    let lo = 1, hi = L.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (L[mid] < d) lo = mid + 1; else hi = mid; }
    const t = (d - L[lo - 1]) / ((L[lo] - L[lo - 1]) || 1);
    return { x: pts[lo - 1][0] + (pts[lo][0] - pts[lo - 1][0]) * t, y: pts[lo - 1][1] + (pts[lo][1] - pts[lo - 1][1]) * t };
  }

  // The stretches of a line inside one square, in order: [from, to] distances.
  function visits(line, [sx, sy]) {
    const out = [];
    let open = null;
    for (let d = 0; d <= line.total; d += 0.02) {
      const p = along(line, d);
      const inside = p.x > sx && p.x < sx + 1 && p.y > sy && p.y < sy + 1;
      if (inside && open == null) open = d;
      if (!inside && open != null) { out.push([open, d]); open = null; }
    }
    if (open != null) out.push([open, line.total]);
    return out;
  }

  const cache = {};
  function parseMap(id) {
    if (cache[id]) return cache[id];
    const def = MAPS[id];
    if (!def) throw fail('Unknown map.');
    if (def.ground.length !== ROWS || def.ground.some(r => r.length !== COLS)) throw fail(`Map ${id} isn't ${COLS} by ${ROWS}`);
    const roadSquares = def.routes.map(squaresOf);
    const pathSet = new Set(roadSquares.flat().map(p => p.join()));
    def.ground.forEach((row, y) => [...row].forEach((ch, x) => {
      if ((ch === '#') !== pathSet.has(`${x},${y}`)) throw fail(`Map ${id}: square ${x},${y} should ${ch === '#' ? 'not ' : ''}be road`);
    }));
    for (const list of [def.decks, def.tunnel, def.covers]) for (const [x, y] of list || []) {
      if (!pathSet.has(`${x},${y}`)) throw fail(`Map ${id}: square ${x},${y} should be road`);
    }
    const lines = def.routes.map(smooth);
    // Under the bridge: the first time the road goes through that square.
    for (const line of lines) {
      line.under = def.bridge ? visits(line, def.bridge).slice(0, 1).map(([a, b]) => [a - 0.15, b + 0.15]) : [];
      // Inside a tunnel: every stretch of this way through its squares, joined where they touch.
      // (Sorted along the road first, so the squares can be listed in any order.)
      line.hidden = [];
      const inside = (def.tunnel || []).flatMap(sq => visits(line, sq)).sort((p, q) => p[0] - q[0]);
      for (const [a, b] of inside) {
        const last = line.hidden[line.hidden.length - 1];
        if (last && a <= last[1] + 0.05) last[1] = Math.max(last[1], b); else line.hidden.push([a, b]);
      }
    }
    // The part of each way that's its own (between the split and the join, or
    // from a way in to where the ways meet): the side that can rush.
    if (lines.length > 1) {
      const key = p => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;
      const sets = lines.map(l => new Set(l.pts.map(key)));
      lines.forEach((line, i) => {
        const others = sets.filter((_, j) => j !== i);
        const own = line.pts.map(p => !others.some(s => s.has(key(p))));
        const first = own.indexOf(true), last = own.lastIndexOf(true);
        line.side = [line.L[Math.max(0, first - 1)], line.L[Math.min(line.pts.length - 1, last + 1)]];
      });
    } else lines[0].side = null;
    // The castle sits on the last road square on the map; each way in on its first.
    const ends = roadSquares.map(s => s[s.length - 1]);
    const starts = roadSquares.map(s => s[0]);
    const uniq = list => list.filter((p, i) => list.findIndex(q => q[0] === p[0] && q[1] === p[1]) === i);
    cache[id] = {
      id, cols: COLS, rows: ROWS, tiles: def.ground, theme: def.theme, kind: def.kind, waves: def.waves,
      routes: lines, squares: roadSquares, pathSet, starts: uniq(starts), end: ends[0], bridge: def.bridge || null,
      decks: new Set((def.decks || []).map(p => p.join())), tunnel: def.tunnel || [], covers: def.covers || [], props: def.props || []
    };
    return cache[id];
  }

  // Which monsters each wave sends.
  function waveList(n) {
    const out = [];
    if (n % 5 === 0) {
      const ogres = Math.floor(n / 10) + 1;
      for (let i = 0; i < ogres; i++) out.push('ogre');
      for (let i = 0; i < 4 + n / 5; i++) out.push(n >= 10 ? 'knight' : 'slime');
      return out;
    }
    const count = Math.round(6 + n * 1.25);
    for (let i = 0; i < count; i++) {
      let type = 'slime';
      if (n >= 3 && i % 3 === 1) type = 'rat';
      if (n >= 5 && i % 4 === 2) type = 'knight';
      if (n >= 7 && i % 5 === 3) type = 'bat';
      if (n >= 12 && i % 6 === 0) type = 'knight';
      out.push(type);
    }
    return out;
  }
  // Monsters get tougher every wave (a bit faster after wave 15).
  const hpScale = (g, n) => (1 + 0.12 * (n - 1) + 0.004 * (n - 1) * (n - 1)) * MAPS[g.map.id].hp * DIFFICULTY[g.level].hp;

  function create({ map = 'snail', level = 'medium', rand = Math.random } = {}) {
    const m = parseMap(map);
    const def = MAPS[map];
    const diff = DIFFICULTY[level];
    if (!diff) throw fail('Unknown difficulty.');
    const g = {
      map: m, level, rand, waves: def.waves, points: diff.points,
      gold: Math.round(def.gold * diff.gold / 5) * 5, lives: diff.lives, startLives: diff.lives,
      wave: 0, phase: 'build', countdown: null, spawnQueue: [], spawnTimer: 0, spawned: 0,
      towers: [], enemies: [], shots: [], fx: [],
      score: 0, kills: 0, leaked: 0, time: 0, nextId: 1, events: [],
      // A fork: the way the next wave takes. Both kinds with two ways: which side rushes, and for how long.
      nextRoute: 0, waveRoute: 0, rush: null, rushClock: 0
    };
    if (m.kind === 'fork') g.nextRoute = rand() < 0.5 ? 0 : 1;
    if (m.routes.length > 1) g.rushClock = 6 + rand() * 8;
    return g;
  }

  const tileAt = (g, x, y) => (g.map.tiles[y] || '')[x];
  const towerAt = (g, x, y) => g.towers.find(t => t.x === x && t.y === y);
  const over = g => g.phase === 'won' || g.phase === 'lost';
  const isHigh = (g, x, y) => tileAt(g, x, y) === '^' || tileAt(g, x, y) === 'P';
  // A square a tower can stand on: open ground, raised ground, a dock, a rooftop, or a footbridge over the road.
  const isSpot = (map, x, y) => {
    const t = (map.tiles[y] || '')[x];
    return t === '.' || t === '^' || t === 'D' || t === 'P' || map.decks.has(`${x},${y}`);
  };

  function canBuild(g, x, y) {
    return isSpot(g.map, x, y) && !towerAt(g, x, y);
  }

  // The first wave's clock starts once there's something to defend with.
  function armFirstWave(g) {
    if (g.wave === 0 && g.countdown == null && !over(g)) g.countdown = FIRST_BREAK;
  }

  function build(g, type, x, y) {
    const def = TOWERS[type];
    if (!def) throw fail('Unknown tower.');
    if (over(g)) throw fail('The game is over.');
    if (!canBuild(g, x, y)) throw fail('You can\'t build there.');
    const cost = def.levels[0].cost;
    if (g.gold < cost) throw fail(`Not enough gold: ${def.label} costs ${cost}.`);
    g.gold -= cost;
    const t = { id: g.nextId++, type, x, y, level: 0, spent: cost, cooldown: 0, kills: 0, aim: -Math.PI / 2, high: isHigh(g, x, y), boost: 0 };
    g.towers.push(t);
    rally(g);
    g.events.push('build');
    armFirstWave(g);
    return t;
  }

  const stats = t => TOWERS[t.type].levels[t.level];
  // How far a tower reaches, counting raised ground.
  const reachAt = (type, level, high) => {
    const range = TOWERS[type].levels[level].range;
    return range ? range + (high ? HIGH_REACH : 0) : 0;
  };
  const reach = t => reachAt(t.type, t.level, t.high);
  // A flying monster a Net has pulled down walks like the rest.
  const flies = e => !!ENEMIES[e.type].flying && !e.grounded;
  const upgradeCost = t => (t.level + 1 < TOWERS[t.type].levels.length ? TOWERS[t.type].levels[t.level + 1].cost : null);
  const sellValue = t => Math.floor(t.spent * 0.7);

  function upgrade(g, id) {
    const t = g.towers.find(x => x.id === id);
    if (!t) throw fail('No tower there.');
    const cost = upgradeCost(t);
    if (cost == null) throw fail('Already fully upgraded.');
    if (g.gold < cost) throw fail(`Not enough gold: the upgrade costs ${cost}.`);
    g.gold -= cost;
    t.spent += cost;
    t.level++;
    rally(g);
    g.events.push('upgrade');
    return t;
  }

  function sell(g, id) {
    const i = g.towers.findIndex(x => x.id === id);
    if (i < 0) throw fail('No tower there.');
    const t = g.towers[i];
    g.gold += sellValue(t);
    g.towers.splice(i, 1);
    rally(g);
    g.events.push('sell');
    return sellValue(t);
  }

  // Can the next wave be called now? Not while one is still marching out.
  const canCall = g => !over(g) && !g.spawnQueue.length && g.wave < g.waves;

  // Bonus gold for calling the next wave now: the full amount while monsters
  // are still on the road, then less as the break's clock runs down.
  function earlyBonus(g) {
    if (!canCall(g) || g.wave === 0) return 0;
    const max = 10 + g.wave * 2;
    if (g.phase === 'wave') return max;
    return Math.round(max * Math.max(0, Math.min(1, (g.countdown || 0) / BREAK)));
  }

  // Every Gold Mine pays once for each wave: when the road is cleared, or, when the next wave is called
  // while monsters are still on the road, at that call (that wave never gets a clear of its own).
  function payMines(g) {
    const paid = g.towers.reduce((n, t) => n + (stats(t).pays || 0), 0);
    if (!paid) return;
    g.gold += paid;
    g.events.push('mines:' + paid);
    // (These numbers stay up longer than a monster's, and the page draws them over the wave's banner.)
    for (const t of g.towers) if (stats(t).pays) g.fx.push({ kind: 'pop', x: t.x + 0.5, y: t.y + 0.5, t: 2.4, life: 2.4, reward: stats(t).pays });
  }

  function startWave(g) {
    if (!canCall(g)) return false;
    const bonus = earlyBonus(g);
    if (bonus > 0) { g.gold += bonus; g.events.push('early:' + bonus); }
    if (g.phase === 'wave' && g.wave > 0) payMines(g);
    g.wave++;
    g.spawnQueue = waveList(g.wave);
    g.spawnTimer = 0;
    g.countdown = null;
    g.phase = 'wave';
    // A fork: this wave takes the way that was shown as next, and the one after picks again.
    if (g.map.kind === 'fork') { g.waveRoute = g.nextRoute; g.nextRoute = g.rand() < 0.5 ? 0 : 1; }
    g.events.push('wave');
    return true;
  }

  // A point along a way, from 0 (its way in) to its length (the castle).
  function pointAt(g, d, route = 0) {
    return along(g.map.routes[route] || g.map.routes[0], d);
  }

  const underBridge = (g, e) => g.map.routes[e.road].under.some(([a, b]) => e.d >= a && e.d <= b);
  const inTunnel = (g, e) => g.map.routes[e.road].hidden.some(([a, b]) => e.d >= a && e.d <= b);
  const reachable = (g, e) => e.hp > 0 && !e.under;

  function spawn(g, type) {
    const def = ENEMIES[type];
    const hp = Math.round(def.hp * hpScale(g, g.wave));
    // Two ways in: monsters take turns. A fork: the whole wave takes the same way.
    const road = g.map.kind === 'two' ? g.spawned % 2 : g.map.kind === 'fork' ? g.waveRoute : 0;
    g.spawned++;
    const e = { id: g.nextId++, type, hp, maxHp: hp, d: 0, road, face: 1, slowFor: 0, slow: 0, under: false, ...pointAt(g, 0, road) };
    g.enemies.push(e);
  }

  // Armor takes its bite out of every hit. A flame or a beam is one long hit, so armor takes
  // a share of each second instead (never more than three quarters).
  function damage(g, e, amount, tower) {
    hurt(g, e, Math.max(1, amount - (ENEMIES[e.type].armor || 0)), tower);
  }
  const seared = (e, perSecond) => Math.max(perSecond * 0.25, perSecond - (ENEMIES[e.type].armor || 0) * 2);
  function hurt(g, e, amount, tower, quiet) {
    if (e.hp <= 0) return;
    e.hp -= amount;
    if (!quiet) e.hurt = 0.12;
    if (e.hp <= 0) {
      const def = ENEMIES[e.type];
      g.gold += def.reward;
      g.score += Math.round(def.reward * SCORE.perGold * g.points);
      g.kills++;
      if (tower) tower.kills++;
      g.fx.push({ kind: 'pop', x: e.x, y: e.y, t: 0.5, reward: def.reward });
      g.events.push(def.boss ? 'boss-down' : 'kill');
    }
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function fire(g, t) {
    const s = stats(t), range = reach(t);
    const c = { x: t.x + 0.5, y: t.y + 0.5 };
    const inRange = g.enemies.filter(e => reachable(g, e) && dist(c, e) <= range && !(GROUND_ONLY[t.type] && flies(e))
      && !(s.near && dist(c, e) < s.near) && !(t.type === 'net' && !flies(e)));
    if (!inRange.length) return false;
    // Aim at whoever is closest to the castle. (The Sniper: the one with the most health.
    // Poison: one that isn't poisoned yet, if there is one.)
    const left = e => g.map.routes[e.road].total - e.d;
    inRange.sort((a, b) => left(a) - left(b));
    if (t.type === 'sniper') inRange.sort((a, b) => b.hp - a.hp);
    if (t.type === 'poison') inRange.sort((a, b) => (a.poisonFor > 0) - (b.poisonFor > 0));
    const target = inRange[0];
    t.aim = Math.atan2(target.y - c.y, target.x - c.x);
    if (t.type === 'sniper') {
      damage(g, target, s.damage, t);
      g.fx.push({ kind: 'shot', from: c, x: target.x, y: target.y, t: 0.18 });
      g.events.push('snipe');
    } else if (t.type === 'poison') {
      g.shots.push({ kind: 'dart', from: c, x: c.x, y: c.y, target: target.id, speed: 8, damage: s.damage, poison: s.poison, lasts: s.lasts, tower: t.id });
      g.events.push('dart');
    } else if (t.type === 'rocket') {
      g.shots.push({ kind: 'rocket', from: c, x: c.x, y: c.y, tx: target.x, ty: target.y, target: target.id, speed: 7, damage: s.damage, splash: s.splash, near: s.near, tower: t.id });
      g.events.push('rocket');
    } else if (t.type === 'net') {
      target.grounded = true;
      // Pulled down while over a bridge, it lands on the bridge, not under it.
      if (underBridge(g, target)) target.over = true;
      g.fx.push({ kind: 'net', from: c, x: target.x, y: target.y, t: 0.45 });
      g.events.push('net');
    } else if (t.type === 'archer') {
      g.shots.push({ kind: 'arrow', from: c, x: c.x, y: c.y, target: target.id, speed: 9, damage: s.damage, tower: t.id });
      g.events.push('arrow');
    } else if (t.type === 'cannon') {
      g.shots.push({ kind: 'ball', from: c, x: c.x, y: c.y, tx: target.x, ty: target.y, target: target.id, speed: 5, damage: s.damage, splash: s.splash, tower: t.id });
      g.events.push('cannon');
    } else if (t.type === 'frost') {
      for (const e of inRange) {
        damage(g, e, s.damage, t);
        // Bosses shrug off half the chill.
        e.slow = Math.max(e.slow, ENEMIES[e.type].boss ? s.slow / 2 : s.slow);
        e.slowFor = 1.6;
      }
      g.fx.push({ kind: 'frost', x: c.x, y: c.y, r: range, t: 0.5 });
      g.events.push('frost');
    } else if (t.type === 'tesla') {
      let hit = target, power = s.damage;
      const done = new Set();
      const points = [c];
      for (let i = 0; i < s.chain && hit; i++) {
        damage(g, hit, power, t);
        done.add(hit.id);
        points.push({ x: hit.x, y: hit.y });
        power *= 0.8;
        const from = hit;
        hit = g.enemies.filter(e => reachable(g, e) && !done.has(e.id) && dist(from, e) <= 1.6).sort((a, b) => dist(from, a) - dist(from, b))[0];
      }
      g.fx.push({ kind: 'zap', points, t: 0.18 });
      g.events.push('zap');
    }
    return true;
  }

  // The Flame: everything walking in its reach burns, all the time.
  function burn(g, t, dt) {
    const c = { x: t.x + 0.5, y: t.y + 0.5 }, s = stats(t), range = reach(t);
    t.lit = false;
    for (const e of g.enemies) {
      if (!reachable(g, e) || flies(e) || dist(c, e) > range) continue;
      hurt(g, e, seared(e, s.burn) * (1 + t.boost) * dt, t, true);
      t.lit = true;
    }
  }
  // The Laser: it stays on one monster for as long as it can reach it, and warms up as it does.
  function beam(g, t, dt) {
    const c = { x: t.x + 0.5, y: t.y + 0.5 }, s = stats(t), range = reach(t);
    const ok = e => reachable(g, e) && dist(c, e) <= range;
    let target = g.enemies.find(e => e.id === t.lock && ok(e));
    if (!target) {
      const left = e => g.map.routes[e.road].total - e.d;
      target = g.enemies.filter(ok).sort((a, b) => left(a) - left(b))[0];
      t.heat = 0;
      t.lock = target ? target.id : null;
    }
    if (!target) { t.on = null; return; }
    t.heat = Math.min(LASER_WARM, (t.heat || 0) + dt * (1 + t.boost));
    const now = s.beam + (s.peak - s.beam) * (t.heat / LASER_WARM);
    t.aim = Math.atan2(target.y - c.y, target.x - c.x);
    t.on = { x: target.x, y: target.y, k: t.heat / LASER_WARM };
    hurt(g, target, seared(target, now) * (1 + t.boost) * dt, t, true);
  }
  // Rally Flags: each tower gets the best flag in whose reach it stands, and no more than that one.
  function rally(g) {
    const flags = g.towers.filter(t => t.type === 'flag');
    for (const t of g.towers) {
      t.boost = 0;
      if (t.type === 'flag' || t.type === 'goldmine') continue;
      for (const f of flags) if (Math.hypot(f.x - t.x, f.y - t.y) <= reach(f)) t.boost = Math.max(t.boost, stats(f).boost);
    }
  }

  // A map with two ways: now and then one side starts rushing, then the other,
  // or neither for a while, at random, so it can't be learned by heart.
  function stepRush(g, dt) {
    if (g.map.routes.length < 2) return;
    g.rushClock -= dt;
    if (g.rushClock > 0) return;
    const was = g.rush;
    const roll = g.rand();
    g.rush = roll < 0.25 ? null : was == null ? (roll < 0.625 ? 0 : 1) : 1 - was;
    g.rushClock = g.rush == null ? 5 + g.rand() * 6 : 7 + g.rand() * 9;
    if (g.rush !== was) g.events.push(g.rush == null ? 'rush-off' : 'rush:' + g.rush);
  }
  const rushing = (g, e) => {
    if (g.rush == null || e.road !== g.rush) return false;
    const side = g.map.routes[e.road].side;
    return !!side && e.d >= side[0] && e.d <= side[1];
  };

  function step(g, dt) {
    g.events = [];
    if (over(g)) return g;
    g.time += dt;
    for (const f of g.fx) f.t -= dt;
    g.fx = g.fx.filter(f => f.t > 0);

    // The break between waves: when the clock runs out, here they come.
    if (g.phase === 'build') {
      if (g.countdown != null) {
        g.countdown -= dt;
        if (g.countdown <= 0) { g.countdown = 0; startWave(g); }
      }
      if (g.phase === 'build') return g;
    }
    stepRush(g, dt);

    // New monsters come out one by one.
    if (g.spawnQueue.length) {
      g.spawnTimer -= dt;
      if (g.spawnTimer <= 0) {
        spawn(g, g.spawnQueue.shift());
        g.spawnTimer = Math.max(0.45, 0.85 - g.wave * 0.015);
      }
    }

    // Move them along the road.
    for (const e of g.enemies) {
      const def = ENEMIES[e.type];
      const end = g.map.routes[e.road].total;
      // Poison works wherever the monster is, under a bridge and in a tunnel too.
      if (e.poisonFor > 0) {
        hurt(g, e, e.poison * Math.min(dt, e.poisonFor), g.towers.find(t => t.id === e.poisoner), true);
        e.poisonFor -= dt;
        if (e.poisonFor <= 0) { e.poisonFor = 0; e.poison = 0; }
        if (e.hp <= 0) continue;
      }
      if (e.slowFor > 0) { e.slowFor -= dt; if (e.slowFor <= 0) e.slow = 0; }
      if (e.hurt > 0) e.hurt -= dt;
      e.rush = rushing(g, e);
      e.d += def.speed * (e.grounded ? NETTED : 1) * (1 - e.slow) * (e.rush ? RUSH : 1) * dt;
      const p = pointAt(g, e.d, e.road);
      if (Math.abs(p.x - e.x) > 1e-4) e.face = p.x > e.x ? 1 : -1;
      e.x = p.x; e.y = p.y;
      // Bats fly over the bridge, so they're never under it.
      // Nothing flies over a tunnel, so a bat inside one is as safe as the rest.
      e.inside = inTunnel(g, e);
      const span = underBridge(g, e);
      if (!span) e.over = false;
      e.under = e.inside || (!flies(e) && !e.over && span);
      if (e.d >= end && e.hp > 0) {
        e.hp = 0;
        e.leaked = true;
        const cost = def.boss ? 5 : 1;
        g.lives -= cost;
        g.leaked++;
        g.events.push('leak');
      }
    }

    // Towers shoot.
    rally(g);
    for (const t of g.towers) {
      if (t.type === 'flame') { burn(g, t, dt); continue; }
      if (t.type === 'laser') { beam(g, t, dt); continue; }
      if (!stats(t).rate) continue;
      t.cooldown -= dt * (1 + t.boost);
      if (t.cooldown <= 0 && fire(g, t)) t.cooldown = 1 / stats(t).rate;
    }

    // Arrows and cannonballs fly.
    for (const s of g.shots) {
      const target = g.enemies.find(e => e.id === s.target && e.hp > 0);
      if (s.kind === 'arrow' || s.kind === 'dart') {
        // A monster that slips under the bridge is gone from the arrow's sight.
        if (!target || target.under) { s.done = true; continue; }
        const d = dist(s, target), stepLen = s.speed * dt;
        if (d <= stepLen + 0.1) {
          damage(g, target, s.damage, g.towers.find(t => t.id === s.tower));
          // The stronger poison stays; the same or a better one starts its time over.
          if (s.poison && target.hp > 0 && s.poison >= (target.poison || 0)) { target.poison = s.poison; target.poisonFor = s.lasts; target.poisoner = s.tower; }
          s.done = true;
        }
        else { s.x += (target.x - s.x) / d * stepLen; s.y += (target.y - s.y) / d * stepLen; }
      } else {
        if (target && !target.under) { s.tx = target.x; s.ty = target.y; }
        const d = Math.hypot(s.tx - s.x, s.ty - s.y), stepLen = s.speed * dt;
        if (d <= stepLen + 0.05) {
          const tower = g.towers.find(t => t.id === s.tower);
          // A rocket's blast leaves alone whatever is too close to its own tower, like its aim does.
          const close = e => s.near && Math.hypot(e.x - s.from.x, e.y - s.from.y) < s.near;
          for (const e of g.enemies) if (reachable(g, e) && !flies(e) && !close(e) && Math.hypot(e.x - s.tx, e.y - s.ty) <= s.splash) damage(g, e, s.damage, tower);
          g.fx.push({ kind: 'boom', x: s.tx, y: s.ty, r: s.splash, t: 0.35 });
          g.events.push('boom');
          s.done = true;
        } else { s.x += (s.tx - s.x) / d * stepLen; s.y += (s.ty - s.y) / d * stepLen; }
      }
    }
    g.shots = g.shots.filter(s => !s.done);
    g.enemies = g.enemies.filter(e => e.hp > 0);

    if (g.lives <= 0) {
      g.lives = 0;
      g.phase = 'lost';
      g.events.push('lost');
      return g;
    }
    if (!g.spawnQueue.length && !g.enemies.length && g.phase === 'wave') {
      const bonus = 20 + g.wave * 3;
      g.gold += bonus;
      g.score += Math.round(SCORE.perWave * g.wave * g.points);
      g.events.push('wave-clear:' + bonus);
      payMines(g);
      if (g.wave >= g.waves) {
        g.score += Math.round((SCORE.win + g.lives * SCORE.perLife) * g.points);
        g.phase = 'won';
        g.events.push('won');
      } else {
        g.phase = 'build';
        g.countdown = BREAK;
      }
    }
    return g;
  }

  // The most a map can give on a difficulty: every monster of every wave, every
  // wave's clear bonus, the win and every life kept. The server checks scores
  // against these.
  function maxScore(map, level) {
    const def = MAPS[map], p = DIFFICULTY[level].points;
    let s = 0;
    for (let n = 1; n <= def.waves; n++) {
      for (const type of waveList(n)) s += Math.round(ENEMIES[type].reward * SCORE.perGold * p);
      s += Math.round(SCORE.perWave * n * p);
    }
    return s + Math.round((SCORE.win + DIFFICULTY[level].lives * SCORE.perLife) * p);
  }

  // ---- a level stopped partway (public/paused.js keeps the copy) ----------------------------------
  // freeze(g) is the level as plain data: the map and difficulty by name, the gold, lives, wave and clocks,
  // every tower, every monster on the road and every shot in the air. What a step works out again by itself
  // (where a monster stands from how far it has walked, what a tower has cost, which flag helps it) isn't
  // kept, and neither are the puffs and floating numbers, which are only looks.
  function freeze(g) {
    return {
      v: 1, map: g.map.id, level: g.level, gold: g.gold, lives: g.lives, wave: g.wave, phase: g.phase, countdown: g.countdown,
      spawnQueue: g.spawnQueue.slice(), spawnTimer: g.spawnTimer, spawned: g.spawned,
      score: g.score, kills: g.kills, leaked: g.leaked, time: g.time, nextId: g.nextId,
      nextRoute: g.nextRoute, waveRoute: g.waveRoute, rush: g.rush, rushClock: g.rushClock,
      towers: g.towers.map(t => [t.id, t.type, t.x, t.y, t.level, t.cooldown, t.kills, t.aim, t.heat || 0, t.lock == null ? 0 : t.lock]),
      enemies: g.enemies.map(e => [e.id, e.type, e.hp, e.maxHp, e.d, e.road, e.face, e.slowFor, e.slow, e.grounded ? 1 : 0, e.over ? 1 : 0,
        e.under ? 1 : 0, ...(e.poisonFor > 0 ? [e.poison, e.poisonFor, e.poisoner || 0] : [0, 0, 0])]),
      shots: g.shots.map(q => (q.kind === 'arrow' || q.kind === 'dart'
        ? [q.kind, q.from.x, q.from.y, q.x, q.y, q.target, q.tower, q.damage, q.poison || 0, q.lasts || 0]
        : [q.kind, q.from.x, q.from.y, q.x, q.y, q.target, q.tower, q.damage, q.tx, q.ty, q.splash, q.near || 0]))
    };
  }

  // The most a level can have given by the time its wave n is the one on the road: every monster of the waves
  // so far, and the clear bonus of each wave before it (or of this one too, once it's cleared).
  function scoreBy(map, level, wave, cleared) {
    const p = DIFFICULTY[level].points;
    let s = 0;
    for (let n = 1; n <= wave; n++) {
      for (const type of waveList(n)) s += Math.round(ENEMIES[type].reward * SCORE.perGold * p);
      if (n < wave || cleared) s += Math.round(SCORE.perWave * n * p);
    }
    return s;
  }
  // The most gold a level can have handed out by then: what it starts with, every monster, every wave's clear
  // and early-call bonus, and a Gold Mine on every square for every wave. Gold on hand plus what the standing
  // towers cost can never be more.
  function goldBy(map, level, wave) {
    const def = MAPS[map];
    const pays = Math.max(...Object.values(TOWERS).flatMap(t => t.levels.map(l => l.pays || 0)));
    let s = Math.round(def.gold * DIFFICULTY[level].gold / 5) * 5;
    for (let n = 1; n <= wave; n++) {
      for (const type of waveList(n)) s += ENEMIES[type].reward;
      s += 20 + n * 3 + 10 + n * 2 + COLS * ROWS * pays;
    }
    return s;
  }
  const BIGGEST = (() => {
    const all = Object.values(TOWERS).flatMap(t => t.levels);
    const top = k => Math.max(...all.map(l => l[k] || 0));
    return { damage: top('damage'), splash: top('splash'), near: top('near'), poison: top('poison'), lasts: top('lasts'), wait: Math.max(...all.map(l => (l.rate ? 1 / l.rate : 0))) };
  })();

  // thaw(data) is the level again, or null for anything that isn't a level this version could have been in the
  // middle of. It reads from storage, so every field is checked: names are looked up as the game's own, numbers
  // have to be ones a real level could hold, the monsters still to come have to be the end of this wave's list,
  // and the score can't be more than the waves so far could have given (carry: a Campaign's score from the
  // levels before, which the page checks the same way).
  function thaw(d, { carry = 0, rand = Math.random } = {}) {
    try { return read(d, carry, rand); } catch { return null; }
  }
  function read(d, carry, rand) {
    const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
    const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
    const bit = v => v === 0 || v === 1;
    if (!d || typeof d !== 'object' || d.v !== 1) return null;
    if (typeof d.map !== 'string' || !Object.hasOwn(MAPS, d.map) || typeof d.level !== 'string' || !Object.hasOwn(DIFFICULTY, d.level)) return null;
    const g = create({ map: d.map, level: d.level, rand });
    const two = g.map.routes.length > 1;
    if (!int(d.wave, 0, g.waves) || (d.phase !== 'build' && d.phase !== 'wave') || (d.phase === 'wave' && d.wave < 1)) return null;
    if (!(d.countdown === null || num(d.countdown, 0, d.wave === 0 ? FIRST_BREAK : BREAK)) || (d.phase === 'wave' && d.countdown !== null)) return null;
    if (!int(d.lives, 1, g.startLives) || !int(d.leaked, 0, 100000) || !num(d.time, 0, 1e7) || !int(d.nextId, 1, 1e7)) return null;
    if (!num(d.gold, 0, 1e7) || !num(d.spawnTimer, -1, 1) || !int(d.spawned, 0, 100000)) return null;
    if (!bit(d.nextRoute) || !bit(d.waveRoute) || !(d.rush === null || bit(d.rush)) || !num(d.rushClock, -1, 20)) return null;
    if (!two && (d.nextRoute || d.waveRoute || d.rush !== null)) return null;
    // The monsters still to come are the end of this wave's list.
    if (!Array.isArray(d.spawnQueue) || !Array.isArray(d.towers) || !Array.isArray(d.enemies) || !Array.isArray(d.shots)) return null;
    const list = d.wave ? waveList(d.wave) : [];
    if (d.spawnQueue.length > list.length || (d.phase === 'build' && d.spawnQueue.length)) return null;
    const rest = list.slice(list.length - d.spawnQueue.length);
    if (d.spawnQueue.some((type, i) => type !== rest[i])) return null;
    // Between waves the road is empty (a last shot can still be in the air).
    if (d.phase === 'build' && d.enemies.length) return null;
    let came = 0;
    for (let n = 1; n <= d.wave; n++) came += waveList(n).length;
    if (d.enemies.length > came - d.spawnQueue.length || !int(d.kills, 0, came) || d.towers.length > COLS * ROWS || d.shots.length > 600) return null;
    if (!num(carry, 0, 1e7) || !int(d.score, carry, carry + scoreBy(d.map, d.level, d.wave, d.phase === 'build'))) return null;

    const ids = new Set(), at = new Set();
    let spent = 0;
    for (const row of d.towers) {
      if (!Array.isArray(row) || row.length !== 10) return null;
      const [id, type, x, y, level, cooldown, kills, aim, heat, lock] = row;
      if (typeof type !== 'string' || !Object.hasOwn(TOWERS, type) || !int(id, 1, d.nextId - 1) || ids.has(id)) return null;
      if (!int(x, 0, COLS - 1) || !int(y, 0, ROWS - 1) || !isSpot(g.map, x, y) || at.has(x + ',' + y)) return null;
      if (!int(level, 0, TOWERS[type].levels.length - 1) || !num(cooldown, -1e7, BIGGEST.wait) || !int(kills, 0, came) || !num(aim, -4, 4)) return null;
      if (!num(heat, 0, LASER_WARM) || !int(lock, 0, d.nextId - 1)) return null;
      ids.add(id); at.add(x + ',' + y);
      const cost = TOWERS[type].levels.slice(0, level + 1).reduce((n, l) => n + l.cost, 0);
      spent += cost;
      const t = { id, type, x, y, level, spent: cost, cooldown, kills, aim, high: isHigh(g, x, y), boost: 0 };
      if (type === 'laser') { t.heat = heat; t.lock = lock || null; t.on = null; }
      g.towers.push(t);
    }
    if (d.gold + spent > goldBy(d.map, d.level, d.wave)) return null;

    const top = d.wave ? hpScale(g, d.wave) : 0;
    for (const row of d.enemies) {
      if (!Array.isArray(row) || row.length !== 15) return null;
      const [id, type, hp, maxHp, dist, road, face, slowFor, slow, grounded, over, under, poison, poisonFor, poisoner] = row;
      if (typeof type !== 'string' || !Object.hasOwn(ENEMIES, type) || !int(id, 1, d.nextId - 1) || ids.has(id)) return null;
      if (!int(road, 0, g.map.routes.length - 1) || !num(dist, 0, g.map.routes[road].total)) return null;
      if (!int(maxHp, 1, Math.round(ENEMIES[type].hp * top)) || !num(hp, 0, maxHp) || hp <= 0) return null;
      if ((face !== 1 && face !== -1) || !num(slowFor, -0.2, 2) || !num(slow, 0, 0.9) || !bit(grounded) || !bit(over) || !bit(under)) return null;
      if (!num(poison, 0, BIGGEST.poison) || !num(poisonFor, 0, BIGGEST.lasts) || !int(poisoner, 0, d.nextId - 1)) return null;
      if (grounded && !ENEMIES[type].flying) return null;
      ids.add(id);
      const e = { id, type, hp, maxHp, d: dist, road, face, slowFor, slow, under: !!under, ...along(g.map.routes[road], dist) };
      if (grounded) e.grounded = true;
      if (over) e.over = true;
      if (poisonFor > 0) { e.poison = poison; e.poisonFor = poisonFor; e.poisoner = poisoner; }
      e.inside = inTunnel(g, e);
      g.enemies.push(e);
    }

    const on = (x, y) => num(x, -2, COLS + 2) && num(y, -2, ROWS + 2);
    for (const row of d.shots) {
      if (!Array.isArray(row)) return null;
      const [kind, fx, fy, x, y, target, tower, hit] = row;
      if (!on(fx, fy) || !on(x, y) || !int(target, 1, d.nextId - 1) || !int(tower, 1, d.nextId - 1) || !num(hit, 0, BIGGEST.damage)) return null;
      if ((kind === 'arrow' || kind === 'dart') && row.length === 10) {
        const [poison, lasts] = row.slice(8);
        if (!num(poison, 0, BIGGEST.poison) || !num(lasts, 0, BIGGEST.lasts) || (kind === 'arrow' && (poison || lasts))) return null;
        const q = { kind, from: { x: fx, y: fy }, x, y, target, speed: kind === 'arrow' ? 9 : 8, damage: hit, tower };
        if (kind === 'dart') { q.poison = poison; q.lasts = lasts; }
        g.shots.push(q);
      } else if ((kind === 'ball' || kind === 'rocket') && row.length === 12) {
        const [tx, ty, splash, near] = row.slice(8);
        if (!on(tx, ty) || !num(splash, 0, BIGGEST.splash) || !num(near, 0, BIGGEST.near) || (kind === 'ball' && near)) return null;
        const q = { kind, from: { x: fx, y: fy }, x, y, tx, ty, target, speed: kind === 'ball' ? 5 : 7, damage: hit, splash, tower };
        if (kind === 'rocket') q.near = near;
        g.shots.push(q);
      } else return null;
    }

    Object.assign(g, {
      gold: d.gold, lives: d.lives, wave: d.wave, phase: d.phase, countdown: d.countdown, spawnQueue: d.spawnQueue.slice(),
      spawnTimer: d.spawnTimer, spawned: d.spawned, score: d.score, kills: d.kills, leaked: d.leaked, time: d.time, nextId: d.nextId,
      nextRoute: d.nextRoute, waveRoute: d.waveRoute, rush: d.rush, rushClock: two ? d.rushClock : 0
    });
    rally(g);
    return g;
  }

  return {
    freeze, thaw, scoreBy,
    COLS, ROWS, WAVES, BREAK, FIRST_BREAK, HIGH_REACH, RUSH, DIFFICULTY, MAPS, CAMPAIGN, CAMPAIGNS, TOWERS, ENEMIES, SCORE, isSpot,
    create, parseMap, canBuild, build, upgrade, sell, startWave, canCall, earlyBonus, armFirstWave, step,
    stats, reach, reachAt, flies, LASER_WARM, GROUND_ONLY, upgradeCost, sellValue, towerAt, tileAt, isHigh, waveList, pointAt, maxScore
  };
});
