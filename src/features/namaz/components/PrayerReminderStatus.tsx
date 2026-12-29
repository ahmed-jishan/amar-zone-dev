'use client';

import { useState } from 'react';
import { openExactAlarmSettings } from '@/lib/native/azan';
import { usePrayerDelivery } from '../hooks/useAzanScheduler';
import { usePrayerClock } from '../hooks/usePrayerTimes';
import { formatPrayerAlertTime } from '../utils/prayerDelivery';
import type { PrayerTimesResponse } from '../types/prayer.types';

const messages = {
  checking: ['Checking prayer alerts.', 'নামাজের নোটিফিকেশন যাচাই হচ্ছে।'],
  off: ['Prayer alerts are off. Check both Namaz preferences and app notification settings.', 'নামাজের নোটিফিকেশন বন্ধ। নামাজ ও অ্যাপের নোটিফিকেশন সেটিংস দেখুন।'],
  unavailable: ['No reliable prayer times. Set your location and time zone.', 'সময়সূচি নেই। লোকেশন ও সময় অঞ্চল সেট করুন।'],
  empty: ['No upcoming eligible alarms. Check prayer times and quiet hours.', 'সামনে কোনো যোগ্য অ্যালার্ম নেই। নামাজের সময় ও নীরব সময় দেখুন।'],
  permission: ['Delivery is blocked. Allow notifications, then reopen and unlock the app.', 'নোটিফিকেশনের অনুমতি দিয়ে আবার অ্যাপ খুলে আনলক করুন।'],
  exact: ['Delivery is paused. Allow Alarms & reminders in Android settings.', 'অ্যালার্ম বন্ধ। Android সেটিংসে Alarms & reminders চালু করুন।'],
  unconfirmed: ['No upcoming Android alarm is confirmed.', 'সামনের কোনো Android অ্যালার্ম নিশ্চিত করা যায়নি।'],
  unsupported: ['Prayer alerts are not available on this platform.', 'এই প্ল্যাটফর্মে নামাজের নোটিফিকেশন উপলব্ধ নেই।'],
  error: ['Could not confirm prayer alert status. Check device or browser settings and reopen the app.', 'নামাজের নোটিফিকেশনের অবস্থা নিশ্চিত করা যায়নি। সেটিংস দেখে অ্যাপ আবার খুলুন।'],
  android: ['Android manages the saved alarms even when the app is closed. Force-stop, battery restrictions, muted channels and Do Not Disturb can interrupt them.', 'অ্যাপ বন্ধ থাকলেও Android সংরক্ষিত অ্যালার্ম চালায়। ফোর্স স্টপ, ব্যাটারির সীমা, মিউট ও Do Not Disturb এতে বাধা দিতে পারে।'],
  browser: ['Foreground only: keep the unlocked tab in focus. No background alerts. Browser settings may block notifications or sound.', 'শুধু সামনে খোলা, আনলক করা ট্যাবে কাজ করে। পেছনে নোটিফিকেশন চলে না। ব্রাউজার নোটিফিকেশন বা শব্দ আটকাতে পারে।'],
} as const;

const alarmLabels = { azan: ['Azan', 'আজান'], reminder: ['Reminder', 'রিমাইন্ডার'] } as const;

export default function PrayerReminderStatus({ language }: { language: 'bn' | 'en'; days?: PrayerTimesResponse[] }) {
  const { state, alarms, timezone, blockedKinds, browserAlertFailed, coverageThrough } = usePrayerDelivery();
  const now = usePrayerClock();
  const [settingsError, setSettingsError] = useState(false);
  const bn = language === 'bn';
  const lang = bn ? 1 : 0;
  const next = (state === 'android' || state === 'browser') ? alarms.find(a => a.time > +now) : null;
  const clock = next ? formatPrayerAlertTime(next.time, timezone, language) : null;
  const blocked = blockedKinds === 'unknown'
    ? (bn ? 'নামাজের একটি নোটিফিকেশন চ্যানেল বন্ধ।' : 'Android reports a blocked prayer notification channel.')
    : blockedKinds.length > 0
      ? `${bn ? 'বন্ধ চ্যানেল' : 'Blocked channels'}: ${blockedKinds.map(kind => alarmLabels[kind][lang]).join(', ')}.`
      : null;

  return <section className="sahn-card nz-card rounded-2xl p-4">
    <h3 className="text-sm font-semibold nz-accent" style={{ color: 'var(--sahn-accent, var(--nz-accent))' }}>{bn ? 'আজান ও রিমাইন্ডার' : 'Azan & reminders'}</h3>
    <div className="mt-2 space-y-2 text-sm nz-muted" style={{ color: 'var(--sahn-muted, var(--nz-muted))' }} role="status">
      {next && clock ? <p>
        <span className="block text-xs">{state === 'android' ? (bn ? 'Android-এ সেট করা পরের অ্যালার্ম' : 'Next alarm armed by Android') : (bn ? 'সক্রিয় ট্যাবের পরের নোটিফিকেশন' : 'Next foreground alert')}</span>
        <strong className="block font-semibold nz-text" style={{ color: 'var(--sahn-ink, var(--nz-text))' }}>{next.label} · {alarmLabels[next.kind][lang]}</strong>
        <time dateTime={new Date(next.time).toISOString()}>{clock}</time> · {timezone}
      </p> : state === 'android' ? <p>{messages.unconfirmed[lang]}</p> : state === 'browser' && <p>{bn ? 'সক্রিয় ট্যাবের জন্য সামনের কোনো নোটিফিকেশন নেই।' : 'No upcoming foreground alert.'}</p>}
      {blocked && <p>{blocked} {bn ? 'Android নোটিফিকেশন সেটিংস দেখুন।' : 'Check Android notification settings.'}</p>}
      {state === 'android' && coverageThrough && <p>{bn ? 'দৈনিক সময় সংরক্ষিত আছে এই তারিখ পর্যন্ত:' : 'Daily times saved through:'} <time dateTime={coverageThrough}>{coverageThrough}</time></p>}
      <p>{messages[state][lang]}</p>
      {browserAlertFailed && <p>{bn ? 'ব্রাউজারে একটি নোটিফিকেশন বা শব্দ চালানো যায়নি।' : 'A browser notification or sound could not start.'}</p>}
      {state === 'exact' && settingsError && <p>{bn ? 'ফোনের সেটিংস থেকে অনুমতি দিন।' : 'Open Alarms & reminders from the device settings.'}</p>}
    </div>
    {state === 'exact' && <button type="button" className="sahn-button mt-2 min-h-11 text-sm underline nz-accent" onClick={() => {
      setSettingsError(false);
      void openExactAlarmSettings().catch(() => setSettingsError(true));
    }}>{bn ? 'অ্যালার্ম সেটিংস খুলুন' : 'Open alarm settings'}</button>}
  </section>;
}
