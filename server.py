from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
import sqlite3, json, os, uuid, base64, hashlib, struct, threading, socket
from backend.module2_routes import ALIASES as MODULE2_ALIASES
from backend.module3_routes import ALIASES as MODULE3_ALIASES, handle as handle_module3
from backend.module2_routes import handle as handle_module2
from backend.module1_routes import handle as handle_module1, _hash
from backend.module4_routes import handle as handle_module4
from backend.auth import bearer, verify_token

ROOT = os.path.dirname(os.path.abspath(__file__))
DB = os.path.join(ROOT, 'myfklab.db')
PORT = int(os.environ.get('PORT', '8765'))
WS_CLIENTS=set()
WS_LOCK=threading.Lock()


def db():
    # timeout/WAL so a DB GUI or a second request never trips "database is locked"
    c = sqlite3.connect(DB, timeout=30)
    c.row_factory = CompatRow
    c.execute('PRAGMA foreign_keys = ON')
    c.execute('PRAGMA busy_timeout = 30000')
    return c


class CompatRow(sqlite3.Row):
    """sqlite3.Row that also answers the pre-ERD column names.

    The ERD renames each table's primary key (id -> venue_id, booking_id, ...)
    and a few other columns. Call sites still read row['id'] and row['status'];
    this alias lookup keeps them working without touching every reader.
    """

    _PK = {
        'venue_id', 'space_id', 'booking_id', 'verification_id', 'equipment_id',
        'user_id', 'request_id', 'return_id', 'penalty_id', 'rule_id',
    }
    _STATUS = {
        'venue_status', 'space_status', 'booking_status', 'equipment_availability_status',
        'request_status', 'penalty_status', 'account_status', 'verification_status',
    }
    _COL = {
        'student_id': 'user_id', 'password_hash': 'password',
        'checkin_at': 'checkedin_at', 'expected_return': 'expected_return_at',
    }

    def keys(self):
        cols = list(super().keys())
        aliases = ('id', 'status', 'name', 'type', 'location', 'capacity', 'specifications',
                   'student_id', 'password_hash', 'checkin_at', 'expected_return')
        return cols + [k for k in aliases if k not in cols and self._resolve(k)]

    def _resolve(self, key):
        cols = super().keys()
        if key == 'id':
            for k in cols:
                if k in self._PK:
                    return k
        elif key == 'status':
            for k in cols:
                if k in self._STATUS:
                    return k
        elif key in self._COL:
            alt = self._COL[key]
            if alt in cols:
                return alt
        return None

    def __getitem__(self, key):
        if isinstance(key, str) and key not in super().keys():
            alt = self._resolve(key)
            if alt:
                return super().__getitem__(alt)
        return super().__getitem__(key)

    def get(self, key, default=None):
        try:
            return self[key]
        except (KeyError, IndexError):
            return default


