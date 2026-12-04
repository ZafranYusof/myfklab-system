function renderStudentFloorplan(venues, spaces, reservations) {
 const map = $('studentFloorplan'); if (!map) return;
 const rooms = (spaces || []).slice(0, 8);
 if (!rooms.length) { map.innerHTML = '<div class="empty">No room data available</div>'; return; }
 map.innerHTML = rooms.map(function(room, i) {
  const status = String(room.status || 'Available').toLowerCase();
  const venue = (venues || []).find(function(v) { return Number(v.id) === Number(room.venue_id); });
  const roomName = room.space_number || ('Room ' + (i + 1));
  return '<button class="floorplan-room ' + status + '" data-room-id="' + esc(room.id) + '"><strong>' + esc(roomName) + '</strong><small>' + esc(status.toUpperCase()) + ' · ' + esc(venue && venue.name || 'LAB SPACE') + '</small></button>';
 }).join('');
 const detail = $('floorplanDetail');
 map.querySelectorAll('.floorplan-room').forEach(function(btn) { btn.addEventListener('click', function() {
  map.querySelectorAll('.floorplan-room').forEach(function(x) { x.classList.remove('active'); }); btn.classList.add('active');
  const room = rooms.find(function(x) { return String(x.id) === btn.dataset.roomId; });
  const venue = (venues || []).find(function(v) { return Number(v.id) === Number(room && room.venue_id); });
  const status = room && room.status || 'Available';
  if (detail) detail.innerHTML = '<span class="eyebrow">' + esc(venue && venue.name || 'Laboratory space') + '</span><strong>' + esc(room && room.space_number || 'Room') + '</strong><p>' + esc(room && room.space_type || 'Laboratory workspace') + ' · Capacity ' + esc(room && room.capacity || venue && venue.capacity || '—') + '</p><span class="status-inline ' + (String(status).toLowerCase() === 'available' ? 'available' : 'closed') + '"><i></i>' + esc(status) + '</span>';
 }); });
}
function studentDateIsSoon(value){if(!value)return false;const due=new Date(`${value}T23:59:59`);if(Number.isNaN(due.getTime()))return false;const days=(due.getTime()-Date.now())/86400000;return days>=0&&days<=7}
function renderStudentDashboard(){
 if(!$('studentDashboard'))return;
 const role=currentUser?.key||'student';
 renderRoleDashboardPolish();
 if(role!=='student')return;
 const spaces=data.spaces||[],reservations=data.reservations||[],borrowings=data.borrowings||[],venues=data.venues||[];
 const ownBookings=reservations.filter(x=>x.requester==='Student');
 renderStudentFloorplan(venues,spaces,reservations);
 renderStudentTools(venues,spaces,reservations,borrowings);
 renderStudentConflictVisualizer(reservations);
 const ownBorrowings=borrowings.filter(x=>x.student==='Student');
 const orderedBookings=sortByRoleUrgency(ownBookings,'student');
 const orderedBorrowings=sortByRoleUrgency(ownBorrowings,'student');
 const activeBorrowings=orderedBorrowings.filter(x=>['Borrowed','Overdue'].includes(x.status));
 const dueSoon=activeBorrowings.filter(x=>studentDateIsSoon(x.expected_return));
 setAnimatedNumber('studentAvailableSpaces',spaces.filter(x=>x.status==='Available').length);
 setAnimatedNumber('studentReservations',ownBookings.filter(x=>['Confirmed','Approved','Pending'].includes(x.status)).length);
 setAnimatedNumber('studentBorrowings',activeBorrowings.length);
 setAnimatedNumber('studentDueSoon',dueSoon.length);
 setStatMeta('studentAvailableSpaces',`${spaces.filter(x=>x.status==='Available').length} ready now`);
 setStatMeta('studentReservations',`${ownBookings.filter(x=>x.status==='Pending').length} awaiting review`);
 setStatMeta('studentBorrowings',`${activeBorrowings.filter(x=>x.status==='Overdue').length} overdue`);
 setStatMeta('studentDueSoon',dueSoon.length?'Return within 7 days':'No imminent returns');
 renderSharedTimeline('studentReservationList',orderedBookings.map(x=>({reference:x.reference,detail:[x.venue_name,x.space_number,x.start_time&&x.end_time?`${x.start_time}-${x.end_time}`:''].filter(Boolean).join(' · '),status:x.status,time:x.booking_date})),{role:'student',emptyTitle:'No reservations yet',emptyDetail:'Choose an available lab space to start a booking.',actionLabel:'Book a lab slot',action:"show('reservations');toggleForm('reservationForm')"});
 renderSharedTimeline('studentBorrowingList',orderedBorrowings.map(x=>({equipment_name:x.equipment_name,detail:`${x.quantity||0} item(s) · due ${x.expected_return||'not set'}`,status:x.status,time:x.expected_return})),{role:'student',emptyTitle:'No active borrowing',emptyDetail:'Browse equipment catalogue to request hardware for your next session.',actionLabel:'Browse equipment',action:"show('borrowing')"});
 const availability=$('studentAvailability');
 if(availability)availability.innerHTML=venues.length?venues.map(v=>`<div class="availability-card"><strong>${esc(v.name)}</strong><small>${esc(v.location)} · ${esc(v.lab_spaces)} spaces</small><span class="badge green">Available</span></div>`).join(''):contextualEmptyState({title:'No lab spaces available',detail:'There are no venues available right now. Check reservations again later.',actionLabel:'View reservations',action:"show('reservations')"});
 applyStagger(availability);
}

