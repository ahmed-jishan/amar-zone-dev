'use client'

import { useEffect, useId, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowDownLeft, ArrowUpRight, CalendarClock } from 'lucide-react'
import type { Language, RecurringTemplate, Subscription, Wallet } from '@/lib/types'
import { cents, validDate } from '../ledger'
import { getUpcomingSchedule, type ScheduleItem } from '../recurring'
import { useMoneyStore } from '../store/moneyStore'
import { moneyLocale, todayISO, toLocalDateISO } from '../utils'
import { CATEGORY_META } from '../constants'
import MoneyDialog from './MoneyDialog'

export type MoneyPlan = Subscription | RecurringTemplate

const previewSize = 8
const base = BigInt(100)
const zero = BigInt(0)
const locale = (language: Language) => language === 'bn' ? 'bn-BD' : 'en-BD'
const isoCurrency = (value: string | undefined) => value && /^[A-Z]{3}$/.test(value) ? value : undefined

export function scheduleWindow(today: string, throughMonthEnd = false) {
  const start = new Date(`${today}T00:00:00`)
  const daysAhead = throughMonthEnd ? new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate() - start.getDate() + 1 : 30
  const end = new Date(start)
  end.setDate(start.getDate() + daysAhead - 1)
  return { start, end: toLocalDateISO(end), daysAhead }
}

export function useMoneySchedule(throughMonthEnd = false) {
  const wallets = useMoneyStore(state => state.wallets)
  const subscriptions = useMoneyStore(state => state.subscriptions)
  const recurringTemplates = useMoneyStore(state => state.recurringTemplates)
  const transactions = useMoneyStore(state => state.transactions)
  const [today, setToday] = useState(todayISO)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const tomorrow = new Date()
      tomorrow.setHours(24, 0, 0, 0)
      setToday(todayISO())
      timer = setTimeout(refresh, Math.max(1, tomorrow.getTime() - Date.now()))
    }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  return useMemo(() => {
    const { start, end, daysAhead } = scheduleWindow(today, throughMonthEnd)
    const items = getUpcomingSchedule({ recurringTemplates, subscriptions, wallets, transactions, fromDate: start, daysAhead })
    return {
      wallets, subscriptions, recurringTemplates, today, end,
      overdue: items.filter(item => item.isNext && item.date < today),
      inWindow: items.filter(item => item.date >= today && item.date <= end),
    }
  }, [wallets, subscriptions, recurringTemplates, transactions, today, throughMonthEnd])
}

export function planAccount(plan: MoneyPlan, wallets: readonly Wallet[]) {
  const candidate = wallets.find(wallet => wallet.id === plan.walletId)
  const currency = isoCurrency(candidate?.currency)
  return { wallet: currency ? candidate : undefined, currency }
}

export function planDate(plan: MoneyPlan) {
  return 'billingCycle' in plan ? plan.nextBillingDate : plan.nextDate
}

export function planTitle(plan: MoneyPlan, language: Language) {
  return 'billingCycle' in plan ? plan.name : plan.note || categoryName(plan.category, language)
}

export function categoryName(category: MoneyPlan['category'], language: Language) {
  return (language === 'bn' ? CATEGORY_META[category]?.labelBn : CATEGORY_META[category]?.labelEn) ?? category
}