def init_db():
    c = db()
    c.executescript('''
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
      type TEXT NOT NULL DEFAULT 'system', title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
      target_view TEXT NOT NULL DEFAULT 'dashboard', entity_ref TEXT DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS lab_venues (
      venue_id INTEGER PRIMARY KEY AUTOINCREMENT, venue_name TEXT NOT NULL UNIQUE,
      venue_type TEXT NOT NULL, venue_location TEXT NOT NULL, venue_capacity INTEGER NOT NULL CHECK(venue_capacity > 0),
      venue_status TEXT NOT NULL DEFAULT 'Available' CHECK(venue_status IN ('Available','Closed'))
    );
    CREATE TABLE IF NOT EXISTS lab_spaces (
      space_id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL,
      space_number TEXT NOT NULL, space_type TEXT NOT NULL DEFAULT 'Standard',
      space_status TEXT NOT NULL DEFAULT 'Available' CHECK(space_status IN ('Available','Occupied','Closed')),
      UNIQUE(venue_id, space_number), FOREIGN KEY(venue_id) REFERENCES lab_venues(venue_id) ON DELETE RESTRICT
    );
    CREATE TABLE IF NOT EXISTS slot_bookings (
      booking_id INTEGER PRIMARY KEY AUTOINCREMENT, reference TEXT NOT NULL UNIQUE,
      requester TEXT NOT NULL, space_id INTEGER NOT NULL, booking_date TEXT NOT NULL,
      start_time TEXT NOT NULL, end_time TEXT NOT NULL, purpose TEXT NOT NULL,
      booking_status TEXT NOT NULL DEFAULT 'Pending' CHECK(booking_status IN ('Pending','Approved','Confirmed','Rejected','Checked-in','Cancelled','Completed')),
      checkedin_at TEXT, checkout_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(space_id) REFERENCES lab_spaces(space_id)
    );
    CREATE TABLE IF NOT EXISTS equipment (
      equipment_id INTEGER PRIMARY KEY AUTOINCREMENT, equipment_name TEXT NOT NULL UNIQUE, category TEXT NOT NULL,
      equipment_specifications TEXT NOT NULL DEFAULT '', total_quantity INTEGER NOT NULL CHECK(total_quantity >= 0),
      available_quantity INTEGER NOT NULL CHECK(available_quantity >= 0), equipment_availability_status TEXT NOT NULL DEFAULT 'Available'
    );
    CREATE TABLE IF NOT EXISTS borrowing_requests (
      request_id INTEGER PRIMARY KEY AUTOINCREMENT, reference TEXT NOT NULL UNIQUE,
      user_id INTEGER, student TEXT NOT NULL, equipment_id INTEGER NOT NULL, quantity INTEGER NOT NULL CHECK(quantity > 0),
      expected_return_at TEXT NOT NULL, request_status TEXT NOT NULL DEFAULT 'Pending'
        CHECK(request_status IN ('Pending','Approved','Borrowed','Returned','Overdue','Rejected')),
      pickup_at TEXT, returned_at TEXT, condition TEXT, return_notes TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(equipment_id) REFERENCES equipment(equipment_id)
    );
    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT, student_id TEXT UNIQUE,
      name TEXT NOT NULL, email TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'Active'
    );
    CREATE TABLE IF NOT EXISTS equipment_returns (
      return_id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL,
      returned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      equipment_condition TEXT NOT NULL DEFAULT 'Good', return_note TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS violations (
      id INTEGER PRIMARY KEY AUTOINCREMENT, borrowing_request_id INTEGER NOT NULL,
      violation_type TEXT NOT NULL, description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL DEFAULT 'System',
      action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_ref TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS users (
      user_id INTEGER PRIMARY KEY AUTOINCREMENT,
      university_id TEXT UNIQUE, full_name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'Student',
      phone_number TEXT DEFAULT '', academic_program TEXT DEFAULT '', study_level TEXT DEFAULT '',
      emergency_contact_name TEXT DEFAULT '', emergency_contact_phone TEXT DEFAULT '',
      account_status TEXT NOT NULL DEFAULT 'Pending', profile_image TEXT DEFAULT '',
      verified_by INTEGER, verified_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted_at TEXT,
      FOREIGN KEY(verified_by) REFERENCES users(user_id)
    );
    CREATE TABLE IF NOT EXISTS borrowing_verifications (
      verification_id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
      student_id_document TEXT NOT NULL DEFAULT '', course_enrollment_document TEXT NOT NULL DEFAULT '',
      verification_status TEXT NOT NULL DEFAULT 'Pending', reviewed_by INTEGER, review_remarks TEXT DEFAULT '',
      submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reviewed_at TEXT,
      FOREIGN KEY(user_id) REFERENCES users(user_id), FOREIGN KEY(reviewed_by) REFERENCES users(user_id)
    );
    CREATE TABLE IF NOT EXISTS penalty_rules (
      rule_id INTEGER PRIMARY KEY AUTOINCREMENT, violation_type TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '', default_penalty_points INTEGER NOT NULL CHECK(default_penalty_points > 0),
      default_fine_amount REAL NOT NULL DEFAULT 0 CHECK(default_fine_amount >= 0), suspension_days INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS penalties (
      penalty_id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, rule_id INTEGER NOT NULL,
      booking_id INTEGER, request_id INTEGER, resolved_by INTEGER, points_assigned INTEGER NOT NULL CHECK(points_assigned > 0),
      fine_amount REAL NOT NULL DEFAULT 0 CHECK(fine_amount >= 0), restriction_until TEXT,
      penalty_status TEXT NOT NULL DEFAULT 'Open' CHECK(penalty_status IN ('Open','Paid','Resolved','Cancelled')),
      issued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, resolved_at TEXT, issued_by INTEGER,
      qr_code TEXT UNIQUE, payment_due_date TEXT,
      FOREIGN KEY(user_id) REFERENCES users(user_id), FOREIGN KEY(rule_id) REFERENCES penalty_rules(rule_id),
      FOREIGN KEY(booking_id) REFERENCES slot_bookings(booking_id), FOREIGN KEY(request_id) REFERENCES borrowing_requests(request_id),
      FOREIGN KEY(resolved_by) REFERENCES users(user_id), FOREIGN KEY(issued_by) REFERENCES users(user_id)
    );
    ''')
    notification_columns={row[1] for row in c.execute('PRAGMA table_info(notifications)').fetchall()}
    if 'is_read' not in notification_columns: c.execute('ALTER TABLE notifications ADD COLUMN is_read INTEGER NOT NULL DEFAULT 0')
    if 'target_view' not in notification_columns: c.execute("ALTER TABLE notifications ADD COLUMN target_view TEXT NOT NULL DEFAULT 'dashboard'")
    if 'entity_ref' not in notification_columns: c.execute("ALTER TABLE notifications ADD COLUMN entity_ref TEXT DEFAULT ''")
    if 'read_at' in notification_columns: c.execute('UPDATE notifications SET is_read=CASE WHEN read_at IS NULL THEN 0 ELSE 1 END')
    c.execute('CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id,is_read,created_at)')
    equipment_columns={row[1] for row in c.execute('PRAGMA table_info(equipment)').fetchall()}
    if 'lifecycle_state' not in equipment_columns: c.execute("ALTER TABLE equipment ADD COLUMN lifecycle_state TEXT NOT NULL DEFAULT 'available'")
    c.execute('''CREATE TABLE IF NOT EXISTS equipment_events (id INTEGER PRIMARY KEY AUTOINCREMENT,equipment_id INTEGER NOT NULL,event_type TEXT NOT NULL,condition TEXT,notes TEXT NOT NULL DEFAULT '',actor_id INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(equipment_id) REFERENCES equipment(equipment_id))''')
    c.execute('''CREATE TABLE IF NOT EXISTS equipment_maintenance (id INTEGER PRIMARY KEY AUTOINCREMENT,equipment_id INTEGER NOT NULL,reason TEXT NOT NULL,scheduled_date TEXT,completed_at TEXT,notes TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'Open',created_by INTEGER,FOREIGN KEY(equipment_id) REFERENCES equipment(equipment_id))''')
    # Add ERD fields to existing equipment without deleting current catalogue data.
    equipment_columns = {row[1] for row in c.execute('PRAGMA table_info(equipment)').fetchall()}
    for column, definition in {
        'venue_id': 'INTEGER', 'equipment_owner': "TEXT NOT NULL DEFAULT ''",
        'equipment_qr_code': 'TEXT', 'registered_by': 'INTEGER', 'deleted_at': 'TEXT'
    }.items():
        if column not in equipment_columns:
            c.execute(f'ALTER TABLE equipment ADD COLUMN {column} {definition}')
    for column, definition in {'borrowing_block_until':'TEXT','reservation_block_until':'TEXT','study_restriction':'INTEGER NOT NULL DEFAULT 0'}.items():
        if column not in {row[1] for row in c.execute('PRAGMA table_info(users)').fetchall()}:
            c.execute(f'ALTER TABLE users ADD COLUMN {column} {definition}')
    if 'is_active' not in {row[1] for row in c.execute('PRAGMA table_info(penalty_rules)').fetchall()}:
        c.execute("ALTER TABLE penalty_rules ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1")
    if 'remarks' not in {row[1] for row in c.execute('PRAGMA table_info(penalties)').fetchall()}:
        c.execute("ALTER TABLE penalties ADD COLUMN remarks TEXT NOT NULL DEFAULT ''")
    # Stock is reserved when a borrowing request is approved (not at request time)
    # so a pending or rejected request never locks units away from other users.
    if 'stock_reserved' not in {row[1] for row in c.execute('PRAGMA table_info(borrowing_requests)').fetchall()}:
        c.execute('ALTER TABLE borrowing_requests ADD COLUMN stock_reserved INTEGER NOT NULL DEFAULT 0')
    default_rules=[('Late return','Equipment returned after due date',10,0,180),('Minor policy breach','Minor laboratory policy breach',15,0,180),('Hardware damage','Hardware returned damaged',20,0,180),('Equipment loss','Hardware or equipment not returned',20,0,365)]
    for rule in default_rules:
        c.execute('INSERT OR IGNORE INTO penalty_rules(violation_type,description,default_penalty_points,default_fine_amount,suspension_days) VALUES (?,?,?,?,?)',rule)
    # Slot lifecycle constraint comes from the current schema.

    # Migrate existing slot booking records to report relationship.
    booking_columns = {row[1] for row in c.execute('PRAGMA table_info(slot_bookings)').fetchall()}
    if 'user_id' not in booking_columns:
        c.execute('ALTER TABLE slot_bookings ADD COLUMN user_id INTEGER')
    # Columns the booking INSERTs use. Older databases predate them, and the
    # ERD does not list them, so add them only when missing.
    for column, definition in {'qr_code': 'TEXT', 'recurrence_group_id': 'TEXT', 'recurrence_index': 'INTEGER',
                               'recurrence_rule': "TEXT NOT NULL DEFAULT 'none'", 'recurrence_end_date': 'TEXT'}.items():
        if column not in booking_columns:
            c.execute(f'ALTER TABLE slot_bookings ADD COLUMN {column} {definition}')
    c.execute('''CREATE TABLE IF NOT EXISTS maintenance_blackouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, space_id INTEGER, venue_id INTEGER,
      start_date TEXT NOT NULL, end_date TEXT NOT NULL, start_time TEXT, end_time TEXT,
      reason TEXT NOT NULL DEFAULT 'Maintenance', created_by INTEGER,
      active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(space_id) REFERENCES lab_spaces(space_id), FOREIGN KEY(venue_id) REFERENCES lab_venues(venue_id),
      FOREIGN KEY(created_by) REFERENCES users(user_id)
    )''')
    c.execute('CREATE INDEX IF NOT EXISTS idx_slot_bookings_calendar ON slot_bookings(space_id,booking_date,start_time,end_time)')
    c.execute('CREATE INDEX IF NOT EXISTS idx_maintenance_blackouts_dates ON maintenance_blackouts(start_date,end_date,active)')
    if c.execute('SELECT COUNT(*) FROM lab_venues').fetchone()[0] == 0:
        cur=c.execute("INSERT INTO lab_venues(venue_name,venue_type,venue_location,venue_capacity) VALUES (?,?,?,?)", ('Computer Laboratory 1','Computer Lab','Block A · Level 2',30))
        v1=cur.lastrowid
        cur=c.execute("INSERT INTO lab_venues(venue_name,venue_type,venue_location,venue_capacity) VALUES (?,?,?,?)", ('Electronics Laboratory','Electronics Lab','Block B · Level 1',24))
        v2=cur.lastrowid
        for i in range(1,5): c.execute("INSERT INTO lab_spaces(venue_id,space_number) VALUES (?,?)",(v1,f'L-{i:02d}'))
        for i in range(1,4): c.execute("INSERT INTO lab_spaces(venue_id,space_number) VALUES (?,?)",(v2,f'L-{i:02d}'))
    if c.execute('SELECT COUNT(*) FROM equipment').fetchone()[0] == 0:
        for x in [('Arduino Uno Kit','Microcontroller','Arduino starter kit',8),('Digital Multimeter','Testing','Digital measurement device',5),('Raspberry Pi 4 Kit','Computer','Raspberry Pi development kit',3)]:
            c.execute('INSERT INTO equipment(equipment_name,category,equipment_specifications,total_quantity,available_quantity) VALUES (?,?,?,?,?)',(*x,x[3]))
    seed_users=[('DEMO-STUDENT','Student','student@myfklab.local','student123','Student'),('DEMO-FACULTY','Faculty Staff','faculty@myfklab.local','faculty123','Faculty Staff'),('DEMO-ADMIN','Lab Administrator','admin@myfklab.local','admin123','Lab Administrator'),('DEMO-TECH','Lab Technical Staff','technician@myfklab.local','tech123','Lab Technical Staff')]
    for university_id,name,email,password,role_name in seed_users:
        existing=c.execute('SELECT user_id FROM users WHERE email=?',(email,)).fetchone()
        if not existing: c.execute("INSERT INTO users(university_id,full_name,email,password,role,account_status) VALUES (?,?,?,?,?,'Approved')",(university_id,name,email,_hash(password),role_name))
        else: c.execute('UPDATE users SET full_name=? WHERE email=? AND full_name LIKE ?', (name,email,'Demo %'))
    for row in c.execute("SELECT equipment_id FROM equipment WHERE equipment_qr_code IS NULL OR equipment_qr_code='' ").fetchall():
        c.execute("UPDATE equipment SET equipment_qr_code=? WHERE equipment_id=?",('EQ-'+uuid.uuid4().hex[:10].upper(),row[0]))
    c.commit(); c.close()


