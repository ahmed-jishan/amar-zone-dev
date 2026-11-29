import { PRAYER_NAMES, PRAYER_NAME_LABELS } from '../constants/prayerNames';
import type { ConfigurablePrayerName, PrayerTimePreference } from '../store/prefsStore';
import type { PrayerTimesResponse } from '../types/prayer.types';
import { buildPrayerDate, formatPrayerTime12h, prayerEnd } from './prayerSchedule';
import { zoneFormats } from './dateHelpers';

export const CONFIGURABLE_PRAYERS = PRAYER_NAMES;
export const PRAYER_CONFIG_LABELS = Object.fromEntries(PRAYER_NAMES.map(name => [name, PRAYER_NAME_LABELS[name].en])) as Record<ConfigurablePrayerName, string>;

export function computePrayerTimeConfig(day: PrayerTimesResponse, prayer: ConfigurablePrayerName, pref: PrayerTimePreference) {
  const entry = day.timings[prayer];
  const start = Date.parse(entry.timestamp), end = Date.parse(prayerEnd(day, prayer)?.timestamp ?? '');
  const configured = (mode: string, fixed: string, offset: number, base: number) => mode === 'fixed'
    ? +buildPrayerDate(fixed, new Date(base), day.timezone)
    : mode === 'offset' && Number.isInteger(offset) && offset >= 0 && offset <= 180 ? base + offset * 60_000 : NaN;
  const azan = configured(pref.azanMode, pref.azanFixedTime, pref.azanOffsetMinutes, start);
  const azanAt = azan >= start && azan < end ? azan : null;
  const jamat = azanAt === null ? NaN : configured(pref.jamatMode, pref.jamatFixedTime, pref.jamatOffsetMinutes, azanAt);
  const jamatAt = jamat >= azan && jamat < end ? jamat : null;
  const errors: string[] = [];
  if (azanAt === null) errors.push('No Azan alarm: choose a time within this prayer window.');
  else if (jamatAt === null) errors.push('Choose a Jamat time after Azan and before the window ends.');
  const wall = (at: number | null) => at === null ? '--:--' : zoneFormats(day.timezone).clock.format(at);
  const azanTime = wall(azanAt), jamatTime = wall(jamatAt);
  return { azanAt, jamatAt, azanTime, jamatTime, errors, prayerStartDisplay: formatPrayerTime12h(entry.time),
    azanDisplay: formatPrayerTime12h(azanTime), jamatDisplay: formatPrayerTime12h(jamatTime) };
}
