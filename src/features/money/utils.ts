import type { Loan, Transaction } from '@/lib/types'
import { selectMoneyReport } from './selectors'

/** Taka and rupees are read in lakh and crore, whichever language the app is in. */
export const moneyLocale = (currency: string, bn: boolean) => bn ? 'bn-BD' : /BDT|INR|PKR|NPR|[৳₹]/.test(currency) ? 'en-IN' : 'en-US'

/** Sign first, then currency. Whole amounts stay short; anything else shows both paisa digits. */
export const formatCurrency = (amount: number, symbol = '৳', bn = false) => {
  if (!Number.isFinite(amount)) return bn ? 'পাওয়া যায়নি' : 'Unavailable'
  const value = Math.round(Math.abs(amount) * 100) / 100
  const digits = Number.isInteger(value) ? 0 : 2
  return `${amount < 0 && value > 0 ? '-' : ''}${symbol}${value.toLocaleString(moneyLocale(symbol, bn), { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

export const toLocalDateISO = (date = new Date()) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export const parseLocalDate = (dateStr: string) => {
  const [year, month, day] = normalizeMoneyDateKey(dateStr).split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

export const todayISO = () => toLocalDateISO()

export const normalizeMoneyDateKey = (value: string) => {
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10)
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? todayISO() : toLocalDateISO(parsed)
}

export const getCurrentMonth = () => todayISO().slice(0, 7)

export const getMonthName = (monthStr: string) => {
  const [year, month] = monthStr.split('-')
  return new Date(Number(year), Number(month) - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

export const getRelativeDate = (dateStr: string) => {
  const date = parseLocalDate(dateStr)
  const today = parseLocalDate(todayISO())
  const diff = Math.floor((date.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
  if (diff < 0) return { label: 'Overdue', isOverdue: true }
  if (diff === 0) return { label: 'Today', isOverdue: false }
  if (diff === 1) return { label: 'Tomorrow', isOverdue: false }
  if (diff < 7) return { label: date.toLocaleDateString('en-US', { weekday: 'long' }), isOverdue: false }
  return { label: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), isOverdue: false }
}

/** A settled loan is never due. Otherwise say exactly when, or by how much it is late. */
export const loanDueLabel = (loan: Pick<Loan, 'dueDate' | 'settled'>, today: string, bn: boolean) => {
  if (!loan.dueDate || loan.settled) return null
  const days = Math.round((Date.parse(`${loan.dueDate.slice(0, 10)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000)
  if (!Number.isFinite(days)) return null
  if (days < 0) return { label: bn ? `${(-days).toLocaleString('bn-BD')} দিন পার হয়েছে` : `Overdue by ${-days} ${days === -1 ? 'day' : 'days'}`, isOverdue: true }
  if (days === 0) return { label: bn ? 'আজ শেষ তারিখ' : 'Due today', isOverdue: false }
  const date = parseLocalDate(loan.dueDate).toLocaleDateString(bn ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  return { label: bn ? `শেষ তারিখ ${date}` : `Due ${date}`, isOverdue: false }
}

export const getDaysLeft = (dateStr: string) => {
  const date = parseLocalDate(dateStr)
  const now = parseLocalDate(todayISO())
  return Math.ceil((date.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
}

export const getWeekData = (transactions: Transaction[], today = new Date()) => {
  const data: { day: string; income: number; expense: number }[] = []
  const start = new Date(today)
  start.setDate(start.getDate() - 6)
  const { byDay } = selectMoneyReport(transactions, toLocalDateISO(start), toLocalDateISO(today))
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today)
    d.setDate(d.getDate() - i)
    const iso = toLocalDateISO(d)
    const dayName = d.toLocaleDateString('en-US', { weekday: 'short' })
    data.push({ day: dayName, ...(byDay[iso] ?? { income: 0, expense: 0 }) })
  }
  return data
}

export const getHealthScore = (income: number, expense: number, savings: number) => {
  if (income === 0) return 0
  const savingsRate = (income - expense) / income
  const score = Math.min(100, Math.max(0, Math.round(savingsRate * 100) + 50))
  return score
}
