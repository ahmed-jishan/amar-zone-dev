'use client';

import { useEffect, useReducer } from 'react';
import { create } from 'zustand';
import { App } from '@capacitor/app';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { isNativeNotificationPlatform, isWithinQuietHours } from '@/lib/native/notifications';
import { isNativeAzanSupported, replaceNativePrayerAlarms, type PrayerAlarm } from '@/lib/native/azan';
import { usePrefsStore } from '../store/prefsStore';
import { buildPrayerAlerts } from '../utils/notificationManager';
import { readNativePrayerDelivery, type BlockedPrayerChannels } from '../utils/prayerDelivery';
import { usePrayerTimes } from './usePrayerTimes';
import { shiftDateKey } from '../utils/dateHelpers';

type DeliveryState = 'checking' | 'off' | 'unavailable' | 'empty' | 'permission' | 'exact' | 'unconfirmed' | 'unsupported' | 'error' | 'android' | 'browser';
type PrayerDelivery = {
  state: DeliveryState;
  alarms: PrayerAlarm[];
  timezone?: string;
  blockedKinds: BlockedPrayerChannels;
  browserAlertFailed: boolean;
};
const checking: PrayerDelivery = { state: 'checking', alarms: [], blockedKinds: [], browserAlertFailed: false };
export const usePrayerDelivery = create<PrayerDelivery>(() => checking);
const DAYS = 7;

export function useAzanScheduler() {
  const enabled = useSettingsStore(s => s.notificationsEnabled && s.notificationCategories.prayer);
  const language = useSettingsStore(s => s.language);
  const quietHoursEnabled = useSettingsStore(s => s.quietHoursEnabled);
  const quietHoursStart = useSettingsStore(s => s.quietHoursStart);
  const quietHoursEnd = useSettingsStore(s => s.quietHoursEnd);
  const azanEnabled = usePrefsStore(s => s.azanEnabled);
  const remindersEnabled = usePrefsStore(s => s.remindersEnabled);
  const reminderMinutesBefore = usePrefsStore(s => s.reminderMinutesBefore);
  const preferences = usePrefsStore(s => s.prayerTimePreferences);
  const active = enabled && (azanEnabled || remindersEnabled);
  const { data, days, date } = usePrayerTimes(active ? DAYS + 1 : 0);
  const timezone = data?.timezone;
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    let live = true;
    let permission: PermissionStatus | undefined;
    let nativeResume: { remove: () => Promise<void> } | undefined;
    const resume = () => { if (!document.hidden) refresh(); };
    window.addEventListener('focus', resume);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    if (isNativeNotificationPlatform()) void App.addListener('resume', () => { if (live) refresh(); }).then(handle => {
      if (live) nativeResume = handle; else void handle.remove();
    }).catch(() => undefined);
    else void navigator.permissions?.query({ name: 'notifications' }).then(result => {
      if (live) { permission = result; result.addEventListener('change', resume); }
    }).catch(() => undefined);
    return () => {
      live = false;
      void nativeResume?.remove();
      permission?.removeEventListener('change', resume);
      window.removeEventListener('focus', resume);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, []);

  useEffect(() => {
    let current = true;
    const timers: number[] = [];
    let audio: HTMLAudioElement | undefined;
    const report = (state: DeliveryState, alarms: PrayerAlarm[] = [], blockedKinds: BlockedPrayerChannels = []) => {
      if (current) usePrayerDelivery.setState({ ...checking, state, alarms, blockedKinds, timezone });
    };
    const reportBrowserFailure = () => { if (current) usePrayerDelivery.setState({ browserAlertFailed: true }); };
    report('checking');
    const sync = async () => {
      if (!current) return;
      const endDate = shiftDateKey(date, DAYS);
      const alarms = buildPrayerAlerts(days.filter(day => day.date < endDate), { enabled, azanEnabled, remindersEnabled, reminderMinutesBefore,
        quietHoursEnabled, quietHoursStart, quietHoursEnd, preferences, language }, Date.now());
      const inactive = !active ? 'off' : !days.length ? 'unavailable' : !alarms.length ? 'empty' : null;
      if (isNativeAzanSupported()) {
        const result = await replaceNativePrayerAlarms(alarms, quietHoursEnabled ? quietHoursStart : undefined, quietHoursEnabled ? quietHoursEnd : undefined);
        if (inactive && result != null) report(inactive);
        else {
          const delivery = readNativePrayerDelivery(alarms, result);
          report(delivery.state, delivery.alarms, delivery.blockedKinds);
        }
        return; // Android has precisely one delivery owner, including while the WebView is visible.
      }
      if (inactive) { report(inactive); return; }
      const BrowserNotification = window.Notification;
      if (isNativeNotificationPlatform() || typeof BrowserNotification !== 'function') { report('unsupported'); return; }
      if (BrowserNotification.permission !== 'granted') { report('permission'); return; }
      for (const item of alarms) {
        timers.push(window.setTimeout(() => {
          const settings = useSettingsStore.getState();
          const prefs = usePrefsStore.getState();
          if (document.hidden || !document.hasFocus() || !current || BrowserNotification.permission !== 'granted' || Date.now() - item.time >= 60_000 || Date.now() < item.time ||
              !settings.notificationsEnabled || !settings.notificationCategories.prayer ||
              (item.kind === 'azan' ? !prefs.azanEnabled : !prefs.remindersEnabled) ||
              (settings.quietHoursEnabled && isWithinQuietHours(new Date(), settings.quietHoursStart, settings.quietHoursEnd))) return;
          const azan = item.kind === 'azan';
          try { new BrowserNotification(item.label, { tag: item.id, body: azan ? 'Azan time' : `Prayer starts at ${item.timeString}`, silent: azan }); }
          catch { reportBrowserFailure(); }
          if (azan) {
            audio?.pause();
            audio = new Audio('/azan1.mp3');
            void audio.play().catch(reportBrowserFailure);
          }
        }, Math.max(0, item.time - Date.now())));
      }
      report('browser', alarms);
    };
    void sync().catch(() => report('error'));
    // Native plans survive closing/locking the app; only replacement explicitly revokes them.
    return () => {
      current = false;
      timers.forEach(id => window.clearTimeout(id));
      audio?.pause();
      usePrayerDelivery.setState(checking, true);
    };
  }, [active, days, date, timezone, enabled, azanEnabled, remindersEnabled, reminderMinutesBefore, quietHoursEnabled, quietHoursStart, quietHoursEnd, preferences, language, revision]);
}
