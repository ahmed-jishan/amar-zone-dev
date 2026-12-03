const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { useMoneyStore } = require('@/features/money/store/moneyStore')
const { selectMoneyReport, selectMonthSummary, selectDailySpending, selectDailyAllowance, selectBudgetUsage } = require('@/features/money/selectors')
const { getWeekData, todayISO } = require('@/features/money/utils')
const { parseMoneyInput, loanProgress } = require('@/features/money/ledger')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const state = useMoneyStore.getState
const initial = state()
const date = '2026-11-29'
const month = date.slice(0, 7)
const key = 'selfsync-money-v2'
const balance = (id = 'default') => state().wallets.find(w => w.id === id).balance
const ok = result => assert.equal(result, null)
const txn = (amount, type = 'expense', extra = {}) => ({ type, amount, category: type === 'expense' ? 'food' : 'salary', date, isRecurring: false, ...extra })
const open = (amount = 1000) => ok(state().reconcileWalletBalance('default', amount, 'Counted cash'))
const addWallet = (amount = 0, currency = 'BDT') => {
  ok(state().addWallet({ ...initial.wallets[0], name: 'Bank', balance: amount, currency, isDefault: false }))
  return state().wallets.at(-1).id
}
const newLoan = (direction, amount, extra = {}) => ({ personName: 'A', direction, amount, date, ...extra })
function rejected(operation, expected = /./) {
  const before = state(), stored = localStorage.getItem(key)
  assert.match(operation(), expected)
  assert.equal(state(), before, 'rejection must not mutate in-memory state or Undo')
  assert.equal(localStorage.getItem(key), stored, 'rejection must not change persistent records')
}
// Let React supply the real hooks, then exercise the component's actual event handler without a DOM.
function componentTree(Component, props) {
  let tree
  function Capture() { tree = Component(props); return null }
  renderToStaticMarkup(React.createElement(Capture))
  return tree
}
function findElement(element, matches) {
  if (!React.isValidElement(element)) return null
  if (matches(element)) return element
  return React.Children.toArray(element.props.children).map(child => findElement(child, matches)).find(Boolean)
}
beforeEach(async () => { localStorage.clear(); await useMoneyStore.persist.rehydrate(); useMoneyStore.setState(initial, true) })

test('savings preserve allocated funds, use an explicit compatible wallet, and keep failed changes nonmutating', () => {
  open()
  const dollars = addWallet(80, 'USD')
  ok(state().addSavingsGoal({ title: 'Emergency fund', targetAmount: 250, currentAmount: 0, walletId: 'default' }))
  const goal = state().savingsGoals[0]
  rejected(() => state().contributeToGoal(goal.id, 10), /matching wallet/)
  rejected(() => state().contributeToGoal(goal.id, 10, dollars), /matching wallet/)
  rejected(() => state().assignSavingsGoalWallet(goal.id, dollars), /does not match/)
  ok(state().contributeToGoal(goal.id, 12.34, 'default'))
  assert.equal(state().savingsGoals[0].currentAmount, 12.34)
  assert.equal(balance(), 987.66)
  assert.equal(balance(dollars), 80)
  assert.equal(state().transactions.filter(t => t.tags?.[0] === 'savings-goal' && t.tags[1] === goal.id).length, 1)
  rejected(() => state().deleteSavingsGoal(goal.id), /empty goal/)
})

test('wallet totals use integer cents and reject amounts outside safe precision', () => {
  const { selectAvailableBalance } = require('@/features/money/selectors')
  assert.equal(selectAvailableBalance([{ balance: 0.1 }, { balance: 0.2 }]), 0.3)
  assert.ok(Number.isNaN(selectAvailableBalance([{ balance: 0.001 }])))
})

