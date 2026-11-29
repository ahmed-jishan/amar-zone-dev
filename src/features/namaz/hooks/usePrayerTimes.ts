import { useEffect, useMemo, useState } from 'react';
import { usePrefsStore } from '../store/prefsStore';
import { formatLocalDateKey, zonedDateKey } from '../utils/dateHelpers';
import { prayerScheduleFor, validTimezone } from '../utils/prayerTimesApi';

// Only the leaf that displays a countdown subscribes. Align to the next minute/second.
export function usePrayerClock(interval = 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number;
    const tick = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const time = new Date();
      setNow(time);
      timer = window.setTimeout(tick, interval - +time % interval);
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', tick); };
  }, [interval]);
  return now;
}

export function usePrayerTimes(dayCount = 2) {
  const location = usePrefsStore(s => s.location);
  const method = usePrefsStore(s => s.calculationMethod);
  const madhab = usePrefsStore(s => s.madhab);
  const timezone = location.timezone;
  const dateAt = useMemo(() => validTimezone(timezone) ? (now: Date) => zonedDateKey(now, timezone) : formatLocalDateKey, [timezone]);
  const date = dateAt(new Date());
  const [, setDay] = useState(date);
  useEffect(() => {
    let timer: number;
    const refresh = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const next = new Date();
      setDay(dateAt(next));
      timer = window.setTimeout(refresh, 60_000 - +next % 60_000);
    };
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearTimeout(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [dateAt]);

  return useMemo(() => prayerScheduleFor(location, method, madhab, date, dayCount), [location, date, method, madhab, dayCount]);
}
