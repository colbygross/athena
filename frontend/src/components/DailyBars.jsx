import { useState, useEffect, useRef } from 'react';
import { localDateString } from '../workoutPlan';

// One draggable bar. Saves when the slider is released; the goal is a tick you can drag past.
function Bar({ label, unit, step, value, goal, small, onSave, onSaveGoal }) {
  const [draft, setDraft] = useState(value);
  const inputRef = useRef(null);
  const saveRef = useRef(onSave);
  useEffect(() => { saveRef.current = onSave; });

  // React's onChange fires on every move, so listen for the native event for the release.
  useEffect(() => {
    const el = inputRef.current;
    const save = () => saveRef.current(Number(el.value));
    el.addEventListener('change', save);
    return () => el.removeEventListener('change', save);
  }, []);

  // Always leave room to go past both the goal and today's value.
  const max = Math.ceil(Math.max(goal * 1.5, value * 1.25) / step) * step;
  const fmt = (n) => Number(n.toFixed(2)).toLocaleString();

  const over = draft - goal;

  const saveGoal = (e) => {
    const next = Number(e.target.value);
    if (next > 0 && next !== goal) onSaveGoal(next);
    else e.target.value = goal;
  };

  return (
    <div className={`daily-bar ${small ? 'daily-bar--small' : ''} ${over >= 0 ? 'daily-bar--met' : ''}`}>
      <div className="daily-bar-head">
        <span className="daily-bar-label">
          {label}
          {over > 0 && <span className="daily-bar-over">+{fmt(over)}</span>}
        </span>
        <span className="daily-bar-figures">
          <strong>{fmt(draft)}</strong> /{' '}
          <input
            key={goal}
            type="number"
            min={step}
            step="any"
            defaultValue={goal}
            aria-label={`${label} goal in ${unit}`}
            onBlur={saveGoal}
            onKeyDown={e => e.key === 'Enter' && e.target.blur()}
          />{' '}
          {unit}
        </span>
      </div>
      <div className="daily-bar-track" style={{ '--fill': draft / max, '--goal': goal / max }}>
        <input
          ref={inputRef}
          type="range"
          min="0"
          max={max}
          step={step}
          value={draft}
          aria-label={label}
          aria-valuetext={`${fmt(draft)} of ${fmt(goal)} ${unit}${over > 0 ? `, ${fmt(over)} over goal` : ''}`}
          onChange={e => setDraft(Number(e.target.value))}
        />
      </div>
    </div>
  );
}

const SECTIONS = [
  { title: 'Nourishment', bars: [
    { field: 'calories', label: 'Calories', unit: 'kcal', step: 10 },
    { field: 'protein_g', label: 'Protein', unit: 'g', step: 1, small: true },
    { field: 'carbs_g', label: 'Carbs', unit: 'g', step: 1, small: true },
    { field: 'fat_g', label: 'Fat', unit: 'g', step: 1, small: true },
  ] },
  { title: 'Hydration', bars: [{ field: 'water_ml', label: 'Water', unit: 'L', step: 0.1, scale: 1000 }] },
  { title: 'Rest', bars: [{ field: 'sleep_hours', label: 'Sleep', unit: 'hours', step: 0.25 }] },
];

function DailyBars({ API_BASE, showToast }) {
  const [date, setDate] = useState(() => localDateString());
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [resets, setResets] = useState(0); // remounts the bars at the saved values after a failed save
  const queue = useRef(Promise.resolve());

  // Each day has its own totals, so a new date starts from zero.
  useEffect(() => {
    const timer = setInterval(() => setDate(localDateString()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let stale = false;
    fetch(`${API_BASE}/health/daily/${date}`)
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(d => { if (!stale) { setData(d); setFailed(false); } })
      .catch(() => { if (!stale) setFailed(true); });
    return () => { stale = true; };
  }, [API_BASE, date]);

  // Saves run one at a time so the last change always wins.
  const put = (path, field, value) => {
    queue.current = queue.current.then(async () => {
      try {
        const res = await fetch(`${API_BASE}/health/${path}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ [field]: value })
        });
        if (!res.ok) throw new Error(res.status);
        const saved = await res.json();
        setData(prev => (saved.date && saved.date !== prev.date ? prev : { ...prev, ...saved }));
      } catch {
        showToast("Couldn't save that. Try again.", 'error');
        setResets(n => n + 1);
      }
    });
  };

  if (!data || data.date !== date) {
    return <p style={{ color: 'var(--text-muted)' }}>{failed ? "Couldn't load today's goals. Reload to try again." : 'Loading…'}</p>;
  }

  return (
    <div className="daily-bars">
      {SECTIONS.map(section => (
        <section key={section.title} className="glass-panel daily-bars-panel">
          <h3 className="panel-title">{section.title}</h3>
          {section.bars.map(({ field, scale = 1, ...bar }) => (
            <Bar
              key={`${date}-${field}-${resets}`}
              {...bar}
              value={data.totals[field] / scale}
              goal={data.goals[field] / scale}
              onSave={v => put(`daily/${date}`, field, Math.round(v * scale * 100) / 100)}
              onSaveGoal={v => put('goals', field, Math.round(v * scale * 100) / 100)}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

export default DailyBars;
