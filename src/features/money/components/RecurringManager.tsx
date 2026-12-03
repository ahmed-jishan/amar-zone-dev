'use client'

import { useId, useState } from 'react'
import { Repeat } from 'lucide-react'
import { DurableStorageError } from '@/lib/store/durablePersist'
import type { Language, Subscription, Wallet } from '@/lib/types'
import { validDate } from '../ledger'
import type { ScheduleItem } from '../recurring'
import { useMoneyStore } from '../store/moneyStore'
import { AddRecurringTemplateModal } from './AddSubscriptionModal'
import {
  cycleName, formatScheduleAmount, planAccount, planDate, planTitle, scheduleDateLabel, scheduleError,
  ScheduleAccountLine, ScheduleActions, ScheduleReviewDialog, useMoneySchedule, type MoneyPlan, type ScheduleReview,
} from './UpcomingMoneyTimeline'

export default function RecurringManager({ language }: { language: Language }) {
  const { recurringTemplates, wallets, today, overdue, inWindow } = useMoneySchedule()
  const [showForm, setShowForm] = useState(false)
  const heading = useId()
  const bn = language === 'bn'
  return <section aria-labelledby={heading} className="space-y-4 rounded-[var(--mon-radius-xl)] border border-[var(--mon-border)] bg-[var(--mon-surface-1)] p-4 text-[var(--mon-text-1)]">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <div className="grid size-11 shrink-0 place-items-center rounded-[var(--mon-radius-md)] border border-[var(--mon-gold-glow)] bg-[var(--mon-gold-bg)] text-[var(--mon-gold)]"><Repeat aria-hidden="true" size={21} /></div>
        <div className="min-w-0">
          <h2 id={heading} className="text-lg font-extrabold">{bn ? 'নিয়মিত পরিকল্পনা' : 'Recurring plans'}</h2>
          <p className="mt-0.5 text-sm text-[var(--mon-text-2)]">{bn ? 'পরিকল্পনা খুললে টাকা যোগ বা বিয়োগ হয় না। নির্ধারিত কিস্তি আলাদা করে যাচাই ও রেকর্ড করুন।' : 'Nothing posts automatically. Review and log each due occurrence on its own.'}</p>
        </div>
      </div>
      <button type="button" className="mon-studio-primary" onClick={() => setShowForm(true)}>{bn ? 'পরিকল্পনা যোগ করুন' : 'Add recurring plan'}</button>
    </header>
    <SchedulePlanRows plans={recurringTemplates} items={[...overdue, ...inWindow]} wallets={wallets} today={today} language={language} />
    {showForm && <AddRecurringTemplateModal language={language} onClose={() => setShowForm(false)} />}
  </section>
}