export function cycleName(cycle: RecurringTemplate['interval'], language: Language) {
  return language === 'bn'
    ? { daily: 'দৈনিক', weekly: 'সাপ্তাহিক', monthly: 'মাসিক', yearly: 'বার্ষিক' }[cycle]
    : { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' }[cycle]
}

export function scheduleDateLabel(date: string, language: Language) {
  return validDate(date)
    ? new Date(`${date}T00:00:00Z`).toLocaleDateString(locale(language), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    : language === 'bn' ? 'তারিখ পাওয়া যায়নি' : 'Date unavailable'
}

function formatMinor(amount: bigint, currency: string | undefined, language: Language) {
  const units = (amount / base).toLocaleString(moneyLocale(currency ?? '', language === 'bn'))
  const fraction = (amount % base).toLocaleString(locale(language), { minimumIntegerDigits: 2, useGrouping: false })
  return `${units}.${fraction}${currency ? ` ${currency}` : ''}`
}

export function formatScheduleAmount(amount: number, currency: string | undefined, language: Language, type?: ScheduleItem['type']) {
  const minor = cents(amount)
  if (!(minor > 0)) return language === 'bn' ? 'পরিমাণ পাওয়া যায়নি' : 'Amount unavailable'
  return `${type === 'income' ? '+' : type === 'expense' ? '\u2212' : ''}${formatMinor(BigInt(minor), currency, language)}`
}

export function sumScheduleByCurrency(items: readonly ScheduleItem[]) {
  const totals = new Map<string, { incoming: bigint; outgoing: bigint }>()
  let uncounted = 0
  for (const item of items) {
    // A homogeneous set of current wallets is not a currency assignment for an old plan.
    const currency = item.walletId && item.walletId === item.source.walletId ? isoCurrency(item.currency) : undefined
    const minor = cents(item.amount)
    if (!currency || !(minor > 0)) {
      uncounted++
      continue
    }
    const total = totals.get(currency) ?? { incoming: zero, outgoing: zero }
    total[item.type === 'income' ? 'incoming' : 'outgoing'] += BigInt(minor)
    totals.set(currency, total)
  }
  return { totals: [...totals].sort(([a], [b]) => a.localeCompare(b)), uncounted }
}

export function ScheduleTotals({ items, language, outgoingOnly = false }: {
  items: readonly ScheduleItem[]; language: Language; outgoingOnly?: boolean
}) {
  const bn = language === 'bn'
  const { totals, uncounted } = sumScheduleByCurrency(items)
  return (
    <div className="space-y-2">
      {totals.map(([currency, total]) => (
        <dl key={currency} className={`grid gap-2 ${outgoingOnly ? '' : 'grid-cols-2'}`}>
          {!outgoingOnly && <Total label={bn ? 'আসবে' : 'Incoming'} value={formatMinor(total.incoming, currency, language)} incoming />}
          <Total label={bn ? 'যাবে' : 'Outgoing'} value={formatMinor(total.outgoing, currency, language)} />
        </dl>
      ))}
      {uncounted > 0 && <p className="text-sm text-[var(--mon-text-2)]">
        {bn ? `${uncounted.toLocaleString(locale(language))}টি কিস্তি মোটে নেই: মুদ্রা নির্ধারিত নয় বা পরিমাণ পাওয়া যায়নি।` : `${uncounted} ${uncounted === 1 ? 'occurrence is' : 'occurrences are'} excluded from totals: currency not assigned or amount unavailable.`}
      </p>}
    </div>
  )
}

function Total({ label, value, incoming = false }: { label: string; value: string; incoming?: boolean }) {
  const Icon = incoming ? ArrowDownLeft : ArrowUpRight
  return <div className="min-w-0 rounded-[var(--mon-radius-lg)] border border-[var(--mon-border)] bg-[var(--mon-surface-2)] px-3 py-2.5">
    <dt className="flex items-center gap-1.5 text-xs font-semibold text-[var(--mon-text-2)]">
      <Icon aria-hidden="true" size={15} className={incoming ? 'text-[var(--mon-income)]' : 'text-[var(--mon-expense)]'} />{label}
    </dt>
    <dd className="mt-1 text-base font-extrabold tabular-nums text-[var(--mon-text-1)] [overflow-wrap:anywhere]">{value}</dd>
  </div>
}

export type ScheduleReview =
  | { action: 'record'; item: ScheduleItem; wallet: Wallet }
  | { action: 'skip'; item: ScheduleItem }
  | { action: 'bind' | 'delete'; plan: MoneyPlan }

const recordLabel = (type: ScheduleItem['type'], language: Language) => type === 'income'
  ? language === 'bn' ? 'পেয়েছি হিসেবে লিখুন' : 'Log as received'
  : language === 'bn' ? 'পরিশোধ হিসেবে লিখুন' : 'Log as paid'

export function ScheduleActions({ plan, item, wallet, language, onReview }: {
  plan: MoneyPlan; item?: ScheduleItem; wallet?: Wallet; language: Language
  onReview: (review: ScheduleReview) => void
}) {
  const bn = language === 'bn'
  const due = item?.isNext && item.isDue ? item : undefined
  return <>
    {due && wallet && due.walletId === wallet.id && due.currency === wallet.currency && <button type="button" className="mon-studio-primary" onClick={() => onReview({ action: 'record', item: due, wallet })}>{recordLabel(due.type, language)}</button>}
    {!wallet && <button type="button" className="mon-studio-action" onClick={() => onReview({ action: 'bind', plan })}>{bn ? 'ওয়ালেট যুক্ত করুন' : 'Bind wallet'}</button>}
    {due && <button type="button" className="mon-studio-action" onClick={() => onReview({ action: 'skip', item: due })}>{bn ? 'এই কিস্তি বাদ দিন' : 'Skip occurrence'}</button>}
  </>
}

export function ScheduleAccountLine({ wallet, language }: { wallet?: Wallet; language: Language }) {
  const bn = language === 'bn'
  return <p className="mt-1 text-sm text-[var(--mon-text-2)] [overflow-wrap:anywhere]">
    {wallet ? `${wallet.name} (${wallet.currency})` : bn ? 'মুদ্রা নির্ধারিত নয় · ওয়ালেট যুক্ত নেই' : 'Currency not assigned · Wallet not assigned'}
  </p>
}

export function scheduleError(reason: string, language: Language) {
  return language === 'bn' ? `সংরক্ষণ নিশ্চিত হয়নি। ${reason}` : reason
}

export function ScheduleReviewDialog({ review, wallets, language, onDismiss, onSave }: {
  review: ScheduleReview; wallets: readonly Wallet[]; language: Language; onDismiss: () => void; onSave: (status: string) => void
}) {
  const bn = language === 'bn'
  const [walletId, setWalletId] = useState('')
  const [error, setError] = useState('')
  const plan = 'item' in review ? review.item.source : review.plan
  const title = planTitle(plan, language)
  const { currency } = planAccount(plan, wallets)
  const day = 'item' in review ? review.item.date : planDate(plan)
  const choices = review.action === 'bind' ? wallets.filter(wallet => isoCurrency(wallet.currency) && (!currency || currency === wallet.currency)) : []
  const chosen = choices.find(wallet => wallet.id === walletId)

  function confirm() {
    const store = useMoneyStore.getState()
    const liveWallet = (id: string) => store.wallets.find(wallet => wallet.id === id)
    const stale = bn ? 'এই পরিকল্পনা বা ওয়ালেট বদলেছে। বন্ধ করে আবার দেখে নিন।' : 'This plan or wallet changed. Close and review it again.'
    const isSameWallet = (before: Wallet) => {
      const live = liveWallet(before.id)
      return live?.currency === before.currency && live.name === before.name
    }
    if ('item' in review && (!review.item.isNext || !review.item.isDue || review.item.date > todayISO())) return setError(stale)
    let reason: string | null
    let status: string
    if (review.action === 'record') {
      if (!isSameWallet(review.wallet)) return setError(stale)
      reason = store.postScheduleItem(review.item, review.wallet.id)
      status = review.item.type === 'income' ? (bn ? 'আয় নথিভুক্ত হয়েছে।' : 'Income recorded.') : (bn ? 'পরিশোধ নথিভুক্ত হয়েছে।' : 'Payment recorded.')
    } else if (review.action === 'skip') {
      reason = store.skipScheduleItem(review.item)
      status = bn ? 'কিস্তিটি বাদ দেওয়া হয়েছে। ওয়ালেটের ব্যালান্স অপরিবর্তিত।' : 'Occurrence skipped. Wallet balances are unchanged.'
    } else {
      const subscription = 'billingCycle' in plan
      const current = (subscription ? store.subscriptions : store.recurringTemplates).find(source => source.id === plan.id)
      if (current !== plan) return setError(stale)
      if (review.action === 'bind') {
        if (!chosen || !isSameWallet(chosen)) return setError(stale)
        reason = subscription ? store.updateSubscription(plan.id, { walletId }) : store.updateRecurringTemplate(plan.id, { walletId })
        status = bn ? 'ওয়ালেট যুক্ত হয়েছে। ব্যালান্স অপরিবর্তিত।' : 'Wallet bound. Balances are unchanged.'
      } else {
        reason = subscription ? store.deleteSubscription(plan.id) : store.deleteRecurringTemplate(plan.id)
        status = bn ? 'পরিকল্পনাটি মুছে ফেলা হয়েছে।' : 'Plan deleted.'
      }
    }
    if (reason) return setError(scheduleError(reason, language))
    onSave(status)
  }

  const label = review.action === 'record' ? recordLabel(review.item.type, language)
    : review.action === 'skip' ? (bn ? 'কিস্তি বাদ দিন' : 'Skip occurrence')
      : review.action === 'bind' ? (bn ? 'ওয়ালেট যুক্ত করুন' : 'Bind wallet') : (bn ? 'পরিকল্পনা মুছুন' : 'Delete plan')
  const confirmClass = review.action === 'delete' ? 'mon-dialog-danger' : 'mon-dialog-primary'
  return <MoneyDialog kind="alert" title={label} subtitle={title} initialFocus="[data-schedule-cancel]" onDismiss={onDismiss}
    footer={<>
      {error && <p role="alert" className="max-h-24 basis-full overflow-auto rounded-[var(--mon-radius-md)] border border-[var(--mon-expense-glow)] bg-[var(--mon-expense-bg)] p-2 text-sm text-[var(--mon-text-1)]">{error}</p>}
      <button type="button" className="mon-dialog-neutral" data-schedule-cancel onClick={onDismiss}>{bn ? 'বাতিল' : 'Cancel'}</button>
      <button type="button" className={confirmClass} disabled={review.action === 'bind' && !chosen} onClick={confirm}>
        {review.action === 'record' ? (bn ? 'রেকর্ড নিশ্চিত করুন' : 'Confirm record') : label}
      </button>
    </>}>
    <dl className="space-y-2 rounded-[var(--mon-radius-lg)] border border-[var(--mon-border)] bg-[var(--mon-surface-2)] p-3 text-sm">
      <ReviewField label={bn ? 'পরিমাণ' : 'Amount'} value={formatScheduleAmount('item' in review ? review.item.amount : plan.amount, review.action === 'record' ? review.wallet.currency : currency, language)} />
      {!currency && review.action !== 'record' && <ReviewField label={bn ? 'মুদ্রা' : 'Currency'} value={bn ? 'নির্ধারিত নয়' : 'Not assigned'} />}
      <ReviewField label={bn ? 'নির্ধারিত তারিখ' : 'Due date'} value={scheduleDateLabel(day, language)} />
      {review.action === 'record' && <>
        <ReviewField label={bn ? 'রেকর্ডের তারিখ' : 'Record date'} value={scheduleDateLabel(review.item.date, language)} />
        <ReviewField label={bn ? 'ওয়ালেট' : 'Wallet'} value={`${review.wallet.name} (${review.wallet.currency})`} />
        <ReviewField label={bn ? 'ধরন' : 'Type'} value={review.item.type === 'income' ? (bn ? 'আয়' : 'Income') : (bn ? 'ব্যয়' : 'Expense')} />
        <ReviewField label={bn ? 'বিভাগ' : 'Category'} value={categoryName(plan.category, language)} />
        <ReviewField label={bn ? 'রেকর্ডের নোট' : 'Record note'} value={review.item.title} />
        {review.item.kind === 'recurring' && !!review.item.source.tags?.length && <ReviewField label={bn ? 'ট্যাগ' : 'Tags'} value={review.item.source.tags.join(', ')} />}
      </>}
    </dl>
    {review.action === 'bind' && <label className="mon-dialog-field mt-3">
      <span>{bn ? 'ওয়ালেট' : 'Wallet'}</span>
      <select value={walletId} onChange={event => { setWalletId(event.target.value); setError('') }}>
        <option value="">{bn ? 'ওয়ালেট বাছুন' : 'Choose a wallet'}</option>
        {choices.map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name} ({wallet.currency})</option>)}
      </select>
      {choices.length === 0 && <span className="text-sm text-[var(--mon-text-2)]">{bn ? 'ওয়ালেট টুলসে উপযুক্ত মুদ্রার ওয়ালেট যোগ করুন।' : 'Add a wallet with the right currency in Wallet Tools.'}</span>}
    </label>}
    <p className="mt-3 text-sm text-[var(--mon-text-2)]">
      {review.action === 'record' && (review.item.type === 'income'
        ? (bn ? 'ইতিমধ্যে পাওয়া টাকা আয় হিসেবে রেকর্ড হবে। এখান থেকে টাকা পাঠানো হয় না।' : 'Records money you already received as income. This does not transfer money.')
        : (bn ? 'ইতিমধ্যে দেওয়া টাকা ব্যয় হিসেবে রেকর্ড হবে। এখান থেকে বিল পরিশোধ করা হয় না।' : 'Records a payment you already made as an expense. This does not pay the bill.'))}
      {review.action === 'skip' && (bn ? 'শুধু এই কিস্তিটি বাদ যাবে। কোনো লেনদেন বা ব্যালান্স পরিবর্তন হবে না।' : 'Only this occurrence will be skipped. No transaction or balance change will be made.')}
      {review.action === 'bind' && (bn ? 'এই পরিকল্পনার ওয়ালেট ও মুদ্রা নির্ধারণ করুন। এখন কোনো টাকা যোগ বা বিয়োগ হবে না।' : 'Assign the wallet and currency for this plan. No money will be added or deducted now.')}
      {review.action === 'delete' && (bn ? 'রেকর্ড না হওয়া কিস্তিগুলো আর দেখাবে না। আগে রেকর্ড করা লেনদেন অপরিবর্তিত থাকবে।' : 'Unrecorded occurrences will be removed. Previously recorded transactions will stay in your ledger.')}
    </p>
  </MoneyDialog>
}

