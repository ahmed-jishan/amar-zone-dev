'use client';
import { useEffect, useState } from 'react';
import { useTaskStore } from '@/lib/store/taskStore';
import { elapsedMs, openSession, POMODORO_MS } from '../../utils/taskSessions';
import type { TimeSession } from '../../types';

const modes = { focus: 'Focus', pomodoro: 'Pomodoro (25 min)', deep_work: 'Deep work' };
const formatTime = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

export default function FocusCard() {
  const task = useTaskStore((s) => s.focusedTask);
  const session = task && openSession(task);
  const [now, setNow] = useState(Date.now);
  const [summary, setSummary] = useState('');

  useEffect(() => {
    if (!task || !session?.runningSince) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      const at = Date.now();
      setNow(at);
      const elapsed = elapsedMs(session, at);
      if (session.type === 'pomodoro' && elapsed >= POMODORO_MS) {
        useTaskStore.getState().endSession(task.id, session.id);
        setSummary(`Pomodoro complete: 25 minutes on ${task.title}. Time for a break.`);
      } else timer = setTimeout(tick, 1000 - elapsed % 1000);
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', tick); };
  }, [task, session]);

  if (!task || !session) return summary ? <p role="status" className="mb-4 rounded-xl border border-[var(--az-border)] p-3">{summary}</p> : null;
  const elapsed = elapsedMs(session, session.runningSince ? Math.max(now, Date.parse(session.runningSince)) : now);
  const running = !!session.runningSince;
  return <section aria-label="Focus session" className="mb-4 space-y-3 rounded-2xl border border-[var(--az-accent-border)] bg-[var(--az-surface-1)] p-4">
    <div className="flex items-center justify-between gap-3"><div>
      <p className="text-sm text-[var(--az-accent)]">{running ? 'Focusing' : 'Paused'}</p>
      <h2 className="font-semibold text-[var(--az-text-1)]">{task.title}</h2></div>
      <span role="timer" aria-label={session.type === 'pomodoro' ? 'Time remaining' : 'Focused time'} className="text-3xl font-bold tabular-nums">{formatTime(session.type === 'pomodoro' ? POMODORO_MS - elapsed : elapsed)}</span>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="az-control" onClick={() => running ? useTaskStore.getState().pauseSession(task.id, session.id) : useTaskStore.getState().startSession(task.id, session.type)}>{running ? 'Pause' : 'Resume'}</button>
      <button type="button" className="az-control" onClick={() => {
        setSummary(`Session saved: ${formatTime(elapsedMs(session))} on ${task.title}.`);
        useTaskStore.getState().endSession(task.id, session.id);
      }}>Finish</button>
      <select className="az-control" aria-label="Focus mode (changing starts a new session)" value={session.type} onChange={(e) => useTaskStore.getState().startSession(task.id, e.target.value as TimeSession['type'])}>
        {Object.entries(modes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
    </div>
  </section>;
}
