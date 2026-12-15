(() => {
  'use strict';

  const { SIZE, ROW_MS, DAY_MS, points, dayKey, dayNumber, dailyStream, landingRow, wordScore,
    fallingTile, placement, letterAt, timeBonus, totals, settleRow, verticals, downGains, isVertical, adjacent, streak, resultPattern, encodePattern, decodePattern, shareText, shuffle } = Fallphabet;
  const dictionary = new Set(WORD_LIST.split(/\s+/));
  const $ = id => document.getElementById(id);
  const panel = $('panel');
  const field = $('field');
  const grid = $('grid');
  const compact = matchMedia('(max-width: 760px)');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const sum = entries => entries.reduce((total, entry) => total + entry.score, 0);
  const icon = id => '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
  const memory = new Map();

  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return memory.get(key) ?? fallback; }
  }
  function save(key, value) {
    if (!key) return;
    memory.set(key, value);
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Session-only storage */ }
  }

  const params = new URLSearchParams(location.search);
  const requested = params.get('puzzle');
  const date = /^\d{4}-\d\d-\d\d$/.test(requested) && Number.isFinite(Date.parse(requested))
    && requested >= '2025-07-10' && requested <= dayKey() && dayKey(Date.parse(requested)) === requested
    ? requested : dayKey();
  const practiceSeed = params.has('practice') && !requested ? 'practice/' + Math.random() : '';
  const target = !practiceSeed && /^\d{1,6}$/.test(params.get('beat')) ? Number(params.get('beat')) : null;
  const challengeMode = params.get('mode') === 'arcade' ? 'arcade' : 'daily';
  const dailyGoal = target !== null && challengeMode === 'daily' ? target + 1 : 80;
  const historyKey = 'fallphabet-five-history';
  const storageKey = practiceSeed ? null : 'fallphabet-columns-v1-' + date;
  const daily = readDaily() || { ...freshGame('daily'), stacked: true };
  let arcade = freshGame('arcade');
  let game, stream, animation, lastTick, messageTimer, drag, transition, audio;
  let opportunities, stroke;
  let preview = [];
  let soundOn = read('fallphabet-sound', true);
  const drops = new Map();

  function freshGame(mode) {
    return { mode, date, rows: [], bonuses: [], score: 0, selected: [], elapsed: 0,
      started: false, done: false, chain: 0, currentChain: 0, lastWord: -10000 };
  }

  function readDaily() {
    if (!storageKey) return null;
    const run = read(storageKey, null);
    // Older saves built downward. Keep finished scores and their boards intact.
    if (run && !run.stacked && !run.done) {
      run.rows.reverse();
      run.stacked = true;
    }
    return run;
  }

  function chime(notes, duration = .12) {
    if (!soundOn || !window.AudioContext) return;
    try {
      audio ||= new AudioContext();
      if (audio.state === 'suspended') audio.resume();
      notes.forEach((frequency, i) => {
        const tone = audio.createOscillator();
        const volume = audio.createGain();
        const start = audio.currentTime + .072 * i;
        tone.frequency.value = frequency;
        volume.gain.setValueAtTime(.0001, start);
        volume.gain.exponentialRampToValueAtTime(.052, start + .009);
        volume.gain.exponentialRampToValueAtTime(.0001, start + duration);
        tone.connect(volume).connect(audio.destination);
        tone.start(start);
        tone.stop(start + duration);
      });
    } catch { /* Play silently if audio is unavailable. */ }
  }

  function updateAudio() {
    const label = soundOn ? 'Mute sound' : 'Enable sound';
    $('audio').title = label;
    $('audio').setAttribute('aria-label', label);
    $('audio').innerHTML = icon(soundOn ? 'sound' : 'mute');
  }

  function color(letter) {
    if ('AEIOU'.includes(letter)) return 'var(--gold)';
    const value = points[letter];
    return value === 1 ? 'var(--mint)' : value <= 3 ? 'var(--blue)' : value === 4 ? 'var(--lilac)' : 'var(--coral)';
  }

  function animate(node, frames, ms = 230) {
    if (!reduceMotion.matches) node.animate(frames, { duration: ms, easing: 'cubic-bezier(.22,.7,.3,1)' });
  }

  function showMessage(text, kind = '', temporary = false) {
    clearTimeout(messageTimer);
    $('message').textContent = text;
    $('status').className = kind;
    $('status').firstElementChild.style.display = kind === 'ready' ? '' : 'none';
    if (temporary) messageTimer = setTimeout(renderPrompt, 1550);
  }

  const isDaily = () => game === daily;
  const isPractice = () => isDaily() && !!practiceSeed;
  const gain = hits => hits.reduce((total, hit) => total + hit.gain, 0);
  const downLabel = hits => '↓ ' + (hits.length === 1 ? hits[0].word : hits.length + ' words') + ' +' + gain(hits);
  const currentWord = () => isDaily() ? placement(game.selected).word : game.selected.map(tile => tile.letter).join('');
  const hasTarget = () => target !== null && game.mode === challengeMode;
  const dateLabel = () => new Date(date).toLocaleDateString('en-US', {
    timeZone: 'UTC', month: compact.matches ? 'short' : 'long', day: 'numeric'
  });

  function updateHeading() {
    $('title').textContent = isPractice() ? 'Practice' : isDaily() ? (date === dayKey() ? 'Daily Puzzle' : 'Past Puzzle') : 'Arcade';
    $('edition').textContent = isPractice() ? 'Unranked' : hasTarget() ? 'Beat ' + target + ' points' :
      isDaily() ? dateLabel() + '  ·  #' + dayNumber(date) : 'Best score · ' + personalBest('arcade');
    if ($('score').textContent !== String(game.score)) {
      $('score').textContent = game.score;
      animate($('score'), [{transform: 'scale(1.25)'}, {transform: 'scale(1)'}]);
    }
    $('row-label').textContent = isDaily() ? 'Row' : 'Chain';
    $('row').innerHTML = isDaily() ? Math.min(SIZE, game.rows.length + 1) + '<small>/5</small>' :
      Math.max(1, game.currentChain) + '×';
    if (!isDaily()) $('tip').innerHTML = 'Connect <b>3 or more</b> touching letters. Clear words before a column overflows.';
    renderClock();
  }

  function renderGoal(potential) {
    const toGo = dailyGoal - game.score;
    const reached = toGo <= 0;
    $('goal').classList.toggle('reached', reached);
    $('goal').querySelector('use').setAttribute('href', reached ? '#star' : '#flag');
    $('goal-label').textContent = (hasTarget() ? 'Win at ' : 'Goal ') + dailyGoal;
    $('earned').style.width = Math.min(100, 100 * game.score / dailyGoal) + '%';
    $('projected').style.width = Math.min(100, 100 * (game.score + potential) / dailyGoal) + '%';
    $('remaining').textContent = reached ? (hasTarget() ? 'Ahead!' : 'Goal met!') :
      game.done ? toGo + ' short' : toGo + ' to go';
  }

  function renderClock() {
    const seconds = isDaily() ? (game.done ? 0 : Math.max(0, Math.ceil((ROW_MS - game.elapsed) / 1000)))
      : Math.floor(game.elapsed / 1000);
    const text = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    if ($('time').textContent !== text) {
      $('time').textContent = text;
      if (isDaily() && seconds > 0 && seconds <= 3) chime([310], .07);
    }
    $('time').parentElement.classList.toggle('low', isDaily() && seconds <= 6 && !game.done);
  }

  function renderPrompt() {
    const { word, gap } = isDaily() ? placement(game.selected) : { word: currentWord() };
    const valid = dictionary.has(word);
    $('lock').classList.toggle('valid', valid);
    const ready = isDaily() && !game.done && !game.started;
    const speed = timeBonus(game.elapsed);
    const base = valid ? wordScore(word) : 0;
    const across = base + speed;
    const potential = valid ? across + gain(preview) : 0;
    if (isDaily()) renderGoal(potential);
    $('lock-text').textContent = game.done ? 'View results' : ready ? 'Start row' : isDaily() ? 'Play word' : 'Clear word';
    $('lock').querySelector('use').setAttribute('href', ready ? '#play' : '#enter');
    $('undo-btn').disabled = game.done || !game.selected.length;
    $('pause-btn').disabled = game.done;
    $('undo-btn').hidden = $('pause-btn').hidden = game.done;
    if (game.done) {
      showMessage(isDaily() ? 'Puzzle complete' : 'Game over');
    } else if (valid) {
      if (isDaily()) {
        $('lock-text').textContent = 'Play +' + potential;
        showMessage(preview.length ? word + ' +' + across + '   ·   ' + downLabel(preview) :
          word + '  ·  ' + base + ' pts + ' + speed + ' for speed', 'good');
      } else {
        showMessage(word + '  ·  +' + base * chainFactor() + ' points', 'good');
      }
    } else if (!game.started) {
      showMessage(!isDaily() ? 'Tap a tile to start' : opportunities.some(hits => hits.length)
        ? 'Gold stars score down, too' : 'Tap or swipe to catch 3–5 letters', 'ready');
    } else if (!isDaily()) {
      showMessage(word || 'Connect touching letters');
    } else if (gap) {
      showMessage('Fill the gap between letters');
    } else if (word.length >= 3) {
      showMessage(word.length === SIZE ? 'Tap a locked letter to change it' : 'Keep going or tap to release');
    } else {
      showMessage(word ? 'Tap again to release a letter' : 'Tap a column to lock its letter');
    }
  }

  function renderGrid() {
    const cells = [];
    const landing = landingRow(game.rows.length);
    const board = isDaily() ? Array(landing + 1).fill(null).concat(game.rows) : [];
    const candidate = placement(game.selected);
    const held = Array(SIZE).fill('-');
    if (isDaily()) for (const tile of game.selected) held[tile.column] = tile.letter;
    const stars = isDaily() && !game.done ? downGains(game.rows, { word: held.join('') }, dictionary) : [];
    preview = dictionary.has(candidate.word) ? stars : [];
    for (let index = 0; index < SIZE * SIZE; index++) {
      const r = Math.floor(index / SIZE), c = index % SIZE;
      const active = isDaily() && r === landing;
      const settled = isDaily() && r > landing;
      const letter = isDaily()
        ? active ? game.selected.find(t => t.column === c)?.letter : letterAt(board[r], c)
        : game.board[index];
      const interactive = !isDaily() && letter && !game.done;
      const cell = document.createElement(interactive ? 'button' : 'div');
      cell.dataset.index = index;
      cell.className = 'cell';
      if (active) {
        cell.classList.add('active');
        if (c === 0) cell.classList.add('first');
        if (!letter) cell.innerHTML = icon('down');
      }
      if (settled) cell.classList.add(letter ? 'bank' : 'empty');
      if (letter) {
        cell.textContent = letter;
        if (interactive || active) {
          cell.style.setProperty('--fill', color(letter));
          cell.classList.add('filled');
          if (active) {
            cell.insertAdjacentHTML('beforeend', icon('locked') + '<small>' + points[letter] + '</small>');
            const hit = stars.find(star => star.column === c)?.gain;
            if (hit) cell.insertAdjacentHTML('beforeend', '<i class="prize">' + icon('star') + '<b>+' + hit + '</b></i>');
          } else {
            cell.setAttribute('aria-label', 'Select ' + letter);
          }
        }
        if (!isDaily() && game.selected.some(t => t.id === index)) cell.classList.add('selected');
        if (settled && isVertical(game.bonuses, r - landing - 1, c)) cell.classList.add('vertical');
        if (isVertical(preview, r - landing, c)) cell.classList.add('crossing');
      }
      cells.push(cell);
    }
    grid.replaceChildren(...cells);
    renderPrompt();
  }

  // The button stays put while its tile falls. Gaps between cells are part of
  // the touch target, and a tap always uses the letter currently on screen.
  const columns = Array.from({length: SIZE}, (_, column) => {
    const button = document.createElement('button');
    button.className = 'column';
    button.dataset.column = column;
    button.innerHTML = '<span class="queued" aria-hidden="true">' + icon('down') + '<b></b></span>' +
      '<span class="falling"><span class="face"><span></span><small></small>' +
      '<i class="prize" hidden>' + icon('star') + '<b></b></i></span></span>';
    const queue = button.firstElementChild;
    const tile = button.lastElementChild;
    const [glyph, value, prize] = tile.firstElementChild.children;
    $('columns').append(button);
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary || !canPlay()) return;
      event.preventDefault();
      if (!button.matches('[aria-pressed=true]')) {
        button.setPointerCapture(event.pointerId);
        stroke = { id: event.pointerId, last: column };
      }
      toggleColumn(column);
    });
    button.addEventListener('pointermove', event => {
      if (stroke?.id !== event.pointerId) return;
      const box = $('columns').getBoundingClientRect();
      if (event.clientY < box.top || event.clientY > box.bottom) return;
      const position = SIZE * (event.clientX - box.left) / box.width;
      if (Math.abs(position - stroke.last - .5) < .62) return;
      // Fast swipes can cross more than one column between pointer events.
      const end = Math.min(SIZE - 1, Math.max(0, Math.floor(position)));
      while (stroke && stroke.last !== end) {
        stroke.last += Math.sign(end - stroke.last);
        if (!columns[stroke.last].held) toggleColumn(stroke.last);
      }
    });
    button.addEventListener('lostpointercapture', () => { stroke = null; });
    button.addEventListener('click', event => {
      if (event.detail === 0) toggleColumn(column);
    });
    return {button, tile, glyph, value, queue, prize};
  });

  function renderColumns() {
    const landing = landingRow(game.rows.length);
    columns.forEach((lane, column) => {
      const {button, tile, glyph, value, queue, prize} = lane;
      const held = game.selected.find(t => t.column === column);
      const {wave, letter, next, progress} = fallingTile(stream, column, game.elapsed);
      if (lane.wave !== wave || lane.held !== held || lane.letter !== letter) {
        lane.wave = wave;
        lane.held = held;
        lane.letter = letter;
        const shown = held?.letter || letter;
        const chance = opportunities[wave].find(hit => hit.column === column);
        queue.hidden = !next || !!held;
        queue.lastElementChild.textContent = next || '';
        button.dataset.letter = shown;
        button.setAttribute('aria-pressed', !!held);
        button.setAttribute('aria-label', 'Column ' + (column + 1) + ', ' +
          (held ? 'release ' : 'lock ') + shown + ', ' + points[shown] + (points[shown] === 1 ? ' point' : ' points') +
          (!held && chance ? ', ' + chance.gain + ' extra down' : '') + (!held && next ? ', next ' + next : ''));
        tile.hidden = !!held;
        if (!held) {
          prize.hidden = !chance;
          if (chance) prize.lastElementChild.textContent = '+' + chance.gain;
          glyph.textContent = letter;
          value.textContent = points[letter];
          tile.style.setProperty('--fill', color(letter));
          if (wave || !landing) animate(tile, [
            {transform:'translateY(-25%) scale(.88)', opacity:.35}, {transform:'none', opacity:1}
          ], 155);
        }
      }
      if (!held) {
        const y = landing * (reduceMotion.matches ? .65 : progress);
        tile.style.setProperty('--position', y.toFixed(4));
        tile.classList.toggle('moving', y > .23 && progress < 1);
      }
    });
  }

  function toggleColumn(column) {
    if (!isDaily() || !canPlay() || !syncDaily()) return;
    const lane = columns[column];
    const previous = game.selected.findIndex(t => t.column === column);
    if (previous >= 0) { remove(previous); return; }
    const from = lane.tile.getBoundingClientRect();
    const before = currentWord();
    startClock();
    const prize = opportunities[lane.wave].find(hit => hit.column === column)?.gain;
    game.selected.push({column, letter: lane.letter});
    updateGame();
    const cell = grid.children[landingRow(game.rows.length) * SIZE + column];
    const dy = from.top - cell.getBoundingClientRect().top;
    animate(cell, [
      {transform: 'translateY(' + dy + 'px)', zIndex: 1},
      {transform: 'scale(1.045)', offset:.78, zIndex: 1},
      {transform: 'none'}
    ], 185);
    const pitch = [330, 392, 494, 587, 784][game.selected.length - 1];
    const {word, start} = placement(game.selected);
    if (dictionary.has(word)) {
      chime([pitch, pitch * 1.5], .15);
      animate($('lock'), [{transform:'scale(.96)'}, {transform:'scale(1.045)'}, {transform:'none'}], 225);
      if (dictionary.has(before)) {
        const extra = wordScore(word) - wordScore(before) + (prize || 0);
        showMessage(before + ' → ' + word + '   ·   +' + extra + ' more', 'good', true);
        if (!reduceMotion.matches) {
          const pop = document.createElement('span');
          pop.className = 'pop';
          pop.textContent = '+' + extra;
          cell.append(pop);
          pop.onanimationend = () => pop.remove();
        }
      } else if (word.length === 3 && !preview.length) {
        // A nudge only when an adjacent letter is here or due next. Don't
        // reveal which side to use, or suggest waiting for a dead end.
        const canGrow = [start - 1, start + word.length].some(c => columns[c] &&
          stream.slice(columns[c].wave, columns[c].wave + 2)
            .some(letters => dictionary.has(c < start ? letters[c] + word : word + letters[c])));
        if (canGrow) showMessage(word + '   ·   Can you add a letter?', 'good', true);
      }
    } else chime([pitch]);
  }

  function updateGame() {
    updateHeading();
    renderGrid();
    renderDrops();
    if (isDaily()) save(storageKey, game);
  }

  function clearDrops() {
    $('drops').replaceChildren();
    drops.clear();
  }

  function beginRow() {
    clearDrops();
    document.querySelector('main').classList.toggle('daily', isDaily());
    $('columns').hidden = !isDaily() || game.done;
    field.hidden = isDaily();
    if (!game.done && isDaily()) {
      stream = dailyStream(date, game.rows.length, practiceSeed);
      opportunities = stream.map(letters => downGains(game.rows, {word:letters.join('')}, dictionary));
      game.bonuses = verticals(game.rows, dictionary);
      game.score = totals(game).total;
      columns.forEach(lane => { lane.wave = null; });
    }
    field.classList.toggle('ready', !game.started);
    $('columns').classList.toggle('ready', !game.started);
    field.classList.toggle('finished', game.done);
    $('recap').hidden = !game.done;
    if (game.done) {
      $('recap-title').textContent = resultHeading();
      const best = game.rows.slice().sort((a, b) => b.score - a.score)[0];
      $('recap-detail').textContent = best?.word ? 'Best word · ' + best.word + ' +' + best.score : 'No words banked';
      $('again').textContent = isDaily() ? 'Play Arcade' : 'Play again';
    }
    if (!isDaily()) field.querySelector('.lanes').innerHTML = '<i></i>'.repeat(4);
    updateGame();
    if (isDaily() && !game.started && !game.done && game.rows.length < SIZE - 1) {
      columns.forEach(({tile}, i) => {
        const travel = grid.children[i].getBoundingClientRect().top -
          tile.getBoundingClientRect().top;
        animate(tile, [{transform:'translateY(' + travel + 'px)'}, {transform:'none'}], 490 + i * 36);
      });
    }
  }

  function setMode(mode) {
    if (game?.mode === mode || transition) return;
    if (game === daily) save(storageKey, daily);
    cancelDrag();
    stopClock();
    game = mode === 'daily' ? daily : arcade;
    if (!isDaily() && !game.board) prepareArcade();
    $('daily').setAttribute('aria-pressed', isDaily() && !isPractice());
    $('arcade').setAttribute('aria-pressed', !isDaily());
    beginRow();
    if (game.done) showResults();
    else if (game.started) pause();
  }

  function playAgain() {
    if (transition) return;
    panel.close();
    if (arcade.done) arcade = freshGame('arcade');
    if (game.mode === 'arcade') game = null;
    setMode('arcade');
  }

  // Positions use the same fractions of field height on every device.
  function placeDrop(id, letter, lane, y, visible) {
    visible.add(id);
    let tile = drops.get(id);
    if (!tile) {
      tile = document.createElement('button');
      tile.className = 'drop';
      tile.dataset.id = id;
      tile.dataset.letter = letter;
      tile.setAttribute('aria-label', letter + ', ' + points[letter] + (points[letter] === 1 ? ' point' : ' points'));
      tile.style.setProperty('--left', ((lane + .5) * 20) + '%');
      tile.style.setProperty('--fill', color(letter));
      tile.style.setProperty('--delay', -(id * .71 % 2.5) + 's');
      tile.innerHTML = '<span class="face">' + letter + '<small>' + points[letter] + '</small></span>';
      $('drops').append(tile);
      drops.set(id, tile);
    }
    tile.style.setProperty('--y', 'calc(' + (y * 100).toFixed(3) + 'cqh - 50%)');
    const offscreen = y < 0 || y > 1;
    if (tile.disabled !== offscreen) tile.disabled = offscreen;
  }

  function renderDrops() {
    if (isDaily()) {
      if (!game.done) renderColumns();
      return;
    }
    const visible = new Set();
    if (!game.done) {
      for (const item of game.queue) {
        const y = 1.09 - (item.arrival - game.elapsed) / 7350;
        if (y > -.12) placeDrop(item.id, item.letter, item.lane, y, visible);
      }
    }
    for (const [id, node] of drops) {
      if (!visible.has(id)) { node.remove(); drops.delete(id); }
    }
  }

  function catchLetter(tile) {
    if (!canPlay() || !tile.isConnected || tile.disabled) return;
    landTile(Number(tile.dataset.id), true);
  }

  function warn(text) {
    showMessage(text, 'bad', true);
    animate($('status'), [0,-5,4,-3,0].map(x => ({ transform: 'translateX(' + x + 'px)' })), 240);
    chime([180, 150]);
  }

  const canPlay = () => !game.done && !transition && !panel.open;
  function remove(index) {
    if (!canPlay() || !game.selected.length || !syncDaily()) return;
    game.selected.splice(index, isDaily() ? 1 : game.selected.length);
    updateGame();
    chime([285]);
  }

  function lock(timedOut = false) {
    if (!canPlay() || (!timedOut && !syncDaily())) return;
    if (isDaily() && !game.started) {
      startClock();
      renderPrompt();
      save(storageKey, game);
      return;
    }
    cancelDrag();
    const word = currentWord();
    if (!timedOut && !dictionary.has(word)) {
      warn(isDaily() && placement(game.selected).gap ? 'Fill the gap between letters' :
        word.length < 3 ? 'Choose at least 3 letters' : 'Not in the word list');
      return;
    }
    if (!isDaily()) { clearArcadeWord(word); return; }
    stopClock();
    const entry = settleRow(word, dictionary, timedOut ? ROW_MS : game.elapsed);
    if (entry.word) entry.start = placement(game.selected).start;
    const hits = preview;
    const metGoal = game.score < dailyGoal && game.score + entry.score + gain(hits) >= dailyGoal;
    // Keep the stack in screen order for scoring, replays and share cards.
    game.rows.unshift(entry);
    game.selected = [];
    game.started = false;
    game.elapsed = 0;
    if (game.rows.length === SIZE) {
      game.bonuses = verticals(game.rows, dictionary);
      game.score = totals(game).total;
      finish();
      return;
    }
    beginRow();
    chime(!entry.score ? [220, 164] : hits.length || metGoal ? [392, 523, 659, 784, 1046] :
      word.length === SIZE ? [392, 494, 587, 784] : [392, 523, 659]);
    const earned = hits.length ? entry.word + ' +' + entry.score + '  ·  ' + downLabel(hits)
      : (metGoal ? 'Goal met!  ' : '') + entry.word + '  +' + entry.score + ' points';
    showMessage(entry.score ? earned : 'Time’s up. Row skipped.', entry.score ? 'good' : 'bad', true);
    animateRow(landingRow(game.rows.length - 1));
    if (!reduceMotion.matches) {
      for (const hit of hits) {
        for (let i = 0; i < hit.word.length; i++) {
          grid.children[(SIZE - game.rows.length + i) * SIZE + hit.column].animate(
            [{background:'#fff4ca'}, {transform:'scale(1.08)'}, {transform:'none'}],
            { duration: 310, delay: 90 + i * 75 });
        }
      }
    }
  }

  function animateRow(row) {
    for (let i = row * SIZE; i < (row + 1) * SIZE; i++) {
      const cell = grid.children[i];
      if (!reduceMotion.matches && cell.textContent) cell.animate([
        {transform:'scale(.94)'}, {transform:'translateY(-5%) scale(1.045)'}, {transform:'none'}
      ], { duration: 245, delay: (i % SIZE) * 42 });
    }
  }

  function finish() {
    stopClock();
    game.done = true;
    game.started = false;
    game.selected = [];
    const previous = read(historyKey, []);
    const record = { date, mode: game.mode, score: game.score, verticals: game.bonuses.length,
      words: game.rows.filter(row => row.word).length, chain: game.chain, elapsed: game.elapsed };
    if (isDaily() && !isPractice() && date === dayKey()) {
      save(historyKey, [record, ...previous.filter(r => r.mode !== 'daily' || r.date !== date)]);
    } else if (!isDaily()) {
      save(historyKey, [record, ...previous]);
    }
    beginRow();
    if (isDaily()) {
      animateRow(0);
      if (game.bonuses.length) {
        showMessage('Vertical bonus  +' + sum(game.bonuses) + ' points', 'good');
        if (!reduceMotion.matches) grid.querySelectorAll('.vertical').forEach(cell => {
          const index = Number(cell.dataset.index);
          cell.animate([{ background: '#d2f0e0' }, { transform: 'scale(1.07)' }, { transform: 'scale(1)' }],
            { duration: 330, delay: 140 + Math.floor(index / 5) * 86 + index % 5 * 52, fill: 'backwards' });
        });
      }
    }
    chime([392, 494, 587, 784], .24);
    transition = setTimeout(() => {
      transition = null;
      if (!panel.open) showResults();
    }, reduceMotion.matches ? 0 : game.bonuses.length ? 1300 : 520);
  }

  function startClock() {
    if (animation || !canPlay()) return;
    game.started = true;
    field.classList.remove('ready');
    $('columns').classList.remove('ready');
    if (isDaily()) columns.forEach(({tile}) => tile.getAnimations().forEach(a => a.cancel()));
    lastTick = performance.now();
    animation = requestAnimationFrame(tick);
  }
  function stopClock() {
    cancelAnimationFrame(animation);
    animation = null;
  }
  // Advance from a monotonic clock, never by frame count. Sample it again
  // on input so a slow display can't buy extra time at a scoring boundary.
  function advanceClock(now) {
    const before = game.elapsed;
    game.elapsed += Math.max(0, now - lastTick);
    lastTick = Math.max(now, lastTick);
    if (isDaily() && timeBonus(before) !== timeBonus(game.elapsed)) renderPrompt();
    return before;
  }

  function syncDaily() {
    if (!isDaily() || !game.started || !animation) return true;
    advanceClock(performance.now());
    if (game.elapsed >= ROW_MS) {
      lock(true);
      return false;
    }
    renderColumns();
    return true;
  }

  function tick(now) {
    animation = null;
    if (!canPlay() || !game.started) return;
    const before = advanceClock(now);
    if (isDaily()) {
      if (game.elapsed >= ROW_MS) { lock(true); return; }
      if (Math.floor(before / 1000) !== Math.floor(game.elapsed / 1000)) save(storageKey, game);
    } else {
      while (!game.done && game.queue[0].arrival <= game.elapsed) landTile(game.queue[0].id);
      if (game.done) return;
      if (game.currentChain && game.elapsed - game.lastWord > 5000) {
        game.currentChain = 0;
        updateHeading();
        renderPrompt();
      }
    }
    renderClock();
    renderDrops();
    animation = requestAnimationFrame(tick);
  }

  // Arcade retains the original falling stack and neighboring-tile chains.
  function prepareArcade() {
    const opening = shuffle([...'TEARONSILPABTED'], Math.random);
    game.board = [...Array(10).fill(null), ...opening];
    game.queue = [];
    game.bag = [];
    game.lanes = [];
    game.nextArrival = 1670;
    game.nextId = 0;
    queueDrops();
  }
  function queueDrops() {
    while (game.queue.length < 10) {
      if (!game.lanes.length) {
        game.lanes = shuffle([0,1,2,3,4], Math.random);
        if (game.lanes.at(-1) === game.queue.at(-1)?.lane) game.lanes.reverse();
      }
      if (!game.bag.length) game.bag = shuffle([...'EAIOUESTARONDTGILCAWHPBFEMK'], Math.random);
      game.queue.push({ id: game.nextId++, lane: game.lanes.pop(), letter: game.bag.pop(), arrival: game.nextArrival });
      game.nextArrival += Math.max(640, 1670 - 130 * Math.floor(game.elapsed / 20000));
    }
  }
  function landTile(id, tapped = false) {
    const index = game.queue.findIndex(t => t.id === id);
    if (index < 0) return;
    const { lane, letter } = game.queue[index];
    let slot = lane + 20;
    while (slot >= 0 && game.board[slot]) slot -= 5;
    if (slot < 0) { finish(); return; }
    game.queue.splice(index, 1);
    game.board[slot] = letter;
    queueDrops();
    if (tapped) selectArcade(slot);
    else updateGame();
  }
  function selectArcade(index, swiping = false) {
    const letter = game.board[index];
    if (!canPlay() || !letter) return;
    const prior = game.selected.findIndex(t => t.id === index);
    if (prior >= 0) {
      if (!swiping) remove(prior);
      return;
    }
    if (game.selected.length && !adjacent(game.selected.at(-1).id, index)) {
      if (!swiping) {
        updateGame();
        warn('Choose a touching letter');
      }
      return;
    }
    startClock();
    game.selected.push({ id: index, letter });
    updateGame();
    chime([330 + game.selected.length * 45]);
  }
  function chainFactor() {
    return game.elapsed - game.lastWord <= 5000 ? Math.min(5, game.currentChain + 1) : 1;
  }
  function clearArcadeWord(word) {
    game.currentChain = chainFactor();
    game.chain = Math.max(game.chain, game.currentChain);
    game.lastWord = game.elapsed;
    const score = wordScore(word) * game.currentChain;
    game.score += score;
    game.rows.push({ word, score });
    game.selected.forEach(tile => game.board[tile.id] = null);
    game.selected = [];
    for (let col = 0; col < SIZE; col++) {
      let bottom = col + 20;
      for (let i = bottom; i >= 0; i -= SIZE) {
        if (game.board[i]) {
          const letter = game.board[i];
          game.board[i] = null;
          game.board[bottom] = letter;
          bottom -= SIZE;
        }
      }
    }
    updateGame();
    chime([392, 523, 659]);
    showMessage(word + '  +' + score + ' points', 'good', true);
  }

  // Arcade still supports tracing a word through adjacent tiles.
  function cancelDrag() { drag = null; stroke = null; }
  grid.addEventListener('pointerdown', e => {
    const cell = e.target.closest('button');
    if (isDaily() || !cell || !e.isPrimary || e.button !== 0 || !canPlay()) return;
    e.preventDefault();
    grid.setPointerCapture(e.pointerId);
    drag = e.pointerId;
    selectArcade(Number(cell.dataset.index));
  });
  grid.addEventListener('pointermove', e => {
    if (drag !== e.pointerId || isDaily()) return;
    const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest('.cell.filled');
    if (cell) selectArcade(Number(cell.dataset.index), true);
  });
  grid.addEventListener('lostpointercapture', cancelDrag);
  grid.addEventListener('click', e => {
    if (!isDaily() && e.detail === 0 && e.target.matches('button')) selectArcade(Number(e.target.dataset.index));
  });
  field.addEventListener('pointerdown', e => {
    const tile = e.target.closest('.drop');
    if (tile && e.button === 0 && e.isPrimary) {
      e.preventDefault();
      catchLetter(tile);
    }
  });
  field.addEventListener('click', e => {
    const tile = e.target.closest('.drop');
    if (tile && e.detail === 0) catchLetter(tile);
  });

  function personalBest(mode) {
    return read(historyKey, []).reduce((best, r) => r.mode === mode ? Math.max(best, r.score) : best, 0);
  }
  function showRules() {
    const dailyGuide = `
      <p>Aim for ${dailyGoal} points in five rows. ${isPractice() ? 'Practice won’t affect your Daily or streak.' : 'Everyone gets the same falling letters in the Daily.'}</p>
      <div class="example" aria-label="Example, TRAIN">${[...'TRAIN'].map(c =>
        '<span style="--fill:' + color(c) + '">' + c + '<small>' + points[c] + '</small></span>').join('')}</div>
      <p><b>Tap a column or swipe across several.</b> Tap again to release a letter. You have 30 seconds from your first pick or Start row.</p>
      <p><b>Build from the bottom.</b> Spell 3–5 letters left to right with no gaps. Each word stays put and the next row starts just above it. At zero, valid words score automatically and other rows score zero.</p>
      <p><b>Watch what’s next.</b> Small letters above the board fall next. Keep RAIN and catch a T to make TRAIN. Add the tile values, plus 3 for four letters or 8 for five.</p>
      <p><b>Beat the clock.</b> Each valid row starts with a 6-point time bonus. It drops by 1 every five seconds, reaching zero at timeout.</p>
      <p><b>Catch a star.</b> Play its letter in a word to score down, too. Each column pays for its longest word from top to bottom. Three, four or five letters earn 10, 15 or 25 points. Extend a word to earn the difference.</p>
      <p class="fine">On a keyboard, press 1–5 for a column, Backspace to undo and Enter to play. A new Daily arrives at midnight UTC.</p>`;
    const arcadeGuide = `
      <p>Keep the stack from overflowing as the letters speed up.</p>
      <p><b>Connect letters.</b> Tap or drag across touching tiles in the grid, including diagonals. Tap a falling tile to drop it early.</p>
      <p><b>Clear words.</b> Connect at least three letters and press Clear word. The rest of the column falls to fill the gaps.</p>
      <p><b>Chain clears.</b> Finish another word within five seconds to multiply its points. Your chain can reach 5×.</p>
      <p>When a new letter lands on a full column, your run ends.</p>`;
    const practiceLink = isDaily() && !isPractice() && !game.started
      ? '<button class="link" data-action="practice">Try an unranked practice round</button>' : '';
    openPanel('How to play', (isDaily() ? dailyGuide : arcadeGuide) +
      '<button class="btn primary" data-action="close">Got it</button>' + practiceLink);
  }

  function renderLines(items) {
    return items.map(([label, value]) =>
      '<div class="line"><span>' + label + '</span><strong>' + value + '</strong></div>').join('');
  }

  function showStats() {
    const history = read(historyKey, []);
    const days = history.filter(entry => entry.mode === 'daily');
    const best = personalBest('daily');
    const count = streak(days, dayKey());
    const last = history.slice(0, 5).map(r => [
      (r.mode === 'daily' ? 'Daily #' + dayNumber(r.date) : 'Arcade') +
        ' <small>· ' + r.words + (r.words === 1 ? ' word' : ' words') + '</small>', r.score + ' pts'
    ]);
    const older = [...read('fallphabetHistory', []), ...read('fallphabet_taptile_history', [])];
    const previousBest = older.reduce((n, r) => Math.max(n, Number(r.score) || 0), 0);
    openPanel('Your stats', `
      <div class="numbers">
        <div><strong>${days.length}</strong>Daily plays</div>
        <div><strong>${count}</strong>Day streak</div>
        <div><strong>${best}</strong>Daily best</div>
      </div>
      ${weekView()}
      ${renderLines([['Vertical words', days.reduce((n, r) => n + r.verticals, 0)],
        ['Arcade best', personalBest('arcade') + ' pts']])}
      ${older.length ? '<p class="fine">Previous version · ' + older.length + ' games · Best ' + previousBest + ' pts</p>' : ''}
      <h3>Recent games</h3>
      ${last.length ? renderLines(last) : '<p>Complete your first game to see your scores here.</p>'}
      <p class="fine">Saved on this device.</p>
      <button class="btn primary" data-action="rankings">${isDaily() ? 'Daily' : 'Arcade'} leaderboard</button>
      ${game.done ? '<button class="link" data-action="results">View results</button>' : ''}`);
  }

  function resultHeading() {
    if (hasTarget()) {
      const margin = Math.abs(game.score - target);
      if (!margin) return 'A perfect tie';
      return game.score > target ? 'Won by ' + margin + (margin === 1 ? ' point' : ' points') : 'Challenge complete';
    }
    if (!isDaily()) return 'Game over';
    if (game.bonuses.length === SIZE && game.bonuses.every(b => b.word.length === SIZE)) return 'Perfect square!';
    if (game.score >= dailyGoal) return 'Goal reached!';
    if (game.bonuses.length > 0) return 'Scored both ways!';
    if (game.rows.every(r => r.word)) return 'Five for five!';
    return isPractice() ? 'Practice complete' : 'Daily complete';
  }

  function dailyHistory() {
    return read(historyKey, []).filter(entry => entry.mode === 'daily');
  }

  function weekView() {
    const days = dailyHistory();
    const today = dayKey();
    const monday = Date.parse(today) - ((new Date(today).getUTCDay() + 6) % 7) * DAY_MS;
    const cells = [...'MTWTFSS'].map((label, index) => {
      const key = dayKey(monday + index * DAY_MS);
      const record = days.find(entry => entry.date === key);
      const title = key + (record ? ', ' + record.score + ' points' : '');
      const state = (key === today ? 'today ' : '') + (record ? 'played' : '');
      return '<div class="' + state + '" aria-label="' + title + '" title="' + title + '"><span>' +
        label + '</span><strong>' + (record ? record.score : '·') + '</strong></div>';
    });
    return '<div class="week">' + cells.join('') + '</div>';
  }

  function miniBoard(pattern, name, score) {
    const cells = [...pattern].map(n => '<i class="tone-' + n + '"></i>').join('');
    return '<div><b>' + name + '</b><div class="mini-grid" aria-hidden="true">' + cells +
      '</div><strong>' + score + ' pts</strong></div>';
  }

  function personalNote() {
    const days = dailyHistory().filter(r => r.date < date);
    if (!days.length || date !== dayKey()) return '';
    const best = Math.max(...days.map(r => r.score));
    if (game.score > best) return 'New personal best';
    const yesterday = days.find(r => r.date === dayKey(Date.parse(date) - DAY_MS));
    if (!yesterday) return 'Best ' + best + ' pts';
    const diff = game.score - yesterday.score;
    return diff > 0 ? diff + ' up on yesterday' : 'Yesterday ' + yesterday.score + ' pts';
  }

  function dailyResults() {
    const opponent = hasTarget() && decodePattern(params.get('grid'));
    const { across, down, time } = totals(game);
    let graphic;
    if (opponent) {
      graphic = '<div class="match">' + miniBoard(resultPattern(game), 'You', game.score)
        + miniBoard(opponent, 'Friend', target) + '</div>';
    } else {
      const cells = [...resultPattern(game)].map(n => '<i class="tone-' + n + '"></i>').join('');
      graphic = '<div class="solo"><div class="mini-grid" aria-hidden="true">' + cells +
        '</div><div class="result-score">' + game.score + ' <span>pts</span></div></div>';
    }
    const scoreline = '<div class="tally" aria-label="Your points"><div><b>' + across +
      '</b>Across</div><div><b>' + down + '</b>Down</div><div><b>' + time + '</b>Time</div></div>';
    if (isPractice()) {
      return '<div class="result-date">Practice · Unranked</div>' + graphic + scoreline +
        '<button class="btn primary" data-action="practice">Practice again</button>' +
        '<div class="result-links"><button class="link" data-action="breakdown">See words</button>' +
        '<button class="link" data-action="today">Today’s Daily</button></div>';
    }
    const day = 'Daily #' + dayNumber(date);
    const label = hasTarget() ? (opponent ? '' : 'Target ' + target) : personalNote();
    const history = date === dayKey() ? '<div class="habit"><strong>' +
      streak(dailyHistory(), date) + '-day streak</strong><span id="next"></span></div>' + weekView() :
      '<button class="link" data-action="today">Play today’s puzzle</button>';
    return '<div class="result-date">' + day + (label ? ' · ' + label : '') + '</div>' + graphic + scoreline +
      '<button class="btn primary" data-action="share">' + icon('share') +
      (opponent ? ' Share back' : ' Share score') + '</button>' +
      '<div id="copy-feedback" role="status"></div>' +
      '<div class="result-links"><button class="link" data-action="card">Save card</button>' +
      '<button class="link" data-action="breakdown">See words</button>' +
      '<button class="link" data-action="rankings">Leaderboard</button></div>' + history +
      '<div class="result-links"><button class="link try-arcade" data-action="practice">Practice round</button>' +
      '<button class="link try-arcade" data-action="again">Play Arcade</button></div>';
  }

  function showBreakdown() {
    const down = game.bonuses.map(b => b.word + ' +' + b.score).join(' · ');
    const summary = game.rows.map((r, row) =>
      '<div>' + Array.from({ length: SIZE }, (_, col) => {
        const hit = isVertical(game.bonuses, row, col);
        const letter = letterAt(r, col);
        return '<span class="' + (hit ? 'hit' : letter ? 'scored' : '') + '">' + (letter || '') + '</span>';
      }).join('') + '<b>+' + r.score + '</b></div>').join('');
    const {across, down: bonus, time} = totals(game);
    openPanel('Your words', '<div class="result-grid">' + summary + '</div><p class="down">' +
      (down ? '↓ ' + down : 'No vertical words this time') + '</p>' +
      renderLines([['Across', across + ' pts'], ['Time', time + ' pts'], ['Down', bonus + ' pts'], ['Total', game.score + ' pts']]) +
      '<button class="btn primary" data-action="results">Back to results</button>');
  }

  function showResults() {
    if (isDaily()) {
      openPanel(resultHeading(), dailyResults());
      nextPuzzle();
      return;
    }
    const summary = renderLines([['Words cleared', game.rows.length], ['Best chain', game.chain + '×'],
      ['Time', $('time').textContent], ['Best word', game.rows.slice().sort((a,b) => b.score - a.score)[0]?.word || '—']]);
    openPanel(resultHeading(), `
      <div class="result-score">${game.score} <span>pts</span></div>
      <p class="fine">Arcade${hasTarget() ? ' · Target ' + target : ''}</p>
      ${summary}
      <button class="btn primary" data-action="share">${icon('share')} Share challenge</button>
      <div id="copy-feedback" role="status"></div>
      <div class="result-links">
        <button class="link" data-action="card">Save card</button>
        <button class="link" data-action="rankings">Leaderboard</button>
        <button class="link" data-action="again">Play again</button>
      </div>`);
  }

  function nextPuzzle() {
    if (date < dayKey() && !requested && isDaily() && !isPractice() && !game.started && !game.rows.length && !panel.open) {
      location.replace(location.pathname);
      return;
    }
    if (!$('next')) return;
    const delta = Math.ceil((Date.parse(date) + DAY_MS - Date.now()) / 1000);
    if (delta <= 0) $('next').innerHTML = '<button class="link" data-action="today">Play today’s puzzle</button>';
    else $('next').textContent = 'Next in ' + [Math.floor(delta / 3600), Math.floor(delta / 60) % 60, delta % 60]
      .map(x => String(x).padStart(2, '0')).join(':');
  }
  setInterval(nextPuzzle, 1000);

  async function share() {
    const url = new URL(location.protocol === 'file:' ? 'https://fallphabet.com/' : location.href);
    url.hash = '';
    url.search = '';
    if (isDaily()) {
      url.searchParams.set('puzzle', date);
      url.searchParams.set('grid', encodePattern(game));
    }
    else url.searchParams.set('mode', 'arcade');
    url.searchParams.set('beat', game.score);
    const text = shareText(game, url.href);
    const feedback = $('copy-feedback');
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Fallphabet', text });
        return;
      } catch (err) { if (err.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(text);
      feedback.textContent = 'Copied! Send it to a friend to beat your score.';
    } catch {
      feedback.textContent = 'Copy your challenge below.';
      const box = document.createElement('textarea');
      box.readOnly = true;
      box.value = text;
      feedback.append(box);
      box.select();
    }
  }

  // Keep the existing Supabase tables opt-in and off the critical path.
  async function rankings(postName = '') {
    const run = game;
    const dailyBoard = isDaily();
    const seed = 'C1' + dayNumber(date);
    const table = dailyBoard ? 'daily_challenge_leaderboard' : 'taptile_leaderboard';
    const endpoint = SUPABASE_CONFIG.url + '/rest/v1/' + table;
    const canPost = run.done && run.score > 0 && !run.published && !isPractice() && (!dailyBoard || dayKey() === date);
    const form = canPost ? `
      <form id="publish">
        <label for="alias">Post your ${run.score} points publicly</label>
        <div><input id="alias" name="alias" placeholder="Nickname" required maxlength="20" autocomplete="off">
        <button class="btn primary">Post</button></div>
      </form>` : '';
    openPanel(dailyBoard ? 'Daily leaderboard' : 'Arcade leaderboard',
      '<p class="fine">' + (dailyBoard ? 'Puzzle #' + dayNumber(date) : 'All time') + '</p>' +
      '<div id="rank-list" role="status">Loading scores…</div>' + form +
      '<button class="link" data-action="' + (run.done ? 'results">Back to results' : 'stats">Your stats') + '</button>');
    const list = $('rank-list');
    const headers = { apikey: SUPABASE_CONFIG.anonKey, Authorization: 'Bearer ' + SUPABASE_CONFIG.anonKey };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6500);
    if (canPost) {
      $('alias').value = postName || read('fallphabet-nickname', '');
      $('publish').onsubmit = event => {
        event.preventDefault();
        const name = $('alias').value.trim();
        if (name) rankings(name);
      };
    }
    try {
      if (postName && canPost) {
        $('publish').hidden = true;
        list.textContent = 'Posting score…';
        const top = run.rows.slice().sort((a,b) => b.score - a.score)[0];
        const data = { player_name: postName, score: run.score, words_used: run.rows.filter(r => r.word).length };
        Object.assign(data, dailyBoard
          ? { attempt_date: date, daily_seed: seed, highest_chain: 1, top_word: top.word, top_word_score: top.score }
          : { game_duration_seconds: Math.round(run.elapsed / 1000), max_chain_multiplier: run.chain });
        const result = await fetch(endpoint, { method: 'POST', signal: controller.signal,
          headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
        if (!result.ok) throw Error('Could not post score');
        run.published = true;
        save('fallphabet-nickname', postName);
        if (dailyBoard) save(storageKey, run);
      }
      const filters = dailyBoard ? '&daily_seed=eq.' + seed + '&attempt_date=eq.' + date : '';
      const result = await fetch(endpoint + '?select=player_name,score&order=score.desc&limit=10' + filters,
        { headers, signal: controller.signal });
      if (!result.ok) throw Error('Could not load rankings');
      const leaders = await result.json();
      list.textContent = leaders.length ? '' : 'No scores posted yet.';
      leaders.forEach((r, i) => {
        const line = document.createElement('div');
        line.className = 'line';
        const name = document.createElement('span');
        const score = document.createElement('strong');
        name.textContent = (i + 1) + '. ' + r.player_name;
        score.textContent = r.score;
        line.append(name, score);
        list.append(line);
      });
    } catch {
      list.textContent = postName && !run.published ? 'Couldn’t confirm your post. Your score is saved on this device.'
        : 'Rankings are offline. You can still play and share your score.';
      if (list.isConnected && $('publish') && !run.published) $('publish').hidden = false;
    } finally { clearTimeout(timeout); }
  }

  panel.addEventListener('click', e => {
    const action = e.target.closest('button')?.dataset.action;
    if (action === 'share') share();
    if (action === 'card') {
      const feedback = $('copy-feedback');
      scorecard(game).catch(() => { feedback.textContent = 'Couldn’t save the image. Try Share challenge.'; });
    }
    if (action === 'stats') showStats();
    if (action === 'rankings') rankings();
    if (action === 'results') showResults();
    if (action === 'breakdown') showBreakdown();
    if (action === 'close') panel.close();
    if (action === 'today') location.assign(location.pathname);
    if (action === 'practice') location.assign(location.pathname + '?practice=1');
    if (action === 'again') playAgain();
  });

  function openPanel(title, body) {
    stopClock();
    cancelDrag();
    if (isDaily()) save(storageKey, game);
    $('content').innerHTML = '<h2 id="panel-title">' + title + '</h2>' + body;
    if (!panel.open) panel.showModal();
    panel.scrollTop = 0;
  }
  function pause() {
    openPanel('Paused', '<p>' + (isDaily() ? 'Row ' + (game.rows.length + 1) + ' of 5' : 'Arcade') +
      ' · ' + game.score + ' points</p><button class="btn primary" data-action="close">Resume</button>');
  }
  panel.addEventListener('close', () => {
    if (game.started) startClock();
  });
  panel.querySelector('.close').onclick = () => panel.close();
  $('pause-btn').onclick = pause;
  $('again').onclick = playAgain;
  $('undo-btn').onclick = () => remove(game.selected.length - 1);
  $('lock').onclick = () => game.done ? showResults() : lock();
  $('audio').onclick = () => {
    soundOn = !soundOn;
    save('fallphabet-sound', soundOn);
    updateAudio();
    chime([440, 554]);
  };
  $('daily').onclick = () => practiceSeed ? location.assign(location.pathname) : setMode('daily');
  $('arcade').onclick = () => setMode('arcade');
  $('rules').onclick = () => showRules();
  $('stats').onclick = () => showStats();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.started && !panel.open) pause();
  });
  window.addEventListener('pagehide', () => {
    if (isDaily() && game.started) save(storageKey, daily);
  });
  window.addEventListener('storage', e => {
    if (e.key !== storageKey || !e.newValue || daily.done) return;
    const updated = readDaily();
    if (!updated || updated.rows.length <= daily.rows.length) return;
    Object.assign(daily, updated);
    if (!isDaily()) return;
    stopClock();
    cancelDrag();
    beginRow();
    if (daily.done) showResults();
    else if (daily.started) pause();
  });
  compact.addEventListener('change', updateHeading);

  document.addEventListener('keydown', event => {
    if (panel.open || event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
    if (event.key === 'Enter' && !event.target.matches('button:focus')) {
      event.preventDefault();
      $('lock').click();
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      $('undo-btn').click();
    } else if (event.key === 'Escape' && canPlay()) pause();
    else if (/^[a-z1-5]$/i.test(event.key) && isDaily() && canPlay()) {
      if (event.target.matches('button')) event.target.blur();
      if (!syncDaily()) return;
      const key = event.key.toUpperCase();
      const column = /[1-5]/.test(key) ? Number(key) - 1
        : columns.findIndex(lane => !lane.held && lane.letter === key);
      if (column >= 0) toggleColumn(column);
      else warn('Wait for a falling ' + key);
    }
  });

  updateAudio();
  setMode(challengeMode);
})();