for (const direction of ['given', 'taken']) {
  test(`${direction}: originating loan, partial repayment, additional principal and full settlement post to the original wallet`, () => {
    open()
    const other = addWallet()
    const sign = direction === 'taken' ? 1 : -1
    ok(state().addLoan(newLoan(direction, 100, { dueDate: todayISO() })))
    const id = state().loans[0].id
    const check = (outstanding, type) => {
      assert.equal(balance(), 1000 + sign * outstanding)
      assert.equal(balance(other), 0)
      assert.equal(state().loans[0].currentBalance, outstanding)
      assert.equal(state().transactions[0].type, type)
      assert.equal(state().transactions[0].walletId, 'default')
      assert.equal(state().calculateNetWorth().netWorth, 1000)
    }
    const principal = sign > 0 ? 'income' : 'expense', repayment = sign > 0 ? 'expense' : 'income'
    check(100, principal)
    assert.equal(state().loans[0].status, 'active', 'a loan due today is not overdue')
    assert.equal(state().transactions[0].date, date)
    state().setSelectedWallet(other)
    ok(state().addLoanEntry(id, 'repaid', 40, '', date))
    check(60, repayment)
    ok(state().addLoanEntry(id, 'added', 20.25, '', date))
    check(80.25, principal)
    assert.equal(loanProgress(state().loans[0]).principal, 120.25)
    assert.equal(loanProgress(state().loans[0]).repaid, 40)
    ok(state().settleLoan(id))
    check(0, repayment)
    assert.equal(state().loans[0].settled, true)
    assert.equal(loanProgress(state().loans[0]).percent, 100)
    assert.deepEqual(state().loans[0].entries.map(e => e.balanceAfter), [60, 80.25, 0])
    rejected(() => state().settleLoan(id))
    ok(state().addLoanEntry(id, 'added', 0.3, '', date))
    ok(state().addLoanEntry(id, 'repaid', 0.1, '', date))
    ok(state().addLoanEntry(id, 'repaid', 0.2, '', date))
    check(0, repayment)
    assert.deepEqual(state().getMonthSummary(month), { income: 0, expense: 0, balance: 0 })
  })
}

test('loan input errors, insufficient cash, unknown directions and overpayment never write either side', () => {
  open(100)
  for (const amount of [NaN, Infinity, -Infinity, -1, 0, 1.001, '20', Number.MAX_VALUE]) {
    rejected(() => state().addLoan(newLoan('given', amount)))
    rejected(() => state().addTransaction(txn(amount)))
  }
  rejected(() => state().addLoan(newLoan('given', 100.01)), /Insufficient/)
  rejected(() => state().addLoan(newLoan('invalid', 12)))
  rejected(() => state().addLoan(newLoan('given', 1, { walletId: 'absent' })))
  rejected(() => state().addLoan(newLoan('given', 10, { date: '2026-02-30' })))
  ok(state().addLoan(newLoan('given', 100)))
  const id = state().loans[0].id
  for (const kind of ['repaid', 'added']) {
    for (const amount of [NaN, Infinity, -40, 0, 1.555]) rejected(() => state().addLoanEntry(id, kind, amount, '', date))
  }
  rejected(() => state().addLoanEntry(id, 'repaid', 100.01, '', date), /exceed/)
  rejected(() => state().addLoanEntry(id, 'added', 0.01, '', date), /Insufficient/)
  rejected(() => state().addLoanEntry(id, 'invalid', 1, '', date))
  rejected(() => state().updateLoan(id, { currentBalance: -10 }))
  rejected(() => state().deleteTransaction(state().transactions[0].id), /separately/)
  ok(state().addLoan(newLoan('taken', 10)))
  ok(state().addTransaction(txn(10)))
  rejected(() => state().settleLoan(state().loans[1].id), /Insufficient/)
})

test('single delete and Undo restore both balances and row order even after wallet selection and intervening income', () => {
  open()
  const other = addWallet()
  ok(state().addTransaction(txn(100)))
  const removed = state().transactions[0]
  assert.equal(removed.walletId, 'default')
  assert.equal(balance(), 900)
  state().setSelectedWallet(other)
  ok(state().deleteTransaction(removed.id))
  assert.equal(balance(), 1000)
  ok(state().addTransaction(txn(4, 'income')))
  assert.equal(balance(other), 4)
  ok(state().undo())
  assert.equal(balance(), 900)
  assert.equal(balance(other), 4)
  assert.deepEqual(state().transactions[1], removed)
  rejected(() => state().undo(), /Nothing/)
})

