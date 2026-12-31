// app/(tabs)/namaz/components/DashboardView/index.tsx
'use client';

import { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { ArrowUpRight, BookOpen } from 'lucide-react';
import PrayerHorizon from './PrayerHorizon';
import PrayerTimeCard from './PrayerTimeCardList';
import AzanJamatConfigPanel from './AzanJamatConfigPanel';
import DailyStreakWidget from './StreakWidget';
import QuickActions from './QuickActions';
import ModeBanner from '../../modes/components/ModeBanner';
import { useLogsStore, getCompletedPrayerCount, getPrayerStatusFromLog } from '../../store/logsStore';
import { usePrefsStore } from '../../store/prefsStore';
import { calculateStreak } from '../../utils/streakCalculator';
import { parseLocalDateKey } from '../../utils/dateHelpers';
import { computePrayerTimeConfig } from '../../utils/azanJamatConfig';
import PrayerReminderStatus from '../PrayerReminderStatus';
import type { LegacyPrayerName, PrayerTimesResponse } from '../../types/prayer.types';
import type { PrayerLocationSync } from '../../hooks/useLocationSync';
import { PRAYER_NAMES, PRAYER_NAME_LABELS } from '../../constants/prayerNames';
import { prayerEnd } from '../../utils/prayerSchedule';
import '@/features/namaz/modes/modes-premium.css';

const IftarCountdown = dynamic(() => import('../../modes/components/IftarCountdown'));
const FastingTracker = dynamic(() => import('../../modes/components/FastingTracker'));
const TaraweehTracker = dynamic(() => import('../../modes/components/TaraweehTracker'));
const RamadanCountdown = dynamic(() => import('../../modes/components/RamadanCountdown'));

// Prayer status type
export type PrayerStatus = 'pending' | 'onTime' | 'late' | 'missed' | 'jamaat';

interface DashboardViewProps {
  date: string;
  days: PrayerTimesResponse[];
  onConfigure: () => void;
  prayerTimesResponse?: PrayerTimesResponse | null;
  locationSync: PrayerLocationSync;
  onOpenQuran?: () => void;
  language: 'bn' | 'en';
}

const COPY = {
  bn: {
    quranTitle: 'কুরআন',
    quranHeadline: 'পড়া ও শোনা চালিয়ে যান',
    quranBody: 'সূরা, অনুবাদ, তিলাওয়াত ও বুকমার্ক।',
  },
  en: {
    quranTitle: 'Quran',
    quranHeadline: 'Resume reading and listening',
    quranBody: 'Surahs, translations, recitation, and bookmarks.',
  },
};

export default function DashboardView({ date: today, days, onConfigure, prayerTimesResponse, locationSync, onOpenQuran, language }: DashboardViewProps) {
  const t = COPY[language];
  const bn = language === 'bn';
  const [editingTimes, setEditingTimes] = useState(false);
  const logs = useLogsStore((state) => state.logs);
  const updatePrayer = useLogsStore((state) => state.updatePrayer);
  const prayerTimePreferences = usePrefsStore((state) => state.prayerTimePreferences);
  const ramadanMode = usePrefsStore((state) => state.ramadanMode);

  const prayerData = useMemo(() => {
    if (!prayerTimesResponse) return null;
    const row = (name: typeof PRAYER_NAMES[number]) => {
      const { azanTime, jamatTime, azanAt, jamatAt } = computePrayerTimeConfig(prayerTimesResponse, name, prayerTimePreferences[name]);
      return { prayerStart: prayerTimesResponse.timings[name].time, adhan: azanTime, jamaat: jamatTime, azanAt, jamatAt,
        endTime: prayerEnd(prayerTimesResponse, name)?.time ?? '--:--', status: getPrayerStatusFromLog(logs[today], name) };
    };
    return Object.fromEntries(PRAYER_NAMES.map(name => [PRAYER_NAME_LABELS[name].en, row(name)])) as Record<LegacyPrayerName, ReturnType<typeof row>>;
  }, [logs, prayerTimesResponse, prayerTimePreferences, today]);

  const streak = useMemo(() => calculateStreak(logs, parseLocalDateKey(today)), [logs, today]);
  const totalPrayedToday = getCompletedPrayerCount(logs[today]);

  const handleMarkPrayer = (prayerName: string, status: PrayerStatus, intendedDate: string) => {
    updatePrayer(intendedDate, prayerName as LegacyPrayerName, status);
  };

  // Check if we're actually in Ramadan month (from API Hijri date)
  const isActualRamadanMonth = prayerTimesResponse?.hijriDate?.toLowerCase().includes('ramadan') ?? false;
  // Full Ramadan features only available during actual Ramadan
  const showFullRamadanFeatures = ramadanMode && isActualRamadanMonth;

  return (
    <div className="sahn-stack">
      <PrayerHorizon days={days} todaySchedule={prayerTimesResponse} language={language} locationSync={locationSync} onConfigure={onConfigure} />

      <div className="sahn-dashboard-columns">
        <div className="sahn-stack">
          {prayerData && <section aria-labelledby="sahn-five-heading" className="sahn-stack">
            <h2 className="sahn-section-title" id="sahn-five-heading">{bn ? 'পাঁচ ওয়াক্তের সময়' : 'The five prayer times'}</h2>
            <PrayerTimeCard date={today} prayerTimes={prayerData} prayerTimesResponse={prayerTimesResponse} onMarkPrayer={handleMarkPrayer} language={language} onConfigure={onConfigure} />
          </section>}
          {prayerTimesResponse && <details className="sahn-card sahn-disclosure" onToggle={event => setEditingTimes(event.currentTarget.open)}>
            <summary>{bn ? 'আজান ও জামাতের সময় ঠিক করুন' : 'Adjust Azan and congregational times'}</summary>
            {editingTimes && <AzanJamatConfigPanel prayerTimesResponse={prayerTimesResponse} />}
          </details>}
        </div>
        <aside className="sahn-stack" aria-label={bn ? 'অ্যালার্ট ও কুরআন' : 'Alerts and Quran'}>
          <PrayerReminderStatus language={language} days={days} />
          {onOpenQuran && <button type="button" onClick={onOpenQuran} className="sahn-card sahn-quran-link">
            <span className="sahn-kicker"><BookOpen size={18} aria-hidden="true" />{t.quranTitle}</span>
            <strong>{t.quranHeadline}</strong><span className="sahn-muted">{t.quranBody}</span>
            <ArrowUpRight size={17} className="sahn-quran-arrow" aria-hidden="true" />
          </button>}
        </aside>
      </div>

      {/* Mode Intelligence Banner (Ramadan / Travel) */}
      <ModeBanner onOpenSettings={onConfigure} prayerTimes={prayerTimesResponse ?? null} />

      {/* Ramadan Announcement Card (shown only when toggle ON but NOT actual Ramadan month) */}
      {/* When OFF → normal dashboard (no countdown card, no announcement) */}
      {/* When ON + not Ramadan → amber announcement card with next Ramadan date */}
      {/* When ON + actual Ramadan → hidden (full Iftar/Fasting/Taraweeh shows instead) */}
      {ramadanMode && prayerTimesResponse?.hijriDate && !isActualRamadanMonth && (
        <RamadanCountdown 
          isRamadanActive={false}
          ramadanDay={null}
          onOpenSettings={onConfigure}
        />
      )}

      {/* Full Ramadan Mode: Iftar Countdown + Fasting + Taraweeh */}
      {/* Only shows during ACTUAL Ramadan month, not when toggled on outside season */}
      {showFullRamadanFeatures && (
        <div className="space-y-4">
          <IftarCountdown variant="full" />
          <div className="grid gap-4 sm:grid-cols-2">
            <FastingTracker />
            <TaraweehTracker />
          </div>
        </div>
      )}

      {/* Streak Widget */}
      <DailyStreakWidget 
        date={today}
        currentStreak={streak.current}
        bestStreak={streak.best}
        todayProgress={totalPrayedToday}
        totalPrayers={5}
        language={language}
      />

      {/* Quick Actions */}
      <QuickActions language={language} />
    </div>
  );
}
