'use client';

import { useState } from 'react';
import { usePrefsStore } from '../../store/prefsStore';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { hasPrayerLocation, validCoordinates, validTimezone } from '../../utils/prayerTimesApi';
import { formatLocation } from '../../hooks/useLocationSync';

export default function LocationPicker() {
  const location = usePrefsStore(s => s.location);
  const auto = usePrefsStore(s => s.autoDetectLocation);
  const bn = useSettingsStore(s => s.language === 'bn');
  const configured = hasPrayerLocation(location);
  const [lat, setLat] = useState(configured ? String(location.latitude) : '');
  const [lon, setLon] = useState(configured ? String(location.longitude) : '');
  const [zone, setZone] = useState(location.timezone || '');
  const [message, setMessage] = useState('');

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const latitude = Number(lat), longitude = Number(lon), timezone = zone.trim();
    if (!lat.trim() || !lon.trim() || !validCoordinates(latitude, longitude) || !validTimezone(timezone)) {
      setMessage(bn ? 'সঠিক স্থানাঙ্ক ও সময় অঞ্চল দিন।' : 'Enter valid coordinates and an IANA time zone.');
      return;
    }
    usePrefsStore.setState({ autoDetectLocation: false, location: { latitude, longitude, timezone, source: 'manual', updatedAt: Date.now() } });
    setMessage(bn ? 'লোকেশন সেভ হয়েছে।' : 'Manual location saved. GPS is off.');
  };

  return <section className="np-group-section p-4 space-y-3">
    <h3 className="np-group-row-label">{bn ? 'নামাজের লোকেশন' : 'Prayer location'}</h3>
    <p className="text-sm nz-muted">{configured ? `${formatLocation(location)} (${location.timezone || (bn ? 'সময় অঞ্চল প্রয়োজন' : 'time zone needed')})` : (bn ? 'লোকেশন সেট করা নেই।' : 'No prayer location set.')}</p>
    <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={auto} onChange={e => { usePrefsStore.getState().setAutoDetectLocation(e.target.checked); setMessage(''); }} />
      {bn ? 'নামাজ খুললে ডিভাইসের লোকেশন ও সময় অঞ্চল ব্যবহার করুন' : 'Use device location and device time zone when Namaz opens'}
    </label>
    <form onSubmit={save} className="grid gap-2 text-sm">
      <label>{bn ? 'অক্ষাংশ' : 'Latitude'}<input className="np-input w-full" inputMode="decimal" value={lat} onChange={e => setLat(e.target.value)} placeholder="-90 … 90" required /></label>
      <label>{bn ? 'দ্রাঘিমাংশ' : 'Longitude'}<input className="np-input w-full" inputMode="decimal" value={lon} onChange={e => setLon(e.target.value)} placeholder="-180 … 180" required /></label>
      <label>{bn ? 'লোকেশনের সময় অঞ্চল' : 'Time zone at these coordinates'}<input className="np-input w-full" value={zone} onChange={e => setZone(e.target.value)} placeholder="Asia/Dhaka" required /></label>
      <button className="np-chip np-chip--active" type="submit">{bn ? 'ম্যানুয়াল লোকেশন সেভ করুন' : 'Save manual location'}</button>
    </form>
    {message && <p className="text-sm" role="status">{message}</p>}
  </section>;
}
