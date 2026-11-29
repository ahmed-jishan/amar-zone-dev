import { create } from 'zustand'
import { durablePersist, DurableStorageError } from '@/lib/store/durablePersist'
import type {
  Transaction, Loan, MonthlyBudget, SavingsGoal, Wallet, Subscription, LoanEntry, FinancialInsight,
  CategoryLimit, RecurringTemplate, Asset, NetWorthSnapshot, SpendingPulse, ExpenseCategory
} from '@/lib/types'
import { generateId } from '@/lib/utils/helpers'
import { parseLocalDate, toLocalDateISO, todayISO } from '@/features/money/utils'
import { addInterval } from '../recurring'
import { cents, loanPosting, makePosting, managedPosting, postWalletChanges, validDate, type MoneyResult, type NewTransaction } from '../ledger'
import { selectBudgetUsage, selectCategoryBreakdown, selectCurrencyTransactions, selectIncomeBreakdown, selectMoneyReport, selectMonthSummary, selectNetWorth } from '../selectors'

// ─── Undo Action Types ───
type MoneyUndoAction = { rows: { txn: Transaction; fromEnd: number }[]; loan?: Loan; loanIndex?: number; floors: Map<string, number> }
type NewLoan = Pick<Loan, 'personName' | 'amount' | 'direction' | 'date' | 'dueDate' | 'note' | 'walletId'>
type LoanDetails = Pick<Loan, 'personName' | 'dueDate' | 'note'>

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
  addTransaction: (t: NewTransaction) => MoneyResult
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
  updateSavingsGoal: (id: string, updates: Partial<SavingsGoal>) => void
  deleteSavingsGoal: (id: string) => void
  contributeToGoal: (id: string, amount: number, walletId?: string) => MoneyResult

  // ── Actions: Wallets ──
  addWallet: (w: Omit<Wallet, 'id'>) => MoneyResult
  updateWallet: (id: string, updates: Partial<Wallet>) => MoneyResult
  deleteWallet: (id: string) => MoneyResult
  setDefaultWallet: (id: string) => void
  transferWalletBalance: (fromWalletId: string, toWalletId: string, amount: number) => MoneyResult
  reconcileWalletBalance: (walletId: string, balance: number, note?: string) => MoneyResult

  // ── Actions: Subscriptions ──
  addSubscription: (s: Omit<Subscription, 'id'>) => MoneyResult
  updateSubscription: (id: string, updates: Partial<Subscription>) => void
  deleteSubscription: (id: string) => void
  pauseSubscription: (id: string) => void
  resumeSubscription: (id: string) => void

  // ── Actions: Insights ──
  generateInsights: () => void
  dismissInsight: (id: string) => void
  markInsightRead: (id: string) => void

  // ── Phase 1+2 Premium Actions ──
  setCategoryLimit: (limit: CategoryLimit) => void
  removeCategoryLimit: (category: ExpenseCategory) => void
  getSpendingPulse: () => SpendingPulse

  // Recurring Templates
  addRecurringTemplate: (t: Omit<RecurringTemplate, 'id'>) => MoneyResult
  updateRecurringTemplate: (id: string, updates: Partial<RecurringTemplate>) => void
  deleteRecurringTemplate: (id: string) => void
  pauseRecurringTemplate: (id: string) => void
  resumeRecurringTemplate: (id: string) => void
  processRecurringTemplates: () => MoneyResult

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

function defaultWalletId(s: MoneyState) {
  return s.wallets.find(w => w.id === s.selectedWalletId)?.id ?? s.wallets.find(w => w.isDefault)?.id ?? s.wallets[0]?.id
}