function renderStudentConflictVisualizer(reservations){const el=$('studentConflictVisualizer');if(!el)return;const rows=(reservations||[]).filter(function(x){return x.status==='Pending'||x.status==='Confirmed'}).slice(0,4);el.innerHTML=rows.length?rows.map(function(x,i){return '<div class="conflict-line"><strong>'+esc(x.venue_name||'Lab request')+'</strong><div class="conflict-track"><i style="width:'+(38+i*13)+'%"></i></div><small>'+esc(x.booking_date||'DATE PENDING')+'</small></div>';}).join(''):'<div class="conflict-empty">No overlapping reservations detected. New requests will be checked against existing bookings.</div>';}
function renderStudentTools(venues, spaces, reservations, borrowings) {
 const tl = $('studentReservationTimeline'); const passport = $('studentPassport');
 if (tl) { const latest = (reservations || []).slice(0, 4); tl.innerHTML = latest.length ? latest.map(function(x) { return '<div class="timeline-step"><strong>' + esc(x.reference || 'Reservation request') + '</strong><small>' + esc(x.status || 'Pending') + ' · ' + esc(x.booking_date || 'Date pending') + '</small></div>'; }).join('') : '<div class="empty">No reservation history yet.</div>'; }
 if (passport) { const active = (borrowings || []).filter(function(x) { return ['Borrowed', 'Overdue'].includes(x.status); }).length; passport.innerHTML = '<div class="passport-cell"><strong>' + esc((reservations || []).length) + '</strong><span>Reservations</span></div><div class="passport-cell"><strong>' + esc((borrowings || []).length) + '</strong><span>Equipment records</span></div><div class="passport-cell"><strong>' + esc(active) + '</strong><span>Active items</span></div><div class="passport-cell"><strong>0</strong><span>Overdue returns</span></div>'; }
}
function toggleFocusMode(){document.body.classList.toggle('focus-mode');const b=document.querySelector('.focus-panel .btn');if(b)b.textContent=document.body.classList.contains('focus-mode')?'Exit focus mode':'Enter focus mode'}
function openLabMode(){const o=$('labModeOverlay');if(!o)return;const spaces=(typeof data!=='undefined'&&data.spaces)||[],reservations=(typeof data!=='undefined'&&data.reservations)||[],borrowings=(typeof data!=='undefined'&&data.borrowings)||[];setText('labModeRooms',spaces.filter(function(x){return x.status==='Available'}).length);setText('labModeRequests',reservations.filter(function(x){return x.status==='Pending'}).length);setText('labModeReturns',borrowings.filter(function(x){return x.status==='Overdue'}).length);const strip=$('labModeRoomStrip');if(strip)strip.innerHTML=spaces.slice(0,8).map(function(x){return '<div class="lab-mode-room"><strong>'+esc(x.space_number||'Lab space')+'</strong><span><i></i>'+esc(x.status||'Available')+'</span></div>';}).join('');o.hidden=false;document.body.style.overflow='hidden'}
function closeLabMode(){const o=$('labModeOverlay');if(o)o.hidden=true;document.body.style.overflow=''}

window.addEventListener('keydown',function(e){if(e.key==='Escape'&&!$('labModeOverlay')?.hidden)closeLabMode()});

function toggleAccessibilityTools(){const l=$('accessibilityLauncher');if(!l)return;const open=l.classList.toggle('open');const b=l.querySelector('.accessibility-trigger');if(b)b.setAttribute('aria-expanded',String(open))}
function closeAccessibilityTools(){const l=$('accessibilityLauncher');if(!l)return;l.classList.remove('open');l.querySelector('.accessibility-trigger')?.setAttribute('aria-expanded','false')}
document.addEventListener('click',function(e){const l=$('accessibilityLauncher');if(l&&l.classList.contains('open')&&!l.contains(e.target))closeAccessibilityTools()});
