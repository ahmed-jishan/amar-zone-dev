import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { PRAYER_NAME_LABELS, normalizePrayerName } from '../constants/prayerNames';
import { NAMAZ_STORAGE_KEYS } from '../constants/storageKeys';
import type { DailyPrayerLog, PrayerName, PrayerStatus } from '../types/prayer.types';

const COMPLETED_STATUSES: PrayerStatus[] = ['onTime', 'late', 'jamaat'];

export const TRACKED_PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

interface LogsStore {
  logs: Record<string, DailyPrayerLog>;
  updatePrayer: (date: string, prayer: PrayerName, status: PrayerStatus) => void;
  getPrayerStatus: (date: string, prayer: PrayerName) => PrayerStatus;
  getDailyLog: (date: string) => DailyPrayerLog;
  getCompletionPercentage: (date: string) => number;
  clearDate: (date: string) => void;
}

export function getPrayerStatusFromLog(log: DailyPrayerLog | undefined, prayer: PrayerName): PrayerStatus {
  const canonical = normalizePrayerName(prayer);
  const legacy = PRAYER_NAME_LABELS[canonical].en as PrayerName;
  const a = log?.[canonical], b = log?.[legacy];
  const entry = a && b ? ((a.markedAt ?? 0) > (b.markedAt ?? 0) ? a : b) : a ?? b;
  return entry?.status ?? 'pending';
}

export function getCompletedPrayerCount(log: DailyPrayerLog | undefined): number {
  return TRACKED_PRAYERS.filter((prayer) =>
    COMPLETED_STATUSES.includes(getPrayerStatusFromLog(log, prayer))
  ).length;
}

export function getCompletionPercentageFromLog(log: DailyPrayerLog | undefined): number {
  return Math.round((getCompletedPrayerCount(log) / TRACKED_PRAYERS.length) * 100);
}

export const useLogsStore = create<LogsStore>()(
  persist(
    (set, get) => ({
      logs: {},
      updatePrayer: (date, prayer, status) =>
        set((state) => {
          // Deep clone logs to ensure new reference for every update
          const newLogs = { ...state.logs };
          newLogs[date] = { ...newLogs[date], [prayer]: { status, markedAt: Date.now() } };
          return { logs: newLogs };
        }),
      getPrayerStatus: (date, prayer) => {
        const log = get().logs[date];
        return getPrayerStatusFromLog(log, prayer);
      },
      getDailyLog: (date) => get().logs[date] || {},
      getCompletionPercentage: (date) => getCompletionPercentageFromLog(get().logs[date]),
      clearDate: (date) =>
        set((state) => {
          const { [date]: _removed, ...logs } = state.logs;
          return { logs };
        }),
    }),
    { name: NAMAZ_STORAGE_KEYS.prayerLogs }
  )
);
