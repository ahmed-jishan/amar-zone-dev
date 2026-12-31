'use client'

import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { PRAYER_NAMES, PRAYER_NAME_LABELS } from '@/features/namaz/constants/prayerNames'
import { usePrayerClock, usePrayerTimes } from '@/features/namaz/hooks/usePrayerTimes'
import { getCompletedPrayerCount, getPrayerStatusFromLog, useLogsStore } from '@/features/namaz/store/logsStore'
import { usePrefsStore } from '@/features/namaz/store/prefsStore'
import { prayerOverview } from '@/features/namaz/utils/prayerOverview'
import { formatPrayerTime12h } from '@/features/namaz/utils/prayerSchedule'
import { parseLocalDateKey, shiftDateKey } from '@/features/namaz/utils/dateHelpers'
import { calculateCurrentStreak } from '@/features/namaz/utils/streakCalculator'
import { useSettingsStore } from '@/features/settings/store/settingsStore'

const statusLabels = {
  en: { pending: 'Unmarked', onTime: 'On time', jamaat: 'Jamaat', late: 'Late', missed: 'Missed' },
  bn: { pending: 'বাকি', onTime: 'সময়মতো', jamaat: 'জামাতে', late: 'দেরিতে', missed: 'কাজা' },
}

export default function NamazPulseCard() {
  const language = useSettingsStore(s => s.language)
  const logs = useLogsStore(s => s.logs)
  const { data, days, date, error } = usePrayerTimes()
  const now = usePrayerClock()
  const preferences = usePrefsStore(s => s.prayerTimePreferences)
  const { current, next } = prayerOverview(days, data?.timezone, now, preferences)
  const bn = language === 'bn'
  const locale = bn ? 'bn-BD' : 'en-GB'
  const number = (n: number) => n.toLocaleString(locale)
  const minutesLeft = next ? Math.max(0, Math.ceil((Date.parse(next.timestamp) - +now) / 60_000)) : 0
  const hoursLeft = Math.floor(minutesLeft / 60)
  const count = getCompletedPrayerCount(logs[date])
  const streak = calculateCurrentStreak(logs, parseLocalDateKey(date))

  return <Link prefetch={false} href={data ? '/namaz/' : '/namaz/?panel=preferences'} className="today-card hm-glass-card block text-left">
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="card-title">{bn ? 'নামাজ' : 'Prayer'}</h2>
      <span className="text-xs" style={{ color: 'var(--hm-muted)' }}>{number(count)}/{number(5)} {bn ? 'আদায়' : 'prayed'}{streak > 0 && ` · ${number(streak)} ${bn ? 'দিন টানা' : 'day streak'}`}</span>
    </div>
    <div className="mt-3 mb-3">
      {next && data ? <>
        {current && <p className="text-xs mb-1" style={{ color: 'var(--hm-green)' }}>{bn ? 'এখন চলছে' : 'Now'}: <strong>{PRAYER_NAME_LABELS[current.prayer][language]}</strong> · {bn ? `${formatPrayerTime12h(current.endTime, { banglaDigits: true })} পর্যন্ত` : `until ${current.displayEnd}`}</p>}
        <div className="next-prayer-label">{bn ? 'পরের আজান' : 'Next Azan'}: {PRAYER_NAME_LABELS[next.name][language]}</div>
        <p className="next-prayer-time">{formatPrayerTime12h(next.time, { banglaDigits: bn })} <span className="text-xs">{data.timezone}</span></p>
        <p className="text-xs" style={{ color: 'var(--hm-muted)' }}>{hoursLeft > 0 && `${number(hoursLeft)} ${bn ? 'ঘণ্টা' : 'hr'} `}{number(minutesLeft % 60)} {bn ? 'মিনিট বাকি' : 'min left'}</p>
      </> : <p className="text-sm">{bn ? 'সময়সূচি নেই। নামাজের লোকেশন ও সময় অঞ্চল দেখুন।' : error || 'No upcoming prayer time available.'} <ChevronRight className="inline" size={14} /></p>}
    </div>
    <div className="prayer-dots-row">
      {PRAYER_NAMES.map(name => {
        const status = getPrayerStatusFromLog(logs[date], name)
        return <div className="prayer-dot-item" key={name}>
          <span className="prayer-dot" style={{ backgroundColor: status === 'pending' ? 'var(--hm-muted)' : status === 'missed' ? 'var(--hm-red)' : 'var(--hm-green)' }} />
          <span className="prayer-dot-label">{PRAYER_NAME_LABELS[name][language]}</span>
          <span className="prayer-dot-status">{statusLabels[language][status]}</span>
        </div>
      })}
    </div>
    <div className="mt-3 pt-2 flex gap-2 border-t" style={{ borderColor: 'var(--hm-border)' }} aria-label={bn ? 'গত সাত দিন' : 'Last seven days'}>
      {Array.from({ length: 7 }, (_, i) => {
        const key = shiftDateKey(date, i - 6)
        const completed = getCompletedPrayerCount(logs[key])
        return <div key={key} className="flex-1 text-center text-[12px]" aria-label={`${key}: ${number(completed)}/${number(5)}`}>
          <div className="h-1 rounded my-1" style={{ background: 'var(--hm-green)', opacity: completed ? completed / 5 : 0.1 }} />
          {parseLocalDateKey(key).toLocaleDateString(locale, { weekday: 'short' })}
        </div>
      })}
    </div>
  </Link>
}
