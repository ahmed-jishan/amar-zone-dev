'use client'

import { useId, useState, type FormEvent } from 'react'
import type { CategoryLimit, MonthlyBudget, Transaction } from '@/lib/types'
import { CATEGORY_META, EXPENSE_CATEGORIES } from '../constants'
import { cents, parseMoneyInput, type MoneyResult } from '../ledger'
import { moneyReason } from '../messages'
import { budgetLevel, selectBudgetUsage, selectCategoryBreakdown, selectEarlierBudget, selectUncappedSpending } from '../selectors'
import { formatCurrency } from '../utils'
import MoneyDialog from './MoneyDialog'

type Limits = Partial<MonthlyBudget['budgets']>
type Props = {
  budgets: MonthlyBudget[]; transactions: Transaction[]; categoryLimits: CategoryLimit[]
  currencySymbol: string; today: string; bn: boolean
  onSetBudget: (budget: MonthlyBudget) => MoneyResult; onCreateTask: (title: string) => void
}

const levelColor = { none: 'var(--mon-text-2)', ok: 'var(--mon-income)', near: 'var(--mon-gold)', limit: 'var(--mon-gold)', over: 'var(--mon-expense)' }

export default function BudgetTab({ budgets, transactions, categoryLimits, currencySymbol, today, bn, onSetBudget, onCreateTask }: Props) {
  const [draft, setDraft] = useState<{ income: number; limits: Limits } | null>(null)
  const [error, setError] = useState('')
  const t = (en: string, bangla: string) => bn ? bangla : en
  const money = (value: number) => formatCurrency(value, currencySymbol, bn)
  const count = (value: number) => value.toLocaleString(bn ? 'bn-BD' : 'en-US')
  const category = (id: string) => (bn ? CATEGORY_META[id]?.labelBn : CATEGORY_META[id]?.labelEn) ?? id
  const monthName = (key: string) => new Date(`${key}-01T12:00:00`).toLocaleDateString(bn ? 'bn-BD' : 'en-GB', { month: 'long', year: 'numeric' })

  const month = today.slice(0, 7)
  const budget = budgets.find(item => item.month === month)
  const spending = selectCategoryBreakdown(transactions, month)
  const { spent, limit, remaining } = selectBudgetUsage(budget, spending)
  const uncapped = selectUncappedSpending(budget, spending)
  const level = budgetLevel(spent, limit)
  const daysLeft = new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate() - Number(today.slice(8, 10)) + 1
  const earlier = limit ? undefined : selectEarlierBudget(budgets, month)
  // Standing limits set in the old Planning tools panel, for categories this month does not cover yet.
  const standing = categoryLimits.filter(item => item.enabled && cents(item.monthlyLimit) > 0 && !(cents(budget?.budgets[item.category] ?? 0) > 0) && (EXPENSE_CATEGORIES as readonly string[]).includes(item.category))
  const rows = EXPENSE_CATEGORIES.filter(id => cents(budget?.budgets[id] ?? 0) > 0)
    .map(id => ({ id, spent: spending[id] ?? 0, limit: budget!.budgets[id] }))
    .sort((a, b) => b.spent / b.limit - a.spent / a.limit)
  const levelName = { none: t('No limits yet', 'সীমা ঠিক করা নেই'), ok: t('Within budget', 'বাজেটের মধ্যে'), near: t('Close to the limit', 'সীমার কাছাকাছি'),
    limit: t('Limit reached', 'সীমা শেষ'), over: t('Over budget', 'বাজেট ছাড়িয়ে গেছে') }
  const percent = (a: number, b: number) => a < b ? Math.floor(a / b * 100) : Math.round(a / b * 100)

  function use(limits: Limits, income = budget?.salary ?? 0) {
    const reason = onSetBudget({ month, salary: income, budgets: limits as MonthlyBudget['budgets'] })
    setError(reason ? moneyReason(reason, bn) : '')
  }

  return <section className="space-y-3" aria-labelledby="mon-budget">
    <div className="mon-studio-card-head"><h2 className="mon-studio-card-title" id="mon-budget">{t('Budget', 'বাজেট')} · {monthName(month)}</h2>
      <button type="button" className={limit ? 'mon-studio-action' : 'mon-studio-primary'} aria-haspopup="dialog" onClick={() => setDraft({ income: budget?.salary ?? 0, limits: budget?.budgets ?? {} })}>
        {limit ? t('Change limits', 'সীমা বদলান') : t('Set limits', 'সীমা ঠিক করুন')}</button></div>
    {error && <p role="alert" className="text-[var(--mon-expense)]">{error}</p>}

    <div className="mon-studio-card space-y-2">
      {limit > 0 ? <>
        <p className="font-bold" style={{ color: levelColor[level] }}>{levelName[level]}</p>
        <p className="text-2xl font-extrabold">{money(Math.abs(remaining))} <span className="text-sm font-semibold">{remaining >= 0 ? t('left', 'বাকি') : t('over', 'বেশি খরচ')}</span></p>
        <Meter spent={spent} limit={limit} color={levelColor[level]} />
        <p className="mon-studio-card-note">{t(`${money(spent)} spent of ${money(limit)}`, `${money(limit)} থেকে খরচ ${money(spent)}`)} ({count(percent(spent, limit))}%)</p>
        {remaining > 0 && <p className="mon-studio-card-note">{t(`About ${money(Math.floor(cents(remaining) / daysLeft) / 100)} a day for the ${daysLeft} days left, today included.`,
          `আজসহ বাকি ${count(daysLeft)} দিনে দিনে প্রায় ${money(Math.floor(cents(remaining) / daysLeft) / 100)} করে।`)}</p>}
        <p className="mon-studio-card-note">{t('This is what is left of your limits, not cash in your wallets.', 'এটি সীমার বাকি অংশ, ওয়ালেটের নগদ টাকা নয়।')}</p>
      </> : <p className="mon-studio-card-note">{t('Set a monthly limit for the categories you want to watch. Your spending is compared with it.', 'যে বিভাগগুলোর খরচ নজরে রাখতে চান সেগুলোর মাসিক সীমা দিন। খরচ তার সঙ্গে মিলিয়ে দেখানো হবে।')}</p>}
      {uncapped > 0 && <p className="mon-studio-card-note"><strong>{money(uncapped)}</strong> {limit > 0
        ? t('more was spent in categories without a limit. It is not in the total above.', 'আরও খরচ হয়েছে সীমা না থাকা বিভাগে। উপরের হিসাবে এটি ধরা নেই।')
        : t('spent so far this month.', 'এই মাসে এখন পর্যন্ত খরচ।')}</p>}
    </div>

    {earlier && <div className="mon-studio-card space-y-2">
      <p className="mon-studio-card-note">{t(`You have not set limits for this month. In ${monthName(earlier.month)} they came to ${money(selectBudgetUsage(earlier, {}).limit)}.`,
        `এই মাসের সীমা ঠিক করা হয়নি। ${monthName(earlier.month)} মাসে মোট সীমা ছিল ${money(selectBudgetUsage(earlier, {}).limit)}।`)}</p>
      <button type="button" className="mon-studio-primary" onClick={() => use({ ...earlier.budgets }, budget?.salary || earlier.salary)}>{t('Use the same limits', 'একই সীমা রাখুন')}</button>
    </div>}
    {standing.length > 0 && <div className="mon-studio-card space-y-2">
      <p className="mon-studio-card-note">{t('Limits you set earlier in Planning tools are not in this budget:', 'আগে পরিকল্পনার টুলসে দেওয়া এই সীমাগুলো এই বাজেটে নেই:')} {standing.map(item => `${category(item.category)} ${money(item.monthlyLimit)}`).join(', ')}</p>
      <button type="button" className="mon-studio-action" onClick={() => use({ ...budget?.budgets, ...Object.fromEntries(standing.map(item => [item.category, item.monthlyLimit])) })}>{t('Add them to this month', 'এই মাসে যোগ করুন')}</button>
    </div>}

    {rows.length > 0 && <ul className="space-y-2">{rows.map(row => {
      const state = budgetLevel(row.spent, row.limit)
      const left = (cents(row.limit) - cents(row.spent)) / 100
      return <li key={row.id} className="mon-studio-card space-y-1.5">
        <div className="mon-studio-card-head"><strong>{category(row.id)}</strong><span className="text-sm">{money(row.spent)} / {money(row.limit)}</span></div>
        <Meter spent={row.spent} limit={row.limit} color={levelColor[state]} />
        <div className="mon-studio-card-head"><p className="mon-studio-card-note">{levelName[state]} · {money(Math.abs(left))} {left >= 0 ? t('left', 'বাকি') : t('over', 'বেশি খরচ')}</p>
          {state !== 'ok' && <button type="button" className="mon-studio-action" onClick={() => onCreateTask(t(`Review ${category(row.id)} spending`, `${category(row.id)} খরচ যাচাই করুন`))}>{t('Make a task', 'কাজ তৈরি করুন')}</button>}</div>
      </li>
    })}</ul>}

    {draft && <BudgetForm {...draft} bn={bn} currency={currencySymbol.trim()} money={money} onClose={() => setDraft(null)} onSave={(salary, limits) => onSetBudget({ month, salary, budgets: limits as MonthlyBudget['budgets'] })} />}
  </section>
}

