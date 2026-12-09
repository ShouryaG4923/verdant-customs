/* ============================================================
   Verdant Customs — Christmas season
   - Seasonal styling (1 Dec – 5 Jan, or ?xmas=1 / ?xmas=0)
   - First-visit cinematic intro with an "enter" screen
   - Snowfall
   - Mini music player playing an original synth medley of
     public-domain carols (no licensed recordings required)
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
    link.href = '/christmas.css?v=2';
    link.dataset.xmas = '1';
    document.head.appendChild(link);
  }

  const reduced = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const SEEN_KEY = 'verdant-xmas-intro-v2';
  const PLAYER_KEY = 'verdant-xmas-player-closed';

  /* ================= music ================= */
  const NOTE_INDEX = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
  function freqOf(name) {
    const m = /^([A-G]#?)(-?\d)$/.exec(name);
    if (!m) return 0;
    const midi = (Number(m[2]) + 1) * 12 + NOTE_INDEX[m[1]];
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  const CAROLS = [
    {
      name: 'Jingle Bells',
      notes: [
        ['E4', 1], ['E4', 1], ['E4', 2], ['E4', 1], ['E4', 1], ['E4', 2],
        ['E4', 1], ['G4', 1], ['C4', 1.5], ['D4', .5], ['E4', 4],
        ['F4', 1], ['F4', 1], ['F4', 1.5], ['F4', .5], ['F4', 1], ['E4', 1],
        ['E4', 1], ['E4', .5], ['E4', .5], ['E4', 1], ['D4', 1], ['D4', 1], ['E4', 1], ['D4', 1], ['G4', 2],
      ],
    },
    {
      name: 'Deck the Halls',
      notes: [
        ['G4', 1], ['F4', 1], ['E4', 1], ['D4', 1], ['C4', 1], ['D4', 1], ['E4', 1], ['C4', 1],
        ['D4', 1], ['E4', 1], ['F4', 1], ['D4', 1], ['E4', 1], ['F4', 1], ['G4', 1], ['E4', 1],
        ['C4', 1], ['C4', 1], ['D4', 1], ['E4', 1], ['D4', 1], ['C4', 1], ['D4', 1], ['E4', 1],
        ['F4', 1], ['D4', 1], ['E4', 1], ['F4', 1], ['G4', 1], ['E4', 1], ['C5', 2],
      ],
    },
    {
      name: 'We Wish You a Merry Christmas',
      notes: [
        ['G4', 1], ['G4', .5], ['A4', .5], ['G4', 1], ['C5', 1], ['B4', 2],
        ['G4', 1], ['G4', .5], ['A4', .5], ['G4', 1], ['D5', 1], ['C5', 2],
        ['G4', 1], ['G4', .5], ['A4', .5], ['G4', 1], ['C5', 1], ['B4', 1], ['A4', 1],
        ['F4', 1], ['F4', .5], ['G4', .5], ['E4', 1], ['C4', 1], ['D4', 1], ['E4', 1],
        ['D4', 1], ['D4', .5], ['E4', .5], ['D4', 1], ['G4', 1], ['F#4', 1], ['G4', 2],
      ],
    },
    {
      name: 'Silent Night',
      notes: [
        ['G4', 2], ['A4', 1], ['G4', 1], ['E4', 3], ['G4', 2], ['A4', 1], ['G4', 1], ['E4', 3],
        ['D5', 2], ['D5', 1], ['B4', 1], ['C5', 2], ['C5', 1], ['G4', 1], ['A4', 2], ['A4', 1], ['G4', 1], ['E4', 1], ['D4', 1], ['E4', 2],
        ['G4', 2], ['A4', 1], ['G4', 1], ['E4', 3], ['G4', 2], ['A4', 1], ['G4', 1], ['E4', 3],
        ['D5', 2], ['D5', 1], ['B4', 1], ['C5', 2], ['C5', 1], ['G4', 1], ['A4', 2], ['A4', 1], ['G4', 1], ['E4', 1], ['D4', 1], ['E4', 2],
      ],
    },
  ];

  const BEAT = 60 / 112;
  const GAP = 1.5;
  const CHORDS = [
    ['C3', 'E3', 'G3'],
    ['G2', 'B2', 'D3'],
    ['A2', 'C3', 'E3'],
    ['F2', 'A2', 'C3'],
  ];

  const TL = (() => {
    let t = 0;
    const events = [];
    const sections = [];
    for (const carol of CAROLS) {
      sections.push({ name: carol.name, t });
      for (const [note, beats] of carol.notes) {
        const d = beats * BEAT;
        if (note) events.push({ t, dur: d, f: freqOf(note) });
        t += d;
      }
      t += GAP;
    }
    return { events, sections, total: t };
  })();

  const Music = {
    ctx: null,
    master: null,
    playing: false,
    muted: false,
    elapsed: 0,
    anchor: 0,
    timer: 0,
    nodes: [],

    ensure() {
      if (this.ctx) return true;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      const ctx = new AC();
      const master = ctx.createGain();
      master.gain.value = 0.85;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 22;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.22;
      master.connect(comp);
      comp.connect(ctx.destination);
      const conv = ctx.createConvolver();
      conv.buffer = this.impulse(ctx, 2.4, 2.8);
      const wet = ctx.createGain();
      wet.gain.value = 0.36;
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
      const end = when + Math.max(0.22, Math.min(dur * 1.9, 1.9));
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(0.16, when + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
      g.connect(this.master);

      const o1 = ctx.createOscillator();
      o1.type = 'triangle';
      o1.frequency.setValueAtTime(f, when);
      const o2 = ctx.createOscillator();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(f * 2, when);
      const g2 = ctx.createGain();
      g2.gain.value = 0.22;
      const o3 = ctx.createOscillator();
      o3.type = 'sine';
      o3.frequency.setValueAtTime(f * 3, when);
      const g3 = ctx.createGain();
      g3.gain.value = 0.07;
      o1.connect(g);
      o2.connect(g2); g2.connect(g);
      o3.connect(g3); g3.connect(g);
      for (const o of [o1, o2, o3]) { o.start(when); o.stop(end + 0.06); this.nodes.push(o); }
    },

    pad(freqs, when, dur) {
      const ctx = this.ctx;
      const g = ctx.createGain();
      const attack = 0.5;
      const release = 0.75;
      const peak = 0.032;
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(peak, when + attack);
      g.gain.setValueAtTime(peak, Math.max(when + attack, when + dur - release));
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur + release);
      g.connect(this.master);
      for (const f of freqs) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f, when);
        o.connect(g);
        o.start(when);
        o.stop(when + dur + release + 0.06);
        this.nodes.push(o);
      }
    },

    schedule(from) {
      const ctx = this.ctx;
      const base = ctx.currentTime + 0.06;
      this.nodes = [];
      for (const ev of TL.events) {
        if (ev.t + ev.dur <= from) continue;
        this.voice(ev.f, base + Math.max(0, ev.t - from), ev.dur);
      }
      const bar = 4 * BEAT;
      let i = 0;
      for (let t = 0; t < TL.total; t += bar, i++) {
        if (t + bar <= from) continue;
        const chord = CHORDS[i % CHORDS.length].map(freqOf);
        this.pad(chord, base + Math.max(0, t - from), Math.min(bar, TL.total - t));
      }
    },

    async play() {
      if (this.playing) return;
      if (!this.ensure()) return;
      try { await this.ctx.resume(); } catch (_) {}
      if (this.elapsed >= TL.total - 0.25) this.elapsed = 0;
      this.schedule(this.elapsed);
      this.anchor = this.ctx.currentTime - this.elapsed;
      this.playing = true;
      this.armEnd();
      startTick();
      paintPlay();
    },

    pause() {
      if (!this.playing || !this.ctx) return;
      this.elapsed = this.now();
      this.playing = false;
      clearTimeout(this.timer);
      this.stopNodes();
      try { this.ctx.suspend(); } catch (_) {}
      paintPlay();
    },

    toggle() {
      if (this.playing) this.pause();
      else this.play();
    },

    now() {
      if (!this.ctx || !this.playing) return this.elapsed;
      return Math.min(TL.total, Math.max(0, this.ctx.currentTime - this.anchor));
    },

    stopNodes() {
      const ctx = this.ctx;
      if (!ctx) return;
      for (const n of this.nodes) { try { n.stop(ctx.currentTime); } catch (_) {} }
      this.nodes = [];
    },

    armEnd() {
      clearTimeout(this.timer);
      const remain = Math.max(0, TL.total - this.now());
      this.timer = setTimeout(() => {
        if (!this.playing) return;
        this.stopNodes();
        this.playing = false;
        this.elapsed = 0;
        this.play();
      }, remain * 1000 + 500);
    },

    setMuted(m) {
      this.muted = m;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(m ? 0.0001 : 0.85, this.ctx.currentTime, 0.03);
      }
    },

    sectionAt(t) {
      let name = TL.sections[0] ? TL.sections[0].name : '';
      for (const s of TL.sections) if (t >= s.t) name = s.name;
      return name;
    },
  };

  /* ================= player UI ================= */
  const PLAY_PATH = '<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/>';
  const PAUSE_PATH = '<rect x="6" y="5" width="4.2" height="14" rx="1.3"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.3"/>';

  let playerEl = null;
  let tickRaf = 0;

  function paintPlay() {
    if (!playerEl) return;
    const btn = playerEl.querySelector('#xpPlay');
    btn.innerHTML = '<svg viewBox="0 0 24 24">' + (Music.playing ? PAUSE_PATH : PLAY_PATH) + '</svg>';
    btn.setAttribute('aria-label', Music.playing ? 'Pause Christmas music' : 'Play Christmas music');
  }

  function startTick() {
    if (tickRaf) return;
    const loop = () => {
      if (!playerEl || !Music.playing) { tickRaf = 0; return; }
      const e = Music.now();
      const bar = playerEl.querySelector('#xpBar');
      if (bar) bar.style.width = (e / TL.total * 100).toFixed(2) + '%';
      const sub = playerEl.querySelector('#xpSub');
      if (sub) {
        const name = Music.sectionAt(e);
        if (sub.textContent !== name) sub.textContent = name;
      }
      tickRaf = requestAnimationFrame(loop);
    };
    tickRaf = requestAnimationFrame(loop);
  }

  function showPlayer() {
    if (playerEl) return;
    try { if (sessionStorage.getItem(PLAYER_KEY) === '1') return; } catch (_) {}

    playerEl = document.createElement('div');
    playerEl.className = 'xmas-player';
    playerEl.id = 'xmasPlayer';
    playerEl.innerHTML = `
      <button class="xp-play" id="xpPlay" aria-label="Play Christmas music">
        <svg viewBox="0 0 24 24">${PLAY_PATH}</svg>
      </button>
      <div class="xp-meta">
        <b>Verdant Christmas Medley</b>
        <span id="xpSub">Jingle Bells · Deck the Halls · We Wish You…</span>
        <div class="xp-bar"><i id="xpBar"></i></div>
      </div>
      <button class="xp-icon" id="xpMute" aria-label="Mute" title="Mute">
        <svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2-3.74v7.48A4.5 4.5 0 0 0 16.5 12z"/></svg>
      </button>
      <button class="xp-icon" id="xpReplay" aria-label="Replay intro" title="Replay intro">
        <svg viewBox="0 0 24 24"><path d="M12 5V2L7 6l5 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z"/></svg>
      </button>
      <button class="xp-icon" id="xpClose" aria-label="Close player" title="Close">
        <svg viewBox="0 0 24 24"><path d="M18.3 5.7a1 1 0 0 0-1.4 0L12 10.6 7.1 5.7a1 1 0 1 0-1.4 1.4L10.6 12l-4.9 4.9a1 1 0 1 0 1.4 1.4L12 13.4l4.9 4.9a1 1 0 0 0 1.4-1.4L13.4 12l4.9-4.9a1 1 0 0 0 0-1.4z"/></svg>
      </button>`;
    document.body.appendChild(playerEl);
    requestAnimationFrame(() => playerEl && playerEl.classList.add('in'));

    playerEl.querySelector('#xpPlay').onclick = () => Music.toggle();
    playerEl.querySelector('#xpMute').onclick = (ev) => {
      const b = ev.currentTarget;
      Music.setMuted(!Music.muted);
      b.classList.toggle('off', Music.muted);
      b.title = Music.muted ? 'Unmute' : 'Mute';
      b.setAttribute('aria-label', b.title);
    };
    playerEl.querySelector('#xpReplay').onclick = () => {
      closePlayer(false);
      buildIntro(true);
    };
    playerEl.querySelector('#xpClose').onclick = () => {
      try { sessionStorage.setItem(PLAYER_KEY, '1'); } catch (_) {}
      closePlayer(true);
    };
    paintPlay();
    if (Music.playing) startTick();
  }

  function closePlayer(stop) {
    if (stop) Music.pause();
    const node = playerEl;
    playerEl = null;
    if (node) {
      node.classList.remove('in');
      setTimeout(() => node.remove(), 500);
    }
    if (tickRaf) { cancelAnimationFrame(tickRaf); tickRaf = 0; }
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
        <p class="xi-sub">A Christmas countdown before you step inside.</p>
        <div class="xi-count" id="xiCount" aria-label="Time until Christmas">
          <div class="xi-cd"><b data-cd="days">--</b><span>days</span></div>
          <div class="xi-cd"><b data-cd="hours">--</b><span>hrs</span></div>
          <div class="xi-cd"><b data-cd="mins">--</b><span>min</span></div>
          <div class="xi-cd"><b data-cd="secs">--</b><span>sec</span></div>
        </div>
        <div class="xi-actions">
          <button class="xi-btn primary" id="xiStart" type="button">Enter with sound</button>
          <button class="xi-btn" id="xiSilent" type="button">Continue without sound</button>
        </div>
        <p class="xi-hint">Best with headphones · replay any time</p>
      </div>
      <div class="xi-scenes" id="xiScenes" hidden>
        <section class="xi-scene on" data-i="0" style="opacity:1;transform:none">
          <div class="xi-frame">
            <video class="xi-video" id="xiVideo" src="/assets/verdant-christmas-countdown.mp4" poster="/assets/verdant-christmas-countdown.jpg" playsinline preload="auto"></video>
            <div class="xi-live" aria-hidden="true">
              <div class="xi-cd"><b data-cd="days">--</b><span>days</span></div>
              <div class="xi-cd"><b data-cd="hours">--</b><span>hrs</span></div>
              <div class="xi-cd"><b data-cd="mins">--</b><span>min</span></div>
              <div class="xi-cd"><b data-cd="secs">--</b><span>sec</span></div>
            </div>
          </div>
        </section>
      </div>
      <button class="xi-skip" id="xiSkip" type="button">Skip intro <span>Esc</span></button>`;
    document.body.appendChild(introEl);

    introEl.querySelector('#xiStart').onclick = () => {
      Music.play();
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
    introTimers.push(setTimeout(closeIntro, 17000));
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
    showPlayer();
  }
})();
