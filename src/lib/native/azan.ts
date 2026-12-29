'use client';

import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { cancelCategoryAppNotifications } from './notifications';

export interface PrayerAlarm {
  id: string;
  kind: 'azan' | 'reminder';
  label: string;
  time: number;
  timeString: string;
}

export interface PrayerAlarmCoverage {
  from: string;
  through: string;
  timezone: string;
  language: 'en' | 'bn';
}

const AzanNative = registerPlugin<{
  replacePlan(options: { items: PrayerAlarm[]; quietStart?: string; quietEnd?: string; coverage?: PrayerAlarmCoverage }): Promise<unknown>;
}>('AzanNative');

export function isNativeAzanSupported() {
  return typeof window !== 'undefined' && Capacitor.getPlatform() === 'android' && Capacitor.isNativePlatform();
}

export function createPrayerAlarmReconciler<T>(replace: (items: PrayerAlarm[], start?: string, end?: string, coverage?: PrayerAlarmCoverage) => Promise<T>, retireLegacy: () => Promise<void>) {
  let revision = 0;
  let queue = Promise.resolve();
  return (items: PrayerAlarm[], start?: string, end?: string, coverage?: PrayerAlarmCoverage) => {
    const token = ++revision;
    const work = queue.then(async () => {
      if (token !== revision) return null;
      if (!items.length) {
        const cleared = await replace([]);
        await retireLegacy();
        return token === revision ? cleared : null;
      }
      try { await retireLegacy(); }
      catch (error) { await replace([]); throw error; }
      if (token !== revision) return null;
      const result = await replace(items, start, end, coverage);
      return token === revision ? result : null;
    });
    queue = work.then(() => undefined, () => undefined);
    return work;
  };
}

const reconcile = createPrayerAlarmReconciler(
  (items, quietStart, quietEnd, coverage) => AzanNative.replacePlan({ items, quietStart, quietEnd, coverage }),
  () => cancelCategoryAppNotifications('prayer'),
);

export async function replaceNativePrayerAlarms(items: PrayerAlarm[], quietStart?: string, quietEnd?: string, coverage?: PrayerAlarmCoverage) {
  if (!isNativeAzanSupported()) return null;
  return reconcile(items, quietStart, quietEnd, coverage);
}

export async function openExactAlarmSettings() {
  if (isNativeAzanSupported()) await LocalNotifications.changeExactNotificationSetting();
}
