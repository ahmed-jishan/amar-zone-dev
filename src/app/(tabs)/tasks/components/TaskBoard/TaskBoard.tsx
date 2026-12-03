'use client';

import type { FilterKey, Task } from '../../types';
import { useTaskSections } from '../../hooks/useTaskSections';
import EmptyState from '../EmptyState/EmptyState';
import BulkActions from '../BulkActions/BulkActions';
import TaskCard from '../TaskCard/TaskCard';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { useTaskStore } from '@/lib/store/taskStore';

interface Props {
  tasks: Task[];
  filter: FilterKey;
  onToggle: (id: string) => void;
  onFocus?: (task: Task) => void;
  onOpenDetails?: (task: Task) => void;
}

const COLUMNS = [
  { key: 'today' as const, en: 'Today', bn: 'আজ' },
  { key: 'inProgress' as const, en: 'In Progress', bn: 'চলছে' },
  { key: 'upcoming' as const, en: 'Upcoming', bn: 'আসন্ন' },
  { key: 'inbox' as const, en: 'Inbox', bn: 'ইনবক্স' },
  { key: 'completed' as const, en: 'Completed', bn: 'সম্পন্ন' },
];

export default function TaskBoard({ tasks, filter, onToggle, onFocus, onOpenDetails }: Props) {
  const sections = useTaskSections(tasks);
  const hasAny = Object.values(sections).some((s) => s.length > 0);
  const bn = useSettingsStore(s => s.language === 'bn');
  const query = useTaskStore(s => s.searchQuery);

  const overdue = sections.overdue;

  return (
    <div className="space-y-3">
      <BulkActions tasks={tasks} filter={filter} />
      {!hasAny && (query.trim() || filter !== 'all' ? <p className="az-empty-match">{bn ? 'কোনো কাজ মেলেনি। ফিল্টার বা খোঁজ বদলে দেখুন।' : 'No tasks match. Try a different filter or search.'}</p> : <EmptyState />)}
      {overdue.length > 0 && (
        <section className="az-board-alert">
          <h2 className="az-board-alert-title">{bn ? 'সময় পেরিয়েছে' : 'Overdue'}</h2>
          <div className="space-y-2">
            {overdue.map((task, index) => (
              <TaskCard
                key={task.id}
                task={task}
                index={index}
                onToggle={onToggle}
                onFocus={onFocus}
                onOpenDetails={onOpenDetails}
              />
            ))}
          </div>
        </section>
      )}
      {hasAny && <div className="az-board az-scrollbar az-scrollbar-x">
        {COLUMNS.map((column) => {
          const columnTasks = sections[column.key];
          return (
            <section key={column.key} className="az-board-column">
              <h2 className="az-board-column-head">
                <span>{bn ? column.bn : column.en}</span>
                <span className="az-board-count">{columnTasks.length.toLocaleString(bn ? 'bn-BD' : 'en-US')}</span>
              </h2>
              <div className="az-board-column-body">
                {columnTasks.length > 0 ? (
                  columnTasks.map((task, index) => (
                    <TaskCard
                      key={task.id}
                      task={task}
                      index={index}
                      onToggle={onToggle}
                      onFocus={onFocus}
                      onOpenDetails={onOpenDetails}
                    />
                  ))
                ) : (
                  <div className="az-board-empty">{bn ? 'কোনো কাজ নেই' : 'No tasks'}</div>
                )}
              </div>
            </section>
          );
        })}
      </div>}
    </div>
  );
}
