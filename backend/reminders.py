"""Scheduled reminders: a morning task digest and a nudge when today's workout isn't logged.

`check()` runs every minute inside athena-prod (see main.py). Each reminder fires once per
day inside its window; what was sent is recorded in notifications_sent so restarts don't
repeat it, and a server that was down for the whole window simply skips that reminder.
"""
import asyncio
import os
from datetime import date, datetime, time, timedelta

import notify
import privacy
from database import get_db_connection

# 16-week return-to-lifting plan; mirrors frontend/src/workoutPlan.js.
PLAN_START = date(2026, 11, 30)
PLAN_WEEKS = 16
FULL_BODY = {0: "Full Body A", 2: "Full Body B", 4: "Full Body C"}
UPPER_LOWER = {0: "Upper A", 1: "Lower A", 3: "Upper B", 4: "Lower B"}

DIGEST_LIMIT = 6


def _time(env, default):
    h, m = os.environ.get(env, default).split(":")
    return time(int(h), int(m))


def windows():
    """(name, start, end) for each reminder, from NOTIFY_* settings."""
    digest = _time("NOTIFY_DIGEST_TIME", "08:00")
    workout = _time("NOTIFY_WORKOUT_TIME", "17:30")
    late = _time("NOTIFY_WORKOUT_LATE_TIME", "20:30")
    return [
        ("digest", digest, time(12, 0)),
        ("workout", workout, late),
        ("workout-late", late, time(23, 0)),
    ]


def plan_week(d):
    return min(PLAN_WEEKS, max(1, (d - PLAN_START).days // 7 + 1))


def workout_for(d):
    """Today's session title, or None on a rest day."""
    sessions = FULL_BODY if plan_week(d) <= 4 else UPPER_LOWER
    return sessions.get(d.weekday())


def _task_digest(conn, today):
    rows = conn.execute(
        "SELECT title, due_date, source_file FROM tasks WHERE status = 'pending' "
        "AND due_date IS NOT NULL AND due_date <= ? "
        "ORDER BY due_date < ? DESC, CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, due_date",
        (today, today),
    ).fetchall()
    if not rows:
        return None
    private_notes = privacy.private_note_paths()
    overdue = sum(1 for r in rows if r["due_date"] < today)
    due = len(rows) - overdue
    title = " • ".join(p for p in (due and f"{due} due today", overdue and f"{overdue} overdue") if p)
    lines = []
    for r in rows[:DIGEST_LIMIT]:
        # Tasks from private notes stay off the lock screen.
        name = "Private task" if privacy.task_is_private(r["source_file"], private_notes) else r["title"]
        lines.append(f"{'⚠️ ' if r['due_date'] < today else '• '}{name}")
    if len(rows) > DIGEST_LIMIT:
        lines.append(f"+{len(rows) - DIGEST_LIMIT} more")
    return {"topic": notify.TOPIC, "title": title, "message": "\n".join(lines),
            "priority": 4 if overdue else 3, "tags": ["clipboard"]}


def _workout_nudge(conn, today_date, late):
    session = workout_for(today_date)
    if not session:
        return None
    logged = conn.execute("SELECT 1 FROM fitness_logs WHERE date = ? LIMIT 1", (today_date.isoformat(),)).fetchone()
    if logged:
        return None
    message = "Still time tonight. Bad day? Do the first two lifts; it counts." if late \
        else "Not logged yet. Log it in Health when you're done."
    return {"topic": notify.TOPIC, "title": f"{session} not done", "message": message,
            "priority": 4, "tags": ["muscle"]}


def due(conn, now):
    """Reminders that should go out at `now`: list of (key, payload). Doesn't send."""
    today = now.date().isoformat()
    sent = {r["key"] for r in conn.execute("SELECT key FROM notifications_sent WHERE key LIKE ?", (f"{today}:%",))}
    out = []
    for name, start, end in windows():
        key = f"{today}:{name}"
        if key in sent or not (start <= now.time() < end):
            continue
        if name == "digest":
            payload = _task_digest(conn, today)
        else:
            # Only one workout nudge per window; the late one also skips if the first was missed.
            payload = _workout_nudge(conn, now.date(), late=name == "workout-late")
        out.append((key, payload))
    return out


def check(now=None):
    """Send whatever is due. Reminders with nothing to say are still marked done for the day."""
    if not notify.enabled():
        return []
    now = now or datetime.now()
    conn = get_db_connection()
    sent = []
    try:
        for key, payload in due(conn, now):
            if payload:
                notify.send(**payload)
                sent.append(key)
            conn.execute("INSERT OR IGNORE INTO notifications_sent (key, sent_at) VALUES (?, ?)",
                         (key, now.isoformat(timespec="seconds")))
            conn.commit()
        # Keep a month of history.
        cutoff = (now.date() - timedelta(days=30)).isoformat()
        conn.execute("DELETE FROM notifications_sent WHERE key < ?", (cutoff,))
        conn.commit()
    finally:
        conn.close()
    return sent


async def run_forever(interval=60):
    while True:
        try:
            await asyncio.to_thread(check)
        except Exception as e:  # never let a bad send stop the loop
            print(f"Reminder check failed: {e}")
        await asyncio.sleep(interval)


async def run_google_sync_forever(interval=900):
    """Pull Google Calendar into Athena every `interval` seconds (default 15 minutes)."""
    import agent
    while True:
        await asyncio.sleep(interval)
        try:
            await asyncio.to_thread(agent.sync_google_calendar_to_db)
        except agent.GoogleCalendarNotConnected:
            pass  # not connected yet; nothing to sync
        except Exception as e:  # never let a failed sync stop the loop
            print(f"Google Calendar sync failed: {e}")
