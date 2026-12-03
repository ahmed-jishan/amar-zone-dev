import { getCompletedPrayerCount } from '../store/logsStore';
import type { DailyPrayerLog, LegacyPrayerName, PrayerStatus } from '../types/prayer.types';
import { shiftDateKey } from './dateHelpers';

export type MarkDashboardPrayer = (prayer: LegacyPrayerName, status: PrayerStatus, intendedDate: string) => void;

export function bindPrayerLogSelection(date: string, prayer: LegacyPrayerName, markPrayer: MarkDashboardPrayer) {
  return { date, prayer, mark: (status: PrayerStatus) => markPrayer(prayer, status, date) };
}

export function getDashboardWeek(logs: Record<string, DailyPrayerLog>, today: string) {
  return Array.from({ length: 7 }, (_, index) => {
    const date = shiftDateKey(today, index - 6);
    return { date, completed: getCompletedPrayerCount(logs[date]) };
  });
}
