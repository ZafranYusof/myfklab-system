/* Admin power tools: combined approval queue, utilization heatmap and a
   same-day conflict pre-check strip for Lab Administrator / Lab Technical
   Staff. Self-contained: mounts its own section into the role dashboard
   (adminDashboard / staffDashboard) with no edits to index.html.
   All dynamic values are rendered via textContent / createElement. */
(function () {
  'use strict';
  if (window.AdminPowerTools) return; // idempotent guard

  var STAFF_ROLES = ['admin', 'technician'];
  // Backend: only Lab Administrator may approve/reject slot bookings;
  // Lab Technical Staff may approve/reject borrowing requests.
  var BOOKING_REVIEW_ROLES = ['admin'];

  var state = {
    mounted: false,
    bookings: [],
    borrowings: [],
    analytics: null,
    selected: {},        // row key -> true
    rejectTarget: null,  // row key with an open inline reason editor
    bulkRejectOpen: false,
    loading: false,
    error: ''
  };

  /* ---------- helpers ---------- */
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function notify(message) { if (typeof toast === 'function') toast(message); }
  function isoDate(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function currentRole() {
    if (typeof currentUser !== 'undefined' && currentUser && currentUser.key) return currentUser.key;
    return sessionStorage.getItem('myfklab_role') || '';
  }
  function isStaff() { return STAFF_ROLES.indexOf(currentRole()) !== -1; }
  function canReviewBookings() { return BOOKING_REVIEW_ROLES.indexOf(currentRole()) !== -1; }

  /* ---------- mounting ---------- */
  function unmount() {
    var existing = document.getElementById('adminPowerTools');
    if (existing) existing.remove();
    state.mounted = false;
  }
  function mount() {
    var role = currentRole();
    var hostId = role === 'admin' ? 'adminDashboard' : role === 'technician' ? 'staffDashboard' : null;
    if (!hostId) { unmount(); return; }
    var host = document.getElementById(hostId);
    if (!host) return;
    var existing = document.getElementById('adminPowerTools');
    if (existing && existing.parentNode === host) { state.mounted = true; return; }
    if (existing) existing.remove();
    var section = el('section', 'admin-power-tools');
    section.id = 'adminPowerTools';
    section.setAttribute('aria-label', 'Staff power tools');
    host.appendChild(section);
    state.mounted = true;
    state.selected = {};
    state.rejectTarget = null;
    state.bulkRejectOpen = false;
    render();
  }

  /* ---------- data ---------- */
  async function refresh() {
    if (!isStaff()) { unmount(); return; }
    if (!state.mounted) mount();
    if (!state.mounted || typeof request !== 'function') return;
    state.loading = true;
    state.error = '';
    try {
      var results = await Promise.all([
        request('/api/slot_bookings'),
        request('/api/borrowing_requests'),
        request('/api/analytics/30')
      ]);
      state.bookings = Array.isArray(results[0]) ? results[0] : [];
      state.borrowings = Array.isArray(results[1]) ? results[1] : [];
      state.analytics = results[2] || null;
    } catch (e) {
      state.error = e.message || 'Unable to load approval data.';
    }
    state.loading = false;
    render();
  }

  function pendingItems() {
    var items = [];
    state.bookings.forEach(function (b) {
      if (b.status === 'Pending') items.push({ kind: 'booking', id: b.id, key: 'booking-' + b.id, raw: b });
    });
    state.borrowings.forEach(function (b) {
      if (b.status === 'Pending') items.push({ kind: 'borrowing', id: b.id, key: 'borrow-' + b.id, raw: b });
    });
    return items;
  }
  function selectable(item) {
    return item.kind !== 'booking' || canReviewBookings();
  }

  function patchItem(item, action, reason) {
    var url = (item.kind === 'booking' ? '/api/slot_bookings/' : '/api/borrowing_requests/') + item.id;
    var body = { action: action };
    if (action === 'reject' && reason) body.reason = reason;
    return request(url, { method: 'PATCH', body: JSON.stringify(body) });
  }

  async function reloadAll() {
    if (typeof load === 'function') { try { await load(); } catch (e) { /* load() already toasts */ } }
    await refresh();
  }

  async function runSingle(item, action, reason) {
    if (action === 'reject' && !reason) { state.rejectTarget = item.key; renderQueue(); return; }
    try {
      await patchItem(item, action, reason);
      notify((item.kind === 'booking' ? 'Booking' : 'Borrowing request') + (action === 'approve' ? ' approved.' : ' rejected.'));
      delete state.selected[item.key];
      if (state.rejectTarget === item.key) state.rejectTarget = null;
    } catch (e) {
      notify(e.message || 'Action failed.');
    }
    await reloadAll();
  }

  async function runBulk(action, reason) {
    var items = pendingItems().filter(function (it) { return state.selected[it.key] && selectable(it); });
    if (!items.length) { notify('Select at least one pending item first.'); return; }
    if (action === 'reject' && !state.bulkRejectOpen) { state.bulkRejectOpen = true; renderQueue(); return; }
    if (action === 'reject' && !reason) { notify('Enter a rejection reason for the selected items.'); return; }
    var ok = 0, failed = 0;
    for (var i = 0; i < items.length; i++) {
      try { await patchItem(items[i], action, reason); ok++; }
      catch (e) { failed++; }
    }
    notify(ok + ' item(s) ' + (action === 'approve' ? 'approved' : 'rejected') + (failed ? ', ' + failed + ' failed' : '') + '.');
    state.selected = {};
    state.bulkRejectOpen = false;
    await reloadAll();
  }

  /* ---------- conflict pre-check ---------- */
  function findConflictsToday() {
    var today = isoDate(new Date());
    var active = state.bookings.filter(function (b) {
      return b.booking_date === today && ['Approved', 'Checked-in', 'Confirmed'].indexOf(b.status) !== -1;
    });
    var bySpace = {};
    active.forEach(function (b) {
      var key = String(b.space_id);
      if (!bySpace[key]) bySpace[key] = [];
      bySpace[key].push(b);
    });
    var conflicts = [];
    Object.keys(bySpace).forEach(function (key) {
      var list = bySpace[key].slice().sort(function (a, b) {
        return String(a.start_time || '').localeCompare(String(b.start_time || ''));
      });
      for (var i = 0; i < list.length; i++) {
        for (var j = i + 1; j < list.length; j++) {
          var a = list[i], b = list[j];
          if (String(a.start_time) < String(b.end_time) && String(b.start_time) < String(a.end_time)) {
            conflicts.push({ a: a, b: b });
          }
        }
      }
    });
    return conflicts;
  }

  function renderConflicts(section) {
    var conflicts = findConflictsToday();
    var strip = el('div', 'apt-conflicts' + (conflicts.length ? ' has-conflicts' : ''));
    strip.id = 'aptConflicts';
    var title = el('strong', '', conflicts.length
      ? conflicts.length + ' booking conflict(s) detected today'
      : 'No double-booked spaces detected today');
    strip.appendChild(title);
    strip.appendChild(el('span', 'apt-conflict-sub', conflicts.length
      ? 'Overlapping Approved / Checked-in reservations share the same lab space today. Resolve before check-in.'
      : 'Approved and Checked-in reservations for today do not overlap within any lab space.'));
    if (conflicts.length) {
      var list = el('ul', 'apt-conflict-list');
      conflicts.forEach(function (pair) {
        var li = el('li');
        var space = el('span', 'badge red', (pair.a.venue_name || 'Venue') + ' / Space ' + (pair.a.space_number || pair.a.space_id));
        li.appendChild(space);
        li.appendChild(el('span', '',
          (pair.a.reference || 'BK-' + pair.a.id) + ' ' + (pair.a.start_time || '') + '-' + (pair.a.end_time || '') +
          ' overlaps ' + (pair.b.reference || 'BK-' + pair.b.id) + ' ' + (pair.b.start_time || '') + '-' + (pair.b.end_time || '')));
        list.appendChild(li);
      });
      strip.appendChild(list);
    }
    section.appendChild(strip);
  }

  /* ---------- approval queue ---------- */
  function rowInfo(item) {
    var r = item.raw;
    if (item.kind === 'booking') {
      return {
        title: (r.venue_name || 'Venue') + ' · Space ' + (r.space_number || r.space_id),
        meta: (r.booking_date || '') + ' · ' + (r.start_time || '') + '-' + (r.end_time || '') +
          ' · Requested by ' + (r.requester || 'Unknown') + (r.purpose ? ' · ' + r.purpose : '') +
          ' · ' + (r.reference || 'BK-' + r.id),
        type: 'Booking'
      };
    }
    return {
      title: (r.equipment_name || 'Equipment') + ' × ' + (r.quantity || 1),
      meta: 'Student: ' + (r.student || 'Unknown') + ' · Expected return ' + (r.expected_return || 'not set') +
        ' · ' + (r.reference || 'BR-' + r.id),
      type: 'Borrowing'
    };
  }

  function buildReasonRow(placeholder, onConfirm, onCancel) {
    var row = el('div', 'apt-reason-row');
    var input = el('input');
    input.type = 'text';
    input.placeholder = placeholder;
    input.setAttribute('aria-label', 'Rejection reason');
    var confirmBtn = el('button', 'apt-btn reject', 'Confirm reject');
    confirmBtn.type = 'button';
    confirmBtn.addEventListener('click', function () { onConfirm(input.value.trim()); });
    var cancelBtn = el('button', 'apt-btn', 'Cancel');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', onCancel);
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); onConfirm(input.value.trim()); }
      if (ev.key === 'Escape') onCancel();
    });
    row.appendChild(el('span', 'apt-count', 'Reason'));
    row.appendChild(input);
    row.appendChild(confirmBtn);
    row.appendChild(cancelBtn);
    return row;
  }

  function renderQueue() {
    var host = document.querySelector('#adminPowerTools .apt-queue-body');
    if (host) { host.innerHTML = ''; buildQueueBody(host); }
  }

  function buildQueueBody(body) {
    if (state.error) body.appendChild(el('p', 'apt-error', state.error));
    var items = pendingItems();

    // bulk toolbar
    var toolbar = el('div', 'apt-bulkbar');
    var selectableItems = items.filter(selectable);
    if (selectableItems.length) {
      var allLabel = el('label', 'apt-select-all');
      var allBox = el('input');
      allBox.type = 'checkbox';
      allBox.id = 'aptSelectAll';
      allBox.checked = selectableItems.every(function (it) { return state.selected[it.key]; });
      allBox.addEventListener('change', function () {
        selectableItems.forEach(function (it) {
          if (allBox.checked) state.selected[it.key] = true; else delete state.selected[it.key];
        });
        renderQueue();
      });
      allLabel.appendChild(allBox);
      allLabel.appendChild(document.createTextNode('Select all'));
      toolbar.appendChild(allLabel);
      var selectedCount = selectableItems.filter(function (it) { return state.selected[it.key]; }).length;
      toolbar.appendChild(el('span', 'apt-count', selectedCount + ' selected'));
      var bulkApprove = el('button', 'apt-btn approve', 'Approve selected');
      bulkApprove.type = 'button';
      bulkApprove.addEventListener('click', function () { runBulk('approve'); });
      var bulkReject = el('button', 'apt-btn reject', 'Reject selected');
      bulkReject.type = 'button';
      bulkReject.addEventListener('click', function () { runBulk('reject'); });
      toolbar.appendChild(bulkApprove);
      toolbar.appendChild(bulkReject);
    }
    body.appendChild(toolbar);

    if (state.bulkRejectOpen) {
      body.appendChild(buildReasonRow(
        'Reason applied to every selected item (required)',
        function (reason) { runBulk('reject', reason); },
        function () { state.bulkRejectOpen = false; renderQueue(); }
      ));
    }

    // rows
    var list = el('div', 'apt-list');
    list.id = 'aptQueueList';
    if (state.loading && !items.length) {
      list.appendChild(el('div', 'apt-empty', 'Loading pending items...'));
    } else if (!items.length) {
      var empty = el('div', 'apt-empty');
      empty.appendChild(el('strong', '', 'All caught up'));
      empty.appendChild(el('span', '', 'No pending slot bookings or borrowing requests are waiting for review. New requests will appear here automatically.'));
      list.appendChild(empty);
    }
    items.forEach(function (item) {
      var info = rowInfo(item);
      var row = el('div', 'apt-row');
      row.dataset.key = item.key;

      var checkWrap = el('div', 'apt-row-check');
      if (selectable(item)) {
        var box = el('input');
        box.type = 'checkbox';
        box.checked = !!state.selected[item.key];
        box.setAttribute('aria-label', 'Select ' + info.type + ' ' + item.id);
        box.addEventListener('change', function () {
          if (box.checked) state.selected[item.key] = true; else delete state.selected[item.key];
        });
        checkWrap.appendChild(box);
      }
      row.appendChild(checkWrap);

      var main = el('div', 'apt-row-main');
      var title = el('div', 'apt-row-title');
      title.appendChild(el('span', 'badge ' + (item.kind === 'booking' ? 'blue' : 'amber'), info.type));
      title.appendChild(el('strong', '', info.title));
      main.appendChild(title);
      main.appendChild(el('div', 'apt-row-meta', info.meta));
      row.appendChild(main);

      var actions = el('div', 'apt-row-actions');
      if (item.kind === 'booking' && !canReviewBookings()) {
        actions.appendChild(el('span', 'apt-count', 'Lab Administrator review required'));
      } else {
        var approve = el('button', 'apt-btn approve', 'Approve');
        approve.type = 'button';
        approve.addEventListener('click', function () { runSingle(item, 'approve'); });
        var reject = el('button', 'apt-btn reject', 'Reject');
        reject.type = 'button';
        reject.addEventListener('click', function () {
          state.rejectTarget = state.rejectTarget === item.key ? null : item.key;
          renderQueue();
        });
        actions.appendChild(approve);
        actions.appendChild(reject);
      }
      row.appendChild(actions);

      if (state.rejectTarget === item.key) {
        row.appendChild(buildReasonRow(
          'Why is this ' + info.type.toLowerCase() + ' being rejected? (required)',
          function (reason) {
            if (!reason) { notify('A rejection reason is required.'); return; }
            runSingle(item, 'reject', reason);
          },
          function () { state.rejectTarget = null; renderQueue(); }
        ));
      }
      list.appendChild(row);
    });
    body.appendChild(list);
    applyStagger(list);
    if (!canReviewBookings() && items.some(function (it) { return it.kind === 'booking'; })) {
      body.appendChild(el('p', 'apt-note', 'Slot bookings can only be approved or rejected by the Lab Administrator; borrowing requests may be reviewed by technical staff.'));
    }
  }

  /* ---------- utilization heatmap ---------- */
  function heatColor(t) {
    // muted gold (--amber) -> rust-red (--red), solid computed steps, no gradients
    var from = [180, 122, 37], to = [165, 60, 47];
    var c = from.map(function (f, i) { return Math.round(f + (to[i] - f) * t); });
    return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
  }

  function renderHeatmap(section) {
    var panel = el('div', 'panel feature-panel apt-panel');
    var head = el('div', 'apt-panel-head');
    var headText = el('div');
    headText.appendChild(el('div', 'eyebrow', 'Utilization'));
    headText.appendChild(el('h3', '', 'Booking heatmap - last 30 days'));
    head.appendChild(headText);
    head.appendChild(el('span', 'apt-count', 'Weekday x week'));
    panel.appendChild(head);

    var trend = (state.analytics && state.analytics.booking_trend) || [];
    var weeks = [];
    var grid = {}; // weekStart ISO -> [Mon..Sun] counts
    trend.forEach(function (entry) {
      var d = new Date(String(entry.day) + 'T00:00:00');
      if (isNaN(d.getTime())) return;
      var dow = (d.getDay() + 6) % 7; // 0 = Monday
      var monday = new Date(d);
      monday.setDate(d.getDate() - dow);
      var key = isoDate(monday);
      if (!grid[key]) { grid[key] = [0, 0, 0, 0, 0, 0, 0]; weeks.push(key); }
      grid[key][dow] += Number(entry.bookings) || 0;
    });
    weeks.sort();

    if (!weeks.length) {
      panel.appendChild(el('div', 'apt-empty', 'No booking records in the last 30 days to chart.'));
      section.appendChild(panel);
      return;
    }

    var max = 1;
    weeks.forEach(function (w) { grid[w].forEach(function (v) { if (v > max) max = v; }); });

    var scroll = el('div', 'apt-heat-scroll');
    var table = el('table', 'apt-heatmap');
    table.id = 'aptHeatmap';
    var thead = el('thead');
    var hr = el('tr');
    hr.appendChild(el('th', '', 'Weekday'));
    weeks.forEach(function (w) { hr.appendChild(el('th', '', 'Week of ' + w.slice(5))); });
    thead.appendChild(hr);
    table.appendChild(thead);

    var names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    var tbody = el('tbody');
    names.forEach(function (name, dow) {
      var tr = el('tr');
      tr.appendChild(el('th', '', name));
      weeks.forEach(function (w) {
        var value = grid[w][dow];
        var td = el('td', '', value ? String(value) : '');
        if (value) {
          var t = value / max;
          td.style.backgroundColor = heatColor(t);
          td.style.color = t > 0.45 ? '#fffdf8' : 'var(--ink,#161616)';
        }
        td.title = name + ', week of ' + w + ': ' + value + ' booking(s)';
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    scroll.appendChild(table);
    panel.appendChild(scroll);

    /* Fill the dead zone beside a narrow grid: totals derived from the same
       `grid` the table renders, so nothing new is fetched or invented. */
    var totalBookings = 0, bestDow = -1, bestDowCount = 0, bestWeek = null, bestWeekCount = 0;
    var dowTotals = [0, 0, 0, 0, 0, 0, 0];
    weeks.forEach(function (w) {
      var weekSum = 0;
      grid[w].forEach(function (v, dow) {
        totalBookings += v;
        weekSum += v;
        dowTotals[dow] += v;
      });
      if (weekSum > bestWeekCount) { bestWeekCount = weekSum; bestWeek = w; }
    });
    dowTotals.forEach(function (v, dow) {
      if (v > bestDowCount) { bestDowCount = v; bestDow = dow; }
    });
    var dowNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

    var meta = el('div', 'apt-heat-meta');
    function metaTile(value, label) {
      var box = el('div');
      box.appendChild(el('b', '', value));
      box.appendChild(el('span', '', label));
      meta.appendChild(box);
    }
    metaTile(String(totalBookings), 'Bookings in range');
    metaTile(bestDow >= 0 && bestDowCount ? dowNames[bestDow] : '—', 'Busiest weekday');
    metaTile(bestWeek && bestWeekCount ? bestWeek.slice(5) : '—', 'Busiest week');
    panel.insertBefore(meta, legend);

    var legend = el('div', 'apt-legend');
    legend.appendChild(el('span', '', 'Fewer'));
    var low = el('span', 'apt-legend-swatch'); low.style.backgroundColor = heatColor(0.25);
    var mid = el('span', 'apt-legend-swatch'); mid.style.backgroundColor = heatColor(0.6);
    var high = el('span', 'apt-legend-swatch'); high.style.backgroundColor = heatColor(1);
    legend.appendChild(low); legend.appendChild(mid); legend.appendChild(high);
    legend.appendChild(el('span', '', 'More bookings'));
    panel.appendChild(legend);
    panel.appendChild(el('p', 'apt-note',
      'The analytics feed aggregates bookings per day, so cells show total reservations per weekday within each calendar week. Slots run as two-hour blocks between 08:00 and 20:00; slot-level hourly data is not exposed by the feed.'));
    section.appendChild(panel);
  }

  /* ---------- render ---------- */
  function render() {
    var section = document.getElementById('adminPowerTools');
    if (!section) return;
    section.innerHTML = '';
    if (!isStaff()) { unmount(); return; }

    renderConflicts(section);


    renderHeatmap(section);
  }

  /* ---------- global hooks ---------- */
  function hookGlobals() {
    if (typeof window.load === 'function' && !window.load.__aptWrapped) {
      var originalLoad = window.load;
      var wrappedLoad = async function () {
        var result = await originalLoad.apply(this, arguments);
        try { await refresh(); } catch (e) { /* panel keeps last state */ }
        return result;
      };
      wrappedLoad.__aptWrapped = true;
      window.load = wrappedLoad;
    }
    if (typeof window.applyRole === 'function' && !window.applyRole.__aptWrapped) {
      var originalApplyRole = window.applyRole;
      var wrappedApplyRole = function () {
        var result = originalApplyRole.apply(this, arguments);
        try { mount(); refresh(); } catch (e) { /* ignore */ }
        return result;
      };
      wrappedApplyRole.__aptWrapped = true;
      window.applyRole = wrappedApplyRole;
    }
    if (typeof window.signOut === 'function' && !window.signOut.__aptWrapped) {
      var originalSignOut = window.signOut;
      var wrappedSignOut = function () {
        unmount();
        return originalSignOut.apply(this, arguments);
      };
      wrappedSignOut.__aptWrapped = true;
      window.signOut = wrappedSignOut;
    }
  }

  window.AdminPowerTools = { mount: mount, refresh: refresh, unmount: unmount, render: render };

  function boot() {
    hookGlobals();
    if (isStaff()) { mount(); refresh(); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
