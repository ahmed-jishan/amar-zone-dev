import type { Task } from '../types';
import { isActive } from './taskFilters';

export function taskLinkIntent(query: URLSearchParams, tasks: Task[]) {
  if (query.get('action') === 'add') return { type: 'add' } as const;
  const focus = query.has('focus');
  if (!focus && !query.has('task')) return null;
  const task = tasks.find((t) => t.id === query.get(focus ? 'focus' : 'task'));
  if (!task) return { type: 'notice', text: 'This task is no longer available.' } as const;
  if (task.status === 'archived') return { type: 'notice', text: 'This task is archived. Restore it from Archived tasks first.' } as const;
  if (focus && !isActive(task)) return { type: 'notice', text: 'This task is already complete. No focus session was started.' } as const;
  return focus ? { type: 'focus', task } as const : { type: 'details', task } as const;
}
