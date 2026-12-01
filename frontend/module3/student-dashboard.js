function renderStudentDashboard(){
 if(!$('studentDashboard'))return;
 $('studentAvailableSpaces').textContent=data.spaces.filter(x=>x.status==='Available').length;
 const name=currentUser?.key==='student'?'Student':null;
 const ownBookings=name?data.reservations.filter(x=>x.requester===name):data.reservations;
 const ownBorrowings=name?data.borrowings.filter(x=>x.student===name):data.borrowings;
 $('studentReservations').textContent=ownBookings.filter(x=>x.status==='Confirmed').length;
 $('studentBorrowings').textContent=ownBorrowings.filter(x=>['Borrowed','Overdue'].includes(x.status)).length;
 $('studentDueSoon').textContent=ownBorrowings.filter(x=>['Borrowed','Overdue'].includes(x.status)).length;
 $('studentReservationList').innerHTML=ownBookings.length?ownBookings.slice(0,5).map(x=>`<div class="item"><div><strong>${esc(x.reference)}</strong><div class="meta">${esc(x.venue_name)} · ${esc(x.space_number)}<br>${esc(x.booking_date)} · ${esc(x.start_time)}-${esc(x.end_time)}</div></div><span class="badge blue">${esc(x.status)}</span></div>`).join(''):'<div class="empty">No reservations yet. Book a lab slot to see it here.</div>';
 $('studentBorrowingList').innerHTML=ownBorrowings.length?ownBorrowings.slice(0,5).map(x=>`<div class="item"><div><strong>${esc(x.equipment_name)}</strong><div class="meta">${esc(x.quantity)} item(s) · due ${esc(x.expected_return)}</div></div><span class="badge ${x.status==='Overdue'?'red':'amber'}">${esc(x.status)}</span></div>`).join(''):'<div class="empty">No active borrowing records.</div>';
 $('studentAvailability').innerHTML=data.venues.map(v=>`<div class="availability-card"><strong>${esc(v.name)}</strong><small>${esc(v.location)} · ${esc(v.lab_spaces)} spaces</small><span class="badge green">Available</span></div>`).join('');
}

