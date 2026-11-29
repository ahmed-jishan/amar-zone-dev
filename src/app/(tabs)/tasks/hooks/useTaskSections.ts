import { useMemo } from 'react';
import type { Task } from '../types';
import { groupTasks } from '../utils/taskGrouping';
import { useLocalDay } from './useLocalDay';

export function useTaskSections(tasks: Task[]) {
  const day = useLocalDay();
  return useMemo(() => groupTasks(tasks, day), [tasks, day]);
}
