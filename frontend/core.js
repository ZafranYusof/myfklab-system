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
