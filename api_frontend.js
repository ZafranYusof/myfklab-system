const $=id=>document.getElementById(id);const toast=m=>{const t=$('toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2400)};
const USERS={student:{password:'student123',label:'Student',views:['dashboard','reservations','borrowing']},faculty:{password:'faculty123',label:'Faculty Staff',views:['dashboard','reservations']},admin:{password:'admin123',label:'Lab Administrator',views:['dashboard','venues','reservations']},technician:{password:'tech123',label:'Lab Technical Staff',views:['dashboard','borrowing']}};
let currentUser=null;
function applyRole(user){
 currentUser=user;
 $('loggedRole').textContent=user.label;
 document.querySelectorAll('.nav button').forEach(b=>{const allowed=user.views.includes(b.dataset.view);b.style.display=allowed?'block':'none';});
 document.querySelectorAll('[data-stat]').forEach(x=>x.style.display='block');
 const roleUI={
  student:{title:'Student Workspace',subtitle:'View available labs, reserve a slot and track your hardware borrowing.',stats:['Venue availability','Open lab spaces','My reservations','My borrowings'],panels:['Available Lab Spaces','My Recent Activity']},
  faculty:{title:'Faculty Booking Desk',subtitle:'Check daily lab availability and submit bookings for teaching or faculty activities.',stats:['Active venues','Open lab spaces','Faculty bookings','Booking status'],panels:['Daily Lab Availability','Faculty Booking Activity']},
  admin:{title:'Lab Administrator Console',subtitle:'Manage venues, lab spaces and reservation operations across the faculty.',stats:['Active venues','Available spaces','Confirmed bookings','Utilization view'],panels:['Venue Availability','Reservation Operations']},
  technician:{title:'Technical Staff Desk',subtitle:'Process hardware borrowing, check-outs, returns and equipment condition records.',stats:['Equipment catalogue','Available items','Pending returns','Active borrowings'],panels:['Equipment Availability','Borrowing Activity']}
 }[user.key];
 $('pageTitle').textContent=roleUI.title;$('pageSubtitle').textContent=roleUI.subtitle;
 ['venueLabel','spaceLabel','reservationLabel','borrowLabel'].forEach((id,i)=>$(id).textContent=roleUI.stats[i]);
 document.querySelector('#dashboard .panel:first-child h3').textContent=roleUI.panels[0];
 document.querySelector('#dashboard .panel:last-child h3').textContent=roleUI.panels[1];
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
async function request(url,opts={}){const r=await fetch(url,{headers:{'Content-Type':'application/json'},...opts});const x=await r.json();if(!r.ok)throw Error(x.error||'Request failed');return x}
async function load(){[data.summary,data.venues,data.spaces,data.reservations,data.borrowings,data.equipment]=await Promise.all([request('/api/summary'),request('/api/venues'),request('/api/spaces'),request('/api/reservations'),request('/api/borrowings'),request('/api/equipment')]);render()}
function toggleForm(id){const e=$(id);e.style.display=e.style.display==='none'?'grid':'none'}
function show(view){document.querySelectorAll('.view').forEach(x=>x.classList.remove('active'));$(view).classList.add('active');document.querySelectorAll('.nav button').forEach(x=>x.classList.toggle('active',x.dataset.view===view));const titles={dashboard:[currentUser?.key==='student'?'Student Workspace':currentUser?.key==='faculty'?'Faculty Booking Desk':currentUser?.key==='admin'?'Lab Administrator Console':'Technical Staff Desk','Role-specific laboratory workspace.'],venues:['Venues & Spaces','Create, update and monitor laboratory venues and spaces.'],reservations:[currentUser?.key==='faculty'?'Faculty Lab Bookings':'Lab Slot Reservations','Book available slots, generate references and manage check-in/out.'],borrowing:['Borrowing & Return','Track requests, QR check-out, equipment condition and returns.']};$('pageTitle').textContent=titles[view][0];$('pageSubtitle').textContent=titles[view][1]}
document.querySelectorAll('.nav button').forEach(b=>b.onclick=()=>show(b.dataset.view));
function render(){ $('venueCount').textContent=data.summary.venues||0;$('spaceCount').textContent=data.summary.spaces||0;$('reservationCount').textContent=data.summary.reservations||0;$('borrowCount').textContent=data.summary.borrowings||0;
$('venueRows').innerHTML=data.venues.map(v=>`<tr><td><strong>${v.name}</strong></td><td>${v.type}</td><td>${v.location}</td><td>${v.capacity}</td><td><span class="badge ${v.status==='Available'?'green':'red'}">${v.status}</span></td><td><button class="btn alt" onclick="changeVenue(${v.id})">Toggle status</button></td></tr>`).join('');
$('reservationRows').innerHTML=data.reservations.map(x=>`<tr><td><strong>${x.reference}</strong><div class="meta">QR reference</div></td><td>${x.requester}</td><td>${x.venue_name} · ${x.space_number}</td><td>${x.booking_date}<br>${x.start_time} - ${x.end_time}</td><td>${x.purpose}</td><td><span class="badge ${x.status==='Confirmed'?'blue':'red'}">${x.status}</span></td><td>${reservationActions(x)}</td></tr>`).join('')||'<tr><td colspan="7" class="empty">No reservations yet.</td></tr>';
$('borrowRows').innerHTML=data.borrowings.map(x=>`<tr><td><strong>${x.reference}</strong><div class="meta">QR reference</div></td><td>${x.student}</td><td>${x.equipment_name}</td><td>${x.quantity}</td><td>${x.expected_return}</td><td><span class="badge ${x.status==='Returned'?'green':'amber'}">${x.status}</span></td><td>${x.status==='Borrowed'?`<button class="btn alt" onclick="returnBorrowing(${x.id})">Process return</button>`:'<span class="meta">Completed</span>'}</td></tr>`).join('');
$('availability').innerHTML=data.venues.map(v=>`<div class="item"><div><strong>${v.name}</strong><div class="meta">${v.location} · ${v.spaces} spaces</div></div><span class="badge ${v.status==='Available'?'green':'red'}">${v.status}</span></div>`).join('');
$('activity').innerHTML=[...data.reservations.slice(0,3).map(x=>`<div class="item"><div><strong>${x.reference} ${x.status.toLowerCase()}</strong><div class="meta">${x.requester} · ${x.venue_name}</div></div><span class="badge blue">Booking</span></div>`),...data.borrowings.slice(0,3).map(x=>`<div class="item"><div><strong>${x.reference} ${x.status.toLowerCase()}</strong><div class="meta">${x.student} · ${x.equipment_name}</div></div><span class="badge amber">Borrowing</span></div>`)].join('')||'<div class="empty">No activity yet.</div>';
$('reqSpace').innerHTML=data.spaces.map(s=>`<option value="${s.id}">${s.venue_name} · ${s.space_number}</option>`).join('');$('equipmentSelect').innerHTML=data.equipment.filter(x=>x.available_quantity>0).map(x=>`<option value="${x.id}">${x.name} (${x.available_quantity} available)</option>`).join('')}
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