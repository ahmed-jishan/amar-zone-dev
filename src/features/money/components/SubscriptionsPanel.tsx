'use client'

import { useId } from 'react'
import { Receipt } from 'lucide-react'
import type { Language, Subscription } from '@/lib/types'
import { SchedulePlanRows } from './RecurringManager'
import { scheduleDateLabel, ScheduleTotals, useMoneySchedule } from './UpcomingMoneyTimeline'

export default function SubscriptionsPanel({ language, onAdd, onCreateTask }: {
  language: Language; onAdd: () => void; onCreateTask: (subscription: Subscription) => void
}) {
  const { wallets, subscriptions, today, end, overdue, inWindow } = useMoneySchedule()
  const heading = useId()
  const bn = language === 'bn'
  const plannedBills = inWindow.filter(item => item.kind === 'subscription')
  const overdueBills = overdue.filter(item => item.kind === 'subscription')

  return <section aria-labelledby={heading} className="space-y-4 rounded-[var(--mon-radius-xl)] border border-[var(--mon-border)] bg-[var(--mon-surface-1)] p-4 text-[var(--mon-text-1)]">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <div className="grid size-11 shrink-0 place-items-center rounded-[var(--mon-radius-md)] border border-[var(--mon-gold-glow)] bg-[var(--mon-gold-bg)] text-[var(--mon-gold)]"><Receipt aria-hidden="true" size={21} /></div>
        <div className="min-w-0">
          <h2 id={heading} className="text-lg font-extrabold">{bn ? 'বিল ও সাবস্ক্রিপশন' : 'Bills and subscriptions'}</h2>
          <p className="mt-0.5 text-sm text-[var(--mon-text-2)]">{bn ? 'সব ওয়ালেটের বিল পরিকল্পনা' : 'Bill plans across all wallets'}</p>
        </div>
      </div>
      <button type="button" className="mon-studio-primary" onClick={onAdd}>{bn ? 'বিল যোগ করুন' : 'Add bill'}</button>
    </header>
    <div className="space-y-2 border-b border-[var(--mon-border)] pb-4">
      <h3 className="text-sm font-bold">{bn ? '৩০ ক্যালেন্ডার দিনের বিল' : 'Bills planned for 30 calendar days'}</h3>
      <p className="text-sm text-[var(--mon-text-2)]"><time dateTime={today}>{scheduleDateLabel(today, language)}</time> {'–'} <time dateTime={end}>{scheduleDateLabel(end, language)}</time></p>
      {plannedBills.length > 0 ? <ScheduleTotals items={plannedBills} language={language} outgoingOnly /> : <p className="text-sm text-[var(--mon-text-2)]">{bn ? 'এই সময়ে কোনো বিল নির্ধারিত নেই।' : 'No bills scheduled in this window.'}</p>}
      {overdueBills.length > 0 && <p className="text-sm font-semibold text-[var(--mon-text-2)]">{bn ? `মেয়াদ পেরোনো ${overdueBills.length.toLocaleString('bn-BD')}টি বিল তালিকায় আছে, মোটে নেই।` : `${overdueBills.length} overdue ${overdueBills.length === 1 ? 'bill is' : 'bills are'} listed below, outside this total.`}</p>}
    </div>
    <SchedulePlanRows plans={subscriptions} items={[...overdueBills, ...plannedBills]} wallets={wallets} today={today} language={language} onCreateTask={onCreateTask} />
  </section>
}
