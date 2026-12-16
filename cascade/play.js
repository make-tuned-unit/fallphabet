(() => {
  'use strict';
  const C = Cascade, E = Fallphabet;
  const $ = id => document.getElementById(id);
  const dictionary = new Set(WORD_LIST.split(/\s+/)), approved = new Set(HINT_WORDS);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const params = new URLSearchParams(location.search);
  const practice = params.has('practice');
  const requested = params.get('puzzle');
  const today = E.localDay();
  // A friend east of here may share a puzzle that's already live for them.
  const date = /^\d{4}-\d\d-\d\d$/.test(requested) && requested >= '2025-07-10' && requested <= E.liveDays().at(-1) &&
    Number.isFinite(Date.parse(requested)) && requested === E.dayKey(Date.parse(requested)) ? requested : today;
  const live = !practice && date === today;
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
  if (!game.started) game.moves = [];
  const save = () => {
    if (!practice) write(key, { ...game, selection: game.done || busy ? [] : pointer?.before || path });
  };
  const cost = C.tileValue;
  const text = c => c === 'Q' ? 'Qu' : c;
  const color = C.tileColor;
  const colors = [
    ['gold','Vowel','Gold vowels, 1 point'], ['mint','1 pt','Green, 1 point'],
    ['blue','2–3','Blue, 2 or 3 points'], ['lilac','4–5','Purple, 4 or 5 points'],
    ['coral','8+','Coral, 8 or more points'], ['paper','Caught','White, already caught']
  ];
  const legend = '<span class="legend">' + colors.map(([face,label,description]) =>
    '<span style="--chip:var(--' + face + ')" role="img" aria-label="' + description + '" title="' + description + '">' + label + '</span>'
  ).join('') + '</span>';
  const chainTip = 'New words across clear automatically for <strong>2× to 5×.</strong>';
  const path = game.done ? [] : game.selection || [];
  const nodes = [];
  const main = document.querySelector('main');
  let pointer = null, lastTick = 0, frame = 0, busy = false, suspended = false, feedback = 0;
  let sound = read('fallphabet-sound') !== false, audio;
  // Flash a cascade after a quiet spell. Like a swipe, it holds the rain.
  // Taps on the hint button are limited so every ranked round gets the same help.
  const HINT_GAP = 15000, HINT_TIME = 3600, HINT_TAPS = 3;
  let hint = null, lastChain = game.elapsed;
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
    const lastFew = collected.length >= 21 && collected.length < 26;
    main.classList.toggle('last-few', lastFew);
    for (const el of $('alphabet').children) {
      const caught = collected.includes(el.textContent);
      if (caught && !el.classList.contains('caught')) {
        animate(el, [{transform:'scale(.85)'},{transform:'scale(1.3)'},{transform:'none'}], 380);
      }
      el.classList.toggle('caught', caught);
      el.classList.toggle('preview', !caught && candidate.includes(el.textContent));
      el.classList.toggle('wanted', !caught && lastFew);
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
      $('timer').style.setProperty('--remaining', seconds / (C.LIMIT / 1000));
      if (seconds <= 3 && seconds > 0) chime([320], .08);
      save();
    }
    if (!pointer && !path.length && !hint && !reduced.matches) {
      const left = Math.max(0, 1 - game.elapsed / puzzle.interval + game.drops).toFixed(2);
      const bar = $('queue').style;
      if (bar.getPropertyValue('--until') !== left) bar.setProperty('--until', left);
    }
  }
  function queue() {
    const current = game.drops % C.SIZE;
    for (let c = 0; c < C.SIZE; c++) {
      const el = $('queue').children[c];
      const letter = puzzle.rain[game.drops + (c - current + C.SIZE) % C.SIZE];
      el.innerHTML = !game.done && letter ? art('down') + text(letter) : '';
      el.classList.toggle('due', !game.done && c === current && !!letter);
      el.classList.toggle('needed', !!letter && !game.collected.includes(letter));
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
      const caught = collected.includes(c);
      node.classList.toggle('spent', caught);
      node.classList.toggle('suggest', !game.started && puzzle.demo.includes(i));
      if (node.dataset.letter !== c) {
        node.style.setProperty('--face', 'var(--' + color(c) + ')');
        node.innerHTML = (c === 'Q' ? '<span class="qu">Qu</span>' : c) + '<small>' + cost(c) + '</small>';
        node.dataset.letter = c;
      }
      node.setAttribute('aria-label', text(c) + ', ' + cost(c) + (cost(c) === 1 ? ' point' : ' points') +
        (caught ? ', caught' : ', new') + ', row ' + (Math.floor(i / 5) + 1) + ', column ' + (i % 5 + 1));
      node.setAttribute('aria-pressed','false');
      if (delta) {
        node.getAnimations().forEach(a => a.cancel());
        animate(node, [
          { transform:'translateY(' + delta * step + 'px)', opacity: intro || from[i] < 0 ? 0 : 1 },
          { opacity:1, offset:.28 },
          { transform:'translateY(3%) scaleY(.96)', offset:.82 },
          { transform:'none' }
        ], intro ? 440 : 300, intro ? (i % 5) * 38 + (4 - Math.floor(i / 5)) * 36 : 0);
      }
    }
    $('guide').setAttribute('points', !game.started ? line(puzzle.demo) : '');
    if (intro) animate($('guide'), [{opacity:0}, {opacity:1}], 200, 410);
  }
  function status(html, tone = '', readout = '') {
    clearTimeout(feedback);
    feedback = 0;
    $('status').className = tone;
    $('status').innerHTML = html;
    $('queue').hidden = !!readout;
    $('word').hidden = !readout;
    $('word').innerHTML = readout;
    $('word').classList.toggle('long', $('word').textContent.length > 13);
    main.classList.toggle('show-prompt', game.done || tone === 'bad');
    main.classList.toggle('hinting', !!hint && !path.length);
  }
  function prompt() {
    if (game.done) status(game.collected.length === 26 ? 'The whole alphabet!' : 'Time’s up');
    else if (!game.started) status('', '', art('hand') + '<span>Swipe <b>' + puzzle.first +
      '</b> to line up <b>' + puzzle.second + '</b></span><span class="points chain">2×</span>');
    else if (hint && !hint.across) status('<span>' + (hint.fresh ? 'Catches <b>' + hint.fresh + ' new letter' + (hint.fresh === 1 ? '' : 's') + '</b>' :
      'No cascade right now, but this one scores') + '</span>', 'valid',
      art('bulb') + '<span>Swipe <b>' + hint.word + '</b></span><span class="points">+' + hint.total + '</span>');
    else if (hint) status('<span><b>' + hint.word + '</b> alone is +' + hint.alone + '. The cascade makes it <b>+' + hint.total + '</b></span>', 'valid',
      art('bulb') + '<span>Swipe <b>' + hint.word + '</b> to line up <b>' + hint.across + '</b></span><span class="points chain">+' + hint.total + '</span>');
    else if (game.collected.length >= 21) {
      const missing = [...C.AZ].filter(c => !game.collected.includes(c));
      status('Still to catch <span class="missing">' + missing.map(c =>
        '<b class="' + (game.board.includes(c) || c === 'U' && game.board.includes('Q') ? 'available' : '') + '">' + c + '</b>'
      ).join('') + '</span>');
    } else if (game.collected.length) {
      status('<button class="color-hint" aria-haspopup="dialog"><i></i>New <i></i>Caught · still playable ' + art('question') + '</button>');
    } else status('Swipe 3 or more touching tiles');
  }
  function offerHint() {
    if (feedback || game.elapsed - lastChain < HINT_GAP || game.elapsed > C.LIMIT - 2 * HINT_TIME) return;
    const found = C.hint(game, puzzle, dictionary, approved);
    if (found) showHint(found);
  }
  function askHint() {
    if (pointer || busy || !game.started || game.done || modal.open || suspended || !advance(performance.now())) return;
    if (!hint && game.hints >= HINT_TAPS) return;
    // Tapping again while a hint is up replays it for free.
    const found = hint || C.tip(game, puzzle, dictionary, approved);
    path.length = 0;
    if (!found) {
      selection();
      status('No hint for these letters. Try again after the next tile', 'bad');
      feedback = setTimeout(prompt, 1800);
      return;
    }
    if (!hint) game.hints = (game.hints || 0) + 1;
    showHint(found);
    selection();
    save();
  }
  function showHint(found) {
    hint = found;
    lastChain = hint.until = game.elapsed + HINT_TIME;
    hint.path.forEach((i, order) => {
      nodes[i].dataset.order = order + 1;
      nodes[i].classList.add('suggest');
      animate(nodes[i], [{transform:'none'},{transform:'scale(1.12)'},{transform:'none'},{transform:'scale(1.12)'},{transform:'none'}], 1100, order * 110);
    });
    hint.sources.forEach(i => nodes[i].classList.add('will-drop'));
    hint.joins.forEach(i => nodes[i].classList.add('joins'));
    $('guide').setAttribute('points', line(hint.path));
    chime([659,880], .1);
    prompt();
    controls();
  }
  function endHint() {
    if (!hint) return;
    hint = null;
    nodes.forEach(n => n.classList.remove('suggest','will-drop','joins'));
    $('guide').setAttribute('points', '');
    controls();
  }
  function controls() {
    const valid = C.legal(game.board, path, dictionary);
    main.classList.toggle('ready', !game.started);
    $('key').hidden = game.started;
    $('actions').classList.toggle('start', game.done || !game.started);
    $('play').innerHTML = game.done ? 'View results' : !game.started ? 'Catch all 26 in 90s ' + art('triangle') :
      valid ? 'Play +' + E.wordScore(C.spell(game.board, path)) : 'Play word';
    $('play').disabled = busy || (game.started && !game.done && !valid);
    $('play').classList.toggle('valid', valid);
    $('undo').disabled = busy || !path.length;
    $('pause').disabled = busy;
    const left = Math.max(0, HINT_TAPS - (game.hints || 0));
    $('hint').disabled = busy || !left && !hint;
    $('hint').setAttribute('aria-label', 'Show a hint, ' + left + ' left');
    $('hints-left').textContent = left;
  }
  function selection() {
    // Keep the hint marked for as long as the player is following it.
    if (hint && path.some((i, n) => i !== hint.path[n])) endHint();
    const word = C.spell(game.board, path);
    const valid = C.legal(game.board, path, dictionary);
    const next = valid && C.preview(game, puzzle, path, dictionary);
    nodes.forEach((n, i) => {
      n.classList.toggle('picked', path.includes(i));
      n.classList.toggle('will-drop', !!(next || hint)?.sources.includes(i));
      n.setAttribute('aria-pressed', path.includes(i));
    });
    $('path').setAttribute('points', line(path));
    progress(game.collected, game.score, word);
    if (word) {
      const newCount = [...new Set(word)].filter(c => !game.collected.includes(c)).length;
      const guide = valid ? (pointer?.moved ? 'Lift to play' : 'Play or go longer') :
        path.length < 3 ? (pointer ? 'Trace a word' : 'Tap a touching tile') : 'Keep going or trace back';
      const extra = valid && newCount ? ' · ' + newCount + (newCount === 1 ? ' new letter' : ' new letters') : '';
      const preview = next ? '<span class="points chain">→ ' + next.word + ' 2×</span>' : '';
      status(guide + extra, valid ? 'valid' : '',
        '<b>' + word + '</b>' + (valid ? '<span class="points">+' + E.wordScore(word) + '</span>' : '') + preview);
    } else prompt();
    controls();
  }

  function start() {
    if (game.started || game.done) return;
    game.started = true;
    $('tip').innerHTML = chainTip;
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
    endHint();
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
      if (hint && game.elapsed >= hint.until) { endHint(); prompt(); }
      const fall = !hint && C.rain(game, puzzle);
      if (fall) {
        paint(fall.board, game.collected, fall.from);
        queue();
        if (game.collected.length >= 21 && !feedback) prompt();
        save();
        offerHint();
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
    if (pointer || busy || game.done || modal.open || !advance(performance.now())) return;
    let previous = game.collected.length;
    const firstChain = game.chain < 2;
    const frames = C.play(game, puzzle, path, dictionary);
    endHint();
    if (frames.length > 1) lastChain = game.elapsed;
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
    const total = frames.reduce((sum, step) => sum + step.points, 0);
    for (const [index, step] of frames.entries()) {
      const auto = step.multiplier > 1;
      const explain = firstChain && index < 2 && frames.length > 1;
      const label = step.words.slice().reverse().join(' + ');
      const clear = step.words.length > 1 ? step.words.length + ' words across · automatic clear' :
        'New word across · automatic clear';
      $('path').setAttribute('points', '');
      const added = step.collected.length - previous;
      previous = step.collected.length;
      status(auto ? clear : explain ? 'Watch the tiles fall into place' : added ? '+' + added +
        (added === 1 ? ' new letter' : ' new letters') : 'Word cleared', 'valid',
        '<b class="formed">' + label + '</b><span class="points' + (auto ? ' chain' : '') + '">' +
        (auto ? step.multiplier + '× cascade · ' : '') + '+' + step.points + '</span>');
      progress(step.collected, step.score);
      chime(auto ? [523,659,784,1046].map(f => f * (1 + (step.multiplier - 2) * .1)) : [392,523,659]);
      for (const route of step.paths) {
        route.forEach((i,j) => {
          nodes[i].classList.add(auto ? 'cascade' : 'burst');
          animate(nodes[i], [{transform:'scale(1)'},{transform:'scale(1.09)'},{transform:'scale(.84)'}], 155, j * 14);
        });
      }
      // Let players read their first automatic word. The round clock stays stopped.
      await wait(explain ? (auto ? 1200 : 420) : reduced.matches ? 65 : auto ? 600 : 220);
      paint(step.board, step.collected, step.from);
      await wait(reduced.matches ? 55 : 310);
    }
    busy = false;
    progress(game.collected, game.score);
    queue();
    controls();
    if (game.done) {
      prompt();
      chime([523,659,784,1046], .26);
      results();
    } else if (suspended || document.hidden) { prompt(); pause(); }
    else {
      status('<b>' + (frames.length > 1 ? frames.length + ' in a row' : frames[0].words[0]) +
        '</b><span class="points' + (frames.length > 1 ? ' chain' : '') + '">+' + total + '</span>');
      feedback = setTimeout(prompt, 1100);
      resume();
    }
  }

  function choose(i, dragging) {
    const tail = path[path.length - 1];
    if (tail === i) {
      if (!dragging) path.pop();
      return !dragging;
    }
    if (path.length > 1 && path[path.length - 2] === i) path.pop();
    else {
      if (path.length && (!E.adjacent(tail, i) || path.includes(i))) {
        if (dragging) return false;
        path.length = 0;
      }
      path.push(i);
      chime([330 * Math.pow(2, Math.min(12, path.length - 1) / 12)], .085);
    }
    return true;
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
    pieces.getAnimations({subtree:true}).forEach(a => a.finish());
    return true;
  }
  board.addEventListener('pointerdown', event => {
    if (pointer || !event.isPrimary || event.button !== 0) return;
    const box = board.getBoundingClientRect();
    const x = (event.clientX - box.left) * C.SIZE / box.width;
    const y = (event.clientY - box.top) * C.SIZE / box.height;
    const hit = event.target.closest('.tile');
    const i = hit ? Number(hit.dataset.index) : C.cellAt(x, y);
    if (i < 0 || !beginInput()) return;
    event.preventDefault();
    focusCell(i);
    board.setPointerCapture(event.pointerId);
    const onTail = path[path.length - 1] === i;
    pointer = { id:event.pointerId, x, y, last:i, moved:false, box, onTail, before:path.slice() };
    // A tap on the last tile undoes it. Dragging from it continues the word.
    if (!onTail) choose(i, false);
    selection();
  });
  function traceSample(event) {
    const {box,x,y} = pointer;
    const u = (event.clientX - box.left) * C.SIZE / box.width;
    const v = (event.clientY - box.top) * C.SIZE / box.height;
    if (!pointer.moved && Math.hypot(u - x, v - y) * box.width / C.SIZE < 8) return false;
    let changed = false;
    for (const i of C.traceTiles(x, y, u, v)) {
      if (pointer.last === i) continue;
      pointer.last = i;
      if (choose(i, true)) changed = pointer.moved = true;
    }
    pointer.x = u;
    pointer.y = v;
    return changed;
  }
  function trace(event) {
    if (!pointer || pointer.id !== event.pointerId) return;
    let changed = false;
    for (const sample of event.getCoalescedEvents?.() || []) {
      if (traceSample(sample)) changed = true;
    }
    if (traceSample(event) || changed) selection();
  }
  board.addEventListener('pointermove', trace);
  board.addEventListener('pointerup', event => {
    if (!pointer || pointer.id !== event.pointerId) return;
    trace(event);
    const {moved, onTail, before} = pointer;
    pointer = null;
    if (moved && path.length >= 3) { play(); return; }
    if (!moved && onTail) path.pop();
    // A short stray swipe shouldn't freeze the rain on an empty turn.
    if (moved && !before.length) path.length = 0;
    selection();
    save();
  });
  function cancelStroke() {
    if (!pointer) return;
    path.splice(0, path.length, ...pointer.before);
    pointer = null;
    selection();
  }
  function interrupt(event) {
    if (event.pointerId === pointer?.id) cancelStroke();
  }
  board.addEventListener('pointercancel', interrupt);
  board.addEventListener('lostpointercapture', interrupt);
  board.addEventListener('contextmenu', event => event.preventDefault());
  window.addEventListener('resize', () => {
    if (pointer && board.offsetWidth !== Math.round(pointer.box.width)) cancelStroke();
  });
  board.addEventListener('click', event => {
    const tile = event.target.closest('.tile');
    if (!pointer && event.detail === 0 && tile && beginInput()) {
      choose(Number(tile.dataset.index), false);
      selection();
      save();
    }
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
  $('undo').onclick = () => {
    if (pointer) return;
    path.pop();
    selection();
    save();
  };
  $('play').onclick = () => game.done ? results() : game.started ? play() : start();

  function open(title, html) {
    cancelStroke();
    stop();
    save();
    $('modal-title').textContent = title;
    $('contents').innerHTML = html;
    if (!modal.open) modal.showModal();
    $('modal-title').focus({preventScroll:true});
    modal.scrollTop = 0;
  }
  // A round left over from an earlier day can still be finished.
  function paused() {
    open('Paused', '<p>' + game.collected.length + ' of 26 letters · ' + game.score +
      ' points</p>' + (live && date !== E.localDay() ? '<a class="btn primary" href="./">Play today’s new Daily</a>' +
      '<div class="links"><button data-close>Finish this round</button></div>' :
      '<button class="btn primary" data-close>Resume</button>'));
  }
  function pause() {
    if (busy) { suspended = true; return; }
    if (game.done || !game.started || modal.open || !advance(performance.now())) return;
    suspended = true;
    paused();
  }
  // Show the same two words and the same bent path as this round's opening.
  function example() {
    const a = puzzle.first, b = puzzle.second;
    const tile = (c, state = '') => '<b class="' + state + '" style="--face:var(--' + color(c) + ')">' + c + '</b>';
    return '<div class="example" aria-hidden="true"><div class="before">' +
      '<span></span>' + tile(b[1]) + '<span></span><span></span>' +
      tile(b[0]) + tile(a[1],'dark') + '<span></span><span></span>' +
      tile(a[0],'dark') + tile(a[2],'dark') + tile(b[2]) + tile(b[3]) +
      '<svg viewBox="0 0 400 300"><polyline points="50,250 150,150 150,250"/></svg>' +
      '</div><span class="across">→</span><div class="after">' + [...b].map(c => tile(c)).join('') +
      '</div><span>Swipe ' + a + '</span><span>2× cascade</span></div>';
  }
  function help(event) {
    if (busy || (!game.done && !advance(performance.now()))) return;
    const keyFirst = event?.currentTarget === $('key') || event?.currentTarget === $('status');
    const a = puzzle.first, b = puzzle.second;
    const tiles = '<h3>Tile colors</h3>' + legend +
      '<p>Color means you still need that letter. Gold vowels score 1. The corner number gives the exact points. <b>White letters still score.</b> Qu catches both Q and U.</p>';
    const cascade = example() +
      '<p>When <b>' + a + '</b> clears, <b>' + b[0] + '</b> and <b>' + b[1] + '</b> drop to spell <b>' + b + '</b>. A new word across clears itself for <b>2× points</b>. Keep the chain going for 3×, 4×, then 5×.</p>';
    open('How to play', '<div class="guide"><p>Catch <b>all 26 letters in 90 seconds.</b> Swipe through 3 or more touching tiles, even diagonally. Lift to play.</p>' +
      (keyFirst ? tiles + cascade : cascade + tiles) +
      '<details><summary>Timing, points and controls</summary>' +
      '<p>Everyone gets the same Daily board. A new one arrives at midnight, your time. A tile drops every ' + puzzle.interval / 1000 + ' seconds. Choosing letters holds the board still. Only automatic clears and pauses stop the clock.</p>' +
      '<p>If you haven’t set off a cascade for a while, a <b>hint</b> flashes one you can make. Swipe the numbered tiles in order. You can also tap the bulb for a hint, up to ' + HINT_TAPS + ' times a round.</p>' +
      '<p>Your A–Z strip turns green as you collect letters. Gold previews a new letter. With five or fewer left, gold outlines show what’s missing.</p>' +
      '<p>Add up the tiles. Four letters earn 3 extra points, five earn 8, then 3 more per letter. Catch all 26 for one point per full second left.</p>' +
      '<p>Trace back to undo. You can also tap tiles and press Play, or drag from the last tap. On a keyboard use the arrows, Space to select, Backspace to undo and Enter to play.</p></details></div>' +
      '<button class="btn primary" data-close>Got it</button>');
  }
  const challenge = !practice && /^\d{1,2}$/.test(params.get('letters')) && /^\d{1,6}$/.test(params.get('beat'))
    ? { letters: Math.min(26, Number(params.get('letters'))), score:Number(params.get('beat')) } : null;
  function results() {
    let title = game.collected.length === 26 ? 'All 26!' : game.collected.length >= 23 ? 'So close!' : 'Time’s up';
    const missing = [...C.AZ].filter(c => !game.collected.includes(c));
    let note = !missing.length ? (game.bonus ? '+' + game.bonus + ' for time left' : 'Alphabet complete') :
      missing.length <= 5 ? 'Missing ' + missing.join(' ') :
      game.longest ? 'Longest word · ' + game.longest : 'Try a practice round';
    if (challenge) {
      const lead = game.collected.length - challenge.letters || game.score - challenge.score;
      title = lead > 0 ? 'You won!' : lead < 0 ? 'Good game!' : 'A perfect tie';
      note = 'Friend · ' + challenge.letters + '/26 · ' + challenge.score + ' pts';
    }
    const info = [['Points',game.score],['Words',game.words],['Best chain',game.chain + '×']];
    const button = practice ? '<a class="btn primary" href="?practice=1">Play again</a>' :
      '<div class="share-actions"><button class="btn primary" id="share">' + art('share-icon') +
      (challenge ? 'Share back' : 'Share score') + '</button>' +
      '<button class="btn" id="share-card" aria-label="Share scorecard as an image" title="Share one-line scorecard">' +
      art('picture') + 'Card</button></div>';
    open(title, '<div class="result-progress"><div class="note">' + (practice ? 'Practice · Unranked' : heading) + '</div>' +
      '<div class="result-count">' + game.collected.length + '<span>/26</span></div>' +
      '<div class="result-az" id="result"></div><p class="note" id="result-note"></p></div><div class="result-actions"><div class="totals">' +
      info.map(([name, value]) => '<div><b>' + value + '</b>' + name + '</div>').join('') +
      '</div>' + (live ? '<button id="view-rank">' + art('trophy') +
        '<span>Daily leaderboard</span><b aria-hidden="true">›</b></button>' : '') +
      button + '<div id="feedback" role="status"></div><div class="links">' +
      (practice || date !== E.localDay() ? '<a href="./">Today’s Daily</a>' : '') +
      (!practice ? '<a href="?practice=1">Practice round</a>' : '') +
      '<button data-learn>How to play</button></div></div>');
    $('result-note').textContent = note;
    alphabet($('result'), game.collected);
    standings.resultSummary();
    if (!practice) {
      $('share').onclick = share;
      $('share-card').onclick = async () => {
        const feedback = $('feedback');
        try {
          feedback.textContent = await shareScorecard(game,heading,standings.shareRank(),challengeUrl());
        } catch {
          feedback.textContent = 'Couldn’t make the card. Use Share score for text.';
        }
      };
    }
  }
  function challengeUrl() {
    const url = new URL(location.protocol === 'file:' ? 'https://fallphabet.com/' : './', location.href);
    url.search = new URLSearchParams({puzzle:date,letters:game.collected.length,beat:game.score});
    url.hash = '';
    return url.href;
  }
  async function share() {
    const message = C.share(game, heading, challengeUrl(), standings.shareRank());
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
  $('hint').onclick = askHint;
  const standings = createLeaderboard({game,date,live,read,write,open,results,art});
  function showBoards(mode) {
    if (busy || (!game.done && !advance(performance.now()))) return;
    standings.show(mode);
  }
  $('boards').onclick = () => showBoards();
  window.addEventListener('hashchange', () => { if (standings.readInvite()) showBoards('friends'); });
  $('help').onclick = help;
  $('key').innerHTML = legend + '<span class="mini-key">Colors</span>' + art('question');
  $('key').onclick = help;
  $('status').onclick = e => { if (e.target.closest('.color-hint')) help(e); };
  $('contents').onclick = e => { if (e.target.closest('[data-learn]')) help(); };
  $('audio').onclick = () => { sound = !sound; write('fallphabet-sound',sound); soundIcon(); chime([392,523]); };
  $('dismiss').onclick = () => modal.close();
  modal.addEventListener('click', e => { if (e.target.closest('[data-close]')) modal.close(); });
  modal.addEventListener('close', () => { suspended = false; resume(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('pagehide', () => { if (!game.done) pause(); save(); });

  $('title').textContent = practice ? 'Practice' : date >= today ? 'Daily A–Z' : 'Past A–Z';
  $('date').textContent = practice ? 'Unranked' : challenge ? challenge.letters + '/26 · ' + challenge.score + ' pts' :
    new Date(date).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'}) + ' · #' + E.dayNumber(date);
  if (challenge) $('date').classList.add('target');
  $('tip').innerHTML = game.started ? chainTip :
    'Swipe 3 or more touching tiles, even diagonally.';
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
  if (standings.readInvite()) showBoards('friends');

  // Move on to the new Daily at local midnight. Coming back to the page on a
  // later day skips past old results, but never discards an unfinished round.
  function nextDay(returning) {
    if (!live || date === E.localDay()) return;
    if (game.started && !game.done) {
      if (returning && suspended) paused();
    } else if (returning || !modal.open) location.replace(location.pathname);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) nextDay(true); });
  window.addEventListener('pageshow', event => { if (event.persisted) nextDay(true); });
  modal.addEventListener('close', () => nextDay());
  if (live) setTimeout(() => nextDay(), E.dayEnd(date) - Date.now() + 250);
})();