def rows(sql, args=()):
    c=db(); out=[dict(x) for x in c.execute(sql,args).fetchall()]; c.close(); return out

def one(sql,args=()):
    r=rows(sql,args); return r[0] if r else None

def json_body(handler):
    n=int(handler.headers.get('Content-Length','0')); return json.loads(handler.rfile.read(n) or b'{}')

def send(h, code, payload):
    raw=json.dumps(payload).encode(); h.send_response(code); h.send_header('Content-Type','application/json'); h.send_header('Content-Length',str(len(raw))); h.end_headers(); h.wfile.write(raw)

def get_or_create_student(c, name):
    row=c.execute('SELECT id FROM students WHERE name=?',(name,)).fetchone()
    if row: return row[0]
    return c.execute('INSERT INTO students(name) VALUES (?)',(name,)).lastrowid

def refresh_overdue(c):
    c.execute("UPDATE borrowing_requests SET request_status='Overdue' WHERE request_status='Borrowed' AND expected_return_at < date('now')")

def audit(c, h, action, entity_type, entity_ref='', details=''):
    actor=getattr(h,'_auth_role','System') or 'System'
    c.execute('INSERT INTO audit_logs(actor,action,entity_type,entity_ref,details) VALUES (?,?,?,?,?)',(actor,action,entity_type,str(entity_ref),details))
    broadcast_ws({'type':'audit','actor':actor,'action':action,'entity_type':entity_type,'entity_ref':str(entity_ref),'details':details})


