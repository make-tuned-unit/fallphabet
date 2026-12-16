const Records = (() => {
  'use strict';
  const E = typeof module === 'undefined' ? Fallphabet : require('../engine.js');
  const byScore = (a,b) => b.letters - a.letters || b.score - a.score;

  function nickname(input) {
    if (typeof input !== 'string') return '';
    const name = input.normalize('NFC').trim().replace(/ +/g, ' ');
    return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._'’-]{0,15}$/u.test(name) ? name : '';
  }

  function stats(history, today) {
    const days = [...new Map(history.filter(r => r.date <= today).map(r => [r.date,r])).values()]
      .sort((a,b) => b.date.localeCompare(a.date));
    let run = 0, longest = 0, high = 0, complete = 0;
    for (const [i,day] of days.entries()) {
      run = i && Date.parse(days[i - 1].date) - Date.parse(day.date) === E.DAY_MS ? run + 1 : 1;
      longest = Math.max(longest, run);
      high = Math.max(high, day.score);
      if (day.letters === 26) complete++;
    }
    return { days, longest, high, complete, streak:E.streak(days,today), best:days.slice().sort(byScore)[0] };
  }

  // With a preview, include the player in the denominator exactly once.
  function standings(entries, id, preview = null) {
    const sorted = entries.slice().sort(byScore);
    const own = sorted.find(r => r.id === id);
    const candidate = own || preview;
    let position = null;
    if (candidate) {
      const rank = 1 + sorted.filter(r => byScore(r, candidate) < 0).length;
      const field = sorted.length + (own ? 0 : 1);
      position = { rank, field, posted:!!own, percent:Math.ceil(100 * rank / field) };
    }
    let rank = 0;
    const rows = [];
    for (const [i,r] of sorted.entries()) {
      if (i && i >= 25 && r.id !== id) continue;
      if (!i || byScore(sorted[i-1], r)) rank = i + 1;
      const me = r.id === id;
      rows.push({name:r.name,letters:r.letters,score:r.score,rank:me ? position.rank : rank,me});
    }
    return {total:sorted.length, position, rows};
  }
  return {byScore,nickname,stats,standings};
})();
if (typeof module !== 'undefined') module.exports = Records;
