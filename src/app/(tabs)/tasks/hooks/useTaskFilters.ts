import { useMemo, useState } from 'react';
import type { Task, FilterKey } from '../types';
import { filterTasks } from '../utils/taskFilters';
import { useLocalDay } from './useLocalDay';

export function useTaskFilters(tasks: Task[]) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const day = useLocalDay();
  const filteredTasks = useMemo(() => filterTasks(tasks, filter, day), [tasks, filter, day]);
  return { filter, setFilter, filteredTasks };
}