def ws_frame(payload):
    raw=json.dumps(payload,separators=(',',':')).encode()
    n=len(raw)
    if n<126: head=bytes([0x81,n])
    elif n<65536: head=bytes([0x81,126])+struct.pack('!H',n)
    else: head=bytes([0x81,127])+struct.pack('!Q',n)
    return head+raw

def broadcast_ws(event):
    frame=ws_frame(event)
    dead=[]
    with WS_LOCK:
        clients=list(WS_CLIENTS)
    for conn in clients:
        try: conn.sendall(frame)
        except OSError: dead.append(conn)
    if dead:
        with WS_LOCK:
            for conn in dead: WS_CLIENTS.discard(conn)

def broadcast_booking_status(c, booking_id):
    row=c.execute('SELECT booking_id,booking_status,space_id,reference,user_id FROM slot_bookings WHERE booking_id=?',(booking_id,)).fetchone()
    if row: broadcast_ws({'type':'booking_status','id':row['id'],'status':row['status'],'space_id':row['space_id'],'reference':row['reference'],'student_id':row['student_id']})

def broadcast_borrowing_status(c, borrowing_id):
    row=c.execute('SELECT request_id,request_status,user_id FROM borrowing_requests WHERE request_id=?',(borrowing_id,)).fetchone()
    if row: broadcast_ws({'type':'borrowing_status','id':row['id'],'status':row['status'],'student_id':row['student_id']})

def broadcast_equipment_stock(c, equipment_id):
    row=c.execute('SELECT equipment_id,available_quantity FROM equipment WHERE equipment_id=?',(equipment_id,)).fetchone()
    if row: broadcast_ws({'type':'equipment_stock','equipment_id':row['id'],'available':row['available_quantity']})

def dispatch_realtime(c, kind, entity_id):
    if kind=='booking': broadcast_booking_status(c, entity_id)
    elif kind=='borrowing': broadcast_borrowing_status(c, entity_id)
    elif kind=='equipment': broadcast_equipment_stock(c, entity_id)

# Wire typed realtime broadcasts into the module routers (additive; modules ship a safe no-op default).
try:
    from backend import module2_routes as _module2_realtime, module3_routes as _module3_realtime
    _module2_realtime.realtime_broadcast=dispatch_realtime
    _module3_realtime.realtime_broadcast=dispatch_realtime
except ImportError: pass

