/* Module 2 reservation management: step-by-step student booking wizard.
   Additive change: the legacy single-form flow (reservationForm + addReservation)
   is preserved untouched and used as graceful-degradation fallback whenever
   wizard data cannot be loaded. All dynamic strings are set via textContent. */

const BOOKING_SLOTS = [
  ['08:00', '10:00', '8:00 AM - 10:00 AM'],
  ['10:00', '12:00', '10:00 AM - 12:00 PM'],
  ['12:00', '14:00', '12:00 PM - 2:00 PM'],
  ['14:00', '16:00', '2:00 PM - 4:00 PM'],
  ['16:00', '18:00', '4:00 PM - 6:00 PM'],
  ['18:00', '20:00', '6:00 PM - 8:00 PM']
];
const BOOKING_ACTIVE_STATUSES = ['Pending', 'Approved', 'Confirmed', 'Checked-in'];
const bookingWizard = {
  built: false, open: false, step: 1,
  venues: [], spaces: [], bookings: [],
  venueId: null, spaceId: null, date: null, slot: null,
  slotDataConfirmed: false, availabilitySource: 'reservations',
  availabilitySlots: [], availabilityBlackouts: [], availabilityConflicts: [],
  recurrence: 'none', recurrenceEndDate: '', submitting: false
};

function bookingWizardToday() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function bookingWizardMinutes(value) {
  const parts = String(value || '0:0').split(':').map(Number);
  return (parts[0] || 0) * 60 + (parts[1] || 0);
}

function bookingWizardSpaceStatus(space) {
  return String((space && space.status) || 'Available').toLowerCase();
}

/* Build the wizard shell once (static markup only - no dynamic strings). */
function initBookingWizard() {
  if (bookingWizard.built || !$('reservationForm')) return;
  const shell = document.createElement('div');
  shell.className = 'panel feature-panel booking-wizard';
  shell.id = 'bookingWizard';
  shell.hidden = true;
  shell.innerHTML =
    '<div class="bw-heading">' +
    '<div><div class="eyebrow">Reservation wizard</div>' +
    '<h3>New lab reservation</h3>' +
    '<p class="section-note" id="bwNote">Three steps: choose a lab space, pick a two-hour slot, confirm the purpose.</p></div>' +
    '<button class="btn alt" type="button" id="bwClose">Close</button></div>' +
    '<div class="bw-stepper" aria-label="Booking wizard steps">' +
    '<button class="bw-step" type="button" data-bw-goto="1"><b>01</b><small>Venue and space</small></button>' +
    '<button class="bw-step" type="button" data-bw-goto="2"><b>02</b><small>Date and slot</small></button>' +
    '<button class="bw-step" type="button" data-bw-goto="3"><b>03</b><small>Purpose and confirm</small></button>' +
    '</div>' +
    '<form id="bookingWizardForm" novalidate>' +
    '<div class="bw-step-panel" data-bw-panel="1">' +
    '<h4 class="bw-panel-title" id="bwPanel1Title" tabindex="-1">Choose a venue and lab space</h4>' +
    '<div class="field"><label for="bwVenue">Venue</label><select id="bwVenue"></select>' +
    '<div class="bw-field-note" id="bwVenueNote"></div></div>' +
    '<div class="field"><label id="bwSpaceLabel">Lab space</label>' +
    '<div class="bw-space-list" id="bwSpaceList" role="radiogroup" aria-labelledby="bwSpaceLabel" aria-live="polite"></div></div>' +
    '<p class="bw-error" id="bwError1" role="alert"></p></div>' +
    '<div class="bw-step-panel" data-bw-panel="2" hidden>' +
    '<h4 class="bw-panel-title" id="bwPanel2Title" tabindex="-1">Pick a date and a two-hour slot</h4>' +
    '<div class="field"><label for="bwDate">Date</label><input id="bwDate" type="date"></div>' +
    '<div class="field"><label for="bwRecurrence">Repeat reservation</label><select id="bwRecurrence"><option value="none">None</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></div>' +
    '<div class="field" id="bwRecurrenceEndWrap" hidden><label for="bwRecurrenceEnd">Repeat until</label><input id="bwRecurrenceEnd" type="date"><div class="bw-field-note">End date is inclusive.</div></div>' +
    '<div class="field"><label id="bwSlotLabel">Time slot (two-hour blocks)</label>' +
    '<div class="bw-slot-grid" id="bwSlotGrid" role="radiogroup" aria-labelledby="bwSlotLabel" aria-live="polite"></div>' +
    '<div class="bw-field-note" id="bwSlotNote"></div><div class="bw-availability-notice" id="bwAvailabilityNotice" aria-live="polite"></div></div>' +
    '<p class="bw-error" id="bwError2" role="alert"></p></div>' +
    '<div class="bw-step-panel" data-bw-panel="3" hidden>' +
    '<h4 class="bw-panel-title" id="bwPanel3Title" tabindex="-1">Purpose and confirmation</h4>' +
    '<div class="field"><label for="bwRequester">Requester</label><input id="bwRequester" autocomplete="off"></div>' +
    '<div class="field"><label for="bwPurpose">Purpose</label>' +
    '<textarea id="bwPurpose" rows="3" placeholder="Project work / practical session"></textarea></div>' +
    '<dl class="bw-summary" id="bwSummary"></dl>' +
    '<p class="bw-error" id="bwError3" role="alert"></p></div>' +
    '<div class="bw-actions">' +
    '<button class="btn alt" type="button" id="bwBack" hidden>Back</button>' +
    '<button class="btn" type="button" id="bwNext">Continue</button>' +
    '<button class="btn" type="submit" id="bwSubmit" hidden>Confirm reservation</button>' +
    '</div></form>';
  $('reservationForm').insertAdjacentElement('afterend', shell);
  $('bwClose').addEventListener('click', closeBookingWizard);
  $('bwVenue').addEventListener('change', onWizardVenueChange);
  $('bwDate').addEventListener('change', onWizardDateChange);
  $('bwRecurrence').addEventListener('change', onWizardRecurrenceChange);
  $('bwRecurrenceEnd').addEventListener('change', onWizardRecurrenceEndChange);
  $('bwNext').addEventListener('click', nextWizardStep);
  ['bwRequester','bwPurpose'].forEach(function (id) {
    const field = $(id);
    if (field) field.addEventListener('input', renderWizardSummary);
  });
  $('bwBack').addEventListener('click', previousWizardStep);
  $('bookingWizardForm').addEventListener('submit', function (event) {
    event.preventDefault();
    nextWizardStep();
  });
  shell.querySelectorAll('[data-bw-goto]').forEach(function (button) {
    button.addEventListener('click', function () {
      const target = Number(button.getAttribute('data-bw-goto'));
      if (target < bookingWizard.step) setWizardStep(target);
    });
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && bookingWizard.open) closeBookingWizard();
  });
  bookingWizard.built = true;
}

