'use client';

import { useEffect, useRef, useState } from 'react';
import { usePrefsStore } from '../store/prefsStore';
import type { PrayerLocation } from '../types/prayer.types';
import { betterPrayerAddress, formatPrayerCoordinates, formatPrayerLocation, getCurrentPrayerLocation, LocationPermissionError, prayerAddressLookupAvailable, reverseGeocodeLocation, reverseOnlinePrayerAddress, type DevicePrayerAddress } from '@/lib/native/location';
import { hasPrayerLocation } from '../utils/prayerTimesApi';

export function formatLocation(location: PrayerLocation) {
  return hasPrayerLocation(location) ? formatPrayerLocation(location) : '';
}

export async function refreshPrayerLocation(active: () => boolean, getFix = getCurrentPrayerLocation) {
  const allowed = () => active() && usePrefsStore.getState().autoDetectLocation;
  if (!allowed()) return false as const;
  const previousLocation = usePrefsStore.getState().location;
  const fix = await getFix();
  if (!allowed() || usePrefsStore.getState().location !== previousLocation) return false as const;
  const location: PrayerLocation = {
    latitude: fix.latitude, longitude: fix.longitude, accuracy: fix.accuracy, updatedAt: fix.updatedAt,
    source: 'device', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
  if (!hasPrayerLocation(location)) throw new Error('Invalid device coordinates.');
  usePrefsStore.getState().setLocation(location);
  return location;
}

type GpsState = { status: 'ready'; fix: PrayerLocation } | { status: 'idle' | 'loading' | 'denied' | 'error' };
type AddressResult = { fix: PrayerLocation; language: 'bn' | 'en'; source: 'device' | 'online'; address: DevicePrayerAddress | null; pending?: boolean; onlineCheck?: 'matched' | 'unchanged' | 'missing' };

export function useLocationSync(language: 'bn' | 'en') {
  const location = usePrefsStore(s => s.location);
  const enabled = usePrefsStore(s => s.autoDetectLocation);
  const [gps, setGps] = useState<GpsState>({ status: 'idle' });
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<AddressResult | null>(null);
  const online = useRef<AbortController | null>(null);
  useEffect(() => {
    setResult(null);
    if (!enabled) { setGps({ status: 'idle' }); return; }
    let cancelled = false;
    setGps({ status: 'loading' });
    const current = () => !cancelled && usePrefsStore.getState().autoDetectLocation;
    const timer = window.setTimeout(() => {
      void refreshPrayerLocation(() => !cancelled).then(fix => {
        if (current()) setGps(fix ? { status: 'ready', fix } : { status: 'idle' });
      }).catch(error => {
        if (current()) setGps({ status: error instanceof LocationPermissionError ? 'denied' : 'error' });
      });
    }, 150);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [enabled, attempt]);

  const fix = enabled && gps.status === 'ready' && gps.fix === location ? gps.fix : undefined;
  const canLookup = Boolean(fix && prayerAddressLookupAvailable());
  useEffect(() => {
    if (!fix) return;
    let cancelled = false;
    const finish = (address: DevicePrayerAddress | null) => {
      const current = usePrefsStore.getState();
      if (!cancelled && current.autoDetectLocation && current.location === fix) setResult({ fix, language, address, source: 'device' });
    };
    // Look up only a fresh, accepted fix. Address details stay out of the settings store and backups.
    if (canLookup) void reverseGeocodeLocation(fix, language).then(finish).catch(() => finish(null));
    return () => {
      cancelled = true;
      online.current?.abort();
      online.current = null;
    };
  }, [fix, canLookup, language]);

  const resolved = result?.fix === fix && result?.language === language ? result : null;
  const address = resolved?.address;
  const bn = language === 'bn';
  const configured = hasPrayerLocation(location);
  const device = location.source === 'device' && configured;
  const accuracy = device && typeof location.accuracy === 'number' && Number.isFinite(location.accuracy) && location.accuracy > 0
    ? Math.ceil(location.accuracy).toLocaleString(bn ? 'bn-BD' : 'en-GB') : '';
  const lookingUpAddress = Boolean(fix && ((canLookup && !resolved) || resolved?.pending));
  const canLookupOnline = Boolean(fix && !lookingUpAddress && address?.precision !== 'address'
    && resolved?.onlineCheck !== 'matched' && resolved?.onlineCheck !== 'unchanged');
  async function lookupOnline() {
    const current = usePrefsStore.getState();
    if (!fix || !canLookupOnline || online.current || !current.autoDetectLocation || current.location !== fix) return;
    const controller = new AbortController();
    online.current = controller;
    const previous = resolved?.address ?? null;
    const request = { fix, language, source: resolved?.source ?? 'online' as const };
    setResult({ ...request, address: previous, pending: true });
    const timer = window.setTimeout(() => controller.abort(), 8000);
    let found: DevicePrayerAddress | null = null;
    try {
      found = await reverseOnlinePrayerAddress(fix, language, controller.signal);
    } catch {
      // A map-service error never affects prayer calculations or the accepted GPS fix.
    } finally {
      window.clearTimeout(timer);
      const active = usePrefsStore.getState();
      if (online.current === controller) {
        online.current = null;
        if (active.autoDetectLocation && active.location === fix) {
          const improved = betterPrayerAddress(found, previous);
          setResult({ ...request, source: improved ? 'online' : request.source, address: improved ? found : previous,
            onlineCheck: improved ? 'matched' : found ? 'unchanged' : 'missing' });
        }
      }
    }
  }

  let addressNote = '';
  if (fix) {
    if (lookingUpAddress) addressNote = bn ? 'কাছাকাছি ঠিকানা খোঁজা হচ্ছে…' : 'Looking up the nearby address…';
    else if (!canLookup && !resolved) addressNote = bn ? 'এই ডিভাইস থেকে ঠিকানা পাওয়া যায়নি। অনলাইনে এলাকার নাম খুঁজতে পারেন।' : 'This device did not provide an address. You can look up the place name online.';
    else if (resolved?.onlineCheck === 'missing' && !address) addressNote = bn ? 'অনলাইনে ঠিকানা পাওয়া যায়নি। GPS স্থানাঙ্ক ব্যবহার হচ্ছে।' : 'The online lookup found no address. GPS coordinates are in use.';
    else if (!address) addressNote = bn ? 'ঠিকানা পাওয়া যায়নি। GPS স্থানাঙ্ক ব্যবহার হচ্ছে।' : 'No address found. GPS coordinates are in use.';
    else if (resolved?.onlineCheck === 'unchanged' || resolved?.onlineCheck === 'missing') addressNote = bn
      ? 'অনলাইনে আরও নির্দিষ্ট ঠিকানা পাওয়া যায়নি। কাছের পরিচিত জায়গা দেখানো হচ্ছে।'
      : 'No more detailed match was found online. Showing the nearest known place.';
    else addressNote = address.precision === 'address'
      ? (bn ? 'মানচিত্রে পাওয়া কাছাকাছি ঠিকানা' : 'Nearest mapped address')
      : address.precision === 'nearby' ? (bn ? 'কাছের পরিচিত জায়গা, সুনির্দিষ্ট ঠিকানা নয়' : 'Nearby mapped place, not an exact address')
        : (bn ? 'GPS থেকে পাওয়া আনুমানিক এলাকা' : 'Approximate area from GPS');
  }

  return {
    location,
    label: address?.label ?? formatLocation(location),
    coordinates: configured ? formatPrayerCoordinates(location) : '',
    addressPrecision: address?.precision,
    addressFromMap: Boolean(address && resolved?.source === 'online'),
    accuracyLabel: accuracy ? (bn ? `GPS নির্ভুলতা: ±${accuracy} মিটার` : `GPS accuracy: ±${accuracy} m`) : '',
    addressNote,
    lookingUpAddress,
    canLookupOnline,
    lookupOnline,
    enabled,
    status: !enabled || (gps.status === 'ready' && !fix) ? 'idle' as const : gps.status,
    refresh: () => { setGps({ status: 'loading' }); setAttempt(previous => previous + 1); },
  };
}

export type PrayerLocationSync = ReturnType<typeof useLocationSync>;