function ReviewField({ label, value }: { label: string; value: string }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
    <dt className="text-[var(--mon-text-2)]">{label}</dt>
    <dd className="min-w-0 font-semibold text-[var(--mon-text-1)] [overflow-wrap:anywhere]">{value}</dd>
  </div>
}

export default function UpcomingMoneyTimeline({ language }: { language: Language }) {
  const { wallets, today, end, overdue, inWindow } = useMoneySchedule()
  const [review, setReview] = useState<ScheduleReview | null>(null)
  const [status, setStatus] = useState('')
  const heading = useId()
  const bn = language === 'bn'
  const needsWallet = (item: ScheduleItem) => !item.walletId || !item.currency
  const openReview = (intent: ScheduleReview) => { setStatus(''); setReview(intent) }
  return (
    <section aria-labelledby={heading} className="space-y-4 rounded-[var(--mon-radius-xl)] border border-[var(--mon-border)] bg-[var(--mon-surface-1)] p-4 text-[var(--mon-text-1)]">
      <header className="flex items-start gap-3">
        <div className="grid size-11 shrink-0 place-items-center rounded-[var(--mon-radius-md)] border border-[var(--mon-gold-glow)] bg-[var(--mon-gold-bg)] text-[var(--mon-gold)]"><CalendarClock aria-hidden="true" size={21} /></div>
        <div className="min-w-0">
          <h2 id={heading} className="text-lg font-extrabold">{bn ? 'আসন্ন সময়সূচি' : 'Upcoming schedule'}</h2>
          <p className="text-sm text-[var(--mon-text-2)]">{bn ? 'আগামী ৩০ দিন' : 'Next 30 days'} · <time dateTime={today}>{scheduleDateLabel(today, language)}</time> {'–'} <time dateTime={end}>{scheduleDateLabel(end, language)}</time></p>
        </div>
      </header>
      <p className="text-sm text-[var(--mon-text-2)]">{bn ? 'সব ওয়ালেটের পরিকল্পনা। রেকর্ড না করা পর্যন্ত ব্যালান্স বদলাবে না। মেয়াদ পেরোনো কিস্তি মোটে নেই।' : 'Bills and income planned across all wallets. Your balance changes only when you log one. Overdue items are not in these totals.'}</p>
      <ScheduleTotals items={inWindow} language={language} />
      {(overdue.some(needsWallet) || inWindow.some(needsWallet)) && <p className="text-sm text-[var(--mon-text-2)]">{bn ? 'বিল বা নিয়মিত পরিকল্পনা থেকে ওয়ালেট যুক্ত করা যায়।' : 'Assign a wallet from Bills or Recurring plans.'}</p>}
      <p role="status" className={status ? 'text-sm text-[var(--mon-text-1)]' : 'sr-only'}>{status}</p>
      {overdue.length > 0 && <TimelineGroup items={overdue} language={language} wallets={wallets} onReview={openReview} title={bn ? 'মেয়াদ পেরিয়েছে' : 'Overdue'} />}
      {inWindow.length > 0
        ? <TimelineGroup items={inWindow} language={language} wallets={wallets} onReview={openReview} title={bn ? 'সামনে আসছে' : 'Coming up'} />
        : <p className="rounded-[var(--mon-radius-lg)] bg-[var(--mon-surface-2)] p-4 text-sm text-[var(--mon-text-2)]">{bn ? 'আগামী ৩০ দিনে কোনো বিল বা আয় নেই।' : 'Nothing due in the next 30 days.'} <Link href="/money/?tab=bills" prefetch={false} scroll={false} className="inline-flex min-h-11 items-center font-bold text-[var(--mon-gold)] underline underline-offset-4">{bn ? 'বিল যোগ করুন' : 'Add a bill'}</Link></p>}
      {review && <ScheduleReviewDialog review={review} wallets={wallets} language={language} onDismiss={() => setReview(null)} onSave={message => { setStatus(message); setReview(null) }} />}
    </section>
  )
}

