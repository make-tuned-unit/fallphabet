const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine.js');
const C = require('../cascade/rules.js');
const dictionary = new Set(require('../assets/words.js').split(/\s+/));

test('the color key and corner values agree with scoring for every tile', () => {
  const groups = {gold:'AEIOU', mint:'LNSTR', blue:'BCDGMP', lilac:'FHKVWY', coral:'JQXZ'};
  assert.equal(Object.values(groups).join('').split('').sort().join(''), C.AZ);
  for (const [color, letters] of Object.entries(groups)) {
    for (const c of letters) {
      assert.equal(C.tileColor(c), color);
      assert.equal(C.tileValue(c), E.wordScore(C.spell([c],[0])));
    }
  }
  assert.equal(C.tileValue('Q'), 11);
});

test('a touch in a gutter goes to the nearest tile and never wraps at the edge', () => {
  assert.equal(C.cellAt(.99, .5), 0);
  assert.equal(C.cellAt(1.01, .5), 1);
  assert.equal(C.cellAt(4.99, 4.99), 24);
  for (const [x,y] of [[-.05,2],[1,5],[5,1],[2,-.05]]) assert.equal(C.cellAt(x,y), -1);
});

test('fast swipes visit each crossed tile in order, including on the way back', () => {
  assert.deepEqual(C.traceTiles(.5, .5, 4.5, 4.5), [6,12,18,24]);
  assert.deepEqual(C.traceTiles(4.5, 4.5, .5, .5), [18,12,6,0]);
  assert.deepEqual(C.traceTiles(2.5, 4.5, 2.5, -.25), [17,12,7,2]);
  assert.deepEqual(C.traceTiles(.5, 2.5, 4.5, 2.5), [11,12,13,14]);
});

test('slightly off-center diagonals skip neighboring corners', () => {
  assert.deepEqual(C.traceTiles(.5, 4.5, 1.04, 3.9), []);
  assert.deepEqual(C.traceTiles(1.04, 3.9, 2.52, 2.4), [16,12]);
  assert.deepEqual(C.traceTiles(.5, .5, .5, .5), []);
});

test('365 shared puzzles each open with a real chain and deliver two complete alphabets', () => {
  for (let n = 0; n < 365; n++) {
    const date = E.dayKey(Date.UTC(2026, 11, 16 + n));
    const p = C.puzzle(date);
    assert.deepEqual(C.puzzle(date), p);
    assert.equal(p.board.length, 25);
    assert.equal(p.board.join('').length, 25);
    assert.equal(p.interval, date < '2026-12-17' ? 1200 : 1500);
    assert.equal(p.rain.length, C.LIMIT / p.interval);
    for (const letter of C.AZ) assert.ok(p.rain.filter(c => c === letter).length >= 2);
    const g = C.create(date);
    const before = structuredClone(g);
    const preview = C.preview(g, p, p.demo, dictionary);
    assert.deepEqual(g, before);
    assert.equal(C.preview(g, p, p.demo.slice(0,2), dictionary), null);
    const chain = C.play(g, p, p.demo, dictionary);
    assert.equal(preview.word, p.second);
    assert.equal(preview.word, chain[1].words.at(-1));
    assert.deepEqual(preview.sources, [p.demo[0] - 5, p.demo[1] - 5]);
    assert.equal(chain[0].words[0], p.first);
    assert.ok(chain[1].words.includes(p.second), date + ' ' + p.second);
    assert.equal(chain[1].multiplier, 2);
    const total = chain.reduce((sum, frame, i) =>
      sum + frame.words.reduce((t, word) => t + E.wordScore(word) * Math.min(5,i+1), 0), 0);
    assert.equal(g.score, total);
    assert.equal(g.collected, [...new Set(chain.flatMap(f => f.words).join(''))].join(''));
  }
});

