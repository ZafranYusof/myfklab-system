"""Actual Module 3 route handlers."""
from backend.auth import bearer, verify_token
from backend.module4_routes import restricted

def actor_role(h):
    token=verify_token(bearer(h.headers)); return token.get('role') if token else ''
def actor_uid(h):
    token=verify_token(bearer(h.headers)); return str(token.get('uid')) if token else ''
def realtime_broadcast(c, kind, entity_id):
    """Typed realtime broadcast hook; server.py wires the real broadcasters (safe no-op until then)."""
    pass
MODULE = "Module 3: Manage Hardware Borrowing and Return"

def handle(h, method, path, c, deps):
    json_body, send, one, get_or_create_student, audit = deps
    path=path.replace('/api/module3/equipment','/api/equipment',1).replace('/api/module3/borrowings','/api/borrowing_requests',1).replace('/api/module3/returns','/api/borrowing_requests',1).replace('/api/module3/violations','/api/violations',1)
    path=path.replace('/api/borrowings','/api/borrowing_requests',1)
    if method=='GET' and path=='/api/equipment':
        send(h,200,[dict(x) for x in c.execute('SELECT * FROM equipment ORDER BY equipment_name').fetchall()]); return True
    if method=='GET' and path=='/api/borrowing_requests':
        sql='SELECT b.*,e.equipment_name equipment_name FROM borrowing_requests b JOIN equipment e ON e.equipment_id=b.equipment_id'; args=()
        if actor_role(h) not in ('Lab Administrator','Lab Technical Staff'): sql+=' WHERE b.user_id=?'; args=(actor_uid(h),)
        sql+=' ORDER BY b.request_id DESC'; send(h,200,[dict(x) for x in c.execute(sql,args).fetchall()]); return True
    if method=='POST' and path=='/api/borrowing_requests':
        b=json_body(h); q=int(b['quantity'])
        if q < 1: send(h,400,{'error':'Quantity must be at least 1.'}); return True
        eq=c.execute('SELECT available_quantity FROM equipment WHERE equipment_id=? AND deleted_at IS NULL',(b['equipment_id'],)).fetchone()
        if not eq or q>eq[0]: send(h,409,{'error':'Quantity exceeds current availability.'}); return True
        changed=1  # stock is reserved at confirmed check-out, not at request time
        if changed != 1: send(h,409,{'error':'Equipment availability changed. Retry.'}); return True
        sid=get_or_create_student(c,b['student']); user=c.execute('SELECT user_id FROM users WHERE full_name=? OR email=? LIMIT 1',(b['student'],b['student'])).fetchone()
        if user and restricted(c,user['user_id'],'borrowing'): c.rollback(); send(h,403,{'error':'User is restricted from equipment borrowing.'}); return True
        # user_id must reference users (the list endpoint filters on it); students is only a name helper.
        # If the typed borrower name matches no account, attribute the request to the signed-in user
        # so it still appears in their history instead of becoming an orphan row.
        actor=actor_uid(h); owner=user['user_id'] if user else (int(actor) if actor.isdigit() else sid)
        import uuid; ref='BR-'+uuid.uuid4().hex[:4].upper(); c.execute('INSERT INTO borrowing_requests(reference,user_id,student,equipment_id,quantity,expected_return_at,request_status) VALUES (?,?,?,?,?,?,'"'"'Pending'"'"')',(ref,owner,b['student'],b['equipment_id'],q,b['expected_return'])); bid=c.execute('SELECT request_id FROM borrowing_requests WHERE reference=?',(ref,)).fetchone()['request_id']; c.commit(); realtime_broadcast(c,'borrowing',bid); send(h,201,{'reference':ref,'status':'Pending'}); return True
    if method=='PATCH' and path.startswith('/api/borrowing_requests/'):
        bid=int(path.rsplit('/',1)[-1]); r=c.execute("SELECT equipment_id,quantity,request_status FROM borrowing_requests WHERE request_id=?",(bid,)).fetchone(); b=json_body(h); action=b.get('action','return')
        if not r: send(h,404,{'error':'Borrowing request not found'}); return True
        owner=c.execute('SELECT user_id FROM borrowing_requests WHERE request_id=?',(bid,)).fetchone()
        if actor_role(h) not in ('Lab Administrator','Lab Technical Staff') and str(owner['user_id']) != str(actor_uid(h)):
            send(h,403,{'error':'You do not own this borrowing request.'}); return True
        allowed={'approve':['Pending'],'reject':['Pending'],'return':['Borrowed','Overdue']}
        actor=actor_role(h)
        if action in ('approve','reject') and actor not in ('Lab Administrator','Lab Technical Staff'):
            send(h,403,{'error':'Only Lab Administrator or Lab Technical Staff can approve or reject borrowing requests.'}); return True
        if action not in allowed or r[2] not in allowed[action]: send(h,409,{'error':f'Cannot {action} borrowing while status is {r[2]}.'}); return True
        if action=='approve':
            # Reserve the units now: a single conditional UPDATE is atomic, so two
            # approvals racing for the last unit cannot both succeed.
            reserved=c.execute('UPDATE equipment SET available_quantity=available_quantity-? WHERE equipment_id=? AND deleted_at IS NULL AND available_quantity>=?',(r[1],r[0],r[1])).rowcount
            if reserved!=1: c.rollback(); send(h,409,{'error':'Not enough units available to approve this request.'}); return True
            c.execute("UPDATE borrowing_requests SET request_status='Approved',stock_reserved=1 WHERE request_id=?",(bid,)); audit(c,h,'Approve borrowing','Borrowing',bid,str(r[1])+' unit(s) reserved'); c.commit(); realtime_broadcast(c,'borrowing',bid); realtime_broadcast(c,'equipment',r[0]); send(h,200,{'ok':True,'status':'Approved'}); return True
        if action=='reject': c.execute("UPDATE borrowing_requests SET request_status='Rejected' WHERE request_id=?",(bid,)); audit(c,h,'Reject borrowing','Borrowing',bid); c.commit(); realtime_broadcast(c,'borrowing',bid); send(h,200,{'ok':True,'status':'Rejected'}); return True
        condition=b.get('condition','Good'); notes=b.get('return_notes','Processed by Lab Technical Staff'); c.execute("INSERT INTO equipment_returns(request_id,equipment_condition,return_note) VALUES (?,?,?)",(bid,condition,notes)); c.execute("UPDATE borrowing_requests SET request_status='Returned',returned_at=CURRENT_TIMESTAMP,condition=?,return_notes=? WHERE request_id=?",(condition,notes,bid)); reserved=c.execute('SELECT stock_reserved FROM borrowing_requests WHERE request_id=?',(bid,)).fetchone();
        if reserved and reserved[0]:
            c.execute('UPDATE equipment SET available_quantity=available_quantity+?,equipment_availability_status=? WHERE equipment_id=?',(r[1],'Under Repair' if condition!='Good' else 'Available',r[0])); c.execute('UPDATE borrowing_requests SET stock_reserved=0 WHERE request_id=?',(bid,))
        if condition!='Good':
            c.execute("INSERT INTO violations(borrowing_request_id,violation_type,description) VALUES (?,?,?)",(bid,condition,notes))
            from backend.module4_routes import record_violation_penalty
            record_violation_penalty(c,bid,condition,notes,h)
        audit(c,h,'Return equipment','Borrowing',bid,condition+' · '+notes); c.commit(); realtime_broadcast(c,'borrowing',bid); realtime_broadcast(c,'equipment',r[0]); send(h,200,{'ok':True,'status':'Returned'}); return True
    if method=='DELETE' and path.startswith('/api/borrowing_requests/'):
        bid=int(path.rsplit('/',1)[-1]); r=c.execute('SELECT equipment_id,quantity,request_status,stock_reserved FROM borrowing_requests WHERE request_id=?',(bid,)).fetchone()
        if not r: send(h,404,{'error':'Borrowing request not found'}); return True
        if actor_role(h) not in ('Lab Administrator','Lab Technical Staff'):
            owner=c.execute('SELECT user_id FROM borrowing_requests WHERE request_id=?',(bid,)).fetchone()
            if not owner or str(owner['user_id'])!=str(actor_uid(h)): send(h,403,{'error':'You do not own this borrowing request.'}); return True
        if r['request_status'] in ('Borrowed','Overdue'): send(h,409,{'error':'Equipment is still out. Return it before deleting.'}); return True
        if r['request_status']=='Returned': send(h,409,{'error':'Returned borrowings are kept as records and cannot be deleted.'}); return True
        if r['stock_reserved']:
            c.execute('UPDATE equipment SET available_quantity=available_quantity+? WHERE equipment_id=?',(r['quantity'],r['equipment_id']))
        c.execute('DELETE FROM equipment_returns WHERE request_id=?',(bid,))
        c.execute('DELETE FROM violations WHERE borrowing_request_id=?',(bid,))
        c.execute('UPDATE penalties SET request_id=NULL WHERE request_id=?',(bid,))
        c.execute('DELETE FROM borrowing_requests WHERE request_id=?',(bid,))
        audit(c,h,'Delete borrowing','Borrowing',bid); c.commit(); realtime_broadcast(c,'borrowing',bid); send(h,200,{'ok':True}); return True
    if method=='GET' and path=='/api/violations':
        send(h,200,[dict(x) for x in c.execute("SELECT v.*,b.reference,b.student FROM violations v JOIN borrowing_requests b ON b.request_id=v.borrowing_request_id ORDER BY v.id DESC").fetchall()]); return True
    return False
ALIASES={'/api/module3/equipment':'/api/equipment','/api/module3/borrowings':'/api/borrowing_requests','/api/module3/returns':'/api/borrowing_requests','/api/module3/violations':'/api/violations'}
ENDPOINTS={"equipment":"/api/module3/equipment","borrowings":"/api/module3/borrowings","returns":"/api/module3/returns","violations":"/api/module3/violations"}
