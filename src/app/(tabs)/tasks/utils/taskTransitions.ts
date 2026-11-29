import { localDayKey, offsetDay } from '@/lib/utils/helpers';
import type { Task } from '../types';
import { completionDays } from './taskActivity';
import { openSession, settleSession } from './taskSessions';

export function changeTask(task: Task, changes: Partial<Task>, now: Date): Task {
  const at = now.toISOString();
  let next = { ...task, ...changes, updatedAt: at };
  const archived = next.status === 'archived';
  const done = changes.status && !archived ? changes.status === 'completed' : changes.completed ?? task.completed;
  if (done !== task.completed) {
    const today = localDayKey(now);
    const days = completionDays(task);
    next.completedDates = done ? [...new Set([...days, today])] : days.filter((d) => d !== today);
    next.completedAt = done ? at : undefined;
    if (done && task.status !== 'completed' && task.status !== 'archived') next.resumeStatus = task.status;
  }
  next.completed = done;
  if (archived) next.archivedAt ??= at;
  else {
    next.archivedAt = undefined;
    if (done) next.status = 'completed';
    else if (next.status === 'completed') next.status = task.resumeStatus || 'inbox';
  }
  const session = openSession(next);
  if (session && (done || archived)) next = settleSession(next, session.id, now.getTime());
  return next;
}

export function rollRecurring(task: Task, today: string): Task {
  if (!task.completed || task.status === 'archived' || !['daily', 'weekly', 'monthly'].includes(task.recurring)) return task;
  const last = completionDays(task).sort().pop();
  if (!last || last >= today) return task;
  const due = localDayKey(task.dueDate);
  const anchor = due && due > last ? due : last;
  let nextDay: string;
  if (task.recurring === 'monthly') {
    const monthEnd = new Date(`${anchor}T12:00:00`);
    monthEnd.setMonth(monthEnd.getMonth() + 2, 0);
    monthEnd.setDate(Math.min(Number(anchor.slice(-2)), monthEnd.getDate()));
    nextDay = localDayKey(monthEnd);
  } else nextDay = offsetDay(anchor, task.recurring === 'weekly' ? 7 : 1);
  if (nextDay > today) return task;
  return { ...task, status: nextDay === today ? 'today' : 'overdue', completed: false, completedAt: undefined, dueDate: nextDay };
}

export function restoreTask(task: Task, today: string): Task {
  const completed = !!task.completed || task.status === 'completed';
  const sessions = (task.sessions || []).map((s) => {
    if (s.endedAt || s.runningSince !== undefined) return s;
    // The old timer lost its owner on navigation. Its unknown downtime is not focused time.
    const start = Date.parse(s.startedAt);
    return { ...s, endedAt: Number.isFinite(start) ? new Date(start + (s.durationSeconds || 0) * 1000).toISOString() : s.startedAt };
  });
  return rollRecurring({ ...task, status: task.status === 'archived' ? 'archived' : completed ? 'completed' : task.status || 'inbox',
    priority: task.priority || 'medium', category: task.category || 'personal', recurring: task.recurring || 'none',
    completed, completedDates: completionDays(task), sessions, reminders: task.reminders || [], dependencies: task.dependencies || [],
  }, today);
}
