// app/(tabs)/namaz/components/DashboardView/index.tsx
'use client';

import { useMemo } from 'react';
import dynamic from 'next/dynamic';
import { BookOpen } from 'lucide-react';
import CurrentPrayerCard from './CurrentPrayerCard';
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
  error: string | null;
  onConfigure: () => void;
  prayerTimesResponse?: PrayerTimesResponse | null;
  locationLabel?: string;
  locationStatus?: string;
  onOpenQuran?: () => void;
  language: 'bn' | 'en';
}

const COPY = {
  bn: {
    syncing: 'আপনার লোকেশন অনুযায়ী নামাজের সময় সিঙ্ক হচ্ছে...',
    azan: 'আজান',
    azanOn: 'আজান চালু আছে',
    azanOff: 'নীরব মোড',
    scheduleLoading: 'সময়সূচি লোড হচ্ছে',
    nextAt: 'পরের আজান',
    locationDenied: 'লোকেশন অনুমতি নেই। সংরক্ষিত লোকেশন ব্যবহার করা হচ্ছে।',
    nextIn: 'পরের আজান শুরু হতে',
    quranTitle: 'কুরআন সহচর',
    quranHeadline: 'পড়া ও শোনা চালিয়ে যান',
    quranBody: 'কুরআন ট্যাবে সূরা তালিকা, অনুবাদ, তিলাওয়াত ও বুকমার্ক পাবেন।',
  },
  en: {
    syncing: 'Prayer times are syncing with your current location...',
    azan: 'Azan',
    azanOn: 'Azan is ON',
    azanOff: 'Silent prayer mode',
    scheduleLoading: 'Prayer schedule is loading',
    nextAt: 'Next azan',
    locationDenied: 'Location permission denied. Using saved location.',
    nextIn: 'Next azan in',
    quranTitle: 'Quran Companion',
    quranHeadline: 'Resume reading and listening',
    quranBody: 'Open the Quran tab for Surah list, translation, ayah audio, bookmarks, and calm mode.',
  },
};

export default function DashboardView({ date: today, days, error, onConfigure, prayerTimesResponse, locationLabel, locationStatus, onOpenQuran, language }: DashboardViewProps) {
  const t = COPY[language];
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

  const handleMarkPrayer = (prayerName: string, status: PrayerStatus) => {
    updatePrayer(today, prayerName as 'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha', status);
  };

  // Check if we're actually in Ramadan month (from API Hijri date)
  const isActualRamadanMonth = prayerTimesResponse?.hijriDate?.toLowerCase().includes('ramadan') ?? false;
  // Full Ramadan features only available during actual Ramadan
  const showFullRamadanFeatures = ramadanMode && isActualRamadanMonth;

  return (
    <div className="space-y-6">
      {/* Mode Intelligence Banner (Ramadan / Travel) */}
      <ModeBanner onOpenSettings={onConfigure} prayerTimes={prayerTimesResponse ?? null} />

      {/* Ramadan Announcement Card (shown only when toggle ON but NOT actual Ramadan month) */}
      {/* When OFF → normal dashboard (no countdown card, no announcement) */}
      {/* When ON + not Ramadan → amber announcement card with next Ramadan date */}
      {/* When ON + actual Ramadan → hidden (full Iftar/Fasting/Taraweeh shows instead) */}
      {ramadanMode && !isActualRamadanMonth && (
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

      {/* Current/Next Prayer Card */}
      {prayerData && prayerTimesResponse ? (
        <CurrentPrayerCard
          prayerTimes={prayerData}
          prayerTimesResponse={prayerTimesResponse}
          previous={days.find(day => day.date < today)}
          locationLabel={locationLabel}
          language={language}
        />
      ) : (
        <div className="rounded-2xl p-5 text-sm font-semibold nz-card nz-text">
          {locationStatus === 'loading' ? t.syncing : (language === 'bn' ? 'নির্ভরযোগ্য সময়সূচি পাওয়া যায়নি। লোকেশন, সময় অঞ্চল ও গণনা পদ্ধতি দেখুন।' : error)}
          <button type="button" onClick={onConfigure} className="block mt-2 underline">{language === 'bn' ? 'নামাজের সেটিংস' : 'Namaz preferences'}</button>
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2">
        <PrayerReminderStatus language={language} days={days} />

        <button
          type="button"
          onClick={onOpenQuran}
          className="rounded-2xl p-4 text-left shadow-sm transition hover:shadow-md nz-card"
        >
          <p className="inline-flex items-center gap-2 text-sm font-semibold nz-gold">
            <BookOpen size={16} /> {t.quranTitle}
          </p>
          <h3 className="mt-2 text-lg font-bold nz-text">{t.quranHeadline}</h3>
          <p className="mt-1 text-sm leading-6 nz-muted">
            {t.quranBody}
          </p>
        </button>
      </section>

      {prayerTimesResponse && <AzanJamatConfigPanel prayerTimesResponse={prayerTimesResponse} />}

      {/* 5 Prayer Time Cards */}
      {prayerData && (
        <PrayerTimeCard
          prayerTimes={prayerData}
          prayerTimesResponse={prayerTimesResponse}
          onMarkPrayer={handleMarkPrayer}
          language={language}
        />
      )}

      {/* Streak Widget */}
      <DailyStreakWidget 
        currentStreak={streak.current}
        bestStreak={streak.best}
        todayProgress={totalPrayedToday}
        totalPrayers={5}
        language={language}
      />

      {/* Swipe hint (only on primary tab dashboard) */}
      <div className="flex justify-center">
        <div
          className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-4 py-2 text-[10px] font-semibold text-slate-400 dark:bg-slate-800 dark:text-slate-500"
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M7 2L4 6l3 4" />
          </svg>
          {language === 'bn' ? 'সোয়াইপ করে কিবলা ও তাসবিহ দেখুন' : 'Swipe for Qibla & Tasbih'}
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M5 10l3-4-3-4" />
          </svg>
        </div>
      </div>

      {/* Quick Actions */}
      <QuickActions language={language} />
    </div>
  );
}
