/* ==========================================================================
   MyFKLab landing — progressive enhancement
   Additive only. If this file fails to load, the landing still renders:
   .ld-reveal elements fall back to visible (see the noscript-style guard
   below) and every button keeps its original inline onclick.

   Responsibilities
     1. scroll reveal for .ld-reveal
     2. sticky nav state + active section link
     3. smooth anchor scrolling with sticky-header offset
     4. hero parallax (pointer, desktop only, motion-permitting)
     5. role switcher screenshots + caption
   ========================================================================== */
(function () {
  'use strict';

  var doc = document;
  var reduce = function () {
    try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  };

  /* ---- 0. failsafe ----------------------------------------------------
     If anything below throws, reveal everything so no section is left
     invisible. This runs first and is idempotent. */
  function revealAll() {
    var nodes = doc.querySelectorAll('#landingScreen .ld-reveal');
    for (var i = 0; i < nodes.length; i++) nodes[i].classList.add('is-in');
  }
  window.ldRevealAll = revealAll;

  var landing = doc.getElementById('landingScreen');
  if (!landing) return;

  /* ---- 1. scroll reveal ------------------------------------------------ */
  function initReveal() {
    var nodes = landing.querySelectorAll('.ld-reveal');
    if (!nodes.length) return;

    if (reduce() || !('IntersectionObserver' in window)) { revealAll(); return; }

    var io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (!entries[i].isIntersecting) continue;
        entries[i].target.classList.add('is-in');
        io.unobserve(entries[i].target);
      }
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });

    for (var i = 0; i < nodes.length; i++) io.observe(nodes[i]);

    /* Safety net: anything still hidden after 2.5s of being on screen gets
       revealed. Guards against observers that never fire in odd embedding
       contexts (print preview, some webviews). */
    setTimeout(function () {
      var stillHidden = landing.querySelectorAll('.ld-reveal:not(.is-in)');
      for (var j = 0; j < stillHidden.length; j++) {
        var r = stillHidden[j].getBoundingClientRect();
        if (r.top < innerHeight && r.bottom > 0) stillHidden[j].classList.add('is-in');
      }
    }, 2500);
  }

  /* ---- 2. sticky nav + active link ------------------------------------ */
  function initNav() {
    var nav = doc.getElementById('ldNav');
    if (!nav) return;
    var links = [].slice.call(doc.querySelectorAll('#ldNavLinks .ld-nav__link'));
    var sections = links.map(function (a) {
      var id = a.getAttribute('href');
      return id && id.charAt(0) === '#' ? doc.getElementById(id.slice(1)) : null;
    });

    var ticking = false;
    function update() {
      ticking = false;
      nav.classList.toggle('is-stuck', window.scrollY > 8);

      var mark = window.scrollY + (nav.offsetHeight || 66) + 80;
      var current = -1;
      for (var i = 0; i < sections.length; i++) {
        if (!sections[i]) continue;
        if (sections[i].offsetTop <= mark) current = i;
      }
      for (var j = 0; j < links.length; j++) {
        links[j].classList.toggle('is-active', j === current);
      }
    }
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    }
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
  }

  /* ---- 3. smooth anchor scrolling with header offset ------------------ */
  function initAnchors() {
    landing.addEventListener('click', function (e) {
      var a = e.target.closest ? e.target.closest('a[href^="#"]') : null;
      if (!a) return;
      var href = a.getAttribute('href');
      if (!href || href === '#') return;
      var target = doc.getElementById(href.slice(1));
      if (!target) return;
      e.preventDefault();

      var nav = doc.getElementById('ldNav');
      var offset = (nav ? nav.offsetHeight : 0) + 14;
      var y = target.getBoundingClientRect().top + window.scrollY - offset;

      window.scrollTo({
        top: Math.max(0, y),
        behavior: reduce() ? 'auto' : 'smooth'
      });

      if (history.replaceState) history.replaceState(null, '', href);
    });
  }

  /* ---- 4. hero parallax ----------------------------------------------- */
  function initParallax() {
    var visual = doc.getElementById('ldHeroVisual');
    if (!visual) return;
    if (reduce()) return;
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    var raf = 0, tx = 0, ty = 0;
    function apply() {
      raf = 0;
      visual.style.setProperty('--ld-px', tx.toFixed(2) + 'px');
      visual.style.setProperty('--ld-py', ty.toFixed(2) + 'px');
    }
    function onMove(e) {
      var r = visual.getBoundingClientRect();
      var cx = r.left + r.width / 2;
      var cy = r.top + r.height / 2;
      /* max 9px of travel — enough to feel alive, not enough to distract */
      tx = Math.max(-9, Math.min(9, (e.clientX - cx) / 26));
      ty = Math.max(-9, Math.min(9, (e.clientY - cy) / 26));
      if (!raf) raf = requestAnimationFrame(apply);
    }
    function reset() {
      tx = 0; ty = 0;
      if (!raf) raf = requestAnimationFrame(apply);
    }
    window.addEventListener('mousemove', onMove, { passive: true });
    landing.addEventListener('mouseleave', reset);
    doc.addEventListener('mouseleave', reset);
  }

  /* ---- 5. role switcher screenshots ----------------------------------- */
  var ROLE_CAPTION = {
    student:    'Student / available spaces',
    faculty:    'Faculty / reservation calendar',
    admin:      'Admin / analytics console',
    technician: 'Technical / returns and penalties'
  };

  function syncRoleMedia(role) {
    var media = doc.getElementById('ldRoleMedia');
    if (!media) return;
    var imgs = media.querySelectorAll('img[data-role-img]');
    for (var i = 0; i < imgs.length; i++) {
      imgs[i].classList.toggle('is-shown', imgs[i].getAttribute('data-role-img') === role);
    }
    var cap = doc.getElementById('ldRoleCaption');
    if (cap && ROLE_CAPTION[role]) cap.textContent = ROLE_CAPTION[role];

    /* keep aria-selected honest — switchLandingRole only toggles .active */
    var tabs = doc.querySelectorAll('#ld-roles .role-switch');
    for (var j = 0; j < tabs.length; j++) {
      tabs[j].setAttribute('aria-selected', tabs[j].getAttribute('data-role-view') === role ? 'true' : 'false');
    }
  }

  function initRoleSwitcher() {
    var wrap = doc.getElementById('ld-roles');
    if (!wrap) return;

    /* Wrap the existing switcher rather than replacing it, so the original
       copy mapping in auth.js keeps working exactly as before. */
    var original = window.switchLandingRole;
    if (typeof original === 'function' && !original.__ldWrapped) {
      window.switchLandingRole = function (role) {
        var out = original.apply(this, arguments);
        syncRoleMedia(role);
        return out;
      };
      window.switchLandingRole.__ldWrapped = true;
    }

    /* click + keyboard both route through the wrapper above; this listener
       only guarantees media sync if something calls the tabs directly. */
    wrap.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.role-switch') : null;
      if (btn && btn.getAttribute('data-role-view')) syncRoleMedia(btn.getAttribute('data-role-view'));
    });

    syncRoleMedia('student');
  }

  /* ---- boot ----------------------------------------------------------- */
  function boot() {
    try { initReveal(); } catch (e) { revealAll(); }
    try { initNav(); } catch (e) {}
    try { initAnchors(); } catch (e) {}
    try { initParallax(); } catch (e) {}
    try { initRoleSwitcher(); } catch (e) {}
  }

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  /* the app can re-show the landing after sign-out; re-sync then */
  window.ldRefresh = function () {
    var nav = doc.getElementById('ldNav');
    if (nav) nav.classList.toggle('is-stuck', window.scrollY > 8);
  };
})();
