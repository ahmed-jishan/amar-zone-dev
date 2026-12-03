'use client';
import { localDayKey } from '@/lib/utils/helpers'
import { useLocalDay } from '../../hooks/useLocalDay';

import { useMemo } from 'react';
import { Task } from '../../types';
import { formatTaskDate, isDateOverdue } from '../../utils/taskDates';
import TaskCard from '../TaskCard/TaskCard';

interface Props {
  tasks: Task[];
  bn?: boolean;
  onToggle: (id: string) => void;
  onOpenDetails?: (task: Task) => void;
}

export default function Timeline({ tasks, bn, onToggle, onOpenDetails }: Props) {
  const today = useLocalDay();
  const timelineItems = useMemo(() => {
    // Respect the filtered tasks as received (no re-filtering)
    const withoutDate: Task[] = [];
    const groups: Record<string, Task[]> = {};
    tasks.forEach((t) => {
      const d = localDayKey(t.dueDate);
      if (d) (groups[d] ??= []).push(t);
      else withoutDate.push(t);
    });

    return { groups, noDate: withoutDate };
  }, [tasks]);

  const dates = Object.keys(timelineItems.groups).sort();

  if (dates.length === 0 && timelineItems.noDate.length === 0) {
    return (
      <div className="py-12 text-center">
        <p className="text-[14px] text-[var(--az-text-3)]">{bn ? 'এই ভিউতে কোনো কাজ মেলেনি। ফিল্টার বা খোঁজ বদলে দেখুন।' : 'No tasks match this view. Try a different filter or search.'}</p>
      </div>
    );
  }

  return (
    <div className="relative pl-6">
      {/* Timeline line */}
      <div className="absolute left-[11px] top-0 bottom-0 w-[2px] bg-[var(--az-border)] rounded-full" />

      <div className="space-y-6">
        {dates.map((date) => {
          const dateTasks = timelineItems.groups[date];
          const isOverdue = isDateOverdue(date, today) && dateTasks.some((task) => !task.completed);
          const d = new Date(`${date}T12:00:00`);
          const isToday = date === today;

          return (
            <div key={date} className="relative">
              {/* Date node */}
              <div
                className={`
                  absolute left-[-23px] top-1 w-[22px] h-[22px] rounded-full border-2 flex items-center justify-center z-10
                  ${isToday
                    ? 'bg-[var(--az-accent)] border-[var(--az-accent)] shadow-[0_0_12px_var(--az-accent-glow)]'
                    : isOverdue
                      ? 'bg-[var(--az-danger)] border-[var(--az-danger)] shadow-[0_0_12px_var(--az-danger-glow)]'
                      : 'bg-[var(--az-surface-2)] border-[var(--az-border-strong)]'
                  }
                `}
              >
                {isToday && (
                  <div className="w-2 h-2 rounded-full bg-white" />
                )}
              </div>

              {/* Date label */}
              <div className="mb-2">
                <span
                  className={`
                    text-[13px] font-bold
                    ${isToday ? 'text-[var(--az-accent)]' : isOverdue ? 'text-[var(--az-danger)]' : 'text-[var(--az-text-2)]'}
                  `}
                >
                  {bn ? (isToday ? 'আজ' : isOverdue ? 'সময় পেরিয়েছে' : 'শেষ তারিখ') : date < today && !isOverdue ? 'Past due date' : formatTaskDate(date, today)}
                </span>
                <time dateTime={date} className="ml-2 text-[12px] text-[var(--az-text-3)]">{d.toLocaleDateString(bn ? 'bn-BD' : 'en-US', { month: 'short', day: 'numeric' })}</time>
              </div>

              {/* Tasks for this date */}
              <div className="space-y-2">
                {dateTasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    onToggle={onToggle}
                    onOpenDetails={onOpenDetails}
                  />
                ))}
              </div>
            </div>
          );
        })}

        {/* No date section */}
        {timelineItems.noDate.length > 0 && (
          <div className="relative">
            <div className="absolute left-[-23px] top-1 w-[22px] h-[22px] rounded-full border-2 border-[var(--az-text-4)] bg-[var(--az-surface-2)] flex items-center justify-center z-10">
              <div className="w-1.5 h-1.5 rounded-full bg-[var(--az-text-4)]" />
            </div>
            <div className="mb-2">
              <span className="text-[13px] font-bold text-[var(--az-text-3)]">{bn ? 'তারিখ নেই' : 'No Due Date'}</span>
              <span className="ml-2 text-[12px] text-[var(--az-text-4)]">{bn ? `${timelineItems.noDate.length.toLocaleString('bn-BD')}টি কাজ` : `${timelineItems.noDate.length} tasks`}</span>
            </div>
            <div className="space-y-2">
              {timelineItems.noDate.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  onToggle={onToggle}
                  onOpenDetails={onOpenDetails}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
