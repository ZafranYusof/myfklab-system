/* Module 3 borrowing management: student borrowing history, penalty
   transparency and related violations. Additive change: renders an owned
   borrowings timeline plus a read-only penalty rules summary in the
   borrowing view. Dynamic values are set via textContent. */

const borrowingTransparency = { built: false, violations: null, rules: null, violationsError: '', rulesError: '' };

function borrowingTransparencyToday() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function isBorrowingOverdue(item) {
  if (!item) return false;
  if (item.status === 'Overdue') return true;
  if (item.status !== 'Borrowed') return false;
  const due = String(item.expected_return || '');
  return !!due && due < borrowingTransparencyToday();
}

function borrowingStatusBadgeClass(status) {
  if (status === 'Returned') return 'green';
  if (status === 'Approved') return 'blue';
  if (status === 'Rejected' || status === 'Overdue') return 'red';
  return 'amber';
}

/* Build the static panel shell once (no dynamic strings). */
function initStudentBorrowingTransparency() {
  if (borrowingTransparency.built) return;
  const anchor = document.querySelector('#borrowing .tablewrap');
  if (!anchor) return;
  const panel = document.createElement('div');
  panel.className = 'panel feature-panel borrowing-transparency';
  panel.id = 'studentBorrowHistoryPanel';
  panel.innerHTML =
    '<div class="analytics-heading">' +
    '<div><div class="eyebrow">Borrowing history</div>' +
    '<h3>My borrowing timeline</h3>' +
    '<p class="section-note">Every request moves through Pending, Approved, Borrowed and Returned. Overdue items are highlighted in red.</p></div>' +
    '<span class="meta" id="borrowTimelineCount"></span></div>' +
    '<div id="borrowHistoryTimeline" class="borrow-history-timeline" aria-live="polite"></div>' +
    '<div class="bw-divider"></div>' +
    '<div class="analytics-heading">' +
    '<div><div class="eyebrow">Penalty transparency</div>' +
    '<h3>How penalties accumulate</h3></div></div>' +
    '<div id="penaltyExplainer" class="penalty-explainer"></div>' +
    '<div id="penaltyRulesSummary" class="penalty-rules-summary" aria-live="polite"></div>';
  anchor.insertAdjacentElement('afterend', panel);
  borrowingTransparency.built = true;
}

function borrowingTimelineLifecycle(item) {
  if (typeof renderBorrowingLifecycle === 'function') {
    return renderBorrowingLifecycle(item.status);
  }
  return '';
}

function buildBorrowTimelineItem(item) {
  const overdue = isBorrowingOverdue(item);
  const row = document.createElement('div');
  row.className = 'timeline-item' + (overdue ? ' is-overdue' : '');
  const mark = document.createElement('span');
  mark.className = 'timeline-dot' + (overdue ? ' overdue' : item.status === 'Returned' ? ' returned' : '');
  row.appendChild(mark);
  const main = document.createElement('div');
  main.className = 'timeline-main';
  const title = document.createElement('div');
  title.className = 'timeline-title';
  const name = document.createElement('strong');
  name.textContent = item.equipment_name || 'Equipment';
  title.appendChild(name);
  const badge = document.createElement('span');
  badge.className = 'badge ' + borrowingStatusBadgeClass(item.status);
  badge.textContent = overdue && item.status === 'Borrowed' ? 'Overdue' : (item.status || 'Pending');
  title.appendChild(badge);
  main.appendChild(title);
  const meta = document.createElement('div');
  meta.className = 'timeline-meta';
  const metaBits = [];
  metaBits.push('Reference ' + (item.reference || '-'));
  metaBits.push((item.quantity || 1) + ' item(s)');
  if (item.expected_return) metaBits.push('Expected return ' + item.expected_return + (overdue ? ' (past due)' : ''));
  meta.textContent = metaBits.join(' \u00b7 ');
  main.appendChild(meta);
  const lifecycle = document.createElement('div');
  lifecycle.className = 'timeline-lifecycle';
  lifecycle.innerHTML = borrowingTimelineLifecycle(item);
  main.appendChild(lifecycle);
  const related = (borrowingTransparency.violations || []).filter(function (violation) {
    return Number(violation.borrowing_request_id) === Number(item.id);
  });
  if (related.length) {
    const notes = document.createElement('div');
    notes.className = 'timeline-violations';
    related.forEach(function (violation) {
      const note = document.createElement('div');
      note.className = 'violation-note';
      const label = document.createElement('strong');
      label.textContent = 'Violation: ' + (violation.violation_type || 'Recorded') + ' \u00b7 ' + (violation.reference || 'reference pending');
      note.appendChild(label);
      if (violation.description) {
        const text = document.createElement('small');
        text.textContent = violation.description;
        note.appendChild(text);
      }
      notes.appendChild(note);
    });
    main.appendChild(notes);
  }
  row.appendChild(main);
  return row;
}

