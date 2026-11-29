import { getCompletedPrayerCount } from '../store/logsStore';
import type { DailyPrayerLog } from '../types/prayer.types';
import { formatLocalDateKey } from './dateHelpers';

function formatDate(date: Date): string {
  return formatLocalDateKey(date);
}

function isCompletedDay(log?: DailyPrayerLog): boolean {
  return getCompletedPrayerCount(log) === 5;
}

export function calculateCurrentStreak(logs: Record<string, DailyPrayerLog>, fromDate = new Date()): number {
  let streak = 0;
  const cursor = new Date(fromDate);

  while (true) {
    const key = formatDate(cursor);
    if (!isCompletedDay(logs[key])) break;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return streak;
}

export function calculateStreak(logs: Record<string, DailyPrayerLog>, fromDate = new Date()): { current: number; best: number } {
  const dates = Object.keys(logs).sort();
  let best = 0;
  let running = 0;
  let previous: Date | null = null;

  dates.forEach((dateKey) => {
    const currentDate = new Date(`${dateKey}T12:00:00Z`);
    const consecutive = previous
      ? (currentDate.getTime() - previous.getTime()) / (1000 * 60 * 60 * 24) === 1
      : true;

    running = isCompletedDay(logs[dateKey]) ? (consecutive ? running + 1 : 1) : 0;
    best = Math.max(best, running);
    previous = currentDate;
  });

  return { current: calculateCurrentStreak(logs, fromDate), best };
}
