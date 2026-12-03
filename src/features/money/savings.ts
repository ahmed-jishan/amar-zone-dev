import type { SavingsGoal, Transaction, Wallet } from '@/lib/types'

export const isGoalPosting = (row: Transaction, goalId: string) => Array.isArray(row.tags) && row.tags[0] === 'savings-goal' && row.tags[1] === goalId

/** A wallet is a currency anchor; it does not contain a second copy of the savings. */
export function goalSupportsWallet(goal: SavingsGoal, wallet: Wallet, wallets: readonly Wallet[], rows: readonly Transaction[]) {
  if (!/^[A-Z]{3}$/.test(wallet.currency)) return false
  const anchor = wallets.find(item => item.id === goal.walletId)
  if (anchor && anchor.currency !== wallet.currency) return false
  return rows.every(row => !isGoalPosting(row, goal.id) || wallets.find(item => item.id === row.walletId)?.currency === wallet.currency)
}
