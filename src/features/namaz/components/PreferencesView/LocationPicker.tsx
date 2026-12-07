'use client';

import { useId, useState, type FormEvent } from 'react';
import { LocateFixed, MapPin, PencilLine, RefreshCw, Satellite } from 'lucide-react';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { usePrefsStore } from '../../store/prefsStore';
import type { PrayerLocation } from '../../types/prayer.types';
import { hasPrayerLocation, validCoordinates, validTimezone } from '../../utils/prayerTimesApi';
import type { PrayerLocationSync } from '../../hooks/useLocationSync';
import PrayerDialog from '../PrayerDialog';
import PrayerLocationDetails, { PrayerMapCredit } from '../PrayerLocationDetails';
import { PreferenceHeading, PreferenceSwitch } from './PreferenceControls';

type LocationDraft = { latitude: string; longitude: string; timezone: string };

function draftFrom(location: PrayerLocation): LocationDraft {
  return hasPrayerLocation(location)
    ? { latitude: String(location.latitude), longitude: String(location.longitude), timezone: location.timezone ?? '' }
    : { latitude: '', longitude: '', timezone: '' };
}

function readCoordinate(value: string) {
  const normalized = value.trim().replace(/\u2212/g, '-').replace(/[\u09e6-\u09ef]/g, digit => String(digit.charCodeAt(0) - 0x09e6));
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(normalized) ? Number(normalized) : NaN;
}

function validateDraft(value: LocationDraft) {
  const latitude = readCoordinate(value.latitude);
  const longitude = readCoordinate(value.longitude);
  const timezone = value.timezone.trim();
  return { latitude, longitude, timezone, invalid: {
    latitude: !validCoordinates(latitude, 0),
    longitude: !validCoordinates(0, longitude),
    timezone: /^[+-]/.test(timezone) || !validTimezone(timezone),
  } };
}

