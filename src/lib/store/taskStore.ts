import { create } from 'zustand';
import { durablePersist } from './durablePersist';
import type { Task, CreateTaskInput, SortMode, ViewMode, TimeSession, TaskReminder } from '@/app/(tabs)/tasks/types';
import { generateId, offsetDay, todayISO } from '@/lib/utils/helpers';
import { isActive, isToday } from '@/app/(tabs)/tasks/utils/taskFilters';
import { changeTask, restoreTask, rollRecurring } from '@/app/(tabs)/tasks/utils/taskTransitions';
import { completionDays } from '@/app/(tabs)/tasks/utils/taskActivity';
import { openSession, settleSession } from '@/app/(tabs)/tasks/utils/taskSessions';
import { isSameTaskGroup, selectedTasks } from '@/app/(tabs)/tasks/utils/taskBatch';

export type TaskUndoAction = { deleted: Task[] } | { before: Map<string, Partial<Task>> };
export type TaskBatchAction = { type: 'delete'; archived: boolean } | { type: 'archive' | 'restore' | 'complete' } | { type: 'priority'; priority: Task['priority'] };
export interface TaskState {
  tasks: Task[];
  focusedTask: Task | null;
  setFocusedTask: (task: Task | null) => void;
  addTask: (task: CreateTaskInput) => string;
  updateTask: (id: string, updates: Partial<Task>) => void;
  deleteTask: (id: string) => void;
  toggleComplete: (id: string) => void;
  toggleTask: (id: string) => void;
  getTodaysTasks: () => Task[];
  refreshRecurring: (day?: string) => void;
  undoStack: TaskUndoAction[];
  canUndo: boolean;
  undo: () => void;
  selectedIds: string[];
  toggleSelect: (id: string) => void;
  selectAll: (ids: string[]) => void;
  clearSelection: () => void;
  isSelectionMode: boolean;
  setSelectionMode: (v: boolean) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  sortMode: SortMode;
  setSortMode: (m: SortMode) => void;
  viewMode: ViewMode;
  setViewMode: (m: ViewMode) => void;
  reorderTasks: (orderedIds: string[]) => void;
  bulkDelete: () => void;
  bulkComplete: (completed: boolean) => void;
  bulkArchive: () => void;
  bulkSetPriority: (priority: Task['priority']) => void;
  bulkSetStatus: (status: Task['status']) => void;
  bulkSetDueDate: (dueDate: string | undefined) => void;
  // False rejects a stale batch; null means no changes were needed.
  applyTaskBatch: (reviewed: readonly Task[], action: TaskBatchAction) => TaskUndoAction | null | false;
  archiveCompletedOlderThan: (days: number) => void;
  archiveTask: (id: string) => void;
  unarchiveTask: (id: string) => void;
  startSession: (taskId: string, type: TimeSession['type']) => string;
  pauseSession: (taskId: string, sessionId: string) => void;
  endSession: (taskId: string, sessionId: string) => void;
  addReminder: (taskId: string, reminder: Omit<TaskReminder, 'id' | 'triggered'>) => void;
  removeReminder: (taskId: string, reminderId: string) => void;
  markReminderTriggered: (taskId: string, reminderId: string, expectedAt?: string) => void;
  canComplete: (taskId: string) => boolean;
  getBlockedTasks: (taskId: string) => Task[];
}

const focusFrom = (tasks: Task[]) => tasks.find((t) => isActive(t) && openSession(t)) ?? null;
const deselect = { selectedIds: [], isSelectionMode: false };

