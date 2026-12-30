'use client';

import { useEffect } from 'react';
import { collectPrayerMarks, isNativeAzanSupported } from '@/lib/native/azan';
import { useAzanScheduler } from '../hooks/useAzanScheduler';
import { savePrayerMarks } from '../utils/prayerMarks';

export default function PrayerReminderSync() {
  useAzanScheduler();
  useEffect(() => {
    if (!isNativeAzanSupported()) return;
    let busy = false;
    const collect = () => {
      if (document.hidden || busy) return;
      busy = true;
      // Unsaved answers stay on the device and are tried again on the next return to the app.
      void collectPrayerMarks(savePrayerMarks).catch(() => undefined).finally(() => { busy = false; });
    };
    collect();
    document.addEventListener('visibilitychange', collect);
    window.addEventListener('focus', collect);
    return () => {
      document.removeEventListener('visibilitychange', collect);
      window.removeEventListener('focus', collect);
    };
  }, []);
  return null;
}
