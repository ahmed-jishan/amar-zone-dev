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

const AzanNative = registerPlugin<{
  replace(options: { items: PrayerAlarm[]; quietStart?: string; quietEnd?: string }): Promise<unknown>;
}>('AzanNative');

export function isNativeAzanSupported() {
  return typeof window !== 'undefined' && Capacitor.getPlatform() === 'android' && Capacitor.isNativePlatform();
}

export function createPrayerAlarmReconciler<T>(replace: (items: PrayerAlarm[], start?: string, end?: string) => Promise<T>, retireLegacy: () => Promise<void>) {
  let revision = 0;
  let queue = Promise.resolve();
  return (items: PrayerAlarm[], start?: string, end?: string) => {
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
      const result = await replace(items, start, end);
      return token === revision ? result : null;
    });
    queue = work.then(() => undefined, () => undefined);
    return work;
  };
}

const reconcile = createPrayerAlarmReconciler(
  (items, quietStart, quietEnd) => AzanNative.replace({ items, quietStart, quietEnd }),
  () => cancelCategoryAppNotifications('prayer'),
);

export async function replaceNativePrayerAlarms(items: PrayerAlarm[], quietStart?: string, quietEnd?: string) {
  if (!isNativeAzanSupported()) return null;
  return reconcile(items, quietStart, quietEnd);
}

export async function openExactAlarmSettings() {
  if (isNativeAzanSupported()) await LocalNotifications.changeExactNotificationSetting();
}
