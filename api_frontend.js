const $=id=>document.getElementById(id);const toast=m=>{const t=$('toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2400)};
const USERS={student:{password:'student123',label:'Student',views:['dashboard','reservations','borrowing']},faculty:{password:'faculty123',label:'Faculty Staff',views:['dashboard','reservations']},admin:{password:'admin123',label:'Lab Administrator',views:['dashboard','venues','reservations']},technician:{password:'tech123',label:'Lab Technical Staff',views:['dashboard','borrowing']}};
let currentUser=null;
function applyRole(user){
 currentUser=user;
 $('loggedRole').textContent=user.label;
 document.querySelectorAll('.nav button').forEach(b=>{const allowed=user.views.includes(b.dataset.view);b.style.display=allowed?'block':'none';});
 document.querySelectorAll('.role-dashboard').forEach(x=>x.classList.remove('active-role'));
 const dashboardId=user.key==='student'?'studentDashboard':user.key==='admin'?'adminDashboard':'staffDashboard';
 $(dashboardId).classList.add('active-role');
 const roleUI={
  student:{title:'Student Workspace',subtitle:'View available labs, reserve a slot and track your hardware borrowing.',stats:['Venue availability','Open lab spaces','My reservations','My borrowings'],panels:['Available Lab Spaces','My Recent Activity']},
  faculty:{title:'Faculty Booking Desk',subtitle:'Check daily lab availability and submit bookings for teaching or faculty activities.',stats:['Active venues','Open lab spaces','Faculty bookings','Booking status'],panels:['Daily Lab Availability','Faculty Booking Activity']},
  admin:{title:'Lab Administrator Console',subtitle:'Manage venues, lab spaces and reservation operations across the faculty.',stats:['Active venues','Available spaces','Confirmed bookings','Utilization view'],panels:['Venue Availability','Reservation Operations']},
  technician:{title:'Technical Staff Desk',subtitle:'Process hardware borrowing, check-outs, returns and equipment condition records.',stats:['Equipment catalogue','Available items','Pending returns','Active borrowings'],panels:['Equipment Availability','Borrowing Activity']}
 }[user.key];
 $('pageTitle').textContent=roleUI.title;$('pageSubtitle').textContent=roleUI.subtitle;

 document.querySelector('#venues .section-head .btn').style.display=user.key==='admin'?'inline-block':'none';
 document.querySelector('#reservations .section-head .btn').textContent=user.key==='admin'?'+ Manage booking':'+ New reservation';
 document.querySelector('#borrowing .section-head .btn').textContent=user.key==='technician'?'+ Record borrowing':'+ New request';
 $('loginScreen').style.display='none';
 sessionStorage.setItem('myfklab_role',user.key);
 show('dashboard');
}
function signOut(){currentUser=null;sessionStorage.removeItem('myfklab_role');$('loginScreen').style.display='grid'}
function fillLogin(key){const user=USERS[key];$('loginRole').value=key;$('loginUser').value=key;$('loginPass').value=user.password;$('loginError').textContent=''}
document.querySelectorAll('[data-quick]').forEach(btn=>btn.onclick=()=>{fillLogin(btn.dataset.quick);$('loginForm').requestSubmit()});
$('loginRole').onchange=e=>fillLogin(e.target.value);
$('loginForm').addEventListener('submit',e=>{e.preventDefault();const key=$('loginRole').value;const user=USERS[key];if($('loginUser').value.trim().toLowerCase()!==key||user.password!==$('loginPass').value){$('loginError').textContent='Username or password does not match selected role.';return}$('loginError').textContent='';applyRole({...user,key})});
fillLogin('student');
$('logoutBtn').onclick=signOut;
const savedRole=sessionStorage.getItem('myfklab_role');if(savedRole&&USERS[savedRole])applyRole({...USERS[savedRole],key:savedRole});
let data={venues:[],spaces:[],reservations:[],borrowings:[],equipment:[],summary:{}};
async function request(url,opts={}){const aliases={'/api/venues':'/api/module2/venues','/api/spaces':'/api/module2/spaces','/api/reservations':'/api/module2/bookings','/api/borrowings':'/api/module3/borrowings'};const mapped=Object.keys(aliases).find(k=>url===k||url.startsWith(k+'/'));const finalUrl=mapped?aliases[mapped]+url.slice(mapped.length):url;const r=await fetch(finalUrl,{headers:{'Content-Type':'application/json'},...opts});const x=await r.json();if(!r.ok)throw Error(x.error||'Request failed');return x}
async function load(){[data.summary,data.venues,data.spaces,data.reservations,data.borrowings,data.equipment]=await Promise.all([request('/api/summary'),request('/api/venues'),request('/api/spaces'),request('/api/reservations'),request('/api/borrowings'),request('/api/equipment')]);render();loadAnalytics()}
function toggleForm(id){const e=$(id);e.style.display=e.style.display==='none'?'grid':'none'}
function show(view){document.querySelectorAll('.view').forEach(x=>x.classList.remove('active'));$(view).classList.add('active');document.querySelectorAll('.nav button').forEach(x=>x.classList.toggle('active',x.dataset.view===view));const titles={dashboard:[currentUser?.key==='student'?'Student Workspace':currentUser?.key==='faculty'?'Faculty Booking Desk':currentUser?.key==='admin'?'Lab Administrator Console':'Technical Staff Desk','Role-specific laboratory workspace.'],venues:['Venues & Spaces','Create, update and monitor laboratory venues and spaces.'],reservations:[currentUser?.key==='faculty'?'Faculty Lab Bookings':'Lab Slot Reservations','Book available slots, generate references and manage check-in/out.'],borrowing:['Borrowing & Return','Track requests, QR check-out, equipment condition and returns.']};$('pageTitle').textContent=titles[view][0];$('pageSubtitle').textContent=titles[view][1]}
document.querySelectorAll('.nav button').forEach(b=>b.onclick=()=>show(b.dataset.view));
function render(){
 if($('venueCount'))$('venueCount').textContent=data.summary.venues||0;
 if($('spaceCount'))$('spaceCount').textContent=data.summary.spaces||0;
 if($('reservationCount'))$('reservationCount').textContent=data.summary.reservations||0;
 if($('borrowCount'))$('borrowCount').textContent=data.summary.borrowings||0;
 renderStudentDashboard();
$('venueRows').innerHTML=data.venues.map(v=>`<tr><td><strong>${v.name}</strong></td><td>${v.type}</td><td>${v.location}</td><td>${v.capacity}</td><td><span class="badge ${v.status==='Available'?'green':'red'}">${v.status}</span></td><td><button class="btn alt" onclick="changeVenue(${v.id})">Toggle status</button></td></tr>`).join('');
$('reservationRows').innerHTML=data.reservations.map(x=>`<tr><td><strong>${x.reference}</strong><div class="meta">QR reference</div></td><td>${x.requester}</td><td>${x.venue_name} · ${x.space_number}</td><td>${x.booking_date}<br>${x.start_time} - ${x.end_time}</td><td>${x.purpose}</td><td><span class="badge ${x.status==='Confirmed'?'blue':'red'}">${x.status}</span></td><td><button class="btn alt" onclick="openQR('${x.reference}','booking')">QR</button> ${reservationActions(x)}</td></tr>`).join('')||'<tr><td colspan="7" class="empty">No reservations yet.</td></tr>';
$('borrowRows').innerHTML=data.borrowings.map(x=>`<tr><td><strong>${x.reference}</strong><div class="meta">QR reference</div></td><td>${x.student}</td><td>${x.equipment_name}</td><td>${x.quantity}</td><td>${x.expected_return}</td><td><span class="badge ${x.status==='Returned'?'green':'amber'}">${x.status}</span></td><td>${x.status==='Borrowed'||x.status==='Overdue'?`<button class="btn alt" onclick="openQR('${x.reference}','borrowing')">QR return</button>`:'<span class="meta">Completed</span>'}</td></tr>`).join('');
$('availability').innerHTML=data.venues.map(v=>`<div class="item"><div><strong>${v.name}</strong><div class="meta">${v.location} · ${v.spaces} spaces</div></div><span class="badge ${v.status==='Available'?'green':'red'}">${v.status}</span></div>`).join('');
$('activity').innerHTML=[...data.reservations.slice(0,3).map(x=>`<div class="item"><div><strong>${x.reference} ${x.status.toLowerCase()}</strong><div class="meta">${x.requester} · ${x.venue_name}</div></div><span class="badge blue">Booking</span></div>`),...data.borrowings.slice(0,3).map(x=>`<div class="item"><div><strong>${x.reference} ${x.status.toLowerCase()}</strong><div class="meta">${x.student} · ${x.equipment_name}</div></div><span class="badge amber">Borrowing</span></div>`)].join('')||'<div class="empty">No activity yet.</div>';
$('reqSpace').innerHTML=data.spaces.map(s=>`<option value="${s.id}">${s.venue_name} · ${s.space_number}</option>`).join('');$('spaceVenue').innerHTML=data.venues.map(v=>`<option value="${v.id}">${v.name}</option>`).join('');$('equipmentSelect').innerHTML=data.equipment.filter(x=>x.available_quantity>0).map(x=>`<option value="${x.id}">${x.name} (${x.available_quantity} available)</option>`).join('');renderEquipmentCatalog()} 
async function addVenue(){try{const name=$('venueName').value.trim();if(!name)throw Error('Venue name required');await request('/api/venues',{method:'POST',body:JSON.stringify({name,type:$('venueType').value,location:$('venueLocation').value||'To be assigned',capacity:Number($('venueCapacity').value)||1})});$('venueForm').style.display='none';toast('Venue saved to database');await load()}catch(e){toast(e.message)}}
async function changeVenue(id){try{await request('/api/venues/'+id,{method:'PATCH'});toast('Venue status updated');await load()}catch(e){toast(e.message)}}
async function addReservation(){try{const requester=$('reqName').value.trim();if(!requester||!$('reqDate').value)throw Error('Requester and date required');await request('/api/reservations',{method:'POST',body:JSON.stringify({requester,space_id:Number($('reqSpace').value),booking_date:$('reqDate').value,start_time:($('reqTime').value||'09:00 - 11:00').split(' - ')[0],end_time:($('reqTime').value||'09:00 - 11:00').split(' - ')[1]||'11:00',purpose:$('reqPurpose').value||'Lab session'})});$('reservationForm').style.display='none';toast('Reservation saved to database');await load()}catch(e){toast(e.message)}}
function reservationActions(x){if(x.status!=='Confirmed')return '<span class="meta">Completed</span>';if(x.checkin_at&&!x.checkout_at)return `<button class="btn alt" onclick="checkoutReservation(${x.id})">Check-out</button>`;if(x.checkin_at)return '<span class="meta">Checked out</span>';return `<button class="btn alt" onclick="checkinReservation(${x.id})">Check-in</button> <button class="btn alt" onclick="cancelReservation(${x.id})">Cancel</button>`}
async function reservationAction(id,action){try{await request('/api/reservations/'+id,{method:'PATCH',body:JSON.stringify({action})});toast(action==='checkin'?'Check-in recorded':'Check-out recorded');await load()}catch(e){toast(e.message)}}
function checkinReservation(id){return reservationAction(id,'checkin')}
function checkoutReservation(id){return reservationAction(id,'checkout')}
async function cancelReservation(id){try{await request('/api/reservations/'+id,{method:'PATCH'});toast('Reservation cancelled');await load()}catch(e){toast(e.message)}}
async function addBorrowing(){try{const student=$('borrower').value.trim();if(!student)throw Error('Student name required');await request('/api/borrowings',{method:'POST',body:JSON.stringify({student,equipment_id:Number($('equipmentSelect').value),quantity:Number($('borrowQty').value)||1,expected_return:$('returnDate').value||'Not set'})});$('borrowForm').style.display='none';toast('Borrowing saved to database');await load()}catch(e){toast(e.message)}}
async function returnBorrowing(id){try{await request('/api/borrowings/'+id,{method:'PATCH'});toast('Return saved to database');await load()}catch(e){toast(e.message)}}
load().catch(e=>toast('Database connection failed: '+e.message));
async function loadAnalytics(){try{const a=await request('/api/analytics');const trend=a.booking_trend||[];const max=Math.max(1,...trend.map(x=>x.bookings));$('bookingTrend').innerHTML=trend.length?trend.slice().reverse().map(x=>`<div class="bar-item" title="${x.day}: ${x.bookings} booking"><span class="bar-value">${x.bookings}</span><div class="bar-fill" style="height:${Math.max(8,x.bookings/max*118)}px"></div><span class="bar-label">${x.day.slice(5)}</span></div>`).join(''):'<div class="chart-empty">No booking records yet</div>';$('venueAnalytics').innerHTML=a.venues.length?a.venues.map(x=>{const pct=x.spaces?Math.round(x.available_spaces/x.spaces*100):0;return `<div class="venue-row"><div class="venue-label"><span>${x.name}</span><span>${x.available_spaces}/${x.spaces} open</span></div><div class="venue-track"><div class="venue-fill" style="width:${pct}%"></div></div></div>`}).join(''):'<div class="chart-empty">No venue data</div>';const cond=Object.fromEntries((a.return_conditions||[]).map(x=>[x.condition,x.total]));const good=cond.Good||0,damage=(cond['Minor Damage']||0)+(cond['Severe Damage']||0),missing=cond.Missing||0,total=good+damage+missing;if(!total){$('returnAnalytics').innerHTML='<div class="chart-empty">No return records yet</div>'}else{$('returnAnalytics').innerHTML=`<div class="donut" style="background:conic-gradient(var(--green) 0 ${good/total*100}%,var(--amber) ${good/total*100}% ${(good+damage)/total*100}%,var(--red) ${(good+damage)/total*100}% 100%)"></div><div class="donut-legend"><div class="legend-row"><i class="legend-dot good"></i>Good <b>${good}</b></div><div class="legend-row"><i class="legend-dot damage"></i>Damage <b>${damage}</b></div><div class="legend-row"><i class="legend-dot missing"></i>Missing <b>${missing}</b></div><div class="legend-row">Overdue <b>${a.overdue||0}</b></div></div>`}}catch(e){$('bookingTrend').innerHTML='<div class="chart-empty">Analytics unavailable</div>'}}
function renderEquipmentCatalog(){
 const q=($('equipmentSearch')?.value||'').toLowerCase();
 const list=data.equipment.filter(x=>(x.name+' '+x.category+' '+x.specifications).toLowerCase().includes(q));
 const equipmentImages={'Arduino Uno Kit':'assets/equipment/arduino.jpg','Digital Multimeter':'assets/equipment/multimeter.jpg','Raspberry Pi 4 Kit':'assets/equipment/raspberry.jpg'};
 if($('equipmentCatalog'))$('equipmentCatalog').innerHTML=list.map(x=>`<div class="equipment-card"><img class="equipment-image" src="${equipmentImages[x.name]||'assets/equipment/arduino.jpg'}" alt="${x.name}" onerror="this.style.display='none'"><div class="equipment-card-body"><strong>${x.name}</strong><small>${x.category} · ${x.specifications}</small><div class="availability"><span>${x.available_quantity}/${x.total_quantity} available</span><span class="badge ${x.available_quantity?'green':'red'}">${x.available_quantity?'Available':'Unavailable'}</span></div></div></div>`).join('')||'<div class="empty">No matching equipment.</div>';
 const active=data.borrowings.filter(x=>['Borrowed','Pending','Approved'].includes(x.status)).length;
 const overdue=data.borrowings.filter(x=>x.status==='Overdue').length;
 const damaged=data.borrowings.filter(x=>['Minor Damage','Severe Damage','Missing'].includes(x.condition)).length;
 if($('borrowMetricAvailable'))$('borrowMetricAvailable').textContent=data.equipment.reduce((n,x)=>n+x.available_quantity,0);
 if($('borrowMetricActive'))$('borrowMetricActive').textContent=active;
 if($('borrowMetricOverdue'))$('borrowMetricOverdue').textContent=overdue;
 if($('borrowMetricDamaged'))$('borrowMetricDamaged').textContent=damaged;
}
function openQR(reference,kind){$('qrModal').classList.add('open');$('qrReference').value=reference;$('qrTitle').textContent=kind==='booking'?'Booking QR check-in / check-out':'Borrowing QR checkout / return';$('qrAction').innerHTML=kind==='booking'?'<option value="checkin">Check-in</option><option value="checkout">Check-out</option>':'<option value="checkout">Check-out</option><option value="return">Return equipment</option>';$('qrImage').src='https://api.qrserver.com/v1/create-qr-code/?size=180x180&data='+encodeURIComponent(reference);$('qrStatus').textContent='Reference ready. Scan physical QR or verify this reference.'}
function closeQR(){$('qrModal').classList.remove('open')}
async function lookupQR(){try{const r=await request('/api/qr/'+encodeURIComponent($('qrReference').value.trim()));$('qrStatus').textContent=`Verified ${r.kind}: ${r.reference} · ${r.status}`;$('qrImage').src='https://api.qrserver.com/v1/create-qr-code/?size=180x180&data='+encodeURIComponent(r.reference)}catch(e){$('qrStatus').textContent=e.message}}
async function submitQR(){try{const ref=$('qrReference').value.trim();if(!ref)throw Error('QR reference required');const action=$('qrAction').value;const payload={action,condition:$('qrCondition').value,return_notes:$('qrNotes').value||'Processed by staff'};const r=await request('/api/qr/'+encodeURIComponent(ref),{method:'POST',body:JSON.stringify(payload)});$('qrStatus').textContent=`${r.action} recorded`;await load();setTimeout(closeQR,600)}catch(e){$('qrStatus').textContent=e.message}}
async function addSpace(){try{await request('/api/spaces',{method:'POST',body:JSON.stringify({venue_id:Number($('spaceVenue').value),space_number:$('spaceNumber').value.trim(),space_type:$('spaceType').value})});$('spaceForm').style.display='none';toast('Space saved');await load()}catch(e){toast(e.message)}}

let scannerStream=null;let scannerTimer=null;
async function startScanner(){const video=$('scanVideo');if(!('BarcodeDetector' in window)){ $('qrStatus').textContent='Camera QR scan unsupported here. Enter reference manually.';return}try{scannerStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}});video.srcObject=scannerStream;video.classList.add('active');const detector=new BarcodeDetector({formats:['qr_code']});scannerTimer=setInterval(async()=>{try{const codes=await detector.detect(video);if(codes.length){$('qrReference').value=codes[0].rawValue;stopScanner();await lookupQR()}}catch(e){}},500)}catch(e){$('qrStatus').textContent='Camera permission denied. Enter reference manually.'}}
function stopScanner(){if(scannerTimer)clearInterval(scannerTimer);if(scannerStream)scannerStream.getTracks().forEach(t=>t.stop());$('scanVideo').classList.remove('active');scannerStream=null}
const oldCloseQR=closeQR;closeQR=function(){stopScanner();oldCloseQR()};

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
