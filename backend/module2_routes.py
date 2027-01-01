"""Actual Module 2 route handlers."""
import datetime, uuid
from urllib.parse import parse_qs, urlsplit
from backend.auth import bearer, verify_token
from backend.module4_routes import restricted

ACTIVE_STATUSES=('Pending','Approved','Confirmed','Checked-in')
SLOTS=(('08:00','10:00'),('10:00','12:00'),('12:00','14:00'),('14:00','16:00'),('16:00','18:00'),('18:00','20:00'))
STAFF_ROLES=('Lab Administrator','Lab Technical Staff')

def as_date(value):
    try: return datetime.date.fromisoformat(str(value))
    except (TypeError,ValueError): return None

def recurrence_dates(first, rule, last):
    if rule == 'none': return [first]
    if not last or last < first: return None
    step=datetime.timedelta(days=1 if rule=='daily' else 7); out=[]; cur=first
    while cur <= last:
        out.append(cur)
        if len(out) > 370: return None
        cur += step
    return out

def booking_clash(c, space_id, day, start, end):
    return c.execute("SELECT booking_id,reference FROM slot_bookings WHERE space_id=? AND booking_date=? AND booking_status IN ('Pending','Approved','Confirmed','Checked-in') AND NOT(end_time<=? OR start_time>=?) LIMIT 1",(space_id,day,start,end)).fetchone()

def blackout_clash(c, space_id, day, start, end):
    return c.execute("SELECT m.id,m.reason FROM maintenance_blackouts m JOIN lab_spaces s ON s.space_id=? WHERE COALESCE(m.active,1)=1 AND m.start_date<=? AND m.end_date>=? AND (m.space_id=? OR (m.space_id IS NULL AND (m.venue_id IS NULL OR m.venue_id=s.venue_id))) AND (m.start_time IS NULL OR m.end_time IS NULL OR NOT(m.end_time<=? OR m.start_time>=?)) LIMIT 1",(space_id,day,day,space_id,start,end)).fetchone()

def availability(c, query):
    space=query.get('space_id',[None])[0]; day=query.get('booking_date',[None])[0]
    start=as_date(day or query.get('start_date',[None])[0] or datetime.date.today().isoformat())
    end=as_date(day or query.get('end_date',[None])[0] or start.isoformat()) if start else None
    if not start or not end or end < start: return None
    sf=' WHERE s.space_id=?' if space else ''; sa=(space,) if space else ()
    spaces=[dict(x) for x in c.execute('SELECT s.*,v.venue_name venue_name FROM lab_spaces s JOIN lab_venues v ON v.venue_id=s.venue_id'+sf+' ORDER BY v.venue_name,s.space_number',sa).fetchall()]
    bf=' AND r.space_id=?' if space else ''; ba=(start.isoformat(),end.isoformat())+((space,) if space else ())
    bookings=[dict(x) for x in c.execute('SELECT r.*,v.venue_name venue_name,s.space_number FROM slot_bookings r JOIN lab_spaces s ON s.space_id=r.space_id JOIN lab_venues v ON v.venue_id=s.venue_id WHERE r.booking_date BETWEEN ? AND ?'+bf+' ORDER BY r.booking_date,r.start_time,r.booking_id',ba).fetchall()]
    mf=' AND (m.space_id=? OR m.space_id IS NULL)' if space else ''; ma=(end.isoformat(),start.isoformat())+((space,) if space else ())
    blackouts=[dict(x) for x in c.execute('SELECT m.*,s.space_number,v.venue_name venue_name FROM maintenance_blackouts m LEFT JOIN lab_spaces s ON s.space_id=m.space_id LEFT JOIN lab_venues v ON v.venue_id=COALESCE(s.venue_id,m.venue_id) WHERE COALESCE(m.active,1)=1 AND m.start_date<=? AND m.end_date>=?'+mf+' ORDER BY m.start_date,m.start_time,m.id',ma).fetchall()]
    slots=[]
    for st,et in SLOTS:
        booked=any(x.get('booking_status', x.get('status')) in ACTIVE_STATUSES and x['start_time']<et and x['end_time']>st for x in bookings)
        blocked=any(not x['start_time'] or not x['end_time'] or not(x['end_time']<=st or x['start_time']>=et) for x in blackouts)
        slots.append({'start_time':st,'end_time':et,'status':'unavailable' if booked or blocked else 'available','reason':'maintenance blackout' if blocked else 'existing booking' if booked else None})
    return {'spaces':spaces,'slots':slots,'bookings':bookings,'blackouts':blackouts,'status':'available' if any(x['status']=='available' for x in slots) else 'unavailable','space_id':int(space) if str(space or '').isdigit() else space,'booking_date':day,'start_date':start.isoformat(),'end_date':end.isoformat()}

