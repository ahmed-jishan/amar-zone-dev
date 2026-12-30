import type { Transaction, Wallet, Loan, SavingsGoal, Asset, MonthlyBudget } from '@/lib/types'
import { cents, managedPosting, validDate } from './ledger'

/**
 * ─── Centralized Money Selectors ───
 *
 * Professional accounting model:
 * - Assets = Cash in Wallets + Savings + Asset values
 * - Liabilities = Outstanding Loans Taken
 * - Net Worth = Assets - Liabilities
 * - Available Balance = Total wallet cash (for spending)
 *
 * Excluded from income/expense summaries:
 * - transfer, adjustment (internal movements)
 * - savings-goal contributions (R7: ≠ expense)
 * - loan principal: borrowing, lending and returning principal change cash and debt,
 *   not earned income or consumption.
 */

export function isReportableTransaction(t: Transaction): boolean {
  return !!t && t.status === 'completed' && (t.type === 'income' || t.type === 'expense') &&
    typeof t.category === 'string' && !Object.prototype.hasOwnProperty.call(Object.prototype, t.category) &&
    typeof t.date === 'string' && (t.date.length === 10 || (t.date[10] === 'T' && Number.isFinite(Date.parse(t.date)))) &&
    validDate(t.date.slice(0, 10)) && cents(t.amount) > 0 && !managedPosting(t)
}

/** Mixed-currency reports require a known wallet. Never apply an implicit exchange rate. */
export function selectCurrencyTransactions(transactions: Transaction[], wallets: Wallet[], currency: string | undefined) {
  if (!currency || !wallets.length) return []
  if (wallets.every(w => w.currency === currency)) return transactions
  const ids = new Set(wallets.filter(w => w.currency === currency).map(w => w.id))
  return transactions.filter(t => t.walletId && ids.has(t.walletId))
}

/**
 * ─── ACCOUNTING SELECTORS ───
 */

/**
 * Total balance across all wallets (Available Cash).
 * This is the money the user can spend right now.
 */
export function selectAvailableBalance(wallets: Wallet[]): number {
  let minor = 0
  for (const wallet of wallets) {
    minor += cents(wallet.balance)
    if (!Number.isSafeInteger(minor)) return NaN
  }
  return minor / 100
}

/**
 * Total savings accumulated across all goals.
 * This is an ASSET.
 */
export function selectSavingsTotal(savingsGoals: SavingsGoal[]): number {
  return savingsGoals.reduce((sum, g) => sum + g.currentAmount, 0)
}

/**
 * Total outstanding loans taken (liabilities).
 * Loans given (money others owe us) are assets.
 */
export function selectOutstandingLoans(loans: Loan[]): {
  /** Money we owe to others (liability) */
  taken: number
  /** Money others owe us (asset) */
  given: number
  /** Net loan position */
  net: number
} {
  const total = (direction: Loan['direction']) => loans.reduce((sum, l) => sum + (l.direction === direction && !l.settled ? cents(l.currentBalance) : 0), 0)
  const taken = total('taken'), given = total('given')
  return { taken: taken / 100, given: given / 100, net: (taken - given) / 100 }
}

/**
 * Total Net Worth = Assets - Liabilities.
 * Assets: wallet cash + savings + assets + loans given
 * Liabilities: loans taken
 */
export function selectNetWorth(
  wallets: Wallet[],
  savingsGoals: SavingsGoal[],
  loans: Loan[],
  assets: Asset[]
): { totalAssets: number; totalLiabilities: number; netWorth: number } {
  const cash = selectAvailableBalance(wallets)
  const savings = selectSavingsTotal(savingsGoals)
  const loanGiven = loans
    .filter((l) => l.direction === 'given' && !l.settled)
    .reduce((sum, l) => sum + l.currentBalance, 0)
  const assetValues = assets.reduce((sum, a) => sum + a.value, 0)
  // Contributions debit wallet cash; walletId identifies the source, not another copy of the savings.
  const totalAssets = cash + savings + loanGiven + assetValues
  const totalLiabilities = loans
    .filter((l) => l.direction === 'taken' && !l.settled)
    .reduce((sum, l) => sum + l.currentBalance, 0)

  return {
    totalAssets: Math.round(totalAssets * 100) / 100,
    totalLiabilities: Math.round(totalLiabilities * 100) / 100,
    netWorth: Math.round((totalAssets - totalLiabilities) * 100) / 100,
  }
}

/**
 * ─── INCOME/EXPENSE SELECTORS (exclude internal & loan transactions) ───
 */

/** Inclusive calendar dates; the cards, charts, category tables and PDF use the same rows. */
export function selectMoneyReport(transactions: Transaction[], from: string, through: string) {
  const sums = { income: 0, expense: 0 }
  const categories: Record<Transaction['type'], Record<string, number>> = { income: {}, expense: {} }
  const byDay: Record<string, typeof sums> = {}
  for (const row of transactions) {
    if (!isReportableTransaction(row)) continue
    const day = row.date.slice(0, 10)
    if (day < from || day > through) continue
    const units = cents(row.amount)
    sums[row.type] += units
    const bucket = categories[row.type]
    bucket[row.category] = (Math.round((bucket[row.category] ?? 0) * 100) + units) / 100
    const daily = byDay[day] ??= { income: 0, expense: 0 }
    daily[row.type] = (Math.round(daily[row.type] * 100) + units) / 100
  }
  return { summary: { income: sums.income / 100, expense: sums.expense / 100, balance: (sums.income - sums.expense) / 100 }, categories, byDay }
}

