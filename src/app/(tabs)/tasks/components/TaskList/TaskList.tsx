'use client';

import { useState, useCallback, useMemo } from 'react';
import type { FilterKey, Task } from '../../types';
import TaskSection from './TaskSection';
import type { SwipeAction } from '../TaskCard/useCardSwipe';
import EmptyState from '../EmptyState/EmptyState';
import BulkActions from '../BulkActions/BulkActions';
import { useTaskSections } from '../../hooks/useTaskSections';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { useTaskStore } from '@/lib/store/taskStore';

interface Props {
  tasks: Task[];
  filter: FilterKey;
  onToggle: (id: string) => void;
  onFocus?: (task: Task) => void;
  onOpenDetails?: (task: Task) => void;
  onReorder?: (orderedIds: string[]) => void;
  onSwipe?: (task: Task, action: SwipeAction) => void;
}

export default function TaskList({ tasks, filter, onToggle, onFocus, onOpenDetails, onReorder, onSwipe }: Props) {
  const sections = useTaskSections(tasks);
  const hasAny = Object.values(sections).some((s) => s.length > 0);
  const bn = useSettingsStore(s => s.language === 'bn');
  const query = useTaskStore(s => s.searchQuery);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const allTaskIds = useMemo(() => tasks.map((t) => t.id), [tasks]);

  const handleDragStart = useCallback((e: React.DragEvent, id: string) => {
    setDraggingId(id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
    // Custom drag image could be set here
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, id: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (id !== draggingId) setDragOverId(id);
  }, [draggingId]);

  const handleDragLeave = useCallback(() => {
    setDragOverId(null);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent, targetId: string) => {
      e.preventDefault();
      const sourceId = e.dataTransfer.getData('text/plain');
      if (!onReorder || !sourceId || sourceId !== draggingId || sourceId === targetId || !Object.values(sections).some(group => group.some(t => t.id === sourceId) && group.some(t => t.id === targetId))) {
        setDraggingId(null);
        setDragOverId(null);
        return;
      }

      const newOrder = [...allTaskIds];
      const sourceIdx = newOrder.indexOf(sourceId);
      const targetIdx = newOrder.indexOf(targetId);
      if (sourceIdx === -1 || targetIdx === -1) return;

      newOrder.splice(sourceIdx, 1);
      newOrder.splice(targetIdx, 0, sourceId);

      onReorder?.(newOrder);
      setDraggingId(null);
      setDragOverId(null);
    },
    [allTaskIds, draggingId, onReorder, sections]
  );

  const handleDragEnd = useCallback(() => {
    setDraggingId(null);
    setDragOverId(null);
  }, []);

  const sectionConfig = [
    { key: 'overdue' as const, title: bn ? 'সময় পেরিয়েছে' : 'Overdue', variant: 'danger' as const, defaultCollapsed: false },
    { key: 'today' as const, title: bn ? 'আজ' : 'Today', variant: 'default' as const, defaultCollapsed: false },
    { key: 'inProgress' as const, title: bn ? 'চলছে' : 'In Progress', variant: 'default' as const, defaultCollapsed: false },
    { key: 'upcoming' as const, title: bn ? 'আসন্ন' : 'Upcoming', variant: 'default' as const, defaultCollapsed: true },
    { key: 'inbox' as const, title: bn ? 'ইনবক্স' : 'Inbox', variant: 'muted' as const, defaultCollapsed: true },
    { key: 'completed' as const, title: bn ? 'সম্পন্ন' : 'Completed', variant: 'muted' as const, defaultCollapsed: filter !== 'completed' },
  ];

  return (
    <div className="space-y-3">
      <BulkActions tasks={tasks} filter={filter} />
      {!hasAny ? (query.trim() || filter !== 'all' ? <p className="az-empty-match">{bn ? 'কোনো কাজ মেলেনি। ফিল্টার বা খোঁজ বদলে দেখুন।' : 'No tasks match. Try a different filter or search.'}</p> : <EmptyState />) : sectionConfig.map((cfg) => (
        <TaskSection
          key={`${cfg.key}:${cfg.defaultCollapsed}`}
          title={cfg.title}
          tasks={sections[cfg.key]}
          onToggle={onToggle}
          onFocus={onFocus}
          onOpenDetails={onOpenDetails}
          onSwipe={onSwipe}
          variant={cfg.variant}
          defaultCollapsed={cfg.defaultCollapsed}
          draggingId={draggingId}
          dragOverId={dragOverId}
          onDragStart={onReorder && handleDragStart}
          onDragOver={onReorder && handleDragOver}
          onDragLeave={onReorder && handleDragLeave}
          onDrop={onReorder && handleDrop}
          onDragEnd={onReorder && handleDragEnd}
        />
      ))}
    </div>
  );
}
