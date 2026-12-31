'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { usePrayerClock } from '../../hooks/usePrayerTimes';
import { motion } from 'framer-motion';
import { BellRing, CheckCircle, Circle, Clock, Moon, Sunrise, Sun, Sunset, Users, UsersRound, X, XCircle } from 'lucide-react';
import {
  buildPrayerWindows,
  formatPrayerTime12h,
  formatRemaining,
} from '../../utils/prayerSchedule';
import { bindPrayerLogSelection, type MarkDashboardPrayer } from '../../utils/dashboardPrayerLog';
import type { PrayerStatus, PrayerTimesResponse } from '../../types/prayer.types';
import { PRAYER_NAME_LABELS } from '../../constants/prayerNames';
import { triggerHaptic, vibrateBrowser } from '@/lib/native/haptics';

interface PrayerEntry {
  prayerStart: string;
  adhan: string;
  azanAt: number | null;
  jamaat: string;
  endTime: string;
  status: PrayerStatus;
}

interface PrayerData {
  Fajr: PrayerEntry;
  Dhuhr: PrayerEntry;
  Asr: PrayerEntry;
  Maghrib: PrayerEntry;
  Isha: PrayerEntry;
}

interface Props {
  date: string;
  prayerTimes: PrayerData;
  prayerTimesResponse?: PrayerTimesResponse | null;
  onMarkPrayer: MarkDashboardPrayer;
  language: 'bn' | 'en';
  onConfigure: () => void;
}

type LogSelection = ReturnType<typeof bindPrayerLogSelection> & { current: PrayerStatus; opener: HTMLButtonElement };

const PRAYER_ORDER = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as const;
const LEGACY_TO_CANONICAL = {
  Fajr: 'fajr', Dhuhr: 'dhuhr', Asr: 'asr', Maghrib: 'maghrib', Isha: 'isha',
} as const;
const PRAYER_META = {
  Fajr: { period: { bn: 'ভোর', en: 'Dawn' } },
  Dhuhr: { period: { bn: 'দুপুর', en: 'Noon' } },
  Asr: { period: { bn: 'বিকাল', en: 'Afternoon' } },
  Maghrib: { period: { bn: 'সন্ধ্যা', en: 'Sunset' } },
  Isha: { period: { bn: 'রাত', en: 'Night' } },
} as const;
const PRAYER_ICONS = {
  Fajr: <Sunrise size={14} className="text-emerald-500" />,
  Dhuhr: <Sun size={14} className="text-amber-500" />,
  Asr: <Sun size={14} className="text-amber-600" />,
  Maghrib: <Sunset size={14} className="text-rose-500" />,
  Isha: <Moon size={14} className="text-sky-500" />,
} as const;
const STATUS_LABELS: Record<'bn' | 'en', Record<PrayerStatus, string>> = {
  bn: { pending: 'বাকি', onTime: 'সময়মত', jamaat: 'জামাতে', late: 'দেরিতে', missed: 'কাজা' },
  en: { pending: 'Pending', onTime: 'On time', jamaat: 'Jamaat', late: 'Late', missed: 'Missed' },
};
const STATUS_META: Record<PrayerStatus, { className: string; icon: React.ReactNode; description: string }> = {
  pending: { className: 'bg-white/50 text-slate-500 border-slate-200/50 dark:bg-white/5 dark:text-slate-400', icon: <Circle size={16} />, description: 'Not yet marked' },
  onTime: { className: 'bg-emerald-50/80 text-emerald-700 border-emerald-200/60 dark:bg-emerald-900/20 dark:text-emerald-300', icon: <CheckCircle size={16} />, description: 'Prayed within the time' },
  jamaat: { className: 'bg-emerald-50/80 text-emerald-700 border-emerald-200/60 dark:bg-emerald-900/20 dark:text-emerald-300', icon: <Users size={16} />, description: 'Prayed in congregation' },
  late: { className: 'bg-amber-50/80 text-amber-700 border-amber-200/60 dark:bg-amber-900/20 dark:text-amber-300', icon: <Clock size={16} />, description: 'Prayed but late' },
  missed: { className: 'bg-red-50/80 text-red-700 border-red-200/60 dark:bg-red-900/20 dark:text-red-300', icon: <XCircle size={16} />, description: 'Missed, need qada' },
};
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const toBN = (value: string) => value.replace(/\d/g, (digit) => BN_DIGITS[Number(digit)] ?? digit);

