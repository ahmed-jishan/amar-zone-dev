import type { Loan, LoanEntry, Transaction, Wallet } from '@/lib/types'
import { generateId } from '@/lib/utils/helpers'

export type MoneyResult = string | null // Rejection reason, or null after a successful commit.
export type NewTransaction = Omit<Transaction, 'id' | 'createdAt' | 'status'>

// Account in integer minor units. Tolerate floating-point noise from existing balances,
// but never silently round a real fractional cent, coerce a string, or turn NaN into zero.
export function cents(value: number): number {
  if (!Number.isFinite(value)) return NaN
  const units = Math.round(value * 100)
  return Number.isSafeInteger(units) && (value === units / 100 ||
    (units !== 0 && Math.abs(value - units / 100) <= Math.min(1e-10, Math.abs(value) * Number.EPSILON * 2))) ? units : NaN
}

export function parseMoneyInput(text: string): number {
  const value = text.trim().replace(/[\u09e6-\u09ef]/g, digit => String(digit.charCodeAt(0) - 0x09e6))
  return /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value) && Number.isFinite(cents(Number(value))) ? Number(value) : NaN
}

export function validDate(value: string): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function makePosting(row: NewTransaction): Transaction {
  return { ...row, id: generateId(), createdAt: new Date().toISOString(), status: 'completed' }
}

export function managedPosting(t: Pick<Transaction, 'category' | 'tags'>): boolean {
  return t.category === 'transfer' || t.category === 'adjustment' || t.category === 'loan-repayment' ||
    (t.tags != null && (!Array.isArray(t.tags) || t.tags.some(tag => ['loan', 'savings-goal', 'transfer', 'reconciliation', 'opening-balance'].includes(tag))))
}

/** Apply only the net change per wallet. Never use the currently selected wallet for a historical posting. */
export function postWalletChanges(wallets: Wallet[], add: Transaction[], remove: Transaction[] = [], undoFloors?: Map<string, number>): Wallet[] | string {
  const deltas = new Map<string, number>()
  for (const [rows, sign] of [[remove, -1], [add, 1]] as const) {
    for (const row of rows) {
      if (row.status === 'pending' || row.status === 'cancelled') continue
      if (row.status !== 'completed' || (row.type !== 'income' && row.type !== 'expense') || !(cents(row.amount) > 0)) {
        return 'A posting has an invalid amount or status. Nothing was changed.'
      }
      if (!row.walletId || !wallets.some(w => w.id === row.walletId)) return 'The original wallet is missing. Nothing was changed.'
      const delta = (deltas.get(row.walletId) ?? 0) + sign * (row.type === 'income' ? 1 : -1) * cents(row.amount)
      if (!Number.isSafeInteger(delta)) return 'Amount is too large. Nothing was changed.'
      deltas.set(row.walletId, delta)
    }
  }
  const result = [...wallets]
  for (const [id, delta] of Array.from(deltas)) {
    const index = wallets.findIndex(w => w.id === id)
    const wallet = wallets[index]
    const after = cents(wallet.balance) + delta
    if (!Number.isSafeInteger(after) || cents(after / 100) !== after) return 'Wallet balance is invalid or too large. Nothing was changed.'
    if (delta < 0 && after < (undoFloors?.get(id) ?? 0)) return `Insufficient funds in ${wallet.name}. Check its actual balance in Wallet Tools.`
    if (delta) result[index] = { ...wallet, balance: after / 100 }
  }
  return result
}

export function loanPosting(loan: Pick<Loan, 'direction' | 'walletId' | 'personName' | 'id'>, kind: LoanEntry['type'], amount: number, date: string, note?: string) {
  const incoming = (loan.direction === 'taken') === (kind === 'added')
  const label = kind === 'repaid' ? (incoming ? 'Repayment received from' : 'Repayment paid to') : (incoming ? 'Borrowed from' : 'Lent to')
  return makePosting({ type: incoming ? 'income' : 'expense', amount,
    category: kind === 'repaid' ? 'loan-repayment' : incoming ? 'other-income' : 'other',
    walletId: loan.walletId, date, note: note || `${label} ${loan.personName}`, isRecurring: false, tags: ['loan', loan.id] })
}

export function loanProgress(loan: Loan) {
  const principal = cents(loan.initialAmount) + loan.entries.reduce((n, e) => n + (e.type === 'added' ? cents(e.amount) : 0), 0)
  const repaid = loan.entries.reduce((n, e) => n + (e.type === 'repaid' ? cents(e.amount) : 0), 0)
  return { principal: principal / 100, repaid: repaid / 100, percent: principal > 0 ? Math.min(100, repaid / principal * 100) : 0 }
}
