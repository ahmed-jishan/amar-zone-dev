'use client';

import { useId, useState } from 'react';
import { ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, ListChecks } from 'lucide-react';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { getCompletedPrayerCount, getPrayerStatusFromLog, TRACKED_PRAYERS, useLogsStore } from '../../store/logsStore';
import type { PrayerName, PrayerStatus } from '../../types/prayer.types';
import { shiftDateKey } from '../../utils/dateHelpers';
import { FIRST_PRAYER_DAY, formatPrayerDay, isLoggableDay } from '../CalendarView/prayerDates';
import PrayerToolHeader from '../PrayerToolHeader';
import DatePicker from './DatePicker';
import DayLogCard from './DayLogCard';
import PrayerStatusBadge, { PrayerStatusDialog, statusOptions } from './PrayerStatusBadge';

type LogDialog = { kind: 'date' } | { kind: 'status'; day: string; prayer: PrayerName };

export default function LogsView({ today, initialDay, onOpenCalendar }: {
  today: string;
  initialDay?: string;
  onOpenCalendar?: (day: string) => void;
}) {
  const [selection, setSelection] = useState(() => isLoggableDay(initialDay, today) ? initialDay : undefined);
  const day = isLoggableDay(selection, today) ? selection : today;
  const [dialog, setDialog] = useState<LogDialog | null>(null);
  const log = useLogsStore(state => state.logs[day]);
  const updatePrayer = useLogsStore(state => state.updatePrayer);
  const language = useSettingsStore(state => state.language);
  const dateHeading = useId();
  const summaryHeading = useId();
  const bn = language === 'bn';
  const number = new Intl.NumberFormat(language);
  const todaySelected = day === today;
  const completed = getCompletedPrayerCount(log);
  const statuses = TRACKED_PRAYERS.map(prayer => getPrayerStatusFromLog(log, prayer));
  const edited = dialog?.kind === 'status' && dialog.day === day ? dialog : null;

  if (dialog?.kind === 'status' && !edited) setDialog(null);

  function selectDate(date: string) {
    if (!isLoggableDay(date, today)) return;
    setSelection(date === today ? undefined : date);
    setDialog(null);
  }

  return <div className="prayer-stack">
    <PrayerToolHeader
      title={bn ? 'নামাজের লগ' : 'Prayer logs'}
      eyebrow={bn ? 'দৈনিক হিসাব' : 'Daily record'}
      description={bn ? 'একটি দিন বেছে নিয়ে পাঁচ ওয়াক্তের নামাজের হিসাব দেখুন বা বদলান।' : 'Review a day and record how you performed each prayer.'}
      icon={ListChecks}
      action={<button type="button" className="prayer-button prayer-primary" aria-haspopup="dialog" onClick={() => setDialog({ kind: 'date' })}>
        <CalendarDays size={18} aria-hidden="true" />{bn ? 'তারিখ বেছে নিন' : 'Choose date'}
      </button>}
    />

    <div className="prayer-stack lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-[auto_1fr]">
      <section className="prayer-glass grid gap-3 lg:col-start-1 lg:row-start-1" aria-labelledby={dateHeading}>
        <div aria-live="polite" aria-atomic="true">
          <p className="prayer-tag">{todaySelected ? (bn ? 'আজ' : 'Today') : (bn ? 'নির্বাচিত দিন' : 'Selected day')}</p>
          <h2 id={dateHeading} className="prayer-title mt-2"><time dateTime={day} aria-current={todaySelected ? 'date' : undefined}>{formatPrayerDay(day, language)}</time></h2>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            className="prayer-button prayer-icon-button"
            type="button"
            aria-label={bn ? 'আগের দিন' : 'Previous day'}
            disabled={day <= FIRST_PRAYER_DAY}
            onClick={() => selectDate(shiftDateKey(day, -1))}
          ><ChevronLeft size={19} aria-hidden="true" /></button>
          <button className="prayer-button" type="button" disabled={todaySelected} onClick={() => selectDate(today)}>{bn ? 'আজ' : 'Today'}</button>
          <button
            className="prayer-button prayer-icon-button"
            type="button"
            aria-label={bn ? 'পরের দিন' : 'Next day'}
            disabled={todaySelected}
            onClick={() => selectDate(shiftDateKey(day, 1))}
          ><ChevronRight size={19} aria-hidden="true" /></button>
        </div>
        {onOpenCalendar && <button type="button" className="prayer-button justify-self-start" onClick={() => onOpenCalendar(day)}>
          {bn ? 'ক্যালেন্ডারে দেখুন' : 'View in calendar'}<ArrowUpRight size={16} aria-hidden="true" />
        </button>}
      </section>

      <DayLogCard
        className="lg:col-start-2 lg:row-span-2 lg:row-start-1"
        log={log}
        language={language}
        onEdit={prayer => setDialog({ kind: 'status', day, prayer })}
      />

      <section className="prayer-glass grid gap-3 lg:col-start-1 lg:row-start-2" aria-labelledby={summaryHeading}>
        <div>
          <h2 id={summaryHeading} className="prayer-title">{bn ? 'দিনের অগ্রগতি' : 'Day at a glance'}</h2>
          <p className="prayer-muted mt-2 flex flex-wrap items-baseline gap-x-2">
            <strong className="text-3xl font-bold tabular-nums text-[var(--prayer-accent)]">{number.format(completed)}/{number.format(TRACKED_PRAYERS.length)}</strong>
            {bn ? 'ওয়াক্ত সম্পন্ন' : 'prayers completed'}
          </p>
        </div>
        <div className="grid grid-cols-5 gap-1.5" aria-hidden="true">
          {TRACKED_PRAYERS.map((prayer, i) => <span key={prayer} className={`h-2 rounded-full border ${i < completed ? 'border-[var(--prayer-accent)] bg-[var(--prayer-accent)]' : 'border-[var(--prayer-line)] bg-[var(--prayer-soft)]'}`} />)}
        </div>
        <dl className="grid grid-cols-2 gap-1.5">
          {statusOptions.filter(status => status !== 'pending').map(status => <div key={status} className="prayer-inset grid gap-0.5 !px-2 !py-1.5 sm:!px-3">
            <dt><PrayerStatusBadge status={status} language={language} /></dt>
            <dd className="text-lg font-bold tabular-nums">{number.format(statuses.filter(value => value === status).length)}</dd>
          </div>)}
        </dl>
      </section>
    </div>

    {dialog?.kind === 'date' && <DatePicker today={today} selectedDay={day} language={language} onSelect={selectDate} onDismiss={() => setDialog(null)} />}
    {edited && <PrayerStatusDialog
      day={edited.day}
      prayer={edited.prayer}
      language={language}
      status={getPrayerStatusFromLog(log, edited.prayer)}
      onDismiss={() => setDialog(null)}
      onSelect={(status: PrayerStatus) => {
        if (edited.day === day && isLoggableDay(edited.day, today) && getPrayerStatusFromLog(log, edited.prayer) !== status) {
          updatePrayer(edited.day, edited.prayer, status);
        }
        setDialog(null);
      }}
    />}
  </div>;
}