function showLegacyReservationForm() {
  const form = $('reservationForm');
  if (form && form.style.display === 'none') form.style.display = 'grid';
}

function hideLegacyReservationForm() {
  const form = $('reservationForm');
  if (form) form.style.display = 'none';
}

async function loadBookingWizardData() {
  let venues = (typeof data !== 'undefined' && Array.isArray(data.venues) && data.venues.length) ? data.venues : null;
  let spaces = (typeof data !== 'undefined' && Array.isArray(data.spaces) && data.spaces.length) ? data.spaces : null;
  if (!venues) venues = await request('/api/venues');
  if (!spaces) spaces = await request('/api/spaces');
  if (!Array.isArray(venues) || !Array.isArray(spaces)) throw Error('Venue data unavailable');
  return { venues: venues, spaces: spaces };
}

async function openBookingWizard(preselectSpaceId) {
  initBookingWizard();
  if (!$('bookingWizard')) { showLegacyReservationForm(); return; }
  try {
    const loaded = await loadBookingWizardData();
    bookingWizard.venues = loaded.venues;
    bookingWizard.spaces = loaded.spaces;
  } catch (error) {
    toast('Wizard data could not be loaded - using the standard reservation form.', 'error');
    showLegacyReservationForm();
    return;
  }
  hideLegacyReservationForm();
  const wizard = $('bookingWizard');
  wizard.hidden = false;
  const hostView = wizard.closest ? wizard.closest('.view') : null;
  if (hostView && !hostView.classList.contains('active')) {
    const viewId = hostView.id;
    const allowed = !currentUser || !Array.isArray(currentUser.views) || currentUser.views.includes(viewId);
    if (allowed && typeof show === 'function') show(viewId);
  }
  bookingWizard.open = true;
  bookingWizard.venueId = null;
  bookingWizard.spaceId = null;
  bookingWizard.slot = null;
  bookingWizard.recurrence = 'none';
  bookingWizard.recurrenceEndDate = '';
  bookingWizard.availabilitySlots = [];
  bookingWizard.availabilityBlackouts = [];
  bookingWizard.availabilityConflicts = [];
  bookingWizard.submitting = false;
  const today = bookingWizardToday();
  bookingWizard.date = today;
  const dateField = $('bwDate');
  dateField.min = today;
  dateField.value = today;
  $('bwRecurrence').value = 'none';
  $('bwRecurrenceEnd').value = '';
  $('bwRecurrenceEnd').min = today;
  updateWizardRecurrenceControls();
  const requester = (typeof currentUser !== 'undefined' && currentUser && (currentUser.full_name || '').trim()) ||
    ($('reqName') && $('reqName').value.trim()) || '';
  $('bwRequester').value = requester;
  $('bwPurpose').value = '';
  renderWizardVenueOptions(preselectSpaceId);
  if (preselectSpaceId) selectWizardSpace(Number(preselectSpaceId));
  setWizardStep(1);
}