function Meter({ spent, limit, color }: { spent: number; limit: number; color: string }) {
  return <div className="mon-meter" aria-hidden="true"><span style={{ width: `${Math.min(100, spent / limit * 100)}%`, background: color }} /></div>
}

function BudgetForm({ income, limits, bn, currency, money, onClose, onSave }: {
  income: number; limits: Limits; bn: boolean; currency: string; money: (value: number) => string; onClose: () => void; onSave: (income: number, limits: Limits) => MoneyResult
}) {
  const form = useId()
  const t = (en: string, bangla: string) => bn ? bangla : en
  const [salary, setSalary] = useState(income ? String(income) : '')
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(EXPENSE_CATEGORIES.map(id => [id, limits[id] ? String(limits[id]) : ''])))
  const [error, setError] = useState('')
  const read = (text: string) => text.trim() ? parseMoneyInput(text) : 0
  const total = EXPENSE_CATEGORIES.reduce((sum, id) => sum + cents(read(values[id])), 0) / 100
  const expected = read(salary)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next: Limits = {}
    for (const id of EXPENSE_CATEGORIES) {
      const value = read(values[id])
      if (!Number.isFinite(value)) { setError(t(`Check the ${CATEGORY_META[id].labelEn} limit. Use numbers with at most two decimals.`, `${CATEGORY_META[id].labelBn} বিভাগের সীমা ঠিক করুন। শুধু সংখ্যা দিন, দশমিকের পর সর্বোচ্চ দুই ঘর।`)); return }
      if (value > 0) next[id] = value
    }
    if (!Number.isFinite(expected)) { setError(t('Check the expected income, or leave it empty.', 'সম্ভাব্য আয় ঠিক করুন, অথবা খালি রাখুন।')); return }
    const reason = onSave(expected, next)
    if (reason) setError(moneyReason(reason, bn))
    else onClose()
  }

  return <MoneyDialog title={t('Monthly limits', 'মাসিক সীমা')} subtitle={t('Leave a category empty if you do not want a limit.', 'সীমা না চাইলে সেই বিভাগ খালি রাখুন।')} onDismiss={onClose} initialFocus="[data-budget-first]" footer={<>
    <button type="button" className="mon-dialog-neutral" onClick={onClose}>{t('Cancel', 'বাতিল')}</button>
    <button type="submit" form={form} className="mon-dialog-primary">{t('Save limits', 'সীমা সেভ করুন')}</button>
  </>}>
    <form id={form} className="mon-entry-form" onSubmit={submit} noValidate>
      <div className="mon-entry-fields">{EXPENSE_CATEGORIES.map((id, index) => <label key={id} className="mon-dialog-field">{bn ? CATEGORY_META[id].labelBn : CATEGORY_META[id].labelEn} ({currency})
        <input {...(index ? {} : { 'data-budget-first': true })} inputMode="decimal" value={values[id]} onChange={e => { setValues({ ...values, [id]: e.target.value }); setError('') }} /></label>)}</div>
      {Number.isFinite(total) && <p className="mon-entry-hint" role="status">{t('Total of all limits', 'সব সীমার মোট')}: <strong>{money(total)}</strong></p>}
      <label className="mon-dialog-field">{t('Expected income this month (optional)', 'এই মাসের সম্ভাব্য আয় (ঐচ্ছিক)')} ({currency})<input inputMode="decimal" value={salary} onChange={e => { setSalary(e.target.value); setError('') }} /></label>
      <p className="mon-entry-hint">{expected > 0 && total > expected
        ? t(`Your limits are ${money((cents(total) - cents(expected)) / 100)} more than this income.`, `সীমার মোট এই আয়ের চেয়ে ${money((cents(total) - cents(expected)) / 100)} বেশি।`)
        : t('Only used to compare with your limits. It does not add money to a wallet.', 'শুধু সীমার সঙ্গে তুলনার জন্য। এতে ওয়ালেটে টাকা যোগ হয় না।')}</p>
      {error && <p role="alert" className="mon-entry-error">{error}</p>}
    </form>
  </MoneyDialog>
}
