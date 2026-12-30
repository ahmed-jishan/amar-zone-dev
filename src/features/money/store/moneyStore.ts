import { create } from 'zustand'
import { durablePersist, DurableStorageError } from '@/lib/store/durablePersist'
import type {
  Transaction, Loan, MonthlyBudget, SavingsGoal, Wallet, Subscription, LoanEntry, FinancialInsight,
  CategoryLimit, RecurringTemplate, Asset, NetWorthSnapshot, SpendingPulse, ExpenseCategory
} from '@/lib/types'
import { generateId } from '@/lib/utils/helpers'
import { toLocalDateISO, todayISO } from '@/features/money/utils'
import { getNextScheduleDate, getScheduleHead, scheduleBinding, validSchedulePlan, type ScheduleItem } from '../recurring'
import { cents, loanPosting, makePosting, managedPosting, postWalletChanges, validDate, type MoneyResult, type NewTransaction } from '../ledger'
import { selectBudgetUsage, selectCategoryBreakdown, selectCurrencyTransactions, selectIncomeBreakdown, selectMoneyReport, selectMonthSummary, selectNetWorth } from '../selectors'
import { goalSupportsWallet } from '../savings'

// ─── Undo Action Types ───
type MoneyUndoAction = { rows: { txn: Transaction; fromEnd: number }[]; loan?: Loan; loanIndex?: number; floors: Map<string, number> }
type NewLoan = Pick<Loan, 'personName' | 'amount' | 'direction' | 'date' | 'dueDate' | 'note' | 'walletId'>
type LoanDetails = Pick<Loan, 'personName' | 'dueDate' | 'note'>
type NewPlan<T> = Omit<T, 'id' | 'walletId' | 'updatedAt'> & { walletId: string }

interface MoneyState {
  transactions: Transaction[]
  loans: Loan[]
  budgets: MonthlyBudget[]
  savingsGoals: SavingsGoal[]
  wallets: Wallet[]
  subscriptions: Subscription[]
  insights: FinancialInsight[]

  // ── Phase 1+2 Premium State ──
  categoryLimits: CategoryLimit[]
  recurringTemplates: RecurringTemplate[]
  assets: Asset[]
  netWorthHistory: NetWorthSnapshot[]

  // ── UI State ──
  selectedWalletId: string | null
  viewMode: 'overview' | 'transactions' | 'loans' | 'analytics' | 'budget' | 'goals' | 'bills'
  timeRange: 'week' | 'month' | 'quarter' | 'year'
  searchQuery: string
  sortMode: 'date' | 'amount' | 'category'
  filterCategory: string | null
  filterType: 'all' | 'income' | 'expense'

  // ── Actions: Transactions ──
  addTransaction: (t: NewTransaction, receiptId?: string) => MoneyResult
  updateTransaction: (id: string, updates: Partial<Transaction>) => MoneyResult
  deleteTransaction: (id: string) => MoneyResult
  bulkDeleteTransactions: (ids: string[]) => MoneyResult
  getMonthSummary: (month: string) => { income: number; expense: number; balance: number }
  getCategoryBreakdown: (month: string) => Record<string, number>
  getIncomeBreakdown: (month: string) => Record<string, number>

  // ── Actions: Loans ──
  addLoan: (l: NewLoan) => MoneyResult
  updateLoan: (id: string, updates: Partial<LoanDetails>) => MoneyResult
  deleteLoan: (id: string) => MoneyResult
  settleLoan: (id: string) => MoneyResult
  addLoanEntry: (loanId: string, kind: LoanEntry['type'], amount: number, note: string, date: string) => MoneyResult
  getLoanStatus: (loan: Loan) => 'active' | 'settled' | 'overdue'

  // ── Actions: Budgets ──
  setBudget: (budget: MonthlyBudget) => MoneyResult
  getBudgetForMonth: (month: string) => MonthlyBudget | undefined

  // ── Actions: Savings Goals ──
  addSavingsGoal: (g: Omit<SavingsGoal, 'id' | 'createdAt'>) => MoneyResult
  assignSavingsGoalWallet: (id: string, walletId: string) => MoneyResult
  deleteSavingsGoal: (id: string) => MoneyResult
  contributeToGoal: (id: string, amount: number, walletId?: string) => MoneyResult
  withdrawFromGoal: (id: string, amount: number, walletId?: string) => MoneyResult

  // ── Actions: Wallets ──
  addWallet: (w: Omit<Wallet, 'id'>) => MoneyResult
  updateWallet: (id: string, updates: Partial<Wallet>) => MoneyResult
  deleteWallet: (id: string) => MoneyResult
  setDefaultWallet: (id: string) => void
  transferWalletBalance: (fromWalletId: string, toWalletId: string, amount: number) => MoneyResult
  reconcileWalletBalance: (walletId: string, balance: number, note?: string) => MoneyResult

  // ── Actions: Subscriptions ──
  addSubscription: (s: NewPlan<Subscription>) => MoneyResult
  updateSubscription: (id: string, updates: Partial<Omit<Subscription, 'id' | 'updatedAt'>>) => MoneyResult
  deleteSubscription: (id: string) => MoneyResult
  pauseSubscription: (id: string) => MoneyResult
  resumeSubscription: (id: string) => MoneyResult

  // ── Actions: Insights ──
  generateInsights: () => void
  dismissInsight: (id: string) => void
  markInsightRead: (id: string) => void

  // ── Phase 1+2 Premium Actions ──
  setCategoryLimit: (limit: CategoryLimit) => void
  removeCategoryLimit: (category: ExpenseCategory) => void
  getSpendingPulse: () => SpendingPulse

