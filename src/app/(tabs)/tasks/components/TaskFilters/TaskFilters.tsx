'use client';
import type { FilterKey, SortMode, ViewMode } from '../../types';
import { useTaskStore } from '@/lib/store/taskStore';

const filters: Record<FilterKey, string> = { all: 'All tasks', today: 'Today', 'in-progress': 'In progress', inbox: 'Inbox', overdue: 'Overdue', high: 'High priority', completed: 'Completed', archived: 'Archived' };
const sorts: Record<SortMode, string> = { manual: 'Manual', priority: 'Priority', dueDate: 'Due date', created: 'Newest', energy: 'Energy', title: 'Title' };

export default function TaskFilters({ activeFilter, onFilterChange }: { activeFilter: FilterKey; onFilterChange: (f: FilterKey) => void }) {
  const search = useTaskStore((s) => s.searchQuery);
  const sort = useTaskStore((s) => s.sortMode);
  const view = useTaskStore((s) => s.viewMode);
  const selecting = useTaskStore((s) => s.isSelectionMode);
  const store = useTaskStore.getState();
  return <section aria-label="Task filters" className="mb-4 space-y-2">
    <input type="search" aria-label="Search tasks" placeholder="Search tasks" className="az-control w-full" value={search} onChange={(e) => store.setSearchQuery(e.target.value)} />
    <div className="flex flex-wrap items-center gap-2">
      <select className="az-control" aria-label="Filter tasks" value={activeFilter} onChange={(e) => onFilterChange(e.target.value as FilterKey)}>
        {Object.entries(filters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <details className="relative">
        <summary className="az-control cursor-pointer">View options</summary>
        <div className="absolute right-0 z-20 mt-1 grid min-w-[12rem] gap-2 rounded-xl border border-[var(--az-border)] bg-[var(--az-surface-1)] p-3">
          <label>View <select className="az-control w-full capitalize" value={view} onChange={(e) => store.setViewMode(e.target.value as ViewMode)}>
            {['list', 'board', 'timeline'].map((key) => <option key={key}>{key}</option>)}
          </select></label>
          <label>Sort <select className="az-control w-full" value={sort} onChange={(e) => store.setSortMode(e.target.value as SortMode)}>
            {Object.entries(sorts).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          {activeFilter !== 'archived' && view !== 'timeline' && <button type="button" className="az-control" aria-pressed={selecting} onClick={() => store.setSelectionMode(!selecting)}>{selecting ? 'End selection' : 'Select tasks'}</button>}
          <button type="button" className="az-control" onClick={() => window.dispatchEvent(new Event('az:open-command'))}>Commands</button>
        </div>
      </details>
    </div>
  </section>;
}
