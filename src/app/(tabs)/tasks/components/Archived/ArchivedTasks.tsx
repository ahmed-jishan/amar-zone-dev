'use client';

import { useEffect, useMemo, useState } from 'react';
import { saveTextFile } from '@/lib/native/fileSave';
import { useTaskStore, type TaskBatchAction } from '@/lib/store/taskStore';
import { todayISO } from '@/lib/utils/helpers';
import type { Task } from '../../types';
import { createArchiveExport } from '../../utils/archiveExport';
import { isSameTaskGroup, matchesTaskSearch, selectedTasks } from '../../utils/taskBatch';
import TaskBatchReview from '../BulkActions/TaskBatchReview';
import { useTaskBatch } from '../BulkActions/useTaskBatch';

interface Props {
  tasks: Task[];
}

type Review = {
  action: 'restore' | 'delete';
  scope: 'shown' | 'selected' | 'row';
  tasks: readonly Task[];
};

export default function ArchivedTasks({ tasks }: Props) {
  const query = useTaskStore(s => s.searchQuery.trim().toLowerCase());
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [exporting, setExporting] = useState(false);
  const { run, undo, message, setMessage, undoLabel } = useTaskBatch();

  const selected = selectedTasks(tasks, selectedIds);
  const selectedSet = new Set(selected.map(task => task.id));
  const count = selected.length;

  useEffect(() => {
    setSelectedIds(ids => {
      const visible = selectedTasks(tasks, ids);
      return visible.length === ids.length ? ids : visible.map(task => task.id);
    });
  }, [tasks]);

  const grouped = useMemo(() => {
    const map = new Map<string, Task[]>();
    tasks.forEach((task) => {
      const dateStr = task.archivedAt || task.updatedAt || task.createdAt;
      const date = new Date(dateStr);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      const list = map.get(key) || [];
      list.push(task);
      map.set(key, list);
    });

    const entries = Array.from(map.entries())
      .map(([key, list]) => ({
        key,
        label: new Date(`${key}-01T00:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
        tasks: list.sort((a, b) => {
          const ad = Date.parse(a.archivedAt || a.updatedAt || a.createdAt);
          const bd = Date.parse(b.archivedAt || b.updatedAt || b.createdAt);
          return bd - ad;
        }),
      }))
      .sort((a, b) => b.key.localeCompare(a.key));

    return entries;
  }, [tasks]);

  function currentArchive() {
    const state = useTaskStore.getState();
    const text = state.searchQuery.trim().toLowerCase();
    return state.tasks.filter(task => task.status === 'archived' && matchesTaskSearch(task, text));
  }

  function targets(check: Review, scope: readonly Task[]) {
    if (check.scope === 'shown') return scope;
    return selectedTasks(scope, check.scope === 'selected' ? selectedIds : check.tasks.map(task => task.id));
  }

  function commit(check: Review) {
    const action: TaskBatchAction = check.action === 'delete' ? { type: 'delete', archived: true } : { type: 'restore' };
    const error = run(check.tasks, targets(check, currentArchive()), action);
    if (!error) {
      const changed = new Set(check.tasks.map(task => task.id));
      setSelectedIds(ids => ids.filter(id => !changed.has(id)));
    }
    return error;
  }

  async function exportShown() {
    if (!isSameTaskGroup(tasks, currentArchive())) {
      setMessage('The archive results changed. Nothing was exported.');
      return;
    }
    setExporting(true);
    try {
      const json = createArchiveExport(tasks);
      await saveTextFile(`archived-tasks-${todayISO()}.json`, json, 'application/json');
      setMessage(`Prepared ${tasks.length} archived ${tasks.length === 1 ? 'task' : 'tasks'} for export.`);
    } catch (error) {
      const cancelled = error && typeof error === 'object' && 'code' in error && error.code === 'CANCELLED';
      setMessage(cancelled ? 'Export cancelled.' : 'Could not export the archived tasks. No task data changed.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="az-archived">
      {tasks.length === 0 ? <div className="az-archived-empty">
        <div className="az-archived-empty-title">{query ? 'No archived tasks match your search' : 'No archived tasks'}</div>
        <div className="az-archived-empty-sub">{query ? 'Clear the search to check the full archive.' : 'Archive tasks to keep your main list clean.'}</div>
      </div> : <>
        <div className="az-archived-info-block az-glass">
          <div className="az-archived-info-title">Archived tasks stay out of your main list.</div>
          <div className="az-archived-info-text">
            Restore shown and Export shown use only these results. Exports exclude device-only mail links but include task text and notes.
          </div>
        </div>

        <div className="az-archived-toolbar az-control-surface flex-wrap">
          <div className="az-archived-title">
            <span className="az-archived-label">Archived</span>
            <span className="az-archived-badge">{tasks.length} shown</span>
            {count > 0 && <span className="text-xs" aria-live="polite">{count} selected</span>}
          </div>
          <div className="az-archived-actions">
            <button type="button" className="az-restore-btn az-restore-btn--compact" onClick={() => setReview({ action: 'restore', scope: 'shown', tasks: [...tasks] })}>
              <RestoreAllIcon />
              Restore shown ({tasks.length})
            </button>
            <button type="button" className="az-ghost-btn" onClick={exportShown} disabled={exporting}>Export shown ({tasks.length})</button>
            <button type="button" className="az-ghost-btn" onClick={() => setSelectedIds(tasks.map(task => task.id))}>Select all shown</button>
            {count > 0 && <>
              <button type="button" className="az-ghost-btn" onClick={() => setSelectedIds([])}>Clear selection</button>
              <button type="button" className="az-restore-btn" onClick={() => setReview({ action: 'restore', scope: 'selected', tasks: selected })}>Restore selected ({count})</button>
              <button type="button" className="az-delete-btn" onClick={() => setReview({ action: 'delete', scope: 'selected', tasks: selected })}>Delete selected ({count})</button>
            </>}
          </div>
        </div>
      </>}
      {(message || undoLabel) && <div className="az-glass flex flex-wrap items-center gap-2 rounded-[var(--az-radius-xl)] p-3 text-sm">
        <p role="status">{message}</p>
        {undoLabel && <button type="button" className="az-control" onClick={undo}>{undoLabel}</button>}
      </div>}
      {grouped.length > 0 && <div className="space-y-4">
        {grouped.map(group => <div key={group.key} className="az-archived-group">
          <div className="az-archived-group-title">{group.label}</div>
          <div className="space-y-2">
            {group.tasks.map(task => <div key={task.id} className="az-archived-item">
              <label className="flex h-11 w-8 shrink-0 items-center justify-center">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[var(--az-accent)]"
                  aria-label={`Select ${task.title}`}
                  checked={selectedSet.has(task.id)}
                  onChange={() => setSelectedIds(ids => ids.includes(task.id) ? ids.filter(id => id !== task.id) : [...ids, task.id])}
                />
              </label>
              <div className="az-archived-info">
                <div className="az-archived-name">{task.title}</div>
                <div className="az-archived-meta">{task.category} / {task.priority}</div>
              </div>
              <div className="az-archived-row-actions">
                <button type="button" className="az-restore-btn" aria-label={`Restore ${task.title}`} onClick={() => {
                  const error = commit({ action: 'restore', scope: 'row', tasks: [task] });
                  if (error) setMessage(error);
                }}>Restore</button>
                <button type="button" className="az-delete-btn" aria-label={`Delete ${task.title}`} onClick={() => setReview({ action: 'delete', scope: 'row', tasks: [task] })}>Delete</button>
              </div>
            </div>)}
          </div>
        </div>)}
      </div>}
      {review && <TaskBatchReview
        action={review.action}
        tasks={review.tasks}
        stale={!isSameTaskGroup(review.tasks, targets(review, tasks))}
        onDismiss={() => setReview(null)}
        onCommit={() => commit(review)}
      />}
    </div>
  );
}

function RestoreAllIcon() {
  return (
    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4} aria-hidden="true">
      <path d="M3 10a9 9 0 102.64-6.36" strokeLinecap="round" />
      <path d="M3 4v6h6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 8v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