test('deleting one transfer leg or a mixed bulk selection removes and restores each leg exactly once', () => {
  open()
  const bank = addWallet()
  ok(state().transferWalletBalance('default', bank, 250))
  const [credit, debit] = state().transactions
  ok(state().addTransaction(txn(75)))
  const food = state().transactions[0]
  const originals = [...state().transactions]
  for (const ids of [[credit.id], [debit.id], [food.id, credit.id, credit.id, debit.id]]) {
    ok(state().bulkDeleteTransactions(ids))
    assert.equal(balance(bank), 0)
    assert.equal(balance(), ids.includes(food.id) ? 1000 : 925)
    assert.equal(state().transactions.some(t => t.category === 'transfer'), false)
    ok(state().undo())
    assert.equal(balance(bank), 250)
    assert.equal(balance(), 675)
    assert.deepEqual(state().transactions, originals)
  }
  rejected(() => state().bulkDeleteTransactions([food.id, 'unknown']))
  rejected(() => state().bulkDeleteTransactions([]))
  rejected(() => state().updateTransaction(credit.id, { amount: 251 }))
  ok(state().addTransaction(txn(200, 'expense', { walletId: bank })))
  rejected(() => state().deleteTransaction(credit.id), /Insufficient/)
})

test('Undo cannot overwrite current balances, resurrect a missing wallet or apply a duplicate row', () => {
  open(10)
  ok(state().addTransaction(txn(10)))
  const original = state().transactions[0]
  ok(state().deleteTransaction(original.id))
  ok(state().addTransaction(txn(9)))
  rejected(() => state().undo(), /Insufficient/)
  ok(state().addTransaction(txn(9, 'income')))
  ok(state().undo())
  assert.equal(balance(), 0)
  ok(state().deleteTransaction(original.id))
  useMoneyStore.setState({ transactions: [original, ...state().transactions] })
  rejected(() => state().undo(), /duplicate/)
  useMoneyStore.setState({ transactions: state().transactions.slice(1), wallets: [] })
  rejected(() => state().undo(), /wallet/)
})

test('whole-loan delete and Undo replay actual linked postings without reverting a later cash deposit', () => {
  open()
  ok(state().addLoan(newLoan('given', 100)))
  const id = state().loans[0].id
  ok(state().addLoanEntry(id, 'repaid', 40, '', date))
  const history = [...state().transactions]
  ok(state().deleteLoan(id))
  assert.equal(balance(), 1000)
  ok(state().addTransaction(txn(5, 'income')))
  ok(state().undo())
  assert.equal(balance(), 945)
  assert.equal(state().loans[0].currentBalance, 60)
  assert.deepEqual(state().transactions.slice(1), history)
})

test('editing a completed row moves only the net wallet posting; pending/cancelled rows have no cash effect', () => {
  open(100)
  const bank = addWallet(20)
  ok(state().addTransaction(txn(75)))
  const id = state().transactions[0].id
  ok(state().updateTransaction(id, { walletId: bank, amount: 12.25 }))
  assert.equal(balance(), 100)
  assert.equal(balance(bank), 7.75)
  rejected(() => state().updateTransaction(id, { amount: 30 }), /Insufficient/)
  rejected(() => state().updateTransaction(id, { amount: NaN }))
  for (const status of ['pending', 'cancelled']) {
    ok(state().updateTransaction(id, { status }))
    assert.equal(balance(bank), 20)
    ok(state().deleteTransaction(id))
    ok(state().undo())
    assert.equal(balance(bank), 20)
    assert.equal(state().getMonthSummary(month).expense, 0)
    ok(state().updateTransaction(id, { status: 'completed' }))
    assert.equal(balance(bank), 7.75)
    assert.equal(state().getMonthSummary(month).expense, 12.25)
  }
})

