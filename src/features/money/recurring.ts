import type { RecurringTemplate, Subscription, Transaction, Wallet } from '@/lib/types'
import { cents, managedPosting, validDate } from './ledger'

type ScheduleSource =
  | { kind: 'subscription'; source: Subscription }
  | { kind: 'recurring'; source: RecurringTemplate }

type ScheduleFields = {
  id: string
  date: string
  title: string
  amount: number
  walletId?: string
  currency?: string
  isNext: boolean
  isDue: boolean
}

export type ScheduleItem = ScheduleFields & (
  | { kind: 'subscription'; source: Subscription; type: 'expense' }
  | { kind: 'recurring'; source: RecurringTemplate; type: Transaction['type'] }
)

const dayMs = 86_400_000
const lastDay = new Date('9999-12-31T00:00:00Z').getTime()
const calendarDate = (date: string) => new Date(`${date}T00:00:00Z`)
const dateKey = (date: Date) => date.toISOString().slice(0, 10)

function localDateKey(date: Date) {
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function cadence(plan: ScheduleSource) {
  return plan.kind === 'subscription' ? plan.source.billingCycle : plan.source.interval
}

function headDate(plan: ScheduleSource) {
  return plan.kind === 'subscription' ? plan.source.nextBillingDate : plan.source.nextDate
}

function calendarAnchor(plan: ScheduleSource, date: Date) {
  const { dayOfMonth } = plan.source
  return dayOfMonth && Number.isInteger(dayOfMonth) && dayOfMonth >= 1 && dayOfMonth <= 31 ? dayOfMonth : date.getUTCDate()
}

// UTC here represents calendar dates, not local instants. DST changes cannot add or remove a date from the window.
function advance(start: Date, interval: RecurringTemplate['interval'], steps: number, anchor: number) {
  if (!steps) return start
  if (interval === 'daily' || interval === 'weekly') return new Date(start.getTime() + steps * (interval === 'daily' ? 1 : 7) * dayMs)

  const next = new Date(start)
  next.setUTCMonth(start.getUTCMonth() + steps * (interval === 'monthly' ? 1 : 12) + 1, 0)
  next.setUTCDate(Math.min(anchor, next.getUTCDate()))
  return next
}

function occurrenceId(plan: ScheduleSource, date: string) {
  return `schedule-${plan.kind}-${plan.source.id}-${date}`
}

export function scheduleBinding(wallets: readonly Wallet[], walletId?: string): Pick<ScheduleItem, 'walletId' | 'currency'> {
  const wallet = wallets.find(w => w.id === walletId)
  const currency = walletId === undefined ? wallets[0]?.currency : wallet?.currency
  return {
    walletId: wallet?.id,
    currency: typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) &&
      (walletId !== undefined || wallets.every(w => w.currency === currency)) ? currency : undefined,
  }
}

export function validSchedulePlan(plan: ScheduleSource) {
  const { source } = plan
  const { dayOfMonth } = source
  if (!validDate(headDate(plan)) || !(cents(source.amount) > 0) || typeof source.category !== 'string' || !source.category ||
    (source.note !== undefined && typeof source.note !== 'string') ||
    (dayOfMonth !== undefined && (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31)) || managedPosting(source)) return false
  if (plan.kind === 'subscription') return typeof plan.source.name === 'string' && !!plan.source.name.trim() &&
    ['monthly', 'yearly', 'weekly'].includes(plan.source.billingCycle) && ['active', 'paused', 'cancelled'].includes(plan.source.status)
  return ['income', 'expense'].includes(plan.source.type) && ['daily', 'weekly', 'monthly', 'yearly'].includes(plan.source.interval) &&
    ['active', 'paused'].includes(plan.source.status) &&
    (plan.source.dayOfWeek === undefined || (Number.isInteger(plan.source.dayOfWeek) && plan.source.dayOfWeek >= 0 && plan.source.dayOfWeek <= 6)) &&
    (plan.source.tags === undefined || (Array.isArray(plan.source.tags) && plan.source.tags.every(t => typeof t === 'string')))
}

