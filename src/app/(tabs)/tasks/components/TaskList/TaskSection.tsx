'use client';

import { useId, useState, memo } from 'react';
import { Task } from '../../types';
import TaskCard from '../TaskCard/TaskCard';
import type { SwipeAction } from '../TaskCard/useCardSwipe';

interface Props {
  title: string;
  tasks: Task[];
  onToggle?: (id: string) => void;
  onFocus?: (task: Task) => void;
  onOpenDetails?: (task: Task) => void;
  onSwipe?: (task: Task, action: SwipeAction) => void;
  variant?: 'default' | 'danger' | 'muted';
  defaultCollapsed?: boolean;
  draggingId?: string | null;
  dragOverId?: string | null;
  onDragStart?: (e: React.DragEvent, id: string) => void;
  onDragOver?: (e: React.DragEvent, id: string) => void;
  onDragLeave?: () => void;
  onDrop?: (e: React.DragEvent, id: string) => void;
  onDragEnd?: () => void;
}

const TC = {
  default: 'var(--az-text-2)',
  danger: 'var(--az-danger)',
  muted: 'var(--az-text-3)',
};

const CC = {
  default: 'var(--az-accent)',
  danger: 'var(--az-danger)',
  muted: 'var(--az-text-3)',
};

function TaskSectionComponent({
  title,
  tasks,
  onToggle,
  onFocus,
  onOpenDetails,
  onSwipe,
  variant = 'default',
  defaultCollapsed = false,
  draggingId,
  dragOverId,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: Props) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [limit, setLimit] = useState(40);
  const body = useId();
  if (!tasks.length) return null;

  const tc = TC[variant];
  const cc = CC[variant];

  return (
    <section aria-label={title}>
      <h2>
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls={body}
        onClick={() => setCollapsed((c) => !c)}
        className="az-group-heading"
      >
        <svg
          aria-hidden="true" className={`w-4 h-4 transition-transform duration-150 ${collapsed ? '-rotate-90' : 'rotate-0'}`}
          style={{ color: cc }}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.5}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
        <span className="text-[13px] font-semibold tracking-wide uppercase" style={{ color: tc }}>
          {title}
        </span>
        <span
          className="az-group-count"
          style={{
            color: cc,
            background: 'var(--az-surface-2)',
          }}
        >
          {tasks.length}
        </span>
      </button>
      </h2>

      {/* Tasks */}
      <div id={body} hidden={collapsed} className="space-y-2">
        {!collapsed && tasks.slice(0, limit).map((task, idx) => (
          <div
            key={task.id}
            draggable={!!onDragStart}
            onDragStart={(e) => onDragStart?.(e, task.id)}
            onDragOver={(e) => onDragOver?.(e, task.id)}
            onDragLeave={onDragLeave}
            onDrop={(e) => onDrop?.(e, task.id)}
            onDragEnd={onDragEnd}
            className={`
              transition-all duration-200
              ${dragOverId === task.id && draggingId !== task.id ? 'scale-[1.02] translate-y-1' : ''}
              ${dragOverId === task.id && draggingId !== task.id ? 'after:content-[""] after:block after:h-1 after:w-full after:bg-[var(--az-accent)] after:rounded-full after:mb-2' : ''}
            `}
          >
            <TaskCard
              task={task}
              index={idx}
              isDragging={draggingId === task.id}
              dragHandleProps={onDragStart ? { className: 'drag-handle' } as React.HTMLAttributes<HTMLDivElement> : undefined}
              onToggle={onToggle ?? (() => {})}
              onFocus={onFocus}
              onOpenDetails={onOpenDetails}
              onSwipe={onSwipe}
            />
          </div>
        ))}
        {!collapsed && tasks.length > limit && <button type="button" className="az-control" onClick={() => setLimit((n) => n + 40)}>Show more {title.toLowerCase()} tasks ({tasks.length - limit} remaining)</button>}
      </div>
    </section>
  );
}

export default memo(TaskSectionComponent);
