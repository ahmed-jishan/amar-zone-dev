'use client';

import { useId } from 'react';
import { Moon, Pencil, Sun, Sunrise, Sunset } from 'lucide-react';
import type { Language } from '@/features/settings/store/settingsStore';
import { normalizePrayerName, PRAYER_NAME_LABELS } from '../../constants/prayerNames';
import { getPrayerStatusFromLog, TRACKED_PRAYERS } from '../../store/logsStore';
import type { DailyPrayerLog, PrayerName } from '../../types/prayer.types';
import PrayerStatusBadge, { editStatusLabel, prayerStatusLabel } from './PrayerStatusBadge';

const prayerIcons = { fajr: Sunrise, dhuhr: Sun, asr: Sun, maghrib: Sunset, isha: Moon };

export default function DayLogCard({ className, log, language, onEdit }: {
  className: string;
  log: DailyPrayerLog | undefined;
  language: Language;
  onEdit: (prayer: PrayerName) => void;
}) {
  const titleId = useId();
  const bn = language === 'bn';
  return <section className={`prayer-glass grid gap-3 ${className}`} aria-labelledby={titleId}>
    <header>
      <h2 id={titleId} className="prayer-title">{bn ? 'পাঁচ ওয়াক্তের হিসাব' : 'Five daily prayers'}</h2>
      <p className="prayer-muted mt-1">{bn ? 'অবস্থা বদলাতে নামাজের পাশের বোতামটি চাপুন।' : 'Select a prayer’s status to update it.'}</p>
    </header>
    <ul className="grid gap-1.5">
      {TRACKED_PRAYERS.map(prayer => {
        const status = getPrayerStatusFromLog(log, prayer);
        const PrayerIcon = prayerIcons[normalizePrayerName(prayer)];
        return <li key={prayer} className="prayer-inset flex flex-wrap items-center justify-between gap-x-3 gap-y-2 !px-2 !py-1.5 sm:!px-3">
          <span className="inline-flex min-w-0 items-center gap-2.5 font-semibold [overflow-wrap:anywhere]">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-[var(--prayer-line)] bg-[var(--prayer-soft)] text-[var(--prayer-accent)]">
              <PrayerIcon size={17} aria-hidden="true" />
            </span>
            {PRAYER_NAME_LABELS[prayer][language]}
          </span>
          <button
            type="button"
            className="prayer-button ms-auto"
            aria-haspopup="dialog"
            aria-label={`${editStatusLabel(prayer, language)}: ${prayerStatusLabel(status, language)}`}
            onClick={() => onEdit(prayer)}
          >
            <PrayerStatusBadge status={status} language={language} />
            <Pencil size={14} className="text-[var(--prayer-muted)]" aria-hidden="true" />
          </button>
        </li>;
      })}
    </ul>
  </section>;
}
