import { useMoneyStore } from '@/features/money/store/moneyStore'
import { createTransactionDraft, validateTransactionDraft, walletCode, type EntryIssue, type TransactionDraft } from '@/features/money/transactionEntry'
import { todayISO, toLocalDateISO } from '@/features/money/utils'
import type { Transaction, Wallet } from '@/lib/types'
import { generateId } from '@/lib/utils/helpers'

export type IncomeCommand = { amount: string; currency?: string; date: string }

export function commandWallets(wallets: readonly Wallet[], currency?: string) {
  return wallets.filter(wallet => {
    const code = walletCode(wallet)
    return Boolean(code && (!currency || code === currency))
  })
}

export function createIncomeReview(command: IncomeCommand, today = todayISO()) {
  const money = useMoneyStore.getState()
  const choices = commandWallets(money.wallets, command.currency)
  const target = choices.find(wallet => wallet.id === money.selectedWalletId) ?? choices.find(wallet => wallet.isDefault)
  const priorDay = new Date(`${today}T12:00:00`)
  priorDay.setDate(priorDay.getDate() - 1)
  const date = command.date === 'today' ? today : command.date === 'yesterday' ? toLocalDateISO(priorDay) : command.date
  return {
    id: generateId(),
    draft: {
      ...createTransactionDraft(choices, today, target?.id, undefined, 'income'),
      date, amount: command.amount, ...(command.currency && { amountCurrency: command.currency }),
    },
  }
}

export function saveIncomeReview(id: string, draft: TransactionDraft): { posting: Transaction } | { issue: EntryIssue } | { error: string } {
  const money = useMoneyStore.getState()
  if (draft.type !== 'income') return { error: 'Only income can be recorded from this review.' } as const
  const validated = validateTransactionDraft(draft, money.wallets, todayISO())
  if ('issue' in validated) return validated
  const error = money.addTransaction(validated.value, id)
  if (error !== null) return { error } as const
  const posting = useMoneyStore.getState().transactions.find(row => row.id === id)
  return posting ? { posting } as const : { error: 'Save could not be verified. Check Money before trying again.' } as const
}

export function undoIncomeReview(posting: Transaction) {
  const money = useMoneyStore.getState()
  if (money.transactions.find(row => row.id === posting.id) !== posting) return 'This entry changed. Review it in Money before removing it.'
  return money.deleteTransaction(posting.id)
}
