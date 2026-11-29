import { localDayKey, todayISO } from '@/lib/utils/helpers';
import type { FilterKey, Task } from '../types';
export { isDateOverdue } from './taskDates';

export const isArchived = (task: Task) => task.status === 'archived';
export const isCompleted = (task: Task) => !isArchived(task) && (task.completed || task.status === 'completed');
export const isActive = (task: Task) => !isArchived(task) && !isCompleted(task);
export const isDueToday = (value?: string, today = todayISO()) => localDayKey(value) === today;

export function isOverdue(task: Task, today = todayISO()) {
  const due = localDayKey(task.dueDate);
  return isActive(task) && (due ? due < today : task.status === 'overdue');
}
export function isToday(task: Task, today = todayISO()) {
  const due = localDayKey(task.dueDate);
  return isActive(task) && (due ? due === today : task.status === 'today' || task.recurring === 'daily' || localDayKey(task.createdAt) === today);
}
export const isInProgress = (task: Task) => isActive(task) && task.status === 'in-progress';
export const isInbox = (task: Task) => isActive(task) && task.status === 'inbox';
export const isHighPriority = (task: Task) => isActive(task) && (task.priority === 'high' || task.priority === 'critical');
export function isUpcoming(task: Task, today = todayISO()) {
  const due = localDayKey(task.dueDate);
  return isActive(task) && (due ? due > today : task.status === 'upcoming');
}

export function filterTasks(tasks: Task[], filter: FilterKey, today = todayISO()) {
  switch (filter) {
    case 'today': return tasks.filter((t) => isToday(t, today));
    case 'overdue': return tasks.filter((t) => isOverdue(t, today));
    case 'high': return tasks.filter(isHighPriority);
    case 'inbox': return tasks.filter(isInbox);
    case 'in-progress': return tasks.filter(isInProgress);
    case 'completed': return tasks.filter(isCompleted);
    case 'archived': return tasks.filter(isArchived);
    default: return tasks.filter((t) => !isArchived(t));
  }
}
