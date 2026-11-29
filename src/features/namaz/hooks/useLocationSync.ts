'use client';

import { useEffect, useState } from 'react';
import { usePrefsStore } from '../store/prefsStore';
import type { PrayerLocation } from '../types/prayer.types';
import { formatPrayerLocation, getCurrentPrayerLocation, LocationPermissionError } from '@/lib/native/location';
import { hasPrayerLocation } from '../utils/prayerTimesApi';

export function formatLocation(location: PrayerLocation) {
  return hasPrayerLocation(location) ? formatPrayerLocation(location) : '';
}

export async function refreshPrayerLocation(active: () => boolean, getFix = getCurrentPrayerLocation) {
  const allowed = () => active() && usePrefsStore.getState().autoDetectLocation;
  if (!allowed()) return false;
  const fix = await getFix();
  if (!allowed()) return false;
  usePrefsStore.getState().setLocation({ ...fix, source: 'device', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  return true;
}

export function useLocationSync() {
  const location = usePrefsStore(s => s.location);
  const enabled = usePrefsStore(s => s.autoDetectLocation);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle');
  useEffect(() => {
    if (!enabled) { setStatus('idle'); return; }
    let cancelled = false;
    setStatus('loading');
    const current = () => !cancelled && usePrefsStore.getState().autoDetectLocation;
    const timer = window.setTimeout(() => {
      void refreshPrayerLocation(() => !cancelled).then(saved => { if (saved && current()) setStatus('ready'); })
        .catch(error => { if (current()) setStatus(error instanceof LocationPermissionError ? 'denied' : 'error'); });
    }, 150);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [enabled]);
  return { location, label: formatLocation(location), status };
}
