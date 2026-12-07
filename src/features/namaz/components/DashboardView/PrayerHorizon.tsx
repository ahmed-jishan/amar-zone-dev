'use client';

import { ArrowUpRight, CalendarDays, ChevronRight, Clock3, MapPin, Sunrise } from 'lucide-react';
import { useState } from 'react';
import { usePrayerClock } from '../../hooks/usePrayerTimes';
import type { PrayerLocationSync } from '../../hooks/useLocationSync';
import { PRAYER_NAME_LABELS } from '../../constants/prayerNames';
import type { PrayerTimesResponse } from '../../types/prayer.types';
import { prayerOverview } from '../../utils/prayerOverview';
import { formatPrayerTime12h } from '../../utils/prayerSchedule';
import PrayerLocationDetails, { PrayerMapCredit } from '../PrayerLocationDetails';

export default function PrayerHorizon({ days, todaySchedule, language, locationSync, onConfigure }: {
  days: PrayerTimesResponse[];
  todaySchedule?: PrayerTimesResponse | null;
  language: 'bn' | 'en';
  locationSync: PrayerLocationSync;
  onConfigure: () => void;
}) {
  const now = usePrayerClock();
  const [showLocation, setShowLocation] = useState(false);
  const bn = language === 'bn';
  const locale = bn ? 'bn-BD' : 'en-GB';
  const timezone = todaySchedule?.timezone;
  const { current, next } = prayerOverview(days, timezone, now);
  const start = next ? new Date(next.timestamp) : null;
  const remaining = start ? Math.ceil((+start - +now) / 60_000) : 0;
  const hours = Math.floor(remaining / 60);
  const minutes = remaining % 60;
  const [time, period] = next ? formatPrayerTime12h(next.time, { banglaDigits: bn }).split(' ') : [];
  const date = start ? new Intl.DateTimeFormat(locale, { timeZone: timezone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(start) : '';
  const { location, label, status, coordinates, accuracyLabel, addressPrecision, addressFromMap, lookingUpAddress } = locationSync;
  const source = location.source === 'device'
    ? (status === 'ready' ? 'GPS' : (bn ? 'সংরক্ষিত GPS' : 'Saved GPS'))
    : (bn ? 'ম্যানুয়াল' : 'Manual');
  const place = label && label !== coordinates ? label : (location.source === 'device'
    ? (bn ? 'GPS অবস্থান' : 'GPS position') : (bn ? 'সংরক্ষিত অবস্থান' : 'Saved location'));
  const until = `${hours > 0 ? `${hours.toLocaleString(locale)} ${bn ? 'ঘণ্টা ' : 'h '}` : ''}${minutes.toLocaleString(locale)} ${bn ? 'মিনিট' : 'min'}`;

  return <section className="sahn-horizon" aria-labelledby="sahn-next-heading">
    <span className="sahn-horizon-doodle" aria-hidden="true" />
    <div className="sahn-horizon-content">
      <div className="sahn-horizon-moment">
        <div className="sahn-horizon-primary">
          <p className="sahn-horizon-chip"><Sunrise size={16} aria-hidden="true" />{bn ? 'পরের ওয়াক্ত' : 'Next prayer'}</p>
          {next && start ? <>
            <h2 id="sahn-next-heading">{PRAYER_NAME_LABELS[next.name][language]}</h2>
            <time className="sahn-horizon-time" dateTime={next.timestamp}>{time} <span>{period}</span></time>
          </> : <>
            <h2 id="sahn-next-heading">{status === 'loading' ? (bn ? 'লোকেশন খোঁজা হচ্ছে' : 'Finding your location') : (bn ? 'ওয়াক্তের সময় পাওয়া যায়নি' : 'Prayer time unavailable')}</h2>
            <p className="sahn-horizon-date">{bn ? 'নির্ভরযোগ্য সময় দেখতে লোকেশন, সময় অঞ্চল ও গণনা পদ্ধতি যাচাই করুন।' : 'Check the saved location, time zone, and calculation method for reliable times.'}</p>
            <button type="button" className="sahn-button sahn-button-primary" onClick={onConfigure}>{bn ? 'লোকেশন ও হিসাব' : 'Location & calculation'}<ArrowUpRight size={17} aria-hidden="true" /></button>
          </>}
        </div>
        {next && <div className="sahn-horizon-count">
          <Clock3 size={17} aria-hidden="true" />
          <span>{bn ? 'শুরু হতে বাকি' : 'Starts in'}</span>
          <strong>{until}</strong>
        </div>}
      </div>
      {date && <p className="sahn-horizon-date sahn-horizon-schedule"><CalendarDays size={15} aria-hidden="true" /><span>{date}</span>{timezone && <bdi dir="ltr">{timezone}</bdi>}</p>}
      {(current || label) && <div className="sahn-horizon-context">
        {current && <p className="sahn-horizon-current"><span>{bn ? 'চলতি ওয়াক্ত' : 'Current window'}</span><strong>{PRAYER_NAME_LABELS[current.prayer][language]}</strong></p>}
        {label && <div className="sahn-horizon-location">
          <span className="sahn-horizon-pin"><MapPin size={18} aria-hidden="true" /></span>
          <div className="sahn-horizon-place">
            <p className="sahn-horizon-place-label">{bn ? 'নামাজের লোকেশন' : 'Prayer location'} <span>{source}</span></p>
            <p className="sahn-horizon-place-name"><bdi>{place}</bdi></p>
            {((addressPrecision && addressPrecision !== 'address') || accuracyLabel || lookingUpAddress || locationSync.canLookupOnline) && <p className="sahn-horizon-place-info">
              {addressPrecision === 'area' && <span>{bn ? 'আনুমানিক এলাকা' : 'Approximate area'}</span>}
              {addressPrecision === 'nearby' && <span>{bn ? 'কাছের পরিচিত জায়গা' : 'Nearby mapped place'}</span>}
              {accuracyLabel && <span>{accuracyLabel}</span>}
              {lookingUpAddress && <span role="status">{bn ? 'ঠিকানা খোঁজা হচ্ছে…' : 'Finding the address…'}</span>}
              {locationSync.canLookupOnline && <span>{bn ? 'বিবরণে এলাকার নাম খুঁজুন' : 'Find a place name in details'}</span>}
            </p>}
            {addressFromMap && <PrayerMapCredit />}
          </div>
          <button type="button" className="sahn-button sahn-icon-button sahn-horizon-location-action" aria-haspopup="dialog"
            aria-label={bn ? 'লোকেশনের বিবরণ' : 'Location details'} onClick={() => setShowLocation(true)}><ChevronRight size={18} aria-hidden="true" /></button>
        </div>}
      </div>}
    </div>
    {showLocation && <PrayerLocationDetails sync={locationSync} language={language} onDismiss={() => setShowLocation(false)} onConfigure={onConfigure} />}
  </section>;
}
