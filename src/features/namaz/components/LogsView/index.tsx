// app/(tabs)/namaz/components/LogsView/index.tsx
'use client';

import { useState, useCallback } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import DayLogCard from './DayLogCard';
import DatePicker from './DatePicker';
import { useLogs } from '@/features/namaz/hooks/useLogs';
import { formatLocalDateKey, parseLocalDateKey } from '@/features/namaz/utils/dateHelpers';
import { getCompletedPrayerCount, getPrayerStatusFromLog, TRACKED_PRAYERS } from '../../store/logsStore';
import type { PrayerName, PrayerStatus } from '@/features/namaz/types/prayer.types';

export default function LogsView({ today }: { today: string }) {
  const [dateOverride, setSelectedDate] = useState<Date | null>(null);
  const selectedDate = dateOverride ?? parseLocalDateKey(today);
  const { logs, updatePrayer, getPrayerStatus } = useLogs();
  
  const dateKey = formatLocalDateKey(selectedDate);
  const todayLog = logs[dateKey];

  // Summary calculation
  const summary = {
    total: 5,
    completed: 0,
    onTime: 0,
    late: 0,
    missed: 0,
  };

  if (todayLog) {
    const statuses = TRACKED_PRAYERS.map(p => getPrayerStatusFromLog(todayLog, p));
    summary.completed = getCompletedPrayerCount(todayLog);
    summary.onTime = statuses.filter(s => s === 'onTime').length;
    summary.late = statuses.filter(s => s === 'late').length;
    summary.missed = statuses.filter(s => s === 'missed').length;
  }

  // Handle prayer status change from DayLogCard
  const handlePrayerUpdate = useCallback((prayer: PrayerName, status: PrayerStatus) => {
    updatePrayer(dateKey, prayer, status);
  }, [dateKey, updatePrayer]);

  const changeDate = (days: number) => {
    const newDate = new Date(selectedDate);
    newDate.setDate(selectedDate.getDate() + days);
    setSelectedDate(newDate);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl nz-accent-bg">
            <Calendar className="nz-accent" size={24} />
          </div>
          <div>
            <h2 className="text-2xl font-bold nz-text">নামাজের লগ</h2>
            <p className="nz-muted text-sm">প্রতিদিনের নামাজের অবস্থা দেখুন ও এডিট করুন</p>
          </div>
        </div>
        <DatePicker today={today} selectedDate={selectedDate} onDateChange={setSelectedDate} />
      </div>

      {/* Date Navigation Buttons */}
      <div className="flex items-center justify-between rounded-xl p-3 nz-surface">
        <button
          onClick={() => changeDate(-1)}
          className="flex items-center gap-1 px-3 py-2 rounded-lg nz-text hover:bg-emerald-100/20 transition"
        >
          <ChevronLeft size={18} />
          <span>গতকাল</span>
        </button>
        <div className="text-center">
          <p className="text-sm nz-muted">পঞ্জিকা তারিখ</p>
          <p className="font-semibold nz-text">
            {selectedDate.toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        </div>
        <button
          onClick={() => changeDate(1)}
          className="flex items-center gap-1 px-3 py-2 rounded-lg nz-text hover:bg-emerald-100/20 transition"
        >
          <span>আগামীকাল</span>
          <ChevronRight size={18} />
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl p-3 text-center nz-card">
          <p className="text-xs nz-muted">সম্পন্ন</p>
          <p className="text-2xl font-bold nz-text">{summary.completed}/{summary.total}</p>
        </div>
        <div className="rounded-xl p-3 text-center nz-card">
          <p className="text-xs nz-muted">সময়মত</p>
          <p className="text-2xl font-bold nz-accent">{summary.onTime}</p>
        </div>
        <div className="rounded-xl p-3 text-center nz-card">
          <p className="text-xs nz-muted">দেরি</p>
          <p className="text-2xl font-bold text-amber-500">{summary.late}</p>
        </div>
        <div className="rounded-xl p-3 text-center nz-card">
          <p className="text-xs nz-muted">মিস/কাজা</p>
          <p className="text-2xl font-bold text-rose-400">{summary.missed}</p>
        </div>
      </div>

      {/* Day Log Card - passes getPrayerStatus and update handler */}
      <DayLogCard
        date={selectedDate}
        getPrayerStatus={getPrayerStatus}
        onPrayerUpdate={handlePrayerUpdate}
      />
    </div>
  );
}
