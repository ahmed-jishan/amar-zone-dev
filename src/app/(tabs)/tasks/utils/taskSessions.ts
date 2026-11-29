import type { Task, TimeSession } from '../types';

export const POMODORO_MS = 25 * 60_000;
export const openSession = (task: Task) => task.sessions?.find((s) => !s.endedAt && s.runningSince !== undefined);

export function elapsedMs(session: TimeSession, now = Date.now()) {
  const accrued = Math.max(0, session.elapsedMs ?? session.durationSeconds * 1000) || 0;
  const start = !session.endedAt && session.runningSince ? Date.parse(session.runningSince) : NaN;
  const elapsed = accrued + (Number.isFinite(start) ? Math.max(0, now - start) : 0);
  return !session.endedAt && session.type === 'pomodoro' ? Math.min(POMODORO_MS, elapsed) : elapsed;
}

export function settleSession(task: Task, id: string, now: number, pause = false): Task {
  const session = task.sessions.find((s) => s.id === id && !s.endedAt);
  if (!session || (pause && session.runningSince === null)) return task;
  const ms = elapsedMs(session, now);
  const deadline = session.type === 'pomodoro' && session.runningSince && ms === POMODORO_MS
    ? Date.parse(session.runningSince) + Math.max(0, POMODORO_MS - (session.elapsedMs || 0)) : now;
  const endedAt = pause && ms < (session.type === 'pomodoro' ? POMODORO_MS : Infinity) ? undefined : new Date(deadline).toISOString();
  const sessions = task.sessions.map((s) => s === session
    ? { ...s, elapsedMs: ms, durationSeconds: Math.floor(ms / 1000), runningSince: null, endedAt } : s);
  const minutes = (list: TimeSession[]) => Math.floor(list.reduce((n, s) => n + (s.durationSeconds || 0), 0) / 60);
  // Preserve legacy tracked minutes not represented by a session record.
  return { ...task, sessions, actualTime: Math.max(0, (task.actualTime || 0) - minutes(task.sessions)) + minutes(sessions), updatedAt: new Date(now).toISOString() };
}
