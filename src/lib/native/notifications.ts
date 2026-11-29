'use client';

import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { useSettingsStore } from '@/features/settings/store/settingsStore';

export type AppNotificationPermission = NotificationPermission;

const idByTag = new Map<string, number>();
let channelsReady = false;

export function isNativeNotificationPlatform() {
  return typeof window !== 'undefined' && Capacitor.isNativePlatform();
}

export function notificationId(tag: string): number {
  const existing = idByTag.get(tag);
  if (existing) return existing;

  let hash = 0;
  for (let i = 0; i < tag.length; i += 1) {
    hash = (hash * 31 + tag.charCodeAt(i)) >>> 0;
  }
  const id = (hash % 2147483000) + 1;
  idByTag.set(tag, id);
  return id;
}

function permissionFromNative(value?: string): AppNotificationPermission {
  if (value === 'granted') return 'granted';
  if (value === 'denied') return 'denied';
  return 'default';
}

export async function getNotificationPermission(): Promise<AppNotificationPermission> {
  if (typeof window === 'undefined') return 'denied';

  if (isNativeNotificationPlatform()) {
    try {
      const status = await LocalNotifications.checkPermissions();
      return permissionFromNative(status.display);
    } catch (error) {
      console.warn('Notification permission check failed:', error);
      return 'default';
    }
  }

  if (!('Notification' in window)) return 'denied';
  return Notification.permission;
}

export async function requestAppNotificationPermission(): Promise<AppNotificationPermission> {
  if (typeof window === 'undefined') return 'denied';

  if (isNativeNotificationPlatform()) {
    try {
      const current = await LocalNotifications.checkPermissions();
      if (current.display === 'granted' || current.display === 'denied') {
        return permissionFromNative(current.display);
      }
      const next = await LocalNotifications.requestPermissions();
      return permissionFromNative(next.display);
    } catch (error) {
      console.warn('Notification permission request failed:', error);
      return 'default';
    }
  }

  if (!('Notification' in window)) return 'denied';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}

export async function ensureNotificationChannels(): Promise<void> {
  if (!isNativeNotificationPlatform() || channelsReady) return;
  const platform = Capacitor.getPlatform();
  if (platform !== 'android') return;

  try {
    await LocalNotifications.createChannel({
      id: 'selfsync_alerts',
      name: 'SelfSync Alerts',
      description: 'Tasks, money, prayer and app reminders',
      importance: 5,
      visibility: 0,
      lights: true,
      vibration: true,
    });
    await LocalNotifications.createChannel({
      id: 'selfsync_azan',
      name: 'Azan Alerts',
      description: 'Prayer time azan reminders',
      importance: 5,
      visibility: 0,
      lights: true,
      vibration: true,
    });
    channelsReady = true;
  } catch (error) {
    console.warn('Notification channel setup failed:', error);
  }
}

export async function scheduleAppNotification(params: {
  tag: string;
  title: string;
  body: string;
  at: Date;
  channelId?: string;
  category?: 'tasks' | 'money' | 'prayer';
}): Promise<boolean> {
  if (!Number.isFinite(params.at.getTime()) || params.at.getTime() <= Date.now() || shouldSuppressNotification(params)) return false;

  const permission = await getNotificationPermission();
  if (permission !== 'granted') return false;

  if (isNativeNotificationPlatform()) {
    try {
      await ensureNotificationChannels();
      const settings = useSettingsStore.getState();
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notificationId(params.tag),
            title: settings.pinEnabled ? 'SelfSync' : params.title,
            body: settings.pinEnabled ? (settings.language === 'bn' ? 'রিমাইন্ডার দেখতে অ্যাপ খুলুন।' : 'Open the app to view your reminder.') : params.body,
            schedule: { at: params.at, allowWhileIdle: true },
            channelId: params.channelId || 'selfsync_alerts',
            extra: { tag: params.tag, category: params.category ?? inferNotificationCategory(params.tag, params.channelId) },
          },
        ],
      });
      return true;
    } catch (error) {
      console.warn('Native notification schedule failed:', error);
      return false;
    }
  }

  return false; // Web reminders are displayed by the active tab; nothing was queued on a device.
}

export async function cancelAppNotification(tag: string): Promise<void> {
  if (!isNativeNotificationPlatform()) return;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: notificationId(tag) }] });
  } catch (error) {
    console.warn('Native notification cancel failed:', error);
  }
}

export async function cancelAllAppNotifications(): Promise<void> {
  if (!isNativeNotificationPlatform()) return;
  try {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({ notifications: pending.notifications.map((item) => ({ id: item.id })) });
    }
  } catch (error) {
    console.warn('Native notification cancel-all failed:', error);
  }
}

type Category = 'tasks' | 'money' | 'prayer';

export function ownedNotificationIds(items: { id: number; extra?: { tag?: unknown; category?: unknown } }[], category: Category) {
  return items.filter(item => {
    const tag = item.extra?.tag;
    if (typeof tag !== 'string') return false;
    return (item.extra?.category ?? inferNotificationCategory(tag)) === category;
  }).map(item => ({ id: item.id }));
}

export async function cancelCategoryAppNotifications(category: Category): Promise<void> {
  if (!isNativeNotificationPlatform()) return;
  const pending = await LocalNotifications.getPending();
  const owned = ownedNotificationIds(pending.notifications, category);
  if (owned.length) await LocalNotifications.cancel({ notifications: owned });
}

function shouldSuppressNotification(params: { tag: string; at: Date; channelId?: string; category?: 'tasks' | 'money' | 'prayer' }) {
  const settings = useSettingsStore.getState();
  if (!settings.notificationsEnabled) return true;

  const category = params.category ?? inferNotificationCategory(params.tag, params.channelId);
  if (category && settings.notificationCategories[category] === false) return true;
  if (!settings.quietHoursEnabled) return false;

  return isWithinQuietHours(params.at, settings.quietHoursStart, settings.quietHoursEnd);
}

function inferNotificationCategory(tag: string, channelId?: string): 'tasks' | 'money' | 'prayer' | undefined {
  // Both older Namaz formats shipped without a category, but have an exact tag shape.
  if (channelId === 'selfsync_azan' || tag.startsWith('prayer:') || /^(?:\d{4}-\d\d-\d\d:(?:fajr|dhuhr|asr|maghrib|isha):\d\d:\d\d|(?:fajr|dhuhr|asr|maghrib|isha):\d{13})$/.test(tag)) return 'prayer';
  if (tag.startsWith('task-')) return 'tasks';
  if (tag.startsWith('loan-') || tag.startsWith('budget-') || tag.startsWith('goal-') || tag.startsWith('subscription-') || tag.startsWith('recurring-')) return 'money';
  return undefined;
}

export function isWithinQuietHours(date: Date, startValue: string, endValue: string) {
  const valid = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!valid.test(startValue) || !valid.test(endValue) || startValue === endValue) return true;
  const wall = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return startValue < endValue ? wall >= startValue && wall < endValue : wall >= startValue || wall < endValue;
}
