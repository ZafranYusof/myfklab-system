"""Module 4: penalty rules, penalties and restriction analytics."""
import uuid
from datetime import date, timedelta
from backend.auth import bearer, verify_token
STAFF=('Lab Administrator','Lab Technical Staff')
def _actor_uid(h):
    token=verify_token(bearer(h.headers)); return str(token.get('uid')) if token else ''
def role(h):
    token=verify_token(bearer(h.headers)); return token.get('role') if token else ''
def refresh_restriction(c,user_id):
    points=c.execute("SELECT COALESCE(SUM(points_assigned),0) FROM penalties WHERE user_id=? AND penalty_status NOT IN ('Cancelled','Resolved')",(user_id,)).fetchone()[0]
    now=date.today()
    if points >= 80:
        c.execute("UPDATE users SET study_restriction=1,borrowing_block_until=NULL,reservation_block_until=NULL WHERE user_id=?",(user_id,))
    elif points >= 50:
        d=(now+timedelta(days=365)).isoformat(); c.execute("UPDATE users SET study_restriction=0,borrowing_block_until=?,reservation_block_until=? WHERE user_id=?",(d,d,user_id))
    elif points >= 20:
        d=(now+timedelta(days=180)).isoformat(); c.execute("UPDATE users SET study_restriction=0,borrowing_block_until=?,reservation_block_until=NULL WHERE user_id=?",(d,user_id))
    else:
        c.execute("UPDATE users SET study_restriction=0,borrowing_block_until=NULL,reservation_block_until=NULL WHERE user_id=?",(user_id,))
    return points

def restricted(c,user_id,kind):
    r=c.execute('SELECT study_restriction,borrowing_block_until,reservation_block_until FROM users WHERE user_id=?',(user_id,)).fetchone()
    if not r: return False
    if r['study_restriction']: return True
    return bool(r[f'{kind}_block_until'] and r[f'{kind}_block_until'] >= date.today().isoformat())

def role(h):
    token=verify_token(bearer(h.headers)); return token.get('role') if token else ''
def staff(h,send):
    if role(h) not in STAFF: send(h,403,{'error':'Only laboratory staff can manage penalties.'}); return False
    return True
def record_violation_penalty(c,request_id,condition,notes,h=None):
    """Turn a damaged/missing return into a Module 4 penalty with points.

    Module 3 logs the violation; Module 4 owns demerit points and the
    restriction thresholds, so the two stay in one place.
    """
    row=c.execute("SELECT user_id,student,reference FROM borrowing_requests WHERE request_id=?",(request_id,)).fetchone()
    if not row: return None
    # borrowing_requests.user_id references the students helper table, not users,
    # so resolve the real account by the stored borrower name/email first.
    owner=c.execute("SELECT user_id FROM users WHERE full_name=? OR lower(email)=lower(?) LIMIT 1",(row['student'],row['student'])).fetchone()
    if not owner: owner=c.execute("SELECT user_id FROM users WHERE user_id=?",(row['user_id'],)).fetchone()
    if not owner: return None
    user_id=owner['user_id']
    severity={'Minor Damage':'Hardware damage','Severe Damage':'Hardware damage','Missing':'Equipment loss'}.get(condition,'Hardware damage')
    rule=c.execute("SELECT rule_id,default_penalty_points,default_fine_amount FROM penalty_rules WHERE violation_type=? ORDER BY rule_id LIMIT 1",(severity,)).fetchone()
    if not rule: return None
    qr='PN-'+uuid.uuid4().hex[:10].upper()
    cur=c.execute("INSERT INTO penalties(user_id,rule_id,request_id,points_assigned,fine_amount,penalty_status,qr_code,remarks) VALUES (?,?,?,?,?,'Open',?,?)",(user_id,rule['rule_id'],request_id,rule['default_penalty_points'],rule['default_fine_amount'],qr,(condition+': '+notes)[:180]))
    refresh_restriction(c,user_id)
    return cur.lastrowid

