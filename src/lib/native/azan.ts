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

type NativeResult = { status: 'ready' | 'permission' | 'exact' | 'channel'; count: number };
const AzanNative = registerPlugin<{
  replace(options: { items: PrayerAlarm[]; quietStart?: string; quietEnd?: string }): Promise<NativeResult>;
}>('AzanNative');

export function isNativeAzanSupported() {
  return typeof window !== 'undefined' && Capacitor.getPlatform() === 'android' && Capacitor.isNativePlatform();
}

export function createPrayerAlarmReconciler(replace: (items: PrayerAlarm[], start?: string, end?: string) => Promise<NativeResult>, retireLegacy: () => Promise<void>) {
  let revision = 0;
  let queue = Promise.resolve();
  return (items: PrayerAlarm[], start?: string, end?: string) => {
    const token = ++revision;
    const work = queue.then(async () => {
      if (token !== revision) return null;
      if (!items.length) {
        const cleared = await replace([]);
        await retireLegacy();
        return cleared;
      }
      try { await retireLegacy(); }
      catch (error) { await replace([]); throw error; }
      return token === revision ? replace(items, start, end) : null;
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