function TimelineGroup({ items, wallets, title, language, onReview }: {
  items: ScheduleItem[]; wallets: readonly Wallet[]; title: string; language: Language; onReview: (review: ScheduleReview) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  const bn = language === 'bn'
  return <div className="space-y-2">
    <h3 className="text-sm font-bold text-[var(--mon-text-2)]">{title} <span className="tabular-nums">({items.length.toLocaleString(locale(language))})</span></h3>
    <ol id={id} className="space-y-2">
      {(expanded ? items : items.slice(0, previewSize)).map(item => {
        const incoming = item.type === 'income'
        const Icon = incoming ? ArrowDownLeft : ArrowUpRight
        const { wallet, currency } = planAccount(item.source, wallets)
        const cycle = 'billingCycle' in item.source ? item.source.billingCycle : item.source.interval
        return <li key={item.id} className="flex items-start gap-3 rounded-[var(--mon-radius-lg)] border border-[var(--mon-border)] bg-[var(--mon-surface-2)] p-3">
          <div className={`grid size-9 shrink-0 place-items-center rounded-[var(--mon-radius-md)] ${incoming ? 'bg-[var(--mon-income-bg)] text-[var(--mon-income)]' : 'bg-[var(--mon-expense-bg)] text-[var(--mon-expense)]'}`}><Icon aria-hidden="true" size={18} /></div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <p className="min-w-0 font-bold [overflow-wrap:anywhere]">{planTitle(item.source, language)}</p>
              <p className="min-w-0 text-sm font-extrabold tabular-nums [overflow-wrap:anywhere]">{formatScheduleAmount(item.amount, currency, language, item.type)}</p>
            </div>
            <p className="mt-1 text-sm text-[var(--mon-text-2)]"><time dateTime={item.date}>{scheduleDateLabel(item.date, language)}</time> · {cycleName(cycle, language)}</p>
            <ScheduleAccountLine language={language} wallet={wallet} />
            {item.isNext && item.isDue && <div className="mt-2 flex flex-wrap gap-2"><ScheduleActions plan={item.source} item={item} language={language} wallet={wallet} onReview={onReview} /></div>}
          </div>
        </li>
      })}
    </ol>
    {items.length > previewSize && <button type="button" className="mon-studio-action" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(open => !open)}>
      {expanded ? (bn ? 'কম দেখুন' : 'Show fewer') : (bn ? `সব ${items.length.toLocaleString(locale(language))}টি দেখুন` : `Show all ${items.length}`)}
    </button>}
  </div>
}