function closeBookingWizard() {
  const wizard = $('bookingWizard');
  if (!wizard) return;
  wizard.hidden = true;
  bookingWizard.open = false;
  bookingWizard.step = 1;
}

function setWizardStep(step) {
  const wizard = $('bookingWizard');
  if (!wizard) return;
  const target = Math.max(1, Math.min(3, Number(step) || 1));
  bookingWizard.step = target;
  wizard.querySelectorAll('[data-bw-panel]').forEach(function (panel) {
    panel.hidden = Number(panel.getAttribute('data-bw-panel')) !== target;
  });
  wizard.querySelectorAll('.bw-step').forEach(function (indicator) {
    const value = Number(indicator.getAttribute('data-bw-goto'));
    indicator.classList.toggle('is-current', value === target);
    indicator.classList.toggle('is-complete', value < target);
    if (value === target) indicator.setAttribute('aria-current', 'step');
    else indicator.removeAttribute('aria-current');
    indicator.disabled = value > target;
  });
  $('bwBack').hidden = target === 1;
  $('bwNext').hidden = target === 3;
  $('bwSubmit').hidden = target !== 3;
  setWizardStepError(1, '');
  setWizardStepError(2, '');
  setWizardStepError(3, '');
  if (target === 2) refreshWizardSlotAvailability();
  if (target === 3) renderWizardSummary();
  const title = $('bwPanel' + target + 'Title');
  if (title) title.focus();
}

function setWizardStepError(step, message) {
  const node = $('bwError' + step);
  if (node) node.textContent = message || '';
}

function renderWizardVenueOptions(preselectSpaceId) {
  const select = $('bwVenue');
  const note = $('bwVenueNote');
  if (!select) return;
  select.textContent = '';
  const first = document.createElement('option');
  first.value = '';
  first.textContent = 'Select a venue';
  select.appendChild(first);
  bookingWizard.venues.forEach(function (venue) {
    const spaces = bookingWizard.spaces.filter(function (space) {
      return Number(space.venue_id) === Number(venue.id);
    });
    const available = spaces.filter(function (space) { return bookingWizardSpaceStatus(space) === 'available'; }).length;
    const option = document.createElement('option');
    option.value = String(venue.id);
    option.textContent = venue.name + ' - ' + spaces.length + ' spaces, ' + available + ' available';
    select.appendChild(option);
  });
  if (note) {
    const totalSpaces = bookingWizard.spaces.length;
    note.textContent = 'Showing availability for ' + bookingWizard.venues.length + ' venues and ' + totalSpaces + ' lab spaces.';
  }
  let preselectedVenue = null;
  if (preselectSpaceId) {
    const space = bookingWizard.spaces.find(function (item) { return Number(item.id) === Number(preselectSpaceId); });
    if (space) preselectedVenue = space.venue_id;
  }
  select.value = preselectedVenue != null ? String(preselectedVenue) : '';
  bookingWizard.venueId = preselectedVenue != null ? Number(preselectedVenue) : null;
  bookingWizard.spaceId = preselectSpaceId != null ? Number(preselectSpaceId) : null;
  renderWizardSpaceOptions();
}

function onWizardVenueChange() {
  bookingWizard.venueId = Number($('bwVenue').value) || null;
  bookingWizard.spaceId = null;
  bookingWizard.slot = null;
  renderWizardSpaceOptions();
}

