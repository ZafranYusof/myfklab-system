function renderStudentDashboard(){
 if(!$('studentDashboard'))return;
 $('studentAvailableSpaces').textContent=data.spaces.filter(x=>x.status==='Available').length;
 const name=currentUser?.key==='student'?'Student':null;
 const ownBookings=name?data.reservations.filter(x=>x.requester===name):data.reservations;
 const ownBorrowings=name?data.borrowings.filter(x=>x.student===name):data.borrowings;
 $('studentReservations').textContent=ownBookings.filter(x=>x.status==='Confirmed').length;
 $('studentBorrowings').textContent=ownBorrowings.filter(x=>['Borrowed','Overdue'].includes(x.status)).length;
 $('studentDueSoon').textContent=ownBorrowings.filter(x=>['Borrowed','Overdue'].includes(x.status)).length;
 $('studentReservationList').innerHTML=ownBookings.length?ownBookings.slice(0,5).map(x=>`<div class="item"><div><strong>${x.reference}</strong><div class="meta">${x.venue_name} · ${x.space_number}<br>${x.booking_date} · ${x.start_time}-${x.end_time}</div></div><span class="badge blue">${x.status}</span></div>`).join(''):'<div class="empty">No reservations yet. Book a lab slot to see it here.</div>';
 $('studentBorrowingList').innerHTML=ownBorrowings.length?ownBorrowings.slice(0,5).map(x=>`<div class="item"><div><strong>${x.equipment_name}</strong><div class="meta">${x.quantity} item(s) · due ${x.expected_return}</div></div><span class="badge ${x.status==='Overdue'?'red':'amber'}">${x.status}</span></div>`).join(''):'<div class="empty">No active borrowing records.</div>';
 $('studentAvailability').innerHTML=data.venues.map(v=>`<div class="availability-card"><strong>${v.name}</strong><small>${v.location} · ${v.lab_spaces} spaces</small><span class="badge green">Available</span></div>`).join('');
}

