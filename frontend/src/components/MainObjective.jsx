import { useEffect, useState } from 'react';
import { formatLocalDate } from '../constants';
import { getMainObjective } from '../mainObjective';

const dayLabel = (day, today) => {
  if (day === today) return 'today';
  return new Date(`${day}T00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
};

function MainObjective({ tasks, events, toggleTask }) {
  // Re-render each minute so a finished event hands over to the next one.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const today = formatLocalDate(now);
  const objective = getMainObjective(tasks, events, `${today} ${now.toTimeString().slice(0, 5)}`);
  if (!objective) return null;

  const { task, event } = objective;
  let title;
  let meta;
  let overdue = false;

  if (task) {
    overdue = Boolean(task.due_date) && task.due_date < today;
    title = task.title;
    meta = [
      task.due_date && `${overdue ? 'Overdue, due' : 'Due'} ${dayLabel(task.due_date, today)}`,
      `${task.priority || 'medium'} priority`,
    ].filter(Boolean).join(' • ');
  } else {
    const start = event.start_time.replace('T', ' ');
    title = `Wait for ${event.title}`;
    const allDay = start.slice(11, 16) === '00:00' && (event.end_time || '').slice(11, 16) === '23:59';
    meta = [dayLabel(start.slice(0, 10), today), !allDay && start.slice(11, 16)].filter(Boolean).join(' • ');
  }

  return (
    <section className="glass-panel main-objective" aria-labelledby="main-objective-heading">
      <span className="material-symbols-outlined main-objective-marker" aria-hidden="true">
        {task ? 'diamond' : 'hourglass_top'}
      </span>
      <div className="main-objective-body">
        <h2 id="main-objective-heading" className="main-objective-label">Main objective</h2>
        <p className="main-objective-title">{title}</p>
        <p className={`main-objective-meta ${overdue ? 'is-overdue' : ''}`}>{meta}</p>
      </div>
      {task && (
        <button key={task.id} type="button" className="btn-secondary" onClick={() => toggleTask(task.id)}>
          Complete
        </button>
      )}
    </section>
  );
}

export default MainObjective;
