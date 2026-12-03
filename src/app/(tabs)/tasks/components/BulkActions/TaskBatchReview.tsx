'use client';

import { useState } from 'react';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import type { Task } from '../../types';
import TaskDialog from '../TaskDialog/TaskDialog';
import { STALE_TASK_BATCH } from './useTaskBatch';

interface Props {
  action: 'delete' | 'restore';
  tasks: readonly Task[];
  stale: boolean;
  onDismiss: () => void;
  onCommit: () => string | null;
  onArchiveInstead?: () => string | null;
}

export default function TaskBatchReview({ action, tasks, stale, onDismiss, onCommit, onArchiveInstead }: Props) {
  const [error, setError] = useState<string | null>(null);
  const bn = useSettingsStore(s => s.language === 'bn');
  const deleteTasks = action === 'delete';
  const disabled = stale || error === STALE_TASK_BATCH;
  const label = bn ? `${tasks.length.toLocaleString('bn-BD')}টি কাজ ${deleteTasks ? 'মুছুন' : 'ফিরিয়ে আনুন'}`
    : `${deleteTasks ? 'Delete' : 'Restore'} ${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`;

  function commit(apply: () => string | null) {
    if (disabled) return;
    const failure = apply();
    if (failure) setError(failure);
    else onDismiss();
  }

  return (
    <TaskDialog
      kind="alert"
      title={`${label}?`}
      subtitle={deleteTasks
        ? (bn ? 'আর্কাইভে না রেখে তালিকার কাজগুলো সরানো হবে। এই সেশনে এরপর অন্য পরিবর্তন না হলে ফেরানো যাবে।' : 'This removes the listed tasks instead of keeping them in the archive. You can undo it while it is the latest undoable change this session.')
        : (bn ? 'তালিকার কাজগুলো ফিরে আসবে। সম্পন্ন কাজের অবস্থা বদলাবে না।' : 'Restores the listed tasks to your task list. Completed tasks stay completed.')}
      initialFocus="[data-task-cancel]"
      onDismiss={onDismiss}
      footer={<>
        <button type="button" data-task-cancel className="az-dialog-secondary" onClick={onDismiss}>{bn ? 'বাতিল' : 'Cancel'}</button>
        {onArchiveInstead && <button type="button" className="az-dialog-secondary" disabled={disabled} onClick={() => commit(onArchiveInstead)}>{bn ? 'মুছবেন না, আর্কাইভ করুন' : 'Archive instead'}</button>}
        <button type="button" className={deleteTasks ? 'az-dialog-danger' : 'az-dialog-primary'} disabled={disabled} onClick={() => commit(onCommit)}>{label}</button>
      </>}
    >
      {(stale || error) && <p role="alert" className="az-dialog-error">{stale || error === STALE_TASK_BATCH ? (bn ? 'বাছাই করা কাজ বদলেছে। বন্ধ করে আবার দেখুন।' : STALE_TASK_BATCH) : error}</p>}
      <ul className="list-disc space-y-2 ps-5 text-sm" tabIndex={tasks.length > 1 ? 0 : undefined} aria-label={bn ? 'যে কাজগুলো পর্যালোচনা করছেন' : 'Tasks in this review'}>
        {tasks.map(task => <li key={task.id} dir="auto" className="whitespace-pre-wrap [overflow-wrap:anywhere]">{task.title.trim() ? task.title : (bn ? 'শিরোনামহীন কাজ' : 'Untitled task')}</li>)}
      </ul>
    </TaskDialog>
  );
}
