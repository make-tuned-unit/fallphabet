'use strict';
// Share a nickname and a verified Daily result only after the player joins.
function createLeaderboard({game, date, live, read, write, open, results, art}) {
  const $ = id => document.getElementById(id);
  const E = Fallphabet, R = Records;
  const token = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2,'0')).join('');
  const profileKey = 'fallphabet-az-player-v1', historyKey = 'fallphabet-az-stats-v1';
  const profile = read(profileKey) || {player:token()};
  // A round that runs past midnight still belongs to the day it started.
  const today = () => live ? date : E.localDay();
  const complete = () => live && game.done;
  const eligible = () => complete() && game.moves?.length > 0;
  const saved = () => read(historyKey) || [];
  const esc = value => String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  let invitation = '', tab = '', seq = 0, latest = null, timer;
  const pending = new Map();
  const roomFor = mode => mode === 'friends' ? invitation || profile.room : '';
  const title = {daily:'Daily',friends:'Friends',stats:'My stats'};
  const top = pos => pos && pos.field > 1 && pos.percent < 100 ? 'Top ' + pos.percent + '%' : '';
  const positionLabel = pos => '#' + pos.rank + ' of ' + pos.field + (top(pos) ? ' · ' + top(pos) : '');
  write(profileKey,profile);

  function record() {
    if (!complete()) return;
    const history = saved().filter(day => day.date !== date);
    history.push({date, letters:game.collected.length, score:game.score, words:game.words, chain:game.chain});
    write(historyKey,history);
  }

  async function request(mode,action,name) {
    const room = roomFor(mode);
    if (mode === 'friends' && !room) throw new Error('Open a friends link or create a board.');
    const body = {action,player:profile.player,room,date:today()};
    if (action === 'post' || action === 'compare') {
      if (!eligible()) throw new Error('Finish today’s Daily to rank.');
      Object.assign(body,{moves:game.moves,letters:game.collected.length,score:game.score,name});
    }
    const key = JSON.stringify(body);
    if (pending.has(key)) return pending.get(key);
    const work = (async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(),10000);
      try {
        const response = await fetch('/.netlify/functions/standings', {
          method:'POST', headers:{'Content-Type':'application/json'},signal:controller.signal,
          body:key, cache:'no-store',referrerPolicy:'no-referrer'
        });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.rows)) throw new Error(data.error || 'Scores are unavailable.');
        return data;
      } catch (err) {
        if (err instanceof SyntaxError || err instanceof TypeError || err.name === 'AbortError')
          throw new Error('Can’t reach the leaderboard. Your result stays on this device.');
        throw err;
      } finally { clearTimeout(timeout); }
    })();
    pending.set(key,work);
    try { return await work; } finally { pending.delete(key); }
  }

  function load(mode) {
    const name = mode === 'daily' ? profile.dailyName : profile.friendName;
    return request(mode, !eligible() || invitation && mode === 'friends' ? 'read' : name ? 'post' : 'compare',name);
  }

  function resultSummary() {
    record();
    if (!complete()) return;
    const link = $('view-rank');
    if (!link) return;
    link.onclick = () => show('daily');
    const caption = link.querySelector('span');
    if (!eligible()) return;
    if (profile.room && profile.friendName) load('friends').catch(() => {});
    caption.textContent = 'Checking your rank…';
    load('daily').then(data => {
      latest = data.position;
      caption.textContent = latest.posted ? positionLabel(latest) :
        data.total ? 'Would rank ' + positionLabel(latest) : 'Be first on the leaderboard';
    }).catch(() => { caption.textContent = 'Leaderboard · retry'; });
  }

  function personal() {
    const stats = R.stats(saved(),today());
    const cells = [
      ['Played',stats.days.length],['Day streak',stats.streak],['Best streak',stats.longest],
      ['All 26',stats.complete],['Best points',stats.high],['Most letters',stats.best?.letters || 0]
    ];
    const grid = '<div class="stat-grid">' + cells.map(([label,value]) =>
      '<div><b>' + value + '</b>' + label + '</div>').join('') + '</div>';
    const timeline = stats.days.slice(0,7).map(day =>
      '<li><span>#' + E.dayNumber(day.date) + '</span><span>' +
      new Date(day.date).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'}) +
      '</span><b>' + day.letters + '/26</b><b>' + day.score + '</b></li>').join('');
    return grid + (timeline ? '<h3>Recent Dailies</h3><div class="board-head"><span>No.</span><span>Date</span><span>A–Z</span><span>Pts</span></div><ol class="places">' + timeline + '</ol>' :
      '<p class="board-empty">Finish a Daily to start your streak.</p>') +
      '<p class="board-note">Completed Dailies on this browser. Practice and past puzzles don’t count.</p>';
  }

  function form(mode,label) {
    const name = mode === 'daily' ? profile.dailyName : profile.friendName;
    const fallback = profile.friendName || profile.dailyName || '';
    return '<form class="board-form"><label for="board-name">Nickname</label><div>' +
      '<input id="board-name" required maxlength="16" autocomplete="off" placeholder="Choose a name" value="' + esc(name || fallback) + '">' +
      '<button class="primary" type="submit">' + label + '</button></div></form>';
  }

  function introduction() {
    return '<div class="friends-intro"><div class="group-art" aria-hidden="true"><b>A</b><b>B</b><b>C</b></div><h3>' +
      (invitation ? 'You’re invited!' : 'Play with friends') +
      '</h3><p>' + (invitation ? 'Join this friends board to see who catches the most letters.' :
      'Create a private leaderboard and send one link to your group. Play the same Daily each day.') + '</p></div>' +
      form('friends',invitation ? 'Join board' : 'Create board') +
      '<p class="board-note">Anyone with the link can join. Your nickname and finished Daily scores will appear here automatically until you leave.</p>' +
      (invitation && profile.room ? '<p class="board-note">Joining switches your active group. Keep your old link to return.</p>' : '');
  }

  function list(data) {
    const own = data.position;
    const rows = data.rows.map(r =>
      '<li' + (r.me ? ' class="mine"' : '') + '><span>' + r.rank + '</span><strong>' + esc(r.name) +
      (r.me ? ' <small>You</small>' : '') + '</strong><b>' + r.letters + '/26</b><b>' + r.score + '</b></li>').join('');
    const banner = own && (own.posted || data.total) ?
      '<div class="my-place">' + art('trophy') + '<span>' + (own.posted ? 'Your rank' : 'You’d rank') +
      '</span><b>' + positionLabel(own) + '</b></div>' : '';
    const table = rows ? '<div class="board-head"><span>#</span><span>Player</span><span>A–Z</span><span>Pts</span></div>' +
      '<ol class="places">' + rows + '</ol>' : '<p class="board-empty">' +
        (tab === 'friends' ? 'No scores yet. Invite friends to play today’s Daily.' :
        eligible() ? 'You can post today’s first score.' : 'Today’s board is open. Finish the Daily to post a score.') + '</p>';
    const name = tab === 'daily' ? profile.dailyName : profile.friendName;
    const invite = tab === 'friends' ? '<button class="btn primary" data-board="invite">' + art('share-icon') + 'Invite friends</button><div id="invite-status" role="status"></div>' : '';
    let action = '';
    if (!name) {
      action = form('daily', eligible() ? 'Post score' : 'Join Daily') +
        '<p class="board-note">Your nickname and completed Daily scores from this browser will post publicly until you leave.</p>';
    } else {
      action = '<div class="membership"><span>Playing as <b>' + esc(name) + '</b></span><button data-board="leave">Leave board</button></div>';
    }
    const info = complete() && !eligible() ? '<p class="board-note">' + (game.score ?
      'This round predates score verification. Your next Daily can rank.' : 'Score a word to enter the rankings.') + '</p>' : '';
    return banner + invite + info + action + table +
      '<p class="board-note">Most letters wins, then points including the time bonus. Equal scores share a rank.' +
      (data.total > 25 ? ' Showing the top 25 and your rank.' : '') + '</p>';
  }

  function stamp(total) {
    const delta = Math.max(0, Math.ceil((E.dayEnd(today()) - Date.now()) / 60000));
    return '<div class="board-stamp"><span>#' + E.dayNumber(today()) + ' · ' + total + (total === 1 ? ' player' : ' players') +
      '</span><button data-board="refresh" aria-label="Refresh rankings">Resets in ' +
      Math.floor(delta/60) + 'h ' + delta%60 + 'm ' + art('again') + '</button></div>';
  }

  function refreshLater() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!$('modal').open || !$('board-pane') || !$('board-pane').querySelector('.board-stamp')) return;
      const input = $('board-name');
      if (document.hidden || input && (document.activeElement === input || input.value !== input.defaultValue) ||
          $('invite-status')?.textContent || $('leave-confirm')) {
        refreshLater();
      } else switchTo(tab,true);
    },45000);
  }

  function render(data) {
    if (tab === 'daily') latest = data.position;
    const scroll = $('board-pane').querySelector('.places')?.scrollTop || 0;
    $('board-pane').innerHTML = stamp(data.total) + list(data);
    const listBox = $('board-pane').querySelector('.places');
    if (listBox) listBox.scrollTop = scroll;
    refreshLater();
  }

  async function switchTo(mode,quiet = false) {
    clearTimeout(timer);
    const id = ++seq;
    tab = mode;
    const pane = $('board-pane');
    for (const button of document.querySelectorAll('[data-tab]'))
      button.setAttribute('aria-pressed',button.dataset.tab === tab);
    $('board-message').textContent = '';
    if (!quiet) $('modal').scrollTop = 0;
    if (tab === 'stats') { pane.innerHTML = personal(); return; }
    if (tab === 'friends' && (invitation || !profile.room)) { pane.innerHTML = introduction(); return; }
    if (!quiet) pane.innerHTML = '<p class="board-empty">Loading today’s scores…</p>';
    try {
      const data = await load(mode);
      if (seq === id && pane.isConnected) {
        const input = $('board-name');
        if (quiet && input && (document.activeElement === input || input.value !== input.defaultValue)) refreshLater();
        else render(data);
      }
    } catch (err) {
      if (seq !== id || !pane.isConnected) return;
      if (!quiet) pane.innerHTML = '<button class="btn" data-board="refresh">Retry</button>';
      else refreshLater();
      $('board-message').textContent = err.message;
    }
  }

  async function join(e) {
    e.preventDefault();
    const name = R.nickname($('board-name').value);
    const message = $('board-message');
    if (!name) { message.textContent = 'Start with a letter or number. Use up to 16 characters.'; return; }
    const button = e.target.querySelector('button');
    const mode = tab, room = roomFor(tab) || token();
    button.disabled = true;
    const id = ++seq;
    clearTimeout(timer);
    try {
      if (mode === 'friends') invitation = room;
      const data = await request(mode,eligible() ? 'post' : 'read',name);
      if (mode === 'daily') profile.dailyName = name;
      else { profile.room = room; profile.friendName = name; invitation = ''; }
      write(profileKey,profile);
      if (id === seq && message.isConnected) render(data);
    } catch (err) {
      message.textContent = err.message;
      button.disabled = false;
    }
  }

  async function leave() {
    const mode = tab, id = ++seq;
    const message = $('board-message');
    try {
      await request(mode,'leave');
      if (mode === 'daily') { delete profile.dailyName; latest = null; }
      else { delete profile.room; delete profile.friendName; }
      write(profileKey,profile);
      if (seq === id && message.isConnected) switchTo(mode);
    } catch (err) { message.textContent = err.message; }
  }

  async function invite() {
    const url = new URL('./',location.href);
    url.hash = 'friends=' + profile.room;
    const feedback = $('invite-status');
    if (navigator.share) {
      try { await navigator.share({title:'Fallphabet',text:'Join my Fallphabet friends board',url:url.href}); return; }
      catch (err) { if (err.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url.href); feedback.textContent = 'Private link copied'; }
    catch {
      const input = document.createElement('input');
      input.readOnly = true;
      input.value = url.href;
      feedback.replaceChildren(input);
      input.select();
    }
  }

  function show(mode = 'daily') {
    open('Leaderboard','<div id="standings"><div class="board-tabs">' +
      Object.entries(title).map(([key,name]) => '<button data-tab="' + key + '">' + name + '</button>').join('') +
      '</div><div id="board-message" role="status"></div><div id="board-pane"></div>' +
      (complete() ? '<button class="board-back" data-board="back">Back to results</button>' :
        !live ? '<a class="board-back" href="./">Play today’s Daily</a>' : '') + '</div>');
    $('standings').onsubmit = join;
    $('standings').onclick = e => {
      const button = e.target.closest('button');
      if (!button) return;
      if (button.dataset.tab) switchTo(button.dataset.tab);
      switch (button.dataset.board) {
        case 'refresh': switchTo(tab); break;
        case 'invite': invite(); break;
        case 'back': results(); break;
        case 'leave':
          clearTimeout(timer);
          button.parentElement.innerHTML = '<span id="leave-confirm">Remove today’s score and stop posting?</span>' +
            '<button data-board="cancel">Stay</button><button data-board="confirm">Leave</button>';
          break;
        case 'cancel': switchTo(tab); break;
        case 'confirm': leave(); break;
      }
    };
    switchTo(mode);
  }

  function readInvite() {
    const match = /^#friends=([a-f0-9]{32})$/.exec(location.hash);
    if (!match) return false;
    invitation = match[1] === profile.room ? '' : match[1];
    history.replaceState(null,'',location.pathname + location.search);
    return true;
  }
  $('modal').addEventListener('close', () => { clearTimeout(timer); seq++; });
  return {show, readInvite, resultSummary, shareRank:() => latest?.posted && complete() ?
    'Daily ' + positionLabel(latest) : ''};
}
