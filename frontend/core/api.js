function esc(value){return String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;').replace(/'/g,'&#39;')}
// The equipment table follows the ERD (equipment_id/equipment_name/equipment_specifications)
// while the UI was written against short names. Keep both so nothing silently renders undefined.
function normalizeEquipmentRows(rows){return (rows||[]).map(x=>x&&typeof x==='object'?{...x,id:x.id??x.equipment_id,name:x.name??x.equipment_name,specifications:x.specifications??x.equipment_specifications}:x)}
function normalizeVenueRows(rows){return (rows||[]).map(x=>x&&typeof x==='object'?{...x,id:x.id??x.venue_id,name:x.name??x.venue_name,location:x.location??x.venue_location,status:x.status??x.venue_status}:x)}
function normalizeSpaceRows(rows){return (rows||[]).map(x=>x&&typeof x==='object'?{...x,id:x.id??x.space_id,status:x.status??x.space_status,space_number:(x.space_number||'').trim()||('Unnamed space #'+x.space_id)}:x)}
const $=id=>document.getElementById(id);let toastTimer;const toast=(message,type='info')=>{const host=$('toast');if(!host)return;// Stack messages instead of overwriting: a follow-up toast used to replace the previous one mid-read.
const card=document.createElement('div');card.className='toast-card';card.dataset.type=type;card.setAttribute('role','status');card.innerHTML='<span class="toast-msg"></span><button class="toast-close" type="button" aria-label="Dismiss">&times;</button><i class="toast-progress" aria-hidden="true"></i>';card.querySelector('.toast-msg').textContent=message;const drop=()=>{card.classList.add('leaving');setTimeout(()=>card.remove(),180)};card.querySelector('.toast-close').addEventListener('click',drop);host.appendChild(card);if(window.mfx)window.mfx.decorateToast(card,type);while(host.children.length>3)host.firstElementChild.remove();setTimeout(drop,3200)};
const notificationState={read:new Set(JSON.parse(localStorage.getItem('myfklab_notifications_read')||'[]'))};
async function loadServerNotifications(){try{const rows=await request('/api/notifications?limit=30');window.serverNotifications=Array.isArray(rows)?rows:[];updateNotificationCount();renderNotificationInbox()}catch(_){window.serverNotifications=[]}}
function notificationItems(){const items=[];(window.serverNotifications||[]).forEach(x=>items.push({id:`server-${x.id}`,title:x.title,detail:x.detail,time:x.created_at,view:x.target_view,isRead:Number(x.is_read)===1}));(window.liveNotifications||[]).forEach(x=>items.push({id:x.id,title:x.title,detail:x.detail,time:x.time,view:x.view}));(data.audit||[]).slice(0,8).forEach((x,i)=>items.push({id:`audit-${x.id||i}-${x.created_at||''}`,title:x.action||'Operational update',detail:[x.entity_type,x.entity_ref,x.details].filter(Boolean).join(' · '),time:x.created_at,view:currentUser?.views?.includes('audit')?'audit':'dashboard'}));(data.reservations||[]).filter(x=>['Pending','Approved','Confirmed','Rejected'].includes(x.status)).slice(0,5).forEach(x=>items.push({id:`reservation-${x.id}`,title:`Reservation ${x.status}`,detail:`${x.venue_name||'Lab space'} · ${x.booking_date||''}`,time:x.booking_date,view:'reservations'}));(data.borrowings||[]).filter(x=>['Pending','Approved','Overdue'].includes(x.status)).slice(0,5).forEach(x=>items.push({id:`borrowing-${x.id}`,title:`Borrowing ${x.status}`,detail:`${x.equipment_name||'Equipment'} · due ${x.expected_return||'not set'}`,time:x.expected_return,view:'borrowing'}));return items.slice(0,12)}
function updateNotificationCount(){const unread=notificationItems().filter(x=>!notificationState.read.has(x.id)&&!x.isRead).length;const badge=$('notificationCount');if(badge){badge.textContent=unread;badge.hidden=!unread}const trigger=$('notificationTrigger');if(trigger)trigger.setAttribute('aria-label',unread?`${unread} unread notifications`:'Open notifications')}
function renderNotificationInbox(){const node=$('notificationList');if(!node)return;const items=notificationItems();node.innerHTML=items.length?items.map(x=>`<button class="notification-item ${notificationState.read.has(x.id)?'is-read':'is-unread'}" type="button" onclick="openNotificationTarget('${esc(x.id)}','${esc(x.view)}')"><span class="notification-dot"></span><span><strong>${esc(x.title)}</strong><small>${esc(x.detail)}</small><time>${esc(x.time||'Recent')}</time></span></button>`).join(''):contextualEmptyState({title:'You are all caught up',detail:'New bookings, borrowing updates and audit activity will appear here.',actionLabel:'View dashboard',action:"closeNotificationInbox();show('dashboard')"});applyStagger(node)}
function openNotificationInbox(){renderNotificationInbox();const modal=$('notificationModal');if(modal){modal.classList.add('open');modal.setAttribute('aria-hidden','false')}}
function closeNotificationInbox(){const modal=$('notificationModal');if(modal){modal.classList.remove('open');modal.setAttribute('aria-hidden','true')}}
function openNotificationTarget(id,view){notificationState.read.add(id);if(String(id).startsWith('server-'))request('/api/notifications/'+String(id).slice(7),{method:'PATCH'}).catch(()=>{});localStorage.setItem('myfklab_notifications_read',JSON.stringify([...notificationState.read]));updateNotificationCount();closeNotificationInbox();show(view)}
function markNotificationsRead(){notificationItems().forEach(x=>notificationState.read.add(x.id));request('/api/notifications/read-all',{method:'POST'}).catch(()=>{});localStorage.setItem('myfklab_notifications_read',JSON.stringify([...notificationState.read]));updateNotificationCount();renderNotificationInbox()}
const __getInFlight=new Map();
async function request(url,opts={}){
  /* Two views can ask for the same list in the same tick (approval-queue and
     the module renderer both pull /api/slot_bookings). Sharing the promise
     for an identical GET in flight avoids the duplicate call. POST/PATCH
     keep their own semantics and are never coalesced. */
  const isGet=!opts.method||String(opts.method).toUpperCase()==='GET';
  const key=isGet?url+JSON.stringify(opts.headers||{}):null;
  if(isGet&&__getInFlight.has(key))return __getInFlight.get(key);
  const p=__requestInner(url,opts);
  if(isGet){__getInFlight.set(key,p);p.finally(()=>__getInFlight.delete(key)).catch(()=>{});}
  return p;
}
async function __requestInner(url,opts={}){const aliases={'/api/venues':'/api/module2/venues','/api/spaces':'/api/module2/spaces','/api/reservations':'/api/module2/bookings','/api/borrowings':'/api/module3/borrowings'};const mapped=Object.keys(aliases).find(k=>url===k||url.startsWith(k+'/'));const finalUrl=mapped?aliases[mapped]+url.slice(mapped.length):url;const headers={'Content-Type':'application/json'};const token=typeof currentUser!=='undefined'&&currentUser?.token||sessionStorage.getItem('myfklab_token');if(token)headers.Authorization='Bearer '+token;const r=await fetch(finalUrl,{...opts,headers:{...headers,...(opts.headers||{})}});let x={};try{x=await r.json()}catch(_){x={}}if(!r.ok)throw Error(x.error||(r.status>=500?'Server error (HTTP '+r.status+'). Try again in a moment.':'Request failed (HTTP '+r.status+')'));return x}
let __loadInFlight=null,__loadAt=0;
async function load(){
  /* load() is called from three places (bootstrap on session restore, auth
     after login, approval-queue after an action). A login triggered from the
     dashboard fires auth+approval-queue within the same tick, which used to
     run the whole 8-endpoint fan-out twice — ~26 duplicate API calls per
     session. Coalesce calls that land within 1.5s of each other. */
  if(__loadInFlight) return __loadInFlight;
  if(Date.now()-__loadAt<1500) return null;
  __loadAt=Date.now();
  __loadInFlight=(async()=>{try{return await __loadBody()}finally{__loadInFlight=null}})();
  return __loadInFlight;
}
async function __loadBody(){const authToken=typeof currentUser!=='undefined'&&currentUser?.token||sessionStorage.getItem('myfklab_token');if(!authToken)return;const rows=['venueRows','reservationRows','borrowRows','auditRows','module1Users','module4Penalties','module4Rules','module4Restrictions'];rows.forEach(id=>{const n=$(id);if(n&&n.offsetParent!==null)renderSkeletonRows(id,3)});try{[data.summary,data.venues,data.spaces,data.reservations,data.borrowings,data.equipment,data.audit]=await Promise.all([request('/api/summary'),request('/api/venues').then(normalizeVenueRows),request('/api/spaces').then(normalizeSpaceRows),request('/api/reservations'),request('/api/borrowings'),request('/api/equipment').then(normalizeEquipmentRows),request('/api/audit_logs')]);render();updateNotificationCount();loadServerNotifications();loadAnalytics()}catch(error){rows.forEach(id=>renderErrorState(id,'Database unavailable. Check connection and retry.'));toast(error.message,'error');throw error}}
