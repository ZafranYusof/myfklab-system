"""Shared SQLite connection for MyFKLab backend modules."""
import os
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, "myfklab.db")


def connect():
    connection = sqlite3.connect(DB)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


def rows(sql, args=()):
    connection = connect()
    try:
        return [dict(row) for row in connection.execute(sql, args).fetchall()]
    finally:
        connection.close()
