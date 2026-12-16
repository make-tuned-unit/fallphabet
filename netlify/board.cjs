'use strict';
const {createHash} = require('node:crypto');
const C = require('../cascade/rules.js');
const R = require('../cascade/records.js');
const {liveDays} = require('../engine.js');
const dictionary = new Set(require('../assets/words.js').split(/\s+/));
const original = new Set([...dictionary,...require('./removed-words.cjs')]);
const hash = s => createHash('sha256').update(s).digest('hex');
const validToken = key => typeof key === 'string' && /^[a-f0-9]{32}$/.test(key);

class BoardError extends Error {}
function requireValid(condition, message, status = 400) {
  if (!condition) throw Object.assign(new BoardError(message), {status});
}

// Drops stop while a finger is down. A move therefore records both elapsed
// time and how many scheduled drops actually arrived before the selection.
function replay(date, moves, words = dictionary) {
  const error = 'This round could not be verified.';
  requireValid(Array.isArray(moves) && moves.length > 0 && moves.length <= 256, error);
  const game = C.create(date), puzzle = C.puzzle(date);
  for (const move of moves) {
    requireValid(!game.done && Array.isArray(move) && move.length >= 5 && move.length <= 27, error);
    const [ms, drops, ...path] = move;
    requireValid(Number.isInteger(ms) && ms >= game.elapsed && ms < C.LIMIT &&
      Number.isInteger(drops) && drops >= game.drops && drops * puzzle.interval <= ms, error);
    game.elapsed = drops * puzzle.interval;
    C.rain(game, puzzle);
    game.elapsed = ms;
    requireValid(C.play(game, puzzle, path, words).length > 0, error);
  }
  if (!game.done) {
    game.elapsed = C.LIMIT;
    C.finish(game);
  }
  return {score:game.score,letters:game.collected.length};
}

// A round played before slurs left the dictionary may have cleared one, by a
// swipe or a cascade. Those rounds only add up with the original words.
function verified({date, moves, score, letters}) {
  const matches = result => result.score === score && result.letters === letters;
  let result, failure;
  try { result = replay(date,moves); } catch (err) { failure = err; }
  if (result && matches(result)) return result;
  try {
    const before = replay(date,moves,original);
    if (matches(before)) return before;
  } catch { /* Report the problem with today's words. */ }
  if (failure) throw failure;
  requireValid(false, 'This score doesn’t match the puzzle replay.');
}

// Each date stays open until its last local midnight, on one shared board.
async function board(store, input, now) {
  requireValid(input && typeof input === 'object', 'Invalid request.');
  const {action, date, player, room = ''} = input;
  requireValid(liveDays(now).includes(date), 'A new Daily has started. Open today’s puzzle.', 409);
  requireValid(['read','compare','post','leave'].includes(action) && validToken(player) &&
    (room === '' || validToken(room)), 'Invalid board or player.');
  const scope = date + '/' + (room ? hash('friends/' + room) : 'daily');
  const id = hash(scope + '/' + player);
  const name = R.nickname(input.name);
  requireValid(action !== 'post' || name, 'Choose a nickname of up to 16 letters or numbers.');
  const candidate = action === 'compare' || action === 'post' ? verified(input) : null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const snapshot = await store.getWithMetadata(scope, {type:'json'});
    const entries = snapshot?.data || [];
    const index = entries.findIndex(row => row.id === id);
    if (action === 'read' || action === 'compare') return R.standings(entries,id,candidate);
    if (action === 'leave') {
      if (index < 0) return R.standings(entries,id);
      entries.splice(index,1);
    } else {
      const row = {id,name,...candidate};
      if (index < 0) entries.push(row);
      else {
        requireValid(!R.byScore(entries[index],row), 'You already posted today’s result.', 409);
        if (entries[index].name === name) return R.standings(entries,id);
        entries[index] = row;
      }
    }
    // A competing submission must never overwrite somebody else's score.
    const result = await store.setJSON(scope, entries,
      snapshot ? {onlyIfMatch:snapshot.etag} : {onlyIfNew:true});
    if (result.modified) return R.standings(entries,id);
    await new Promise(resolve => setTimeout(resolve, 15 * 2 ** attempt + Math.random() * 20));
  }
  requireValid(false, 'Lots of players are posting. Please try again.', 503);
}
module.exports = {board,replay,BoardError};
