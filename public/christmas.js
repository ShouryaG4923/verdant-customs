/* ============================================================
   Verdant Customs — Christmas season
   - Seasonal styling (1 Dec – 5 Jan, or ?xmas=1 / ?xmas=0)
   - First-visit cinematic intro: a short, silent story about
     ordering a Christmas uniform: the order, the DM, the ref,
     "bet", fast delivery. Auto-starts, no sound, skippable.
   - Snowfall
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
    link.href = '/christmas.css?v=18';
    link.dataset.xmas = '1';
    document.head.appendChild(link);
  }

  const reduced = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const SEEN_KEY = 'verdant-xmas-intro-v5';
  const TOTAL = 24000;

  /* ================= garments ================= */
  // Drawn flat on purpose: clean product art, never a low-poly person.
  function shirtSvg() {
    return `
      <svg class="xi-gar xi-gar-shirt" viewBox="0 0 120 132" aria-hidden="true">
        <path d="M42 12 L20 22 L10 54 L28 61 L34 50 L34 118 Q60 124 86 118 L86 50 L92 61 L110 54 L100 22 L78 12 Q60 30 42 12 Z"
              fill="#1d5a3d" stroke="#e6c061" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M42 12 Q60 33 78 12" fill="none" stroke="#f3e3b0" stroke-width="2.2"/>
        <path d="M42 12 L50 25 L60 31 L70 25 L78 12" fill="#0e2b1c" stroke="#e6c061" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M35 100 Q60 106 85 100" fill="none" stroke="#e6c061" stroke-width="2" opacity=".65"/>
        <path d="M14 50 L27 56" stroke="#ffe6a3" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M106 50 L93 56" stroke="#ffe6a3" stroke-width="1.5" stroke-linecap="round"/>
        <g transform="translate(60 73)" stroke="#ffe6a3" stroke-width="1.4" stroke-linecap="round" opacity=".95">
          <line x1="0" y1="-6.5" x2="0" y2="6.5"/>
          <line x1="-5.6" y1="-3.3" x2="5.6" y2="3.3"/>
          <line x1="-5.6" y1="3.3" x2="5.6" y2="-3.3"/>
        </g>
        <circle cx="46" cy="44" r="1.2" fill="#bff0d3"/>
        <circle cx="74" cy="52" r="1" fill="#bff0d3"/>
        <circle cx="52" cy="88" r="1" fill="#bff0d3"/>
        <circle cx="70" cy="92" r="1.4" fill="#bff0d3" opacity=".8"/>
      </svg>`;
  }

  function pantsSvg() {
    return `
      <svg class="xi-gar xi-gar-pants" viewBox="0 0 120 132" aria-hidden="true">
        <path d="M30 12 L90 12 L88 120 L66 120 L60 56 L54 120 L32 120 Z"
              fill="#1d5a3d" stroke="#e6c061" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M30 12 L90 12 L89 25 L31 25 Z" fill="#143f2b" stroke="#e6c061" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M38 32 L35 114" stroke="#bff0d3" stroke-width="1.1" opacity=".28"/>
        <path d="M82 32 L85 114" stroke="#bff0d3" stroke-width="1.1" opacity=".28"/>
        <circle cx="60" cy="18.5" r="1.7" fill="#ffe6a3"/>
      </svg>`;
  }

  /* ================= intro ================= */
  let introEl = null;
  let raf = 0;
  let closed = false;

  function stopTick() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function buildIntro() {
    if (introEl) return;

    introEl = document.createElement('div');
    introEl.className = 'xmas-intro';
    introEl.id = 'xmasIntro';
    introEl.setAttribute('role', 'dialog');
    introEl.setAttribute('aria-label', 'Verdant Customs Christmas intro');
    introEl.innerHTML = `
      <div class="xi-bg" aria-hidden="true"></div>
      <div class="xi-veil" aria-hidden="true"></div>

      <section class="xi-sc xi-s1">
        <div class="xi-sting">
          <img class="xi-sting-logo" src="/assets/logo-square.png" alt="Verdant Customs">
          <p class="xi-sting-kick">Verdant Customs · Christmas</p>
          <h1 class="xi-sting-title">Ordered at<br><em>midnight.</em></h1>
        </div>
      </section>

      <section class="xi-sc xi-s2">
        <div class="xi-shop">
          <div class="xi-shop-top">
            <span>NEW ORDER</span>
            <i class="xi-fast">⚡ Fast delivery · 24h</i>
          </div>
          <div class="xi-shop-item">
            <span class="xi-thumb">${shirtSvg()}${pantsSvg()}</span>
            <span class="xi-shop-meta">
              <b>Christmas Uniform</b>
              <span>Shirt + Pants · Size M</span>
            </span>
            <strong class="xi-price">$24</strong>
          </div>
          <button class="xi-buy" type="button" tabindex="-1">
            <span class="a">Order now <i>→</i></span>
            <span class="b">Order placed <i>✓</i></span>
          </button>
        </div>
        <p class="xi-cap">One order. <em>One night.</em></p>
      </section>

      <section class="xi-sc xi-s3">
        <div class="xi-chat">
          <header class="xi-chat-top">
            <span class="xi-ava">V</span>
            <span class="xi-chat-who"><b>Verdant Customs</b><i><b></b>online</i></span>
            <span class="xi-chat-tag">DM</span>
          </header>
          <div class="xi-chat-body">
            <div class="xi-bub me"><p>yo can you do a christmas uniform?</p></div>
            <div class="xi-bub them"><p>yep — send a ref</p></div>
            <div class="xi-bub me xi-ref">
              <span class="xi-ref-img">${shirtSvg()}${pantsSvg()}</span>
              <span class="xi-ref-name">christmas_set.png</span>
            </div>
            <div class="xi-bub me"><p>bet</p></div>
            <div class="xi-typing" aria-hidden="true"><i></i><i></i><i></i></div>
            <div class="xi-bub them xi-last"><p>on it 🎄</p></div>
          </div>
        </div>
        <p class="xi-cap">Send a ref. <em>We take it from there.</em></p>
      </section>

      <section class="xi-sc xi-s4">
        <div class="xi-deliver">
          <div class="xi-steps">
            <span class="st">Designing</span>
            <span class="st">Preview sent</span>
            <span class="st">Delivered</span>
          </div>
          <div class="xi-dcard">
            <span class="xi-dgarments">${shirtSvg()}${pantsSvg()}</span>
            <div class="xi-dmeta">
              <span class="xi-dpaid">PAID</span>
              <h3>Christmas Uniform</h3>
              <p>Shirt + Pants · Size M</p>
              <div class="xi-dfoot">
                <span>Delivered in <b>20 min</b></span>
                <span class="xi-dstamp">✓</span>
              </div>
            </div>
          </div>
        </div>
        <p class="xi-cap">Fast delivery. <em>No filler.</em></p>
      </section>

      <section class="xi-sc xi-s5">
        <div class="xi-orn">
          <span class="xi-orn-bow"></span>
          <span class="xi-orn-cap"></span>
          <span class="xi-orn-glass"><img src="/assets/logo-square.png" alt=""></span>
          <span class="xi-orn-shine"></span>
        </div>
        <p class="xi-merry">Merry Christmas</p>
        <p class="xi-tag">Verdant Customs · Details that define style.</p>
      </section>

      <button class="xi-skip" id="xiSkip" type="button">Skip intro <span>Esc</span></button>
      <div class="xi-prog" aria-hidden="true"><i></i></div>`;

    document.documentElement.classList.add('xmas-lock');
    document.body.appendChild(introEl);

    introEl.querySelector('#xiSkip').addEventListener('click', closeIntro);
    document.addEventListener('keydown', onKey);
  }

  function onKey(e) {
    if (!introEl) return;
    if (e.key === 'Escape') closeIntro();
  }

  const CUES = [
    [0, 'xi-s1'],
    [3400, 'xi-s2'],
    [9200, 'xi-s3'],
    [15600, 'xi-s4'],
    [20500, 'xi-s5'],
  ];
  const CUT = 320;

  function play() {
    if (!introEl) return;
    const scenes = [...introEl.querySelectorAll('.xi-sc')];
    const start = performance.now();
    let active = -2;

    // One clock drives the scene changes, so a backgrounded tab
    // resumes in the right place instead of drifting or skipping.
    function tick() {
      if (!introEl || closed) return;
      const t = performance.now() - start;

      if (t >= TOTAL) { closeIntro(); return; }

      let idx = 0;
      for (let i = 0; i < CUES.length; i++) if (t >= CUES[i][0]) idx = i;
      // hold each scene back by CUT so the previous one fades out first
      const target = t >= CUES[idx][0] + (idx === 0 ? 0 : CUT) ? idx : -1;
      if (target !== active) {
        active = target;
        scenes.forEach((scene, i) => scene.classList.toggle('on', i === target));
      }

      raf = requestAnimationFrame(tick);
    }

    raf = requestAnimationFrame(tick);
  }

  function closeIntro() {
    if (!introEl || closed) return;
    closed = true;
    stopTick();
    document.removeEventListener('keydown', onKey);
    try { localStorage.setItem(SEEN_KEY, '1'); } catch (_) {}
    if (params.has('intro')) {
      try { history.replaceState(null, '', location.pathname + location.hash); } catch (_) {}
    }
    const node = introEl;
    introEl = null;
    document.documentElement.classList.remove('xmas-lock');
    node.classList.add('out');
    setTimeout(() => node.remove(), 900);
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
        s: 0.25 + Math.random() * 0.9,
        d: Math.random() * Math.PI * 2,
        o: 0.25 + Math.random() * 0.55,
      }));
    }

    function frame() {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#fff';
      for (const f of flakes) {
        f.d += 0.006;
        f.y += f.s;
        f.x += Math.sin(f.d) * 0.35;
        if (f.y > H + 4) { f.y = -4; f.x = Math.random() * W; }
        if (f.x < -4) f.x = W + 4;
        if (f.x > W + 4) f.x = -4;
        ctx.globalAlpha = f.o;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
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
    requestAnimationFrame(() => requestAnimationFrame(play));
  }
})();
