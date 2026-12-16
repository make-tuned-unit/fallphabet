(() => {
  'use strict';
  const C = Cascade, E = Fallphabet;
  const $ = id => document.getElementById(id);
  const dictionary = new Set(WORD_LIST.split(/\s+/));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const params = new URLSearchParams(location.search);
  const practice = params.has('practice');
  const requested = params.get('puzzle');
  const today = E.dayKey();
  const date = /^\d{4}-\d\d-\d\d$/.test(requested) && requested >= '2025-07-10' && requested <= today &&
    Number.isFinite(Date.parse(requested)) && requested === E.dayKey(Date.parse(requested)) ? requested : today;
  const seed = practice ? 'practice-' + Math.random() : date;
  const puzzle = C.puzzle(seed);
  const key = 'fallphabet-cascade-v1-' + date;
  const heading = 'A–Z #' + E.dayNumber(date);
  const board = $('board'), pieces = $('pieces'), modal = $('modal');
  const art = id => '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, value) => { try { localStorage.setItem(k, JSON.stringify(value)); } catch { /* session only */ } };
  const game = !practice && read(key) || C.create(seed);
  const save = () => { if (!practice) write(key, game); };
  const cost = c => E.points[c] + (c === 'Q' ? 1 : 0);
  const text = c => c === 'Q' ? 'Qu' : c;
  const color = c => 'AEIOU'.includes(c) ? 'gold' : cost(c) === 1 ? 'mint' :
    cost(c) < 4 ? 'blue' : cost(c) < 6 ? 'lilac' : 'coral';
  const path = [];
  const nodes = [];
  let pointer = null, lastTick = 0, frame = 0, busy = false, suspended = false, feedback = 0;
  let sound = read('fallphabet-sound') !== false, audio;
  let focusIndex = 0;

  function soundIcon() {
    $('audio').innerHTML = art(sound ? 'sound' : 'muted');
    $('audio').setAttribute('aria-label', sound ? 'Mute sound' : 'Enable sound');
  }
  function chime(notes, length = .13) {
    if (!sound || !window.AudioContext) return;
    try {
      audio ||= new AudioContext();
      if (audio.state === 'suspended') audio.resume();
      notes.forEach((pitch,i) => {
        const oscillator = audio.createOscillator(), gain = audio.createGain();
        const start = audio.currentTime + i * .065;
        oscillator.frequency.value = pitch;
        gain.gain.setValueAtTime(.0001, start);
        gain.gain.exponentialRampToValueAtTime(.045, start + .009);
        gain.gain.exponentialRampToValueAtTime(.0001, start + length);
        oscillator.connect(gain).connect(audio.destination);
        oscillator.start(start);
        oscillator.stop(start + length);
      });
    } catch { /* Keep playing on silent devices. */ }
  }
  function animate(node, keys, duration, delay = 0) {
    if (!reduced.matches) node.animate(keys, { duration, delay, easing:'cubic-bezier(.2,.7,.26,1)', fill:'backwards' });
  }
  function alphabet(element, collected) {
    element.replaceChildren(...[...C.AZ].map(c => {
      const tile = document.createElement('span');
      tile.className = 'letter' + (collected.includes(c) ? ' caught' : '');
      tile.textContent = c;
      return tile;
    }));
  }
  function progress(collected, score, candidate = '') {
    for (const el of $('alphabet').children) {
      const caught = collected.includes(el.textContent);
      if (caught && !el.classList.contains('caught')) {
        animate(el, [{transform:'scale(.85)'},{transform:'scale(1.3)'},{transform:'none'}], 380);
      }
      el.classList.toggle('caught', caught);
      el.classList.toggle('preview', !caught && candidate.includes(el.textContent));
    }
    $('count').textContent = collected.length;
    if (String(score) !== $('points').textContent) {
      $('points').textContent = score;
      animate($('points'), [{transform:'scale(1.18)'},{transform:'none'}], 280);
    }
  }
  function clock() {
    const seconds = Math.ceil((C.LIMIT - game.elapsed) / 1000);
    const now = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    if (now !== $('clockface').textContent) {
      $('clockface').textContent = now;
      $('timer').classList.toggle('low', seconds <= 10);
      if (seconds <= 3 && seconds > 0) chime([320], .08);
      save();
    }
    $('queue').style.setProperty('--until', Math.max(0, 1 - game.elapsed / C.INTERVAL + game.drops));
  }
  function queue() {
    const current = game.drops % C.SIZE;
    for (let c = 0; c < C.SIZE; c++) {
      const el = $('queue').children[c];
      const letter = puzzle.rain[game.drops + (c - current + C.SIZE) % C.SIZE];
      el.innerHTML = !game.done && letter ? art('down') + text(letter) : '';
      el.classList.toggle('due', !game.done && c === current && !!letter);
    }
  }
  const line = indices => indices.map(i => (i % 5 * 100 + 50) + ',' + (Math.floor(i / 5) * 100 + 50)).join(' ');
  function paint(letters, collected, from = null, intro = false) {
    const step = board.offsetHeight / 5;
    for (let i = 0; i < 25; i++) {
      const node = nodes[i], c = letters[i];
      const delta = intro ? -(1 + Math.floor(i / 5)) : !from ? 0 :
        from[i] < 0 ? -1 - Math.floor(i / 5) : (from[i] - i) / 5;
      node.className = 'tile';
      node.classList.toggle('spent', collected.includes(c));
      node.classList.toggle('suggest', !game.started && puzzle.demo.includes(i));
      if (node.dataset.letter !== c) {
        node.style.setProperty('--face', 'var(--' + color(c) + ')');
        node.innerHTML = (c === 'Q' ? '<span class="qu">Qu</span>' : c) + '<small>' + cost(c) + '</small>';
        node.dataset.letter = c;
        node.setAttribute('aria-label', text(c) + ', ' + cost(c) + ' points, row ' + (Math.floor(i / 5) + 1) + ', column ' + (i % 5 + 1));
      }
      node.setAttribute('aria-pressed','false');
      if (delta) {
        node.getAnimations().forEach(a => a.cancel());
        animate(node, [
          { transform:'translateY(' + delta * step + 'px)', opacity: intro || from[i] < 0 ? 0 : 1 },
          { opacity:1, offset:.28 },
          { transform:'translateY(3%) scaleY(.96)', offset:.82 },
          { transform:'none' }
        ], intro ? 440 : 235, intro ? (i % 5) * 38 + (4 - Math.floor(i / 5)) * 36 : 0);
      }
    }
    $('guide').setAttribute('points', !game.started ? line(puzzle.demo) : '');
    if (intro) animate($('guide'), [{opacity:0}, {opacity:1}], 200, 410);
  }
  function status(html, tone = '') {
    clearTimeout(feedback);
    $('status').className = tone;
    $('status').innerHTML = html;
  }
  function prompt() {
    if (game.done) status(game.collected.length === 26 ? 'The whole alphabet!' : 'Time’s up');
    else if (!game.started) status(art('hand') + '<span>Swipe <b>' + puzzle.first + '</b> to start a cascade</span>');
    else status(game.collected.length >= 22 ? 'Still to catch &nbsp;<b>' +
      [...C.AZ].filter(c => !game.collected.includes(c)).join(' ') + '</b>' : 'Swipe 3 or more touching tiles');
  }
  function controls() {
    const valid = C.legal(game.board, path, dictionary);
    $('actions').classList.toggle('start', game.done || !game.started);
    $('play').innerHTML = game.done ? 'View results' : !game.started ? 'Start round ' + art('triangle') :
      valid ? 'Play +' + E.wordScore(C.spell(game.board, path)) : 'Play word';
    $('play').disabled = busy || (game.started && !game.done && !valid);
    $('play').classList.toggle('valid', valid);
    $('undo').disabled = busy || !path.length;
    $('pause').disabled = busy;
  }
  function selection() {
    const word = C.spell(game.board, path);
    const valid = C.legal(game.board, path, dictionary);
    nodes.forEach((n, i) => {
      n.classList.toggle('picked', path.includes(i));
      n.setAttribute('aria-pressed', path.includes(i));
    });
    $('path').setAttribute('points', line(path));
    progress(game.collected, game.score, word);
    if (word) status('<b>' + word + '</b>' + (valid ? '<span class="points">+' + E.wordScore(word) + '</span>' :
      !pointer && path.length < 3 ? ' · Tap a touching tile' : ''));
    else prompt();
    controls();
  }

  function start() {
    if (game.started || game.done) return;
    game.started = true;
    $('guide').setAttribute('points', '');
    nodes.forEach(n => n.classList.remove('suggest'));
    selection();
    save();
    resume();
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  function expire() {
    stop();
    pointer = null;
    path.length = 0;
    C.finish(game);
    save();
    queue();
    selection();
    chime([440, 392, 330], .25);
    results();
  }
  function advance(now) {
    if (!frame) return !game.done;
    game.elapsed = Math.min(C.LIMIT, game.elapsed + Math.max(0, now - lastTick));
    lastTick = Math.max(lastTick, now);
    clock();
    if (game.elapsed < C.LIMIT) return true;
    expire();
    return false;
  }
  function tick(now) {
    if (!advance(now)) return;
    if (!pointer && !path.length) {
      const fall = C.rain(game, puzzle);
      if (fall) {
        paint(fall.board, game.collected, fall.from);
        queue();
        save();
      }
    }
    frame = requestAnimationFrame(tick);
  }
  function resume() {
    if (frame || !game.started || suspended || busy || game.done || modal.open) return;
    lastTick = performance.now();
    frame = requestAnimationFrame(tick);
  }

  async function play() {
    if (busy || game.done || modal.open || !advance(performance.now())) return;
    const frames = C.play(game, puzzle, path, dictionary);
    if (!frames.length) {
      path.length = 0;
      selection();
      status('Try another path', 'bad');
      chime([240,190]);
      feedback = setTimeout(prompt, 900);
      return;
    }
    // Players never lose thinking time to automatic clears or animations.
    stop();
    busy = true;
    path.length = 0;
    save();
    controls();
    for (const step of frames) {
      const auto = step.multiplier > 1;
      const label = step.words.join(' + ');
      $('path').setAttribute('points', '');
      status('<b>' + label + '</b><span class="points' + (auto ? ' chain' : '') + '">' +
        (auto ? step.multiplier + '× &nbsp;' : '') + '+' + step.points + '</span>');
      progress(step.collected, step.score);
      chime(auto ? [523,659,784,1046].map(f => f * (1 + (step.multiplier - 2) * .1)) : [392,523,659]);
      for (const route of step.paths) {
        route.forEach((i,j) => {
          nodes[i].classList.add('burst');
          animate(nodes[i], [{transform:'scale(1)'},{transform:'scale(1.09)'},{transform:'scale(.84)'}], 155, j * 14);
        });
      }
      await wait(reduced.matches ? 60 : auto ? 350 : 190);
      paint(step.board, step.collected, step.from);
      await wait(reduced.matches ? 55 : 246);
    }
    busy = false;
    progress(game.collected, game.score);
    controls();
    if (game.done) {
      queue();
      chime([523,659,784,1046], .26);
      results();
    } else if (suspended || document.hidden) pause();
    else {
      feedback = setTimeout(prompt, 900);
      resume();
    }
  }

  function choose(i, dragging) {
    const tail = path[path.length - 1];
    if (tail === i) {
      if (!dragging) { path.pop(); selection(); }
      return;
    }
    if (path.length > 1 && path[path.length - 2] === i) path.pop();
    else {
      if (path.length && (!E.adjacent(tail, i) || path.includes(i))) {
        if (dragging) return;
        path.length = 0;
      }
      path.push(i);
      chime([330 * Math.pow(2, Math.min(12, path.length - 1) / 12)], .085);
    }
    selection();
  }
  function focusCell(i, moveFocus = false) {
    nodes[focusIndex].tabIndex = -1;
    nodes[i].tabIndex = 0;
    focusIndex = i;
    if (moveFocus) nodes[i].focus({preventScroll:true});
  }
  function beginInput() {
    if (game.done || busy || modal.open || suspended || !advance(performance.now())) return false;
    start();
    nodes.forEach(n => n.getAnimations().forEach(a => a.finish()));
    return true;
  }
  board.addEventListener('pointerdown', event => {
    const tile = event.target.closest('.tile');
    if (!tile || !event.isPrimary || event.button !== 0 || !beginInput()) return;
    event.preventDefault();
    const i = Number(tile.dataset.index);
    focusCell(i);
    board.setPointerCapture(event.pointerId);
    pointer = {id:event.pointerId, x:event.clientX, y:event.clientY, last:i, moved:false, box:board.getBoundingClientRect()};
    choose(i, false);
  });
  function trace(event) {
    if (!pointer || pointer.id !== event.pointerId) return;
    const {box,x,y} = pointer;
    const dx = event.clientX - x, dy = event.clientY - y;
    // A tap on a tile in flight may finish over its former neighbour.
    // Only trace a line after the player actually moves a finger.
    if (!pointer.moved && Math.hypot(dx,dy) < 8) return;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx,dy) / (box.width / 20)));
    for (let s = 1; s <= steps; s++) {
      const u = (x + dx * s / steps - box.left) * 5 / box.width;
      const v = (y + dy * s / steps - box.top) * 5 / box.height;
      if (u < 0 || v < 0 || u >= 5 || v >= 5) continue;
      const c = Math.floor(u), r = Math.floor(v), i = r * 5 + c;
      if (pointer.last === i || Math.hypot(u - c - .5, v - r - .5) > .43) continue;
      pointer.moved = true;
      pointer.last = i;
      choose(i, true);
    }
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  }
  board.addEventListener('pointermove', trace);
  board.addEventListener('pointerup', event => {
    if (!pointer || pointer.id !== event.pointerId) return;
    trace(event);
    const swipe = pointer.moved;
    pointer = null;
    if (swipe && path.length >= 3) play();
    else selection();
  });
  board.addEventListener('lostpointercapture', () => { pointer = null; });
  board.addEventListener('click', event => {
    const tile = event.target.closest('.tile');
    if (event.detail === 0 && tile && beginInput()) choose(Number(tile.dataset.index), false);
  });
  board.addEventListener('keydown', event => {
    const n = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-5,ArrowDown:5}[event.key];
    if (n) {
      event.preventDefault();
      const i = focusIndex + n;
      if (nodes[i] && E.adjacent(focusIndex, i)) focusCell(i, true);
    } else if (event.key === 'Enter' && path.length >= 3) {
      event.preventDefault();
      play();
    }
  });
  document.addEventListener('keydown', event => {
    if (busy || modal.open || game.done) return;
    if (event.key === 'Backspace') { event.preventDefault(); $('undo').click(); }
    if (event.key === 'Escape' && game.started) pause();
  });
  $('undo').onclick = () => { path.pop(); selection(); };
  $('play').onclick = () => game.done ? results() : game.started ? play() : start();

  function open(title, html) {
    pointer = null;
    stop();
    save();
    $('modal-title').textContent = title;
    $('contents').innerHTML = html;
    if (!modal.open) modal.showModal();
    $('modal-title').focus({preventScroll:true});
    modal.scrollTop = 0;
  }
  function pause() {
    if (busy) { suspended = true; return; }
    if (game.done || !game.started || modal.open || !advance(performance.now())) return;
    suspended = true;
    open('Paused', '<p>' + game.collected.length + ' of 26 letters · ' + game.score +
      ' points</p><button class="btn primary" data-close>Resume</button>');
  }
  function help() {
    if (busy || (!game.done && !advance(performance.now()))) return;
    open('Catch the alphabet', '<div class="guide"><p>Use all 26 letters in <b>90 seconds</b>. Everyone gets the same Daily board and falling letters.</p>' +
      '<p><b>Swipe through 3 or more tiles</b> that touch, even diagonally. Lift to play. Trace back one step to undo. You can also tap tiles and press Play word.</p>' +
      '<p><b>Watch the rain.</b> A new letter pushes a column down every 1.2 seconds. The board holds still while you choose. The clock keeps ticking.</p>' +
      '<p><b>Set off a cascade.</b> Tiles above your word fall. A new word across clears automatically for double points. Consecutive clears go up to 5×.</p>' +
      '<p><b>Light up A–Z.</b> White tiles are letters you’ve used. You can use them again. Qu counts for both letters.</p>' +
      '<p>Tile values add up. Four letters earn 3 extra points, five earn 8, then 3 more per letter. Finish A–Z for a point per full second left.</p>' +
      '<p class="note">Keyboard players can move with the arrows, select with Space, undo with Backspace and play with Enter.</p></div>' +
      '<button class="btn primary" data-close>Got it</button><div class="links"><a href="../">Original Fallphabet</a></div>');
  }
  const challenge = !practice && /^\d{1,2}$/.test(params.get('letters')) && /^\d{1,6}$/.test(params.get('beat'))
    ? { letters: Math.min(26, Number(params.get('letters'))), score:Number(params.get('beat')) } : null;
  function results() {
    let title = game.collected.length === 26 ? 'All 26!' : game.collected.length >= 23 ? 'So close!' : 'Time’s up';
    const missing = [...C.AZ].filter(c => !game.collected.includes(c));
    let note = game.bonus ? '+' + game.bonus + ' for time left' : missing.length ? 'Missing ' + missing.join(' ') : 'Alphabet complete';
    if (challenge) {
      const lead = game.collected.length - challenge.letters || game.score - challenge.score;
      title = lead > 0 ? 'You won!' : lead < 0 ? 'Challenge complete' : 'A perfect tie';
      note = 'Friend · ' + challenge.letters + '/26 · ' + challenge.score + ' pts';
    }
    const info = [['Points',game.score],['Words',game.words],['Best chain',game.chain + '×']];
    const button = practice ? '<a class="btn primary" href="?practice=1">Play again</a>' :
      '<button class="btn primary" id="share">' + art('share-icon') + (challenge ? 'Share back' : 'Share score') + '</button>';
    open(title, '<div class="note">' + (practice ? 'Practice · Unranked' : heading) + '</div>' +
      '<div class="result-count">' + game.collected.length + '<span>/26</span></div>' +
      '<div class="result-az" id="result"></div><p class="note">' + note + '</p><div class="totals">' +
      info.map(([name, value]) => '<div><b>' + value + '</b>' + name + '</div>').join('') +
      '</div>' + button + '<div id="feedback" role="status"></div><div class="links">' +
      (practice || date !== E.dayKey() ? '<a href="./">Today’s Daily</a>' : '') +
      (!practice ? '<a href="?practice=1">Practice round</a>' : '') + '<a href="../">Original game</a></div>');
    alphabet($('result'), game.collected);
    if (!practice) $('share').onclick = share;
  }
  async function share() {
    const url = new URL(location.protocol === 'file:' ? 'https://fallphabet.com/cascade/' : location.href);
    url.search = new URLSearchParams({puzzle:date,letters:game.collected.length,beat:game.score});
    url.hash = '';
    const message = C.share(game, heading, url.href);
    if (navigator.share) {
      try { await navigator.share({title:'Fallphabet',text:message}); return; }
      catch (err) { if (err.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(message);
      $('feedback').textContent = 'Challenge copied!';
    } catch {
      const box = document.createElement('textarea');
      box.readOnly = true;
      box.value = message;
      $('feedback').replaceChildren(box);
      box.select();
    }
  }
  $('pause').onclick = pause;
  $('help').onclick = help;
  $('audio').onclick = () => { sound = !sound; write('fallphabet-sound',sound); soundIcon(); chime([392,523]); };
  $('dismiss').onclick = () => modal.close();
  modal.addEventListener('click', e => { if (e.target.closest('[data-close]')) modal.close(); });
  modal.addEventListener('close', () => { suspended = false; resume(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('pagehide', () => { if (!game.done) pause(); save(); });

  $('title').textContent = practice ? 'Practice' : date === today ? 'Daily A–Z' : 'Past A–Z';
  $('date').textContent = practice ? 'Unranked' : challenge ? 'Beat ' + challenge.letters + '/26 · ' + challenge.score + ' pts' :
    new Date(date).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'}) + ' · #' + E.dayNumber(date);
  $(practice ? 'practice' : 'daily').setAttribute('aria-current','page');
  soundIcon();
  alphabet($('alphabet'), game.collected);
  for (let i = 0; i < 5; i++) $('queue').append(document.createElement('span'));
  for (let i = 0; i < 25; i++) {
    const tile = document.createElement('button');
    tile.dataset.index = i;
    if (puzzle.demo.includes(i)) tile.dataset.order = puzzle.demo.indexOf(i) + 1;
    tile.style.setProperty('--x', i % 5);
    tile.style.setProperty('--y', Math.floor(i / 5));
    tile.tabIndex = i === 0 ? 0 : -1;
    pieces.append(tile);
    nodes.push(tile);
  }
  queue();
  paint(game.board, game.collected, null, !game.started);
  clock();
  selection();
  if (game.done) results();
  else if (game.started) pause();
})();
