'use client';

import { useEffect, useReducer } from 'react';
import { create } from 'zustand';
import { App } from '@capacitor/app';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { getNotificationPermission, isNativeNotificationPlatform, isWithinQuietHours } from '@/lib/native/notifications';
import { isNativeAzanSupported, replaceNativePrayerAlarms, type PrayerAlarm } from '@/lib/native/azan';
import { usePrefsStore } from '../store/prefsStore';
import { buildPrayerAlerts } from '../utils/notificationManager';
import { usePrayerTimes } from './usePrayerTimes';
import { shiftDateKey } from '../utils/dateHelpers';

type DeliveryState = 'checking' | 'off' | 'unavailable' | 'empty' | 'permission' | 'exact' | 'channel' | 'unsupported' | 'error' | 'android' | 'browser';
export const usePrayerDelivery = create<{ state: DeliveryState; alarms: PrayerAlarm[] }>(() => ({ state: 'checking', alarms: [] }));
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
  const { days, date } = usePrayerTimes(active ? DAYS + 1 : 0);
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
    const report = (state: DeliveryState, alarms: PrayerAlarm[] = []) => { if (current) usePrayerDelivery.setState({ state, alarms }); };
    report('checking');
    const sync = async () => {
      if (!current) return;
      const endDate = shiftDateKey(date, DAYS);
      const alarms = buildPrayerAlerts(days.filter(day => day.date < endDate), { enabled, azanEnabled, remindersEnabled, reminderMinutesBefore,
        quietHoursEnabled, quietHoursStart, quietHoursEnd, preferences, language }, Date.now());
      const inactive = !active ? 'off' : !days.length ? 'unavailable' : !alarms.length ? 'empty' : null;
      if (isNativeAzanSupported()) {
        const result = await replaceNativePrayerAlarms(alarms, quietHoursEnabled ? quietHoursStart : undefined, quietHoursEnabled ? quietHoursEnd : undefined);
        if (result) report(inactive ?? (result.status === 'ready' ? (result.count ? 'android' : 'empty') : result.status), alarms);
        return; // Android has precisely one delivery owner, including while the WebView is visible.
      }
      if (inactive) { report(inactive); return; }
      if (isNativeNotificationPlatform()) { report('unsupported'); return; }
      if (await getNotificationPermission() !== 'granted') { report('permission'); return; }
      if (!current) return;
      for (const item of alarms) {
        timers.push(window.setTimeout(() => {
          const settings = useSettingsStore.getState();
          const prefs = usePrefsStore.getState();
          if (document.hidden || !document.hasFocus() || !current || Notification.permission !== 'granted' || Date.now() - item.time >= 60_000 || Date.now() < item.time ||
              !settings.notificationsEnabled || !settings.notificationCategories.prayer ||
              (item.kind === 'azan' ? !prefs.azanEnabled : !prefs.remindersEnabled) ||
              (settings.quietHoursEnabled && isWithinQuietHours(new Date(), settings.quietHoursStart, settings.quietHoursEnd))) return;
          const azan = item.kind === 'azan';
          try { new Notification(item.label, { tag: item.id, body: azan ? 'Azan time' : `Prayer starts at ${item.timeString}`, silent: azan }); }
          catch { report('error'); }
          if (azan) {
            audio?.pause();
            audio = new Audio('/azan1.mp3');
            void audio.play().catch(() => report('error'));
          }
        }, Math.max(0, item.time - Date.now())));
      }
      report('browser', alarms);
    };
    void sync().catch(() => report('error'));
    // Native plans survive closing/locking the app; only replacement explicitly revokes them.
    return () => { current = false; timers.forEach(id => window.clearTimeout(id)); audio?.pause(); };
  }, [active, days, date, enabled, azanEnabled, remindersEnabled, reminderMinutesBefore, quietHoursEnabled, quietHoursStart, quietHoursEnd, preferences, language, revision]);
}
