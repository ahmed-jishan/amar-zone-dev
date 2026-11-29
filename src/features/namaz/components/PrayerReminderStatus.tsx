'use client';

import { useState } from 'react';
import { openExactAlarmSettings } from '@/lib/native/azan';
import { usePrayerDelivery } from '../hooks/useAzanScheduler';
import { usePrayerClock } from '../hooks/usePrayerTimes';
import { getNextPrayer } from '../utils/prayerSchedule';
import { PRAYER_NAME_LABELS } from '../constants/prayerNames';
import type { PrayerTimesResponse } from '../types/prayer.types';

const messages = {
  checking: ['Checking prayer alerts.', 'নামাজের নোটিফিকেশন যাচাই হচ্ছে।'],
  off: ['Prayer alerts are off. Check both Namaz preferences and app notification settings.', 'নামাজের নোটিফিকেশন বন্ধ। নামাজ ও অ্যাপের নোটিফিকেশন সেটিংস দেখুন।'],
  unavailable: ['No reliable prayer times. Set your location and time zone.', 'সময়সূচি নেই। লোকেশন ও সময় অঞ্চল সেট করুন।'],
  empty: ['No eligible alarms in the next seven dates. Check prayer times and quiet hours.', 'পরবর্তী সাত দিনে কোনো অ্যালার্ম নেই। নামাজের সময় ও নীরব সময় দেখুন।'],
  permission: ['Delivery is blocked. Allow notifications, then reopen and unlock the app.', 'নোটিফিকেশনের অনুমতি দিয়ে আবার অ্যাপ খুলে আনলক করুন।'],
  exact: ['Delivery is paused. Allow Alarms & reminders in Android settings.', 'অ্যালার্ম বন্ধ। Android সেটিংসে Alarms & reminders চালু করুন।'],
  channel: ['A prayer notification channel is blocked. Check Android notification settings.', 'নামাজের নোটিফিকেশন চ্যানেল বন্ধ। Android সেটিংস দেখুন।'],
  unsupported: ['Prayer alerts are not available on this platform.', 'এই প্ল্যাটফর্মে নামাজের নোটিফিকেশন উপলব্ধ নেই।'],
  error: ['Could not confirm prayer alert delivery. Check device or browser settings and reopen the app.', 'নামাজের নোটিফিকেশন নিশ্চিত করা যায়নি। সেটিংস দেখে অ্যাপ আবার খুলুন।'],
  android: ['Android alarms cover up to seven dates. Reopen and unlock the app to refill. Force-stop, battery limits, silent channels or Do Not Disturb can delay, shorten or mute alerts.', 'Android অ্যালার্ম সর্বোচ্চ সাত দিনের। আবার অ্যাপ খুলে আনলক করলে সময় বাড়বে। ফোর্স স্টপ, ব্যাটারি বা নীরব সেটিংসে দেরি হতে পারে বা শব্দ নাও শোনা যেতে পারে।'],
  browser: ['Keep the unlocked app tab in focus. A sleeping or closed browser cannot deliver these alerts; autoplay may block sound.', 'আনলক করা অ্যাপের ট্যাব সক্রিয় রাখুন। বন্ধ বা সুপ্ত ব্রাউজারে নোটিফিকেশন কাজ করে না; অডিও বন্ধ থাকতে পারে।'],
} as const;

export default function PrayerReminderStatus({ language, days }: { language: 'bn' | 'en'; days?: PrayerTimesResponse[] }) {
  const { state, alarms } = usePrayerDelivery();
  const now = usePrayerClock();
  const [settingsError, setSettingsError] = useState(false);
  const bn = language === 'bn';
  const next = (state === 'android' || state === 'browser') ? alarms.find(a => a.time > +now) : null;
  const prayer = days && getNextPrayer(days, now);
  return <div className="rounded-2xl p-4 nz-card" role="status">
    <h3 className="text-sm font-semibold nz-accent">{bn ? 'আজান ও রিমাইন্ডার' : 'Azan & reminders'}</h3>
    {prayer && <p className="mt-2 font-semibold nz-text">{bn ? 'পরের ওয়াক্ত' : 'Next prayer'}: {PRAYER_NAME_LABELS[prayer.name][language]} · {prayer.time} {days?.[0]?.timezone}</p>}
    {next && <p className="mt-2 font-semibold nz-text">{bn ? 'পরের অ্যালার্ম' : 'Next alert'}: {next.label} · {new Date(next.time).toLocaleString(bn ? 'bn-BD' : 'en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })}</p>}
    <p className="mt-1 text-sm nz-muted">{messages[state][bn ? 1 : 0]}</p>
    {state === 'exact' && <button type="button" className="mt-2 underline" onClick={() => void openExactAlarmSettings().catch(() => setSettingsError(true))}>{bn ? 'অ্যালার্ম সেটিংস খুলুন' : 'Open alarm settings'}</button>}
    {state === 'exact' && settingsError && <p>{bn ? 'ফোনের সেটিংস থেকে অনুমতি দিন।' : 'Open Alarms & reminders from the device settings.'}</p>}
  </div>;
}