export function SchedulePlanRows({ plans, items, wallets, today, language, onCreateTask }: {
  plans: readonly MoneyPlan[]; items: readonly ScheduleItem[]; wallets: readonly Wallet[]; today: string; language: Language
  onCreateTask?: (subscription: Subscription) => void
}) {
  const [review, setReview] = useState<ScheduleReview | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const bn = language === 'bn'
  const sortByDate = (a: MoneyPlan, b: MoneyPlan) => planDate(a).localeCompare(planDate(b))
  const active = plans.filter(plan => plan.status === 'active').sort(sortByDate)
  const paused = plans.filter(plan => plan.status === 'paused').sort(sortByDate)
  const key = (plan: MoneyPlan) => `${'billingCycle' in plan ? 'bill' : 'recurring'}:${plan.id}`
  const heads = new Map(items.filter(item => item.isNext && item.isDue).map(item => [key(item.source), item]))

  function manage(plan: MoneyPlan, action: 'status' | 'task') {
    setError('')
    setStatus('')
    const store = useMoneyStore.getState()
    const isBill = 'billingCycle' in plan
    const live = (isBill ? store.subscriptions : store.recurringTemplates).find(source => source.id === plan.id)
    if (live !== plan) return setError(bn ? 'পরিকল্পনাটি বদলেছে। আবার দেখে নিন।' : 'This plan changed. Review the current details.')
    if (action === 'task') {
      if (!isBill || !onCreateTask) return
      if (!validDate(plan.nextBillingDate)) return setError(bn ? 'টাস্ক তৈরির জন্য সঠিক নির্ধারিত তারিখ দরকার।' : 'A valid bill date is needed to create a task.')
      try { onCreateTask(plan) } catch (reason) {
        if (!(reason instanceof DurableStorageError)) throw reason
        setError(scheduleError(reason.message, language))
      }
      return
    }
    const resume = plan.status === 'paused'
    const reason = isBill
      ? (resume ? store.resumeSubscription(plan.id) : store.pauseSubscription(plan.id))
      : (resume ? store.resumeRecurringTemplate(plan.id) : store.pauseRecurringTemplate(plan.id))
    if (reason) return setError(scheduleError(reason, language))
    setStatus(resume ? (bn ? 'পরিকল্পনা আবার চালু হয়েছে।' : 'Plan resumed.') : (bn ? 'পরিকল্পনা বিরতিতে আছে।' : 'Plan paused.'))
  }

  function showReview(next: ScheduleReview) {
    setError('')
    setStatus('')
    setReview(next)
  }

  return <div className="space-y-4">
    <p role="status" className={status ? 'text-sm' : 'sr-only'}>{status}</p>
    {error && <p role="alert" className="rounded-[var(--mon-radius-md)] border border-[var(--mon-expense-glow)] bg-[var(--mon-expense-bg)] p-3 text-sm">{error}</p>}
    {[{ label: bn ? 'চালু' : 'Active', rows: active }, { label: bn ? 'বিরতিতে' : 'Paused', rows: paused }].map(({ label, rows }) => rows.length > 0 && (
      <div key={label} className="space-y-2">
        <h3 className="text-sm font-bold text-[var(--mon-text-2)]">{label} ({rows.length.toLocaleString(bn ? 'bn-BD' : 'en-BD')})</h3>
        <ul className="space-y-2">
          {rows.map(plan => {
            const isBill = 'billingCycle' in plan
            const date = planDate(plan)
            const title = planTitle(plan, language)
            const next = heads.get(key(plan))
            const { wallet, currency } = planAccount(plan, wallets)
            const resumed = plan.status === 'active'
            const type = isBill ? 'expense' : plan.type
            return <li key={key(plan)} className="rounded-[var(--mon-radius-lg)] border border-[var(--mon-border)] bg-[var(--mon-surface-2)] p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <h4 className="min-w-0 font-bold [overflow-wrap:anywhere]">{title}</h4>
                <p className="min-w-0 text-sm font-extrabold tabular-nums [overflow-wrap:anywhere]">{formatScheduleAmount(plan.amount, currency, language, type)}</p>
              </div>
              <p className="mt-1 text-sm text-[var(--mon-text-2)]">
                {cycleName(isBill ? plan.billingCycle : plan.interval, language)} · {bn ? 'পরবর্তী:' : 'Next:'} <time dateTime={validDate(date) ? date : undefined}>{scheduleDateLabel(date, language)}</time>
                {next && date < today && (bn ? ' · মেয়াদ পেরিয়েছে' : ' · Overdue')}
                {next && date === today && (bn ? ' · আজ নির্ধারিত' : ' · Due today')}
              </p>
              <ScheduleAccountLine wallet={wallet} language={language} />
              <div className="mt-3 flex flex-wrap gap-2">
                <ScheduleActions plan={plan} item={next} wallet={wallet} language={language} onReview={showReview} />
                {onCreateTask && isBill && <button type="button" className="mon-studio-action" onClick={() => manage(plan, 'task')}>{bn ? 'টাস্ক তৈরি করুন' : 'Create task'}</button>}
                <button type="button" className="mon-studio-action" onClick={() => manage(plan, 'status')}>
                  {resumed ? (bn ? 'বিরতি দিন' : 'Pause') : (bn ? 'আবার চালু করুন' : 'Resume')}
                </button>
                <button type="button" className="mon-studio-action !text-[var(--mon-expense)]" onClick={() => showReview({ action: 'delete', plan })}>{bn ? 'মুছুন' : 'Delete'}</button>
              </div>
            </li>
          })}
        </ul>
      </div>
    ))}
    {active.length === 0 && paused.length === 0 && <p className="rounded-[var(--mon-radius-lg)] bg-[var(--mon-surface-2)] p-4 text-sm text-[var(--mon-text-2)]">
      {onCreateTask ? (bn ? 'এখনও কোনো চালু বা বিরতিতে থাকা বিল নেই।' : 'No active or paused bills yet.') : (bn ? 'এখনও কোনো নিয়মিত পরিকল্পনা নেই।' : 'No recurring plans yet.')}
    </p>}
    {review && <ScheduleReviewDialog review={review} wallets={wallets} language={language} onDismiss={() => setReview(null)} onSave={message => { setStatus(message); setReview(null) }} />}
  </div>
}
