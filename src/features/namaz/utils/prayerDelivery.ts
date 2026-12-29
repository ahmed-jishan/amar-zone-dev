import type { PrayerAlarm } from '@/lib/native/azan';
import { formatPrayerTime12h } from './prayerSchedule';

export type BlockedPrayerChannels = PrayerAlarm['kind'][] | 'unknown';

type NativeDelivery = {
  state: 'android' | 'unconfirmed' | 'permission' | 'exact' | 'empty';
  alarms: PrayerAlarm[];
  blockedKinds: BlockedPrayerChannels;
};

export function readNativePrayerDelivery(requested: PrayerAlarm[], result: unknown): NativeDelivery {
  const unconfirmed: NativeDelivery = { state: 'unconfirmed', alarms: [], blockedKinds: [] };
  if (!result || typeof result !== 'object') return unconfirmed;
  const { status, count, armed, blockedKinds } = result as Record<string, unknown>;
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > requested.length) return unconfirmed;

  if (status === 'permission' || status === 'exact' || status === 'empty') {
    const empty = (value: unknown) => value === undefined || (Array.isArray(value) && value.length === 0);
    return count === 0 && empty(armed) && empty(blockedKinds) ? { ...unconfirmed, state: status } : unconfirmed;
  }
  if (status !== 'ready' && status !== 'channel') return unconfirmed;
  if (status === 'channel') unconfirmed.blockedKinds = 'unknown';
  if (!Array.isArray(armed) || !Array.isArray(blockedKinds) || count !== armed.length) return unconfirmed;

  const blocked = new Set<PrayerAlarm['kind']>();
  for (const kind of blockedKinds) {
    if ((kind !== 'azan' && kind !== 'reminder') || !requested.some(alarm => alarm.kind === kind)) return unconfirmed;
    blocked.add(kind);
  }
  if ((status === 'channel') !== (blocked.size > 0)) return unconfirmed;

  // A count or an ID alone cannot identify the registered instant after a plan changes.
  const byId = new Map(requested.map(alarm => [alarm.id, alarm]));
  const confirmed = new Set<string>();
  for (const item of armed) {
    const alarm = byId.get(item?.id);
    if (!alarm || alarm.time !== item.time || confirmed.has(alarm.id) || blocked.has(alarm.kind)) return unconfirmed;
    confirmed.add(alarm.id);
  }
  return { state: count ? 'android' : 'unconfirmed', alarms: requested.filter(alarm => confirmed.has(alarm.id)), blockedKinds: [...blocked] };
}

export function formatPrayerAlertTime(time: number, timezone: string | undefined, language: 'bn' | 'en') {
  if (!timezone || !Number.isFinite(time)) return null;
  try {
    const date = new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-GB', {
      timeZone: timezone, year: 'numeric', month: 'short', day: 'numeric',
    }).format(time);
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(time);
    return `${date}, ${formatPrayerTime12h(clock, { banglaDigits: language === 'bn' })}`;
  } catch {
    return null;
  }
}