  // Recurring Templates
  addRecurringTemplate: (t: NewPlan<RecurringTemplate>) => MoneyResult
  updateRecurringTemplate: (id: string, updates: Partial<Omit<RecurringTemplate, 'id' | 'updatedAt'>>) => MoneyResult
  deleteRecurringTemplate: (id: string) => MoneyResult
  pauseRecurringTemplate: (id: string) => MoneyResult
  resumeRecurringTemplate: (id: string) => MoneyResult
  postScheduleItem: (item: ScheduleItem, walletId?: string) => MoneyResult
  skipScheduleItem: (item: ScheduleItem) => MoneyResult
  processRecurringTemplates: (items: readonly ScheduleItem[]) => MoneyResult

  // Assets & Net Worth
  addAsset: (a: Omit<Asset, 'id'>) => void
  updateAsset: (id: string, updates: Partial<Asset>) => void
  deleteAsset: (id: string) => void
  calculateNetWorth: () => { totalAssets: number; totalLiabilities: number; netWorth: number }

  // ── Undo ──
  undoStack: MoneyUndoAction[]
  canUndo: boolean
  undo: () => MoneyResult

  // ── UI Setters ──
  setSelectedWallet: (id: string | null) => void
  setViewMode: (mode: MoneyState['viewMode']) => void
  setTimeRange: (range: MoneyState['timeRange']) => void
  setSearchQuery: (q: string) => void
  setSortMode: (mode: MoneyState['sortMode']) => void
  setFilterCategory: (cat: string | null) => void
  setFilterType: (type: MoneyState['filterType']) => void
}

/**
 * ─── FINANCIAL INTEGRITY RULES ───
 *
 * R1: Every transaction MUST update exactly one wallet's balance.
 * R2: Every wallet balance change MUST have a corresponding transaction record.
 * R3: Transfer MUST create TWO paired transactions (expense from source, income to target).
 * R4: Reconcile MUST create an adjustment transaction for the difference.
 * R5: All wallet operations MUST check sufficient balance before expense.
 * R6: Lending and repaying borrowed principal debit cash; borrowing and collecting credit it.
 * R7: Savings contributions MUST deduct from wallet + create expense transaction.
 * R8: Net Worth calculation MUST avoid double-counting wallet + savings goal overlap.
 */

// A dated row changes the balance the moment it is saved, so it must already have happened.
const FUTURE_DATE = 'Money that has not moved yet cannot be recorded. Choose today or an earlier date, not a future one.'
const LOAN_DUE_EARLY = 'The due date cannot be earlier than the loan date.'

function defaultWalletId(s: MoneyState) {
  return s.wallets.find(w => w.id === s.selectedWalletId)?.id ?? s.wallets.find(w => w.isDefault)?.id ?? s.wallets[0]?.id
}

function reportRows(s: MoneyState) {
  const id = defaultWalletId(s)
  return selectCurrencyTransactions(s.transactions, s.wallets, s.wallets.find(w => w.id === id)?.currency)
}

function scheduleWalletError(wallets: Wallet[], walletId?: string, reviewedCurrency?: string): MoneyResult {
  const binding = scheduleBinding(wallets, walletId)
  if (!binding.walletId || !binding.currency) return 'Choose an existing wallet with a known currency.'
  if (reviewedCurrency && binding.currency !== reviewedCurrency) return `Choose a wallet in ${reviewedCurrency}. Currency is not converted.`
  return null
}

function scheduleUpdatedAt(previous?: string) {
  const now = new Date()
  // The backup merger must see a newer revision even for two edits within one millisecond.
  const afterPrevious = new Date(Date.parse(previous ?? '') + 1)
  return (afterPrevious > now ? afterPrevious : now).toISOString()
}

function matchesScheduleReview(current: ScheduleItem, reviewed: ScheduleItem) {
  if (reviewed.isNext !== true || current.kind !== reviewed.kind || current.id !== reviewed.id || current.date !== reviewed.date ||
    current.title !== reviewed.title || current.amount !== reviewed.amount || current.type !== reviewed.type ||
    current.walletId !== reviewed.walletId || current.currency !== reviewed.currency) return false
  const a = current.source, b = reviewed.source
  if (!b || a.id !== b.id || a.amount !== b.amount || a.category !== b.category || a.note !== b.note ||
    a.status !== b.status || a.walletId !== b.walletId || a.dayOfMonth !== b.dayOfMonth || a.updatedAt !== b.updatedAt) return false
  if (current.kind === 'subscription' && reviewed.kind === 'subscription') {
    return current.source.nextBillingDate === reviewed.source.nextBillingDate && current.source.billingCycle === reviewed.source.billingCycle &&
      current.source.name === reviewed.source.name
  }
  if (current.kind === 'recurring' && reviewed.kind === 'recurring') {
    const a = current.source, b = reviewed.source
    return a.nextDate === b.nextDate && a.interval === b.interval && a.type === b.type && a.dayOfWeek === b.dayOfWeek &&
      (a.tags === undefined ? b.tags === undefined : Array.isArray(b.tags) && a.tags.length === b.tags.length && a.tags.every((tag, i) => tag === b.tags?.[i]))
  }
  return false
}

function removePostings(s: MoneyState, ids: Set<string>, loan?: Loan): Partial<MoneyState> | string {
  const rows = s.transactions.flatMap((txn, i) => ids.has(txn.id) ? [{ txn, fromEnd: s.transactions.length - i - 1 }] : [])
  if (rows.length !== ids.size) return 'The selection changed. Nothing was deleted.'
  const wallets = postWalletChanges(s.wallets, [], rows.map(r => r.txn))
  if (typeof wallets === 'string') return wallets
  // Undo may restore a known legacy overdraft, but must never deepen it.
  const floors = new Map(s.wallets.filter((w, i) => w.balance < 0 && wallets[i] !== w).map(w => [w.id, cents(w.balance)]))
  return { wallets, transactions: s.transactions.filter(t => !ids.has(t.id)),
    ...(loan ? { loans: s.loans.filter(l => l.id !== loan.id) } : {}),
    undoStack: [{ rows, loan, loanIndex: loan ? s.loans.indexOf(loan) : undefined, floors }, ...s.undoStack].slice(0, 50), canUndo: true }
}

