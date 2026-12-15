"""Module 1: login-adjacent user, verification and equipment management APIs."""
import hashlib, uuid, os, base64
from backend.auth import issue_token, bearer, verify_token

def _hash(value):
    salt=os.urandom(16)
    digest=hashlib.pbkdf2_hmac('sha256',value.encode(),salt,120000)
    return 'pbkdf2_sha256$120000$'+base64.b64encode(salt).decode()+'$'+base64.b64encode(digest).decode()
def _verify(value, encoded):
    try:
        _, rounds, salt, expected = encoded.split('$')
        actual=hashlib.pbkdf2_hmac('sha256',value.encode(),base64.b64decode(salt),int(rounds))
        return hmac.compare_digest(base64.b64encode(actual).decode(),expected)
    except Exception: return False

def _actor(c,h):
    return c.execute("SELECT user_id FROM users WHERE role=? AND account_status='Approved' ORDER BY user_id LIMIT 1",(_role(h),)).fetchone()

STAFF = ('Lab Administrator', 'Lab Technical Staff')
import hmac
ROLES = ('Student','Faculty Staff','Lab Administrator','Lab Technical Staff')

def _safe_user(row):
    d=dict(row); d.pop('password',None); d.pop('password_hash',None); return d

def _role(h):
    token=verify_token(bearer(h.headers))
    return token.get('role') if token else ''
def _uid(h):
    token=verify_token(bearer(h.headers))
    return str(token.get('uid')) if token else ''


def _require_staff(h, send):
    if _role(h) not in STAFF:
        send(h, 403, {'error': 'Only laboratory staff can perform this action.'})
        return False
    return True