function renderWizardSpaceOptions() {
  const list = $('bwSpaceList');
  if (!list) return;
  list.textContent = '';
  const venueId = bookingWizard.venueId;
  const spaces = bookingWizard.spaces.filter(function (space) {
    return venueId == null || Number(space.venue_id) === Number(venueId);
  });
  if (!spaces.length) {
    const empty = document.createElement('p');
    empty.className = 'bw-field-note';
    empty.textContent = 'No lab spaces registered for this venue. Choose another venue.';
    list.appendChild(empty);
    return;
  }
  spaces.forEach(function (space) {
    const status = bookingWizardSpaceStatus(space);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bw-space-option';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', String(bookingWizard.spaceId === Number(space.id)));
    button.dataset.spaceId = String(space.id);
    button.disabled = status === 'closed';
    const label = document.createElement('strong');
    label.textContent = (space.venue_name ? space.venue_name + ' - ' : '') + (space.space_number || 'Space');
    const badge = document.createElement('span');
    badge.className = 'badge ' + (status === 'available' ? 'green' : status === 'occupied' ? 'amber' : 'red');
    badge.textContent = status === 'available' ? 'Available' : status === 'occupied' ? 'Occupied' : 'Closed';
    const meta = document.createElement('small');
    meta.textContent = space.space_type ? 'Type: ' + space.space_type : 'Two-hour slots, 8 AM to 8 PM';
    button.appendChild(label);
    button.appendChild(badge);
    button.appendChild(meta);
    if (bookingWizard.spaceId === Number(space.id)) button.classList.add('is-selected');
    button.addEventListener('click', function () { selectWizardSpace(Number(space.id)); });
    list.appendChild(button);
  });
}

function selectWizardSpace(spaceId) {
  const space = bookingWizard.spaces.find(function (item) { return Number(item.id) === Number(spaceId); });
  if (!space || bookingWizardSpaceStatus(space) === 'closed') return;
  bookingWizard.spaceId = Number(spaceId);
  bookingWizard.venueId = Number(space.venue_id);
  if ($('bwVenue')) $('bwVenue').value = String(space.venue_id);
  bookingWizard.slot = null;
  renderWizardSpaceOptions();
  setWizardStepError(1, '');
}

function onWizardDateChange() {
  bookingWizard.date = $('bwDate').value || bookingWizardToday();
  bookingWizard.slot = null;
  refreshWizardSlotAvailability();
}

function updateWizardRecurrenceControls() {
  const recurrence = $('bwRecurrence');
  const end = $('bwRecurrenceEnd');
  const wrap = $('bwRecurrenceEndWrap');
  const repeated = recurrence && recurrence.value !== 'none';
  if (wrap) wrap.hidden = !repeated;
  if (end) end.required = Boolean(repeated);
}

function onWizardRecurrenceChange() {
  bookingWizard.recurrence = $('bwRecurrence').value || 'none';
  if (bookingWizard.recurrence === 'none') bookingWizard.recurrenceEndDate = '';
  updateWizardRecurrenceControls();
  renderWizardSummary();
}

function onWizardRecurrenceEndChange() {
  bookingWizard.recurrenceEndDate = $('bwRecurrenceEnd').value || '';
  renderWizardSummary();
}

function wizardRecurrenceDates() {
  const dates = [];
  const start = new Date(String(bookingWizard.date) + 'T00:00:00');
  const end = bookingWizard.recurrence === 'none' ? start : new Date(String(bookingWizard.recurrenceEndDate) + 'T00:00:00');
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return dates;
  const cursor = new Date(start);
  while (cursor <= end && dates.length < 370) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setDate(cursor.getDate() + (bookingWizard.recurrence === 'weekly' ? 7 : 1));
  }
  return dates;
}


function wizardSlotTaken(slot) {
  const active = bookingWizard.bookings.filter(function (booking) {
    return Number(booking.space_id) === Number(bookingWizard.spaceId) &&
      String(booking.booking_date) === String(bookingWizard.date) &&
      BOOKING_ACTIVE_STATUSES.indexOf(booking.status) !== -1;
  });
  return active.some(function (booking) {
    const startsBeforeEnd = bookingWizardMinutes(booking.start_time) < bookingWizardMinutes(slot[1]);
    const endsAfterStart = bookingWizardMinutes(booking.end_time) > bookingWizardMinutes(slot[0]);
    return startsBeforeEnd && endsAfterStart;
  });
}

