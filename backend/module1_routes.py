"""Module 1: login-adjacent user, verification and equipment management APIs."""
import hashlib, uuid, os, base64

def _hash(value):
    salt=os.urandom(16)
    digest=hashlib.pbkdf2_hmac('sha256',value.encode(),salt,120000)
    return 'pbkdf2_sha256$120000$'+base64.b64encode(salt).decode()+'$'+base64.b64encode(digest).decode()

STAFF = ('Lab Administrator', 'Lab Technical Staff')

def _role(h):
    return (h.headers.get('X-Actor') or '').strip()

def _require_staff(h, send):
    if _role(h) not in STAFF:
        send(h, 403, {'error': 'Only laboratory staff can perform this action.'})
        return False
    return True

def handle(h, method, path, c, deps):
    json_body, send, one, get_or_create_student, audit = deps
    if method == 'GET' and path == '/api/module1/users':
        send(h, 200, [dict(x) for x in c.execute("SELECT id,university_id,full_name,email,role,phone_number,academic_program,study_level,emergency_contact_name,emergency_contact_phone,account_status,profile_image,verified_by,verified_at,created_at FROM users WHERE deleted_at IS NULL ORDER BY id DESC").fetchall()]); return True
    if method == 'POST' and path == '/api/module1/users':
        b=json_body(h); email=(b.get('email') or '').strip().lower(); name=(b.get('full_name') or '').strip()
        if not email or not name: send(h,400,{'error':'full_name and email are required.'}); return True
        try:
            cur=c.execute("INSERT INTO users(university_id,full_name,email,password_hash,role,phone_number,academic_program,study_level,emergency_contact_name,emergency_contact_phone,account_status) VALUES (?,?,?,?,?,?,?,?,?,?,?)",(b.get('university_id',''),name,email,_hash(b.get('password','')),b.get('role','Student'),b.get('phone_number',''),b.get('academic_program',''),b.get('study_level',''),b.get('emergency_contact_name',''),b.get('emergency_contact_phone',''),'Pending'))
            uid=cur.lastrowid; audit(c,h,'Register user','User',uid,email); c.commit(); send(h,201,{'id':uid,'university_id':b.get('university_id',''),'full_name':name,'email':email,'role':b.get('role','Student'),'account_status':'Pending'}); return True
        except Exception as e:
            c.rollback(); send(h,409,{'error':'Email or university ID already exists.'}); return True
    if method == 'PATCH' and path.startswith('/api/module1/users/'):
        if not _require_staff(h,send): return True
        uid=int(path.rsplit('/',1)[-1]); b=json_body(h); status=b.get('account_status')
        if status not in ('Pending','Approved','Rejected','Suspended'): send(h,400,{'error':'Invalid account status.'}); return True
        reviewer=c.execute("SELECT id FROM users WHERE role=? AND account_status='Approved' ORDER BY id LIMIT 1",(_role(h),)).fetchone()
        c.execute("UPDATE users SET account_status=?,verified_by=?,verified_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?",(status,reviewer['id'] if reviewer else None,uid)); audit(c,h,'Update user verification','User',uid,status); c.commit(); send(h,200,{'ok':True,'status':status}); return True
    if method == 'GET' and path == '/api/module1/verifications':
        send(h,200,[dict(x) for x in c.execute("SELECT v.*,u.full_name,u.email FROM borrowing_verifications v JOIN users u ON u.id=v.user_id ORDER BY v.id DESC").fetchall()]); return True
    if method == 'POST' and path == '/api/module1/verifications':
        b=json_body(h)
        if not b.get('user_id'): send(h,400,{'error':'user_id is required.'}); return True
        cur=c.execute("INSERT INTO borrowing_verifications(user_id,student_id_document,course_enrollment_document) VALUES (?,?,?)",(b['user_id'],b.get('student_id_document',''),b.get('course_enrollment_document',''))); vid=cur.lastrowid; c.commit(); send(h,201,{'id':vid,'status':'Pending'}); return True
    if method == 'GET' and path == '/api/module1/equipment':
        send(h,200,[dict(x) for x in c.execute("SELECT e.*,v.name venue_name FROM equipment e LEFT JOIN lab_venues v ON v.id=e.venue_id WHERE e.deleted_at IS NULL ORDER BY e.name").fetchall()]); return True
    if method == 'POST' and path == '/api/module1/equipment':
        if not _require_staff(h,send): return True
        b=json_body(h); name=(b.get('name') or b.get('equipment_name') or '').strip()
        if not name: send(h,400,{'error':'equipment_name is required.'}); return True
        qr='EQ-'+uuid.uuid4().hex[:10].upper()
        try:
            cur=c.execute("INSERT INTO equipment(name,category,specifications,total_quantity,available_quantity,status,venue_id,equipment_owner,equipment_qr_code,registered_by) VALUES (?,?,?,?,?,?,?,?,?,?)",(name,b.get('category','General'),b.get('specifications',b.get('equipment_specifications','')),int(b.get('total_quantity',1)),int(b.get('total_quantity',1)),b.get('status','Available'),b.get('venue_id'),b.get('equipment_owner',''),qr,b.get('registered_by'))); eid=cur.lastrowid; audit(c,h,'Register equipment','Equipment',eid,name); c.commit(); send(h,201,{'id':eid,'equipment_qr_code':qr}); return True
        except Exception:
            c.rollback(); send(h,409,{'error':'Equipment name already exists.'}); return True
    return False

ALIASES={}
ENDPOINTS={'users':'/api/module1/users','verifications':'/api/module1/verifications','equipment':'/api/module1/equipment'}
