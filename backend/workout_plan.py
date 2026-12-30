"""The workout plan, read from workout_plan.json (also imported by frontend/src/workoutPlan.js)."""
import json
import os
from datetime import date

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "workout_plan.json"), encoding="utf-8") as f:
    PLAN = json.load(f)

PLAN_START = date.fromisoformat(PLAN["start"])


def plan_week(d):
    """Plan week for a date, held at week 1 before the start and the last week after the end."""
    return min(PLAN["weeks"], max(1, (d - PLAN_START).days // 7 + 1))


def session_for(d):
    """The session for a date: title, short, goal and exercises (empty on a rest day)."""
    week = plan_week(d)
    block = next(b for b in PLAN["blocks"] if week <= b["lastWeek"])
    session = PLAN["splits"][block["split"]].get(str(d.weekday()))
    if not session:
        return dict(PLAN["rest"])
    return {
        **session,
        "goal": block["goal"],
        "exercises": [line.format(**block["vars"]) for line in session["exercises"]],
    }
