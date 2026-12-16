// Each Daily has one timed rain sequence. Clearing tiles draws from a
// separate, reproducible supply in each column, never from the clock.
const Cascade = (() => {
  'use strict';
  const { points, wordScore, adjacent, shuffle } = typeof module === 'undefined' ? Fallphabet : require('../engine.js');
  const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const SIZE = 5, LIMIT = 90000;
  // Posted rounds are replayed at the pace they were played, so a new pace has
  // to start on a date nobody has played. Practice seeds sort after every date.
  // Each supply still delivers two whole alphabets within the round.
  const pace = seed => seed < '2026-12-17' ? {interval:1200, vowels:'AEIOUAE'} : {interval:1500, vowels:'AEIO'};
  const common = 'AAAAAEEEEEEIIIIOOOOUUUBBCCDDFGGHHLLLMMNNNNPPRRRRSSSSTTTTVWWYY';
  const openers = [
    'DOG CATS', 'SUN MOON', 'CAT MICE', 'ANT HILL', 'ICE COLD', 'HAT HEAD',
    'NET FISH', 'FLY BIRD', 'SEA SALT', 'BOX GIFT', 'BAT BALL', 'KEY LOCK',
    'CUP CAKE', 'CAR ROAD', 'MAP TRIP', 'EGG NEST', 'BEE HIVE', 'ZOO LION',
    'PIG FARM', 'FAN WIND', 'FOX TAIL', 'HOT SOUP', 'SKY BLUE', 'LOG FIRE',
    'TEA TIME', 'RED ROSE', 'BUS STOP', 'DAY DAWN', 'FUN GAME', 'POP CORN', 'ZIP CODE'
  ];

  function random(seed) {
    let h = 2166136261;
    for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return () => {
      h = (Math.imul(1664525, h) + 1013904223) >>> 0;
      return h / 4294967296;
    };
  }

  const glyph = code => code === 'Q' ? 'QU' : code;
  const tileValue = code => code === 'Q' ? points.Q + points.U : points[code];
  function tileColor(code) {
    if ('AEIOU'.includes(code)) return 'gold';
    const value = tileValue(code);
    return value === 1 ? 'mint' : value <= 3 ? 'blue' : value <= 5 ? 'lilac' : 'coral';
  }
  const spell = (board, path) => path.map(i => glyph(board[i])).join('');
  const count = (ms, interval) => Math.floor(Math.min(LIMIT, ms) / interval);

  // Coordinates are in tiles. Accept the whole cell (including gutters)
  // for an initial touch, but ignore clipped corners while tracing diagonals.
  function cellAt(x, y) {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return -1;
    return Math.floor(y) * SIZE + Math.floor(x);
  }

  function traceTiles(x, y, toX, toY) {
    const dx = toX - x, dy = toY - y;
    const distance = dx * dx + dy * dy;
    if (!distance) return [];
    const crossed = [];
    // Find the closest point on the segment to each tile center. A fast
    // swipe may pass several centers before the next touch event arrives.
    for (let i = 0; i < SIZE * SIZE; i++) {
      const cx = i % SIZE + .5 - x, cy = Math.floor(i / SIZE) + .5 - y;
      const t = Math.min(1, (cx * dx + cy * dy) / distance);
      if (t <= 0) continue;
      const radius = t === 1 ? .44 : .39;
      if ((cx - t * dx) ** 2 + (cy - t * dy) ** 2 <= radius ** 2) crossed.push({ i, t });
    }
    return crossed.sort((a, b) => a.t - b.t).map(hit => hit.i);
  }

  function puzzle(seed) {
    const rand = random('rain/' + seed);
    const [first, second] = openers[Math.floor(rand() * openers.length)].split(' ');
    // Clear a bent path below a staggered four-letter word to line it up.
    const left = rand() < .5 ? 0 : 1;
    const demo = [20 + left, 16 + left, 21 + left];
    const setup = [15 + left, 11 + left, 22 + left, 23 + left];
    const board = Array(SIZE * SIZE).fill('');
    demo.forEach((i, j) => board[i] = first[j]);
    setup.forEach((i, j) => board[i] = second[j]);
    board[left ? 20 : 24] = second === 'CODE' ? 'K' : 'X';
    const extras = shuffle([...'AEIOURSTLN', ...shuffle([...'JQZKVWY'], rand).slice(0, 3),
      ...shuffle([...common], rand).slice(0, 4)], rand);
    for (let i = 0; i < board.length; i++) if (!board[i]) board[i] = extras.pop();
    const {interval, vowels} = pace(seed), total = count(LIMIT, interval);
    const rain = [];
    while (rain.length < total) {
      const bag = shuffle([...(AZ + vowels)], rand);
      // Seed one easy Qu opportunity in the first pass. Three consecutive
      // arrivals share the top row until the next pass through that column.
      if (!rain.length) {
        const start = 5 * Math.floor(rand() * 6) + Math.floor(rand() * 3);
        const trio = 'QI' + 'TZP'[Math.floor(rand() * 3)];
        for (let k = 0; k < trio.length; k++) {
          const index = bag.indexOf(trio[k]);
          [bag[start + k], bag[index]] = [bag[index], bag[start + k]];
        }
      }
      rain.push(...bag);
    }
    return { seed, board, demo, first, second, interval, rain: rain.slice(0, total) };
  }

  function create(seed) {
    return { board: puzzle(seed).board, used: [0,0,0,0,0], drops: 0, elapsed: 0, score: 0,
      collected: '', words: 0, longest: '', chain: 0, bonus: 0, done: false, started: false, moves:[] };
  }

  function legal(board, path, dict) {
    return path.length >= 3 && new Set(path).size === path.length &&
      path.every((i, n) => Number.isInteger(i) && !!board[i] && (!n || adjacent(i, path[n - 1]))) &&
      dict.has(spell(board, path));
  }

  // A source of -1 means a fresh tile. All other source positions identify
  // exactly which existing tiles fall so motion and cascade checks agree.
  function collapse(board, cleared, next) {
    const result = Array(board.length), from = Array(board.length).fill(-1);
    const remove = new Set(cleared);
    for (let c = 0; c < SIZE; c++) {
      let dest = board.length - SIZE + c;
      for (let i = dest; i >= 0; i -= SIZE) {
        if (remove.has(i)) continue;
        result[dest] = board[i];
        from[dest] = i;
        dest -= SIZE;
      }
      for (; dest >= 0; dest -= SIZE) result[dest] = next(c);
    }
    return { board: result, from };
  }

  // Only a newly aligned horizontal word counts. A word already sitting on
  // the board, a row moving intact, or entirely new tiles cannot auto-score.
  function matches({board, from}, dict) {
    const paths = [];
    for (let row = 0; row < board.length; row += SIZE) {
      scan: for (let len = SIZE; len >= 3; len--) {
        for (let start = row; start + len <= row + SIZE; start++) {
          const path = Array.from({length:len}, (_, i) => start + i);
          if (!path.some(i => from[i] >= 0 && from[i] !== i)) continue;
          if (path.every(i => from[i] >= 0 && i - from[i] === start - from[start])) continue;
          if (dict.has(spell(board, path))) {
            paths.push(path);
            break scan;
          }
        }
      }
    }
    return paths;
  }

  function finish(game) {
    if (game.done) return;
    game.done = true;
    if (game.collected.length === AZ.length) {
      game.bonus = Math.floor(Math.max(0, LIMIT - game.elapsed) / 1000);
      game.score += game.bonus;
    }
  }

  function refill(board, cleared, seed, used) {
    return collapse(board, cleared, col => {
      const rand = random(seed + '/' + col + '/' + used[col]++);
      return common[Math.floor(rand() * common.length)];
    });
  }

  // Preview the lowest automatic word without consuming any of the supply.
  // That row always contains the guided pair, even on a multi-row clear.
  function preview(game, puzzle, path, dict) {
    if (game.done || game.elapsed >= LIMIT || !legal(game.board, path, dict)) return null;
    const fall = refill(game.board, path, puzzle.seed, game.used.slice());
    const across = matches(fall, dict).at(-1);
    if (!across) return null;
    const moving = across.filter(i => fall.from[i] >= 0 && fall.from[i] !== i);
    return { word:spell(fall.board, across), sources:moving.map(i => fall.from[i]) };
  }

  // Resolve atomically. A reload mid-animation restores the fully scored move.
  function play(game, puzzle, path, dict) {
    if (game.done || game.elapsed >= LIMIT || !legal(game.board, path, dict)) return [];
    game.moves?.push([Math.min(LIMIT - 1, Math.ceil(game.elapsed)), game.drops, ...path]);
    const frames = [];
    let paths = [path.slice()];
    while (paths.length) {
      const level = frames.length + 1;
      const multiplier = Math.min(5, level);
      const words = paths.map(p => spell(game.board, p));
      const points = words.reduce((n, word) => n + wordScore(word) * multiplier, 0);
      game.collected = [...new Set(game.collected + words.join(''))].join('');
      game.score += points;
      game.words += words.length;
      game.chain = Math.max(level, game.chain);
      for (const w of words) if (w.length > game.longest.length) game.longest = w;
      const fall = refill(game.board, paths.flat(), puzzle.seed, game.used);
      game.board = fall.board;
      frames.push({ ...fall, paths, words, points, multiplier, score:game.score, collected:game.collected });
      paths = matches(fall, dict);
    }
    if (game.collected.length === AZ.length) finish(game);
    return frames;
  }

  // Visit every swipe of three or four touching tiles.
  function eachRoute(board, visit, path = []) {
    if (path.length >= 3) visit(path);
    if (path.length === 4) return;
    for (let i = 0; i < board.length; i++) {
      if (path.length && (path.includes(i) || !adjacent(i, path[path.length - 1]))) continue;
      path.push(i);
      eachRoute(board, visit, path);
      path.pop();
    }
  }

  // Find the best-paying cascade a short swipe can set off right now. Every
  // letter must already be on the board, and every word cleared along the way
  // must be an approved one, so the player can see why it works.
  function hint(game, puzzle, dict, approved) {
    let best = null;
    eachRoute(game.board, path => {
      const word = spell(game.board, path);
      if (!approved.has(word) || !dict.has(word)) return;
      const fall = refill(game.board, path, puzzle.seed, game.used.slice());
      const across = matches(fall, dict).at(-1);
      if (!across || across.some(i => fall.from[i] < 0)) return;
      const frames = play({...game, used:game.used.slice(), moves:[]}, puzzle, path, dict);
      if (!frames.length || frames.some(frame => frame.words.some(w => !approved.has(w)))) return;
      const total = frames.reduce((sum, frame) => sum + frame.points, 0);
      if (best && (total < best.total || total === best.total && path.length >= best.path.length)) return;
      best = { path:path.slice(), word, alone:frames[0].points, total, across:spell(fall.board, across),
        joins:across.map(i => fall.from[i]), sources:across.filter(i => fall.from[i] !== i).map(i => fall.from[i]) };
    });
    return best;
  }

  // Answer a tap on the hint button: a cascade if there is one, otherwise the
  // familiar word that catches the most new letters. With five or fewer left
  // to catch, a word that gets one beats a cascade that doesn't.
  function tip(game, puzzle, dict, approved) {
    const fresh = word => [...new Set(word)].filter(c => !game.collected.includes(c)).length;
    const cascade = hint(game, puzzle, dict, approved);
    if (cascade && (game.collected.length < 21 || fresh(cascade.word + cascade.across))) return cascade;
    let best = null;
    eachRoute(game.board, path => {
      const word = spell(game.board, path);
      if (!approved.has(word) || !dict.has(word)) return;
      const total = wordScore(word), gain = fresh(word);
      if (best && (gain < best.fresh || gain === best.fresh && total <= best.total)) return;
      best = { path:path.slice(), word, alone:total, total, fresh:gain, across:'', joins:[], sources:[] };
    });
    return best?.fresh || !cascade ? best : cascade;
  }

  function rain(game, puzzle) {
    const due = count(game.elapsed, puzzle.interval);
    if (game.drops >= due) return null;
    const board = game.board.slice(), from = board.map((_, i) => i);
    while (game.drops < due) {
      const column = game.drops % SIZE;
      for (let i = 20 + column; i >= SIZE; i -= SIZE) {
        board[i] = board[i - SIZE];
        from[i] = from[i - SIZE];
      }
      board[column] = puzzle.rain[game.drops++];
      from[column] = -1;
    }
    game.board = board;
    return {board, from};
  }

  function share(game, heading, url, placement = '') {
    // Negative squared letters stay separate, unlike regional indicators
    // which pair up into flags. Keep A, B, O and P in the same text style.
    const marks = [...AZ].map((letter, i) => {
      if (!game.collected.includes(letter)) return '□';
      return String.fromCodePoint(0x1f170 + i) + ('ABOP'.includes(letter) ? '\uFE0E' : '');
    }).join('');
    return ['Fallphabet ' + heading + ' · ' + game.collected.length + '/26',
      marks,
      game.score + ' pts · ' + game.words + ' words · ' + game.chain + '× best chain', placement, url].filter(Boolean).join('\n');
  }

  return {AZ,SIZE,LIMIT,tileValue,tileColor,cellAt,traceTiles,puzzle,create,legal,spell,collapse,matches,preview,hint,tip,finish,play,rain,share};
})();
if (typeof module !== 'undefined') module.exports = Cascade;
