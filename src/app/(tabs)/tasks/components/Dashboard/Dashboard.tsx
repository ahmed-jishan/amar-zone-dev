'use client';
import { offsetDay } from '@/lib/utils/helpers'
import { taskActivity } from '../../utils/taskActivity';
import { useLocalDay } from '../../hooks/useLocalDay';

import { useMemo, useState } from 'react';
import { Task } from '../../types';
import { useTaskAnalytics } from '../../hooks/useTaskAnalytics';

interface Props {
  tasks: Task[];
  bn?: boolean;
}

export default function Dashboard({ tasks, bn }: Props) {
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const stats = useTaskAnalytics(tasks);

  const today = useLocalDay();
  const activity = useMemo(() => taskActivity(tasks), [tasks]);
  const length = period === 'week' ? 7 : Number(today.slice(-2));
  const activeData = Array.from({ length }, (_, i) => {
    const iso = offsetDay(today, i - length + 1);
    const date = new Date(`${iso}T12:00:00`);
    const day = period === 'week' ? date.toLocaleDateString(bn ? 'bn-BD' : 'en-US', { weekday: 'short' }) : String(Number(iso.slice(-2)));
    return { iso, day, date, completed: activity.completed[iso] || 0, created: activity.created[iso] || 0 };
  });
  const maxCompleted = Math.max(...activeData.map((d) => Math.max(d.completed, d.created)), 1);
  const completionTrend = activeData.map((d) => ({
    ...d,
    height: (d.completed / maxCompleted) * 100,
    createdHeight: (d.created / maxCompleted) * 100,
  }));

  const categoryBreakdown = useMemo(() => {
    const map: Record<string, { count: number; completed: number; color: string }> = {};
    tasks.forEach((t) => {
      if (t.status === 'archived') return;
      if (!map[t.category]) map[t.category] = { count: 0, completed: 0, color: '' };
      map[t.category].count++;
      if (t.completed) map[t.category].completed++;
    });
    const colors = ['#6366f1', '#22c55e', '#f59e0b', '#ef4444', '#8b5cf6', '#0ea5e9'];
    let ci = 0;
    return Object.entries(map).map(([cat, data]) => ({
      category: cat,
      ...data,
      color: colors[ci++ % colors.length],
      pct: Math.round((data.completed / Math.max(data.count, 1)) * 100),
    }));
  }, [tasks]);

  const totalTime = useMemo(() => {
    return tasks.reduce((acc, t) => acc + (t.actualTime || 0), 0);
  }, [tasks]);

  const avgCompletionTime = useMemo(() => {
    const completedWithTime = tasks.filter((t) => t.completed && t.actualTime);
    if (!completedWithTime.length) return 0;
    return Math.round(completedWithTime.reduce((acc, t) => acc + (t.actualTime || 0), 0) / completedWithTime.length);
  }, [tasks]);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-[var(--az-text-1)]">{bn ? 'সাম্প্রতিক কাজ' : 'Recent activity'}</h3>
        <div className="az-period-segment" role="group" aria-label={bn ? 'হিসাবের সময়সীমা' : 'Activity period'}>
          {(['week', 'month'] as const).map((p) => (
            <button
                key={p}
                type="button"
                aria-pressed={period === p}
                onClick={() => setPeriod(p)}
            >
               {p === 'week' ? (bn ? 'শেষ ৭ দিন' : 'Last 7 days') : (bn ? 'এই মাসে এ পর্যন্ত' : 'Month to date')}
            </button>
          ))}
        </div>
      </div>

      {/* Stats Grid */}
      <div className="az-activity-stats">
        <StatCard label={bn ? 'আর্কাইভের বাইরে' : 'Unarchived tasks'} value={stats.total} trend={`${stats.completionRate}%`} trendLabel={bn ? 'সম্পন্ন' : 'completion rate'} color="var(--az-accent)" />
        <StatCard label={bn ? 'সম্পন্ন' : 'Completed'} value={stats.completed} trend={stats.pending} trendLabel={bn ? 'বাকি' : 'pending'} color="var(--az-success)" />
        <StatCard label={bn ? 'সময় পেরিয়েছে' : 'Overdue'} value={stats.overdue} trend={stats.today} trendLabel={bn ? 'আজ শেষ হবে' : 'due today'} color="var(--az-danger)" />
        <StatCard label={bn ? 'রেকর্ড করা সময়' : 'Time Tracked'} value={bn ? `${totalTime} মিনিট` : `${totalTime}m`} trend={avgCompletionTime} trendLabel={bn ? 'কাজপ্রতি গড়' : 'avg per task'} color="var(--az-warn)" />
      </div>

      {/* Activity Bar Chart */}
      <div className="p-4 rounded-[var(--az-radius-xl)] bg-[var(--az-surface-1)] border border-[var(--az-border)]">
        <h3 className="text-[13px] font-semibold text-[var(--az-text-2)] mb-4 uppercase tracking-wide">
          {period === 'week' ? (bn ? 'শেষ ৭ দিনের হিসাব' : 'Last 7 days') : (bn ? 'এই মাসের হিসাব' : 'Month to date')}
        </h3>
        <div className={`flex items-end justify-between h-28 ${period === 'week' ? 'gap-1' : 'gap-px'}`} aria-hidden="true">
          {completionTrend.map(d => (
            <div key={d.iso} className="min-w-0 flex-1 flex flex-col items-center gap-2">
              <div className="h-20 w-full flex items-end gap-px">
                <div
                  className="min-w-0 flex-1 rounded-t"
                  style={{ height: `${d.height}%`, backgroundColor: 'var(--az-success)' }}
                />
                <div
                  className="az-series-created min-w-0 flex-1 rounded-t"
                  style={{ height: `${d.createdHeight}%`, backgroundColor: 'var(--az-accent)' }}
                />
              </div>
              {period === 'week' && <span className="text-[11px] font-medium text-[var(--az-text-3)]">{d.day}</span>}
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[12px] text-[var(--az-text-3)]">
          <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-[var(--az-success)]" />{bn ? 'সম্পন্ন' : 'Completed'}</span>
          <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--az-accent)' }} />{bn ? 'যোগ' : 'Created'}</span>
        </div>
        <details className="az-activity-table">
          <summary>{bn ? 'তারিখ ধরে সংখ্যা দেখুন' : 'Show daily counts'}</summary>
          <table><thead><tr><th scope="col">{bn ? 'দিন' : 'Date'}</th><th scope="col">{bn ? 'সম্পন্ন' : 'Completed'}</th><th scope="col">{bn ? 'যোগ' : 'Created'}</th></tr></thead>
            <tbody>{completionTrend.map(d => <tr key={d.iso}><th scope="row"><time dateTime={d.iso}>{d.date.toLocaleDateString(bn ? 'bn-BD' : 'en-US', { month: 'short', day: 'numeric' })}</time></th><td>{d.completed}</td><td>{d.created}</td></tr>)}</tbody>
          </table>
        </details>
      </div>

      {/* Category Breakdown */}
      <div className="p-4 rounded-[var(--az-radius-xl)] bg-[var(--az-surface-1)] border border-[var(--az-border)]">
        <h3 className="text-[13px] font-semibold text-[var(--az-text-2)] mb-3 uppercase tracking-wide">{bn ? 'বিভাগ অনুযায়ী' : 'By category'}</h3>
        <div className="space-y-3">
          {categoryBreakdown.map((cat) => (
            <div key={cat.category} className="flex items-center gap-3">
              <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: cat.color }} />
              <span className="text-[13px] font-medium text-[var(--az-text-1)] capitalize w-20">{cat.category}</span>
              <div className="flex-1 h-2 rounded-full bg-[var(--az-surface-3)] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{ width: `${cat.pct}%`, background: cat.color }}
                />
              </div>
              <span className="text-[12px] font-semibold text-[var(--az-text-2)] w-12 text-right">
                {cat.completed}/{cat.count}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  trend,
  trendLabel,
  color,
}: {
  label: string;
  value: string | number;
  trend: string | number;
  trendLabel: string;
  color: string;
}) {
  return (
    <div className="p-4 rounded-[var(--az-radius-xl)] bg-[var(--az-surface-1)] border border-[var(--az-border)] hover:border-[var(--az-border-hover)] transition-all duration-300 hover:shadow-[var(--az-shadow-sm)]">
      <div className="text-[11px] font-semibold text-[var(--az-text-3)] uppercase tracking-wide mb-1">{label}</div>
      <div className="text-[24px] font-bold text-[var(--az-text-1)] leading-tight">{value}</div>
      <div className="mt-1 text-[11px] text-[var(--az-text-3)] flex items-center gap-1">
        <span className="font-semibold" style={{ color }}>{trend}</span>
        <span>{trendLabel}</span>
      </div>
    </div>
  );
}
