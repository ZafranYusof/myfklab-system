/* ============================================================
   MOTION LAYER v2 — controller
   - scroll reveal / stagger (single IntersectionObserver)
   - animated counters (rAF, easeOutCubic)
   - pointer-tracked sheen + click ripple on buttons
   - motion toggle persisted in localStorage, re-runs after view switches
   ============================================================ */
(function () {
  'use strict';

  var LS_KEY = 'myfklab_motion';
  var root = document.documentElement;

  function readPref() {
    try { return localStorage.getItem(LS_KEY) || 'full'; } catch (e) { return 'full'; }
  }
  function systemReduce() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  var pref = readPref();
  var reduced = pref === 'off' ? true : (pref === 'full' ? false : systemReduce());
  function paintPref() {
    root.classList.toggle('mx-motion-on', !reduced);
    root.setAttribute('data-mx', pref);
  }
  paintPref();

  /* ---------- scroll reveal + stagger ---------- */
  var seen = new WeakSet();

  var io = ('IntersectionObserver' in window) ? new IntersectionObserver(function (entries) {
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (!e.isIntersecting) continue;
      e.target.classList.add('is-in');
      io.unobserve(e.target);
    }
  }, { threshold: 0.06, rootMargin: '0px 0px -6% 0px' }) : null;


  function inViewport(el) {
    try {
      var r = el.getBoundingClientRect();
      return r.top < (window.innerHeight || 0) * 0.94 && r.bottom > 0;
    } catch (e) { return true; }
  }

  var REVEAL_SEL = '.mx-reveal,.mx-stagger,.panel,.stat,.venue-card,.equipment-card,.chart-card,' +
    '.dashboard-intro,.section-head,.feature-panel,.top .title,.top .subtitle';
  var STAGGER_SEL = '#studentReservationList,#studentBorrowingList,#equipmentCatalogueList,' +
    '.equipment-grid,.catalog-grid,.availability-grid,.stats,.feature-grid,.report-grid';

  function register(scope) {
    if (!io) return;
    var host = scope || document;

    var nodes = host.querySelectorAll(REVEAL_SEL);
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (seen.has(n)) continue;
      /* skip anything inside a hidden view so it never gets stuck invisible */
      if (n.closest && n.closest('.view:not(.active)')) continue;
      seen.add(n);
      if (!n.classList.contains('mx-reveal') && !n.classList.contains('mx-stagger')) n.classList.add('mx-reveal');
      io.observe(n);
      if (inViewport(n)) n.classList.add('is-in');
    }

    var groups = host.querySelectorAll(STAGGER_SEL);
    for (var j = 0; j < groups.length; j++) {
      var g = groups[j];
      if (seen.has(g)) continue;
      if (g.closest && g.closest('.view:not(.active)')) continue;
      seen.add(g);
      g.classList.add('mx-stagger');
      io.observe(g);
      if (inViewport(g)) g.classList.add('is-in');
    }
  }

  /* ---------- animated counters ---------- */
  function easeOutCubic(x) { return 1 - Math.pow(1 - x, 3); }

  var countObserver = ('MutationObserver' in window) ? new MutationObserver(function (muts) {
    for (var i = 0; i < muts.length; i++) {
      var el = muts[i].target;
      if (el.nodeType !== 1 || el.__mxBusy) continue;   /* self-writes are ignored via the flag */
      animateCount(el);
    }
  }) : null;

  function animateCount(el) {
    if (el.__mxBusy) return;
    var raw = (el.textContent || '').trim();
    var m = raw.match(/^([^\d]*)([\d][\d,]*)([^\d]*)$/);
    if (!m) return;
    var pre = m[1], suf = m[3];
    var target = parseInt(m[2].replace(/,/g, ''), 10);
    if (!isFinite(target) || target <= 0) return;
    if (reduced) return;                       /* leave the final value untouched */
    el.__mxBusy = true;
    el.dataset.mxCounting = '1';
    var dur = 620, t0 = null;
    function tick() {
      var now = performance.now();
      if (t0 === null) { t0 = now; el.textContent = pre + '0' + suf; }  /* first frame paints 0 */
      var pr = Math.max(0, Math.min((now - t0) / dur, 1));
      el.textContent = pre + Math.round(target * easeOutCubic(pr)).toLocaleString() + suf;
      if (pr < 1) requestAnimationFrame(tick);
      else {
        el.textContent = pre + target.toLocaleString() + suf;
        el.dataset.mxCounting = '';
        el.__mxBusy = false;
        el.classList.remove('mx-count-pulse');
        void el.offsetWidth;
        el.classList.add('mx-count-pulse');
      }
    }
    requestAnimationFrame(tick);
  }

  function watchCounters() {
    if (!countObserver) return;
    var nodes = document.querySelectorAll('.stat b,.metric b,.report-metric b,strong[data-mx-count]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.__mxWatch) continue;
      el.__mxWatch = true;
      countObserver.observe(el, { childList: true, characterData: true, subtree: true });
    }
  }

  /* ---------- pointer sheen + ripple ---------- */
  var SHEEN_SEL = '.btn,.landing-primary,.landing-secondary';
  document.addEventListener('pointermove', function (e) {
    if (reduced) return;
    var t = e.target && e.target.closest ? e.target.closest(SHEEN_SEL) : null;
    if (!t) return;
    var r = t.getBoundingClientRect();
    t.style.setProperty('--mx-x', (e.clientX - r.left) + 'px');
    t.style.setProperty('--mx-y', (e.clientY - r.top) + 'px');
  }, { passive: true });

  document.addEventListener('pointerdown', function (e) {
    if (reduced) return;
    var t = e.target && e.target.closest ? e.target.closest('.btn,.landing-primary,.landing-secondary,.nav button') : null;
    if (!t) return;
    if (getComputedStyle(t).position === 'static') t.style.position = 'relative';
    var r = t.getBoundingClientRect();
    var dot = document.createElement('span');
    dot.className = 'mx-ripple-dot';
    dot.style.setProperty('--mx-rx', (e.clientX - r.left) + 'px');
    dot.style.setProperty('--mx-ry', (e.clientY - r.top) + 'px');
    dot.style.color = getComputedStyle(t).color;
    t.appendChild(dot);
    setTimeout(function () { dot.remove(); }, 520);
  }, { passive: true });

  /* ---------- re-register after view switches / dynamic renders ---------- */
  var reRegTimer = null;
  function scheduleRegister() {
    if (reRegTimer) return;
    reRegTimer = setTimeout(function () {
      reRegTimer = null;
      register(document);
      watchCounters();
    }, 120);
  }

  function hookShow() {
    if (typeof window.show !== 'function' || window.show.__mx) return;
    var orig = window.show;
    window.show = function () {
      var r = orig.apply(this, arguments);
      requestAnimationFrame(function () {
        register(document);
        watchCounters();
      });
      return r;
    };
    window.show.__mx = true;
  }

  /* ---------- skeleton / progress helpers ---------- */
  window.mxSkeleton = function (el, rows) {
    if (!el) return;
    var count = Math.max(1, Math.min(rows || 4, 8));
    var html = '';
    for (var i = 0; i < count; i++) {
      html += '<div class="mx-skel mx-skel-card" style="width:' + (88 - i * 6) + '%"></div>';
    }
    el.innerHTML = html;
  };
  window.mxProgress = function (el, pct) {
    if (!el) return;
    el.style.setProperty('--mx-progress', Math.max(0, Math.min(1, pct)));
  };

  /* ---------- motion toggle (accessibility tools menu) ---------- */
  var MOTION_BTN_ID = 'mxMotionToggle';
  function ensureToggle() {
    var menu = document.querySelector('.accessibility-menu');
    if (!menu || document.getElementById(MOTION_BTN_ID)) return;
    var b = document.createElement('button');
    b.className = 'btn alt';
    b.id = MOTION_BTN_ID;
    b.type = 'button';
    b.innerHTML = '<span>&#9678;</span><strong>Motion</strong><small id="mxMotionState"></small>';
    b.addEventListener('click', function () {
      pref = (pref === 'full') ? 'off' : (pref === 'off' ? 'auto' : 'full');
      try { localStorage.setItem(LS_KEY, pref); } catch (e) { }
      reduced = pref === 'off' ? true : (pref === 'full' ? false : systemReduce());
      paintPref();
      paintState();
      if (!reduced) {
        document.querySelectorAll('.mx-reveal,.mx-stagger').forEach(function (n) { io && io.observe(n); });
      }
    });
    menu.appendChild(b);
    paintState();
  }
  function paintState() {
    var s = document.getElementById('mxMotionState');
    if (!s) return;
    s.textContent = pref === 'full' ? 'Animated' : (pref === 'off' ? 'Off' : 'System default');
  }

  /* ---------- watch DOM for re-rendered panels ---------- */
  var domObserver = null;
  function watchDom() {
    if (domObserver || !('MutationObserver' in window)) return;
    domObserver = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        if (muts[i].addedNodes && muts[i].addedNodes.length) { scheduleRegister(); break; }
      }
    });
    domObserver.observe(document.body, { childList: true, subtree: true });
  }

  /* ---------- boot ---------- */
  function boot() {
    register(document);
    watchCounters();
    hookShow();
    ensureToggle();
    watchDom();
    document.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('.nav button,[data-view]')) scheduleRegister();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
  setTimeout(boot, 500);
  setTimeout(scheduleRegister, 1400);
})();
