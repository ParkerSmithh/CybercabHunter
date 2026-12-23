/* Cybercab Hunter — shared runtime: seed data, storage, nav, Tesla-link,
   scroll reveal, counters, confetti, toasts. Loaded after js/calc.js on
   every page; each page's own inline <script> calls CCC.init() first. */

const CCC = (() => {
  const NS = 'cybercabCentral.';

  /* ---------------- Seed data ---------------- */
  const data = {
    cybercabs: [
      { id: 'CC-0412', lat: 30.2672, lng: -97.7431, battery: 82, status: 'Unsupervised', lastSeen: '2m ago' },
      { id: 'CC-0388', lat: 30.2849, lng: -97.7341, battery: 61, status: 'Unsupervised', lastSeen: '4m ago' },
      { id: 'CC-0455', lat: 30.2489, lng: -97.7622, battery: 94, status: 'Unsupervised', lastSeen: '6m ago' },
      { id: 'CC-0201', lat: 30.2711, lng: -97.7091, battery: 47, status: 'Charging', lastSeen: '1m ago' },
      { id: 'CC-0509', lat: 30.3005, lng: -97.7550, battery: 73, status: 'Unsupervised', lastSeen: '9m ago' }
    ],
    modelYs: [
      { id: 'MY-1187', lat: 32.7831, lng: -96.7994, battery: 58, status: 'Employee Test', lastSeen: '3m ago' },
      { id: 'MY-1042', lat: 32.7963, lng: -96.7691, battery: 88, status: 'Employee Test', lastSeen: '5m ago' },
      { id: 'MY-1299', lat: 30.2601, lng: -97.7519, battery: 65, status: 'Unsupervised', lastSeen: '2m ago' }
    ],
    deadZones: [
      { lat: 30.2950, lng: -97.7150, radius: 900, label: 'East Austin high-demand gap' },
      { lat: 32.8100, lng: -96.7500, radius: 800, label: 'North Dallas gap' }
    ],
    sightings: [
      { id: 's1', vehicle: 'CC-0412', loc: 'S Congress Ave, Austin, TX', time: 'Just now', type: 'Unsupervised', verified: true },
      { id: 's2', vehicle: 'MY-1187', loc: 'Uptown, Dallas, TX', time: '2m ago', type: 'Employee Test', verified: true },
      { id: 's3', vehicle: 'CC-0455', loc: 'Rainey St, Austin, TX', time: '5m ago', type: 'Unsupervised', verified: true },
      { id: 's4', vehicle: 'MY-1042', loc: 'Deep Ellum, Dallas, TX', time: '12m ago', type: 'Employee Test', verified: false }
    ],
    bounties: [
      { id: 'b1', title: 'First sighting in Zilker', reward: 250, progress: 3, goal: 5 },
      { id: 'b2', title: 'Night-time unsupervised clip', reward: 400, progress: 1, goal: 3 },
      { id: 'b3', title: 'Inductive pad in-use photo', reward: 150, progress: 4, goal: 4 }
    ]
  };

  /* ---------------- Storage ---------------- */
  const storage = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(NS + key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(NS + key, JSON.stringify(value)); } catch (e) {}
    }
  };

  function merge(seedArray, storageKey) {
    return seedArray.concat(storage.get(storageKey, []));
  }

  /* ---------------- Nav ---------------- */
  function initNav() {
    const links = document.querySelectorAll('[data-nav]');
    const indicator = document.getElementById('navIndicator');
    let path = location.pathname.split('/').pop() || 'index.html';
    path = path.replace('.html', '') || 'index';

    // The mobile bottom nav (#mobileBottomNav) duplicates these same
    // [data-nav] links so both copies highlight together, but only the copy
    // inside the desktop <nav> (indicator's own parent) can host the sliding
    // gold indicator — the bottom nav's copy is a different element entirely
    // and has no indicator of its own.
    let activeLink = null;
    links.forEach(link => {
      if (link.dataset.nav === path) {
        link.classList.add('text-gold');
        link.setAttribute('aria-current', 'page');
        if (indicator && link.parentElement === indicator.parentElement) activeLink = link;
      } else {
        link.classList.remove('text-gold');
        link.removeAttribute('aria-current');
      }
    });

    const place = () => {
      const navRect = indicator.parentElement.getBoundingClientRect();
      const linkRect = activeLink.getBoundingClientRect();
      indicator.classList.toggle('is-active', linkRect.width > 0);   // 0: the tabs are hidden at this size
      if (!linkRect.width) return;
      indicator.style.left = '0px';
      indicator.style.width = linkRect.width + 'px';
      indicator.style.transform = `translateX(${linkRect.left - navRect.left}px)`;
    };
    if (activeLink && indicator) {
      place();
      // The tabs' spacing follows the window (css/site-nav.css).
      window.addEventListener('resize', place);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(place).catch(() => {});
    }
  }

  /* ---------------- Header menu (css/site-nav.css) ----------------
     The same six pages as the header tabs, for windows too narrow for them.
     Closes on a choice, a click outside, Escape, focus leaving it, or the
     window growing back to the tabs. */
  function initSiteMenu() {
    const btn = document.getElementById('siteMenuButton');
    const header = btn && btn.closest('header');
    const tabs = header && header.querySelector('.site-nav');
    if (!tabs) return;
    const menu = document.createElement('nav');
    menu.id = 'siteMenu';
    menu.className = 'site-menu';
    menu.setAttribute('aria-label', 'Primary');
    tabs.querySelectorAll('a[data-nav]').forEach(a => {
      const link = document.createElement('a');
      link.href = a.getAttribute('href');
      link.textContent = a.textContent.trim();
      menu.appendChild(link);
    });
    header.appendChild(menu);
    const links = [...menu.querySelectorAll('a')];
    const isOpen = () => menu.classList.contains('is-open');
    const sources = [...tabs.querySelectorAll('a[data-nav]')];
    // The current page, as the tabs mark it (a rider page sets its own later).
    const sync = () => links.forEach((l, i) => {
      if (sources[i].hasAttribute('aria-current')) l.setAttribute('aria-current', 'page'); else l.removeAttribute('aria-current');
    });
    sync();
    const set = (open, refocus) => {
      if (open) sync();
      menu.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', String(open));
      btn.setAttribute('aria-label', open ? 'Close menu' : 'Menu');
      if (!open && refocus) btn.focus();
    };
    btn.addEventListener('click', () => set(!isOpen()));
    menu.addEventListener('click', e => { if (e.target.closest('a')) set(false); });
    document.addEventListener('click', e => { if (isOpen() && !menu.contains(e.target) && !btn.contains(e.target)) set(false); });
    document.addEventListener('keydown', e => {
      if (!isOpen()) return;
      if (e.key === 'Escape') { set(false, true); return; }
      const at = links.indexOf(document.activeElement);
      if (at === -1 && document.activeElement !== btn) return;
      const go = { ArrowDown: at + 1, ArrowUp: at === -1 ? links.length - 1 : at - 1, Home: 0, End: links.length - 1 }[e.key];
      if (go === undefined) return;
      e.preventDefault();
      links[(go + links.length) % links.length].focus();
    });
    header.addEventListener('focusout', e => { if (isOpen() && e.relatedTarget && !menu.contains(e.relatedTarget) && e.relatedTarget !== btn) set(false); });
    // A size where the button is hidden (tabs or bottom bar): start closed next time.
    window.addEventListener('resize', () => { if (isOpen() && getComputedStyle(btn).display === 'none') set(false); });
    window.addEventListener('pageshow', e => { if (e.persisted) set(false); });
  }

  /* ---------------- Reveal on scroll ---------------- */
  function initReveal() {
    const els = document.querySelectorAll('.reveal-on-scroll');
    if (!els.length) return;
    const io = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          const el = entry.target;
          let delay = el.dataset.delay;
          if (delay === undefined) {
            const siblings = el.parentElement
              ? Array.from(el.parentElement.children).filter(c => c.classList.contains('reveal-on-scroll'))
              : [];
            const idx = siblings.indexOf(el);
            delay = idx > 0 ? Math.min(idx, 8) * 70 : 0;
          }
          el.style.transitionDelay = delay + 'ms';
          el.classList.add('is-visible');
          io.unobserve(el);
        }
      });
    }, { threshold: 0.15, rootMargin: '0px 0px -60px 0px' });
    els.forEach(el => io.observe(el));
  }

  /* ---------------- Motion details ----------------
     Six small effects ported from React Bits (reactbits.dev) to plain JS +
     CSS: CountUp, BlurText (CSS only, index.html), ShinyText, AnimatedList,
     Magnet and TiltedCard. Each one renders its final state at once under
     prefers-reduced-motion; Magnet and TiltedCard exist only for a fine
     pointer that can hover; no loop runs while its element is off screen. */
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const finePointer = () => !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  const counters = new WeakMap();   // el -> { raf, io, counted }
  const counterState = el => { let s = counters.get(el); if (!s) counters.set(el, s = {}); return s; };

  /* ---------------- Counter animation ----------------
     A new call on the same element stops the one in flight, so two loops
     never write to one number. */
  function animateCounter(el, from, to, duration = 1200, formatFn) {
    if (!el) return;
    const fmt = formatFn || (v => Math.round(v).toLocaleString());
    const isInput = el.tagName === 'INPUT';
    const set = v => { if (isInput) el.value = v; else el.textContent = v; };
    const state = counterState(el);
    if (state.raf) cancelAnimationFrame(state.raf);
    state.raf = 0;
    if (reducedMotion() || typeof requestAnimationFrame !== 'function') { set(fmt(to)); return; }
    const start = performance.now();
    function easeOutExpo(t) { return t === 1 ? 1 : 1 - Math.pow(2, -10 * t); }
    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = easeOutExpo(t);
      set(fmt(from + (to - from) * eased));
      if (t < 1) state.raf = requestAnimationFrame(tick);
      else { state.raf = 0; set(fmt(to)); }
    }
    state.raf = requestAnimationFrame(tick);
  }

  /* CountUp: counts from 0 to the REAL value once, the first time the number
     scrolls into view (1.2s, ease-out). Later calls for the same element
     (a refresh, a filter change) write the new value at once. A value that
     isn't a finite number cancels any pending count and returns false: the
     caller shows its own empty state (an em dash), never a counted one. */
  function countUp(el, value, { duration = 1200, format } = {}) {
    if (!el) return false;
    const state = counterState(el);
    if (state.io) { state.io.disconnect(); state.io = null; }
    if (state.raf) { cancelAnimationFrame(state.raf); state.raf = 0; }
    if (typeof value !== 'number' || !isFinite(value)) return false;
    const fmt = format || (v => Math.round(v).toLocaleString());
    if (state.counted || reducedMotion() || typeof IntersectionObserver !== 'function' || typeof requestAnimationFrame !== 'function') {
      state.counted = true;
      el.textContent = fmt(value);
      return true;
    }
    state.io = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      state.io.disconnect(); state.io = null;
      state.counted = true;
      animateCounter(el, 0, value, duration, fmt);
    }, { threshold: 0.4 });
    state.io.observe(el);
    return true;
  }

  /* AnimatedList: cards fade and rise in as they enter the viewport, 45ms
     apart within one batch. Only nodes passed here animate, so a caller
     decides which renders get it (the Sightings page: the first load only). */
  let listObserver = null;
  function enterList(nodes) {
    if (!nodes || reducedMotion() || typeof IntersectionObserver !== 'function') return;
    if (!listObserver) {
      listObserver = new IntersectionObserver(entries => {
        let i = 0;
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          const el = entry.target;
          listObserver.unobserve(el);
          el.style.setProperty('--enter-delay', Math.min(i++, 8) * 45 + 'ms');
          el.classList.remove('list-pending');
          el.classList.add('list-enter');
          el.addEventListener('animationend', () => { el.classList.remove('list-enter'); el.style.removeProperty('--enter-delay'); }, { once: true });
        });
      }, { threshold: 0.1 });
    }
    Array.from(nodes).forEach(el => { el.classList.add('list-pending'); listObserver.observe(el); });
  }

  /* ShinyText: one light sweep across a gold Replay accent (.shine, CSS
     keyframes on a transform) the first time it comes into view, pointing
     the eye at it once. It never loops. */
  function initShine() {
    const els = document.querySelectorAll('.shine');
    if (!els.length || reducedMotion() || typeof IntersectionObserver !== 'function') return;
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('is-shining'); io.unobserve(e.target); } });
    }, { threshold: 0.6 });
    els.forEach(el => io.observe(el));
  }

  /* Magnet: a [data-magnet] button leans up to 6px toward a cursor within
     40px of it. Mouse/trackpad only; one passive pointermove listener,
     coalesced to one read per frame. Uses the CSS `translate` property so
     the button's own hover/press transform is untouched. */
  function initMagnet() {
    const els = Array.from(document.querySelectorAll('[data-magnet]'));
    if (!els.length || !finePointer() || reducedMotion() || typeof requestAnimationFrame !== 'function') return;
    const PAD = 40, MAX = 6;
    let px = 0, py = 0, queued = false;
    function update() {
      queued = false;
      els.forEach(el => {
        const r = el.getBoundingClientRect();
        if (!r.width) return;
        const dx = px - (r.left + r.width / 2), dy = py - (r.top + r.height / 2);
        const near = Math.abs(dx) < r.width / 2 + PAD && Math.abs(dy) < r.height / 2 + PAD;
        el.classList.toggle('is-pulled', near);
        if (near) {
          const clamp = v => Math.max(-MAX, Math.min(MAX, v / 6));
          el.style.translate = `${clamp(dx).toFixed(1)}px ${clamp(dy).toFixed(1)}px`;
        } else if (el.style.translate) {
          el.style.translate = '';
        }
      });
    }
    document.addEventListener('pointermove', e => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      px = e.clientX; py = e.clientY;
      if (!queued) { queued = true; requestAnimationFrame(update); }
    }, { passive: true });
  }

  /* TiltedCard: a [data-tilt] card tilts toward the pointer (6deg at most)
     with a soft neutral shadow, on a spring (stiffness 100, damping 30, as
     the original). Mouse/trackpad only. The spring loop runs only while a
     card is moving and stops once it settles. */
  function initTilt() {
    if (!finePointer() || reducedMotion() || typeof requestAnimationFrame !== 'function') return;
    const MAX = 6, K = 100, C = 30;
    const springs = new Map();   // card -> { x, y, vx, vy, tx, ty, raf, last }
    function step(card, s, now) {
      const dt = Math.min(0.032, (now - s.last) / 1000 || 0.016);
      s.last = now;
      s.vx += (K * (s.tx - s.x) - C * s.vx) * dt; s.x += s.vx * dt;
      s.vy += (K * (s.ty - s.y) - C * s.vy) * dt; s.y += s.vy * dt;
      const settled = Math.abs(s.tx - s.x) < 0.01 && Math.abs(s.ty - s.y) < 0.01 && Math.abs(s.vx) < 0.01 && Math.abs(s.vy) < 0.01;
      if (settled && !s.tx && !s.ty && !s.active) {
        card.style.transform = ''; card.style.transition = '';
        springs.delete(card);
        return;
      }
      card.style.transform = `perspective(900px) translateY(-2px) rotateX(${s.x.toFixed(2)}deg) rotateY(${s.y.toFixed(2)}deg)`;
      s.raf = settled ? 0 : requestAnimationFrame(t => step(card, s, t));
    }
    function kick(card, s) { if (!s.raf) { s.last = performance.now(); s.raf = requestAnimationFrame(t => step(card, s, t)); } }
    function onMove(e) {
      const card = e.currentTarget, s = springs.get(card);
      if (!s) return;
      const r = card.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      s.ty = (fx - 0.5) * 2 * MAX;
      s.tx = -(fy - 0.5) * 2 * MAX;
      // GlareHover: the glare layer (css/style.css) is centered on the pointer.
      card.style.setProperty('--glare-x', (fx * 100).toFixed(1) + '%');
      card.style.setProperty('--glare-y', (fy * 100).toFixed(1) + '%');
      kick(card, s);
    }
    function onLeave(e) {
      const card = e.currentTarget, s = springs.get(card);
      card.removeEventListener('pointermove', onMove);
      card.removeEventListener('pointerleave', onLeave);
      card.classList.remove('is-tilting');
      if (!s) return;
      s.active = false; s.tx = 0; s.ty = 0;
      kick(card, s);
    }
    document.addEventListener('pointerover', e => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      const card = e.target.closest && e.target.closest('[data-tilt]');
      if (!card || card.classList.contains('is-tilting')) return;
      let s = springs.get(card);
      if (!s) springs.set(card, s = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, raf: 0, last: 0 });
      s.active = true;
      card.style.transition = 'box-shadow var(--t) var(--ease), border-color var(--t) var(--ease)';
      card.classList.add('is-tilting');
      card.addEventListener('pointermove', onMove, { passive: true });
      card.addEventListener('pointerleave', onLeave);
    }, { passive: true });
  }

  /* DecryptedText: a [data-decrypt] eyebrow scrambles through uppercase
     letters and digits, then resolves left to right to its real text, once,
     the first time it scrolls into view (~0.9s; glyphs change every 50ms as
     in the original). While it runs, screen readers get the real text from a
     visually hidden copy and the scrambling copy is aria-hidden; afterwards
     the element holds its original plain text again. Its width is held for
     the run so nothing beside it moves. */
  const DECRYPT_GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  function decrypt(el) {
    const text = el.textContent;
    const chars = [...text];
    const scrambles = chars.map(c => /[A-Za-z0-9]/.test(c));
    const pick = () => DECRYPT_GLYPHS[Math.floor(Math.random() * DECRYPT_GLYPHS.length)];
    const width = el.getBoundingClientRect().width;
    if (width) { el.style.width = width + 'px'; el.style.whiteSpace = 'nowrap'; }
    const real = document.createElement('span');
    real.className = 'decrypt-sr';
    real.textContent = text;
    const shown = document.createElement('span');
    shown.setAttribute('aria-hidden', 'true');
    el.replaceChildren(real, shown);
    const TOTAL = 900, TICK = 50;
    const start = performance.now();
    let lastTick = -1;
    function frame(now) {
      const t = Math.min(1, (now - start) / TOTAL);
      const tick = Math.floor((now - start) / TICK);
      if (t >= 1) {
        el.textContent = text;
        el.style.width = ''; el.style.whiteSpace = '';
        return;
      }
      if (tick !== lastTick) {
        lastTick = tick;
        const revealed = Math.floor(t * chars.length);
        shown.textContent = chars.map((c, i) => (i < revealed || !scrambles[i] ? c : pick())).join('');
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  function initDecrypt() {
    const els = document.querySelectorAll('[data-decrypt]');
    if (!els.length || reducedMotion() || typeof IntersectionObserver !== 'function' || typeof requestAnimationFrame !== 'function') return;
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (!e.isIntersecting) return;
        io.unobserve(e.target);
        decrypt(e.target);
      });
    }, { threshold: 0.6 });
    els.forEach(el => io.observe(el));
  }

  /* ElasticSlider: a [data-elastic] range input's handle stretches with the
     drag (faster = longer, and further when pulled past either end, with the
     original's sigmoid decay over 50px), then springs back with the
     original's bounce of 0.5 when let go. Visual only: it writes three CSS
     variables the thumb's transform reads, never the input's value, so the
     keyboard and screen-reader behavior is the browser's own. The loop runs
     only while a handle is moving. */
  function initElastic() {
    const els = document.querySelectorAll('input[type="range"][data-elastic]');
    if (!els.length || reducedMotion() || typeof requestAnimationFrame !== 'function') return;
    const MAX_OVERFLOW = 50, K = 300, C = 2 * 0.5 * Math.sqrt(300);   // bounce 0.5 = damping ratio 0.5
    const decay = (v, max) => max * (2 / (1 + Math.exp(-v / max)) - 1);
    els.forEach(input => {
      const s = { stretch: 0, v: 0, target: 0, shift: 0, raf: 0, last: 0, dragging: false, lastVal: 0, lastT: 0 };
      const write = () => {
        const sx = 1 + s.stretch;
        input.style.setProperty('--thumb-sx', sx.toFixed(3));
        input.style.setProperty('--thumb-sy', (1 / Math.sqrt(sx)).toFixed(3));
        input.style.setProperty('--thumb-x', s.shift.toFixed(2) + 'px');
      };
      function step(now) {
        const dt = Math.min(0.032, (now - s.last) / 1000 || 0.016);
        s.last = now;
        if (s.dragging && now - s.lastT > 90) s.target = Math.min(s.target, s.overflowTarget || 0);   // the hand stopped: relax
        s.v += (K * (s.target - s.stretch) - C * s.v) * dt;
        s.stretch += s.v * dt;
        if (!s.dragging) s.shift += (0 - s.shift) * Math.min(1, dt * 14);
        write();
        const still = Math.abs(s.target - s.stretch) < 0.001 && Math.abs(s.v) < 0.001 && Math.abs(s.shift) < 0.05;
        if (still && !s.dragging) {
          input.style.removeProperty('--thumb-sx'); input.style.removeProperty('--thumb-sy'); input.style.removeProperty('--thumb-x');
          s.raf = 0; return;
        }
        s.raf = requestAnimationFrame(step);
      }
      const kick = () => { if (!s.raf) { s.last = performance.now(); s.raf = requestAnimationFrame(step); } };
      function onMove(e) {
        const r = input.getBoundingClientRect();
        const over = e.clientX < r.left ? e.clientX - r.left : e.clientX > r.right ? e.clientX - r.right : 0;
        const pulled = decay(over, MAX_OVERFLOW);
        s.shift = pulled * 0.16;                       // up to 8px past the end
        s.overflowTarget = Math.abs(pulled) / MAX_OVERFLOW * 0.3;
        s.target = Math.max(s.target, s.overflowTarget);
        kick();
      }
      input.addEventListener('input', () => {
        if (!s.dragging) return;
        const now = performance.now(), val = Number(input.value);
        const span = Number(input.max) - Number(input.min) || 1;
        const speed = Math.abs(val - s.lastVal) / span / Math.max(0.008, (now - s.lastT) / 1000);   // track widths per second
        s.lastVal = val; s.lastT = now;
        s.target = Math.max(s.overflowTarget || 0, Math.min(0.3, speed * 0.06));
        kick();
      });
      input.addEventListener('pointerdown', e => {
        s.dragging = true; s.lastVal = Number(input.value); s.lastT = performance.now(); s.overflowTarget = 0;
        window.addEventListener('pointermove', onMove, { passive: true });
        const up = () => {
          s.dragging = false; s.target = 0; s.overflowTarget = 0;
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
          kick();
        };
        window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
      });
    });
  }

  /* SplitText: an [data-split] h2 section heading's words rise into place
     (fade + 8px, 40ms apart, ~0.5s), once, when the heading enters the view
     (at once if it is already in view). Only text nodes are wrapped, so the
     heading's text and any inner elements are unchanged. Under reduced
     motion, or without IntersectionObserver, headings are simply shown. */
  function initSplit() {
    const heads = document.querySelectorAll('h2[data-split]');
    if (!heads.length) return;
    const still = reducedMotion() || typeof IntersectionObserver !== 'function';
    if (still) { heads.forEach(h => h.classList.add('split-done')); return; }
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (!e.isIntersecting) return;
        io.unobserve(e.target);
        e.target.classList.remove('split-pending');
        e.target.classList.add('split-play');
      });
    }, { threshold: 0.2 });
    heads.forEach(h => {
      let i = 0;
      const walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
      const texts = [];
      while (walker.nextNode()) texts.push(walker.currentNode);
      texts.forEach(node => {
        const parts = node.nodeValue.split(/(\s+)/);
        if (parts.every(p => !p.trim())) return;
        const frag = document.createDocumentFragment();
        parts.forEach(p => {
          if (!p) return;
          if (!p.trim()) { frag.appendChild(document.createTextNode(p)); return; }
          const w = document.createElement('span');
          w.className = 'split-word';
          w.style.setProperty('--i', Math.min(i++, 8));
          w.textContent = p;
          frag.appendChild(w);
        });
        node.parentNode.replaceChild(frag, node);
      });
      h.classList.add('split-done', 'split-pending');
      io.observe(h);
    });
  }

  /* PixelCard: a newly chosen photo's preview starts as large pixel blocks
     and resolves to full sharpness over ~0.8s (canvas over the preview: the
     photo drawn small, then scaled up with smoothing off, in finer steps).
     Visual only: the upload uses the file, never this canvas. The canvas is
     always removed at the end, if the photo changes, if anything fails, and
     in any case after 1.5s, so a preview is never left pixelated. Under
     reduced motion the sharp preview shows at once. */
  let pixelRun = 0;
  async function pixelReveal(img) {
    const run = ++pixelRun;
    const host = img.parentElement;
    if (host) host.querySelectorAll('canvas.pixel-veil').forEach(c => c.remove());
    if (reducedMotion() || !host || typeof requestAnimationFrame !== 'function') return;
    const src = img.src;
    try { if (img.decode) await img.decode(); } catch (e) { return; }
    if (run !== pixelRun || img.src !== src || !img.naturalWidth) return;
    const w = img.clientWidth, h = img.clientHeight;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!w || !h || !ctx) return;
    host.classList.add('pixel-host');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.className = 'pixel-veil';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    Object.assign(canvas.style, { left: img.offsetLeft + 'px', top: img.offsetTop + 'px', width: w + 'px', height: h + 'px' });
    host.appendChild(canvas);
    // Where object-contain actually draws the photo inside the preview box.
    const fit = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    const dw = img.naturalWidth * fit, dh = img.naturalHeight * fit, dx = (w - dw) / 2, dy = (h - dh) / 2;
    const small = document.createElement('canvas');
    const sctx = small.getContext('2d');
    const BLOCKS = [28, 20, 14, 10, 7, 5, 3, 2], STEP = 100;   // 8 steps x 100ms = 0.8s
    const finish = () => { canvas.remove(); };
    setTimeout(finish, 1500);   // the backstop: never left pixelated
    const start = performance.now();
    let shown = -1;
    function frame(now) {
      if (run !== pixelRun || img.src !== src || !canvas.isConnected) { finish(); return; }
      const k = Math.floor((now - start) / STEP);
      if (k >= BLOCKS.length) { finish(); return; }
      if (k !== shown) {
        shown = k;
        const b = BLOCKS[k];
        small.width = Math.max(1, Math.round(dw / b)); small.height = Math.max(1, Math.round(dh / b));
        sctx.drawImage(img, 0, 0, small.width, small.height);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(small, 0, 0, small.width, small.height, dx, dy, dw, dh);
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* ---------------- Confetti ---------------- */
  function spawnConfetti(originEl) {
    const colors = ['#FAE030', '#FAE030', '#FAE030', '#ECEEF1'];   // the one accent, in three tones, plus ink
    const rect = originEl ? originEl.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0, height: 0 };
    const originX = rect.left + rect.width / 2;
    const originY = rect.top + rect.height / 2;
    for (let i = 0; i < 28; i++) {
      const piece = document.createElement('div');
      piece.className = 'confetti-piece';
      piece.style.left = originX + 'px';
      piece.style.top = originY + 'px';
      piece.style.background = colors[i % colors.length];
      const dx = (Math.random() - 0.5) * 360;
      const dy = (Math.random() * -260) - 40;
      const rot = (Math.random() - 0.5) * 720;
      piece.style.setProperty('--dx', dx + 'px');
      piece.style.setProperty('--dy', dy + 'px');
      piece.style.setProperty('--rot', rot + 'deg');
      document.body.appendChild(piece);
      setTimeout(() => piece.remove(), 1700);
    }
  }

  /* ---------------- Toast ---------------- */
  function toast(message, type = 'info') {
    let root = document.getElementById('toastRoot');
    if (!root) {
      root = document.createElement('div');
      root.id = 'toastRoot';
      root.className = 'fixed bottom-24 lg:bottom-6 right-4 left-4 sm:left-auto sm:right-6 z-[200] flex flex-col gap-2 items-stretch sm:items-end';
      root.setAttribute('role', 'status');
      root.setAttribute('aria-live', 'polite');
      document.body.appendChild(root);
    }
    const colors = { success: 'border-gold/60 text-gold', info: 'border-slate-600 text-white', error: 'border-crimson/70 text-red-300' };
    const el = document.createElement('div');
    el.className = 'toast glass px-4 py-3 rounded-xl text-sm font-medium border ' + (colors[type] || colors.info);
    el.textContent = message;
    root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-visible'));
    setTimeout(() => {
      el.classList.remove('is-visible');
      setTimeout(() => el.remove(), 350);
    }, 3200);
  }

  /* ---------------- Avatars (the ONE shared avatar component) ----------------
     Every place that shows a rider's picture uses these, so they can't drift:
     the account button, the profile page, the Community board and rider pages.
     A picture uploaded on Profile is "/api/avatars/<key>" (worker/avatars.js)
     and comes in two generated sizes: the 128 px variant for small spots, the
     512 px one for large. A Google photo URL is used as it is. No picture, or
     one that fails to load, falls back to the rider's initials. */
  function avatarSrc(url, size = 128) {
    if (typeof url !== 'string' || !url) return null;
    if (/^\/api\/avatars\/[a-f0-9]{32}$/.test(url)) return `${url}/${size > 128 ? 512 : 128}`;
    return /^https:\/\//.test(url) ? url : null;
  }
  function avatarInitials(name) {
    const words = String(name || '').replace(/^@/, '').trim().split(/\s+/).filter(Boolean);
    return (words.map(w => w[0]).slice(0, 2).join('') || 'CH').toUpperCase();
  }
  // Fills `el` (a sized, rounded box) with the picture or the initials tile.
  function renderAvatar(el, { url, name, size = 128, textClass = 'text-sm' } = {}) {
    if (!el) return;
    const tile = () => {
      el.innerHTML = '';
      const span = document.createElement('span');
      span.className = `w-full h-full flex items-center justify-center font-display font-bold ${textClass} bg-slate-800 text-slate-100`;   // neutral, like a contact card: gold stays for actions
      span.textContent = avatarInitials(name);
      el.appendChild(span);
    };
    const src = avatarSrc(url, size);
    if (!src) { tile(); return; }
    el.innerHTML = '';
    const img = document.createElement('img');
    img.src = src;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.className = 'w-full h-full object-cover';
    img.addEventListener('error', tile, { once: true });
    el.appendChild(img);
  }

  /* ---------------- Sighting drawer (shared across pages) ----------------
     POST /api/vehicle-sightings/photo (worker/sightings.js): a required photo
     plus the optional sighting fields, as multipart/form-data, authenticated
     with the same bearer session Tesla/Google sign-in and the account menu
     already use (TESLA_SESSION_KEY). Submitting only ever queues a PENDING,
     private sighting for review; nothing about it is public, and no vehicle
     is created or changed by it (that trust boundary lives entirely in the
     backend). The server validates the photo itself; the checks here are
     only for fast, friendly feedback. */
  const SIGHTING_ERROR_MESSAGES = {
    invalid_license_plate: "That doesn't look like a valid license plate.",
    invalid_service_area: 'Choose a city from the list first.',
    location_outside_area: "That location isn't in the city you chose. Pick a location in that city's area.",
    invalid_observed_at: "That doesn't look like a valid date and time.",
    missing_photo: 'Please add a photo of the Cybercab.',
    unsupported_file_type: 'Please choose a JPEG, PNG or WebP photo.',
    invalid_location: 'Choose the location from the suggestions list.',
    invalid_traffic_camera: 'Traffic cameras are in Austin. Choose Austin as the city, or "Not a traffic camera".',
    location_unavailable: "Location search isn't available right now. Try again, or leave Location empty.",
    invalid_form_data: "That sighting couldn't be submitted. Check the fields and try again.",
    invalid_body: "That sighting couldn't be submitted. Check the fields and try again."
  };

  const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const MAX_PHOTO_BYTES = 10 * 1024 * 1024;       // the server's limit (worker/sightings.js)
  const MAX_PICKED_BYTES = 40 * 1024 * 1024;      // larger picks are shrunk below before upload
  const MAX_PHOTO_EDGE = 2560;

  // Re-encodes the photo as a JPEG no larger than MAX_PHOTO_EDGE on its long
  // edge. This keeps phone photos well under the upload limit, bakes in the
  // camera's rotation, and drops embedded metadata (EXIF, including any GPS
  // position) — nothing about the photo beyond its pixels is needed. Falls
  // back to the original file where the browser can't do this.
  async function preparePhoto(file) {
    try {
      if (!window.createImageBitmap) return file;
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      if (bitmap.close) bitmap.close();
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88));
      return blob ? new File([blob], 'sighting.jpg', { type: 'image/jpeg' }) : file;
    } catch (err) {
      return file;
    }
  }

  const SIGN_IN_PAGE = 'signin.html';   // relative on purpose: vehicle.html's <base href="/"> makes it resolve from the site root

  /* Signing in brings the rider back to the page they were on (owner,
     Nov 2026). It never routes to Link Gmail on its own: a rider whose Gmail
     is already linked kept landing there after every sign-in, because a
     sign-in with no page requested defaulted to /link-gmail. Gmail setup is
     opened on purpose (Rider Data, receipts), never forced. The page is a
     same-site path only; the sign-in page and the Worker
     (worker/google-auth.js sanitizeReturnPath) both check it again. */
  const ONE_TIME_PARAMS = ['signin', 'tesla', 'account'];
  function signInHref(target) {
    let path = target;
    if (!path) {
      const params = new URLSearchParams(location.search);
      ONE_TIME_PARAMS.forEach(k => params.delete(k));
      const query = params.toString();
      path = location.pathname + (query ? '?' + query : '');
    }
    if (typeof path !== 'string' || path[0] !== '/' || path[1] === '/' || path[1] === '\\' || /^\/(signin(\.html)?|api\/|oauth\/)/.test(path)) return SIGN_IN_PAGE;
    return SIGN_IN_PAGE + '?returnTo=' + encodeURIComponent(path);
  }
  // Every plain Sign In link on the page (header, signed-out prompts) asks to come back here.
  function initSignInLinks() {
    document.querySelectorAll('a[href]').forEach(a => {
      if (/^\/?signin(\.html)?$/.test(a.getAttribute('href'))) a.setAttribute('href', signInHref());
    });
  }

  function initSightingDrawer() {
    const drawer = document.getElementById('sightingDrawer');
    const backdrop = document.getElementById('sightingBackdrop');
    const form = document.getElementById('sightingForm');
    const signInRequired = document.getElementById('sightingSignInRequired');
    if (!drawer || !backdrop || !form || !signInRequired) return;

    const openBtns = [document.getElementById('openSightingDrawer'), document.getElementById('heroSightingBtn')].filter(Boolean);
    const closeBtn = document.getElementById('closeSightingDrawer');
    const submitBtn = document.getElementById('sightingSubmitBtn');
    const photoField = document.getElementById('sightingPhoto');
    const photoPreview = document.getElementById('sightingPhotoPreview');
    const photoPrompt = document.getElementById('sightingPhotoPrompt');
    const photoError = document.getElementById('sightingPhotoError');
    const serviceAreaField = document.getElementById('sightingServiceArea');
    const locationField = document.getElementById('sightingLoc');
    const dateField = document.getElementById('sightingDate');
    const notesField = document.getElementById('sightingNotes');
    const plateField = document.getElementById('sightingVehicle');
    const success = document.getElementById('sightingSuccess');
    const locIdField = document.getElementById('sightingLocId');
    const locOptions = document.getElementById('sightingLocOptions');
    const locError = document.getElementById('sightingLocError');
    const cameraField = document.getElementById('sightingCamera');
    const cameraWrap = document.getElementById('sightingCameraWrap');
    const cameraSearch = document.getElementById('sightingCameraSearch');
    let inFlight = false;
    let previewUrl = null;

    // Re-checked every time the drawer opens (not just once at page load) so
    // signing in/out between openings is reflected without a page reload.
    function refreshAuthGate() {
      const signedIn = !!localStorage.getItem(TESLA_SESSION_KEY);
      signInRequired.classList.toggle('hidden', signedIn);
      form.classList.toggle('hidden', !signedIn);
      if (success) success.classList.add('hidden');
      return signedIn;
    }

    function showPhotoError(message) {
      photoError.textContent = message || '';
      photoError.classList.toggle('hidden', !message);
    }

    function clearPhoto() {
      if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
      photoPreview.removeAttribute('src');
      photoPreview.classList.add('hidden');
      photoPrompt.textContent = 'Upload Photo';
    }

    function resetForm() {
      form.reset();
      clearPhoto();
      showPhotoError('');
      if (locIdField) locIdField.value = '';
      showLocError('');
      closeLocOptions();
      syncLocationToCity();
      renderTrafficCameras();   // the search box was cleared: the full list again
    }

    // ---- City first: the City dropdown is built from the supported service
    // areas (GET /api/service-areas, worker/service-areas.js), and Location
    // stays disabled until a City is chosen. Location suggestions come only
    // from that City's area; changing the City clears the Location.
    const selectedArea = () => {
      const value = serviceAreaField.value;
      if (!value) return null;
      const opt = [...serviceAreaField.options].find(o => o.value === value);
      return { key: (opt && opt.dataset.key) || value.toLowerCase(), name: value };
    };

    function syncLocationToCity() {
      if (!locationField) return;
      const area = selectedArea();
      locationField.disabled = !area;
      locationField.placeholder = area ? `Search an address or place in ${area.name}` : 'Choose a city first';
    }

    let areasLoaded = false;
    async function loadServiceAreas() {
      if (areasLoaded) return;
      try {
        const resp = await fetch(TESLA_WORKER_URL + '/api/service-areas');
        const areas = resp.ok ? ((await resp.json()) || {}).areas : null;
        if (!Array.isArray(areas)) return;
        const current = serviceAreaField.value;
        [...serviceAreaField.options].slice(1).forEach(o => o.remove());   // keep "Choose a city"
        areas.forEach(a => {
          const opt = document.createElement('option');
          opt.value = a.name;
          opt.dataset.key = a.key;
          opt.textContent = a.name;
          serviceAreaField.appendChild(opt);
        });
        if (current) serviceAreaField.value = current;
        areasLoaded = true;
        syncLocationToCity();
      } catch (e) { /* retried the next time the drawer opens */ }
    }

    // ---- Traffic camera (optional, MODERATORS ONLY): the selected city's
    // cameras, from the same list the server checks against
    // (public/data/traffic-cameras.json, each entry tagged with its city; an
    // untagged one is Austin). With no city or Austin chosen, exactly the
    // Austin cameras; with Dallas, the TxDOT Dallas cameras. Left at "Not a
    // traffic camera", nothing about the sighting changes.
    // The field starts hidden (taking no space) and is shown only once the
    // server says this session is a moderator's (GET /api/moderation/access);
    // any doubt (signed out, an error) keeps it hidden. The server enforces it
    // too: a camera from anyone else is ignored (worker/sightings.js).
    let cameraAllowed = false;
    let cameraAccessFor = null;   // the session the answer is for
    async function checkCameraAccess() {
      const session = localStorage.getItem(TESLA_SESSION_KEY);
      if (session === cameraAccessFor) return;
      cameraAccessFor = session;
      let allowed = false;
      if (session) {
        try {
          const resp = await fetch(TESLA_WORKER_URL + '/api/moderation/access', { headers: { Authorization: 'Bearer ' + session } });
          const access = resp.ok ? await resp.json() : null;
          allowed = !!(access && access.moderator === true);
        } catch (e) { allowed = false; cameraAccessFor = null; }   // asked again at the next opening
      }
      if (localStorage.getItem(TESLA_SESSION_KEY) !== session) return;   // signed in/out meanwhile
      cameraAllowed = allowed;
      if (cameraWrap) cameraWrap.classList.toggle('hidden', !allowed);
      if (!allowed && cameraField) cameraField.value = '';
      if (allowed) loadTrafficCameras();
    }
    let camerasLoaded = false;
    let allCameras = [];
    const cameraHelp = document.getElementById('sightingCameraHelp');
    const cameraHelpAustin = cameraHelp ? cameraHelp.textContent : '';
    const CAMERA_HELP = {
      dallas: cameraHelpAustin.replace('a City of Austin traffic-camera capture', 'a TxDOT (Dallas-area) traffic-camera capture')
    };
    const cameraCityKey = () => { const a = selectedArea(); return a && a.key === 'dallas' ? 'dallas' : 'austin'; };
    function renderTrafficCameras() {
      if (!cameraField) return;
      const city = cameraCityKey();
      const current = cameraField.value;
      // The search box narrows the list by name or number; the chosen camera always stays listed.
      const q = cameraSearch ? cameraSearch.value.trim().toLowerCase() : '';
      [...cameraField.options].slice(1).forEach(o => o.remove());   // keep "Not a traffic camera"
      allCameras.filter(c => (c.city || 'austin') === city)
        .filter(c => !q || c.camera_id === current || c.name.toLowerCase().includes(q) || String(c.camera_id).toLowerCase().includes(q))
        .sort((a, b) => a.name.localeCompare(b.name) || a.camera_id.localeCompare(b.camera_id, undefined, { numeric: true })).forEach(c => {
          const opt = document.createElement('option');
          opt.value = c.camera_id;
          opt.textContent = `${c.name} (#${c.camera_id})`;
          cameraField.appendChild(opt);
        });
      // A camera from the other city is not kept.
      cameraField.value = current && [...cameraField.options].some(o => o.value === current) ? current : '';
      if (cameraHelp) cameraHelp.textContent = camerasFailed ? "Couldn't load the camera list. Close and reopen this form to try again."
        : q && cameraField.options.length === 1 ? 'No camera matches that search.' : (CAMERA_HELP[city] || cameraHelpAustin);
    }
    let camerasFailed = false;
    if (cameraSearch) cameraSearch.addEventListener('input', renderTrafficCameras);
    async function loadTrafficCameras() {
      if (camerasLoaded || !cameraField) return;
      try {
        const resp = await fetch('data/traffic-cameras.json');
        const cameras = resp.ok ? await resp.json() : null;
        if (!Array.isArray(cameras)) throw new Error('camera list');
        allCameras = cameras;
        camerasFailed = false;
        renderTrafficCameras();
        camerasLoaded = true;
      } catch (e) { camerasFailed = true; renderTrafficCameras(); /* retried the next time the drawer opens */ }
    }

    serviceAreaField.addEventListener('change', () => {
      renderTrafficCameras();   // the camera list follows the City
      // A picked Location may not be in the new City: start it over.
      locationField.value = '';
      if (locIdField) locIdField.value = '';
      showLocError('');
      closeLocOptions();
      syncLocationToCity();
    });

    // ---- Location: real places only (search + pick from the list) ----
    // Typing searches GET /api/places (worker/places.js); a place counts only
    // once it is picked from the list, which sets sightingLocId. Typing again
    // afterwards un-picks it. The server re-checks the picked place.
    let locResults = [];
    let locQuery = '';        // the search text that produced locResults
    let pickedQuery = '';     // ...and the one the picked place came from (sent so the server can re-run it)
    let locActive = -1;
    let locTimer = null;
    let locSeq = 0;

    function showLocError(message) {
      if (!locError) return;
      locError.textContent = message || '';
      locError.classList.toggle('hidden', !message);
    }

    function closeLocOptions() {
      if (!locOptions) return;
      locOptions.classList.add('hidden');
      locOptions.replaceChildren();
      locationField.setAttribute('aria-expanded', 'false');
      locationField.removeAttribute('aria-activedescendant');
      locResults = [];
      locActive = -1;
    }

    function renderLocOptions(message) {
      locOptions.replaceChildren();
      if (message) {
        const li = document.createElement('li');
        li.className = 'px-3 py-2.5 text-xs text-slate-500';
        li.textContent = message;
        locOptions.appendChild(li);
      }
      locResults.forEach((place, i) => {
        const li = document.createElement('li');
        li.id = `sightingLocOption${i}`;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', String(i === locActive));
        li.className = 'px-3 py-2.5 text-sm cursor-pointer text-slate-200 hover:bg-white/5' + (i === locActive ? ' bg-white/10' : '');
        li.textContent = place.label;
        // mousedown (not click) so the choice lands before the input blurs.
        li.addEventListener('mousedown', e => { e.preventDefault(); pickPlace(i); });
        locOptions.appendChild(li);
      });
      locOptions.classList.remove('hidden');
      locationField.setAttribute('aria-expanded', 'true');
      if (locActive >= 0) locationField.setAttribute('aria-activedescendant', `sightingLocOption${locActive}`);
      else locationField.removeAttribute('aria-activedescendant');
    }

    function pickPlace(i) {
      const place = locResults[i];
      if (!place) return;
      locationField.value = place.label;
      locIdField.value = place.id;
      pickedQuery = locQuery;
      showLocError('');
      closeLocOptions();
    }

    async function searchPlaces(query) {
      const seq = ++locSeq;
      const area = selectedArea();
      if (!area) return;
      const sessionId = localStorage.getItem(TESLA_SESSION_KEY);
      let places = null;
      try {
        const resp = await fetch(TESLA_WORKER_URL + '/api/places?q=' + encodeURIComponent(query) + '&area=' + encodeURIComponent(area.key), {
          headers: { Authorization: 'Bearer ' + sessionId }
        });
        if (resp.ok) places = ((await resp.json()) || {}).places || [];
      } catch (e) { places = null; }
      if (seq !== locSeq || locationField.value.trim() !== query) return;   // a newer search superseded this one
      locResults = places || [];
      locQuery = query;
      locActive = -1;
      renderLocOptions(places === null ? "Location search isn't available right now." : (locResults.length ? '' : `No matching places in ${area.name}. Try a street or landmark.`));
    }

    if (locationField && locIdField && locOptions) {
      locationField.addEventListener('input', () => {
        locIdField.value = '';          // typed text is never a chosen place
        showLocError('');
        clearTimeout(locTimer);
        const query = locationField.value.trim().replace(/\s+/g, ' ');
        if (query.length < 3) { locSeq++; closeLocOptions(); return; }
        locTimer = setTimeout(() => searchPlaces(query), 250);
      });
      locationField.addEventListener('keydown', e => {
        if (locOptions.classList.contains('hidden') || !locResults.length) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); locActive = (locActive + 1) % locResults.length; renderLocOptions(''); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); locActive = (locActive - 1 + locResults.length) % locResults.length; renderLocOptions(''); }
        else if (e.key === 'Enter' && locActive >= 0) { e.preventDefault(); pickPlace(locActive); }
        else if (e.key === 'Escape') { closeLocOptions(); }
      });
      locationField.addEventListener('blur', () => setTimeout(closeLocOptions, 150));
    }

    // Signed out: the drawer is never opened. The visitor goes straight to the
    // existing sign-in page (Google), so the submit form is only ever reachable
    // signed in. The in-drawer sign-in prompt above stays as the fallback for a
    // session that turns out to be rejected while the drawer is already open.
    function open() {
      if (!refreshAuthGate()) { window.location.href = signInHref(); return; }
      // No future dates in the picker (the server rejects them too).
      if (dateField) {
        const now = new Date();
        dateField.max = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      }
      loadServiceAreas();
      checkCameraAccess();
      drawer.classList.add('is-open'); backdrop.classList.add('is-open');
    }
    function close() { drawer.classList.remove('is-open'); backdrop.classList.remove('is-open'); }

    openBtns.forEach(btn => btn.addEventListener('click', open));
    if (closeBtn) closeBtn.addEventListener('click', close);
    backdrop.addEventListener('click', close);

    // Preview + quick type/size check as soon as a photo is picked.
    photoField.addEventListener('change', () => {
      clearPhoto();
      showPhotoError('');
      const file = photoField.files && photoField.files[0];
      if (!file) return;
      if (!PHOTO_TYPES.includes(file.type)) { showPhotoError(SIGHTING_ERROR_MESSAGES.unsupported_file_type); photoField.value = ''; return; }
      if (file.size > MAX_PICKED_BYTES) { showPhotoError('That photo is too large. Please choose one under 10 MB.'); photoField.value = ''; return; }
      try {
        previewUrl = URL.createObjectURL(file);
        photoPreview.src = previewUrl;
        photoPreview.classList.remove('hidden');
        pixelReveal(photoPreview);   // visual only (PixelCard, above)
      } catch (err) { /* no preview; the upload still works */ }
      photoPrompt.textContent = 'Change Photo';
    });

    // Drag and drop: an image dropped anywhere on the dropzone becomes the
    // input's file and goes through the same check and preview as a pick.
    const dropzone = photoField.closest('label');
    if (dropzone) {
      dropzone.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
      dropzone.addEventListener('drop', e => {
        const files = e.dataTransfer && e.dataTransfer.files;
        if (!files || !files.length) return;
        e.preventDefault();
        try { photoField.files = files; } catch (err) { return; }
        photoField.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }

    if (success) {
      document.getElementById('sightingAnother').addEventListener('click', () => {
        success.classList.add('hidden');
        form.classList.remove('hidden');
      });
      document.getElementById('sightingDone').addEventListener('click', close);
    }

    function setSubmitting(submitting) {
      inFlight = submitting;
      submitBtn.disabled = submitting;
      submitBtn.textContent = submitting ? 'Uploading…' : 'Submit';
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (inFlight) return; // guards a double-click/rapid-repeat submit

      // The authoritative check is always the sessionId read fresh right
      // here — refreshAuthGate() at open-time is just the honest UI state;
      // this covers a sign-out that happened while the drawer was open.
      const sessionId = localStorage.getItem(TESLA_SESSION_KEY);
      if (!sessionId) { refreshAuthGate(); return; }

      const picked = photoField.files && photoField.files[0];
      if (!picked) { showPhotoError(SIGHTING_ERROR_MESSAGES.missing_photo); return; }
      // A location needs a city (only that city's places are allowed).
      if (locationField.value.trim() && !selectedArea()) {
        showLocError(SIGHTING_ERROR_MESSAGES.invalid_service_area);
        return;
      }
      // A typed location that wasn't picked from the list isn't a real place.
      if (locationField.value.trim() && !(locIdField && locIdField.value)) {
        showLocError(SIGHTING_ERROR_MESSAGES.invalid_location);
        return;
      }

      setSubmitting(true);
      const photo = await preparePhoto(picked);
      if (photo.size > MAX_PHOTO_BYTES) {
        setSubmitting(false);
        showPhotoError('That photo is too large. Please choose one under 10 MB.');
        return;
      }

      const body = new FormData();
      body.append('photo', photo, photo.name || 'sighting.jpg');
      const fields = {
        service_area: serviceAreaField.value.trim(),
        approx_location: locationField.value.trim(),
        notes: notesField ? notesField.value.trim() : '',
        license_plate: plateField.value.trim()   // never the old "Unlisted" fallback. Missing stays missing
      };
      // Only the DATE is chosen; the server records the exact time of
      // submission in the area's local time (worker/timezones.js). The
      // browser's own time zone is sent as a fallback for an unknown area.
      if (dateField && dateField.value) fields.observed_date = dateField.value;
      try { fields.time_zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* optional */ }
      if (fields.approx_location && locIdField) { fields.location_id = locIdField.value; fields.location_query = pickedQuery; }
      if (cameraAllowed && cameraField && cameraField.value) fields.camera_id = cameraField.value;
      Object.entries(fields).forEach(([k, v]) => { if (v) body.append(k, v); });

      let resp;
      try {
        resp = await fetch(TESLA_WORKER_URL + '/api/vehicle-sightings/photo', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + sessionId },   // the browser sets the multipart Content-Type
          body
        });
      } catch (err) {
        setSubmitting(false);
        toast("Couldn't submit the sighting. Please try again.", 'error');
        return; // entered fields and the chosen photo are left as they were
      }

      let json = null;
      try { json = await resp.json(); } catch (err) { /* non-JSON body */ }
      setSubmitting(false);

      if (resp.status === 401) {
        localStorage.removeItem(TESLA_SESSION_KEY);
        refreshAuthGate();
        return;
      }
      if (resp.status === 400) {
        const code = json && json.error;
        const message = (code && SIGHTING_ERROR_MESSAGES[code]) || SIGHTING_ERROR_MESSAGES.invalid_body;
        if (code === 'missing_photo' || code === 'unsupported_file_type') showPhotoError(message);
        else if (code === 'invalid_location' || code === 'location_outside_area') showLocError(message);
        else toast(message, 'error');
        return;
      }
      if (resp.status === 413) {
        showPhotoError('That photo is too large. Please choose one under 10 MB.');
        return;
      }
      if (resp.status === 502 && json && json.error === 'location_unavailable') {
        showLocError(SIGHTING_ERROR_MESSAGES.location_unavailable);
        return;
      }
      if (!resp.ok) {
        toast("Couldn't submit the sighting. Please try again.", 'error');
        return;
      }

      if (json && json.duplicate) {
        toast('That sighting was already submitted.', 'info');
        close();
        resetForm();
        return;
      }
      resetForm();
      form.classList.add('hidden');
      if (success) success.classList.remove('hidden');
      else { toast('SIGHTING SUBMITTED!', 'success'); close(); }
    });
  }

  /* ---------------- Ambient particles ---------------- */
  // Retired in the redesign (the backdrop is still; motion is reserved for
  // content and feedback). Kept as a no-op so callers don't break.
  function initParticles() {
    return;
    const mesh = document.querySelector('.bg-mesh');
    if (!mesh) return;
    for (let i = 0; i < 14; i++) {
      const p = document.createElement('div');
      p.className = 'particle';
      const size = 2 + Math.random() * 4;
      p.style.width = size + 'px';
      p.style.height = size + 'px';
      p.style.left = Math.random() * 100 + '%';
      p.style.bottom = '-20px';
      p.style.animationDuration = (14 + Math.random() * 14) + 's';
      p.style.animationDelay = (Math.random() * 14) + 's';
      mesh.appendChild(p);
    }
  }

  /* ---------------- Tesla account link (real OAuth via Cloudflare Worker) ----------------
     The Worker holds the Tesla client secret and all tokens server-side; this
     script only ever learns a boolean "linked" state via a same-origin-safe
     cross-site fetch (credentials: 'include' + the Worker's own CORS allow-list). */
  // Version/alias previews have isolated sessions and must keep their auth
  // checks on the preview Worker that created the session.
  const TESLA_WORKER_URL = /^.+-cybercabhunter\.contactjoeclos\.workers\.dev$/.test(location.hostname)
    ? location.origin : 'https://cybercabhunter.contactjoeclos.workers.dev';
  const TESLA_ICON_SVG = '<path d="M11.46 20.846a12 12 0 0 1 -7.96 -14.846a12 12 0 0 0 8.5 -3a12 12 0 0 0 8.5 3a12 12 0 0 1 -.09 7.06"/> <path d="M15 19l2 2l4 -4"/>';   // Tabler 'shield-check' (MIT)

  const TESLA_SESSION_KEY = 'teslaSessionId';

  function initTeslaLink() {
    // The callback hands back a one-time session ID in the URL fragment
    // (never sent to any server) the first time the browser lands here after
    // linking. Capture it into localStorage, then scrub it from the URL.
    // This ID is not a Tesla token — it's an opaque pointer to the token
    // record the Worker keeps server-side; a cross-site cookie would have
    // worked the same way in principle, but Chrome/Safari both block
    // third-party cookies by default, so the Worker uses this instead and
    // the frontend sends it back explicitly as an Authorization header.
    const hashMatch = location.hash.match(/tesla_session=([^&]+)/);
    if (hashMatch) {
      localStorage.setItem(TESLA_SESSION_KEY, decodeURIComponent(hashMatch[1]));
      history.replaceState(null, '', location.pathname + location.search);
    }

    // Show a one-time result toast for a just-completed OAuth round trip,
    // then scrub the query param so it doesn't re-fire on refresh/share.
    const params = new URLSearchParams(location.search);
    const result = params.get('tesla');
    if (result) {
      const messages = {
        linked: ['Tesla account linked', 'success'],
        cancelled: ['Tesla linking was cancelled.', 'info'],
        invalid_state: ['Tesla linking failed. Please try again.', 'error'],
        token_exchange_failed: ['Tesla linking failed. Please try again.', 'error'],
        already_linked_elsewhere: ['That Tesla account is already linked to a different sign-in.', 'error'],
        error: ['Tesla linking failed. Please try again.', 'error']
      };
      const [msg, type] = messages[result] || messages.error;
      toast(msg, type);
      params.delete('tesla');
      const query = params.toString();
      history.replaceState(null, '', location.pathname + (query ? '?' + query : ''));
    }

    // Same one-time toast/scrub for the Google Sign-In round trip
    // (worker/google-auth.js's callback uses ?signin= instead of ?tesla=
    // since it's not Tesla-specific).
    // After a self-serve account deletion (profile.html -> DELETE /api/account).
    if (params.get('account') === 'deleted') {
      toast('Your account has been deleted.', 'success');
      params.delete('account');
      const query = params.toString();
      history.replaceState(null, '', location.pathname + (query ? '?' + query : ''));
    }

    const signinResult = params.get('signin');
    if (signinResult) {
      const messages = {
        success: ['Signed in', 'success'],
        cancelled: ['Sign-in was cancelled.', 'info'],
        invalid_state: ['Sign-in failed. Please try again.', 'error'],
        token_exchange_failed: ['Sign-in failed. Please try again.', 'error'],
        unverified_email: ['Your Google account email isn’t verified yet. Verify it with Google, then try again.', 'error'],
        error: ['Sign-in failed. Please try again.', 'error']
      };
      const [msg, type] = messages[signinResult] || messages.error;
      toast(msg, type);
      params.delete('signin');
      const query = params.toString();
      history.replaceState(null, '', location.pathname + (query ? '?' + query : ''));
    }

    const btn = document.getElementById('teslaLinkBtn');
    if (!btn) return;

    const sessionId = localStorage.getItem(TESLA_SESSION_KEY);
    const startUrl = TESLA_WORKER_URL + '/oauth/tesla/start';

    // What connecting Tesla actually does: it gives Cybercab Hunter access to
    // the eligible vehicle information on the rider's Tesla account. It does
    // NOT import Robotaxi ride history — rides come from receipts.
    btn.href = startUrl;
    btn.title = 'Connect your Tesla account so Cybercab Hunter can see your eligible Tesla vehicle information. This does not import Robotaxi ride history.';
    btn.innerHTML = `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TESLA_ICON_SVG}</svg>Link Tesla Account`;

    // The button only exists for a moderator who is signed in (Google Sign-In is
    // how an account is created) and has not linked Tesla yet. Signed out, or
    // once linked, it is hidden — it starts hidden in the markup, so nothing
    // flashes while /api/me answers, and any failure leaves it hidden.
    // Unlinking, if the account is signed in, happens from rider-data.html.
    function render(show) {
      btn.classList.toggle('hidden', !show);
    }

    if (sessionId) {
      fetch(TESLA_WORKER_URL + '/api/me', { headers: { Authorization: 'Bearer ' + sessionId } })
        .then(r => r.ok ? r.json() : null)
        .then(async d => {
          // Hidden when already linked, or when the server has no Tesla credentials yet (available: false).
          if (!d || d.authenticated !== true || (d.tesla && (d.tesla.connected || d.tesla.available === false))) { render(false); return; }
          const response = await fetch(TESLA_WORKER_URL + '/api/moderation/access', { headers: { Authorization: 'Bearer ' + sessionId } });
          const access = response.ok ? await response.json() : null;
          render(!!(access && access.moderator === true));
        })
        .catch(() => render(false));
    }

    // A signed-in browser must tell the Worker WHICH account is linking so
    // Tesla attaches to it instead of creating a separate account — but the
    // long-lived session id must never appear in a URL. So ask (over an
    // authenticated fetch) for a one-time, two-minute link token and put only
    // that in the URL. Signed out, this is just an ordinary link.
    btn.addEventListener('click', (e) => {
      if (!sessionId) { btn.textContent = 'Connecting…'; return; }
      e.preventDefault();
      const label = btn.innerHTML;
      btn.textContent = 'Connecting…';
      fetch(TESLA_WORKER_URL + '/oauth/tesla/link', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + sessionId }
      })
        .then(r => r.ok ? r.json() : null)
        .then(d => {
          // A rejected session means we aren't really signed in — the plain flow is right then.
          location.href = startUrl + (d && d.link_token ? '?link=' + encodeURIComponent(d.link_token) : '');
        })
        .catch(() => {
          // Never silently fall back to a plain link here: for a signed-in
          // rider that would create a second, separate account.
          btn.innerHTML = label;
          toast('Could not start Tesla linking. Please try again.', 'error');
        });
    });
  }

  /* ---------------- Account menu (real session via /api/me) ----------------
     Signed-in state is driven by the same opaque bearer session Tesla
     linking uses (TESLA_SESSION_KEY) — Google Sign-In's OAuth callback hands
     one back through the identical #tesla_session= fragment (see
     worker/google-auth.js), so this reads whichever provider created it the
     same way. */
  const PERSON_ICON_SVG = '<path d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0"/> <path d="M6 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"/>';   // Tabler 'user' (MIT)

  function initAccountMenu() {
    const signedOut = document.getElementById('accountSignedOut');
    const signedIn = document.getElementById('accountSignedIn');
    if (!signedOut || !signedIn) return;

    function showSignedOut() {
      signedOut.classList.remove('hidden');
      signedIn.classList.add('hidden');
    }

    function showSignedIn({ label, avatarUrl, onSignOut }) {
      signedOut.classList.add('hidden');
      signedIn.classList.remove('hidden');

      const avatarIcon = document.getElementById('accountAvatarIcon');
      const avatarImg = document.getElementById('accountAvatarImg');
      if (avatarSrc(avatarUrl, 128) && avatarImg) {
        avatarImg.src = avatarSrc(avatarUrl, 128);
        avatarImg.classList.remove('hidden');
        if (avatarIcon) avatarIcon.classList.add('hidden');
      } else {
        if (avatarImg) avatarImg.classList.add('hidden');
        if (avatarIcon) { avatarIcon.classList.remove('hidden'); avatarIcon.innerHTML = PERSON_ICON_SVG; }
      }

      const providerLabel = document.getElementById('accountMenuProviderLabel');
      if (providerLabel) providerLabel.textContent = label;

      // Slides in from the right, same drawer/backdrop pattern as the
      // "Submit" sighting drawer — not a small anchored popover.
      const trigger = document.getElementById('accountMenuTrigger');
      const drawer = document.getElementById('accountDrawer');
      const backdrop = document.getElementById('accountBackdrop');
      const closeBtn = document.getElementById('closeAccountDrawer');
      if (trigger && drawer && backdrop) {
        function openDrawer() { drawer.classList.add('is-open'); backdrop.classList.add('is-open'); }
        function closeDrawer() { drawer.classList.remove('is-open'); backdrop.classList.remove('is-open'); }
        trigger.addEventListener('click', openDrawer);
        if (closeBtn) closeBtn.addEventListener('click', closeDrawer);
        backdrop.addEventListener('click', closeDrawer);
      }

      const signOutBtn = document.getElementById('accountMenuSignOut');
      if (signOutBtn) signOutBtn.addEventListener('click', onSignOut);
    }

    // A "Moderation" entry beside Profile / Rider Data, for moderators only.
    // It is a convenience and nothing more: whether the account is a moderator
    // comes from the server (GET /api/moderation/access, which answers only
    // about the caller's own account), and every moderation API call is
    // authorized again server-side. Anything unexpected leaves the link out.
    function showModerationLink(sessionId) {
      const anchor = document.querySelector('#accountDrawer a[href="rider-data.html"]');
      if (!anchor || document.getElementById('accountMenuModeration')) return;
      fetch(TESLA_WORKER_URL + '/api/moderation/access', { headers: { Authorization: 'Bearer ' + sessionId } })
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          if (!d || d.moderator !== true || document.getElementById('accountMenuModeration')) return;
          const link = anchor.cloneNode(false);
          link.id = 'accountMenuModeration';
          link.setAttribute('href', '/moderation');
          link.innerHTML = '<svg class="w-4 h-4 text-slate-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M11.46 20.846a12 12 0 0 1 -7.96 -14.846a12 12 0 0 0 8.5 -3a12 12 0 0 0 8.5 3a12 12 0 0 1 -.09 7.06"/> <path d="M15 19l2 2l4 -4"/></svg>Moderation';
          anchor.insertAdjacentElement('afterend', link);
        })
        .catch(() => { /* no link on any failure */ });
    }

    const sessionId = localStorage.getItem(TESLA_SESSION_KEY);
    if (!sessionId) {
      showSignedOut();
      return;
    }

    fetch(TESLA_WORKER_URL + '/api/me', {
      headers: { Authorization: 'Bearer ' + sessionId }
    })
      .then(r => r.ok ? r.json() : { authenticated: false })
      .then(d => {
        if (!d.authenticated) {
          localStorage.removeItem(TESLA_SESSION_KEY);
          showSignedOut();
          return;
        }
        showModerationLink(sessionId);
        showSignedIn({
          label: d.user.display_name || 'Signed in',
          avatarUrl: d.user.avatar_url,
          onSignOut: () => {
            fetch(TESLA_WORKER_URL + '/oauth/tesla/disconnect', {
              method: 'POST',
              headers: { Authorization: 'Bearer ' + sessionId }
            }).finally(() => {
              localStorage.removeItem(TESLA_SESSION_KEY);
              location.href = 'index.html';
            });
          }
        });
      })
      .catch(() => showSignedOut());
  }

  /* ---------------- Map side drawer (Zones, Replay) ----------------
     Below lg the map fills the screen and its panel slides in from the left
     over a blurred, darkened map (css/style.css .map-drawer). lg and up keep
     the floating panel; there the toggle, close row and backdrop are hidden. */
  function initMapDrawer() {
    const toggle = document.querySelector('[data-map-drawer-toggle]');
    if (!toggle) return;
    const panel = document.getElementById(toggle.getAttribute('aria-controls'));
    const backdrop = document.querySelector('[data-map-drawer-backdrop]');
    if (!panel || !backdrop) return;
    const set = (open, moveFocus) => {
      panel.classList.toggle('is-open', open);
      backdrop.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      if (!moveFocus) return;
      if (open) { const close = panel.querySelector('[data-map-drawer-close]'); if (close) close.focus(); }
      else toggle.focus();
    };
    toggle.addEventListener('click', () => set(!panel.classList.contains('is-open'), true));
    backdrop.addEventListener('click', () => set(false, true));
    panel.querySelectorAll('[data-map-drawer-close]').forEach(b => b.addEventListener('click', () => set(false, true)));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && panel.classList.contains('is-open')) set(false, true); });
    // A choice made inside the drawer that the map then shows (the Zones
    // page's city switch fires 'map-drawer-dismiss' when the city changes):
    // close it so the map's move is visible. Only an open drawer (below lg);
    // focus returns to the toggle, so it reopens as usual.
    panel.addEventListener('map-drawer-dismiss', () => { if (panel.classList.contains('is-open')) set(false, true); });
    if (!window.matchMedia) return;
    const wide = window.matchMedia('(min-width: 1024px)');
    const onWide = () => { if (wide.matches) set(false, false); };
    if (wide.addEventListener) wide.addEventListener('change', onWide); else wide.addListener(onWide);
  }

  /* ---------------- Init ---------------- */
  /* BorderGlow (css/style.css .bg-glow): a port of React Bits BorderGlow onto
     the cards marked [data-glow] (owner's choice, Oct 2026: the vehicle
     cards on Cars; on Sightings everything but the city/sort bar; the
     Community stat tiles; the Fleet ROI result tiles — nothing else). One
     delegated listener sets the component's two values on the card under a
     mouse or pen pointer: --edge-proximity (0 at the center .. 100 on the
     edge, the nearer axis) and --cursor-angle (0deg = up). The card gets two
     empty decorative spans the first time a pointer reaches it (again if its
     content is re-rendered). A static card is made position:relative for them
     only when that can't move anything inside it (no absolutely positioned
     descendants). Touch screens get nothing. */
  function initBorderGlow() {
    if (!window.matchMedia || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    let current = null, raf = 0, last = null;
    const usable = el => {
      if (el.dataset.glowReady) return el.dataset.glowReady === '1';
      let ok = true;
      if (getComputedStyle(el).position === 'static') {
        ok = ![...el.querySelectorAll('[class*="absolute"], [style*="absolute"]')].some(d => getComputedStyle(d).position === 'absolute');
        if (ok) el.classList.add('bg-glow-pos');
      }
      el.dataset.glowReady = ok ? '1' : '0';
      if (ok) el.classList.add('bg-glow');
      return ok;
    };
    const ensureLayers = el => {
      for (const cls of ['bg-glow-under', 'bg-glow-edge']) {
        if (el.querySelector(`:scope > .${cls}`)) continue;
        const layer = document.createElement('span');
        layer.className = cls;
        layer.setAttribute('aria-hidden', 'true');
        el.appendChild(layer);
      }
    };
    const off = el => { if (el) el.style.setProperty('--edge-proximity', '0'); };
    function paint() {
      raf = 0;
      if (!current || !last) return;
      const r = current.getBoundingClientRect();
      const cx = r.width / 2, cy = r.height / 2;
      const dx = last.x - r.left - cx, dy = last.y - r.top - cy;
      const kx = dx ? cx / Math.abs(dx) : Infinity, ky = dy ? cy / Math.abs(dy) : Infinity;
      const edge = Math.min(Math.max(1 / Math.min(kx, ky), 0), 1);
      let angle = dx || dy ? Math.atan2(dy, dx) * 180 / Math.PI + 90 : 0;
      if (angle < 0) angle += 360;
      current.style.setProperty('--edge-proximity', (edge * 100).toFixed(3));
      current.style.setProperty('--cursor-angle', `${angle.toFixed(3)}deg`);
    }
    document.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      const card = e.target.closest && e.target.closest('[data-glow]');
      const next = card && usable(card) ? card : null;
      if (next !== current) { off(current); current = next; }
      if (current) ensureLayers(current);
      last = { x: e.clientX, y: e.clientY };
      if (current && !raf) raf = requestAnimationFrame(paint);
    }, { passive: true });
    document.addEventListener('pointerleave', () => { off(current); current = null; });
    window.addEventListener('blur', () => { off(current); current = null; });
  }

  /* RubberSegment (css/style.css .rs-track) — a port of React Bits
     RubberSegment onto the site's existing segmented controls. The buttons
     keep their own click handlers; this watches which one is selected
     (aria-pressed / aria-checked / aria-selected / aria-current) and moves a
     solid thumb, clip-path'd over a copy of every label in the page colour:
       a tap: the thumb dilates across old and new slot (stretch 100%, 190ms),
         then the leading edge lands and the trailing one overshoots 3px and
         relaxes (squash);
       a drag on the thumb: it follows the pointer, rubber-banding past the
         ends; on release (with flick momentum, glide 75) it lands on the
         nearest slot and clicks that button, so the page's own logic runs.
     Reduced motion: the thumb jumps. Arrow keys keep the page's behaviour. */
  const RS_SELECTORS = '#citySelector, #replayRange, #replaySpeed, #replayCityNav, #reviewSort, .theme-switch';
  function initRubberSegments(root = document) {
    root.querySelectorAll(RS_SELECTORS).forEach(rubberSegment);
  }
  function rubberSegment(track) {
    if (!track || track.dataset.rs) return;
    track.dataset.rs = '1';
    const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const items = [...track.children].filter(el => el.matches('button, a'));
    if (items.length < 2) return;
    track.classList.add('rs-track');
    const thumb = document.createElement('div');
    thumb.className = 'rs-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    // The label copies take only the button's type (font, spacing, case),
    // never its classes: page scripts find their buttons by class (the Zones
    // page restyles every .city-btn), and a copy must never be one of them.
    const copies = items.map(el => {
      const c = document.createElement('span');
      c.className = 'rs-copy';
      c.innerHTML = el.innerHTML;
      c.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
      thumb.appendChild(c);
      return c;
    });
    const copyType = (el, c) => {
      const cs = getComputedStyle(el);
      Object.assign(c.style, { fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, letterSpacing: cs.letterSpacing, textTransform: cs.textTransform, lineHeight: cs.lineHeight, gap: cs.gap });
    };
    track.appendChild(thumb);

    const DILATE = 190, HANDOFF = 150, SQUASH = 3, FLICK = 110, MAX_V = 2000, DEADZONE = 4, RUBBER = 0.55, GLIDE = 75;
    const isOn = el => ['aria-pressed', 'aria-checked', 'aria-selected'].some(k => el.getAttribute(k) === 'true') || el.getAttribute('aria-current') === 'page';
    const activeIndex = () => items.findIndex(isOn);
    let slots = [], W = 0, radius = 8, L = 0, R = 0, committed = activeIndex(), gen = 0, handoff = 0, landingTo = null;
    const paint = () => { thumb.style.clipPath = `inset(0 ${Math.max(0, W - R)}px 0 ${Math.max(0, L)}px round ${radius}px)`; };
    function measure() {
      const tr = track.getBoundingClientRect();
      W = tr.width;
      if (!W) return;
      slots = items.map((el, i) => {
        const r = el.getBoundingClientRect();
        const s = { l: r.left - tr.left, r: r.right - tr.left };
        Object.assign(copies[i].style, { left: `${s.l}px`, top: `${r.top - tr.top}px`, width: `${r.width}px`, height: `${r.height}px` });
        copyType(el, copies[i]);
        return s;
      });
      radius = parseFloat(getComputedStyle(items[0]).borderTopLeftRadius) || 8;
      jump(activeIndex());
    }
    function jump(i) {
      gen += 1; clearTimeout(handoff);
      committed = i;
      thumb.classList.toggle('is-on', i >= 0);
      if (i < 0 || !slots[i]) return;
      L = slots[i].l; R = slots[i].r; paint();
    }
    // Tween one edge ('L' or 'R') to `to` over `ms` with ease-out; resolves when done (unless superseded).
    const easeOut = t => 1 - Math.pow(1 - t, 4);
    function tween(edge, to, ms, g) {
      return new Promise(done => {
        const from = edge === 'L' ? L : R, t0 = performance.now();
        const step = now => {
          if (g !== gen) return;
          const t = Math.min(1, (now - t0) / ms), v = from + (to - from) * easeOut(t);
          if (edge === 'L') L = v; else R = v;
          paint();
          if (t < 1) requestAnimationFrame(step); else done();
        };
        requestAnimationFrame(step);
      });
    }
    function land(to, squash, flick) {
      const b = slots[to];
      if (!b) return;
      const g = ++gen;
      const dir = Math.sign((b.l + b.r) / 2 - (L + R) / 2) || 1;
      const [lead, leadTo, trail, trailTo] = dir > 0 ? ['R', b.r, 'L', b.l] : ['L', b.l, 'R', b.r];
      tween(lead, leadTo, flick ? 400 : 300, g);
      if (!squash) { tween(trail, trailTo, 300, g); return; }
      tween(trail, trailTo + dir * SQUASH, 300, g).then(() => { if (g === gen) tween(trail, trailTo, 160, g); });
    }
    function travel(from, to) {
      const a = slots[from], b = slots[to];
      if (!b) return;
      if (!a || reduce()) return jump(to);
      clearTimeout(handoff);
      const g = ++gen;
      tween('L', Math.min(a.l, b.l), DILATE, g);
      tween('R', Math.max(a.r, b.r), DILATE, g);
      handoff = setTimeout(() => { if (g === gen) land(to, true, false); }, HANDOFF);
    }
    // The page changed the selection: animate to it (a drag release lands instead).
    new MutationObserver(() => {
      const i = activeIndex();
      thumb.classList.toggle('is-on', i >= 0);
      if (i === committed || i < 0) return;
      const from = committed;
      committed = i;
      if (landingTo === i) { landingTo = null; return; }
      travel(from, i);
    }).observe(track, { subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-checked', 'aria-selected', 'aria-current'] });
    if (window.ResizeObserver) new ResizeObserver(measure).observe(track);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
    measure();

    // Drag the thumb.
    const rubber = (over, dim) => (over * dim * RUBBER) / (dim + RUBBER * Math.abs(over));
    const project = v => { const d = 1 - 0.1 * Math.pow(0.05, GLIDE / 100); return ((v / 1000) * d) / (1 - d); };
    let drag = null, suppressClick = false;
    track.addEventListener('pointerdown', e => {
      if (e.button !== 0 || committed < 0 || !slots[committed]) return;
      const tr = track.getBoundingClientRect(), x = e.clientX - tr.left;
      const item = e.target.closest('.rs-track > button, .rs-track > a');
      if (x < L || x > R) { if (item && !reduce()) item.dataset.pressed = ''; return; }
      drag = { id: e.pointerId, x0: x, live: false, offset: 0, w: 0, hist: [[e.timeStamp, x]], left: tr.left };
      gen += 1; clearTimeout(handoff);
    });
    track.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const x = e.clientX - drag.left;
      drag.hist.push([e.timeStamp, x]); if (drag.hist.length > 8) drag.hist.shift();
      if (!drag.live) {
        if (Math.abs(x - drag.x0) < DEADZONE) return;
        drag.live = true; drag.offset = x - L; drag.w = R - L;
        track.dataset.held = '';
        try { track.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
      }
      const l = x - drag.offset, maxL = W - drag.w;
      if (l < 0) { L = 0; R = drag.w - rubber(-l, drag.w); }
      else if (l > maxL) { R = W; L = maxL + rubber(l - maxL, drag.w); }
      else { L = l; R = l + drag.w; }
      paint();
    });
    const endDrag = (e, cancelled) => {
      items.forEach(el => delete el.dataset.pressed);
      const d = drag;
      if (!d || e.pointerId !== d.id) return;
      drag = null; delete track.dataset.held;
      if (!d.live) return;
      const swallowNextClick = () => { suppressClick = true; setTimeout(() => { suppressClick = false; }, 0); };
      if (cancelled) { swallowNextClick(); return land(committed, false, false); }
      const recent = d.hist.filter(([t]) => e.timeStamp - t <= 100);
      let v = 0;
      if (recent.length >= 2) { const [t0, x0] = recent[0], [t1, x1] = recent[recent.length - 1]; if (t1 - t0 >= 8) v = Math.max(-MAX_V, Math.min(MAX_V, ((x1 - x0) / (t1 - t0)) * 1000)); }
      const flick = Math.abs(v) > FLICK;
      const centre = (L + R) / 2 + project(v);
      let to = 0;
      slots.forEach((s, i) => { if (Math.abs((s.l + s.r) / 2 - centre) < Math.abs((slots[to].l + slots[to].r) / 2 - centre)) to = i; });
      if (flick && to === committed) to = Math.max(0, Math.min(items.length - 1, to + Math.sign(v)));
      if (reduce()) jump(to); else land(to, flick, flick);
      if (to !== committed) { landingTo = to; items[to].click(); }
      swallowNextClick();   // the browser's own click for this pointerup, after ours
    };
    track.addEventListener('pointerup', e => endDrag(e, false));
    track.addEventListener('pointercancel', e => endDrag(e, true));
    track.addEventListener('pointerleave', () => items.forEach(el => delete el.dataset.pressed));
    // A drag ends with the pointer over some button: that release is not a click.
    track.addEventListener('click', e => { if (suppressClick) { e.preventDefault(); e.stopImmediatePropagation(); suppressClick = false; } }, true);
  }

  /* SquishSwitch — a port of React Bits SquishSwitch onto the site's
     role="switch" buttons that have a [data-switch-knob]. The page keeps its
     own click handler and colours; this moves the knob on a spring
     (stiffness 170, damping 21.5, mass 0.9), stretches it with its speed
     (stretch 36%: up to +14% wide, as much thinner), swells it 3.5% on hover,
     and lets it be dragged (a drag that ends past the middle is a toggle). */
  function initSquishSwitches(root = document) {
    root.querySelectorAll('[role="switch"]').forEach(btn => {
      const knob = btn.querySelector('[data-switch-knob]');
      if (!knob || btn.dataset.squish) return;
      btn.dataset.squish = '1';
      const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const travel = () => Math.max(0, btn.clientWidth - knob.offsetWidth - 2 * knob.offsetLeft);
      const on = () => btn.getAttribute('aria-checked') === 'true';
      let x = on() ? travel() : 0, v = 0, target = x, swell = 1, raf = 0, last = 0, dragging = null, skipClick = false;
      const render = () => {
        const s = 1 + Math.min(0.4, Math.abs(v) / 600) * 0.36;
        knob.style.transform = `translateX(${x}px) scale(${s * swell}, ${swell / s})`;
      };
      const frame = now => {
        const dt = Math.min(0.032, last ? (now - last) / 1000 : 1 / 60); last = now;
        if (!dragging) { const a = (-170 * (x - target) - 21.5 * v) / 0.9; v += a * dt; x += v * dt; }
        render();
        if (dragging || Math.abs(x - target) > 0.05 || Math.abs(v) > 0.5) raf = requestAnimationFrame(frame);
        else { x = target; v = 0; render(); raf = 0; last = 0; }
      };
      const kick = () => { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } };
      const sync = () => { target = on() ? travel() : 0; if (reduce()) { x = target; v = 0; render(); } else kick(); };
      new MutationObserver(sync).observe(btn, { attributes: true, attributeFilter: ['aria-checked'] });
      btn.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && !btn.disabled) { swell = 1.035; render(); } });
      btn.addEventListener('pointerleave', () => { swell = 1; render(); });
      btn.addEventListener('pointerdown', e => {
        if (btn.disabled || e.button !== 0) return;
        dragging = { id: e.pointerId, x0: e.clientX, start: x, moved: false, slop: e.pointerType === 'touch' ? 8 : 4, was: on() };
        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
      });
      btn.addEventListener('pointermove', e => {
        if (!dragging || e.pointerId !== dragging.id) return;
        const dx = e.clientX - dragging.x0;
        if (!dragging.moved && Math.abs(dx) <= dragging.slop) return;
        dragging.moved = true;
        const nx = Math.max(0, Math.min(travel(), dragging.start + dx));
        v = (nx - x) * 60; x = nx; render(); kick();
      });
      const end = (e, cancelled) => {
        if (!dragging || e.pointerId !== dragging.id) return;
        const d = dragging; dragging = null;
        if (!d.moved) return;   // a tap: the click that follows toggles as usual
        skipClick = true; setTimeout(() => { skipClick = false; }, 0);
        const wantOn = !cancelled && x > travel() / 2;
        if (wantOn !== on()) { skipClick = false; btn.click(); skipClick = true; setTimeout(() => { skipClick = false; }, 0); }
        else sync();
      };
      btn.addEventListener('pointerup', e => end(e, false));
      btn.addEventListener('pointercancel', e => end(e, true));
      btn.addEventListener('click', e => { if (skipClick) { e.preventDefault(); e.stopImmediatePropagation(); skipClick = false; } }, true);
      knob.style.transition = 'background-color 320ms ease';
      render();
      if (window.ResizeObserver) new ResizeObserver(() => { if (!raf) { target = on() ? travel() : 0; x = target; render(); } }).observe(btn);
    });
  }

  function init() {
    initNav();
    initSiteMenu();
    initRubberSegments();
    initSquishSwitches();
    initReveal();
    initParticles();
    initSightingDrawer();
    initShine();
    initMagnet();
    initTilt();
    initDecrypt();
    initSplit();
    initElastic();
    initTeslaLink();
    initSignInLinks();
    initAccountMenu();
    initMapDrawer();
    initBorderGlow();
  }

  return { apiOrigin: TESLA_WORKER_URL, initRubberSegments, initSquishSwitches, data, storage, merge, initNav, initReveal, animateCounter, countUp, enterList, initMagnet, initTilt, initDecrypt, initElastic, initSplit, pixelReveal, spawnConfetti, toast, initParticles, initSightingDrawer, initTeslaLink, initAccountMenu, init, signInHref, avatarSrc, avatarInitials, renderAvatar };
})();
