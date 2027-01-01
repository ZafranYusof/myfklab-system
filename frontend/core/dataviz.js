/* ============================================================================
   MyFKLab — DATA VISUALISATION LAYER
   ----------------------------------------------------------------------------
   Deliberately dependency-free. This app has no bundler and no node_modules;
   pulling React/Recharts or ApexCharts would mean a 150-600 KB CDN payload on
   a pain[server] that is otherwise ~40 KB of JS. Every component below renders
   inline SVG from data the API already returns.

   Contract for every entry point:
     - NEVER invent numbers. If the series is empty, draw the empty state.
     - Never derive a value the API did not send.
     - All user-supplied strings pass through esc() before insertion.
   ============================================================================ */

(function () {
  'use strict';

  /* ---- palette -----------------------------------------------------------
     Sampled from the app's own tokens so charts cannot drift from the UI. */
  var C = {
    ink: '#0f172a',
    blue: '#0033a0',
    blueSoft: '#4f7cd6',
    green: '#007a3d',
    amber: '#9a6a12',
    red: '#b00020',
    line: '#e2e8f0',
    muted: '#64748b',
    grid: '#eef2f7'
  };

  var STATUS_COLOR = {
    good: C.green, available: C.green, completed: C.green, approved: C.green,
    pending: C.amber, checkedin: C.blueSoft, 'checked-in': C.blueSoft,
    damage: C.amber, 'minor damage': C.amber, 'severe damage': C.red,
    missing: C.red, overdue: C.red, rejected: C.red, cancelled: C.muted,
    occupied: C.blue
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function statusColor(key) {
    return STATUS_COLOR[String(key || '').toLowerCase().replace(/\s+/g, '')] ||
      STATUS_COLOR[String(key || '').toLowerCase()] || C.muted;
  }

  function reduced() {
    return document.documentElement.getAttribute('data-mx') === 'off' ||
      !document.documentElement.classList.contains('mx-motion-on');
  }

  /* ---- icons -------------------------------------------------------------
     16px stroked glyphs, 1.6 stroke. Inline so they inherit currentColor and
     there is no sprite request. */
  var ICONS = {
    trend: '<path d="M3 17l5-6 4 3 6-8"/><path d="M3 21h18"/>',
    venue: '<path d="M4 21V8l8-4 8 4v13"/><path d="M9 21v-6h6v6"/>',
    condition: '<path d="M9 3h6"/><path d="M10 3v5.5L6 18a2 2 0 0 0 1.8 3h8.4A2 2 0 0 0 18 18l-4-9.5V3"/><path d="M7.5 14h9"/>',
    equipment: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M3 12h18"/>',
    penalty: '<path d="M12 3l9 16H3z"/><path d="M12 9v5"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><circle cx="12" cy="16.5" r=".6" fill="currentColor"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5L16 9.5"/>',
    hourglass: '<path d="M7 3h10"/><path d="M7 21h10"/><path d="M7 3c0 5 5 6 5 9s-5 4-5 9"/><path d="M17 3c0 5-5 6-5 9s5 4 5 9"/>'
  };

  function icon(name, size) {
    var d = ICONS[name] || ICONS.trend;
    var s = size || 16;
    return '<svg class="dv-icon" viewBox="0 0 24 24" width="' + s + '" height="' + s +
      '" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" ' +
      'stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  }

  /* ---- empty state -------------------------------------------------------
     An empty chart is information, not a failure: say what is missing and
     when it will appear. Never draw a zero-height bar to fill space. */
  function emptyState(opts) {
    opts = opts || {};
    return '<div class="dv-empty" role="status">' +
      '<span class="dv-empty-icon">' + icon(opts.icon || 'trend', 22) + '</span>' +
      '<b>' + esc(opts.title || 'No data yet') + '</b>' +
      '<span>' + esc(opts.hint || '') + '</span>' +
      '</div>';
  }

  /* ---- sparkline / area chart -------------------------------------------
     For a daily count series. Draws a real area + line + last-point marker,
     a baseline grid, and honours reduced motion. Values come straight from
     the series; the y-max is the series max (never a padded fake ceiling
     that flattens real variation). */
  function areaChart(series, opts) {
    opts = opts || {};
    var W = 100, H = 34, pad = 2;
    var pts = (series || []).map(function (d) {
      return { label: d.label, value: Number(d.value) || 0 };
    });
    if (!pts.length) return emptyState(opts.empty);

    var max = Math.max.apply(null, pts.map(function (p) { return p.value; }));
    if (max <= 0) max = 1;
    var n = pts.length;
    var stepX = n > 1 ? (W - pad * 2) / (n - 1) : 0;
    var xy = pts.map(function (p, i) {
      return [pad + i * stepX, H - pad - (p.value / max) * (H - pad * 2)];
    });

    var line = xy.map(function (p, i) {
      return (i ? 'L' : 'M') + p[0].toFixed(2) + ' ' + p[1].toFixed(2);
    }).join(' ');
    var area = line + ' L' + (pad + (n - 1) * stepX).toFixed(2) + ' ' + (H - pad) +
      ' L' + pad + ' ' + (H - pad) + ' Z';
    var last = xy[xy.length - 1];

    var dots = xy.map(function (p, i) {
      return '<circle class="dv-dot" cx="' + p[0].toFixed(2) + '" cy="' + p[1].toFixed(2) +
        '" r="1.1"><title>' + esc(pts[i].label) + ': ' + pts[i].value + '</title></circle>';
    }).join('');

    return '<div class="dv-area">' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<defs><linearGradient id="dvAreaFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="' + C.blue + '" stop-opacity=".22"/>' +
      '<stop offset="100%" stop-color="' + C.blue + '" stop-opacity="0"/>' +
      '</linearGradient></defs>' +
      '<line x1="0" y1="' + (H - pad) + '" x2="' + W + '" y2="' + (H - pad) + '" class="dv-baseline"/>' +
      '<path d="' + area + '" fill="url(#dvAreaFill)"/>' +
      '<path d="' + line + '" class="dv-line"/>' +
      dots +
      '<circle class="dv-last" cx="' + last[0].toFixed(2) + '" cy="' + last[1].toFixed(2) + '" r="1.8"/>' +
      '</svg>' +
      '<div class="dv-area-foot"><span>' + esc(pts[0].label) + '</span>' +
      '<span class="dv-area-peak">peak ' + max + '</span>' +
      '<span>' + esc(pts[pts.length - 1].label) + '</span></div>' +
      '</div>';
  }

  /* ---- column chart ------------------------------------------------------
     Used for the booking trend: one column per day, value labelled, day on
     the axis. Zero values render as a 2px stub so "0 bookings" is visibly
     zero rather than a missing column. */
  function columnChart(series, opts) {
    opts = opts || {};
    var pts = (series || []).map(function (d) {
      return { label: d.label, value: Number(d.value) || 0 };
    });
    if (!pts.length) return emptyState(opts.empty);
    var max = Math.max.apply(null, pts.map(function (p) { return p.value; }));
    if (max <= 0) max = 1;

    var cols = pts.slice(-31).map(function (p, i) {
      var h = p.value > 0 ? Math.max(6, Math.round(p.value / max * 100)) : 2;
      return '<div class="dv-col' + (reduced() ? ' is-static' : '') + '" style="--dv-h:' + h +
        '%;--dv-d:' + (i * 32) + 'ms" title="' + esc(p.label) + ': ' + p.value + '">' +
        '<span class="dv-col-value">' + p.value + '</span>' +
        '<span class="dv-col-bar"></span>' +
        '<span class="dv-col-label">' + esc(p.label) + '</span>' +
        '</div>';
    }).join('');

    /* Reference lines at 1/2 and full height. Without them a chart of three
       1s reads as three solid blocks; with them the reader sees the value sits
       at the top of a known scale. The max label is the series max, never a
       rounded fake ceiling. */
    var grid = '';
    if (max > 1) {
      grid = '<div class="dv-grid" aria-hidden="true">' +
        '<span class="dv-grid-line" style="bottom:50%"><i>' + Math.round(max / 2) + '</i></span>' +
        '<span class="dv-grid-line" style="bottom:100%"><i>' + max + '</i></span>' +
        '</div>';
    }
    return '<div class="dv-columns-wrap">' + grid + '<div class="dv-columns">' +
      cols + '</div></div>';
  }

  /* ---- horizontal bars ---------------------------------------------------
     Ranked categories with a shared scale, so bar length is comparable.
     `suffix` renders as secondary text (e.g. "4/4 open", "3 cases · 15 pts"). */
  function bars(rows, opts) {
    opts = opts || {};
    var list = (rows || []).map(function (r) {
      return {
        label: r.label,
        value: Number(r.value) || 0,
        text: r.text != null ? r.text : null,
        color: r.color || null
      };
    });
    if (!list.length) return emptyState(opts.empty);
    /* honour an explicit ceiling (e.g. percentages) so bar length stays
       comparable across rows; otherwise rank against the largest value */
    var max = opts.max != null ? Number(opts.max)
      : Math.max.apply(null, list.map(function (r) { return r.value; }));
    if (!(max > 0)) max = 1;

    return '<div class="dv-bars">' + list.map(function (r, i) {
      var pct = Math.round(r.value / (r.max != null ? r.max : max) * 100);
      var col = r.color || C.blue;
      return '<div class="dv-bar-row">' +
        '<div class="dv-bar-head"><span class="dv-bar-name">' + esc(r.label) + '</span>' +
        '<span class="dv-bar-val">' + (r.text != null ? esc(r.text) : r.value) + '</span></div>' +
        '<div class="dv-bar-track"><span class="dv-bar-fill' + (reduced() ? ' is-static' : '') +
        '" style="--dv-w:' + pct + '%;--dv-c:' + col + ';--dv-d:' + (i * 55) + 'ms"></span></div>' +
        '</div>';
    }).join('') + '</div>';
  }

  /* ---- donut ------------------------------------------------------------
     Composition with a centre total. Segments carry pathLength=100 so the
     dash maths is percentage-based and does not need getTotalLength(). */
  function donut(segments, opts) {
    opts = opts || {};
    var segs = (segments || []).filter(function (s) { return (Number(s.value) || 0) > 0; });
    var total = segs.reduce(function (a, s) { return a + (Number(s.value) || 0); }, 0);
    if (!segs.length || total <= 0) return emptyState(opts.empty);

    var R = 46, C2 = 2 * Math.PI * R;
    var offset = 0;
    var rings = segs.map(function (s) {
      var v = Number(s.value) || 0;
      var len = v / total * C2;
      var el = '<circle class="dv-seg' + (reduced() ? ' is-static' : '') +
        '" cx="60" cy="60" r="' + R + '" pathLength="' + C2.toFixed(2) + '"' +
        ' stroke="' + (s.color || statusColor(s.label)) + '"' +
        ' style="--dv-dash:' + len.toFixed(2) + ' ' + (C2 - len).toFixed(2) +
        ';--dv-off:' + (-offset).toFixed(2) + '">' +
        '<title>' + esc(s.label) + ': ' + v + '</title></circle>';
      offset += len;
      return el;
    }).join('');

    var legend = segs.map(function (s) {
      var v = Number(s.value) || 0;
      var pct = Math.round(v / total * 100);
      return '<li class="dv-legend-row"><i style="background:' + (s.color || statusColor(s.label)) +
        '"></i><span>' + esc(s.label) + '</span><b>' + v +
        '<em>' + pct + '%</em></b></li>';
    }).join('');

    return '<div class="dv-donut">' +
      '<div class="dv-donut-ring">' +
      '<svg viewBox="0 0 120 120" role="img" aria-label="' +
      esc(segs.map(function (s) { return s.label + ' ' + s.value; }).join(', ')) + '">' +
      '<circle class="dv-donut-base" cx="60" cy="60" r="' + R + '"/>' + rings + '</svg>' +
      '<div class="dv-donut-centre"><b>' + total + '</b><span>' +
        esc(total === 1 ? String(opts.unit || 'total').replace(/s$/, '') : (opts.unit || 'total')) + '</span></div>' +
      '</div><ul class="dv-legend">' + legend + '</ul></div>';
  }

  /* ---- progress meter ---------------------------------------------------
     A ratio that is known exactly (available/total). `tone` drives colour so
     the same component can read "healthy" or "critical". */
  function meter(used, total, opts) {
    opts = opts || {};
    var t = Number(total) || 0;
    if (!t) return emptyState(opts.empty);
    var u = Math.max(0, Math.min(t, Number(used) || 0));
    var pct = Math.round(u / t * 100);
    var tone = opts.tone || (pct >= 80 ? 'good' : pct >= 40 ? 'warn' : 'bad');
    return '<div class="dv-meter dv-meter-' + tone + '" role="img" aria-label="' +
      esc(opts.label || '') + ' ' + u + ' of ' + t + '">' +
      '<div class="dv-meter-head"><span>' + esc(opts.label || '') + '</span>' +
      '<b>' + u + '<i>/' + t + '</i> <em>' + pct + '%</em></b></div>' +
      '<div class="dv-meter-track"><span' + (reduced() ? '' : ' class="is-anim"') +
      ' style="--dv-w:' + pct + '%"></span></div>' +
      '</div>';
  }

  /* ---- KPI tile ---------------------------------------------------------
     Delta is only shown when the caller supplies one derived from real data.
     No invented "+12% this week". */
  function kpi(opts) {
    var o = opts || {};
    var deltaHtml = '';
    if (o.delta != null && isFinite(o.delta)) {
      var up = o.delta >= 0;
      deltaHtml = '<span class="dv-kpi-delta ' + (up ? 'up' : 'down') + '">' +
        (up ? '▲' : '▼') + ' ' + Math.abs(o.delta) + (o.deltaUnit || '') + '</span>';
    }
    return '<div class="dv-kpi' + (o.tone ? ' is-' + o.tone : '') + '">' +
      '<span class="dv-kpi-icon">' + icon(o.icon || 'trend', 15) + '</span>' +
      '<div class="dv-kpi-body"><b>' + esc(o.value) + '</b>' +
      '<span class="dv-kpi-label">' + esc(o.label) + '</span>' +
      (o.hint ? '<span class="dv-kpi-hint">' + esc(o.hint) + '</span>' : '') + '</div>' +
      deltaHtml + '</div>';
  }

  /* ---- status pill ------------------------------------------------------
     One vocabulary for every status string the API returns. */
  function status(key) {
    var k = String(key || '').trim();
    if (!k) return '';
    var cls = k.toLowerCase().replace(/\s+/g, '-');
    return '<span class="dv-status is-' + esc(cls) + '"><i></i>' + esc(k) + '</span>';
  }

  /* ---- timeline ---------------------------------------------------------
     Ordered events with a rail. `state` ∈ done | current | todo | bad.
     Times and titles come from the record; nothing is synthesised. */
  function timeline(events, opts) {
    opts = opts || {};
    var list = (events || []).slice();
    if (!list.length) return emptyState(opts.empty);
    return '<ol class="dv-timeline">' + list.map(function (e, i) {
      var st = e.state || 'todo';
      return '<li class="dv-tl-item is-' + esc(st) + (i === list.length - 1 ? ' is-last' : '') + '">' +
        '<span class="dv-tl-dot">' + (st === 'done' ? icon('check', 11) :
          st === 'bad' ? icon('alert', 11) : '') + '</span>' +
        '<div class="dv-tl-body">' +
        '<b>' + esc(e.title || '') + '</b>' +
        (e.meta ? '<span>' + esc(e.meta) + '</span>' : '') + '</div>' +
        (e.time ? '<time>' + esc(e.time) + '</time>' : '') +
        '</li>';
    }).join('') + '</ol>';
  }

  /* ---- legend ----------------------------------------------------------- */
  function legend(items) {
    if (!items || !items.length) return '';
    return '<div class="dv-legend-inline">' + items.map(function (it) {
      return '<span><i style="background:' + (it.color || statusColor(it.label)) + '"></i>' +
        esc(it.label) + '</span>';
    }).join('') + '</div>';
  }

  window.dv = {
    icon: icon, esc: esc, statusColor: statusColor, reduced: reduced,
    emptyState: emptyState,
    area: areaChart, columns: columnChart, bars: bars, donut: donut,
    meter: meter, kpi: kpi, status: status, timeline: timeline, legend: legend,
    C: C
  };
})();
