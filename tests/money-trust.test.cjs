const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { useMoneyStore } = require('@/features/money/store/moneyStore')
const selectors = require('@/features/money/selectors')
const utils = require('@/features/money/utils')
const { selectTransactionList } = require('@/features/money/transactionList')

const load = file => { try { return require(file) } catch { return {} } }
const { moneyReason } = load('@/features/money/messages')
const { reportPeriod } = load('@/features/money/report')
const { scheduledOutgoing } = load('@/features/money/recurring')

const state = useMoneyStore.getState
const initial = state()
const key = 'selfsync-money-v2'
const today = utils.todayISO()
const shift = days => { const d = new Date(); d.setDate(d.getDate() + days); return utils.toLocalDateISO(d) }
const balance = (id = 'default') => state().wallets.find(w => w.id === id).balance
const ok = result => assert.equal(result, null)
const open = (amount = 1000) => ok(state().reconcileWalletBalance('default', amount, 'Counted'))
const txn = (amount, extra = {}) => ({ type: 'expense', amount, category: 'food', date: today, isRecurring: false, ...extra })
function rejected(operation, expected) {
  const before = state(), stored = localStorage.getItem(key)
  assert.match(String(operation()), expected)
  assert.equal(state(), before)
  assert.equal(localStorage.getItem(key), stored)
}
beforeEach(async () => { localStorage.clear(); await useMoneyStore.persist.rehydrate(); useMoneyStore.setState(initial, true) })

test('money that has not moved yet can never change a recorded balance', () => {
  open()
  rejected(() => state().addTransaction(txn(10, { date: shift(1) })), /future/)
  rejected(() => state().addLoan({ personName: 'A', direction: 'given', amount: 10, date: shift(1) }), /future/)
  ok(state().addTransaction(txn(10)))
  rejected(() => state().updateTransaction(state().transactions[0].id, { date: shift(1) }), /future/)
  ok(state().addLoan({ personName: 'A', direction: 'given', amount: 100, date: shift(-3) }))
  const loan = state().loans[0]
  rejected(() => state().addLoanEntry(loan.id, 'repaid', 5, '', shift(1)), /future/)
  rejected(() => state().addLoanEntry(loan.id, 'repaid', 5, '', shift(-4)), /before the loan/)
  rejected(() => state().addLoan({ personName: 'B', direction: 'given', amount: 10, date: today, dueDate: shift(-1) }), /due date/)
  rejected(() => state().updateLoan(loan.id, { dueDate: shift(-4) }), /due date/)
  ok(state().addLoanEntry(loan.id, 'repaid', 5, '', today))
  assert.equal(balance(), 895)
})

test('an already stored future row can still have its other fields corrected', () => {
  open()
  ok(state().addTransaction(txn(10)))
  const row = { ...state().transactions[0], date: shift(5) }
  useMoneyStore.setState({ transactions: [row, ...state().transactions.slice(1)] })
  ok(state().updateTransaction(row.id, { note: 'Fixed' }))
  assert.equal(state().transactions[0].note, 'Fixed')
})

test('savings can be taken back: goal and wallet move together, and an emptied goal can be removed', () => {
  open()
  ok(state().addSavingsGoal({ title: 'Trip', targetAmount: 500, currentAmount: 0, walletId: 'default' }))
  const id = state().savingsGoals[0].id
  ok(state().contributeToGoal(id, 200.5, 'default'))
  rejected(() => state().withdrawFromGoal(id, 200.51, 'default'), /more than/)
  rejected(() => state().withdrawFromGoal(id, 0, 'default'), /./)
  ok(state().withdrawFromGoal(id, 0.5, 'default'))
  assert.equal(state().savingsGoals[0].currentAmount, 200)
  assert.equal(balance(), 800)
  const report = selectors.selectMoneyReport(state().transactions, shift(-1), today).summary
  assert.deepEqual(report, { income: 0, expense: 0, balance: 0 }, 'moving savings is neither income nor spending')
  rejected(() => state().deleteSavingsGoal(id), /empty goal/)
  ok(state().withdrawFromGoal(id, 200, 'default'))
  assert.equal(balance(), 1000)
  ok(state().deleteSavingsGoal(id))
  assert.equal(state().transactions.filter(t => t.tags?.[1] === id).length, 3, 'history is kept')
})

test('taka use lakh grouping in both languages, with the sign first and full paisa', () => {
  const f = utils.formatCurrency
  assert.equal(f(1234567, 'BDT '), 'BDT 12,34,567')
  assert.equal(f(1234567.5, 'BDT '), 'BDT 12,34,567.50')
  assert.equal(f(1234567, 'USD '), 'USD 1,234,567')
  assert.equal(f(-50, 'BDT '), '-BDT 50')
  assert.equal(f(1234567, 'BDT ', true), 'BDT ১২,৩৪,৫৬৭')
  assert.equal(f(-0, 'BDT '), 'BDT 0')
})

test('shares always add up to exactly 100 and never claim more than the money', () => {
  const { sharePercents } = selectors
  assert.deepEqual(sharePercents([1, 1, 1]), [34, 33, 33])
  assert.deepEqual(sharePercents([]), [])
  assert.deepEqual(sharePercents([0, 0]), [0, 0])
  for (const values of [[99.5, 0.5], [12.34, 56.78, 9.99, 0.01], [7, 7, 7, 7, 7, 7]]) {
    assert.equal(sharePercents(values).reduce((a, b) => a + b, 0), 100)
  }
})

