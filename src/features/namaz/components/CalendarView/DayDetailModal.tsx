'use client';

import { useId, useState } from 'react';
import { ArrowUpRight, Pencil } from 'lucide-react';
import type { Language } from '@/features/settings/store/settingsStore';
import { PRAYER_NAME_LABELS } from '../../constants/prayerNames';
import { getCompletedPrayerCount, getPrayerStatusFromLog, TRACKED_PRAYERS, useLogsStore } from '../../store/logsStore';
import PrayerStatusBadge, { statusLabels, statusOptions } from '../LogsView/PrayerStatusBadge';
import PrayerDialog from '../PrayerDialog';
import { formatPrayerDay, isLoggableDay } from './prayerDates';

export default function DayDetailModal({ day, today, language, onDismiss, onOpenLogs }: {
  day: string;
  today: string;
  language: Language;
  onDismiss: () => void;
  onOpenLogs?: (day: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const allowed = isLoggableDay(day, today);
  const log = useLogsStore(state => allowed ? state.logs[day] : undefined);
  const updatePrayer = useLogsStore(state => state.updatePrayer);
  const id = useId();
  const bn = language === 'bn';
  const number = new Intl.NumberFormat(language);

  return <PrayerDialog
    title={formatPrayerDay(day, language)}
    description={editing ? (bn ? 'পরিবর্তন সাথে সাথেই সংরক্ষিত হয়।' : 'Changes save as you select each status.') : (bn ? 'দিনের নামাজের হিসাব' : 'Daily prayer record')}
    onDismiss={onDismiss}
    footer={allowed && <>
      <button type="button" className="prayer-button" aria-controls={id} onClick={() => setEditing(value => !value)}>
        <Pencil size={17} aria-hidden="true" />
        {editing ? (bn ? 'সম্পাদনা শেষ' : 'Done editing') : (bn ? 'অবস্থা বদলান' : 'Edit statuses')}
      </button>
      {onOpenLogs && <button type="button" className="prayer-button prayer-primary" onClick={() => onOpenLogs(day)}>
        {bn ? 'নামাজের লগে দেখুন' : 'Open in prayer logs'}<ArrowUpRight size={17} aria-hidden="true" />
      </button>}
    </>}
  >
    <div className="prayer-stack">
      <p className="prayer-inset prayer-muted flex flex-wrap items-baseline gap-x-2">
        <strong className="text-2xl font-bold tabular-nums text-[var(--prayer-accent)]">{number.format(getCompletedPrayerCount(log))}/{number.format(TRACKED_PRAYERS.length)}</strong>
        {bn ? 'ওয়াক্ত সম্পন্ন' : 'prayers completed'}
      </p>
      <ul id={id} className="grid gap-2">
        {TRACKED_PRAYERS.map(prayer => {
          const status = getPrayerStatusFromLog(log, prayer);
          const name = PRAYER_NAME_LABELS[prayer][language];
          const fieldId = `${id}-${prayer}`;
          return <li key={prayer} className="prayer-inset flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            {editing && allowed ? <>
              <label htmlFor={fieldId} className="font-semibold">{name}</label>
              <select id={fieldId} className="prayer-field ms-auto" value={status} onChange={event => {
                const next = statusOptions.find(option => option === event.target.value);
                if (next && next !== status && isLoggableDay(day, today)) updatePrayer(day, prayer, next);
              }}>
                {statusOptions.map(option => <option value={option} key={option}>{statusLabels[language][option]}</option>)}
              </select>
            </> : <>
              <span className="font-semibold">{name}</span>
              <PrayerStatusBadge status={status} language={language} />
            </>}
          </li>;
        })}
      </ul>
    </div>
  </PrayerDialog>;
}
