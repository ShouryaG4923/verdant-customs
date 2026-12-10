/* ============================================================
   Verdant Customs — Christmas season
   - Seasonal styling (1 Dec – 5 Jan, or ?xmas=1 / ?xmas=0)
   - First-visit cinematic intro with an "enter" screen
   - Snowfall
   - A soft music-box score under the film, then a Spotify
     playlist player for the rest of the visit
   - Replay the intro with ?intro
   ============================================================ */
(() => {
  'use strict';

  if (window.__verdantXmasLoaded) return;
  window.__verdantXmasLoaded = true;

  const params = new URLSearchParams(location.search);
  const force = params.get('xmas');
  const now = new Date();
  const season = force === '1' ? true
    : force === '0' ? false
    : (now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 5));

  if (!season) return;

  document.documentElement.classList.add('xmas');
  window.VERDANT_XMAS = true;

  if (!document.querySelector('link[data-xmas]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/christmas.css?v=3';
    link.dataset.xmas = '1';
    document.head.appendChild(link);
  }

  const reduced = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const SEEN_KEY = 'verdant-xmas-intro-v3';
  const PLAYER_KEY = 'verdant-xmas-player-closed';

  /* ================= intro score ================= */
  /* A soft music-box arrangement of "Silent Night" (public domain).
     Low volume, low-passed and slow — it only plays under the film. */
  const NOTE_INDEX = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
  function freqOf(name) {
    const m = /^([A-G]#?)(-?\d)$/.exec(name);
    if (!m) return 0;
    const midi = (Number(m[2]) + 1) * 12 + NOTE_INDEX[m[1]];
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  const MELODY = [
    ['G4', 2], ['A4', 1], ['G4', 1], ['E4', 3],
    ['G4', 2], ['A4', 1], ['G4', 1], ['E4', 3],
    ['D5', 2], ['D5', 1], ['B4', 1], ['C5', 3],
    ['C5', 2], ['G4', 1], ['A4', 1], ['A4', 1], ['G4', 1], ['E4', 1],
    ['G4', 2], ['A4', 1], ['G4', 1], ['E4', 3],
    ['D5', 2], ['D5', 1], ['B4', 1], ['C5', 3],
    ['C5', 2], ['A4', 1], ['A4', 1], ['G4', 1], ['E4', 1], ['D4', 1],
    ['E4', 4],
  ];
  const BEAT = 60 / 74;
  const BAR = BEAT * 3;
  const CHORDS = [
    ['C3', 'E3', 'G3'],
    ['C3', 'E3', 'G3'],
    ['G2', 'B2', 'D3'],
    ['C3', 'E3', 'G3'],
    ['F2', 'A2', 'C3'],
    ['C3', 'E3', 'G3'],
    ['G2', 'B2', 'D3'],
    ['C3', 'E3', 'G3'],
  ];

  const TL = (() => {
    let t = 0;
    const events = [];
    for (const [note, beats] of MELODY) {
      const d = beats * BEAT;
      if (note) events.push({ t, dur: d, f: freqOf(note) });
      t += d;
    }
    return { events, total: t };
  })();

  const Music = {
    ctx: null,
    master: null,
    playing: false,
    level: 0.62,
    elapsed: 0,
    anchor: 0,
    nodes: [],
    stopTimer: 0,

    ensure() {
      if (this.ctx) return true;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      const ctx = new AC();

      const master = ctx.createGain();
      master.gain.value = this.level;

      const warm = ctx.createBiquadFilter();
      warm.type = 'lowpass';
      warm.frequency.value = 4200;
      warm.Q.value = 0.4;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -28;
      comp.knee.value = 26;
      comp.ratio.value = 3;
      comp.attack.value = 0.012;
      comp.release.value = 0.32;

      master.connect(warm);
      warm.connect(comp);
      comp.connect(ctx.destination);

      const conv = ctx.createConvolver();
      conv.buffer = this.impulse(ctx, 2.6, 2.2);
      const wet = ctx.createGain();
      wet.gain.value = 0.28;
      master.connect(conv);
      conv.connect(wet);
      wet.connect(ctx.destination);

      this.ctx = ctx;
      this.master = master;
      return true;
    },

    impulse(ctx, seconds, decay) {
      const rate = ctx.sampleRate;
      const len = Math.floor(rate * seconds);
      const buf = ctx.createBuffer(2, len, rate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
      return buf;
    },

    voice(f, when, dur) {
      const ctx = this.ctx;
      const g = ctx.createGain();
      const end = when + Math.max(0.75, Math.min(dur * 2.1, 2.6));
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(0.07, when + 0.028);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
      g.connect(this.master);

      // pure bell partials: fundamental, soft octave, a whisper of twelfth
      const parts = [
        { f, type: 'sine', gain: 1 },
        { f: f * 2, type: 'sine', gain: 0.16 },
        { f: f * 3, type: 'sine', gain: 0.025 },
      ];
      for (const part of parts) {
        const o = ctx.createOscillator();
        const og = ctx.createGain();
        o.type = part.type;
        o.frequency.setValueAtTime(part.f, when);
        og.gain.value = part.gain;
        o.connect(og);
        og.connect(g);
        o.start(when);
        o.stop(end + 0.08);
        this.nodes.push(o);
      }
    },

    pad(freqs, when, dur) {
      const ctx = this.ctx;
      const g = ctx.createGain();
      const attack = 0.85;
      const release = 1.2;
      const peak = 0.02;
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(peak, when + attack);
      g.gain.setValueAtTime(peak, Math.max(when + attack, when + dur - release));
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur + release);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 760;
      g.connect(lp);
      lp.connect(this.master);
      for (const f of freqs) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f, when);
        o.connect(g);
        o.start(when);
        o.stop(when + dur + release + 0.08);
        this.nodes.push(o);
      }
    },

    schedule(from) {
      const ctx = this.ctx;
      const base = ctx.currentTime + 0.08;
      this.nodes = [];
      for (const ev of TL.events) {
        if (ev.t + ev.dur <= from) continue;
        this.voice(ev.f, base + Math.max(0, ev.t - from), ev.dur);
      }
      let i = 0;
      const total = TL.events.length ? TL.events[TL.events.length - 1].t + 4 * BEAT : 0;
      for (let t = 0; t < total; t += BAR, i++) {
        if (t + BAR <= from) continue;
        this.pad(CHORDS[i % CHORDS.length].map(freqOf), base + Math.max(0, t - from), BAR);
      }
    },

    async play() {
      if (this.playing) return;
      if (!this.ensure()) return;
      try { await this.ctx.resume(); } catch (_) {}
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.15);
      this.schedule(0);
      this.anchor = this.ctx.currentTime;
      this.playing = true;
      clearTimeout(this.stopTimer);
    },

    pause() {
      if (!this.ctx) return;
      this.playing = false;
      clearTimeout(this.stopTimer);
      this.stopNodes();
      try { this.ctx.suspend(); } catch (_) {}
    },

    toggle() {
      if (this.playing) this.pause();
      else this.play();
    },

    /** Lower the score so a chosen Spotify track takes the foreground. */
    duck() {
      if (!this.ctx) return;
      this.master.gain.setTargetAtTime(0.12, this.ctx.currentTime, 0.35);
    },

    unduck() {
      if (!this.ctx || !this.playing) return;
      this.master.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.5);
    },

    /** Fade the score out and stop it once the film finishes. */
    fadeOut(seconds = 1.6) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setValueAtTime(this.master.gain.value || this.level, t);
      this.master.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
      clearTimeout(this.stopTimer);
      this.stopTimer = setTimeout(() => this.pause(), seconds * 1000 + 120);
    },

    stopNodes() {
      const ctx = this.ctx;
      if (!ctx) return;
      for (const n of this.nodes) { try { n.stop(ctx.currentTime); } catch (_) {} }
      this.nodes = [];
    },
  };

  /* ================= Spotify ================= */
  const SPOTIFY = {
    title: 'Verdant Christmas',
    playlists: [
      { key: 'hits', name: 'Christmas Hits', note: 'The big ones', id: '37i9dQZF1DX0Yxoavh5qJV' },
      { key: 'classics', name: 'Christmas Classics', note: 'Bing & co.', id: '37i9dQZF1DX6R7QUWePReA' },
      { key: 'jazz', name: 'Christmas Jazz', note: 'Warm & low', id: '37i9dQZF1DX5D4gDh3HAsM' },
      { key: 'cozy', name: 'Cozy Christmas Jazz', note: 'Dinner-table calm', id: '37i9dQZF1DWU0r6G8OGirN' },
    ],
  };
  const SPOTIFY_KEY = 'verdant-xmas-spotify';
  const SPOTIFY_LIST_KEY = 'verdant-xmas-spotify-list';
  const SPOTIFY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.6 14.42a.75.75 0 0 1-1.03.25c-2.82-1.72-6.37-2.11-10.55-1.16a.75.75 0 0 1-.33-1.46c4.57-1.04 8.5-.6 11.66 1.34.35.22.46.68.25 1.03zm1.23-2.74a.94.94 0 0 1-1.29.31c-3.23-1.98-8.15-2.56-11.97-1.4a.94.94 0 1 1-.55-1.8c4.37-1.32 9.8-.68 13.5 1.6.44.27.58.85.31 1.29zm.1-2.85C14.07 8.5 7.9 8.29 4.2 9.41a1.12 1.12 0 1 1-.65-2.15C7.8 6 14.6 6.24 19.05 8.87a1.12 1.12 0 0 1-1.12 1.94z"/></svg>';
  const CLOSE_PATH = '<path d="M18.3 5.7a1 1 0 0 0-1.4 0L12 10.6 7.1 5.7a1 1 0 1 0-1.4 1.4L10.6 12l-4.9 4.9a1 1 0 1 0 1.4 1.4L12 13.4l4.9 4.9a1 1 0 0 0 1.4-1.4L13.4 12l4.9-4.9a1 1 0 0 0 0-1.4z"/>';

  let spotifyEl = null;
  let spotifyPill = null;
  let spotifyList = 0;

  try {
    const saved = Number(localStorage.getItem(SPOTIFY_LIST_KEY));
    if (Number.isInteger(saved) && saved >= 0 && saved < SPOTIFY.playlists.length) spotifyList = saved;
  } catch (_) {}

  function spotifyEmbed(list) {
    return 'https://open.spotify.com/embed/playlist/' + list.id +
      '?utm_source=generator&theme=0';
  }

  function spotifyLink(list) {
    return 'https://open.spotify.com/playlist/' + list.id;
  }

  function buildSpotify() {
    if (spotifyEl) return spotifyEl;

    spotifyEl = document.createElement('aside');
    spotifyEl.className = 'xmas-spotify';
    spotifyEl.id = 'xmasSpotify';
    spotifyEl.setAttribute('aria-label', 'Verdant Christmas music on Spotify');
    spotifyEl.innerHTML = `
      <div class="xs-top">
        <div class="xs-id">
          <span class="xs-mark">${SPOTIFY_ICON}</span>
          <div><b>${SPOTIFY.title}</b><span>Playing from Spotify</span></div>
        </div>
        <div class="xs-tools">
          <a class="xs-open" id="xsOpen" href="#" target="_blank" rel="noopener">Open Spotify</a>
          <button class="xs-x" id="xsClose" type="button" aria-label="Close music player">
            <svg viewBox="0 0 24 24">${CLOSE_PATH}</svg>
          </button>
        </div>
      </div>
      <div class="xs-lists" id="xsLists" role="tablist" aria-label="Christmas playlists"></div>
      <div class="xs-frame">
        <iframe id="xsFrame" title="Spotify player" loading="lazy"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe>
      </div>
      <p class="xs-note">Pick a playlist, press play in the player. Playback stays inside Spotify.</p>`;
    document.body.appendChild(spotifyEl);

    const lists = spotifyEl.querySelector('#xsLists');
    SPOTIFY.playlists.forEach((list, i) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'xs-chip';
      chip.dataset.i = String(i);
      chip.setAttribute('role', 'tab');
      chip.innerHTML = `<b>${list.name}</b><span>${list.note}</span>`;
      chip.addEventListener('click', () => choosePlaylist(i));
      lists.appendChild(chip);
    });

    spotifyEl.querySelector('#xsClose').addEventListener('click', closeSpotify);

    const frame = spotifyEl.querySelector('#xsFrame');
    frame.addEventListener('load', () => frame.parentElement.classList.add('ready'));

    // A press inside the player means the visitor is using Spotify:
    // let their track lead and keep our score quiet.
    spotifyEl.addEventListener('pointerdown', () => Music.duck(), { once: true });

    choosePlaylist(spotifyList);
    return spotifyEl;
  }

  function choosePlaylist(index) {
    const list = SPOTIFY.playlists[index];
    if (!list || !spotifyEl) return;
    spotifyList = index;
    const frame = spotifyEl.querySelector('#xsFrame');
    if (frame && frame.getAttribute('src') !== spotifyEmbed(list)) {
      frame.parentElement.classList.remove('ready');
      frame.setAttribute('src', spotifyEmbed(list));
    }
    const open = spotifyEl.querySelector('#xsOpen');
    if (open) open.href = spotifyLink(list);
    spotifyEl.querySelectorAll('.xs-chip').forEach(chip => {
      const on = Number(chip.dataset.i) === index;
      chip.setAttribute('aria-selected', on ? 'true' : 'false');
      chip.tabIndex = on ? 0 : -1;
    });
    try { localStorage.setItem(SPOTIFY_LIST_KEY, String(index)); } catch (_) {}
  }

  function showPill() {
    if (spotifyPill) {
      spotifyPill.classList.add('in');
      return;
    }
    spotifyPill = document.createElement('button');
    spotifyPill.type = 'button';
    spotifyPill.className = 'xmas-spotify-pill';
    spotifyPill.id = 'xmasSpotifyPill';
    spotifyPill.innerHTML = `${SPOTIFY_ICON}<span>Christmas music</span>`;
    spotifyPill.addEventListener('click', openSpotify);
    document.body.appendChild(spotifyPill);
    requestAnimationFrame(() => spotifyPill && spotifyPill.classList.add('in'));
  }

  function hidePill() {
    if (!spotifyPill) return;
    spotifyPill.classList.remove('in');
  }

  function openSpotify() {
    buildSpotify();
    spotifyEl.classList.add('in');
    hidePill();
    Music.duck();
  }

  function closeSpotify() {
    try { sessionStorage.setItem(SPOTIFY_KEY, '1'); } catch (_) {}
    if (spotifyEl) spotifyEl.classList.remove('in');
    showPill();
    Music.unduck();
  }

  function showPlayer(auto = true) {
    try {
      if (sessionStorage.getItem(SPOTIFY_KEY) === '1') {
        showPill();
        return;
      }
    } catch (_) {}
    if (auto) openSpotify();
    else showPill();
  }

  /* ================= intro ================= */
  let introEl = null;
  let introTimers = [];

  function clearIntroTimers() {
    for (const id of introTimers) clearTimeout(id);
    introTimers = [];
  }

  /* Live countdown to 25 December, local time. */
  function christmasTarget() {
    const now = new Date();
    let target = new Date(now.getFullYear(), 11, 25, 0, 0, 0, 0);
    if (now.getTime() >= target.getTime()) {
      target = new Date(now.getFullYear() + 1, 11, 25, 0, 0, 0, 0);
    }
    return target;
  }

  function startCountdown() {
    if (!introEl) return;
    const nodes = [...introEl.querySelectorAll('[data-cd]')];
    if (!nodes.length) return;
    const target = christmasTarget();
    const pad = n => String(n).padStart(2, '0');

    const paint = () => {
      let ms = Math.max(0, target.getTime() - Date.now());
      const days = Math.floor(ms / 86400000); ms -= days * 86400000;
      const hours = Math.floor(ms / 3600000); ms -= hours * 3600000;
      const mins = Math.floor(ms / 60000); ms -= mins * 60000;
      const secs = Math.floor(ms / 1000);
      const values = { days, hours, mins, secs };
      for (const node of nodes) {
        const key = node.getAttribute('data-cd');
        if (key in values) node.textContent = pad(values[key]);
      }
      introTimers.push(setTimeout(paint, 1000));
    };
    paint();
  }

  function buildIntro() {
    if (introEl) return;
    clearIntroTimers();

    introEl = document.createElement('div');
    introEl.className = 'xmas-intro';
    introEl.id = 'xmasIntro';
    introEl.setAttribute('role', 'dialog');
    introEl.setAttribute('aria-label', 'Merry Christmas from Verdant Customs');
    introEl.innerHTML = `
      <div class="xi-glow" aria-hidden="true"></div>
      <div class="xi-enter" id="xiEnter">
        <div class="xi-logo"><img src="/assets/logo-square.png" alt="Verdant Customs"></div>
        <p class="xi-kicker">Verdant Customs presents</p>
        <h1 class="xi-title">Merry <span>Christmas</span></h1>
        <p class="xi-sub">A little Christmas story before you step inside.</p>
        <div class="xi-count" id="xiCount" aria-label="Time until Christmas">
          <div class="xi-cd"><b data-cd="days">--</b><span>days</span></div>
          <div class="xi-cd"><b data-cd="hours">--</b><span>hrs</span></div>
          <div class="xi-cd"><b data-cd="mins">--</b><span>min</span></div>
          <div class="xi-cd"><b data-cd="secs">--</b><span>sec</span></div>
        </div>
        <div class="xi-actions">
          <button class="xi-btn primary" id="xiStart" type="button">Enter with music</button>
          <button class="xi-btn" id="xiSilent" type="button">Continue without sound</button>
        </div>
        <p class="xi-hint">Soft score during the film · Spotify playlists after</p>
      </div>
      <div class="xi-scenes" id="xiScenes" hidden>
        <section class="xi-scene on" data-i="0" style="opacity:1;transform:none">
          <div class="xi-frame">
            <video class="xi-video" id="xiVideo" src="/assets/verdant-christmas-story.mp4" poster="/assets/verdant-christmas-story.jpg" playsinline preload="none"></video>
          </div>
        </section>
      </div>
      <button class="xi-skip" id="xiSkip" type="button">Skip intro <span>Esc</span></button>`;
    document.body.appendChild(introEl);

    introEl.querySelector('#xiStart').onclick = () => {
      const usingSpotify = !!(spotifyEl && spotifyEl.classList.contains('in'));
      if (!usingSpotify) Music.play();
      runScenes();
    };
    introEl.querySelector('#xiSilent').onclick = () => runScenes();
    introEl.querySelector('#xiSkip').onclick = closeIntro;
    startCountdown();

    document.addEventListener('keydown', onIntroKey);
    setTimeout(() => {
      const btn = introEl && introEl.querySelector('#xiStart');
      if (btn) btn.focus({ preventScroll: true });
    }, 300);
  }

  function onIntroKey(e) {
    if (!introEl) return;
    if (e.key === 'Escape') closeIntro();
  }

  function runScenes() {
    if (!introEl) return;
    const enter = introEl.querySelector('#xiEnter');
    const scenes = introEl.querySelector('#xiScenes');
    if (!scenes || !scenes.hidden) return;
    if (enter) enter.hidden = true;
    scenes.hidden = false;
    scenes.setAttribute('aria-hidden', 'false');

    const video = scenes.querySelector('#xiVideo');
    if (video) {
      video.currentTime = 0;
      video.play().catch(() => {});
      video.onended = () => closeIntro();
    }

    // fallback timer in case video doesn't fire onended or is unsupported
    introTimers.push(setTimeout(closeIntro, 29500));
  }

  function closeIntro() {
    clearIntroTimers();
    document.removeEventListener('keydown', onIntroKey);
    try { localStorage.setItem(SEEN_KEY, '1'); } catch (_) {}
    if (introEl) {
      const node = introEl;
      introEl = null;
      node.classList.add('out');
      setTimeout(() => node.remove(), 800);
    }
    Music.fadeOut(1.8);
    showPlayer();
  }

  /* ================= snow ================= */
  function startSnow() {
    if (reduced) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'xmas-snow';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let W = 0, H = 0, flakes = [];
    const DPR = Math.min(2, window.devicePixelRatio || 1);

    function resize() {
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = Math.floor(W * DPR);
      canvas.height = Math.floor(H * DPR);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      const count = Math.max(28, Math.min(90, Math.floor((W * H) / 22000)));
      flakes = Array.from({ length: count }, () => ({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 0.7 + Math.random() * 1.9,
        s: 8 + Math.random() * 26,
        d: (Math.random() - 0.5) * 14,
        a: 0.25 + Math.random() * 0.55,
        p: Math.random() * Math.PI * 2,
      }));
    }

    let last = performance.now();
    function frame(t) {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      ctx.clearRect(0, 0, W, H);
      for (const f of flakes) {
        f.p += dt * 0.7;
        f.y += f.s * dt;
        f.x += Math.sin(f.p) * f.d * dt;
        if (f.y - f.r > H) { f.y = -f.r * 2; f.x = Math.random() * W; }
        if (f.x < -6) f.x = W + 6;
        if (f.x > W + 6) f.x = -6;
        ctx.beginPath();
        ctx.fillStyle = 'rgba(255,255,255,' + f.a + ')';
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(frame);
    }

    resize();
    window.addEventListener('resize', resize);
    requestAnimationFrame(frame);
  }

  /* ================= boot ================= */
  startSnow();

  let seen = false;
  try { seen = localStorage.getItem(SEEN_KEY) === '1'; } catch (_) {}
  const replay = params.has('intro');

  if (!reduced && (replay || !seen)) {
    buildIntro();
  } else {
    showPlayer(false);
  }
})();
