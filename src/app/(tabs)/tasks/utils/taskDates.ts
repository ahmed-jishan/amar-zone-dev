import { calendarDayDifference, localDayKey, todayISO } from '@/lib/utils/helpers';

function dayLabel(value: string, today: string, weekday: 'long' | 'short') {
  const day = localDayKey(value);
  const diff = calendarDayDifference(day, today);
  if (!Number.isFinite(diff)) return 'No date';
  if (diff < 0) return 'Overdue';
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return new Date(`${day}T12:00:00`).toLocaleDateString('en-US', diff < 7 ? { weekday } : { month: 'short', day: 'numeric' });
}

export const formatTaskDate = (value: string, today = todayISO()) => dayLabel(value, today, 'short');
export const isDateOverdue = (value: string, today = todayISO()) => calendarDayDifference(value, today) < 0;
export const getRelativeDate = (value: string, today = todayISO()) => ({
  label: dayLabel(value, today, 'long'), isOverdue: isDateOverdue(value, today),
});