test('budget state has one set of thresholds, names uncapped spending and finds the latest earlier limits', () => {
  const { budgetLevel, selectUncappedSpending, selectEarlierBudget } = selectors
  assert.deepEqual([[0, 0], [79.99, 100], [80, 100], [100, 100], [100.01, 100]].map(([s, l]) => budgetLevel(s, l)), ['none', 'ok', 'near', 'limit', 'over'])
  assert.equal(selectUncappedSpending({ month: '2026-12', salary: 0, budgets: { food: 50 } }, { food: 20, rent: 100.1, other: 0.2 }), 100.3)
  const budgets = [{ month: '2026-10', salary: 1, budgets: { food: 10 } }, { month: '2026-11', salary: 1, budgets: {} }, { month: '2026-09', salary: 1, budgets: { food: 9 } }, { month: '2027-01', salary: 1, budgets: { food: 99 } }]
  assert.equal(selectEarlierBudget(budgets, '2026-12').month, '2026-10')
  assert.equal(selectEarlierBudget(budgets, '2026-09'), undefined)
})

test('loan totals are exact, and only an unpaid loan can be overdue', () => {
  const loan = (direction, currentBalance, extra = {}) => ({ id: String(Math.random()), direction, currentBalance, settled: currentBalance === 0, dueDate: '2026-01-01', ...extra })
  assert.deepEqual(selectors.selectOutstandingLoans([loan('given', 0.1), loan('given', 0.2), loan('taken', 5), loan('taken', 0)]), { taken: 5, given: 0.3, net: 4.7 })
  assert.equal(utils.loanDueLabel(loan('given', 0), '2026-02-01', false), null)
  assert.deepEqual(utils.loanDueLabel(loan('given', 4), '2026-01-03', false), { label: 'Overdue by 2 days', isOverdue: true })
  assert.deepEqual(utils.loanDueLabel(loan('given', 4), '2026-01-01', false), { label: 'Due today', isOverdue: false })
  assert.match(utils.loanDueLabel(loan('given', 4), '2025-12-01', false).label, /Due .*2026/)
})

test('a report month is a whole month in the past, to date now, and compares equal lengths', () => {
  assert.deepEqual(reportPeriod('month', '2026-03-30', 0), { start: '2026-03-01', end: '2026-03-30', previousStart: '2026-02-01', previousEnd: '2026-02-28' })
  assert.deepEqual(reportPeriod('month', '2026-03-10', 0), { start: '2026-03-01', end: '2026-03-10', previousStart: '2026-02-01', previousEnd: '2026-02-10' })
  assert.deepEqual(reportPeriod('month', '2026-03-10', -1), { start: '2026-02-01', end: '2026-02-28', previousStart: '2026-01-01', previousEnd: '2026-01-31' })
  assert.deepEqual(reportPeriod('month', '2026-01-10', -1), { start: '2025-12-01', end: '2025-12-31', previousStart: '2025-11-01', previousEnd: '2025-11-30' })
  assert.deepEqual(reportPeriod('week', '2026-03-10', 0), { start: '2026-03-04', end: '2026-03-10', previousStart: '2026-02-25', previousEnd: '2026-03-03' })
  assert.deepEqual(reportPeriod('week', '2026-03-10', -1), { start: '2026-02-25', end: '2026-03-03', previousStart: '2026-02-18', previousEnd: '2026-02-24' })
})

test('known bills for one wallet include overdue ones and every repeat, never another wallet', () => {
  const wallets = [{ ...initial.wallets[0] }, { ...initial.wallets[0], id: 'bank' }]
  const bill = (id, amount, nextBillingDate, walletId, billingCycle = 'monthly') => ({ id, name: id, amount, category: 'utilities', billingCycle, nextBillingDate, status: 'active', walletId })
  const subscriptions = [bill('late', 10, '2026-03-08', 'default'), bill('week', 1.1, '2026-03-11', 'default', 'weekly'), bill('other', 500, '2026-03-11', 'bank'), bill('far', 70, '2026-04-20', 'default')]
  assert.equal(scheduledOutgoing({ subscriptions, recurringTemplates: [], wallets, transactions: [] }, 'default', '2026-03-10', 10), 12.2)
})

test('ledger search understands Bangla names and amounts; an unreadable amount filter hides nothing', () => {
  const none = { query: '', type: 'all', categories: [], walletId: null, dateFrom: '', dateTo: '', minAmount: '', maxAmount: '' }
  const rows = [{ ...txn(120), id: 'a', createdAt: today }, { ...txn(30, { category: 'rent' }), id: 'b', createdAt: today }]
  const ids = filter => selectTransactionList(rows, { ...none, ...filter }, 'date').map(r => r.id)
  assert.deepEqual(ids({ query: 'খাবার' }), ['a'])
  assert.deepEqual(ids({ query: '১২০' }), ['a'])
  assert.deepEqual(ids({ minAmount: '১০০' }), ['a'])
  assert.deepEqual(ids({ minAmount: 'abc' }), ['a', 'b'])
})

test('every refusal written in the ledger and store has a Bangla explanation', () => {
  const root = path.join(__dirname, '../src/features/money')
  const source = ['ledger.ts', 'store/moneyStore.ts'].map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n')
  const reasons = [...source.matchAll(/(?:return|\?\?|:) (['`])([A-Z](?:(?!\1).){12,}[.])\1/g)].map(m => m[2]).filter(text => !/spent|budget|ratio|Congratulations/.test(text))
  assert.ok(reasons.length > 40, String(reasons.length))
  for (const reason of reasons) {
    const sample = reason.replace(/\$\{[^}]+\}/g, 'Cash')
    assert.match(moneyReason(sample, true), /[\u0980-\u09ff]/, sample)
    assert.equal(moneyReason(sample, false), sample)
  }
  assert.match(moneyReason('Rent: Insufficient funds in Bank. Check its actual balance in Wallet Tools.', true), /^Rent: Bank/)
})