def handle(h, method, path, c, deps):
    json_body, send, one, get_or_create_student, audit = deps
    if method == 'POST' and path == '/api/auth/register':
        b=json_body(h); email=(b.get('email') or '').strip().lower(); name=(b.get('full_name') or '').strip(); password=b.get('password','')
        if not email or not name or len(password)<8: send(h,400,{'error':'Full name, email and password of at least 8 characters are required.'}); return True
        try:
            cur=c.execute("INSERT INTO users(university_id,full_name,email,password,role,phone_number,academic_program,study_level,emergency_contact_name,emergency_contact_phone,account_status) VALUES (?,?,?,?,?,?,?,?,?,?,?)",(b.get('university_id',''),name,email,_hash(password),'Student',b.get('phone_number',''),b.get('academic_program',''),b.get('study_level',''),b.get('emergency_contact_name',''),b.get('emergency_contact_phone',''),'Pending')); uid=cur.lastrowid; audit(c,h,'Public registration','User',uid,email); c.commit(); send(h,201,{'id':uid,'status':'Pending','message':'Registration submitted. Wait for administrator approval.'}); return True
        except Exception: c.rollback(); send(h,409,{'error':'Email or university ID already exists.'}); return True
    if method == 'POST' and path == '/api/auth/login':
        b=json_body(h); login=(b.get('username') or b.get('email') or '').strip().lower(); password=b.get('password','')
        row=c.execute('SELECT * FROM users WHERE lower(email)=? OR lower(university_id)=?',(login,login)).fetchone()
        if not row or not _verify(password,row['password_hash']) or row['account_status']!='Approved': send(h,401,{'error':'Invalid credentials or account not approved.'}); return True
        token=issue_token(row['id'],row['role']); send(h,200,{'id':row['id'],'full_name':row['full_name'],'email':row['email'],'role':row['role'],'account_status':row['account_status'],'token':token}); return True
    if method == 'GET' and path == '/api/module1/profile':
        uid=_uid(h); row=c.execute('SELECT * FROM users WHERE user_id=? AND deleted_at IS NULL',(uid,)).fetchone() if uid else None
        if not row: send(h,401,{'error':'Authenticated user required.'}); return True
        send(h,200,_safe_user(row)); return True
    if method == 'PATCH' and path == '/api/module1/profile':
        uid=_uid(h); b=json_body(h)
        if not uid or not c.execute('SELECT user_id FROM users WHERE user_id=?',(uid,)).fetchone(): send(h,401,{'error':'Authenticated user required.'}); return True
        fields=('phone_number','academic_program','study_level','emergency_contact_name','emergency_contact_phone','profile_image'); vals=[b.get(x,'') for x in fields]
        c.execute('UPDATE users SET phone_number=?,academic_program=?,study_level=?,emergency_contact_name=?,emergency_contact_phone=?,profile_image=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?',(*vals,uid)); c.commit(); send(h,200,{'ok':True}); return True
    if method == 'GET' and path == '/api/module1/users':
        if not _require_staff(h,send): return True
        send(h, 200, [dict(x) for x in c.execute("SELECT user_id,university_id,full_name,email,role,phone_number,academic_program,study_level,emergency_contact_name,emergency_contact_phone,account_status,profile_image,verified_by,verified_at,created_at FROM users WHERE deleted_at IS NULL ORDER BY user_id DESC").fetchall()]); return True
    if method == 'POST' and path == '/api/module1/users':
        if not _require_staff(h,send): return True
        b=json_body(h); email=(b.get('email') or '').strip().lower(); name=(b.get('full_name') or '').strip()
        if not email or not name: send(h,400,{'error':'full_name and email are required.'}); return True
        try:
            cur=c.execute("INSERT INTO users(university_id,full_name,email,password,role,phone_number,academic_program,study_level,emergency_contact_name,emergency_contact_phone,account_status) VALUES (?,?,?,?,?,?,?,?,?,?,?)",(b.get('university_id',''),name,email,_hash(b.get('password','')),b.get('role','Student'),b.get('phone_number',''),b.get('academic_program',''),b.get('study_level',''),b.get('emergency_contact_name',''),b.get('emergency_contact_phone',''),'Pending'))
            uid=cur.lastrowid; audit(c,h,'Register user','User',uid,email); c.commit(); send(h,201,{'id':uid,'university_id':b.get('university_id',''),'full_name':name,'email':email,'role':b.get('role','Student'),'account_status':'Pending'}); return True
        except Exception as e:
            c.rollback(); send(h,409,{'error':'Email or university ID already exists.'}); return True
    if method == 'PATCH' and path.startswith('/api/module1/users/'):
        if not _require_staff(h,send): return True
        uid=int(path.rsplit('/',1)[-1]); b=json_body(h); status=b.get('account_status')
        if status not in ('Pending','Approved','Rejected','Suspended'): send(h,400,{'error':'Invalid account status.'}); return True
        reviewer=c.execute("SELECT user_id FROM users WHERE role=? AND account_status='Approved' ORDER BY user_id LIMIT 1",(_role(h),)).fetchone()
        c.execute("UPDATE users SET account_status=?,verified_by=?,verified_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE user_id=?",(status,reviewer['id'] if reviewer else None,uid)); audit(c,h,'Update user verification','User',uid,status); c.commit(); send(h,200,{'ok':True,'status':status}); return True
    if method == 'GET' and path == '/api/module1/verifications':
        uid=_uid(h)
        if _role(h) not in STAFF and not uid: send(h,401,{'error':'Authenticated user required.'}); return True
        query="SELECT v.*,u.full_name,u.email FROM borrowing_verifications v JOIN users u ON u.user_id=v.user_id"
        args=()
        if _role(h) not in STAFF: query+=' WHERE v.user_id=?'; args=(uid,)
        query+=' ORDER BY v.verification_id DESC'; send(h,200,[dict(x) for x in c.execute(query,args).fetchall()]); return True
    if method == 'PATCH' and path.startswith('/api/module1/verifications/'):
        if not _require_staff(h,send): return True
        vid=int(path.rsplit('/',1)[-1]); b=json_body(h); status=b.get('verification_status','Approved')
        if status not in ('Pending','Approved','Rejected'): send(h,400,{'error':'Invalid verification status.'}); return True
        actor=_actor(c,h); c.execute('UPDATE borrowing_verifications SET verification_status=?,reviewed_by=?,review_remarks=?,reviewed_at=CURRENT_TIMESTAMP WHERE verification_id=?',(status,actor['id'] if actor else None,b.get('review_remarks',''),vid)); c.commit(); send(h,200,{'ok':True,'status':status}); return True
    if method == 'POST' and path == '/api/module1/verifications':
        b=json_body(h); uid=_uid(h)
        if not uid: send(h,401,{'error':'Authenticated user required.'}); return True
        existing=c.execute("SELECT verification_id FROM borrowing_verifications WHERE user_id=? AND verification_status='Pending'",(uid,)).fetchone()
        if existing: send(h,409,{'error':'A verification submission is already pending.'}); return True
        cur=c.execute("INSERT INTO borrowing_verifications(user_id,student_id_document,course_enrollment_document) VALUES (?,?,?)",(uid,b.get('student_id_document',''),b.get('course_enrollment_document',''))); vid=cur.lastrowid; c.commit(); send(h,201,{'id':vid,'status':'Pending'}); return True
    if method=='GET' and path.startswith('/api/module1/equipment/qr/'):
        qr=path.rsplit('/',1)[-1]; row=c.execute('SELECT e.*,v.venue_name venue_name FROM equipment e LEFT JOIN lab_venues v ON v.venue_id=e.venue_id WHERE e.equipment_qr_code=? AND e.deleted_at IS NULL',(qr,)).fetchone()
        if not row: send(h,404,{'error':'Equipment QR not found.'}); return True
        events=[dict(x) for x in c.execute('SELECT * FROM equipment_events WHERE equipment_id=? ORDER BY id DESC LIMIT 20',(row['equipment_id'],)).fetchall()]
        maintenance=[dict(x) for x in c.execute('SELECT * FROM equipment_maintenance WHERE equipment_id=? ORDER BY id DESC LIMIT 20',(row['equipment_id'],)).fetchall()]
        send(h,200,{'equipment':dict(row),'events':events,'maintenance':maintenance}); return True
    if method=='PATCH' and path.startswith('/api/module1/equipment/'):
        if not _require_staff(h,send): return True
        eid=int(path.rsplit('/',1)[-1]); b=json_body(h); state=b.get('lifecycle_state')
        allowed={'available','reserved','checked-out','inspection','maintenance','retired'}
        if state not in allowed: send(h,400,{'error':'Invalid lifecycle_state.'}); return True
        c.execute('UPDATE equipment SET lifecycle_state=?,equipment_availability_status=? WHERE equipment_id=? AND deleted_at IS NULL',(state,state.title(),eid)); c.execute('INSERT INTO equipment_events(equipment_id,event_type,condition,notes,actor_id) VALUES (?,?,?,?,?)',(eid,'lifecycle',b.get('condition'),b.get('notes',''),_uid(h))); audit(c,h,'Update equipment lifecycle','Equipment',eid,state); c.commit(); send(h,200,{'ok':True,'lifecycle_state':state}); return True
    if method=='POST' and path.startswith('/api/module1/equipment/') and path.endswith('/maintenance'):
        if not _require_staff(h,send): return True
        parts=path.split('/'); eid=int(parts[-2]); b=json_body(h); cur=c.execute('INSERT INTO equipment_maintenance(equipment_id,reason,scheduled_date,notes,created_by) VALUES (?,?,?,?,?)',(eid,b.get('reason','Scheduled maintenance'),b.get('scheduled_date'),b.get('notes',''),_uid(h))); c.execute("UPDATE equipment SET lifecycle_state='maintenance',equipment_availability_status='Maintenance' WHERE equipment_id=?",(eid,)); audit(c,h,'Schedule equipment maintenance','Equipment',eid,b.get('reason','')); c.commit(); send(h,201,{'id':cur.lastrowid}); return True
    if method=='POST' and path.startswith('/api/module1/equipment/') and path.endswith('/events'):
        if not _require_staff(h,send): return True
        parts=path.split('/'); eid=int(parts[-2]); b=json_body(h); cur=c.execute('INSERT INTO equipment_events(equipment_id,event_type,condition,notes,actor_id) VALUES (?,?,?,?,?)',(eid,b.get('event_type','inspection'),b.get('condition'),b.get('notes',''),_uid(h))); audit(c,h,'Record equipment condition','Equipment',eid,b.get('condition','')); c.commit(); send(h,201,{'id':cur.lastrowid}); return True
    if method == 'GET' and path == '/api/module1/equipment':
        send(h,200,[dict(x) for x in c.execute("SELECT e.*,v.venue_name venue_name FROM equipment e LEFT JOIN lab_venues v ON v.venue_id=e.venue_id WHERE e.deleted_at IS NULL ORDER BY e.equipment_name").fetchall()]); return True
    if method == 'POST' and path == '/api/module1/equipment':
        if not _require_staff(h,send): return True
        b=json_body(h); name=(b.get('name') or b.get('equipment_name') or '').strip()
        if not name: send(h,400,{'error':'equipment_name is required.'}); return True
        qr='EQ-'+uuid.uuid4().hex[:10].upper()
        try:
            actor=_actor(c,h)
            cur=c.execute("INSERT INTO equipment(equipment_name,category,equipment_specifications,total_quantity,available_quantity,equipment_availability_status,venue_id,equipment_owner,equipment_qr_code,registered_by) VALUES (?,?,?,?,?,?,?,?,?,?)",(name,b.get('category','General'),b.get('specifications',b.get('equipment_specifications','')),int(b.get('total_quantity',1)),int(b.get('total_quantity',1)),b.get('status','Available'),b.get('venue_id'),b.get('equipment_owner',''),qr,actor['id'] if actor else None)); eid=cur.lastrowid; audit(c,h,'Register equipment','Equipment',eid,name); c.commit(); send(h,201,{'id':eid,'equipment_qr_code':qr}); return True
        except Exception:
            c.rollback(); send(h,409,{'error':'Equipment name already exists.'}); return True
    if path.startswith('/api/module1/equipment/') and _require_staff(h,send):
        eid=int(path.rsplit('/',1)[-1]); b=json_body(h) if method=='PATCH' else {}
        if method=='PATCH':
            fields=[x for x in ('name','category','specifications','status','venue_id','equipment_owner') if x in b]
            if not fields: send(h,400,{'error':'No editable fields supplied.'}); return True
            c.execute('UPDATE equipment SET '+','.join(x+'=?' for x in fields)+' WHERE equipment_id=?',*[b[x] for x in fields]+[eid]); c.commit(); send(h,200,{'ok':True}); return True
        if method=='DELETE': c.execute("UPDATE equipment SET deleted_at=CURRENT_TIMESTAMP,equipment_availability_status='Retired' WHERE equipment_id=?",(eid,)); c.commit(); send(h,200,{'ok':True}); return True
    return False

ALIASES={}
ENDPOINTS={'users':'/api/module1/users','verifications':'/api/module1/verifications','equipment':'/api/module1/equipment'}
