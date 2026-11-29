import { useMemo } from 'react';
import type { Task } from '../types';
import { taskStats } from '../utils/taskGrouping';
import { useLocalDay } from './useLocalDay';

export function useTaskAnalytics(tasks: Task[]) {
  const day = useLocalDay();
  return useMemo(() => taskStats(tasks, day), [tasks, day]);
}
