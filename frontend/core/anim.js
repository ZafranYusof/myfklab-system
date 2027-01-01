/* ============================================================
   ANIMATION LAYER — Lottie + animated SVG
   ------------------------------------------------------------
   Contract
   - Every helper degrades to a static SVG (or nothing) when the
     animation would be pointless: reduced motion, motion=off,
     or the dotLottie player failed to upgrade.
   - Lottie players are paused when off-screen (IntersectionObserver)
     so an idle dashboard is not burning frames.
   - File size: all Lottie JSON in assets/lottie is authored by
     scripts/build_lottie.py, 1.6-4.3 KB each, no embedded images.
   ============================================================ */
(function () {
  'use strict';

  var BASE = '/assets/lottie/';
  var SIZE = { loading: 56, success: 20, error: 20, 'empty-flask': 92, 'pulse-dot': 16 };
  /* Clips that are cheaper as CSS/SVG than as a Lottie: the dot is a 16px
     circle, and routing it through dotlottie-player pulled 360KB of parsed JS
     (player + 5 lazy chunks) from unpkg for a single 2KB clip. */
  /* empty-flask was the last clip still routed through dotlottie-player, which
     cost 360KB of parsed JS (player + 5 lazy chunks) from unpkg. A static SVG
     flask reads the same in an empty state and costs zero requests. */
  var CSS_ONLY = { 'pulse-dot': 1, 'empty-flask': 1 };
  var SVG_ONLY = { success: 1, error: 1 };

  /* Single source of truth: motion.js owns the preference and stamps it on
     <html data-mx>. Reading localStorage ourselves used to disagree with it,
     and this Windows box reports prefers-reduced-motion:reduce spuriously, so
     anything driven by the media query alone flickered. */
  function motionPref() {
    var attr = document.documentElement.getAttribute('data-mx');
    if (attr) return attr;                       /* full | off | auto */
    try {
      var ls = localStorage.getItem('myfklab_motion');
      if (ls) return ls;
    } catch (e) { }
    return 'auto';
  }

  function reduceMotion() {
    var pref = motionPref();
    if (pref === 'off') return true;
    if (pref === 'full') return false;
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function playerReady() {
    return !!customElements.get('dotlottie-player');
  }

  /* ---------------------------------------------------------- markup */
  function animMarkup(name, opts) {
    opts = opts || {};
    var size = opts.size || SIZE[name] || 48;
    var cls = 'mfx mfx-' + name + (opts.className ? ' ' + opts.className : '');
    var style = 'width:' + size + 'px;height:' + size + 'px' + (opts.style ? ';' + opts.style : '');
    if (name === 'empty-flask') {
      return '<span class="' + cls + ' mfx-static" style="' + style + '" aria-hidden="true">' +
        staticGlyph(name) + '</span>';
    }
    if (CSS_ONLY[name]) {
      return '<span class="' + cls + ' mfx-dot" style="' + style + '" aria-hidden="true"></span>';
    }
    if (SVG_ONLY[name]) {
      return '<span class="' + cls + ' mfx-svgmark" style="' + style + '" aria-hidden="true">' +
        svgMark(name) + '</span>';
    }
    if (reduceMotion() || !playerReady()) {
      return '<span class="' + cls + ' mfx-static" style="' + style + '" aria-hidden="true">' +
        staticGlyph(name) + '</span>';
    }
    return '<dotlottie-player class="' + cls + '" src="' + BASE + name + '.json"' +
      ' background="transparent" speed="' + (opts.speed || 1) + '"' +
      ' style="' + style + '" ' + (opts.loop === false ? '' : 'loop') + ' autoplay aria-hidden="true">' +
      '</dotlottie-player>';
  }

  /* Inline SVG spinner for buttons.
     The Lottie loading clip is drawn in fixed greys, which vanish on the
     outline/white button style. A stroke="currentColor" ring inherits the
     button's own colour, so it reads on every variant and costs no request. */
  function svgSpinner() {
    return '<svg class="mfx-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-opacity="0.22" stroke-width="2.6"/>' +
      '<path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>' +
      '</svg>';
  }

  /* Animated SVG marks — success / error.
     Chosen over Lottie because lottie-web's SVG renderer emitted
     matrix(...,-999999,-999999) for the rotated polygon layers, so the
     check/X never appeared. A stroke-draw is 700 bytes, renders the same
     in every engine, and needs no extra asset request. */
  function svgMark(name) {
    var ok = name === 'success';
    var col = ok ? '#007a3d' : '#b00020';
    var soft = ok ? 'rgba(0,122,61,.34)' : 'rgba(176,0,32,.30)';
    var d1 = ok ? 'M6.5 12.4l3.6 3.7' : 'M8 8l8 8';
    var d2 = ok ? 'M10.1 16.1L17.8 7.4' : 'M16 8l-8 8';
    return '<svg class="mfx-mark' + (ok ? ' is-ok' : ' is-err') + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle class="mk-ring" cx="12" cy="12" r="9.4" stroke="' + soft + '" stroke-width="1.8"/>' +
      '<path class="mk-a" d="' + d1 + '" stroke="' + col + '" stroke-width="2.6"/>' +
      '<path class="mk-b" d="' + d2 + '" stroke="' + col + '" stroke-width="2.6"/>' +
      '</svg>';
  }

  /* Static fallback glyphs — same shape language, zero animation. */
  function staticGlyph(name) {
    var s = 'width="100%" height="100%" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
    if (name === 'success') return '<svg ' + s + '><path d="M20 6 9 17l-5-5"/></svg>';
    if (name === 'error') return '<svg ' + s + '><path d="M18 6 6 18M6 6l12 12"/></svg>';
    if (name === 'loading') return '<svg ' + s + '><circle cx="12" cy="12" r="9" opacity=".25"/><path d="M21 12a9 9 0 0 0-9-9"/></svg>';
    if (name === 'pulse-dot') return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6" fill="#007a3d"/></svg>';
    return '<svg ' + s + '><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/></svg>';
  }

  /* Hydrate any [data-mfx] placeholder written by server-rendered HTML. */
  function hydrate(scope) {
    var host = scope || document;
    var nodes = host.querySelectorAll('[data-mfx]');
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.dataset.mfxDone === '1') continue;
      n.dataset.mfxDone = '1';
      var name = n.dataset.mfx;
      n.innerHTML = animMarkup(name, {
        size: Number(n.dataset.mfxSize) || undefined,
        speed: Number(n.dataset.mfxSpeed) || undefined,
        loop: n.dataset.mfxLoop !== 'false',
        className: n.dataset.mfxClass || ''
      });
    }
    observe(host);
  }

  /* ------------------------------------------------- visibility guard */
  var io = null;
  function observe(scope) {
    if (!('IntersectionObserver' in window)) return;
    if (!io) {
      io = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          var el = entries[i].target;
          if (typeof el.pause !== 'function') continue;
          try {
            if (entries[i].isIntersecting) el.play();
            else el.pause();
          } catch (e) { }
        }
      }, { rootMargin: '80px' });
    }
    var list = (scope || document).querySelectorAll('dotlottie-player');
    for (var j = 0; j < list.length; j++) {
      if (list[j].__mfxObs) continue;
      list[j].__mfxObs = true;
      io.observe(list[j]);
    }
  }

  /* ------------------------------------------------- toast animation */
  /* A lottie badge is added inside .toast-card when it is created. */
  function decorateToast(card, type) {
    if (!card || card.querySelector('.toast-anim')) return;
    var name = type === 'success' ? 'success' : type === 'error' ? 'error' : null;
    if (!name) return;
    var slot = document.createElement('span');
    slot.className = 'toast-anim' + (name === 'success' ? ' is-ok' : ' is-err');
    slot.innerHTML = animMarkup(name, { size: 18, loop: false });
    card.insertBefore(slot, card.firstChild);
    /* restart the SVG draw so a repeat toast still animates */
    var svg = slot.querySelector('svg');
    if (svg) { void svg.getBoundingClientRect(); svg.classList.add('play'); }
  }

  /* ------------------------------------------------- button busy state */
  function decorateBusy(button, busy) {
    if (!button) return;
    if (busy) {
      if (button.querySelector('.btn-anim')) return;
      var slot = document.createElement('span');
      slot.className = 'btn-anim';
      slot.innerHTML = svgSpinner();
      button.insertBefore(slot, button.firstChild);
      observe(button);
    } else {
      var old = button.querySelector('.btn-anim');
      if (old) old.remove();
    }
  }

  /* ------------------------------------------------- empty state slot */
  /* contextualEmptyState() writes <span data-mfx="empty-flask"> when the
     caller does not supply its own <img>. */
  function emptyMarkup(size) {
    return '<span class="mfx-empty" data-mfx="empty-flask" data-mfx-size="' + (size || 92) + '"></span>';
  }

  /* ------------------------------------------------- animated SVG bits */
  /* Interactive icon: a draw-on stroke that replays on hover/focus.
     Pure SVG + CSS (no JS timeline), so it costs nothing when idle. */
  function iconDraw(paths, opts) {
    opts = opts || {};
    var size = opts.size || 28;
    return '<svg class="anim-icon" viewBox="0 0 24 24" width="' + size + '" height="' + size + '"' +
      ' fill="none" stroke="currentColor" stroke-width="' + (opts.stroke || 1.75) + '"' +
      ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
  }

  /* ------------------------------------------------- boot */
  function boot() {
    hydrate(document);
    if ('MutationObserver' in window) {
      var mo = new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          if (muts[i].addedNodes && muts[i].addedNodes.length) { hydrate(document); observe(document); break; }
        }
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
    /* the player script is deferred — retry once it upgrades */
    if (!playerReady()) {
      var tries = 0;
      var t = setInterval(function () {
        tries++;
        if (playerReady() || tries > 40) {
          clearInterval(t);
          document.querySelectorAll('[data-mfx-done="1"]').forEach(function (n) { n.dataset.mfxDone = ''; });
          hydrate(document);
        }
      }, 250);
    }
  }

  window.mfx = {
    markup: animMarkup,
    hydrate: hydrate,
    decorateToast: decorateToast,
    decorateBusy: decorateBusy,
    empty: emptyMarkup,
    spinner: svgSpinner,
    icon: iconDraw,
    reduceMotion: reduceMotion
  };

  function refresh() {
    document.querySelectorAll('[data-mfx-done]').forEach(function (n) { n.dataset.mfxDone = ''; });
    hydrate(document);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();

  /* the motion toggle rewrites data-mx — rebuild slots so a switch from
     animated to static (and back) takes effect immediately */
  if ('MutationObserver' in window) {
    new MutationObserver(function () { refresh(); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-mx'] });
  }
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.addEventListener) mq.addEventListener('change', refresh);
  }
})();
