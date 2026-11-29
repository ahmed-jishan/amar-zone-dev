import type { Task } from '../types';
import { todayISO } from '@/lib/utils/helpers';
import { isArchived, isCompleted, isInProgress, isOverdue, isToday, isUpcoming } from './taskFilters';
import { activityStreak, taskActivity } from './taskActivity';

export function groupTasks(tasks: Task[] = [], today = todayISO()) {
  const groups: Record<'overdue' | 'today' | 'inProgress' | 'upcoming' | 'inbox' | 'completed', Task[]> = {
    overdue: [], today: [], inProgress: [], upcoming: [], inbox: [], completed: [],
  };
  for (const task of tasks) {
    if (isArchived(task)) continue;
    const key = isCompleted(task) ? 'completed' : isOverdue(task, today) ? 'overdue'
      : isInProgress(task) ? 'inProgress' : isToday(task, today) ? 'today' : isUpcoming(task, today) ? 'upcoming' : 'inbox';
    groups[key].push(task);
  }
  return groups;
}

export function taskStats(tasks: Task[], day = todayISO()) {
  const current = tasks.filter((t) => !isArchived(t));
  const completed = current.filter(isCompleted).length;
  const total = current.length;
  return { total, completed, pending: total - completed, completionRate: total ? Math.round(100 * completed / total) : 0,
    today: current.filter((t) => isToday(t, day)).length, overdue: current.filter((t) => isOverdue(t, day)).length,
    inProgress: current.filter(isInProgress).length, totalTime: tasks.reduce((sum, t) => sum + (t.actualTime || 0), 0),
    streak: activityStreak(taskActivity(tasks).completed, day),
  };
}
