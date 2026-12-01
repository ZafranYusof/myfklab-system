function renderStudentDashboard(){
 if(!$('studentDashboard'))return;
 setAnimatedNumber('studentAvailableSpaces',data.spaces.filter(x=>x.status==='Available').length);
 const name=currentUser?.key==='student'?'Student':null;
 const ownBookings=name?data.reservations.filter(x=>x.requester===name):data.reservations;
 const ownBorrowings=name?data.borrowings.filter(x=>x.student===name):data.borrowings;
 setAnimatedNumber('studentReservations',ownBookings.filter(x=>x.status==='Confirmed').length);
 setAnimatedNumber('studentBorrowings',ownBorrowings.filter(x=>['Borrowed','Overdue'].includes(x.status)).length);
 setAnimatedNumber('studentDueSoon',ownBorrowings.filter(x=>['Borrowed','Overdue'].includes(x.status)).length);
 $('studentReservationList').innerHTML=ownBookings.length?ownBookings.slice(0,5).map(x=>`<div class="item"><div><strong>${esc(x.reference)}</strong><div class="meta">${esc(x.venue_name)} · ${esc(x.space_number)}<br>${esc(x.booking_date)} · ${esc(x.start_time)}-${esc(x.end_time)}</div></div><span class="badge blue">${esc(x.status)}</span></div>`).join(''):contextualEmptyState({title:'No reservations yet',detail:'Choose an available lab space to start a booking.',actionLabel:'Book a lab slot',action:"show('reservations');toggleForm('reservationForm')"});
 $('studentBorrowingList').innerHTML=ownBorrowings.length?ownBorrowings.slice(0,5).map(x=>`<div class="item"><div><strong>${esc(x.equipment_name)}</strong><div class="meta">${esc(x.quantity)} item(s) · due ${esc(x.expected_return)}</div></div><span class="badge ${x.status==='Overdue'?'red':'amber'}">${esc(x.status)}</span></div>`).join(''):contextualEmptyState({title:'No active borrowing',detail:'Browse equipment catalogue to request hardware for your next session.',actionLabel:'Browse equipment',action:"show('borrowing')"});
 $('studentAvailability').innerHTML=data.venues.length?data.venues.map(v=>`<div class="availability-card"><strong>${esc(v.name)}</strong><small>${esc(v.location)} · ${esc(v.lab_spaces)} spaces</small><span class="badge green">Available</span></div>`).join(''):contextualEmptyState({title:'No lab spaces available',detail:'There are no venues available right now. Check reservations again later.',actionLabel:'View reservations',action:"show('reservations')"});
}

