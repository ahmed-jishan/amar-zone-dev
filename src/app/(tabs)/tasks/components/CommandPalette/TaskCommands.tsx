'use client';

import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { CalendarRange, CheckSquare, Columns3, List, Play, Plus, Search, SlidersHorizontal, Undo2, X } from 'lucide-react';
import { useTaskStore } from '@/lib/store/taskStore';
import { DurableStorageError } from '@/lib/store/durablePersist';
import type { Task } from '../../types';
import { openSession } from '../../utils/taskSessions';
import TaskDialog from '../TaskDialog/TaskDialog';

export default function TaskCommands({ bn, canSelect, next, onClose, onAdd, onTask, onFocus }: {
  bn: boolean; canSelect: boolean; next?: Task; onClose: () => void; onAdd: () => void;
  onTask: (task: Task) => void; onFocus: (task: Task) => void;
}) {
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const tasks = useTaskStore(s => s.tasks);
  const focused = useTaskStore(s => s.focusedTask);
  const canUndo = useTaskStore(s => s.canUndo);
  const hint = useId();
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  function run(action: () => void) {
    try { action(); onClose(); }
    catch (failure) { setError(failure instanceof DurableStorageError ? failure.message : (bn ? 'কমান্ডটি সম্পন্ন হয়নি।' : 'The command could not be completed.')); }
  }
  const state = useTaskStore.getState();
  const session = focused ? openSession(focused) : undefined;
  const commands = [
    { id: 'add', label: bn ? 'নতুন কাজ যোগ করুন' : 'Create new task', icon: Plus, action: onAdd },
    ...(canSelect ? [{ id: 'select', label: bn ? 'কাজ বাছাই করুন' : 'Enter task selection mode', icon: CheckSquare, action: () => run(() => state.setSelectionMode(true)) }] : []),
    ...(canUndo ? [{ id: 'undo', label: bn ? 'শেষ কাজটি পূর্বাবস্থায় ফেরান' : 'Undo last action', icon: Undo2, action: () => run(state.undo) }] : []),
    ...(focused && session ? [{ id: 'stop', label: bn ? 'চলতি ফোকাস শেষ করুন' : 'Finish current focus', icon: X, action: () => run(() => state.endSession(focused.id, session.id)) }]
      : next ? [{ id: 'focus', label: bn ? 'পরের কাজে ফোকাস শুরু করুন' : 'Focus on next open task', icon: Play, action: () => onFocus(next) }] : []),
    { id: 'list', label: bn ? 'তালিকা দেখুন' : 'Switch to List view', icon: List, action: () => run(() => state.setViewMode('list')) },
    { id: 'board', label: bn ? 'বোর্ড দেখুন' : 'Switch to Board view', icon: Columns3, action: () => run(() => state.setViewMode('board')) },
    { id: 'timeline', label: bn ? 'সময়রেখা দেখুন' : 'Switch to Timeline view', icon: CalendarRange, action: () => run(() => state.setViewMode('timeline')) },
    { id: 'priority', label: bn ? 'অগ্রাধিকার অনুযায়ী সাজান' : 'Sort by priority', icon: SlidersHorizontal, action: () => run(() => state.setSortMode('priority')) },
    { id: 'due', label: bn ? 'শেষ তারিখ অনুযায়ী সাজান' : 'Sort by due date', icon: SlidersHorizontal, action: () => run(() => state.setSortMode('dueDate')) },
    { id: 'manual', label: bn ? 'নিজের সাজানো ক্রম দেখুন' : 'Sort manually', icon: SlidersHorizontal, action: () => run(() => state.setSortMode('manual')) },
    { id: 'clear', label: bn ? 'কাজের খোঁজ মুছুন' : 'Clear task search', icon: Search, action: () => run(() => state.setSearchQuery('')) },
  ];
  const needle = query.trim().toLowerCase();
  const actions = commands.filter(command => command.label.toLowerCase().includes(needle));
  const matches = needle ? tasks.filter(task => task.status !== 'archived' && task.title.toLowerCase().includes(needle)).slice(0, 6) : [];

  function navigate(event: KeyboardEvent<HTMLInputElement | HTMLDivElement>, fromInput: boolean) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    const buttons = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button') || []);
    if (!buttons.length) return;
    if (fromInput && event.key === 'Enter') { event.preventDefault(); buttons[0].click(); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const direction = event.key === 'ArrowDown' ? 1 : -1;
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (fromInput) (direction > 0 ? buttons[0] : buttons.at(-1))?.focus();
    else (buttons[current + direction] || search.current)?.focus();
  }

  return <TaskDialog kind="palette" title={bn ? 'কমান্ড ও দ্রুত খোঁজ' : 'Task commands'} onDismiss={onClose} initialFocus="[data-command-query]">
    <div className="az-filter-search">
      <Search size={18} aria-hidden="true" />
      <input ref={search} data-command-query type="search" aria-label={bn ? 'কমান্ড বা কাজ খুঁজুন' : 'Search tasks or commands'} aria-describedby={hint}
        placeholder={bn ? 'কমান্ড বা কাজ খুঁজুন' : 'Search tasks or commands'} value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => navigate(event, true)} />
    </div>
    <p id={hint} className="az-command-hint">{bn ? 'তীর চিহ্নের কী দিয়ে বাছুন, Enter দিয়ে খুলুন।' : 'Use the arrow keys to browse, then Enter to choose.'}</p>
    {error && <p role="alert" className="az-dialog-error">{error}</p>}
    <div ref={list} className="az-command-list" onKeyDown={event => navigate(event, false)}>
      {!matches.length && !actions.length && <p role="status" className="az-dialog-detail">{bn ? 'কোনো কমান্ড বা কাজ মেলেনি।' : 'No matching commands or tasks.'}</p>}
      {matches.length > 0 && <section aria-label={bn ? 'মিলে যাওয়া কাজ' : 'Matching tasks'}>
        <h3>{bn ? 'কাজ' : 'Tasks'}</h3>
        {matches.map(task => <button type="button" key={task.id} onClick={() => onTask(task)}><CheckSquare size={17} aria-hidden="true" /><span dir="auto">{task.title}</span></button>)}
      </section>}
      {actions.length > 0 && <section aria-label={bn ? 'কমান্ড' : 'Commands'}>
        <h3>{bn ? 'কমান্ড' : 'Commands'}</h3>
        {actions.map(({ id, label, icon: Icon, action }) => <button type="button" key={id} onClick={action}><Icon size={17} aria-hidden="true" /><span>{label}</span></button>)}
      </section>}
    </div>
  </TaskDialog>;
}