def websocket_loop(conn):
    try:
        conn.settimeout(90)
        while True:
            header=conn.recv(2)
            if not header: break
            first, second=header
            opcode=first & 0x0F
            length=second & 0x7F
            if length==126: length=struct.unpack('!H',conn.recv(2))[0]
            elif length==127: length=struct.unpack('!Q',conn.recv(8))[0]
            masked=second & 0x80
            mask=conn.recv(4) if masked else b''
            payload=conn.recv(length) if length else b''
            if masked: payload=bytes(payload[i]^mask[i%4] for i in range(len(payload)))
            if opcode==8: break
            if opcode==9: conn.sendall(bytes([0x8A,len(payload)])+payload)
    except (OSError, socket.timeout): pass
    finally:
        with WS_LOCK: WS_CLIENTS.discard(conn)
        try: conn.close()
        except OSError: pass


def api(h, method, path):
    parsed = urlparse(path)
    path = parsed.path
    query_string = ('?' + parsed.query) if parsed.query else ''
    if path not in ('/api/auth/login','/api/auth/register'):
        token=verify_token(bearer(h.headers))
        if not token:
            send(h,401,{'error':'Valid login token required.'}); return
        h._auth_token=token
        h._auth_user_id=str(token.get('uid'))
        h._auth_role=str(token.get('role') or '')
    # Keep frontend endpoint names stable while DB names match report.
    path = path.replace('/api/venues', '/api/lab_venues').replace('/api/spaces', '/api/lab_spaces').replace('/api/reservations', '/api/slot_bookings').replace('/api/borrowings', '/api/borrowing_requests')
    for alias, target in {**MODULE2_ALIASES, **MODULE3_ALIASES}.items():
        if path == alias or path.startswith(alias + '/'):
            path = target + path[len(alias):]
            break
    c=db()
    try:
        refresh_overdue(c)
        route_deps=(json_body, send, one, get_or_create_student, audit)
        if method=='GET' and path=='/api/notifications':
            limit=min(int(parse_qs(parsed.query).get('limit',['30'])[0] or 30),100)
            rows=[dict(x) for x in c.execute('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT ?', (int(h._auth_user_id),limit)).fetchall()]
            send(h,200,rows); return
        if method=='PATCH' and path.startswith('/api/notifications/'):
            nid=int(path.rsplit('/',1)[-1]); c.execute('UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?',(nid,int(h._auth_user_id))); c.commit(); send(h,200,{'ok':True}); return
        if method=='POST' and path=='/api/notifications/read-all':
            c.execute('UPDATE notifications SET is_read=1 WHERE user_id=?',(int(h._auth_user_id),)); c.commit(); send(h,200,{'ok':True}); return
        if method=='GET' and path=='/api/health':
            send(h,200,{'status':'ok','integrity_check':c.execute('PRAGMA integrity_check').fetchone()[0]}); return
        if handle_module1(h, method, path + query_string, c, route_deps): return
        if handle_module2(h, method, path + query_string, c, route_deps): return
        if handle_module3(h, method, path + query_string, c, route_deps): return
        if handle_module4(h, method, path + query_string, c, route_deps): return
        if method=='GET' and path=='/api/summary':
            send(h,200,{'venues':c.execute("SELECT COUNT(*) FROM lab_venues WHERE venue_status='Available'").fetchone()[0],'spaces':c.execute("SELECT COUNT(*) FROM lab_spaces WHERE space_status='Available'").fetchone()[0],'reservations':c.execute("SELECT COUNT(*) FROM slot_bookings WHERE booking_status='Confirmed'").fetchone()[0],'borrowings':c.execute("SELECT COUNT(*) FROM borrowing_requests WHERE request_status='Borrowed'").fetchone()[0]}); return
        if method=='GET' and path=='/api/lab_venues':
            send(h,200,[dict(x) for x in c.execute('SELECT v.*,COUNT(s.space_id) lab_spaces FROM lab_venues v LEFT JOIN lab_spaces s ON s.venue_id=v.venue_id AND s.space_status != "Closed" GROUP BY v.venue_id ORDER BY v.venue_id').fetchall()]); return
        if method=='POST' and path=='/api/lab_venues':
            b=json_body(h); cur=c.execute('INSERT INTO lab_venues(venue_name,venue_type,venue_location,venue_capacity) VALUES (?,?,?,?)',(b['name'],b.get('type','General Lab'),b.get('location','To be assigned'),int(b['capacity']))); vid=cur.lastrowid; c.execute('INSERT INTO lab_spaces(venue_id,space_number) VALUES (?,?)',(vid,'L-01')); c.commit(); send(h,201,one('SELECT * FROM lab_venues WHERE venue_id=?',(vid,))); return
        if method=='PATCH' and path.startswith('/api/lab_venues/'):
            vid=int(path.split('/')[-1]); c.execute("UPDATE lab_venues SET venue_status=CASE venue_status WHEN 'Available' THEN 'Closed' ELSE 'Available' END WHERE venue_id=?",(vid,)); c.commit(); send(h,200,{'ok':True}); return
        if method=='GET' and path=='/api/lab_spaces':
            send(h,200,[dict(x) for x in c.execute('SELECT s.*,v.venue_name venue_name FROM lab_spaces s JOIN lab_venues v ON v.venue_id=s.venue_id WHERE s.space_status != "Closed" ORDER BY v.venue_name,s.space_number').fetchall()]); return
        if method=='GET' and path=='/api/slot_bookings':
            send(h,200,[dict(x) for x in c.execute('SELECT r.*,v.venue_name venue_name,s.space_number FROM slot_bookings r JOIN lab_spaces s ON s.space_id=r.space_id JOIN lab_venues v ON v.venue_id=s.venue_id ORDER BY r.booking_id DESC').fetchall()]); return
        if method=='POST' and path=='/api/slot_bookings':
            b=json_body(h); allowed_slots={('08:00','10:00'),('10:00','12:00'),('12:00','14:00'),('14:00','16:00'),('16:00','18:00'),('18:00','20:00')}; slot=(b.get('start_time'),b.get('end_time'))
            if slot not in allowed_slots: send(h,400,{'error':'Invalid reservation time slot.'}); return
            clash=c.execute("SELECT COUNT(*) FROM slot_bookings WHERE space_id=? AND booking_date=? AND booking_status='Confirmed' AND NOT (end_time<=? OR start_time>=?)",(b['space_id'],b['booking_date'],b['start_time'],b['end_time'])).fetchone()[0]
            if clash: send(h,409,{'error':'This slot overlaps an existing confirmed reservation.'}); return
            sid=get_or_create_student(c,b['requester']); ref='BK-'+uuid.uuid4().hex[:4].upper(); c.execute('INSERT INTO slot_bookings(reference,user_id,requester,space_id,booking_date,start_time,end_time,purpose) VALUES (?,?,?,?,?,?,?,?)',(ref,sid,b['requester'],b['space_id'],b['booking_date'],b['start_time'],b['end_time'],b['purpose'])); c.commit(); send(h,201,{'reference':ref}); return
        if method=='PATCH' and path.startswith('/api/slot_bookings/'):
            rid=int(path.split('/')[-1]); b=json_body(h)
            action=b.get('action','cancel')
            if action=='checkin':
                c.execute("UPDATE slot_bookings SET checkedin_at=CURRENT_TIMESTAMP WHERE booking_id=? AND booking_status='Confirmed'",(rid,))
                c.execute("UPDATE lab_spaces SET space_status='Occupied' WHERE space_id=(SELECT space_id FROM slot_bookings WHERE booking_id=?)",(rid,))
            elif action=='checkout':
                c.execute("UPDATE slot_bookings SET checkout_at=CURRENT_TIMESTAMP,booking_status='Completed' WHERE booking_id=? AND booking_status='Confirmed'",(rid,))
                c.execute("UPDATE lab_spaces SET space_status='Available' WHERE space_id=(SELECT space_id FROM slot_bookings WHERE booking_id=?)",(rid,))
            else:
                c.execute("UPDATE slot_bookings SET booking_status='Cancelled' WHERE booking_id=?",(rid))
            c.commit(); broadcast_booking_status(c,rid); send(h,200,{'ok':True}); return
        if method=='GET' and path=='/api/equipment':
            send(h,200,[dict(x) for x in c.execute('SELECT * FROM equipment ORDER BY equipment_name').fetchall()]); return
        if method=='GET' and path=='/api/borrowing_requests':
            send(h,200,[dict(x) for x in c.execute('SELECT b.*,e.equipment_name equipment_name FROM borrowing_requests b JOIN equipment e ON e.equipment_id=b.equipment_id ORDER BY b.request_id DESC').fetchall()]); return
        if method=='POST' and path=='/api/borrowing_requests':
            b=json_body(h); q=int(b['quantity']); eq=c.execute('SELECT available_quantity FROM equipment WHERE equipment_id=?',(b['equipment_id'],)).fetchone()
            if not eq or q>eq[0]: send(h,409,{'error':'Quantity exceeds current availability.'}); return
            sid=get_or_create_student(c,b['student']); ref='BR-'+uuid.uuid4().hex[:4].upper(); c.execute('INSERT INTO borrowing_requests(reference,user_id,student,equipment_id,quantity,expected_return_at,request_status,pickup_at) VALUES (?,?,?,?,?,?,"Borrowed",CURRENT_TIMESTAMP)',(ref,sid,b['student'],b['equipment_id'],q,b['expected_return'])); bid=c.execute('SELECT request_id FROM borrowing_requests WHERE reference=?',(ref,)).fetchone()['id']; c.execute('UPDATE equipment SET available_quantity=available_quantity-? WHERE equipment_id=?',(q,b['equipment_id'])); c.commit(); broadcast_equipment_stock(c,b['equipment_id']); broadcast_borrowing_status(c,bid); send(h,201,{'reference':ref}); return
        if method=='PATCH' and path.startswith('/api/borrowing_requests/'):
            bid=int(path.split('/')[-1]); r=c.execute("SELECT equipment_id,quantity,request_status FROM borrowing_requests WHERE request_id=?",(bid,)).fetchone()
            if not r or r[2]!='Borrowed': send(h,400,{'error':'Borrowing is not active.'}); return
            b=json_body(h); condition=b.get('condition','Good'); notes=b.get('return_notes','Processed by Lab Technical Staff'); c.execute("INSERT INTO equipment_returns(request_id,equipment_condition,return_note) VALUES (?,?,?)",(bid,condition,notes)); c.execute("UPDATE borrowing_requests SET request_status='Returned',returned_at=CURRENT_TIMESTAMP,condition=?,return_notes=? WHERE request_id=?",(condition,notes,bid)); c.execute('UPDATE equipment SET available_quantity=available_quantity+?,equipment_availability_status=? WHERE equipment_id=?',(r[1],'Under Repair' if condition != 'Good' else 'Available',r[0])); c.commit(); broadcast_borrowing_status(c,bid); broadcast_equipment_stock(c,r[0]); send(h,200,{'ok':True}); return
        if method=='GET' and path=='/api/analytics':
            refresh_overdue(c)
            venues=[dict(x) for x in c.execute("SELECT v.venue_name,COUNT(s.space_id) spaces,COALESCE(SUM(CASE WHEN s.space_status='Available' THEN 1 ELSE 0 END),0) available_spaces,COALESCE(SUM(CASE WHEN s.space_status='Occupied' THEN 1 ELSE 0 END),0) occupied_spaces FROM lab_venues v LEFT JOIN lab_spaces s ON s.venue_id=v.venue_id GROUP BY v.venue_id ORDER BY v.venue_name").fetchall()]
            monthly=[dict(x) for x in c.execute("SELECT booking_date day,COUNT(*) bookings FROM slot_bookings WHERE booking_status!='Cancelled' GROUP BY booking_date ORDER BY booking_date DESC LIMIT 14").fetchall()]
            conditions=[dict(x) for x in c.execute("SELECT equipment_condition,COUNT(*) total FROM equipment_returns GROUP BY equipment_condition").fetchall()]
            send(h,200,{'venues':venues,'booking_trend':monthly,'return_conditions':conditions,'overdue':c.execute("SELECT COUNT(*) FROM borrowing_requests WHERE request_status='Overdue'").fetchone()[0]}); return
        if method=='GET' and path=='/api/violations':
            send(h,200,[dict(x) for x in c.execute("SELECT v.*,b.reference,b.student FROM violations v JOIN borrowing_requests b ON b.request_id=v.borrowing_request_id ORDER BY v.id DESC").fetchall()]); return
        if method=='GET' and path.startswith('/api/qr/'):
            ref=path.rsplit('/',1)[-1]
            b=c.execute("SELECT request_id AS id,reference,'borrowing' kind,request_status AS status FROM borrowing_requests WHERE reference=? UNION ALL SELECT booking_id AS id,reference,'booking' kind,booking_status AS status FROM slot_bookings WHERE reference=?",(ref,ref)).fetchone()
            if not b: send(h,404,{'error':'QR reference not found'}); return
            send(h,200,dict(b)); return
        if method=='POST' and path.startswith('/api/qr/'):
            ref=path.rsplit('/',1)[-1]; b=json_body(h); action=b.get('action')
            row=c.execute("SELECT booking_id,space_id FROM slot_bookings WHERE reference=?",(ref,)).fetchone()
            if row:
                if action=='checkin': c.execute("UPDATE slot_bookings SET checkedin_at=CURRENT_TIMESTAMP WHERE booking_id=? AND booking_status='Confirmed'",(row['id'],)); c.execute("UPDATE lab_spaces SET space_status='Occupied' WHERE space_id=?",(row['space_id'],))
                elif action=='checkout': c.execute("UPDATE slot_bookings SET checkout_at=CURRENT_TIMESTAMP,booking_status='Completed' WHERE booking_id=?",(row['id'],)); c.execute("UPDATE lab_spaces SET space_status='Available' WHERE space_id=?",(row['space_id'],))
                else: send(h,400,{'error':'Unsupported booking QR action'}); return
                c.commit(); broadcast_booking_status(c,row['id']); send(h,200,{'ok':True,'kind':'booking','reference':ref,'action':action}); return
            row=c.execute("SELECT request_id,request_status,equipment_id,quantity FROM borrowing_requests WHERE reference=?",(ref,)).fetchone()
            if row:
                if action=='checkout':
                    if row['status']!='Approved': send(h,409,{'error':f'Cannot checkout borrowing while status is {row["status"]}'}); return
                    # Units were already reserved at approval time; only legacy
                    # requests (stock_reserved=0) still need to take stock here.
                    reserved=c.execute('SELECT stock_reserved FROM borrowing_requests WHERE request_id=?',(row['id'],)).fetchone()
                    if not (reserved and reserved[0]):
                        available=c.execute('SELECT available_quantity FROM equipment WHERE equipment_id=?',(row['equipment_id'],)).fetchone()
                        if not available or available['available_quantity']<row['quantity']: send(h,409,{'error':'Equipment quantity is no longer available'}); return
                        c.execute('UPDATE equipment SET available_quantity=available_quantity-? WHERE equipment_id=?',(row['quantity'],row['equipment_id'])); c.execute('UPDATE borrowing_requests SET stock_reserved=1 WHERE request_id=?',(row['id'],))
                    c.execute("UPDATE borrowing_requests SET request_status='Borrowed',pickup_at=CURRENT_TIMESTAMP WHERE request_id=?",(row['id'],)); c.commit(); broadcast_borrowing_status(c,row['id']); broadcast_equipment_stock(c,row['equipment_id']); send(h,200,{'ok':True,'kind':'borrowing','reference':ref,'action':action,'status':'Borrowed'}); return
                if action!='return': send(h,400,{'error':'Use checkout or return for borrowing QR'}); return
                if row['status'] not in ('Borrowed','Overdue'): send(h,409,{'error':f'Cannot return borrowing while status is {row["status"]}'}); return
                condition=b.get('condition','Good'); notes=b.get('return_notes','Processed by Lab Technical Staff'); c.execute("INSERT INTO equipment_returns(request_id,equipment_condition,return_note) VALUES (?,?,?)",(row['id'],condition,notes)); c.execute("UPDATE borrowing_requests SET request_status='Returned',returned_at=CURRENT_TIMESTAMP,condition=?,return_notes=? WHERE request_id=?",(condition,notes,row['id']))
                # Only give units back if this request actually reserved them, otherwise
                # a legacy request would inflate stock that was never taken.
                reserved=c.execute('SELECT stock_reserved FROM borrowing_requests WHERE request_id=?',(row['id'],)).fetchone()
                if reserved and reserved[0]:
                    c.execute("UPDATE equipment SET available_quantity=available_quantity+?,equipment_availability_status=? WHERE equipment_id=?",(row['quantity'],'Under Repair' if condition!='Good' else 'Available',row['equipment_id'])); c.execute('UPDATE borrowing_requests SET stock_reserved=0 WHERE request_id=?',(row['id'],))
                if condition!='Good':
                    c.execute("INSERT INTO violations(borrowing_request_id,violation_type,description) VALUES (?,?,?)",(row['id'],condition,notes))
                    from backend.module4_routes import record_violation_penalty
                    record_violation_penalty(c,row['id'],condition,notes,h)
                c.commit(); broadcast_borrowing_status(c,row['id']); broadcast_equipment_stock(c,row['equipment_id']); send(h,200,{'ok':True,'kind':'borrowing','reference':ref,'action':'return','condition':condition,'status':'Returned'}); return
            send(h,404,{'error':'QR reference not found'}); return
        if method=='POST' and path=='/api/lab_spaces':
            b=json_body(h); c.execute('INSERT INTO lab_spaces(venue_id,space_number,space_type) VALUES (?,?,?)',(int(b['venue_id']),b['space_number'],b.get('space_type','Standard'))); c.commit(); send(h,201,{'ok':True}); return
        if method=='PATCH' and path.startswith('/api/lab_spaces/'):
            sid=int(path.rsplit('/',1)[-1]); b=json_body(h); status=b.get('status','Available'); c.execute('UPDATE lab_spaces SET space_status=? WHERE space_id=?',(status,sid)); c.commit(); send(h,200,{'ok':True}); return
        send(h,404,{'error':'Not found'})
    except (KeyError, ValueError, sqlite3.IntegrityError, sqlite3.OperationalError) as e:
        c.rollback()
        try: send(h,400,{'error':str(e)})
        except OSError: pass
    except Exception:
        c.rollback()
        try: send(h,500,{'error':'Internal server error.'})
        except OSError: pass
    finally: c.close()

