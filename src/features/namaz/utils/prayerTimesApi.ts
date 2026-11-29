import { CalculationMethod, Coordinates, HighLatitudeRule, Madhab, PrayerTimes } from 'adhan';
import { PRAYER_NAMES, PRAYER_NAME_LABELS } from '../constants/prayerNames';
import type { CanonicalPrayerTimes, Madhab as PrayerMadhab, PrayerLocation, PrayerTimesRequest, PrayerTimesResponse } from '../types/prayer.types';
import { shiftDateKey, zonedDateKey, zoneFormats } from './dateHelpers';

// These are the IDs already stored by our method picker, not AlAdhan API IDs.
const methods: Record<number, () => ReturnType<typeof CalculationMethod.Karachi>> = {
  1: CalculationMethod.MuslimWorldLeague, 2: CalculationMethod.NorthAmerica,
  3: CalculationMethod.Egyptian, 4: CalculationMethod.UmmAlQura, 5: CalculationMethod.Karachi,
};

export function validCoordinates(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90 && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}

export function hasPrayerLocation(location: PrayerLocation): boolean {
  return (location?.source === 'manual' || location?.source === 'device') && validCoordinates(location.latitude, location.longitude);
}

export function validTimezone(zone: unknown): zone is string {
  if (typeof zone !== 'string' || !zone.trim()) return false;
  try { zoneFormats(zone); return true; } catch { return false; }
}

export function calculatePrayerDay(input: PrayerTimesRequest): PrayerTimesResponse {
  const { latitude, longitude, timezone, date, method, madhab } = input;
  if (!validCoordinates(latitude, longitude) || !validTimezone(timezone)) throw new Error('Check your prayer coordinates and time zone.');
  if (!Object.hasOwn(methods, method) || !['shafi', 'hanafi'].includes(madhab)) throw new Error('Select a supported calculation method and madhab.');
  const params = methods[method]();
  params.madhab = madhab === 'hanafi' ? Madhab.Hanafi : Madhab.Shafi;
  const hijri = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', calendar: 'islamic-umalqura', day: 'numeric', month: 'long', year: 'numeric' });
  const hasHijri = hijri.resolvedOptions().calendar === 'islamic-umalqura';
  if (method === 4) {
    if (!hasHijri) throw new Error('Umm al-Qura calendar unavailable on this device.');
    // The Hijri date advances at sunset. adhan documents a 120-minute Isha on Ramadan nights instead of 90.
    const eveningDate = new Date(`${shiftDateKey(date, 1)}T12:00:00Z`);
    if (hijri.formatToParts(eveningDate).some(p => p.type === 'month' && p.value === 'Ramadan')) params.adjustments.isha = 30;
  }
  const coordinates = new Coordinates(latitude, longitude);
  params.highLatitudeRule = HighLatitudeRule.recommended(coordinates);
  const calculate = (offset: number) => {
    const [y, m, d] = shiftDateKey(date, offset).split('-').map(Number);
    // adhan reads *local calendar fields* as input and returns absolute UTC instants.
    return new PrayerTimes(coordinates, new Date(y, m - 1, d, 12), params);
  };
  let times = calculate(0);
  const solarDay = zonedDateKey(times.dhuhr, timezone);
  if (solarDay !== date) times = calculate(solarDay > date ? -1 : 1); // Political date line, e.g. Samoa.
  const epochs = [times.fajr, times.sunrise, times.dhuhr, times.asr, times.maghrib, times.isha];
  if (zonedDateKey(times.dhuhr, timezone) !== date || epochs.some((t, i) => !Number.isFinite(+t) || (i > 0 && t <= epochs[i - 1]))) {
    throw new Error('No reliable prayer times for this date and location. Consult your local mosque.');
  }
  const { clock } = zoneFormats(timezone);
  const timings = Object.fromEntries(PRAYER_NAMES.map(name => [name, {
    name, label: PRAYER_NAME_LABELS[name].bn, time: clock.format(times[name]), timestamp: times[name].toISOString(),
  }])) as CanonicalPrayerTimes;
  return {
    ...input, timings, readableDate: date, sunriseTimestamp: times.sunrise.toISOString(),
    hijriDate: hasHijri ? hijri.format(new Date(`${date}T12:00:00Z`)) : undefined,
    rawTimings: { Fajr: timings.fajr.time, Sunrise: clock.format(times.sunrise), Dhuhr: timings.dhuhr.time,
      Asr: timings.asr.time, Maghrib: timings.maghrib.time, Isha: timings.isha.time },
  };
}

export function calculatePrayerDays(input: PrayerTimesRequest, count: number) {
  const days: PrayerTimesResponse[] = [];
  for (let i = 0; i < count; i++) {
    try {
      const day = calculatePrayerDay({ ...input, date: shiftDateKey(input.date, i) });
      if (i) days[i - 1].nextFajr = day.timings.fajr;
      days.push(day);
    } catch (error) {
      if (!i) throw error;
      break; // Never substitute a previous day when a later day cannot be calculated.
    }
  }
  return days;
}

export function prayerScheduleFor(location: PrayerLocation, method: number, madhab: PrayerMadhab, date: string, count = 2) {
  let days: PrayerTimesResponse[] = [];
  let data: PrayerTimesResponse | null = null;
  let error: string | null = null;
  if (!hasPrayerLocation(location) || !validTimezone(location.timezone)) error = 'Set a location and time zone in Namaz preferences.';
  else {
    const input = { latitude: location.latitude, longitude: location.longitude, timezone: location.timezone, date, method, madhab };
    try {
      days = calculatePrayerDays(input, count);
      data = days[0] ?? null;
      if (data) {
        // Yesterday's Isha (or an offset from it) can still be in the future after civil midnight.
        try { days.unshift({ ...calculatePrayerDay({ ...input, date: shiftDateKey(date, -1) }), nextFajr: data.timings.fajr }); }
        catch { /* A missing previous solar day does not invalidate today's schedule. */ }
      }
    }
    catch (e) { error = e instanceof Error ? e.message : 'Prayer times unavailable.'; }
  }
  return { data, days, date, error };
}
