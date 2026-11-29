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
  const categories = new Set(filter.categories)
  const min = filter.minAmount ? Number(filter.minAmount) : -Infinity
  const max = filter.maxAmount ? Number(filter.maxAmount) : Infinity
  return rows.filter(t => {
    const date = t.date?.slice(0, 10) ?? ''
    return (filter.type === 'all' || t.type === filter.type) && (!filter.walletId || t.walletId === filter.walletId) &&
      (!categories.size || categories.has(t.category)) && (!filter.dateFrom || date >= filter.dateFrom) &&
      (!filter.dateTo || (date && date <= filter.dateTo)) && (!filter.minAmount || t.amount >= min) && (!filter.maxAmount || t.amount <= max) &&
      (!query || t.note?.toLowerCase().includes(query) || t.category.toLowerCase().includes(query) || String(t.amount).includes(query))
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