class Handler(SimpleHTTPRequestHandler):
    # SimpleHTTPRequestHandler defaults to HTTP/1.0, which closes the socket
    # after every response: 25 script + 10 css requests meant 35 TCP handshakes
    # and no keep-alive reuse. HTTP/1.1 keeps the connection and pipelines.
    protocol_version = 'HTTP/1.1'

    def do_GET(self):
        path=urlparse(self.path).path
        if path == '/ws' and self.headers.get('Upgrade','').lower() == 'websocket':
            key=self.headers.get('Sec-WebSocket-Key','')
            accept=base64.b64encode(hashlib.sha1((key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode()).digest()).decode()
            self.send_response(101,'Switching Protocols'); self.send_header('Upgrade','websocket'); self.send_header('Connection','Upgrade'); self.send_header('Sec-WebSocket-Accept',accept); self.end_headers(); self.close_connection=False
            with WS_LOCK: WS_CLIENTS.add(self.connection)
            self.connection.sendall(ws_frame({'type':'connected','clients':len(WS_CLIENTS)}))
            threading.Thread(target=websocket_loop,args=(self.connection,),daemon=True).start(); return
        if path.startswith('/api/'): api(self,'GET',self.path)
        else: super().do_GET()
    def do_POST(self): api(self,'POST',urlparse(self.path).path) if self.path.startswith('/api/') else send(self,404,{'error':'Not found'})
    def do_PATCH(self): api(self,'PATCH',urlparse(self.path).path) if self.path.startswith('/api/') else send(self,404,{'error':'Not found'})
    def do_DELETE(self): api(self,'DELETE',urlparse(self.path).path) if self.path.startswith('/api/') else send(self,404,{'error':'Not found'})
    def end_headers(self):
        # Static assets are content-versioned: the bundles carry a hash in the
        # filename (bundle-<hash>.css, inline-overrides-<hash>.css) and the
        # vendor copy is pinned by version, so they can be cached immutably.
        # Only the HTML shell has to revalidate.
        path = urlparse(self.path).path
        if path.endswith(('.js', '.css')):
            self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
        elif path.startswith('/vendor/'):
            self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
        elif path.startswith('/assets/fonts/'):
            self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
        elif path.startswith('/assets/'):
            self.send_header('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=604800')
        elif path == '/' or path.endswith('.html'):
            self.send_header('Cache-Control', 'no-cache, must-revalidate')
        super().end_headers()

    def log_message(self,*args): pass

if __name__=='__main__':
    init_db()
    # one connection just to switch the file to WAL before serving
    _warm=db(); _warm.execute('PRAGMA journal_mode = WAL').fetchone(); _warm.close()
    print(f'MyFKLab running at http://127.0.0.1:{PORT}')
    ThreadingHTTPServer(('0.0.0.0',PORT),Handler).serve_forever()
