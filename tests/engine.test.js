const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  dailySquare, dayKey, localDay, dayEnd, liveDays, DAY_MS, dailyStream, landingRow, settleRow, wordScore, verticals,
  shareText, adjacent, streak, placement, fallingTile, ROW_MS, totals, timeBonus,
  encodePattern, decodePattern, resultPattern, downGains
} = require('../engine.js');
const dictionary = new Set(require('../assets/words.js').split(/\s+/));
const rows = words => words.map(word => settleRow(word, dictionary));

test('all players can catch the same word square in the correct columns on 365 boards', () => {
  const firstDay = Date.parse('2026-12-16');
  for (let day = 0; day < 365; day++) {
    const date = dayKey(firstDay + day * DAY_MS);
    const words = dailySquare(date);
    for (let row = 0; row < 5; row++) {
      const stream = dailyStream(date, row);
      const replay = dailyStream(date, row);
      assert.deepEqual(stream, replay);
      const opener = stream[0].join('');
      const canGrow = [0, 1, 2].some(i => {
        const word = opener.slice(i, i + 3);
        return dictionary.has(word) && stream.slice(1, 3).some(wave =>
          (i > 0 && dictionary.has(wave[i - 1] + word)) ||
          (i < 2 && dictionary.has(word + wave[i + 3])));
      });
      assert.ok(canGrow, date + ' ' + opener);
      const middle = stream[5].join('');
      assert.ok([0, 1].some(i => dictionary.has(middle.slice(i, i + 4))), middle);
      for (let c = 0; c < 5; c++) {
        const appearances = new Set();
        for (let ms = 0; ms < ROW_MS; ms += 500) {
          const tile = fallingTile(stream, c, ms);
          assert.ok(tile.progress >= 0 && tile.progress <= 1);
          assert.ok(tile.letter);
          if (tile.letter === words[4 - row][c]) appearances.add(tile.wave);
        }
        assert.ok(appearances.size >= 2, date + ' row ' + row + ' column ' + c);
      }
    }
    assert.equal(verticals(rows(words), dictionary).filter(b => b.score === 25).length, 5);
  }
});

test('the queue previews the next letter in each lane, including the last drop', () => {
  const stream = dailyStream('2027-01-03', 1);
  for (let column = 0; column < 5; column++) {
    let tile = fallingTile(stream, column, 0);
    for (let ms = 50; ms <= ROW_MS; ms += 50) {
      const after = fallingTile(stream, column, ms);
      if (after.wave !== tile.wave) assert.equal(after.letter, tile.next);
      tile = after;
    }
    assert.equal(tile.next, undefined);
  }
});

test('stars pay only the increase when extending a down word', () => {
  const allowed = new Set(['ART', 'CART', 'CHART', 'EAR', 'HEAR', 'SHEAR']);
  const stack = rows(['EAT','ART','RUN']);
  const gains = downGains(stack, {word:'HAT'}, allowed);
  assert.deepEqual(gains, [{column:0, word:'HEAR', start:0, score:15, gain:5}]);
  stack.unshift({word:'HAT'});
  assert.equal(downGains(stack, {word:'SEA'}, allowed)[0].gain, 10);
  assert.deepEqual(downGains(stack, {word:'SEA', start:1}, allowed), []);
  assert.deepEqual(downGains([{word:''},...stack.slice(1)], {word:'HAT'}, allowed), []);
});

test('practice cannot change the shared stream or the previous puzzle', () => {
  const date = '2026-12-15';
  const shared = dailyStream(date, 0);
  assert.equal(shared[0].join(''), 'PFANZ');
  const practice = dailyStream(date, 0, 'practice/abc');
  assert.notDeepEqual(practice, shared);
  assert.deepEqual(practice, dailyStream(date, 0, 'practice/abc'));
  assert.notDeepEqual(practice, dailyStream(date, 0, 'practice/other'));
  assert.deepEqual(shared, dailyStream(date, 0));
});

test('the stack fills upward while bonuses and shared rows read top to bottom', () => {
  assert.deepEqual([0,1,2,3,4,5].map(landingRow), [4,3,2,1,0,-1]);
  const board = Array(5).fill(null);
  for (const [turn, word] of ['TEN','ART','CATS'].entries()) {
    board[landingRow(turn)] = settleRow(word, dictionary);
    assert.equal(board[4].word, 'TEN');
  }
  const bonuses = verticals(board, new Set(['CAT']));
  assert.deepEqual(bonuses, [{column:0, start:2, word:'CAT', score:10}]);
  board[1] = settleRow('', dictionary);
  board[0] = settleRow('TRAIN', dictionary);
  const result = {rows: board, bonuses};
  assert.equal(resultPattern(result), '11111' + '00000' + '21110' + '21100' + '21100');
  assert.equal(decodePattern(encodePattern(result)), resultPattern(result));
});

test('frame rate and the order of taps cannot change the letter sequence', () => {
  const stream = dailyStream('2026-12-15', 0);
  const independent = dailyStream('2026-12-15', 0);
  for (let ms = 0; ms < ROW_MS; ms += 17) {
    for (let c = 0; c < 5; c++) fallingTile(stream, c, ms);
    if (ms % 527 === 0) {
      for (let c = 4; c >= 0; c--) {
        assert.deepEqual(fallingTile(stream, c, ms), fallingTile(independent, c, ms));
      }
    }
  }
});

