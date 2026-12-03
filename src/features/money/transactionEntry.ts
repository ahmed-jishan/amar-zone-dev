import type { Transaction, TransactionType, Wallet } from '@/lib/types'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from './constants'
import { cents, managedPosting, parseMoneyInput, validDate, type NewTransaction } from './ledger'

export type EntryIssue = 'stale' | 'linked' | 'originalWallet' | 'wallet' | 'amount' | 'currency' | 'category' | 'date' | 'future'

export type TransactionDraft = Pick<Transaction, 'type' | 'category' | 'date'> & {
  amount: string
  amountCurrency?: string
  note: string
  walletId: string
}

export function walletCode(wallet?: Wallet) {
  const code = typeof wallet?.currency === 'string' ? wallet.currency.trim().toUpperCase() : undefined
  return code && /^[A-Z]{3}$/.test(code) ? code : undefined
}

export function createTransactionDraft(wallets: readonly Wallet[], today: string, selectedWalletId?: string | null, original?: Transaction, initialType: TransactionType = 'expense'): TransactionDraft {
  const type = original?.type ?? initialType
  const walletId = original ? original.walletId ?? '' : selectedWalletId ?? (wallets.length === 1 ? wallets[0].id : '')
  const units = original ? cents(original.amount) : 0
  // Format stored cents directly so legacy floating-point noise is not editable text.
  const amount = !original ? '' : units > 0
    ? `${Math.floor(units / 100)}.${String(units % 100).padStart(2, '0')}`
    : String(original.amount)
  return {
    type,
    category: original?.category ?? (type === 'income' ? 'other-income' : 'other'),
    date: original?.date ?? today,
    amount,
    amountCurrency: walletCode(wallets.find(wallet => wallet.id === walletId)),
    note: original?.note ?? '',
    walletId,
  }
}

export function entryIsDirty(draft: TransactionDraft, initial: TransactionDraft) {
  return draft.type !== initial.type || draft.category !== initial.category || draft.date !== initial.date ||
    draft.note !== initial.note || draft.walletId !== initial.walletId || draft.amount !== initial.amount ||
    (draft.amount.trim() !== '' && draft.amountCurrency !== initial.amountCurrency)
}

export function transactionEditIssue(original: Transaction | undefined, live: Transaction | undefined, originalCurrency: string | undefined, wallets: readonly Wallet[]): EntryIssue | undefined {
  if (!original) return
  // The ledger replaces edited rows immutably. A stale editor must never overwrite a newer row.
  if (original !== live) return 'stale'
  if (managedPosting(original)) return 'linked'
  if (!originalCurrency || walletCode(wallets.find(wallet => wallet.id === original.walletId)) !== originalCurrency) return 'originalWallet'
}

export function validateTransactionDraft(draft: TransactionDraft, wallets: readonly Wallet[], today: string, original?: Transaction): { issue: EntryIssue } | { value: NewTransaction } {
  const code = walletCode(wallets.find(wallet => wallet.id === draft.walletId))
  if (!code) return { issue: 'wallet' }
  const amount = parseMoneyInput(draft.amount)
  const units = cents(amount)
  if (!(units > 0)) return { issue: 'amount' }

  // Check the entered minor units before accepting a large decimal rounded by Number().
  const [whole, fraction] = draft.amount.trim().split('.')
  const intended = (whole ? parseMoneyInput(whole) * 100 : 0) +
    (fraction ? parseMoneyInput(fraction) * (fraction.length === 1 ? 10 : 1) : 0)
  if (intended !== units) return { issue: 'amount' }
  if (draft.amountCurrency !== code) return { issue: 'currency' }

  const categories: readonly Transaction['category'][] = draft.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
  if (!categories.includes(draft.category)) return { issue: 'category' }
  if (!validDate(draft.date)) return { issue: 'date' }
  if (draft.date > today) return { issue: 'future' }
  return { value: {
    type: draft.type,
    category: draft.category,
    date: draft.date,
    amount,
    note: draft.note.trim() || undefined,
    isRecurring: original?.isRecurring ?? false,
    walletId: draft.walletId,
  } }
}
