/* ============================================================================
   MyFKLab — INTERACTION LAYER
   ----------------------------------------------------------------------------
   Dependency-free. Everything here is opt-in and degrades safely: if a hook
   is missing, the original behaviour (onclick handlers, native <details>)
   still works. Nothing in this file replaces existing functions — it only
   adds keyboard paths, focus management and positioning on top.

   Accessibility contract for every component:
     - reachable by keyboard, operable without a mouse
     - visible focus, correct role/aria-expanded/aria-selected
     - Escape closes, focus returns to the trigger
     - honours html[data-mx="off"] (reduced motion)
   ============================================================================ */

(function () {
  'use strict';

  var doc = document;
  var reduce = function () {
    return doc.documentElement.getAttribute('data-mx') === 'off' ||
      !doc.documentElement.classList.contains('mx-motion-on');
  };
  /* A hidden/occluded tab throttles setTimeout and stalls rAF outright, so any
     delayed cleanup would never run and the node would leak. When we cannot
     trust timers, tear down synchronously. */
  var timersSafe = function () { return !doc.hidden && !reduce(); };

  /* ---------- tiny helpers ------------------------------------------------ */
  function on(el, ev, fn, opts) { if (el) el.addEventListener(ev, fn, opts); }
  function qs(s, r) { return (r || doc).querySelector(s); }
  function qsa(s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function isVisible(el) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  /* Focus trap: keeps Tab inside an open overlay. */
  function trap(container) {
    var sel = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),' +
      'textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
    function handler(e) {
      if (e.key !== 'Tab') return;
      var items = qsa(sel, container).filter(isVisible);
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    container.addEventListener('keydown', handler);
    return function () { container.removeEventListener('keydown', handler); };
  }

  /* ---------- 1. roving tabindex -----------------------------------------
     A tablist / toolbar is one Tab stop; arrows move within it. Also
     activates on arrow (automatic activation) because every item here is a
     cheap view switch, not a slow load. */
  function roving(container, opts) {
    opts = opts || {};
    if (!container) return;
    var items = function () {
      return qsa(opts.item || 'button,[role="tab"]', container).filter(isVisible);
    };
    var vertical = opts.vertical || container.getAttribute('aria-orientation') === 'vertical';
    var prev = vertical ? 'ArrowUp' : 'ArrowLeft';
    var next = vertical ? 'ArrowDown' : 'ArrowRight';

    function setTabindex(list, idx) {
      list.forEach(function (el, i) {
        el.setAttribute('tabindex', i === idx ? '0' : '-1');
      });
    }

    function focusAt(list, idx, doClick) {
      idx = ((idx % list.length) + list.length) % list.length;
      setTabindex(list, idx);
      list[idx].focus();
      if (!doClick) return;
      if (typeof opts.onActivate === 'function') opts.onActivate(list[idx], idx);
      else if (typeof list[idx].click === 'function') list[idx].click();
    }

    on(container, 'keydown', function (e) {
      var list = items(); if (!list.length) return;
      var idx = list.indexOf(doc.activeElement);
      if (e.key === prev) { e.preventDefault(); focusAt(list, idx <= 0 ? list.length - 1 : idx - 1, opts.autoActivate); }
      else if (e.key === next) { e.preventDefault(); focusAt(list, idx < 0 ? 0 : idx + 1, opts.autoActivate); }
      else if (e.key === 'Home') { e.preventDefault(); focusAt(list, 0, opts.autoActivate); }
      else if (e.key === 'End') { e.preventDefault(); focusAt(list, list.length - 1, opts.autoActivate); }
    });

    /* keep exactly one tab stop after any click / programmatic change */
    function sync() {
      var list = items(); if (!list.length) return;
      var active = list.findIndex(function (el) {
        return el.getAttribute('aria-selected') === 'true' || el.classList.contains('active');
      });
      setTabindex(list, active >= 0 ? active : 0);
    }
    on(container, 'click', sync);
    sync();
    return { sync: sync };
  }

  /* ---------- 2. anchored menu (dropdown + context menu) -----------------
     One implementation for both: a dropdown hangs off a button, a context
     menu opens at the pointer. Positioning flips when it would overflow. */
  var openMenu = null;

  function menu(trigger, opts) {
    opts = opts || {};
    if (!trigger) return null;
    var panel = null, cleanupTrap = null, returnFocus = null;

    function build() {
      var el = doc.createElement('div');
      el.className = 'ix-menu' + (opts.context ? ' is-context' : '');
      el.setAttribute('role', 'menu');
      el.setAttribute('tabindex', '-1');
      if (opts.labelledBy) el.setAttribute('aria-labelledby', opts.labelledBy);
      el.innerHTML = (opts.items || []).map(function (it) {
        if (it.separator) return '<div class="ix-menu-sep" role="separator"></div>';
        if (it.heading) return '<div class="ix-menu-head" role="presentation">' + esc(it.heading) + '</div>';
        var dis = it.disabled ? ' aria-disabled="true" tabindex="-1"' : '';
        return '<button type="button" class="ix-menu-item' + (it.danger ? ' is-danger' : '') +
          (it.disabled ? ' is-disabled' : '') + '" role="menuitem"' + dis +
          ' data-ix-key="' + esc(it.key || '') + '">' +
          (it.icon ? '<span class="ix-menu-ico">' + it.icon + '</span>' : '') +
          '<span class="ix-menu-label">' + esc(it.label) + '</span>' +
          (it.hint ? '<kbd class="ix-menu-hint">' + esc(it.hint) + '</kbd>' : '') +
          '</button>';
      }).join('');
      return el;
    }

    function place(x, y) {
      panel.style.left = '0px'; panel.style.top = '0px';
      var pr = panel.getBoundingClientRect();
      var vw = innerWidth, vh = innerHeight;
      var left = x, top = y;
      if (left + pr.width > vw - 8) left = x - pr.width;
      if (top + pr.height > vh - 8) top = y - pr.height;
      panel.style.left = clamp(left, 8, vw - pr.width - 8) + 'px';
      panel.style.top = clamp(top, 8, vh - pr.height - 8) + 'px';
    }

    function open(ev) {
      close();
      returnFocus = doc.activeElement;
      panel = build();
      doc.body.appendChild(panel);

      var r = trigger.getBoundingClientRect();
      if (opts.context) place(ev.clientX, ev.clientY);
      else place(r.left, r.bottom + 6);

      /* Commit the initial (closed) style synchronously, then flip the class.
         requestAnimationFrame is unusable here: in a background/occluded tab it
         never fires, which would leave the panel permanently invisible. */
      void panel.getBoundingClientRect();
      panel.classList.add('is-open');

      var items = function () { return qsa('.ix-menu-item:not(.is-disabled)', panel); };

      on(panel, 'keydown', function (e) {
        var list = items(), idx = list.indexOf(doc.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); close(true); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); (list[idx + 1] || list[0]).focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); (list[idx - 1] || list[list.length - 1]).focus(); }
        else if (e.key === 'Home') { e.preventDefault(); list[0] && list[0].focus(); }
        else if (e.key === 'End') { e.preventDefault(); list[list.length - 1] && list[list.length - 1].focus(); }
        else if (e.key === 'Tab') { close(true); }
      });

      on(panel, 'click', function (e) {
        var btn = e.target.closest('.ix-menu-item');
        if (!btn || btn.classList.contains('is-disabled')) return;
        var key = btn.getAttribute('data-ix-key');
        var item = (opts.items || []).find(function (i) { return String(i.key) === key; });
        close(false);
        if (item && typeof item.onSelect === 'function') item.onSelect(item, e);
      });

      cleanupTrap = trap(panel);
      var first = items()[0]; if (first) first.focus();

      /* outside click / scroll closes; capture so inner handlers still run */
      setTimeout(function () {
        doc.addEventListener('mousedown', outside, true);
        doc.addEventListener('scroll', onScroll, true);
      }, 0);
      on(window, 'resize', onScroll);

      doc.addEventListener('keydown', onEsc, true);
      if (!opts.context) trigger.setAttribute('aria-expanded', 'true');
      openMenu = close;
    }

    function outside(e) { if (panel && !panel.contains(e.target) && !trigger.contains(e.target)) close(true); }
    function onScroll(e) { if (panel && !panel.contains(e.target)) close(false); }

    function close(restore) {
      if (!panel) return;
      var p = panel; panel = null;
      if (cleanupTrap) cleanupTrap();
      doc.removeEventListener('mousedown', outside, true);
      doc.removeEventListener('scroll', onScroll, true);
      doc.removeEventListener('keydown', onEsc, true);
      window.removeEventListener('resize', onScroll);
      p.classList.remove('is-open');
      var kill = function () { p.remove(); };
      if (timersSafe()) setTimeout(kill, 140); else kill();
      trigger.setAttribute('aria-expanded', 'false');
      if (restore && returnFocus && returnFocus.isConnected) returnFocus.focus();
      openMenu = null;
    }

    /* Escape must work wherever focus is, not only inside the panel */
    function onEsc(e) { if (e.key === 'Escape') { e.preventDefault(); close(true); } }

    return { open: open, close: close, isOpen: function () { return !!panel; } };
  }

  /* ---------- 3. command palette -----------------------------------------
     Ctrl/Cmd+K. Sources are declared once; the palette only renders what the
     current user can actually reach (nav buttons present in the DOM), so it
     can never offer a view the role has no access to. */
  function commandPalette(opts) {
    opts = opts || {};
    var root = null, input = null, listEl = null, lastFocus = null, cleanup = null;
    var active = 0, results = [];

    function sources() {
      var cmds = [];
      /* navigation: read the live sidebar so role gating is inherited */
      qsa('.nav button[data-view]').forEach(function (b) {
        if (!isVisible(b)) return;
        var span = qs('span', b);
        cmds.push({
          group: 'Navigate',
          label: span ? span.textContent.trim() : b.getAttribute('aria-label'),
          hint: b.dataset.short || '',
          icon: 'nav',
          run: function () { b.click(); }
        });
      });
      (opts.commands || []).forEach(function (c) { cmds.push(c); });
      return cmds;
    }

    /* subsequence fuzzy match: "rsv" hits "Reservations" */
    function score(text, q) {
      /* a command may omit a label; never let one bad entry break the list */
      text = String(text == null ? '' : text).toLowerCase();
      q = String(q == null ? '' : q).toLowerCase();
      if (!q) return 1;
      if (!text) return 0;
      if (text.indexOf(q) === 0) return 100;
      if (text.indexOf(q) > -1) return 60;
      var i = 0;
      for (var c = 0; c < text.length && i < q.length; c++) if (text[c] === q[i]) i++;
      return i === q.length ? 20 : 0;
    }

    function render(q) {
      var all = sources();
      results = all.map(function (c) { return { c: c, s: score(c.label || c.hint || '', q) }; })
        .filter(function (r) { return r.s > 0; })
        .sort(function (a, b) { return b.s - a.s; })
        .map(function (r) { return r.c; });
      active = 0;
      if (!results.length) {
        listEl.innerHTML = '<div class="ix-cmd-empty">No command matches “' + esc(q) + '”</div>';
        return;
      }
      var group = null, html = '';
      results.forEach(function (c, i) {
        if (c.group !== group) { group = c.group; html += '<div class="ix-cmd-group">' + esc(group) + '</div>'; }
        html += '<button type="button" class="ix-cmd-item' + (i === 0 ? ' is-active' : '') +
          '" role="option" id="ix-cmd-' + i + '" aria-selected="' + (i === 0) + '" data-i="' + i + '">' +
          '<span class="ix-cmd-label">' + esc(c.label || '(unnamed)') + '</span>' +
          (c.hint ? '<kbd>' + esc(c.hint) + '</kbd>' : '') + '</button>';
      });
      listEl.innerHTML = html;
      sync();
    }

    function sync() {
      qsa('.ix-cmd-item', listEl).forEach(function (el, i) {
        var on_ = i === active;
        el.classList.toggle('is-active', on_);
        el.setAttribute('aria-selected', String(on_));
        if (on_) { el.scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', el.id); }
      });
    }

    function move(d) {
      if (!results.length) return;
      active = (active + d + results.length) % results.length;
      sync();
    }

    function run(i) {
      var c = results[i]; if (!c) return;
      close();
      setTimeout(function () { c.run(); }, 0);
    }

    function open() {
      if (root) return;
      lastFocus = doc.activeElement;
      root = doc.createElement('div');
      root.className = 'ix-cmd-scrim';
      root.innerHTML =
        '<div class="ix-cmd" role="dialog" aria-modal="true" aria-label="Command palette">' +
        '<div class="ix-cmd-search">' + icon('search') +
        '<input id="ixCmdInput" type="text" role="combobox" aria-expanded="true" ' +
        'aria-controls="ixCmdList" aria-autocomplete="list" autocomplete="off" spellcheck="false" ' +
        'placeholder="Jump to a view or run an action…">' +
        '<kbd class="ix-cmd-esc">esc</kbd></div>' +
        '<div class="ix-cmd-list" id="ixCmdList" role="listbox" aria-label="Commands"></div>' +
        '<div class="ix-cmd-foot"><span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>' +
        '<span><kbd>↵</kbd> run</span><span><kbd>esc</kbd> close</span></div></div>';
      doc.body.appendChild(root);
      input = qs('#ixCmdInput', root);
      listEl = qs('#ixCmdList', root);

      on(input, 'input', function () { render(input.value.trim()); });
      on(root, 'keydown', function (e) {
        if (e.key === 'Escape') { e.preventDefault(); close(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
        else if (e.key === 'Enter') { e.preventDefault(); run(active); }
      });
      on(listEl, 'click', function (e) {
        var b = e.target.closest('.ix-cmd-item'); if (b) run(Number(b.dataset.i));
      });
      on(root, 'mousedown', function (e) { if (e.target === root) close(); });

      cleanup = trap(root);
      void root.getBoundingClientRect();
      root.classList.add('is-open');
      render('');
      input.focus();
    }

    function close() {
      if (!root) return;
      var r = root; root = null;
      if (cleanup) cleanup();
      r.classList.remove('is-open');
      var kill = function () { r.remove(); };
      if (timersSafe()) setTimeout(kill, 130); else kill();
      if (lastFocus && lastFocus.isConnected) lastFocus.focus();
    }

    on(doc, 'keydown', function (e) {
      var k = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && k === 'k') { e.preventDefault(); root ? close() : open(); }
    });

    return { open: open, close: close, toggle: function () { root ? close() : open(); } };
  }

  /* ---------- 4. tooltips ------------------------------------------------
     Declarative: any element with data-ix-tip gets one. Shows on hover AND
     focus (keyboard parity), hides on Escape. Text is exposed to AT through
     aria-describedby rather than a hover-only visual. */
  function tooltips(scope) {
    var host = doc.createElement('div');
    host.className = 'ix-tip-layer';
    doc.body.appendChild(host);
    var tip = null, timer = null, current = null;

    function show(el) {
      hide(true);
      var text = el.getAttribute('data-ix-tip');
      if (!text) return;
      current = el;
      tip = doc.createElement('div');
      tip.className = 'ix-tip';
      tip.setAttribute('role', 'tooltip');
      tip.id = 'ix-tip-' + Math.random().toString(36).slice(2, 8);
      tip.textContent = text;
      host.appendChild(tip);
      el.setAttribute('aria-describedby', tip.id);

      var r = el.getBoundingClientRect(), tr = tip.getBoundingClientRect();
      var vw = innerWidth;
      var left = r.left + r.width / 2 - tr.width / 2;
      var top = r.top - tr.height - 8;
      var below = false;
      if (top < 8) { top = r.bottom + 8; below = true; }
      tip.classList.toggle('is-below', below);
      tip.style.left = clamp(left, 8, vw - tr.width - 8) + 'px';
      tip.style.top = top + 'px';
      tip.classList.add('is-open');
    }

    function hide(immediate) {
      clearTimeout(timer);
      if (!tip) return;
      var t = tip, el = current;
      tip = null; current = null;
      if (el) el.removeAttribute('aria-describedby');
      t.classList.remove('is-open');
      var kill = function () { t.remove(); };
      if (immediate || !timersSafe()) kill(); else setTimeout(kill, 110);
    }

    on(scope || doc, 'mouseover', function (e) {
      var el = e.target.closest('[data-ix-tip]');
      if (!el || el === current) return;
      clearTimeout(timer);
      timer = setTimeout(function () { show(el); }, 380);
    });
    on(scope || doc, 'mouseout', function (e) {
      if (e.target.closest('[data-ix-tip]')) hide();
    });
    on(scope || doc, 'focusin', function (e) {
      var el = e.target.closest('[data-ix-tip]');
      if (el) show(el);
    });
    on(scope || doc, 'focusout', function (e) {
      if (e.target.closest('[data-ix-tip]')) hide();
    });
    on(doc, 'keydown', function (e) { if (e.key === 'Escape') hide(true); });
    on(window, 'scroll', function () { hide(true); }, true);

    return { hide: hide };
  }

  /* ---------- 5. accordion -----------------------------------------------
     Enhances native <details> so it keeps working with JS off: the summary
     becomes the button, height animates, one-open-at-a-time if asked. */
  function accordion(container, opts) {
    opts = opts || {};
    if (!container) return;
    var panels = qsa('details', container);
    panels.forEach(function (d) {
      var sum = qs('summary', d);
      if (!sum) return;
      sum.setAttribute('role', 'button');
      sum.setAttribute('aria-expanded', String(d.open));
      if (!sum.hasAttribute('tabindex')) sum.setAttribute('tabindex', '0');

      on(sum, 'keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sum.click(); }
      });
      on(d, 'toggle', function () {
        sum.setAttribute('aria-expanded', String(d.open));
        if (d.open && opts.exclusive) {
          panels.forEach(function (o) { if (o !== d) o.open = false; });
        }
      });
    });
  }

  /* ---------- 6. drag to reorder -----------------------------------------
     Pointer-based, with a keyboard alternative (Alt+↑/↓) and persistence.
     Does not touch the DOM data — it only reports the new order so the app
     can decide whether to save it. */
  function sortable(list, opts) {
    opts = opts || {};
    if (!list) return;
    var SEL = opts.item || '[data-sortable]';
    var dragging = null, placeholder = null, offsetY = 0, originParent = null;

    function items() { return qsa(SEL, list); }

    function persist() {
      if (typeof opts.onReorder === 'function') opts.onReorder(items());
    }

    function cleanup() {
      if (dragging) {
        dragging.classList.remove('ix-sort-drag');
        dragging.style.cssText = '';
        dragging = null;
      }
      if (placeholder && placeholder.parentNode) placeholder.remove();
      placeholder = null;
      originParent = null;
    }

    on(list, 'pointerdown', function (e) {
      var item = e.target.closest(SEL);
      if (!item || e.target.closest('button,input,a,select,textarea')) return;
      if (e.button !== 0) return;
      var r = item.getBoundingClientRect();
      offsetY = e.clientY - r.top;
      dragging = item;
      originParent = item.parentNode;

      /* the placeholder is what marks the drop slot; the dragged node is
         lifted out and positioned under the pointer */
      placeholder = doc.createElement('div');
      placeholder.className = 'ix-sort-ph';
      placeholder.style.height = r.height + 'px';
      originParent.insertBefore(placeholder, item.nextSibling);

      item.classList.add('ix-sort-drag');
      item.style.width = r.width + 'px';
      item.style.height = r.height + 'px';
      item.style.left = r.left + 'px';
      item.style.top = r.top + 'px';
      doc.body.appendChild(item);
      if (list.setPointerCapture) { try { list.setPointerCapture(e.pointerId); } catch (err) {} }
      e.preventDefault();
    });

    on(list, 'pointermove', function (e) {
      if (!dragging || !placeholder) return;
      dragging.style.top = (e.pageY - offsetY) + 'px';
      /* always resolve the insertion point against the placeholder's own
         container, so the lifted node can never be compared against itself */
      var host = originParent;
      var after = null;
      qsa(SEL, host).forEach(function (el) {
        if (el === dragging) return;
        var r = el.getBoundingClientRect();
        if (e.clientY > r.top + r.height / 2) after = el;
      });
      if (after) { if (after.nextSibling !== placeholder) host.insertBefore(placeholder, after.nextSibling); }
      else if (host.firstChild !== placeholder) host.insertBefore(placeholder, host.firstChild);
    });

    function drop() {
      if (!dragging) return;
      var d = dragging;
      if (placeholder && placeholder.parentNode) placeholder.parentNode.insertBefore(d, placeholder);
      else if (originParent) originParent.appendChild(d);
      d.classList.remove('ix-sort-drag');
      d.style.cssText = '';
      dragging = null;
      if (placeholder && placeholder.parentNode) placeholder.remove();
      placeholder = null;
      originParent = null;
      persist();
    }

    on(list, 'pointerup', drop);
    on(list, 'pointercancel', cleanup);
    on(doc, 'pointerup', function () { if (dragging) drop(); });
    on(doc, 'keydown', function (e) { if (e.key === 'Escape' && dragging) cleanup(); });

    /* keyboard reorder */
    on(list, 'keydown', function (e) {
      if (!e.altKey) return;
      var item = e.target.closest(SEL);
      if (!item) return;
      var host = item.parentNode;
      if (e.key === 'ArrowUp' && item.previousElementSibling) {
        e.preventDefault();
        host.insertBefore(item, item.previousElementSibling);
        item.focus(); persist();
      } else if (e.key === 'ArrowDown' && item.nextElementSibling) {
        e.preventDefault();
        host.insertBefore(item.nextElementSibling, item);
        item.focus(); persist();
      }
    });

    items().forEach(function (el) {
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
      if (!el.hasAttribute('role')) el.setAttribute('role', 'listitem');
    });

    /* restore a previously saved order */
    if (opts.storageKey) {
      try {
        var saved = JSON.parse(localStorage.getItem(opts.storageKey) || '[]');
        if (saved.length) {
          saved.forEach(function (k) {
            var el = list.querySelector('[data-sortable="' + k.replace(/"/g, '\\"') + '"]');
            if (el) list.appendChild(el);
          });
        }
      } catch (err) { /* ignore corrupt state */ }
    }

    return { items: items, cleanup: cleanup };
  }

  /* ---------- 7. resizable panel -----------------------------------------
     Pointer drag + arrow keys on the handle (keyboard resizable, 8px steps,
     16 with Shift). Width persists; clamped to a sane range. */
  function resizable(handle, panel, opts) {
    opts = opts || {};
    if (!handle || !panel) return;
    var min = opts.min || 180, max = opts.max || 460;
    var key = opts.storageKey || 'myfklab_panel_w';

    function apply(w, save) {
      w = clamp(Math.round(w), min, max);
      panel.style.setProperty('--ix-panel-w', w + 'px');
      handle.setAttribute('aria-valuenow', String(w));
      if (save) localStorage.setItem(key, String(w));
    }

    apply(panel.getBoundingClientRect().width, false); /* seed aria-valuenow */
    var saved = Number(localStorage.getItem(key));
    if (saved > 0) apply(saved, false);

    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', String(min));
    handle.setAttribute('aria-valuemax', String(max));

    var startX = 0, startW = 0, dragging = false;

    on(handle, 'pointerdown', function (e) {
      if (e.button !== 0) return;
      dragging = true;
      startX = e.clientX;
      startW = panel.getBoundingClientRect().width;
      handle.classList.add('is-dragging');
      doc.body.classList.add('ix-resizing');
      handle.setPointerCapture && handle.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    on(handle, 'pointermove', function (e) {
      if (!dragging) return;
      apply(startW + (opts.invert ? startX - e.clientX : e.clientX - startX), false);
    });
    on(handle, 'pointerup', function () {
      if (!dragging) return;
      dragging = false;
      handle.classList.remove('is-dragging');
      doc.body.classList.remove('ix-resizing');
      apply(panel.getBoundingClientRect().width, true);
    });
    on(handle, 'keydown', function (e) {
      var stored = Number(handle.getAttribute('aria-valuenow'));
      var cur = Number.isFinite(stored) && stored > 0 ? stored : panel.getBoundingClientRect().width;
      var step = e.shiftKey ? 24 : 8, next = null;
      if (e.key === 'ArrowLeft') next = cur - step;
      else if (e.key === 'ArrowRight') next = cur + step;
      else if (e.key === 'Home') next = min;
      else if (e.key === 'End') next = max;
      if (next !== null) { e.preventDefault(); apply(next, true); }
    });
  }

  /* ---------- 8. custom scrollbars ---------------------------------------
     Styling is CSS; this adds the fade/shadow affordance so a scrollable
     region announces itself instead of hiding its overflow. */
  function scrollEdges(scope) {
    qsa('[data-ix-scroll], .ix-scroll', scope || doc).forEach(function (el) {
      var update = function () {
        var atTop = el.scrollTop <= 2;
        var atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
        el.classList.toggle('is-top', atTop);
        el.classList.toggle('is-end', atEnd);
        el.classList.toggle('is-scrollable', el.scrollHeight > el.clientHeight + 2);
      };
      on(el, 'scroll', update, { passive: true });
      on(window, 'resize', update);
      update();
    });
  }

  /* ---------- 9. floating action button ----------------------------------
     A speed dial: one primary action, secondary actions fan out. Keyboard:
     Enter opens, arrows move between actions, Escape closes. */
  function fab(opts) {
    opts = opts || {};
    var wrap = doc.createElement('div');
    wrap.className = 'ix-fab';
    wrap.innerHTML =
      '<div class="ix-fab-items" role="menu" aria-label="' + esc(opts.label || 'Quick actions') + '">' +
      (opts.items || []).map(function (it, i) {
        return '<button type="button" class="ix-fab-item" role="menuitem" data-i="' + i + '">' +
          '<span class="ix-fab-item-label">' + esc(it.label) + '</span>' +
          '<span class="ix-fab-item-ico">' + (it.icon || icon('plus')) + '</span></button>';
      }).join('') + '</div>' +
      '<button type="button" class="ix-fab-main" aria-haspopup="menu" aria-expanded="false" ' +
      'aria-label="' + esc(opts.label || 'Quick actions') + '">' + icon('plus') + '</button>';
    doc.body.appendChild(wrap);

    var main = qs('.ix-fab-main', wrap);
    var itemsEl = qs('.ix-fab-items', wrap);
    var isOpen = false;

    function setOpen(v) {
      isOpen = v;
      wrap.classList.toggle('is-open', v);
      main.setAttribute('aria-expanded', String(v));
      var list = qsa('.ix-fab-item', wrap);
      list.forEach(function (el) { el.setAttribute('tabindex', v ? '0' : '-1'); });
      if (v) list.length && list[0].focus();
      else main.focus();
    }

    on(main, 'click', function () { setOpen(!isOpen); });
    on(wrap, 'keydown', function (e) {
      var list = qsa('.ix-fab-item', wrap), idx = list.indexOf(doc.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); (list[idx - 1] || list[list.length - 1]).focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); (list[idx + 1] || list[0]).focus(); }
    });
    on(itemsEl, 'click', function (e) {
      var b = e.target.closest('.ix-fab-item'); if (!b) return;
      var it = (opts.items || [])[Number(b.dataset.i)];
      setOpen(false);
      if (it && typeof it.onSelect === 'function') it.onSelect();
    });
    on(doc, 'mousedown', function (e) { if (isOpen && !wrap.contains(e.target)) setOpen(false); });
  }

  /* ---------- 10. sidebar behaviours -------------------------------------
     Mobile drawer already exists (setNavigationState). This adds the scrim
     click, swipe-to-close, and keeps focus inside while open. */
  function sidebar(sideEl, scrimEl, toggleEl) {
    if (!sideEl) return;
    var mobile = function () { return matchMedia('(max-width: 850px)').matches; };

    function closeDrawer() {
      if (typeof setNavigationState === 'function') setNavigationState(false);
      else doc.querySelector('.app').classList.remove('mobile-nav-open');
    }

    on(scrimEl, 'click', closeDrawer);

    /* swipe left to dismiss on touch */
    var sx = 0, sy = 0, tracking = false;
    on(sideEl, 'touchstart', function (e) {
      if (!mobile()) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; tracking = true;
    }, { passive: true });
    on(sideEl, 'touchmove', function (e) {
      if (!tracking) return;
      var dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy;
      if (dx < -48 && Math.abs(dx) > Math.abs(dy)) { tracking = false; closeDrawer(); }
    }, { passive: true });

    on(doc, 'keydown', function (e) {
      if (e.key === 'Escape' && mobile() && doc.querySelector('.app.mobile-nav-open')) {
        closeDrawer();
        toggleEl && toggleEl.focus();
      }
    });
  }

  /* ---------- icons ------------------------------------------------------ */
  function icon(name, size) {
    var P = {
      plus: '<path d="M12 5v14M5 12h14"/>',
      search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
      nav: '<path d="M4 6h16M4 12h16M4 18h10"/>',
      check: '<path d="M4 12.5l5 5L20 6.5"/>'
    };
    var s = size || 16;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" ' +
      'stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true">' + (P[name] || P.nav) + '</svg>';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  window.ix = {
    roving: roving, menu: menu, commandPalette: commandPalette,
    tooltips: tooltips, accordion: accordion, sortable: sortable,
    resizable: resizable, scrollEdges: scrollEdges, fab: fab, sidebar: sidebar,
    trap: trap, icon: icon, reduce: reduce
  };
})();
