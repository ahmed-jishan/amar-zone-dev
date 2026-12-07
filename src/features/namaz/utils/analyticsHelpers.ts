import { PRAYER_NAMES } from '../constants/prayerNames';
import { getCompletedPrayerCount, getPrayerStatusFromLog } from '../store/logsStore';
import type { DailyPrayerLog } from '../types/prayer.types';
import { shiftDateKey } from './dateHelpers';

type PrayerLogs = Record<string, DailyPrayerLog>;

export function shiftInsightMonth(month: string, offset: number): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const index = Math.max(12, year * 12 + monthNumber - 1 + offset);
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String(index % 12 + 1).padStart(2, '0')}`;
}

export function getInsightMonths(logs: PrayerLogs, today: string): string[] {
  const currentMonth = today.slice(0, 7);
  const months = new Set(Array.from({ length: 12 }, (_, index) => shiftInsightMonth(currentMonth, -index)));

  for (const [date, log] of Object.entries(logs)) {
    const month = date.slice(0, 7);
    if (date > today || date < '0001-01-01' || months.has(month) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const instant = new Date(`${date}T00:00:00Z`);
    if (Number.isFinite(+instant) && instant.toISOString().slice(0, 10) === date &&
      PRAYER_NAMES.some((prayer) => getPrayerStatusFromLog(log, prayer) !== 'pending')) {
      months.add(month);
    }
  }

  return [...months].sort().reverse();
}

export function getInsightDay(log: DailyPrayerLog | undefined) {
  const prayers = PRAYER_NAMES.map((prayer) => ({ prayer, status: getPrayerStatusFromLog(log, prayer) }));
  const missed = prayers.filter(({ status }) => status === 'missed').length;
  const unrecorded = prayers.filter(({ status }) => status === 'pending').length;
  const marked = PRAYER_NAMES.length - unrecorded;

  return { prayers, missed, unrecorded, marked, completed: marked - missed };
}

export function getInsightStreak(logs: PrayerLogs, today: string): number {
  let streak = 0;
  for (let date = today; getCompletedPrayerCount(logs[date]) === PRAYER_NAMES.length; date = shiftDateKey(date, -1)) {
    streak += 1;
    if (date === '0001-01-01') break;
  }
  return streak;
}

export function buildPrayerInsights(logs: PrayerLogs, month: string, today: string) {
  const start = `${month}-01`;
  const firstDay = new Date(`${start}T00:00:00Z`);
  const lastDay = new Date(firstDay);
  lastDay.setUTCMonth(firstDay.getUTCMonth() + 1, 0);
  const last = lastDay.toISOString().slice(0, 10);
  const end = today < last ? today : last;
  const counts = PRAYER_NAMES.map((prayer) => ({ prayer, onTime: 0, jamaat: 0, late: 0, missed: 0 }));
  let recordedDays = 0;
  let fullDays = 0;
  let completed = 0;

  const days = Array.from({ length: lastDay.getUTCDate() }, (_, index) => {
    const date = `${month}-${String(index + 1).padStart(2, '0')}`;
    const result = date <= today ? getInsightDay(logs[date]) : null;
    if (result?.marked) {
      recordedDays += 1;
      completed += result.completed;
      if (result.completed === PRAYER_NAMES.length) fullDays += 1;
      result.prayers.forEach(({ status }, prayerIndex) => {
        if (status !== 'pending') counts[prayerIndex][status] += 1;
      });
    }
    return { date, result };
  });

  const prayers = counts.map(({ prayer, onTime, jamaat, late, missed }) => {
    const punctual = onTime + jamaat;
    const completed = punctual + late;
    const marked = completed + missed;
    return { prayer, punctual, late, missed, marked, completed, onTimeRate: marked ? Math.round(punctual / marked * 100) : null };
  });
  const highestCompletion = Math.max(0, ...prayers.map(({ completed, marked }) => marked ? completed / marked : 0));
  const bestPrayers = prayers.filter(({ completed, marked }) => completed > 0 && completed / marked === highestCompletion);
  const slots = recordedDays * PRAYER_NAMES.length;

  return {
    start, end, firstWeekday: firstDay.getUTCDay(), days, prayers, bestPrayers,
    elapsedDays: days.filter(({ result }) => result !== null).length,
    recordedDays, fullDays, completed, slots, completionRate: slots ? Math.round(completed / slots * 100) : null,
  };
}

export type PrayerInsightReport = ReturnType<typeof buildPrayerInsights>;
