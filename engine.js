// Pure rules shared by the game and the simulation tests.
const Fallphabet = (() => {
  const SIZE = 5, ROW_MS = 30000, DAY_MS = 86400000;
  const points = {};
  for (const [score, group] of Object.entries({
    1: 'AEIOULNSTR', 2: 'DG', 3: 'BCMP', 4: 'FHVWY', 5: 'K', 8: 'JX', 10: 'QZ'
  })) for (const letter of group) points[letter] = Number(score);

  // Each row gets two chances to catch every letter in a hidden word square.
  const squares = [
    'beast ember above seven trend', 'crest reach eager scene three',
    'adapt donor angle polka treat', 'above baron orbit voice enter',
    'beast earth armor stone three', 'bugle usual guard large elder',
    'chart honor anime roman trend', 'delta email large tiger alert',
    'dodge ocean debut gauge enter', 'feast earth arbor stone three',
    'force ocean react cache enter', 'frost ruler olive seven trend',
    'grape resin asset piece enter', 'grasp rural argue sauna plead',
    'grind river ivory nerve dryer', 'music ultra steam irate camel',
    'noble ocean beast laser entry', 'posse often start serve enter',
    'quote ultra other treat earth', 'crest ranch enter scene three',
    'feast ember above seven trend', 'force ocean rebut cause enter',
    'lodge ocean debut gauze enter', 'least ember above seven trend',
  ].map(square => square.toUpperCase().split(' '));

  function random(seed) {
    let state = 2166136261;
    for (const c of String(seed)) state = Math.imul(state ^ c.charCodeAt(0), 16777619);
    return () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function shuffle(items, rand) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  const dayNumber = date => 1 + Math.round((Date.parse(date) - Date.UTC(2025, 6, 10)) / DAY_MS);
  const dayKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
  // A new Daily arrives at the player's own midnight. Date keys stay in UTC for
  // arithmetic, so clock changes can't shift a streak or a puzzle number.
  const localDay = (now = new Date()) => dayKey(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const dayEnd = date => {
    const [year, month, day] = date.split('-').map(Number);
    return new Date(year, month - 1, day + 1).getTime();
  };
  // Somewhere between UTC+14 and UTC-12, each of these is today.
  const liveDays = (now = Date.now()) => [...new Set([-12, 0, 14].map(hours => dayKey(now + hours * 3600000)))];
  const dailySquare = date => squares[Math.abs(dayNumber(date)) % squares.length];
  // Turns start at the bottom. Board positions and down words read from the top.
  const landingRow = turn => SIZE - 1 - turn;

  // One letter per column. Stagger the changes so players can read a whole
  // word without all five letters switching at once.
  const FALL_MS = 2800;
  const delays = [420, 880, 0, 640, 1050];
  const heights = [.46, .12, .67, .32, .04];
  const shortWords = 'CAT ART SUN DOG MAP CUP BAT PEN SEA HAT ANT BUS CAR RED BED PIG FOX HEN JAM PIE EAT POT NET BOX TEA FAN GEM TOP KEY ICE RUN'.split(' ');
  const longWords = 'PLANT SMILE TRAIN BRAVE SHINE DREAM RIVER STORY HEART GRAPE STONE CLOUD LIGHT STORM BEACH CRANE'.split(' ');

  // The first word in each family can grow at either end. Some can grow twice.
  // Keep an early choice between banking the speed points and catching more.
  const families = [
    'ART CART CARTS', 'EAR PEAR PEARL', 'ROW GROW GROWN', 'ICE RICE PRICE',
    'RED BRED', 'HAT CHAT CHATS', 'ASH CASH', 'PIN PINE SPINE',
    'ORE CORE SCORE', 'LAY PLAY PLAYS', 'INK LINK BLINK', 'ALL TALL STALL',
    'ATE LATE PLATE', 'HEN THEN', 'OWN TOWN TOWNS', 'EAT HEAT WHEAT',
    'RAN RANT', 'END LEND BLEND', 'OUR FOUR', 'SEA SEAT SEATS',
    'ILL HILL CHILL', 'WIN WIND WINDY', 'ARM FARM FARMS', 'PEN OPEN OPENS',
    'ACE RACE TRACE', 'OIL BOIL', 'ANT PANT PANTS', 'TEN TENT TENTH',
    'OLD GOLD', 'LOW GLOW', 'AID RAID BRAID', 'RIM TRIM',
    'NET NETS', 'ELF SELF', 'OWL BOWL', 'AND LAND',
    'OAT BOAT BOATS', 'AIR HAIR CHAIR', 'SIN SING SINGS', 'TOP STOP',
    'FAN FANG FANGS', 'CAP CAPE', 'CAR CARD', 'EEL FEEL',
    'CAT CATS', 'CAN CANE', 'FIN FINE', 'BED BEDS', 'FOX FOXY',
    'DOG DOGS', 'BEE BEEN', 'CUP CUPS', 'KEY KEYS', 'JAM JAMS',
    'BAT BATH', 'BAR BARK', 'BAG BAGS', 'BUN BUNT', 'TEA TEAM'
  ].map(path => path.split(' '));

  function opening(date, row, waves, reserved) {
    const family = shuffle([...families], random('opening/' + date))[row];
    const rand = random('columns/' + row + '/' + date);
    const longest = family[family.length - 1];
    const offset = longest.length === SIZE ? 0 : Math.floor(rand() * 2);
    const position = word => offset + longest.indexOf(word);
    const extras = shuffle(['XJZK'[Math.floor(rand() * 4)], 'CBPGM'[Math.floor(rand() * 5)]], rand);
    const start = position(family[0]);
    waves[0] = Array.from({ length: SIZE }, (_, column) => family[0][column - start] || extras.pop());
    let wave = 0;
    for (let step = 1; step < family.length; step++) {
      const word = family[step];
      const left = position(word);
      const column = left < position(family[step - 1]) ? left : left + word.length - 1;
      wave++;
      if (wave === reserved[column]) wave++;
      waves[wave][column] = word[column - left];
    }
  }

  function dailyStream(date, row, practiceSeed = '') {
    const seed = practiceSeed || date;
    const rand = random(seed + '/' + row);
    const pick = bag => bag[Math.floor(rand() * bag.length)];
    const square = practiceSeed ? squares[Math.floor(random(seed)() * squares.length)] : dailySquare(date);
    const target = square[landingRow(row)];
    const waves = [];
    for (let i = 0; i <= Math.floor(ROW_MS / FALL_MS); i++) {
      const letters = [pick('BCHPMRSTL'), pick('AEIOU'), pick('RNDSTLM'), pick('AEIOS'), pick('DTRYSPNE')];
      if (i === 0 || i === 10) {
        // A recognisable three-letter option on either side or in the middle.
        const start = Math.floor(rand() * 3);
        const extras = shuffle([pick('CBPGM'), pick('JKXZ')], rand);
        letters.splice(0, SIZE, ...extras);
        letters.splice(start, 0, ...pick(shortWords));
      } else if (i === 2 || i === 7) {
        letters.splice(0, SIZE, ...pick(longWords));
      }
      waves.push(letters);
    }
    // Put every letter of the square in its actual column, twice per row.
    const reserved = [];
    for (const offset of [1, 6]) {
      const turns = shuffle([0, 1, 2, 3, Math.floor(rand() * 4)], rand);
      turns.forEach((turn, column) => {
        if (offset === 1) reserved[column] = offset + turn;
        waves[offset + turn][column] = target[column];
      });
    }
    // Preserve the streams used in existing challenges.
    if (practiceSeed || date >= '2026-12-16') opening(seed, row, waves, reserved);
    // The middle of each round offers a familiar four-letter fallback.
    const four = pick(['MOON','FISH','WIND','LAKE','JUMP','DARK','FALL','LEAF','KITE','SNOW','BIRD','TREE']);
    waves[5].splice(Math.floor(rand() * 2), 4, ...four);
    return waves;
  }

  function fallingTile(stream, column, elapsed) {
    const time = elapsed - delays[column];
    const wave = Math.max(0, Math.floor(time / FALL_MS));
    const progress = wave === 0
      ? heights[column] + (1 - heights[column]) * elapsed / (FALL_MS + delays[column])
      : (time - wave * FALL_MS) / FALL_MS;
    const next = stream[wave + 1]?.[column];
    return { wave, letter: stream[wave][column], next, progress: Math.min(1, progress * 1.08) };
  }

  // Keep tap order for Undo, but always read a word left to right in its
  // original position. A gap must never be silently collapsed.
  function placement(selected) {
    const tiles = [...selected].sort((a, b) => a.column - b.column);
    const start = tiles[0]?.column ?? 0;
    const gap = tiles.some((tile, i) => tile.column !== start + i);
    return { start, gap, word: gap ? '' : tiles.map(t => t.letter).join('') };
  }

  const letterAt = (row, column) => row?.word[column - (row.start ?? 0)];

  const wordScore = word => [...word].reduce((total, c) => total + points[c], 0)
    + (word.length >= 5 ? 8 + 3 * (word.length - 5) : word.length === 4 ? 3 : 0);

  const timeBonus = elapsed => Math.ceil(Math.max(0, ROW_MS - Math.max(0, elapsed)) / 5000);

  function settleRow(word, dictionary, elapsed = ROW_MS) {
    if (!dictionary.has(word) || word.length < 3 || word.length > SIZE) {
      return { word: '', score: 0, time: 0 };
    }
    const time = timeBonus(elapsed);
    return { word, score: wordScore(word) + time, time };
  }

  function totals(game) {
    const time = game.rows.reduce((n, r) => n + (r.time || 0), 0);
    const across = game.rows.reduce((n, r) => n + r.score, 0) - time;
    const down = game.bonuses.reduce((n, b) => n + b.score, 0);
    return { across, time, down, total: across + time + down };
  }

  // The longest contiguous top-to-bottom word wins once in each column.
  function verticals(rows, dictionary) {
    const bonuses = [];
    for (let column = 0; column < SIZE; column++) {
      const letters = rows.map(r => letterAt(r, column) || '-').join('');
      search: for (let length = rows.length; length >= 3; length--) {
        // Keep the earlier word when the next row ties it.
        for (let start = rows.length - length; start >= 0; start--) {
          const word = letters.slice(start, start + length);
          if (dictionary.has(word)) {
            bonuses.push({ column, start, word, score: [0, 0, 0, 10, 15, 25][length] });
            break search;
          }
        }
      }
    }
    return bonuses;
  }

  // A column can only improve as the stack grows. A four-letter word that
  // extends a three-letter word adds five points, not a second full bonus.
  function downGains(rows, candidate, dictionary) {
    if (rows.length < 2) return [];
    const banked = verticals(rows, dictionary);
    return verticals([candidate, ...rows], dictionary)
      .filter(hit => hit.start === 0)
      .map(hit => ({
        ...hit, gain: hit.score - (banked.find(b => b.column === hit.column)?.score || 0)
      }))
      .filter(hit => hit.gain > 0);
  }

  function streak(history, date) {
    const days = new Set(history.map(r => r.date));
    let cursor = Date.parse(date);
    if (!days.has(date)) cursor -= DAY_MS;
    let count = 0;
    while (days.has(dayKey(cursor))) {
      cursor -= DAY_MS;
      count++;
    }
    return count;
  }

  function adjacent(a, b) {
    return a !== b && Math.abs(a % SIZE - b % SIZE) <= 1
      && Math.abs(Math.floor(a / SIZE) - Math.floor(b / SIZE)) <= 1;
  }

  function isVertical(bonuses, row, col) {
    return bonuses.some(b => b.column === col && row >= b.start && row < b.start + b.word.length);
  }

  // Only occupied cells and vertical hits leave the device. A 25-cell
  // ternary number fits exactly in a JS integer and takes eight URL characters.
  function resultPattern(game) {
    return game.rows.map((entry, row) => Array.from({length: SIZE}, (_, col) =>
      isVertical(game.bonuses, row, col) ? '2' : letterAt(entry, col) ? '1' : '0').join('')).join('');
  }
  const encodePattern = game => parseInt(resultPattern(game), 3).toString(36);
  function decodePattern(code) {
    if (typeof code !== 'string' || !/^[0-9a-z]{1,8}$/.test(code)) return null;
    const pattern = parseInt(code, 36).toString(3);
    return pattern.length <= SIZE * SIZE ? pattern.padStart(SIZE * SIZE, '0') : null;
  }

  function shareText(result, url) {
    if (result.mode === 'arcade') {
      return 'Fallphabet Arcade · ' + result.score + ' pts\n' + result.rows.length + ' words · '
        + result.chain + '× best chain\n' + url;
    }
    const pattern = resultPattern(result);
    const lines = result.rows.map((entry, row) => {
      const marks = pattern.slice(row * SIZE, (row + 1) * SIZE);
      return [...marks].map(n => ['⬜','🟩','🟨'][n]).join('') + '  ' + entry.score;
    });
    const {across, time, down} = totals(result);
    const detail = across + ' across · ' + down + ' down · ' + time + ' time';
    return 'Fallphabet #' + dayNumber(result.date) + ' · ' + result.score + ' pts\n'
      + lines.join('\n') + '\n' + detail + '\n' + url;
  }

  return { SIZE, ROW_MS, DAY_MS, points, dayKey, localDay, dayEnd, liveDays, dayNumber, dailySquare, dailyStream, landingRow, wordScore,
    fallingTile, placement, letterAt, timeBonus, totals, settleRow, verticals, downGains, isVertical, adjacent, streak, resultPattern, encodePattern, decodePattern, shareText, shuffle };
})();
if (typeof module !== 'undefined') module.exports = Fallphabet;
