import type { Task } from '@/app/(tabs)/tasks/types'
import { isActive } from '@/app/(tabs)/tasks/utils/taskFilters'
import type { MonthlyBudget, Transaction, Wallet } from '@/lib/types'
import { cents } from '@/features/money/ledger'
import { isReportableTransaction, selectBudgetUsage } from '@/features/money/selectors'
import { localDayKey } from '@/lib/utils/helpers'

const priorities = { critical: 0, high: 1, medium: 2, low: 3 }

function mailLane(task: Task) {
  const lane = task.mailFollowUp?.lane
  return lane === 'reply' || lane === 'waiting' ? lane : undefined
}

export function selectTodayMail(tasks: Task[], today: string) {
  const lanes: Record<'reply' | 'waiting', { task: Task; due: string }[]> = { reply: [], waiting: [] }
  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (!task?.id || typeof task.title !== 'string' || !task.title.trim() || !isActive(task)) continue
    const lane = mailLane(task)
    if (!lane || typeof task.dueDate !== 'string') continue
    const due = localDayKey(task.dueDate)
    if (due && due <= today) lanes[lane].push({ task, due })
  }
  for (const rows of Object.values(lanes)) {
    rows.sort((a, b) => a.due.localeCompare(b.due) || (priorities[a.task.priority] ?? 4) - (priorities[b.task.priority] ?? 4)
      || a.task.position - b.task.position || a.task.id.localeCompare(b.task.id))
  }
  return lanes
}

export function minutesBeforePrayer(next: string | undefined, now: Date) {
  const gap = next ? Date.parse(next) - now.getTime() : NaN
  return Number.isFinite(gap) && gap >= 0 ? Math.max(0, Math.floor(gap / 60000) - 10) : null
}

export function selectTodayTasks(tasks: Task[], today: string, minutes = 0) {
  const rows = (Array.isArray(tasks) ? tasks : []).filter((t) => t && t.id && typeof t.title === 'string' && t.title.trim())
  const done = new Set(rows.filter((t) => t.completed || t.status === 'completed').map((t) => t.id))
  const blocked = new Set<string>()
  for (const t of rows) {
    if (!Array.isArray(t.dependencies)) continue
    for (const d of t.dependencies) {
      if (d?.type === 'requires' && !done.has(d.taskId)) blocked.add(t.id)
      if (d?.type === 'blocks' && !done.has(t.id)) blocked.add(d.taskId)
    }
  }
  return rows.flatMap((task) => {
    if (done.has(task.id) || blocked.has(task.id) || task.status === 'archived' || mailLane(task)) return []
    const estimate = task.timeEstimate
    if (minutes && (typeof estimate !== 'number' || !Number.isFinite(estimate) || estimate <= 0 || estimate > minutes)) return []
    const due = localDayKey(task.dueDate)
    if ((due > today && task.status !== 'in-progress') || (!due && task.status === 'upcoming')) return []
    const rank = due && due < today ? 0 : task.status === 'in-progress' ? 1 : (due === today || task.status === 'today') ? 2 : 3
    return [{ task, rank, due }]
  }).sort((a, b) => a.rank - b.rank || (priorities[a.task.priority] ?? 4) - (priorities[b.task.priority] ?? 4)
    || a.due.localeCompare(b.due) || a.task.position - b.task.position || a.task.id.localeCompare(b.task.id)).slice(0, 3)
}

export function selectTodayMoney(transactions: Transaction[], wallets: Wallet[], budgets: MonthlyBudget[], today: string, currency: string) {
  const month = today.slice(0, 7)
  const walletCurrency = new Map((Array.isArray(wallets) ? wallets : []).filter((w) => w && w.id)
    .map((w) => [w.id, /^[A-Z]{3}$/.test(w.currency) ? w.currency : '']))
  const budget = (Array.isArray(budgets) ? budgets : []).find((b) => b?.month === month)
  const spending: Record<string, number> = Object.create(null)
  const daily = new Map<string, number>()
  let count = 0, unassigned = 0
  // Category caps have no persisted currency. Never combine unlike units or
  // relabel orphaned wallet transactions with the current display preference.
  let comparable = Array.from(walletCurrency.values()).every((code) => code === currency)
  for (const txn of Array.isArray(transactions) ? transactions : []) {
    if (txn?.type !== 'expense' || !isReportableTransaction(txn)) continue
    const day = txn.date.slice(0, 10)
    if (!day.startsWith(`${month}-`) || day > today) continue
    const code = txn.walletId ? walletCurrency.get(txn.walletId) : undefined
    const units = cents(txn.amount)
    if ((budget?.budgets?.[txn.category as keyof MonthlyBudget['budgets']] ?? 0) > 0) {
      if (code !== currency) comparable = false
      else spending[txn.category] = (cents(spending[txn.category] ?? 0) + units) / 100
    }
    if (day !== today) continue
    count++
    if (code) daily.set(code, (daily.get(code) ?? 0) + units)
    else unassigned++
  }
  const usage = selectBudgetUsage(budget, spending)
  return {
    daily: Array.from(daily, ([code, units]) => ({ code, amount: units / 100 })), count, unassigned,
    budget: usage.limit > 0 ? { limit: usage.limit, remaining: comparable ? usage.remaining : null } : null,
  }
}
