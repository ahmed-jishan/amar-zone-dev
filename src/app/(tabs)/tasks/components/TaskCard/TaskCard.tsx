'use client';
import { memo, useRef } from 'react';
import { Focus } from 'lucide-react';
import type { Task } from '../../types';
import { CATEGORIES } from '../../constants/categories';
import { formatTaskDate } from '../../utils/taskDates';
import { localDayKey, offsetDay, todayISO } from '@/lib/utils/helpers';
import { useTaskStore } from '@/lib/store/taskStore';
import { useLocalDay } from '../../hooks/useLocalDay';

interface Props {
  task: Task; index?: number; isDragging?: boolean; dragHandleProps?: React.HTMLAttributes<HTMLDivElement>;
  onToggle: (id: string) => void; onFocus?: (task: Task) => void; onOpenDetails?: (task: Task) => void;
}

function TaskCard({ task, isDragging, dragHandleProps, onToggle, onFocus, onOpenDetails }: Props) {
  const selecting = useTaskStore((s) => s.isSelectionMode);
  const selected = useTaskStore((s) => s.selectedIds.includes(task.id));
  const blocked = useTaskStore((s) => !!task.dependencies?.length && !s.canComplete(task.id));
  const day = useLocalDay();
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const due = localDayKey(task.dueDate);
  const activate = () => selecting ? useTaskStore.getState().toggleSelect(task.id) : onOpenDetails?.(task);
  return <article className={`flex items-start gap-2 rounded-xl border border-[var(--az-border)] bg-[var(--az-surface-1)] p-3 ${isDragging ? 'opacity-60' : ''}`}
    onTouchStart={(e) => { swiped.current = false; const p = e.touches[0]; start.current = p && !selecting ? { x: p.clientX, y: p.clientY } : null; }}
    onTouchCancel={() => { start.current = null; }}
    onTouchEnd={(e) => {
      const p = e.changedTouches[0], from = start.current;
      start.current = null;
      if (!from || !p) return;
      const dx = p.clientX - from.x;
      if (Math.abs(dx) < 80 || Math.abs(dx) < 2 * Math.abs(p.clientY - from.y)) return;
      swiped.current = true;
      if (dx > 0 && (!blocked || task.completed)) onToggle(task.id);
      if (dx < 0 && !task.completed && (!due || due <= day)) useTaskStore.getState().updateTask(task.id, { status: 'upcoming', dueDate: offsetDay(todayISO(), 1) });
    }} onClickCapture={(e) => { if (swiped.current) { e.preventDefault(); e.stopPropagation(); swiped.current = false; } }}>
    <label className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg">
      <input type="checkbox" className="h-5 w-5 accent-[var(--az-accent)]" aria-label={`${selecting ? 'Select' : 'Complete'} ${task.title}`}
        checked={selecting ? selected : task.completed} disabled={!selecting && !task.completed && blocked}
        onChange={() => selecting ? useTaskStore.getState().toggleSelect(task.id) : onToggle(task.id)} />
    </label>
    <div className="min-w-0 flex-1">
      <button type="button" className={`min-h-11 text-left font-semibold ${task.completed ? 'text-[var(--az-text-3)] line-through' : 'text-[var(--az-text-1)]'}`} onClick={activate}>{task.title}</button>
      {task.description && !task.completed && <p className="line-clamp-2 text-sm text-[var(--az-text-2)]">{task.description}</p>}
      <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-[var(--az-text-3)]">
        {due && <span className={!task.completed && due < day ? 'text-[var(--az-danger)]' : ''}>{task.completed ? `Due ${due}` : formatTaskDate(due, day)}</span>}
        <span>{CATEGORIES[task.category]?.label}</span><span className="capitalize">{task.priority} priority</span>
        {task.timeEstimate ? <span>{task.timeEstimate}m estimate</span> : null}{task.actualTime ? <span>{task.actualTime}m tracked</span> : null}
        {task.subtasks?.length ? <span>{task.subtasks.filter((s) => s.completed).length}/{task.subtasks.length} subtasks</span> : null}
        {task.tags?.map((tag) => <span key={tag}>#{tag}</span>)}{blocked && !task.completed && <span>Blocked by a task</span>}
      </p>
    </div>
    {!selecting && !task.completed && onFocus && <button type="button" className="az-control shrink-0" aria-label={`Focus on ${task.title}`} onClick={() => onFocus(task)}><Focus size={18} /></button>}
    {dragHandleProps && <div {...dragHandleProps} aria-hidden="true" className="hidden cursor-grab py-3 text-[var(--az-text-3)] sm:block">::</div>}
  </article>;
}

export default memo(TaskCard);
