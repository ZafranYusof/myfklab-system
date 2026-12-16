"""Shared SQLite connection for MyFKLab backend modules."""
import os
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, "myfklab.db")


def connect():
    # timeout: wait for a writer (another tab, a DB GUI) instead of failing at once
    connection = sqlite3.connect(DB, timeout=30)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA busy_timeout = 30000")
    try:
        # WAL: readers never block on a writer, so browsing the DB in a GUI while
        # the app runs no longer causes "database is locked"
        connection.execute("PRAGMA journal_mode = WAL")
    except sqlite3.OperationalError:
        pass  # read-only media, or another process holds an exclusive lock
    return connection


def rows(sql, args=()):
    connection = connect()
    try:
        return [dict(row) for row in connection.execute(sql, args).fetchall()]
    finally:
        connection.close()