test('columns stay fixed and words can start anywhere but cannot skip slots', () => {
  const taps = [{column:4,letter:'T'}, {column:2,letter:'C'}];
  assert.equal(placement(taps).gap, true);
  assert.equal(placement(taps).word, '');
  taps.push({column:3,letter:'A'});
  assert.deepEqual(placement(taps), {word:'CAT', start:2, gap:false});
  assert.equal(taps[2].letter, 'A');
  const played = [{word:'CAT',start:2},{word:'MAP',start:1},{word:'TEN',start:2}];
  const bonuses = verticals(played, new Set(['CAT']));
  assert.deepEqual(bonuses, [{column:2,start:0,word:'CAT',score:10}]);
  assert.equal(resultPattern({rows:played, bonuses}), '002110121000211');
});

test('only valid words earn time, which falls by one every five seconds', () => {
  assert.deepEqual([0,4999,5000,14999,15000,25000,29999,30000,32000].map(timeBonus),
    [6,6,5,4,3,1,1,0,0]);
  const words = [settleRow('CAT', dictionary, 10), settleRow('TRAIN', dictionary, 16000),
    settleRow('XXX', dictionary, 1000), settleRow('OWL', dictionary, ROW_MS)];
  assert.equal(words[2].score, 0);
  assert.equal(words[3].time, 0);
  const scored = totals({rows:words, bonuses:[{score:15}]});
  assert.deepEqual(scored,{across:24,time:9,down:15,total:48});
});

test('challenge URLs encode occupied cells and bonuses without letters', () => {
  const blank = { rows: rows(['','','','','']), bonuses:[] };
  const filled = { rows: rows(['FEAST','EMBER','ABOVE','SEVEN','TREND']) };
  filled.bonuses = verticals(filled.rows, dictionary);
  for (const result of [blank, filled, {rows:rows(['','FAN','QUIZ','','HELLO']),bonuses:[]}]) {
    const code = encodePattern(result);
    assert.ok(code.length <= 8);
    assert.equal(decodePattern(code), resultPattern(result));
  }
  for(const bad of [null, '', 'zzzzzzzz', '-5', '<script>']) assert.equal(decodePattern(bad), null);
});

test('a timed-out invalid or unfinished row is empty and cannot score', () => {
  for (const attempt of ['', 'IT', 'ZZZZZ', 'UNREAL', 'ABC']) {
    assert.deepEqual(settleRow(attempt, dictionary), {word: '', score: 0, time: 0});
  }
  assert.equal(wordScore('CAT'), 5);
  assert.equal(wordScore('CATS'), 9);
  assert.equal(wordScore('TRAIN'), 13);
  assert.deepEqual(settleRow('QUIZ', dictionary), {word: 'QUIZ', score: 25, time: 0});
});

test('longest contiguous word wins once per column, including below a miss', () => {
  const allowed = new Set(['CAT','CATS','ACT','TAR','ART']);
  assert.deepEqual(verticals([{word:'C'},{word:'A'},{word:'T'},{word:'S'},{word:'A'}], allowed),
    [{column:0,start:0,word:'CATS',score:15}]);
  assert.deepEqual(verticals([{word:'C'},{word:''},{word:'A'},{word:'C'},{word:'T'}], allowed),
    [{column:0,start:2,word:'ACT',score:10}]);
  assert.deepEqual(verticals([{word:'C'},{word:''},{word:'A'},{word:'T'},{word:'R'}], allowed), []);
  assert.deepEqual(verticals([{word:'T'},{word:'R'},{word:'A'}], allowed), []);
});

test('challenge grid marks bonuses and never discloses the played words', () => {
  const played = rows(['FEAST','EMBER','ABOVE','SEVEN','TREND']);
  const bonuses = verticals(played, dictionary);
  const result = {mode:'daily', rows: played, date:'2026-12-15', score:206, bonuses};
  const text = shareText(result, 'https://example.test/?beat=206');
  assert.match(text, /#524 · 206 pts/);
  assert.equal([...text].filter(c => c === '🟨').length, 25);
  for (const row of played) assert.ok(!text.includes(row.word));
  assert.ok(text.endsWith('?beat=206'));
});

test('UTC streaks cross years, ignore duplicate dates and lapse after a missed day', () => {
  const daily = ['2025-12-31','2025-12-31','2026-01-01'].map(date => ({date}));
  assert.equal(streak(daily, '2026-01-01'), 2);
  assert.equal(streak(daily, '2026-01-02'), 2);
  assert.equal(streak(daily, '2026-01-03'), 0);
});

test('arcade includes diagonals but never wraps an edge or reuses a tile', () => {
  assert.equal(adjacent(7, 13), true);
  assert.equal(adjacent(4, 5), false);
  assert.equal(adjacent(3, 3), false);
});

test('the Daily changes at local midnight, including across clock changes', () => {
  const zone = process.env.TZ;
  try {
    for (const tz of ['America/Halifax','Pacific/Kiritimati','Etc/GMT+12','Asia/Kolkata','UTC']) {
      process.env.TZ = tz;
      for (const [y,m,d] of [[2026,11,16],[2026,11,31],[2027,2,14],[2027,10,7]]) {
        const date = dayKey(Date.UTC(y,m,d)), next = dayKey(Date.UTC(y,m,d + 1));
        const midnight = dayEnd(date);
        assert.equal(localDay(new Date(y,m,d)),date);
        assert.equal(localDay(new Date(midnight - 1)),date);
        assert.equal(localDay(new Date(midnight)),next);
        for (const now of [new Date(y,m,d).getTime(),midnight - 1]) assert.ok(liveDays(now).includes(date));
      }
    }
    process.env.TZ = 'America/Halifax';
    // 8pm in Halifax is already tomorrow in UTC, but not for the player.
    assert.equal(localDay(new Date('2026-12-17T00:30Z')),'2026-12-16');
    assert.equal(dayEnd('2026-12-16'),Date.parse('2026-12-17T04:00Z'));
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});