def actor_role(h):
    token=verify_token(bearer(h.headers)); return token.get('role') if token else ''
def actor_uid(h):
    token=verify_token(bearer(h.headers)); return str(token.get('uid')) if token else ''
def staff_actor(h):
    return actor_role(h) in STAFF_ROLES
def realtime_broadcast(c, kind, entity_id):
    """Typed realtime broadcast hook; server.py wires the real broadcasters (safe no-op until then)."""
    pass
MODULE = "Module 2: Manage Lab Venue and Slot Reservation"

def handle(h, method, path, c, deps):
    json_body, send, one, get_or_create_student, audit = deps
    parsed=urlsplit(path); path=parsed.path; query=parse_qs(parsed.query)
    path = path.replace('/api/module2/venues','/api/lab_venues',1).replace('/api/module2/spaces','/api/lab_spaces',1).replace('/api/module2/bookings','/api/slot_bookings',1).replace('/api/module2/analytics','/api/analytics',1).replace('/api/module2/availability','/api/slot_bookings/availability',1)
    path = path.replace('/api/venues','/api/lab_venues',1).replace('/api/spaces','/api/lab_spaces',1).replace('/api/reservations','/api/slot_bookings',1)
    if method=='GET' and path=='/api/audit_logs':
        send(h,200,[dict(x) for x in c.execute('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200').fetchall()]); return True
    if method=='GET' and path=='/api/lab_venues':
        send(h,200,[dict(x) for x in c.execute('SELECT v.*,COUNT(s.space_id) lab_spaces FROM lab_venues v LEFT JOIN lab_spaces s ON s.venue_id=v.venue_id AND s.space_status != "Closed" GROUP BY v.venue_id ORDER BY v.venue_id').fetchall()]); return True
    if method=='POST' and path=='/api/lab_venues':
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        b=json_body(h); cur=c.execute('INSERT INTO lab_venues(venue_name,venue_type,venue_location,venue_capacity,venue_description) VALUES (?,?,?,?,?)',(b['name'],b.get('type','General Lab'),b.get('location','To be assigned'),int(b['capacity']),b.get('description',''))); vid=cur.lastrowid; c.execute('INSERT INTO lab_spaces(venue_id,space_number) VALUES (?,?)',(vid,'L-01')); audit(c,h,'Create venue','Venue',vid,b['name']); c.commit(); send(h,201,one('SELECT * FROM lab_venues WHERE venue_id=?',(vid,))); return True
    if method=='PATCH' and path.startswith('/api/lab_venues/'):
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        vid=int(path.rsplit('/',1)[-1]); b=json_body(h)
        fields={k:b[k] for k in ('venue_name','venue_type','venue_location','venue_capacity','venue_status','venue_description') if k in b}
        if fields:
            c.execute('UPDATE lab_venues SET '+','.join(k+'=?' for k in fields)+' WHERE venue_id=?',(*fields.values(),vid)); audit(c,h,'Update venue','Venue',vid); c.commit(); send(h,200,one('SELECT * FROM lab_venues WHERE venue_id=?',(vid,))); return True
        c.execute("UPDATE lab_venues SET venue_status=CASE venue_status WHEN 'Available' THEN 'Closed' ELSE 'Available' END WHERE venue_id=?",(vid,)); audit(c,h,'Toggle venue status','Venue',vid); c.commit(); send(h,200,{'ok':True}); return True
    if method=='DELETE' and path.startswith('/api/lab_venues/'):
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        vid=int(path.rsplit('/',1)[-1])
        if c.execute('SELECT booking_id FROM slot_bookings WHERE space_id IN (SELECT space_id FROM lab_spaces WHERE venue_id=?) LIMIT 1',(vid,)).fetchone(): send(h,409,{'error':'Venue has booked lab spaces. Cancel or move those bookings first.'}); return True
        c.execute('DELETE FROM lab_spaces WHERE venue_id=?',(vid,)); c.execute('DELETE FROM lab_venues WHERE venue_id=?',(vid,)); audit(c,h,'Delete venue','Venue',vid); c.commit(); send(h,200,{'ok':True}); return True
    if method=='GET' and path=='/api/lab_spaces':
        send(h,200,[dict(x) for x in c.execute('SELECT s.*,v.venue_name venue_name FROM lab_spaces s JOIN lab_venues v ON v.venue_id=s.venue_id WHERE s.space_status != "Closed" ORDER BY v.venue_name,s.space_number').fetchall()]); return True
    if method=='POST' and path=='/api/lab_spaces':
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        b=json_body(h); cur=c.execute('INSERT INTO lab_spaces(venue_id,space_number,space_type) VALUES (?,?,?)',(int(b['venue_id']),b['space_number'],b.get('space_type','Standard'))); sid=cur.lastrowid; audit(c,h,'Create lab space','Lab space',sid,b['space_number']); c.commit(); send(h,201,{'ok':True,'id':sid}); return True
    if method=='PATCH' and path.startswith('/api/lab_spaces/'):
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        sid=int(path.rsplit('/',1)[-1]); b=json_body(h); c.execute('UPDATE lab_spaces SET space_status=? WHERE space_id=?',(b.get('status','Available'),sid)); audit(c,h,'Update lab space status','Lab space',sid,b.get('status','Available')); c.commit(); send(h,200,{'ok':True}); return True
    if method=='DELETE' and path.startswith('/api/lab_spaces/'):
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        sid=int(path.rsplit('/',1)[-1])
        if c.execute('SELECT booking_id FROM slot_bookings WHERE space_id=? LIMIT 1',(sid,)).fetchone(): send(h,409,{'error':'Space has bookings. Cancel them first.'}); return True
        c.execute('DELETE FROM lab_spaces WHERE space_id=?',(sid,)); audit(c,h,'Delete lab space','Lab space',sid); c.commit(); send(h,200,{'ok':True}); return True
    if method=='DELETE' and path.startswith('/api/maintenance_blackouts/'):
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        bid=int(path.rsplit('/',1)[-1])
        c.execute('DELETE FROM maintenance_blackouts WHERE id=?',(bid,)); audit(c,h,'Delete maintenance blackout','Maintenance blackout',bid); c.commit(); send(h,200,{'ok':True}); return True
    if method=='GET' and path in ('/api/slot_bookings/availability','/api/availability'):
        result=availability(c,query)
        send(h,200,result) if result else send(h,400,{'error':'Valid booking_date or start_date/end_date required.'})
        return True
    if method=='GET' and path=='/api/maintenance_blackouts':
        send(h,200,[dict(x) for x in c.execute('SELECT m.*,s.space_number,v.venue_name venue_name FROM maintenance_blackouts m LEFT JOIN lab_spaces s ON s.space_id=m.space_id LEFT JOIN lab_venues v ON v.venue_id=COALESCE(s.venue_id,m.venue_id) ORDER BY m.start_date,m.start_time,m.id DESC').fetchall()]); return True
    if method=='POST' and path=='/api/maintenance_blackouts':
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        b=json_body(h); start=b.get('start_date') or b.get('booking_date'); end=b.get('end_date') or start
        if not as_date(start) or not as_date(end) or start>end: send(h,400,{'error':'Valid blackout date range required.'}); return True
        if not b.get('space_id') and not b.get('venue_id'): send(h,400,{'error':'space_id or venue_id required.'}); return True
        if b.get('start_time') and not b.get('end_time'): send(h,400,{'error':'end_time required with start_time.'}); return True
        cur=c.execute('INSERT INTO maintenance_blackouts(space_id,venue_id,start_date,end_date,start_time,end_time,reason,created_by,active) VALUES (?,?,?,?,?,?,?,?,1)',(b.get('space_id'),b.get('venue_id'),start,end,b.get('start_time'),b.get('end_time'),b.get('reason','Maintenance'),actor_uid(h))); bid=cur.lastrowid; audit(c,h,'Create maintenance blackout','Maintenance blackout',bid,b.get('reason','Maintenance')); c.commit(); send(h,201,one('SELECT * FROM maintenance_blackouts WHERE id=?',(bid,))); return True
    if method=='PATCH' and path.startswith('/api/maintenance_blackouts/'):
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        bid=int(path.rsplit('/',1)[-1]); b=json_body(h); row=c.execute('SELECT * FROM maintenance_blackouts WHERE id=?',(bid,)).fetchone()
        if not row: send(h,404,{'error':'Maintenance blackout not found.'}); return True
        fields={k:b[k] for k in ('active','reason','start_date','end_date','start_time','end_time','space_id','venue_id') if k in b}; merged=dict(row); merged.update(fields)
        if not fields: send(h,400,{'error':'No blackout fields supplied.'}); return True
        if not as_date(merged.get('start_date')) or not as_date(merged.get('end_date')) or merged['start_date']>merged['end_date']: send(h,400,{'error':'Valid blackout date range required.'}); return True
        c.execute('UPDATE maintenance_blackouts SET '+','.join(k+'=?' for k in fields)+' WHERE id=?',[merged[k] for k in fields]+[bid]); audit(c,h,'Update maintenance blackout','Maintenance blackout',bid); c.commit(); send(h,200,one('SELECT * FROM maintenance_blackouts WHERE id=?',(bid,))); return True
    if method=='GET' and path=='/api/slot_bookings':
        sql='SELECT r.*,v.venue_name venue_name,s.space_number FROM slot_bookings r JOIN lab_spaces s ON s.space_id=r.space_id JOIN lab_venues v ON v.venue_id=s.venue_id'; args=()
        if actor_role(h) not in ('Lab Administrator','Lab Technical Staff'): sql+=' WHERE r.user_id=?'; args=(actor_uid(h),)
        sql+=' ORDER BY r.booking_id DESC'; send(h,200,[dict(x) for x in c.execute(sql,args).fetchall()]); return True
    if method=='POST' and path=='/api/slot_bookings':
        b=json_body(h); first=as_date(b.get('booking_date')); rule=str(b.get('recurrence_rule') or b.get('recurrence') or 'none').lower(); slot=(b.get('start_time'),b.get('end_time'))
        if slot not in SLOTS: send(h,400,{'error':'Invalid reservation time slot.'}); return True
        if not first or first < datetime.date.today(): send(h,400,{'error':'Booking date cannot be in the past.'}); return True
        if rule not in ('none','daily','weekly'): send(h,400,{'error':'recurrence_rule must be none, daily, or weekly.'}); return True
        last=as_date(b.get('recurrence_end_date')) if rule!='none' else None; dates=recurrence_dates(first,rule,last)
        if dates is None: send(h,400,{'error':'Valid recurrence_end_date required; recurrence limited to 370 occurrences.'}); return True
        if not c.execute('SELECT space_id FROM lab_spaces WHERE space_id=? AND space_status != "Closed"',(b.get('space_id'),)).fetchone(): send(h,404,{'error':'Lab space not found or closed.'}); return True
        for d in dates:
            day=d.isoformat(); clash=booking_clash(c,b['space_id'],day,b['start_time'],b['end_time'])
            if clash: send(h,409,{'error':'This slot overlaps an existing confirmed reservation.','date':day,'conflict_reference':clash['reference']}); return True
            block=blackout_clash(c,b['space_id'],day,b['start_time'],b['end_time'])
            if block: send(h,409,{'error':'This slot overlaps a maintenance blackout.','date':day,'blackout_id':block['id'],'reason':block['reason']}); return True
        sid=get_or_create_student(c,b['requester']); user=c.execute('SELECT user_id FROM users WHERE full_name=? OR email=? LIMIT 1',(b['requester'],b['requester'])).fetchone()
        if user and restricted(c,user['user_id'],'reservation'): send(h,403,{'error':'User is restricted from lab reservations.'}); return True
        actor=actor_uid(h); owner=user['user_id'] if user else (int(actor) if actor.isdigit() else sid)
        group='RC-'+uuid.uuid4().hex[:10].upper() if rule!='none' else None; refs=[]
        for i,d in enumerate(dates):
            ref='BK-'+uuid.uuid4().hex[:4].upper(); refs.append(ref)
            c.execute('INSERT INTO slot_bookings(reference,user_id,requester,space_id,booking_date,start_time,end_time,purpose,recurrence_group_id,recurrence_index,recurrence_rule,recurrence_end_date) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',(ref,owner,b['requester'],b['space_id'],d.isoformat(),b['start_time'],b['end_time'],b['purpose'],group,i,rule,last.isoformat() if last else None))
        audit(c,h,'Create reservation','Booking',refs[0],b['purpose']); c.commit(); result={'reference':refs[0]}
        if rule!='none': result.update({'recurrence_group_id':group,'occurrence_count':len(refs),'references':refs})
        send(h,201,result); return True
    if method=='PATCH' and path.startswith('/api/slot_bookings/'):
        rid=int(path.rsplit('/',1)[-1]); action=json_body(h).get('action','cancel')
        row=c.execute('SELECT booking_status FROM slot_bookings WHERE booking_id=?',(rid,)).fetchone()
        if not row: send(h,404,{'error':'Reservation not found'}); return True
        current=row['status']
        action_actor=actor_role(h)
        if action in ('approve','reject') and action_actor != 'Lab Administrator':
            send(h,403,{'error':'Only Lab Administrator can approve or reject reservations.'}); return True
        allowed={'approve':['Pending'],'reject':['Pending'],'checkin':['Approved','Confirmed'],'checkout':['Checked-in'],'cancel':['Pending','Approved','Confirmed']}
        if action not in allowed or current not in allowed[action]:
            send(h,409,{'error':f'Cannot {action} reservation while status is {current}.'}); return True
        if action=='approve': c.execute("UPDATE slot_bookings SET booking_status='Approved' WHERE booking_id=?",(rid,))
        elif action=='reject': c.execute("UPDATE slot_bookings SET booking_status='Rejected' WHERE booking_id=?",(rid,))
        elif action=='checkin': c.execute("UPDATE slot_bookings SET checkedin_at=CURRENT_TIMESTAMP,booking_status='Checked-in' WHERE booking_id=?",(rid,)); c.execute("UPDATE lab_spaces SET space_status='Occupied' WHERE space_id=(SELECT space_id FROM slot_bookings WHERE space_id=?)",(rid,))
        elif action=='checkout': c.execute("UPDATE slot_bookings SET checkout_at=CURRENT_TIMESTAMP,booking_status='Completed' WHERE booking_id=?",(rid,)); c.execute("UPDATE lab_spaces SET space_status='Available' WHERE space_id=(SELECT space_id FROM slot_bookings WHERE space_id=?)",(rid,))
        else: c.execute("UPDATE slot_bookings SET booking_status='Cancelled' WHERE booking_id=?",(rid,))
        audit(c,h,action.title()+' reservation','Booking',rid,current+' -> '+action); c.commit(); realtime_broadcast(c,'booking',rid); send(h,200,{'ok':True,'status':c.execute('SELECT booking_status FROM slot_bookings WHERE booking_id=?',(rid,)).fetchone()['status']}); return True
    if method=='DELETE' and path.startswith('/api/slot_bookings/'):
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        rid=int(path.rsplit('/',1)[-1])
        row=c.execute('SELECT booking_status FROM slot_bookings WHERE booking_id=?',(rid,)).fetchone()
        if not row: send(h,404,{'error':'Reservation not found.'}); return True
        if row['booking_status'] not in ('Pending','Approved','Confirmed'): send(h,409,{'error':'Cannot delete reservation in status '+row['booking_status']+'.'}); return True
        c.execute('DELETE FROM slot_bookings WHERE booking_id=?',(rid,)); audit(c,h,'Delete reservation','Booking',rid); c.commit(); realtime_broadcast(c,'booking',rid); send(h,200,{'ok':True}); return True
    if method=='GET' and (path=='/api/analytics' or path.startswith('/api/analytics/')):
        raw=path.rsplit('/',1)[-1] if path.startswith('/api/analytics/') else 'all'
        days=int(raw) if raw.isdigit() and int(raw) in (7,30,90) else None
        # A lower bound alone let future-dated seed rows (2099-xx-xx) into the
        # "last 30 days" window, so the trend chart showed dates years ahead.
        date_filter=f" AND booking_date >= date('now','-{days} day') AND booking_date <= date('now')" if days else ''
        return_filter=f" WHERE returned_at >= datetime('now','-{days} day')" if days else ''
        venues=[dict(x) for x in c.execute("SELECT v.venue_name,COUNT(s.space_id) spaces,COALESCE(SUM(CASE WHEN s.space_status='Available' THEN 1 ELSE 0 END),0) available_spaces,COALESCE(SUM(CASE WHEN s.space_status='Occupied' THEN 1 ELSE 0 END),0) occupied_spaces FROM lab_venues v LEFT JOIN lab_spaces s ON s.venue_id=v.venue_id GROUP BY v.venue_id ORDER BY v.venue_name").fetchall()]
        monthly=[dict(x) for x in c.execute(f"SELECT booking_date day,COUNT(*) bookings FROM slot_bookings WHERE booking_status!='Cancelled'{date_filter} GROUP BY booking_date ORDER BY booking_date DESC LIMIT 31").fetchall()]
        conditions=[dict(x) for x in c.execute(f"SELECT equipment_condition,COUNT(*) total FROM equipment_returns{return_filter} GROUP BY equipment_condition").fetchall()]
        # Real approval turnaround: hours from request to approval, averaged over
        # Approved/Checked-in/Completed bookings. Was hardcoded to 0.
        appr_row=c.execute("""SELECT AVG((julianday(COALESCE(checkedin_at,checkout_at,created_at))-julianday(created_at))*24.0) hrs, COUNT(*) n
            FROM slot_bookings WHERE booking_status IN ('Approved','Checked-in','Completed') AND created_at IS NOT NULL""").fetchone()
        approval=(appr_row['hrs']/24.0) if appr_row and appr_row['hrs'] is not None else None
        equipment=[dict(x) for x in c.execute("SELECT equipment_name,total_quantity,available_quantity,lifecycle_state FROM equipment WHERE deleted_at IS NULL ORDER BY equipment_name").fetchall()]
        peak=[dict(x) for x in c.execute("SELECT start_time,COUNT(*) bookings FROM slot_bookings WHERE booking_status!='Cancelled' GROUP BY start_time ORDER BY bookings DESC").fetchall()]
        send(h,200,{'range_days':days,'venues':venues,'booking_trend':monthly,'return_conditions':conditions,'overdue':c.execute("SELECT COUNT(*) FROM borrowing_requests WHERE request_status='Overdue'").fetchone()[0],'approval_time_days':(round(float(approval),2) if approval is not None else None),'equipment_utilization':equipment,'peak_hours':peak}); return True
    return False
ALIASES={'/api/module2/venues':'/api/lab_venues','/api/module2/spaces':'/api/lab_spaces','/api/module2/bookings':'/api/slot_bookings','/api/module2/analytics':'/api/analytics','/api/module2/availability':'/api/slot_bookings/availability','/api/availability':'/api/slot_bookings/availability'}
ENDPOINTS={"venues":"/api/module2/venues","spaces":"/api/module2/spaces","bookings":"/api/module2/bookings","analytics":"/api/module2/analytics","availability":"/api/slot_bookings/availability","maintenance_blackouts":"/api/maintenance_blackouts"}
