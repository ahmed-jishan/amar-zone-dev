'use client';

import { useState } from 'react';
import { CalendarDays, CalendarRange } from 'lucide-react';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { useLogsStore } from '../../store/logsStore';
import PrayerToolHeader from '../PrayerToolHeader';
import DayDetailModal from './DayDetailModal';
import MonthCalendar from './MonthCalendar';
import { formatPrayerDay, isLoggableDay, monthStart } from './prayerDates';

interface CalendarSelection {
  month?: string;
  day?: string;
  detailOpen?: boolean;
}

export default function CalendarView({ today, initialDay, onOpenLogs }: {
  today: string;
  initialDay?: string;
  onOpenLogs?: (day: string) => void;
}) {
  const [selection, setSelection] = useState<CalendarSelection>(() => isLoggableDay(initialDay, today) ? { month: monthStart(initialDay), day: initialDay } : {});
  const logs = useLogsStore(state => state.logs);
  const language = useSettingsStore(state => state.language);
  const bn = language === 'bn';
  const currentMonth = monthStart(today);
  const month = selection.month && selection.month <= currentMonth ? selection.month : currentMonth;
  const selectedDay = isLoggableDay(selection.day, today) && monthStart(selection.day) === month ? selection.day : undefined;
  const detailDay = selection.detailOpen ? selectedDay : undefined;

  if (selection.detailOpen && !detailDay) setSelection({ ...selection, detailOpen: false });

  return <div className="prayer-stack">
    <PrayerToolHeader
      title={bn ? 'নামাজের ক্যালেন্ডার' : 'Prayer calendar'}
      eyebrow={bn ? 'মাসিক হিসাব' : 'Monthly record'}
      description={bn ? 'মাসজুড়ে নামাজের হিসাব দেখুন। বিস্তারিত জানতে একটি দিন বেছে নিন।' : 'See what you logged across the month. Select a day to review its five prayers.'}
      icon={CalendarDays}
      action={<button type="button" className="prayer-button" disabled={month === currentMonth && !selectedDay} onClick={() => setSelection({})}>
        <CalendarRange size={17} aria-hidden="true" />{bn ? 'এই মাস' : 'This month'}
      </button>}
    />

    <section className="prayer-glass grid gap-3" aria-label={bn ? 'মাসের নামাজের হিসাব' : 'Monthly prayer records'}>
      {selectedDay && <p className="prayer-muted">
        <strong>{bn ? 'নির্বাচিত দিন:' : 'Selected day:'}</strong>{' '}<time dateTime={selectedDay}>{formatPrayerDay(selectedDay, language)}</time>
      </p>}
      <MonthCalendar
        today={today}
        month={month}
        selectedDay={selectedDay}
        language={language}
        logs={logs}
        onMonthChange={next => setSelection({ month: next, day: selection.day })}
        onDayClick={day => { if (isLoggableDay(day, today)) setSelection({ month, day, detailOpen: true }); }}
      />
    </section>

    {detailDay && <DayDetailModal
      key={detailDay}
      day={detailDay}
      today={today}
      language={language}
      onDismiss={() => setSelection({ ...selection, detailOpen: false })}
      onOpenLogs={onOpenLogs}
    />}
  </div>;
}
