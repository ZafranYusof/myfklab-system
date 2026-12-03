"""Actual Module 2 route handlers."""
import uuid
from backend.auth import bearer, verify_token
from backend.module4_routes import restricted

def actor_role(h):
    token=verify_token(bearer(h.headers)); return token.get('role') if token else (h.headers.get('X-Actor') or '')
def actor_uid(h):
    token=verify_token(bearer(h.headers)); return str(token.get('uid')) if token else h.headers.get('X-User-ID')
def staff_actor(h):
    return actor_role(h) in ('Lab Administrator','Lab Technical Staff')
def realtime_broadcast(c, kind, entity_id):
    """Typed realtime broadcast hook; server.py wires the real broadcasters (safe no-op until then)."""
    pass
MODULE = "Module 2: Manage Lab Venue and Slot Reservation"

def handle(h, method, path, c, deps):
    json_body, send, one, get_or_create_student, audit = deps
    path = path.replace('/api/module2/venues','/api/lab_venues',1).replace('/api/module2/spaces','/api/lab_spaces',1).replace('/api/module2/bookings','/api/slot_bookings',1).replace('/api/module2/analytics','/api/analytics',1)
    path = path.replace('/api/venues','/api/lab_venues',1).replace('/api/spaces','/api/lab_spaces',1).replace('/api/reservations','/api/slot_bookings',1)
    if method=='GET' and path=='/api/audit_logs':
        send(h,200,[dict(x) for x in c.execute('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200').fetchall()]); return True
    if method=='GET' and path=='/api/lab_venues':
        send(h,200,[dict(x) for x in c.execute('SELECT v.*,COUNT(s.id) lab_spaces FROM lab_venues v LEFT JOIN lab_spaces s ON s.venue_id=v.id AND s.status != "Closed" GROUP BY v.id ORDER BY v.id').fetchall()]); return True
    if method=='POST' and path=='/api/lab_venues':
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        b=json_body(h); c.execute('INSERT INTO lab_venues(name,type,location,capacity) VALUES (?,?,?,?)',(b['name'],b.get('type','General Lab'),b.get('location','To be assigned'),int(b['capacity']))); vid=c.lastrowid; c.execute('INSERT INTO lab_spaces(venue_id,space_number) VALUES (?,?)',(vid,'L-01')); audit(c,h,'Create venue','Venue',vid,b['name']); c.commit(); send(h,201,one('SELECT * FROM lab_venues WHERE id=?',(vid,))); return True
    if method=='PATCH' and path.startswith('/api/lab_venues/'):
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        vid=int(path.rsplit('/',1)[-1]); c.execute("UPDATE lab_venues SET status=CASE status WHEN 'Available' THEN 'Closed' ELSE 'Available' END WHERE id=?",(vid,)); audit(c,h,'Toggle venue status','Venue',vid); c.commit(); send(h,200,{'ok':True}); return True
    if method=='GET' and path=='/api/lab_spaces':
        send(h,200,[dict(x) for x in c.execute('SELECT s.*,v.name venue_name FROM lab_spaces s JOIN lab_venues v ON v.id=s.venue_id WHERE s.status != "Closed" ORDER BY v.name,s.space_number').fetchall()]); return True
    if method=='POST' and path=='/api/lab_spaces':
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        b=json_body(h); c.execute('INSERT INTO lab_spaces(venue_id,space_number,space_type) VALUES (?,?,?)',(int(b['venue_id']),b['space_number'],b.get('space_type','Standard'))); sid=c.lastrowid; audit(c,h,'Create lab space','Lab space',sid,b['space_number']); c.commit(); send(h,201,{'ok':True}); return True
    if method=='PATCH' and path.startswith('/api/lab_spaces/'):
        if not staff_actor(h): send(h,403,{'error':'Staff access required.'}); return True
        sid=int(path.rsplit('/',1)[-1]); b=json_body(h); c.execute('UPDATE lab_spaces SET status=? WHERE id=?',(b.get('status','Available'),sid)); audit(c,h,'Update lab space status','Lab space',sid,b.get('status','Available')); c.commit(); send(h,200,{'ok':True}); return True
    if method=='GET' and path=='/api/slot_bookings':
        sql='SELECT r.*,v.name venue_name,s.space_number FROM slot_bookings r JOIN lab_spaces s ON s.id=r.space_id JOIN lab_venues v ON v.id=s.venue_id'; args=()
        if actor_role(h) not in ('Lab Administrator','Lab Technical Staff'): sql+=' WHERE r.student_id=?'; args=(actor_uid(h),)
        sql+=' ORDER BY r.id DESC'; send(h,200,[dict(x) for x in c.execute(sql,args).fetchall()]); return True
    if method=='POST' and path=='/api/slot_bookings':
        b=json_body(h); allowed_slots={('08:00','10:00'),('10:00','12:00'),('12:00','14:00'),('14:00','16:00'),('16:00','18:00'),('18:00','20:00')}; slot=(b.get('start_time'),b.get('end_time'))
        if slot not in allowed_slots: send(h,400,{'error':'Invalid reservation time slot.'}); return True
        if not b.get('booking_date') or b['booking_date'] < __import__('datetime').date.today().isoformat(): send(h,400,{'error':'Booking date cannot be in the past.'}); return True
        if not c.execute('SELECT id FROM lab_spaces WHERE id=? AND status != "Closed"',(b.get('space_id'),)).fetchone(): send(h,404,{'error':'Lab space not found or closed.'}); return True
        clash=c.execute("SELECT COUNT(*) FROM slot_bookings WHERE space_id=? AND booking_date=? AND status IN ('Pending','Approved','Confirmed','Checked-in') AND NOT (end_time<=? OR start_time>=?)",(b['space_id'],b['booking_date'],b['start_time'],b['end_time'])).fetchone()[0]
        if clash: send(h,409,{'error':'This slot overlaps an existing confirmed reservation.'}); return True
        sid=get_or_create_student(c,b['requester']); user=c.execute('SELECT id FROM users WHERE full_name=? OR email=? LIMIT 1',(b['requester'],b['requester'])).fetchone()
        if user and restricted(c,user['id'],'reservation'): send(h,403,{'error':'User is restricted from lab reservations.'}); return True
        ref='BK-'+uuid.uuid4().hex[:4].upper(); c.execute('INSERT INTO slot_bookings(reference,student_id,requester,space_id,booking_date,start_time,end_time,purpose) VALUES (?,?,?,?,?,?,?,?)',(ref,sid,b['requester'],b['space_id'],b['booking_date'],b['start_time'],b['end_time'],b['purpose'])); audit(c,h,'Create reservation','Booking',ref,b['purpose']); c.commit(); send(h,201,{'reference':ref}); return True
    if method=='PATCH' and path.startswith('/api/slot_bookings/'):
        rid=int(path.rsplit('/',1)[-1]); action=json_body(h).get('action','cancel')
        row=c.execute('SELECT status FROM slot_bookings WHERE id=?',(rid,)).fetchone()
        if not row: send(h,404,{'error':'Reservation not found'}); return True
        current=row['status']
        action_actor=actor_role(h)
        if action in ('approve','reject') and action_actor != 'Lab Administrator':
            send(h,403,{'error':'Only Lab Administrator can approve or reject reservations.'}); return True
        allowed={'approve':['Pending'],'reject':['Pending'],'checkin':['Approved','Confirmed'],'checkout':['Checked-in'],'cancel':['Pending','Approved','Confirmed']}
        if action not in allowed or current not in allowed[action]:
            send(h,409,{'error':f'Cannot {action} reservation while status is {current}.'}); return True
        if action=='approve': c.execute("UPDATE slot_bookings SET status='Approved' WHERE id=?",(rid,))
        elif action=='reject': c.execute("UPDATE slot_bookings SET status='Rejected' WHERE id=?",(rid,))
        elif action=='checkin': c.execute("UPDATE slot_bookings SET checkin_at=CURRENT_TIMESTAMP,status='Checked-in' WHERE id=?",(rid,)); c.execute("UPDATE lab_spaces SET status='Occupied' WHERE id=(SELECT space_id FROM slot_bookings WHERE id=?)",(rid,))
        elif action=='checkout': c.execute("UPDATE slot_bookings SET checkout_at=CURRENT_TIMESTAMP,status='Completed' WHERE id=?",(rid,)); c.execute("UPDATE lab_spaces SET status='Available' WHERE id=(SELECT space_id FROM slot_bookings WHERE id=?)",(rid,))
        else: c.execute("UPDATE slot_bookings SET status='Cancelled' WHERE id=?",(rid,))
        audit(c,h,action.title()+' reservation','Booking',rid,current+' -> '+action); c.commit(); realtime_broadcast(c,'booking',rid); send(h,200,{'ok':True,'status':c.execute('SELECT status FROM slot_bookings WHERE id=?',(rid,)).fetchone()['status']}); return True
    if method=='GET' and (path=='/api/analytics' or path.startswith('/api/analytics/')):
        raw=path.rsplit('/',1)[-1] if path.startswith('/api/analytics/') else 'all'
        days=int(raw) if raw.isdigit() and int(raw) in (7,30,90) else None
        date_filter=f" AND booking_date >= date('now','-{days} day')" if days else ''
        return_filter=f" WHERE return_timestamp >= datetime('now','-{days} day')" if days else ''
        venues=[dict(x) for x in c.execute("SELECT v.name,COUNT(s.id) spaces,COALESCE(SUM(CASE WHEN s.status='Available' THEN 1 ELSE 0 END),0) available_spaces,COALESCE(SUM(CASE WHEN s.status='Occupied' THEN 1 ELSE 0 END),0) occupied_spaces FROM lab_venues v LEFT JOIN lab_spaces s ON s.venue_id=v.id GROUP BY v.id ORDER BY v.name").fetchall()]
        monthly=[dict(x) for x in c.execute(f"SELECT booking_date day,COUNT(*) bookings FROM slot_bookings WHERE status!='Cancelled'{date_filter} GROUP BY booking_date ORDER BY booking_date DESC LIMIT 31").fetchall()]
        conditions=[dict(x) for x in c.execute(f"SELECT condition,COUNT(*) total FROM equipment_returns{return_filter} GROUP BY condition").fetchall()]
        send(h,200,{'range_days':days,'venues':venues,'booking_trend':monthly,'return_conditions':conditions,'overdue':c.execute("SELECT COUNT(*) FROM borrowing_requests WHERE status='Overdue'").fetchone()[0]}); return True
    return False
ALIASES={'/api/module2/venues':'/api/lab_venues','/api/module2/spaces':'/api/lab_spaces','/api/module2/bookings':'/api/slot_bookings','/api/module2/analytics':'/api/analytics'}
ENDPOINTS={"venues":"/api/module2/venues","spaces":"/api/module2/spaces","bookings":"/api/module2/bookings","analytics":"/api/module2/analytics"}
