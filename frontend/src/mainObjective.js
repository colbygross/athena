// The "marked quest": the one thing to do right now.
const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };
const rank = (task) => PRIORITY_RANK[task.priority] ?? 1;
const localTime = (value) => (value || '').replace('T', ' ').slice(0, 16);

// Highest priority first, then the closest due date (undated last), then oldest.
const compareTasks = (a, b) =>
  rank(a) - rank(b)
  || (a.due_date || '9999').localeCompare(b.due_date || '9999')
  || a.id - b.id;

/**
 * The top task that can be worked on now; with none, the next event to wait for.
 * `now` is a local 'YYYY-MM-DD HH:MM'.
 */
export function getMainObjective(tasks, events, now) {
  const [task] = (tasks || [])
    .filter(t => t.status === 'pending' && !t.is_blocked)
    .sort(compareTasks);
  if (task) return { type: 'task', task };

  const [event] = (events || [])
    // A date with no time lasts until the end of that day.
    .filter(ev => {
      const end = localTime(ev.end_time || ev.start_time);
      return end.length === 10 ? end >= now.slice(0, 10) : end > now;
    })
    .sort((a, b) => localTime(a.start_time).localeCompare(localTime(b.start_time)));
  return event ? { type: 'event', event } : null;
}
