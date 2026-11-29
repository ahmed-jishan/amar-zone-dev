import type { PrayerTime, PrayerTimesResponse } from '../types/prayer.types';
import { PRAYER_NAMES } from '../constants/prayerNames';

export const AZAN_PRAYER_ORDER = PRAYER_NAMES;

export type AzanPrayerName = (typeof AZAN_PRAYER_ORDER)[number];
export type PrayerWindowStatus = 'before' | 'active' | 'ended';

export interface PrayerWindow {
  prayer: AzanPrayerName;
  label: string;
  start: Date;
  end: Date;
  startTime: string;
  endTime: string;
  displayStart: string;
  displayEnd: string;
  status: PrayerWindowStatus;
  remainingSeconds: number;
  isCurrent: boolean;
  isNext: boolean;
  endsTomorrow: boolean;
}

function getTimeZoneParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = getTimeZoneParts(date, timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - date.getTime();
}

function zonedWallTimeToDate(
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
  timeZone: string
): Date {
  const utcGuess = Date.UTC(year, month - 1, day, hours, minutes, 0, 0);
  const firstPass = new Date(utcGuess - getTimeZoneOffsetMs(new Date(utcGuess), timeZone));
  return new Date(utcGuess - getTimeZoneOffsetMs(firstPass, timeZone));
}

export function buildPrayerDate(time: string, baseDate: Date, timeZone: string): Date {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return new Date(NaN);
  const [hours, minutes] = time.split(':').map(Number);
  const parts = getTimeZoneParts(baseDate, timeZone);
  const near = new Date(+baseDate + ((hours - parts.hour) * 60 + minutes - parts.minute) * 60000);
  const matches = (date: Date) => {
    const p = getTimeZoneParts(date, timeZone);
    return p.year === parts.year && p.month === parts.month && p.day === parts.day && p.hour === hours && p.minute === minutes;
  };
  if (matches(near)) return near;
  const fixed = zonedWallTimeToDate(parts.year, parts.month, parts.day, hours, minutes, timeZone);
  return matches(fixed) ? fixed : new Date(NaN); // A wall time in a DST gap does not exist.
}

export function getNextPrayer(days: PrayerTimesResponse[], now: Date) {
  let next: PrayerTime | null = null;
  for (const day of days) {
    for (const name of PRAYER_NAMES) {
      const prayer = day.timings[name];
      if (Date.parse(prayer.timestamp) > +now && (!next || prayer.timestamp < next.timestamp)) next = prayer;
    }
  }
  return next;
}

export function prayerEnd(day: PrayerTimesResponse, prayer: AzanPrayerName) {
  if (prayer === 'fajr') return { time: day.rawTimings.Sunrise ?? '--:--', timestamp: day.sunriseTimestamp };
  if (prayer === 'isha') return day.nextFajr;
  return day.timings[PRAYER_NAMES[PRAYER_NAMES.indexOf(prayer) + 1]];
}

export function buildPrayerWindows(prayerTimes?: PrayerTimesResponse | null, now: Date = new Date()): PrayerWindow[] {
  if (!prayerTimes) return [];

  const starts = AZAN_PRAYER_ORDER.map((prayer) => ({
    prayer,
    label: prayerTimes.timings[prayer].label,
    time: prayerTimes.timings[prayer].time,
    date: new Date(prayerTimes.timings[prayer].timestamp),
  }));

  const nowMs = now.getTime();
  return starts.flatMap((entry): PrayerWindow[] => {
    const limit = prayerEnd(prayerTimes, entry.prayer);
    if (!limit) return [];
    const end = new Date(limit.timestamp), endTime = limit.time;
    if (!(end > entry.date)) return [];

    const isCurrent = nowMs >= entry.date.getTime() && nowMs < end.getTime();
    const isNext = entry.date.getTime() > nowMs && !starts.some((candidate) => {
      if (candidate.date.getTime() <= nowMs) return false;
      return candidate.date.getTime() < entry.date.getTime();
    });

    return [{
      prayer: entry.prayer,
      label: entry.label,
      start: entry.date,
      end,
      startTime: entry.time,
      endTime,
      displayStart: formatPrayerTime12h(entry.time),
      displayEnd: formatPrayerTime12h(endTime),
      status: isCurrent ? 'active' : entry.date.getTime() > nowMs ? 'before' : 'ended',
      remainingSeconds: Math.max(0, Math.floor(((isCurrent ? end : entry.date).getTime() - nowMs) / 1000)),
      isCurrent,
      isNext,
      endsTomorrow: entry.prayer === 'isha',
    }];
  });
}

export function getCurrentOrNextPrayer(prayerTimes?: PrayerTimesResponse | null, now: Date = new Date()): PrayerWindow | null {
  const windows = buildPrayerWindows(prayerTimes, now);
  const current = windows.find((window) => window.isCurrent);
  if (current) return current;
  const next = windows.find((window) => window.start.getTime() > now.getTime());
  if (next) return { ...next, isNext: true };
  return null;
}

export function formatRemaining(target?: Date | null, now: Date = new Date()): string {
  if (!target) return '--:--';
  const totalSeconds = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

interface PrayerTimeFormatOptions {
  banglaDigits?: boolean;
  padHour?: boolean;
}

function toBanglaDigits(value: string): string {
  const digits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return value.replace(/\d/g, (digit) => digits[Number(digit)] ?? digit);
}

export function formatPrayerTime12h(time: string, options: PrayerTimeFormatOptions = {}): string {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return '--:--';
  const [rawHours, rawMinutes] = time.split(':').map(Number);
  const hours = Number.isFinite(rawHours) ? rawHours : 0;
  const minutes = Number.isFinite(rawMinutes) ? rawMinutes : 0;
  const period = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 || 12;
  const hourText = options.padHour ? String(displayHours).padStart(2, '0') : String(displayHours);
  const value = `${hourText}:${String(minutes).padStart(2, '0')} ${period}`;
  return options.banglaDigits ? toBanglaDigits(value) : value;
}