export const useMoneyStore = create<MoneyState>()(
  durablePersist(
    (set, get) => {
      function commit(change: (s: MoneyState) => Partial<MoneyState> | string): MoneyResult {
        const next = change(get())
        if (typeof next === 'string') return next
        try { set(next) } catch (error) {
          if (error instanceof DurableStorageError) return error.message
          throw error
        }
        return null
      }

      function commitSchedule(items: readonly ScheduleItem[], mode: 'post' | 'skip', walletId?: string): MoneyResult {
        return commit(s => {
          if (!items?.length) return 'Review at least one scheduled occurrence first.'
          const today = todayISO()
          const bills = new Map(s.subscriptions.map(source => [source.id, source]))
          const recurring = new Map(s.recurringTemplates.map(source => [source.id, source]))
          const billUpdates = new Map<string, Subscription>()
          const recurringUpdates = new Map<string, RecurringTemplate>()
          const posted = new Set(s.transactions.map(t => t.id))
          for (const action of s.undoStack) for (const { txn } of action.rows) posted.add(txn.id)
          const transactions: Transaction[] = []
          let wallets = s.wallets

          for (const item of items) {
            const bill = item?.kind === 'subscription' ? bills.get(item.source?.id) : undefined
            const template = item?.kind === 'recurring' ? recurring.get(item.source?.id) : undefined
            const current = bill ? getScheduleHead({ kind: 'subscription', source: bill }, s.wallets, today)
              : template ? getScheduleHead({ kind: 'recurring', source: template }, s.wallets, today) : undefined
            if (!current || !matchesScheduleReview(current, item) || (current.kind === 'subscription' ? billUpdates : recurringUpdates).has(current.source.id)) {
              return 'The scheduled occurrence changed or is not current. Review it again. Nothing was changed.'
            }
            const next = getNextScheduleDate(current)
            if (!next) return 'The next scheduled date is outside the supported calendar. Nothing was changed.'
            let resolvedWalletId = current.source.walletId

            if (mode === 'post') {
              if (item.isDue !== true || !current.isDue) return 'Only the current due occurrence can be recorded.'
              if (posted.has(current.id)) return 'This occurrence already has a ledger entry or is pending Undo.'
              if (resolvedWalletId !== undefined && walletId !== undefined && resolvedWalletId !== walletId) {
                return 'This occurrence is bound to a different wallet. Review the plan again.'
              }
              resolvedWalletId ??= walletId
              const error = scheduleWalletError(s.wallets, resolvedWalletId, current.currency)
              if (error) return error
              const txn: Transaction = { id: current.id, type: current.type, amount: current.amount, category: current.source.category,
                note: current.title, date: current.date, createdAt: new Date().toISOString(), isRecurring: false, status: 'completed', walletId: resolvedWalletId,
                ...(current.kind === 'recurring' && current.source.tags ? { tags: [...current.source.tags] } : {}) }
              const changed = postWalletChanges(wallets, [txn])
              if (typeof changed === 'string') return `${current.title}: ${changed}`
              wallets = changed
              transactions.push(txn)
            }

            const fields = { updatedAt: scheduleUpdatedAt(current.source.updatedAt), ...(next.dayOfMonth === undefined ? {} : { dayOfMonth: next.dayOfMonth }),
              ...(resolvedWalletId === undefined ? {} : { walletId: resolvedWalletId }) }
            if (current.kind === 'subscription') billUpdates.set(current.source.id, { ...current.source, ...fields, nextBillingDate: next.date })
            else recurringUpdates.set(current.source.id, { ...current.source, ...fields, nextDate: next.date })
          }

          return {
            ...(transactions.length ? { wallets, transactions: [...transactions.reverse(), ...s.transactions] } : {}),
            ...(billUpdates.size ? { subscriptions: s.subscriptions.map(b => billUpdates.get(b.id) ?? b) } : {}),
            ...(recurringUpdates.size ? { recurringTemplates: s.recurringTemplates.map(t => recurringUpdates.get(t.id) ?? t) } : {}),
          }
        })
      }
      return {
      transactions: [],
      loans: [],
      budgets: [],
      savingsGoals: [],
      wallets: [
        { id: 'default', name: 'Cash', type: 'cash', balance: 0, currency: 'BDT', color: '#10b981', icon: '💵', isDefault: true }
      ],
      subscriptions: [],
      insights: [],
      categoryLimits: [],
      recurringTemplates: [],
      assets: [],
      netWorthHistory: [],
      selectedWalletId: 'default',
      viewMode: 'overview',
      timeRange: 'month',
      searchQuery: '',
      sortMode: 'date',
      filterCategory: null,
      filterType: 'all',
      undoStack: [],
      canUndo: false,

      // ──────────────────────────────────────────
      // ── Transactions ──
      // ──────────────────────────────────────────

      addTransaction: (t, receiptId) => commit(s => {
        if (!validDate(t.date)) return 'Choose a valid transaction date.'
        if (t.date > todayISO()) return FUTURE_DATE
        if (managedPosting(t)) return 'Use Wallet Tools, Loans or Goals to record this movement.'
        if (receiptId && s.transactions.some(row => row.id === receiptId)) return 'This reviewed entry was already saved.'
        const txn = makePosting({ ...t, walletId: t.walletId ?? defaultWalletId(s) })
        if (receiptId) txn.id = receiptId
        const wallets = postWalletChanges(s.wallets, [txn])
        return typeof wallets === 'string' ? wallets : { wallets, transactions: [txn, ...s.transactions] }
      }),

      updateTransaction: (id, updates) => commit(s => {
        const previous = s.transactions.find(t => t.id === id)
        if (!previous) return 'Transaction not found.'
        const next = { ...previous, ...updates, id, createdAt: previous.createdAt, updatedAt: new Date().toISOString() }
        if (managedPosting(previous) || managedPosting(next)) return 'Linked postings cannot be edited as standalone transactions.'
        if (!validDate(next.date) || !(cents(next.amount) > 0) || !s.wallets.some(w => w.id === next.walletId)) return 'Choose a valid wallet, amount and date.'
        if (next.date !== previous.date && next.date > todayISO()) return FUTURE_DATE
        const wallets = postWalletChanges(s.wallets, [next], [previous])
        return typeof wallets === 'string' ? wallets : { wallets, transactions: s.transactions.map(t => t.id === id ? next : t) }
      }),

      deleteTransaction: id => get().bulkDeleteTransactions([id]),
      bulkDeleteTransactions: (ids) => commit(s => {
        const selected = new Set(ids)
        if (!selected.size) return 'No transactions selected.'
        const transferGroups = new Map<string, Transaction[]>()
        for (const row of s.transactions) {
          if (row.category !== 'transfer' || row.tags?.[0] !== 'transfer' || !row.tags[1]) continue
          const group = transferGroups.get(row.tags[1]) ?? []
          group.push(row)
          transferGroups.set(row.tags[1], group)
        }
        for (const row of s.transactions) {
          if (!selected.has(row.id)) continue
          if (row.tags != null && !Array.isArray(row.tags)) return 'Posting links are invalid. Nothing was deleted.'
          if (row.tags?.includes('loan') || row.tags?.includes('savings-goal')) return 'Loan and savings postings cannot be deleted separately from their records.'
          if (row.category !== 'transfer') continue
          const pair = row.tags?.[0] === 'transfer' ? transferGroups.get(row.tags[1]) : undefined
          if (!pair || pair.length !== 2 || pair[0].walletId === pair[1].walletId || pair[0].type === pair[1].type ||
            pair[0].amount !== pair[1].amount || pair[0].status !== pair[1].status) return 'Transfer pair is missing or inconsistent. Nothing was deleted.'
          pair.forEach(t => selected.add(t.id))
        }
        return removePostings(s, selected)
      }),

      getMonthSummary: month => selectMonthSummary(reportRows(get()), month),
      getCategoryBreakdown: month => selectCategoryBreakdown(reportRows(get()), month),
      getIncomeBreakdown: month => selectIncomeBreakdown(reportRows(get()), month),

      // ──────────────────────────────────────────
      // ── Loans (Wallet-Integrated) ──
      // ──────────────────────────────────────────

      addLoan: l => commit(s => {
        if (!l.personName?.trim() || !['given', 'taken'].includes(l.direction)) return 'Enter a person and choose whether you lent or borrowed.'
        if (!(cents(l.amount) > 0)) return 'Enter a positive loan amount with at most two decimal places.'
        if (!validDate(l.date) || (l.dueDate && !validDate(l.dueDate))) return 'Choose a valid loan date.'
        if (l.date > todayISO()) return FUTURE_DATE
        if (l.dueDate && l.dueDate < l.date) return LOAN_DUE_EARLY
        const loan: Loan = { ...l, personName: l.personName.trim(), id: generateId(), walletId: l.walletId ?? defaultWalletId(s),
          initialAmount: l.amount, currentBalance: l.amount, entries: [], settled: false, status: 'active', reminderEnabled: true }
        loan.status = s.getLoanStatus(loan)
        const txn = loanPosting(loan, 'added', l.amount, l.date)
        const wallets = postWalletChanges(s.wallets, [txn])
        return typeof wallets === 'string' ? wallets : { wallets, loans: [...s.loans, loan], transactions: [txn, ...s.transactions] }
      }),

      updateLoan: (id, updates) => commit(s => {
        const loan = s.loans.find(l => l.id === id)
        if (!loan) return 'Loan not found.'
        if (Object.keys(updates).some(key => !['personName', 'dueDate', 'note'].includes(key))) return 'Use a loan entry to change principal.'
        const next = { ...loan, ...updates }
        if (!next.personName?.trim() || (next.dueDate && !validDate(next.dueDate))) return 'Enter a name and a valid due date.'
        if (updates.dueDate && updates.dueDate !== loan.dueDate && updates.dueDate < loan.date.slice(0, 10)) return LOAN_DUE_EARLY
        return { loans: s.loans.map(l => l.id === id ? { ...next, status: s.getLoanStatus(next) } : l) }
      }),

      deleteLoan: id => commit(s => {
        const loan = s.loans.find(l => l.id === id)
        if (!loan) return 'Loan not found.'
        const ids = s.transactions.filter(t => t.tags?.[0] === 'loan' && t.tags[1] === id).map(t => t.id)
        return removePostings(s, new Set(ids), loan)
      }),

      settleLoan: id => {
        const loan = get().loans.find(l => l.id === id)
        return loan ? get().addLoanEntry(id, 'repaid', loan.currentBalance, '', todayISO()) : 'Loan not found.'
      },

      addLoanEntry: (loanId, kind, amount, note, date) => commit(s => {
        const loan = s.loans.find(l => l.id === loanId)
        if (!loan) return 'Loan not found.'
        const balance = cents(loan.currentBalance), units = cents(amount)
        if (!['given', 'taken'].includes(loan.direction) || !(balance >= 0) || !Array.isArray(loan.entries)) return 'This loan has an invalid recorded balance or history.'
        if ((kind !== 'added' && kind !== 'repaid') || !(units > 0) || !validDate(date)) return 'Choose a valid date and enter a positive amount with at most two decimal places.'
        if (date > todayISO()) return FUTURE_DATE
        if (date < loan.date.slice(0, 10)) return 'This date is before the loan started. Choose the loan date or later.'
        if (kind === 'repaid' && (loan.settled || units > balance)) return 'Repayment cannot exceed the outstanding loan.'
        const after = balance + (kind === 'added' ? units : -units)
        if (!Number.isSafeInteger(after) || cents(after / 100) !== after) return 'Loan amount is too large.'
        const txn = loanPosting(loan, kind, amount, date, note)
        const wallets = postWalletChanges(s.wallets, [txn])
        if (typeof wallets === 'string') return wallets
        const entry: LoanEntry = { id: generateId(), type: kind, amount, date, note, balanceAfter: after / 100 }
        const next = { ...loan, entries: [...loan.entries, entry], currentBalance: entry.balanceAfter, settled: after === 0 }
        return { wallets, transactions: [txn, ...s.transactions], loans: s.loans.map(l => l.id === loanId ? { ...next, status: s.getLoanStatus(next) } : l) }
      }),

      getLoanStatus: (loan) => {
        if (loan.settled || loan.currentBalance <= 0) return 'settled'
        if (loan.dueDate && loan.dueDate < todayISO()) return 'overdue'
        return 'active'
      },

      // ── Budgets ──
      setBudget: (budget) =>
        commit((s) => {
          const exists = s.budgets.find((b) => b.month === budget.month)
          return {
            budgets: exists
              ? s.budgets.map((b) => (b.month === budget.month ? budget : b))
              : [...s.budgets, budget],
          }
        }),

      getBudgetForMonth: (month) => {
        return get().budgets.find((b) => b.month === month)
      },

      // ── Savings Goals ──
      addSavingsGoal: g => commit(s => {
        const wallet = s.wallets.find(item => item.id === g.walletId)
        if (!wallet || !/^[A-Z]{3}$/.test(wallet.currency)) return 'Choose a wallet to assign the goal currency.'
        if (!g.title?.trim() || !(cents(g.targetAmount) > 0) || !(cents(g.currentAmount) >= 0) || cents(g.currentAmount) > cents(g.targetAmount) || (g.deadline && !validDate(g.deadline))) {
          return 'Enter a valid goal name, target, opening savings and optional deadline.'
        }
        return { savingsGoals: [...s.savingsGoals, { ...g, title: g.title.trim(), id: generateId(), createdAt: new Date().toISOString() }] }
      }),

      assignSavingsGoalWallet: (id, walletId) => commit(s => {
        const goal = s.savingsGoals.find(item => item.id === id), wallet = s.wallets.find(item => item.id === walletId)
        if (!goal || !wallet || !goalSupportsWallet(goal, wallet, s.wallets, s.transactions)) return 'That wallet does not match the goal and its linked postings.'
        return { savingsGoals: s.savingsGoals.map(item => item.id === id ? { ...item, walletId } : item) }
      }),

      deleteSavingsGoal: id => commit(s => {
        const goal = s.savingsGoals.find(item => item.id === id)
        if (!goal || cents(goal.currentAmount) !== 0) return 'Only an empty goal can be removed. Take the savings back to a wallet first.'
        return { savingsGoals: s.savingsGoals.filter(item => item.id !== id) }
      }),

      contributeToGoal: (id, amount, walletId) =>
        commit((s) => {
          const goal = s.savingsGoals.find(g => g.id === id)
          if (!goal || !(cents(amount) > 0) || !(cents(amount) <= cents(goal.targetAmount) - cents(goal.currentAmount))) return 'Enter an amount within the remaining savings target.'
          const wallet = s.wallets.find(item => item.id === walletId), anchor = s.wallets.find(item => item.id === goal.walletId)
          if (!wallet || !anchor || !goalSupportsWallet(goal, wallet, s.wallets, s.transactions)) return 'Confirm the goal currency and a matching wallet before adding savings.'
          const now = new Date().toISOString()
          const today = todayISO()

          // R7: Create expense transaction from wallet for the contribution
          const contributionTxn: Transaction = {
            id: generateId(),
            type: 'expense',
            amount,
            category: 'other',
            note: `Savings contribution: ${goal.title}`,
            date: today,
            createdAt: now,
            isRecurring: false,
            status: 'completed',
            walletId: wallet.id,
            tags: ['savings-goal', id],
          }

          const wallets = postWalletChanges(s.wallets, [contributionTxn])
          if (typeof wallets === 'string') return wallets

          return {
            savingsGoals: s.savingsGoals.map((g) =>
              g.id === id
                ? {
                    ...g,
                    currentAmount: (cents(g.currentAmount) + cents(amount)) / 100,
                  }
                : g
            ),
            transactions: [contributionTxn, ...s.transactions],
            wallets,
          }
        }),

      withdrawFromGoal: (id, amount, walletId) => commit(s => {
        const goal = s.savingsGoals.find(g => g.id === id)
        if (!goal || !(cents(amount) > 0)) return 'Enter a positive amount with at most two decimal places.'
        if (!(cents(amount) <= cents(goal.currentAmount))) return 'You cannot take back more than this goal has saved.'
        const wallet = s.wallets.find(item => item.id === walletId), anchor = s.wallets.find(item => item.id === goal.walletId)
        if (!wallet || !anchor || !goalSupportsWallet(goal, wallet, s.wallets, s.transactions)) return 'Confirm the goal currency and a matching wallet before moving savings.'
        const row = makePosting({ type: 'income', amount, category: 'other-income', note: `Savings taken back: ${goal.title}`,
          date: todayISO(), isRecurring: false, walletId: wallet.id, tags: ['savings-goal', id] })
        const wallets = postWalletChanges(s.wallets, [row])
        if (typeof wallets === 'string') return wallets
        return { wallets, transactions: [row, ...s.transactions],
          savingsGoals: s.savingsGoals.map(g => g.id === id ? { ...g, currentAmount: (cents(g.currentAmount) - cents(amount)) / 100 } : g) }
      }),

      // ──────────────────────────────────────────
      // ── Wallets (Financial Integrity Core) ──
      // ──────────────────────────────────────────

      addWallet: w => commit(s => {
        if (!w.name?.trim() || !(cents(w.balance) >= 0) || !/^[A-Z]{3}$/.test(w.currency)) return 'Enter a wallet name, currency and a nonnegative opening balance (up to two decimals).'
        const wallet = { ...w, id: generateId(), name: w.name.trim(), isDefault: s.wallets.length === 0 || w.isDefault }
        const wallets = [...s.wallets.map(item => wallet.isDefault ? { ...item, isDefault: false } : item), wallet]
        if (w.balance === 0) return { wallets }
        const opening = makePosting({ type: 'income', amount: w.balance, category: 'adjustment',
          note: `Opening balance: ${wallet.name}`, walletId: wallet.id, date: todayISO(), isRecurring: false, tags: ['opening-balance'] })
        return { wallets, transactions: [opening, ...s.transactions] }
      }),

      updateWallet: (id, updates) => {
        if ('balance' in updates && Object.keys(updates).length === 1) return get().reconcileWalletBalance(id, updates.balance!)
        return commit(s => {
          if (!s.wallets.some(w => w.id === id)) return 'Wallet not found.'
          if (Object.keys(updates).some(k => !['name', 'icon', 'color'].includes(k)) || ('name' in updates && !updates.name?.trim())) return 'Only wallet name and appearance can be edited here.'
          return { wallets: s.wallets.map(w => w.id === id ? { ...w, ...updates } : w) }
        })
      },

      deleteWallet: id => commit(s => {
        const wallet = s.wallets.find(w => w.id === id)
        if (!wallet || s.wallets.length <= 1) return 'Keep at least one wallet.'
        if (wallet.balance !== 0 || [s.transactions, s.loans, s.savingsGoals, s.recurringTemplates, s.subscriptions].some(rows => rows.some(row => row.walletId === id)) ||
          s.undoStack.some(action => action.loan?.walletId === id || action.rows.some(r => r.txn.walletId === id))) return 'Only empty wallets without linked records or pending Undo can be deleted.'
        const wallets = s.wallets.filter(w => w.id !== id)
        if (wallet.isDefault) wallets[0] = { ...wallets[0], isDefault: true }
        return { wallets, selectedWalletId: s.selectedWalletId === id ? wallets.find(w => w.isDefault)?.id ?? wallets[0].id : s.selectedWalletId }
      }),

      setDefaultWallet: (id) =>
        set((s) => ({
          wallets: s.wallets.map((w) => ({ ...w, isDefault: w.id === id })),
        })),

      /**
       * R3: Transfer creates TWO paired transactions:
       *   - Expense from source wallet (category: 'transfer')
       *   - Income to target wallet (category: 'transfer')
       * Both transactions are linked via shared tags for audit trail.
       */
      transferWalletBalance: (fromWalletId, toWalletId, amount) =>
        commit((s) => {
          if (fromWalletId === toWalletId || !(cents(amount) > 0)) return 'Choose two different wallets and a positive amount (up to two decimals).'

          const fromWallet = s.wallets.find(w => w.id === fromWalletId)
          const toWallet = s.wallets.find(w => w.id === toWalletId)
          if (!fromWallet || !toWallet) return 'Choose two existing wallets.'
          if (!fromWallet.currency || fromWallet.currency !== toWallet.currency) return 'Transfers require wallets in the same currency; no exchange rate is assumed.'

          const now = new Date().toISOString()
          const today = todayISO()
          const transferGroupId = generateId() // Shared ID to link the pair

          // Expense transaction (money leaves source wallet)
          const txnOut: Transaction = {
            id: generateId(),
            type: 'expense',
            amount,
            category: 'transfer',
            note: `Transfer → ${toWallet.name}`,
            date: today,
            createdAt: now,
            isRecurring: false,
            status: 'completed',
            walletId: fromWalletId,
            tags: ['transfer', transferGroupId],
          }

          // Income transaction (money arrives in target wallet)
          const txnIn: Transaction = {
            id: generateId(),
            type: 'income',
            amount,
            category: 'transfer',
            note: `Transfer ← ${fromWallet.name}`,
            date: today,
            createdAt: now,
            isRecurring: false,
            status: 'completed',
            walletId: toWalletId,
            tags: ['transfer', transferGroupId],
          }

          const wallets = postWalletChanges(s.wallets, [txnOut, txnIn])
          return typeof wallets === 'string' ? wallets : { wallets, transactions: [txnIn, txnOut, ...s.transactions] }
        }),

      /**
       * R4: Reconcile creates an adjustment transaction for the difference.
       * This ensures every wallet balance change has a corresponding audit trail.
       *
       * @param walletId - The wallet to reconcile
       * @param actualBalance - The actual (real-world) balance
       * @param note - Optional note explaining the discrepancy
       */
      reconcileWalletBalance: (walletId, actualBalance, note) =>
        commit((s) => {
          const wallet = s.wallets.find(w => w.id === walletId)
          if (!wallet || !(cents(actualBalance) >= 0)) return 'Enter the actual nonnegative wallet balance (up to two decimals).'
          const difference = (cents(actualBalance) - cents(wallet.balance)) / 100
          if (difference === 0) return 'The balance already matches. No adjustment was posted.'

          const now = new Date().toISOString()
          const today = todayISO()

          // Create adjustment transaction
          const adjustmentTxn: Transaction = {
            id: generateId(),
            type: difference > 0 ? 'income' : 'expense',
            amount: Math.abs(difference),
            category: 'adjustment',
            note: note
              ? `Reconciliation: ${note}`
              : `Reconciliation adjustment (${wallet.name}): ${wallet.balance} → ${actualBalance}`,
            date: today,
            createdAt: now,
            isRecurring: false,
            status: 'completed',
            walletId,
            tags: ['reconciliation', `wallet:${walletId}`],
          }

          const wallets = postWalletChanges(s.wallets, [adjustmentTxn])
          return typeof wallets === 'string' ? wallets : { wallets, transactions: [adjustmentTxn, ...s.transactions] }
        }),

      // ── Subscriptions ──
      addSubscription: sub => commit(s => {
        const source = { ...sub, id: generateId(), updatedAt: scheduleUpdatedAt() }
        if (!validSchedulePlan({ kind: 'subscription', source })) return 'Enter a bill name, valid date, billing cycle and positive amount (up to two decimals).'
        const error = scheduleWalletError(s.wallets, source.walletId)
        return error ?? { subscriptions: [...s.subscriptions, { ...source, name: sub.name.trim(), amount: cents(sub.amount) / 100 }] }
      }),

      updateSubscription: (id, updates) => commit(s => {
        const sub = s.subscriptions.find(b => b.id === id)
        if (!sub) return 'Bill not found.'
        const source = { ...sub, ...updates, id, updatedAt: scheduleUpdatedAt(sub.updatedAt) }
        if ((source.nextBillingDate !== sub.nextBillingDate || source.billingCycle !== sub.billingCycle) && !('dayOfMonth' in updates)) source.dayOfMonth = undefined
        if (!validSchedulePlan({ kind: 'subscription', source })) return 'Enter a bill name, valid date, billing cycle and positive amount (up to two decimals).'
        if ('walletId' in updates) {
          const error = scheduleWalletError(s.wallets, source.walletId, scheduleBinding(s.wallets, sub.walletId).currency)
          if (error) return error
        }
        return { subscriptions: s.subscriptions.map(b => b === sub ? { ...source, name: source.name.trim(), amount: cents(source.amount) / 100 } : b) }
      }),

      deleteSubscription: id => commit(s => s.subscriptions.some(b => b.id === id)
        ? { subscriptions: s.subscriptions.filter(b => b.id !== id) } : 'Bill not found.'),
      pauseSubscription: id => get().updateSubscription(id, { status: 'paused' }),
      resumeSubscription: id => get().updateSubscription(id, { status: 'active' }),

      // ── Insights ──
      generateInsights: () => {
        const s = get()
        const insights: FinancialInsight[] = []
        const now = new Date()
        const month = toLocalDateISO(now).slice(0, 7)
        const summary = s.getMonthSummary(month)

        const budget = s.getBudgetForMonth(month)
        const usage = selectBudgetUsage(budget, s.getCategoryBreakdown(month))
        if (usage.limit > 0 && usage.spent > usage.limit * 0.9) {
          insights.push({
            id: generateId(),
            type: 'warning',
            title: 'Near budget limit',
            description: `You've spent ${Math.round((usage.spent / usage.limit) * 100)}% of your monthly category limits.`,
            severity: 'high',
            date: now.toISOString(),
            read: false,
          })
        }

        if (summary.income > 0 && summary.expense / summary.income > 0.8) {
          insights.push({
            id: generateId(),
            type: 'tip',
            title: 'Increase savings',
            description: 'Your expense-to-income ratio is high. Consider reviewing non-essential spending.',
            severity: 'medium',
            date: now.toISOString(),
            read: false,
          })
        }

        s.savingsGoals.forEach((g) => {
          const pct = (g.currentAmount / g.targetAmount) * 100
          if (pct >= 100) {
            insights.push({
              id: generateId(),
              type: 'achievement',
              title: `Goal reached: ${g.title}`,
              description: `Congratulations! You've saved ${g.targetAmount.toLocaleString()} for ${g.title}.`,
              severity: 'low',
              date: now.toISOString(),
              read: false,
            })
          }
        })

        // Category limit alerts
        s.categoryLimits.forEach((cl) => {
          if (!cl.enabled) return
          const spent = s.getCategoryBreakdown(month)[cl.category] || 0
          const pct = cl.monthlyLimit > 0 ? (spent / cl.monthlyLimit) * 100 : 0
          if (pct >= cl.alertAtPercent && pct < 100) {
            insights.push({
              id: generateId(),
              type: 'warning',
              title: `${cl.category} limit approaching`,
              description: `You've used ${Math.round(pct)}% of your ${cl.category} budget.`,
              severity: 'medium',
              date: now.toISOString(),
              read: false,
            })
          }
          if (pct >= 100) {
            insights.push({
              id: generateId(),
              type: 'warning',
              title: `${cl.category} limit exceeded`,
              description: `You've exceeded your ${cl.category} budget by ${formatCurrency(spent - cl.monthlyLimit, '৳')}.`,
              severity: 'high',
              date: now.toISOString(),
              read: false,
            })
          }
        })

        if (insights.length) set({ insights: [...insights, ...s.insights].slice(0, 20) })
      },

      dismissInsight: (id) =>
        set((s) => ({
          insights: s.insights.filter((i) => i.id !== id),
        })),

      markInsightRead: (id) =>
        set((s) => ({
          insights: s.insights.map((i) => (i.id === id ? { ...i, read: true } : i)),
        })),

      // ── Phase 1+2: Category Limits ──
      setCategoryLimit: (limit) =>
        set((s) => {
          const exists = s.categoryLimits.find((cl) => cl.category === limit.category)
          return {
            categoryLimits: exists
              ? s.categoryLimits.map((cl) => (cl.category === limit.category ? limit : cl))
              : [...s.categoryLimits, limit],
          }
        }),

      removeCategoryLimit: (category) =>
        set((s) => ({
          categoryLimits: s.categoryLimits.filter((cl) => cl.category !== category),
        })),

      getSpendingPulse: () => {
        const s = get()
        const today = todayISO()
        const daily = selectMoneyReport(reportRows(s), today, today)
        const todaySpent = daily.summary.expense
        const month = today.slice(0, 7)
        const budget = s.getBudgetForMonth(month)
        const daysInMonth = new Date(parseInt(month.slice(0, 4)), parseInt(month.slice(5, 7)), 0).getDate()
        const daysInMonthSafe = Math.max(1, daysInMonth)
        const usage = selectBudgetUsage(new Set(s.wallets.map(w => w.currency)).size === 1 ? budget : undefined, daily.categories.expense)
        const dailyBudget = usage.limit / daysInMonthSafe
        const percentUsed = dailyBudget > 0 ? (usage.spent / dailyBudget) * 100 : 0
        const status: 'green' | 'amber' | 'red' = percentUsed < 70 ? 'green' : percentUsed < 100 ? 'amber' : 'red'
        return { todaySpent, dailyBudget, percentUsed, status }
      },

      // ── Phase 1+2: Recurring Templates ──
      addRecurringTemplate: t => commit(s => {
        const source = { ...t, id: generateId(), updatedAt: scheduleUpdatedAt() }
        if (!validSchedulePlan({ kind: 'recurring', source })) return 'Choose a valid recurring date, interval and positive amount (up to two decimals).'
        const error = scheduleWalletError(s.wallets, source.walletId)
        return error ?? { recurringTemplates: [...s.recurringTemplates, { ...source, amount: cents(t.amount) / 100 }] }
      }),

      updateRecurringTemplate: (id, updates) => commit(s => {
        const template = s.recurringTemplates.find(t => t.id === id)
        if (!template) return 'Recurring plan not found.'
        const source = { ...template, ...updates, id, updatedAt: scheduleUpdatedAt(template.updatedAt) }
        if ((source.nextDate !== template.nextDate || source.interval !== template.interval) && !('dayOfMonth' in updates)) source.dayOfMonth = undefined
        if (!validSchedulePlan({ kind: 'recurring', source })) return 'Choose a valid recurring date, interval and positive amount (up to two decimals).'
        if ('walletId' in updates) {
          const error = scheduleWalletError(s.wallets, source.walletId, scheduleBinding(s.wallets, template.walletId).currency)
          if (error) return error
        }
        return { recurringTemplates: s.recurringTemplates.map(t => t === template ? { ...source, amount: cents(source.amount) / 100 } : t) }
      }),

      deleteRecurringTemplate: id => commit(s => s.recurringTemplates.some(t => t.id === id)
        ? { recurringTemplates: s.recurringTemplates.filter(t => t.id !== id) } : 'Recurring plan not found.'),
      pauseRecurringTemplate: id => get().updateRecurringTemplate(id, { status: 'paused' }),
      resumeRecurringTemplate: id => get().updateRecurringTemplate(id, { status: 'active' }),

      postScheduleItem: (item, walletId) => commitSchedule([item], 'post', walletId),
      skipScheduleItem: item => commitSchedule([item], 'skip'),
      processRecurringTemplates: items => items?.some(item => item?.kind !== 'recurring')
        ? 'Only reviewed recurring occurrences can be recorded in this batch.' : commitSchedule(items, 'post'),

      // ──────────────────────────────────────────
      // ── Assets & Net Worth ──
      // ──────────────────────────────────────────

      addAsset: (a) =>
        set((s) => ({
          assets: [...s.assets, { ...a, id: generateId() }],
        })),

      updateAsset: (id, updates) =>
        set((s) => ({
          assets: s.assets.map((a) => (a.id === id ? { ...a, ...updates } : a)),
        })),

      deleteAsset: (id) =>
        set((s) => ({
          assets: s.assets.filter((a) => a.id !== id),
        })),

      /**
       * Snapshot the same assets and liabilities as the current balance sheet.
       */
      calculateNetWorth: () => {
        const s = get()

        const snapshot: NetWorthSnapshot = {
          date: todayISO(),
          ...selectNetWorth(s.wallets, s.savingsGoals, s.loans, s.assets),
        }

        set((state) => ({
          netWorthHistory: [...state.netWorthHistory, snapshot].slice(-365),
        }))

        return snapshot
      },

      // ── Undo ──
      undo: () =>
        commit((s) => {
          const [action, ...rest] = s.undoStack
          if (!action) return 'Nothing to undo.'
          const ids = new Set(s.transactions.map(t => t.id))
          if (action.rows.some(r => ids.has(r.txn.id)) || (action.loan && s.loans.some(l => l.id === action.loan!.id))) return 'A record already exists. Undo would duplicate it.'
          const wallets = postWalletChanges(s.wallets, action.rows.map(r => r.txn), [], action.floors)
          if (typeof wallets === 'string') return wallets
          const transactions = [...s.transactions]
          for (const row of [...action.rows].reverse()) transactions.splice(Math.max(0, transactions.length - row.fromEnd), 0, row.txn)
          const loans = [...s.loans]
          if (action.loan) loans.splice(action.loanIndex ?? loans.length, 0, action.loan)
          return { wallets, transactions, ...(action.loan ? { loans } : {}), undoStack: rest, canUndo: rest.length > 0 }
        }),

      // ── UI Setters ──
      setSelectedWallet: (id) => set({ selectedWalletId: id }),
      setViewMode: (mode) => set({ viewMode: mode }),
      setTimeRange: (range) => set({ timeRange: range }),
      setSearchQuery: (q) => set({ searchQuery: q }),
      setSortMode: (mode) => set({ sortMode: mode }),
      setFilterCategory: (cat) => set({ filterCategory: cat }),
      setFilterType: (type) => set({ filterType: type }),
      }
    },
    {
      name: 'selfsync-money-v2',
      partialize: (state) => ({
        transactions: state.transactions,
        loans: state.loans,
        budgets: state.budgets,
        savingsGoals: state.savingsGoals,
        wallets: state.wallets,
        subscriptions: state.subscriptions,
        insights: state.insights,
        categoryLimits: state.categoryLimits,
        recurringTemplates: state.recurringTemplates,
        assets: state.assets,
        netWorthHistory: state.netWorthHistory,
      }),
    }
  )
)

function formatCurrency(amount: number, symbol: string) {
  return `${symbol}${amount.toLocaleString('en-BD', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
