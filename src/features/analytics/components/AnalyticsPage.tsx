'use client'
import { useMemo, useState } from 'react'
import { useTaskStore } from '@/lib/store/taskStore'
import { useMoneyStore } from '@/features/money/store/moneyStore'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useLogsStore } from '@/features/namaz/store/logsStore'
import { useLocalDay } from '@/app/(tabs)/tasks/hooks/useLocalDay'
import { reportSummary } from '../summary'

export default function AnalyticsPage() {
  const tasks = useTaskStore((s) => s.tasks)
  const transactions = useMoneyStore((s) => s.transactions)
  const wallets = useMoneyStore((s) => s.wallets)
  const currency = useSettingsStore((s) => s.currency)
  const logs = useLogsStore((s) => s.logs)
  const today = useLocalDay()
  const [period, setPeriod] = useState<'week' | 'month'>('week')
  const report = useMemo(() => reportSummary(tasks, transactions, logs, today, period, wallets, currency), [tasks, transactions, logs, today, period, wallets, currency])
  const rows = [
    ['Task completions today', report.completedToday], ['Task completions in period', report.completions], ['Prayers marked in period', report.prayers],
    ...Object.entries(report.money).flatMap(([code, row]) => [['Income', `${code} ${row.income.toLocaleString(undefined, { maximumFractionDigits: 2 })}`], ['Expenses', `${code} ${row.expense.toLocaleString(undefined, { maximumFractionDigits: 2 })}`]]),
  ]
  return <section className="mx-auto max-w-[720px] px-4 pb-28 pt-[var(--shell-top-gap)]">
    <h1 className="text-2xl font-bold">Analytics &amp; Reports</h1>
    <label className="mt-4 inline-flex items-center gap-2">Period <select className="min-h-11 rounded-xl border border-[rgba(var(--border),0.6)] bg-[rgb(var(--bg))] px-3" value={period} onChange={(e) => setPeriod(e.target.value as typeof period)}>
      <option value="week">Last 7 days</option><option value="month">This month to date</option>
    </select></label>
    <p className="mt-2 text-sm text-[rgb(var(--muted))]">{report.start} to {today}, inclusive. Own-wallet transfers are excluded.</p>
    <dl className="mt-5 grid grid-cols-2 gap-3">{rows.map(([label, value], i) => <div key={i} className="rounded-2xl border border-[rgba(var(--border),0.6)] bg-[rgba(var(--border),0.08)] p-4">
      <dt className="text-sm text-[rgb(var(--muted))]">{label}</dt><dd className="mt-1 break-words text-xl font-bold">{value}</dd>
    </div>)}</dl>
    {report.unassigned > 0 && <p className="mt-3 text-sm text-[rgb(var(--muted))]">{report.unassigned} posting(s) have no known wallet currency and are excluded from currency totals.</p>}
  </section>
}
