'use client';

import { useState } from 'react';
import ShellTabRow from '@/components/shared/ShellTabRow';
import { useTaskStore, type TaskBatchAction } from '@/lib/store/taskStore';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import type { FilterKey, Task, TaskPriority } from '../../types';
import { isSameTaskGroup, matchesTaskSearch, selectedTasks } from '../../utils/taskBatch';
import { filterTasks } from '../../utils/taskFilters';
import TaskBatchReview from './TaskBatchReview';
import { useTaskBatch } from './useTaskBatch';
import { taskPriorities } from '../QuickAdd/quickTaskDraft';

const priorities: readonly TaskPriority[] = ['critical', 'high', 'medium', 'low'];

export default function BulkActions({ tasks, filter }: { tasks: readonly Task[]; filter: FilterKey }) {
  const ids = useTaskStore(s => s.selectedIds);
  const bn = useSettingsStore(s => s.language === 'bn');
  const selecting = useTaskStore(s => s.isSelectionMode);
  const view = useTaskStore(s => s.viewMode);
  const [review, setReview] = useState<readonly Task[] | null>(null);
  const { run, undo, message, setMessage, undoLabel } = useTaskBatch();
  const selected = selecting ? selectedTasks(tasks, ids) : [];
  const count = selected.length;

  function currentSelection() {
    const state = useTaskStore.getState();
    if (!state.isSelectionMode || state.viewMode !== view) return [];
    const query = state.searchQuery.trim().toLowerCase();
    return filterTasks(selectedTasks(state.tasks, state.selectedIds), filter).filter(task => matchesTaskSearch(task, query));
  }

  function apply(action: TaskBatchAction) {
    const error = run(selected, currentSelection(), action);
    if (error) setMessage(error);
  }

  return <>
    {(selecting || message || undoLabel) && (
      <ShellTabRow as="div" className="az-control-surface border border-[var(--az-glass-border)] p-2 shadow-[var(--az-shadow-lg)]">
        {selecting && <div className="flex flex-wrap items-center gap-2">
          <span className="px-2 text-sm font-semibold text-[var(--az-text-1)]" aria-live="polite">{bn ? `এই ফল থেকে ${count.toLocaleString('bn-BD')}টি বাছাই` : `${count} selected in these results`}</span>
          {count > 0 && <>
            <button type="button" className="az-control" onClick={() => apply({ type: 'complete' })}>{bn ? 'সম্পন্ন' : 'Complete'}</button>
            <button type="button" className="az-control" onClick={() => apply({ type: 'archive' })}>{bn ? 'আর্কাইভ' : 'Archive'}</button>
            <select
              className="az-control"
              aria-label={bn ? 'বাছাই করা কাজের অগ্রাধিকার ঠিক করুন' : 'Set priority for selected tasks'}
              value=""
              onChange={event => {
                const priority = priorities.find(value => value === event.currentTarget.value);
                if (priority) apply({ type: 'priority', priority });
              }}
            >
              <option value="" disabled>{bn ? 'অগ্রাধিকার' : 'Priority'}</option>
              {priorities.map(priority => <option key={priority} value={priority}>{taskPriorities[priority][bn ? 1 : 0]}</option>)}
            </select>
            <button type="button" className="az-delete-btn" onClick={() => setReview(selected)}>{bn ? 'মুছুন' : 'Delete'}</button>
          </>}
          <button type="button" className="az-control" onClick={() => useTaskStore.getState().clearSelection()}>{bn ? 'বাছাই শেষ' : 'End selection'}</button>
        </div>}
        {(message || undoLabel) && <div className="flex flex-wrap items-center gap-2 px-2 py-1 text-sm">
          <p role="status">{message}</p>
          {undoLabel && <button type="button" className="az-control" onClick={undo}>{undoLabel}</button>}
        </div>}
      </ShellTabRow>
    )}
    {review && <TaskBatchReview
      action="delete"
      tasks={review}
      stale={!isSameTaskGroup(review, selected)}
      onDismiss={() => setReview(null)}
      onCommit={() => run(review, currentSelection(), { type: 'delete', archived: false })}
      onArchiveInstead={() => run(review, currentSelection(), { type: 'archive' })}
    />}
  </>;
}