function wizardAvailabilitySlot(slot) {
  return bookingWizard.availabilitySlots.find(function (item) {
    return bookingWizardMinutes(item.start_time || item.start || item.from) === bookingWizardMinutes(slot[0]) &&
      bookingWizardMinutes(item.end_time || item.end || item.to) === bookingWizardMinutes(slot[1]);
  });
}

function wizardAvailabilityReason(item) {
  if (!item) return '';
  return String(item.reason || item.message || item.conflict_reason || item.blackout_reason ||
    (item.maintenance ? 'Maintenance blackout' : item.available === false ? 'Unavailable' : '')).trim();
}

function wizardAvailabilityBlocksSlot(slot) {
  const item = wizardAvailabilitySlot(slot);
  if (item && (item.available === false || item.unavailable === true || item.blocked === true || item.conflict === true)) return true;
  return bookingWizard.availabilityBlackouts.some(function (blackout) {
    const startsBeforeEnd = bookingWizardMinutes(blackout.start_time || blackout.start || blackout.from) < bookingWizardMinutes(slot[1]);
    const endsAfterStart = bookingWizardMinutes(blackout.end_time || blackout.end || blackout.to) > bookingWizardMinutes(slot[0]);
    return startsBeforeEnd && endsAfterStart;
  });
}

function wizardAvailabilityLabel(slot) {
  const item = wizardAvailabilitySlot(slot);
  if (item) return wizardAvailabilityReason(item);
  const blackout = bookingWizard.availabilityBlackouts.find(function (entry) {
    const startsBeforeEnd = bookingWizardMinutes(entry.start_time || entry.start || entry.from) < bookingWizardMinutes(slot[1]);
    const endsAfterStart = bookingWizardMinutes(entry.end_time || entry.end || entry.to) > bookingWizardMinutes(slot[0]);
    return startsBeforeEnd && endsAfterStart;
  });
  return blackout ? wizardAvailabilityReason(blackout) || 'Maintenance blackout' : '';
}

function wizardAvailabilityItems(value, keys) {
  if (Array.isArray(value)) return value;
  for (let i = 0; i < keys.length; i++) if (Array.isArray(value && value[keys[i]])) return value[keys[i]];
  return [];
}

function applyWizardAvailability(payload) {
  const response = payload && payload.data ? payload.data : (payload || {});
  const slots = wizardAvailabilityItems(response, ['slots', 'availability', 'time_slots']);
  const unavailable = wizardAvailabilityItems(response, ['unavailable_slots', 'unavailable', 'blocked_slots']);
  bookingWizard.availabilitySlots = slots.concat(unavailable).filter(function (item) {
    return item && (item.start_time || item.start || item.from);
  });
  bookingWizard.availabilityBlackouts = wizardAvailabilityItems(response, ['blackouts', 'maintenance', 'maintenance_blackouts', 'blackout_periods']);
  bookingWizard.availabilityConflicts = wizardAvailabilityItems(response, ['conflicts', 'overlaps']);
  bookingWizard.availabilitySlots = bookingWizard.availabilitySlots.concat(bookingWizard.availabilityConflicts);
}

async function loadWizardAvailability() {
  const query = '?space_id=' + encodeURIComponent(bookingWizard.spaceId) + '&booking_date=' + encodeURIComponent(bookingWizard.date);
  const endpoints = ['/api/module2/availability' + query, '/api/availability' + query];
  for (let i = 0; i < endpoints.length; i++) {
    try {
      const payload = await request(endpoints[i]);
      applyWizardAvailability(payload);
      bookingWizard.availabilitySource = 'availability';
      return true;
    } catch (error) { /* optional endpoint; legacy reservations remain fallback */ }
  }
  bookingWizard.availabilitySource = 'reservations';
  bookingWizard.availabilitySlots = [];
  bookingWizard.availabilityBlackouts = [];
  bookingWizard.availabilityConflicts = [];
  return false;
}

function wizardSlotPast(slot) {
  if (String(bookingWizard.date) !== bookingWizardToday()) return false;
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  return bookingWizardMinutes(slot[1]) <= minutes;
}

async function refreshWizardSlotAvailability() {
  const grid = $('bwSlotGrid');
  if (!grid || !bookingWizard.spaceId) return;
  bookingWizard.bookings = [];
  bookingWizard.slotDataConfirmed = false;
  const availabilityLoaded = await loadWizardAvailability();
  try {
    const bookings = await request('/api/reservations');
    bookingWizard.bookings = Array.isArray(bookings) ? bookings : [];
    bookingWizard.slotDataConfirmed = true;
  } catch (error) {
    bookingWizard.slotDataConfirmed = availabilityLoaded;
  }
  renderWizardSlots();
}