export function getScheduleHead(plan: ScheduleSource, wallets: readonly Wallet[], today: string): ScheduleItem | undefined {
  if (plan.source.status !== 'active' || !validSchedulePlan(plan)) return undefined
  const date = headDate(plan)
  const fields = { id: occurrenceId(plan, date), date, amount: cents(plan.source.amount) / 100,
    ...scheduleBinding(wallets, plan.source.walletId), isNext: true, isDue: date <= today }
  return plan.kind === 'subscription'
    ? { ...plan, ...fields, title: plan.source.name, type: 'expense' }
    : { ...plan, ...fields, title: plan.source.note || plan.source.category, type: plan.source.type }
}

export function getNextScheduleDate(item: ScheduleItem) {
  const start = calendarDate(item.date)
  const interval = cadence(item)
  const anchor = calendarAnchor(item, start)
  const next = advance(start, interval, 1, anchor)
  return next.getTime() <= lastDay ? {
    date: dateKey(next),
    ...(interval === 'monthly' || interval === 'yearly' ? { dayOfMonth: anchor } : {}),
  } : undefined
}

/** What one wallet still has to pay over the next days, today included, with its overdue bills. */
export function scheduledOutgoing(plans: Pick<Parameters<typeof getUpcomingSchedule>[0], 'recurringTemplates' | 'subscriptions' | 'wallets' | 'transactions'>, walletId: string, today: string, days: number) {
  const units = getUpcomingSchedule({ ...plans, fromDate: new Date(`${today}T00:00:00`), daysAhead: days })
    .reduce((sum, item) => sum + (item.type === 'expense' && item.walletId === walletId ? Math.round(item.amount * 100) : 0), 0)
  return units / 100
}

/** Include the current overdue head separately; daysAhead counts the reference day and is capped at 366. */
export function getUpcomingSchedule({ recurringTemplates, subscriptions, wallets, transactions = [], fromDate = new Date(), daysAhead = 30 }: {
  recurringTemplates: readonly RecurringTemplate[]
  subscriptions: readonly Subscription[]
  wallets: readonly Wallet[]
  transactions?: readonly Transaction[]
  fromDate?: Date
  daysAhead?: number
}): ScheduleItem[] {
  const today = localDateKey(fromDate)
  if (!validDate(today) || !Number.isSafeInteger(daysAhead) || daysAhead < 1) return []
  const start = calendarDate(today)
  const end = Math.min(lastDay + dayMs, start.getTime() + Math.min(daysAhead, 366) * dayMs)
  const posted = new Set(transactions.map(row => row.id))
  const plans: ScheduleSource[] = [
    ...subscriptions.map(source => ({ kind: 'subscription' as const, source })),
    ...recurringTemplates.map(source => ({ kind: 'recurring' as const, source })),
  ]
  const items: ScheduleItem[] = []

  for (const plan of plans) {
    const head = getScheduleHead(plan, wallets, today)
    if (!head) continue
    const first = calendarDate(head.date)
    const interval = cadence(plan)
    const anchor = calendarAnchor(plan, first)
    let steps = 0
    if (first < start) {
      if (!posted.has(head.id)) items.push(head)
      // Jump whole cycles; never walk years of missed occurrences to reach the current window.
      const years = start.getUTCFullYear() - first.getUTCFullYear()
      const days = (start.getTime() - first.getTime()) / dayMs
      steps = interval === 'yearly' ? years : interval === 'monthly' ? years * 12 + start.getUTCMonth() - first.getUTCMonth()
        : Math.floor(days / (interval === 'daily' ? 1 : 7))
      if (advance(first, interval, steps, anchor) < start) steps++
    }
    for (let next = advance(first, interval, steps, anchor); next.getTime() < end; next = advance(first, interval, ++steps, anchor)) {
      const date = dateKey(next)
      const id = occurrenceId(plan, date)
      if (!posted.has(id)) items.push(steps === 0 ? head : { ...head, date, id, isNext: false, isDue: date <= today })
    }
  }

  return items.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
}
