const USERS={student:{password:'student123',label:'Student',views:['dashboard','reservations','borrowing','profile']},faculty:{password:'faculty123',label:'Faculty Staff',views:['dashboard','reservations','profile']},admin:{password:'admin123',label:'Lab Administrator',views:['dashboard','venues','reservations','module1','module4','profile','audit']},technician:{password:'tech123',label:'Lab Technical Staff',views:['dashboard','borrowing','module1','module4','profile']}};
let currentUser=null;
function applyRole(user){
 currentUser=user;
   document.body.classList.add('authenticated');
   if($('appShell'))$('appShell').style.display='';
   if(typeof setTimeAwareContext==='function')setTimeAwareContext(user);
   if(typeof renderRoleContext==='function')renderRoleContext(user);
   if(user.token)sessionStorage.setItem('myfklab_token',user.token);
   $('loggedRole').textContent=user.label;
  if($('headerName'))$('headerName').textContent=user.full_name||user.label;
  if($('headerAvatar'))$('headerAvatar').textContent=(user.full_name||user.label||'U').slice(0,1).toUpperCase();
 document.querySelectorAll('.nav button').forEach(b=>{const allowed=user.views.includes(b.dataset.view);b.style.display=allowed?'block':'none';});if($('borrowReportButton'))$('borrowReportButton').style.display=user.key==='student'?'none':'';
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
 document.querySelector('#reservations .section-head .btn:not(.alt)').textContent=user.key==='admin'?'+ Manage booking':'+ New reservation';
 document.querySelector('#borrowing .section-head .btn').textContent=user.key==='technician'?'+ Record borrowing':'+ New request';
 $('loginScreen').style.display='none';
 if($('landingScreen'))$('landingScreen').style.display='none';
 sessionStorage.setItem('myfklab_role',user.key);
 show('dashboard');
 if(typeof load==='function')load().catch(()=>{});
}
function openLogin(){const landing=$('landingScreen'),login=$('loginScreen');if(landing)landing.style.display='none';if(login)login.style.display='grid';setTimeout(()=>$('loginUser')?.focus(),80)}
function signOut(){currentUser=null;document.body.classList.remove('authenticated');sessionStorage.removeItem('myfklab_role');sessionStorage.removeItem('myfklab_token');if($('landingScreen'))$('landingScreen').style.display='grid';if($('loginScreen'))$('loginScreen').style.display='none'}
function fillLogin(key){const user=USERS[key];$('loginRole').value=key;$('loginUser').value=key;$('loginPass').value=user.password;$('loginError').textContent=''}
document.querySelectorAll('[data-quick]').forEach(btn=>btn.onclick=()=>{fillLogin(btn.dataset.quick);$('loginForm').requestSubmit()});
$('loginRole').onchange=e=>fillLogin(e.target.value);
$('loginForm').addEventListener('submit',async e=>{e.preventDefault();const key=$('loginRole').value;const user=USERS[key];const submit=e.target.querySelector('.login-submit');$('loginError').textContent='';submit.classList.add('is-loading');submit.disabled=true;try{const login=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:$('loginUser').value.trim()==='student'?'student@myfklab.local':$('loginUser').value.trim()==='faculty'?'faculty@myfklab.local':$('loginUser').value.trim()==='admin'?'admin@myfklab.local':$('loginUser').value.trim()==='technician'?'technician@myfklab.local':$('loginUser').value.trim(),password:$('loginPass').value})});const result=await login.json();if(!login.ok)throw Error(result.error||'Login failed');const roleKey=Object.keys(USERS).find(k=>USERS[k].label===result.role)||key;applyRole({...USERS[roleKey],...result,key:roleKey,password:user.password});}catch(err){$('loginError').textContent=err.message}finally{submit.classList.remove('is-loading');submit.disabled=false}});
function authFlip(toRegister){const panel=document.querySelector('.login-form-panel');if(!panel)return;panel.classList.remove('auth-flip-in');void panel.offsetWidth;panel.classList.add('auth-flip-in','is-flipping');setTimeout(()=>{const login=$('authLoginPanel'),register=$('authRegisterPanel');login.querySelector('form').style.display=toRegister?'none':'block';login.querySelector('.auth-switch').style.display=toRegister?'none':'block';login.querySelector('.demo-accounts').style.display=toRegister?'none':'block';register.style.display=toRegister?'block':'none';},380);setTimeout(()=>{panel.classList.remove('is-flipping','auth-flip-in');},780)}
function showRegisterPanel(){authFlip(true)}
function showLoginPanel(){authFlip(false)}
$('registerForm').addEventListener('submit',async e=>{e.preventDefault();const err=$('registerError');if($('registerPassword').value!==$('registerConfirm').value){err.textContent='Passwords do not match.';return}try{const r=await fetch('/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({full_name:$('registerName').value,university_id:$('registerUniversityId').value,email:$('registerEmail').value,password:$('registerPassword').value})});const x=await r.json();if(!r.ok)throw Error(x.error||'Registration failed');err.textContent=x.message||'Registration submitted.';e.target.reset()}catch(x){err.textContent=x.message}});
fillLogin('student');
$('logoutBtn').onclick=signOut;
const savedRole=sessionStorage.getItem('myfklab_role');if(savedRole&&USERS[savedRole])applyRole({...USERS[savedRole],key:savedRole});
let data={venues:[],spaces:[],reservations:[],borrowings:[],equipment:[],summary:{}};
let landingWalkthroughTimer=null;let landingWalkthroughIndex=0;
function startLandingWalkthrough(){const steps=[...document.querySelectorAll('input[name="walkthrough"]')];if(steps.length<2||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;const advance=()=>{if(document.hidden)return;landingWalkthroughIndex=(steps.findIndex(x=>x.checked)+1)%steps.length;steps[landingWalkthroughIndex].checked=true;steps[landingWalkthroughIndex].dispatchEvent(new Event('change',{bubbles:true}))};const reset=()=>{clearInterval(landingWalkthroughTimer);landingWalkthroughTimer=setInterval(advance,8000)};document.querySelectorAll('.walkthrough-tab').forEach((tab,index)=>tab.addEventListener('click',()=>{landingWalkthroughIndex=index;reset()}));document.addEventListener('visibilitychange',()=>{if(document.hidden)clearInterval(landingWalkthroughTimer);else reset()});reset()}
startLandingWalkthrough();

/* Auth polish: role cards, password toggles and inline validation. */
(function initAuthPolish(){
 const roleSelect=$('loginRole');
 document.querySelectorAll('.role-card').forEach(card=>card.addEventListener('click',()=>{const key=card.dataset.role;if(roleSelect)roleSelect.value=key;fillLogin(key);document.querySelectorAll('.role-card').forEach(x=>{const active=x===card;x.classList.toggle('is-selected',active);x.setAttribute('aria-checked',String(active))})}));
 document.querySelectorAll('.password-toggle').forEach(btn=>btn.addEventListener('click',()=>{const input=$(btn.dataset.passwordTarget);if(!input)return;const visible=input.type==='text';input.type=visible?'password':'text';btn.textContent=visible?'Show':'Hide';btn.setAttribute('aria-label',visible?'Show password':'Hide password')}));
 function setFieldError(id,message){const input=$(id),error=$(id+'Error');if(!input)return;input.classList.toggle('has-error',!!message);if(error)error.textContent=message||''}
 function validateLogin(){let ok=true;const user=$('loginUser')?.value.trim()||'',pass=$('loginPass')?.value||'';if(!user){setFieldError('loginUser','Username is required.');ok=false}else setFieldError('loginUser','');if(!pass){setFieldError('loginPass','Password is required.');ok=false}else setFieldError('loginPass','');return ok}
 $('loginUser')?.addEventListener('blur',validateLogin);$('loginPass')?.addEventListener('blur',validateLogin);
 const originalLoginForm=$('loginForm');originalLoginForm?.addEventListener('submit',e=>{if(!validateLogin()){e.preventDefault();$('loginUser')?.focus()}} ,true);
 function syncPassword(){const p=$('registerPassword')?.value||'',h=$('passwordHint');if(h){h.textContent=p.length>=8?'Password strength: '+(p.length>=12?'strong':'acceptable'):'Minimum 8 characters';h.className='password-hint '+(p.length>=8?'is-valid':'')}const c=$('registerConfirm')?.value||'';setFieldError('registerConfirm',c&&p!==c?'Passwords do not match.':'')}
 $('registerPassword')?.addEventListener('input',syncPassword);$('registerConfirm')?.addEventListener('input',syncPassword);$('registerName')?.addEventListener('blur',()=>setFieldError('registerName',$('registerName').value.trim()?'':'Full name is required.'));$('registerEmail')?.addEventListener('blur',()=>setFieldError('registerEmail',$('registerEmail').validity.valid?'':'Enter a valid email.'));
 const originalRegister=$('registerForm');originalRegister?.addEventListener('submit',e=>{syncPassword();const name=$('registerName')?.value.trim(),email=$('registerEmail');if(!name||!email?.validity.valid||$('registerPassword').value.length<8||$('registerPassword').value!==$('registerConfirm').value)e.preventDefault()},true);
 window.authPolishReady=true;
})();

/* Landing scroll motion: reveal sections once and focus interactive model. */
(function initLandingScrollMotion(){
 const landing=document.getElementById('landingScreen'); if(!landing)return;
 const nav=document.querySelector('.landing-nav'); window.addEventListener('scroll',()=>nav?.classList.toggle('is-scrolled',scrollY>24),{passive:true});
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const targets=[document.querySelector('.landing-asset-panel'),document.querySelector('.landing-walkthrough'),document.querySelector('.landing-features'),...document.querySelectorAll('.feature-grid article')].filter(Boolean);
 targets.forEach(x=>x.classList.add('scroll-reveal'));
 const progress=document.createElement('div');progress.className='landing-scroll-progress';landing.appendChild(progress);
 const update=()=>{const max=document.documentElement.scrollHeight-innerHeight;progress.style.height=(max>0?Math.min(100,scrollY/max*100):0)+'%'};
 const syncModel=()=>{const panel=document.querySelector('.landing-asset-panel'),view=document.querySelector('.landing-model-view');if(panel&&view){const r=panel.getBoundingClientRect();view.classList.toggle('model-active',r.top<innerHeight*.82&&r.bottom>innerHeight*.18)}};window.addEventListener('scroll',()=>{update();syncModel()},{passive:true});update();syncModel();
 if(reduced){targets.forEach(x=>x.classList.add('is-visible'));return}
 const io=new IntersectionObserver(entries=>entries.forEach(entry=>{if(entry.isIntersecting){entry.target.classList.add('is-visible');if(entry.target.classList.contains('landing-asset-panel'))document.querySelector('.landing-model-view')?.classList.add('model-active')}}),{threshold:.16,rootMargin:'0px 0px -8% 0px'});
 targets.forEach(x=>io.observe(x));
})();

function switchLandingRole(role){const copy={student:{desc:'Find a space, submit a request and keep your equipment return visible.',cta:'Student'},faculty:{desc:'Plan teaching sessions with clear availability, timing and booking status.',cta:'Faculty'},admin:{desc:'Review approvals, conflicts and laboratory operations from one console.',cta:'Admin'},technician:{desc:'Process check-outs, returns and equipment condition records without loose ends.',cta:'Technician'}}[role]||{};const d=document.getElementById('roleDescription'),c=document.getElementById('roleCta');if(d)d.textContent=copy.desc;if(c)c.textContent=copy.cta;document.querySelectorAll('.role-switch').forEach(x=>x.classList.toggle('active',x.dataset.roleView===role));}
