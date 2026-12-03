import type { taskStats } from '../../utils/taskGrouping';
import { CalendarDays, BarChart3, Play, Plus } from 'lucide-react';

interface Props {
  stats: ReturnType<typeof taskStats>;
  day: string;
  bn: boolean;
  onToggleDashboard: () => void;
  onAdd: () => void;
  nextTaskTitle?: string;
  onStartNext: () => void;
}

export default function TaskHeader({ stats, day, bn, onToggleDashboard, onAdd, nextTaskTitle, onStartNext }: Props) {
  const locale = bn ? 'bn-BD' : 'en-US';
  const count = (value: number) => value.toLocaleString(locale);
  return <header className="az-workroom-header">
    <div className="az-workroom-headline">
      <div>
        <p className="az-workroom-kicker">{bn ? 'কাজের ডেস্ক' : 'Workroom'}</p>
        <h1 className="az-workroom-title" tabIndex={-1} data-task-focus-return>{bn ? 'কাজ' : 'Tasks'}</h1>
        <time className="az-workroom-date" dateTime={day}><CalendarDays size={16} aria-hidden="true" />{new Date(`${day}T12:00:00`).toLocaleDateString(locale, { weekday: 'long', month: 'short', day: 'numeric' })}</time>
      </div>
      <div className="az-workroom-header-actions">
        <button type="button" className="az-dialog-secondary az-control-surface" onClick={onToggleDashboard}><BarChart3 size={17} aria-hidden="true" />{bn ? 'অগ্রগতি' : 'Activity'}</button>
        <button type="button" className="az-dialog-primary" onClick={onAdd}><Plus size={18} aria-hidden="true" />{bn ? 'নতুন কাজ' : 'New task'}</button>
      </div>
    </div>
    <section className="az-workroom-brief" aria-labelledby="az-workroom-summary">
      <div className="az-workroom-summary">
        <p>{bn ? 'কাজের সারসংক্ষেপ' : 'Work at a glance'}</p>
        <h2 id="az-workroom-summary">{bn ? `${count(stats.completed)} / ${count(stats.total)} সম্পন্ন` : `${stats.completed} of ${stats.total} complete`}</h2>
        {stats.total > 0 && <progress className="az-workroom-meter" max={stats.total} value={stats.completed} aria-label={bn ? 'মোট কাজের অগ্রগতি' : 'Overall task completion'} />}
        <p className="mt-1.5">{stats.pending ? (bn ? `${count(stats.pending)} বাকি` : `${stats.pending} pending`) : (bn ? 'বাকি কাজ নেই' : 'All clear')}{stats.streak > 0 && (bn ? ` · ${count(stats.streak)} দিনের ধারাবাহিকতা` : ` · ${stats.streak}-day streak`)}</p>
      </div>
      {nextTaskTitle && <div className="az-workroom-next">
        <div><p>{bn ? 'পরের ফোকাস' : 'Next focus'}</p><strong dir="auto">{nextTaskTitle}</strong></div>
        <button type="button" className="az-dialog-secondary az-control-surface" onClick={onStartNext}><Play size={16} aria-hidden="true" />{bn ? 'ফোকাস শুরু' : 'Start focus'}</button>
      </div>}
    </section>
  </header>;
}
