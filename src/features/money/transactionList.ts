import { CATEGORY_META } from './constants'
import { parseMoneyInput } from './ledger'
import type { MoneySortMode, Transaction } from '@/lib/types'

export interface FilterState {
  query: string
  type: 'all' | 'income' | 'expense'
  categories: string[]
  walletId: string | null
  dateFrom: string
  dateTo: string
  minAmount: string
  maxAmount: string
}

export function selectTransactionList(rows: Transaction[], filter: FilterState, sort: MoneySortMode) {
  const query = filter.query.trim().toLowerCase()
  const digits = query.replace(/[\u09e6-\u09ef]/g, digit => String(digit.charCodeAt(0) - 0x09e6)).replace(/,/g, '')
  const categories = new Set(filter.categories)
  // An unfinished or unreadable amount must not make the ledger look empty.
  const bound = (text: string, open: number) => { const value = parseMoneyInput(text); return Number.isFinite(value) ? value : open }
  const min = bound(filter.minAmount, -Infinity), max = bound(filter.maxAmount, Infinity)
  return rows.filter(t => {
    const date = t.date?.slice(0, 10) ?? ''
    return (filter.type === 'all' || t.type === filter.type) && (!filter.walletId || t.walletId === filter.walletId) &&
      (!categories.size || categories.has(t.category)) && (!filter.dateFrom || date >= filter.dateFrom) &&
      (!filter.dateTo || (date && date <= filter.dateTo)) && t.amount >= min && t.amount <= max &&
      (!query || t.note?.toLowerCase().includes(query) || t.category.toLowerCase().includes(query) ||
        CATEGORY_META[t.category]?.labelEn.toLowerCase().includes(query) || CATEGORY_META[t.category]?.labelBn.includes(query) || (digits !== '' && String(t.amount).includes(digits)))
  }).sort((a, b) => (sort === 'amount' ? b.amount - a.amount : sort === 'category' ? a.category.localeCompare(b.category) : 0) ||
    (b.date ?? '').localeCompare(a.date ?? '') || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
}

export const TRANSACTION_PAGE_SIZE = 50

export function transactionPage(rows: Transaction[], requested: number) {
  const last = Math.max(0, Math.ceil(rows.length / TRANSACTION_PAGE_SIZE) - 1)
  const current = Math.max(0, Math.min(Number.isSafeInteger(requested) ? requested : 0, last))
  const start = current * TRANSACTION_PAGE_SIZE
  return { current, start, visible: rows.slice(start, start + TRANSACTION_PAGE_SIZE) }
}