export const selectMonthSummary = (transactions: Transaction[], month: string) =>
  selectMoneyReport(transactions, `${month}-01`, `${month}-31`).summary
export const selectCategoryBreakdown = (transactions: Transaction[], month: string) =>
  selectMoneyReport(transactions, `${month}-01`, `${month}-31`).categories.expense
export const selectIncomeBreakdown = (transactions: Transaction[], month: string) =>
  selectMoneyReport(transactions, `${month}-01`, `${month}-31`).categories.income
export const selectDailySpending = (transactions: Transaction[], date: string) => selectMoneyReport(transactions, date, date).summary.expense
export const selectMonthlyExpense = (transactions: Transaction[], month: string) => selectMonthSummary(transactions, month).expense
export const selectMonthlyIncome = (transactions: Transaction[], month: string) => selectMonthSummary(transactions, month).income

export function selectBudgetUsage(budget: MonthlyBudget | undefined, spending: Record<string, number>) {
  let limit = 0, spent = 0
  for (const [category, cap] of Object.entries(budget?.budgets ?? {})) {
    if (cents(cap) > 0 && !managedPosting({ category: category as Transaction['category'] })) {
      limit += cents(cap)
      spent += cents(spending[category] ?? 0)
    }
  }
  return { limit: limit / 100, spent: spent / 100, remaining: (limit - spent) / 100 }
}

/** One set of thresholds, so a label, a bar and a percentage can never disagree. */
export function budgetLevel(spent: number, limit: number): 'none' | 'ok' | 'near' | 'limit' | 'over' {
  if (!(limit > 0)) return 'none'
  return spent > limit ? 'over' : spent === limit ? 'limit' : spent >= limit * 0.8 ? 'near' : 'ok'
}

/** Spending in categories without a limit is not part of the budget total, so it has to be shown beside it. */
export function selectUncappedSpending(budget: MonthlyBudget | undefined, spending: Record<string, number>) {
  let units = 0
  for (const [category, amount] of Object.entries(spending)) {
    if (!(cents(budget?.budgets?.[category as keyof MonthlyBudget['budgets']] ?? 0) > 0)) units += cents(amount)
  }
  return units / 100
}

/** The latest month before this one that has real limits, offered as a starting point. */
export function selectEarlierBudget(budgets: MonthlyBudget[], month: string) {
  return budgets.filter(b => b.month < month && selectBudgetUsage(b, {}).limit > 0).sort((a, b) => b.month.localeCompare(a.month))[0]
}

/** Whole percentages that add up to exactly 100 (largest remainder). */
export function sharePercents(values: number[]): number[] {
  const units = values.map(cents)
  const total = units.reduce((a, b) => a + b, 0)
  if (!(total > 0)) return values.map(() => 0)
  const shares = units.map(value => Math.floor(value * 100 / total))
  const order = units.map((value, i) => ({ i, rest: value * 100 / total - shares[i] })).sort((a, b) => b.rest - a.rest || a.i - b.i)
  const left = 100 - shares.reduce((a, b) => a + b, 0)
  for (let n = 0; n < left; n++) shares[order[n].i]++
  return shares
}

export function selectDailyAllowance(wallet: Wallet | undefined, days: number, reserve: number, bills: number) {
  if (!wallet || !['cash', 'bank', 'mobile', 'savings'].includes(wallet.type) || !/^[A-Z]{3}$/.test(wallet.currency) ||
    !Number.isSafeInteger(days) || days <= 0 || !(cents(reserve) >= 0) || !(cents(bills) >= 0)) return null
  const available = cents(wallet.balance) - cents(reserve) - cents(bills)
  if (!Number.isSafeInteger(available)) return null
  return { currency: wallet.currency, daily: Math.floor(Math.max(0, available) / days) / 100, shortfall: Math.max(0, -available) / 100 }
}

/**
 * Financial health score (0-100) based on savings rate.
 */
export function selectHealthScore(
  income: number,
  expense: number,
  totalSavings: number
): number {
  if (income === 0 && expense === 0) return 50
  const savingsRate = income > 0 ? (income - expense) / income : 0
  const savingsBoost = Math.min(totalSavings / Math.max(income, 1), 0.5)
  return Math.round(Math.max(0, Math.min(100, (savingsRate * 60 + 40 + savingsBoost * 20))))
}

/**
 * Cashflow forecast data excluding internal & loan transactions.
 */
export function selectCashflowForecast(params: {
  transactions: Transaction[]
  wallets: Wallet[]
  month: string
  daysLeft: number
  dayOfMonth: number
  daysInMonth: number
}) {
  const { transactions, wallets, month, daysLeft, dayOfMonth, daysInMonth } = params

  const currentBalance = wallets.reduce((sum, w) => sum + w.balance, 0)
  const monthIncome = selectMonthlyIncome(transactions, month)
  const monthExpense = selectMonthlyExpense(transactions, month)

  const dailyExpense = monthExpense / Math.max(1, Math.min(dayOfMonth, daysInMonth))
  const projectedDailySpend = dailyExpense * daysLeft

  return {
    currentBalance,
    monthIncome,
    monthExpense,
    dailyExpense,
    projectedDailySpend,
  }
}
