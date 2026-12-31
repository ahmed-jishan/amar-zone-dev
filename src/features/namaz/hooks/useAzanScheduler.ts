'use client';

import { useEffect, useReducer } from 'react';
import { create } from 'zustand';
import { App } from '@capacitor/app';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { isNativeNotificationPlatform, isWithinQuietHours } from '@/lib/native/notifications';
import { isNativeAzanSupported, replaceNativePrayerAlarms, type PrayerAlarm, type PrayerAlarmCoverage } from '@/lib/native/azan';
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
  coverageThrough?: string;
  blockedKinds: BlockedPrayerChannels;
  browserAlertFailed: boolean;
};
const checking: PrayerDelivery = { state: 'checking', alarms: [], blockedKinds: [], browserAlertFailed: false };
export const usePrayerDelivery = create<PrayerDelivery>(() => checking);
const ANDROID_DAYS = 366;
const BROWSER_DAYS = 7;
// Outlives a re-plan: returning to the tab rebuilds the timers and must not cut off a playing Azan.
let browserAzan: HTMLAudioElement | undefined;
function stopBrowserAzan() {
  browserAzan?.pause();
  browserAzan = undefined;
}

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
  const android = isNativeAzanSupported();
  const planDays = android ? ANDROID_DAYS : BROWSER_DAYS;
  const { data, days, date } = usePrayerTimes(active ? planDays + 1 : 0);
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
      stopBrowserAzan();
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
    if (!enabled || !azanEnabled) stopBrowserAzan();
    const report = (state: DeliveryState, alarms: PrayerAlarm[] = [], blockedKinds: BlockedPrayerChannels = [], coverageThrough?: string) => {
      if (current) usePrayerDelivery.setState({ ...checking, state, alarms, blockedKinds, timezone, coverageThrough });
    };
    const reportBrowserFailure = () => { if (current) usePrayerDelivery.setState({ browserAlertFailed: true }); };
    report('checking');
    const sync = async () => {
      if (!current) return;
      const endDate = shiftDateKey(date, planDays);
      const planned = days.filter(day => day.date < endDate);
      const through = planned.at(-1)?.date;
      const coverage: PrayerAlarmCoverage | undefined = android && timezone && through && through >= date
        ? { from: date, through, timezone, language } : undefined;
      const alarms = buildPrayerAlerts(planned, { enabled, azanEnabled, remindersEnabled, reminderMinutesBefore,
        quietHoursEnabled: quietHoursEnabled && !android, quietHoursStart, quietHoursEnd, preferences, language }, Date.now());
      const inactive = !active ? 'off' : !days.length ? 'unavailable' : !alarms.length ? 'empty' : null;
      if (android) {
        const result = await replaceNativePrayerAlarms(alarms, quietHoursEnabled ? quietHoursStart : undefined, quietHoursEnabled ? quietHoursEnd : undefined, coverage);
        if (inactive && result != null) report(inactive);
        else {
          const delivery = readNativePrayerDelivery(alarms, result);
          const accepted = (result as { coverage?: PrayerAlarmCoverage } | null)?.coverage;
          report(delivery.state, delivery.alarms, delivery.blockedKinds,
            coverage && accepted?.through === coverage.through && accepted.from === coverage.from && accepted.timezone === timezone ? accepted.through : undefined);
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
            stopBrowserAzan();
            browserAzan = new Audio('/azan1.mp3');
            void browserAzan.play().catch(reportBrowserFailure);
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
      usePrayerDelivery.setState(checking, true);
    };
  }, [active, android, planDays, days, date, timezone, enabled, azanEnabled, remindersEnabled, reminderMinutesBefore, quietHoursEnabled, quietHoursStart, quietHoursEnd, preferences, language, revision]);
}
