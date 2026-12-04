import os
from datetime import date, datetime

import pytest

import database
import notify
import privacy
import reminders

TEST_DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "test_reminders.db")

FRI = date(2026, 12, 4)    # week 1, Full Body C
SAT = date(2026, 12, 5)    # rest day
MON_W5 = date(2026, 12, 28)  # week 5, Upper A


@pytest.fixture(autouse=True)
def db(monkeypatch):
    monkeypatch.setattr(database, "DB_PATH", TEST_DB_PATH)
    monkeypatch.setenv("NTFY_TOKEN", "tk_test")
    monkeypatch.setattr(privacy, "private_note_paths", lambda: {"Private/secret.md"})
    database.init_db()
    sent = []
    monkeypatch.setattr(notify, "send", lambda **kw: sent.append(kw))
    yield sent
    for suffix in ("", "-wal", "-shm"):
        if os.path.exists(TEST_DB_PATH + suffix):
            os.remove(TEST_DB_PATH + suffix)


def _exec(sql, *args):
    conn = database.get_db_connection()
    conn.execute(sql, args)
    conn.commit()
    conn.close()


def at(d, hh, mm):
    return datetime(d.year, d.month, d.day, hh, mm)


def test_workout_schedule():
    assert reminders.workout_for(FRI) == "Full Body C"
    assert reminders.workout_for(SAT) is None
    assert reminders.workout_for(MON_W5) == "Upper A"
    assert reminders.workout_for(date(2027, 6, 1)) == "Lower A"  # held at week 16


def test_workout_nudge_when_not_logged(db):
    assert reminders.check(at(FRI, 17, 29)) == []
    assert reminders.check(at(FRI, 17, 30)) == ["2026-12-04:workout"]
    assert db[0]["title"] == "Full Body C not done"
    # Once per window.
    assert reminders.check(at(FRI, 18, 0)) == []
    assert reminders.check(at(FRI, 20, 45)) == ["2026-12-04:workout-late"]


def test_no_workout_nudge_once_logged_or_rest_day(db):
    _exec("INSERT INTO fitness_logs (date, activity_type, duration_minutes) VALUES (?, 'lift', 50)", FRI.isoformat())
    assert reminders.check(at(FRI, 17, 30)) == []
    assert reminders.check(at(SAT, 17, 30)) == []
    assert db == []


def test_task_digest_masks_private_and_counts(db):
    _exec("INSERT INTO tasks (title, due_date) VALUES ('Pay rent', ?)", "2026-12-04")
    _exec("INSERT INTO tasks (title, due_date) VALUES ('Old thing', ?)", "2026-12-01")
    _exec("INSERT INTO tasks (title, due_date, source_file) VALUES ('Secret', ?, 'Private/secret.md')", "2026-12-04")
    _exec("INSERT INTO tasks (title, due_date) VALUES ('Next week', ?)", "2026-12-10")
    _exec("INSERT INTO tasks (title, due_date, status) VALUES ('Done', ?, 'completed')", "2026-12-04")

    assert reminders.check(at(FRI, 8, 0)) == ["2026-12-04:digest"]
    msg = db[0]
    assert msg["title"] == "2 due today • 1 overdue"
    assert msg["message"].splitlines()[0] == "⚠️ Old thing"
    assert "Private task" in msg["message"] and "Secret" not in msg["message"]
    assert "Next week" not in msg["message"] and "Done" not in msg["message"]


def test_digest_skipped_after_window_and_when_empty(db):
    assert reminders.check(at(FRI, 8, 0)) == []  # nothing due: marked done, nothing sent
    _exec("INSERT INTO tasks (title, due_date) VALUES ('Pay rent', ?)", "2026-12-04")
    assert reminders.check(at(FRI, 9, 0)) == []
    assert reminders.check(at(SAT, 12, 30)) == []  # past the morning window
    assert db == []


def test_disabled_without_token(db, monkeypatch):
    monkeypatch.delenv("NTFY_TOKEN")
    assert reminders.check(at(FRI, 17, 30)) == []
    assert db == []
