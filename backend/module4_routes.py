"""Module 4: penalty rules, penalties and restriction analytics."""
import uuid
STAFF=('Lab Administrator','Lab Technical Staff')
def role(h): return (h.headers.get('X-Actor') or '').strip()
def staff(h,send):
    if role(h) not in STAFF: send(h,403,{'error':'Only laboratory staff can manage penalties.'}); return False
    return True
def handle(h,method,path,c,deps):
    json_body,send,one,get_or_create_student,audit=deps
    if method=='GET' and path=='/api/module4/penalty-rules':
        send(h,200,[dict(x) for x in c.execute('SELECT * FROM penalty_rules ORDER BY id').fetchall()]); return True
    if method=='POST' and path=='/api/module4/penalty-rules':
        if not staff(h,send): return True
        b=json_body(h)
        try:
            cur=c.execute('INSERT INTO penalty_rules(violation_type,description,default_penalty_points,default_fine_amount,suspension_days) VALUES (?,?,?,?,?)',(b['violation_type'],b.get('description',''),int(b.get('default_penalty_points',10)),float(b.get('default_fine_amount',0)),int(b.get('suspension_days',0)))); rid=cur.lastrowid; c.commit(); send(h,201,{'id':rid}); return True
        except Exception: c.rollback(); send(h,409,{'error':'Violation type already exists.'}); return True
    if method=='GET' and path=='/api/module4/penalties':
        send(h,200,[dict(x) for x in c.execute("SELECT p.*,r.violation_type,r.description,u.full_name,u.email FROM penalties p JOIN penalty_rules r ON r.id=p.rule_id JOIN users u ON u.id=p.user_id ORDER BY p.id DESC").fetchall()]); return True
    if method=='POST' and path=='/api/module4/penalties':
        if not staff(h,send): return True
        b=json_body(h); user_id=b.get('user_id'); rule_id=b.get('rule_id')
        if not user_id or not rule_id: send(h,400,{'error':'user_id and rule_id are required.'}); return True
        rule=c.execute('SELECT * FROM penalty_rules WHERE id=?',(rule_id,)).fetchone()
        if not rule: send(h,404,{'error':'Penalty rule not found.'}); return True
        points=int(b.get('points_assigned',rule['default_penalty_points'])); fine=float(b.get('fine_amount',rule['default_fine_amount'])); qr='PN-'+uuid.uuid4().hex[:10].upper()
        c.execute("INSERT INTO penalties(user_id,rule_id,booking_id,request_id,points_assigned,fine_amount,restriction_until,penalty_status,issued_by,qr_code,payment_due_date) VALUES (?,?,?,?,?,?,?,?,?,?,?)",(user_id,rule_id,b.get('booking_id'),b.get('request_id'),points,fine,b.get('restriction_until'),'Open',b.get('issued_by'),qr,b.get('payment_due_date'))); pid=c.lastrowid; audit(c,h,'Issue penalty','Penalty',pid,rule['violation_type']); c.commit(); send(h,201,{'id':pid,'qr_code':qr,'points_assigned':points,'fine_amount':fine}); return True
    if method=='PATCH' and path.startswith('/api/module4/penalties/'):
        if not staff(h,send): return True
        pid=int(path.rsplit('/',1)[-1]); b=json_body(h); status=b.get('penalty_status')
        if status not in ('Open','Paid','Resolved','Cancelled'): send(h,400,{'error':'Invalid penalty status.'}); return True
        c.execute("UPDATE penalties SET penalty_status=?,resolved_by=CASE WHEN ? IN ('Resolved','Cancelled') THEN ? ELSE resolved_by END,resolved_at=CASE WHEN ? IN ('Resolved','Cancelled') THEN CURRENT_TIMESTAMP ELSE resolved_at END WHERE id=?",(status,status,b.get('resolved_by'),status,pid)); audit(c,h,'Update penalty','Penalty',pid,status); c.commit(); send(h,200,{'ok':True,'status':status}); return True
    if method=='GET' and path=='/api/module4/analytics':
        total=c.execute('SELECT COUNT(*) FROM penalties').fetchone()[0]; points=c.execute('SELECT COALESCE(SUM(points_assigned),0) FROM penalties WHERE penalty_status != "Cancelled"').fetchone()[0]; fines=c.execute('SELECT COALESCE(SUM(fine_amount),0) FROM penalties WHERE penalty_status IN ("Open","Paid")').fetchone()[0]
        by_type=[dict(x) for x in c.execute('SELECT r.violation_type,COUNT(*) total,COALESCE(SUM(p.points_assigned),0) points FROM penalties p JOIN penalty_rules r ON r.id=p.rule_id GROUP BY r.id ORDER BY total DESC').fetchall()]
        send(h,200,{'total_penalties':total,'total_points':points,'outstanding_fines':fines,'by_type':by_type}); return True
    return False
ALIASES={}
ENDPOINTS={'rules':'/api/module4/penalty-rules','penalties':'/api/module4/penalties','analytics':'/api/module4/analytics'}
