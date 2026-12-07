'use client';

import { useId, useState } from 'react';
import { CloudSun, HeartPulse, Moon, Navigation, Sparkles, Sun } from 'lucide-react';
import { triggerHaptic } from '@/lib/native/haptics';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { PreferenceChoices, PreferenceHeading, PreferenceSwitch } from '../../components/PreferencesView/PreferenceControls';
import { PRAYER_NAME_LABELS } from '../../constants/prayerNames';
import { usePrefsStore, type LifeMode } from '../../store/prefsStore';
import { useModeEngine } from '../hooks/useModeEngine';
import type { PrayerCombination } from '../types';

export default function ModePreferences() {
  const language = useSettingsStore(s => s.language);
  const lifeMode = usePrefsStore(s => s.lifeMode);
  const setLifeMode = usePrefsStore(s => s.setLifeMode);
  const engine = useModeEngine();
  const { ramadanMode, travelMode } = engine.activeModes;
  const { dayOfRamadan, totalRamadanDays, isLastTenDays, isLaylatulQadrLikely } = engine.ramadanData;
  const { combination, qasrPrayers } = engine.prayerAdjustments;
  const [saveFailed, setSaveFailed] = useState(false);
  const id = useId();
  const bn = language === 'bn';

  return <section className="nprefs-card prayer-glass" aria-labelledby={id}>
    <PreferenceHeading id={id} icon={Sparkles} title={bn ? 'স্মার্ট মোড' : 'Smart modes'}
      description={bn ? 'রমজান, ভ্রমণ ও দৈনন্দিন রুটিনের জন্য নামাজের টুল সাজান।' : 'Adapt your prayer tools for Ramadan, travel, and everyday routines.'} />

    <div className="nprefs-switch-list">
      <div className="nprefs-switch-group">
        <PreferenceSwitch icon={Moon} label={bn ? 'রমজান মোড' : 'Ramadan mode'} checked={ramadanMode}
          description={bn ? 'ইফতার, সেহরি, তারাবীহ ও রোজার হিসাব দেখুন।' : 'Show tools for Iftar, Sehri, Taraweeh, and fasting.'}
          onChange={() => { void triggerHaptic('medium'); engine.toggleRamadanMode(); }} />
        {ramadanMode && dayOfRamadan !== null && <div className="nprefs-mode-detail prayer-inset">
          <p className="nprefs-progress-label">
            {bn ? `রমজানের ${dayOfRamadan.toLocaleString('bn-BD')}তম দিন / ${totalRamadanDays.toLocaleString('bn-BD')}` : `Ramadan day ${dayOfRamadan} of ${totalRamadanDays}`}
          </p>
          <progress className="nprefs-progress" value={dayOfRamadan} max={totalRamadanDays} aria-label={bn ? 'রমজানের অগ্রগতি' : 'Ramadan progress'} />
          {isLastTenDays && <p className="prayer-muted">{isLaylatulQadrLikely
            ? (bn ? 'রমজানের শেষ দশ রাতের একটি বিজোড় রাত।' : 'An odd night in the last ten nights of Ramadan.')
            : (bn ? 'রমজানের শেষ দশ দিন।' : 'The last ten days of Ramadan.')}</p>}
        </div>}
      </div>

      <div className="nprefs-switch-group">
        <PreferenceSwitch icon={Navigation} label={bn ? 'ভ্রমণ মোড' : 'Travel mode'} checked={travelMode}
          description={bn ? 'ভ্রমণের জন্য কসর ও জমা নামাজের নির্দেশনা দেখুন।' : 'Show Qasr and prayer-combination guidance while travelling.'}
          onChange={() => { setSaveFailed(false); void triggerHaptic('medium'); engine.toggleTravelMode(); }} />
        {travelMode && <div className="nprefs-mode-detail prayer-inset">
          <PreferenceChoices<PrayerCombination> label={bn ? 'ভ্রমণে নামাজ জমা' : 'Travel prayer combination'} value={combination}
            onChange={value => {
              const saved = engine.setCombinationPreference(value);
              setSaveFailed(!saved);
              if (saved) void triggerHaptic('selection');
            }} options={[
              { value: 'dhuhr_asr', label: bn ? 'যোহর + আসর' : 'Dhuhr + Asr' },
              { value: 'maghrib_isha', label: bn ? 'মাগরিব + এশা' : 'Maghrib + Isha' },
              { value: 'none', label: bn ? 'জমা নয়' : 'Do not combine' },
            ]} />
          <p className="prayer-feedback nprefs-feedback" role="status" data-tone="warning">
            {saveFailed ? (bn ? 'নামাজ জমার পছন্দ সেভ হয়নি। আবার চেষ্টা করুন।' : 'Could not save the travel combination. Try again.') : ''}
          </p>
          <div className="nprefs-qasr">
            <p className="prayer-muted">{bn ? 'কসর: ২ রাকাত' : 'Qasr: 2 rakats'}</p>
            <ul>{qasrPrayers.map(prayer => <li className="prayer-tag" key={prayer}>{PRAYER_NAME_LABELS[prayer]?.[language] ?? prayer}</li>)}</ul>
          </div>
          {ramadanMode && <p className="prayer-muted">{bn ? 'ভ্রমণ মোডেও রমজানের টুল চালু থাকে।' : 'Ramadan tracking stays on in Travel mode.'}</p>}
        </div>}
      </div>
    </div>

    <PreferenceChoices<LifeMode> label={bn ? 'দৈনন্দিন মোড' : 'Life mode'} value={lifeMode} onChange={setLifeMode} compact
      options={[
        { value: 'normal', label: bn ? 'সাধারণ' : 'Normal', icon: Sun },
        { value: 'busy', label: bn ? 'ব্যস্ত' : 'Busy', icon: CloudSun },
        { value: 'sick', label: bn ? 'অসুস্থ' : 'Sick', icon: HeartPulse },
        { value: 'focus', label: bn ? 'ফোকাস' : 'Focus', icon: Sparkles },
      ]} />
  </section>;
}
