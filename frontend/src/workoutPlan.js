// 16-week return-to-lifting plan. Mirrors 02_Areas/Fitness/Workout_Routine.md in the vault.
export const PLAN_WEEKS = 16;
const PLAN_START = Date.UTC(2026, 10, 30); // Monday, Nov 30 2026
const DAY_MS = 86400000;
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export const localDateString = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Plan week for a local date, held at week 1 before the start and week 16 after the end.
export const getPlanWeek = (d = new Date()) => {
  const days = Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - PLAN_START) / DAY_MS);
  return Math.min(PLAN_WEEKS, Math.max(1, Math.floor(days / 7) + 1));
};

export const phases = [
  {
    weeks: 'Weeks 1–4',
    dates: 'Nov 30 – Dec 27',
    name: 'Foundation: 3-day full body',
    effort: 'Weeks 1–2: 2 sets of everything, 3–4 RIR. Weeks 3–4: 3 sets on the first three lifts, 2–3 RIR.'
  },
  {
    weeks: 'Weeks 5–10',
    dates: 'Dec 28 – Feb 7',
    name: 'Rebound: 4-day upper/lower',
    effort: 'Compounds 2–3 RIR, isolations 1–2 RIR. From week 9, add one set a week on priority muscles only if soreness clears before that workout.'
  },
  {
    weeks: 'Weeks 11–16',
    dates: 'Feb 8 – Mar 21',
    name: 'Peak: 4-day upper/lower',
    effort: '1–2 RIR and 4–8 reps on primary lifts. Keep heavy barbell lifts at 2 RIR; the last set of safe isolations can reach 0–1. Stay at 10–14 weekly sets per muscle, or up to 16 on one or two priorities.'
  }
];

export const getPhaseIndex = (week) => (week <= 4 ? 0 : week <= 10 ? 1 : 2);

const fullBody = (week) => {
  const top = week <= 2 ? 2 : 3;
  const optional = week <= 2 ? '2 × 12–15' : '2 × 12–15 (optional 3rd set)';
  const goal = `${week <= 2 ? '3–4' : '2–3'} RIR. Lower compounds over 3 seconds. Rest 2–3 min on compounds, 90 sec on isolations.`;
  return {
    0: {
      title: 'Full Body A', short: 'Full A', goal, exercises: [
        `Barbell Back Squat: ${top} × 6–8`,
        `Flat Barbell or DB Bench Press: ${top} × 6–8`,
        `Chest-Supported Row: ${top} × 8–10`,
        'Romanian Deadlift: 2 × 8–10',
        `Lateral Raise: ${optional}`,
        `Standing Calf Raise: ${optional}`
      ]
    },
    2: {
      title: 'Full Body B', short: 'Full B', goal, exercises: [
        `Trap-Bar or Conventional Deadlift: ${top} × 5–6`,
        `Overhead Barbell or DB Press: ${top} × 6–8`,
        `Lat Pulldown: ${top} × 8–10`,
        'Bulgarian Split Squat: 2 × 8–10 per leg',
        'Superset, Cable Triceps Pushdown + DB Curl: 2 × 10–12 each'
      ]
    },
    4: {
      title: 'Full Body C', short: 'Full C', goal, exercises: [
        `Leg Press or Front Squat: ${top} × 8–10`,
        `Incline Dumbbell Press: ${top} × 8–10`,
        `Seated Cable Row: ${top} × 10–12`,
        'Seated Leg Curl: 2 × 10–12',
        `Lateral Raise: ${optional}`,
        `Standing Calf Raise: ${optional}`
      ]
    }
  };
};

const upperLower = (week) => {
  const primary = week <= 10 ? '3 × 5–8' : '3 × 4–8';
  const goal = week <= 10
    ? 'Compounds 2–3 RIR, isolations 1–2 RIR. Rest 2–3 min on compounds, 90 sec on isolations.'
    : '1–2 RIR, heavy barbell lifts at 2. Rest 2–3 min on compounds, 90 sec on isolations.';
  return {
    0: {
      title: 'Upper A', short: 'Upper A', goal, exercises: [
        `Flat Barbell or DB Bench Press: ${primary}`,
        'Chest-Supported Row: 3 × 8–10',
        'Seated DB Shoulder Press: 3 × 8–10',
        'Lat Pulldown: 3 × 8–12',
        'Lateral Raise: 3 × 12–15',
        'Overhead Cable Triceps Extension: 3 × 10–12'
      ]
    },
    1: {
      title: 'Lower A', short: 'Lower A', goal, exercises: [
        `Back Squat or Hack Squat: ${primary}`,
        'Romanian Deadlift: 3 × 6–8',
        'Leg Extension: 3 × 10–12',
        'Seated Leg Curl: 2 × 10–12',
        'Standing Calf Raise: 3 × 10–15'
      ]
    },
    3: {
      title: 'Upper B', short: 'Upper B', goal, exercises: [
        'Incline Dumbbell Press: 3 × 8–10',
        'Pull-Up or Neutral Pulldown: 3 × 8–10',
        'Cable Flye: 3 × 10–15',
        'Single-Arm Cable or DB Row: 3 × 10–12',
        'Face Pull or Reverse Pec Deck: 3 × 12–15',
        'Cable Lateral Raise: 3 × 12–15',
        'Incline DB Curl: 3 × 10–12',
        'Cable Triceps Pushdown: 2 × 10–12'
      ]
    },
    4: {
      title: 'Lower B', short: 'Lower B', goal, exercises: [
        'Leg Press: 3 × 8–12',
        'Hip Thrust or 45° Back Extension: 3 × 8–12',
        'Lying or Seated Leg Curl: 3 × 10–12',
        'Bulgarian Split Squat: 2 × 8–10 per leg',
        'Seated or Standing Calf Raise: 3 × 12–15'
      ]
    }
  };
};

export const getWeekSchedule = (week) => {
  const sessions = week <= 4 ? fullBody(week) : upperLower(week);
  return DAY_NAMES.map((dayName, i) => ({
    dayName,
    ...(sessions[i] || { title: 'Rest', short: 'Rest', goal: 'Recover for the next session.', exercises: [] })
  }));
};

// The session logged on a local date ('YYYY-MM-DD'), preferring a lift. Null if nothing was logged.
export const findLoggedSession = (logs, date) => {
  const sameDay = (logs || []).filter(l => l.date === date);
  return sameDay.find(l => l.activity_type === 'lift') || sameDay[0] || null;
};

// Exercises listed after "Completed:" in a logged session's notes.
export const completedFromNotes = (notes) => {
  const m = (notes || '').match(/Completed:\s*(.*?)\.?$/);
  return m ? m[1].split(' | ').filter(Boolean) : [];
};