function reportRows(s: MoneyState) {
  const id = defaultWalletId(s)
  return selectCurrencyTransactions(s.transactions, s.wallets, s.wallets.find(w => w.id === id)?.currency)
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

      addTransaction: (t) => commit(s => {
        if (!validDate(t.date)) return 'Choose a valid transaction date.'
        if (managedPosting(t)) return 'Use Wallet Tools, Loans or Goals to record this movement.'
        const txn = makePosting({ ...t, walletId: t.walletId ?? defaultWalletId(s) })
        const wallets = postWalletChanges(s.wallets, [txn])
        return typeof wallets === 'string' ? wallets : { wallets, transactions: [txn, ...s.transactions] }
      }),

      updateTransaction: (id, updates) => commit(s => {
        const previous = s.transactions.find(t => t.id === id)
        if (!previous) return 'Transaction not found.'
        const next = { ...previous, ...updates, id, createdAt: previous.createdAt }
        if (managedPosting(previous) || managedPosting(next)) return 'Linked postings cannot be edited as standalone transactions.'
        if (!validDate(next.date) || !(cents(next.amount) > 0) || !s.wallets.some(w => w.id === next.walletId)) return 'Choose a valid wallet, amount and date.'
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
      addSavingsGoal: (g) =>
        commit((s) => ({
          savingsGoals: [
            ...s.savingsGoals,
            { ...g, id: generateId(), createdAt: new Date().toISOString() },
          ],
        })),

      updateSavingsGoal: (id, updates) =>
        set((s) => ({
          savingsGoals: s.savingsGoals.map((g) => (g.id === id ? { ...g, ...updates } : g)),
        })),

      deleteSavingsGoal: (id) =>
        set((s) => ({
          savingsGoals: s.savingsGoals.filter((g) => g.id !== id),
        })),

      contributeToGoal: (id, amount, walletId) =>
        commit((s) => {
          const goal = s.savingsGoals.find(g => g.id === id)
          if (!goal || !(cents(amount) > 0) || !(cents(amount) <= cents(goal.targetAmount) - cents(goal.currentAmount))) return 'Enter an amount within the remaining savings target.'
          const resolvedWalletId = walletId ?? defaultWalletId(s)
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
            walletId: resolvedWalletId,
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
                    walletId: resolvedWalletId,
                  }
                : g
            ),
            transactions: [contributionTxn, ...s.transactions],
            wallets,
          }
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
        if (wallet.balance !== 0 || [s.transactions, s.loans, s.savingsGoals, s.recurringTemplates].some(rows => rows.some(row => row.walletId === id)) ||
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
      addSubscription: (sub) =>
        commit((s) => ({
          subscriptions: [...s.subscriptions, { ...sub, id: generateId() }],
        })),

      updateSubscription: (id, updates) =>
        set((s) => ({
          subscriptions: s.subscriptions.map((sub) => (sub.id === id ? { ...sub, ...updates } : sub)),
        })),

      deleteSubscription: (id) =>
        set((s) => ({
          subscriptions: s.subscriptions.filter((sub) => sub.id !== id),
        })),

      pauseSubscription: (id) =>
        set((s) => ({
          subscriptions: s.subscriptions.map((sub) =>
            sub.id === id ? { ...sub, status: 'paused' as const } : sub
          ),
        })),

      resumeSubscription: (id) =>
        set((s) => ({
          subscriptions: s.subscriptions.map((sub) =>
            sub.id === id ? { ...sub, status: 'active' as const } : sub
          ),
        })),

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
        const walletId = t.walletId ?? defaultWalletId(s)
        if (!(cents(t.amount) > 0) || managedPosting(t) || !validDate(t.nextDate) || !s.wallets.some(w => w.id === walletId)) return 'Choose a wallet, valid date and positive recurring amount.'
        return { recurringTemplates: [...s.recurringTemplates, { ...t, walletId, id: generateId() }] }
      }),

      updateRecurringTemplate: (id, updates) =>
        set((s) => ({
          recurringTemplates: s.recurringTemplates.map((rt) =>
            rt.id === id ? { ...rt, ...updates } : rt
          ),
        })),

      deleteRecurringTemplate: (id) =>
        set((s) => ({
          recurringTemplates: s.recurringTemplates.filter((rt) => rt.id !== id),
        })),

      pauseRecurringTemplate: (id) =>
        set((s) => ({
          recurringTemplates: s.recurringTemplates.map((rt) =>
            rt.id === id ? { ...rt, status: 'paused' as const } : rt
          ),
        })),

      resumeRecurringTemplate: (id) =>
        set((s) => ({
          recurringTemplates: s.recurringTemplates.map((rt) =>
            rt.id === id ? { ...rt, status: 'active' as const } : rt
          ),
        })),

      processRecurringTemplates: () => {
        const s = get()
        const today = todayISO()
        const newTransactions: Transaction[] = []
        let wallets = s.wallets
        let failure: MoneyResult = null
        const updatedTemplates = s.recurringTemplates.map((rt) => {
          if (rt.status !== 'active' || rt.nextDate > today) return rt
          const txn: Transaction = {
            id: generateId(),
            type: rt.type,
            amount: rt.amount,
            category: rt.category,
            note: rt.note || `Recurring: ${rt.type}`,
            date: today,
            createdAt: new Date().toISOString(),
            isRecurring: true,
            recurringInterval: rt.interval,
            tags: rt.tags,
            status: 'completed',
            walletId: rt.walletId ?? (s.wallets.length === 1 ? s.wallets[0].id : undefined),
          }
          const posted = !validDate(rt.nextDate) || managedPosting(rt) || !['daily', 'weekly', 'monthly', 'yearly'].includes(rt.interval)
            ? 'Invalid schedule or linked posting.' : postWalletChanges(wallets, [txn])
          if (typeof posted === 'string') {
            failure = `Recurring item not posted: ${rt.note || rt.category}. ${posted}`
            return rt
          }
          wallets = posted
          newTransactions.push(txn)
          const nextDate = addInterval(parseLocalDate(today), rt.interval)
          return { ...rt, walletId: txn.walletId, nextDate: toLocalDateISO(nextDate) }
        })

        if (newTransactions.length > 0) {
          const reason = commit((state) => ({
            transactions: [...newTransactions, ...state.transactions],
            recurringTemplates: updatedTemplates,
            wallets,
          }))
          if (reason) return reason
        }
        return failure
      },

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
