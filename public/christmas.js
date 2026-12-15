/* ============================================================
   Verdant Customs — Christmas season
   - Seasonal styling (1 Dec – 5 Jan, or ?xmas=1 / ?xmas=0)
   - First-visit cinematic intro: a quiet, dom/css short about
     a livery being drawn, applied and driven into the snow.
     Auto-starts, no sound, skip any time (button / Esc).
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
    link.href = '/christmas.css?v=35';
    link.dataset.xmas = '1';
    document.head.appendChild(link);
  }

  const reduced = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const TOTAL = 24500;

  /* ================= music ================= */
  // Swap MUSIC.uri for any Spotify track/album/playlist URI.
  const MUSIC = {
    uri: 'spotify:playlist:37i9dQZF1DX0Yxoavh5qJV', // Christmas Hits
    key: 'verdant-xmas-music',
    width: 300,
    height: 80,
  };
  let spotify = null;
  let musicBar = null;
  let isPlaying = false;
  let unlocked = false;   // playback has started at least once
  let ready = false;      // Spotify controller has fired its ready event
  let wantPlay = false;   // queued play request (e.g. click before embed ready)
  let dismissed = false;  // visitor pressed the hide-music button
  let lastPlayAt = 0;
  let offTimer = 0;
  let unbindGestures = () => {};

  function musicOn() {
    try { return localStorage.getItem(MUSIC.key) !== '0'; } catch (_) { return true; }
  }

  function markOn(on) {
    try { localStorage.setItem(MUSIC.key, on ? '1' : '0'); } catch (_) {}
  }

  function paintMusic() {
    if (musicBar) musicBar.classList.toggle('playing', isPlaying);
    const btn = document.getElementById('xiMusic');
    if (btn) btn.classList.toggle('playing', isPlaying);
  }

  // The intro waits for this so picture and sound start together instead of
  // the music crawling in a second or two behind the first frame.
  let musicLive = false;
  const liveWaiters = [];
  function whenMusicLive(cb) {
    if (musicLive) cb();
    else liveWaiters.push(cb);
  }
  function musicLiveNow() {
    if (musicLive) return;
    musicLive = true;
    liveWaiters.splice(0).forEach((cb) => { try { cb(); } catch (_) {} });
  }

  // Spotify's embed restarts the track if play() is fired repeatedly while it
  // is still booting. Send one play() on ready, then only retry on a real user
  // gesture, throttled - never loop or call playFromStart() automatically.
  function requestPlay(force) {
    if (dismissed || !musicOn()) return;
    if (force) wantPlay = true;
    // If the visitor clicks before the embed finishes booting, remember the
    // request and send it the instant the controller is ready.
    if (!spotify || !ready) return;
    if (!force && (unlocked || isPlaying)) return;
    const nowTs = Date.now();
    if (nowTs - lastPlayAt < 700) return;
    lastPlayAt = nowTs;
    wantPlay = false;
    try { spotify.play(); } catch (_) {}
  }

  function mountMusic() {
    if (document.getElementById('xmasMusic')) return;

    musicBar = document.createElement('div');
    musicBar.className = 'xmas-music';
    musicBar.id = 'xmasMusic';
    musicBar.innerHTML = `
      <div class="xm-embed" id="xmEmbed"></div>
      <button class="xm-close" id="xmClose" type="button" aria-label="Hide music" title="Hide music">×</button>`;
    document.body.appendChild(musicBar);

    musicBar.querySelector('#xmClose').addEventListener('click', () => {
      dismissed = true;
      unbindGestures();
      try { spotify && spotify.pause(); } catch (_) {}
      isPlaying = false;
      paintMusic();
      musicBar.classList.add('off');
    });

    const attach = (IFrameAPI) => {
      IFrameAPI.createController(
        musicBar.querySelector('#xmEmbed'),
        { uri: MUSIC.uri, width: String(MUSIC.width), height: String(MUSIC.height) },
        (controller) => {
          spotify = controller;

          // The embed drops early commands until it has booted, so ask it to
          // play once when it reports ready - never before.
          controller.addListener('ready', () => {
            ready = true;
            if (musicOn() && !unlocked) requestPlay(wantPlay);
          });

          controller.addListener('playback_update', (e) => {
            const d = e && e.data;
            if (!d) return;
            window.__vcMusic = d;

            if (!d.isPaused) {
              clearTimeout(offTimer);
              isPlaying = true;
              unlocked = true;
              unbindGestures();
              markOn(true);
              paintMusic();
              // Sound is actually running, not merely requested.
              if (!d.isBuffering && d.position > 0.12) {
                musicLiveNow();
              }
            } else {
              // A playlist pauses for a moment between tracks, so wait a
              // beat before flipping the controls back to "Play music".
              clearTimeout(offTimer);
              offTimer = setTimeout(() => { isPlaying = false; paintMusic(); }, 900);
            }
          });
        }
      );
    };

    // index.html kicks the API off in <head>, so it is usually already here.
    const q = window.__vcSpotify;
    if (q && q.api) attach(q.api);
    else if (q) q.cbs.push(attach);
    else {
      window.onSpotifyIframeApiReady = attach;
      const s = document.createElement('script');
      s.src = 'https://open.spotify.com/embed/iframe-api/v1';
      s.async = true;
      document.body.appendChild(s);
    }

    // Browsers hold audio back until the visitor touches the page, so the
    // first gesture retries play() once (throttled). After sound is live we
    // remove the listeners entirely and stay out of the player's way.
    if (musicOn()) {
      const onGesture = () => requestPlay(true);
      unbindGestures = () => {
        ['pointerdown', 'touchstart', 'keydown', 'click'].forEach((t) =>
          removeEventListener(t, onGesture, true)
        );
      };
      ['pointerdown', 'touchstart', 'keydown', 'click'].forEach((t) =>
        addEventListener(t, onGesture, { passive: true, capture: true })
      );
    }
  }

  /* ================= the car ================= */
  function carSvg() {
    return `
    <svg class="xi-car" viewBox="0 0 900 330" aria-hidden="true">
      <defs>
        <linearGradient id="vcBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#28e08a"/>
          <stop offset=".34" stop-color="#129a63"/>
          <stop offset=".72" stop-color="#0a5438"/>
          <stop offset="1" stop-color="#062a1c"/>
        </linearGradient>
        <linearGradient id="vcGlass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#c7ffd9" stop-opacity=".5"/>
          <stop offset=".45" stop-color="#0f3d2b" stop-opacity=".92"/>
          <stop offset="1" stop-color="#04120c" stop-opacity=".96"/>
        </linearGradient>
        <linearGradient id="vcGold" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#5f8a00"/>
          <stop offset=".42" stop-color="#eaff8a"/>
          <stop offset=".72" stop-color="#c7fc00"/>
          <stop offset="1" stop-color="#5f8a00"/>
        </linearGradient>
        <linearGradient id="vcSheen" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#fff" stop-opacity="0"/>
          <stop offset=".5" stop-color="#fff" stop-opacity=".22"/>
          <stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </linearGradient>
        <clipPath id="vcBodyClip">
          <path d="M96 216 C96 190 112 178 140 172 L268 154 C306 112 350 92 412 90 L556 92 C610 96 656 116 690 146 L776 162 C812 170 828 188 826 210 L822 226 C818 238 806 244 790 244 L758 244 C758 200 730 178 684 178 C638 178 610 200 610 244 L334 244 C334 200 306 178 260 178 C214 178 186 200 186 244 L136 244 C110 244 96 232 96 216 Z"/>
        </clipPath>
      </defs>

      <ellipse cx="460" cy="302" rx="372" ry="16" fill="#000" opacity=".4"/>

      <!-- wheels sit behind the body so the arches read as cut-outs -->
      <g class="xi-wheel" transform="translate(262 240)">
        <circle r="66" fill="#030805"/>
        <circle r="55" fill="#08140d" stroke="#1d6a45" stroke-width="2.5"/>
        <g class="xi-spin">
          <circle r="38" fill="#051009" stroke="#26b873" stroke-width="2"/>
          <g stroke="#bfe8c8" stroke-width="4" stroke-linecap="round">
            <line x1="0" y1="-30" x2="0" y2="30"/><line x1="-30" y1="0" x2="30" y2="0"/>
            <line x1="-21" y1="-21" x2="21" y2="21"/><line x1="-21" y1="21" x2="21" y2="-21"/>
          </g>
        </g>
        <circle r="11" fill="#c7fc00"/><circle r="4.5" fill="#07130c"/>
      </g>
      <g class="xi-wheel" transform="translate(686 240)">
        <circle r="66" fill="#030805"/>
        <circle r="55" fill="#08140d" stroke="#1d6a45" stroke-width="2.5"/>
        <g class="xi-spin">
          <circle r="38" fill="#051009" stroke="#26b873" stroke-width="2"/>
          <g stroke="#bfe8c8" stroke-width="4" stroke-linecap="round">
            <line x1="0" y1="-30" x2="0" y2="30"/><line x1="-30" y1="0" x2="30" y2="0"/>
            <line x1="-21" y1="-21" x2="21" y2="21"/><line x1="-21" y1="21" x2="21" y2="-21"/>
          </g>
        </g>
        <circle r="11" fill="#c7fc00"/><circle r="4.5" fill="#07130c"/>
      </g>

      <!-- body -->
      <path d="M96 216 C96 190 112 178 140 172 L268 154 C306 112 350 92 412 90 L556 92 C610 96 656 116 690 146 L776 162 C812 170 828 188 826 210 L822 226 C818 238 806 244 790 244 L758 244 C758 200 730 178 684 178 C638 178 610 200 610 244 L334 244 C334 200 306 178 260 178 C214 178 186 200 186 244 L136 244 C110 244 96 232 96 216 Z" fill="url(#vcBody)"/>

      <!-- rocker shadow -->
      <path d="M186 244 L334 244 L758 244 L790 244 C806 244 818 238 822 226 L826 214 C826 228 820 240 806 244 L96 244 C96 244 96 232 96 216 L100 210 C104 228 118 238 136 244 Z" fill="#04120b" opacity=".6"/>

      <!-- shoulder highlight -->
      <path d="M146 178 C300 160 560 156 782 172" stroke="#a8ffd0" stroke-opacity=".4" stroke-width="2" fill="none"/>
      <path d="M410 96 L552 98" stroke="#d6ffb0" stroke-opacity=".3" stroke-width="2" fill="none"/>

      <!-- glass -->
      <path d="M318 150 L374 104 Q400 98 428 98 L428 150 Z" fill="url(#vcGlass)"/>
      <path d="M442 150 L442 98 L552 100 C592 108 624 126 648 148 Z" fill="url(#vcGlass)"/>
      <path d="M455 106 L548 108 C578 115 602 128 620 142 L455 142 Z" fill="#c7ffd9" opacity=".07"/>
      <rect x="428" y="98" width="14" height="52" fill="#081a12"/>
      <path d="M318 150 L374 104 Q400 98 428 98 L428 150 Z" fill="none" stroke="#58e6a5" stroke-opacity=".35" stroke-width="1.6"/>
      <path d="M442 150 L442 98 L552 100 C592 108 624 126 648 148 Z" fill="none" stroke="#58e6a5" stroke-opacity=".35" stroke-width="1.6"/>

      <!-- door seam + handle -->
      <path d="M438 156 L438 232" stroke="#04130b" stroke-opacity=".55" stroke-width="2"/>
      <rect x="462" y="166" width="30" height="6" rx="3" fill="#c7fc00" opacity=".85"/>

      <!-- livery, wiped on in the studio scene -->
      <g class="xi-livery">
        <g clip-path="url(#vcBodyClip)">
          <path d="M92 228 C260 208 560 204 830 216 L830 250 L92 250 Z" fill="#1f9e5e" opacity=".55"/>
          <path d="M92 222 C260 202 560 198 830 210" stroke="#c7fc00" stroke-width="1.3" fill="none" opacity=".35"/>
          <path d="M110 178 C330 162 560 162 812 176" stroke="url(#vcGold)" stroke-width="3.4" fill="none" stroke-linecap="round"/>
          <path d="M110 187 C342 173 566 173 812 185" stroke="#b0e607" stroke-width="1.1" fill="none" opacity=".6"/>
          <text x="404" y="214" fill="url(#vcGold)" font-family="Outfit, ui-sans-serif, sans-serif" font-size="19" font-weight="700" letter-spacing="5">VERDANT</text>
          <text x="406" y="227" fill="#d6f5c4" font-family="ui-monospace, monospace" font-size="6.8" letter-spacing="2.6" opacity=".72">CUSTOMS · EST. 2026</text>
          <g transform="translate(374 206)">
            <circle r="17" fill="#081a0c" stroke="url(#vcGold)" stroke-width="2.1"/>
            <path d="M-6.5 -7.5 L0 7.5 L6.5 -7.5" stroke="#eaff8a" stroke-width="2.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
          </g>
          <g transform="translate(748 200)" stroke="#eaff8a" stroke-width="1.8" stroke-linecap="round" opacity=".85">
            <line x1="0" y1="-11" x2="0" y2="11"/><line x1="-9.5" y1="-6" x2="9.5" y2="6"/><line x1="-9.5" y1="6" x2="9.5" y2="-6"/>
            <path d="M0 -11 l3 4.5 M0 -11 l-3 4.5 M0 11 l3 -4.5 M0 11 l-3 -4.5" fill="none"/>
          </g>
        </g>
      </g>

      <!-- lights -->
      <path d="M806 180 q17 2 19 13 l-22 3 z" fill="#eaff8a" opacity=".95"/>
      <path d="M100 194 q-7 2 -6 11 l15 1 z" fill="#ff4d6d" opacity=".9"/>
    </svg>`;
  }

  /* ================= intro ================= */
  let introEl = null;
  let raf = 0;
  let closed = false;
  let countdownTimer = 0;

  function tickCountdown() {
    const el = document.getElementById('xiCount');
    if (!el) return;
    const now = new Date();
    const year = now.getFullYear();
    const target = new Date(year, 11, 25, 0, 0, 0, 0);
    const label = el.querySelector('.xi-count-k');
    let end = target;
    if (now.getMonth() === 11 && now.getDate() === 25) {
      if (label) label.textContent = "It's Christmas Day — Merry Christmas!";
      for (const k of ['d', 'h', 'm', 's']) {
        const n = el.querySelector('[data-cd="' + k + '"]');
        if (n) n.textContent = '00';
      }
      return;
    }
    if (now > target) {
      end = new Date(year + 1, 11, 25, 0, 0, 0, 0);
      if (label) label.textContent = 'Next Christmas arrives in';
    } else if (label) {
      label.textContent = 'Christmas arrives in';
    }
    const total = Math.max(0, Math.floor((end - now) / 1000));
    const parts = {
      d: Math.floor(total / 86400),
      h: Math.floor((total % 86400) / 3600),
      m: Math.floor((total % 3600) / 60),
      s: total % 60,
    };
    for (const k of ['d', 'h', 'm', 's']) {
      const n = el.querySelector('[data-cd="' + k + '"]');
      if (n) n.textContent = String(parts[k]).padStart(2, '0');
    }
  }

  function stopTick() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function buildIntro() {
    if (introEl) return;

    introEl = document.createElement('div');
    introEl.className = 'xmas-intro hold';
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
          <h1 class="xi-sting-title">Details That<br><em>Defines Style.</em></h1>
        </div>
      </section>

      <section class="xi-sc xi-s2">
        <div class="xi-app">
          <header class="xi-app-top">
            <span class="xi-app-dots"><i></i><i></i><i></i></span>
            <span class="xi-app-name">livery_studio — christmas_set.vc</span>
            <span class="xi-app-live"><b></b>LIVE</span>
          </header>
          <div class="xi-canvas">
            <div class="xi-car-hold">${carSvg()}</div>
            <div class="xi-tip"><span class="a">Apply livery</span><span class="b">Livery applied</span><kbd>↵</kbd></div>
            <span class="xi-click"></span>
            <span class="xi-pointer"><svg viewBox="0 0 24 24"><path d="M4 2.5l15 8.6-6.6 1.6 3.9 7-3 1.6-3.9-7L4.6 19z" fill="#fff" stroke="#0b130f" stroke-width="1.3" stroke-linejoin="round"/></svg></span>
          </div>
          <footer class="xi-layers">
            <span class="on">Body</span><span>Lime</span><span>Snow</span><span>Decals</span>
            <span class="xi-zoom">100%</span>
          </footer>
        </div>
        <p class="xi-cap">Pine. Neon. Snow. <em>Layer by layer.</em></p>
      </section>

      <section class="xi-sc xi-s3">
        <div class="xi-street">
          <div class="xi-moon"></div>
          <div class="xi-skyline"></div>
          <div class="xi-pines"></div>
          <div class="xi-road"></div>
          <div class="xi-drive">${carSvg()}<span class="xi-beam"></span></div>
        </div>
        <p class="xi-cap">Out of the studio. <em>Into the snow.</em></p>
      </section>

      <section class="xi-sc xi-s4">
        <div class="xi-order">
          <div class="xi-order-top"><span>ORDER</span><b>#VC-1224</b><i>PAID</i></div>
          <h3>Delivered in time. <span class="xi-check">✓</span></h3>
          <ul>
            <li>Full livery set</li>
            <li>Shirt + pants</li>
            <li>Matching group logo</li>
          </ul>
          <div class="xi-order-foot"><span>Designer</span><b>Verdant Studio</b></div>
        </div>
        <p class="xi-cap">Wrapped, checked, <em>ready to wear.</em></p>
      </section>

      <section class="xi-sc xi-s5">
        <div class="xi-orn">
          <span class="xi-orn-bow"></span>
          <span class="xi-orn-cap"></span>
          <span class="xi-orn-glass"><img src="/assets/logo-square.png" alt=""></span>
          <span class="xi-orn-shine"></span>
        </div>
        <p class="xi-merry">We wish you a Merry Christmas</p>
        <p class="xi-wish">From all of us at Verdant Customs — may your holidays be <em>merry and bright.</em></p>
        <div class="xi-count" id="xiCount">
          <span class="xi-count-k">Christmas arrives in</span>
          <div class="xi-count-grid" role="timer" aria-label="Countdown to Christmas Day">
            <span class="xi-cd"><b data-cd="d">00</b><i>Days</i></span>
            <span class="xi-cd"><b data-cd="h">00</b><i>Hours</i></span>
            <span class="xi-cd"><b data-cd="m">00</b><i>Mins</i></span>
            <span class="xi-cd"><b data-cd="s">00</b><i>Secs</i></span>
          </div>
        </div>
        <p class="xi-tag">Verdant Customs · Details that define style.</p>
      </section>

      <button class="xi-music" id="xiMusic" type="button">
        <span class="xm-eq" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="a">Play music</span>
        <span class="b">Playing</span>
      </button>
      <button class="xi-skip" id="xiSkip" type="button">Skip intro <span>Esc</span></button>
      <div class="xi-prog" aria-hidden="true"><i></i></div>`;

    document.documentElement.classList.add('xmas-lock');
    document.body.appendChild(introEl);

    tickCountdown();
    clearInterval(countdownTimer);
    countdownTimer = setInterval(tickCountdown, 1000);

    introEl.querySelector('#xiSkip').addEventListener('click', closeIntro);
    const mbtn = introEl.querySelector('#xiMusic');
    if (mbtn) {
      mbtn.classList.toggle('playing', isPlaying);
      mbtn.addEventListener('click', () => {
        markOn(true);
        dismissed = false;
        if (!isPlaying) requestPlay(true);
      });
    }
    document.addEventListener('keydown', onKey);
  }

  function onKey(e) {
    if (!introEl) return;
    if (e.key === 'Escape') closeIntro();
  }

  const CUES = [
    [0, 'xi-s1'],
    [3800, 'xi-s2'],
    [10200, 'xi-s3'],
    [15800, 'xi-s4'],
    [18300, 'xi-s5'],
  ];

  // the livery lands layer by layer, then the button confirms it
  const LAYERS = [7250, 7550, 7850, 8150];
  const TIP_AT = 8350;
  const CUT = 320;

  function play() {
    if (!introEl) return;
    const scenes = [...introEl.querySelectorAll('.xi-sc')];
    const chips = [...introEl.querySelectorAll('.xi-layers span:not(.xi-zoom)')];
    const tip = introEl.querySelector('.xi-tip');
    const start = performance.now();
    let active = -2;
    let tipsDone = false;

    // One clock drives every beat, so a backgrounded tab resumes in
    // the right place instead of drifting or skipping a scene.
    function tick() {
      if (!introEl || closed) return;
      const t = performance.now() - start;

      if (t >= TOTAL) { closeIntro(); return; }

      // find the scene we're in, then hold it back by CUT so the
      // previous one fades out cleanly instead of dissolving on top
      let idx = 0;
      for (let i = 0; i < CUES.length; i++) if (t >= CUES[i][0]) idx = i;
      const target = t >= CUES[idx][0] + (idx === 0 ? 0 : CUT) ? idx : -1;
      if (target !== active) {
        active = target;
        scenes.forEach((scene, i) => scene.classList.toggle('on', i === target));
      }

      let lit = -1;
      for (let i = 0; i < LAYERS.length; i++) if (t >= LAYERS[i]) lit = i;
      for (let i = 0; i < chips.length; i++) {
        chips[i].classList.toggle('on', i === 0 || i <= lit);
      }
      if (!tipsDone && t >= TIP_AT) { tipsDone = true; if (tip) tip.classList.add('done'); }

      raf = requestAnimationFrame(tick);
    }

    raf = requestAnimationFrame(tick);
  }

  function closeIntro() {
    if (!introEl || closed) return;
    closed = true;
    clearInterval(countdownTimer);
    countdownTimer = 0;
    stopTick();
    document.removeEventListener('keydown', onKey);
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
        lime: Math.random() < 0.22,
      }));
    }

    function frame() {
      ctx.clearRect(0, 0, W, H);
      for (const f of flakes) {
        ctx.fillStyle = f.lime ? '#c7fc00' : '#f4f6ee';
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
  mountMusic();

  // Plays on every visit, not just the first one.
  if (!reduced) {
    buildIntro();

    // Hold on the brand mark until the track is genuinely running, then
    // start the film on the same beat so picture and sound stay together.
    // Falls through after 3.2s if the browser is blocking audio.
    let opened = false;
    const open = () => {
      if (opened) return;
      opened = true;
      if (introEl) {
        // Show frame one before dropping the hold, so the scene never
        // dips back to transparent between the two states.
        const first = introEl.querySelector('.xi-s1');
        if (first) first.classList.add('on');
        introEl.classList.remove('hold');
        introEl.classList.add('run');
      }
      // Start the clock now, in the same frame the track goes live, so the
      // film cannot drift behind the music if paint is delayed.
      play();
    };
    if (musicOn()) {
      whenMusicLive(open);
      setTimeout(open, 3200);
    } else {
      open();
    }
  }
})();
