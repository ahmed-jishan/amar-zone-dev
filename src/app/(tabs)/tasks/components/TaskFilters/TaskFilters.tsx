'use client';
import type { FilterKey, SortMode, ViewMode } from '../../types';
import { useTaskStore } from '@/lib/store/taskStore';
import { List, Columns3, CalendarRange, Search, SlidersHorizontal, X } from 'lucide-react';
import TaskDialog from '../TaskDialog/TaskDialog';

const filters: Record<FilterKey, [string, string]> = {
  all: ['All tasks', 'সব কাজ'], today: ['Today', 'আজ'], 'in-progress': ['In progress', 'চলছে'], inbox: ['Inbox', 'ইনবক্স'],
  overdue: ['Overdue', 'সময় পেরিয়েছে'], high: ['High priority', 'জরুরি'], completed: ['Completed', 'সম্পন্ন'], archived: ['Archived', 'আর্কাইভ'],
};
const sorts: Record<SortMode, [string, string]> = {
  manual: ['Manual', 'নিজের ক্রম'], priority: ['Priority', 'অগ্রাধিকার'], dueDate: ['Due date', 'শেষ তারিখ'],
  created: ['Newest', 'নতুন আগে'], energy: ['Energy', 'শক্তির মাত্রা'], title: ['Title', 'শিরোনাম'],
};
const views = [
  { key: 'list', en: 'List', bn: 'তালিকা', icon: List },
  { key: 'board', en: 'Board', bn: 'বোর্ড', icon: Columns3 },
  { key: 'timeline', en: 'Timeline', bn: 'সময়রেখা', icon: CalendarRange },
] as const;

export default function TaskFilters({ bn, activeFilter, count, onFilterChange, onOptions }: {
  bn: boolean; activeFilter: FilterKey; count: number; onFilterChange: (f: FilterKey) => void; onOptions: () => void;
}) {
  const search = useTaskStore((s) => s.searchQuery);
  const view = useTaskStore((s) => s.viewMode);
  const store = useTaskStore.getState();
  const index = bn ? 1 : 0;
  return <section aria-label={bn ? 'কাজ খোঁজ ও ফিল্টার' : 'Task filters'} className="az-filter-bar az-control-surface">
    <div className="az-filter-search">
      <Search size={18} aria-hidden="true" />
      <input type="search" aria-label={bn ? 'কাজ খুঁজুন' : 'Search tasks'} placeholder={bn ? 'কাজ বা ট্যাগ খুঁজুন' : 'Search tasks or tags'} value={search} onChange={event => store.setSearchQuery(event.target.value)} />
      {search && <button type="button" className="az-filter-clear" aria-label={bn ? 'খোঁজ মুছুন' : 'Clear task search'} onClick={() => store.setSearchQuery('')}><X size={18} aria-hidden="true" /></button>}
    </div>
    {activeFilter !== 'archived' && <div className="az-view-segment" role="group" aria-label={bn ? 'দেখার ধরন' : 'Task views'}>
      {views.map(({ key, ...item }) => <button type="button" key={key} aria-pressed={view === key} onClick={() => store.setViewMode(key as ViewMode)}>
        <item.icon size={16} aria-hidden="true" />{bn ? item.bn : item.en}
      </button>)}
    </div>}
    <div className="az-filter-row">
      <select className="az-control" aria-label={bn ? 'কাজ ফিল্টার করুন' : 'Filter tasks'} value={activeFilter} onChange={event => onFilterChange(event.target.value as FilterKey)}>
        {Object.entries(filters).map(([key, labels]) => <option key={key} value={key}>{labels[index]}</option>)}
      </select>
      <button type="button" className="az-dialog-secondary" aria-haspopup="dialog" onClick={onOptions}><SlidersHorizontal size={16} aria-hidden="true" />{bn ? 'ভিউ অপশন' : 'View options'}</button>
      <p className="az-filter-results" role="status">{bn ? `${count.toLocaleString('bn-BD')}টি ফল` : `${count} ${count === 1 ? 'result' : 'results'}`}</p>
    </div>
  </section>;
}

export function TaskViewOptions({ bn, canSelect, onDismiss, onCommands }: { bn: boolean; canSelect: boolean; onDismiss: () => void; onCommands: () => void }) {
  const sort = useTaskStore(s => s.sortMode);
  const selecting = useTaskStore(s => s.isSelectionMode);
  const store = useTaskStore.getState();
  return <TaskDialog title={bn ? 'ভিউ অপশন' : 'View options'} onDismiss={onDismiss} initialFocus="[data-az-sort]"
    footer={<button type="button" className="az-dialog-primary" onClick={onDismiss}>{bn ? 'ঠিক আছে' : 'Done'}</button>}>
    <div className="az-quick-form">
      <label className="az-dialog-field">{bn ? 'সাজানোর ক্রম' : 'Sort'}<select data-az-sort className="az-control" value={sort} onChange={event => store.setSortMode(event.target.value as SortMode)}>
        {Object.entries(sorts).map(([key, labels]) => <option key={key} value={key}>{labels[bn ? 1 : 0]}</option>)}
      </select></label>
      {canSelect && <button type="button" className="az-dialog-secondary" aria-pressed={selecting} onClick={() => { store.setSelectionMode(!selecting); onDismiss(); }}>
        {selecting ? (bn ? 'কাজ বাছাই বন্ধ করুন' : 'End selection') : (bn ? 'কাজ বাছাই করুন' : 'Select tasks')}
      </button>}
      <button type="button" className="az-dialog-secondary" onClick={onCommands}>{bn ? 'কমান্ড ও দ্রুত খোঁজ' : 'Commands'}</button>
    </div>
  </TaskDialog>;
}
