'use client';

import { useState } from 'react';
import { Bell } from 'lucide-react';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { usePrefsStore } from '../../store/prefsStore';
import { useNotifications } from '../../hooks/useNotifications';
import { PreferenceSwitch } from './PreferenceControls';

const REMINDER_MINUTES = [5, 10, 15, 20, 25, 30];

export default function ReminderSettings() {
  const enabled = usePrefsStore(s => s.remindersEnabled);
  const minutes = usePrefsStore(s => s.reminderMinutesBefore);
  const setReminderPrefs = usePrefsStore(s => s.setReminderPrefs);
  const bn = useSettingsStore(s => s.language === 'bn');
  const { permission, enable, disable } = useNotifications();
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<'permission' | 'error' | null>(null);
  const validMinutes = Number.isInteger(minutes) && minutes >= 0 && minutes <= 60;
  const minuteOptions = validMinutes && !REMINDER_MINUTES.includes(minutes)
    ? [...REMINDER_MINUTES, minutes].sort((a, b) => a - b)
    : REMINDER_MINUTES;

  async function toggle(next: boolean) {
    setFeedback(null);
    try {
      if (!next) disable();
      else {
        setPending(true);
        if (await enable() !== 'granted') setFeedback('permission');
      }
    } catch {
      setFeedback('error');
    } finally {
      setPending(false);
    }
  }

  const message = pending ? (bn ? 'নোটিফিকেশনের অনুমতি যাচাই হচ্ছে...' : 'Checking notification permission...')
    : feedback === 'error' ? (bn ? 'রিমাইন্ডার বদলানো যায়নি। আবার চেষ্টা করুন।' : 'Could not update reminders. Try again.')
    : (feedback === 'permission' || enabled) && permission !== 'granted'
      ? (bn ? 'ডিভাইস বা ব্রাউজার সেটিংসে নোটিফিকেশনের অনুমতি দিন।' : 'Allow notifications in device or browser settings.')
      : '';

  return <div className="nprefs-switch-group">
    <PreferenceSwitch icon={Bell} label={bn ? 'রিমাইন্ডার' : 'Reminders'} checked={enabled} pending={pending} onChange={toggle}
      description={bn ? 'ওয়াক্ত শুরুর আগে নোটিফিকেশন পান।' : 'Request a notification before prayer starts.'} />
    {enabled && <label className="nprefs-field">
      <span>{bn ? 'ওয়াক্তের কত মিনিট আগে' : 'Minutes before prayer'}</span>
      <select className="prayer-field" value={validMinutes ? minutes : ''} onChange={event => {
        const value = Number(event.target.value);
        if (minuteOptions.includes(value)) setReminderPrefs(true, value);
      }}>
        {!validMinutes && <option value="" disabled>{bn ? 'সময় বেছে নিন' : 'Choose a lead time'}</option>}
        {minuteOptions.map(value => <option key={value} value={value}>
          {bn ? `${value.toLocaleString('bn-BD')} মিনিট` : `${value} min`}
        </option>)}
      </select>
    </label>}
    <p className="prayer-feedback nprefs-feedback" role="status" data-tone={!pending && message ? 'warning' : undefined}>{message}</p>
  </div>;
}
