"""Live view of myfklab.db: prints every row that changed while you use the app.

Why this file exists: SQLite has no change feed you can subscribe to from the
outside, and the app writes from many request threads. So we poll
PRAGMA data_version, which only moves when another connection commits, then
re-read the tables and print the exact row diff. Reads are read-only, so the
server keeps working while you watch.

Usage (from the project root, while server.py runs):
    python scripts/watch_db.py                 # watch all tables
    python scripts/watch_db.py --tables users,equipment --interval 0.5
    python scripts/watch_db.py --once          # snapshot, then exit
"""
import argparse
import datetime
import os
import sqlite3
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_DB = os.path.join(ROOT, "myfklab.db")
# Tables people actually change by hand; extend with --tables when needed.
BUSY_TABLES = [
    "users", "students", "equipment", "lab_venues", "lab_spaces",
    "slot_bookings", "borrowing_requests", "penalties", "violations",
    "penalty_rules", "notifications", "audit_logs",
]
MAX_ROWS_PER_CHANGE = 6   # keep long deletes readable
MAX_CELL = 60            # truncate wide values


def connect(path):
    conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


def tables(conn):
    return [r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]


def primary_key(conn, table):
    for row in conn.execute(f"PRAGMA table_info({table})"):
        if row["pk"]:
            return row["name"]
    return "rowid"


def snapshot(conn, table):
    pk = primary_key(conn, table)
    rows = {}
    for row in conn.execute(f"SELECT rowid AS _rowid, * FROM {table}"):
        rows[row["_rowid"]] = (row[pk], dict(row))
    return rows


def fmt(value):
    if value is None:
        return "NULL"
    if isinstance(value, bytes):
        return f"<blob {len(value)} bytes>"
    text = str(value).replace("\n", "\\n")
    return text if len(text) <= MAX_CELL else text[:MAX_CELL - 1] + "…"


def describe(table, pk, payload):
    shown = ", ".join(f"{k}={fmt(v)}" for k, v in list(payload.items())[:4] if k != "_rowid")
    return f"{table}[{fmt(pk)}] {shown}"


def diff(old, new, table, pk_name, limit=MAX_ROWS_PER_CHANGE):
    out = []
    added = [k for k in new if k not in old]
    removed = [k for k in old if k not in new]
    for key in added[:limit]:
        out.append(("ADDED", describe(table, new[key][0], new[key][1])))
    extra_added = len(added) - min(len(added), limit)
    if extra_added > 0:
        out.append(("ADDED", f"{table}: {extra_added} more rows"))
    for key in removed[:limit]:
        out.append(("DELETED", describe(table, old[key][0], old[key][1])))
    extra_removed = len(removed) - min(len(removed), limit)
    if extra_removed > 0:
        out.append(("DELETED", f"{table}: {extra_removed} more rows"))
    changed = 0
    for key in new:
        if key in old and new[key][1] != old[key][1]:
            before, after = old[key][1], new[key][1]
            fields = [k for k in after if k != "_rowid" and before.get(k) != after.get(k)]
            if not fields:
                continue
            changed += 1
            if changed <= limit:
                detail = ", ".join(f"{k}: {fmt(before.get(k))} -> {fmt(after.get(k))}" for k in fields[:3])
                # rows are usually soft deleted (deleted_at set) rather than removed
                soft = before.get("deleted_at") is None and after.get("deleted_at") is not None
                out.append(("DELETED" if soft else "UPDATED", f"{table}[{fmt(new[key][0])}] {detail}"))
    if changed > limit:
        out.append(("UPDATED", f"{table}: {changed - limit} more rows"))
    return out


def stamp():
    return datetime.datetime.now().strftime("%H:%M:%S")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--tables", help="comma separated subset, default: the busy tables")
    ap.add_argument("--interval", type=float, default=1.0, help="poll seconds (default 1.0)")
    ap.add_argument("--once", action="store_true", help="print a snapshot and exit")
    args = ap.parse_args()

    if not os.path.exists(args.db):
        sys.exit(f"database not found: {args.db}")
    conn = connect(args.db)
    wanted = [t.strip() for t in args.tables.split(",")] if args.tables else BUSY_TABLES
    available = set(tables(conn))
    watched = [t for t in wanted if t in available]
    missing = [t for t in wanted if t not in available]
    if missing:
        print(f"skip (not in db): {', '.join(missing)}")

    pks = {t: primary_key(conn, t) for t in watched}
    state = {t: snapshot(conn, t) for t in watched}
    last_version = conn.execute("PRAGMA data_version").fetchone()[0]

    if args.once:
        for t in watched:
            print(f"{t}: {len(state[t])} rows")
        return

    print(f"watching {args.db}")
    print(f"tables: {', '.join(watched)} · poll {args.interval}s · Ctrl+C to stop\n")
    try:
        while True:
            time.sleep(args.interval)
            # data_version only moves when ANOTHER connection commits, and it
            # also covers in-place UPDATEs that row counts would miss
            version = conn.execute("PRAGMA data_version").fetchone()[0]
            if version == last_version:
                continue
            last_version = version
            for t in watched:
                fresh = snapshot(conn, t)
                for kind, line in diff(state[t], fresh, t, pks[t]):
                    print(f"{stamp()}  {kind:<7} {line}")
                state[t] = fresh
    except KeyboardInterrupt:
        print("\nstopped")
    except sqlite3.OperationalError as exc:
        sys.exit(f"database error: {exc}")


if __name__ == "__main__":
    main()
