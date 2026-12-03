'use client';

import { ArrowUpRight, MapPin, Sunrise } from 'lucide-react';
import { usePrayerClock } from '../../hooks/usePrayerTimes';
import { PRAYER_NAME_LABELS } from '../../constants/prayerNames';
import type { PrayerTimesResponse } from '../../types/prayer.types';
import { prayerOverview } from '../../utils/prayerOverview';

export default function PrayerHorizon({ days, todaySchedule, language, locationLabel, locationStatus, onConfigure }: {
  days: PrayerTimesResponse[];
  todaySchedule?: PrayerTimesResponse | null;
  language: 'bn' | 'en';
  locationLabel?: string;
  locationStatus?: string;
  onConfigure: () => void;
}) {
  const now = usePrayerClock();
  const bn = language === 'bn';
  const locale = bn ? 'bn-BD' : 'en-GB';
  const timezone = todaySchedule?.timezone;
  const { current, next } = prayerOverview(days, timezone, now);
  const start = next ? new Date(next.timestamp) : null;
  const remaining = start ? Math.ceil((+start - +now) / 60_000) : 0;
  const hours = Math.floor(remaining / 60);
  const minutes = remaining % 60;
  const time = start ? new Intl.DateTimeFormat(locale, { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(start) : '';
  const date = start ? new Intl.DateTimeFormat(locale, { timeZone: timezone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(start) : '';

  return <section className="sahn-horizon" aria-labelledby="sahn-next-heading">
    <span className="sahn-horizon-doodle" aria-hidden="true" />
    <div className="sahn-horizon-content">
      <p className="sahn-horizon-chip"><Sunrise size={16} aria-hidden="true" />{bn ? 'পরের ওয়াক্ত' : 'Next prayer'}</p>
      {next && start ? <>
        <h2 id="sahn-next-heading">{PRAYER_NAME_LABELS[next.name][language]}</h2>
        <time className="sahn-horizon-time" dateTime={next.timestamp}>{time}</time>
        <p className="sahn-horizon-date">{date} <span aria-hidden="true">·</span> <span dir="ltr">{timezone}</span></p>
        <p className="sahn-horizon-count">{hours > 0 ? `${hours.toLocaleString(locale)} ${bn ? 'ঘণ্টা ' : 'h '}` : ''}{minutes.toLocaleString(locale)} {bn ? 'মিনিট পর' : 'min away'}</p>
      </> : <>
        <h2 id="sahn-next-heading">{locationStatus === 'loading' ? (bn ? 'লোকেশন খোঁজা হচ্ছে' : 'Finding your location') : (bn ? 'ওয়াক্তের সময় পাওয়া যায়নি' : 'Prayer time unavailable')}</h2>
        <p className="sahn-horizon-date">{bn ? 'নির্ভরযোগ্য সময় দেখতে লোকেশন, সময় অঞ্চল ও গণনা পদ্ধতি যাচাই করুন।' : 'Check the saved location, time zone, and calculation method for reliable times.'}</p>
        <button type="button" className="sahn-button sahn-button-primary" onClick={onConfigure}>{bn ? 'লোকেশন ও হিসাব' : 'Location & calculation'}<ArrowUpRight size={17} aria-hidden="true" /></button>
      </>}
      {current && <p className="sahn-horizon-current">{bn ? 'চলতি ওয়াক্ত:' : 'Current window:'} <strong>{PRAYER_NAME_LABELS[current.prayer][language]}</strong></p>}
      {locationLabel && <p className="sahn-horizon-place"><MapPin size={15} aria-hidden="true" />{locationLabel}</p>}
      {locationStatus === 'denied' && locationLabel && <p className="sahn-horizon-date">{bn ? 'লোকেশনের অনুমতি নেই; সংরক্ষিত লোকেশন ব্যবহার করা হচ্ছে।' : 'Location permission denied; using the saved location.'}</p>}
    </div>
  </section>;
}
