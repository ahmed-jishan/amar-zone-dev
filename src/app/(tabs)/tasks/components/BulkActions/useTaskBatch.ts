'use client';

import { useState } from 'react';
import { DurableStorageError } from '@/lib/store/durablePersist';
import { useTaskStore, type TaskBatchAction, type TaskUndoAction } from '@/lib/store/taskStore';
import type { Task } from '../../types';
import { isSameTaskGroup } from '../../utils/taskBatch';

export const STALE_TASK_BATCH = 'The reviewed tasks changed. Nothing was changed. Review the current tasks again.';

const labels = {
  archive: ['Archived', 'Undo archive'],
  delete: ['Deleted', 'Undo delete'],
  restore: ['Restored', 'Undo restore'],
  complete: ['Completed', 'Undo completion'],
  priority: ['Updated the priority of', 'Undo priority change'],
};

export function useTaskBatch() {
  const [message, setMessage] = useState('');
  const [last, setLast] = useState<{ entry: TaskUndoAction; type: TaskBatchAction['type'] }>();
  const canUndo = useTaskStore(s => !!last && s.undoStack[0] === last.entry);

  function run(reviewed: readonly Task[], current: readonly Task[], action: TaskBatchAction) {
    if (!isSameTaskGroup(reviewed, current)) return STALE_TASK_BATCH;
    try {
      const entry = useTaskStore.getState().applyTaskBatch(reviewed, action);
      if (entry === false) return STALE_TASK_BATCH;
      if (entry) {
        const count = 'deleted' in entry ? entry.deleted.length : entry.before.size;
        const skipped = action.type === 'complete' && count < reviewed.length ? ' Already completed or blocked tasks were left unchanged.' : '';
        setMessage(`${labels[action.type][0]} ${count} ${count === 1 ? 'task' : 'tasks'}.${skipped}`);
        setLast({ entry, type: action.type });
      } else {
        setMessage(action.type === 'complete' ? 'No tasks were completed. Selected tasks are already complete or blocked.' : 'No tasks needed a change.');
      }
      return null;
    } catch (error) {
      if (error instanceof DurableStorageError) return error.message;
      throw error;
    }
  }

  function undo() {
    const state = useTaskStore.getState();
    if (!last || state.undoStack[0] !== last.entry) return;
    try {
      state.undo();
      setLast(undefined);
      setMessage('Undid the task change.');
    } catch (error) {
      if (!(error instanceof DurableStorageError)) throw error;
      setMessage(error.message);
    }
  }

  return { run, undo, message, setMessage, undoLabel: canUndo && last ? labels[last.type][1] : null };
}
