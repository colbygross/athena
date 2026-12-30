"""The Health page (workoutPlan.js) and the daily brief must show the same session for a day."""
import json
import shutil
import subprocess
from datetime import date, timedelta
from pathlib import Path

import pytest

import agent
import database
import workout_plan

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.skipif(not shutil.which("node"), reason="node not installed")
def test_frontend_and_backend_agree_for_every_plan_day():
    script = (
        "const m = await import('./frontend/src/workoutPlan.js');"
        "console.log(JSON.stringify(Array.from({length: m.PLAN_WEEKS}, (_, i) => m.getWeekSchedule(i + 1))));"
    )
    out = subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT,
                         capture_output=True, text=True, check=True).stdout
    for w, days in enumerate(json.loads(out)):
        for i, shown in enumerate(days):
            shown.pop("dayName")
            assert shown == workout_plan.session_for(workout_plan.PLAN_START + timedelta(weeks=w, days=i))


@pytest.mark.parametrize("day, title", [
    (date(2026, 12, 2), "Full Body B"),   # week 1 Wednesday
    (date(2026, 12, 30), "Rest"),         # week 5 Wednesday: the split has changed
    (date(2027, 1, 4), "Upper A"),
])
def test_daily_brief_uses_the_plan_not_the_vault_note(monkeypatch, tmp_path, day, title):
    monkeypatch.setattr(database, "DB_PATH", str(tmp_path / "test.db"))
    database.init_db()
    monkeypatch.setattr(agent, "VAULT_DIR", str(tmp_path))
    note = tmp_path / "02_Areas" / "Fitness" / "Workout_Routine.md"
    note.parent.mkdir(parents=True)
    note.write_text("### Monday\n- Stale Squat\n### Wednesday\n- Stale Deadlift\n")

    agent.generate_daily_brief(day.isoformat())

    brief = (tmp_path / "Daily_Briefs" / f"Daily_Brief_{day.isoformat()}.md").read_text()
    section = brief.split("Workout Routine\n", 1)[1]
    assert f"**Routine**: {title}\n" in section
    listed = [line[6:] for line in section.splitlines() if line.startswith("- [ ] ")]
    assert listed == workout_plan.session_for(day)["exercises"]
    assert "Stale" not in brief
