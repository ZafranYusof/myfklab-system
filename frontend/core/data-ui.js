/* ============================================================================
   data-ui.js — presentation upgrades for every data surface in MyFKLab.

   Design contract
   ---------------
   * This file never touches the API, the data model, or a renderer's output
     contract. It works on the DOM that is already there.
   * It only ADDS classes/attributes and reorders rows in place for sorting.
     A re-render by the app wipes it; the MutationObserver re-applies.
   * Everything is idempotent: each node is stamped with data-dui-* so a
     second pass is a no-op. Rows re-rendered by the app get re-stamped.
   * Every step is individually try/catch'd. A failure in decoration must never
     stop the app from loading.

   What it does
   ------------
   1  table shell       — scroll state, numeric columns, sticky-safe headers
   2  column sorting    — click a header, rows reorder (detail rows travel as
                          a pair with their parent row)
   3  table search      — only when the host section has no filter of its own
   4  status dots       — colour is never the only signal
   5  media             — lazy, fade-in, fallback tile, lightbox gallery
   6  chart tooltips    — one floating shell shared by all chart primitives
   7  attachments       — filenames become file chips with a type glyph
   8  avatars           — deterministic initials tile
   9  keyboard aids     — Enter on a focusable row, Esc closes the lightbox
   ========================================================================= */
