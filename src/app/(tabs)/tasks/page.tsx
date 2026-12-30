'use client';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import TaskHeader from './components/TaskList/TaskHeader';
import TaskFilters, { TaskViewOptions } from './components/TaskFilters/TaskFilters';
import QuickAddSheet from './components/QuickAdd/QuickAddSheet';
import FocusCard from './components/FocusCard/FocusCard';
import SmartPlanSection from './components/SmartPlanSection/SmartPlanSection';
import TaskList from './components/TaskList/TaskList';
import EmptyState from './components/EmptyState/EmptyState';
import { useTaskFilters } from './hooks/useTaskFilters';
import { useTaskAnalytics } from './hooks/useTaskAnalytics';
import { useLocalDay } from './hooks/useLocalDay';
import { useTaskStore } from '@/lib/store/taskStore';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { DurableStorageError } from '@/lib/store/durablePersist';
import { openSession } from './utils/taskSessions';
import type { FilterKey, Task } from './types';
import { isActive, isOverdue, isToday } from './utils/taskFilters';
import { taskLinkIntent } from './utils/taskLinks';
import { matchesTaskSearch } from './utils/taskBatch';
import TabErrorBoundary from '@/components/shared/TabErrorBoundary';
import TaskDialog, { TaskDialogFocus, taskOverlayOpen } from './components/TaskDialog/TaskDialog';
import type { SwipeAction } from './components/TaskCard/useCardSwipe';
import { offsetDay } from '@/lib/utils/helpers';
import { triggerHaptic } from '@/lib/native/haptics';
import './tasks.css';
import './task-workroom.css';

const TaskDetailsModal = dynamic(() => import('./components/TaskDetailsModal/TaskDetailsModal'));
const TaskCommands = dynamic(() => import('./components/CommandPalette/TaskCommands'));
const TaskActivitySheet = dynamic(() => import('./components/DashboardSheet/TaskActivitySheet'));
const Timeline = dynamic(() => import('./components/Timeline/Timeline'));
const ArchivedTasks = dynamic(() => import('./components/Archived/ArchivedTasks'));
const TaskBoard = dynamic(() => import('./components/TaskBoard/TaskBoard'));
const priority = { critical: 0, high: 1, medium: 2, low: 3 };
const energy = { high: 0, medium: 1, low: 2 };
const filterKeys: FilterKey[] = ['all', 'today', 'in-progress', 'inbox', 'overdue', 'high', 'completed', 'archived'];
type Overlay = { type: 'add' | 'activity' | 'commands' | 'options' }
  | { type: 'details'; id: string }
  | { type: 'switch-focus'; current: Task; target: Task };

