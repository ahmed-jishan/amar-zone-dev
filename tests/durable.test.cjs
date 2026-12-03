const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { DurableStorageError, durableStorageNotices } = require('@/lib/store/durablePersist')
const tasksPath = require.resolve('@/lib/store/taskStore'), moneyPath = require.resolve('@/features/money/store/moneyStore')
const taskKey = 'selfsync-tasks', moneyKey = 'selfsync-money-v2'
const task = { title: 'Synthetic task', priority: 'low', status: 'inbox', recurring: 'none', category: 'personal', completed: false }
const txn = { type: 'income', category: 'salary', date: '2026-01-02', amount: 11, isRecurring: false }
function load() {
  delete require.cache[tasksPath]; delete require.cache[moneyPath]
  return { tasks: require(tasksPath).useTaskStore, money: require(moneyPath).useMoneyStore }
}
beforeEach(() => localStorage.clear())

test('quota denial never publishes a task, ledger entry, changed wallet or Undo; a retry saves exactly once', t => {
  const { tasks, money } = load()
  tasks.getState().addTask(task)
  assert.equal(money.getState().addTransaction(txn), null)
  const beforeTasks = tasks.getState(), beforeMoney = money.getState()
  const bytes = [localStorage.getItem(taskKey), localStorage.getItem(moneyKey)]
  let publications = 0
  const off = [tasks.subscribe(() => publications++), money.subscribe(() => publications++)]
  const deny = t.mock.method(localStorage, 'setItem', () => { throw new DOMException('synthetic quota', 'QuotaExceededError') })
  assert.throws(() => tasks.getState().deleteTask(beforeTasks.tasks[0].id), DurableStorageError)
  assert.match(money.getState().deleteTransaction(beforeMoney.transactions[0].id), /Not saved/)
  assert.match(money.getState().setBudget({ month: '2026-01', salary: 4, budgets: {} }), /Not saved/)
  assert.match(money.getState().addSubscription({ name: 'Fixture subscription', amount: 10, walletId: 'default',
    category: 'utilities', billingCycle: 'monthly', nextBillingDate: '2026-01-02', status: 'active' }), /Not saved/)
  assert.match(money.getState().addSavingsGoal({ title: 'Fixture goal', targetAmount: 100, currentAmount: 0, walletId: 'default' }), /Not saved/)
  assert.equal(tasks.getState(), beforeTasks); assert.equal(money.getState(), beforeMoney)
  assert.deepEqual([localStorage.getItem(taskKey), localStorage.getItem(moneyKey)], bytes)
  assert.equal(publications, 0)
  deny.mock.restore()
  tasks.getState().deleteTask(beforeTasks.tasks[0].id)
  assert.equal(money.getState().deleteTransaction(beforeMoney.transactions[0].id), null)
  assert.equal(publications, 2); assert.equal(money.getState().wallets[0].balance, 0)
  assert.equal(tasks.getState().canUndo, true); assert.equal(money.getState().canUndo, true)
  assert.equal(durableStorageNotices.getSnapshot(), '')
  off.forEach(fn => fn())
})

test('only durable slices serialize and write, once; even synchronous subscribers see the committed bytes', t => {
  const { tasks, money } = load()
  const stringify = t.mock.method(JSON, 'stringify'), write = t.mock.method(localStorage, 'setItem')
  tasks.getState().setSearchQuery('draft search'); tasks.getState().toggleSelect('fixture')
  money.getState().setSearchQuery('filter'); money.getState().setFilterType('income'); money.getState().setSelectedWallet('default')
  assert.equal(stringify.mock.callCount(), 0); assert.equal(write.mock.callCount(), 0)
  const snapshots = []
  tasks.subscribe(s => { snapshots.push(JSON.parse(localStorage.getItem(taskKey)).state.tasks.length); assert.equal(s.tasks.length, snapshots.at(-1)) })
  money.subscribe(s => { snapshots.push(JSON.parse(localStorage.getItem(moneyKey)).state.wallets[0].balance); assert.equal(s.wallets[0].balance, snapshots.at(-1)) })
  tasks.getState().addTask(task); assert.equal(money.getState().addTransaction(txn), null)
  assert.deepEqual(snapshots, [1, 11]); assert.equal(write.mock.callCount(), 2); assert.equal(stringify.mock.callCount(), 2)
  assert.doesNotMatch(localStorage.getItem(taskKey) + localStorage.getItem(moneyKey), /draft search|filterType|undoStack/)
})

for (const [label, key, invalid] of [
  ['Tasks', taskKey, { tasks: [{ id: 'bad', title: 9 }] }], ['Money', moneyKey, { wallets: [{ id: 'bad', name: 'Synthetic', balance: 'not numeric' }] }],
]) test(`${label}: unreadable JSON, malformed state/row and future versions remain byte-for-byte untouched`, async () => {
  for (const bytes of ['{test', 'null', '{"state":[]}', JSON.stringify({ state: invalid, version: 0 }), '{"state":{"tasks":[],"wallets":[]},"version":99}']) {
    localStorage.setItem(key, bytes)
    const { tasks, money } = load(), store = label === 'Tasks' ? tasks : money
    assert.equal(store.persist.hasHydrated(), false)
    store.getState().setSearchQuery('Transient')
    if (label === 'Tasks') assert.throws(() => tasks.getState().addTask(task), DurableStorageError)
    else assert.match(money.getState().addTransaction(txn), /Not saved/)
    assert.equal(localStorage.getItem(key), bytes)
    assert.match(durableStorageNotices.getSnapshot(), /Not saved/)
  }
  localStorage.removeItem(key)
  const { tasks, money } = load()
  assert.equal(tasks.persist.hasHydrated(), true); assert.equal(money.persist.hasHydrated(), true)
})

