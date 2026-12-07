'use client';

import { useId } from 'react';
import { Check, ChevronLeft, ChevronRight, Circle, CircleDot, Minus, X } from 'lucide-react';
import type { Language } from '@/features/settings/store/settingsStore';
import { getCompletedPrayerCount, getPrayerStatusFromLog, TRACKED_PRAYERS } from '../../store/logsStore';
import type { DailyPrayerLog } from '../../types/prayer.types';
import { shiftDateKey } from '../../utils/dateHelpers';
import { FIRST_PRAYER_DAY, formatPrayerDay, formatPrayerMonth, monthStart, prayerMonthWeeks, shiftPrayerMonth } from './prayerDates';
import './calendar.css';

interface MonthCalendarProps {
  today: string;
  month: string;
  selectedDay?: string;
  language: Language;
  logs?: Record<string, DailyPrayerLog>;
  onDayClick: (day: string) => void;
  onMonthChange: (month: string) => void;
}

const dayStates = {
  full: { en: 'Complete', bn: 'সম্পূর্ণ', icon: Check, color: 'text-emerald-800 dark:text-emerald-200' },
  partial: { en: 'Some recorded', bn: 'কিছু নথিভুক্ত', icon: CircleDot, color: 'text-amber-800 dark:text-amber-200' },
  mostlyMissed: { en: 'Mostly missed', bn: 'বেশির ভাগ কাজা', icon: X, color: 'text-rose-800 dark:text-rose-200' },
  none: { en: 'No log', bn: 'হিসাব নেই', icon: Circle, color: 'text-[var(--prayer-muted)]' },
  future: { en: 'Future date', bn: 'ভবিষ্যতের দিন', icon: Minus, color: 'text-[var(--prayer-muted)]' },
};

const weekdays = {
  en: [['Sun', 'Sunday'], ['Mon', 'Monday'], ['Tue', 'Tuesday'], ['Wed', 'Wednesday'], ['Thu', 'Thursday'], ['Fri', 'Friday'], ['Sat', 'Saturday']],
  bn: [['রবি', 'রবিবার'], ['সোম', 'সোমবার'], ['মঙ্গল', 'মঙ্গলবার'], ['বুধ', 'বুধবার'], ['বৃহ', 'বৃহস্পতিবার'], ['শুক্র', 'শুক্রবার'], ['শনি', 'শনিবার']],
};

function dayProgress(log: DailyPrayerLog | undefined, future: boolean) {
  if (future) return { state: 'future', completed: 0 } as const;
  if (!log) return { state: 'none', completed: 0 } as const;
  const completed = getCompletedPrayerCount(log);
  const missed = TRACKED_PRAYERS.filter(prayer => getPrayerStatusFromLog(log, prayer) === 'missed').length;
  const state = completed === TRACKED_PRAYERS.length ? 'full'
    : missed >= 3 ? 'mostlyMissed'
      : completed || missed ? 'partial' : 'none';
  return { state, completed } as const;
}

export default function MonthCalendar({ today, month, selectedDay, language, logs, onDayClick, onMonthChange }: MonthCalendarProps) {
  const id = useId();
  const bn = language === 'bn';
  const number = new Intl.NumberFormat(language);
  const maxMonth = monthStart(today);
  const MonthHeading = logs ? 'h2' : 'h3';

  return <div className="prayer-month" data-picker={logs === undefined ? '' : undefined}>
    <div className="prayer-month-nav">
      <button
        type="button"
        className="prayer-button prayer-icon-button"
        aria-label={bn ? 'আগের মাস' : 'Previous month'}
        disabled={month <= FIRST_PRAYER_DAY}
        onClick={() => onMonthChange(shiftPrayerMonth(month, -1))}
      ><ChevronLeft size={19} aria-hidden="true" /></button>
      <MonthHeading id={id} className="prayer-title" aria-live="polite">{formatPrayerMonth(month, language)}</MonthHeading>
      <button
        type="button"
        className="prayer-button prayer-icon-button"
        aria-label={bn ? 'পরের মাস' : 'Next month'}
        disabled={month >= maxMonth}
        onClick={() => onMonthChange(shiftPrayerMonth(month, 1))}
      ><ChevronRight size={19} aria-hidden="true" /></button>
    </div>

    <table aria-labelledby={id} className="prayer-month-grid">
      <thead><tr>
        {weekdays[language].map(([short, long]) => <th key={long} scope="col" aria-label={long}>{short}</th>)}
      </tr></thead>
      <tbody>
        {prayerMonthWeeks(month).map((week, i) => <tr key={i}>
          {week.map((day, j) => {
            if (!day) return <td key={`blank-${j}`} />;
            const future = day > today;
            const selected = day === selectedDay;
            const { state, completed } = dayProgress(logs?.[day], future);
            const { icon: Icon, color, [language]: label } = dayStates[state];
            const showCount = state !== 'none' && !future;
            const completedText = bn ? `${number.format(completed)} ওয়াক্ত সম্পন্ন।` : `${completed} of ${TRACKED_PRAYERS.length} prayers completed.`;
            const description = [
              selected && (bn ? 'নির্বাচিত দিন।' : 'Selected day.'),
              (logs || future) && `${label}${bn ? '।' : '.'}`,
              showCount && completedText,
            ].filter(Boolean).join(' ');
            const descriptionId = `${id}-${day}`;
            return <td key={day}>
              <button
                type="button"
                className="prayer-month-cell"
                data-date={day}
                data-selected={selected ? 'true' : undefined}
                aria-label={formatPrayerDay(day, language)}
                aria-describedby={description ? descriptionId : undefined}
                aria-current={day === today ? 'date' : undefined}
                aria-haspopup={logs && !future ? 'dialog' : undefined}
                disabled={future}
                onClick={() => onDayClick(day)}
                onKeyDown={event => {
                  const offset = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1
                    : event.key === 'ArrowUp' ? -7 : event.key === 'ArrowDown' ? 7 : 0;
                  if (!offset) return;
                  const next = event.currentTarget.closest('table')?.querySelector<HTMLButtonElement>(`[data-date="${shiftDateKey(day, offset)}"]:not(:disabled)`);
                  if (next) {
                    event.preventDefault();
                    next.focus();
                  }
                }}
              >
                <span className="prayer-month-day-number" aria-hidden="true">{number.format(Number(day.slice(-2)))}</span>
                {logs && <span className={`prayer-month-marker ${color}`} aria-hidden="true">
                  <Icon />{showCount && <span>{number.format(completed)}/{number.format(TRACKED_PRAYERS.length)}</span>}
                </span>}
              </button>
              {description && <span id={descriptionId} className="sr-only">{description}</span>}
            </td>;
          })}
        </tr>)}
      </tbody>
    </table>

    {logs && <ul className="prayer-month-legend" aria-label={bn ? 'ক্যালেন্ডারের চিহ্ন' : 'Calendar key'}>
      {Object.entries(dayStates).map(([state, { icon: Icon, [language]: label, color }]) => <li key={state}>
        <Icon className={color} size={17} aria-hidden="true" />{label}
      </li>)}
    </ul>}
  </div>;
}
