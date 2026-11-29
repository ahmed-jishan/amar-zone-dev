import type { taskStats } from '../../utils/taskGrouping';
import { useLocalDay } from '../../hooks/useLocalDay';

interface Props {
  stats: ReturnType<typeof taskStats>;
  onToggleDashboard: () => void;
  nextTaskTitle?: string;
  onStartNext: () => void;
}

export default function TaskHeader({ stats, onToggleDashboard, nextTaskTitle, onStartNext }: Props) {
  const day = useLocalDay();
  return <header className="mb-5 space-y-4">
    <div className="flex items-center justify-between gap-3">
      <div><p className="text-sm text-[var(--az-text-3)]">{new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</p>
        <h1 className="text-3xl font-bold text-[var(--az-text-1)]">Tasks</h1></div>
      <button type="button" className="az-control" onClick={onToggleDashboard}>Activity</button>
    </div>
    <div className="rounded-2xl border border-[var(--az-accent-border)] bg-[var(--az-surface-1)] p-4">
      <p className="text-sm text-[var(--az-text-2)]"><strong>{stats.completed} of {stats.total} complete ({stats.completionRate}%)</strong> &middot; {stats.pending ? `${stats.pending} pending` : 'All clear'}</p>
      {stats.streak > 0 && <p className="mt-1 text-sm text-[var(--az-text-3)]">{stats.streak}-day completion streak</p>}
      {nextTaskTitle && <div className="mt-3 flex items-center justify-between gap-3 border-t border-[var(--az-border)] pt-3">
        <span className="min-w-0 break-words text-[var(--az-text-1)]">{nextTaskTitle}</span>
        <button type="button" className="az-control shrink-0" onClick={onStartNext}>Start focus</button>
      </div>}
    </div>
  </header>;
}
