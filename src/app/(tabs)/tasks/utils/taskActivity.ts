import type { Task } from '../types';
import { localDayKey, offsetDay, todayISO } from '@/lib/utils/helpers';

export function completionDays(task: Task): string[] {
  const days = new Set((task.completedDates || []).map((value) => localDayKey(value)).filter(Boolean));
  // Old records sometimes only have a timestamp. Never use updatedAt (an edit is not a completion).
  if (!days.size && task.completedAt) {
    const day = localDayKey(task.completedAt);
    if (day) days.add(day);
  }
  return [...days];
}

export function taskActivity(tasks: Task[]) {
  const completed: Record<string, number> = {};
  const created: Record<string, number> = {};
  for (const task of tasks) {
    for (const day of completionDays(task)) completed[day] = (completed[day] || 0) + 1;
    const day = localDayKey(task.createdAt);
    if (day) created[day] = (created[day] || 0) + 1;
  }
  return { completed, created };
}

export function activityStreak(completed: Record<string, number>, today = todayISO()) {
  let day = completed[today] ? today : offsetDay(today, -1);
  let streak = 0;
  while (completed[day]) {
    streak++;
    day = offsetDay(day, -1);
  }
  return streak;
}

export function periodActivity(tasks: Task[], start: string, end: string) {
  let completions = 0;
  let focusSeconds = 0;
  for (const task of tasks) {
    completions += completionDays(task).filter((day) => day >= start && day <= end).length;
    for (const session of task.sessions || []) {
      // Completed sessions are credited on their end day; running time isn't a finished record.
      const day = localDayKey(session.endedAt);
      if (day >= start && day <= end) focusSeconds += session.durationSeconds || 0;
    }
  }
  return { completions, focusMinutes: Math.floor(focusSeconds / 60) };
}
