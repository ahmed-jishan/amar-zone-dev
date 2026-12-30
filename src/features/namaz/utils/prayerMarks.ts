import { useLogsStore } from '../store/logsStore';
import type { PrayerName } from '../types/prayer.types';

const MARK = /^prayer:(\d{4}-\d{2}-\d{2}):(fajr|dhuhr|asr|maghrib|isha):azan$/;

/** A status chosen inside the app always wins over a notification answer. */
export function savePrayerMarks(ids: string[]) {
  for (const id of ids) {
    const match = MARK.exec(id);
    if (!match) continue;
    const [, date, prayer] = match;
    const logs = useLogsStore.getState();
    if (logs.getPrayerStatus(date, prayer as PrayerName) === 'pending') logs.updatePrayer(date, prayer as PrayerName, 'onTime');
  }
}
