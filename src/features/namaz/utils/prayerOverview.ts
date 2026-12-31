import { PRAYER_NAMES } from '../constants/prayerNames';
import { DEFAULT_PRAYER_TIME_PREFERENCES, type PrayerTimePreferences } from '../store/prefsStore';
import type { PrayerTime, PrayerTimesResponse } from '../types/prayer.types';
import { computePrayerTimeConfig } from './azanJamatConfig';
import { buildPrayerWindows } from './prayerSchedule';
import { validTimezone } from './prayerTimesApi';

/**
 * The next Azan by the user's own Azan times. A prayer whose window has opened but whose Azan is still
 * to come stays next; without this, a 4:30 Asr Azan is skipped for Maghrib from the start of the Asr window.
 */
export function getNextAzan(days: PrayerTimesResponse[], preferences: PrayerTimePreferences, now: Date): PrayerTime | null {
  let next: PrayerTime | null = null;
  let nextAt = Infinity;
  for (const day of days) {
    for (const name of PRAYER_NAMES) {
      const start = day.timings[name];
      const { azanAt, azanTime } = computePrayerTimeConfig(day, name, preferences[name]);
      const at = azanAt ?? Date.parse(start.timestamp);
      if (!(at > +now) || at >= nextAt) continue;
      nextAt = at;
      next = azanAt === null ? start : { ...start, time: azanTime, timestamp: new Date(at).toISOString() };
    }
  }
  return next;
}

export function prayerOverview(days: PrayerTimesResponse[], timezone: string | undefined, now: Date,
  preferences: PrayerTimePreferences = DEFAULT_PRAYER_TIME_PREFERENCES) {
  if (!validTimezone(timezone) || !Number.isFinite(+now)) return { current: null, next: null };
  const schedule = days.filter(day => day.timezone === timezone);
  const current = schedule.flatMap(day => buildPrayerWindows(day, now)).find(window => window.isCurrent) ?? null;
  return { current, next: getNextAzan(schedule, preferences, now) };
}