def handle(h,method,path,c,deps):
    json_body,send,one,get_or_create_student,audit=deps
    if method=='GET' and path=='/api/module4/penalty-rules':
        send(h,200,[dict(x) for x in c.execute('SELECT * FROM penalty_rules ORDER BY rule_id').fetchall()]); return True
    if method=='PATCH' and path.startswith('/api/module4/penalty-rules/'):
        if not staff(h,send): return True
        rid=int(path.rsplit('/',1)[-1]); b=json_body(h); row=c.execute('SELECT * FROM penalty_rules WHERE rule_id=?',(rid,)).fetchone()
        if not row: send(h,404,{'error':'Penalty rule not found.'}); return True
        fields={k:b[k] for k in ('violation_type','description','default_penalty_points','default_fine_amount','suspension_days','is_active') if k in b}
        if not fields: send(h,400,{'error':'No rule fields supplied.'}); return True
        if 'default_penalty_points' in fields and int(fields['default_penalty_points'])<1: send(h,400,{'error':'Penalty points must be at least 1.'}); return True
        if 'default_fine_amount' in fields and float(fields['default_fine_amount'])<0: send(h,400,{'error':'Fine amount cannot be negative.'}); return True
        try:
            sets=', '.join(f'{k}=?' for k in fields); vals=[fields[k] for k in fields]; c.execute(f'UPDATE penalty_rules SET {sets} WHERE rule_id=?',(*vals,rid)); audit(c,h,'Update penalty rule','PenaltyRule',rid); c.commit(); send(h,200,{'ok':True,'id':rid})
        except Exception: c.rollback(); send(h,409,{'error':'Violation type already exists.'})
        return True
    if method=='DELETE' and path.startswith('/api/module4/penalty-rules/'):
        if not staff(h,send): return True
        rid=int(path.rsplit('/',1)[-1])
        if not c.execute('SELECT rule_id FROM penalty_rules WHERE rule_id=?',(rid,)).fetchone(): send(h,404,{'error':'Penalty rule not found.'}); return True
        if c.execute('SELECT penalty_id FROM penalties WHERE rule_id=? LIMIT 1',(rid,)).fetchone(): send(h,409,{'error':'Rule has penalties issued against it. Disable it instead.'}); return True
        c.execute('DELETE FROM penalty_rules WHERE rule_id=?',(rid,)); audit(c,h,'Delete penalty rule','PenaltyRule',rid); c.commit(); send(h,200,{'ok':True}); return True
    if method=='POST' and path=='/api/module4/penalty-rules':
        if not staff(h,send): return True
        b=json_body(h)
        try:
            cur=c.execute('INSERT INTO penalty_rules(violation_type,description,default_penalty_points,default_fine_amount,suspension_days) VALUES (?,?,?,?,?)',(b['violation_type'],b.get('description',''),int(b.get('default_penalty_points',10)),float(b.get('default_fine_amount',0)),int(b.get('suspension_days',0)))); rid=cur.lastrowid; c.commit(); send(h,201,{'id':rid}); return True
        except Exception: c.rollback(); send(h,409,{'error':'Violation type already exists.'}); return True
    if method=='GET' and path.startswith('/api/module4/penalties/qr/'):
        qr=path.rsplit('/',1)[-1]; row=c.execute("SELECT p.*,r.violation_type,r.description,u.full_name,u.email FROM penalties p JOIN penalty_rules r ON r.rule_id=p.rule_id JOIN users u ON u.user_id=p.user_id WHERE p.qr_code=?",(qr,)).fetchone()
        send(h,200,dict(row)) if row else send(h,404,{'error':'Penalty QR not found.'}); return True
    if method=='GET' and path=='/api/module4/penalties':
        send(h,200,[dict(x) for x in c.execute("SELECT p.*,r.violation_type,r.description,u.full_name,u.email FROM penalties p JOIN penalty_rules r ON r.rule_id=p.rule_id JOIN users u ON u.user_id=p.user_id ORDER BY p.penalty_id DESC").fetchall()]); return True
    if method=='POST' and path=='/api/module4/penalties':
        if not staff(h,send): return True
        b=json_body(h); user_id=b.get('user_id'); rule_id=b.get('rule_id')
        if not user_id or not rule_id: send(h,400,{'error':'user_id and rule_id are required.'}); return True
        if not c.execute('SELECT user_id FROM users WHERE user_id=?',(user_id,)).fetchone(): send(h,404,{'error':'User not found.'}); return True
        rule=c.execute('SELECT * FROM penalty_rules WHERE rule_id=?',(rule_id,)).fetchone()
        if not rule: send(h,404,{'error':'Penalty rule not found.'}); return True
        if not rule['is_active']: send(h,400,{'error':'Penalty rule is disabled.'}); return True
        points=int(b.get('points_assigned',rule['default_penalty_points'])); fine=float(b.get('fine_amount',rule['default_fine_amount'])); qr='PN-'+uuid.uuid4().hex[:10].upper()
        actor_user=c.execute('SELECT user_id FROM users WHERE role=? AND account_status=? ORDER BY user_id LIMIT 1',(role(h),'Approved')).fetchone(); issued_by=actor_user['id'] if actor_user else b.get('issued_by')
        cur=c.execute("INSERT INTO penalties(user_id,rule_id,booking_id,request_id,points_assigned,fine_amount,restriction_until,penalty_status,issued_by,qr_code,payment_due_date,remarks) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",(user_id,rule_id,b.get('booking_id'),b.get('request_id'),points,fine,b.get('restriction_until'),'Open',issued_by,qr,b.get('payment_due_date'),b.get('remarks','').strip())); pid=cur.lastrowid; refresh_restriction(c,user_id); audit(c,h,'Issue penalty','Penalty',pid,rule['violation_type']); c.commit(); send(h,201,{'id':pid,'qr_code':qr,'points_assigned':points,'fine_amount':fine}); return True
    if method=='PATCH' and path.startswith('/api/module4/penalties/'):
        if not staff(h,send): return True
        pid=int(path.rsplit('/',1)[-1]); b=json_body(h); status=b.get('penalty_status')
        if status not in ('Open','Paid','Resolved','Cancelled'): send(h,400,{'error':'Invalid penalty status.'}); return True
        row=c.execute('SELECT user_id FROM penalties WHERE penalty_id=?',(pid,)).fetchone()
        if not row: send(h,404,{'error':'Penalty not found.'}); return True
        actor_user=c.execute('SELECT user_id FROM users WHERE role=? AND account_status=? ORDER BY user_id LIMIT 1',(role(h),'Approved')).fetchone(); resolver=actor_user['id'] if actor_user else b.get('resolved_by')
        c.execute("UPDATE penalties SET penalty_status=?,resolved_by=CASE WHEN ? IN ('Resolved','Cancelled') THEN ? ELSE resolved_by END,resolved_at=CASE WHEN ? IN ('Resolved','Cancelled') THEN CURRENT_TIMESTAMP ELSE resolved_at END WHERE penalty_id=?",(status,status,resolver,status,pid)); refresh_restriction(c,row['user_id']); audit(c,h,'Update penalty','Penalty',pid,status); c.commit(); send(h,200,{'ok':True,'status':status}); return True
    if method=='DELETE' and path.startswith('/api/module4/penalties/'):
        if not staff(h,send): return True
        pid=int(path.rsplit('/',1)[-1])
        row=c.execute('SELECT user_id,penalty_status FROM penalties WHERE penalty_id=?',(pid,)).fetchone()
        if not row: send(h,404,{'error':'Penalty not found.'}); return True
        c.execute('DELETE FROM penalties WHERE penalty_id=?',(pid,)); refresh_restriction(c,row['user_id']); audit(c,h,'Delete penalty','Penalty',pid); c.commit(); send(h,200,{'ok':True}); return True
    if method=='GET' and path=='/api/module4/restrictions':
        uid=_actor_uid(h)
        if role(h) not in STAFF and not uid: send(h,401,{'error':'Authenticated user required.'}); return True
        where=''; args=()
        if role(h) not in STAFF: where=' WHERE u.user_id=?'; args=(uid,)
        rows=c.execute("SELECT u.user_id,u.full_name,u.email,u.university_id,u.study_restriction,u.borrowing_block_until,u.reservation_block_until,COALESCE(SUM(CASE WHEN p.penalty_status NOT IN ('Cancelled','Resolved') THEN p.points_assigned ELSE 0 END),0) points, GROUP_CONCAT(DISTINCT r.violation_type) reasons FROM users u LEFT JOIN penalties p ON p.user_id=u.user_id LEFT JOIN penalty_rules r ON r.rule_id=p.rule_id"+where+" GROUP BY u.user_id ORDER BY points DESC",args).fetchall()
        result=[]
        for row in rows:
            d=dict(row); p=int(d.pop('points') or 0); d['points']=p
            if d['study_restriction']: d['restriction_type']='Study restriction'
            elif d['borrowing_block_until'] and d['reservation_block_until']: d['restriction_type']='Borrowing + reservation block'
            elif d['borrowing_block_until']: d['restriction_type']='Borrowing block'
            else: d['restriction_type']='No restriction'
            d['restricted']=d['restriction_type']!='No restriction'; result.append(d)
        send(h,200,result); return True
    if method=='GET' and path=='/api/module4/analytics':
        total=c.execute('SELECT COUNT(*) FROM penalties').fetchone()[0]; points=c.execute('SELECT COALESCE(SUM(points_assigned),0) FROM penalties WHERE penalty_status != "Cancelled"').fetchone()[0]; fines=c.execute('SELECT COALESCE(SUM(fine_amount),0) FROM penalties WHERE penalty_status="Open"').fetchone()[0]
        by_type=[dict(x) for x in c.execute('SELECT r.violation_type,COUNT(*) total,COALESCE(SUM(p.points_assigned),0) points FROM penalties p JOIN penalty_rules r ON r.rule_id=p.rule_id GROUP BY r.rule_id ORDER BY total DESC').fetchall()]
        statuses=[dict(x) for x in c.execute('SELECT penalty_status status,COUNT(*) total,COALESCE(SUM(fine_amount),0) fines FROM penalties GROUP BY penalty_status ORDER BY penalty_status').fetchall()]
        top_users=[dict(x) for x in c.execute("SELECT u.full_name,u.university_id,COUNT(p.penalty_id) penalties,COALESCE(SUM(CASE WHEN p.penalty_status NOT IN ('Cancelled','Resolved') THEN p.points_assigned ELSE 0 END),0) points FROM penalties p JOIN users u ON u.user_id=p.user_id GROUP BY p.user_id ORDER BY points DESC,penalties DESC LIMIT 10").fetchall()]
        restricted_count=c.execute("SELECT COUNT(*) FROM users WHERE study_restriction=1 OR borrowing_block_until>=DATE('now') OR reservation_block_until>=DATE('now')").fetchone()[0]
        send(h,200,{'total_penalties':total,'total_points':points,'outstanding_fines':fines,'by_type':by_type,'statuses':statuses,'top_users':top_users,'restricted_users':restricted_count}); return True
    return False
ALIASES={}
ENDPOINTS={'rules':'/api/module4/penalty-rules','penalties':'/api/module4/penalties','analytics':'/api/module4/analytics'}
