'use client';

import { useId } from 'react';
import { BellRing, Headphones, Settings2 } from 'lucide-react';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { usePrefsStore, type QuranReciter } from '../../store/prefsStore';
import ModePreferences from '../../modes/components/ModePreferences';
import PrayerReminderStatus from '../PrayerReminderStatus';
import PrayerToolHeader from '../PrayerToolHeader';
import AzanSettings from './AzanSettings';
import CalculationMethod from './CalculationMethod';
import LocationPicker from './LocationPicker';
import type { PrayerLocationSync } from '../../hooks/useLocationSync';
import { PreferenceHeading } from './PreferenceControls';
import ReminderSettings from './ReminderSettings';
import './preferences.css';

const RECITERS: Record<QuranReciter, { en: string; bn: string }> = {
  alafasy: { en: 'Mishary Alafasy', bn: 'মিশারি আল-আফাসি' },
  husary: { en: 'Mahmoud Khalil Al-Husary', bn: 'মাহমুদ খলিল আল-হুসারি' },
  sudais: { en: 'Abdul Rahman Al-Sudais', bn: 'আবদুর রহমান আল-সুদাইস' },
};

export default function PreferencesView({ locationSync }: { locationSync: PrayerLocationSync }) {
  const language = useSettingsStore(s => s.language);
  const reciter = usePrefsStore(s => s.quranReciter);
  const setReciter = usePrefsStore(s => s.setQuranReciter);
  const alertsId = useId();
  const playbackId = useId();
  const bn = language === 'bn';

  return <div className="nprefs prayer-stack">
    <PrayerToolHeader icon={Settings2} eyebrow={bn ? 'নামাজের প্রস্তুতি' : 'Prayer setup'}
      title={bn ? 'নামাজের সেটিংস' : 'Prayer settings'}
      description={bn ? 'ওয়াক্তের জন্য লোকেশন ও হিসাবের পদ্ধতি ঠিক করুন, তারপর অ্যালার্ট ও মোড বেছে নিন।' : 'Set the location and method behind your prayer times, then choose your alerts and modes.'} />

    <div className="nprefs-layout">
      <LocationPicker locationSync={locationSync} />
      <CalculationMethod />

      <section className="nprefs-card prayer-glass" aria-labelledby={alertsId}>
        <PreferenceHeading id={alertsId} icon={BellRing} title={bn ? 'নামাজের অ্যালার্ট' : 'Prayer alerts'}
          description={bn ? 'আজান ও আগাম রিমাইন্ডার আলাদাভাবে চালু করুন।' : 'Request Azan and advance reminders independently.'} />
        <div className="nprefs-switch-list">
          <ReminderSettings />
          <AzanSettings />
        </div>
        <div className="nprefs-delivery">
          <PrayerReminderStatus language={language} />
        </div>
      </section>
      <ModePreferences />

      <section className="nprefs-card nprefs-playback prayer-glass" aria-labelledby={playbackId}>
        <PreferenceHeading id={playbackId} icon={Headphones} title={bn ? 'কুরআন তিলাওয়াত' : 'Quran playback'}
          description={bn ? 'এই পছন্দ শুধু কুরআন শোনার জন্য, আজানের জন্য নয়।' : 'This voice is for Quran playback, not Azan.'} />
        <label className="nprefs-field">
          <span>{bn ? 'কুরআনের কারি' : 'Quran reciter'}</span>
          <select className="prayer-field" value={reciter} onChange={event => {
            const value = event.target.value;
            if (Object.hasOwn(RECITERS, value)) setReciter(value as QuranReciter);
          }}>
            {(Object.keys(RECITERS) as QuranReciter[]).map(value => <option key={value} value={value}>{RECITERS[value][language]}</option>)}
          </select>
        </label>
      </section>
    </div>
  </div>;
}