function TasksPageInner() {
  const tasks = useTaskStore((s) => s.tasks);
  const query = useTaskStore((s) => s.searchQuery);
  const sort = useTaskStore((s) => s.sortMode);
  const view = useTaskStore((s) => s.viewMode);
  const selectedIds = useTaskStore(s => s.selectedIds);
  const selecting = useTaskStore(s => s.isSelectionMode);
  const focused = useTaskStore(s => s.focusedTask);
  const bn = useSettingsStore(s => s.language === 'bn');
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [notice, setNotice] = useState('');
  const [savedTask, setSavedTask] = useState<string | null>(null);
  const [focusError, setFocusError] = useState('');
  const [swiped, setSwiped] = useState<{ text: string; undo?: () => void } | null>(null);
  const workspaceFocus = useRef<HTMLElement | null>(null);
  const day = useLocalDay();
  const { filter, setFilter, filteredTasks } = useTaskFilters(tasks);
  const stats = useTaskAnalytics(tasks);
  const search = useSearchParams().toString();
  const router = useRouter();
  const handled = useRef('');
  const closeOverlay = () => setOverlay(null);
  const startFocus = useCallback((t: Task) => {
    const state = useTaskStore.getState();
    const fresh = state.tasks.find(task => task.id === t.id);
    if (!fresh || !isActive(fresh) || !state.canComplete(fresh.id)) {
      setNotice(bn ? 'কাজটি ফোকাসের জন্য প্রস্তুত নয়।' : 'This task is not ready for focus.');
      setOverlay(null);
      return;
    }
    if (state.focusedTask && state.focusedTask.id !== fresh.id) {
      setFocusError('');
      setOverlay({ type: 'switch-focus', current: state.focusedTask, target: fresh });
      return;
    }
    try { state.startSession(fresh.id, openSession(fresh)?.type || 'focus'); setOverlay(null); }
    catch (error) { setOverlay(null); if (error instanceof DurableStorageError) setNotice(error.message); else throw error; }
  }, [bn]);
  const openDetails = useCallback((t: Task) => setOverlay({ type: 'details', id: t.id }), []);
  const detailsTask = overlay?.type === 'details' ? tasks.find((t) => t.id === overlay.id) : undefined;
  const store = useTaskStore.getState();

  useEffect(() => {
    const apply = () => {
      const params = new URLSearchParams(search);
      const requestedFilter = params.get('filter') as FilterKey | null;
      if (requestedFilter && filterKeys.includes(requestedFilter)) setFilter(requestedFilter);
      const intent = taskLinkIntent(params, useTaskStore.getState().tasks);
      if (!intent) { handled.current = ''; return; }
      if (handled.current === search) return;
      handled.current = search;
      setNotice(intent.type === 'notice' ? intent.text : '');
      if (intent.type === 'focus') startFocus(intent.task);
      if (intent.type === 'details') openDetails(intent.task);
      if (intent.type === 'add') setOverlay({ type: 'add' });
      ['action', 'focus', 'task'].forEach((key) => params.delete(key));
      router.replace(`/tasks/${params.size ? `?${params}` : ''}${window.location.hash}`, { scroll: false });
    };
    if (useTaskStore.persist.hasHydrated()) apply();
    else return useTaskStore.persist.onFinishHydration(apply);
  }, [search, router, startFocus, openDetails, setFilter]);

  useEffect(() => {
    const add = () => { if (!taskOverlayOpen()) setOverlay(current => current || { type: 'add' }); };
    const keys = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || (!event.ctrlKey && !event.metaKey) || taskOverlayOpen()) return;
      const key = event.key.toLowerCase();
      if (key !== 'n' && key !== 'k') return;
      event.preventDefault();
      setOverlay(current => current || { type: key === 'n' ? 'add' : 'commands' });
    };
    window.addEventListener('az:open-quick-add', add);
    window.addEventListener('keydown', keys);
    return () => { window.removeEventListener('az:open-quick-add', add); window.removeEventListener('keydown', keys); };
  }, []);

  const nextTask = useMemo(() => {
    const weight = (t: Task) => isOverdue(t, day) ? 0 : isToday(t, day) ? 1 : 2;
    const byId = new Map(tasks.map(t => [t.id, t]));
    return tasks.reduce<Task | undefined>((next, task) => {
      if (!isActive(task) || task.dependencies?.some(dep => dep.type === 'requires' && !byId.get(dep.taskId)?.completed)) return next;
      if (!next) return task;
      const order = weight(task) - weight(next) || priority[task.priority] - priority[next.priority] || (task.dueDate || '~').localeCompare(next.dueDate || '~');
      return order < 0 ? task : next;
    }, undefined);
  }, [tasks, day]);
  const display = useMemo(() => {
    const searchText = query.trim().toLowerCase();
    const result = filteredTasks.filter(t => matchesTaskSearch(t, searchText));
    return result.sort((a, b) => {
      switch (sort) {
        case 'priority': return priority[a.priority] - priority[b.priority];
        case 'dueDate': return (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
        case 'created': return Date.parse(b.createdAt) - Date.parse(a.createdAt);
        case 'energy': return energy[a.energyLevel || 'low'] - energy[b.energyLevel || 'low'];
        case 'title': return a.title.localeCompare(b.title);
        default: return (a.position || 0) - (b.position || 0);
      }
    });
  }, [query, filteredTasks, sort]);
  const firstUse = !tasks.length && filter === 'all' && !query.trim();
  const swipe = useCallback((task: Task, action: SwipeAction) => {
    const state = useTaskStore.getState();
    const before = state.undoStack[0];
    try {
      state.updateTask(task.id, action === 'complete' ? { completed: true } : { status: 'upcoming', dueDate: offsetDay(day, 1) });
    } catch (error) {
      if (!(error instanceof DurableStorageError)) throw error;
      setSwiped(null); setNotice(error.message); return;
    }
    const entry = useTaskStore.getState().undoStack[0];
    if (!entry || entry === before) return;
    void triggerHaptic('success');
    setSwiped({ text: action === 'complete' ? (bn ? 'কাজ সম্পন্ন হয়েছে।' : 'Task completed.') : (bn ? 'আগামীকালের জন্য রাখা হয়েছে।' : 'Moved to tomorrow.'), undo: () => {
      const latest = useTaskStore.getState();
      // Never undo an unrelated, newer change.
      if (latest.undoStack[0] !== entry) { setSwiped({ text: bn ? 'এরপর অন্য পরিবর্তন হয়েছে, তাই ফেরানো যায়নি।' : 'A newer change prevents this undo.' }); return; }
      try { latest.undo(); setSwiped(null); }
      catch (error) { if (!(error instanceof DurableStorageError)) throw error; setSwiped({ text: error.message }); }
    } });
  }, [bn, day]);
  const toggle = useCallback((id: string) => {
    const state = useTaskStore.getState();
    const task = state.tasks.find(t => t.id === id);
    if (task && !task.completed && task.status !== 'archived') swipe(task, 'complete');
    else { setSwiped(null); state.toggleTask(id); }
  }, [swipe]);
  useEffect(() => {
    if (!swiped) return;
    const timer = window.setTimeout(() => setSwiped(null), 6000);
    return () => window.clearTimeout(timer);
  }, [swiped]);
  const canSelect = filter !== 'archived' && view !== 'timeline';
  useEffect(() => {
    if (!selecting) return;
    const current = useTaskStore.getState();
    if (!canSelect) { current.clearSelection(); return; }
    const displayed = new Set(display.map(task => task.id));
    const kept = current.selectedIds.filter(id => displayed.has(id));
    if (kept.length !== current.selectedIds.length) current.selectAll(kept);
  }, [canSelect, display, selecting, selectedIds]);

  return <TaskDialogFocus.Provider value={workspaceFocus}><div className="az-root az-workroom" onFocusCapture={event => {
    if (event.target instanceof HTMLElement && !event.target.closest('dialog')) workspaceFocus.current = event.target;
  }}>
    <div className="az-workroom-content">
      <TaskHeader stats={stats} bn={bn} day={day} onToggleDashboard={() => setOverlay({ type: 'activity' })}
        onAdd={() => setOverlay({ type: 'add' })} nextTaskTitle={focused ? undefined : nextTask?.title} onStartNext={() => nextTask && startFocus(nextTask)} />
      {notice && <p role="status" className="mb-3 rounded-xl border border-[var(--az-border)] p-3">{notice}</p>}
      <FocusCard />
      {savedTask && tasks.some(task => task.id === savedTask) && <div className="az-workroom-saved" role="status"><span>{bn ? 'কাজ সেভ হয়েছে।' : 'Task saved.'}</span>
        <button type="button" className="az-dialog-secondary" onClick={() => { setOverlay({ type: 'details', id: savedTask }); setSavedTask(null); }}>{bn ? 'সেভ করা কাজ দেখুন' : 'View saved task'}</button>
      </div>}
      {!firstUse && <TaskFilters bn={bn} activeFilter={filter} count={display.length} onFilterChange={setFilter} onOptions={() => setOverlay({ type: 'options' })} />}
      <SmartPlanSection tasks={tasks} onFocus={startFocus} onOpenDetails={openDetails} onShowToday={() => setFilter('today')}
        onCarryForward={(t) => store.updateTask(t.id, { status: 'today', dueDate: day })} onArchive={(t) => store.archiveTask(t.id)} />
      {firstUse ? <EmptyState /> : filter === 'archived' ? <ArchivedTasks tasks={display} /> : view === 'timeline' ? <Timeline tasks={display} bn={bn} onToggle={toggle} onOpenDetails={openDetails} />
        : view === 'board' ? <TaskBoard tasks={display} filter={filter} onToggle={toggle} onFocus={startFocus} onOpenDetails={openDetails} />
        : <TaskList tasks={display} filter={filter} onToggle={toggle} onSwipe={swipe} onFocus={startFocus} onOpenDetails={openDetails}
          onReorder={sort === 'manual' && filter === 'all' && !query.trim() && !selecting ? store.reorderTasks : undefined} />}
    </div>
    {swiped && <div className="az-undo-bar" role="status"><span>{swiped.text}</span>
      {swiped.undo && <button type="button" onClick={swiped.undo}>{bn ? 'ফেরান' : 'Undo'}</button>}
    </div>}
    {detailsTask && <TaskDetailsModal key={detailsTask.id} task={detailsTask} onClose={closeOverlay} />}
    {overlay?.type === 'activity' && <TaskActivitySheet tasks={tasks} bn={bn} onClose={closeOverlay} />}
    {overlay?.type === 'add' && <QuickAddSheet onClose={closeOverlay} onSaved={id => { setSavedTask(id); closeOverlay(); }} />}
    {overlay?.type === 'options' && <TaskViewOptions bn={bn} canSelect={canSelect} onDismiss={closeOverlay} onCommands={() => setOverlay({ type: 'commands' })} />}
    {overlay?.type === 'commands' && <TaskCommands bn={bn} canSelect={canSelect} next={nextTask} onClose={closeOverlay} onAdd={() => setOverlay({ type: 'add' })} onTask={openDetails} onFocus={startFocus} />}
    {overlay?.type === 'switch-focus' && <TaskDialog title={bn ? 'চলতি ফোকাস বদলাবেন?' : 'Switch focus?'} kind="alert" onDismiss={closeOverlay} initialFocus="[data-task-cancel]"
      footer={<><button type="button" className="az-dialog-secondary" data-task-cancel onClick={closeOverlay}>{bn ? 'চলতি ফোকাস রাখুন' : 'Keep current focus'}</button>
        <button type="button" className="az-dialog-primary" onClick={() => {
          const state = useTaskStore.getState();
          if (state.focusedTask?.id !== overlay.current.id || state.tasks.find(t => t.id === overlay.target.id) !== overlay.target || !state.canComplete(overlay.target.id)) {
            setFocusError(bn ? 'কাজ বা ফোকাস বদলেছে। আবার বেছে নিন।' : 'The task or focus changed. Close and choose again.'); return;
          }
          try { state.startSession(overlay.target.id, openSession(overlay.target)?.type || 'focus'); closeOverlay(); }
          catch (error) { if (error instanceof DurableStorageError) setFocusError(error.message); else throw error; }
        }}>{bn ? 'বদলে শুরু করুন' : 'Switch and start'}</button></>}>
      <p className="az-dialog-detail">{bn ? 'বদলালে চলতি সেশন শেষ হবে এবং নতুন কাজ শুরু হবে।' : 'Switching finishes the current session before starting the next one.'}</p>
      <dl className="az-focus-review"><dt>{bn ? 'চলতি কাজ' : 'Current task'}</dt><dd dir="auto">{overlay.current.title}</dd><dt>{bn ? 'নতুন কাজ' : 'Next task'}</dt><dd dir="auto">{overlay.target.title}</dd></dl>
      {focusError && <p role="alert" className="az-dialog-error">{focusError}</p>}
    </TaskDialog>}
  </div></TaskDialogFocus.Provider>;
}

export default function TasksPage() {
  return <TabErrorBoundary fallbackTitle="Tasks tab crashed"><Suspense fallback={<p role="status">Loading tasks...</p>}><TasksPageInner /></Suspense></TabErrorBoundary>;
}
