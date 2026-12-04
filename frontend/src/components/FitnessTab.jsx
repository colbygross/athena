import React, { useState, useEffect } from 'react';

import { PLAN_WEEKS, phases, getPlanWeek, getPhaseIndex, getWeekSchedule, localDateString, findLoggedSession, completedFromNotes } from '../workoutPlan';

const getDayOfWeekIndex = () => {
  const day = new Date().getDay(); // 0 is Sunday, 1 is Monday...
  return day === 0 ? 6 : day - 1; // Map Monday=0, Tuesday=1 ... Sunday=6
};

function FitnessTab({
  fitnessData,
  healthData,
  mealsData,
  mindfulnessData,
  handleFormSubmit,
  fetchAllData,
  showToast,
  API_BASE,
  renderRelatedAreas
}) {
  const [healthSubTab, setHealthSubTab] = useState('split');
  const [selectedDayIdx, setSelectedDayIdx] = useState(() => getDayOfWeekIndex());
  
  const [checkedExercises, setCheckedExercises] = useState(() => {
    try {
      const saved = localStorage.getItem('athena-return-plan-checks');
      return saved ? JSON.parse(saved) : {};
    } catch (e) {
      return {};
    }
  });

  const [sessionMinutes, setSessionMinutes] = useState('60');
  const [showDoneExercises, setShowDoneExercises] = useState(false);

  const [healthForm, setHealthForm] = useState({
    date: new Date().toISOString().split('T')[0],
    weight_lbs: '',
    sleep_hours: '',
    mood: '8',
    systolic: '',
    diastolic: '',
    notes: '',
    water_ml: '3785', // 1 Gallon = 3785ml
    energy_level: '8',
    stress_level: '3'
  });

  const [mealForm, setMealForm] = useState({
    date: new Date().toISOString().split('T')[0],
    meal_type: 'breakfast',
    description: '',
    calories: '',
    protein_g: '',
    carbs_g: '',
    fat_g: ''
  });

  const [mindForm, setMindForm] = useState({
    date: new Date().toISOString().split('T')[0],
    activity_type: 'yoga',
    duration_minutes: '60',
    notes: 'Sunday Athlete Recovery Flow (Yin Holds & Breathwork)'
  });

  useEffect(() => {
    localStorage.setItem('athena-return-plan-checks', JSON.stringify(checkedExercises));
  }, [checkedExercises]);

  const planWeek = getPlanWeek();
  const phaseIdx = getPhaseIndex(planWeek);
  const phase = phases[phaseIdx];
  const weekSchedule = getWeekSchedule(planWeek);
  const currentDay = weekSchedule[selectedDayIdx];
  const isRestDay = currentDay.exercises.length === 0;
  const todayIdx = getDayOfWeekIndex();

  // Local date of a day in the current week (Monday = 0).
  const dateOfDay = (idx) => {
    const d = new Date();
    d.setDate(d.getDate() + idx - todayIdx);
    return localDateString(d);
  };
  const loggedByDay = weekSchedule.map((_, idx) => findLoggedSession(fitnessData?.logs, dateOfDay(idx)));
  const loggedSession = loggedByDay[selectedDayIdx];
  const loggedExercises = loggedSession ? completedFromNotes(loggedSession.notes) : [];

  // Keyed by plan week so checkboxes start clean every week.
  const checkKey = (exIdx) => `w${planWeek}-${selectedDayIdx}-${exIdx}`;

  const handleExerciseCheck = (exIdx, val) => {
    setCheckedExercises(prev => ({ ...prev, [checkKey(exIdx)]: val }));
  };

  const handleLogSession = async () => {
    const minutes = parseInt(sessionMinutes, 10);
    if (isRestDay) return;
    if (!(minutes > 0)) {
      showToast("Enter how many minutes you trained.", "error");
      return;
    }

    const completed = currentDay.exercises.filter((_, i) => checkedExercises[checkKey(i)]);
    const notes = `[Week ${planWeek}] ${currentDay.title}. ` +
      (completed.length > 0 ? `Completed: ${completed.join(' | ')}.` : `Goal: ${currentDay.goal}`);

    const payload = {
      date: dateOfDay(selectedDayIdx),
      activity_type: 'lift',
      duration_minutes: minutes,
      distance_km: null,
      calories_burned: null,
      intensity: 'medium',
      notes
    };

    try {
      const res = await fetch(`${API_BASE}/fitness`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).then(r => r.json());

      if (res.status === 'success') {
        showToast(`Logged ${currentDay.title} to Athena!`, "success");
        fetchAllData();
      } else {
        showToast("Could not log session.", "error");
      }
    } catch (err) {
      showToast("Error logging session: " + err, "error");
    }
  };

  if (!fitnessData || !healthData || !mealsData || !mindfulnessData) return null;

  return (
    <div>
      <header className="page-header page-header--compact">
        <h1 className="page-title">Health</h1>
        <div className="page-header-meta">
          <p className="page-subtitle">Training program</p>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--accent-green)' }}>TODAY: {weekSchedule[todayIdx].dayName.toUpperCase()}</span>
        </div>
      </header>

      {/* Sub Tabs Navigation */}
      <div className="health-subtab-bar" style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-glass)', paddingBottom: '0.5rem' }}>
        <button 
          className={`health-subtab-btn ${healthSubTab === 'split' ? 'active' : ''}`}
          onClick={() => setHealthSubTab('split')}
          style={{ padding: '0.5rem 1rem', background: healthSubTab === 'split' ? 'color-mix(in srgb, var(--color-success) 10%, transparent)' : 'transparent', border: 'none', borderBottom: healthSubTab === 'split' ? '2px solid var(--accent-green)' : 'none', color: healthSubTab === 'split' ? 'var(--accent-green)' : 'var(--text-muted)', cursor: 'pointer' }}
        >
          Weekly plan
        </button>
        <button 
          className={`health-subtab-btn ${healthSubTab === 'overload' ? 'active' : ''}`}
          onClick={() => setHealthSubTab('overload')}
          style={{ padding: '0.5rem 1rem', background: healthSubTab === 'overload' ? 'var(--surface-2)' : 'transparent', border: 'none', borderBottom: healthSubTab === 'overload' ? '2px solid var(--accent-cyan)' : 'none', color: healthSubTab === 'overload' ? 'var(--accent-cyan)' : 'var(--text-muted)', cursor: 'pointer' }}
        >
          Progressive overload
        </button>
        <button 
          className={`health-subtab-btn ${healthSubTab === 'nutrition' ? 'active' : ''}`}
          onClick={() => setHealthSubTab('nutrition')}
          style={{ padding: '0.5rem 1rem', background: healthSubTab === 'nutrition' ? 'color-mix(in srgb, var(--color-warning) 10%, transparent)' : 'transparent', border: 'none', borderBottom: healthSubTab === 'nutrition' ? '2px solid var(--accent-yellow)' : 'none', color: healthSubTab === 'nutrition' ? 'var(--accent-yellow)' : 'var(--text-muted)', cursor: 'pointer' }}
        >
          Fueling and macros
        </button>
        <button 
          className={`health-subtab-btn ${healthSubTab === 'biometrics' ? 'active' : ''}`}
          onClick={() => setHealthSubTab('biometrics')}
          style={{ padding: '0.5rem 1rem', background: healthSubTab === 'biometrics' ? 'var(--surface-2)' : 'transparent', border: 'none', borderBottom: healthSubTab === 'biometrics' ? '2px solid var(--text-secondary)' : 'none', color: healthSubTab === 'biometrics' ? 'var(--text-secondary)' : 'var(--text-muted)', cursor: 'pointer' }}
        >
          Recovery and biometrics
        </button>
      </div>

      {/* SUBTAB 1: WEEKLY PLAN */}
      {healthSubTab === 'split' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Day Selector Buttons */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '0.5rem' }}>
            {weekSchedule.map((day, idx) => {
              const isToday = idx === todayIdx;
              const isSelected = idx === selectedDayIdx;
              const isDone = Boolean(loggedByDay[idx]);
              return (
                <button
                  key={idx}
                  onClick={() => { setSelectedDayIdx(idx); setShowDoneExercises(false); }}
                  aria-label={`${day.dayName}: ${day.title}${isDone ? ', done' : ''}`}
                  className={`btn-secondary day-select-btn ${isSelected ? 'active' : ''}`}
                  style={{
                    '--day-btn-color': isSelected ? 'var(--accent-green)' : isToday ? 'var(--accent-yellow)' : 'var(--text-primary)',
                    padding: '0.6rem 0.3rem',
                    fontSize: 'var(--text-xs)',
                    border: isSelected ? '2px solid var(--accent-green)' : isToday ? '1px solid var(--accent-yellow)' : '1px solid var(--border-glass)',
                    background: isSelected ? 'color-mix(in srgb, var(--color-success) 15%, transparent)' : 'rgba(0,0,0,0.2)',
                    color: 'var(--day-btn-color)',
                    cursor: 'pointer',
                    position: 'relative'
                  }}
                >
                  <div style={{ fontWeight: 'bold' }}>{day.dayName.substring(0, 3).toUpperCase()}</div>
                  <div style={{ fontSize: 'var(--text-xs)', opacity: 0.8, marginTop: '0.2rem' }}>
                    {day.short}
                  </div>
                  {isDone && (
                    <span className="material-symbols-outlined" aria-hidden="true" style={{ position: 'absolute', top: '2px', left: '4px', fontSize: 'var(--text-sm)', color: 'var(--accent-green)' }}>check_circle</span>
                  )}
                  {isToday && (
                    <span style={{ position: 'absolute', top: '4px', right: '4px', width: '6px', height: '6px', background: 'var(--accent-yellow)', borderRadius: '50%' }} />
                  )}
                </button>
              );
            })}
          </div>

          {/* Selected Day Header */}
          <div className="glass-panel" style={{ padding: '1rem', }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 className="panel-title" style={{ fontSize: 'var(--text-lg)', color: 'var(--accent-green)' }}>{currentDay.dayName}: {currentDay.title}</h3>
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', margin: '0.2rem 0 0 0' }}>
                  Week {planWeek} of {PLAN_WEEKS} · {phase.name} · {phase.dates}
                </p>
              </div>
              <span className="badge badge-success" style={{ fontFamily: 'inherit' }}>
                {selectedDayIdx === todayIdx ? "TODAY'S SCHEDULE" : `DAY ${selectedDayIdx + 1} OF 7`}
              </span>
            </div>
          </div>

          <div className="glass-panel" style={{ border: '1px solid var(--accent-cyan)' }}>
            <div className="panel-header" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'space-between', alignItems: 'center', background: 'var(--surface-2)' }}>
              <h4 className="panel-title" style={{ color: 'var(--accent-cyan)', fontSize: 'var(--text-sm)' }}>{currentDay.title}</h4>
              {loggedSession ? (
                <span className="badge badge-success" style={{ fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                  <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: 'var(--text-sm)' }}>check_circle</span>
                  Done
                </span>
              ) : !isRestDay && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: 'var(--text-xs)' }}>
                    <input type="number" min="1" className="form-input" value={sessionMinutes} onChange={e => setSessionMinutes(e.target.value)} style={{ width: '4.5rem' }} />
                    min
                  </label>
                  <button onClick={handleLogSession} className="btn-primary" style={{ padding: '0.25rem 0.6rem', fontSize: 'var(--text-xs)', fontWeight: 'bold' }}>
                    Log workout
                  </button>
                </div>
              )}
            </div>
            <div className="panel-content" style={{ padding: '1rem' }}>
              {loggedSession ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '2rem', color: 'var(--accent-green)' }}>task_alt</span>
                    <div>
                      <p style={{ margin: 0, fontWeight: 600, color: 'var(--text-primary)' }}>Workout complete</p>
                      <p style={{ margin: '0.15rem 0 0 0', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                        {[
                          loggedSession.duration_minutes && `${loggedSession.duration_minutes} min`,
                          !isRestDay && loggedExercises.length > 0 && `${loggedExercises.length} of ${currentDay.exercises.length} exercises`,
                          isRestDay && loggedSession.activity_type
                        ].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </div>
                  {currentDay.exercises.length > 0 && (
                    <>
                      <button type="button" className="btn-secondary" onClick={() => setShowDoneExercises(v => !v)} aria-expanded={showDoneExercises} style={{ alignSelf: 'flex-start', padding: '0.25rem 0.6rem', fontSize: 'var(--text-xs)' }}>
                        {showDoneExercises ? 'Hide exercises' : 'Show exercises'}
                      </button>
                      {showDoneExercises && (
                        <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                          {currentDay.exercises.map(ex => <li key={ex}>{ex}</li>)}
                        </ul>
                      )}
                    </>
                  )}
                </div>
              ) : (
              <>
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginBottom: isRestDay ? 0 : '1rem' }}>
                  <strong>Goal:</strong> {currentDay.goal}
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {currentDay.exercises.map((ex, i) => {
                    const isChecked = !!checkedExercises[checkKey(i)];
                    return (
                      <label key={ex} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: 'var(--text-xs)', cursor: 'pointer' }}>
                        <input type="checkbox" checked={isChecked} onChange={e => handleExerciseCheck(i, e.target.checked)} style={{ marginTop: '0.2rem', accentColor: 'var(--accent-cyan)' }} />
                        <span style={{ color: isChecked ? 'var(--text-muted)' : 'var(--text-primary)', textDecoration: isChecked ? 'line-through' : 'none' }}>{ex}</span>
                      </label>
                    );
                  })}
                </div>
                {!isRestDay && (
                  <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', margin: '1rem 0 0 0' }}>
                    Bad day? Do the first two lifts. It counts. Missed a session? Do it next; don't double up.
                  </p>
                )}
              </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: PROGRESSIVE OVERLOAD & DOUBLE PROGRESSION */}
      {healthSubTab === 'overload' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className="glass-panel" style={{ padding: '1.25rem', }}>
            <h3 className="panel-title" style={{ color: 'var(--accent-cyan)', marginBottom: '0.5rem' }}>
              The Double Progression System & Auto-Regulation Strategy
            </h3>
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: '1.5' }}>
              Start with weights you can lift cleanly today, not a percentage of an old max. Add reps or load only when every set hits its target with good form.
            </p>
          </div>

          <div className="grid-2col">
            {/* Overload Rules Matrix */}
            <div className="glass-panel">
              <div className="panel-header">
                <h4 className="panel-title" style={{ fontSize: 'var(--text-sm)' }}>Progressive Overload Variable by Exercise Type</h4>
              </div>
              <div className="panel-content" style={{ padding: '1rem' }}>
                <table style={{ width: '100%', fontSize: 'var(--text-xs)', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-glass)', textAlign: 'left', color: 'var(--accent-cyan)' }}>
                      <th style={{ padding: '0.5rem' }}>Movement Type</th>
                      <th style={{ padding: '0.5rem' }}>Overload Variable</th>
                      <th style={{ padding: '0.5rem' }}>Increment Size</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr style={{ borderBottom: '1px solid var(--border-glass)' }}>
                      <td style={{ padding: '0.5rem', fontWeight: 'bold' }}>Heavy Barbell Compounds<br/><span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Squats, Bench, OHP, RDLs</span></td>
                      <td style={{ padding: '0.5rem' }}>Weight First (Double Progression)</td>
                      <td style={{ padding: '0.5rem', color: 'var(--accent-green)' }}>+5–10 lbs once top reps are hit</td>
                    </tr>
                    <tr style={{ borderBottom: '1px solid var(--border-glass)' }}>
                      <td style={{ padding: '0.5rem', fontWeight: 'bold' }}>Dumbbell & Cable Accessories<br/><span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Incline DB, Rows, Pulldowns</span></td>
                      <td style={{ padding: '0.5rem' }}>Reps & Form First</td>
                      <td style={{ padding: '0.5rem', color: 'var(--accent-yellow)' }}>+2.5–5 lbs per side / plate notch</td>
                    </tr>
                    <tr>
                      <td style={{ padding: '0.5rem', fontWeight: 'bold' }}>Isolation & Machines<br/><span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Lateral Raises, Leg Curls, Arms</span></td>
                      <td style={{ padding: '0.5rem' }}>Time Under Tension & Volume</td>
                      <td style={{ padding: '0.5rem', color: 'var(--text-secondary)' }}>+1–2 reps or 2s slow eccentric</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* RIR Auto-Regulation & 3 Lock-In Rules */}
            <div className="glass-panel">
              <div className="panel-header">
                <h4 className="panel-title" style={{ fontSize: 'var(--text-sm)' }}>RIR & Fatigue Management Timeline</h4>
              </div>
              <div className="panel-content" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {phases.map((p, i) => (
                  <div key={p.weeks} style={{ background: 'rgba(0,0,0,0.2)', padding: '0.75rem', borderRadius: '4px', border: i === phaseIdx ? '1px solid var(--accent-green)' : '1px solid var(--border-glass)' }}>
                    <span style={{ fontSize: 'var(--text-xs)', fontWeight: 'bold', color: i === phaseIdx ? 'var(--accent-green)' : 'var(--text-secondary)' }}>{p.weeks} · {p.name}</span>
                    <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', margin: '0.2rem 0 0 0' }}>{p.effort}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: NUTRITION */}
      {healthSubTab === 'nutrition' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Daily Macronutrient & Hydration Targets Banner */}
          <div className="grid-4col">
            <div className="glass-panel" style={{ padding: '0.75rem', }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontFamily: 'inherit' }}>Daily protein</span>
              <h3 style={{ margin: '0.2rem 0 0 0', color: 'var(--accent-green)', fontSize: 'var(--text-lg)' }}>1.6–2.2 g/kg</h3>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Per kg of body weight</span>
            </div>
            <div className="glass-panel" style={{ padding: '0.75rem', }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontFamily: 'inherit' }}>Daily carbs</span>
              <h3 style={{ margin: '0.2rem 0 0 0', color: 'var(--accent-yellow)', fontSize: 'var(--text-lg)' }}>4–6 g/kg</h3>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Fuels training</span>
            </div>
            <div className="glass-panel" style={{ padding: '0.75rem', }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontFamily: 'inherit' }}>Daily fat</span>
              <h3 style={{ margin: '0.2rem 0 0 0', color: 'var(--accent-pink)', fontSize: 'var(--text-lg)' }}>1–1.2 g/kg</h3>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Per kg of body weight</span>
            </div>
            <div className="glass-panel" style={{ padding: '0.75rem', }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontFamily: 'inherit' }}>Calories</span>
              <h3 style={{ margin: '0.2rem 0 0 0', color: 'var(--accent-cyan)', fontSize: 'var(--text-lg)' }}>Maintenance, then +5%</h3>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Surplus from week 3, if very lean</span>
            </div>
          </div>

          <div className="grid-2col">
            {/* Fueling rules */}
            <div className="glass-panel">
              <div className="panel-header">
                <h4 className="panel-title" style={{ fontSize: 'var(--text-sm)' }}>Fueling rules</h4>
              </div>
              <div className="panel-content" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: 'var(--text-xs)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
                  <span style={{ color: 'var(--accent-green)', fontWeight: 'bold' }}>Through the day</span>
                  <span style={{ textAlign: 'right' }}>Protein every 3–4 hours</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
                  <span style={{ color: 'var(--accent-green)', fontWeight: 'bold' }}>Before training</span>
                  <span style={{ textAlign: 'right' }}>Eat 1–3 hours before instead of training fasted</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
                  <span style={{ color: 'var(--accent-green)', fontWeight: 'bold' }}>Weight</span>
                  <span style={{ textAlign: 'right' }}>Aim for +0.25–0.5% of body weight a week</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
                  <span style={{ color: 'var(--accent-green)', fontWeight: 'bold' }}>Run-down or sore over 72 hours</span>
                  <span style={{ textAlign: 'right' }}>Eat more before changing the split</span>
                </div>
              </div>
            </div>

            {/* Meal Logger Form */}
            <div className="glass-panel">
              <div className="panel-header">
                <h4 className="panel-title" style={{ fontSize: 'var(--text-sm)' }}>Log Fuel / Meal Entry</h4>
              </div>
              <div className="panel-content" style={{ padding: '1rem' }}>
                <form onSubmit={(e) => {
                  e.preventDefault();
                  handleFormSubmit(
                    'meals',
                    {
                      ...mealForm,
                      calories: mealForm.calories === '' ? null : parseInt(mealForm.calories),
                      protein_g: mealForm.protein_g === '' ? null : parseFloat(mealForm.protein_g),
                      carbs_g: mealForm.carbs_g === '' ? null : parseFloat(mealForm.carbs_g),
                      fat_g: mealForm.fat_g === '' ? null : parseFloat(mealForm.fat_g)
                    },
                    setMealForm,
                    { date: new Date().toISOString().split('T')[0], meal_type: 'breakfast', description: '', calories: '', protein_g: '', carbs_g: '', fat_g: '' }
                  );
                }} style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  <div className="form-grid" style={{ marginBottom: 0 }}>
                    <div className="form-group">
                      <label className="form-label">Date</label>
                      <input type="date" className="form-input" value={mealForm.date} onChange={e => setMealForm({...mealForm, date: e.target.value})} required />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Meal Type</label>
                      <select className="form-select" value={mealForm.meal_type} onChange={e => setMealForm({...mealForm, meal_type: e.target.value})}>
                        <option value="breakfast">Breakfast</option>
                        <option value="lunch">Lunch</option>
                        <option value="dinner">Dinner</option>
                        <option value="snack">Snack</option>
                      </select>
                    </div>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Description</label>
                    <input type="text" placeholder="e.g. Scrambled eggs, oatmeal, whey shake" className="form-input" value={mealForm.description} onChange={e => setMealForm({...mealForm, description: e.target.value})} required />
                  </div>
                  <div className="form-grid" style={{ marginBottom: 0 }}>
                    <div className="form-group">
                      <label className="form-label">Calories (kcal)</label>
                      <input type="number" placeholder="450" className="form-input" value={mealForm.calories} onChange={e => setMealForm({...mealForm, calories: e.target.value})} required />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Protein (g)</label>
                      <input type="number" step="0.1" placeholder="40.0" className="form-input" value={mealForm.protein_g} onChange={e => setMealForm({...mealForm, protein_g: e.target.value})} />
                    </div>
                  </div>
                  <button type="submit" className="btn-primary" style={{ width: '100%', marginTop: '0.4rem' }}>Log Meal to Athena</button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: SUNDAY YOGA, RECOVERY & BIOMETRICS */}
      {healthSubTab === 'biometrics' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Sunday Recovery Guide */}
          <div className="glass-panel" style={{ padding: '1.25rem', }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <h3 className="panel-title" style={{ color: 'var(--text-secondary)' }}>
                Sunday recovery flow (60 min)
              </h3>
              <button 
                onClick={() => {
                  handleFormSubmit(
                    'mindfulness',
                    { date: new Date().toISOString().split('T')[0], activity_type: 'yoga', duration_minutes: 60, notes: '60-Minute Sunday Athlete Recovery Flow (Spinal Decompression, Yin Holds & Breathwork)' },
                    setMindForm,
                    { date: new Date().toISOString().split('T')[0], activity_type: 'yoga', duration_minutes: '60', notes: '' }
                  );
                }}
                className="btn-primary"
                style={{ background: 'var(--text-secondary)', color: '#fff', fontSize: 'var(--text-xs)' }}
              >
                Log yoga flow
              </button>
            </div>
            <div className="grid-4col" style={{ gap: '0.5rem', fontSize: 'var(--text-xs)' }}>
              <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-cyan)', padding: '0.5rem', borderRadius: '4px' }}>
                <strong style={{ color: 'var(--accent-cyan)' }}>Phase 1 (10m): Spinal Decompression</strong>
                <p style={{ margin: '0.2rem 0 0 0', color: 'var(--text-muted)' }}>Child's pose lat reach (3m), Cat-Cow to thread needle (4m), Down Dog pedals (3m)</p>
              </div>
              <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-cyan)', padding: '0.5rem', borderRadius: '4px' }}>
                <strong style={{ color: 'var(--accent-green)' }}>Phase 2 (15m): Dynamic Hip/Ankle</strong>
                <p style={{ margin: '0.2rem 0 0 0', color: 'var(--text-muted)' }}>World's Greatest Stretch, Low Lunge to Half Splits flow, Garland Pose squat hold (5m)</p>
              </div>
              <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-cyan)', padding: '0.5rem', borderRadius: '4px' }}>
                <strong style={{ color: 'var(--accent-yellow)' }}>Phase 3 (25m): Deep Yin Holds</strong>
                <p style={{ margin: '0.2rem 0 0 0', color: 'var(--text-muted)' }}>Pigeon Pose (3m/side), Frog Pose (4m), Lying Hero (4m), Puppy Pose (3m), Reclined Twist (4m)</p>
              </div>
              <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-cyan)', padding: '0.5rem', borderRadius: '4px' }}>
                <strong style={{ color: 'var(--text-secondary)' }}>Phase 4 (10m): Parasympathetic</strong>
                <p style={{ margin: '0.2rem 0 0 0', color: 'var(--text-muted)' }}>Legs-Up-The-Wall Savasana (10m) with 4s inhale / 6s exhale tempo</p>
              </div>
            </div>
          </div>

          <div className="grid-2col">
            {/* Biometrics Form */}
            <div className="glass-panel">
              <div className="panel-header">
                <h4 className="panel-title" style={{ fontSize: 'var(--text-sm)' }}>Log Daily Biometrics & Sleep</h4>
              </div>
              <div className="panel-content" style={{ padding: '1rem' }}>
                <form onSubmit={(e) => {
                  e.preventDefault();
                  handleFormSubmit(
                    'health', 
                    {
                      ...healthForm,
                      weight_lbs: healthForm.weight_lbs === '' ? null : parseFloat(healthForm.weight_lbs),
                      sleep_hours: healthForm.sleep_hours === '' ? null : parseFloat(healthForm.sleep_hours),
                      mood: healthForm.mood === '' ? null : parseInt(healthForm.mood),
                      systolic: healthForm.systolic === '' ? null : parseInt(healthForm.systolic),
                      diastolic: healthForm.diastolic === '' ? null : parseInt(healthForm.diastolic),
                      water_ml: healthForm.water_ml === '' ? 0 : parseInt(healthForm.water_ml),
                      energy_level: healthForm.energy_level === '' ? null : parseInt(healthForm.energy_level),
                      stress_level: healthForm.stress_level === '' ? null : parseInt(healthForm.stress_level)
                    }, 
                    setHealthForm, 
                    { date: new Date().toISOString().split('T')[0], weight_lbs: '', sleep_hours: '', mood: '8', systolic: '', diastolic: '', notes: '', water_ml: '3785', energy_level: '8', stress_level: '3' }
                  );
                }} style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  <div className="form-grid" style={{ marginBottom: 0 }}>
                    <div className="form-group">
                      <label className="form-label">Date</label>
                      <input type="date" className="form-input" value={healthForm.date} onChange={e => setHealthForm({...healthForm, date: e.target.value})} required />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Weight (lbs)</label>
                      <input type="number" step="0.1" placeholder="e.g. 185.0" className="form-input" value={healthForm.weight_lbs} onChange={e => setHealthForm({...healthForm, weight_lbs: e.target.value})} />
                    </div>
                  </div>
                  <div className="form-grid" style={{ marginBottom: 0 }}>
                    <div className="form-group">
                      <label className="form-label">Sleep Hours</label>
                      <input type="number" step="0.5" placeholder="e.g. 7.5" className="form-input" value={healthForm.sleep_hours} onChange={e => setHealthForm({...healthForm, sleep_hours: e.target.value})} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Water Intake (ml)</label>
                      <input type="number" placeholder="3785" className="form-input" value={healthForm.water_ml} onChange={e => setHealthForm({...healthForm, water_ml: e.target.value})} />
                    </div>
                  </div>
                  <div className="form-grid" style={{ marginBottom: 0 }}>
                    <div className="form-group">
                      <label className="form-label">Energy Level (1-10)</label>
                      <select className="form-select" value={healthForm.energy_level} onChange={e => setHealthForm({...healthForm, energy_level: e.target.value})}>
                        {[1,2,3,4,5,6,7,8,9,10].map(n => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Stress Level (1-10)</label>
                      <select className="form-select" value={healthForm.stress_level} onChange={e => setHealthForm({...healthForm, stress_level: e.target.value})}>
                        {[1,2,3,4,5,6,7,8,9,10].map(n => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </div>
                  </div>
                  <button type="submit" className="btn-primary" style={{ width: '100%', marginTop: '0.4rem' }}>Save Biometrics</button>
                </form>
              </div>
            </div>

            {/* Workout History */}
            <div className="glass-panel">
              <div className="panel-header">
                <h4 className="panel-title" style={{ fontSize: 'var(--text-sm)' }}>Recent Workout Logs</h4>
              </div>
              <div className="panel-content" style={{ padding: '1rem', maxHeight: '350px', overflowY: 'auto' }}>
                {fitnessData.logs.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)', fontSize: 'var(--text-xs)' }}>No workouts logged yet.</p>
                ) : (
                  <div className="item-list">
                    {fitnessData.logs.map((wk) => (
                      <div key={wk.id} className="list-item" style={{ padding: '0.5rem', marginBottom: '0.35rem' }}>
                        <div className="item-meta">
                          <span className="item-title" style={{ fontSize: 'var(--text-xs)', fontWeight: 'bold' }}>{wk.activity_type.toUpperCase()}</span>
                          <span className="item-subtitle" style={{ fontSize: 'var(--text-xs)' }}>
                            {wk.date} • {wk.duration_minutes} mins{wk.calories_burned != null ? ` • ${wk.calories_burned} kcal` : ''}
                          </span>
                          {wk.notes && <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', display: 'block', marginTop: '0.1rem' }}>{wk.notes}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default FitnessTab;
