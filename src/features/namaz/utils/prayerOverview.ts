import type { PrayerTimesResponse } from '../types/prayer.types';
import { buildPrayerWindows, getNextPrayer } from './prayerSchedule';
import { validTimezone } from './prayerTimesApi';

export function prayerOverview(days: PrayerTimesResponse[], timezone: string | undefined, now: Date) {
  if (!validTimezone(timezone) || !Number.isFinite(+now)) return { current: null, next: null };
  const schedule = days.filter(day => day.timezone === timezone);
  const current = schedule.flatMap(day => buildPrayerWindows(day, now)).find(window => window.isCurrent) ?? null;
  return { current, next: getNextPrayer(schedule, now) };
}
