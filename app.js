// Card Shuffler Visualizer
(() => {
  const N = 52;
  // \uFE0E asks for plain text symbols; phones may otherwise draw these as emoji
  const SUITS = ['♠\uFE0E', '♥\uFE0E', '♦\uFE0E', '♣\uFE0E'];
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

  // Card ids 0..51: suit = floor(id / 13), rank = id % 13
  const cardName = (id) => `${RANKS[id % 13]}${SUITS[Math.floor(id / 13)]}`;
  const isRed = (id) => {
    const s = Math.floor(id / 13);
    return s === 1 || s === 2; // hearts, diamonds
  };

  const appEl = document.getElementById('app');
  const cardsEl = document.getElementById('cards');
  const originalEl = document.getElementById('original');
  const controlsEl = document.getElementById('controls');
  const historyEl = document.getElementById('history');
  const bestEl = document.getElementById('best');
  const button = document.getElementById('shuffle');
  const superButton = document.getElementById('super');

  let original = null; // arrangement from the initial shuffle
  let deck = null;     // current arrangement
  let count = 0;       // permutations compared with the original so far
  let recent = [];     // the last HISTORY permutations, newest first: { n, matches, deck }
  let best = null;     // the one with the most matches (the earliest, if tied)
  let superFrame = 0;  // pending animation frame while super shuffle runs, else 0
  let visibleRows = 1; // permutations that fit on the screen, set by fitRows
  let finishDeal = () => {}; // snaps the deal in progress (if any) to its end

  const HISTORY = 12;      // most permutations kept and shown
  const SUPER_BUDGET = 13; // ms of each frame that super shuffle spends computing
  const SUPER_REDRAW = 80; // ms between redraws of the rows during super shuffle
  const SUPER_FLICK = 35;  // ms between flicks during super shuffle

  // Animation timing (ms): last card lands at STAGGER * 51 + FLIGHT, about 2s
  const STAGGER = 31;
  const FLIGHT = 450;
  const GLIDE = 300;       // button moving from screen center to the top bar
  const MORPH = 380;       // card -> dot
  const MORPH_RIPPLE = 4;  // extra delay per column while morphing
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  // Fisher–Yates shuffle (in place, returns the array)
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i]; // faster than a destructuring swap in super shuffle
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function cardHTML(id, glow = false) {
    const rank = RANKS[id % 13];
    const suit = SUITS[Math.floor(id / 13)];
    return `<div class="card${isRed(id) ? ' red' : ''}${glow ? ' glow' : ''}" title="${cardName(id)}">` +
      `<span class="rank${rank === '10' ? ' ten' : ''}">${rank}</span><span>${suit}</span></div>`;
  }

  // One permutation row: cards for the newest, dots for the rest
  function rowHTML({ n, matches, deck: ids }, asCards, prefix = '') {
    const cells = Array.from(ids, (id, pos) => {
      const same = id === original[pos];
      return `<div class="cell">${asCards
        ? cardHTML(id, same)
        : `<div class="dot${same ? ' glow' : ''}" title="${cardName(id)}"></div>`}</div>`;
    }).join('');
    const text = `#${n.toLocaleString('en-US')}. ${matches} ${matches === 1 ? 'match' : 'matches'}`;
    return `<div class="row${asCards ? ' dealt' : ''}"><div class="track">${cells}</div>` +
      `<div class="label">${prefix}${text}</div></div>`;
  }

  function renderHistory() {
    historyEl.innerHTML = recent.slice(0, visibleRows)
      .map((entry, i) => rowHTML(entry, i === 0)).join('');
  }

  // Work out how many permutations fit on the screen, leaving room for the best match
  function fitRows() {
    // Measure one row of each kind, without ever painting them
    const sample = { n: 1, matches: 0, deck: original };
    historyEl.insertAdjacentHTML('beforeend', rowHTML(sample, true) + rowHTML(sample, false));
    const [dealt, dots] = [...historyEl.children].slice(-2).map((row) => {
      const { height } = row.getBoundingClientRect();
      row.remove();
      return height;
    });

    const px = (el, prop) => parseFloat(getComputedStyle(el)[prop]) || 0;
    const top = historyEl.getBoundingClientRect().top + window.scrollY;
    const bestHeight = dots + px(bestEl, 'marginTop') + px(bestEl, 'paddingTop') +
      px(bestEl, 'borderTopWidth');
    const room = window.innerHeight - top - dealt - bestHeight - px(appEl, 'paddingBottom');
    const dotRows = Math.floor(room / (dots + px(historyEl, 'rowGap')));
    visibleRows = Math.min(HISTORY, 1 + Math.max(0, dotRows));
  }

  function renderBest(entry) {
    bestEl.innerHTML = rowHTML(entry, false, '🥇 ');
    bestEl.classList.remove('hidden');
  }

  // --- Sound: a papery "flick" per card, synthesized with Web Audio ---

  let audio = null; // { ctx, out, noise }, created on the first click

  function getAudio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!audio && Ctx) {
      const ctx = new Ctx();
      const out = ctx.createGain();
      out.gain.value = 0.5;
      out.connect(ctx.destination);

      // 60ms of noise: a sharp attack, then a fast decay
      const noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.06), ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const t = i / ctx.sampleRate;
        data[i] = (Math.random() * 2 - 1) * Math.min(1, t / 0.002) * Math.exp(-t / 0.012);
      }
      audio = { ctx, out, noise };
    }
    return audio;
  }

  function playFlick({ ctx, out, noise }, when, pan) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2200 + Math.random() * 1800;
    filter.Q.value = 0.8;

    const gain = ctx.createGain();
    gain.gain.value = 0.7 + Math.random() * 0.3;

    src.connect(filter).connect(gain);
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      gain.connect(panner).connect(out);
    } else {
      gain.connect(out);
    }
    src.start(when);
    return src;
  }

  // Schedule one flick per card. Returns a function that silences the unplayed ones.
  function playDealSounds(startDelay) {
    const a = getAudio();
    if (!a) return () => {};
    const clickedAt = performance.now();
    const sources = [];
    let cancelled = false;

    // The context starts suspended, so schedule only once its clock is running
    a.ctx.resume().then(() => {
      if (cancelled) return;
      const elapsed = performance.now() - clickedAt;
      for (let i = 0; i < N; i++) {
        const wait = startDelay + i * STAGGER - elapsed;
        if (wait < -STAGGER) continue; // that card has already gone
        const pan = (i / (N - 1)) * 1.2 - 0.6; // follow the cards left to right
        sources.push(playFlick(a, a.ctx.currentTime + Math.max(0, wait) / 1000, pan));
      }
    }).catch(() => {}); // no audio device: deal silently

    return () => {
      cancelled = true;
      sources.forEach((src) => src.stop());
    };
  }

  // --- Animation ---

  // Fly a row's cards out of the button into their places, left to right
  // onDone runs once, when the last card has landed or the deal is cut short
  function deal(row, startDelay = 0, onDone = () => {}) {
    if (reducedMotion.matches) {
      onDone();
      return;
    }

    const from = button.getBoundingClientRect();
    const fromX = from.left + from.width / 2;
    const fromY = from.top + from.height / 2;
    const cards = [...row.querySelectorAll('.card')];
    const rects = cards.map((card) => card.getBoundingClientRect());

    const animations = cards.flatMap((card, i) => {
      const r = rects[i];
      const dx = fromX - (r.left + r.width / 2);
      const dy = fromY - (r.top + r.height / 2);
      const spin = (dx > 0 ? 1 : -1) * (50 + Math.random() * 60);
      const timing = { duration: FLIGHT, delay: startDelay + i * STAGGER, fill: 'backwards' };
      return [
        // Different easing on x and y bends the path into an arc; y overshoots, then settles
        card.animate(
          { translate: [`${dx}px 0`, '0 0'] },
          { ...timing, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }
        ),
        card.animate(
          {
            transform: [
              `translateY(${dy}px) rotate(${spin}deg) scale(0.7)`,
              'translateY(0) rotate(0deg) scale(1)',
            ],
          },
          { ...timing, easing: 'cubic-bezier(0.35, 1.45, 0.6, 1)' }
        ),
        // Stay hidden until it is this card's turn to leave
        card.animate({ opacity: [0, 1] }, { ...timing, duration: 40 }),
      ];
    });

    // Reveal the result once the last card has landed
    const reveal = row.querySelector('.label').animate(
      [{ opacity: 0 }, {}], // fade in to the label's own opacity
      { duration: 200, delay: startDelay + (N - 1) * STAGGER + FLIGHT, fill: 'backwards' }
    );
    animations.push(reveal);

    const stopSounds = playDealSounds(startDelay);
    const finish = () => {
      if (finishDeal !== finish) return; // already finished
      finishDeal = () => {};
      animations.forEach((animation) => animation.finish());
      stopSounds();
      onDone();
    };
    finishDeal = finish;
    reveal.onfinish = finish;
  }

  // Center of an element, relative to a container's top left corner
  function centerWithin(el, container) {
    const r = el.getBoundingClientRect();
    const c = container.getBoundingClientRect();
    return { x: r.left + r.width / 2 - c.left, y: r.top + r.height / 2 - c.top };
  }

  // Shrink a dealt row's cards into dots. The cards may be wrapped onto several
  // lines while the dots share one, so each also travels to its new place.
  function morphToDots(row) {
    const track = row.querySelector('.track');
    const cells = [...row.querySelectorAll('.cell')];
    const cards = cells.map((cell) => cell.firstElementChild);
    const trackHeight = track.offsetHeight;
    const centers = cards.map((card) => centerWithin(card, track));
    const before = cards.map((card) => {
      const cs = getComputedStyle(card);
      return {
        width: `${card.offsetWidth}px`,
        height: `${card.offsetHeight}px`,
        borderRadius: cs.borderTopLeftRadius,
        backgroundColor: cs.backgroundColor,
        color: cs.color,
        fontSize: cs.fontSize,
      };
    });

    row.classList.remove('dealt');
    cards.forEach((card) => {
      card.classList.remove('card', 'red');
      card.classList.add('dot');
    });

    if (reducedMotion.matches) {
      cards.forEach((card) => card.replaceChildren());
      return;
    }

    const easing = 'cubic-bezier(0.4, 0, 0.2, 1)';
    const moves = cells.map((cell, i) => {
      const now = centerWithin(cell, track);
      return `${centers[i].x - now.x}px ${centers[i].y - now.y}px`;
    });
    track.animate(
      { height: [`${trackHeight}px`, `${track.offsetHeight}px`] },
      { duration: MORPH, easing }
    );
    cards.forEach((card, i) => {
      const timing = { duration: MORPH, delay: i * MORPH_RIPPLE, easing, fill: 'backwards' };
      // Hold back the glowing dot's gradient so the background color can blend
      card.animate({ backgroundImage: ['none', 'none'] }, timing);
      card.animate({ translate: [moves[i], '0 0'] }, timing);
      card.animate([before[i], {}], timing).onfinish = () => card.replaceChildren();
    });
  }

  // --- Shuffles ---

  // Initial shuffle: show all 52 cards in one row at the top
  function firstShuffle() {
    deck = shuffle(Uint8Array.from({ length: N }, (_, i) => i));
    original = deck.slice();

    const before = button.getBoundingClientRect();
    cardsEl.innerHTML = Array.from(deck, (id) => cardHTML(id)).join('');
    originalEl.classList.remove('hidden');
    controlsEl.classList.remove('initial');
    const after = button.getBoundingClientRect();
    fitRows();

    deal(originalEl, GLIDE);

    // Glide the button from the middle of the screen to its place under the cards
    if (!reducedMotion.matches) {
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      controlsEl.animate(
        { transform: [`translate(${dx}px, ${dy}px)`, 'translate(0, 0)'] },
        { duration: GLIDE, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' }
      );
    }
  }

  // Shuffle the deck once more, count its matches and keep track of the best
  function nextPermutation() {
    shuffle(deck);
    count++;
    let matches = 0;
    for (let i = 0; i < N; i++) {
      if (deck[i] === original[i]) matches++;
    }
    if (!best || matches > best.matches) best = { n: count, matches, deck: deck.slice() };
    return matches;
  }

  // Same, and add the result to the recent history
  function recordPermutation() {
    const matches = nextPermutation();
    recent.unshift({ n: count, matches, deck: deck.slice() });
    if (recent.length > HISTORY) recent.pop();
  }

  // Shrink away rows that no longer fit, in step with the new row sliding in
  function dropOldRows() {
    const gap = getComputedStyle(historyEl).rowGap;
    const rows = [...historyEl.children].filter((row) => !row.classList.contains('leaving'));
    rows.slice(visibleRows).forEach((row) => {
      if (reducedMotion.matches) {
        row.remove();
        return;
      }
      row.classList.add('leaving');
      row.animate(
        {
          height: [`${row.offsetHeight}px`, '0px'],
          marginBottom: ['0px', `-${gap}`], // cancels the gap between rows
          opacity: [1, 0],
        },
        { duration: MORPH, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' }
      ).onfinish = () => row.remove();
    });
  }

  // Subsequent shuffles: shuffle the current deck and deal it on top of the history
  function reshuffle() {
    recordPermutation();

    // Newest permutation goes directly beneath the controls, pushing older ones lower
    const previous = historyEl.firstElementChild;
    historyEl.insertAdjacentHTML('afterbegin', rowHTML(recent[0], true));
    const row = historyEl.firstElementChild;

    if (previous) {
      if (!reducedMotion.matches) {
        // Slide the older rows down from where they were instead of jumping
        const shift = previous.offsetTop - row.offsetTop;
        previous.animate(
          { marginTop: [`${-shift}px`, '0px'] },
          { duration: MORPH, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }
        );
      }
      morphToDots(previous);
    }
    dropOldRows();

    const bestNow = best; // update the best match only once this deal is revealed
    deal(row, 0, () => renderBest(bestNow));
  }

  // --- Super shuffle: compute flat out, redrawing the latest rows now and then ---

  function drawSuper() {
    for (let i = 0; i < HISTORY; i++) recordPermutation();
    renderHistory();
    renderBest(best);
  }

  function startSuper() {
    if (original === null) firstShuffle();
    finishDeal();
    superButton.textContent = 'stop...';
    superButton.setAttribute('aria-pressed', 'true');

    const sound = getAudio();
    if (sound) sound.ctx.resume().catch(() => {});
    let lastFlick = 0;
    let lastDraw = 0;

    const tick = (now) => {
      const end = performance.now() + SUPER_BUDGET;
      do {
        for (let i = 0; i < 500; i++) nextPermutation();
      } while (performance.now() < end);

      if (now - lastDraw >= SUPER_REDRAW) {
        drawSuper();
        lastDraw = now;
      }

      if (sound && sound.ctx.state === 'running' && now - lastFlick >= SUPER_FLICK) {
        playFlick(sound, sound.ctx.currentTime, Math.random() * 1.2 - 0.6);
        lastFlick = now;
      }
      superFrame = requestAnimationFrame(tick);
    };
    superFrame = requestAnimationFrame(tick);
  }

  function stopSuper() {
    cancelAnimationFrame(superFrame);
    superFrame = 0;
    drawSuper(); // leave the very latest permutations on screen
    superButton.textContent = 'super shuffle';
    superButton.setAttribute('aria-pressed', 'false');
  }

  // Show more or fewer rows when the window is resized or the device is rotated
  window.addEventListener('resize', () => {
    if (original === null) return;
    const before = visibleRows;
    fitRows();
    if (visibleRows === before || recent.length === 0) return;
    finishDeal();
    renderHistory();
  });

  superButton.addEventListener('click', () => (superFrame ? stopSuper() : startSuper()));

  button.addEventListener('click', () => {
    if (superFrame) stopSuper();
    finishDeal(); // clicking mid-deal snaps the remaining cards into place
    if (original === null) {
      firstShuffle();
    } else {
      reshuffle();
    }
  });
})();
