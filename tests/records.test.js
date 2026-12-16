const {test} = require('node:test');
const assert = require('node:assert/strict');
const {board,replay} = require('../netlify/board.cjs');
const R = require('../cascade/records.js');
const C = require('../cascade/rules.js');
const E = require('../engine.js');
const words = new Set(require('../assets/words.js').split(/\s+/));
const date = '2026-12-16', noon = Date.parse(date + 'T12:00Z');
const p = C.puzzle(date);
const player = 'a'.repeat(32), room = 'c'.repeat(32);
function result() {
  const g = C.create(date);
  g.elapsed = 4398.4; // The player held the opening swipe through three drops.
  C.play(g,p,p.demo,words);
  return {action:'post',player,name:'Robin',date,letters:g.collected.length,score:g.score,moves:g.moves};
}
function memory() {
  const db = new Map();
  return {
    async getWithMetadata(key) { return structuredClone(db.get(key)); },
    async setJSON(key,data,condition) {
      const prev = db.get(key);
      if (prev ? condition.onlyIfMatch !== prev.etag : !condition.onlyIfNew) return {modified:false};
      db.set(key,{data:structuredClone(data),etag:String(Number(prev?.etag || 0)+1)});
      return {modified:true};
    }
  };
}

test('ranking puts letters before points, shares ties and keeps the player beyond the top 25', () => {
  const rows = Array.from({length:29},(_,i)=>({id:i,name:'P'+i,letters:21,score:100-i}));
  rows[1].score = 100;
  rows.push({id:29,name:'A',letters:26,score:10});
  const data = R.standings(rows,28);
  assert.equal(data.total,30);
  assert.deepEqual(data.rows.slice(0,4).map(r=>r.rank),[1,2,2,4]);
  assert.equal(data.rows.at(-1).rank,30);
  assert.equal(data.rows.at(-1).me,true);
  assert.equal(data.rows.length,26);
  assert.deepEqual(R.standings(rows,1).position,{posted:true,rank:2,field:30,percent:7});
  assert.deepEqual(R.standings(rows,40,{letters:25,score:0}).position,{posted:false,rank:2,field:31,percent:7});
});

test('personal records deduplicate Daily scores and carry streaks across UTC years', () => {
  const days = ['2025-12-23','2025-12-30','2025-12-31','2026-01-01','2026-01-01']
    .map((date,i)=>({date,letters:i === 2 ? 26 : 21,score:100+i}));
  const stats=R.stats(days,'2026-01-02');
  assert.equal(stats.streak,3);
  assert.equal(stats.days.length,4);
  assert.equal(stats.high,104);
  assert.equal(stats.best.score,102);
  assert.equal(stats.complete,1);
  assert.equal(R.stats(days,'2026-01-03').streak,0);
  assert.equal(R.stats(days,'2026-01-03').longest,3);
});

test('replay validates held swipes, scheduled rain and refills across multiple turns', () => {
  const g = C.create(date);
  g.elapsed=6000.4;
  C.play(g,p,p.demo,words);
  let clears = 0;
  for (let ms=7200; ms < 90000 && !g.done; ms+=3000) {
    g.elapsed=ms+.3;
    C.rain(g,p);
    outer: for(let i=0;i<25;i++) for(let j=0;j<25;j++) if(E.adjacent(i,j))
      for(let k=0;k<25;k++) if(C.legal(g.board,[i,j,k],words)) {
        C.play(g,p,[i,j,k],words);
        clears++;
        break outer;
      }
  }
  assert.ok(clears>5);
  assert.deepEqual(replay(date,g.moves),{letters:g.collected.length,score:g.score});
  for(const bad of [[],[[0,1,...p.demo]],[[499,0,24,13,0]],[[90000,0,...p.demo]],[[0,0,1,1,1]]])
    assert.throws(()=>replay(date,bad));
});

test('previews are private, repeated posts are idempotent and invite boards are isolated', async()=>{
  const store=memory(), input=result();
  const preview = await board(store,{...input,action:'compare'},noon);
  assert.equal(preview.total,0);
  assert.equal(preview.position.posted,false);
  await board(store,input,noon);
  const again=await board(store,input,noon);
  assert.equal(again.total,1);
  assert.ok(!JSON.stringify(again).includes(player));
  assert.equal((await board(store,{...input,room,action:'read'},noon)).total,0);
  const group=await board(store,{...input,room,name:'Café'},noon);
  assert.equal(group.rows[0].name,'Café');
  assert.equal((await board(store,{...input,room,action:'leave'},noon)).total,0);
  assert.equal((await board(store,{...input,action:'read'},noon)).rows[0].name,'Robin');
  assert.equal((await board(store,{...input,date:'2026-12-17',action:'read'},noon + E.DAY_MS)).total,0);
});