test('Undo may restore an already recorded legacy deficit but cannot create a deeper one', () => {
  const spent = { ...txn(100), id: 'old', createdAt: date, status: 'completed', walletId: 'default' }
  useMoneyStore.setState({ wallets: [{ ...initial.wallets[0], balance: -25 }], transactions: [spent] })
  ok(state().deleteTransaction('old'))
  assert.equal(balance(), 75)
  ok(state().undo())
  assert.equal(balance(), -25)
  ok(state().deleteTransaction('old'))
  ok(state().addTransaction(txn(1)))
  rejected(() => state().undo(), /Insufficient/)
})

test('new opening balances are adjustments; a real zero and a legacy unposted opening survive hydration', async () => {
  const zero = addWallet(), bank = addWallet(100)
  assert.equal(state().transactions.length, 1)
  assert.equal(state().transactions[0].category, 'adjustment')
  assert.equal(state().transactions[0].amount, 100)
  assert.equal(state().transactions[0].walletId, bank)
  ok(state().addTransaction(txn(100, 'expense', { walletId: bank })))
  assert.equal(balance(bank), 0)
  await useMoneyStore.persist.rehydrate()
  assert.equal(balance(bank), 0)
  const persisted = JSON.parse(localStorage.getItem(key))
  persisted.state.transactions = persisted.state.transactions.filter(t => t.category !== 'adjustment')
  localStorage.setItem(key, JSON.stringify(persisted))
  await useMoneyStore.persist.rehydrate()
  assert.equal(balance(bank), 0)
  assert.equal(state().transactions.length, 1, 'never backfill a guessed opening amount')
  rejected(() => state().reconcileWalletBalance(bank, 0), /already matches/)
  rejected(() => state().deleteWallet(bank), /linked/)
  ok(state().deleteWallet(zero))
  rejected(() => state().addWallet({ ...initial.wallets[0], balance: NaN }))
  rejected(() => state().reconcileWalletBalance(bank, -1))
})

test('unmatched transfers, cross-currency operations and historical postings without a wallet fail closed', () => {
  open(8)
  const other = addWallet(1, 'USD')
  for (const amount of [NaN, Infinity, -1, 0, 1]) rejected(() => state().transferWalletBalance('default', other, amount))
  rejected(() => state().transferWalletBalance('default', 'default', 1))
  const row = { ...state().transactions[0], id: 'orphan', category: 'transfer', tags: ['transfer', 'gone'] }
  const unbound = { ...row, id: 'unbound', category: 'food', tags: [], walletId: undefined }
  useMoneyStore.setState({ transactions: [row, unbound, ...state().transactions], selectedWalletId: other })
  rejected(() => state().deleteTransaction(row.id), /pair/)
  rejected(() => state().deleteTransaction(unbound.id), /original wallet/)
})

test('charts, category tables, store totals and PDF report data count the same completed operating rows', () => {
  const row = (value, type, extra = {}) => ({ ...txn(value, type), id: String(value), createdAt: date, status: 'completed', ...extra })
  const rows = [row(100, 'income'), row(7.51, 'expense'), row(2.49, 'expense'), row(4, 'expense', { date: '2026-11-28' }),
    row(65, 'expense', { category: 'transfer' }), row(65, 'income', { category: 'transfer' }), row(1200, 'income', { category: 'adjustment' }),
    row(1000, 'income', { tags: ['loan', 'a'] }), row(40, 'expense', { category: 'loan-repayment' }), row(12, 'expense', { tags: ['savings-goal', 'g'] }),
    row(45, 'expense', { status: 'cancelled' }), row(50, 'expense', { status: 'pending' }), row(NaN, 'expense'), row(-10, 'expense'), row(8, 'expense', { date: 'not-a-day' }),
    row(5, 'expense', { date: '2026-10-31' })]
  useMoneyStore.setState({ transactions: rows })
  const report = selectMoneyReport(rows, '2026-11-23', date)
  assert.deepEqual(report.summary, { income: 100, expense: 14, balance: 86 })
  assert.deepEqual(report.categories, { income: { salary: 100 }, expense: { food: 14 } })
  assert.deepEqual(state().getMonthSummary(month), report.summary)
  assert.deepEqual(state().getCategoryBreakdown(month), report.categories.expense)
  assert.deepEqual(state().getIncomeBreakdown(month), report.categories.income)
  assert.equal(selectDailySpending(rows, date), 10)
  const week = getWeekData(rows, new Date(2026, 10, 29, 12))
  assert.equal(week.reduce((n, d) => n + d.expense, 0), 14)
  assert.deepEqual(week.at(-1), { day: 'Sun', ...report.byDay[date] })
  assert.deepEqual(selectMonthSummary([], month), { income: 0, expense: 0, balance: 0 })
})