test('only adjacent, nonrepeating paths are legal, including diagonals and Qu', () => {
  const board = [...'QITABCDEFSGHIJKLMNOPRSTUV'];
  assert.equal(C.spell(board,[0,1,2]), 'QUIT');
  assert.equal(C.legal(board,[0,1,2], dictionary),true);
  const all = {has: () => true};
  assert.equal(C.legal(board,[0,1],all),false);
  assert.equal(C.legal(board,[0,6,12],all),true);
  for (const path of [[4,5,6],[0,1,0],[0,1,3],[24,25,26]]) assert.equal(C.legal(board,path,all),false);
});

test('clearing DOG creates the horizontal word CATS by gravity', () => {
  const board = [...['XXXXX','XXXXX','XAXXX','COXXX','DGTSX'].join('')];
  const result = C.collapse(board,[20,16,21],()=>'K');
  assert.equal(result.board.slice(20).join(''),'CATSX');
  assert.deepEqual(result.from.slice(20),[15,11,22,23,24]);
  const dict = new Set(['CAT','CATS']);
  assert.deepEqual(C.matches(result,dict),[[20,21,22,23]]);
  const stationary = board.map((_,i)=>i);
  for(const from of [stationary,stationary.map(i=>i-5),Array(25).fill(-1)]) {
    assert.deepEqual(C.matches({board:result.board,from},dict),[]);
  }
});

test('falling letters follow the same clock even after a clear or many skipped frames', () => {
  const seed = '2026-12-19', p = C.puzzle(seed);
  const a = C.create(seed), b = C.create(seed);
  C.play(a,p,p.demo,dictionary);
  assert.equal(C.rain(a,p),null);
  for (let ms = 100; ms <= C.LIMIT; ms += 100) {
    a.elapsed = ms;
    C.rain(a,p);
  }
  b.elapsed = C.LIMIT;
  C.rain(b,p);
  assert.deepEqual(a.board,b.board);
  assert.equal(a.drops,p.rain.length);
  assert.equal(C.rain(a,p),null);
});

test('hints only offer familiar words, pay exactly what they promise and change nothing', () => {
  const words = require('../cascade/hints.js'), approved = new Set(words);
  assert.equal(approved.size, words.length);
  for (const word of words) assert.ok(dictionary.has(word), word);
  let found = 0, boards = 0;
  for (let n = 0; n < 12; n++) {
    const seed = E.dayKey(Date.UTC(2026, 11, 17 + n)), p = C.puzzle(seed), g = C.create(seed);
    C.play(g,p,p.demo,dictionary);
    for (let ms = p.interval; ms < 60000; ms += p.interval) {
      g.elapsed = ms;
      C.rain(g,p);
      const before = structuredClone(g), hint = C.hint(g,p,dictionary,approved);
      assert.deepEqual(g,before);
      boards++;
      if (!hint) continue;
      found++;
      assert.equal(new Set([...hint.path,...hint.sources]).size, hint.path.length + hint.sources.length);
      const frames = C.play(before,p,hint.path,dictionary);
      assert.equal(frames[0].words[0],hint.word);
      assert.equal(C.spell(g.board,hint.joins),hint.across);
      assert.equal(frames[0].points,hint.alone);
      assert.ok(frames[1].words.includes(hint.across));
      assert.ok(frames.every(f => f.words.every(w => approved.has(w))));
      assert.equal(frames.reduce((sum,f) => sum + f.points,0),hint.total);
    }
  }
  assert.ok(found > boards / 4, found + ' of ' + boards);
  const g = C.create('2026-12-19');
  assert.equal(C.hint(g,C.puzzle('2026-12-19'),dictionary,new Set()),null);
});