test('denied reads and a silent write refusal preserve the previous snapshot, including an absent key', async t => {
  const denyRead = t.mock.method(localStorage, 'getItem', () => { throw new DOMException('blocked', 'SecurityError') })
  const { tasks, money } = load()
  assert.equal(tasks.persist.hasHydrated(), false); assert.equal(money.persist.hasHydrated(), false)
  assert.throws(() => tasks.getState().addTask(task), DurableStorageError)
  assert.match(money.getState().addTransaction(txn), /Not saved/)
  denyRead.mock.restore()
  await tasks.persist.rehydrate(); await money.persist.rehydrate()
  const beforeTasks = tasks.getState(), beforeMoney = money.getState()
  t.mock.method(localStorage, 'setItem', () => {})
  assert.throws(() => tasks.setState({ sortMode: 'priority' }), /verify/)
  assert.match(money.getState().addTransaction(txn), /verify/)
  assert.equal(tasks.getState(), beforeTasks); assert.equal(money.getState(), beforeMoney)
  assert.equal(localStorage.getItem(taskKey), null); assert.equal(localStorage.getItem(moneyKey), null)
})

test('normal rehydration retains legacy task migration, zero and unposted opening balances, names and envelopes', async () => {
  const oldTask = { id: 'fixture-old', title: 'Legacy', completed: true, sessions: [], savedExtension: 'synthetic' }
  const wallets = [{ id: 'zero', name: 'Zero', balance: 0 }, { id: 'opening', name: 'Opening', balance: 73 }]
  const taskRaw = JSON.stringify({ state: { tasks: [oldTask], sortMode: 'priority' } })
  const moneyRaw = JSON.stringify({ version: 0, state: { transactions: [], wallets } })
  localStorage.setItem(taskKey, taskRaw); localStorage.setItem(moneyKey, moneyRaw)
  const { tasks, money } = load()
  assert.equal(tasks.persist.getOptions().name, taskKey); assert.equal(money.persist.getOptions().name, moneyKey)
  assert.deepEqual(tasks.getInitialState().tasks, []); assert.equal(money.getInitialState().wallets[0].balance, 0)
  assert.equal(tasks.getState().tasks[0].status, 'completed'); assert.equal(tasks.getState().tasks[0].savedExtension, 'synthetic')
  assert.deepEqual(money.getState().wallets, wallets); assert.deepEqual(money.getState().transactions, [])
  assert.equal(localStorage.getItem(taskKey), taskRaw); assert.equal(localStorage.getItem(moneyKey), moneyRaw)
  tasks.getState().addTask(task); assert.equal(money.getState().addTransaction({ ...txn, walletId: 'opening' }), null)
  const next = load()
  assert.equal(next.tasks.getState().tasks.length, 2); assert.deepEqual(next.money.getState().wallets.map(w => w.balance), [0, 84])
  for (const k of [taskKey, moneyKey]) assert.equal(JSON.parse(localStorage.getItem(k)).version, 0)
})

test('externally replaced or deleted data must be rehydrated before editing; raw recovery precedes publication', async () => {
  const { tasks, money } = load()
  tasks.getState().addTask(task); assert.equal(money.getState().addTransaction(txn), null)
  localStorage.setItem(taskKey, '{broken synthetic bytes'); localStorage.removeItem(moneyKey)
  assert.throws(() => tasks.getState().addTask(task), /changed since/)
  assert.match(money.getState().addTransaction(txn), /changed since/)
  assert.equal(localStorage.getItem(taskKey), '{broken synthetic bytes'); assert.equal(localStorage.getItem(moneyKey), null)
  await tasks.persist.rehydrate(); assert.equal(tasks.persist.hasHydrated(), false); assert.equal(tasks.getState().tasks.length, 1)
  await money.persist.rehydrate(); assert.deepEqual(money.getState().transactions, []); assert.equal(money.getState().wallets[0].balance, 0)
})

test('server imports without Web Storage retain initial state and persist API without accepting unsavable actions', async t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  delete globalThis.localStorage
  t.after(() => Object.defineProperty(globalThis, 'localStorage', descriptor))
  const { tasks, money } = load()
  await tasks.persist.rehydrate(); await money.persist.rehydrate()
  assert.deepEqual(tasks.getInitialState().tasks, []); assert.deepEqual(money.getInitialState().transactions, [])
  assert.throws(() => tasks.getState().addTask(task), DurableStorageError)
  assert.match(money.getState().addTransaction(txn), /Not saved/)
  assert.equal(tasks.getState().tasks.length, 0); assert.equal(money.getState().wallets[0].balance, 0)
})
