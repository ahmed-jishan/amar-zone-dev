'use client'

import { useId } from 'react'
import { CalendarRange } from 'lucide-react'
import type { Language } from '@/lib/types'
import { scheduleDateLabel, ScheduleTotals, useMoneySchedule } from './UpcomingMoneyTimeline'

export default function CashflowForecast({ language }: { language: Language }) {
  const { today, end, inWindow } = useMoneySchedule(true)
  const heading = useId()
  const bn = language === 'bn'
  return <section aria-labelledby={heading} className="space-y-3 rounded-[var(--mon-radius-xl)] border border-[var(--mon-border)] bg-[var(--mon-surface-1)] p-4 text-[var(--mon-text-1)]">
    <header className="flex items-start gap-3">
      <div className="grid size-11 shrink-0 place-items-center rounded-[var(--mon-radius-md)] border border-[var(--mon-gold-glow)] bg-[var(--mon-gold-bg)] text-[var(--mon-gold)]"><CalendarRange aria-hidden="true" size={21} /></div>
      <div className="min-w-0">
        <h2 id={heading} className="text-lg font-extrabold">{bn ? 'মাস শেষের নগদ প্রবাহের হিসাব' : 'Month-end cashflow estimate'}</h2>
        <p className="mt-0.5 text-sm text-[var(--mon-text-2)]"><time dateTime={today}>{scheduleDateLabel(today, language)}</time> {'–'} <time dateTime={end}>{scheduleDateLabel(end, language)}</time></p>
      </div>
    </header>
    <p className="text-sm text-[var(--mon-text-2)]">{bn ? 'সব ওয়ালেটের নির্ধারিত আয় ও ব্যয়ের হিসাব। মেয়াদ পেরোনো কিস্তি ও অনির্ধারিত লেনদেন এতে নেই। এটি মাস শেষের ব্যালান্স নয়।' : 'Scheduled income and expenses only, across all wallets. Excludes overdue and unscheduled activity. This is not a projected wallet balance.'}</p>
    {inWindow.length > 0 ? <ScheduleTotals items={inWindow} language={language} /> : <p className="text-sm text-[var(--mon-text-2)]">
      {bn ? 'মাসের বাকি সময়ে কোনো কিস্তি নির্ধারিত নেই।' : 'No occurrences scheduled for the rest of this month.'}
    </p>}
  </section>
}