function renderWizardSlots() {
  const grid = $('bwSlotGrid');
  const note = $('bwSlotNote');
  if (!grid) return;
  grid.textContent = '';
  let takenCount = 0;
  BOOKING_SLOTS.forEach(function (slot) {
    const taken = bookingWizard.slotDataConfirmed && wizardSlotTaken(slot);
    const unavailable = bookingWizard.availabilitySource === 'availability' && wizardAvailabilityBlocksSlot(slot);
    const past = wizardSlotPast(slot);
    const blockedReason = wizardAvailabilityLabel(slot);
    if (taken || unavailable) takenCount++;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bw-slot' + (taken ? ' is-taken' : '') + (unavailable ? ' is-unavailable' : '') + (past ? ' is-past' : '');
    button.setAttribute('role', 'radio');
    const time = document.createElement('b');
    time.textContent = slot[2];
    button.appendChild(time);
    const state = document.createElement('small');
    if (taken) state.textContent = 'Already taken';
    else if (unavailable) state.textContent = blockedReason || 'Unavailable';
    else if (past) state.textContent = 'Already passed';
    else state.textContent = 'Available';
    button.appendChild(state);
    button.disabled = taken || unavailable || past;
    const selected = bookingWizard.slot && bookingWizard.slot[0] === slot[0] && bookingWizard.slot[1] === slot[1];
    button.setAttribute('aria-checked', String(selected));
    if (selected) button.classList.add('is-selected');
    button.addEventListener('click', function () { selectWizardSlot(slot); });
    grid.appendChild(button);
  });
  if (note) {
    if (!bookingWizard.slotDataConfirmed) {
      note.textContent = 'Slot availability could not be confirmed right now. Overlapping requests are still rejected when the reservation is submitted.';
    } else if (bookingWizard.availabilitySource === 'availability' && bookingWizard.availabilityBlackouts.length) {
      note.textContent = takenCount + ' blocked slot(s) shown. Maintenance blackout or conflict details appear on each unavailable slot.';
    } else if (String(bookingWizard.date) === bookingWizardToday()) {
      note.textContent = takenCount + ' of 6 slots unavailable on this date. Slots that already passed today are disabled.';
    } else {
      note.textContent = takenCount + ' of 6 slots unavailable on this date for selected lab space.';
    }
    const notice = $('bwAvailabilityNotice');
    if (notice) {
      notice.textContent = bookingWizard.availabilitySource === 'availability' && bookingWizard.availabilityConflicts.length
        ? bookingWizard.availabilityConflicts.length + ' availability conflict(s) returned by schedule service.'
        : bookingWizard.availabilitySource === 'availability' && bookingWizard.availabilityBlackouts.length
          ? 'Maintenance blackout information loaded for selected date.' : '';
    }
  }
}

function selectWizardSlot(slot) {
  bookingWizard.slot = [slot[0], slot[1]];
  setWizardStepError(2, '');
  renderWizardSlots();
}

function renderWizardSummary() {
  const summary = $('bwSummary');
  if (!summary) return;
  summary.textContent = '';
  const space = bookingWizard.spaces.find(function (item) { return Number(item.id) === Number(bookingWizard.spaceId); });
  const venue = bookingWizard.venues.find(function (item) { return Number(item.id) === Number(bookingWizard.venueId); });
  const slotLabel = bookingWizard.slot ? (bookingWizard.slot[0] + ' - ' + bookingWizard.slot[1]) : 'Not selected';
  const rows = [
    ['Venue', venue ? venue.name : 'Not selected'],
    ['Lab space', space ? (space.venue_name ? space.venue_name + ' - ' : '') + (space.space_number || '') : 'Not selected'],
    ['Date', bookingWizard.date || 'Not selected'],
    ['Time slot', slotLabel],
    ['Repeat', bookingWizard.recurrence === 'none' ? 'None' : bookingWizard.recurrence + ' until ' + (bookingWizard.recurrenceEndDate || 'not set')],
    ['Requester', ($('bwRequester') && $('bwRequester').value.trim()) || bookingWizard.requester || 'Not set'],
    ['Purpose', ($('bwPurpose') && $('bwPurpose').value.trim()) || bookingWizard.purpose || 'Not set']
  ];
  rows.forEach(function (row) {
    const term = document.createElement('dt');
    term.textContent = row[0];
    const value = document.createElement('dd');
    value.textContent = row[1];
    summary.appendChild(term);
    summary.appendChild(value);
  });
}

