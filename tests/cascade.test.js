const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine.js');
const C = require('../cascade/rules.js');
const dictionary = new Set(require('../assets/words.js').split(/\s+/));

test('365 shared puzzles each open with a real chain and deliver two complete alphabets', () => {
  for (let n = 0; n < 365; n++) {
    const date = E.dayKey(Date.UTC(2026, 11, 16 + n));
    const p = C.puzzle(date);
    assert.deepEqual(C.puzzle(date), p);
    assert.equal(p.board.length, 25);
    assert.equal(p.board.join('').length, 25);
    assert.equal(p.rain.length, 75);
    for (const letter of C.AZ) assert.ok(p.rain.filter(c => c === letter).length >= 2);
    const g = C.create(date);
    const chain = C.play(g, p, p.demo, dictionary);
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

test('a challenge shares the progress grid without revealing words or the supply', () => {
  const seed = '2026-12-16', p = C.puzzle(seed), g = C.create(seed);
  C.play(g,p,p.demo,dictionary);
  const text = C.share(g,'A–Z #525','https://example.org/cascade/');
  assert.equal([...text].filter(c=>c==='🟩').length,g.collected.length);
  assert.equal([...text].filter(c=>c==='⬜').length,26-g.collected.length);
  assert.ok(!text.includes(p.first) && !text.includes(p.second));
  assert.ok(text.endsWith('https://example.org/cascade/'));
});