function renderBorrowingTimeline() {
  const timeline = $('borrowHistoryTimeline');
  if (!timeline) return;
  const borrowings = (typeof data !== 'undefined' && Array.isArray(data.borrowings)) ? data.borrowings : [];
  timeline.textContent = '';
  const counter = $('borrowTimelineCount');
  if (counter) counter.textContent = borrowings.length + (borrowings.length === 1 ? ' record' : ' records');
  if (!borrowings.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const strong = document.createElement('strong');
    strong.textContent = 'No borrowing history yet.';
    const span = document.createElement('span');
    span.textContent = 'Requests you submit will appear here with their full status lifecycle.';
    empty.appendChild(strong);
    empty.appendChild(span);
    timeline.appendChild(empty);
  } else {
    borrowings.forEach(function (item) { timeline.appendChild(buildBorrowTimelineItem(item)); });
  }
  if (borrowingTransparency.violationsError) {
    const error = document.createElement('small');
    error.className = 'bw-error';
    error.textContent = 'Violation records could not be loaded: ' + borrowingTransparency.violationsError;
    timeline.appendChild(error);
  }
}

function renderStudentBorrowingTransparency() {
  initStudentBorrowingTransparency();
  if (!$('borrowHistoryTimeline')) return;
  renderBorrowingTimeline();
  renderPenaltyExplainer();
  loadBorrowingViolations();
  loadPenaltyRules();
}

function renderPenaltyExplainer() {
  const explainer = $('penaltyExplainer');
  if (!explainer || explainer.dataset.filled) return;
  const paragraphs = [
    'Penalties are recorded per violation. Each violation adds the points and fine listed for its type below to your laboratory record.',
    'Points stay on your record while the penalty is Open; they are only removed when a penalty is marked Resolved or Cancelled. Fines remain outstanding until they are marked Paid.',
    'When your active points reach 20, equipment borrowing is blocked for 180 days. At 50 points, both borrowing and lab reservations are blocked for 365 days. At 80 points, a full study restriction is applied to your account.',
    'Overdue equipment, damaged or missing items are the most common violations. Return equipment on time and in good condition to keep your record clear.'
  ];
  paragraphs.forEach(function (text) {
    const p = document.createElement('p');
    p.textContent = text;
    explainer.appendChild(p);
  });
  explainer.dataset.filled = 'true';
}

async function loadBorrowingViolations() {
  if (borrowingTransparency.violations) { renderBorrowingTimeline(); return; }
  try {
    const violations = await request('/api/violations');
    borrowingTransparency.violations = Array.isArray(violations) ? violations : [];
    borrowingTransparency.violationsError = '';
  } catch (error) {
    borrowingTransparency.violations = [];
    borrowingTransparency.violationsError = error && error.message ? error.message : 'Violations could not be loaded.';
  }
  renderBorrowingTimeline();
}

async function loadPenaltyRules() {
  if (borrowingTransparency.rules) { renderPenaltyRulesSummary(); return; }
  try {
    const rules = await request('/api/module4/penalty-rules');
    borrowingTransparency.rules = Array.isArray(rules) ? rules : [];
    borrowingTransparency.rulesError = '';
  } catch (error) {
    borrowingTransparency.rules = [];
    borrowingTransparency.rulesError = error && error.message ? error.message : 'Penalty rules could not be loaded.';
  }
  renderPenaltyRulesSummary();
}

function renderPenaltyRulesSummary() {
  const summary = $('penaltyRulesSummary');
  if (!summary) return;
  summary.textContent = '';
  const heading = document.createElement('div');
  heading.className = 'penalty-rules-heading';
  const label = document.createElement('span');
  label.textContent = 'Violation type';
  const points = document.createElement('span');
  points.textContent = 'Points';
  const fine = document.createElement('span');
  fine.textContent = 'Fine';
  heading.appendChild(label);
  heading.appendChild(points);
  heading.appendChild(fine);
  summary.appendChild(heading);
  const rules = borrowingTransparency.rules || [];
  if (!rules.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = borrowingTransparency.rulesError
      ? 'Penalty rules could not be loaded: ' + borrowingTransparency.rulesError
      : 'No penalty rules are currently configured.';
    summary.appendChild(empty);
    return;
  }
  rules.forEach(function (rule) {
    const row = document.createElement('div');
    row.className = 'penalty-rule-row';
    const type = document.createElement('span');
    type.className = 'penalty-rule-type';
    const typeName = document.createElement('strong');
    typeName.textContent = rule.violation_type || 'Violation';
    type.appendChild(typeName);
    if (rule.description) {
      const description = document.createElement('small');
      description.textContent = rule.description;
      type.appendChild(description);
    }
    if (rule.is_active === 0 || rule.is_active === false) {
      const inactive = document.createElement('em');
      inactive.textContent = 'Inactive';
      type.appendChild(inactive);
    }
    const points = document.createElement('span');
    points.textContent = String(rule.default_penalty_points != null ? rule.default_penalty_points : '-');
    const fine = document.createElement('span');
    fine.textContent = 'RM ' + String(rule.default_fine_amount != null ? Number(rule.default_fine_amount).toFixed(2) : '0.00');
    row.appendChild(type);
    row.appendChild(points);
    row.appendChild(fine);
    summary.appendChild(row);
  });
  const footnote = document.createElement('small');
  footnote.className = 'penalty-rules-footnote';
  footnote.textContent = 'Read-only summary of the laboratory penalty rules. Laboratory staff manage these values in Module 4.';
  summary.appendChild(footnote);
}

/* Render the transparency panel after every data load (additive wrapper). */
(function wrapRenderForBorrowingTransparency() {
  const legacyRender = render;
  window.render = function () {
    legacyRender();
    renderStudentBorrowingTransparency();
  };
})();