test('asking for a hint prefers a cascade, then the familiar word with the most new letters', () => {
  const approved = new Set(require('../cascade/hints.js'));
  let cascades = 0, plain = 0, late = 0;
  for (let n = 0; n < 10; n++) {
    const seed = E.dayKey(Date.UTC(2026, 11, 18 + n)), p = C.puzzle(seed), g = C.create(seed);
    for (let ms = p.interval; ms < 60000; ms += 3 * p.interval) {
      g.elapsed = ms;
      C.rain(g,p);
      for (const collected of ['','ABCDEFGHIJKLMNOPRSTUY']) {
        g.collected = collected;
        const before = structuredClone(g), cascade = C.hint(g,p,dictionary,approved), tip = C.tip(g,p,dictionary,approved);
        assert.deepEqual(g,before);
        if (!tip) { assert.equal(cascade,null); continue; }
        assert.ok(approved.has(tip.word) && C.legal(g.board,tip.path,dictionary));
        if (tip.across) { cascades++; assert.deepEqual(tip,cascade); continue; }
        assert.equal(tip.fresh,[...new Set(tip.word)].filter(c => !collected.includes(c)).length);
        assert.equal(C.play(before,p,tip.path,dictionary)[0].points,tip.total);
        if (!collected) { plain++; assert.equal(cascade,null); }
        else if (cascade) { late++; assert.ok(tip.fresh > 0); }
      }
    }
  }
  assert.ok(cascades > 20 && plain > 20 && late > 0, [cascades,plain,late].join());
  const g = C.create('2026-12-19');
  assert.equal(C.tip(g,C.puzzle('2026-12-19'),dictionary,new Set()),null);
});

test('the last new letter pays for time exactly once, even on a cascade', () => {
  const seed = '2026-12-19', p = C.puzzle(seed), g = C.create(seed);
  const last = [...p.second].find(c => !p.first.includes(c));
  g.collected = C.AZ.replace(last,'');
  g.elapsed = 54670;
  const frames = C.play(g,p,p.demo,dictionary);
  assert.equal(g.done,true);
  assert.equal(g.collected.length,26);
  assert.equal(g.bonus,35);
  C.finish(g);
  assert.equal(g.score,frames.at(-1).score + 35);
  assert.deepEqual(C.play(g,p,p.demo,dictionary),[]);
  const timedOut = C.create(seed);
  timedOut.elapsed = C.LIMIT;
  assert.deepEqual(C.play(timedOut,p,p.demo,dictionary),[]);
  C.finish(timedOut);
  assert.equal(timedOut.bonus,0);
});

test('a challenge shares one boxed A–Z line without revealing words or the supply', () => {
  const seed = '2026-12-16', p = C.puzzle(seed), g = C.create(seed);
  C.play(g,p,p.demo,dictionary);
  const text = C.share(g,'A–Z #525','https://fallphabet.com/');
  const [title,letters,stats,url] = text.split('\n');
  assert.equal(title, 'Fallphabet A–Z #525 · ' + g.collected.length + '/26');
  assert.equal([...letters.replaceAll('\uFE0E','')].length,26);
  assert.equal([...letters].filter(c=>c==='□').length,26-g.collected.length);
  assert.ok(stats.startsWith(g.score+' pts'));
  assert.equal(url,'https://fallphabet.com/');
  assert.ok(!text.includes(p.first) && !text.includes(p.second));
  assert.ok(text.endsWith('https://fallphabet.com/'));
});

test('share boxes stay in alphabetical order, including gaps, with no flags or mid-alphabet return', () => {
  const g = C.create('2026-12-16');
  const strip = collected => C.share({...g,collected},'Daily','https://fallphabet.com/').split('\n')[1];
  assert.equal(strip(''), '□'.repeat(26));
  const full = '🅰\uFE0E🅱\uFE0E🅲🅳🅴🅵🅶🅷🅸🅹🅺🅻🅼🅽🅾\uFE0E🅿\uFE0E🆀🆁🆂🆃🆄🆅🆆🆇🆈🆉';
  assert.equal(strip([...C.AZ].reverse().join('')),full);
  assert.equal(strip(C.AZ.replace(/[FKMW]/g,'')),full.replace(/[🅵🅺🅼🆆]/gu,'□'));
});
