import type { Task } from '../types';

export function matchesTaskSearch(task: Task, searchText: string) {
  return !searchText || [task.title, task.description, ...(task.tags || [])].some(value => value?.toLowerCase().includes(searchText));
}

export function selectedTasks(tasks: readonly Task[], ids: readonly string[]) {
  const selected = new Set(ids);
  return tasks.filter(task => selected.has(task.id));
}

export function isSameTaskGroup(reviewed: readonly Task[], current: readonly Task[]) {
  if (!reviewed.length || reviewed.length !== current.length) return false;
  // Store records are immutable. Same IDs with replacement records need a new review.
  const byId = new Map(current.map(task => [task.id, task]));
  return reviewed.every(task => byId.get(task.id) === task && byId.delete(task.id));
}
