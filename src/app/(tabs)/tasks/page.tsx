'use client';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import TaskHeader from './components/TaskList/TaskHeader';
import QuickAdd from './components/QuickAdd/QuickAdd';
import TaskFilters from './components/TaskFilters/TaskFilters';
import FocusCard from './components/FocusCard/FocusCard';
import SmartPlanSection from './components/SmartPlanSection/SmartPlanSection';
import TaskList from './components/TaskList/TaskList';
import { useTaskFilters } from './hooks/useTaskFilters';
import { useTaskAnalytics } from './hooks/useTaskAnalytics';
import { useLocalDay } from './hooks/useLocalDay';
import { useTaskStore } from '@/lib/store/taskStore';
import { DurableStorageError } from '@/lib/store/durablePersist';
import { openSession } from './utils/taskSessions';
import type { Task } from './types';
import { isActive, isOverdue, isToday } from './utils/taskFilters';
import { taskLinkIntent } from './utils/taskLinks';
import TabErrorBoundary from '@/components/shared/TabErrorBoundary';
import './tasks.css';

const TaskDetailsModal = dynamic(() => import('./components/TaskDetailsModal/TaskDetailsModal'));
const CommandPalette = dynamic(() => import('./components/CommandPalette/CommandPalette'), { ssr: false });
const DashboardSheet = dynamic(() => import('./components/DashboardSheet/DashboardSheet'));
const Timeline = dynamic(() => import('./components/Timeline/Timeline'));
const ArchivedTasks = dynamic(() => import('./components/Archived/ArchivedTasks'));
const TaskBoard = dynamic(() => import('./components/TaskBoard/TaskBoard'));
const priority = { critical: 0, high: 1, medium: 2, low: 3 };
const energy = { high: 0, medium: 1, low: 2 };

function TasksPageInner() {
  const tasks = useTaskStore((s) => s.tasks);
  const query = useTaskStore((s) => s.searchQuery);
  const sort = useTaskStore((s) => s.sortMode);
  const view = useTaskStore((s) => s.viewMode);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState(false);
  const [notice, setNotice] = useState('');
  const day = useLocalDay();
  const { filter, setFilter, filteredTasks } = useTaskFilters(tasks);
  const stats = useTaskAnalytics(tasks);
  const search = useSearchParams().toString();
  const router = useRouter();
  const handled = useRef('');
  const startFocus = useCallback((t: Task) => {
    try { useTaskStore.getState().startSession(t.id, openSession(t)?.type || 'focus'); }
    catch (error) { if (error instanceof DurableStorageError) setNotice(error.message); else throw error; }
  }, []);
  const openDetails = useCallback((t: Task) => setDetailsId(t.id), []);
  const detailsTask = detailsId ? tasks.find((t) => t.id === detailsId) : undefined;
  const store = useTaskStore.getState();

  useEffect(() => {
    const apply = () => {
      const params = new URLSearchParams(search);
      const intent = taskLinkIntent(params, useTaskStore.getState().tasks);
      if (!intent) { handled.current = ''; return; }
      if (handled.current === search) return;
      handled.current = search;
      setNotice(intent.type === 'notice' ? intent.text : '');
      if (intent.type === 'focus') startFocus(intent.task);
      if (intent.type === 'details') openDetails(intent.task);
      if (intent.type === 'add') window.dispatchEvent(new Event('az:open-quick-add'));
      ['action', 'focus', 'task'].forEach((key) => params.delete(key));
      router.replace(`/tasks/${params.size ? `?${params}` : ''}${window.location.hash}`, { scroll: false });
    };
    if (useTaskStore.persist.hasHydrated()) apply();
    else return useTaskStore.persist.onFinishHydration(apply);
  }, [search, router, startFocus, openDetails]);

  const nextTask = useMemo(() => {
    const weight = (t: Task) => isOverdue(t, day) ? 0 : isToday(t, day) ? 1 : 2;
    return tasks.filter(isActive).sort((a, b) => weight(a) - weight(b) || priority[a.priority] - priority[b.priority] || (a.dueDate || '~').localeCompare(b.dueDate || '~'))[0];
  }, [tasks, day]);
  const display = useMemo(() => {
    const searchText = query.trim().toLowerCase();
    const result = filteredTasks.filter((t) => !searchText || [t.title, t.description, ...t.tags || []].some((v) => v?.toLowerCase().includes(searchText)));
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

  return <div className="az-root min-h-[100dvh] bg-[var(--az-bg)]">
    <div className="mx-auto max-w-[680px] px-4 pb-32 pt-4 sm:px-6">
      {notice && <p role="status" className="mb-3 rounded-xl border border-[var(--az-border)] p-3">{notice}</p>}
      <TaskHeader stats={stats} onToggleDashboard={() => setDashboard(true)} nextTaskTitle={nextTask?.title} onStartNext={() => nextTask && startFocus(nextTask)} />
      <FocusCard />
      <SmartPlanSection tasks={tasks} onFocus={startFocus} onOpenDetails={openDetails} onShowToday={() => setFilter('today')}
        onCarryForward={(t) => store.updateTask(t.id, { status: 'today', dueDate: day })} onArchive={(t) => store.archiveTask(t.id)} />
      <TaskFilters activeFilter={filter} onFilterChange={setFilter} />
      {filter === 'archived' ? <ArchivedTasks tasks={display} /> : view === 'timeline' ? <Timeline tasks={display} onToggle={store.toggleTask} onOpenDetails={openDetails} />
        : view === 'board' ? <TaskBoard tasks={display} onToggle={store.toggleTask} onFocus={startFocus} onOpenDetails={openDetails} />
        : <TaskList tasks={display} onToggle={store.toggleTask} onFocus={startFocus} onOpenDetails={openDetails} onReorder={store.reorderTasks} />}
    </div>
    {detailsTask && <TaskDetailsModal key={detailsTask.id} task={detailsTask} onClose={() => setDetailsId(null)} />}
    {dashboard && <DashboardSheet tasks={tasks} isOpen onClose={() => setDashboard(false)} />}
    <QuickAdd />
    <button type="button" aria-label="Quick add task" className="fixed right-5 z-40 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--az-accent)] text-3xl text-white shadow-lg" style={{ bottom: 'calc(5.5rem + env(safe-area-inset-bottom))' }} onClick={() => window.dispatchEvent(new Event('az:open-quick-add'))}>+</button>
    <CommandPalette />
  </div>;
}

export default function TasksPage() {
  return <TabErrorBoundary fallbackTitle="Tasks tab crashed"><Suspense fallback={<p role="status">Loading tasks...</p>}><TasksPageInner /></Suspense></TabErrorBoundary>;
}