test('every timezone shares one board per date, open until the last local midnight', async()=>{
  const store=memory(), input=result(), at = time => Date.parse(time);
  await assert.rejects(board(store,input,at('2026-12-15T09:59Z')),{status:409});
  await board(store,input,at('2026-12-15T10:00Z')); // Midnight in UTC+14
  const late = await board(store,{...input,player:'b'.repeat(32)},at('2026-12-17T03:59Z')); // 11:59pm in Halifax
  assert.equal(late.total,2);
  assert.equal((await board(store,{...input,action:'read'},at('2026-12-17T11:59Z'))).total,2);
  await assert.rejects(board(store,input,at('2026-12-17T12:00Z')),{status:409});
});

test('rounds replay at the pace of their own date', () => {
  for (const [seed,interval] of [['2026-12-16',1200],['2026-12-17',1500]]) {
    const puzzle = C.puzzle(seed), g = C.create(seed);
    g.elapsed = 3 * interval;
    C.rain(g,puzzle);
    assert.equal(g.drops,3);
    const path = [];
    outer: for (let i=0;i<25;i++) for (let j=0;j<25;j++) for (let k=0;k<25;k++)
      if (C.legal(g.board,[i,j,k],words)) { path.push(i,j,k); break outer; }
    C.play(g,puzzle,path,words);
    assert.deepEqual(replay(seed,g.moves),{letters:g.collected.length,score:g.score});
    assert.throws(() => replay(seed,[[3 * interval - 1,3,...path]]));
  }
});

test('rounds played before slurs left the dictionary still verify, and new ones cannot clear them', async() => {
  const removed = require('../netlify/removed-words.cjs'), original = new Set([...words,...removed]);
  assert.deepEqual(removed.filter(w => words.has(w)),[]);
  const day = '2026-12-26', puzzle = C.puzzle(day), now = Date.parse(day + 'T12:00Z');
  const at = drops => { const g = C.create(day); g.elapsed = drops * puzzle.interval; C.rain(g,puzzle); return g; };
  const entry = g => ({action:'post',player,name:'Robin',date:day,letters:g.collected.length,score:g.score,moves:g.moves});
  // This swipe used to set off a cascade through a removed word.
  const path = [3,7,6], before = at(17), after = at(17);
  assert.ok(C.play(before,puzzle,path,original).slice(1).some(f => f.words.some(w => removed.includes(w))));
  assert.ok(C.play(after,puzzle,path,words).every(f => f.words.every(w => words.has(w))));
  assert.notEqual(before.score,after.score);
  for (const g of [before,after]) {
    const {position} = await board(memory(),entry(g),now);
    assert.equal(position.posted,true);
  }
  await assert.rejects(board(memory(),{...entry(before),score:before.score + 1},now),{status:400,message:/puzzle replay/});
  // Nor can a swipe spell one any more.
  let swiped = 0;
  for (let drops = 0; drops < 40 && !swiped; drops++)
    for (let i=0;i<25;i++) for (let j=0;j<25;j++) for (let k=0;k<25;k++) {
      const g = at(drops);
      if (swiped || !E.adjacent(i,j) || !E.adjacent(j,k) || !removed.includes(C.spell(g.board,[i,j,k])) || i === k) continue;
      swiped++;
      assert.deepEqual(C.play(structuredClone(g),puzzle,[i,j,k],words),[]);
      assert.ok(C.play(g,puzzle,[i,j,k],original).length);
      assert.equal((await board(memory(),entry(g),now)).position.posted,true);
    }
  assert.equal(swiped,1);
});

test('invalid groups, past submissions, forged scores and unsafe names are rejected', async()=>{
  for(const change of [{room:'abc'},{room:null},{score:9999},{letters:26},{date:'2026-12-15'},{name:'<img>'},{name:' '},{moves:[]}])
    await assert.rejects(board(memory(),{...result(),...change},noon));
});

test('racing submissions both survive a conditional-write conflict', async()=>{
  const store=memory(), input=result();
  await Promise.all([board(store,input,noon),board(store,{...input,player:'b'.repeat(32)},noon)]);
  const data=await board(store,{...input,action:'read'},noon);
  assert.deepEqual(data.rows.map(r=>r.rank),[1,1]);
  const text=C.share(C.create(date),'Daily','https://fallphabet.com/','Daily #2 of 25 · Top 8%');
  assert.ok(text.includes('Top 8%'));
  assert.equal(text.split('\n').at(-1),'https://fallphabet.com/');
});