test('mixed-currency summaries follow the selected currency, without converting or guessing an unlinked wallet', () => {
  const usd = addWallet(100, 'USD')
  open(100)
  ok(state().addTransaction(txn(10)))
  ok(state().addTransaction(txn(2, 'expense', { walletId: usd })))
  useMoneyStore.setState({ transactions: [...state().transactions, { ...state().transactions[0], id: 'old', amount: 999, walletId: undefined }] })
  assert.equal(state().getMonthSummary(month).expense, 10)
  state().setSelectedWallet(usd)
  assert.deepEqual(state().getCategoryBreakdown(month), { food: 2 })
  assert.equal(state().getMonthSummary(month).expense, 2)
})

test('daily allowance uses only selected cash; requires explicit positive horizon and nonnegative bills and reserve', () => {
  const bank = addWallet(3000), foreign = addWallet(9000, 'USD')
  const wallet = state().wallets.find(w => w.id === bank)
  assert.deepEqual(selectDailyAllowance(wallet, 6, 0, 1200), { currency: 'BDT', daily: 300, shortfall: 0 })
  assert.deepEqual(selectDailyAllowance(wallet, 6, 200, 1200), { currency: 'BDT', daily: 266.66, shortfall: 0 })
  assert.deepEqual(selectDailyAllowance(wallet, 6, 300, 3000), { currency: 'BDT', daily: 0, shortfall: 300 })
  assert.equal(selectDailyAllowance(state().wallets.find(w => w.id === foreign), 6, 0, 0).daily, 1500)
  assert.equal(selectDailyAllowance(initial.wallets[0], 1, 0, 0).daily, 0)
  for (const args of [[wallet, 0, 0, 0], [wallet, 0.5, 0, 0], [wallet, 6, NaN, 0], [wallet, 6, 0, -1], [null, 6, 0, 0], [{ ...wallet, type: 'credit' }, 6, 0, 0]]) {
    assert.equal(selectDailyAllowance(...args), null)
  }
  assert.deepEqual(selectBudgetUsage({ salary: 5000, budgets: { food: 50 } }, { food: 23, shopping: 90 }), { limit: 50, spent: 23, remaining: 27 })
  assert.deepEqual(selectBudgetUsage({ salary: 5000, budgets: {} }, { food: 23 }), { limit: 0, spent: 0, remaining: 0 })
  assert.equal(parseMoneyInput('\u09ed.\u09eb'), 7.5)
  for (const invalid of ['', ' ', '-1', '1.2.3', '1e3', '0.005', '25abc']) assert.ok(Number.isNaN(parseMoneyInput(invalid)))
})

test('feed Dismiss never deletes the transaction, wallet movement or Undo entry', () => {
  const Feed = require('@/features/money/components/premium/ActivityFeed').default
  open()
  ok(state().addTransaction(txn(100)))
  const before = state()
  const tree = componentTree(Feed, { ...before, month, currentBudget: null, language: 'en', currencySymbol: 'BDT ', onDismissInsight: before.dismissInsight, onDeleteTxn: before.deleteTransaction })
  const button = findElement(tree, e => e.type === 'button' && /Dismiss/.test(e.props['aria-label']))
  assert.ok(button)
  button.props.onClick()
  assert.equal(state(), before)
  assert.equal(balance(), 900)
})

