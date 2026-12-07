'use client';

import { CheckCircle, Circle, Clock, Users, XCircle } from 'lucide-react';
import type { Language } from '@/features/settings/store/settingsStore';
import { PRAYER_NAME_LABELS } from '../../constants/prayerNames';
import type { PrayerName, PrayerStatus } from '../../types/prayer.types';
import { formatPrayerDay } from '../CalendarView/prayerDates';
import PrayerDialog from '../PrayerDialog';

export const statusOptions = ['onTime', 'jamaat', 'late', 'missed', 'pending'] as const;

export const statusLabels: Record<Language, Record<PrayerStatus, string>> = {
  en: { pending: 'Pending', onTime: 'On time', jamaat: 'Jamaat', late: 'Late', missed: 'Missed' },
  bn: { pending: 'বাকি', onTime: 'সময়মতো', jamaat: 'জামাতে', late: 'দেরিতে', missed: 'কাজা' },
};

const statusStyle = {
  pending: { icon: Circle, color: 'text-[var(--prayer-muted)]' },
  onTime: { icon: CheckCircle, color: 'text-emerald-800 dark:text-emerald-200' },
  jamaat: { icon: Users, color: 'text-sky-800 dark:text-sky-200' },
  late: { icon: Clock, color: 'text-amber-800 dark:text-amber-200' },
  missed: { icon: XCircle, color: 'text-rose-800 dark:text-rose-200' },
};

export function prayerStatusLabel(status: PrayerStatus, language: Language) {
  if (statusOptions.includes(status)) return statusLabels[language][status];
  return language === 'bn' ? 'অজানা' : 'Unknown';
}

export default function PrayerStatusBadge({ status, language }: { status: PrayerStatus; language: Language }) {
  const { icon: Icon, color } = statusOptions.includes(status) ? statusStyle[status] : statusStyle.pending;
  return <span className={`inline-flex min-w-0 items-center gap-1.5 text-start text-sm font-semibold ${color}`}>
    <Icon size={17} className="shrink-0" aria-hidden="true" />
    <span className="[overflow-wrap:anywhere]">{prayerStatusLabel(status, language)}</span>
  </span>;
}

export function editStatusLabel(prayer: PrayerName, language: Language) {
  const name = PRAYER_NAME_LABELS[prayer][language];
  return language === 'bn' ? `${name} নামাজের অবস্থা বদলান` : `Edit ${name} status`;
}

export function PrayerStatusDialog({ day, prayer, status, language, onSelect, onDismiss }: {
  day: string;
  prayer: PrayerName;
  status: PrayerStatus;
  language: Language;
  onSelect: (status: PrayerStatus) => void;
  onDismiss: () => void;
}) {
  return <PrayerDialog title={editStatusLabel(prayer, language)} description={formatPrayerDay(day, language)} onDismiss={onDismiss}>
    <div className="grid gap-3">
      <p className="prayer-muted">{language === 'bn' ? 'নতুন অবস্থা বেছে নিন। হিসাব সরাতে “বাকি” বেছে নিন।' : 'Choose a status, or select Pending to clear the mark.'}</p>
      <div className="grid grid-cols-2 gap-2">
        {statusOptions.map(option => <button
          key={option}
          type="button"
          className={`prayer-button !justify-start ${option === 'pending' ? 'col-span-2' : ''}`}
          aria-pressed={status === option}
          onClick={() => onSelect(option)}
        >
          <PrayerStatusBadge status={option} language={language} />
        </button>)}
      </div>
    </div>
  </PrayerDialog>;
}
