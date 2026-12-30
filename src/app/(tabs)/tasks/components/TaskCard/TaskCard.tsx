'use client';
import { memo } from 'react';
import { CalendarClock, Check, Focus } from 'lucide-react';
import type { Task } from '../../types';
import { formatTaskDate } from '../../utils/taskDates';
import { localDayKey } from '@/lib/utils/helpers';
import { useTaskStore } from '@/lib/store/taskStore';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { useLocalDay } from '../../hooks/useLocalDay';
import { useCardSwipe, type SwipeAction } from './useCardSwipe';
import { taskCategories, taskPriorities } from '../QuickAdd/quickTaskDraft';

interface Props {
  task: Task; index?: number; isDragging?: boolean; dragHandleProps?: React.HTMLAttributes<HTMLDivElement>;
  onToggle: (id: string) => void; onFocus?: (task: Task) => void; onOpenDetails?: (task: Task) => void;
  onSwipe?: (task: Task, action: SwipeAction) => void;
}

function TaskCard({ task, isDragging, dragHandleProps, onToggle, onFocus, onOpenDetails, onSwipe }: Props) {
  const selecting = useTaskStore((s) => s.isSelectionMode);
  const selected = useTaskStore((s) => s.selectedIds.includes(task.id));
  const blocked = useTaskStore((s) => !!task.dependencies?.length && !s.canComplete(task.id));
  const bn = useSettingsStore(s => s.language === 'bn');
  const index = bn ? 1 : 0;
  const day = useLocalDay();
  const due = localDayKey(task.dueDate);
  const activate = () => selecting ? useTaskStore.getState().toggleSelect(task.id) : onOpenDetails?.(task);
  const verb = selecting ? (bn ? 'বাছুন' : 'Select') : task.completed ? (bn ? 'আবার খুলুন' : 'Reopen') : (bn ? 'সম্পন্ন করুন' : 'Complete');
  const swipe = useCardSwipe(!!onSwipe && !selecting && !task.completed && !blocked, action => onSwipe?.(task, action));
  const card = <article className={`az-list-card ${isDragging ? 'opacity-60' : ''}`} data-selected={selecting && selected}>
    <label className="az-card-check">
      <input type="checkbox" className="h-5 w-5 accent-[var(--az-accent)]" aria-label={`${verb} ${task.title}`}
        checked={selecting ? selected : task.completed} disabled={!selecting && !task.completed && blocked}
        onChange={() => selecting ? useTaskStore.getState().toggleSelect(task.id) : onToggle(task.id)} />
    </label>
    <div className="az-card-content">
      <button type="button" className={`az-card-title ${task.completed ? 'text-[var(--az-text-3)] line-through' : ''}`} dir="auto" onClick={activate}>{task.title}</button>
      {task.description && !task.completed && <p className="line-clamp-2 text-sm text-[var(--az-text-2)]">{task.description}</p>}
      <p className="az-card-meta">
        {blocked && !task.completed && <span className="az-card-blocked">{bn ? 'অন্য কাজের অপেক্ষায়' : 'Blocked by a task'}</span>}
        {due && <time dateTime={due} className={!task.completed && due < day ? 'text-[var(--az-danger)]' : ''}>{bn ? new Date(`${due}T12:00:00`).toLocaleDateString('bn-BD', { month: 'short', day: 'numeric' }) : task.completed ? `Due ${due}` : formatTaskDate(due, day)}</time>}
        <span>{taskCategories[task.category]?.[index]}</span><span>{taskPriorities[task.priority]?.[index]} {bn ? 'অগ্রাধিকার' : 'priority'}</span>
        {task.timeEstimate ? <span>{task.timeEstimate.toLocaleString(bn ? 'bn-BD' : 'en-US')}{bn ? ' মিনিট আনুমানিক' : 'm estimate'}</span> : null}
        {task.actualTime ? <span>{task.actualTime.toLocaleString(bn ? 'bn-BD' : 'en-US')}{bn ? ' মিনিট কাজ' : 'm tracked'}</span> : null}
        {task.subtasks?.length ? <span>{task.subtasks.filter((s) => s.completed).length}/{task.subtasks.length} {bn ? 'উপকাজ' : 'subtasks'}</span> : null}
        {[...new Set(task.tags)].map((tag) => <span key={tag}>#{tag}</span>)}
      </p>
    </div>
    {!selecting && !task.completed && !blocked && onFocus && <button type="button" className="az-control az-card-focus" aria-label={bn ? `ফোকাস করুন: ${task.title}` : `Focus on ${task.title}`} onClick={() => onFocus(task)}><Focus size={18} aria-hidden="true" /></button>}
    {dragHandleProps && <div {...dragHandleProps} aria-hidden="true" className="hidden cursor-grab py-3 text-[var(--az-text-3)] sm:block">::</div>}
  </article>;
  if (!onSwipe) return card;
  return <div className="az-swipe" {...swipe}>
    <span className="az-swipe-hint" data-side="complete" aria-hidden="true"><Check size={20} />{bn ? 'সম্পন্ন' : 'Complete'}</span>
    <span className="az-swipe-hint" data-side="tomorrow" aria-hidden="true">{bn ? 'আগামীকাল' : 'Tomorrow'}<CalendarClock size={20} /></span>
    {card}
  </div>;
}

export default memo(TaskCard);
