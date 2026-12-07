'use client';

import { useId, useState } from 'react';
import type { Language } from '@/features/settings/store/settingsStore';
import MonthCalendar from '../CalendarView/MonthCalendar';
import { FIRST_PRAYER_DAY, isLoggableDay, monthStart } from '../CalendarView/prayerDates';
import PrayerDialog from '../PrayerDialog';

interface PickerProps {
  today: string;
  selectedDay: string;
  language: Language;
  onSelect: (day: string) => void;
}

function PickerContents({ today, selectedDay, language, onSelect }: PickerProps) {
  const [month, setMonth] = useState(() => monthStart(selectedDay));
  const [date, setDate] = useState(selectedDay);
  const inputId = useId();
  const bn = language === 'bn';
  const maxMonth = monthStart(today);

  return <div className="prayer-stack">
    <MonthCalendar
      today={today}
      month={month > maxMonth ? maxMonth : month}
      selectedDay={selectedDay}
      language={language}
      onDayClick={onSelect}
      onMonthChange={setMonth}
    />
    <form className="prayer-inset flex flex-wrap items-end gap-2" onSubmit={event => {
      event.preventDefault();
      if (isLoggableDay(date, today)) onSelect(date);
    }}>
      <div className="grid min-w-0 flex-[1_1_9rem] gap-1">
        <label htmlFor={inputId} className="text-sm font-semibold">{bn ? 'তারিখ' : 'Date'}</label>
        <input
          className="prayer-field w-full"
          id={inputId}
          type="date"
          value={date}
          min={FIRST_PRAYER_DAY}
          max={today}
          required
          onChange={event => setDate(event.target.value)}
        />
      </div>
      <button className="prayer-button prayer-primary" type="submit">{bn ? 'তারিখে যান' : 'Go to date'}</button>
    </form>
  </div>;
}

export default function DatePicker({ onDismiss, ...props }: PickerProps & { onDismiss: () => void }) {
  const bn = props.language === 'bn';
  return <PrayerDialog
    title={bn ? 'লগের তারিখ বেছে নিন' : 'Choose a log date'}
    description={bn ? 'আজকের বা আগের কোনো তারিখ বেছে নিন।' : 'Pick today or a past date.'}
    onDismiss={onDismiss}
  >
    <PickerContents key={props.selectedDay} {...props} />
  </PrayerDialog>;
}