export default function LocationPicker({ locationSync }: { locationSync: PrayerLocationSync }) {
  const { location, status, label, coordinates, accuracyLabel, addressNote, lookingUpAddress, refresh } = locationSync;
  const auto = usePrefsStore(s => s.autoDetectLocation);
  const setAuto = usePrefsStore(s => s.setAutoDetectLocation);
  const bn = useSettingsStore(s => s.language === 'bn');
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [showLocation, setShowLocation] = useState(false);
  const [draft, setDraft] = useState<LocationDraft | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [saved, setSaved] = useState<PrayerLocation | null>(null);
  const formId = `${id}-form`;

  const configured = hasPrayerLocation(location);
  const hasTimezone = configured && validTimezone(location.timezone);
  // Follow late GPS fixes until editing starts, then keep the coordinates and their zone together.
  const fields = draft ?? draftFrom(location);
  const invalid = submitted ? validateDraft(fields).invalid : undefined;

  function closeEditor() {
    setEditing(false);
    setDraft(null);
    setSubmitted(false);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { latitude, longitude, timezone, invalid } = validateDraft(draft ?? draftFrom(usePrefsStore.getState().location));
    const firstInvalid = (Object.keys(invalid) as (keyof LocationDraft)[]).find(key => invalid[key]);
    if (firstInvalid) {
      setSubmitted(true);
      const field = event.currentTarget.elements.namedItem(firstInvalid);
      if (field instanceof HTMLInputElement) field.focus();
      return;
    }

    const manual = { latitude, longitude, timezone, source: 'manual', updatedAt: Date.now() } satisfies PrayerLocation;
    usePrefsStore.setState({ autoDetectLocation: false, location: manual });
    setSaved(manual);
    closeEditor();
  }

  let message = !auto && location === saved ? (bn ? 'ম্যানুয়াল লোকেশন সেভ হয়েছে। জিপিএস বন্ধ।' : 'Manual location saved. GPS is off.') : '';
  let warning = false;
  if (auto && status === 'loading') {
    message = bn ? 'ডিভাইসের লোকেশন খোঁজা হচ্ছে...' : 'Finding your device location...';
  } else if (auto && (status === 'denied' || status === 'error')) {
    warning = true;
    const failure = status === 'denied'
      ? (bn ? 'লোকেশনের অনুমতি নেই।' : 'Location permission denied.')
      : (bn ? 'ডিভাইসের লোকেশন পাওয়া যায়নি।' : 'Could not find your device location.');
    message = `${failure} ${hasTimezone
      ? (bn ? 'সংরক্ষিত লোকেশন ব্যবহার করা হচ্ছে।' : 'Still using your saved location.')
      : (bn ? 'ম্যানুয়াল লোকেশন দিন অথবা ডিভাইসের সেটিংস দেখুন।' : 'Set a manual location or check device settings.')}`;
  } else if (configured && !hasTimezone) {
    warning = true;
    message = bn ? 'নামাজের সময় পেতে এই লোকেশনের সময় অঞ্চল দিন।' : 'Set the time zone for this location to calculate prayer times.';
  } else if (auto && status === 'ready' && location.source === 'device') {
    message = bn ? 'ডিভাইসের লোকেশন আপডেট হয়েছে।' : 'Device location updated.';
  }

  const inputs = [
    { key: 'latitude', label: bn ? 'অক্ষাংশ' : 'Latitude', placeholder: '23.8103',
      hint: bn ? '-৯০ থেকে ৯০ পর্যন্ত দশমিক মান দিন।' : 'Decimal degrees, from -90 to 90.' },
    { key: 'longitude', label: bn ? 'দ্রাঘিমাংশ' : 'Longitude', placeholder: '90.4125',
      hint: bn ? '-১৮০ থেকে ১৮০ পর্যন্ত দশমিক মান দিন।' : 'Decimal degrees, from -180 to 180.' },
    { key: 'timezone', label: bn ? 'এই স্থানাঙ্কের সময় অঞ্চল' : 'Time zone at these coordinates', placeholder: 'Asia/Dhaka',
      hint: bn ? 'IANA নাম দিন, যেমন Asia/Dhaka বা Europe/London।' : 'Use an IANA time zone, such as Asia/Dhaka or Europe/London.' },
  ] as const;

  return <section className="nprefs-card nprefs-location prayer-glass" aria-labelledby={id}>
    <PreferenceHeading id={id} icon={MapPin} title={bn ? 'নামাজের লোকেশন' : 'Prayer location'}
      description={bn ? 'সংরক্ষিত লোকেশন ও সময় অঞ্চল নামাজের সময় নির্ধারণ করে।' : 'Prayer times follow the saved coordinates and their time zone.'} />
    <div className="nprefs-location-summary prayer-inset">
      <dl>
        <div>
          <dt>{bn ? 'ব্যবহৃত লোকেশন' : 'Location in use'}</dt>
          <dd className="nprefs-location-value"><bdi>{label || (bn ? 'লোকেশন সেট করা নেই' : 'No location set')}</bdi></dd>
          {configured && <dd className="prayer-tag">{location.source === 'device'
            ? (status === 'ready' ? 'GPS' : (bn ? 'সংরক্ষিত জিপিএস' : 'Saved GPS'))
            : (bn ? 'ম্যানুয়াল' : 'Manual')}</dd>}
          {coordinates && coordinates !== label && <dd className="nprefs-location-note"><bdi dir="ltr">{coordinates}</bdi></dd>}
          {accuracyLabel && <dd className="nprefs-location-note">{accuracyLabel}</dd>}
          {addressNote && <dd className="nprefs-location-note" role="status">{addressNote}</dd>}
          {locationSync.addressFromMap && <dd><PrayerMapCredit /></dd>}
        </div>
        <div>
          <dt>{bn ? 'সময় অঞ্চল' : 'Time zone'}</dt>
          <dd>{hasTimezone ? <bdi>{location.timezone}</bdi> : (bn ? 'সেট করা নেই' : 'Not set')}</dd>
        </div>
      </dl>
      <span className="nprefs-location-mark" aria-hidden="true"><LocateFixed size={30} strokeWidth={1.5} /></span>
    </div>

    <PreferenceSwitch icon={Satellite} label={bn ? 'ডিভাইসের লোকেশন ব্যবহার করুন' : 'Use device location'} checked={auto}
      description={bn ? 'নামাজ খুললে জিপিএস ও ডিভাইসের সময় অঞ্চল ব্যবহার করে।' : 'Uses GPS and the device time zone when Namaz opens.'}
      onChange={next => { setSaved(null); setAuto(next); }} />
    <p className="prayer-feedback nprefs-feedback" role="status" data-tone={warning ? 'warning' : undefined}>{message}</p>

    <div className="nprefs-location-action">
      {configured && <button type="button" className="prayer-button" aria-haspopup="dialog" onClick={() => setShowLocation(true)}>
        <MapPin size={17} aria-hidden="true" />{bn ? 'লোকেশনের বিবরণ' : 'Location details'}
      </button>}
      {auto && <button type="button" className="prayer-button" disabled={status === 'loading' || lookingUpAddress} onClick={refresh}>
        <RefreshCw size={17} aria-hidden="true" />{bn ? 'GPS আপডেট করুন' : 'Refresh GPS'}
      </button>}
      <button type="button" className="prayer-button prayer-primary" aria-haspopup="dialog" onClick={() => { setSaved(null); setEditing(true); }}>
        <PencilLine size={17} aria-hidden="true" />{bn ? 'ম্যানুয়াল লোকেশন দিন' : 'Set manual location'}
      </button>
    </div>

    {showLocation && <PrayerLocationDetails sync={locationSync} language={bn ? 'bn' : 'en'} onDismiss={() => setShowLocation(false)} />}
    {editing && <PrayerDialog title={bn ? 'ম্যানুয়াল নামাজের লোকেশন' : 'Manual prayer location'}
      description={bn ? 'সেভ করলে বর্তমান লোকেশন বদলাবে এবং জিপিএস বন্ধ হবে।' : 'Saving replaces your current prayer location and turns off GPS.'}
      onDismiss={closeEditor} initialFocus="[name='latitude']" footer={<>
        <button type="button" className="prayer-button" onClick={closeEditor}>{bn ? 'বাতিল' : 'Cancel'}</button>
        <button type="submit" form={formId} className="prayer-button prayer-primary">{bn ? 'ম্যানুয়াল লোকেশন সেভ করুন' : 'Save manual location'}</button>
      </>}>
      <form id={formId} className="nprefs-location-form" noValidate onSubmit={save}>
        <p className="prayer-feedback nprefs-feedback" role="alert">
          {invalid && Object.values(invalid).some(Boolean) ? (bn ? 'চিহ্নিত ঘরগুলোতে সঠিক তথ্য দিন।' : 'Check the highlighted location fields.') : ''}
        </p>
        {inputs.map(({ key, label, placeholder, hint }) => <div className="nprefs-field" key={key}>
          <label htmlFor={`${id}-${key}`}>{label}</label>
          <input id={`${id}-${key}`} name={key} className="prayer-field" required placeholder={placeholder}
            inputMode={key === 'timezone' ? 'text' : 'decimal'} autoComplete="off" autoCapitalize="none" spellCheck={false}
            value={fields[key]} aria-invalid={invalid?.[key] || undefined} aria-describedby={`${id}-${key}-hint`}
            onChange={event => {
              const value = event.target.value;
              setDraft(previous => ({ ...(previous ?? fields), [key]: value }));
            }} />
          <p id={`${id}-${key}-hint`} className="prayer-muted" data-invalid={invalid?.[key] || undefined}>{hint}</p>
        </div>)}
      </form>
    </PrayerDialog>}
  </section>;
}
