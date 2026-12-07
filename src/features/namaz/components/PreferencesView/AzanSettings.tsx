'use client';

import { useState } from 'react';
import { Volume2 } from 'lucide-react';
import { requestAppNotificationPermission } from '@/lib/native/notifications';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { usePrefsStore } from '../../store/prefsStore';
import { PreferenceSwitch } from './PreferenceControls';

export default function AzanSettings() {
  const enabled = usePrefsStore(s => s.azanEnabled);
  const setAzanEnabled = usePrefsStore(s => s.setAzanEnabled);
  const bn = useSettingsStore(s => s.language === 'bn');
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<'permission' | 'error' | null>(null);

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

  const message = pending ? (bn ? 'নোটিফিকেশনের অনুমতি যাচাই হচ্ছে...' : 'Checking notification permission...')
    : feedback === 'permission' ? (bn ? 'নোটিফিকেশনের অনুমতি দিয়ে আবার আজান চালু করুন।' : 'Allow notifications in device or browser settings, then enable Azan again.')
    : feedback === 'error' ? (bn ? 'আজানের সেটিংস বদলানো যায়নি। আবার চেষ্টা করুন।' : 'Could not update Azan. Try again.')
    : '';

  return <div className="nprefs-switch-group">
    <PreferenceSwitch icon={Volume2} label={bn ? 'আজান' : 'Azan'} checked={enabled} pending={pending} onChange={toggle}
      description={enabled
        ? (bn ? 'আজান চাওয়া হয়েছে। ডেলিভারির অবস্থা নিচে দেখুন।' : 'Requested. Check delivery status below.')
        : (bn ? 'নির্ধারিত আজানের সময় অ্যালার্ট চালু করুন।' : 'Request an alert at your configured Azan time.')} />
    <p className="prayer-feedback nprefs-feedback" role="status" data-tone={!pending && message ? 'warning' : undefined}>{message}</p>
  </div>;
}
