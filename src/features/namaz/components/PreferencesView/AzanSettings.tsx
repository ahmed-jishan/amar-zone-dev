'use client';

import { useState } from 'react';
import { Play, Volume2 } from 'lucide-react';
import { isNativeAzanSupported, testNativeAzan } from '@/lib/native/azan';
import { requestAppNotificationPermission } from '@/lib/native/notifications';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { usePrefsStore } from '../../store/prefsStore';
import { PreferenceSwitch } from './PreferenceControls';

export default function AzanSettings() {
  const enabled = usePrefsStore(s => s.azanEnabled);
  const setAzanEnabled = usePrefsStore(s => s.setAzanEnabled);
  const bn = useSettingsStore(s => s.language === 'bn');
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<'permission' | 'error' | 'testing' | 'muted' | 'test-error' | null>(null);

  async function toggle(next: boolean) {
    setFeedback(null);
    try {
      if (next) {
        setPending(true);
        if (await requestAppNotificationPermission() !== 'granted') {
          setAzanEnabled(false);
          setFeedback('permission');
          return;
        }
      }
      setAzanEnabled(next);
    } catch {
      setFeedback('error');
    } finally {
      setPending(false);
    }
  }

  async function test() {
    setFeedback(null);
    try {
      const { muted } = await testNativeAzan(bn ? 'bn' : 'en');
      setFeedback(muted ? 'muted' : 'testing');
    } catch {
      setFeedback('test-error');
    }
  }

  const message = pending ? (bn ? 'নোটিফিকেশনের অনুমতি যাচাই হচ্ছে...' : 'Checking notification permission...')
    : feedback === 'permission' ? (bn ? 'নোটিফিকেশনের অনুমতি দিয়ে আবার আজান চালু করুন।' : 'Allow notifications in device or browser settings, then enable Azan again.')
    : feedback === 'testing' ? (bn ? 'আজান চলছে। ফোন লক করে নোটিফিকেশন থেকে থামিয়ে বা চালিয়ে দেখুন।' : 'Playing. Lock the phone and try Pause and Play in the notification.')
    : feedback === 'muted' ? (bn ? 'ফোনের অ্যালার্ম ভলিউম শূন্য। ভলিউম বাড়ালে আজান শোনা যাবে।' : 'The alarm volume is at zero. Turn it up to hear the Azan.')
    : feedback === 'test-error' ? (bn ? 'আজান চালানো যায়নি। Android-এ নোটিফিকেশনের অনুমতি ও Prayer Azan চ্যানেল দেখুন।' : 'The Azan could not play. Check notification permission and the Prayer Azan channel in Android.')
    : feedback === 'error' ? (bn ? 'আজানের সেটিংস বদলানো যায়নি। আবার চেষ্টা করুন।' : 'Could not update Azan. Try again.')
    : '';

  return <div className="nprefs-switch-group">
    <PreferenceSwitch icon={Volume2} label={bn ? 'আজান' : 'Azan'} checked={enabled} pending={pending} onChange={toggle}
      description={enabled
        ? (bn ? 'আজান চাওয়া হয়েছে। ডেলিভারির অবস্থা নিচে দেখুন।' : 'Requested. Check delivery status below.')
        : (bn ? 'নির্ধারিত আজানের সময় অ্যালার্ট চালু করুন।' : 'Request an alert at your configured Azan time.')} />
    <p className="prayer-feedback nprefs-feedback" role="status" data-tone={!pending && message && feedback !== 'testing' ? 'warning' : undefined}>{message}</p>
    {enabled && isNativeAzanSupported() && <div className="nprefs-azan-test">
      <p className="prayer-muted">{bn ? 'আজান অ্যালার্ম ভলিউমে বাজে। ফোন সাইলেন্ট, ভাইব্রেট বা Do Not Disturb-এ থাকলে নিজে বাজে না, নোটিফিকেশন থেকে চালানো যায়।' : 'The Azan uses the alarm volume. On silent, vibrate or Do Not Disturb it does not start by itself, but you can play it from the notification.'}</p>
      <button type="button" className="sahn-button" onClick={test}><Play size={16} aria-hidden="true" />{bn ? 'আজান বাজিয়ে দেখুন' : 'Test the Azan'}</button>
    </div>}
  </div>;
}
