import { isWithinQuietHours } from '@/lib/native/notifications';
import type { PrayerAlarm } from '@/lib/native/azan';
import { PRAYER_NAMES, PRAYER_NAME_LABELS } from '../constants/prayerNames';
import type { PrayerTimePreferences } from '../store/prefsStore';
import type { PrayerTimesResponse } from '../types/prayer.types';
import { computePrayerTimeConfig } from './azanJamatConfig';

export interface PrayerAlertOptions {
  enabled: boolean;
  azanEnabled: boolean;
  remindersEnabled: boolean;
  reminderMinutesBefore: number;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  preferences: PrayerTimePreferences;
  language: 'bn' | 'en';
}

export function buildPrayerAlerts(days: PrayerTimesResponse[], options: PrayerAlertOptions, now: number): PrayerAlarm[] {
  if (!options.enabled) return [];
  const alarms: PrayerAlarm[] = [];
  const lead = options.reminderMinutesBefore;
  for (const day of days) {
    for (const name of PRAYER_NAMES) {
      const pref = options.preferences[name];
      if (!pref || pref.alertsEnabled === false) continue;
      const entry = day.timings[name];
      const start = Date.parse(entry.timestamp);
      const azan = options.azanEnabled ? computePrayerTimeConfig(day, name, pref).azanAt : null;
      const add = (kind: PrayerAlarm['kind'], time: number) => {
        if (!(time > now) || (options.quietHoursEnabled && isWithinQuietHours(new Date(time), options.quietHoursStart, options.quietHoursEnd))) return;
        alarms.push({ id: `prayer:${day.date}:${name}:${kind}`, kind, time, label: PRAYER_NAME_LABELS[name][options.language], timeString: entry.time });
      };
      if (azan !== null) add('azan', azan);
      if (options.remindersEnabled && Number.isInteger(lead) && lead >= 0 && lead <= 60 && start - lead * 60_000 !== azan) {
        add('reminder', start - lead * 60_000);
      }
    }
  }
  return alarms.sort((a, b) => a.time - b.time);
}
