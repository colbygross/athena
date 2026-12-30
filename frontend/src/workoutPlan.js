// 16-week return-to-lifting plan. The data lives in backend/workout_plan.json so the
// daily brief and reminders show the same sessions as the app.
import plan from '../../backend/workout_plan.json' with { type: 'json' };

export const PLAN_WEEKS = plan.weeks;
const PLAN_START = Date.parse(plan.start); // a Monday, at UTC midnight
const DAY_MS = 86400000;
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export const localDateString = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Plan week for a local date, held at week 1 before the start and week 16 after the end.
export const getPlanWeek = (d = new Date()) => {
  const days = Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - PLAN_START) / DAY_MS);
  return Math.min(PLAN_WEEKS, Math.max(1, Math.floor(days / 7) + 1));
};

export const phases = plan.phases;

export const getPhaseIndex = (week) => phases.findIndex(p => week <= p.lastWeek);

export const getWeekSchedule = (week) => {
  const block = plan.blocks.find(b => week <= b.lastWeek);
  const fill = (line) => line.replace(/\{(\w+)\}/g, (_, key) => block.vars[key]);
  return DAY_NAMES.map((dayName, i) => {
    const session = plan.splits[block.split][i];
    return session
      ? { dayName, ...session, goal: block.goal, exercises: session.exercises.map(fill) }
      : { dayName, ...plan.rest };
  });
};

// Today's (or any local date's) planned session.
export const getSession = (d = new Date()) => getWeekSchedule(getPlanWeek(d))[(d.getDay() + 6) % 7];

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