function displayTime(time: string, language: 'bn' | 'en') {
  return formatPrayerTime12h(time, { banglaDigits: language === 'bn' });
}

function displayDate(date: string, language: 'bn' | 'en') {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(language, { dateStyle: 'long', timeZone: 'UTC' });
}

function PrayerStatusSheet({
  selection,
  language,
  onClose,
}: {
  selection: LogSelection;
  language: 'bn' | 'en';
  onClose: () => void;
}) {
  const { current, date, opener, prayer } = selection;
  const bn = language === 'bn';
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const dateId = useId();
  const prayerLabel = PRAYER_NAME_LABELS[prayer][language];

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    node.showModal();
    return () => {
      if (node.open) node.close();
      if (opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [opener]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={dateId}
      className="sahn-card fixed inset-x-0 bottom-0 top-auto m-0 mx-auto max-h-[calc(100dvh-1rem)] w-full max-w-md overflow-auto overscroll-contain rounded-t-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop:bg-black/50 sm:bottom-6 sm:rounded-2xl"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const buttons = event.currentTarget.querySelectorAll('button');
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.target === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }}
      onTouchStart={(event) => event.stopPropagation()}
      onTouchMove={(event) => event.stopPropagation()}
      onTouchEnd={(event) => event.stopPropagation()}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id={titleId} className="text-lg font-bold">{bn ? `${prayerLabel} নামাজের হিসাব` : `Log ${prayerLabel}`}</h2>
          <time id={dateId} dateTime={date} className="text-sm font-semibold text-[var(--sahn-muted)]">{displayDate(date, language)}</time>
        </div>
        <button
          type="button"
          data-back-dismiss
          aria-label={bn ? 'বন্ধ করুন' : 'Close'}
          onClick={onClose}
          className="sahn-button sahn-icon-button"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <p className="mb-3 mt-2 text-sm text-[var(--sahn-muted)]">
        {bn ? 'বর্তমান:' : 'Current:'} <strong>{STATUS_LABELS[language][current]}</strong>
      </p>
      <div className="grid grid-cols-2 gap-2">
        {(['onTime', 'jamaat', 'late', 'missed'] as const).map((status) => {
          const meta = STATUS_META[status];
          return (
            <button
              key={status}
              type="button"
              onClick={() => {
                selection.mark(status);
                onClose();
                triggerHaptic('medium');
                vibrateBrowser(10);
              }}
              className="sahn-button w-full"
              style={status === current ? { borderColor: 'var(--sahn-accent)' } : undefined}
            >
              <span className="flex w-full items-start gap-2 text-left">
                <span aria-hidden="true" className="mt-0.5 shrink-0">{meta.icon}</span>
                <span>
                  <span className="block text-sm font-bold">{STATUS_LABELS[language][status]}</span>
                  <span className="block text-xs font-medium text-[var(--sahn-muted)]">{bn ? STATUS_DESC_BN[status] : meta.description}</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </dialog>
  );
}

const STATUS_DESC_BN: Record<PrayerStatus, string> = {
  pending: 'এখনো চিহ্নিত করা হয়নি',
  onTime: 'সময়মতো পড়েছেন',
  jamaat: 'জামাতের সাথে পড়েছেন',
  late: 'দেরিতে পড়েছেন',
  missed: 'কাজা করতে হবে',
};

function RemainingText({
  label,
  language,
  target,
}: {
  label: string;
  language: 'bn' | 'en';
  target?: Date;
}) {
  const now = usePrayerClock(1000);
  if (!target) return null;

  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50/70 px-1.5 py-0.5 text-[12px] font-bold text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-200">
      <Clock size={10} />
      {label}:
      <span className="font-mono tabular-nums">
        {language === 'bn' ? toBN(formatRemaining(target, now)) : formatRemaining(target, now)}
      </span>
    </span>
  );
}

// ─── Main Component ───
export default function PrayerTimeCard({ date, prayerTimes, prayerTimesResponse, onMarkPrayer, language, onConfigure }: Props) {
  const now = usePrayerClock();
  const [activeSheet, setActiveSheet] = useState<LogSelection | null>(null);
  const listId = useId();

  const windows = useMemo(
    () => buildPrayerWindows(prayerTimesResponse, now),
    [now, prayerTimesResponse]
  );
  const completedCount = PRAYER_ORDER.filter((key) => ['onTime', 'late', 'jamaat'].includes(prayerTimes[key].status)).length;
  const totalCount = PRAYER_ORDER.length;

  // Until the open window's own Azan has been called, that Azan is next, not the following prayer.
  const azanPending = PRAYER_ORDER.some((key) => (prayerTimes[key].azanAt ?? 0) > +now
    && windows.some((item) => item.prayer === LEGACY_TO_CANONICAL[key] && item.isCurrent));

  // Progress ring segments
  const progressPct = (completedCount / totalCount) * 100;

  return (
    <div className="sahn-card overflow-hidden rounded-2xl">
      {/* ── Header ── */}
      <div className="flex flex-col gap-1.5 border-b border-[color:var(--sahn-line)] px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[15px] font-bold">
            <time dateTime={date}>{displayDate(date, language)}</time>
          </h3>
          <div className="flex items-center gap-2">
            {/* Compact progress indicator */}
            <div className="flex items-center gap-1.5">
              <div className="relative h-1.5 w-12 overflow-hidden rounded-full bg-slate-200/60 dark:bg-slate-700/40">
                <motion.div
                  className="absolute inset-y-0 left-0 rounded-full bg-emerald-500"
                  initial={{ width: 0 }}
                  animate={{ width: `${progressPct}%` }}
                  transition={{ duration: 0.8, ease: [0.34, 1.56, 0.64, 1] }}
                />
              </div>
              <span className="text-[12px] font-bold text-slate-400 dark:text-slate-500 tabular-nums">
                {language === 'bn' ? toBN(`${completedCount}/${totalCount}`) : `${completedCount}/${totalCount}`}
              </span>
            </div>
          </div>
        </div>
        <p className="text-[12px] font-medium leading-relaxed text-[var(--sahn-muted)]">
          {language === 'bn'
            ? 'আজান ও জামাত আপনার সেটিংস অনুযায়ী। শুরু ও শেষ হলো ওয়াক্তের সীমা।'
            : 'Azan and Jamaat follow your settings. Starts and Ends mark the prayer window.'}
        </p>
      </div>

      {/* ── Prayer rows ── */}
      <div className="divide-y divide-[color:var(--sahn-line)]">
        {PRAYER_ORDER.map((key, idx) => {
          const entry = prayerTimes[key];
          const meta = PRAYER_META[key];
          const window = windows.find((item) => item.prayer === LEGACY_TO_CANONICAL[key]);
          const isActive = window?.status === 'active';
          const isUpcoming = window?.isNext && !azanPending;
          const label = PRAYER_NAME_LABELS[key]?.[language] ?? key;
          // Within an open window, the Azan the user has set may still be ahead.
          const azanAhead = entry.azanAt !== null && entry.azanAt > +now ? new Date(entry.azanAt) : null;
          const target = azanAhead ?? (isActive ? window?.end : window?.start);
          const targetLabel = azanAhead ? (language === 'bn' ? 'আজানের বাকি' : 'Azan in')
            : isActive ? (language === 'bn' ? 'শেষ হতে বাকি' : 'Ends in') : (language === 'bn' ? 'শুরু হতে বাকি' : 'Starts in');
          const periodLabel = meta.period[language];
          const statusLabel = STATUS_LABELS[language][entry.status];
          const timesId = `${listId}-${key}-times`;

          return (
            <motion.button
              key={key}
              type="button"
              aria-haspopup="dialog"
              aria-label={language === 'bn' ? `${label} নামাজের হিসাব: ${statusLabel}` : `Log ${label}: ${statusLabel}`}
              aria-describedby={timesId}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.04, type: 'spring', stiffness: 200, damping: 25 }}
              whileTap={{ scale: 0.997 }}
              onClick={(event) => {
                triggerHaptic('light');
                setActiveSheet({
                  ...bindPrayerLogSelection(date, key, onMarkPrayer),
                  current: entry.status,
                  opener: event.currentTarget,
                });
              }}
              className={`grid w-full grid-cols-[minmax(0,1fr)_auto] gap-2 px-4 py-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:!-outline-offset-2 focus-visible:outline-[color:var(--sahn-accent)] ${
                isActive
                  ? 'bg-emerald-50/40 dark:bg-emerald-900/10'
                  : 'bg-transparent hover:bg-[var(--sahn-alt)]'
              }`}
            >
              <span className="min-w-0">
                {/* Prayer name row */}
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 dark:bg-slate-800/60 px-2 py-1 text-[15px] font-bold text-slate-800 dark:text-slate-100 shadow-sm border border-slate-200/40 dark:border-slate-700/30">
                    {PRAYER_ICONS[key]}
                    {label}
                  </span>
                  <span className="text-[12px] font-semibold text-[var(--sahn-muted)]">{periodLabel}</span>
                  {isActive && (
                    <span className="rounded-full bg-emerald-500/90 px-1.5 py-0.5 text-[12px] font-bold text-white tracking-wide">
                      {language === 'bn' ? 'চলছে' : 'LIVE'}
                    </span>
                  )}
                  {!isActive && isUpcoming && (
                    <span className="rounded-full bg-slate-200/60 px-1.5 py-0.5 text-[12px] font-bold text-slate-500 dark:bg-slate-700/40 dark:text-slate-400">
                      {language === 'bn' ? 'পরবর্তী' : 'NEXT'}
                    </span>
                  )}
                  {/* Compact remaining timer */}
                  {(isActive || isUpcoming) && target && (
                    <RemainingText
                      label={targetLabel}
                      language={language}
                      target={target}
                    />
                  )}
                </span>
              </span>

              {/* Status badge — compact pill */}
              <span aria-hidden="true" className="flex items-center">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[12px] font-bold shadow-sm transition-all ${STATUS_META[entry.status].className}`}
                >
                  {STATUS_META[entry.status].icon}
                  {statusLabel}
                </span>
              </span>
              <span id={timesId} className="prayer-times">
                {([
                  [language === 'bn' ? 'শুরু' : 'Starts', entry.prayerStart, Sunrise],
                  [language === 'bn' ? 'আজান' : 'Azan', entry.adhan, BellRing],
                  [language === 'bn' ? 'জামাত' : 'Jamaat', entry.jamaat, UsersRound],
                  [language === 'bn' ? 'শেষ' : 'Ends', entry.endTime, Clock],
                ] as const).map(([name, time, Icon]) => <span key={name}>
                  <span className="prayer-times-label"><Icon size={13} aria-hidden="true" />{name}{' '}</span>
                  <span className="prayer-times-value">{displayTime(time, language)}</span>
                </span>)}
              </span>
            </motion.button>
          );
        })}
      </div>

      {prayerTimesResponse && <div className="prayer-asr-school">
        <p>{language === 'bn' ? 'আসরের হিসাব:' : 'Asr calculated as:'} <strong>{prayerTimesResponse.madhab === 'hanafi'
          ? (language === 'bn' ? 'হানাফি' : 'Hanafi') : (language === 'bn' ? 'স্ট্যান্ডার্ড (শাফিঈ)' : "Standard (Shafi'i)")}</strong></p>
        <button type="button" className="sahn-button" onClick={onConfigure}>{language === 'bn' ? 'বদলান' : 'Change'}</button>
      </div>}

      {activeSheet && <PrayerStatusSheet selection={activeSheet} language={language} onClose={() => setActiveSheet(null)} />}
    </div>
  );
}