(function () {
  'use strict';

  if (window.dataUI) return; /* guard against a double-injected bundle */

  var doc = document;
  var reduce = false;
  try {
    reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (_) {}

  function qsa(sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); }
  function esc(s) {
    /* Every innerHTML in this file interpolates values through esc(), so no
       raw user/markup content ever reaches the parser. Kept as a single choke
       point so there is one place to audit. */
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function on(el, ev, fn, o) { if (el) el.addEventListener(ev, fn, o || false); }

  /* ==========================================================================
     1. TABLE SHELL
     ========================================================================== */

  /* Headers whose values are numbers. Sorting these lexically puts "9" after
     "10", so they need a numeric comparator. Inferred from the label rather
     than from the cell because a cell can legitimately render "4/4 open". */
  var NUMERIC_LABEL = /^(capacity|qty|quantity|points?|fine|amount|total|days?|count|stock|avail|used|price|rm)\b/i;
  /* Columns that must never be sortable: the trailing action column and any
     column that is empty in every row. */
  var NON_SORTABLE = /^(action|actions|$)/i;

  function headerLabels(table) {
    return qsa('thead th', table).map(function (th) {
      return (th.textContent || '').replace(/\s+/g, ' ').trim();
    });
  }

  function markTable(table) {
    var labels = headerLabels(table);
    var body = table.tBodies && table.tBodies[0];
    if (!body) return;
    var rows = Array.prototype.slice.call(body.rows).filter(function (r) {
      return !r.querySelector('td[colspan]');
    });
    /* A table can be rendered empty on first paint and filled a moment later.
       Never stamp the table itself as "done" until a column actually qualified,
       otherwise an early pass would disable sorting permanently. Each header
       carries its own `data-dui-seen` so a retry costs nothing. */
    if (!rows.length) return;

    var headers = qsa('thead th', table);
    headers.forEach(function (th, i) {
      var label = labels[i] || '';
      if (NUMERIC_LABEL.test(label)) th.setAttribute('data-dui-num', '');
      if (th.dataset.duiSeen) return;

      /* sortable only if the column actually carries values in most rows */
      if (!label || NON_SORTABLE.test(label)) return;
      var populated = rows.filter(function (r) {
        var c = r.cells[i];
        return c && (c.textContent || '').trim() !== '';
      }).length;
      if (rows.length < 2 || populated < 2) return;  /* retry on the next render */

      th.dataset.duiSeen = '1';
      th.dataset.duiCol = String(i);
      th.setAttribute('data-dui-sortable', '');
      th.setAttribute('tabindex', '0');
      th.setAttribute('role', 'button');
      th.setAttribute('aria-sort', 'none');
      th.title = 'Sort by ' + label;
    });
  }

  /* Reflect the scroll position so the shadow rails only show where there is
     more content. Called on scroll and after any re-render. */
  function syncScroll(wrap) {
    if (!wrap) return;
    var max = wrap.scrollWidth - wrap.clientWidth;
    if (max <= 2) { wrap.removeAttribute('data-dui-scroll'); return; }
    var x = wrap.scrollLeft;
    var atStart = x <= 2;
    var atEnd = x >= max - 2;
    wrap.setAttribute('data-dui-scroll', atStart ? 'end' : atEnd ? 'start' : 'both');
  }

  function wireScroll(wrap) {
    if (wrap.dataset.duiScrollWired) { syncScroll(wrap); return; }
    wrap.dataset.duiScrollWired = '1';
    on(wrap, 'scroll', function () { syncScroll(wrap); }, { passive: true });
    if (window.ResizeObserver) {
      try { new ResizeObserver(function () { syncScroll(wrap); }).observe(wrap); } catch (_) {}
    }
    syncScroll(wrap);
  }

  /* ==========================================================================
     2. COLUMN SORTING
     ========================================================================== */

  /* Pull the comparable value out of a cell. Numbers win when the cell starts
     with a numeric token; dates are detected by shape; everything else is
     compared as a case-folded string. */
  function cellValue(td) {
    var text = (td.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text || text === '—' || text === '-') return { kind: 'empty', value: '' };

    /* "12", "12 pts", "RM 30.00", "3/4" → take the leading number */
    var num = text.match(/^-?(?:RM\s*)?([0-9][0-9,]*(?:\.[0-9]+)?)/i);
    if (num) {
      var n = parseFloat(num[1].replace(/,/g, ''));
      if (isFinite(n)) return { kind: 'num', value: n, text: text };
    }
    /* ISO or dd/mm/yyyy */
    var iso = text.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return { kind: 'num', value: Date.parse(iso[0]), text: text };
    var dmy = text.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (dmy) {
      var t = Date.parse(dmy[3] + '-' + dmy[2] + '-' + dmy[1]);
      if (isFinite(t)) return { kind: 'num', value: t, text: text };
    }
    return { kind: 'text', value: text.toLowerCase(), text: text };
  }

  function sortTable(table, colIndex, dir) {
    var body = table.tBodies && table.tBodies[0];
    if (!body) return;

    var groups = [];
    var kids = Array.prototype.slice.call(body.children);
    for (var i = 0; i < kids.length; i++) {
      var tr = kids[i];
      if (tr.tagName !== 'TR') continue;
      if (tr.classList.contains('venue-detail-row') || tr.hasAttribute('data-dui-detail')) continue;
      if (tr.querySelector('td[colspan]')) continue;
      var paired = [tr];
      var nxt = tr.nextElementSibling;
      if (nxt && nxt.tagName === 'TR' &&
          (nxt.classList.contains('venue-detail-row') || nxt.hasAttribute('data-dui-detail'))) {
        paired.push(nxt);
      }
      var cell = tr.cells[colIndex];
      groups.push({
        rows: paired,
        v: cell ? cellValue(cell) : { kind: 'empty', value: '' },
        idx: i
      });
    }
    if (groups.length < 2) return;

    var sign = dir === 'desc' ? -1 : 1;
    groups.sort(function (a, b) {
      /* empties always sink to the bottom regardless of direction */
      var ae = a.v.kind === 'empty', be = b.v.kind === 'empty';
      if (ae && be) return a.idx - b.idx;
      if (ae) return 1;
      if (be) return -1;
      if (a.v.kind === 'num' && b.v.kind === 'num') {
        return (a.v.value - b.v.value) * sign || a.idx - b.idx;
      }
      return String(a.v.value).localeCompare(String(b.v.value), undefined, { numeric: true }) * sign
        || a.idx - b.idx;
    });

    /* appendChild of an existing node moves it — no clone, no listener loss */
    var frag = doc.createDocumentFragment();
    groups.forEach(function (g) {
      g.rows.forEach(function (r) { frag.appendChild(r); });
    });
    /* keep a trailing colspan row (empty-state) at the bottom */
    var tail = qsa('tr', body).filter(function (r) { return r.querySelector('td[colspan]'); });
    body.appendChild(frag);
    tail.forEach(function (r) { body.appendChild(r); });

    /* mark the active column */
    qsa('thead th', table).forEach(function (th, i) {
      th.removeAttribute('data-dui-sort');
      th.setAttribute('aria-sort', 'none');
      if (i === colIndex) {
        th.setAttribute('data-dui-sort', dir);
        th.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
      }
    });
    table.dataset.duiSorted = colIndex + ':' + dir;
  }

  function wireSort(table) {
    if (table.dataset.duiSortWired) return;
    table.dataset.duiSortWired = '1';

    /* Delegated on the thead, not bound per header: markTable() may only
       promote a column to sortable after a later render fills the body, and a
       per-header listener would have been attached to a different node. */
    var thead = table.tHead;
    if (!thead) return;

    function headerAt(target) {
      var th = target && target.closest ? target.closest('th[data-dui-sortable]') : null;
      return th && th.closest('thead') === thead ? th : null;
    }

    function activate(th) {
      /* `cellIndex` is the column number. Walking `thead.children` returns the
         header <tr>, not the <th>, which silently produced index -1. */
      var index = th.cellIndex;
      if (!(index >= 0)) return;
      var next = th.getAttribute('data-dui-sort') === 'asc' ? 'desc' : 'asc';
      sortTable(table, index, next);
      announce(table, index, next);
    }

    on(thead, 'click', function (e) {
      var th = headerAt(e.target);
      if (th) activate(th);
    });
    on(thead, 'keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var th = headerAt(e.target);
      if (!th) return;
      e.preventDefault();
      activate(th);
    });
  }

  /* Screen-reader feedback after a sort (the caret alone is visual) */
  function announce(table, col, dir) {
    var wrap = table.closest('.tablewrap') || table.parentNode;
    if (!wrap) return;
    var live = wrap.querySelector('.dui-live');
    if (!live) {
      live = doc.createElement('span');
      live.className = 'dui-live';
      live.setAttribute('aria-live', 'polite');
      live.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';
      wrap.appendChild(live);
    }
    var th = qsa('thead th', table)[col];
    var label = th ? (th.textContent || '').trim() : 'column';
    live.textContent = label + ' sorted ' + (dir === 'asc' ? 'ascending' : 'descending');
  }

  /* ==========================================================================
     3. TABLE SEARCH (only where the host has no filter of its own)
     ========================================================================== */

  function hostHasFilter(table) {
    var scope = table.closest('.panel') || table.closest('.view') || table.parentNode;
    if (!scope) return true;
    /* any input that already filters this table (venue search / status filter) */
    return !!scope.querySelector(
      'input[id*="Search" i], input[placeholder*="Search" i], input[id*="Filter" i], select[id*="Filter" i]'
    );
  }

  function rowText(tr) {
    if (tr.__duiText != null) return tr.__duiText;
    tr.__duiText = (tr.textContent || '').replace(/\s+/g, ' ').toLowerCase();
    return tr.__duiText;
  }

  function applySearch(table, query) {
    var body = table.tBodies && table.tBodies[0];
    if (!body) return 0;
    var q = String(query || '').trim().toLowerCase();
    var rows = Array.prototype.slice.call(body.children);
    var shown = 0;
    var lastReal = null;

    rows.forEach(function (tr) {
      if (tr.tagName !== 'TR') return;
      if (tr.classList.contains('venue-detail-row') || tr.hasAttribute('data-dui-detail') ||
          tr.querySelector('td[colspan]')) return;
      var hit = !q || rowText(tr).indexOf(q) !== -1;
      if (hit) { tr.removeAttribute('data-dui-hidden'); shown++; lastReal = tr; }
      else { tr.setAttribute('data-dui-hidden', ''); }
    });

    /* a paired detail row follows its parent's visibility */
    rows.forEach(function (tr) {
      if (tr.tagName !== 'TR') return;
      if (!(tr.classList.contains('venue-detail-row') || tr.hasAttribute('data-dui-detail'))) return;
      var parent = tr.previousElementSibling;
      if (parent && parent.hasAttribute('data-dui-hidden')) tr.setAttribute('data-dui-hidden', '');
      else tr.removeAttribute('data-dui-hidden');
    });

    /* no-match row */
    var existing = body.querySelector('tr.dui-no-match');
    if (shown === 0 && q) {
      if (!existing) {
        existing = doc.createElement('tr');
        existing.className = 'dui-no-match';
        existing.innerHTML = '<td colspan="' + Math.max(1, qsa('thead th', table).length) +
          '">No rows match “' + esc(q) + '”.</td>';
        body.appendChild(existing);
      } else {
        existing.firstChild.textContent = 'No rows match “' + q + '”.';
        body.appendChild(existing);
      }
    } else if (existing) {
      existing.remove();
    }
    return shown;
  }

  function buildToolbar(wrap, table) {
    if (wrap.dataset.duiToolbar || table.dataset.duiToolbar) return;

    var body = table.tBodies && table.tBodies[0];
    if (!body) return;
    var rows = qsa('tr', body).filter(function (r) { return !r.querySelector('td[colspan]'); });
    if (rows.length < 2) return;

    table.dataset.duiToolbar = '1';
    var canSearch = !hostHasFilter(table);

    var bar = doc.createElement('div');
    bar.className = 'dui-toolbar';
    bar.innerHTML =
      (canSearch
        ? '<span class="dui-toolbar__search">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' +
            '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>' +
            '<input type="search" placeholder="Filter this table…" aria-label="Filter table rows">' +
          '</span>'
        : '') +
      '<span class="dui-toolbar__count"></span>' +
      '<span class="dui-toolbar__spacer"></span>' +
      (canSearch ? '<button class="dui-toolbar__btn" type="button" data-dui-clear hidden>Clear</button>' : '');

    wrap.parentNode.insertBefore(bar, wrap);

    var count = bar.querySelector('.dui-toolbar__count');
    var input = bar.querySelector('input');
    var clear = bar.querySelector('[data-dui-clear]');

    function paint(n) {
      if (!count) return;
      var total = rows.length;
      count.innerHTML = n === total
        ? '<b>' + total + '</b> ' + (total === 1 ? 'row' : 'rows')
        : '<b>' + n + '</b> of ' + total + ' rows';
      if (clear) clear.hidden = n === total;
    }
    paint(rows.length);

    if (input) {
      var timer = 0;
      on(input, 'input', function () {
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () { paint(applySearch(table, input.value)); }, 90);
      });
      on(input, 'keydown', function (e) {
        if (e.key === 'Escape') { input.value = ''; paint(applySearch(table, '')); }
      });
    }
    if (clear) {
      on(clear, 'click', function () {
        if (input) input.value = '';
        paint(applySearch(table, ''));
      });
    }
  }

  /* ==========================================================================
     4. STATUS DOTS — colour is never the only signal
     ========================================================================== */
  /* Badges get a leading dot from CSS. Here we only ensure a badge that has no
     tone class is not rendered as a neutral grey pill by accident: the app
     already passes green/amber/red/blue, so nothing to rewrite — this hook
     exists so the behaviour is documented and easy to extend. */

  /* ==========================================================================
     5. MEDIA — lazy, fade-in, fallback, lightbox
     ========================================================================== */

  var LIGHTBOX_GROUP = [];

  function mediaFallback(img) {
    if (img.dataset.duiFallback) return;
    img.dataset.duiFallback = '1';
    var label = img.getAttribute('alt') || 'Image unavailable';
    var fb = doc.createElement('div');
    fb.className = 'dui-media-fallback';
    fb.setAttribute('role', 'img');
    fb.setAttribute('aria-label', label + ' (image unavailable)');
    fb.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">' +
      '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/>' +
      '<path d="M4 17l5-4 4 3 3-2 4 4"/></svg>' +
      '<span>' + esc(label) + '</span>';
    if (img.parentNode) img.parentNode.replaceChild(fb, img);
  }

  function markMedia(img) {
    if (img.dataset.duiMedia) return;
    img.dataset.duiMedia = '1';

    /* decoding off the main thread; lazy unless it is the landing role shot
       (that one is swapped on a role click, so it must already be decoded) */
    if (!img.hasAttribute('decoding')) img.setAttribute('decoding', 'async');
    var isRoleShot = img.hasAttribute('data-role-img');
    if (!isRoleShot && !img.hasAttribute('loading')) img.setAttribute('loading', 'lazy');

    if (img.complete && img.naturalWidth > 0) {
      img.setAttribute('data-dui-loaded', '');
    } else {
      on(img, 'load', function () { img.setAttribute('data-dui-loaded', ''); });
    }
    on(img, 'error', function () { mediaFallback(img); });

    /* lightbox candidates: role shots and the QR image. Anything else stays
       inline — a 22px icon should not open a viewer. */
    var zoomable = isRoleShot || img.id === 'qrImage' || img.hasAttribute('data-zoom');
    if (zoomable) {
      img.setAttribute('data-dui-lightbox', '1');
      img.setAttribute('tabindex', '0');
      img.setAttribute('role', 'button');
      img.setAttribute('aria-label', 'Open larger preview: ' + (img.getAttribute('alt') || 'image'));
      LIGHTBOX_GROUP.push(img);
      on(img, 'click', function () {
        openLightbox(LIGHTBOX_GROUP.indexOf(img), img.closest('.landing-hero, .ld-hero, #landingScreen') ? 'landing' : 'all');
      });
      on(img, 'keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openLightbox(LIGHTBOX_GROUP.indexOf(img), img.closest('#landingScreen') ? 'landing' : 'all');
        }
      });
    }
  }

  function openLightbox(index, group) {
    var items = LIGHTBOX_GROUP.filter(function (i) { return i.isConnected; });
    if (group === 'landing') items = items.filter(function (i) { return i.closest('#landingScreen'); });
    if (!items.length) return;
    var start = items.indexOf(LIGHTBOX_GROUP[index]);
    if (start < 0) start = 0;

    var overlay = doc.querySelector('.dui-lb');
    if (!overlay) {
      overlay = doc.createElement('div');
      overlay.className = 'dui-lb';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', 'Image preview');
      overlay.innerHTML =
        '<button class="dui-lb__close" type="button" aria-label="Close preview">' +
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
        '<button class="dui-lb__nav prev" type="button" aria-label="Previous image">' +
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>' +
        '<button class="dui-lb__nav next" type="button" aria-label="Next image">' +
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg></button>' +
        '<figure class="dui-lb__fig"><img class="dui-lb__img" alt=""><figcaption class="dui-lb__cap"></figcaption></figure>';
      doc.body.appendChild(overlay);

      on(overlay.querySelector('.dui-lb__close'), 'click', closeLightbox);
      on(overlay, 'click', function (e) { if (e.target === overlay) closeLightbox(); });
      on(overlay.querySelector('.next'), 'click', function () { step(1, items); });
      on(overlay.querySelector('.prev'), 'click', function () { step(-1, items); });
      on(doc, 'keydown', function (e) {
        if (!overlay.classList.contains('is-open')) return;
        if (e.key === 'Escape') closeLightbox();
        if (e.key === 'ArrowRight') step(1, items);
        if (e.key === 'ArrowLeft') step(-1, items);
      });
    }

    overlay.__items = items;
    overlay.__index = start;
    renderLightbox(overlay);
    overlay.classList.add('is-open');
    doc.documentElement.style.overflow = 'hidden';
    var closeBtn = overlay.querySelector('.dui-lb__close');
    if (closeBtn) closeBtn.focus();
  }

  function renderLightbox(overlay) {
    var items = overlay.__items || [];
    var i = overlay.__index || 0;
    var src = items[i];
    if (!src) return;
    var img = overlay.querySelector('.dui-lb__img');
    img.src = src.currentSrc || src.src;
    img.alt = src.getAttribute('alt') || '';
    var cap = overlay.querySelector('.dui-lb__cap');
    if (cap) cap.textContent = (src.getAttribute('alt') || '') + (items.length > 1 ? '  ·  ' + (i + 1) + ' / ' + items.length : '');
    var multi = items.length > 1;
    overlay.querySelector('.prev').hidden = !multi;
    overlay.querySelector('.next').hidden = !multi;
  }

  function step(delta, items) {
    var overlay = doc.querySelector('.dui-lb');
    if (!overlay) return;
    var list = overlay.__items || items || [];
    if (!list.length) return;
    overlay.__index = (overlay.__index + delta + list.length) % list.length;
    renderLightbox(overlay);
  }

  function closeLightbox() {
    var overlay = doc.querySelector('.dui-lb');
    if (!overlay) return;
    overlay.classList.remove('is-open');
    doc.documentElement.style.overflow = '';
  }

  /* ==========================================================================
     6. CHART TOOLTIPS
     ========================================================================== */
  /* One floating shell, positioned from the hovered element's own rect. The
     chart primitives use title="" for their tooltip, which the browser renders
     after ~1s and never styles — we promote them to an immediate, styled one. */

  function tip() {
    var el = doc.querySelector('.dui-chart-tip');
    if (!el) {
      el = doc.createElement('div');
      el.className = 'dui-chart-tip';
      el.setAttribute('role', 'tooltip');
      doc.body.appendChild(el);
    }
    return el;
  }

  function showTip(target, text) {
    if (!text) return;
    var t = tip();
    t.innerHTML = esc(text);
    var r = target.getBoundingClientRect();
    t.style.left = (r.left + r.width / 2) + 'px';
    t.style.top = r.top + 'px';
    t.classList.add('is-on');
  }

  function hideTip() { var t = doc.querySelector('.dui-chart-tip'); if (t) t.classList.remove('is-on'); }

  function wireChart(root) {
    qsa('.dv-col, .dv-legend-row, .dv-bar-row, .dv-dot, .dv-meter, .dv-kpi', root || doc).forEach(function (node) {
      if (node.dataset.duiTipWired) return;
      node.dataset.duiTipWired = '1';

      /* the source text: an explicit data-dui-tip, a nested <title>, or the
         node's own hover title */
      var text = node.getAttribute('data-dui-tip');
      if (!text) {
        var t = node.querySelector('title');
        if (t) text = t.textContent;
      }
      if (!text) text = node.getAttribute('title');
      if (!text) {
        var row = node.closest('.dv-bar-row');
        if (row) {
          var name = row.querySelector('.dv-bar-name');
          var val = row.querySelector('.dv-bar-val');
          if (name) text = (name.textContent || '').trim() + ': ' + ((val && val.textContent) || '').trim();
        } else if (node.classList.contains('dv-legend-row')) {
          text = (node.textContent || '').trim();
        }
      }
      if (!text) return;

      node.setAttribute('data-dui-tip', text);
      if (node.hasAttribute('title')) node.removeAttribute('title'); /* no double tooltip */

      on(node, 'mouseenter', function () { showTip(node, text); });
      on(node, 'mouseleave', hideTip);
      on(node, 'focus', function () { showTip(node, text); });
      on(node, 'blur', hideTip);
    });
  }

  /* ==========================================================================
     7. ATTACHMENTS — filenames become file chips
     ========================================================================== */

  var EXT_KIND = [
    [/^pdf$/i, 'pdf'],
    [/^(png|jpe?g|gif|webp|avif|svg|bmp|heic)$/i, 'img'],
    [/^(docx?|odt|rtf|txt|md)$/i, 'doc'],
    [/^(xlsx?|csv|ods)$/i, 'sheet'],
    [/^(zip|rar|7z|tar|gz)$/i, 'arch']
  ];

  function extKind(ext) {
    for (var i = 0; i < EXT_KIND.length; i++) if (EXT_KIND[i][0].test(ext)) return EXT_KIND[i][1];
    return 'other';
  }

  /* Turn "file.pdf · other.docx" inside a table cell into chips. Only applies
     to cells in the verification table: those are the only ones whose whole
     value is a filename pair, and rewriting arbitrary text would be lossy. */
  function decorateFileCells(scope) {
    qsa('#module1Verifications td, [data-dui-files]', scope || doc).forEach(function (td) {
      if (td.dataset.duiFilesDone) return;
      if (td.querySelector('button, a, input, select')) return; /* action cells */

      var raw = (td.textContent || '').trim();
      if (!raw) return;
      var parts = raw.split(/\s*[·|]\s*/).filter(Boolean);
      var looksLikeFiles = parts.length >= 1 && parts.every(function (p) {
        return p === '—' || p === '-' || /\.[a-z0-9]{2,5}$/i.test(p);
      });
      if (!looksLikeFiles) return;
      td.dataset.duiFilesDone = '1';

      var html = '<span class="dui-files">' + parts.map(function (p) {
        if (p === '—' || p === '-') {
          return '<span class="dui-file dui-file--missing"><span class="dui-file__ico">—</span>' +
                 '<span class="dui-file__name">not supplied</span></span>';
        }
        var m = p.match(/\.([a-z0-9]{2,5})$/i);
        var ext = m ? m[1] : 'file';
        var name = p.replace(/^.*[\\\/]/, ''); /* strip any path */
        return '<span class="dui-file" data-ext="' + extKind(ext) + '">' +
               '<span class="dui-file__ico">' + esc(ext.slice(0, 4)) + '</span>' +
               '<span><span class="dui-file__name">' + esc(name) + '</span>' +
               '<span class="dui-file__meta">' + esc(ext.toUpperCase()) + ' · attachment</span></span>' +
               '</span>';
      }).join('') + '</span>';

      td.innerHTML = html;
    });
  }

  /* ==========================================================================
     8. AVATARS — deterministic initials tile
     ========================================================================== */
  function decorateAvatars() {
    qsa('.header-avatar, .profile-avatar').forEach(function (av) {
      if (av.dataset.duiAvatar) return;
      var name = av.textContent.replace(/\s+/g, ' ').trim();
      if (!name) return;                 /* nothing to derive from */
      if (/<img/i.test(av.innerHTML)) return;
      av.dataset.duiAvatar = '1';
      /* "Lab Administrator" → "LA" is the app's own convention; only trim when
         the value is clearly a full name with more than 3 letters. */
      if (name.length > 4) {
        var parts = name.split(/\s+/).filter(Boolean);
        var initials = (parts.length > 1
          ? parts[0].charAt(0) + parts[parts.length - 1].charAt(0)
          : name.slice(0, 2));
        av.setAttribute('data-dui-initials', initials.toUpperCase());
        /* keep the original letters for screen readers */
        if (!av.getAttribute('aria-label')) av.setAttribute('aria-label', name);
      }
    });
  }

  /* ==========================================================================
     9. KEYBOARD AIDS
     ========================================================================== */
  on(doc, 'keydown', function (e) {
    /* Enter / Space on a focused data row that carries its own onclick */
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var tr = e.target && e.target.closest ? e.target.closest('tr[onclick]') : null;
    if (!tr) return;
    e.preventDefault();
    tr.click();
  });

  /* ==========================================================================
     ORCHESTRATION
     ========================================================================== */

  /* Everything that must be (re)applied after the app re-renders a view. */
  /* Stamp every body cell with its column's header label. The mobile layout
     promotes it via ::before so a stacked row still says which field it is.
     Without this the responsive stack would show six anonymous values. */
  function stampRowLabels(table) {
    var labels = headerLabels(table);
    var body = table.tBodies && table.tBodies[0];
    if (!body || !labels.length) return;
    qsa('tr', body).forEach(function (tr) {
      if (tr.querySelector('td[colspan]')) return;
      if (tr.dataset.duiLabeled) return;
      tr.dataset.duiLabeled = '1';
      Array.prototype.forEach.call(tr.cells, function (td, i) {
        if (!td.hasAttribute('data-label') && labels[i]) {
          td.setAttribute('data-label', labels[i]);
        }
      });
    });
  }

  function enhance(root) {
    var scope = root || doc;

    qsa('.tablewrap', scope).forEach(function (wrap) {
      try {
        wireScroll(wrap);
        var table = wrap.querySelector('table');
        if (!table) return;
        markTable(table);
        stampRowLabels(table);
        wireSort(table);
        syncScroll(wrap);
      } catch (_) {}
    });

    /* toolbars last: they measure the rows the table markup produced */
    qsa('.tablewrap', scope).forEach(function (wrap) {
      try {
        var table = wrap.querySelector('table');
        if (table) buildToolbar(wrap, table);
      } catch (_) {}
    });

    try { decorateFileCells(scope); } catch (_) {}
    try { decorateAvatars(); } catch (_) {}
    try { wireChart(scope); } catch (_) {}
    try { qsa('img', scope).forEach(markMedia); } catch (_) {}
  }

  /* ---- re-apply after every app render ------------------------------------
     The renderers rewrite tbody.innerHTML, which destroys our attributes and
     our sorted order. Debounce a single pass per burst (a table render fires
     hundreds of mutations). */
  var timer = 0;
  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      timer = 0;
      enhance(doc);
    }, 80);
  }

  function start() {
    enhance(doc);
    if (window.MutationObserver) {
      var main = doc.querySelector('.main') || doc.body;
      try {
        new MutationObserver(function (muts) {
          for (var i = 0; i < muts.length; i++) {
            if (muts[i].addedNodes && muts[i].addedNodes.length) { schedule(); return; }
          }
        }).observe(main, { childList: true, subtree: true });
      } catch (_) {}
    }
    /* the landing role switcher swaps the image src, which is not a childList
       mutation — re-scan on a view change too */
    on(window, 'hashchange', schedule);
    if (typeof window.show === 'function') {
      var orig = window.show;
      window.show = function () {
        var r = orig.apply(this, arguments);
        setTimeout(schedule, 60);
        return r;
      };
    }
  }

  if (doc.readyState === 'loading') on(doc, 'DOMContentLoaded', start);
  else start();

  window.dataUI = { enhance: enhance, sortTable: sortTable, openLightbox: openLightbox };
})();