function nextWizardStep() {
  if (bookingWizard.submitting) return;
  const step = bookingWizard.step;
  if (step === 1) {
    if (!bookingWizard.venueId || !bookingWizard.spaceId) {
      setWizardStepError(1, 'Select a venue and an available lab space to continue.');
      return;
    }
    setWizardStep(2);
    return;
  }
  if (step === 2) {
    const date = $('bwDate') ? $('bwDate').value : '';
    if (!date) { setWizardStepError(2, 'Choose a reservation date.'); return; }
    if (date < bookingWizardToday()) { setWizardStepError(2, 'Booking date cannot be in the past.'); return; }
    if (!bookingWizard.slot) { setWizardStepError(2, 'Choose one of the six two-hour slots.'); return; }
    bookingWizard.date = date;
    bookingWizard.recurrence = $('bwRecurrence').value || 'none';
    bookingWizard.recurrenceEndDate = $('bwRecurrenceEnd').value || '';
    if (bookingWizard.recurrence !== 'none' && (!bookingWizard.recurrenceEndDate || bookingWizard.recurrenceEndDate < date)) {
      setWizardStepError(2, 'Choose repeat-until date on or after reservation date.'); return;
    }
    setWizardStep(3);
    return;
  }
  submitWizardBooking();
}

function previousWizardStep() {
  if (bookingWizard.submitting) return;
  setWizardStep(Math.max(1, bookingWizard.step - 1));
}

async function submitWizardBooking() {
  if (bookingWizard.submitting) return;
  const requester = $('bwRequester') ? $('bwRequester').value.trim() : '';
  const purpose = $('bwPurpose') ? $('bwPurpose').value.trim() : '';
  bookingWizard.requester = requester; bookingWizard.purpose = purpose;
  if (!requester) { setWizardStepError(3, 'Requester name is required.'); return; }
  if (!purpose) { setWizardStepError(3, 'Describe the purpose of this reservation before confirming.'); return; }
  bookingWizard.submitting = true;
  const submit = $('bwSubmit');
  if (submit) { submit.disabled = true; submit.classList.add('is-loading'); submit.textContent = 'Submitting...'; }
  try {
    const dates = wizardRecurrenceDates();
    if (!dates.length) throw Error('Choose a valid recurrence end date.');
    const payload = {
      requester: requester,
      space_id: Number(bookingWizard.spaceId),
      booking_date: bookingWizard.date,
      start_time: bookingWizard.slot[0],
      end_time: bookingWizard.slot[1],
      purpose: purpose,
      recurrence_rule: bookingWizard.recurrence,
      recurrence_end_date: bookingWizard.recurrence === 'none' ? null : bookingWizard.recurrenceEndDate
    };
    const result = await request('/api/reservations', { method: 'POST', body: JSON.stringify(payload) });
    closeBookingWizard();
    toast((dates.length > 1 ? dates.length + ' reservations' : 'Reservation') + ' created. Reference: ' + (result && result.reference ? result.reference : 'saved'), 'success');
    await load();
  } catch (error) {
    const message = error && error.message ? error.message : 'Reservation could not be created.';
    if (message.indexOf('overlap') !== -1) {
      setWizardStepError(2, message);
      setWizardStep(2);
      refreshWizardSlotAvailability();
    } else {
      setWizardStepError(3, message);
    }
  } finally {
    bookingWizard.submitting = false;
    if (submit) { submit.disabled = false; submit.classList.remove('is-loading'); submit.textContent = 'Confirm reservation'; }
  }
}

/* Replace the entry points of the legacy single-form flow with the wizard,
   keeping the legacy flow intact as graceful-degradation fallback. */
(function enhanceReservationEntryPoints() {
  const legacyToggleForm = toggleForm;
  window.toggleForm = function (id) {
    if (id === 'reservationForm') { openBookingWizard(); return; }
    legacyToggleForm(id);
  };
  const legacyFocusReservationForm = focusReservationForm;
  window.focusReservationForm = function (spaceId) {
    if (spaceId) { openBookingWizard(spaceId); return; }
    legacyFocusReservationForm(spaceId);
  };
})();