export const useTaskStore = create<TaskState>()(durablePersist((set, get) => {
  function writeTasks(tasks: Task[], extra?: Partial<TaskState>) {
    set({ tasks, focusedTask: focusFrom(tasks), ...extra });
  }
  function history(action: TaskUndoAction) {
    return { undoStack: [action, ...get().undoStack].slice(0, 50), canUndo: true };
  }
  function keepOtherSelections(changed: { has: (id: string) => boolean }) {
    return { selectedIds: get().selectedIds.filter(id => !changed.has(id)) };
  }
  function edit(ids: string[], update: Partial<Task> | ((task: Task) => Partial<Task>), selection: 'keep' | 'clear' | 'prune' = 'keep') {
    const selected = new Set(ids);
    const before = new Map<string, Partial<Task>>();
    const now = new Date();
    const tasks = get().tasks.map((task) => {
      if (!selected.has(task.id)) return task;
      const changes = typeof update === 'function' ? update(task) : update;
      if (!task.completed && (changes.completed || changes.status === 'completed') && !get().canComplete(task.id)) return task;
      const next = changeTask(task, changes, now);
      const fields = (Object.keys(next) as (keyof Task)[]).filter((key) => key !== 'updatedAt' && next[key] !== task[key]);
      if (!fields.length) return task;
      // Reopening or undoing a task edit must not restart a closed timer.
      before.set(task.id, Object.fromEntries(fields.filter((key) => key !== 'sessions' && key !== 'actualTime').map((key) => [key, task[key]])));
      return next;
    });
    if (!before.size) {
      if (selection === 'clear') set(deselect);
      return null;
    }
    const action = { before };
    writeTasks(tasks, { ...history(action), ...(selection === 'clear' ? deselect : selection === 'prune' ? keepOtherSelections(before) : {}) });
    return action;
  }
  function remove(ids: string[], scoped = false) {
    const selected = new Set(ids);
    const now = Date.now();
    const deleted = get().tasks.filter((t) => selected.has(t.id)).map((t) => {
      const active = openSession(t);
      return active ? settleSession(t, active.id, now) : t;
    });
    if (!deleted.length) return null;
    const action = { deleted };
    writeTasks(get().tasks.filter((t) => !selected.has(t.id)), { ...history(action), ...(scoped ? keepOtherSelections(selected) : deselect) });
    return action;
  }
  function settle(id: string, sid: string, pause: boolean) {
    const tasks = get().tasks;
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    const next = settleSession(task, sid, Date.now(), pause);
    if (next !== task) writeTasks(tasks.map((t) => t === task ? next : t));
  }
  return {
    tasks: [], focusedTask: null, undoStack: [], canUndo: false, ...deselect,
    searchQuery: '', sortMode: 'manual', viewMode: 'list',
    addTask(input) {
      const now = new Date();
      const task: Task = { ...input, id: generateId(), completed: false, status: 'inbox', completedDates: [],
        sessions: [], reminders: input.reminders ?? [], dependencies: [], position: input.position ?? now.getTime(), createdAt: now.toISOString(), updatedAt: now.toISOString() };
      const done = input.completed || input.status === 'completed';
      const next = changeTask(task, { status: input.status === 'archived' ? 'archived' : done ? 'completed' : input.status, completed: done }, now);
      writeTasks([...get().tasks, next]);
      return next.id;
    },
    updateTask: (id, changes) => edit([id], changes),
    deleteTask: (id) => remove([id]),
    toggleComplete(id) {
      const t = get().tasks.find((task) => task.id === id);
      if (t && t.status !== 'archived') edit([id], { completed: !t.completed });
    },
    toggleTask: (id) => get().toggleComplete(id),
    getTodaysTasks() {
      const day = todayISO();
      return get().tasks.filter((t) => isToday(t, day));
    },
    refreshRecurring(day = todayISO()) {
      const previous = get().tasks;
      const next = previous.map((t) => rollRecurring(t, day));
      if (next.some((t, i) => t !== previous[i])) writeTasks(next);
    },
    undo() {
      const [action, ...rest] = get().undoStack;
      if (!action) return;
      const tasks = get().tasks;
      const now = new Date();
      const next = 'deleted' in action ? [...tasks, ...action.deleted.filter((d) => !tasks.some((t) => t.id === d.id))] : tasks.map((task) => {
        const previous = action.before.get(task.id);
        if (!previous) return task;
        const restored = { ...task, ...previous, updatedAt: now.toISOString() };
        const session = openSession(restored);
        return session && !isActive(restored) ? settleSession(restored, session.id, now.getTime()) : restored;
      });
      writeTasks(next, { undoStack: rest, canUndo: rest.length > 0 });
    },
    toggleSelect: (id) => set(({ selectedIds }) => ({ selectedIds: selectedIds.includes(id) ? selectedIds.filter((v) => v !== id) : [...selectedIds, id] })),
    selectAll: (ids) => set({ selectedIds: ids, isSelectionMode: true }), clearSelection: () => set(deselect),
    setSelectionMode: (isSelectionMode) => set({ selectedIds: [], isSelectionMode }),
    setSearchQuery: (searchQuery) => set({ searchQuery }), setSortMode: (sortMode) => set({ sortMode }), setViewMode: (viewMode) => set({ viewMode }),
    reorderTasks(ids) {
      const positions = new Map(ids.map((id, i) => [id, i]));
      writeTasks(get().tasks.map((t) => positions.has(t.id) ? { ...t, position: positions.get(t.id)! } : t));
    },
    bulkDelete: () => remove(get().selectedIds),
    bulkComplete: (completed) => edit(get().selectedIds, { completed }, 'clear'),
    bulkSetPriority: (priority) => edit(get().selectedIds, { priority }, 'clear'),
    bulkSetStatus: (status) => edit(get().selectedIds, { status }, 'clear'),
    bulkSetDueDate: (dueDate) => edit(get().selectedIds, { dueDate }, 'clear'),
    bulkArchive: () => edit(get().selectedIds, { status: 'archived' }, 'clear'),
    applyTaskBatch(reviewed, action) {
      const ids = reviewed.map(task => task.id);
      const current = selectedTasks(get().tasks, ids);
      const archived = action.type === 'restore' || (action.type === 'delete' && action.archived);
      // A stale review is rejected before any task, selection or history can change.
      if (!isSameTaskGroup(reviewed, current) || current.some(task => (task.status === 'archived') !== archived)) return false;
      switch (action.type) {
        case 'delete': return remove(ids, true);
        case 'restore': return edit(ids, task => ({ status: task.completed ? 'completed' : 'inbox' }), 'prune');
        case 'archive': return edit(ids, { status: 'archived' }, 'prune');
        case 'complete': return edit(ids, { completed: true }, 'prune');
        case 'priority': return edit(ids, { priority: action.priority }, 'prune');
      }
    },
    archiveTask: (id) => edit([id], { status: 'archived' }),
    unarchiveTask(id) {
      const task = get().tasks.find((t) => t.id === id);
      if (task?.status === 'archived') edit([id], { status: task.completed ? 'completed' : 'inbox' });
    },
    archiveCompletedOlderThan(days) {
      const cutoff = offsetDay(todayISO(), -Math.max(0, days));
      const ids = get().tasks.filter((t) => {
        const last = completionDays(t).sort().pop();
        return t.completed && t.status !== 'archived' && (!t.recurring || t.recurring === 'none') && last && last <= cutoff;
      }).map((t) => t.id);
      if (ids.length) edit(ids, { status: 'archived' });
    },
    setFocusedTask(task) {
      if (task) get().startSession(task.id, 'focus');
      else {
        const active = get().focusedTask;
        const session = active && openSession(active);
        if (active && session) get().endSession(active.id, session.id);
      }
    },
    startSession(taskId, type) {
      const target = get().tasks.find((t) => t.id === taskId && isActive(t));
      if (!target) return '';
      const existing = openSession(target);
      const resume = existing?.type === type;
      if (resume && existing.runningSince) return existing.id;
      const id = resume ? existing.id : generateId();
      const now = Date.now();
      const at = new Date(now).toISOString();
      writeTasks(get().tasks.map((t) => {
        const active = openSession(t);
        if (t === target && resume) return { ...t, sessions: t.sessions.map((s) => s === existing ? { ...s, runningSince: at } : s), updatedAt: at };
        const closed = active ? settleSession(t, active.id, now) : t;
        return t !== target ? closed : { ...closed, updatedAt: at, sessions: [...closed.sessions,
          { id, startedAt: at, runningSince: at, elapsedMs: 0, durationSeconds: 0, type }] };
      }));
      return id;
    },
    pauseSession: (id, sid) => settle(id, sid, true), endSession: (id, sid) => settle(id, sid, false),
    addReminder(id, reminder) {
      const task = get().tasks.find((t) => t.id === id && isActive(t));
      if (task && Date.parse(reminder.remindAt) > Date.now()) edit([id], { reminders: [...task.reminders, { ...reminder, id: generateId(), triggered: false }] });
    },
    removeReminder(id, rid) {
      const task = get().tasks.find((t) => t.id === id);
      if (task) edit([id], { reminders: task.reminders.filter((r) => r.id !== rid) });
    },
    markReminderTriggered(id, rid, expectedAt) {
      const task = get().tasks.find((t) => t.id === id && isActive(t));
      const reminder = task?.reminders.find((r) => r.id === rid);
      if (!task || !reminder || reminder.triggered || !(Date.parse(reminder.remindAt) <= Date.now()) || (expectedAt && reminder.remindAt !== expectedAt)) return;
      writeTasks(get().tasks.map((t) => t === task ? { ...t, updatedAt: new Date().toISOString(), reminders: t.reminders.map((r) => r === reminder ? { ...r, triggered: true } : r) } : t));
    },
    canComplete(id) {
      const tasks = get().tasks;
      const t = tasks.find((task) => task.id === id);
      return (t?.dependencies || []).every((d) => d.type !== 'requires' || (tasks.find((dep) => dep.id === d.taskId)?.completed ?? true));
    },
    getBlockedTasks: (id) => get().tasks.filter((t) => isActive(t) && t.dependencies?.some((d) => d.taskId === id && d.type === 'requires')),
  };
}, {
  name: 'selfsync-tasks',
  partialize: ({ tasks, focusedTask, sortMode, viewMode }) => ({ tasks, focusedTask, sortMode, viewMode }),
  merge: (stored, current) => {
    const data = stored as Partial<TaskState> | undefined;
    const day = todayISO();
    const tasks = (data?.tasks || current.tasks).map((task) => restoreTask(task, day));
    return { ...current, tasks, focusedTask: focusFrom(tasks), sortMode: data?.sortMode ?? current.sortMode, viewMode: data?.viewMode ?? current.viewMode };
  },
}));
