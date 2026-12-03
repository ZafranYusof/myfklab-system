function studentDateIsSoon(value){if(!value)return false;const due=new Date(`${value}T23:59:59`);if(Number.isNaN(due.getTime()))return false;const days=(due.getTime()-Date.now())/86400000;return days>=0&&days<=7}
function renderStudentDashboard(){
 if(!$('studentDashboard'))return;
 const role=currentUser?.key||'student';
 renderRoleDashboardPolish();
 if(role!=='student')return;
 const spaces=data.spaces||[],reservations=data.reservations||[],borrowings=data.borrowings||[],venues=data.venues||[];
 const ownBookings=reservations.filter(x=>x.requester==='Student');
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