test('2,000 matching ledger records are counted, with only 50 interactive rows rendered per page', () => {
  const List = require('@/features/money/components/TransactionsTab').default
  const transactions = Array.from({ length: 2000 }, (_, i) => ({ ...txn(1), id: String(i), createdAt: date, status: 'completed', note: `purchase-${i}` }))
  const html = renderToStaticMarkup(React.createElement(List, { transactions, sort: 'date', hasDateFilter: false, t: {}, language: 'en', currency_symbol: 'BDT ' }))
  assert.equal((html.match(/aria-label="Delete transaction: purchase-\d+"/g) || []).length, 50)
  assert.match(html, /1 to 50 of 2000/)
  assert.match(html, /Show next 50/)
  assert.match(html, /purchase-49</)
  assert.doesNotMatch(html, /purchase-50</)
  assert.equal(transactions.length, 2000)
})

test('search and sort cover every ledger page, including old dates, a partial final page, and shrinking results', () => {
  const { selectTransactionList, transactionPage } = require('@/features/money/transactionList')
  const rows = Array.from({ length: 2003 }, (_, i) => ({ ...txn(i + 1), id: String(i), walletId: 'w', note: `purchase ${i}`, date: i === 2002 ? '2025-02-02' : date, createdAt: date }))
  const all = { query: '', type: 'all', walletId: null, categories: [], minAmount: '', maxAmount: '', dateFrom: '', dateTo: '' }
  const sorted = selectTransactionList(rows, all, 'amount')
  const visited = Array.from({ length: Math.ceil(sorted.length / 50) }, (_, p) => transactionPage(sorted, p).visible).flat()
  assert.deepEqual(visited.map(r => r.amount), rows.map(r => r.amount).reverse())
  assert.equal(new Set(visited.map(r => r.id)).size, rows.length)
  assert.equal(rows[0].amount, 1, 'sorting must not mutate the ledger')
  assert.deepEqual(transactionPage(sorted, 999).visible.map(r => r.amount), [3, 2, 1])
  const hits = selectTransactionList(rows, { ...all, query: 'purchase 2002', walletId: 'w', type: 'expense', minAmount: '2000', dateTo: '2025-02-02', categories: ['food'] }, 'date')
  assert.deepEqual(transactionPage(hits, 40), { current: 0, start: 0, visible: [rows[2002]] })
  assert.deepEqual(transactionPage([], 5), { current: 0, start: 0, visible: [] })
  assert.equal(selectTransactionList(rows, all, 'date').at(-1), rows[2002])
})

test('Money Analytics export produces a real PDF with the same totals as its cards and chart', async t => {
  const Analytics = require('@/features/money/components/AnalyticsTab').default
  const sink = require('@/lib/native/fileSave')
  const today = todayISO()
  const rows = [txn(100, 'income'), txn(23), txn(750, 'income', { category: 'transfer' }), txn(750, 'expense', { category: 'transfer' }), txn(1500, 'income', { category: 'adjustment' })]
    .map((row, i) => ({ ...row, id: String(i), date: today, createdAt: today, status: 'completed' }))
  const tree = componentTree(Analytics, { transactions: rows, currency: 'BDT', currency_symbol: 'BDT ', language: 'bn', t: {} })
  assert.equal(findElement(tree, e => e.props.label === 'Expense').props.value, 'BDT 23')
  const chart = findElement(tree, e => Array.isArray(e.props.data) && e.props.data[0]?.day)
  assert.equal(chart.props.data.reduce((sum, d) => sum + d.expense, 0), 23)
  let file
  t.mock.method(sink, 'saveBlobFile', async (filename, blob, type) => { file = { filename, blob, type }; return { filename } })
  const button = findElement(tree, e => e.type === 'button' && React.Children.toArray(e.props.children).includes('PDF'))
  await button.props.onClick()
  assert.ok(file, 'export must actually produce a file')
  assert.equal(file.type, 'application/pdf')
  assert.match(file.filename, /\.pdf$/)
  const pdf = Buffer.from(await file.blob.arrayBuffer()).toString('latin1')
  assert.match(pdf, /^%PDF-/)
  for (const text of ['Income: BDT 100', 'Expense: BDT 23', 'Net flow: BDT 77', 'Top category: Food']) assert.ok(pdf.includes(text), text)
  assert.doesNotMatch(pdf, /BDT (?:750|1,500)/)
})
