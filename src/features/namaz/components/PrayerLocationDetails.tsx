'use client';

import { Globe, MapPin, RefreshCw, Settings2 } from 'lucide-react';
import type { PrayerLocationSync } from '../hooks/useLocationSync';
import PrayerDialog from './PrayerDialog';

export function PrayerMapCredit() {
  return <a className="sahn-map-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>;
}

export default function PrayerLocationDetails({ sync, language, onDismiss, onConfigure }: {
  sync: PrayerLocationSync;
  language: 'bn' | 'en';
  onDismiss: () => void;
  onConfigure?: () => void;
}) {
  const bn = language === 'bn';
  const name = sync.label && sync.label !== sync.coordinates ? sync.label : '';
  return <PrayerDialog title={bn ? 'লোকেশনের বিবরণ' : 'Location details'} onDismiss={onDismiss}
    footer={sync.enabled || onConfigure ? <>
      {sync.enabled && <button type="button" className="prayer-button" onClick={sync.refresh} disabled={sync.status === 'loading' || sync.lookingUpAddress}>
        <RefreshCw size={16} aria-hidden="true" />{bn ? 'GPS আপডেট করুন' : 'Refresh GPS'}
      </button>}
      {onConfigure && <button type="button" className="prayer-button" onClick={() => { onDismiss(); onConfigure(); }}>
        <Settings2 size={16} aria-hidden="true" />{bn ? 'নামাজের সেটিংস' : 'Prayer settings'}
      </button>}
    </> : undefined}>
    <div className="prayer-stack">
      <div className="prayer-inset sahn-location-dialog-fix">
        <p className="sahn-location-dialog-name"><MapPin size={17} aria-hidden="true" /><bdi>{name || (sync.location.source === 'device'
          ? (bn ? 'GPS অবস্থান' : 'GPS position')
          : (bn ? 'সংরক্ষিত অবস্থান' : 'Saved location'))}</bdi></p>
        {sync.coordinates && <p className="prayer-muted"><bdi dir="ltr">{sync.coordinates}</bdi></p>}
        {sync.accuracyLabel && <p className="prayer-muted">{sync.accuracyLabel}</p>}
        {sync.location.timezone && <p className="prayer-muted"><bdi dir="ltr">{sync.location.timezone}</bdi></p>}
        {sync.addressFromMap && <PrayerMapCredit />}
      </div>
      {(sync.addressNote || sync.status === 'loading' || sync.status === 'denied' || sync.status === 'error') && <p className="prayer-feedback" role="status">
        {sync.status === 'loading' ? (bn ? 'GPS অবস্থান নেওয়া হচ্ছে…' : 'Getting a fresh GPS position…')
          : sync.status === 'denied' ? (bn ? 'লোকেশনের অনুমতি নেই। সংরক্ষিত অবস্থান দেখানো হচ্ছে।' : 'Location permission denied. Showing your saved position.')
          : sync.status === 'error' ? (bn ? 'নতুন GPS অবস্থান পাওয়া যায়নি।' : 'A fresh GPS position could not be obtained.')
          : sync.addressNote}
      </p>}
      {sync.location.source === 'device' && (sync.location.accuracy === undefined || sync.location.accuracy > 100) && <p className="prayer-muted">
        {bn ? 'রাস্তা বা বাড়ির কাছাকাছি ঠিকানার জন্য ডিভাইসে Precise location-এর অনুমতি দিয়ে GPS আপডেট করুন।' : 'For a closer street or building match, allow precise location on your device and refresh GPS.'}
      </p>}
      {sync.canLookupOnline && <div className="prayer-inset sahn-location-lookup">
        <p className="prayer-muted">{bn
          ? 'অনলাইনে খোঁজার বাটনে চাপলে GPS স্থানাঙ্ক Photon-এ পাঠানো হবে। আনুমানিক GPS-এর স্থানাঙ্ক কম নির্ভুল করে পাঠানো হয়। OpenStreetMap থেকে পাওয়া নাম ব্যাকআপে রাখা হয় না।'
          : 'Look up online sends this GPS position to Photon for an OpenStreetMap match. Approximate GPS positions are rounded. The place name is not backed up.'}</p>
        <button type="button" className="prayer-button prayer-primary" onClick={() => void sync.lookupOnline()}>
          <Globe size={16} aria-hidden="true" />{bn ? 'অনলাইনে ঠিকানা খুঁজুন' : 'Look up online'}
        </button>
      </div>}
    </div>
  </PrayerDialog>;
}
