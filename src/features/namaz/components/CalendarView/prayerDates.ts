import type { Language } from '@/features/settings/store/settingsStore';

export const FIRST_PRAYER_DAY = '0001-01-01';

// These keys are civil days in the prayer location, not dates in the browser's zone.
const utcDay = (day: string) => new Date(`${day}T12:00:00Z`);

export function isLoggableDay(day: string | undefined, today: string): day is string {
  if (!day || day < FIRST_PRAYER_DAY || day > today || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = utcDay(day);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === day;
}

export function monthStart(day: string) {
  return `${day.slice(0, 7)}-01`;
}

export function shiftPrayerMonth(day: string, delta: number) {
  const date = utcDay(monthStart(day));
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 10);
}

export function prayerMonthWeeks(day: string) {
  const first = utcDay(monthStart(day));
  const offset = first.getUTCDay();
  first.setUTCMonth(first.getUTCMonth() + 1, 0);
  const length = first.getUTCDate();
  return Array.from({ length: Math.ceil((offset + length) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const n = week * 7 + weekday - offset + 1;
      return n >= 1 && n <= length ? `${day.slice(0, 7)}-${String(n).padStart(2, '0')}` : null;
    })
  );
}

const dayFormatters = {
  en: new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: 'UTC' }),
  bn: new Intl.DateTimeFormat('bn-BD', { dateStyle: 'full', timeZone: 'UTC' }),
};

export function formatPrayerDay(day: string, language: Language) {
  return dayFormatters[language].format(utcDay(day));
}

export function formatPrayerMonth(day: string, language: Language) {
  return utcDay(day).toLocaleDateString(language, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
